{
  config,
  lib,
  ...
}:

let
  chordTimeout = 200;

  # F13 is seen by fcitx5 as Tools, its DeactivateKeys. Deactivation is
  # idempotent, so the command key after the prefix is never eaten as preedit.
  prefix = "(macro F13 C-spc)";

  prefixChords = ''
    (defchordsv2
      (caps spc) ${prefix} ${toString chordTimeout} first-release ()
      (lctl spc) ${prefix} ${toString chordTimeout} first-release ()
      (rctl spc) ${prefix} ${toString chordTimeout} first-release ()
    )
  '';
in
{
  services.kanata = {
    enable = true;
    keyboards = {
      # Host modules list their internal keyboards explicitly.
      default = {
        devices = [ ];
        extraDefCfg = ''
          process-unmapped-keys yes
          concurrent-tap-hold yes
        '';
        config = ''
          (defsrc
            caps
            lctl
            rctl
            spc)

          (deflayermap (default-layer)
            caps lctl
            lctl lctl
            rctl rctl
            spc  spc
          )

          ${prefixChords}
        '';
      };
    };
  };

  # /dev/uinput has ACL restrictions (steam uaccess rule), so DynamicUser
  # doesn't get access even with SupplementaryGroups=uinput.
  # Run as the normal user who already has ACL-granted access.
  systemd.services = {
    kanata-default = {
      restartTriggers = [ config.services.kanata.keyboards.default.configFile ];
      serviceConfig = {
        User = lib.mkForce "hasundue";
        DynamicUser = lib.mkForce false;
        PrivateUsers = lib.mkForce false;
      };
    };
  };
}
