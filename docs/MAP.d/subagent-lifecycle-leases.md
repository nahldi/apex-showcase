# Seam: subagent lifecycle + file leases

How the orchestrator spawns workers, how a worker's stop/termination is
classified, and how concurrent workers are kept from clobbering the same file
via advisory leases.

## Entry points
- `electron/main.ts:14931` **runSubagent**: spawns a worker job (prompt, model, effort, owns[]) and runs its full tool loop; returns the worker's final text.
- `electron/subagentLifecycle.ts:163` **terminalDeliveryPolicy** — decides how a finished/interrupted worker's result is delivered (auto-inject vs require Resume/Dismiss).
- `electron/subagentLifecycle.ts:134` **shouldForceStopWorker** — determines when a worker must be hard-stopped.
- `electron/subagentLifecycle.ts:146` **shouldEvictConversation** — idle-eviction decision (~30 min) for a worker's retained conversation.
- `electron/fileLease.ts:86` **decideLeaseWrite** — the gate: given a write target + current leases, allow/deny a worker's write.
- `electron/fileLease.ts:25` **canonicalLeasePath** — normalizes a path/glob to a canonical lease key.
- `electron/subagentWake.ts:162` **retryBackoffMs** — backoff for durable multi-parent auto-wake retries.

## Dependency edges
- In: `spawn_subagents` / `spawn_subagent` tools (in `runToolInner`) -> `runSubagent`.
- Out: worker write tools call `decideLeaseWrite` with `canonicalLeasePath(target)`; the main session always bypasses leases.
- Termination decisions -> `terminalDeliveryPolicy` -> workflow events + parent auto-wake (`subagentWake.ts`).

## Boundary contracts
- `owns[]` on a spawn leases those paths/globs to that worker for its lifetime; a concurrent worker's `write_file`/`edit_file`/`edit_file_anchored` to a leased path is DENIED until the owner finishes.
- Leases guard FILE writes only — NOT tree-wide git (stash/reset/clean can still clobber; that is a known backlog hazard).
- A worker cannot spawn workers (1-level depth); enforced at the spawn tool.
- Interrupted physical workers require explicit Resume/Dismiss (ADR 0006); auto-resume is suppressed for deliberate stops.

## Critical flow
1. Orchestrator calls a spawn tool with tasks[] (each optional `owns`).
2. `runSubagent` registers the job, acquires leases for each `owns` path via `canonicalLeasePath`.
3. Worker runs its tool loop; each write passes `decideLeaseWrite` (own lease = allow, someone else's = deny).
4. On finish/stop, `terminalDeliveryPolicy` decides delivery; result auto-injects to the orchestrator or waits for Resume/Dismiss.
5. Leases release when the worker finishes; a late duplicate worker releasing after can still clobber -> commit verified-good state promptly.

## Invariants
- One owner per leased path at a time; main session bypasses.
- Depth is capped at 1 — no recursive swarms.
- A deliberate stop suppresses auto-resume; only durable auto-wake re-dispatches, with bounded retry/backoff.
