{
  config,
  lib,
  pkgs,
  ...
}:
let
  # Shared with the `pi` flake app, which runs these settings against an
  # isolated agent directory instead of activating a generation.
  piConfig = import ./config.nix { inherit pkgs; };
  opencodeGoKey = config.age.secrets."api/opencode-go".path;
  piAuthFile = "${config.programs.pi-coding-agent.configDir}/auth.json";
  piPackage = config.programs.pi-coding-agent.package;
  piPackageRoot = pkgs.symlinkJoin {
    name = "pi-package-root";
    paths = [
      "${piPackage}/lib/node_modules/pi-monorepo"
      (pkgs.linkFarm "pi-source" [
        {
          name = "src";
          path = "${piPackage.src}/packages/coding-agent/src";
        }
      ])
    ];
  };
  # Pi loads every direct `.md` child of prompts/ as a `/` command, so
  # LICENSE.md must not reach the agent directory.
  piPrompts = pkgs.linkFarm "pi-agent-prompts" (
    lib.mapAttrsToList (name: _: {
      name = name;
      path = ./agent/prompts/${name};
    }) (builtins.removeAttrs (builtins.readDir ./agent/prompts) [ "LICENSE.md" ])
  );
in
{
  imports = [ ./zotero.nix ];

  programs.pi-coding-agent = {
    enable = true;

    # Keep settings.json writable: pi rewrites it (/model, changelog), so only
    # the declared keys are merged in.
    mutableSettings = true;
  }
  // piConfig;

  # TEMPORARY: Pi resolves auth.json symlinks before locking, which makes a
  # Nix-store-backed file fail because the store is read-only. Remove this
  # workaround once upstream handles that case:
  # https://github.com/earendil-works/pi/pull/11787#issuecomment-6846777190
  home.activation.piAuth = lib.hm.dag.entryAfter [ "linkGeneration" ] (
    lib.hm.generators.mkImpureConfigMerger {
      inherit pkgs;
      format = "json";
      empty = "{}";
      mode = "600";
      path = piAuthFile;
      staticSettings = pkgs.writeText "pi-auth.json" (
        builtins.toJSON {
          "opencode-go" = {
            type = "api_key";
            key = "!${pkgs.coreutils}/bin/cat ${opencodeGoKey}";
          };
        }
      );
      # Keep credentials for other providers and runtime-managed fields, while
      # making the declared opencode-go values authoritative.
      jqOperation = "$dynamic * $static";
    }
    + ''
      if [[ ! -v DRY_RUN ]]; then
        ${lib.getExe' pkgs.coreutils "chmod"} 600 ${lib.escapeShellArg piAuthFile}
      fi
    ''
  );

  # Store-backed links are read-only: edit the repository and activate to change
  # any of these files. settings.json and auth.json stay writable (see above).
  #
  # Every entry under ./agent becomes ".pi/agent/<name>", so a new file or
  # directory there needs no change in this file. extensions is excluded: it is
  # wired through programs.pi-coding-agent.settings.extensions instead.
  # prompts is overridden below to leave LICENSE.md in the repository only.
  home.file =
    lib.mapAttrs' (
      name: _:
      lib.nameValuePair ".pi/agent/${name}" {
        source = ./agent + "/${name}";
      }
    ) (builtins.removeAttrs (builtins.readDir ./agent) [ "extensions" ])
    // {
      ".pi/agent/prompts".source = piPrompts;
    };

  # auth.json is created as a regular mutable file by home.activation.piAuth:
  # Pi's lock must be writable, and other providers' credentials may change.

  # Pi resolves its own docs paths from getPackageDir(), which honours
  # PI_PACKAGE_DIR for Nix/Guix. The joined root also carries the coding-agent
  # src/, so docs links like ../src/... resolve locally.
  xdg.dataFile."pi/package".source = piPackageRoot;
  home.sessionVariables.PI_PACKAGE_DIR = "${config.xdg.dataHome}/pi/package";
}
