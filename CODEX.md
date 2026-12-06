# CODEX.md

Durable orientation notes for an agent picking this repository up cold. The
contributor guide is [`AGENTS.md`](AGENTS.md); this file is the standing
"what already exists, do not rebuild it" record, so a fresh session does not
reimplement a shipped subsystem.

Full shipped detail lives in [`ROADMAP-DONE.md`](ROADMAP-DONE.md). Open backlog
lives in [`ROADMAP.md`](ROADMAP.md). Before touching any UI, read
[`DESIGN.md`](DESIGN.md): it is the sole design-system contract, and the
primitives in `src/components/ui` are the only sanctioned way to build a button,
input, or modal.

## Provider layer

- **Codex app-server bridge.** OpenAI models run through the Codex app-server
  rather than a bespoke HTTP client, so tool calls, streaming, and cancellation
  follow one protocol. `electron/codexToolAlias.ts` owns the alias mapping.
- **Codex dynamic tool dispatcher and registration.** Tools are registered per
  turn from the offerable set (`buildCodexDynamicToolCatalog`), so the catalog a
  model sees always matches what the host will actually execute.
- **Persistent provider sessions.** A session keeps its provider thread across
  turns (`codexThreadId` for OpenAI), so context survives a reload instead of
  being rebuilt from transcript text on every message.
- **Provider router.** One router in front of every adapter, with
  `ProviderRouterModal` as its UI. Changing model or provider must never change
  the tool contract.

## Agent surfaces

- **Agent orientation dashboard** (`AgentOrientationModal`): current workspace,
  memory scope, skills, and tool inventory in one panel.
- **Tool reliability cockpit** (`ToolReliabilityModal`): per-tool success rate,
  latency, and failure reasons, backed by bounded in-memory tool health.
- **Stop-after-tool control**: `soft_cancel_after_tool` lets a turn finish the
  tool call it is inside, then stop cleanly.
- **Safer autonomy controls**: `maxRuntimeMs`, max tool calls, and max iterations
  bound every autonomous run.
- **Routine trigger types**: schedule, manual, and event, plus an
  autonomous-headless mode. Routines can chain skills.

## Browser

- **Observation-first browser**: `browser_observe` returns structured page state.
  Prefer it to screenshots.
- **Browser parity hardening**: `request_replay` and deterministic network
  capture.
- **Browser policy fallback**: when a page blocks automation, the tool degrades
  to a reduced-capability path and reports it, rather than faking success.
- **Computer-use desktop tool** for what a browser cannot reach, behind an
  explicit per-session grant.

## Platform

- **Plugin sandbox.** Third-party plugin code runs in an isolated process with an
  explicit capability grant. The plugin sandbox never executes plugin code in the
  main process.
- **Linux packaging** ships alongside the Windows package
  (`scripts/package-linux.mjs`).
- **Updates** are manifest-based: check, stage, apply, rollback.

## Updates and the production app

Publishing stages an update; it never writes into a running install. The user
applies it from the app: **Check now -> Stage update -> Restart**, with automatic
backup and one-click rollback.

Never kill, stop, or touch a running production `Apex` process from tooling. Only
the `Apex Dev` channel may be stopped and rebuilt.

<!-- APEX:CURRENT-HEAD START -->
**Source checkout:** inspect `package.json` for the source version and Git for the current checkout. This showcase does not establish a shipped application release. Retained release notes are in [ROADMAP-DONE.md](ROADMAP-DONE.md).
<!-- APEX:CURRENT-HEAD END -->
