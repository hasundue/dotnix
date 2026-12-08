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

  # Shared base for the default and TH80 instances. One kanata process
  # cannot apply different layouts per keyboard (kanata discussion #1629),
  # so a second instance is also the way to give the TH80 its own mappings.
  defaultProfile = {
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
        ;; Plain Ctrl: a Caps tap must never emit henkan (see inputs.nix).
        caps lctl
        ;; Left Ctrl is spare and dedicated to IME through fcitx5 Henkan.
        ;; Real Ctrl stays on Caps and right Ctrl.
        lctl henkan
        rctl rctl
        spc  spc
      )

      ${prefixChords}
    '';
  };
in
{
  services.kanata = {
    enable = true;
    # One instance per keyboard with disjoint devices. Sharing one instance
    # would briefly unmap the internal keyboard on every Bluetooth reconnect
    # restart, and the module warns about device races between instances.
    keyboards = {
      # Host modules list their internal keyboards explicitly.
      default = defaultProfile // {
        devices = [ ];
      };

      # Epomaker TH80 V2 Bluetooth keyboard.
      th80 = defaultProfile // {
        devices = [
          "/dev/input/by-id/th80-bluetooth-keyboard"
        ];
      };
    };
  };

  # Restart only kanata-th80 when the TH80 reconnects. Kanata discovers
  # hotplugged devices through an inotify CREATE-only watch on /dev/input,
  # which Bluetooth reconnects can miss: no fresh device node (kanata
  # issue #1390), or group permissions arriving after kanata's scan
  # (kanata issue #2255). KERNEL=="event*" keeps the TH80's mouse and
  # consumer-control nodes from triggering restarts.
  services.udev.extraRules = lib.optionalString config.services.kanata.enable ''
    ACTION=="add", SUBSYSTEM=="input", KERNEL=="event*", ATTRS{name}=="TH80 V2 BT1 Keyboard", RUN+="${pkgs.systemd}/bin/systemctl restart kanata-th80.service"
  '';

  # /dev/uinput has ACL restrictions (steam uaccess rule), so DynamicUser
  # doesn't get access even with SupplementaryGroups=uinput
  # (nixpkgs issue #317282). Run as the normal user who already has
  # ACL-granted access.
  # Every kanata instance runs as the normal user for /dev/uinput access
  # (see above) and restarts when its generated config changes. Derived
  # from keyboards so new instances inherit this automatically.
  systemd.services = lib.mapAttrs' (
    keyboard: _:
    lib.nameValuePair "kanata-${keyboard}" {
      restartTriggers = [ config.services.kanata.keyboards.${keyboard}.configFile ];
      serviceConfig = {
        User = lib.mkForce "hasundue";
        DynamicUser = lib.mkForce false;
        PrivateUsers = lib.mkForce false;
      };
    }
  ) config.services.kanata.keyboards;
}
