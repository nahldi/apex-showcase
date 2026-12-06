# Seam: context accounting + compaction

How Apex measures a model's real context window, triggers one compaction per
session, and preserves durable action history across transcript rewrites.

## Entry points
- `src/components/chat/ContextMeter.tsx:63` **ContextMeter**: renders context fullness, threshold, compaction count, and manual action.
- `src/components/ChatPane.tsx:564` **compactionInFlight**: cross-pane lock keyed by session id.
- `src/components/ChatPane.tsx:3350` **onCompact**: primary-pane compaction executor for native OpenAI threads and renderer-held transcripts.
- `electron/main.ts:48915` **compactThread**: invokes Codex `thread/compact/start` with capability gating and poison healing.
- `electron/main.ts:17120` **buildCompactionActionLedger**: builds the deterministic append-only action postlude.
- `electron/main.ts:58952` **beginLiveSessionRequest**: runs the internal compaction request and appends the action ledger before done.

## Dependency edges
- Provider usage events report `context_window`; ChatPane and ContextMeter use that real ceiling.
- Threshold or `/compact` dispatch -> primary command pane -> `onCompact`.
- OpenAI path -> typed preload IPC -> `compactThread`; other providers summarize an immutable transcript prefix with tools disabled.
- Main pre-compact hook captures memory and `buildCompactionActionLedger` preserves verified actions/subagent outcomes.

## Boundary contracts
- Only the primary command pane handles compact events; `compactionInFlight` prevents another window/pane from rewriting the same session.
- A windowed session hydrates full history before renderer compaction.
- The summarized prefix is revalidated before replacement; peer edits/clears make the result fail closed.
- The rewritten transcript is force-persisted before thread cleanup or memory side effects.

## Critical flow
1. Context usage crosses the configured threshold or the operator requests compaction.
2. `onCompact` takes the session lock and emits compaction-state progress.
3. OpenAI compacts the native thread in place; other providers summarize the old prefix and preserve the live tail.
4. The source prefix is compared again, the replacement is persisted, and usage markers reset.
5. Main appends the deterministic action ledger so repeated compactions remain additive rather than lossy.

## Invariants
- At most one compaction mutates a session at a time.
- Compaction never summarizes only a resident tail or overwrites messages added after it started.
- Internal maintenance turns do not appear as normal operator/assistant turns or trigger session automation.
- Actions, commits, publishes, and worker outcomes survive repeated compactions.
