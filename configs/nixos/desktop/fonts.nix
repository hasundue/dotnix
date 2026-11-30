{ pkgs, ... }:
let
  # UI font for developer apps: all weights are static faces, including
  # SemiBold. Only the Latin family is needed; the others pull in several
  # hundred MiB.
  ibm-plex-sans = pkgs.ibm-plex.override { families = [ "sans" ]; };
in
{
  fonts = {
    enableDefaultPackages = true;
    enableGhostscriptFonts = false;

    # Stylix installs its sans/serif/monospace/emoji packages, so only fonts
    # outside those roles belong here.
    packages = with pkgs; [
      ibm-plex-sans

      # Symbol font retained for fallback use
      iosevka
    ];
  };
}
