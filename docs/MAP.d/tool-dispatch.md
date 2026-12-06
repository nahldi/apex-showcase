# Seam: tool dispatch

How an assistant tool call becomes a real side effect: name + input -> scope gate
-> risk/approval -> handler -> JSON result string fed back into the model loop.

## Entry points
- `electron/main.ts:26130` **runTool**: public dispatch wrapper; wraps runToolInner with timing, workflow events, error normalization.
- `electron/main.ts:26512` **runToolInner**: the giant switch: maps each tool `name` to its implementation and returns a string result.
- `electron/main.ts:10311` **SCOPE_GATED_TOOLS**: the set of tools (write_file/edit_file/edit_file_anchored/bash/shell_exec) that must pass the workspace scope gate.
- `electron/main.ts:10405` **scopeHitForPath**: builds a ScopeHit when a path escapes the session workspace.
- `electron/main.ts:10417` **classifyMutationScope**: classifies a mutating tool's target as in-scope / out-of-scope before it runs.
- `electron/tools/mcpConfigImport.ts:564` **runMcpConfigImportTool** — stable-reads and redacts Claude Desktop MCP config before main atomically registers a no-replacement, stopped batch.

## Dependency edges
- In: the model loop (`callClaudeStream` and provider siblings) collects `tool_use` blocks and calls `runTool`.
- Out: file tools -> `pathScope.ts` / `bigFileEdit.ts`; risky tools -> `actionApproval.ts` (`verifyRiskyAction`); subagent tools -> `runSubagent` / `launchSubagentJob`; browser tools -> webview IPC; MCP tools -> connector transports.
- Emits `workflow:event` via `emitWorkflowEvent` for tool start/finish so the Workflow panel can show live activity.

## Boundary contracts
- Every handler returns a STRING (usually `JSON.stringify(...)`) — never throws across the boundary; errors become a typed error string the model can read.
- SCOPE_GATED_TOOLS is the ONLY allowlist for filesystem-mutating tools; a new mutating tool MUST be added there or it bypasses the workspace gate.
- Approval decisions come from `actionApproval.ts`; runToolInner must not self-authorize a Tier-B/C action.
- Tool schemas (the `tools` array) are fixed for a turn; a tool added mid-turn is only visible next turn.

## Critical flow
1. Model streams a `tool_use` block -> loop calls `runTool(name, input, sessionId, ...)`.
2. runTool records a start workflow event, then calls `runToolInner`.
3. runToolInner: if `SCOPE_GATED_TOOLS.has(name)`, run the scope gate (`classifyMutationScope` / `scopeHitForPath`); an out-of-scope hit denies unless allowed.
4. Risky/mutating tools call `verifyRiskyAction` (remote verifier chain, fail-closed for Tier-B/C, classifier-allow fallback for read-only on verifier timeout).
5. The handler executes, returns a JSON string; runTool records a finish event and hands the string back to the model loop as the tool_result.

## Invariants
- A denied scope/approval NEVER executes the side effect; it returns an explanatory string only.
- Read-only tools may fall back to classifier-allow on verifier timeout; mutating tools stay fail-closed.
- runToolInner is the single dispatch point — no tool executes outside this switch.
