# Seam: provider streaming + OpenAI finalization

How a live turn selects a provider, streams partial output, and produces one
authoritative final answer without duplicating streamed text.

## Entry points
- `electron/main.ts:47387` **providerForPayloadMain**: resolves the provider from the explicit payload or model id.
- `electron/main.ts:56865` **callClaudeStream**: shared provider router; OpenAI, xAI, and Moonshot branches run before the Claude credential path.
- `electron/main.ts:49244` **runChatTurn**: owns one Codex app-server turn and returns its finalized text.
- `electron/main.ts:52687` **onNotification**: reduces Codex JSON-RPC notifications into chunks, thinking, tool activity, usage, provider state, and terminal events.
- `electron/main.ts:46947` **codexCompletedAgentMessage**: extracts completed OpenAI agent-message items.
- `electron/main.ts:46976` **selectCodexAuthoritativeFinal**: chooses the last final-answer completion, then an unphased completion, then streamed text.
- `electron/xaiResponses.ts:440` **reduceXaiResponsesEvent** — completion-gates xAI text/tool events before final assembly.

## Dependency edges
- In: `beginLiveSessionRequest` -> `callClaudeStream` with a frozen payload and request id.
- OpenAI: `callClaudeStream` -> Codex bridge `chat` -> `runChatTurn` -> `onNotification`.
- Claude, xAI, and Moonshot use sibling provider adapters but emit the same chunk/thinking/tool/usage/done contract.
- Out: normalized stream events return to the renderer; provider state persists the OpenAI thread lineage.

## Boundary contracts
- Provider routing happens before Claude auth checks, so GPT/Grok/Kimi turns never depend on a Claude token.
- OpenAI deltas are for live rendering; completed `agentMessage` items are the final-answer authority.
- `turn/completed` closes the turn. A completed final may be emitted as a synthetic chunk only when no text delta was streamed.
- xAI tool calls become executable only after a successful authoritative completion; failed/incomplete streams surface no tool use.

## Critical flow
1. `providerForPayloadMain` resolves the lane and `callClaudeStream` enters its provider branch.
2. The OpenAI bridge starts or resumes the Codex thread and `runChatTurn` registers the active turn.
3. `onNotification` appends text deltas for live UI, records completed messages, and closes on `turn/completed`.
4. `selectCodexAuthoritativeFinal` returns the completed final answer when present, otherwise the delta accumulator.
5. The caller avoids appending the authoritative full text after already-rendered deltas.

## Invariants
- One terminal result per request; late provider frames cannot finalize a different request.
- Completed OpenAI output wins over a partial or stale delta stream.
- Finalization never duplicates the answer in the visible transcript.
- Provider-specific streams normalize to the same outer turn contract.
