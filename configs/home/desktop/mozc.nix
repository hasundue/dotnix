{ pkgs, lib, ... }:

let
  # Mozc keeps its settings in a binary protobuf DB under ~/.config/mozc and
  # offers no import or export, so the few values we pin are patched in place at
  # activation. ./mozc-config.py rewrites only the fields listed here, which
  # means everything set through "Mozc Settings" survives except these.
  settings = {
    # COMMA_PERIOD maps the comma and period keys to fullwidth ， and ．.
    "45" = 1; # punctuation_method
    # Suggestions are what draw a candidate window while typing. Turning both
    # off keeps the list hidden until the conversion key, leaving realtime
    # conversion (field 102, untouched) to convert the preedit as you type.
    "100" = 0; # use_history_suggest
    "101" = 0; # use_dictionary_suggest
  };

  # Numbers and symbols default to halfwidth preedit with conversion memory.
  # Punctuation and alphabet stay untouched, so fullwidth punctuation survives.
  # 0 is HALF_WIDTH, 1 is FULL_WIDTH, 2 is LAST_FORM (remember last choice).
  # Tilde and ?! stay at the Mozc default 1,2 for fullwidth-first input.
  characterFormRules = [
    {
      group = "0";
      preedit = 0;
      conversion = 2;
    }
    {
      group = "(){}[]";
      preedit = 0;
      conversion = 2;
    }
    {
      group = "\"'";
      preedit = 0;
      conversion = 2;
    }
    {
      group = ":;";
      preedit = 0;
      conversion = 2;
    }
    {
      group = "#%&@$^_|`\\";
      preedit = 0;
      conversion = 2;
    }
    {
      group = "~";
      preedit = 1;
      conversion = 2;
    }
    {
      group = "<>=+-/*";
      preedit = 0;
      conversion = 2;
    }
    {
      group = "?!";
      preedit = 1;
      conversion = 2;
    }
  ];
  characterFormRulesFile = pkgs.writeText "mozc-character-form-rules.json" (
    builtins.toJSON characterFormRules
  );

  # `Mozc Settings` in fcitx5-configtool runs `mozc_tool` from PATH, but the
  # nixpkgs package only installs it under $out/lib/mozc.
  mozcTool = pkgs.writeShellScriptBin "mozc_tool" ''
    exec ${pkgs.mozc}/lib/mozc/mozc_tool "$@"
  '';
in
{
  home.packages = [ mozcTool ];

  home.activation.mozcSettings = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    config="$HOME/.config/mozc/config1.db"
    if [ -f "$config" ]; then
      $DRY_RUN_CMD ${pkgs.python3.interpreter} ${./mozc-config.py} "$config" ${
        lib.concatStringsSep " " (lib.mapAttrsToList (field: value: "${field}=${toString value}") settings)
      } --rules ${characterFormRulesFile}
    fi
  '';
}
