{
  config,
  lib,
  pkgs,
  ...
}:
let
  pluginId = "local.worktree-handoff";
  pluginDir = "${config.home.homeDirectory}/.config/herdr/plugins/worktree-handoff";
  bash = lib.getExe pkgs.bash;
  jq = lib.getExe pkgs.jq;
  herdr = lib.getExe pkgs.herdr;
  timeout = lib.getExe' pkgs.coreutils "timeout";

  # The tool writes one JSON file per handoff into this plugin's state dir.
  # The action consumes jobs in filename order and keeps each job as .running
  # until agent start succeeds. Failed jobs become .failed and are not replayed.
  # Each job carries a prepared copy of the source session, which --session opens
  # so the provider session identity survives the move.
  handoffScript = ''
    set -euo pipefail

    state_dir=''${HERDR_PLUGIN_STATE_DIR:?HERDR_PLUGIN_STATE_DIR is required}
    shopt -s nullglob
    for job in "$state_dir"/handoff-*.json; do
      mv "$job" "$job.running" || continue
      agent=$(${jq} -er '.agent' "$job.running")
      pane=$(${jq} -er '.pane' "$job.running")
      session=$(${jq} -er '.session' "$job.running")
      old_pane=$(${jq} -er '.oldPane' "$job.running")
      readarray -t extra < <(${jq} -r '.extraArgs // [] | .[]' "$job.running")
      # Wait briefly for the destination shell to settle before starting an agent.
      # `agent start` needs an interactive prompt, but a freshly opened pane may
      # still be running its startup command. Reuse the pane-free check and cap
      # the wait so a handoff never blocks indefinitely.
      deadline=$((SECONDS + 10))
      until pane_json=$(${timeout} 2s ${herdr} pane get "$pane" 2>/dev/null) && \
        ${jq} -e '(.result.pane.agent // null) == null and ((.result.pane.agent_session.value // "") == "")' \
        <<<"$pane_json" >/dev/null 2>&1; do
        (( SECONDS < deadline )) || break
        sleep 1
      done
      # A name is unique among live agents, and the source agent keeps its name until
      # its pane closes after this start. Retire the source name first so the
      # destination can inherit it; restore it when the start fails.
      retired=
      if source_agent=$(${timeout} 2s ${herdr} agent get "$old_pane" 2>/dev/null) && \
        [[ "$(${jq} -r '.result.agent.name // empty' <<<"$source_agent")" == "$agent" ]]; then
        for _ in 1 2 3; do
          retired="''${agent:0:20}-old-$RANDOM"
          ${herdr} agent rename "$old_pane" "$retired" >/dev/null 2>&1 && break
          retired=
        done
      fi
      started=
      for attempt in 1 2 3; do
        if output=$(${herdr} agent start "$agent" --kind pi --pane "$pane" --timeout 120000 -- \
          "''${extra[@]}" -a --session "$session" 2>&1); then
          started=1
          break
        else
          status=$?
        fi
        # Retry only transient pane contention; every other error is final.
        if (( attempt < 3 )) && [[ "$output" == *agent_pane_busy* || "$output" == *timeout* ]]; then
          sleep 2
          continue
        fi
        break
      done
      if [[ -n "$started" ]]; then
        rm -f "$job.running"
      else
        if [[ -n "$retired" ]]; then
          ${herdr} agent rename "$old_pane" "$agent" >/dev/null 2>&1 || true
        fi
        # A start that never registered an agent leaves a prepared session the next
        # move would reject as a duplicate. Remove it only when the pane is free.
        if pane_json=$(${timeout} 2s ${herdr} pane get "$pane" 2>/dev/null) && \
          ${jq} -e '(.result.pane.agent // null) == null and ((.result.pane.agent_session.value // "") == "")' \
          <<<"$pane_json" >/dev/null 2>&1; then
          rm -f "$session" || true
        fi
        printf '%s\n' "$output" > "$job.error"
        mv "$job.running" "$job.failed"
        ${herdr} notification show "Worktree handoff failed" \
          --body "Could not start $agent in $pane: $output" || true
        if source_focused=$(${timeout} 2s ${herdr} pane get "$old_pane" 2>/dev/null | ${jq} -er '.result.pane.focused == true' 2>/dev/null); then
          if [[ "$source_focused" == "true" ]]; then
            ${herdr} workspace focus "''${old_pane%%:*}" || true
          fi
        fi
        printf '%s\n' "$output" >&2
        exit "$status"
      fi
    done
  '';

  manifest = ''
    id = "${pluginId}"
    name = "Worktree Handoff"
    version = "1.0.0"
    min_herdr_version = "0.9.0"
    description = "Open prepared Pi sessions queued by herdr_worktree_move"
    platforms = [ "linux", "macos" ]

    [[actions]]
    id = "handoff"
    title = "Worktree handoff"
    description = "Open the prepared Pi session queued by herdr_worktree_move"
    command = [ "${bash}", "${pluginDir}/handoff.sh" ]
  '';
in
{
  home.file.".config/herdr/plugins/worktree-handoff/herdr-plugin.toml".text = manifest;
  home.file.".config/herdr/plugins/worktree-handoff/handoff.sh".text = handoffScript;

  home.activation.linkHerdrWorktreeHandoff = lib.hm.dag.entryAfter [ "writeBoundary" ] ''
    if [[ -v DRY_RUN ]]; then
      $DRY_RUN_CMD ${herdr} plugin link ${lib.escapeShellArg pluginDir}
    else
      plugins=$(${herdr} plugin list --json)
      if ! ${jq} -e --arg id "${pluginId}" --arg dir ${lib.escapeShellArg pluginDir} \
        '.result.plugins | any(.plugin_id == $id and .plugin_root == $dir)' <<<"$plugins" >/dev/null; then
        ${herdr} plugin unlink ${lib.escapeShellArg pluginId} >/dev/null 2>&1 || true
        ${herdr} plugin link ${lib.escapeShellArg pluginDir} >/dev/null
      fi
    fi
  '';
}
