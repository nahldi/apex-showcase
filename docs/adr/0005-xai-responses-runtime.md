# ADR 0005: xAI Responses runtime and retention mode

Date: 2026-07-15
Status: accepted

## Context

- Apex routes Grok through `xaiChat` in `electron/main.ts`; this ADR moves the live path from `POST /v1/chat/completions` to `POST /v1/responses` while retaining bounded local replay and Apex-managed function tools.
- xAI's current official comparison at `https://docs.x.ai/developers/model-capabilities/text/comparison` marks Chat Completions deprecated: it does not return reasoning content, while Responses supports summarized reasoning, richer usage, stateful continuation, and future capabilities.
- The current bridge therefore cannot show Grok thinking or account for reasoning/cache tokens, even though the shared renderer already supports both.
- Normalize legal MCP root-union schemas through `sanitizeTopLevelToolSchema` before sending them to xAI, matching the existing provider-side schema handling and preventing avoidable request rejection.
- Responses stores server-side conversation state for 30 days by default. Adopting `previous_response_id` without an operator setting would create a new retention boundary compared with Apex's current explicit local replay.
- Apex must preserve its own tool loop and cancellation in `electron/main.ts`, session/model truth in `src/types.ts`, mobile deltas in `electron/mobilePortal.ts`, and provider-neutral UI.
- No new runtime dependency is needed; the endpoint is SSE over the existing `fetch` path.

## Decision Drivers

| Driver | Weight (1-5) |
|---|---|
| Grok capability parity: streamed summarized reasoning and complete usage | 5 |
| Tool reliability across arbitrary legal MCP schemas | 5 |
| Preserve current privacy/retention boundary by default | 5 |
| Preserve Apex-owned tools, cancellation, and provider-neutral contracts | 4 |
| Prompt-cache and multi-turn efficiency | 3 |

## Options

### Option A - Responses API, stateless by default (`store:false`), local bounded replay

Replace the legacy endpoint with `/v1/responses`, parse typed SSE events, keep Apex's existing locally managed history and tool loop, and explicitly set `store:false`. Sanitize every function schema through the shared root-object normalizer.

Pros:
- Unlocks summarized reasoning events and full usage without changing the user's retention boundary.
- Reuses the existing local conversation, cancellation, compaction, and tool-result machinery.
- One shared schema sanitizer fixes the live iPhone-MCP failure for every provider.

Cons:
- Does not gain the full efficiency of `previous_response_id` stateful continuation.
- Typed Responses event parsing is a larger bridge change than a schema-only patch.

Viability evidence: official xAI docs show `response.reasoning_text.delta`, `response.reasoning_summary_text.delta`, `response.output_text.delta`, function calls, and `store` on `/v1/responses`; Apex already parses SSE with `fetch`.

### Option B - Responses API with server-side state (`store:true` plus `previous_response_id`)

Use xAI's default 30-day storage and keep only the last response id in Apex provider state.

Pros:
- Best multi-turn efficiency and prefix caching; no full-history resend.
- Preserves encrypted reasoning and tool state automatically.

Cons:
- Introduces a new server-retention behavior without an operator choice.
- Thread replacement, rewind, model switching, delete, and provider-state recovery all need new lifecycle code.

Viability evidence: official xAI docs document `previous_response_id` and 30-day storage.

### Option C - Keep Chat Completions and patch schema sanitization only

Retain the current bridge, add the shared sanitizer, and show only a token-count thinking indicator.

Pros:
- Smallest production diff and lowest short-term regression risk.
- Fixes the live MCP 400 immediately.

Cons:
- Reasoning content remains impossible by official contract.
- Builds further on a deprecated surface and leaves usage/caching parity incomplete.

Viability evidence: the current bridge works for text and function tools when schemas are accepted.

### Option D - Dual stack with per-session legacy/Responses switch

Keep both bridges and expose a compatibility toggle.

Pros:
- Fast rollback for model or API incompatibilities.
- Allows staged migration by session.

Cons:
- Doubles provider code, tests, and long-term drift.
- Makes one Grok model behave differently across sessions and complicates support.

Viability evidence: routing can branch on a setting, but every tool/usage/cancel test must run twice.

## Pre-mortem

Front-runner: Option A.
It is 12 months from now. We chose Option A and it failed badly. The history of that failure: a new xAI SSE event name silently stopped finalizing turns; function-call outputs were paired with the wrong `call_id`; local replay omitted encrypted reasoning items and destroyed cache hits; and an over-permissive schema sanitizer caused a tool to receive an invalid argument shape. Operators saw blank turns and blamed Grok rather than the bridge.

Evidence that would reject the front-runner today: an official/live Responses fixture showing Apex custom function calls cannot continue without server-side stored state, or a replay test where `store:false` cannot complete a two-round Apex tool call.

## Decision

Chosen: Option A.

We will migrate the Grok bridge to xAI Responses with `store:false`, keep Apex's bounded local conversation and outer tool loop, stream summarized reasoning and complete usage into the shared renderer contracts, and sanitize every provider tool schema through the shared top-level object normalizer before sending it.

The stable system prefix is separated from live plan/action/episode context. A privacy-safe, session-derived `prompt_cache_key` keeps repeat requests on a cache-warm server, while volatile context is inserted immediately before the current user turn. Usage mapping preserves provider totals (`context_entry`/`context_used`), fresh input, cached input, and reasoning output as distinct fields.

Because: the three weight-5 drivers require Responses, generic schema sanitization, and no silent new retention boundary. Option B is more efficient but changes data retention without operator control; Option C cannot meet reasoning parity; Option D permanently doubles the bridge surface.

Strongest rejected: Option B - stateful continuation is the most efficient native xAI design and avoids replaying long prefixes.

New failure path: typed Responses SSE events can be dropped or mis-associated, leaving a turn apparently active or pairing a tool result with the wrong call.

Falsifying probe: before removing the legacy parser, run a recorded Responses SSE fixture containing reasoning summary, text, usage, one function call, its output continuation, and done; if the `store:false` second round cannot complete using local input, reopen Option B behind an explicit retention setting.

Reversal cost: ~4 hours to restore the legacy request/parser behind the existing `xaiChat` seam; session storage formats remain unchanged.

## Consequences

Positive:
- Grok thinking becomes truthfully visible and its cache/reasoning usage reaches existing meters.
- One legal MCP schema can no longer break an entire Grok request.

Negative:
- Stateless Responses still resends bounded history and leaves some stateful efficiency on the table.
- The model detail/API reference does not publish a distinct Grok 4.5 maximum-output ceiling; Apex therefore keeps the documented conservative 8,192 client default unless the caller supplies an explicit lower/higher `maxTokens`, rather than inventing a model cap.
- The bridge must maintain a tested typed-event compatibility layer as xAI evolves Responses.

Neutral / follow-ups:
- A later opt-in retention setting can enable `previous_response_id` without changing this default.
- Native xAI web/X/code tools remain out of this migration because Apex already owns provider-neutral equivalents.

## Validation Plan

| Claim | Check (runnable) | When |
|---|---|---|
| Legacy endpoint removed | `npm run check:grok-editing-lane` requires `/v1/responses` and rejects `/v1/chat/completions` in `xaiChat` | pre-merge |
| Root-union MCP schemas cannot poison Grok | `node scripts/check-xai-tool-schema.mjs` executes the production sanitizer fixture | pre-merge |
| Reasoning/text/tool/usage events map correctly | `node scripts/check-xai-responses.mjs` replays a recorded SSE fixture and asserts emitted contracts | pre-merge |
| Existing provider contracts stay clean | `npm run check:dualprov-parity` and `npx tsc -b` pass | pre-merge |
| Real account loop works | Dev smoke sends one Grok turn that calls a harmless Apex tool and returns final text | release gate when xAI auth/credits permit |

## Revisit Trigger

- Grok sessions exceed the local replay/caching cost target or xAI makes stateless tool continuation unsupported: add an operator-visible retention mode and reconsider Option B.
- Two Responses event-shape regressions occur in one quarter: isolate the parser into a versioned module with captured fixtures and a legacy compatibility fallback.
