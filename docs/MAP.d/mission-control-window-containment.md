# Seam: Mission Control + privileged window containment

How the native Mission Control pop-out is created, fed live agent state, and
kept inside Apex's privileged renderer shell.

## Entry points
- `electron/main.ts:834` **privilegedRendererShellUrl**: builds an allowed renderer-shell URL for a hash route.
- `electron/main.ts:870` **installPrivilegedRendererContainment**: blocks privileged-window navigation and raw child-window creation outside the Apex shell.
- `electron/main.ts:69057` **missionControlWindow**: process-wide single-instance handle used by `window:openMissionControlWindow`.
- `src/App.tsx:468` **App**: routes `#/mission` to the standalone panel instead of the main app shell.
- `src/components/MissionControlPanel.tsx:123` **MissionControlPanel** — renders live workers, provider headroom, recent completions, and errors.

## Dependency edges
- In: Sessions bar, slash command, or modal route -> typed preload bridge -> `window:openMissionControlWindow`.
- Main creates one BrowserWindow, loads `privilegedRendererShellUrl('/mission')`, installs containment before load, and registers the window for app events.
- The renderer hash route mounts `MissionControlPanel`.
- The panel reads global roster, orchestrator headroom, and errors; it also subscribes to workflow and roster events.

## Boundary contracts
- Mission Control is a separate single-instance window, not a session and not an in-app drawer.
- Any privileged BrowserWindow must install containment before its first load.
- `setWindowOpenHandler` always denies raw children; external HTTP(S) is routed back through Apex's browser path.
- `will-navigate` and `will-redirect` block non-shell destinations; an escaped committed navigation reloads the shell.

## Critical flow
1. `openMissionControlWindow` focuses the existing live window or creates one.
2. Main computes the `#/mission` shell URL and installs the shared containment listeners.
3. The full renderer boots; `App` selects the mission route and mounts `MissionControlPanel`.
4. The panel backfills workflow events, subscribes to live events, and polls snapshots only while mounted.
5. Close clears the singleton handle and unsubscribes renderer listeners.

## Invariants
- At most one Mission Control BrowserWindow exists per app process.
- A privileged preload never remains attached after navigation to arbitrary web content.
- Closing the panel clears polling/subscriptions and the main-process singleton.
- The pop-out reads live shared state without creating or switching a chat session.
