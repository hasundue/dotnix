{
  config,
  lib,
  pkgs,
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
    # The two instances select disjoint devices through stable explicit paths.
    keyboards = {
      # Right Shift tap → Up arrow, hold → right Shift
      # Targets only the RK61 through stable udev symlinks.
      rk61 = {
        devices = [
          # RK61 USB keyboard interface.
          "/dev/input/by-id/rk61-usb-keyboard"
          # RK61 Bluetooth keyboard.
          "/dev/input/by-id/rk61-bluetooth-keyboard"
        ];
        extraDefCfg = ''
          process-unmapped-keys yes
          concurrent-tap-hold yes
        '';
        config = ''
          (defsrc
            caps
            lctl
            rshift
            lsft
            /
            ralt
            comp
            rctl
            spc)

          (deflayermap (default-layer)
            caps lctl
            lctl lctl
            rshift (tap-hold 150 100 up rshift)
            lsft   _
            /      /
            ralt   left
            comp   down
            rctl   rght
            spc    spc
          )

          ${prefixChords}
        '';
      };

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

  # Restart kanata when the RK61 reconnects — inotify can miss it after
  # frequent Bluetooth/USB disconnects/reconnects.
  services.udev.extraRules = lib.optionalString config.services.kanata.enable ''
    ACTION=="add", SUBSYSTEM=="input", ATTRS{name}=="BT5.0 KB Keyboard", RUN+="${pkgs.systemd}/bin/systemctl restart kanata-rk61.service"
    ACTION=="add", SUBSYSTEM=="input", ATTRS{name}=="SINO WEALTH Gaming KB ", RUN+="${pkgs.systemd}/bin/systemctl restart kanata-rk61.service"
  '';

  # /dev/uinput has ACL restrictions (steam uaccess rule), so DynamicUser
  # doesn't get access even with SupplementaryGroups=uinput.
  # Run as the normal user who already has ACL-granted access.
  systemd.services = {
    kanata-rk61 = {
      restartTriggers = [ config.services.kanata.keyboards.rk61.configFile ];
      serviceConfig = {
        User = lib.mkForce "hasundue";
        DynamicUser = lib.mkForce false;
        PrivateUsers = lib.mkForce false;
      };
    };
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
