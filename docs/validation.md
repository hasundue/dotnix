# Validation

The build commands here leave the running system and user profile unchanged.
Activation is separate; the user runs it.

## Build

```sh
nix run .#nixos-build  # NixOS + home-manager together; leaves ./result
nix run .#home-build   # Home Manager only; leaves ./result-home
```

Use `nixos-build` for changes under `configs/hosts/`, `configs/nixos/`, or the
flake itself, and `home-build` for standalone Home Manager config-file changes.
A change that touches packages needs `nixos-build` instead: standalone Home
Manager installs packages into its own profile, while the NixOS module uses the
per-user system profile.

The build apps accept passthrough flags such as `--show-trace`. They pipe output
through `nom` when stdout is a TTY, and skip it when non-TTY for minimal output.
`NOM_DISABLE=1` forces raw output even in a TTY; use it only for the commands
you run yourself in a TTY. Agent bash calls are non-TTY and already skip `nom`.
Do not add it to commands you ask the user to run, so they keep `nom`'s output.

## Activation

The agent does not run activation commands by default. Tell the user which
command to run; run one yourself only when the user explicitly instructs an
activation.

### NixOS

These apps wrap `nixos-rebuild` and manage the system profile:

```sh
nix run .#nixos-test    # Test without making it the default
nix run .#nixos-switch  # Apply permanently
nix run .#nixos-boot    # Set the boot entry for next reboot
```

The user runs them as a normal user: `sudo` is requested only for activation.
The user may also prefix a command with `sudo` without a second prompt. Never
request a sudo password or add non-interactive elevation, including when
explicitly instructed to run one.

### Home Manager

`home-switch` builds and activates without sudo:

```sh
nix run .#home-switch
```

It runs `home-manager switch --flake .#<user>@<host>`, the same command the
`hms` alias uses. Flake arguments such as `--refresh` go straight through to
Home Manager. On a TTY, `home-switch` sends Nix's `internal-json` log and errors
through `nom`, while Home Manager's and the activation script's stdout goes to
`${XDG_CACHE_HOME:-$HOME/.cache}/home-manager/switch.log` and is printed only
if the switch fails. `NOM_DISABLE=1` keeps the fully raw output; agent bash
calls are non-TTY and already skip this handling. Do not add `NOM_DISABLE=1`
to commands you ask the user to run.

The standalone configuration installs packages into the home-manager profile
rather than the per-user system profile that `useUserPackages` uses, so for a
change that touches packages rather than config files, use a `nixos-*` command
instead of `home-switch`. For build-only inspection of such a change, use
`nixos-build`.

### Verification

After each activation, verify the resulting state as far as possible without
another activation: use a build-only command or `nix eval`. If the user
explicitly asks for another activation to check the result, follow the same
rules above. Do not ask for a sudo password or add non-interactive elevation.

The `nixos-*` activation apps do not use `nom`: their output is raw because the
status ticker would erase sudo's password prompt.

Do not pass `--impure` to any of these commands; see `AGENTS.md`.
