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
  # 10-keys: Alt alone for panes/workspaces/sessions, no Super, WSL-safe.
  # Panes on hjkl, workspaces on left/right, sessions on up/down.
  xdg.configFile."tuios/config.d/10-keys.toml".source = toml.generate "tuios-keys.toml" {
    startup = {
      start_in_terminal_mode = true;
      # New sessions start in master-stack (Xmonad style). Existing
      # sessions keep their own mode; switch those from the palette
      # ("Layout: master-stack").
      layout = "master-stack";
    };
    appearance = {
      auto_enter_terminal_on_focus = "all";
    };
    workspaces = {
      # Visiting an empty workspace opens a pane there, so the round trip
      # never lands on a splash with nothing to type into.
      new_window_when_empty = true;
    };
    keybindings = {
      # tmux parity: leader matches tmux prefix (ctrl+space).
      leader_key = "ctrl+space";
      global = {
        command_palette = [ "ctrl+shift+p" ];
        terminal_focus_left = [ "alt+h" ];
        terminal_focus_right = [ "alt+l" ];
        focus_down = [ "alt+j" ];
        focus_up = [ "alt+k" ];
        next_workspace = [ "alt+right" ];
        prev_workspace = [ "alt+left" ];
        next_session = [ "alt+down" ];
        prev_session = [ "alt+up" ];
        switch_workspace_1 = [ "alt+1" ];
        switch_workspace_2 = [ "alt+2" ];
        switch_workspace_3 = [ "alt+3" ];
        switch_workspace_4 = [ "alt+4" ];
        switch_workspace_5 = [ "alt+5" ];
        switch_workspace_6 = [ "alt+6" ];
        switch_workspace_7 = [ "alt+7" ];
        switch_workspace_8 = [ "alt+8" ];
        switch_workspace_9 = [ "alt+9" ];
        new_window = [ "alt+t" ];
        close_window = [ "alt+q" ];
        toggle_zoom = [ "alt+z" ];
        # Swap the focused pane with the master pane (prefix L enter
        # without the prefix).
        swap_with_master = [ "alt+m" ];
        swap_left = [ "alt+shift+h" ];
        swap_right = [ "alt+shift+l" ];
        swap_down = [ "alt+shift+j" ];
        swap_up = [ "alt+shift+k" ];
      };
      terminal_mode = {
        terminal_focus_left = [ ];
        terminal_focus_right = [ ];
        focus_down = [ ];
        focus_up = [ ];
        terminal_next_window = [ ];
        terminal_prev_window = [ ];
        # Ghostty takes shift+pgup/pgdn for its own scrollback, so only the
        # Alt variants scroll the tuios pane. Plain pgup/pgdn stays
        # with the pane (vim, less).
        terminal_scroll_page_up = [ "alt+pgup" ];
        terminal_scroll_page_down = [ "alt+pgdown" ];
      };
      # alt+shift+j/k moves to global swap, so window mode must not
      # keep agent navigation on the same keys. Agents stay on
      # ctrl+b J/K and the palette.
      window_management = {
        next_agent = [ ];
        prev_agent = [ ];
      };
    };
  };

  xdg.configFile."tuios/config.d/20-look.toml".source = toml.generate "tuios-look.toml" {
    appearance = {
      # Built-in kanagawa keeps the chrome on the same palette as the
      # rest of the system (stylix, Ghostty, fish) instead of inheriting
      # raw terminal colors, whose bright slots stick out in tuios.
      theme = "kanagawa";
      # Kanagawa's normal red (#e82424) is harsh for inactive borders,
      # so draw them muted instead of switching the whole theme.
      border_unfocused_color = "muted";
      sidebar = {
        position = "left";
      };
    };
  };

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
