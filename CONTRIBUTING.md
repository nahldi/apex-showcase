# Contributing to Apex

Thanks for your interest. Apex is a TypeScript + React + Electron app.

## Setup

```bash
npm install
npm run dev                        # Vite + Electron dev loop
npx tsc -b                         # type-check (must be clean)
node scripts/_run-all-guards.mjs   # regression guard suite (slow, must pass)
node scripts/check-<name>.mjs      # a single guard
```

Package a Windows build with `npm run package:dev`. It produces the separate
"Apex Dev" channel under `release/dev/`, with its own user-data directory, so it
never disturbs an installed copy.

## Ground rules

- **Type-check and guards must stay green.** Run `npx tsc -b` and the guards your
  change touches before opening a PR. Most behavior in this repo is locked by a
  `scripts/check-*.mjs` guard. If you change a locked behavior on purpose, update
  its guard in the same PR with a note saying why. Never delete a guard to make a
  run go green.
- **No secrets, no personal data.** Never commit tokens, account identifiers,
  machine-specific paths, or private URLs. Use neutral placeholders in fixtures
  and docs: `C:\Users\you\...`, `example.com`, `YOUR_...`. Credentials live in the
  app's user-data directory at runtime, never in the repo.
- **Secret-shaped test fixtures are load-bearing.** Strings like `sk-`, `ghp_`,
  and `sk-ant-` inside `scripts/check-*.mjs` are the tests proving the app redacts
  secrets. Leave them alone.
- **Match the surrounding code.** The UI follows the design system in
  [DESIGN.md](DESIGN.md). Use the shared primitives in `src/components/ui`, not
  hand-rolled buttons, inputs, or modals.
- **Do not widen a security boundary to make something pass.** Narrow the caller
  instead, or write an ADR arguing for the wider boundary on the record.
- **Keep it bring-your-own-account.** Features should degrade gracefully when a
  provider is not connected: show a sign-in hint, never crash or block.
- **Write an ADR** in `docs/adr/` for anything that adds a dependency, changes a
  public contract, or crosses a process boundary. Reversing an accepted ADR means
  writing the next one, not editing the old one.

## Pull requests

Keep PRs focused. Describe what changed and how you verified it, and quote real
command output rather than asserting that something passes. Screenshots help for
UI changes.

## Releases

Maintainers cut releases. The flow is recorded in
[PRE-SHIP-CHECKLIST.md](PRE-SHIP-CHECKLIST.md): bump the version, add a
`## vX.Y.Z` entry to `ROADMAP-DONE.md`, regenerate the changelog with
`node scripts/release-history.mjs`, then build and publish.
