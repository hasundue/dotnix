/** Repository-derived task signals for session naming. */

import { execFileSync } from "node:child_process";

const MAX_SIGNAL_CHARS = 240;
const GENERIC_NAMES = new Set([
  "main",
  "master",
  "trunk",
  "develop",
  "development",
  "head",
  "worktree",
]);

export type RepositoryTaskSignal = { kind: "branch"; name: string };

/**
 * A descriptive branch names the work even when a skill has no arguments. A
 * generic or detached branch provides no task signal; checkout directory names
 * are user-chosen paths and do not name the work reliably.
 */
export function repositoryTaskSignal(cwd: string): RepositoryTaskSignal | null {
  try {
    const branch = git(cwd, ["rev-parse", "--abbrev-ref", "HEAD"]);
    return isGeneric(branch) ? null : { kind: "branch", name: limit(branch) };
  } catch {
    return null;
  }
}

function git(cwd: string, args: string[]): string {
  return execFileSync("git", ["-C", cwd, ...args], {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}

function isGeneric(name: string): boolean {
  return name === "" || GENERIC_NAMES.has(name.toLowerCase());
}

function limit(name: string): string {
  return [...name].slice(0, MAX_SIGNAL_CHARS).join("");
}
