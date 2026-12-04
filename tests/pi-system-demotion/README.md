# pi-system-demotion harness

Offline proof of the prompt-cache property behind
[`patches/pi-system-demotion.patch`](../../patches/pi-system-demotion.patch):
when the routed provider collapses the request head
(`compat.supportsMidConvoSystemMessages`
is not `true`), the provider-visible system prompt text at the head of the
request
must stay byte-identical from session start.

The harness imports the **patched built artifact** — it does not reimplement the
projection. It loads `AgentSession` from `dist/core/agent-session.js` of a
patched `pi-coding-agent` build, installs only
`_installSystemDemotionProjection` on a bare session object, and drives
`agent.transformContext`. Because that setup bypasses the constructor, the
constructor's install call is asserted textually against the same built
artifact (item 7). The projected message list is resolved with the real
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
4. Gate: the collapse decision matches pi-ai's `resolveTranscript(context,
   getCompat(model).supportsMidConvoSystemMessages)`
   (`api/openai-responses.js`),
   which consults only that flag, with `getCompat` resolving it `?? false`.
   `supportsMidConvoSystemMessages: true`, no prepared request, a forced-prompt
   run, and a transcript without any system message all pass through
   byte-identically. A `supportsToolSearch: true` model (mid-conversation flag
   unset) still collapses its head, so it **is** demoted; that case pins the
   documented trade-off: the frozen head and the same tool names under the
   `"additions"` delivery shape, but no anchored additions.
5. Aliasing: the captured head deep-copies the leading message's content, so an
   in-place mutation of the transcript (even one the prompt identity ignores,
   such as a text block's `textSignature`) cannot change the frozen head.
6. Lifecycle: a new leading system message (compaction, rewind, fork) replaces
   the frozen head instead of leaving a stale one.
7. Wiring (textual, not executed): the built module's constructor region must
   contain `this._installSystemDemotionProjection();` — the behavioural cases
   install the projection themselves, so this check is what catches removal of
   the constructor call — and the patch stashes the collapse decision at both
   `prepareRequest` returns (the harness cannot run `prepareRequest` itself).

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
- **Anchored tool delivery degrades to top-level.** A model with
  `supportsToolSearch: true` (mid-conversation system messages unset) still
  collapses its head, so it is demoted too. Demoting drops the later system
  messages that anchor its incremental `additional_tools` / tool-search
  additions, so `resolveTranscriptTools` delivers the full current tool set
  top-level. Tool availability is preserved; the delivery shape and its
  incremental cache behavior are not.
- **Gate policy:** the head collapses whenever
  `compat.supportsMidConvoSystemMessages`
  is not `true` (pi-ai's `getCompat` resolves it `?? false`);
  `supportsToolSearch` does not affect the collapse. That is where demotion
  applies.
