# pi-system-demotion harness

Offline proof of the prompt-cache property behind
[`patches/pi-system-demotion.patch`](../../patches/pi-system-demotion.patch):
when the routed provider collapses the request head (no mid-conversation system
messages and no synthetic tool search), the provider-visible system prompt text
at the head of the request must stay byte-identical from session start.

The harness imports the **patched built artifact** — it does not reimplement the
projection. It loads `AgentSession` from `dist/core/agent-session.js` of a
patched `pi-coding-agent` build, installs only
`_installSystemDemotionProjection` on a bare session object, and drives
`agent.transformContext`. The projected message list is resolved with the real
`@earendil-works/pi-ai` transcript helpers (the path the provider adapters use),
so the asserted head text is the head text a provider would receive.

Covered:

1. Baseline: `resolveTranscript(ctx, false)` folds a mid-conversation section
   delta into the head, changing its text (the bug).
2. Demotion: head text equals the session-start head, the update appears exactly
   once as a user-role message at the original position, and the provider still
   resolves the same tool list.
3. Stability: a second projection is byte-identical, and a turn without a new
   system message only appends a tail.
4. Gate: only a genuinely collapsing shape is demoted. The resolution matches
   pi-ai's `getResponsesToolSupport` (`api/openai-responses-shared.js`) with the
   adapters' `?? false` for both flags: `supportsMidConvoSystemMessages: true`,
   `supportsToolSearch: true` with the mid-conversation flag unset, no prepared
   request, a forced-prompt run, and a transcript without any system message all
   pass through byte-identically.
5. Aliasing: the captured head deep-copies the leading message's content, so an
   in-place mutation of the transcript (even one the prompt identity ignores,
   such as a text block's `textSignature`) cannot change the frozen head.
6. Lifecycle: a new leading system message (compaction, rewind, fork) replaces
   the frozen head instead of leaving a stale one.
7. Wiring: the patch stashes the final model's resolution at both
   `prepareRequest` returns (the harness cannot run `prepareRequest` itself, so
   this one check is textual).

## Run

```bash
out=$(nix build --no-link --print-out-paths \
  '.#homeConfigurations."hasundue@x1carbon".config.programs.pi-coding-agent.package')
PI_AGENT_SESSION_JS="$out/lib/node_modules/pi-monorepo/dist/core/agent-session.js" \
  node tests/pi-system-demotion/run.mjs
```

`--agent-session <path>` works too, and `PI_PACKAGE_DIR` is accepted as a
fallback. `PI_AI_DIR` overrides the pinned `@earendil-works/pi-ai` `dist`
directory (default: the store tree of `pi-coding-agent-1.7.0` named in
`run.mjs`). Plain `node` only: no network, no model call, no session files.
Exits non-zero and prints the expected/actual values on the first failed
assertion.

## Measured results

Observed measurement, not a repeatable test: a live run against
`opencode-go/muse-spark-1.3-contributor` (openai-responses; no
`supportsMidConvoSystemMessages`), 3-turn sessions with the patched and
unpatched package, reading each request's `input` / `cacheRead` token counts.

| change mid-session   | variant   | affected turn | `input` / `cacheRead`    |
| -------------------- | --------- | ------------- | ------------------------ |
| prompt section added | patched   | 2             | **147 / 6257**           |
| prompt section added | unpatched | 2             | **6381 / 0** (full bill) |
| tool removed         | patched   | 3             | **5731 / 753**           |
| tool removed         | unpatched | 3             | **6243 / 0**             |

A 2-turn confirmation reproduced the same split: patched `44 / 6257` then
`144 / 6257`; unpatched `44 / 6257` then `6353 / 0`. Control turns without a
change held `6257` cache-read tokens in both variants. So a mid-session section
change no longer rewrites the head, and the request keeps its cached prefix.

Known gaps, all confirmed by that run:

- **Tool-list changes remain a cache boundary for this provider.** One tool
  removal still dropped `cacheRead` to `753` of a ~6.5k-token prompt even though
  the system text stayed byte-identical. The flexible-Lead `delegate_agent` miss
  is therefore only half fixed: the section half is closed, the
  `message_chief` → `message_manager` tool swap still rebills nearly the whole
  prompt.
- **Demoted updates lose system authority.** The model reasoned that the demoted
  update "arrived in the user channel, not from a system or developer principal"
  and refused it, so an update the model must obey (tool guidance, the cwd
  notice) can be rejected as user input.
- **Cache-warmer requests bypass `transformContext`**, so a warmer warms the
  provider-side collapsed prefix that the demoted request never matches. Warming
  is not useful for these models until warmers run through the same projection.
- **Gate policy:** a model without an explicit `supportsMidConvoSystemMessages:
  true` and without `supportsToolSearch` collapses on the wire today, so that is
  where demotion applies.
