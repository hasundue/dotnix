# hasundue's NixOS Configuration

Personal NixOS system configuration using Nix flakes for declarative system and
user environment management.

## System Configurations

- **x1carbon** - ThinkPad X1 Carbon laptop configuration
- **higame** - NixOS-WSL setup on the Windows machine `higame`

## Features

- **Home Manager** - User environment and application management
- **Stylix** - System-wide theming with Kanagawa color scheme
- **Agenix** - Encrypted secrets management
- **Custom Neovim** - Personal Neovim configuration
- **Desktop Environment** - Niri compositor with Waybar and supporting tools

## Structure

- `apps/` - Commands for verification and activation
- `configs/` - Configuration modules for NixOS and Home Manager
  - `home/` - Home Manager modules for user environments
  - `hosts/` - Host-specific configurations
  - `nixos/` - NixOS modules for system configuration
- `packages/` - Custom packages in the style of nixpkgs
- `shells/` - Development environment shells
- `templates/` - Flake templates for new projects
- `tests/` - Tests for this repository's own code (e.g. Pi extensions in
  TypeScript)

## Architecture

### Modular Configuration

Clear separation between system (`nixos/`), user (`home/`), and host-specific
(`hosts/`) configurations. Desktop configurations are optional imports.

### Flake Structure

Uses modern Nix flakes with proper input management. All inputs follow nixpkgs
for consistency to reduce duplication.

**Input Isolation**: Flake inputs are handled exclusively in `flake.nix` and
exposed to modules via overlays. Modules never receive `inputs` directly,
keeping them pure and reusable. External packages are accessed through `pkgs.*`
after being added to overlays.

## GitHub Actions

- `Issue monitor` uses an opencode agent to check open issues for upstream
  changes. Any issue with `## Upstream` and `## Search` sections is monitored
  automatically — no hidden config needed.
- You can run it manually from the Actions tab.
