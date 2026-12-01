# Git workflow

These procedures supplement the always-on branch and worktree rules in
`AGENTS.md`; they do not override them. Follow every approval gate below. Stop
and ask if a precondition fails or the repository state differs from the plan.

## Formatter hook recovery

If a pre-commit hook applies formatting and aborts the commit because files
changed:

1. Inspect the complete staged and unstaged diffs.
2. If every change is formatting-only and limited to files already intended for
   the commit, stage those paths explicitly and retry the commit. Let the hooks
   run again; proceed only when they pass. This routine retry does not need
   additional user approval.
3. If the hook made unexpected or non-formatting changes, another check failed,
   or unrelated edits could be included, stop and ask before recovery. Do not
   use `git add -A` for this retry.

## Merging

These steps govern a merge performed from this repository's primary checkout.
When another authority integrates the branch, follow its procedure instead.

Before merging, inspect the branch and propose a plan to the user. The plan
names the `main`-commit grouping, the scope and body of each commit, and the
validation. If the commits already follow [Granularity](#granularity) and use
appropriate scopes, the plan keeps them unchanged; otherwise it reorganizes
them. Either way, wait for the user's approval before rewriting or merging.
Meeting Granularity does not count as approval.

After approval, if the plan reorganizes the branch, rebase onto the current
`main` and reorganize checkpoints by outcome in the source branch's checkout.
Do not push the reorganized branch to `origin`, and do not run `git push` or
`git pull` on the working branch afterward. Then run the approved validation on
the branch tip and merge.

Before the merge, return to the primary `main` checkout: call
`herdr_worktree_move` with `branch: "main"` and continue after the handoff. If
the session cannot move there, stop and use the integration procedure of the
authority that owns the branch. Do not merge from the worktree being removed.

Run the merge with Worktrunk from `main`, naming the source branch
(`wt merge --branch <branch>`), so the local branch tip is what gets merged and
the source worktree can be removed without displacing the session.

Worktrunk's `wt merge` removes the source worktree and its local branch by
default (`merge.remove` and `remove.delete-branch`); `--no-remove` keeps both.
It does not touch the source remote branch, so the archive survives the merge.

dotnix sets `merge.commit = false` and `merge.squash = false` in
`configs/home/worktrunk/default.nix`. So `wt merge` neither commits uncommitted
changes nor squashes: it merges the branch's commits as they stand. The outcome
commits are the ones the reorganization above produced, so keep the source
worktree clean before merging.

After a successful merge, the source worktree and local branch are removed, but
the source remote branch remains as a checkpoint archive. Rebased commits are
never pushed, so the archive is not the merged result. Start new work from
`main`. Pruning archived remote branches is defined in
`.github/workflows/archive-cleanup.yml`.

Deleting a source branch that was not merged is a separate destructive action;
stop and ask before doing it.

If validation fails, do not merge; stop and ask.

## Commit messages and scopes

Use this format:

```
scope: imperative summary
```

Always use a scope. Use imperative mood and no period at the end.

The scope names the config that changed — normally the leaf of the primary
config's directory — even when the outcome also requires changes elsewhere:

| Changed path                                           | Scope      |
| ------------------------------------------------------ | ---------- |
| `configs/home/niri/default.nix`                        | `niri`     |
| `configs/nixos/waybar/default.nix`                     | `waybar`   |
| `configs/home/pi/agent/skills/skiff/SKILL.md`          | `pi/skiff` |
| `configs/home/pi/agent/AGENTS.md`                      | `pi`       |
| `configs/home/default.nix`, the `programs.tmux` block  | `tmux`     |
| `configs/home/default.nix`, imports or `home.packages` | `home`     |

When the primary config has no directory of its own — it lives as one block in a
shared file such as `configs/home/default.nix` — name the block's module instead
of the file's parent directory: the `programs.tmux` block is `tmux`, not `home`.
Name the parent (`home`) only when the change concerns the whole file: imports,
`home.packages`, or several blocks at once (`treewide:` may fit instead).

Add one parent when the leaf alone does not identify the config:

- The same config exists under several parents: `configs/home/waybar` and
  `configs/nixos/waybar` → `home/waybar` and `nixos/waybar`.
- The config lives inside a feature's own data directory, where the leaf is a
  skill, extension, or prompt that only makes sense under that feature:
  `configs/home/pi/agent/skills/skiff/` → `pi/skiff`.

Configs that merely sit in directories sharing a name keep the leaf
(`configs/home/desktop` and `configs/nixos/desktop` → `desktop:`). Use
`treewide:` for a cohesive outcome that spans multiple config scopes without a
clear primary config.

### Fixed scopes

- `agents:` — the root `AGENTS.md` and `docs/`
- `chore:` — files that belong to no feature: `.gitignore`, `.config/`,
  `.github/`
- `flake:` — `flake.nix`, flake inputs

### Granularity

#### Commits that land on `main`

Use one commit per distinct, independently meaningful outcome. Keep all changes
needed for one outcome together, even when they touch multiple files or configs;
keep distinct outcomes in separate commits. Each commit must leave the project
coherent. Run validation on the branch tip, not at every commit boundary. Each
commit that lands an outcome on `main` has a body that states the problem the
outcome resolves, so the reason outlives the branch.

#### Working-branch checkpoints

Make smaller checkpoint commits as useful while working. Checkpoints may be
incomplete or temporarily leave the project failing validation. If the branch
needs restructuring, reorganize checkpoints into one or more commits for
`main`: combine checkpoints for the same outcome, and preserve separate commits
for distinct outcomes.

## Pushing

A commit on a branch is pushed in the same step: `git commit ... && git push`.
An unpushed commit is unfinished work, not a backup. `push.autoSetupRemote` is
already set, so a new branch needs no `-u`.

Do not rewrite a pushed commit on a working branch, and do not amend it to fold
in a later fix: add a commit. A squash merge leaves `main` with one opaque diff,
and the remote branch keeps the last pushed checkpoint sequence as its archive;
rewriting pushed commits would desynchronize the reviewed archive.
For an explicitly authorized change on `main`, add a fix commit. The only
exception is the approved local reorganization under [Merging](#merging); never
push its result.
