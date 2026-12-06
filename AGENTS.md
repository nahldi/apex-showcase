# AGENTS.md

Working notes for anyone, human or agent, changing this repository. Apex is an
Electron desktop app: React + TypeScript + Vite in the renderer, a large Electron
main process, and a guard suite that encodes most of the project's real rules.

## Layout

| Path | What lives there |
|---|---|
| `electron/` | Main process. `main.ts` is the hub: IPC, provider adapters, tools, updater. |
| `src/` | Renderer. React 19 + Tailwind. `src/components/ui` holds the primitives. |
| `mobile-portal/` | The phone PWA (`web/`) and its Cloudflare Worker relay (`relay/`). |
| `scripts/` | Build, package, publish, and the `check-*.mjs` guard suite. |
| `docs/adr/` | Architecture decision records. Read the relevant one before reopening a settled choice. |
| `chrome-connector/` | Optional Chrome extension for the native cookie-import host. |
| `brand/`, `DESIGN.md` | Visual identity. `DESIGN.md` is the sole design-system authority. |

## Build and verify

```bash
npm install
npm run package:dev      # tsc -b, vite build, then package the Dev channel
npm run check            # the full guard suite (slow)
node scripts/check-<name>.mjs   # one guard
```

Use `npm run package:dev` for verification. It builds the separate "Apex Dev"
channel with its own user data, so it never disturbs an installed copy. Do not
invoke `electron-builder` directly; `scripts/package.mjs` owns packaging.

## Invariants worth knowing before you edit

- `treeKill(child)` owns child-process teardown on Windows. A plain
  `child.kill()` can orphan grandchildren.
- Preload output is `.mjs` with `format: 'es'`.
- `app.setName('Apex')` must run before `app.getPath('userData')`.
- Main IPC channels are `{domain}:{verb}`. The renderer reaches them only through
  the typed `window.api` bridges in `electron/preload.ts`.
- Never use `window.open` for in-app navigation. Settings stays a centered modal.
- Adding a guard means: add a `check:<name>` npm script, run
  `npm run guards:manifest`, then recompute `guard-floor.json`'s
  `executionPolicyDigest` and raise `minimumGuards`.

## Updates and the production app

Apex updates itself from a signed manifest. Publishing only *stages* an update;
it never writes into a running install. The user applies it from the app:
**Check now -> Stage update -> Restart**, with an automatic backup and one-click
rollback.

Never kill, stop, or touch a running production `Apex` process from tooling or a
script. Only the `Apex Dev` channel may be stopped and rebuilt. An update must
never touch user data.

<!-- APEX:CURRENT-HEAD START -->
**Source checkout:** inspect `package.json` for the source version and Git for the current checkout. This showcase does not establish a shipped application release. Retained release notes are in [ROADMAP-DONE.md](ROADMAP-DONE.md).
<!-- APEX:CURRENT-HEAD END -->
