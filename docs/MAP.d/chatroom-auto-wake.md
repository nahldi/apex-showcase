# Seam: chatroom auto-wake

How one participant's completed reply can wake another participant without a
human send, while preserving identity, bounded routing, and manual Stop.

## Entry points
- `src/lib/chatroomLoop.ts:74` **planNextWake** — pure routing decision for mention/all mode, hop budget, and queued-target dedupe.
- `src/lib/chatroomLoop.ts:167` **wakeUserMarker** — builds the persisted wake marker for the next participant.
- `src/lib/participants.ts:278` **wokenVoicePreamble** — gives only the currently woken agent its short colleague-to-colleague voice contract.
- `src/lib/participants.ts:293` **projectHistoryFor** — projects shared history into the target participant's provider roles.
- `src/components/ChatPane.tsx:3777` **fireChatroomTurn** — persists a wake marker and dispatches the target through the normal send core.
- `src/components/ChatPane.tsx:3813` **advanceChatroomChain** — reads the finished reply, plans targets, updates chain state, and advances the queue.
- `src/components/ChatPane.tsx:2043` **stopStreamBySession** — stops the live request and deletes that session's chatroom chain.

## Dependency edges
- In: normal `sendCore` creates a chain when active participants exist.
- Turn finalizer -> `advanceChatroomChain` -> `planNextWake`.
- Planned target -> `fireChatroomTurn` -> `wakeUserMarker` -> normal provider send.
- `projectHistoryFor` turns other agents' replies into user input for the target and injects the wake voice only on the current marker.

## Boundary contracts
- `planNextWake` is pure and never mutates its state or roster inputs.
- Mention mode may re-wake a prior speaker; all mode wakes each active participant once per human round.
- A target already queued is removed before hop accounting, so duplicate planning does not burn a hop.
- Manual Stop, stream error, or roster change ends the chain.

## Critical flow
1. A participant finishes; the finalizer calls `advanceChatroomChain` with its assistant message id.
2. `planNextWake` applies mode, active roster, self-exclusion, queued dedupe, and hop budget.
3. `fireChatroomTurn` persists the handoff marker before dispatching the next participant.
4. `projectHistoryFor` gives that target the full room in provider-safe alternating roles.
5. The next completion repeats the loop until no target, budget exhaustion, or Stop.

## Invariants
- An agent never wakes itself.
- Every finite-budget wake increments the hop count exactly once; the configured ceiling terminates the chain.
- The special colleague voice appears only for the current wake marker, never old markers or ordinary operator turns.
- Every wake is a real streamed turn, never a tight in-process loop.

