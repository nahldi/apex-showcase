# ADR 0001: Provider-neutral agent runtime

Status: Accepted

## Decision

Apex exposes a shared execution contract to provider adapters. Anthropic, OpenAI,
and xAI retain their native transports while mapping model selection, streamed
output, tool calls, cancellation, and usage into shared application events.

The desktop main process owns authority and tool execution. Renderer components
consume typed IPC events; provider changes do not grant additional tool access.
Dynamic tool definitions must be refreshed when a provider session resumes.

## Source entry points

- `electron/main.ts`: provider dispatch, streaming and tool execution.
- `electron/preload.ts`: typed IPC bridge.
- `src/types.ts`: application and event types.
- `src/stores/sessions.ts`: renderer session state.
- `scripts/check-dualprov-parity.mjs`: provider contract checks.

This source-oriented summary excludes original development conversations and
machine-specific evidence.
