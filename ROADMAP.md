# Roadmap

Open work only. Anything already shipped moves to
[`ROADMAP-DONE.md`](ROADMAP-DONE.md) and is deleted from this file, so a live
item here always means "not built yet". Several guards enforce that.

## Next

- [ ] **Hosted relay option** - a one-command self-host recipe (container plus
      compose file) so the phone portal does not require a Cloudflare account.
- [ ] **macOS package** - the Windows and Linux packagers exist; the macOS path
      needs signing, notarization, and its own smoke test.
- [ ] **Settings search** - the settings modal has outgrown scanning by eye.
- [ ] **Workspace switcher** - move between recent workspaces without editing the
      session's path by hand.

## Later

- [ ] **Offline model lane** - first-class local inference alongside the hosted
      providers.
- [ ] **Extension API** - a documented, versioned surface for plugins, so the
      sandbox contract is a public interface rather than an internal one.
- [ ] **Transcript export formats** - Markdown and JSON export with attachments.

## Known gaps

- The guard suite is slow to run end to end. Sharding it by changed-input digest
  helps, but a cold full run is still long.
- `electron/main.ts` is very large. Splitting it needs an ADR first, because the
  IPC surface and boot ordering are both sensitive.
