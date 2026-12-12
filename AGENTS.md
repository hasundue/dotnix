# dotnix

NixOS + Home Manager configuration flake for user `hasundue`.

You, the coding agent reading this file, and the system you and the user are
operating on, are likely configured via Nix in this very repository. When asked
to configure something (including yourself), consider working on this
repository.

Your task often begins (and ends) with read-only research into configuration,
software, or services that may be integrated into the repository. Do not start
editing any files without permission.

## Shortcuts

- `README.md`: Project overview; features, directory structure, and
  architecture.
- `configs/home/pi/default.nix`: Home Manager module for the Pi coding agent,
  which is likely to configure you.
- `configs/home/pi/agent/`: Deployed as Nix store links under `~/.pi/agent/`.

## Guides

- Read `docs/commits.md` before any commit lands `main`.
- `docs/research.md` describes how to research something that the repository
  itself cannot tell you.
- `docs/validation.md` states how code changes should be validated.
- Follow `docs/activation.md` when you deploy Home Manager configuration on
  behalf of the user.
