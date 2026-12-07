# Git commits

Keep `main` aligned with the following rules; working branches should prioritize
local non-degeneracy rather than adhering to them blindly.

- Keep history linear.
- Each commit is self-contained and brings an independent outcome.
- For non-trivial commits, the commit body describes the problem the commit
  solves.
- Commit messages should be prefixed as described below.

## Scope

Use the form `scope: imperative summary`. Always use a scope. Use imperative
mood and no period at the end.

The scope names the config that changed — normally the leaf of the primary
config's directory — even when the outcome also requires changes elsewhere:

| Changed path                                            | Scope     |
| ------------------------------------------------------- | --------- |
| `configs/home/desktop/niri/`                            | `niri`    |
| `configs/nixos/desktop/kanata.nix`                      | `kanata`  |
| `configs/home/pi/agent/skills/niri/SKILL.md`            | `pi/niri` |
| `configs/home/pi/agent/AGENTS.md`                       | `pi`      |
| `configs/home/default.nix`, the `programs.direnv` block | `direnv`  |
| `configs/home/default.nix`, imports or `home.packages`  | `home`    |

When the primary config has no directory of its own — it lives as one block in a
shared file such as `configs/home/default.nix` — name the block's module instead
of the file's parent directory: the `programs.direnv` block is `direnv`, not
`home`.
Name the parent (`home`) only when the change concerns the whole file: imports,
`home.packages`, or several blocks at once (`treewide:` may fit instead).

Add one parent when the leaf alone does not identify the config:

- The same config exists under several parents: `configs/home/nix.nix` and
  `configs/nixos/nix.nix` → `home/nix` and `nixos/nix`.
- The config lives inside a feature's own data directory, where the leaf is a
  skill, extension, or prompt that only makes sense under that feature:
  `configs/home/pi/agent/skills/niri/` → `pi/niri`.

Configs that merely sit in directories sharing a name keep the leaf
(`configs/home/desktop` and `configs/nixos/desktop` → `desktop:`). Use
`treewide:` for a cohesive outcome that spans multiple config scopes without a
clear primary config.

Fixed scopes:

- `agents:` — the root `AGENTS.md` and `docs/`
- `chore:` — files that belong to no feature: `.gitignore`, `.config/`,
  `.github/`
- `flake:` — `flake.nix`, flake inputs
