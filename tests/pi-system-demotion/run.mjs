#!/usr/bin/env node
/**
 * Offline proof that `patches/pi-system-demotion.patch` gives a cache-stable request head.
 *
 * The harness does not reimplement the projection. It imports the *patched* built
 * `dist/core/agent-session.js` (the artifact the patch produces), takes the real
 * `AgentSession` class, installs only `_installSystemDemotionProjection` on a bare session
 * object, and drives it through `agent.transformContext`. Because that setup bypasses the
 * constructor, the constructor wiring itself is asserted textually against the same built
 * artifact (section 6). The resulting message list is then
 * resolved with the real `@earendil-works/pi-ai` transcript helpers — the same
 * `resolveTranscript` / `collapseSystemMessages` / `resolveTranscriptTools` path the provider
 * adapters use — so the head bytes asserted here are the head bytes a provider would receive.
 * No model call, no network, no session files.
 *
 * Usage:
 *   node tests/pi-system-demotion/run.mjs
 *   PI_AGENT_SESSION_JS=/nix/store/.../lib/node_modules/pi-monorepo/dist/core/agent-session.js \
 *     node tests/pi-system-demotion/run.mjs
 *   node tests/pi-system-demotion/run.mjs --agent-session /path/to/agent-session.js
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "../..");

const DEFAULT_PI_AI =
  "/nix/store/17ba6gpgjnn52nlcj3a0ldvlg2f7m2wn-pi-coding-agent-1.7.0/lib/node_modules/pi-monorepo/node_modules/@earendil-works/pi-ai/dist";

function parseArgs(argv) {
  let agentSession = process.env.PI_AGENT_SESSION_JS;
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === "--agent-session") agentSession = argv[index + 1];
  }
  if (agentSession === undefined && process.env.PI_PACKAGE_DIR !== undefined) {
    agentSession = resolve(process.env.PI_PACKAGE_DIR, "dist/core/agent-session.js");
  }
  if (agentSession === undefined) {
    fail(
      "no agent-session module given: set PI_AGENT_SESSION_JS (or PI_PACKAGE_DIR) to the built patched package, e.g.\n" +
        "  nix build --no-link --print-out-paths '.#homeConfigurations.\"hasundue@x1carbon\".config.programs.pi-coding-agent.package'\n" +
        "  PI_AGENT_SESSION_JS=<out>/lib/node_modules/pi-monorepo/dist/core/agent-session.js node tests/pi-system-demotion/run.mjs",
    );
  }
  return { agentSession, piAi: process.env.PI_AI_DIR ?? DEFAULT_PI_AI };
}

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exit(1);
}

function assertEqual(actual, expected, label) {
  const left = JSON.stringify(actual, null, 1);
  const right = JSON.stringify(expected, null, 1);
  if (left !== right) {
    console.error(`FAIL: ${label}\n--- expected\n${right}\n--- actual\n${left}`);
    process.exit(1);
  }
}

function assertTrue(condition, label) {
  if (!condition) fail(label);
}

const args = parseArgs(process.argv.slice(2));

// Real pi-ai transcript helpers from the pinned store tree (offline).
const piAiRequire = createRequire(`${args.piAi}/utils/transcript.js`);
const transcript = piAiRequire(`${args.piAi}/utils/transcript.js`);
const text = piAiRequire(`${args.piAi}/utils/text.js`);
const { getCurrentTools, resolveTranscript, resolveTranscriptTools } = transcript;
const { getSystemMessageText } = text;

// The patched artifact.
const { AgentSession, resolveCollapsesSystemMessages } = await import(args.agentSession);
assertTrue(
  typeof AgentSession?.prototype?._installSystemDemotionProjection === "function",
  `${args.agentSession} has no _installSystemDemotionProjection; pass a patched build (the installed store package is unpatched)`,
);
assertTrue(
  typeof AgentSession?.prototype?._demoteSystemMessages === "function",
  `${args.agentSession} has no _demoteSystemMessages`,
);
assertTrue(
  typeof resolveCollapsesSystemMessages === "function",
  `${args.agentSession} has no resolveCollapsesSystemMessages`,
);

/**
 * A routed request model. `resolveCollapsesSystemMessages` reads only
 * `compat.supportsMidConvoSystemMessages`, which pi-ai's `getCompat` resolves `?? false`
 * (`api/openai-responses.ts`); `supportsToolSearch` is not part of the collapse decision.
 */
function model(compat) {
  return {
    provider: "opencode-go",
    api: "openai-responses",
    id: "muse-spark-1.3-contributor",
    compat,
  };
}

const COLLAPSING_MODEL = model({});
const TOOL_SEARCH_MODEL = model({ supportsToolSearch: true });
const MID_CONVO_MODEL = model({ supportsMidConvoSystemMessages: true });

/** A bare session carrying only the state the projection touches. */
function makeSession({ model: requestModel, forceSystemPrompt } = {}) {
  const session = Object.create(AgentSession.prototype);
  session.agent = { transformContext: undefined };
  session._requestCollapsesSystemMessages =
    requestModel === undefined ? undefined : resolveCollapsesSystemMessages(requestModel);
  session._systemDemotionState = {};
  session._runSystemPromptOptions =
    forceSystemPrompt === undefined ? undefined : { forceSystemPrompt };
  session._installSystemDemotionProjection();
  return session;
}

async function project(session, messages) {
  return await session.agent.transformContext(structuredClone(messages));
}

/** What the provider's collapsing path turns the transcript into. */
function resolvedHead(messages) {
  const resolved = resolveTranscript({ messages }, false);
  const head = resolved.messages.find((message) => message.role === "system");
  return head === undefined ? undefined : getSystemMessageText(head);
}

function resolvedTools(messages) {
  return resolveTranscriptTools(messages, "none").requestTools.map((tool) => tool.name);
}

function roles(messages) {
  return messages.map((message) => message.role);
}

// ---------------------------------------------------------------------------
// Synthetic transcript
// ---------------------------------------------------------------------------

const TOOL_READ = {
  name: "read",
  description: "Read a file\nSecond line ignored",
  parameters: { type: "object" },
};
const TOOL_BASH = { name: "bash", description: "Run a command", parameters: { type: "object" } };
const TOOL_CHIEF = {
  name: "message_chief",
  description: "Message the chief",
  parameters: { type: "object" },
};
const TOOL_MANAGER = {
  name: "message_manager",
  description: "Message the manager",
  parameters: { type: "object" },
};

const SESSION_HEAD = {
  role: "system",
  content: "You are pi, a coding agent.",
  sections: {
    cwd: "Working directory: ./",
    tools: "- read: Read a file\n- bash: Run a command",
  },
  toolsAdded: [TOOL_READ, TOOL_BASH],
  timestamp: 1_700_000_000_000,
};

const USER_TURN = { role: "user", content: "Please delegate this.", timestamp: 1_700_000_001_000 };
const ASSISTANT_TURN = {
  role: "assistant",
  content: [{ type: "text", text: "Delegating." }],
  api: "openai-responses",
  provider: "opencode-go",
  model: "muse-spark-1.3-contributor",
  usage: {
    input: 1,
    output: 1,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 2,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason: "stop",
  timestamp: 1_700_000_002_000,
};

/** Section delta: the `<tools>` prompt section is rewritten by a tool swap. */
const SECTION_DELTA = {
  role: "system",
  content: "",
  sections: {
    tools: "- read: Read a file\n- bash: Run a command\n- message_manager: Message the manager",
  },
  toolsRemoved: [{ name: "message_chief" }],
  toolsAdded: [TOOL_MANAGER],
  timestamp: 1_700_000_003_000,
};

/** Tool-delta-only update: no prompt text at all, only declarations. */
const TOOL_DELTA = {
  role: "system",
  content: "",
  toolsRemoved: [{ name: "message_chief" }],
  toolsAdded: [TOOL_MANAGER],
  timestamp: 1_700_000_003_000,
};

const AFTER_DELTA_USER = { role: "user", content: "Now continue.", timestamp: 1_700_000_004_000 };

function transcriptWith(delta) {
  return [
    structuredClone(SESSION_HEAD),
    structuredClone(USER_TURN),
    structuredClone(ASSISTANT_TURN),
    structuredClone(delta),
    structuredClone(AFTER_DELTA_USER),
  ];
}

// ---------------------------------------------------------------------------
// 1. Reproduce the bug: without demotion the head text changes after a delta.
// ---------------------------------------------------------------------------

for (const [label, delta] of [
  ["section delta", SECTION_DELTA],
  ["tool delta", TOOL_DELTA],
]) {
  const sessionStart = [
    structuredClone(SESSION_HEAD),
    structuredClone(USER_TURN),
    structuredClone(ASSISTANT_TURN),
  ];
  const startHead = resolvedHead(sessionStart);
  const collapsedHead = resolvedHead(transcriptWith(delta));
  const textChanged = startHead !== collapsedHead;
  if (delta === SECTION_DELTA) {
    assertTrue(textChanged, `baseline (${label}): expected the collapsed head text to change`);
  } else {
    // A tool-only update keeps the text: it changes the tool list instead.
    assertEqual(
      collapsedHead,
      startHead,
      `baseline (${label}): tool delta must not change prompt text`,
    );
  }
  console.log(
    `baseline (${label}): head text ${textChanged ? "changed (bug reproduced)" : "stable"}, tools ${
      JSON.stringify(resolvedTools(sessionStart)) ===
      JSON.stringify(resolvedTools(transcriptWith(delta)))
        ? "stable"
        : "changed"
    }`,
  );
}

// ---------------------------------------------------------------------------
// 2. Demotion: head text frozen, delta demoted once as a user message, order kept.
// ---------------------------------------------------------------------------

for (const [label, delta] of [
  ["section delta", SECTION_DELTA],
  ["tool delta", TOOL_DELTA],
]) {
  const session = makeSession({ model: COLLAPSING_MODEL });
  const sessionStart = [
    structuredClone(SESSION_HEAD),
    structuredClone(USER_TURN),
    structuredClone(ASSISTANT_TURN),
  ];
  const full = transcriptWith(delta);
  const firstProjection = await project(session, sessionStart);
  const projected = await project(session, full);

  const startHead = resolvedHead(firstProjection);
  assertEqual(
    resolvedHead(projected),
    startHead,
    `${label}: projected head text must equal the session-start head`,
  );

  // Exactly one system message, at the original position.
  assertEqual(
    roles(projected).filter((role) => role === "system").length,
    1,
    `${label}: exactly one system message`,
  );
  // Order is preserved: the head stays the head, every later system message becomes a user message.
  const expectedRoles = full.map((message, index) =>
    message.role === "system" && index > 0 ? "user" : message.role,
  );
  assertEqual(roles(projected), expectedRoles, `${label}: message order preserved`);

  // The demoted text appears exactly once, as a user message at the delta's position.
  const users = projected.filter((message) => message.role === "user");
  assertEqual(users.length, 3, `${label}: two original user messages plus one demoted update`);
  const demoted = users[1];
  assertEqual(typeof demoted.content, "string", `${label}: demoted content is text`);
  assertTrue(
    demoted.content.includes("This message carries an application-level system prompt update."),
    `${label}: demoted text carries the stable notice`,
  );
  if (delta === SECTION_DELTA) {
    assertTrue(
      demoted.content.includes('Updated system prompt section "tools":'),
      `${label}: section delta rendered with the provider framing`,
    );
  }
  assertTrue(
    demoted.content.includes("message_manager"),
    `${label}: demoted text names the added tool`,
  );
  const deltaIndex = full.findIndex(
    (message) => message.role === "system" && message.timestamp === delta.timestamp,
  );
  assertEqual(projected.indexOf(demoted), deltaIndex, `${label}: demoted message stays in place`);

  // Tool semantics: the provider still resolves the same loadout it would have replayed.
  assertEqual(
    resolvedTools(projected),
    resolvedTools(full),
    `${label}: demoted transcript must resolve the same tool list as the raw transcript`,
  );

  // Idempotence: projecting the projection changes nothing.
  const twice = await project(session, projected);
  assertEqual(twice, projected, `${label}: second projection is byte-identical`);

  // A turn that adds no system message only appends a tail.
  const nextTurn = [
    ...structuredClone(full),
    { role: "assistant", ...structuredClone(ASSISTANT_TURN), timestamp: 1_700_000_005_000 },
  ];
  const projectedNext = await project(session, nextTurn);
  assertEqual(
    projectedNext.slice(0, projected.length),
    projected,
    `${label}: unchanged turn keeps the request prefix`,
  );
  assertTrue(projectedNext.length > projected.length, `${label}: the new message was appended`);
  console.log(
    `demoted (${label}): head frozen, update demoted in place, tools preserved, idempotent`,
  );
}

// ---------------------------------------------------------------------------
// 3. Gate: only genuinely collapsing shapes are demoted.
// ---------------------------------------------------------------------------

// The gate resolves exactly like pi-ai: the head collapses unless the model declares
// `supportsMidConvoSystemMessages: true`, and `supportsToolSearch` is not consulted
// (`resolveTranscript(context, getCompat(model).supportsMidConvoSystemMessages)`).
assertEqual(
  resolveCollapsesSystemMessages(COLLAPSING_MODEL),
  true,
  "gate (no mid-convo support declared): the head collapses, so demotion engages",
);
assertEqual(
  resolveCollapsesSystemMessages(MID_CONVO_MODEL),
  false,
  "gate (supportsMidConvoSystemMessages: true): the head does not collapse",
);
assertEqual(
  resolveCollapsesSystemMessages(TOOL_SEARCH_MODEL),
  true,
  "gate (supportsToolSearch: true, mid-convo flag unset): the head still collapses, so demotion engages",
);

const full = transcriptWith(SECTION_DELTA);
for (const [label, session] of [
  ["supportsMidConvoSystemMessages: true", makeSession({ model: MID_CONVO_MODEL })],
  ["request not prepared (undefined)", makeSession({})],
  [
    "forced prompt run",
    makeSession({ model: COLLAPSING_MODEL, forceSystemPrompt: "Forced prompt." }),
  ],
]) {
  const projected = await project(session, full);
  assertEqual(projected, full, `${label}: byte-identical passthrough`);
  console.log(`gate (${label}): passthrough`);
}

// A tool-search model collapses its head too, so it is demoted. The documented trade-off is
// pinned here: its anchored additions are lost, but the tool NAME set delivered top-level under
// the `"additions"` delivery shape is exactly the one the raw transcript resolves.
{
  const session = makeSession({ model: TOOL_SEARCH_MODEL });
  const sessionStart = [
    structuredClone(SESSION_HEAD),
    structuredClone(USER_TURN),
    structuredClone(ASSISTANT_TURN),
  ];
  const startProjection = await project(session, sessionStart);
  const projected = await project(session, full);
  assertEqual(
    resolvedHead(projected),
    resolvedHead(startProjection),
    "gate (supportsToolSearch: true (flag unset)): the demoted head is frozen",
  );
  assertEqual(
    roles(projected).filter((role) => role === "system").length,
    1,
    "gate (supportsToolSearch: true (flag unset)): exactly one system message",
  );
  assertEqual(
    resolveTranscriptTools(projected, "additions").requestTools.map((tool) => tool.name),
    resolveTranscriptTools(full, "additions").requestTools.map((tool) => tool.name),
    "gate (supportsToolSearch: true (flag unset)): the same tool names are still delivered",
  );
  console.log(
    "gate (supportsToolSearch: true (flag unset)): demoted (head frozen, same tool names delivered top-level)",
  );
}

// No system message at all: never inject one.
{
  const session = makeSession({ model: COLLAPSING_MODEL });
  const withoutSystem = [structuredClone(USER_TURN), structuredClone(AFTER_DELTA_USER)];
  const projected = await project(session, withoutSystem);
  assertEqual(projected, withoutSystem, "no system message: unchanged request");
  console.log("gate (no system message): passthrough");
}

// ---------------------------------------------------------------------------
// 4. Aliasing: the frozen head must not share state with the transcript.
// ---------------------------------------------------------------------------
{
  const session = makeSession({ model: COLLAPSING_MODEL });
  const head = structuredClone(SESSION_HEAD);
  head.content = [{ type: "text", text: "You are pi, a coding agent.", textSignature: "original" }];
  const transcript = [head, structuredClone(USER_TURN), structuredClone(ASSISTANT_TURN)];
  await project(session, transcript);
  const frozen = session._systemDemotionState.head;
  assertTrue(frozen.content !== head.content, "capture: the head content array is copied");
  assertTrue(frozen.content[0] !== head.content[0], "capture: the head content blocks are copied");
  // `contentText` ignores `textSignature`, so this in-place mutation keeps the prompt identity: a
  // shared reference would silently change the frozen head on the next request.
  head.content[0].textSignature = "mutated";
  await project(session, transcript);
  assertEqual(
    session._systemDemotionState.head.content[0].textSignature,
    "original",
    "capture: a transcript mutation does not reach the frozen head",
  );
  assertEqual(
    session._systemDemotionState.head,
    frozen,
    "capture: the frozen head is not recaptured",
  );
  console.log("capture (aliasing): a transcript mutation cannot corrupt the frozen head");
}

// ---------------------------------------------------------------------------
// 5. New leading head (compaction / rewind / fork) is adopted, not duplicated.
// ---------------------------------------------------------------------------

{
  const session = makeSession({ model: COLLAPSING_MODEL });
  await project(session, transcriptWith(SECTION_DELTA));
  const compactionHead = {
    ...structuredClone(SESSION_HEAD),
    content: "You are pi, a coding agent.\n\nSummary of the conversation so far.",
    timestamp: 1_700_000_100_000,
  };
  const rewound = [
    structuredClone(compactionHead),
    { role: "user", content: "Continue from the summary.", timestamp: 1_700_000_101_000 },
  ];
  const projected = await project(session, rewound);
  assertEqual(
    resolvedHead(projected),
    getSystemMessageText(compactionHead),
    "new head: adopted as the new frozen head",
  );
  assertEqual(roles(projected), ["system", "user"], "new head: no stale head left behind");
  console.log("lifecycle (new leading head): frozen head recaptured");
}

// ---------------------------------------------------------------------------
// 6. Wiring (textual, because the harness builds its own session object).
// ---------------------------------------------------------------------------

// The constructor must install the projection. This case exists because the bare session above
// calls `_installSystemDemotionProjection()` itself: without this check, deleting the constructor
// call leaves every behavioural case green even though the projection never runs in production.
{
  const artifact = readFileSync(args.agentSession, "utf8");
  const classStart = artifact.indexOf("class AgentSession");
  assertTrue(classStart >= 0, "artifact: no AgentSession class");
  const constructorStart = artifact.indexOf("constructor(config)", classStart);
  assertTrue(constructorStart >= 0, "artifact: no AgentSession constructor");
  const bodyStart = artifact.indexOf("{", constructorStart);
  const regionEnd = artifact.indexOf("_buildRuntime(", bodyStart);
  assertTrue(regionEnd > bodyStart, "artifact: constructor region end not found");
  const constructorRegion = artifact.slice(bodyStart, regionEnd);
  assertTrue(
    constructorRegion.includes("this._installSystemDemotionProjection();"),
    `${args.agentSession}: the constructor does not call this._installSystemDemotionProjection(); the projection is never installed at runtime`,
  );
  console.log("wiring: the built constructor installs the system demotion projection");
}

// The prepared-request wiring is textual too (the harness cannot run prepareRequest).
{
  const patch = readFileSync(resolve(REPO, "patches/pi-system-demotion.patch"), "utf8");
  const stashes =
    patch.match(/this\._requestCollapsesSystemMessages = resolveCollapsesSystemMessages\(/g) ?? [];
  assertEqual(
    stashes.length,
    2,
    "patch: prepareRequest stashes the compat at both routed-model returns",
  );
  console.log("wiring: the patch stashes the collapse decision at both prepareRequest returns");
}

console.log("\nOK: all pi-system-demotion assertions passed");
