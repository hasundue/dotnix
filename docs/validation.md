# Validation

The procedures here leave the running system and user profile unchanged.
[Activation](docs/activation.md) does not; the user normally runs it.

## Format

Format with `nix fmt`, which uses the flake's formatter without entering a dev
shell. Check the affected files and fix any readability issue introduced by
the formatter.

## Evaluate

During a development loop, verify your changes by checking the affected config
options with `nix eval` instead of a full build:

```bash
nix eval .#nixosConfigurations.<hostname>.config.<option>.<attr>...
nix eval .#homeConfigurations."<user>@<hostname>".config.<option>.<attr>...
```

The output is the config value in Nix notation. Examples:

```bash
# NixOS: SSH config
nix eval .#nixosConfigurations.x1carbon.config.services.openssh

# Home Manager: window manager
nix eval .#homeConfigurations."hasundue@x1carbon".config.wayland.windowManager.niri
```

Do not pass `--impure` when evaluating this repository's flake; impure runs
have poor cache reuse here and can exhaust available memory.

## Build

This is usually the pre-review gate and should be avoided during a development
loop unless necessary. It can be omitted for trivial changes.

```sh
nix run .#nixos-build  # NixOS + home-manager together; leaves ./result
nix run .#home-build   # Home Manager only; leaves ./result-home
nix build .#<package>  # Custom package only
```

Use `nixos-build` for changes under `configs/hosts/`, `configs/nixos/`, or the
flake itself, and `home-build` for standalone Home Manager config-file changes.
A change that touches packages needs `nixos-build` instead: standalone Home
Manager installs packages into its own profile, while the NixOS module uses the
per-user system profile.

## Activation

This is usually the final gate of work. It is done only immediately before a
commit or a merge into `main`, and skipped for trivial changes or when it would
interfere with the user's ongoing work.

Activation commands (`home-switch`, `nixos-test`, `nixos-switch`, and
`nixos-boot`) are normally run by the user. The agent does not run them unless
the user explicitly instructs an activation; in that case follow
`docs/activation.md`.

After each activation, verify the resulting state by inspecting the related
files or services that are live on the system.
