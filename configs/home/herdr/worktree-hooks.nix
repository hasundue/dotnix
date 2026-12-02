{
  config,
  lib,
  pkgs,
  ...
}:
let
  mkHooks = (import ../worktrunk/hooks.nix { }).mkHooks;
  hookBlocks =
    (mkHooks {
      primary = "$WT_PRIMARY";
      worktree = "$WT_WORKTREE";
    }).post-start;
  # Flatten only the fast copy hooks from ../worktrunk/hooks.nix:11-24. The
  # filtering and allowlist live here so mkHooks stays reusable for Worktrunk,
  # whose post-start also owns the slow setup block.
  hookAllowlist = [
    "copy-envrc"
    "copy-pi-settings"
  ];
  hookKeys = lib.concatMap lib.attrNames hookBlocks;
  missingHooks = lib.subtractLists hookKeys hookAllowlist;
  fastHooks = lib.concatMap (
    block: lib.attrValues (lib.filterAttrs (name: _: builtins.elem name hookAllowlist) block)
  ) hookBlocks;
  pluginId = "local.worktree-hooks";
  pluginDir = "${config.home.homeDirectory}/.config/herdr/plugins/worktree-hooks";
  bash = lib.getExe pkgs.bash;
  jq = lib.getExe pkgs.jq;
  herdr = lib.getExe pkgs.herdr;

  # The manifest points at a stable path inside the plugin root, so changing
  # a hook body only replaces hooks.sh and needs no relink.
  script = ''
    set -euo pipefail

    payload=''${HERDR_PLUGIN_EVENT_JSON:?HERDR_PLUGIN_EVENT_JSON is required}

    WT_WORKTREE=$(${jq} -er '.data.worktree.path' <<<"$payload")
    WT_PRIMARY=$(${jq} -er '.data.workspace.worktree.repo_root // .data.worktree.path' <<<"$payload")
    export WT_WORKTREE WT_PRIMARY
    cd "$WT_WORKTREE"

    # Emit the completion marker first: no hook may delay the event protocol.
    ${jq} -nc --arg worktree "$WT_WORKTREE" \
      '{event:"worktree.created",worktree:$worktree}'

    ${lib.concatStringsSep "\n\n" fastHooks}

    # The slow setup hook (nix eval/build and symlink) stays out of this event.
    # Keep this guarded so direnv can never block the already-emitted marker.
    if test -f .envrc; then
      direnv allow || true
    fi
  '';

  manifest = ''
    id = "${pluginId}"
    name = "Worktree Hooks"
    version = "1.0.0"
    min_herdr_version = "0.9.0"
    description = "Shared worktree bootstrap hooks generated from Home Manager"
    platforms = [ "linux", "macos" ]

    [[events]]
    on = "worktree.created"
    command = [ "${bash}", "${pluginDir}/hooks.sh" ]
  '';
in
assert lib.assertMsg (missingHooks == [ ])
  "worktree-hooks: missing allowlisted hooks in ../worktrunk/hooks.nix: ${lib.concatStringsSep ", " missingHooks}";
{
  home.file.".config/herdr/plugins/worktree-hooks/herdr-plugin.toml".text = manifest;
  home.file.".config/herdr/plugins/worktree-hooks/hooks.sh".text = script;

  home.activation.linkHerdrWorktreeHooks = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    if [[ -v DRY_RUN ]]; then
      $DRY_RUN_CMD ${herdr} plugin link ${lib.escapeShellArg pluginDir}
    else
      plugins=$(${herdr} plugin list --json)
      if ! ${jq} -e --arg id "${pluginId}" --arg dir ${lib.escapeShellArg pluginDir} \
        '.result.plugins | any(.plugin_id == $id and .plugin_root == $dir)' <<<"$plugins" >/dev/null; then
        ${herdr} plugin unlink ${lib.escapeShellArg pluginId} >/dev/null 2>&1 || true
        ${herdr} plugin link ${lib.escapeShellArg pluginDir} >/dev/null
      fi
    fi
  '';
}
