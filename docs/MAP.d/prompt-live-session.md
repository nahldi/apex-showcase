# Seam: prompt assembly + live-session request

How a user turn becomes an inference request: gather session state, build the
augmented system prompt (persona, memory, skills, headroom), then open the
provider stream through the live-session request path.

## Entry points
- `src/components/ChatPane.tsx:5404` **buildAugmentedSystem** — renderer-side assembly of the full system prompt for a turn (persona + memory + skills + workspace + tools notice).
- `electron/main.ts:58952` **beginLiveSessionRequest**: main-process entry that starts a live streamed request for a session/provider and tracks its request id for cancel/stop.
- `electron/main.ts:56865` **callClaudeStream**: the Anthropic streaming call the live request drives (sibling paths exist per provider).

## Dependency edges
- In: ChatPane submit handler -> IPC -> `beginLiveSessionRequest`.
- Out: `buildAugmentedSystem` reads persona (`persona.json`), core memory (`.apex/MEMORY.md`), loaded skills, and orchestrator headroom before composing.
- `beginLiveSessionRequest` -> provider stream fn (`callClaudeStream` / openai / xai / moonshot) -> tool loop (`runTool`).
- Records rate-limit windows via `recordWindowSamples` after each response.

## Boundary contracts
- The augmented system prompt is composed ONCE per turn before the request opens; mid-turn injections (wake preamble, side-chat) are appended as separate message content, not by rebuilding the system prompt.
- `beginLiveSessionRequest` owns the request-id lifecycle: a Stop must cancel by that id (see its implementation in `electron/main.ts`).
- The tool list passed with the request is frozen for the turn.

## Critical flow
1. User submits -> ChatPane resolves the fresh session, calls `buildAugmentedSystem(fresh, text)`.
2. buildAugmentedSystem folds in persona, memory, skills ledger, workspace bootstrap, headroom, and the tool-use notice.
3. IPC hands the payload to `beginLiveSessionRequest`, which registers a live request id and opens the provider stream (`callClaudeStream`).
4. Stream deltas flow back to ChatPane; `tool_use` blocks route to `runTool`; tool_results are appended and the stream continues.
5. On finish, rate-limit windows are recorded; the request id is cleared.

## Invariants
- One live request id per active session turn; Stop cancels exactly that id (lossless).
- System prompt assembly is deterministic given the same session state (no hidden per-call randomness beyond model sampling).
- Memory/persona are READ during assembly, never written from the prompt path.
