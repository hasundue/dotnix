/** Prompt reduction for session naming. */

import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";

import { repositoryTaskSignal, type RepositoryTaskSignal } from "./task-signal.ts";

/** A request is a title, not a document; its head is what names the work. */
const MAX_REQUEST_CHARS = 1_500;

/** A skill description is a routing hint; only its first sentence is the work. */
const MAX_WORKFLOW_CHARS = 240;

/** A title needs the head of a spec, not an unbounded file read. */
const MAX_REFERENCED_FILE_BYTES = 64 * 1024;

const MARKDOWN_FILE = /\.(?:md|markdown)$/i;
const FILE_REFERENCE = /(^|\s)@([^\s]+)/g;

/**
 * `/skill:name args` reaches `before_agent_start` already expanded — the whole
 * SKILL.md body inside a `<skill>` block, the user's arguments after it, and no
 * other marker of the invocation. The body is a manual, so truncating the
 * expanded prompt can name the procedure instead of the task and leave the
 * user's arguments outside the window. The block is therefore split rather
 * than truncated: `location` is read for the skill's description, the text
 * after `</skill>` is the request, and the body is dropped.
 */
const SKILL_BLOCK =
  /^<skill name="[^"]+" location="([^"]*)">\r?\n[\s\S]*?\r?\n<\/skill>(?:\r?\n\r?\n?([\s\S]*))?$/;

export interface NamingPrompt {
  request: string;
  workflow: string | null;
  task: RepositoryTaskSignal | null;
}

/** Reduce a prompt to its request, workflow, and fallback repository signal. */
export function splitPrompt(prompt: string, cwd: string): NamingPrompt {
  const block = prompt.trim().match(SKILL_BLOCK);
  const request = expandMarkdownReferences(block === null ? prompt : (block[2] ?? ""), cwd);
  return {
    request,
    workflow: block === null ? null : describe(block[1] ?? ""),
    task: request === "" ? repositoryTaskSignal(cwd) : null,
  };
}

/**
 * Interactive Pi leaves `@file` references as text. A request such as
 * `/skill:sail @SPEC.md` therefore names a path unless the spec is read here.
 * Only Markdown is opened: a title needs a written task, not arbitrary files
 * that happen to be mentioned. Unreadable references stay in the request.
 */
function expandMarkdownReferences(text: string, cwd: string): string {
  const limit = MAX_REQUEST_CHARS + 1;
  let output = "";
  let length = 0;
  let end = 0;

  function append(part: string): void {
    const characters = [...part];
    const count = Math.min(characters.length, limit - length);
    if (count <= 0) return;
    output += characters.slice(0, count).join("");
    length += count;
  }

  for (const match of text.matchAll(FILE_REFERENCE)) {
    const index = match.index;
    append(collapse(text.slice(end, index)));
    append(` ${collapse(match[0])}`);

    const reference = match[2]!;
    const content = readMarkdown(reference, cwd, limit - length - 2);
    if (content !== null) {
      append(": ");
      append(content);
    }

    end = index + match[0].length;
    if (length >= limit) break;
  }

  append(collapse(text.slice(end)));
  output = collapse(output);
  return clamp(output, MAX_REQUEST_CHARS);
}

/** Read a bounded, textual Markdown file relative to the session directory. */
function readMarkdown(reference: string, cwd: string, maxChars: number): string | null {
  if (!MARKDOWN_FILE.test(reference) || maxChars <= 0) return null;

  const path = reference.startsWith("~/")
    ? resolve(homedir(), reference.slice(2))
    : resolve(cwd, reference);

  try {
    const stat = statSync(path);
    if (!stat.isFile() || stat.size === 0 || stat.size > MAX_REFERENCED_FILE_BYTES) return null;

    const raw = readFileSync(path, "utf-8").replace(/^\uFEFF/, "");
    if (raw.includes("\0")) return null;
    return clamp(collapse(raw), maxChars);
  } catch {
    return null;
  }
}

/**
 * The skill's own description, which states what the skill does and when it
 * applies — everything the codename (`sail`, `keel`, `ketch`) does not say,
 * and nothing that would become a session name on its own.
 *
 * Read from the file rather than the system prompt: `<available_skills>`
 * omits skills with `disable-model-invocation`, which still expand here.
 */
function describe(location: string): string | null {
  let raw: string;
  try {
    raw = readFileSync(location, "utf-8");
  } catch {
    return null;
  }

  const frontmatter = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/)?.[1];
  if (frontmatter === undefined) return null;

  const lines = frontmatter.split(/\r?\n/);
  const start = lines.findIndex((line) => /^description\s*:/.test(line));
  if (start === -1) return null;

  // A description is a YAML scalar: folded (`>`), literal (`|`), plain, or
  // quoted, continuing over an indented block and ending at the next key.
  const value = [lines[start]!.replace(/^description\s*:/, "")];
  for (const line of lines.slice(start + 1)) {
    if (/^\S/.test(line)) break;
    value.push(line);
  }
  const text = value
    .join(" ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[>|][-+]?\s*/, "")
    .replace(/^["']|["']$/g, "");
  if (text === "") return null;

  const sentence = text.match(/^.*?[.。](?=\s|$)/)?.[0] ?? text;
  return clamp(sentence, MAX_WORKFLOW_CHARS);
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** Cut to `max` characters, counting code points, and say that it was cut. */
export function clamp(text: string, max: number): string {
  const characters = [...text];
  if (characters.length <= max) return text;
  return `${characters.slice(0, max - 1).join("")}…`;
}
