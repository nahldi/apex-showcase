# CLAUDE.md

Instructions for Claude (and any other coding agent) working in this repository.
The full contributor orientation is in [`AGENTS.md`](AGENTS.md); this file adds
the things an agent specifically needs.

## Read before you edit

- [`AGENTS.md`](AGENTS.md) - layout, build commands, and the hard invariants.
- [`DESIGN.md`](DESIGN.md) - the sole design-system contract. Required reading
  before any UI change. Token-only styling; use the primitives in
  `src/components/ui` rather than hand-rolling buttons, inputs, or modals.
- [`RULES.md`](RULES.md) - the safety rules that apply to every change.
- `docs/adr/` - if your change reopens a decision, read its ADR first and write
  a new one rather than silently reversing it.

## How to work here

1. **Verify before you claim.** This repo has ~770 guards in `scripts/`. Run the
   ones your change touches (`node scripts/check-<name>.mjs`) and quote real
   output. `npx tsc -b` must be clean.
2. **Prefer one focused change.** `electron/main.ts` is very large; find the
   owning section rather than restructuring around your edit.
3. **Do not widen a security boundary to make a test pass.** Several checks exist
   precisely because a boundary was widened once before.
4. **Leave nothing running.** Stop any dev server, watcher, or packaged app your
   task started.
5. **Secret-shaped fixtures are load-bearing.** Strings like `sk-`, `ghp_`, and
   `sk-ant-` in `scripts/check-*.mjs` are the tests that prove the app redacts
   secrets. Do not "clean" them up.

## Updates and the production app

Publishing stages an update; it never writes into a running install. The user
applies it from inside the app: **Check now -> Stage update -> Restart**, with an
automatic backup and one-click rollback.

Never kill, stop, or touch a running production `Apex` process. Only the
`Apex Dev` channel may be stopped and rebuilt. User data is never touched by an
update.

<!-- APEX:CURRENT-HEAD START -->
**Source checkout:** inspect `package.json` for the source version and Git for the current checkout. This showcase does not establish a shipped application release. Retained release notes are in [ROADMAP-DONE.md](ROADMAP-DONE.md).
<!-- APEX:CURRENT-HEAD END -->
