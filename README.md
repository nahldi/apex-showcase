# Apex

Source-only portfolio snapshot. The original repository's commit history,
Actions logs, and release downloads are not included. Build from the source below.

A desktop app where the coding agent lives in the same window as the work.

Apex is an Electron application that puts an AI agent, a real Chromium browser, a
code editor, a terminal, and your project files side by side. The agent does not
describe what it would do in a sandbox somewhere else. It edits the files you are
looking at, drives the browser tab next to it, and runs commands in the terminal
below it, and you watch all of it happen.

It is bring-your-own-account. Sign in with your own Anthropic, OpenAI, or xAI
credentials. There is no Apex account, no server in the middle, and no telemetry.

---

## What it does

**One window, real tools.** A chat pane, a Chromium browser, a Monaco editor, a
file tree, and a terminal. The agent uses the same ones you do, so its work is
visible while it happens rather than summarized afterward.

**Bring your own models.** Anthropic, OpenAI, and xAI run through one router, so
switching provider or model mid-session does not change what the agent can do.
Pick reasoning effort per session. Token use and remaining context are shown
live while a turn streams.

**A browser the agent can actually read.** `browser_observe` returns structured
page state rather than a screenshot to squint at, and the agent can fill forms,
handle native file dialogs, replay a request, and flip a session between visible
and headless without losing its place.

**Autonomy with a leash.** Scheduled and event-triggered routines can run
unattended, each bounded by a wall-clock limit, a tool-call limit, and an
iteration limit that you set. A running turn can be told to stop after the tool
call it is currently inside, so it never dies mid-write.

**Plugins in a sandbox.** Install agent plugins from GitHub. Third-party plugin
code runs in an isolated process behind an explicit capability grant, never in
the main process.

**Your phone as a remote.** An optional PWA lets you read and steer a running
session from your phone. It reaches your desktop through a relay you deploy
yourself, so no inbound port is ever opened on your machine. See
[Phone remote](#phone-remote-optional) below.

**Updates that cannot eat your data.** Updates are staged next to the running
install and applied on restart, with an automatic backup and one-click rollback.
Your sessions, settings, and credentials are never touched by an update.

---

## Install

This showcase contains source code. It does not distribute or link to binaries
from the original development repository. Build a local development package
using the instructions below.

Linux packaging is in the tree (`npm run package:linux`); macOS is not built yet.

Either way, open Settings afterwards and connect at least one provider account.
Credentials are encrypted in your OS user-data directory and used to
authenticate with the provider you connect.

## Build from source

Requires Node 22+ and Git.

```bash
git clone https://github.com/nahldi/apex-showcase.git
cd apex-showcase
npm install

npx tsc -b            # type-check; must be clean
npm run package:dev   # build and package the Dev channel
```

`npm run package:dev` produces **Apex Dev** under `release/dev/`. It uses its own
user-data directory, so you can run it next to an installed copy without the two
interfering.

Other useful commands:

```bash
npm run dev                     # Vite + Electron dev loop
npm run check                   # the full guard suite (slow)
node scripts/check-<name>.mjs   # a single guard
```

Most of this project's real rules are encoded as guards in `scripts/check-*.mjs`.
If you change a locked behavior on purpose, update its guard in the same change.

## Configuration

Everything optional lives in the environment. Copy the template and edit what you
need:

```bash
cp .env.example .env
```

Nothing in `.env` is required to run Apex with the built-in providers. It exists
for the phone remote and for pointing the app at your own infrastructure.

## Phone remote (optional)

The phone portal ships **unconfigured on purpose**. It contains no hosted
endpoint, so a stock build cannot connect to anyone's infrastructure, including
ours. To turn it on you deploy three small things you own:

1. A **Supabase project** for sign-in.
2. The **relay Worker** in `mobile-portal/relay/` (Cloudflare Workers).
3. The **PWA shell** in `mobile-portal/web/`, as a static site.

Then fill in the client config:

```bash
cp mobile-portal/web/config.example.js mobile-portal/web/config.js
```

Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `RELAY_URL` to your own values, and
update the `connect-src` list in `mobile-portal/web/_headers` to match. The full
walkthrough is in [`mobile-portal/DEPLOY.md`](mobile-portal/DEPLOY.md).

Why it works this way: your desktop dials *out* to the relay and your phone dials
*out* to the relay, so neither ever accepts an inbound connection. Pairing needs a
six-digit code you confirm on both devices, and every reconnect is signed by a
non-extractable device key. The relay brokers the connection and stores no
message content. See the security contract at the bottom of `DEPLOY.md`.

## Privacy

- No accounts, no analytics, no telemetry, no phone-home.
- Provider credentials are encrypted at rest in your OS user-data directory.
- Chat history and session state stay on your machine.
- Network traffic includes the model provider you connect, pages you browse,
  services you configure through optional integrations, and update checks you
  request. The phone remote uses your own deployed relay and Supabase project.

## Project layout

| Path | What lives there |
|---|---|
| `electron/` | Main process: IPC, provider adapters, tools, updater |
| `src/` | Renderer: React, Tailwind, `src/components/ui` primitives |
| `mobile-portal/` | Phone PWA (`web/`) and its Cloudflare Worker relay (`relay/`) |
| `scripts/` | Build, package, publish, and the guard suite |
| `docs/adr/` | Architecture decision records |
| `chrome-connector/` | Optional Chrome extension for cookie import |

Start with [`AGENTS.md`](AGENTS.md) for orientation, [`DESIGN.md`](DESIGN.md)
before any UI work, and [`CONTRIBUTING.md`](CONTRIBUTING.md) before opening a PR.

## License

MIT. See [LICENSE](LICENSE).


## Source checkout and local verification

This repository is a source showcase. Release-authority checks such as `check:memory-headers-fresh`, `check:release-closeout`, and `sync-memory-headers.mjs --check` require your own configured application release metadata. A source snapshot does not establish a shipped application release. Keep those checks fail-closed and generate authority from your own build and release process rather than inserting a placeholder commit or date.

The static accessibility gate also requires a real manual screen-reader assessment. Set `APEX_ACCESSIBILITY_EVIDENCE_FILE` to that local assessment file; relative paths resolve from the repository root and absolute paths are supported. The default is `.agent/accessibility-manual.md`, under the existing ignored `.agent/` directory. Keep assessment records private. No manual assessment is included or implied by this source export, and the gate fails when the required file is absent.
