#!/usr/bin/env node
import { build } from 'esbuild';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const artifactRoot = join(root, '.apex-artifacts');
mkdirSync(artifactRoot, { recursive: true });
const temp = mkdtempSync(join(artifactRoot, 'terminal-safety-'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

class FakePty {
  constructor(pid) { this.pid = pid; this.writes = []; this.dataHandlers = []; this.exitHandlers = []; }
  write(data) { this.writes.push(data); }
  resize(cols, rows) { this.lastResize = { cols, rows }; }
  kill() {}
  onData(cb) { this.dataHandlers.push(cb); return { dispose() {} }; }
  onExit(cb) { this.exitHandlers.push(cb); return { dispose() {} }; }
  emit(data) { for (const cb of this.dataHandlers) cb(data); }
}

class FakeMetadataFs {
  constructor() { this.files = new Map(); this.handles = new Map(); this.nextFd = 10; this.failFsync = false; }
  mkdirSync() {}
  openSync(path, flags) {
    if (flags === 'wx' && this.files.has(path)) throw new Error('EEXIST');
    const fd = this.nextFd++;
    this.files.set(path, '');
    this.handles.set(fd, path);
    return fd;
  }
  writeFileSync(fd, data) { this.files.set(this.handles.get(fd), String(data)); }
  fsyncSync() { if (this.failFsync) throw new Error('injected fsync failure'); }
  closeSync(fd) { this.handles.delete(fd); }
  renameSync(from, to) {
    if (!this.files.has(from)) throw new Error('ENOENT');
    this.files.set(to, this.files.get(from));
    this.files.delete(from);
  }
  unlinkSync(path) { this.files.delete(path); }
  tempFilesFor(stateFile) { return [...this.files.keys()].filter((path) => path.startsWith(`${stateFile}.`) && path.endsWith('.tmp')); }
}

try {
  const registryOut = join(temp, 'registry.mjs');
  const approvalOut = join(temp, 'approval.mjs');
  const selectionOut = join(temp, 'selection.mjs');
  await Promise.all([
    build({ entryPoints: [join(root, 'electron', 'interactiveTerminal.ts')], outfile: registryOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
    build({ entryPoints: [join(root, 'electron', 'actionApproval.ts')], outfile: approvalOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
    build({ entryPoints: [join(root, 'src', 'lib', 'terminalSelection.ts')], outfile: selectionOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
  ]);
  const [{ InteractiveTerminalRegistry }, approval, { resolveTerminalSelection }] = await Promise.all([
    import(pathToFileURL(registryOut).href), import(pathToFileURL(approvalOut).href), import(pathToFileURL(selectionOut).href),
  ]);

  const ptys = [];
  const registry = new InteractiveTerminalRegistry({
    stateFile: join(temp, 'terminals.json'),
    maximumTerminals: 2,
    maxPerOwner: 2,
    spawnPty: (_shell, _cwd, _cols, _rows, cwdMarkerToken) => { const pty = new FakePty(1000 + ptys.length); pty.cwdMarkerToken = cwdMarkerToken; ptys.push(pty); return pty; },
    killTree() {},
  });
  const owner = { ownerSessionId: 'session-1', ownerId: 'agent-1' };
  const first = registry.create(owner, { shell: 'powershell', cwd: root, idempotencyKey: 'first', cols: 200, rows: 12 });
  const second = registry.create(owner, { shell: 'powershell', cwd: root, idempotencyKey: 'second' });
  const retried = registry.create(owner, { shell: 'powershell', cwd: root, idempotencyKey: 'second' });
  need(retried.id === second.id && ptys.length === 2, 'idempotent retry at the owner/global cap must return the live terminal without spawning');
  need(first.cols === 200 && first.rows === 12, 'requested dimensions must persist on the authoritative terminal descriptor');

                                                                     
                                                                            
                                                              
  const keyWireData = new Map([
    ['CtrlC', '\x03'], ['CtrlD', '\x04'], ['CtrlZ', '\x1a'],
    ['Enter', '\r'], ['Tab', '\t'], ['Escape', '\x1b'], ['Backspace', '\x7f'],
    ['Delete', '\x1b[3~'], ['ArrowUp', '\x1b[A'], ['ArrowDown', '\x1b[B'],
    ['ArrowLeft', '\x1b[D'], ['ArrowRight', '\x1b[C'], ['Home', '\x1b[H'],
    ['End', '\x1b[F'], ['PageUp', '\x1b[5~'], ['PageDown', '\x1b[6~'],
  ]);
  const keyPtys = [];
  const keyRegistry = new InteractiveTerminalRegistry({
    stateFile: join(temp, 'terminal-keys.json'),
    maximumTerminals: keyWireData.size,
    maxPerOwner: keyWireData.size,
    spawnPty: () => { const pty = new FakePty(2000 + keyPtys.length); keyPtys.push(pty); return pty; },
    killTree() {},
  });
  let keyIndex = 0;
  for (const [key, wireData] of keyWireData) {
    const terminal = keyRegistry.create(owner, { shell: 'powershell', cwd: root, idempotencyKey: `key-${key}` });
    const preview = keyRegistry.previewInput(owner, terminal.id, { key });
    keyRegistry.commitInput(owner, preview);
    const writes = keyPtys[keyIndex].writes;
    need(wireData ? writes.length === 1 && writes[0] === wireData : writes.length === 0, `${key} must write exact ConPTY bytes ${JSON.stringify(wireData)}`);
    keyIndex += 1;
  }
  for (const injected of ['CtrlAltDelete', '\x1b[A', 'Enter\x00extra', 'hello']) {
    const terminal = keyRegistry.list(owner)[0];
    const writesBefore = keyPtys.reduce((total, pty) => total + pty.writes.length, 0);
    let denied = false;
    try { keyRegistry.previewInput(owner, terminal.id, { key: injected }); } catch { denied = true; }
    const writesAfter = keyPtys.reduce((total, pty) => total + pty.writes.length, 0);
    need(denied && writesAfter === writesBefore, `arbitrary key value ${JSON.stringify(injected)} must be rejected without a ConPTY write`);
  }

                                                                         
                                                                        
                                 
  const metadataFs = new FakeMetadataFs();
  const metadataState = join(temp, 'fake-terminal-metadata.json');
  const metadataRegistry = new InteractiveTerminalRegistry({
    stateFile: metadataState,
    metadataFs,
    maximumTerminals: 2,
    maxPerOwner: 2,
    spawnPty: () => new FakePty(3000),
    killTree() {},
  });
  need(metadataFs.files.has(metadataState), 'successful metadata persist must atomically install the snapshot');
  const committedMetadata = metadataFs.files.get(metadataState);
  metadataFs.failFsync = true;
  metadataRegistry.create(owner, { shell: 'powershell', cwd: root, idempotencyKey: 'fsync-failure' });
  need(metadataFs.files.get(metadataState) === committedMetadata, 'fsync failure must not replace the prior terminal metadata snapshot');
  need(metadataFs.tempFilesFor(metadataState).length === 0 && metadataFs.handles.size === 0, 'fsync failure must close the fd and remove only its own temp file');

  const ctx = { workspaceDir: root, allowDirs: [], homeDir: dirname(root) };
  const fragmentA = registry.previewInput(owner, first.id, { data: 'rm -rf ' });
  need(approval.classifyActionRisk('terminal_input', { data: 'rm -rf ', cwd: fragmentA.cwd, projected_command: fragmentA.projectedCommand }, ctx).tier === 'B', 'first incomplete fragment should remain Tier B');
  registry.commitInput(owner, fragmentA);
  const fragmentB = registry.previewInput(owner, first.id, { data: '/' });
  need(approval.classifyActionRisk('terminal_input', { data: '/', cwd: fragmentB.cwd, projected_command: fragmentB.projectedCommand }, ctx).tier === 'C', 'projected split command must recover catastrophic Tier C before the second write');
  need(ptys[0].writes.length === 0, 'agent fragments must remain registry-owned and denied projected input must never reach ConPTY');

  const stale = registry.previewInput(owner, first.id, { data: 'safe' });
  registry.input({ ...owner, ui: true }, first.id, 'x');
  let staleDenied = false;
  try { registry.commitInput(owner, stale); } catch { staleDenied = true; }
  need(staleDenied, 'approval revision races must fail closed without a write');
  registry.input({ ...owner, ui: true }, first.id, '\x1b[A');
  let unmodelledDenied = false;
  try { registry.previewInput(owner, first.id, { data: 'echo unsafe-state' }); } catch { unmodelledDenied = true; }
  need(unmodelledDenied, 'unmodelled cursor/edit input must block later agent text');
  const reset = registry.previewInput(owner, first.id, { key: 'CtrlC' });
  registry.commitInput(owner, reset);
  ptys[0].emit(`\x1b]777;apex-cwd;${ptys[0].cwdMarkerToken};${root}\x07`);
  need(registry.previewInput(owner, first.id, { data: 'echo recovered' }).projectedCommand === 'echo recovered', 'CtrlC must safely rebase an unmodelled input shadow');
  registry.commitInput(owner, registry.previewInput(owner, first.id, { data: 'a'.repeat(40_000) }));
  let aggregateCapDenied = false;
  try { registry.previewInput(owner, first.id, { data: 'b'.repeat(30_000) }); } catch { aggregateCapDenied = true; }
  need(aggregateCapDenied, 'buffered agent fragments must enforce one aggregate 65536-byte command cap');
  registry.commitInput(owner, registry.previewInput(owner, first.id, { key: 'CtrlC' }));
  ptys[0].emit(`\x1b]777;apex-cwd;${ptys[0].cwdMarkerToken};${root}\x07`);

  const outsideCwd = dirname(dirname(dirname(root)));
  const relativeDelete = 'Remove-Item -Recurse -Force .\\Documents';
  need(approval.classifyActionRisk('terminal_input', { data: relativeDelete, cwd: root, projected_command: relativeDelete }, ctx).tier === 'B', 'relative delete repro must begin Tier B inside the workspace');
  need(approval.classifyActionRisk('terminal_input', { data: `Set-Location ${outsideCwd}`, cwd: root, projected_command: `Set-Location ${outsideCwd}` }, ctx).tier === 'C', 'agent cwd mutation must hard-deny and require terminal_create with the desired cwd');
  const slBypass = `sl '${outsideCwd}'; ${relativeDelete}`;
  need(approval.classifyActionRisk('terminal_input', { data: slBypass, cwd: root, projected_command: slBypass }, ctx).tier === 'C', 'PowerShell sl alias must not bypass immutable-cwd approval');

                                                                                 
                                                    
  ptys[1].emit(`\x1b]777;apex-cwd;${ptys[1].cwdMarkerToken};${root}\x07`);
  registry.commitInput(owner, registry.previewInput(owner, second.id, { data: 'Write-Output x; Start-Sleep 30' }));
  registry.commitInput(owner, registry.previewInput(owner, second.id, { key: 'Enter' }));
  ptys[1].emit('x\r\n');
  let staleMarkerDenied = false;
  try { registry.previewInput(owner, second.id, { data: relativeDelete }); } catch { staleMarkerDenied = true; }
  need(staleMarkerDenied, 'ordinary post-Enter output must not replay an old prompt marker');

                                                                                
                                                                                
                                                                               
                                                                                   
  ptys[1].emit(`\x1b]777;apex-cwd;${ptys[1].cwdMarkerToken};${outsideCwd}\x07`);
  const guardedDelete = registry.previewInput(owner, second.id, { data: relativeDelete });
  need(guardedDelete.cwd === root, 'shell output must never mutate the immutable approved cwd');
  registry.commitInput(owner, guardedDelete);
  registry.commitInput(owner, registry.previewInput(owner, second.id, { key: 'Enter' }));
  need(ptys[1].writes.at(-1) === `${relativeDelete}\r`, 'approved PowerShell Enter writes only the exact complete command');
  need(!ptys[1].writes.at(-1).includes('Set-Location'), 'terminal dispatch never re-resolves the frozen cwd pathname');
  need(registry.list(owner).find((item) => item.id === second.id)?.cwd === root, 'terminal descriptor retains the immutable terminal_create cwd after dispatch');

  registry.resize(owner, first.id, 200, 12);
  ptys[0].emit(`\x1b[2J\x1b[H${'A'.repeat(150)}`);
  const screen = await registry.read(owner, first.id);
  need(screen.snapshotAnsi.includes('A'.repeat(150)) && !screen.snapshotAnsi.includes('\n'), 'late authoritative screen parser must keep a 150-column row unwrapped at the persisted 200-column width');

  await registry.attach({ ...owner, ui: true }, first.id, 77);
  need(registry.list({ ...owner, ui: true }).find((item) => item.id === first.id)?.attached === true, 'attach must register the renderer once');
  registry.detachSubscriber(77);
  need(registry.list({ ...owner, ui: true }).find((item) => item.id === first.id)?.attached === false, 'renderer destruction must detach every terminal subscription');

  const exactMissing = resolveTerminalSelection([{ id: 'other-owner-terminal' }], 'other-owner-terminal', 'stale-deep-link');
  need(exactMissing.id === '' && exactMissing.missingRequestedId === 'stale-deep-link', 'stale deep-link must fail closed instead of selecting another owner terminal');
  need(resolveTerminalSelection([{ id: 'a' }, { id: 'b' }], 'b', null).id === 'b', 'ordinary modal open must preserve its current terminal');

  const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
                                                                                
                                                                              
                                      
  need((main.match(/(?<![\w.])sender\.once\('destroyed'/g) || []).length === 1, 'main must install exactly one renderer destroyed hook, not one per attach');
  need(/terminalRendererDestroyHooks\.has\(sender\.id\)/.test(main), 'renderer destroyed hook must be idempotent per webContents');
} catch (error) {
  failures.push(error?.stack || String(error));
} finally {
  rmSync(temp, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-interactive-terminal-safety: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('check-interactive-terminal-safety: PASS (buffered split approval, exact key bytes, durable metadata, immutable cwd, marker replay/forgery, caps, screen, listener, deep-link)');
