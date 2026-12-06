# Pre-ship checklist

Run before tagging or publishing a release.

## 1. Source is clean

- [ ] `git status` is clean, or every remaining change is intentional and staged.
- [ ] `npx tsc -b` exits 0.
- [ ] `npm run check` passes, or every skipped guard has a written reason.
- [ ] No debug logging, commented-out blocks, or `TODO(me)` left in the diff.

## 2. Version and ledger

- [ ] `package.json` carries the new `X.Y.Z`.
- [ ] `ROADMAP-DONE.md` has a `## vX.Y.Z (date) - Title` heading with real,
      public-facing detail underneath.
- [ ] `node scripts/release-history.mjs` has been run, so `CHANGELOG.md` and
      `build/generated/release-history.json` match the ledger.
- [ ] Anything shipped in this release is deleted from `ROADMAP.md`.

## 3. Build

- [ ] `npm run package:dev` exits 0 and produces an artifact.
- [ ] The packaged Dev build launches, signs in, sends a turn, and runs a tool.
- [ ] The updater panel reads the manifest and reports the right version.

## 4. Docs

- [ ] `README.md` still describes what the app actually does.
- [ ] Any new decision has an ADR in `docs/adr/`.
- [ ] A new configuration value is documented in `.env.example` or the relevant
      `config.example.js`, never only in code.

## 5. Privacy

- [ ] No absolute home path, personal hostname, account identifier, or API key
      appears anywhere in the tree. Deploy runbooks use placeholders.
- [ ] New guard fixtures use neutral stand-ins (`C:\Users\you\...`,
      `example.com`), not a real machine.
