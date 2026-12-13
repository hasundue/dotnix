{ lib, pkgs, ... }:
let
  mkHooks = (import ../worktrunk/hooks.nix { }).mkHooks;
  hookBlocks =
    (mkHooks {
      primary = "$TUIOS_WORKTREE_REPO_ROOT";
      worktree = "$TUIOS_WORKTREE_PATH";
    }).post-start;
  # Split worktrunk post-start the same way as Herdr worktree-hooks: fast
  # copy hooks run in after-new-worktree, the slow setup block runs in
  # [worktree] setup. The allowlist lives here so mkHooks stays reusable.
  hookAllowlist = [
    "copy-envrc"
    "copy-pi-settings"
  ];
  hookKeys = lib.concatMap lib.attrNames hookBlocks;
  missingHooks = lib.subtractLists hookKeys hookAllowlist;
  fastHooks = lib.concatMap (
    block: lib.attrValues (lib.filterAttrs (name: _: builtins.elem name hookAllowlist) block)
  ) hookBlocks;
  setupHooks = lib.concatMap (
    block: lib.attrValues (lib.filterAttrs (name: _: name == "setup") block)
  ) hookBlocks;
  setup = lib.concatStringsSep "\n\n" setupHooks;
  toml = pkgs.formats.toml { };
in
assert lib.assertMsg (missingHooks == [ ])
  "tuios: missing allowlisted hooks in ../worktrunk/hooks.nix: ${lib.concatStringsSep ", " missingHooks}";
assert lib.assertMsg (setupHooks != [ ]) "tuios: missing setup hook in ../worktrunk/hooks.nix";
{
  home.packages = with pkgs; [ tuios ];

  # Managed settings in config.d so config.toml stays writable by tuios.
  # See CONFIGURATION.md "Split the config into several files".
  xdg.configFile."tuios/config.d/50-worktree.toml".source = toml.generate "tuios-worktree.toml" {
    worktree = {
      path = "~/.worktrees/{{ repo }}/{{ branch | slug }}";
      inherit setup;
    };
    hooks = {
      after-new-worktree = fastHooks;
    };
  };

  # Keep the Pi integration (extension plus skill) at the version the
  # installed tuios writes: install replaces an older entry and leaves a
  # current one alone. npm carries no tuios package, so settings.packages
  # cannot declare it; the installer remains the source of truth.
  home.activation.tuiosPiIntegration = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    if [[ -v DRY_RUN ]]; then
      $DRY_RUN_CMD ${lib.getExe pkgs.tuios} integration install pi
    else
      ${lib.getExe pkgs.tuios} integration install pi
    fi
  '';
}
