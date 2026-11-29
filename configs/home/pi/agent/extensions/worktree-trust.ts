/**
 * Worktree trust — inherit a trusted checkout's decision for its linked worktrees.
 *
 * A linked worktree is a different path, so Pi's trust store, which is keyed
 * by path, never matches it and Pi asks for trust on first start even when
 * the checkout it was cut from is already trusted. This user extension runs
 * before project-local resources load and answers Pi's `project_trust` event
 * from the saved store instead.
 *
 * The rule is narrow: trust is granted only when the target is a Git linked
 * worktree and the store holds an explicit `true` for a different, existing
 * checkout root of the same Git repository. Anything else — an unrelated
 * repository, an independent clone, a parent-directory entry, no saved
 * approval at all — stays `undecided` so Pi's normal flow (saved decisions,
 * then the prompt or `defaultProjectTrust`) decides. A saved decision that
 * already applies to the target, including an explicit denial, is never
 * overridden.
 *
 * The answer is process-local: the extension never asks Pi to remember it, so
 * Pi writes no entry for the worktree and the store holds only decisions the
 * user made themselves. A decision Pi saved for the target — as it does when
 * the user answers its prompt there — still takes precedence below.
 *
 * Errors defer rather than decide: a failed Git identification or an
 * unreadable trust store leaves the question to Pi. Set
 * `PI_WORKTREE_TRUST_DEBUG=1` to see each decision and its reason on stderr;
 * these lines appear before the TUI starts at startup, and may interleave
 * with the TUI when trust is resolved again later in the session.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ProjectTrustStore,
  type ExtensionAPI,
  type ProjectTrustEventResult,
} from "@earendil-works/pi-coding-agent";

/** Resolve, then follow symlinks when the path exists, like Pi does. */
export function canonicalizePath(path: string): string {
  const absolute = resolve(path);
  return existsSync(absolute) ? realpathSync(absolute) : absolute;
}

function pathsEqual(a: string, b: string): boolean {
  return canonicalizePath(a) === canonicalizePath(b);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Match the path normalization ProjectTrustStore applies to its agent dir. */
function resolveAgentDir(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  if (path.startsWith("file://")) return fileURLToPath(path);
  return resolve(path);
}

// ── Trust store ─────────────────────────────────────────────────────────────

/** Explicit approval paths; Pi validates the same store through getEntry(). */
function approvedRoots(trustPath: string): string[] {
  if (!existsSync(trustPath)) return [];
  const parsed: unknown = JSON.parse(readFileSync(trustPath, "utf-8").replace(/^\uFEFF/, ""));
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Invalid trust store ${trustPath}: expected an object`);
  }
  const entries = Object.entries(parsed);
  if (entries.some(([, value]) => value !== true && value !== false && value !== null)) {
    throw new Error(`Invalid trust store ${trustPath}: decisions must be true, false, or null`);
  }
  return entries.filter(([, value]) => value === true).map(([root]) => canonicalizePath(root));
}

// ── Git identification ──────────────────────────────────────────────────────

export interface WorktreeInfo {
  /** The checkout root. */
  toplevel: string;
  /** This checkout's git directory; per-worktree for a linked worktree. */
  gitDir: string;
  /** The repository-wide git directory shared by every worktree. */
  commonDir: string;
}

/** A checkout, or why Git could not describe one. */
export type WorktreeInspection = { info: WorktreeInfo } | { error: string };

function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf-8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

/** Collapse a multi-line message into one line for a debug trace. */
function oneLine(message: string): string {
  return message.replace(/\s+/g, " ").trim();
}

/** Prefer Git's stderr over execFileSync's command echo. */
function gitError(error: unknown): string {
  if (typeof error === "object" && error !== null && "stderr" in error) {
    const value = error.stderr;
    if (value !== undefined && value !== null) {
      const stderr = String(value).trim();
      if (stderr) return oneLine(stderr);
    }
  }
  return oneLine(errorMessage(error));
}

/** Describe the checkout containing `dir`, keeping the failure reason. */
export function inspectWorktree(dir: string): WorktreeInspection {
  try {
    const [inside, toplevel, gitDir, commonDir] = git(dir, [
      "rev-parse",
      "--is-inside-work-tree",
      "--show-toplevel",
      "--absolute-git-dir",
      "--git-common-dir",
    ]).split("\n");
    if (inside !== "true" || !toplevel || !gitDir || !commonDir) {
      return { error: `${dir} is not inside a Git work tree` };
    }
    return {
      info: {
        toplevel: canonicalizePath(toplevel),
        gitDir: canonicalizePath(gitDir),
        commonDir: canonicalizePath(resolve(dir, commonDir)),
      },
    };
  } catch (error) {
    const message = gitError(error);
    if (message.includes("this operation must be run in a work tree")) {
      return { error: `${dir} is not inside a Git work tree` };
    }
    return { error: `Git could not identify ${dir}: ${message}` };
  }
}

/** Describe the checkout containing `dir`, or null when Git says it is none. */
export function worktreeInfo(dir: string): WorktreeInfo | null {
  const inspection = inspectWorktree(dir);
  return "info" in inspection ? inspection.info : null;
}

/** A linked worktree owns a private git directory under the common one. */
function isLinkedWorktree(info: WorktreeInfo): boolean {
  return info.gitDir !== info.commonDir;
}

// ── Decision ────────────────────────────────────────────────────────────────

export type TrustDecision = "yes" | "undecided";

export interface TrustExplanation {
  decision: TrustDecision;
  /** Why, in one line, for the debug trace. */
  reason: string;
}

/**
 * Decide trust for `cwd` from Pi's store alone. `yes` only for a linked
 * worktree with an explicit, applicable `true` on a different checkout root
 * of the same repository; everything else defers to Pi.
 */
export function decideWorktreeTrust(cwd: string, agentDir: string): TrustDecision {
  return explainWorktreeTrust(cwd, agentDir).decision;
}

/** The same decision with the reason that produced it. */
export function explainWorktreeTrust(cwd: string, agentDir: string): TrustExplanation {
  const dir = resolveAgentDir(agentDir);
  const target = inspectWorktree(cwd);
  if ("error" in target) {
    return { decision: "undecided", reason: target.error };
  }
  if (!isLinkedWorktree(target.info)) {
    return {
      decision: "undecided",
      reason: `${target.info.toplevel} is a checkout, not a linked worktree`,
    };
  }

  const trustPath = join(dir, "trust.json");
  let roots: string[];
  try {
    roots = approvedRoots(trustPath);
  } catch (error) {
    return {
      decision: "undecided",
      reason: `the trust store is unusable: ${errorMessage(error)}`,
    };
  }

  // Pi owns every saved decision that already governs the target — trust or
  // denial alike — including a decision inherited from an ancestor.
  let saved: ReturnType<ProjectTrustStore["getEntry"]>;
  try {
    saved = new ProjectTrustStore(dir).getEntry(cwd);
  } catch (error) {
    return {
      decision: "undecided",
      reason: `the trust store is unusable: ${errorMessage(error)}`,
    };
  }
  if (saved) {
    return {
      decision: "undecided",
      reason: `a saved ${saved.decision ? "approval" : "denial"} applies to ${cwd}`,
    };
  }

  const skipped: string[] = [];
  let trustedRoot: string | undefined;
  for (const root of roots) {
    if (pathsEqual(root, target.info.toplevel)) continue;
    // The approval must belong to an existing checkout root of its own, not
    // to a parent directory or a subdirectory where Pi once ran.
    if (!existsSync(root)) {
      skipped.push(`${root} (missing)`);
      continue;
    }
    const inspection = inspectWorktree(root);
    if ("error" in inspection) {
      skipped.push(`${root} (${inspection.error})`);
      continue;
    }
    if (!pathsEqual(root, inspection.info.toplevel)) {
      skipped.push(`${root} (not a checkout root)`);
      continue;
    }
    if (!pathsEqual(inspection.info.commonDir, target.info.commonDir)) {
      skipped.push(`${root} (another repository)`);
      continue;
    }
    trustedRoot = root;
    break;
  }
  if (!trustedRoot) {
    return {
      decision: "undecided",
      reason:
        skipped.length > 0
          ? `no trusted checkout shares ${target.info.commonDir}; skipped ${skipped.join(", ")}`
          : `no trusted checkout shares ${target.info.commonDir}`,
    };
  }

  // Git inspection can take time. Re-read the target so a denial saved while
  // candidates were checked still wins over the inherited approval.
  try {
    const latest = new ProjectTrustStore(dir).getEntry(cwd);
    if (latest) {
      return {
        decision: "undecided",
        reason: `a saved ${latest.decision ? "approval" : "denial"} applies to ${cwd}`,
      };
    }
  } catch (error) {
    return {
      decision: "undecided",
      reason: `the trust store is unusable: ${errorMessage(error)}`,
    };
  }
  return {
    decision: "yes",
    reason: `${trustedRoot} is a trusted checkout of the same repository`,
  };
}

// ── Wiring ──────────────────────────────────────────────────────────────────

function agentDir(): string {
  return process.env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
}

function debugEnabled(): boolean {
  const value = process.env.PI_WORKTREE_TRUST_DEBUG?.trim();
  return value !== undefined && value !== "" && value !== "0";
}

/** One line per decision, only when PI_WORKTREE_TRUST_DEBUG asks for it. */
function trace(cwd: string, storePath: string, explanation: TrustExplanation): void {
  if (!debugEnabled()) return;
  process.stderr.write(
    `worktree-trust: ${cwd} -> ${explanation.decision}: ${explanation.reason} (store ${storePath})\n`,
  );
}

export default function (pi: ExtensionAPI) {
  pi.on("project_trust", async (event): Promise<ProjectTrustEventResult> => {
    const cwd = canonicalizePath(event.cwd);
    const dir = resolveAgentDir(agentDir());
    let explanation: TrustExplanation;
    try {
      explanation = explainWorktreeTrust(cwd, dir);
    } catch (error) {
      explanation = {
        decision: "undecided",
        reason: `the trust store is unusable: ${errorMessage(error)}`,
      };
    }
    trace(cwd, join(dir, "trust.json"), explanation);
    // No `remember`: the answer applies to this process only, so Pi writes
    // nothing to the store.
    return { trusted: explanation.decision };
  });
}
