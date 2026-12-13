{ pkgs, ... }:
{
  fonts = {
    enableDefaultPackages = true;
    enableGhostscriptFonts = false;

    # Stylix installs its sans/serif/monospace/emoji packages, so only fonts
    # outside those roles belong here.
    packages = with pkgs; [
      # Symbol font retained for fallback use
      iosevka
    ];
  };
}
