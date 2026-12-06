# ADR 0017: Typed memory organization

Status: Accepted

## Decision

Separate global standing instructions from workspace-specific knowledge. Keep
workspace memory indexes short and route detailed material to topic files.
The global store lives under application user data; project memory lives under
its workspace. A workspace switch must not expose another workspace's memory.

Persist durable instructions outside the provider context window, and rebuild
relevant memory blocks when starting a turn. Compaction must not silently remove
instructions already committed to the memory store. Retention and injection
budgets are enforced by the implementation and its guards.

## Source entry points

- `electron/main.ts`: memory tools and provider context construction.
- `src/components/MemoryCenter.tsx`: memory browsing and editing.
- `scripts/check-memory-workspace-isolation.mjs`: scope isolation.
- `scripts/check-memory-router-integrity.mjs`: index and topic relationships.
- `scripts/check-memory-freshness.mjs`: current memory state.

Only the architectural decision is retained here. Operator chat excerpts,
private memory contents, and original development measurements are excluded.
