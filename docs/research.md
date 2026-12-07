# Research

<!-- TODO: Add sections for web resources -->

## Local Nix queries

When the exact behavior of a module or package matters, determine it from this
flake's inputs or outputs. Their sources are already in the store.

Examples:

```bash
# The store path to package X
nix eval --raw .#nixosConfigurations.x1carbon.pkgs.X

# The store path to flake input X
nix flake archive --json --dry-run . | jq '.inputs.X.path'

# TODO: Add an example for path to nixos and home-manager module source
```

Do not pass `--impure` when evaluating this repository's flake; impure runs
have poor cache reuse here and can exhaust available memory.

Do not grep `/nix/store` directly or reach for `nix search`; both are slower
in most cases.

See also [docs/validation.md](docs/validation.md) for how to query the value of
any config option from the flake.
