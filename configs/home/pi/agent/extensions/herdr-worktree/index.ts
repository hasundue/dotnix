/**
 * Herdr worktree — the always-loaded entry point. It registers the Herdr-only
 * worktree move tool; handoff cleanup lives in handoff.ts, loaded only in the
 * destination. Both entries return unless HERDR_ENV=1, so sessions outside
 * Herdr receive no Herdr-specific instructions.
 */

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

import {
  type ExtensionAPI,
  type SessionHeader,
  parseSessionEntries,
  SessionManager,
} from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import {
  HANDOFF_ACTION,
  HANDOFF_DONE_TYPE,
  HANDOFF_METADATA_TYPE,
  HANDOFF_PLUGIN,
  MOVE_TOOL,
  createHerdr,
  customEntryData,
  handoffArgs,
  hookCompletionPath,
  isHandoffMetadata,
  registerHerdrNotice,
  renderMoveResult,
  samePath,
  sleep,
  textResult,
  type MoveDetails,
  type Placement,
  type Worktree,
} from "./common.ts";

/**
 * Write the destination copy of a Pi session, keeping the source session ID so the
 * provider's cache identity survives the move. Only the header changes: cwd points at
 * the destination checkout, and parentSession at the source file.
 */
async function copySessionForHandoff(
  sourceFile: string,
  destinationCwd: string,
  expectedToolCallId: string,
): Promise<string> {
  const entries = parseSessionEntries(await readFile(sourceFile, "utf8"));
  const header = entries.find((entry): entry is SessionHeader => entry.type === "session");
  if (!header) throw new Error(`The Pi session file ${sourceFile} has no header.`);
  const hasResult = entries.some(
    (entry) =>
      entry.type === "message" &&
      entry.message.role === "toolResult" &&
      entry.message.toolCallId === expectedToolCallId &&
      entry.message.toolName === MOVE_TOOL &&
      entry.message.isError !== true,
  );
  if (!hasResult) {
    throw new Error(
      `The Pi session file ${sourceFile} has no successful ${MOVE_TOOL} result for ${expectedToolCallId}.`,
    );
  }

  const sessionDir = SessionManager.create(destinationCwd).getSessionDir();
  const duplicate = (await readdir(sessionDir)).find((name) =>
    name.endsWith(`_${header.id}.jsonl`),
  );
  if (duplicate) {
    throw new Error(
      `A session with ID ${header.id} already exists at ${join(sessionDir, duplicate)}; remove it before the move.`,
    );
  }

  const prepared: SessionHeader = {
    ...header,
    cwd: destinationCwd,
    parentSession: sourceFile,
  };
  const body = entries.filter((entry) => entry.type !== "session");
  const line = (entry: unknown) => `${JSON.stringify(entry)}\n`;
  const content = [line(prepared), ...body.map(line)].join("");

  const destination = join(
    sessionDir,
    `${header.timestamp.replace(/[:.]/g, "-")}_${header.id}.jsonl`,
  );
  const tmpPath = `${destination}.tmp`;
  try {
    await writeFile(tmpPath, content);
    await rename(tmpPath, destination);
  } catch (error) {
    await unlink(tmpPath).catch(() => undefined);
    throw error;
  }
  return destination;
}

const moveSchema = Type.Object({
  branch: Type.Optional(
    Type.String({
      description:
        "Branch to open or create; 'main' returns to the primary checkout; generated when omitted",
    }),
  ),
  path: Type.Optional(
    Type.String({ description: "Worktree path to open or create; generated when omitted" }),
  ),
});

export default function (pi: ExtensionAPI) {
  if (process.env.HERDR_ENV !== "1") return;

  registerHerdrNotice(pi);
  const { herdr, herdrQuiet } = createHerdr(pi);

  const oldPaneId = process.env.HERDR_PANE_ID;

  async function verifyWorktreeHooks(
    since: number,
    repoRoot: string,
    checkout: string,
  ): Promise<void> {
    const deadline = Date.now() + 30000;
    for (;;) {
      const logs = await herdrQuiet(["plugin", "log", "list"], 10000);
      const ran = (logs?.result?.logs ?? []).some((log: any) => {
        const completedCheckout = hookCompletionPath(log.stdout);
        return (
          log.plugin_id === "local.worktree-hooks" &&
          log.event === "worktree.created" &&
          log.status === "succeeded" &&
          typeof log.finished_unix_ms === "number" &&
          log.finished_unix_ms >= since - 1000 &&
          typeof completedCheckout === "string" &&
          samePath(completedCheckout, checkout)
        );
      });
      // Keep the copied-file check as a secondary sanity check.
      const copied = [".envrc", ".pi/settings.json"].every(
        (relative) => !existsSync(join(repoRoot, relative)) || existsSync(join(checkout, relative)),
      );
      if (ran && copied) return;
      if (Date.now() >= deadline) break;
      await sleep(500);
    }
    throw new Error(
      `local.worktree-hooks did not run worktree.created hooks for ${checkout}; stopping before Pi starts`,
    );
  }

  function placement(payload: any): Placement {
    const result = payload?.result ?? {};
    const workspace = result.workspace ?? result.worktree?.workspace ?? {};
    const tab = result.tab ?? {};
    const rootPane = result.root_pane ?? {};
    return {
      workspaceId: workspace.workspace_id ?? result.workspace_id,
      tabId: tab.tab_id ?? result.tab_id,
      rootPaneId: rootPane.pane_id ?? result.root_pane_id,
      worktree: result.worktree,
    };
  }

  function findTarget(worktrees: Worktree[], branch?: string, path?: string): Worktree | undefined {
    if (path) {
      return worktrees.find((worktree) => worktree.path && samePath(worktree.path, path));
    }
    if (branch) return worktrees.find((worktree) => worktree.branch === branch);
    return undefined;
  }

  function worktreePath(worktree: Worktree | undefined): string | undefined {
    return worktree?.path ?? worktree?.checkout_path;
  }

  /**
   * The Herdr agent name to carry over to the destination. Herdr names are unique
   * among live agents, so the handoff plugin retires the source name before it starts
   * the destination under this one. A pane without a name (for example one whose
   * agent was replaced) falls back to a generated name.
   */
  async function inheritedAgentName(paneId: string): Promise<string | undefined> {
    const source = await herdrQuiet(["agent", "get", paneId], 10000);
    const name = source?.result?.agent?.name;
    return typeof name === "string" && name !== "" ? name : undefined;
  }

  function agentName(branch: string): string {
    const slug = branch
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 20);
    return `${slug || "worktree"}-${Date.now().toString(36).slice(-5)}`;
  }

  pi.on("turn_end", async (event, ctx) => {
    const results = event.toolResults.filter(
      (result) => result.toolName === MOVE_TOOL && !result.isError,
    );
    if (results.length === 0) return;
    if (results.length > 1) {
      ctx.ui.notify(
        `Multiple successful ${MOVE_TOOL} results in one turn; no handoff was prepared.`,
        "warning",
      );
      return;
    }

    const result = results[0];
    const details = result.details as MoveDetails | undefined;
    const destinationCwd = details?.destination;
    const destinationPaneId = details?.rootPaneId;
    const sourcePaneId = details?.oldPaneId;
    const agent = details?.agent;
    if (!destinationCwd || !destinationPaneId || !sourcePaneId || !agent) {
      ctx.ui.notify(
        `The ${MOVE_TOOL} result has no handoff details; no handoff was prepared.`,
        "warning",
      );
      return;
    }

    const handoffId = result.toolCallId;
    const alreadyHandled = customEntryData(
      ctx.sessionManager.getBranch(),
      HANDOFF_METADATA_TYPE,
      isHandoffMetadata,
    ).some((metadata) => metadata.handoffId === handoffId);
    if (alreadyHandled) return;

    const sessionFile = ctx.sessionManager.getSessionFile();
    if (!sessionFile) {
      ctx.ui.notify("This Pi session has no session file to hand off.", "warning");
      return;
    }

    let metadataAppended = false;
    let preparedSession: string | undefined;
    let jobPath: string | undefined;
    let tmpPath: string | undefined;
    try {
      const stateDir = join(homedir(), ".local/state/herdr/plugins", HANDOFF_PLUGIN);
      await mkdir(stateDir, { recursive: true });
      const stamp = Date.now();
      jobPath = join(stateDir, `handoff-${stamp}-${agent}.json`);
      tmpPath = join(stateDir, `.handoff-${stamp}-${agent}.tmp`);

      pi.appendEntry(HANDOFF_METADATA_TYPE, {
        handoffId,
        sourcePaneId,
        destinationPaneId,
      });
      metadataAppended = true;

      preparedSession = await copySessionForHandoff(sessionFile, destinationCwd, result.toolCallId);
      const job = {
        agent,
        pane: destinationPaneId,
        session: preparedSession,
        oldPane: sourcePaneId,
        extraArgs: handoffArgs(),
      };
      await writeFile(tmpPath, JSON.stringify(job));
      await rename(tmpPath, jobPath);
      await herdr(
        ["plugin", "action", "invoke", HANDOFF_ACTION, "--plugin", HANDOFF_PLUGIN],
        ctx.signal,
      );
    } catch (error) {
      let failure = error instanceof Error ? error.message : String(error);
      if (metadataAppended) {
        try {
          pi.appendEntry(HANDOFF_DONE_TYPE, { handoffId });
        } catch (doneError) {
          const detail = doneError instanceof Error ? doneError.message : String(doneError);
          failure = `${failure}; also failed to mark handoff done: ${detail}`;
        }
      }
      if (jobPath) await unlink(jobPath).catch(() => undefined);
      if (tmpPath) await unlink(tmpPath).catch(() => undefined);
      if (preparedSession) {
        const destinationPane = await herdrQuiet(["pane", "get", destinationPaneId], 10000);
        const pane = destinationPane?.result?.pane;
        // Remove a copy the destination never opened, so a retry can proceed. Keep it
        // whenever an agent may hold the file, or the pane cannot be checked.
        if (pane && !pane.agent && !pane.agent_session?.value) {
          try {
            await unlink(preparedSession);
          } catch (unlinkError) {
            const detail = unlinkError instanceof Error ? unlinkError.message : String(unlinkError);
            failure = `${failure} Could not remove the prepared session ${preparedSession}: ${detail}`;
          }
        } else {
          failure = `${failure} The prepared session ${preparedSession} was left in place because pane ${destinationPaneId} could not be shown to be free.`;
        }
      }
      ctx.ui.notify(`Worktree handoff failed: ${failure}`, "warning");
    }
  });

  pi.registerTool({
    name: MOVE_TOOL,
    label: "Move worktree",
    description:
      "Move this Pi session between the main checkout and Git worktrees in Herdr. The calling turn ends and the session continues in a copy there.",
    promptSnippet: "Create or switch to a Git worktree in Herdr, or return to main",
    promptGuidelines: ["Use herdr_worktree_move for worktree requests in Herdr."],
    parameters: moveSchema,

    renderResult: renderMoveResult,

    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      if (!oldPaneId) return textResult("HERDR_PANE_ID is missing; cannot hand off.", true);

      const cwd = resolve(ctx.cwd);
      try {
        const current = await herdr(["pane", "get", oldPaneId], signal);
        // Herdr drops a pane's session reference when another agent takes over the pane,
        // so the running Pi session is the authority for the session source. Refuse before
        // creating a worktree when Herdr can no longer identify this pane.
        const sessionFile = ctx.sessionManager.getSessionFile();
        if (!current?.result?.pane?.agent_session) {
          throw new Error(
            "This pane has no Herdr session reference, for example after a suspended Pi was replaced here. Quit Pi with ctrl+d, start it again in this pane, and retry the move.",
          );
        }
        if (!sessionFile) throw new Error("This Pi session has no session file to hand off.");
        if (!existsSync(sessionFile)) {
          throw new Error(`The Pi session file ${sessionFile} does not exist.`);
        }
        const inheritedAgent = await inheritedAgentName(oldPaneId);
        const oldWorkspaceId: string | undefined = current?.result?.pane?.workspace_id;
        const oldWorkspace = oldWorkspaceId
          ? await herdr(["workspace", "get", oldWorkspaceId], signal)
          : null;
        const repoRoot: string = oldWorkspace?.result?.workspace?.worktree?.repo_root ?? cwd;
        const requestedPath = params.path
          ? resolve(repoRoot, params.path.replace(/^@/, ""))
          : undefined;
        const listed = await herdr(["worktree", "list", "--cwd", repoRoot], signal);
        const worktrees: Worktree[] = listed?.result?.worktrees ?? [];
        const target = findTarget(worktrees, params.branch, requestedPath);
        const targetPath = worktreePath(target);
        const returningToMain =
          !!target &&
          target.is_linked_worktree !== true &&
          !!targetPath &&
          samePath(targetPath, repoRoot);

        if (targetPath && samePath(targetPath, cwd)) {
          return textResult(
            `Already at ${cwd}; no handoff needed. Continue the requested work here.`,
          );
        }
        if (
          !params.branch &&
          !params.path &&
          worktrees.some((w) => w.is_linked_worktree && w.path && samePath(w.path, cwd))
        ) {
          return textResult(
            `Already in a linked worktree at ${cwd}; no handoff needed. Continue the requested work here.`,
          );
        }

        let opened: any;
        let action: "opened" | "created";
        let createdAt: number | undefined;
        let createdPath: string | undefined;
        const leftover = () =>
          createdPath ? ` The worktree at ${createdPath} was left for manual cleanup.` : "";
        if (target) {
          opened = await herdr(
            [
              "worktree",
              "open",
              "--cwd",
              repoRoot,
              targetPath ? "--path" : "--branch",
              targetPath ?? params.branch!,
              "--no-focus",
            ],
            signal,
          );
          action = "opened";
        } else {
          const branch = params.branch ?? `pi-worktree-${Date.now().toString(36)}`;
          const path =
            requestedPath ??
            resolve(
              dirname(repoRoot),
              `${basename(repoRoot)}.${branch.replace(/[^a-zA-Z0-9._-]+/g, "-")}`,
            );
          createdAt = Date.now();
          createdPath = path;
          opened = await herdr(
            [
              "worktree",
              "create",
              "--cwd",
              repoRoot,
              "--branch",
              branch,
              "--base",
              "main",
              "--path",
              path,
              "--no-focus",
            ],
            signal,
          );
          action = "created";
        }

        const placed = placement(opened);
        const { workspaceId, worktree } = placed;
        let { tabId, rootPaneId } = placed;
        const checkout = worktreePath(worktree) ?? createdPath;
        const destinationCwd = checkout ?? targetPath ?? repoRoot;
        const openingExistingWorkspace = opened?.result?.already_open === true;
        if (returningToMain || openingExistingWorkspace) {
          if (!workspaceId) throw new Error(`Herdr response has no workspace ID${leftover()}`);
          const createdTab = await herdr(
            ["tab", "create", "--workspace", workspaceId, "--cwd", destinationCwd, "--no-focus"],
            signal,
          );
          const tabPlacement = placement(createdTab);
          tabId = tabPlacement.tabId ?? tabId;
          rootPaneId = tabPlacement.rootPaneId;
          if (!rootPaneId) {
            throw new Error(`Herdr tab create returned no root pane ID${leftover()}`);
          }
        }
        if (!rootPaneId) throw new Error(`Herdr response has no root pane ID${leftover()}`);
        if (action === "created" && !worktreePath(worktree)) {
          throw new Error(
            `Herdr did not return worktree metadata; stopping before Pi starts${leftover()}`,
          );
        }
        if (createdAt !== undefined && checkout) {
          try {
            await verifyWorktreeHooks(createdAt, repoRoot, checkout);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            throw new Error(`${message}${leftover()}`);
          }
        }

        const occupyingAgent = await herdrQuiet(["agent", "get", rootPaneId], 10000);
        if (occupyingAgent?.result?.agent) {
          throw new Error(
            `Destination pane ${rootPaneId} is occupied by agent ${occupyingAgent.result.agent.name ?? occupyingAgent.result.agent.agent}; handoff was not queued${leftover()}`,
          );
        }

        const agent =
          inheritedAgent ??
          agentName(
            worktree?.branch ??
              params.branch ??
              (action === "created" ? "pi-worktree" : "existing"),
          );
        const destination = destinationCwd;
        const summary = returningToMain
          ? `Prepared a new tab in the main checkout at ${destination}. The old Herdr workspace will be closed by the copied session.`
          : `${action === "created" ? "Created" : "Opened"} worktree at ${destination}.`;
        return {
          content: [
            {
              type: "text" as const,
              text: `${summary} Prepared the handoff to pane ${rootPaneId}; it starts when this turn ends.`,
            },
          ],
          details: {
            workspaceId,
            tabId,
            rootPaneId,
            oldPaneId,
            oldWorkspaceId,
            destination,
            action,
            returningToMain,
            agent,
          },
          terminate: true,
        };
      } catch (error) {
        return textResult(error instanceof Error ? error.message : String(error), true);
      }
    },
  });
}
