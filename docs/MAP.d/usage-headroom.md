# Seam: usage windows + orchestrator headroom

How provider limit telemetry and local token use become a normalized view for
worker routing, Mission Control, and burn forecasts.

## Entry points
- `src/lib/usageWindows.ts:69` **parseAnthropicRateLimitWindows** — parses Claude window headers into the shared window shape.
- `src/lib/usageWindows.ts:253` **parseOpenAIRateLimitWindows** — parses Codex/OpenAI usage snapshots into the same shape.
- `electron/usageWindowLedger.ts:140` **recordWindowSamples** — records deduped, bounded fullness samples per window key.
- `src/lib/usageForecast.ts:158` **forecastWindow** — predicts limit hit/reset behavior from the current sample epoch.
- `src/lib/orchestratorHeadroom.ts:46` **buildOrchestratorHeadroom** — combines provider windows, token totals, and worker slots into ok/limited/exhausted rows.
- `electron/tokenUsageLedger.ts:241` **recordTurnTokens** — records local per-turn provider/model token totals.

## Dependency edges
- Provider adapters update their latest usage snapshots and call `recordWindowSamples`.
- `orchestrator:headroom` parses those snapshots, reads local token totals and running worker counts, then calls `buildOrchestratorHeadroom`.
- Mission Control and other renderer surfaces consume the typed headroom rows.
- Forecast UI reads chronological samples and calls `forecastWindow`.

## Boundary contracts
- Provider parsers normalize different header/snapshot formats; consumers do not parse raw provider fields.
- Expired windows are ignored for routing status.
- Worker-slot exhaustion and provider-rate exhaustion both yield `exhausted`; one free slot or warning-level usage yields `limited`.
- Window samples are clamped, deduped, TTL-pruned, and capped per key.

## Critical flow
1. A provider response updates the latest usage snapshot.
2. Its parser emits normalized windows and `recordWindowSamples` appends meaningful changes.
3. Headroom IPC gathers windows, token totals, and live worker counts.
4. `buildOrchestratorHeadroom` chooses the most constrained active window and computes free slots/status.
5. Mission Control renders the result; forecasts use the retained sample epoch.

## Invariants
- All four orchestrator providers always receive a headroom row.
- Stale reset windows cannot keep a provider limited forever.
- Local token totals are fallback information, not invented provider limits.
- Pure normalization/forecast functions are deterministic for the same inputs and clock.

