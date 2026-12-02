# dotnix

NixOS + Home Manager flake for user `hasundue`. ~45 Nix modules, custom
packages, overlays, and dev shells.

You, the coding agent reading this file, and the system you and the user are
operating on, are likely configured via Nix in this very repository. When asked
to configure something (including yourself), work on this repository.

## Git Conventions

### Branches

Do not commit directly to `main` unless explicitly asked.

Deleting a source branch that was not merged is a separate destructive action;
stop and ask before doing it.

Do not stash, reset, or otherwise transfer uncommitted changes from the primary
checkout unless asked.

### Worktrees

Make code changes in a linked worktree, not in the primary checkout at
`~/dotnix`. Do not create a branch in place there with `git switch -c` or
`git checkout -b`; create the linked worktree through Herdr and move the
session there with `herdr_worktree_move`. Do not create it with a separate
worktree tool: that bypasses Herdr's worktree hooks and workspace tracking.
Name new worktrees after the task.

Work in that worktree; do not edit worktree files by absolute path from the
primary checkout. Merge from the primary checkout, not from the worktree being
removed.

When the current directory is already a worktree such as `~/dotnix.<branch>`,
keep working there and do not nest another one.

A dirty `main` is acceptable. Do not commit or push to `main` from that state:
a mistake would then only be fixable destructively.

### Git workflow

Before committing, amending, rebasing, pushing, merging, deleting a source
branch, or removing a worktree, read and follow
[docs/git-workflow.md](docs/git-workflow.md). Follow its approval, validation,
and stop conditions. Do not merge or rewrite a branch until the user has
approved the proposed commit grouping and validation; meeting the documented
granularity does not count as approval. Do not proceed when validation fails,
the source worktree has uncommitted changes, a precondition is unmet, or the
repository state differs from the plan: stop and ask.

Use commit messages of the form `scope: imperative summary` and push each
branch commit in the same step: an unpushed commit is unfinished work, not a
backup. Commit checkpoints as useful while working, even when they are
incomplete or leave validation failing, and keep a source remote branch after a
merge as a checkpoint archive.

## Validate

### Minimum validation

A change is not validated until the check for its class passes. Report the
exact command and its outcome; do not report success for a check you did not
run.

| Change                                                                            | Minimum                 |
| --------------------------------------------------------------------------------- | ----------------------- |
| `configs/nixos/`, `configs/hosts/`, `flake.nix`, `overlays/`, or a package change | `nix run .#nixos-build` |
| `configs/home/` only                                                              | `nix run .#home-build`  |
| One option's value, when a full build is disproportionate                         | `nix eval .#...`        |
| Formatting                                                                        | `nix fmt`               |

Details are in `docs/validation.md`. Activation is separate; the user runs it.

Format with `nix fmt`, which uses the flake's formatter without entering a dev
shell.

Quick-check any config option with `nix eval` instead of a full build:

```bash
nix eval .#nixosConfigurations.<hostname>.config.<option.path>
nix eval .#homeConfigurations."<user>@<hostname>".config.<option.path>
```

### Examples

```bash
# NixOS: SSH config
nix eval .#nixosConfigurations.x1carbon.config.services.openssh

# Home Manager: window manager
nix eval .#homeConfigurations."hasundue@x1carbon".config.wayland.windowManager.niri
```

Use the right hostname (`x1carbon` or `higame`) depending on what you're
validating. The output is the config value in Nix notation.

Do not pass `--impure` when evaluating this repository's flake; impure runs
have poor cache reuse here and can exhaust available memory. This rule also
applies to the Nix commands in this file and in `docs/validation.md`, including
`nix eval` and the `nixos-*` apps' passthrough flags. Use pure flake
references such as `nix eval .#...`; if a flake query fails in pure mode, stop
and ask rather than retrying with `--impure`.

## Nix Queries

Resolve NixOS and home-manager questions against this flake's pinned inputs,
not the network. Both sources are already in the store:

```bash
nix eval --raw .#nixosConfigurations.x1carbon.pkgs.path  # pinned nixpkgs
nix flake archive --json --dry-run .                    # pinned input source paths
```

- Does package X exist?
  `nix eval --raw .#nixosConfigurations.x1carbon.pkgs.X.pname`
- Where is a module or option defined? `grep` the pinned sources above.
- What is option X set to? `nix eval .#nixosConfigurations.x1carbon.config.X`

Do not scan `/nix/store` or reach for `nixpkgs search` to answer these; the
pinned tree answers exactly for the revision being built.

## Build and Apply

For validation, read [docs/validation.md](docs/validation.md). Build-only
validation leaves the running system and user profile unchanged.

Activation commands (`home-switch`, `nixos-test`, `nixos-switch`, and
`nixos-boot`) are normally run by the user. The agent does not run them unless
the user explicitly instructs an activation; in that case follow
`docs/validation.md`. The user runs commands that need sudo; do not ask for a
sudo password or add non-interactive elevation. Verify the result after any
activation.
