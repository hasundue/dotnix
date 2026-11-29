{
  config,
  pkgs,
  lib,
  ...
}:

{
  imports = [
    ./battery.nix
    ./hardware-configuration.nix

    ../../nixos
    ../../nixos/desktop
  ];

  # The firmware's 75/80 window kept the pack off a true full charge for years,
  # so the gauge never relearned the top endpoint and the machine cut power at
  # twenty-something percent. Keep a window, because it is what slows wear, but
  # a wider one; run the cycle in ./battery.nix when the gauge drifts again.
  dotnix.battery.chargeThresholds = {
    start = 85;
    stop = 90;
  };

  # Calibration spans an involuntary power-off, so it is a specialisation
  # instead of a flag someone has to remember to turn off: the next boot lands
  # on the base system again. Activate it for good with
  #
  #   nix run .#nixos-switch -- --specialisation calibration
  #
  # or for the running session only with
  #
  #   nix run .#nixos-test -- --specialisation calibration
  specialisation.calibration.configuration.dotnix.battery.calibration = true;

  boot.loader = {
    systemd-boot.enable = true;
    efi.canTouchEfiVariables = true;
  };

  environment = {
    systemPackages = with pkgs; [
      brightnessctl
    ];
  };

  hardware = {
    graphics = {
      enable = true;
      extraPackages = with pkgs; [ libva ];
    };

    # nixos-hardware's generic ThinkPad profile (pulled in by the X1 Extreme
    # module) assumes the TrackPoint is named "TPPS/2 IBM TrackPoint", but this
    # machine reports "TPPS/2 ALPS TrackPoint". Without this override the
    # trackpoint udev rule and trackpoint.service match nothing.
    trackpoint.device = "TPPS/2 ALPS TrackPoint";
  };

  networking = {
    hostName = "x1carbon";

    networkmanager = {
      enable = true;

      # Without a URI NetworkManager skips connectivity checking and reports an
      # optimistic "full" whenever a default route exists, so nothing can ever
      # observe a captive portal. The URI answers 204 with an empty body, and
      # `response = ""` says exactly that is expected: a redirect or any body
      # then counts as a portal.
      #
      # `interval` is a ceiling, not a fixed rate: the probe starts at one
      # second after a connection comes up and doubles until it reaches this
      # value. Joining a network therefore detects a portal immediately, and
      # 300 keeps the idle traffic to one request every five minutes.
      settings.connectivity = {
        uri = "http://connectivity-check.ubuntu.com/";
        interval = 300;
        response = "";
      };
    };
  };

  # The RMI4 PS/2 pass-through (serio2) carries both the TrackPoint motion and
  # the three physical click buttons. After resume it occasionally stays
  # unbound from psmouse, which silently kills the buttons until reboot.
  # Re-bind it on every resume; the write fails harmlessly when already bound.
  powerManagement.resumeCommands = ''
    echo -n serio2 > /sys/bus/serio/drivers/psmouse/bind 2>/dev/null || true
    ${config.systemd.package}/bin/udevadm trigger \
      --action=add --attr-match=name="${config.hardware.trackpoint.device}"
  '';

  security.pam.services = {
    swaylock.fprintAuth = true;
  };

  # Allow btop to monitor Intel GPU usage without sudo
  security.wrappers.btop = {
    owner = "root";
    group = "root";
    source = lib.getExe pkgs.btop |> toString;
    capabilities = "cap_perfmon=+ep";
  };

  services = {
    actkbd = {
      enable = true;
      bindings = [
        {
          keys = [ 232 ];
          events = [ "key" ];
          command = "brightnessctl set 5%-";
        }
        {
          keys = [ 233 ];
          events = [ "key" ];
          command = "brightnessctl set +5%";
        }
      ];
    };
    automatic-timezoned.enable = true;
    avahi.enable = lib.mkIf (config.services.geoclue2.enable) true;

    # Support for Validity vfs0097 fingerprint reader using python-validity backend
    "06cb-009a-fingerprint-sensor" = {
      enable = true;
      backend = "python-validity";
    };

    geoclue2.enable = true;
    kanata.keyboards.default.devices = [
      # X1 Carbon built-in keyboard.
      "/dev/input/by-path/platform-i8042-serio-0-event-kbd"
    ];
    upower.enable = true;
  };
}
