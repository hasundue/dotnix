/**
 * Tests for automatic Pi session names and compact Herdr tab names.
 *
 * Run from the repository root:
 *   node --test --experimental-strip-types tests/pi-session-namer.test.ts
 */

import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, test } from "node:test";

// The extension only needs UUIDs from Pi's runtime package. Stub that import so
// the tests run with Node alone and never require a configured Pi installation.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "@earendil-works/pi-ai") {
      const source = 'export const uuidv7 = () => "00000000-0000-7000-8000-000000000000";';
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

const { default: extension } = await import("../configs/home/pi/agent/extensions/session-namer.ts");

type Handler = (event: { messageType: string; prompt: string }, ctx: any) => void;

type ExecCall = {
  command: string;
  args: string[];
};

type Loaded = {
  handlers: Map<string, Handler>;
  ctx: any;
  state: {
    sessionName: string | undefined;
    label: string;
    completeCalls: number;
    execCalls: ExecCall[];
    getFails: boolean;
    renameFails: boolean;
  };
};

const originalEnv = {
  HERDR_ENV: process.env.HERDR_ENV,
  HERDR_TAB_ID: process.env.HERDR_TAB_ID,
};

function restoreEnv(): void {
  for (const [key, value] of Object.entries(originalEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

afterEach(restoreEnv);

function load(
  response: string | (() => Promise<string>) = JSON.stringify({
    session: "Name Herdr tabs automatically",
    tab: "Name Herdr Tabs",
  }),
  options: {
    label?: string;
    herdr?: boolean;
    tabId?: string;
    mode?: string;
    sessionName?: string;
    model?: boolean;
    auth?: boolean;
    getFails?: boolean;
    renameFails?: boolean;
    onGet?: () => void;
  } = {},
): Loaded {
  if (options.herdr === false) {
    delete process.env.HERDR_ENV;
    delete process.env.HERDR_TAB_ID;
  } else {
    process.env.HERDR_ENV = "1";
    process.env.HERDR_TAB_ID = options.tabId ?? "w1:t1";
  }

  const handlers = new Map<string, Handler>();
  const state = {
    sessionName: options.sessionName,
    label: options.label ?? "1",
    completeCalls: 0,
    execCalls: [] as ExecCall[],
    getFails: options.getFails ?? false,
    renameFails: options.renameFails ?? false,
  };

  const api = {
    on(event: string, handler: Handler) {
      handlers.set(event, handler);
    },
    getSessionName: () => state.sessionName,
    setSessionName: (name: string) => {
      state.sessionName = name;
    },
    async exec(command: string, args: string[]) {
      state.execCalls.push({ command, args });
      if (args[0] !== "tab") throw new Error(`unexpected command: ${args.join(" ")}`);
      if (args[1] === "get") {
        if (state.getFails) throw new Error("Herdr is unavailable");
        options.onGet?.();
        return {
          code: 0,
          stdout: JSON.stringify({ result: { tab: { tab_id: args[2], label: state.label } } }),
          stderr: "",
        };
      }
      if (args[1] === "rename") {
        if (state.renameFails) return { code: 1, stdout: "", stderr: "rename failed" };
        state.label = args[3]!;
        return { code: 0, stdout: "{}", stderr: "" };
      }
      throw new Error(`unexpected command: ${args.join(" ")}`);
    },
  };

  const ctx = {
    mode: options.mode ?? "tui",
    modelRegistry: {
      find: () => (options.model === false ? undefined : {}),
      hasConfiguredAuth: () => options.auth !== false,
      async complete() {
        state.completeCalls += 1;
        const text = typeof response === "function" ? await response() : response;
        return { content: [{ type: "text", text }] };
      },
    },
  };

  extension(api as unknown as Parameters<typeof extension>[0]);
  return { handlers, ctx, state };
}

async function flush(): Promise<void> {
  for (let index = 0; index < 8; index += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}

async function prompt(loaded: Loaded, text = "Name Herdr tabs automatically"): Promise<void> {
  const handler = loaded.handlers.get("before_agent_start");
  assert.ok(handler);
  handler({ messageType: "user", prompt: text }, loaded.ctx);
  await flush();
}

test("one model response names the session and the default Herdr tab", async () => {
  const loaded = load(
    '```json\n{"session":"Name Herdr tabs automatically","tab":"Name Herdr Tabs"}\n```',
  );

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Name Herdr tabs automatically");
  assert.equal(loaded.state.completeCalls, 1);
  assert.deepEqual(loaded.state.execCalls, [
    { command: "herdr", args: ["tab", "get", "w1:t1"] },
    { command: "herdr", args: ["tab", "rename", "w1:t1", "Name Herdr Tabs"] },
  ]);
});

test("a long tab name is reduced to three whole words within 24 characters", async () => {
  const loaded = load(
    JSON.stringify({
      session: "Refactor automatic Herdr tab naming",
      tab: "Refactor Automatic Herdr Tab Naming",
    }),
  );

  await prompt(loaded);

  assert.equal(loaded.state.label, "Refactor Automatic Herdr");
  assert.ok([...loaded.state.label].length <= 24);
  assert.equal(loaded.state.label.split(/\s+/).length, 3);
});

test("a legacy plain-title response still names both surfaces", async () => {
  const loaded = load("Fix CJK Font Weight");

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Fix CJK Font Weight");
  assert.equal(loaded.state.label, "Fix CJK Font");
});

test("a labelled two-line response is accepted", async () => {
  const loaded = load("Session: Add compact tab names\nTab: Add Tab Names");

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Add compact tab names");
  assert.equal(loaded.state.label, "Add Tab Names");
});

test("a malformed JSON response does not become a session name", async () => {
  const loaded = load('{"session":"Broken",');

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, undefined);
  assert.deepEqual(loaded.state.execCalls, []);
});

test("a user-defined tab label is never overwritten", async () => {
  const loaded = load(undefined, { label: "Release review" });

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Name Herdr tabs automatically");
  assert.equal(loaded.state.label, "Release review");
  assert.deepEqual(loaded.state.execCalls, [{ command: "herdr", args: ["tab", "get", "w1:t1"] }]);
});

test("a numeric tab label is treated as the default", async () => {
  const loaded = load(undefined, { label: "12" });

  await prompt(loaded);

  assert.equal(loaded.state.label, "Name Herdr Tabs");
});

test("sessions outside Herdr only receive a session name", async () => {
  const loaded = load(undefined, { herdr: false });

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Name Herdr tabs automatically");
  assert.deepEqual(loaded.state.execCalls, []);
});

test("a missing Herdr tab ID leaves the tab untouched", async () => {
  const loaded = load(undefined, { tabId: "" });

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Name Herdr tabs automatically");
  assert.deepEqual(loaded.state.execCalls, []);
});

test("a Herdr lookup failure does not prevent the session name", async () => {
  const loaded = load(undefined, { getFails: true });

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Name Herdr tabs automatically");
  assert.equal(loaded.state.label, "1");
});

test("a Herdr rename failure does not fail or undo the session name", async () => {
  const loaded = load(undefined, { renameFails: true });

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Name Herdr tabs automatically");
  assert.equal(loaded.state.label, "1");
});

test("an existing session name suppresses the model call and tab rename", async () => {
  const loaded = load(undefined, { sessionName: "Manual session name" });

  await prompt(loaded);

  assert.equal(loaded.state.completeCalls, 0);
  assert.deepEqual(loaded.state.execCalls, []);
  assert.equal(loaded.state.sessionName, "Manual session name");
});

test("a manual rename while the request is in flight suppresses both writes", async () => {
  let release!: (value: string) => void;
  const response = new Promise<string>((resolve) => {
    release = resolve;
  });
  const loaded = load(() => response);

  const handler = loaded.handlers.get("before_agent_start");
  assert.ok(handler);
  handler({ messageType: "user", prompt: "Name this task" }, loaded.ctx);
  await flush();
  assert.equal(loaded.state.completeCalls, 1);

  loaded.state.sessionName = "Manual session name";
  release(JSON.stringify({ session: "Generated session name", tab: "Generated Tab" }));
  await flush();

  assert.equal(loaded.state.sessionName, "Manual session name");
  assert.equal(loaded.state.label, "1");
  assert.deepEqual(loaded.state.execCalls, []);
});

test("a manual rename during the Herdr lookup suppresses the tab write", async () => {
  let loaded!: Loaded;
  loaded = load(undefined, {
    onGet: () => {
      loaded.state.sessionName = "Manual session name";
    },
  });

  await prompt(loaded);

  assert.equal(loaded.state.sessionName, "Manual session name");
  assert.equal(loaded.state.label, "1");
  assert.deepEqual(loaded.state.execCalls, [{ command: "herdr", args: ["tab", "get", "w1:t1"] }]);
});

test("only the first prompt in a session runtime triggers naming", async () => {
  const loaded = load();

  await prompt(loaded, "First request");
  await prompt(loaded, "Second request");

  assert.equal(loaded.state.completeCalls, 1);
  assert.equal(loaded.state.execCalls.length, 2);
});

test("print and JSON modes do not trigger naming", async () => {
  for (const mode of ["print", "json"]) {
    const loaded = load(undefined, { mode });
    await prompt(loaded);
    assert.equal(loaded.state.completeCalls, 0);
    assert.deepEqual(loaded.state.execCalls, []);
  }
});

test("a missing model or authentication leaves both names untouched", async () => {
  for (const options of [{ model: false }, { auth: false }]) {
    const loaded = load(undefined, options);
    await prompt(loaded);
    assert.equal(loaded.state.completeCalls, 0);
    assert.equal(loaded.state.sessionName, undefined);
    assert.deepEqual(loaded.state.execCalls, []);
  }
});
