# pi-system-demotion harness

Offline proof of the prompt-cache property behind
[`patches/pi-system-demotion.patch`](../../patches/pi-system-demotion.patch):
when the routed
model cannot take a system message mid-conversation, the provider-visible system
prompt text at
the head of the request must stay byte-identical from session start.

The harness imports the **patched built artifact** — it does not reimplement the
projection. It
loads `AgentSession` from `dist/core/agent-session.js` of a patched
`pi-coding-agent` build,
installs only `_installSystemDemotionProjection` on a bare session object, and
drives
`agent.transformContext`. The projected message list is resolved with the real
`@earendil-works/pi-ai` transcript helpers (the path the provider adapters use),
so the asserted
head text is the head text a provider would receive.

Covered:

1. Baseline: `resolveTranscript(ctx, false)` folds a mid-conversation section
   delta into the head,
   changing its text (the bug).
2. Demotion: head text equals the session-start head, the update appears exactly
   once as a
   user-role message at the original position, and the provider still resolves
   the same tool list.
3. Stability: a second projection is byte-identical, and a turn without a new
   system message only
   appends a tail.
4. Gate: `supportsMidConvoSystemMessages: true`, no prepared request, a
   forced-prompt run, and a
   transcript without any system message all pass through byte-identically.
5. Lifecycle: a new leading system message (compaction, rewind, fork) replaces
   the frozen head
   instead of leaving a stale one.
6. Wiring: the patch stashes the final model's support at both `prepareRequest`
   returns (the
   harness cannot run `prepareRequest` itself, so this one check is textual).

## Run

```bash
out=$(nix build --no-link --print-out-paths \
  '.#homeConfigurations."hasundue@x1carbon".config.programs.pi-coding-agent.package')
PI_AGENT_SESSION_JS="$out/lib/node_modules/pi-monorepo/dist/core/agent-session.js" \
  node tests/pi-system-demotion/run.mjs
```

`--agent-session <path>` works too, and `PI_PACKAGE_DIR` is accepted as a
fallback. `PI_AI_DIR`
overrides the pinned `@earendil-works/pi-ai` `dist` directory (default: the
store tree of
`pi-coding-agent-1.7.0` named in `run.mjs`). Plain `node` only: no network, no
model call, no
session files. Exits non-zero and prints the expected/actual values on the first
failed
assertion.
