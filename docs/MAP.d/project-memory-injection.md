# Seam: project memory injection

How `.apex/MEMORY.md` stays bounded and reaches interactive turns, workers,
headless resumes, and every provider with newest entries preserved.

## Entry points
- `src/components/ChatPane.tsx:5404` **buildAugmentedSystem** — interactive renderer prompt assembly; reads workspace charters and project memory.
- `electron/main.ts:21511` **composeSubagentSystemPrompt**: worker prompt assembly; injects capped charters, project memory, and the Second Brain pointer.
- `electron/main.ts:21633` **newestCompleteMemoryEntries**: selects newest complete entries without cutting a bullet or line.
- `electron/main.ts:21696` **withNewestCompleteProjectMemory**: final main-process parity boundary for all providers and headless paths.
- `electron/main.ts:12196` **readCoreMemory**: reads the curated core block and reports cap/fullness metadata.

## Dependency edges
- Interactive: session workspace -> `buildAugmentedSystem` -> payload system.
- Worker: `runSubagent` -> `composeSubagentSystemPrompt` -> `<project_memory>` block.
- Final boundary: every chat payload -> `withNewestCompleteProjectMemory` before provider routing.
- Writes flow through `remember`/`memory_core`; prompt assembly only reads.

## Boundary contracts
- Core memory is capped at `CORE_MEMORY_CAP_CHARS`; injection must not grow without bound.
- Entry selection keeps the newest complete Markdown bullets or a complete-line tail.
- If a correct `<project_memory>` block already exists, main does not duplicate it.
- If the renderer supplied the legacy project-memory marker, main refreshes only the memory body and preserves later system blocks.

## Critical flow
1. The renderer reads workspace files and `.apex/MEMORY.md` for an interactive turn.
2. Subagents instead receive the same durable facts through `composeSubagentSystemPrompt`.
3. `withNewestCompleteProjectMemory` re-resolves the nearest workspace and loads a cached-by-mtime newest-entry view.
4. Main inserts a missing block or replaces the legacy oldest-prefix body when the boundary is unambiguous.
5. The provider receives one bounded project-memory block.

## Invariants
- Main, workers, and headless resumes inherit the same newest durable standing orders.
- Prompt paths never write memory.
- Missing/unreadable memory fails soft; ambiguous legacy prompt boundaries are preserved rather than truncated.
- Cache entries are mtime-bound and bounded in count.
