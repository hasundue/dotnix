{
  programs.ghostty = {
    enable = true;

    # Keep only clipboard and scrollback shortcuts; compositor binds such as
    # `Mod+T` in configs/home/desktop/niri/default.nix still apply.
    clearDefaultKeybinds = true;

    # Colors, font size and background opacity come from stylix
    # (configs/stylix.nix). Ghostty uses the Text face for its regular weight.
    settings = {
      keybind = [
        "ctrl+insert=copy_to_clipboard:mixed"
        "shift+insert=paste_from_selection"
        "ctrl+shift+c=copy_to_clipboard:mixed"
        "ctrl+shift+v=paste_from_clipboard"
        "shift+page_up=scroll_page_up"
        "shift+page_down=scroll_page_down"
        "shift+home=scroll_to_top"
        "shift+end=scroll_to_bottom"
      ];

      app-notifications = "no-clipboard-copy";
      mouse-hide-while-typing = true;
      window-padding-x = 6;
      window-padding-y = 4;
      window-padding-balance = "equal";
      adjust-cell-height = "4%";
      adjust-cell-width = "-8%"; # Optimized for PlemolJP35 Console

      alpha-blending = "linear-corrected";
      font-style = "Medium";
      font-style-italic = "Medium Italic";
    };
  };
}
