/**
 * Herdr worktree — constants, types, and helpers shared by the always-loaded
 * tool extension and the destination-only handoff extension.
 */

import { existsSync, realpathSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type { ExtensionAPI, ToolRenderers } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";

export const MOVE_TOOL = "herdr_worktree_move";
export const HANDOFF_ACTION = "handoff";
export const HANDOFF_PLUGIN = "local.worktree-handoff";
export const HANDOFF_METADATA_TYPE = "herdr-worktree-handoff.metadata";
export const HANDOFF_DONE_TYPE = "herdr-worktree-handoff.done";
export const HANDOFF_MESSAGE_TYPE = "herdr-worktree-handoff";
export const HERDR_NOTICE =
  "You are running inside Herdr, a terminal multiplexer designed for coding agents, which manages workspaces, tabs, panes, and agent status.";
export const HANDOFF_MESSAGE =
  "The worktree move is already complete. Do not perform another move. Report that it is done if the move was the request; otherwise continue the remaining task.";

export const EXTENSION_DIR = dirname(fileURLToPath(import.meta.url));
/** Pi's agent directory, which the `pi` flake app moves with PI_CODING_AGENT_DIR. */
const AGENT_DIR = process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi/agent");
/**
 * Package extensions declared in `settings.packages` (see
 * `configs/home/pi/config.nix`), as paths relative to AGENT_DIR. Mirrored from
 * the source's own agent directory so the destination loads the same entry
 * points without a network install; keep in sync with the declared packages
 * and with the install layout each source kind uses: npm packages land under
 * `npm/node_modules/<pkg>`, git packages under `git/<host>/<owner>/<repo>`.
 */
const PACKAGE_EXTENSIONS = ["npm/node_modules/pi-herdsman", "git/github.com/1broseidon/ketch"];

export type Worktree = {
  branch?: string;
  path?: string;
  checkout_path?: string;
  is_linked_worktree?: boolean;
  open_workspace_id?: string;
};

export type Placement = {
  workspaceId?: string;
  tabId?: string;
  rootPaneId?: string;
  worktree?: Worktree;
};

export type HandoffMetadata = {
  handoffId: string;
  sourcePaneId: string;
  destinationPaneId: string;
};

export type HandoffDone = {
  handoffId: string;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function isHandoffMetadata(value: unknown): value is HandoffMetadata {
  return (
    isRecord(value) &&
    isNonEmptyString(value.handoffId) &&
    isNonEmptyString(value.sourcePaneId) &&
    isNonEmptyString(value.destinationPaneId)
  );
}

export function isHandoffDone(value: unknown): value is HandoffDone {
  return isRecord(value) && isNonEmptyString(value.handoffId);
}

export function handoffTargetsPane(value: unknown, destinationPaneId: string): boolean {
  return isRecord(value) && value.destinationPaneId === destinationPaneId;
}

export function customEntryValues(entries: readonly unknown[], customType: string): unknown[] {
  const found: unknown[] = [];
  for (const entry of entries) {
    if (!isRecord(entry) || entry.type !== "custom" || entry.customType !== customType) continue;
    found.push(entry.data);
  }
  return found;
}

export function customEntryData<T>(
  entries: readonly unknown[],
  customType: string,
  guard: (value: unknown) => value is T,
): T[] {
  return customEntryValues(entries, customType).filter(guard);
}

export type MoveDetails = {
  destination?: string;
  rootPaneId?: string;
  oldPaneId?: string;
  agent?: string;
};

export const renderMoveResult: NonNullable<ToolRenderers["renderResult"]> = (
  result,
  { expanded, isPartial },
  theme,
  _context,
) => {
  if (isPartial) return new Text(theme.fg("warning", "Moving..."), 0, 0);

  const firstText = result.content.find((part) => part.type === "text");
  const message = firstText?.type === "text" ? firstText.text : "";
  if (result.isError) {
    return new Text(theme.fg("error", `${MOVE_TOOL}: ${message.split("\n")[0]}`), 0, 0);
  }

  if (!expanded) return new Text("", 0, 0);

  const details = result.details as MoveDetails | undefined;
  const destination = details?.destination ?? "the worktree";
  const pane = details?.rootPaneId ?? "unknown";
  const from = details?.oldPaneId ?? "unknown";
  const sentence = `Prepared move to ${destination} in pane ${pane} from ${from}.`;
  return new Text(`\n${theme.fg("muted", sentence)}`, 0, 0);
};

export const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

export function samePath(left: string, right: string): boolean {
  if (!existsSync(left) || !existsSync(right)) return resolve(left) === resolve(right);
  try {
    return realpathSync(left) === realpathSync(right);
  } catch {
    return resolve(left) === resolve(right);
  }
}

export function hookCompletionPath(stdout: unknown): string | undefined {
  if (typeof stdout !== "string") return undefined;
  const lines = stdout.trim().split("\n");
  const line = lines[lines.length - 1];
  try {
    const marker = JSON.parse(line);
    if (marker.event === "worktree.created" && typeof marker.worktree === "string") {
      return marker.worktree;
    }
  } catch {
    // Hook commands may write non-JSON output before the completion marker.
  }
  return undefined;
}

export function textResult(text: string, isError = false) {
  return { content: [{ type: "text" as const, text }], details: {}, isError };
}

/**
 * Arguments for the Pi that receives the handoff, after `--` in the plugin action.
 *
 * One shape for every source: the destination loads no installed configuration
 * (`--no-extensions`) and instead gets the same explicit set the source runs,
 * with each path derived from the runtime location. EXTENSION_DIR is the
 * checkout when the source runs under the `pi` flake app and the installed copy
 * when it runs from the live profile, so no environment flag is needed to tell
 * the two apart. AGENT_DIR follows PI_CODING_AGENT_DIR for the same reason, so a
 * trial destination reads its own Herdr state extension while a live one reads
 * `~/.pi/agent`.
 *
 * The entries mirror pi's own directory discovery (top-level `*.ts` files plus
 * each subdirectory's `index.ts`; a subdirectory without one contributes
 * nothing, exactly as in pi). The match is approximate: pi also follows
 * symlinked entries, honors a subdirectory `package.json` `pi.extensions`
 * manifest, accepts `index.js` as well as `index.ts`, and uses readdir order
 * where we sort for determinism. Harmless with the current directory
 * contents (no symlinks, no manifests, no `index.js`-only subdirectories),
 * but a future symlinked or manifest-based extension would be missed by
 * handoff destinations until mirrored here. The destination-only `handoff.ts`
 * is appended explicitly because discovery never picks it up. Built-in
 * extensions are enabled unless excluded, so the defaults travel explicitly
 * too, otherwise `--no-extensions` would drop them.
 *
 * Package extensions from `settings.packages` (Herdsman delegation tools,
 * ketch research tools) travel as explicit `-e <AGENT_DIR>/<install path>`
 * paths: pi resolves an explicit local directory through the package's own
 * `pi.extensions` manifest, so the destination loads the same entry points
 * without a network install. Only packages already installed in the source's
 * agent directory are mirrored; the rest are skipped gracefully.
 */
export function handoffArgs(): string[] {
  const args = [
    "--no-extensions",
    "-e",
    "builtin:codemode",
    "-e",
    "builtin:tool-search",
    "-e",
    "builtin:mcp",
    "-e",
    "builtin:llama.cpp",
  ];
  const stateExtension = join(AGENT_DIR, "extensions/herdr-agent-state.ts");
  // Installed by the Herdr home-manager module; a machine without it hands
  // off without state reporting instead of failing on a missing path.
  if (existsSync(stateExtension)) args.push("-e", stateExtension);
  for (const relativePath of PACKAGE_EXTENSIONS) {
    const pkgDir = join(AGENT_DIR, relativePath);
    // Not yet installed in the source agent dir (e.g. a fresh trial before
    // pi's first package install): skip rather than fail on a missing path.
    if (existsSync(pkgDir)) args.push("-e", pkgDir);
  }
  const root = join(EXTENSION_DIR, "..");
  const entries = readdirSync(root, { withFileTypes: true }).sort((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const entry of entries) {
    const full = join(root, entry.name);
    if (entry.isFile() && (entry.name.endsWith(".ts") || entry.name.endsWith(".js"))) {
      args.push("-e", full);
    } else if (entry.isDirectory()) {
      const index = join(full, "index.ts");
      if (existsSync(index)) args.push("-e", index);
    }
  }
  args.push("-e", join(EXTENSION_DIR, "handoff.ts"));
  return args;
}

export function registerHerdrNotice(pi: ExtensionAPI): void {
  pi.on("before_agent_start", (event) => {
    event.systemPromptOptions.sections.herdr = HERDR_NOTICE;
  });
}

export function createHerdr(pi: ExtensionAPI) {
  async function herdr(args: string[], signal?: AbortSignal, timeout = 180000): Promise<any> {
    // `agent start` may wait 120 s for the started agent to become ready.
    const result = await pi.exec("herdr", args, { signal, timeout });
    if (result.code !== 0) {
      throw new Error(result.stderr.trim() || `herdr ${args.join(" ")} failed`);
    }
    if (result.stdout.trim() === "") return {};
    try {
      return JSON.parse(result.stdout);
    } catch {
      throw new Error(`herdr ${args.join(" ")} returned non-JSON output`);
    }
  }

  async function herdrQuiet(args: string[], timeout = 180000): Promise<any | null> {
    try {
      return await herdr(args, undefined, timeout);
    } catch {
      return null;
    }
  }

  return { herdr, herdrQuiet };
}
