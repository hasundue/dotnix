{
  # Kernel-level input quirks. CapsLock→Ctrl lives in kanata.nix instead:
  # keeping Caps distinguishable from left Ctrl lets a left-Ctrl tap
  # toggle IME without Caps taps doing the same.
  services.udev.extraHwdb = ''
    # Logitech ERGO M575 / M575S is a trackball, not a plain mouse.
    # Niri uses ID_INPUT_TRACKBALL to select the input.trackball settings.
    id-input:modalias:input:b0005v046DpB027*
     ID_INPUT_TRACKBALL=1
     ID_INPUT=1
  '';

  # Stable TH80 device paths survive Bluetooth reconnects: the kernel event
  # number shifts on every reconnect, so match the keyboard interface by
  # name. The mouse and consumer-control nodes are left alone.
  services.udev.extraRules = ''
    ACTION=="add", SUBSYSTEM=="input", KERNEL=="event*", ATTRS{name}=="TH80 V2 BT1 Keyboard", SYMLINK+="input/by-id/th80-bluetooth-keyboard"
  '';
}
