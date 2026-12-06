# ADR 0018: Recall after compaction

Status: Accepted

## Decision

Keep a retrieval path for conversation content that leaves the active provider
context. Compaction is a context-management operation, not an instruction to
destroy the user's stored history.

Apex stores recall material by session and exposes bounded retrieval through
`recall_context` and `session_search`. Provider context construction advertises
available recall instead of injecting an entire historical conversation into
every turn. Session deletion and retention boundaries must also cover recall
material so it cannot become an unmanaged duplicate store.

## Source entry points

- `electron/recallShard.ts`: retained recall material.
- `electron/sessionStore.ts`: persistence.
- `electron/main.ts`: recall tools and provider context construction.
- `scripts/check-recall-after-compaction.mjs`: recall behavior checks.

This summary excludes original conversations, private memory examples, and
machine-specific development evidence.
