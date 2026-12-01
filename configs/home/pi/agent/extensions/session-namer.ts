/**
 * Session namer — Names a session from its first prompt.
 *
 * Pi only assigns a session name on `/name`, `--name`, or `pi.setSessionName()`,
 * so a session started by a client that sets none keeps an empty name, and
 * whatever lists sessions falls back to the first user message — which is how a
 * task ends up labelled with a 54-character sentence for its whole life, and
 * with a full-width Japanese sentence when the prompt is Japanese.
 *
 * The name is written where every reader takes it from: Pi's `get_state`
 * (`sessionName`) and the `session_info` entry in the session file that a
 * session list and /resume title a session from. A rename made later beats it.
 *
 * One background model call per session, on the task signals in the prompt,
 * explicitly referenced Markdown, or Git branch: the call never enters the
 * transcript and never delays the turn. A name the user set always wins —
 * `/name` before the first prompt, or a rename while the call is in flight,
 * both suppress the write.
 */

import { uuidv7 } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import { clamp, splitPrompt } from "./session-namer/prompt.ts";
import type { RepositoryTaskSignal } from "./session-namer/task-signal.ts";

/**
 * A session name is a label in a list, shown truncated rather than wrapped;
 * one longer than this is not an answer.
 */
const MAX_LENGTH = 48;

const REQUEST_TIMEOUT_MS = 20_000;

/**
 * Fixed, not configurable: the cheapest model that answered reliably at flash
 * latency, and the same price for every session. When it is unavailable the
 * feature stays off — riding the session model would make the cost depend on
 * whatever the session runs, which is the property this extension is avoiding.
 */
const MODEL: readonly [provider: string, modelId: string] = ["opencode-go", "glm-5.3-flash"];

/**
 * Pi Herdsman names ordinary Lead sessions "Flexible Lead" or "Orchestrator
 * Lead" at session start and claims ownership in the session history. Those
 * names are role placeholders, not user choices: overwrite them, and Herdsman
 * — which never rewrites a session whose newest `session_info` entry is not
 * its own — respects ours from then on. A name set by `/name` matches none of
 * them and still wins, as do role names like "Manager" or assigned-lead names.
 */
const AUTOMATIC_NAMES: readonly string[] = ["Flexible Lead", "Orchestrator Lead"];

const INSTRUCTIONS =
  "Name the coding task the user asked for. Reply with the name only: " +
  "3-6 words, sentence case, always in English whatever the prompt's language, " +
  "no quotes, no markdown, no labels, no trailing punctuation. Name the " +
  "concrete work, not the request ('Fix CJK font weight', not 'Ask about " +
  "fonts'). A workflow, when given, is the procedure the session follows, not " +
  "its subject: take the verb from it and the subject from the request. " +
  "When a referenced file supplies the request, name the work its contents " +
  "specify rather than the act of reading the file. When the request is empty, " +
  "a Git branch supplies the subject: combine it with the workflow and do not " +
  "invent details beyond that branch name.";

export default function (pi: ExtensionAPI) {
  // ── State ────────────────────────────────────────────────────────────────

  /** One attempt per session runtime, including a failed one. */
  let attempted = false;

  pi.on("session_start", () => {
    attempted = false;
  });

  // ── Trigger ──────────────────────────────────────────────────────────────

  pi.on("before_agent_start", (event, ctx) => {
    // `--mode print`/`json` runs have no session list to fill, and a resumed
    // session that already has a name keeps it.
    if (event.messageType !== "user") return;
    if (ctx.mode === "print" || ctx.mode === "json") return;
    const currentName = pi.getSessionName();
    if (attempted || (currentName !== "" && !AUTOMATIC_NAMES.includes(currentName))) return;

    const { request, workflow, task } = splitPrompt(event.prompt, ctx.cwd);
    if (request === "" && task === null) return;

    attempted = true;
    // Deliberately not awaited: the name lands while the agent works.
    void name(request, workflow, task, ctx);
  });

  // ── Naming ───────────────────────────────────────────────────────────────

  async function name(
    request: string,
    workflow: string | null,
    task: RepositoryTaskSignal | null,
    ctx: ExtensionContext,
  ): Promise<void> {
    try {
      const [provider, modelId] = MODEL;
      const model = ctx.modelRegistry.find(provider, modelId);
      if (model === undefined || !ctx.modelRegistry.hasConfiguredAuth(model)) {
        return;
      }

      const parts = [
        INSTRUCTIONS,
        ...(workflow === null ? [] : [`Workflow this session follows: ${workflow}`]),
        ...(task === null ? [] : [`Current Git branch: ${task.name}`]),
        `Request the user made: ${request === "" ? "(none -- invoked without arguments)" : request}`,
      ];

      const response = await ctx.modelRegistry.complete(
        model,
        {
          messages: [
            {
              role: "user",
              content: parts.join("\n\n"),
              timestamp: Date.now(),
            },
          ],
        },
        {
          cacheRetention: "none",
          sessionId: uuidv7(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          reasoningEffort: "none",
        },
      );

      const raw = response.content
        .filter((block) => block.type === "text")
        .map((block) => block.text)
        .join(" ");
      const title = normalize(raw);
      // The user may have run `/name` while the request was in flight.
      const currentName = pi.getSessionName();
      if (title !== null && (currentName === "" || AUTOMATIC_NAMES.includes(currentName))) {
        pi.setSessionName(title);
      }
    } catch {
      // A missing name is cosmetic; never fail or delay the turn over it.
    }
  }

  /** Strip the wrappers a model adds even when told not to. */
  function normalize(raw: string): string | null {
    let title = raw
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    title = title.replace(/^(?:title|name)\s*:\s*/i, "");
    title = title.replace(/^["'“”‘’`]+|["'“”‘’`]+$/g, "").trim();
    title = title.replace(/[.,;:!?。、]+$/u, "").trim();
    if (title === "") return null;
    return clamp(title, MAX_LENGTH);
  }

  function collapse(text: string): string {
    return text.replace(/\s+/g, " ").trim();
  }
}
