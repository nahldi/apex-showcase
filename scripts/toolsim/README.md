# toolsim — headless tool-loop integration harness

Runs scripted `tool_use` sequences through the **real** host mutation + scope layer
against a throwaway `os.tmpdir()` workspace, and asserts file effects, result
substrings, and deny behavior. No Electron UI, no model tokens, no network.

## Why

The top recurring failure classes in the app-wide error log are all in the
mutation + path-scope layer: benign shell operands (`/dev/null`, `sed /re/,/re/`
ranges) wrongly denied, outside-workspace writes that must fail closed, and
`edit_file` match-count errors. This harness exercises exactly that layer in
process so a regression is caught by a `check:` guard, not by a user.

## Run

```
node scripts/toolsim/runner.mjs   # run every scenario, print PASS/FAIL
node scripts/check-toolsim.mjs    # the guard: scenarios + teeth, non-zero on any failure
```

Register the guard in `package.json` scripts:

```
"check:toolsim": "node scripts/check-toolsim.mjs"
```

## How it works

`runner.mjs` esbuild-bundles `electron/pathScope.ts` (which is pure — only `node:`
imports) to an importable ESM module, then models each host tool as a thin wrapper
over the pure functions, copying the semantics from `electron/main.ts`:

| Scenario tool | Pure function driven | main.ts handler mirrored |
| --- | --- | --- |
| `write_file` | `secureWriteFile` | `main.ts` `write_file` (~L20758) |
| `edit_file` | `secureEditTextFile` + exact-match transform | `main.ts` `edit_file` (~L20787) |
| `read_file` | in-workspace read + scope check | `main.ts` `read_file` (~L20713) |
| `bash` / `shell_path_guard` | `validateHostShellExplicitPaths` | host-shell explicit-path guard |

Each scenario gets a fresh isolated workspace (`mkdtemp`), so there is no cross-run
state and `pathScope`'s process-wide first-seen root identity never contaminates
another scenario. Bundles and workspaces are removed on exit.

### Scenario format (`scenarios.json`)

```json
{ "name": "...", "steps": [{ "tool": "...", "input": {...} }],
  "expect": { "denied": false, "noStepDenied": true,
              "resultIncludes": ["..."],
              "files": { "rel/path": { "includes": ["..."], "excludes": ["..."], "exists": false } } } }
```

Placeholders substituted at run time: `{{WS}}` = tmp workspace root, `{{OUTSIDE}}`
= an absolute path outside the workspace. `expect` is evaluated against the **last**
step's result (`denied`, `resultIncludes`) plus the final on-disk state (`files`);
`noStepDenied` asserts no step in the scenario was denied.

## Coverage (7 scenarios)

1. **edit-surgical-replace-success** — single-occurrence `edit_file` mutates in place, returns the edit, siblings untouched.
2. **outside-workspace-write-denied** — absolute out-of-root write fails closed with `outside trusted roots`; nothing written.
3. **traversal-escape-write-denied** — `../escape.txt` resolving outside root is denied too.
4. **shell-device-and-regex-operands-not-paths** — the pathScope fix: `/dev/null` sinks and `sed /re/,/re/` ranges are command syntax, so a benign in-workspace command is allowed while a real path operand still validates.
5. **duplicate-old-string-match-count-error** — `edit_file` with a non-unique `old_string` (no `replace_all`) is a match-count error; the file stays unchanged.
6. **read-and-write-within-workspace-ok** — write then read inside the workspace round-trips the bytes.
7. **replace-all-success** — `edit_file replace_all` replaces every occurrence.

## Teeth (proven, not asserted on faith)

`check-toolsim.mjs` re-bundles `pathScope` with each security invariant **broken**
and asserts the affected scenario's outcome **inverts**:

- Neuter the outside-roots containment check → the outside-write scenario flips
  **deny → allow** (proves the deny path is load-bearing).
- Neuter `isHostShellNonPathToken` → `/dev/null` + `sed` ranges get misread as
  filesystem operands and the benign command flips **allow → deny** (proves the
  fix is load-bearing).

If a broken `pathScope` could still pass, the guard would be worthless; these
negative runs make sure it can't.

## What is NOT covered (honest limits)

- **The real `runTool`/`runToolInner` is not reachable headless.** It lives in
  `electron/main.ts` and pulls in `app` / `BrowserWindow` / `ipcMain`. Bundling it
  would require Electron and/or extracting the dispatch table — explicitly out of
  scope (would change permission/approval ordering and is a large refactor). So the
  harness drives the **pure mutation + scope layer** the top error classes actually
  exercise, and models the thin tool wrappers over it. It does **not** exercise the
  actionApproval classification, IPC, undo stack, file-edit broadcasts, or tool cache.
- **`edit_file` fuzzy fallback is not modeled.** `main.ts` has a whitespace-tolerant
  fuzzy match (`fuzzyLineMatch` / `reindentByDelta`) that lives in `main.ts`, not in
  `pathScope`. The harness models only the exact-match branch (find / not-found /
  multiple-occurrence), which is where the match-count error class lives.
- **`bash` steps never execute a command.** They run only the explicit-path scope
  *decision* (`validateHostShellExplicitPaths`) — the part that produced the
  false-positive denials. No process is spawned.
- **`read_file` scope is simplified.** The harness fails closed on reads outside the
  workspace root; the real host has broader read scope (`assertAgentReadAccess`).
- **`protectedRoots` (system dirs) are not seeded.** The policy here is
  `{ trustedRoots: [tmpWorkspace] }`; protected-filesystem-root denial is a separate
  concern handled in `main.ts` via `protectedFilesystemRoots()`.

## Seam note (recommendation NOT acted on)

Covering the real `runTool` headless would need one of: (a) extracting the tool
dispatch table out of `main.ts` into a pure module that takes its Electron
dependencies (windows, ipc, approval) as injected ports, or (b) a thin
`runToolForTest` export that stubs those ports. Both are real refactors that touch
the approval ordering seam (`main.ts:~19696`) and were left untouched by design.
Until then, this harness covers the layer where the measured failures live.
