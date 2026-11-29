/**
 * Tests for the prompt reduction used by the Pi session namer.
 *
 * Run from the repository root:
 *   node --test --experimental-strip-types tests/pi-session-namer.test.ts
 */

import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { after, test } from "node:test";

import { splitPrompt } from "../configs/home/pi/agent/extensions/session-namer/prompt.ts";

const base = mkdtempSync(join(tmpdir(), "pi-session-namer-test-"));

after(() => {
  rmSync(base, { recursive: true, force: true });
});

function fixture(name: string, contents: string): string {
  const path = join(base, name);
  writeFileSync(path, contents);
  return path;
}

function makeRepo(name: string): string {
  const root = join(base, name);
  mkdirSync(root, { recursive: true });
  execFileSync("git", ["-C", root, "init", "-q", "-b", "main"]);
  execFileSync("git", ["-C", root, "config", "user.email", "test@example.com"]);
  execFileSync("git", ["-C", root, "config", "user.name", "Test"]);
  writeFileSync(join(root, "README.md"), "# test\n");
  execFileSync("git", ["-C", root, "add", "README.md"]);
  execFileSync("git", ["-C", root, "commit", "-q", "-m", "init"]);
  return root;
}

const spec = fixture(
  "SPEC.md",
  [
    "---",
    "status: agreed",
    "---",
    "",
    "# セッション名から SPEC の作業を読む",
    "",
    "## 問題",
    "ファイル参照だけではタイトルが仕様の内容を反映しない．",
    "",
    "## 設計",
    "参照 Markdown の先頭を命名モデルに渡す．",
    "",
    "## 受け入れ条件",
    "- SPEC の作業内容がタイトル生成の入力に含まれる．",
  ].join("\n"),
);

const otherSpec = fixture("other.md", "# Other work\n\nRestore deleted window layouts.\n");
const skill = fixture(
  "SKILL.md",
  [
    "---",
    "name: sail",
    "description: >",
    "  Execute the agreed implementation. Stop on blockers instead of guessing.",
    "  Use when the user hands over work to implement.",
    "---",
    "",
    "# Sail",
    "",
    "MANUAL_SENTINEL: follow the agreement and report evidence.",
  ].join("\n"),
);

function expandedSkill(args: string): string {
  return [
    `<skill name="sail" location="${skill}">`,
    "References are relative to the skill directory.",
    "",
    "MANUAL_SENTINEL: this procedure must not name the session.",
    "</skill>",
    "",
    args,
  ].join("\n");
}

const mainRepo = makeRepo("main-repo");
writeFileSync(join(mainRepo, "SPEC.md"), "# This must not be inferred\n");
const taskRepo = makeRepo("task-repo");
execFileSync("git", ["-C", taskRepo, "checkout", "-q", "-b", "fix/session-title-task-signal"]);
const linkedWorktree = join(base, "linked-task-signal");
execFileSync("git", ["-C", mainRepo, "worktree", "add", "-q", "--detach", linkedWorktree, "HEAD"]);

test("a skill invocation with @SPEC.md names the work in the spec", () => {
  const { request, workflow } = splitPrompt(expandedSkill("@SPEC.md"), base);

  assert.match(request, /セッション名から SPEC の作業を読む/);
  assert.match(request, /参照 Markdown の先頭を命名モデルに渡す/);
  assert.match(request, /タイトル生成の入力に含まれる/);
  assert.doesNotMatch(request, /MANUAL_SENTINEL/);
  assert.equal(workflow, "Execute the agreed implementation.");
  assert.ok([...request].length <= 1_500);
});

test("a bare skill keeps its workflow and uses a descriptive branch as the subject", () => {
  const { request, workflow, task } = splitPrompt(expandedSkill(""), taskRepo);

  assert.equal(request, "");
  assert.equal(workflow, "Execute the agreed implementation.");
  assert.deepEqual(task, { kind: "branch", name: "fix/session-title-task-signal" });
});

test("a bare skill without a repository signal has nothing to name", () => {
  const { request, workflow, task } = splitPrompt(expandedSkill(""), base);

  assert.equal(request, "");
  assert.equal(workflow, "Execute the agreed implementation.");
  assert.equal(task, null);
});

test("a generic branch does not infer a task from SPEC.md or the checkout name", () => {
  assert.equal(splitPrompt(expandedSkill(""), mainRepo).task, null);
});

test("repository fallback works from a subdirectory", () => {
  const nested = join(taskRepo, "nested");
  mkdirSync(nested);

  assert.deepEqual(splitPrompt(expandedSkill(""), nested).task, {
    kind: "branch",
    name: "fix/session-title-task-signal",
  });
});

test("a detached linked worktree does not infer a task from its directory name", () => {
  assert.equal(splitPrompt(expandedSkill(""), linkedWorktree).task, null);
});

test("repository fallback is independent of the invoked skill", () => {
  assert.deepEqual(splitPrompt("", taskRepo).task, {
    kind: "branch",
    name: "fix/session-title-task-signal",
  });
});

test("an explicit request does not consult the repository fallback", () => {
  assert.equal(splitPrompt("Repair the session list", taskRepo).task, null);
});

test("ordinary prompts can combine instructions with a referenced spec", () => {
  const { request, workflow } = splitPrompt("Implement @SPEC.md and keep the API stable.", base);

  assert.match(request, /^Implement @SPEC\.md: /);
  assert.match(request, /セッション名から SPEC の作業を読む/);
  assert.match(request, /keep the API stable\.$/);
  assert.equal(workflow, null);
});

test("references resolve from the session cwd, not the process cwd", () => {
  const nested = join(base, "nested");
  mkdirSync(nested);

  assert.match(splitPrompt("@SPEC.md", base).request, /セッション名から SPEC/);
  assert.equal(splitPrompt("@SPEC.md", nested).request, "@SPEC.md");
});

test("multiple references stay separate and both contribute their contents", () => {
  const { request } = splitPrompt("@SPEC.md @other.md", base);

  assert.match(request, /@SPEC\.md: .* @other\.md: # Other work/);
  assert.match(request, /Restore deleted window layouts/);
});

test("absolute Markdown references are expanded", () => {
  assert.match(splitPrompt(`@${spec}`, base).request, /セッション名から SPEC の作業を読む/);
});

test("BOM and CRLF do not hide the spec contents", () => {
  const path = fixture("crlf.md", "\uFEFF# CRLF task\r\n\r\nRepair the title.\r\n");

  assert.match(splitPrompt(`@${path}`, base).request, /# CRLF task Repair the title\./);
});

test("missing, empty, and non-Markdown references stay as request text", () => {
  fixture("empty.md", "");
  const source = fixture("source.ts", "SECRET_SOURCE_CONTENT");

  for (const reference of ["@missing.md", "@empty.md", `@${source}`]) {
    assert.equal(splitPrompt(reference, base).request, reference);
  }
});

test("directories, binary Markdown, and oversized Markdown are not opened", () => {
  mkdirSync(join(base, "directory.md"));
  fixture("binary.md", "# Binary\n\0hidden");
  fixture("oversized.md", `# Too large\n${"x".repeat(64 * 1024)}`);

  for (const reference of ["@directory.md", "@binary.md", "@oversized.md"]) {
    assert.equal(splitPrompt(reference, base).request, reference);
  }
});

test("inline code and email addresses are not file references", () => {
  const prompt = "Explain `@SPEC.md` and mail user@example.md.";

  assert.equal(splitPrompt(prompt, base).request, prompt);
});

test("the request is capped by code points and keeps the spec's head", () => {
  fixture("long.md", `# Long task\n\n${"あ".repeat(5_000)}END_MARKER`);

  const { request } = splitPrompt("@long.md", base);

  assert.match(request, /^@long\.md: # Long task/);
  assert.doesNotMatch(request, /END_MARKER/);
  assert.equal([...request].length, 1_500);
  assert.ok(request.endsWith("…"));
});

test("an unreadable skill description leaves only the expanded request", () => {
  const prompt = [
    '<skill name="missing" location="/does/not/exist/SKILL.md">',
    "Manual",
    "</skill>",
    "",
    "@SPEC.md",
  ].join("\n");

  const { request, workflow } = splitPrompt(prompt, base);

  assert.match(request, /セッション名から SPEC の作業を読む/);
  assert.equal(workflow, null);
});
