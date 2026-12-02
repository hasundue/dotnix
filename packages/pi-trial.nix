# `pi-trial`: run the Pi configuration declared by this checkout against an
# isolated agent directory, side by side with the live Home Manager generation.
#
# The live `~/.pi/agent` is only read: its runtime-managed settings fields, its
# credentials (copied once, never linked), and Herdr's installed state
# extension. Every write goes to the trial state directory, so an experiment
# cannot change the live profile.
#
# Usage:
#   nix run .#pi-trial
#   nix run .#pi-trial -- --model opencode-go/hy4-flash
#
# Extension sources come from the checkout when the command runs inside it, so
# edits load without a rebuild; otherwise the store snapshot built here is
# used. Set `PI_TRIAL_SOURCE` to point at a checkout explicitly. The trial state
# directory defaults to `${XDG_STATE_HOME:-~/.local/state}/pi-trial` and can be
# moved with `PI_TRIAL_STATE_DIR`.
{
  writeShellApplication,
  writeText,
  coreutils,
  jq,
  pi-coding-agent,
  piConfig,
  piAgentDir,
  piExtensions,
}:
let
  settingsJson = writeText "pi-trial-settings.json" (builtins.toJSON piConfig.settings);
  keybindingsJson = writeText "pi-trial-keybindings.json" (builtins.toJSON piConfig.keybindings);
in
writeShellApplication {
  name = "pi-trial";
  runtimeInputs = [
    coreutils
    jq
    pi-coding-agent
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
      printf 'pi-trial: refusing to use the live agent directory %s\n' "$live_real" >&2
      exit 1
    fi

    # Prefer the checkout for live edits: PI_TRIAL_SOURCE, or the nearest
    # ancestor of the working directory that looks like this repository.
    # Without one, fall back to the store snapshot built into this package.
    # Resolve first: the walk needs an absolute path to terminate, and the
    # links below must not be relative to the link's own directory.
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
      agent_source="${piAgentDir}"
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
      jq -s '.[0] * .[1]' "$live_agent/settings.json" "${settingsJson}" \
        > "$agent_dir/settings.json"
    else
      cp "${settingsJson}" "$agent_dir/settings.json"
    fi
    if [[ -n $source_root ]]; then
      jq --arg path "$agent_source/extensions" --arg store "${piExtensions}" \
        '.extensions = [(.extensions // [])[] | if . == $store then $path else . end]' \
        "$agent_dir/settings.json" > "$agent_dir/settings.json.tmp"
      mv "$agent_dir/settings.json.tmp" "$agent_dir/settings.json"
    fi

    install -m 644 "${keybindingsJson}" "$agent_dir/keybindings.json"

    # Credentials stay out of the store and out of the live directory: copy the
    # live file once, after which the trial owns it. A symlink would put pi's
    # lock on the live file (see configs/home/pi/default.nix).
    if [[ -f $agent_dir/auth.json ]]; then
      chmod 600 "$agent_dir/auth.json"
    elif [[ -f $live_agent/auth.json ]]; then
      install -m 600 "$live_agent/auth.json" "$agent_dir/auth.json"
      printf 'pi-trial: copied a credentials snapshot from %s\n' "$live_agent/auth.json" >&2
    else
      printf 'pi-trial: no %s/auth.json to copy; log in inside the trial\n' "$live_agent" >&2
    fi

    # Herdr's state extension is installed by its own module, not by this
    # checkout. Link the live file read-only: the trial then reports state, and
    # handoffArgs() finds the extension at its own agent directory.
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
    # The checkout's extensions are not the installed copy, so a worktree
    # handoff must load them explicitly, exactly like the activated shape it
    # mirrors.
    if [[ -n $source_root ]]; then
      export HERDR_WORKTREE_DEV=1
    fi

    exec pi "$@"
  '';
  meta = {
    description = "Run the checkout's Pi configuration in an isolated agent directory";
    mainProgram = "pi-trial";
  };
}
