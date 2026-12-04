---
name: git-workflow
description: >
  Git workflow for landing work: approval gates, linear history, checkpoints,
  and recovery from formatter hooks. Use before committing, merging, rebasing,
  pushing, or removing a worktree.
---

# Git workflow

## Gate

- Do not merge or rewrite a branch until the user has approved the commit
  grouping and validation. Granularity alone is not approval.
- Keep history linear: rebase onto the current main instead of merging it in.
- Use one commit per distinct outcome. Never rewrite a pushed commit; add a
  new commit instead.

## Checkpoints

- Commit checkpoints as useful while working. Reorganize them by outcome
  before landing. Keep a source remote branch after a merge as a checkpoint
  archive where the project keeps one.
- Push each branch commit as you make it.
- Run validation on the branch tip, not at every commit boundary. Each commit
  that lands an outcome leaves the project coherent, and its body states the
  problem the outcome resolves.

## Hook recovery

- If a pre-commit hook applies formatting and aborts the commit, inspect the
  complete staged and unstaged diffs. Retry only when every change is
  formatting-only and limited to files already intended for the commit: stage
  those paths explicitly, let the hooks run again, and proceed only when they
  pass. Otherwise stop and ask. Do not use `git add -A` for the retry.

The project's own scope table and merge mechanics may live in its docs; follow
those where they exist.
