/**
 * Tests for the Herdr worktree handoff copy. The fixtures are real session
 * JSONL files and real job/copy files, so the event ordering, the copied
 * tool-result pair, and the failure cleanup are exercised rather than stubbed.
 *
 * Run from the repository root:
 *   node --test --experimental-strip-types tests/pi-herdr-worktree-handoff.test.ts
 */

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire, registerHooks } from "node:module";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { pathToFileURL } from "node:url";

const realHome = homedir();
const piPackageDir = process.env.PI_PACKAGE_DIR ?? join(realHome, ".local/share/pi/package");
const requireFromPi = createRequire(join(piPackageDir, "package.json"));
const resolvedPackages = {
  typebox: requireFromPi.resolve("typebox"),
  piTui: requireFromPi.resolve("@earendil-works/pi-tui"),
};

// Pi maps these package imports for extensions at runtime. Point Node at the
// installed package as well so the tests exercise the same public store API.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@earendil-works/pi-coding-agent") {
      return nextResolve(pathToFileURL(join(piPackageDir, "dist/index.js")).href, context);
    }
    if (specifier === "typebox") {
      return nextResolve(pathToFileURL(resolvedPackages.typebox).href, context);
    }
    if (specifier === "@earendil-works/pi-tui") {
      return nextResolve(pathToFileURL(resolvedPackages.piTui).href, context);
    }
    return nextResolve(specifier, context);
  },
});

const base = mkdtempSync(join(tmpdir(), "pi-herdr-worktree-handoff-test-"));
const baseHome = join(base, "home");
const baseAgentDir = join(base, "agent");
process.env.HOME = baseHome;
process.env.PI_CODING_AGENT_DIR = baseAgentDir;
process.env.HERDR_ENV = "1";
process.env.HERDR_PANE_ID = "p1";
mkdirSync(baseHome, { recursive: true });
mkdirSync(baseAgentDir, { recursive: true });

after(() => {
  rmSync(base, { recursive: true, force: true });
  delete process.env.HERDR_ENV;
  delete process.env.HERDR_PANE_ID;
});

const { SessionManager, parseSessionEntries } = await import("@earendil-works/pi-coding-agent");
const { default: extension } =
  await import("../configs/home/pi/agent/extensions/herdr-worktree/index.ts");
const {
  HANDOFF_DONE_TYPE,
  HANDOFF_METADATA_TYPE,
  HANDOFF_PLUGIN,
  MOVE_TOOL,
  handoffArgs,
  renderMoveResult,
} = await import("../configs/home/pi/agent/extensions/herdr-worktree/common.ts");

// ── Fixtures ────────────────────────────────────────────────────────────────

type Fixture = {
  sourceCwd: string;
  destinationCwd: string;
  sourceFile: string;
  destinationSessionDir: string;
  stateDir: string;
  toolCallId: string;
  manager: any;
  ctx: any;
  tool: any;
  turnEnd: (event: any, ctx: any) => Promise<void>;
  warnings: string[];
  failInvoke: boolean;
  sourceAgentName?: string;
};

let nextFixture = 0;

function makeFixture(): Fixture {
  const dir = join(base, `fixture-${nextFixture++}`);
  const sourceCwd = join(dir, "source");
  const destinationCwd = join(dir, "destination");
  const home = join(dir, "home");
  mkdirSync(sourceCwd, { recursive: true });
  mkdirSync(destinationCwd, { recursive: true });
  mkdirSync(home, { recursive: true });
  process.env.HOME = home;

  const manager = SessionManager.create(sourceCwd);
  const sourceFile = manager.getSessionFile();
  assert.ok(sourceFile);
  const toolCallId = `call-${nextFixture}`;
  manager.appendMessage({
    role: "assistant",
    content: [{ type: "toolCall", id: toolCallId, name: MOVE_TOOL, arguments: {} }],
  } as any);

  const destinationSessionDir = SessionManager.create(destinationCwd).getSessionDir();
  const stateDir = join(home, ".local/state/herdr/plugins", HANDOFF_PLUGIN);
  const warnings: string[] = [];

  const fixture: Fixture = {
    sourceCwd,
    destinationCwd,
    sourceFile,
    destinationSessionDir,
    stateDir,
    toolCallId,
    manager,
    ctx: undefined,
    tool: undefined,
    turnEnd: undefined as any,
    warnings,
    failInvoke: false,
    sourceAgentName: undefined,
  };

  const ctx = {
    cwd: sourceCwd,
    signal: undefined,
    sessionManager: {
      getSessionFile: () => manager.getSessionFile(),
      getBranch: () => manager.getBranch(),
    },
    ui: {
      notify: (message: string, type: string) => warnings.push(`${type}: ${message}`),
    },
  };
  fixture.ctx = ctx;

  const handlers = new Map<string, ((event: any, ctx: any) => Promise<void>)[]>();
  const tools = new Map<string, any>();
  const pi = {
    on(event: string, handler: (event: any, ctx: any) => Promise<void>) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
    },
    registerTool(tool: any) {
      tools.set(tool.name, tool);
    },
    appendEntry(customType: string, data: any) {
      manager.appendCustomEntry(customType, data);
    },
    async exec(command: string, args: string[]) {
      try {
        return {
          code: 0,
          stdout: JSON.stringify(herdrResponse(args.join(" "), fixture)),
          stderr: "",
        };
      } catch (error) {
        return {
          code: 1,
          stdout: "",
          stderr: error instanceof Error ? error.message : String(error),
        };
      }
    },
  };

  extension(pi as any);
  const tool = tools.get(MOVE_TOOL);
  assert.ok(tool, "the extension registered the move tool");
  const turnEnd = handlers.get("turn_end")?.[0];
  assert.ok(turnEnd, "the extension registered a turn_end handler");
  fixture.tool = tool;
  fixture.turnEnd = turnEnd;
  return fixture;
}

function herdrResponse(key: string, fixture: Fixture): any {
  if (key === "pane get p1") {
    return { result: { pane: { agent_session: { value: "/session" }, workspace_id: "w1" } } };
  }
  if (key === "workspace get w1") {
    return { result: { workspace: { worktree: { repo_root: fixture.sourceCwd } } } };
  }
  if (key === `worktree list --cwd ${fixture.sourceCwd}`) {
    return {
      result: {
        worktrees: [
          { path: fixture.sourceCwd, is_linked_worktree: false, branch: "main" },
          { path: fixture.destinationCwd, is_linked_worktree: true, branch: "feature" },
        ],
      },
    };
  }
  if (
    key === `worktree open --cwd ${fixture.sourceCwd} --path ${fixture.destinationCwd} --no-focus`
  ) {
    return {
      result: {
        workspace: { workspace_id: "w2" },
        tab: { tab_id: "t2" },
        root_pane: { pane_id: "p2" },
        worktree: {
          path: fixture.destinationCwd,
          checkout_path: fixture.destinationCwd,
          branch: "feature",
        },
      },
    };
  }
  if (key === "agent get p1") {
    return fixture.sourceAgentName
      ? { result: { agent: { name: fixture.sourceAgentName, pane_id: "p1" } } }
      : {};
  }
  if (key === "agent get p2") return {};
  if (key === "pane get p2") return { result: { pane: {} } };
  if (key === "plugin action invoke handoff --plugin local.worktree-handoff") {
    if (fixture.failInvoke) throw new Error("handoff plugin failed");
    return { result: { ok: true } };
  }
  throw new Error(`unexpected herdr command: ${key}`);
}

async function runMove(fixture: Fixture) {
  const result = await fixture.tool.execute(
    fixture.toolCallId,
    { branch: "feature" },
    undefined,
    () => undefined,
    fixture.ctx,
  );
  assert.ok(!result.isError, `the move failed: ${result.content?.[0]?.text ?? ""}`);
  const message = {
    role: "toolResult",
    toolCallId: fixture.toolCallId,
    toolName: MOVE_TOOL,
    content: result.content,
    details: result.details,
    isError: false,
    timestamp: Date.now(),
  };
  fixture.manager.appendMessage(message as any);
  return { result, message };
}

function files(dir: string, pattern: RegExp): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((name) => pattern.test(name));
}

function persistedCustom(path: string, customType: string): any[] {
  return parseSessionEntries(readFileSync(path, "utf8")).filter(
    (entry) => entry.type === "custom" && entry.customType === customType,
  );
}

// ── Tests ───────────────────────────────────────────────────────────────────

// The extension reads HOME when it publishes a job, so tests share that process
// state. Run them one at a time and give each fixture its own home.
let testQueue = Promise.resolve();
function serialTest(name: string, fn: () => Promise<void> | void) {
  test(name, async () => {
    const previous = testQueue;
    let release!: () => void;
    testQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;
    try {
      await fn();
    } finally {
      release();
    }
  });
}

serialTest("the move result is not published before turn_end", async () => {
  const fixture = makeFixture();
  const { result } = await runMove(fixture);

  assert.equal(files(fixture.destinationSessionDir, /\.jsonl$/).length, 0);
  assert.equal(files(fixture.stateDir, /^handoff-.*\.json$/).length, 0);
  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_METADATA_TYPE).length, 0);
  assert.equal(result.details.destination, fixture.destinationCwd);
  assert.equal(result.details.rootPaneId, "p2");
  assert.equal(result.details.oldPaneId, "p1");
  assert.equal(typeof result.details.agent, "string");
  assert.match(result.details.agent, /^feature-[a-z0-9]{5}$/);
  const text = result.content.map((part: any) => part.text ?? "").join("");
  assert.match(text, /Prepared/);
  assert.doesNotMatch(text, /Queued/);
});

serialTest("the destination inherits the source agent name", async () => {
  const fixture = makeFixture();
  fixture.sourceAgentName = "lead-worktree-move";
  const { result, message } = await runMove(fixture);

  assert.equal(result.details.agent, "lead-worktree-move");
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);

  assert.deepEqual(fixture.warnings, []);
  const jobs = files(fixture.stateDir, /^handoff-.*\.json$/);
  assert.equal(jobs.length, 1);
  assert.match(jobs[0], /-lead-worktree-move\.json$/);
  const job = JSON.parse(readFileSync(join(fixture.stateDir, jobs[0]), "utf8"));
  assert.equal(job.agent, "lead-worktree-move");
  assert.equal(job.oldPane, "p1");
});

serialTest("a source agent without a name gets a generated one", async () => {
  const fixture = makeFixture();
  const { result, message } = await runMove(fixture);

  assert.match(result.details.agent, /^feature-[a-z0-9]{5}$/);
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);

  assert.deepEqual(fixture.warnings, []);
  const jobs = files(fixture.stateDir, /^handoff-.*\.json$/);
  assert.equal(jobs.length, 1);
  const job = JSON.parse(readFileSync(join(fixture.stateDir, jobs[0]), "utf8"));
  assert.equal(job.agent, result.details.agent);
});

serialTest("turn_end copies the persisted result and queues one job", async () => {
  const fixture = makeFixture();
  const { result, message } = await runMove(fixture);
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);

  assert.deepEqual(fixture.warnings, []);
  const metadata = persistedCustom(fixture.sourceFile, HANDOFF_METADATA_TYPE);
  assert.equal(metadata.length, 1);
  assert.equal(metadata[0].data.handoffId, fixture.toolCallId);
  assert.equal(metadata[0].data.sourcePaneId, "p1");
  assert.equal(metadata[0].data.destinationPaneId, "p2");
  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_DONE_TYPE).length, 0);

  const copies = files(fixture.destinationSessionDir, /\.jsonl$/);
  assert.equal(copies.length, 1);
  const copyFile = join(fixture.destinationSessionDir, copies[0]);
  const copyEntries = parseSessionEntries(readFileSync(copyFile, "utf8"));
  const copyHeader = copyEntries.find((entry) => entry.type === "session") as any;
  assert.equal(copyHeader.cwd, fixture.destinationCwd);
  assert.equal(copyHeader.parentSession, fixture.sourceFile);
  const toolResults = copyEntries.filter(
    (entry) => entry.type === "message" && entry.message.role === "toolResult",
  ) as any[];
  assert.equal(toolResults.length, 1);
  assert.equal(toolResults[0].message.toolCallId, fixture.toolCallId);
  assert.equal(toolResults[0].message.toolName, MOVE_TOOL);
  assert.equal(toolResults[0].message.isError, false);
  assert.equal(
    copyEntries.filter(
      (entry) => entry.type === "custom" && entry.customType === HANDOFF_METADATA_TYPE,
    ).length,
    1,
  );

  const jobs = files(fixture.stateDir, /^handoff-.*\.json$/);
  assert.equal(jobs.length, 1);
  const job = JSON.parse(readFileSync(join(fixture.stateDir, jobs[0]), "utf8"));
  assert.equal(job.agent, result.details.agent);
  assert.equal(job.pane, "p2");
  assert.equal(job.oldPane, "p1");
  assert.equal(job.session, copyFile);
  assert.ok(job.extraArgs.some((arg: string) => arg.endsWith("handoff.ts")));
});

serialTest("a duplicate turn_end is idempotent", async () => {
  const fixture = makeFixture();
  const { message } = await runMove(fixture);
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);

  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_METADATA_TYPE).length, 1);
  assert.equal(files(fixture.destinationSessionDir, /\.jsonl$/).length, 1);
  assert.equal(files(fixture.stateDir, /^handoff-.*\.json$/).length, 1);
  assert.deepEqual(fixture.warnings, []);
});

serialTest("an error move result does not hand off", async () => {
  const fixture = makeFixture();
  const message = {
    role: "toolResult",
    toolCallId: fixture.toolCallId,
    toolName: MOVE_TOOL,
    content: [{ type: "text", text: "move failed" }],
    details: {},
    isError: true,
    timestamp: Date.now(),
  };
  fixture.manager.appendMessage(message as any);
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);

  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_METADATA_TYPE).length, 0);
  assert.equal(files(fixture.destinationSessionDir, /\.jsonl$/).length, 0);
  assert.equal(files(fixture.stateDir, /^handoff-.*\.json$/).length, 0);
});

serialTest("an unrelated tool result does not hand off", async () => {
  const fixture = makeFixture();
  const message = {
    role: "toolResult",
    toolCallId: "other-call",
    toolName: "read",
    content: [{ type: "text", text: "file contents" }],
    details: {},
    isError: false,
    timestamp: Date.now(),
  };
  fixture.manager.appendMessage(message as any);
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);

  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_METADATA_TYPE).length, 0);
  assert.equal(files(fixture.destinationSessionDir, /\.jsonl$/).length, 0);
  assert.equal(files(fixture.stateDir, /^handoff-.*\.json$/).length, 0);
});

serialTest("multiple successful move results do not hand off", async () => {
  const fixture = makeFixture();
  const { message } = await runMove(fixture);
  const second = { ...message, toolCallId: "another-call" };
  await fixture.turnEnd({ toolResults: [message, second] }, fixture.ctx);

  assert.equal(fixture.warnings.length, 1);
  assert.match(fixture.warnings[0], /Multiple successful/);
  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_METADATA_TYPE).length, 0);
  assert.equal(files(fixture.destinationSessionDir, /\.jsonl$/).length, 0);
  assert.equal(files(fixture.stateDir, /^handoff-.*\.json$/).length, 0);
});

serialTest("the handoff aborts when the source has no move result", async () => {
  const fixture = makeFixture();
  const { message } = await runMove(fixture);

  const lines = readFileSync(fixture.sourceFile, "utf8").split("\n").filter(Boolean);
  const kept = lines.filter((line) => {
    const entry = JSON.parse(line);
    return !(
      entry.type === "message" &&
      entry.message.role === "toolResult" &&
      entry.message.toolCallId === fixture.toolCallId
    );
  });
  writeFileSync(fixture.sourceFile, `${kept.join("\n")}\n`);
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);

  assert.equal(fixture.warnings.length, 1);
  assert.match(fixture.warnings[0], /no successful/);
  assert.match(fixture.warnings[0], /Worktree handoff failed/);
  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_METADATA_TYPE).length, 1);
  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_DONE_TYPE).length, 1);
  assert.equal(files(fixture.destinationSessionDir, /\.jsonl$/).length, 0);
  assert.equal(files(fixture.stateDir, /^handoff-.*\.json$/).length, 0);
});

serialTest("a plugin failure leaves the source clean", async () => {
  const fixture = makeFixture();
  const { message } = await runMove(fixture);
  fixture.failInvoke = true;
  await fixture.turnEnd({ toolResults: [message] }, fixture.ctx);

  assert.equal(fixture.warnings.length, 1);
  assert.match(fixture.warnings[0], /Worktree handoff failed/);
  assert.match(fixture.warnings[0], /handoff plugin failed/);
  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_METADATA_TYPE).length, 1);
  assert.equal(persistedCustom(fixture.sourceFile, HANDOFF_DONE_TYPE).length, 1);
  assert.equal(files(fixture.destinationSessionDir, /\.jsonl$/).length, 0);
  assert.equal(files(fixture.stateDir, /^handoff-.*\.json$/).length, 0);
  assert.equal(files(fixture.stateDir, /^\.handoff-.*\.tmp$/).length, 0);
});

serialTest("handoff args mirror the activated extensions from the runtime location", () => {
  // One shape for every source: no installed configuration, just the explicit
  // set the source runs. The state extension comes from the test's own agent
  // directory (PI_CODING_AGENT_DIR), the rest from the checkout under review.
  mkdirSync(join(baseAgentDir, "extensions"), { recursive: true });
  writeFileSync(
    join(baseAgentDir, "extensions/herdr-agent-state.ts"),
    "export default () => {};\n",
  );
  const args = handoffArgs();
  assert.equal(args[0], "--no-extensions");
  // Structural pin on the unified shape: exactly one `--no-extensions`,
  // every `-e` carries a path, no duplicates, handoff handler loads last.
  assert.equal(args.filter((arg) => arg === "--no-extensions").length, 1);
  const values = args.filter((arg) => arg !== "-e" && arg !== "--no-extensions");
  assert.equal(args.filter((arg) => arg === "-e").length, values.length);
  assert.equal(new Set(values).size, values.length);
  for (const value of values) assert.ok(value.length > 0);
  const paths = args.filter((arg) => arg !== "-e" && arg !== "--no-extensions");
  assert.ok(paths.includes(join(baseAgentDir, "extensions/herdr-agent-state.ts")));
  for (const builtin of [
    "builtin:codemode",
    "builtin:tool-search",
    "builtin:mcp",
    "builtin:llama.cpp",
  ]) {
    assert.ok(paths.includes(builtin), `missing ${builtin}`);
  }
  for (const relative of [
    join("extensions", "cwd", "index.ts"),
    join("extensions", "session-namer", "index.ts"),
    join("extensions", "sleep-inhibitor", "index.ts"),
    join("extensions", "worktree-trust", "index.ts"),
    join("herdr-worktree", "index.ts"),
  ]) {
    assert.ok(
      args.some((arg) => arg.endsWith(relative)),
      `missing ${relative}`,
    );
  }
  // The destination-only handler loads last and exactly once.
  assert.equal(args[args.length - 2], "-e");
  assert.ok(args[args.length - 1].endsWith(join("herdr-worktree", "handoff.ts")));
  assert.equal(args.filter((arg) => arg.endsWith(join("herdr-worktree", "handoff.ts"))).length, 1);
});

serialTest("handoff args mirror installed package extensions", () => {
  const herdsmanDir = join(baseAgentDir, "npm/node_modules/pi-herdsman");
  const ketchDir = join(baseAgentDir, "git/github.com/1broseidon/ketch");
  mkdirSync(herdsmanDir, { recursive: true });
  mkdirSync(ketchDir, { recursive: true });
  try {
    const args = handoffArgs();
    assert.ok(args.includes(herdsmanDir), "missing pi-herdsman package path");
    assert.ok(args.includes(ketchDir), "missing ketch git package path");
  } finally {
    rmSync(join(baseAgentDir, "npm"), { recursive: true, force: true });
    rmSync(join(baseAgentDir, "git"), { recursive: true, force: true });
  }
  // Absent gracefully when the source agent dir has no installed packages
  // (e.g. a fresh trial before pi's first package install).
  const args = handoffArgs();
  assert.ok(!args.some((arg) => arg.includes("node_modules") || arg.includes("/git/")));
  assert.equal(args[0], "--no-extensions");
});

serialTest("the expanded renderer says Prepared", () => {
  const theme = { fg: (_color: string, text: string) => text };
  const rendered = renderMoveResult(
    {
      content: [{ type: "text", text: "Opened worktree. Prepared the handoff." }],
      details: { destination: "/tmp/target", rootPaneId: "p2", oldPaneId: "p1" },
      isError: false,
    } as any,
    { expanded: true, isPartial: false } as any,
    theme as any,
    {} as any,
  );
  const text = rendered.render(120).join("\n");
  assert.match(text, /Prepared move to \/tmp\/target in pane p2 from p1\./);
  assert.doesNotMatch(text, /Queued/);
});
