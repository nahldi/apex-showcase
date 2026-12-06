# Changelog

> Generated automatically. Do not edit by hand.

## v6.7.9 (2026-08-20) - First public source release

### Product

- Apex is published as source: an Electron desktop app that puts a coding agent, a real browser, an editor, a terminal, and a phone remote in one window.
- Multi-provider by design: bring your own Anthropic, OpenAI, or xAI credentials. There is no Apex account and no telemetry.
- The phone portal ships parameterized. Deploy your own Supabase project and Cloudflare Worker relay, fill in mobile-portal/web/config.example.js, and the desktop is reachable from your phone with no inbound ports opened.

### Agent runtime

- Provider architecture: one router in front of three provider adapters, with the Codex app-server driving OpenAI models and a native adapter for each of the others, so switching model never changes the tool contract.
- Provider router with an in-app picker (ProviderRouterModal) for choosing provider, model, and reasoning effort per session.
- Codex/OpenAI provider foundation, including live token accounting over the usage:openai channel so cost and context stay visible while a turn streams.
- Provider generation/tool/cancel regression coverage: one conformance suite runs every adapter through generation, tool calls, dynamic registration (dynamicTools), and mid-turn cancellation, so the adapters cannot drift apart.
- Self-orientation dashboard (AgentOrientationModal): the agent's current workspace, memory, skills, and tool inventory in one readable panel.
- Tool reliability cockpit (ToolReliabilityModal): per-tool success rate, latency, and failure reasons, so a flaky tool is visible instead of inferred.
- Stop-after-tool control: softcancelaftertool lets a running turn finish the tool call it is inside and then stop cleanly, instead of being killed mid-write.
- Safer autonomy controls: every autonomous run is bounded by maxRuntimeMs, a maximum tool-call count, and a maximum iteration count, all editable per routine.
- ROE request cap enforcement: a hard ceiling on outbound requests per run, so a loop cannot quietly become a spend event.

### Browser

- Observation-first browser: browserobserve returns a structured view of the page, so the agent reads the DOM instead of guessing from a screenshot.
- Browser parity hardening: requestreplay plus deterministic network capture, so a failed page interaction can be replayed rather than re-driven by hand.
- Browser parity completion: filedialogrespond handles native file pickers and browsersetheadless switches a live session between visible and headless without losing its context.
- Browser policy fallback: when a page blocks automation, the tool degrades to a reduced-capability path and reports that, rather than a false success.
- Computer-use desktop tool for the cases a browser cannot reach, behind an explicit per-session grant.

### Plugins and skills

- Plugin marketplace GitHub search: find, preview, and install agent plugins from inside the app.
- Plugin sandbox: third-party plugin code runs in an isolated process with an explicit capability grant, never in the main process.
- Auto-update plugins: installed plugins track their upstream release and update on an opt-in schedule.
- Routine skill chaining: a scheduled routine can invoke a skill, and skills can hand off to one another inside a single run.
- Routine trigger types: schedule, manual, and event triggers, plus an autonomous-headless mode for unattended runs.

### Platform

- Component-level bundle splitting keeps first paint fast as the renderer grows.
- Linux shippable build alongside the Windows package.
- The open-file path can open any local target the user names, including other drives and UNC shares, instead of only paths under the workspace root.
