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

    packages = with pkgs; [
      ibm-plex-sans

      # Variable-width Japanese UI, including stylix sans/serif and Zed UI
      noto-fonts-cjk-sans

      plemoljp-nf

      # Symbol font retained for fallback use
      iosevka
    ];
  };
}
