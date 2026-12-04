# Git workflow

The generic rules live in the git-workflow skill
(`~/.pi/agent/skills/git-workflow/SKILL.md`): approval gates, granularity,
checkpoints, hook recovery, and push discipline. This file keeps only the
mechanics specific to dotnix. Follow every approval gate in the skill.

## Merging

Per `AGENTS.md`, merge from the primary checkout. Move there with
`herdr_worktree_move` (`branch: "main"`).

This section is the mechanics for a session that worked in a linked worktree. A
Manager finalizing an assigned branch follows its own role instructions instead
of the `wt merge` step below; the archive rules at the end still apply.

Before merging, inspect the branch and propose a plan to the user. The plan
names the `main`-commit grouping, the scope and body of each commit, and the
validation. If the commits already follow the granularity rules in the
git-workflow skill and use appropriate scopes, the plan keeps them unchanged;
otherwise it reorganizes them. Either way, per `AGENTS.md`, wait for the
user's approval before rewriting or merging.

After approval, if the plan reorganizes the branch, rebase onto the current
`main` and reorganize checkpoints by outcome in the source branch's checkout.
Do not push the reorganized branch to `origin`, and do not run `git push` or
`git pull` on the working branch afterward. Then run the approved validation on
the branch tip and merge.

Before integrating, confirm the `AGENTS.md` preconditions: a clean source
worktree and a branch at the validated tip. Squash only when the approved plan
says so.

Integrate the accepted branch into `main` by running `wt merge --branch
<branch>`. dotnix sets `merge.commit = false` and `merge.squash = false` in
`configs/home/worktrunk/default.nix`, so integration neither commits
uncommitted changes nor squashes, and worktrunk removes the source worktree and
its local branch.

The integration leaves the source remote branch untouched, so it becomes the
checkpoint archive. Unlike `wt merge`, a Manager's integration leaves the local
Git branch in place; deleting a leftover local branch is a separate cleanup
decision. Rebased commits are never pushed, so the archive is not the merged
result; start new work from `main`. Pruning archived remote branches is defined
in `.github/workflows/archive-cleanup.yml`.

## Pushing

Push each branch commit as you make it with `git commit ... && git push`;
`push.autoSetupRemote` is set, so a new branch needs no `-u`. Never rewrite a
pushed commit: the source remote branch left after a merge (see
[Merging](#merging)) is the checkpoint archive, and rewriting it would
desynchronize the reviewed archive.
