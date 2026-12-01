# dotnix

NixOS + Home Manager flake for user `hasundue`. ~45 Nix modules, custom
packages, overlays, and dev shells.

You, the coding agent reading this file, and the system you and the user are
operating on, are likely configured via Nix in this very repository. When asked
to configure something (including yourself), work on this repository.

## Git Conventions

### Branches

Do not commit directly to `main` unless explicitly asked.

Do not stash, reset, or otherwise transfer uncommitted changes from the primary
checkout unless asked.

### Worktrees

Make code changes in a linked worktree, not in the primary checkout at
`~/dotnix`. Do not create a branch in place there with `git switch -c` or
`git checkout -b`; create the worktree with Worktrunk. Name new worktrees after
the task.

Move the session into the worktree with `herdr_worktree_move` and work there;
do not edit worktree files by absolute path from the primary checkout.

When the current directory is already a worktree such as `~/dotnix.<branch>`,
keep working there and do not nest another one.

A dirty `main` is acceptable. Do not commit or push to `main` from that state:
a mistake would then only be fixable destructively.

### Git workflow

Before committing, amending, rebasing, pushing, merging, deleting a source
branch, or removing a worktree, read and follow
[docs/git-workflow.md](docs/git-workflow.md). Follow its approval, validation,
and stop conditions; if a precondition is unmet, stop and ask rather than
proceeding.

Use commit messages of the form `scope: imperative summary` and push each
branch commit in the same step. Do not commit directly to `main` unless
explicitly asked, and keep a source remote branch after a merge as a
checkpoint archive.

## Sessions

### Operating modes

Work in **Pattern A** by default: discuss and investigate in the primary
checkout as an ordinary Lead, move the session to a linked worktree with
`herdr_worktree_move` when implementation starts, implement and validate in the
same session, then return to primary and merge. Pattern A uses neither a
Manager nor assignments, and creates worktrees with Worktrunk.

Use **Pattern B** only for work you will not implement yourself, or when
multiple branches need a ledger. Pass the agreement to a Manager, which runs
`delegate_work` and creates the branch, linked worktree, and managed Lead.
Acceptance is the Manager's; integration is `integrate_branch`. Herdsman-managed
worktrees belong to Pattern B assignments only.

Disable "Start Manager automatically": a new primary session that becomes a
Manager cannot move to a linked worktree.

### Delegating

Finish the gate before deciding the executor; do not make a Manager repeat the
interview. Pass the agreement in the message body — `files` is optional, and a
Manager has no `read`. Put only the stable agreement in the assignment `text`;
add later detail with `message_staff` and `retain`, because `text` is immutable
and renegotiating scope is worse than a follow-up message.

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

For validation, read [docs/validation.md](docs/validation.md). These commands
leave the running system and user profile unchanged.

Activation commands (`home-switch`, `nixos-test`, `nixos-switch`, and
`nixos-boot`) are normally run by the user. The agent does not run them unless
the user explicitly instructs an activation; in that case follow
`docs/validation.md`. The user runs commands that need sudo; do not ask for a
sudo password or add non-interactive elevation. Verify the result after any
activation.
