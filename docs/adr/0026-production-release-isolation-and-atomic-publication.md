# ADR 0026: Production release isolation and atomic publication

Status: Accepted

## Decision

1. Normal `build`, `package`, `package:prod`, Linux packaging, and dry-run commands are DEV-only. They never resolve `release/prod` as package output.
2. `publish:prod` is the sole production authority. It creates a unique transaction id and passes it through `APEX_PUBLISH_TRANSACTION` to the private `internal:publish-package` command.
3. Production packaging fails closed unless the output and transaction manifest are the exact paths for that id under `release/staged/transactions/<id>`.
4. Each package embeds a per-build channel manifest. Provenance comes from `git rev-parse HEAD`, not direct assumptions about `.git` layout.
5. A staged executable must pass the mandatory packaged boot smoke with isolated userData before publication.
6. `release/prod` stores only the live `latest-prod.json` pointer. Publication writes a sibling temporary file, flushes it, and renames it atomically. The running production directory is never a packager target and no production process is stopped.
7. A failure before the pointer rename leaves the prior live manifest unchanged. An unreachable transaction directory can be removed or recovered without affecting the installed app.

This record retains the release architecture only; private development evidence
and prior release artifacts are excluded from the showcase.
