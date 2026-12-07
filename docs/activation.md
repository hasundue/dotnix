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

Activation requires `sudo`, so you cannot normally run these commands. Do not
mention them unless the user asks you to verify something that depends on
activation.

### Home Manager

`home-switch` builds and activates without sudo:

```sh
nix run .#home-switch
```

It runs `home-manager switch --flake .#<user>@<host>`. See `apps/default.nix`
if you need more control over how the command's output is handled.

The standalone configuration installs packages into the home-manager profile
rather than the per-user system profile that `useUserPackages` uses, so for a
change that touches packages rather than config files, use a `nixos-*` command
instead of `home-switch`. For build-only inspection of such a change, use
`nixos-build`.
