# Flake apps: nixos-rebuild wrappers and home-manager build/activate.
# `pkgs` is expected to carry the flake's overlays (see `apps` in ../flake.nix).
{
  pkgs,
  username,
}:
let
  # Flags recommended by nix-output-monitor for pretty human output
  nomOpts = "--log-format internal-json -v";

  # Run a nixos-rebuild action as the nixos-{test,switch,boot} apps. The
  # toplevel already includes home-manager (used as a NixOS module), so one
  # build covers both; activation updates the system profile, so rollback
  # keeps working.
  #
  # No nom here: its only useful input is the build's internal-json stream, and
  # its status ticker repaints (and clears) the current line every second,
  # which would erase sudo's password prompt during activation. The *-build
  # apps keep nom.
  #
  # Elevation: as a normal user --elevate=sudo lets ng elevate only the
  # activation commands. Under `sudo nix run` no flag is passed, so ng neither
  # warns nor asks for the password a second time
  # (--ask-elevate-password has no root check in ng and would always prompt).

  # Declarative Pi configuration shared with the live Home Manager profile
  # (../configs/home/pi/default.nix). Evaluated here directly so the app stays
  # free of a full home-configuration evaluation; see
  # ../configs/home/pi/config.nix for why the file exists.
  piConfig = import ../configs/home/pi/config.nix { inherit pkgs; };
  piAppSettings = pkgs.writeText "pi-settings.json" (builtins.toJSON piConfig.settings);
  piAppKeybindings = pkgs.writeText "pi-keybindings.json" (builtins.toJSON piConfig.keybindings);

  # `pi`: run the Pi configuration declared by this checkout against an
  # isolated agent directory, side by side with the live Home Manager generation.
  #
  # The live `~/.pi/agent` is only read: its runtime-managed settings fields,
  # its credentials (copied once, never linked) and Herdr's installed state
  # extension. Every write goes to the trial state directory, so an experiment
  # cannot change the live profile.
  #
  # Usage:
  #   nix run .#pi
  #   nix run .#pi -- --model opencode-go/hy4-flash
  #
  # Extension sources come from the checkout when the command runs inside it,
  # so edits load without a rebuild; otherwise the store snapshot is used. Set
  # `PI_TRIAL_SOURCE` to point at a checkout explicitly. The trial state
  # directory defaults to `${XDG_STATE_HOME:-~/.local/state}/pi-trial` and can
  # be moved with `PI_TRIAL_STATE_DIR`.
  #
  # The app is named `pi` after the command it runs, but its state directory and
  # its `PI_TRIAL_*` variables keep the `pi-trial` name: `~/.local/state/pi`
  # already holds the skiff subagent sessions that both the live and the trial
  # run share, and `PI_*` is pi's own environment namespace
  # (PI_CODING_AGENT_DIR, PI_PACKAGE_DIR).
  piApp = pkgs.writeShellApplication {
    name = "pi";
    runtimeInputs = [
      pkgs.coreutils
      pkgs.jq
      pkgs.pi-coding-agent
    ]
    ++ piConfig.extraPackages;
    text = ''
      set -euo pipefail

      home="''${HOME:?HOME must be set}"
      live_agent="$home/.pi/agent"
      state_dir="''${PI_TRIAL_STATE_DIR:-''${XDG_STATE_HOME:-$home/.local/state}/pi-trial}"
      agent_dir="$state_dir/agent"
      data_home="''${XDG_DATA_HOME:-$home/.local/share}"

      # Compare canonical paths, not the literal strings: `realpath -m` folds a
      # trailing slash, `.`/`..`, relative components and symlinks without
      # requiring the target to exist, so `$HOME/.pi/`, a relative state dir, and
      # a state dir symlinked to the live one all still match the live directory.
      agent_real="$(realpath -m -- "$agent_dir")"
      live_real="$(realpath -m -- "$live_agent")"
      if [[ $agent_real == "$live_real" ]]; then
        printf 'pi: refusing to use the live agent directory %s\n' "$live_real" >&2
        exit 1
      fi

      # Prefer the checkout for live edits: PI_TRIAL_SOURCE, or the nearest
      # ancestor of the working directory that looks like this repository.
      # Without one, fall back to the store snapshot. Resolve first: the walk
      # needs an absolute path to terminate, and the links below must not be
      # relative to the link's own directory.
      source_root=""
      dir="$(realpath -m -- "''${PI_TRIAL_SOURCE:-$PWD}")"
      while :; do
        if [[ -f $dir/flake.nix && -d $dir/configs/home/pi/agent/extensions ]]; then
          source_root="$dir"
          break
        fi
        if [[ $dir == / ]]; then
          break
        fi
        dir="$(dirname "$dir")"
      done

      if [[ -n $source_root ]]; then
        agent_source="$source_root/configs/home/pi/agent"
      else
        agent_source="${../configs/home/pi/agent}"
      fi

      mkdir -p "$agent_dir"
      shopt -s nullglob

      # Drop links whose checkout file disappeared, so a trial does not keep
      # reading a resource the working tree deleted.
      for link in "$agent_dir"/*; do
        if [[ -L $link && ! -e $link ]]; then
          rm -f "$link"
        fi
      done

      # Link the user-level files (AGENTS.md, prompts/, models.json, ...) so a
      # trial session reads working-tree edits. settings.json, keybindings.json,
      # auth.json and Herdr's state extension stay trial-owned below.
      for entry in "$agent_source"/*; do
        name="$(basename "$entry")"
        if [[ $name == extensions ]]; then
          continue
        fi
        ln -sfnT "$entry" "$agent_dir/$name"
      done

      # Regenerate the declared settings on every run. The live file contributes
      # runtime-managed fields (default model, enabled models, history) and the
      # checkout declarations win over it, mirroring the live impure-config
      # merger. A trial's own /settings edits are therefore ephemeral.
      if [[ -f $live_agent/settings.json ]]; then
        jq -s '.[0] * .[1]' "$live_agent/settings.json" "${piAppSettings}" \
          > "$agent_dir/settings.json"
      else
        cp "${piAppSettings}" "$agent_dir/settings.json"
      fi
      if [[ -n $source_root ]]; then
        jq --arg path "$agent_source/extensions" --arg store "${../configs/home/pi/agent/extensions}" \
          '.extensions = [(.extensions // [])[] | if startswith($store) then $path + .[($store | length):] else . end]' \
          "$agent_dir/settings.json" > "$agent_dir/settings.json.tmp"
        mv "$agent_dir/settings.json.tmp" "$agent_dir/settings.json"
      fi

      install -m 644 "${piAppKeybindings}" "$agent_dir/keybindings.json"

      # Credentials stay out of the store and out of the live directory: copy the
      # live file once, after which the trial owns it. A symlink would put pi's
      # lock on the live file (see configs/home/pi/default.nix).
      if [[ -f $agent_dir/auth.json ]]; then
        chmod 600 "$agent_dir/auth.json"
      elif [[ -f $live_agent/auth.json ]]; then
        install -m 600 "$live_agent/auth.json" "$agent_dir/auth.json"
        printf 'pi: copied a credentials snapshot from %s\n' "$live_agent/auth.json" >&2
      else
        printf 'pi: no %s/auth.json to copy; log in inside the trial\n' "$live_agent" >&2
      fi

      # Herdr's state extension is installed by its own module, not by this
      # checkout. Link the live file read-only: the trial then reports state,
      # and handoffArgs() finds the extension at its own agent directory.
      herdr_state="$live_agent/extensions/herdr-agent-state.ts"
      if [[ -f $herdr_state ]]; then
        mkdir -p "$agent_dir/extensions"
        ln -sfnT "$herdr_state" "$agent_dir/extensions/herdr-agent-state.ts"
      fi

      export PI_CODING_AGENT_DIR="$agent_dir"
      # Keep docs links working: the live profile exports the same joined package
      # root. Without it, pi resolves its own package directory.
      if [[ -d $data_home/pi/package ]]; then
        export PI_PACKAGE_DIR="$data_home/pi/package"
      fi

      exec pi "$@"
    '';
    meta = {
      description = "Run the checkout's Pi configuration in an isolated agent directory";
      mainProgram = "pi";
    };
  };

  nixosApp =
    action:
    pkgs.writeShellScriptBin "nixos-${action}" ''
      set -euo pipefail
      args=(--flake '.#'$(hostname))
      if [ "$(id -u)" -ne 0 ]; then
        args+=(--elevate=sudo)
      fi
      exec nixos-rebuild ${action} "''${args[@]}" "$@"
    '';

in
{
  # Run this checkout's Pi configuration in an isolated agent directory, so a
  # new setting or extension can be tried beside the live generation. Writes
  # nothing outside the trial state directory. Built here rather than as a
  # flake package: a trial is an entry point, not a dependency, so there is no
  # `nix build .#pi` surface.
  "pi" = {
    type = "app";
    program = "${piApp}/bin/pi";
  };

  # Build only, for inspection (no sudo; leaves ./result-home)
  "home-build" = {
    type = "app";
    program = "${pkgs.writeShellScriptBin "home-build" ''
      set -euo pipefail
      target='.#homeConfigurations."${username}@'"$(hostname)"'".activationPackage'
      if [ -t 1 ] && [ -z "''${NOM_DISABLE:-}" ]; then
        exec nix build "$target" \
          ${nomOpts} "$@" -o result-home 2>&1 | ${pkgs.nix-output-monitor}/bin/nom --json
      else
        exec nix build "$target" \
          "$@" -o result-home
      fi
    ''}/bin/home-build";
  };

  # Build and activate the home-manager generation (no sudo). The same command
  # the `hms` alias runs, so there is no pre-built generation to activate by
  # mistake.
  "home-switch" = {
    type = "app";
    program = "${pkgs.writeShellScriptBin "home-switch" ''
      set -euo pipefail
      flake=".#${username}@$(hostname)"
      if [ -t 1 ] && [ -z "''${NOM_DISABLE:-}" ]; then
        # Home Manager and the activation script write their chatter to
        # stdout, while Nix's internal-json log and real errors use stderr.
        # Keep stderr on screen and capture stdout, replaying it on failure.
        log="''${XDG_CACHE_HOME:-$HOME/.cache}/home-manager/switch.log"
        mkdir -p "$(dirname "$log")"
        if ! ${pkgs.home-manager}/bin/home-manager \
          ${nomOpts} switch --flake "$flake" "$@" \
          2>&1 1>"$log" | ${pkgs.nix-output-monitor}/bin/nom --json
        then
          cat "$log" >&2
          exit 1
        fi
      else
        exec ${pkgs.home-manager}/bin/home-manager switch --flake "$flake" "$@"
      fi
    ''}/bin/home-switch";
  };

  # Build NixOS + home-manager (no sudo; leaves ./result)
  "nixos-build" = {
    type = "app";
    program = "${pkgs.writeShellScriptBin "nixos-build" ''
      set -euo pipefail
      if [ -t 1 ] && [ -z "''${NOM_DISABLE:-}" ]; then
        exec nixos-rebuild build --flake '.#'$(hostname) \
          ${nomOpts} "$@" 2>&1 | ${pkgs.nix-output-monitor}/bin/nom --json
      else
        exec nixos-rebuild build --flake '.#'$(hostname) "$@"
      fi
    ''}/bin/nixos-build";
  };

  # Switch to the new toplevel
  "nixos-switch" = {
    type = "app";
    program = "${nixosApp "switch"}/bin/nixos-switch";
  };

  # Test the new toplevel without making it the default
  "nixos-test" = {
    type = "app";
    program = "${nixosApp "test"}/bin/nixos-test";
  };

  # Set the boot entry for the next reboot
  "nixos-boot" = {
    type = "app";
    program = "${nixosApp "boot"}/bin/nixos-boot";
  };
}
