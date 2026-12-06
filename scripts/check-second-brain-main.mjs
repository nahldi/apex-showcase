                                                    
                                                                          
                                                                             
import { readFileSync } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import cp from 'node:child_process';
import vm from 'node:vm';
import crypto from 'node:crypto';
import path from 'node:path';
import ts from 'typescript';

const main = readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const durableFs = readFileSync(new URL('../electron/durableFs.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(/type AutoMemoryHook = 'turn-end' \| 'pre-compact' \| 'session-end' \| 'manual'/.test(main), 'all four auto-memory hooks must be explicit');
need(/type AutoMemoryMode = 'on' \| 'episodes' \| 'off'/.test(main), 'auto-memory modes must be on, episodes, off');
need(/AUTO_MEMORY_CORE_WRITES_ENABLED\s*=\s*false/.test(main), 'automatic core writes must stay disabled until the replay probe exists');
                                                                                  
                                                                                    
                                                                                 
                                                                                        
function exactIntConst(source, name) {
  const m = source.match(new RegExp(`\\b${name}\\s*=\\s*([^;]+);`));
  if (!m) return { ok: false, raw: undefined };
  const raw = m[1].trim();
  if (!/^[0-9]+(?:_[0-9]+)*$/.test(raw)) return { ok: false, raw };                              
  return { ok: true, raw, value: Number(raw.replace(/_/g, '')) };
}
{
  const perHook = exactIntConst(main, 'AUTO_MEMORY_EPISODES_PER_HOOK');
  const perDay = exactIntConst(main, 'AUTO_MEMORY_WRITES_PER_DAY');
  need(perHook.ok && perHook.value === 3, `Finding 3: per-hook cap must be exactly 3 (got ${perHook.raw})`);
  need(perDay.ok && perDay.value === 24, `Finding 3: daily cap must be exactly 24 (got ${perDay.raw})`);
                                                                            
  const bad = (name, rhs, expected) => {
    const r = exactIntConst(`const ${name} = ${rhs};`, name);
    return !(r.ok && r.value === expected);
  };
  need(bad('AUTO_MEMORY_WRITES_PER_DAY', '24e1', 24), 'P2-B: 24e1 (=240) must not satisfy the =24 cap');
  need(bad('AUTO_MEMORY_WRITES_PER_DAY', '24_0', 24), 'P2-B: 24_0 (=240) must not satisfy the =24 cap');
  need(bad('AUTO_MEMORY_WRITES_PER_DAY', '0x18', 24), 'P2-B: 0x18 (=24 hex) must not satisfy a decimal cap guard');
  need(bad('AUTO_MEMORY_WRITES_PER_DAY', '24.0', 24), 'P2-B: 24.0 must not satisfy an integer cap');
  need(bad('AUTO_MEMORY_EPISODES_PER_HOOK', '3e1', 3), 'P2-B: 3e1 (=30) must not satisfy the =3 cap');
  need(bad('AUTO_MEMORY_EPISODES_PER_HOOK', '3_0', 3), 'P2-B: 3_0 (=30) must not satisfy the =3 cap');
                                                                                             
  need(!bad('AUTO_MEMORY_WRITES_PER_DAY', '24', 24), 'P2-B: a plain 24 must be accepted');
}

const extractor = main.match(/function extractAutoMemoryCandidates\([\s\S]*?\n\}/)?.[0] || '';
need(!!extractor, 'extractAutoMemoryCandidates must exist');
need(/looksSecret\(claim\)/.test(extractor), 'extractor must reject secrets');
need(/isTransientClaim\(claim\)/.test(extractor), 'extractor must reject transient claims');
need(/fuzzyMemoryDuplicate\(/.test(extractor), 'extractor must fuzzy-dedupe against existing memory');
need(/evaluatePromotionGate\(/.test(extractor), 'extractor must reuse the promotion gate even while core writes are disabled');

const runner = main.match(/function runAutoMemoryHook\([\s\S]*?\n\}/)?.[0] || '';
need(!!runner, 'runAutoMemoryHook must exist');
need(/memoryPrivacyDisabled\(\)/.test(runner), 'every auto path must honor the privacy gate');
need(/commitAutoMemoryEpisode\(/.test(runner), 'auto-memory must write episode + audit through the durable transaction');
need(/AUTO_MEMORY_CORE_WRITES_ENABLED[\s\S]*?appendProjectMemoryLine\(/.test(runner), 'core promotion must be hard-gated at the existing appender');

                                                                                       
                                                                                           
                                                                                           
                                                                                
const reconcileDecl = main.indexOf('function reconcilePersistedTurnMemory(');
const turnEndHook = main.indexOf("runAutoMemoryHook('turn-end'", reconcileDecl);
const reconcileEnd = main.indexOf('\nfunction ', reconcileDecl + 1);
need(reconcileDecl >= 0 && turnEndHook > reconcileDecl && (reconcileEnd < 0 || turnEndHook < reconcileEnd),
  'turn-end capture must run inside reconcilePersistedTurnMemory (downstream of durable session persistence, not a skippable stream-done timer)');
need(/runAutoMemoryHook\('pre-compact'/.test(main), 'compaction must capture before provider compaction runs');
need(/runAutoMemoryHook\('session-end'/.test(main), 'archive, delete, and quit paths must run session-end capture');
const autoCapture = main.match(/function autoCaptureEpisode\([\s\S]*?\n\}/)?.[0] || '';
need(/return recordEpisode\(\{/.test(autoCapture),
  'session lifecycle capture must return the durable episode write result, never claim success after disk failure');

for (const channel of [
  'memory:autoStatus', 'memory:setAutoMode', 'memory:listAutoWrites',
  'memory:undoAutoWrite', 'memory:captureNow', 'memory:brainSearch',
  'memory:promote', 'memory:pin',
]) need(main.includes(`ipcMain.handle('${channel}'`), `missing IPC ${channel}`);
need(/function undoAutoMemoryWrite\(/.test(main), 'undo must use an exact stored audit target');
need(/function removeEpisodeById\(/.test(main), 'episode undo must remove exactly one episode id');
need(/autoWrites[\s\S]*?slice\(-20\)/.test(main), 'persisted auto-write audit must stay capped at 20');
need(pkg.scripts?.['check:second-brain-main'] === 'node scripts/check-second-brain-main.mjs', 'package script check:second-brain-main missing');

const auditShape = main.match(/interface AutoMemoryAuditEntry[\s\S]*?\n\}/)?.[0] || '';
need(/pinned\?:\s*boolean/.test(auditShape), 'auto-write audit rows must persist pinned truth');
need(/promotedAt\?:\s*number/.test(auditShape), 'auto-write audit rows must persist promoted truth');
const maintenanceShape = main.match(/interface MemoryMaintenanceState[\s\S]*?\n\}/)?.[0] || '';
need(/version:\s*2/.test(maintenanceShape), 'maintenance sidecar schema must be versioned for pin/promotion state');
need(/pins:\s*Record</.test(maintenanceShape), 'maintenance sidecar must persist bounded pin records');
need(/promotions:\s*Record</.test(maintenanceShape), 'maintenance sidecar must persist bounded promotion records');
const loadState = main.match(/function loadMaintenanceState\([\s\S]*?\n\}/)?.[0] || '';
need(/raw\.pins/.test(loadState) && /s\.pins\[key\]/.test(loadState), 'restart hydration must restore durable pins');
need(/raw\.promotions/.test(loadState) && /s\.promotions\[key\]/.test(loadState), 'restart hydration must restore durable promotions');
{
  const migrationIdx = loadState.indexOf('for (const row of s.autoWrites)');
  const capIdx = loadState.indexOf('slice(-20)');
  need(migrationIdx >= 0 && capIdx > migrationIdx,
    'P1-5: eligible audit rows must be reconstructed into events BEFORE the final 20-row audit cap');
}
const saveState = main.match(/function saveMaintenanceState\([\s\S]*?\n\}/)?.[0] || '';
need(/s\.pins\s*=\s*capMap/.test(saveState) && /s\.promotions\s*=\s*capMap/.test(saveState), 'pin/promotion state must be bounded before persistence');
need(/writeJson\(memoryMaintenanceFile, s\)/.test(saveState), 'pin/promotion sidecar must use the durable JSON writer');

const autoStatus = main.match(/ipcMain\.handle\('memory:autoStatus'[\s\S]*?\n\}\);/)?.[0] || '';
for (const field of ['writes24h', 'undone24h', 'lastRunTs', 'lastHook']) {
  need(new RegExp(`\\b${field}\\b`).test(autoStatus), `memory:autoStatus missing ${field}`);
}
const listWrites = main.match(/ipcMain\.handle\('memory:listAutoWrites'[\s\S]*?\n\}\);/)?.[0] || '';
need(/memoryAutoWriteView\(/.test(listWrites), 'auto-write list must derive durable pin/promotion state');
const brainSearch = main.match(/async function brainSearchMemory\([\s\S]*?\n\}/)?.[0] || '';
need(/memoryHitState\(/.test(brainSearch), 'brainSearch must return the same durable pin/promotion truth');
need(/pinned/.test(brainSearch) && /promoted/.test(brainSearch), 'brainSearch hit shape must expose pin and promotion state');

const promote = main.match(/function promoteMemoryEntry\([\s\S]*?\n\}/)?.[0] || '';
need(/appendProjectMemoryLine\(/.test(promote), 'promote must write through the durable core-memory appender');
need(/state\.promotions/.test(promote) && /saveMaintenanceState\(state\)/.test(promote), 'promote must durably record source truth');
const pin = main.match(/function pinMemoryEntry\([\s\S]*?\n\}/)?.[0] || '';
need(/state\.pins/.test(pin) && /saveMaintenanceState\(state\)/.test(pin), 'pin must durably mutate the maintenance sidecar');
need(/if \(!saveMaintenanceState\(state\)\) return \{ ok: false/.test(pin),
  'P2-1: Pin/Unpin must fail closed and emit no success when maintenance persistence fails');
need(/if \(!saveMaintenanceState\(state\)\)[\s\S]*?return \{ ok: false/.test(promote),
  'P2-1: Promote must fail closed when promotion-state persistence fails');
{
  const pinGate = pin.indexOf('if (!saveMaintenanceState(state))');
  const pinEvent = pin.indexOf('broadcastAutoMemoryChanged(');
  const promoteGate = promote.indexOf('if (!saveMaintenanceState(state))');
  const promoteEvent = promote.indexOf('broadcastAutoMemoryChanged(');
  need(pinGate >= 0 && pinEvent > pinGate, 'P2-1: Pin persistence gate must precede event/success');
  need(promoteGate >= 0 && promoteEvent > promoteGate, 'P2-1: Promote persistence gate must precede event/success');
}
const promoteHandler = main.match(/ipcMain\.handle\('memory:promote'[\s\S]*?\);/)?.[0] || '';
const pinHandler = main.match(/ipcMain\.handle\('memory:pin'[\s\S]*?\);/)?.[0] || '';
need(/promoteMemoryEntry\(/.test(promoteHandler), 'memory:promote must invoke the durable producer');
need(/pinMemoryEntry\(/.test(pinHandler), 'memory:pin must invoke the durable producer');
const prune = main.match(/function pruneEpisodesNow\([\s\S]*?\n\}/)?.[0] || '';
need(/isMemoryTargetPinned\(/.test(prune), 'pinned episodes must be protected from archival pruning');

                                                                                   
need(/if \(isTransientClaim\(claim\)\) return \{ ok: false/.test(promote), 'manual promoteMemoryEntry must reject transient/ephemeral claims');
need(main.indexOf('if (isTransientClaim(claim)) return { ok: false', main.indexOf('function promoteMemoryEntry')) <
     main.indexOf('const state = loadMaintenanceState()', main.indexOf('function promoteMemoryEntry')),
  'promote transient gate must run before touching maintenance state');

                                                                                     
                                                                                    
                                
const undo = main.match(/function undoAutoMemoryWrite\([\s\S]*?\n\}\n/)?.[0] || '';
need(/if \(result === 'error'\) \{[\s\S]*?return \{ ok: false/.test(undo),
  'round3-2: an I/O error (rename EPERM) must FAIL CLOSED — never claim success or already-removed');
need(!/return \{ ok: true, already: true \};\s*\}\s*entry\.undoneAt = Date\.now\(\)/.test(undo.replace(/\s+/g, ' ')) || /result === 'absent'/.test(undo),
  'round3-2: absence self-heal must be gated on the result discriminant, not a bare !removed');
need(/if \(result === 'absent'\) \{[\s\S]*?recordAutoWriteEvent\(state, 'undo', pendingAt, entry\.surface\)[\s\S]*?if \(!saveMaintenanceState\(state\)\)[\s\S]*?return \{ ok: true, already: true \}/.test(undo),
  'round3-2: self-heal must record the undo event AND only claim success if the ledger persisted');
need(/entry\.undoneAt = Date\.now\(\);\s*recordAutoWriteEvent\(state, 'undo', entry\.undoneAt, entry\.surface\);\s*if \(!saveMaintenanceState\(state\)\) return \{ ok: false/.test(undo),
  'round3-2: the removed path must persist-gate its success too (no broadcast/ok on persist failure)');
need(/type UndoMutationResult = 'removed' \| 'absent' \| 'error'/.test(main),
  'round3-2: removals must return a removed/absent/error discriminant (not an ambiguous boolean)');
need(/function removeEpisodeById\(id: string\): UndoMutationResult/.test(main) && /function removeCoreLineExact\(workspaceDir: string, target: string\): UndoMutationResult/.test(main),
  'round3-2: both removal helpers return the discriminant');
const undoSig = main.slice(main.indexOf('function undoAutoMemoryWrite'), main.indexOf('function undoAutoMemoryWrite') + 140);
need(/already\?: boolean/.test(undoSig), 'undo return type must expose the idempotent already flag');

                                                                                       
need(/function saveMaintenanceState\(s: MemoryMaintenanceState\): boolean/.test(main),
  'round3-1: saveMaintenanceState must report whether the durable write committed');
need(/function appendAutoMemoryAudit\(entry: AutoMemoryAuditEntry\): boolean \{[\s\S]*?if \(!saveMaintenanceState\(state\)\) return false;\s*broadcastAutoMemoryChanged\(entry\);\s*return true;/.test(main),
  'round3-1: appendAutoMemoryAudit must NOT broadcast/claim durable success when the transaction fails');
need(/if \(!committed\.ok\) return \{ ok: false[\s\S]*?reason: committed\.error/.test(runner),
  'round3-1: the hook must not count a write whose durable episode/audit transaction failed');
need(/function commitAutoMemoryEpisode\(/.test(main) && /function recoverAutoMemoryEpisodeTransaction\(/.test(main),
  'P1-3: episode + audit must use a recoverable durable transaction helper');
const episodeAppend = main.match(/function appendEpisodeRecord\([\s\S]*?\n\}/)?.[0] || '';
need(/fs\.openSync\(episodesFile, 'a'\)/.test(episodeAppend) && /fs\.fsyncSync\(fd\)/.test(episodeAppend),
  'P1-3: the episode append must fsync before the audit ledger can commit (power-loss coherence)');
need(/commitAutoMemoryEpisode\(/.test(runner), 'P1-3: auto-memory hook must not append an episode outside the transaction helper');
need(/removeEpisodeById\(/.test(main.match(/function commitAutoMemoryEpisode\([\s\S]*?\n\}/)?.[0] || ''),
  'P1-3: audit persistence failure must roll back the episode');

                                                                             
                                                                               
try {
  const emptySource = main.match(/function emptyMaintenanceState\([\s\S]*?\n\}/)?.[0] || '';
  const loadSource = main.match(/function loadMaintenanceState\([\s\S]*?\n\}/)?.[0] || '';
  const rows = Array.from({ length: 24 }, (_, i) => ({
    id: `legacy-${i}`, ts: 1_000 + i, sessionId: 's', workspaceDir: '/w',
    hook: 'turn-end', surface: 'episode', target: `ep-${i}`, claim: `claim-${i}`, category: 'fact',
  }));
  const harness = `
    type MemoryMaintenanceState = any; type AutoMemoryAuditEntry = any; type AutoMemorySurface = any;
    const memoryMaintenanceFile = 'maintenance.json';
    let __raw = { autoWrites: ${JSON.stringify(rows)}, pins: {}, promotions: {} };
    function readJson(){ return __raw; }
    ${emptySource}
    ${loadSource}
    ;globalThis.__migration = loadMaintenanceState();`;
  const js = ts.transpileModule(harness, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const context = { globalThis: {} }; context.globalThis = context;
  vm.createContext(context); new vm.Script(js).runInContext(context);
  const migrated = context.__migration;
  need(migrated.autoWriteEvents.length === 24, `P1-5: 24 legacy audit rows reconstructed ${migrated.autoWriteEvents.length} events instead of 24`);
  need(migrated.autoWrites.length === 20 && migrated.autoWrites[0].id === 'legacy-4' && migrated.autoWrites[19].id === 'legacy-23',
    'P1-5: final display audit cap must retain rows 4..23 only after full reconstruction');
} catch (error) {
  need(false, 'P1-5 executable 24→20 migration fixture threw: ' + (error?.message || error));
}

                                                                          
                                                                                 
try {
  const commitSource = main.match(/function commitAutoMemoryEpisode\([\s\S]*?\n\}/)?.[0] || '';
  const recoverSource = main.match(/function recoverAutoMemoryEpisodeTransaction\([\s\S]*?\n\}/)?.[0] || '';
  const harness = `
    type Episode = any; type AutoMemoryAuditEntry = any; type AutoMemoryEpisodeTransaction = any;
    const autoMemoryEpisodeTransactionFile = 'auto-episode-transaction.json';
    let __tx = null, __episodePresent = false, __auditPresent = false, __appendAudit = true;
    let __removed = [], __finished = 0, __clears = 0;
    function readJson(){ return __tx; }
    function episodeExists(){ return __episodePresent; }
    function loadMaintenanceState(){ return { autoWrites: __auditPresent && __tx ? [__tx.audit] : [] }; }
    function removeEpisodeById(id){ __removed.push(id); __episodePresent = false; return 'removed'; }
    function clearAutoMemoryEpisodeTransaction(){ __tx = null; __clears++; return true; }
    function persistAutoMemoryEpisodeTransaction(tx){ __tx = JSON.parse(JSON.stringify(tx)); return true; }
    function appendEpisodeRecord(){ __episodePresent = true; return true; }
    function appendAutoMemoryAudit(){ if (__appendAudit) __auditPresent = true; return __appendAudit; }
    function finishEpisodeRecord(){ __finished++; }
    ${recoverSource}
    ${commitSource}
    ;globalThis.__txApi = {
      commitAutoMemoryEpisode, recoverAutoMemoryEpisodeTransaction,
      reset(){ __tx=null; __episodePresent=false; __auditPresent=false; __appendAudit=true; __removed=[]; __finished=0; __clears=0; },
      failAudit(){ __appendAudit=false; },
      crash(tx){ __tx=tx; __episodePresent=true; __auditPresent=false; },
      state(){ return { tx:__tx, episodePresent:__episodePresent, auditPresent:__auditPresent, removed:[...__removed], finished:__finished, clears:__clears }; }
    };`;
  const js = ts.transpileModule(harness, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const context = { Date, JSON, console, globalThis: {} }; context.globalThis = context;
  vm.createContext(context); new vm.Script(js).runInContext(context);
  const T = context.__txApi;
  const episode = { id: 'ep-tx', ts: 1 };
  const audit = { id: 'audit-tx', ts: 1 };
  T.reset(); T.failAudit();
  const failed = T.commitAutoMemoryEpisode(episode, audit);
  const failedState = T.state();
  need(failed.ok === false && failedState.removed.includes('ep-tx') && failedState.episodePresent === false && failedState.finished === 0,
    'P1-3: audit failure must fail closed, roll back the episode, and skip post-commit maintenance');
  T.reset();
  const committed = T.commitAutoMemoryEpisode(episode, audit);
  need(committed.ok === true && T.state().auditPresent === true && T.state().episodePresent === true && T.state().finished === 1,
    'P1-3: successful episode+audit transaction must commit both and run maintenance once');
  T.reset();
  T.crash({ version: 1, stage: 'episode-written', episode, audit, updatedAt: 1 });
  const recovered = T.recoverAutoMemoryEpisodeTransaction();
  const recoveredState = T.state();
  need(recovered === true && recoveredState.removed.includes('ep-tx') && recoveredState.tx === null,
    'P1-3: recovery must roll back a journaled unaudited episode and clear the journal');
} catch (error) {
  need(false, 'P1-3 executable transaction fixture threw: ' + (error?.message || error));
}

                                                                                   
try {
  const grab = (n) => {
    const oneLiner = main.match(new RegExp(`^(?:function |const )${n}\\b.*$`, 'm'));
    if (oneLiner && oneLiner[0].trimEnd().endsWith('}')) return oneLiner[0];
    return main.match(new RegExp(`function ${n}\\([\\s\\S]*?\\n\\}`))?.[0] || '';
  };
  const parts = [
    'recordAutoWriteEvent', 'pruneAutoWriteEvents', 'saveMaintenanceState',
    'appendAutoMemoryAudit', 'coreMemoryFile', 'readProjectMemoryFileRecords',
    'atomicTmpPath', 'atomicSyncSleep', 'atomicRenameWithRetry',
    'writeCoreMemoryDurableSync', 'removeCoreLineExact',
  ].map(grab);
  need(parts.every(Boolean), 'round3: could not extract persistence/removal helpers');
  if (parts.every(Boolean)) {
    const preamble = `
      const AUTO_WRITE_EVENT_RETENTION_MS = 48*60*60*1000, AUTO_WRITE_EVENT_CAP = 500;
      const memoryMaintenanceFile = 'mm';
      const CORE_MEMORY_CAP_CHARS = 8000, TOPIC_MEMORY_CAP_CHARS = 20000;
      const TOPIC_MEMORY_GENRES = ['gotchas', 'conventions', 'env'];
      let __atomicWriteSeq = 0; const ATOMIC_TMP_MARK = '__apextmp__';
      let __broadcasts = 0; function broadcastAutoMemoryChanged() { __broadcasts++; }
      let __state = null; function loadMaintenanceState() { return __state; }
      let __failWrite = false; function writeJson() { if (__failWrite) throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); }
      function compareMutationPolicyPath(p) { return String(path.resolve(String(p))).toLowerCase(); }
      function inspectWorkspaceApexStorage(workspaceRaw, createApex) { const workspace = path.resolve(String(workspaceRaw || '')); const apexDir = path.join(workspace, '.apex'); if (createApex) fs.mkdirSync(apexDir, { recursive: true }); return { ok: true, exists: fs.existsSync(apexDir), workspace, apexDir, memoryPath: path.join(apexDir, 'MEMORY.md') }; }
      function secureWriteWorkspaceApexFile(storage, target, payload) { const tmp = atomicTmpPath(target); const fd = fs.openSync(tmp, 'w'); try { fs.writeFileSync(fd, payload); fs.fsyncSync(fd); } finally { fs.closeSync(fd); } try { atomicRenameWithRetry(tmp, target); } catch (e) { try { fs.unlinkSync(tmp); } catch {} throw e; } }
      type MemoryMaintenanceState = any; type AutoMemoryAuditEntry = any; type AutoMemorySurface = any; type UndoMutationResult = any;`;
    const harness = `${preamble}\n${parts.join('\n')}\n;globalThis.__r3 = { appendAutoMemoryAudit, saveMaintenanceState, removeCoreLineExact, get broadcasts(){return __broadcasts;}, setState(s){__state=s;}, setFailWrite(v){__failWrite=v;} };`;
    const js = ts.transpileModule(harness, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const context = { fs, path, crypto, process, Object, Array, Date, Buffer, Atomics, Int32Array, SharedArrayBuffer, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const R = context.__r3;

                                                                               
    const freshState = () => ({ episodeAccess: {}, consolidatedClusters: {}, pins: {}, promotions: {}, autoWrites: [], autoWriteEvents: [] });
    R.setState(freshState()); R.setFailWrite(true);
    const okFail = R.appendAutoMemoryAudit({ id: 'a1', ts: Date.now(), surface: 'episode', target: 'x', workspaceDir: '/w' });
    need(okFail === false, 'round3-1: appendAutoMemoryAudit must return false when the durable write fails');
    need(R.broadcasts === 0, 'round3-1: NO durable-success broadcast when the persistence transaction fails');
                                            
    R.setState(freshState()); R.setFailWrite(false);
    const okGood = R.appendAutoMemoryAudit({ id: 'a2', ts: Date.now(), surface: 'episode', target: 'x', workspaceDir: '/w' });
    need(okGood === true && R.broadcasts === 1, 'round3-1: a committed write returns true and broadcasts once');

                                                                                     
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-undo-'));
    try {
      const wsDir = path.join(dir, 'ws');
      fs.mkdirSync(path.join(wsDir, '.apex'), { recursive: true });
      const coreFile = path.join(wsDir, '.apex', 'MEMORY.md');
      const line = '- (2026-01-01) [fact] keep me';
      fs.writeFileSync(coreFile, `# Project memory\n${line}\n`, 'utf8');
                   
      need(R.removeCoreLineExact(wsDir, '- (2026-01-01) [fact] not here') === 'absent', 'round3-2: a missing line -> absent');
                                                                          
      const realRename = fs.renameSync;
      fs.renameSync = () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); };
      let res;
      try { res = R.removeCoreLineExact(wsDir, line); } finally { fs.renameSync = realRename; }
      need(res === 'error', `round3-2: a rename EPERM must classify as 'error' (got ${res})`);
      need(fs.readFileSync(coreFile, 'utf8').includes(line), 'round3-2: on I/O error the line must STILL be present (mutation not committed)');
                                           
      need(R.removeCoreLineExact(wsDir, line) === 'removed', 'round3-2: a committed removal -> removed');
      need(!fs.readFileSync(coreFile, 'utf8').includes(line), 'round3-2: removed line is gone after a successful commit');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
} catch (error) {
  need(false, 'round3 persistence/EPERM probe threw: ' + (error?.message || error));
}

                                                                       
need(/function kvDeletionBlocked\(/.test(main), 'kvDeletionBlocked pin guard must exist');
const kvBlocked = main.match(/function kvDeletionBlocked\([\s\S]*?\n\}/)?.[0] || '';
need(/isMemoryTargetPinned\('kv'/.test(kvBlocked) && /if \(force\) return null/.test(kvBlocked),
  'kvDeletionBlocked must honour pins and an explicit force override');
const memDeleteTool = main.match(/if \(name === 'memory_delete'\)[\s\S]*?\n    \}/)?.[0] || '';
need(/kvDeletionBlocked\(scope, key, input\.force === true\)/.test(memDeleteTool), 'memory_delete tool must consult the kv pin guard');
const editCore = main.match(/function editCoreMemory\([\s\S]*?\n\}/)?.[0] || '';
const readProjectMemoryFiles = main.match(/function readProjectMemoryFileRecords\([\s\S]*?\n\}/)?.[0] || '';
const readCoreMemorySource = main.match(/function readCoreMemory\([\s\S]*?\n\}/)?.[0] || '';
const canonicalCoreSource = main.match(/function canonicalCoreIdentity\([\s\S]*?\n\}/)?.[0] || '';
need(!!editCore && !!readProjectMemoryFiles && !!readCoreMemorySource && !!canonicalCoreSource,
  'typed core replacement helpers must be extractable');
need(/op === 'evict' && !force/.test(editCore) && /entry is pinned \(protected\)/.test(editCore),
  'editCoreMemory must refuse to evict a pinned core entry unless forced');
                                                                                
                                                                                 
need(/candidate\.length > MAX_CORE_LINE_CHARS/.test(editCore)
    && /const cap = file === coreMemoryFile\(ws\) \? CORE_MEMORY_CAP_CHARS : TOPIC_MEMORY_CAP_CHARS/.test(editCore)
    && /next\.length > cap && next\.length > previousLength/.test(editCore),
  'core replacement must reject an oversized one-line entry and an oversized final owning-file block before writing');
const memoryCoreStart = main.indexOf("if (name === 'memory_core')");
const projectMemoryCoreStart = main.indexOf('const ws = readSessionWorkspaceDir(sessionId)', memoryCoreStart);
const projectMemoryCoreEnd = main.indexOf("if (name === 'memory_put')", projectMemoryCoreStart);
                                                                                  
const projectMemoryCore = memoryCoreStart >= 0 && projectMemoryCoreStart > memoryCoreStart && projectMemoryCoreEnd > projectMemoryCoreStart
  ? main.slice(projectMemoryCoreStart, projectMemoryCoreEnd)
  : '';
need(/editCoreMemory\(\s*ws,\s*action,\s*selector,\s*action === 'replace' \? String\(input\.text \|\| ''\) : undefined,\s*Boolean\(input\.force\),?\s*\)/.test(projectMemoryCore),
  'memory_core evict must thread the force override into editCoreMemory');

                                                                           
try {
  const fns = ['isTransientClaim', 'normalizeWsKey', 'canonicalCoreIdentity', 'memoryTargetKey']
    .map((n) => main.match(new RegExp(`function ${n}\\([\\s\\S]*?\\n\\}`))?.[0] || '');
  need(fns.every(Boolean), 'could not extract pure memory helpers for executable check');
  if (fns.every(Boolean)) {
    const src = `${fns.join('\n')}\n;globalThis.__mem = { isTransientClaim, normalizeWsKey, canonicalCoreIdentity, memoryTargetKey };`;
    const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const context = { crypto, path, process, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const api = context.__mem;
                                                                                 
    need(api.isTransientClaim('this is temporary for now') === true, 'isTransientClaim must flag transient wording (promote gate)');
    need(api.isTransientClaim('operator prefers dark mode and lowercase') === false, 'isTransientClaim must pass durable facts');
                                                                                   
    const kA = api.memoryTargetKey('kv', 'mykey', '', 'user');
    const state = { pins: { [kA]: { pinned: true, ts: 1 } } };
    need(state.pins[api.memoryTargetKey('kv', 'mykey', '', 'user')]?.pinned === true, 'kv pin key must be stable so a pinned record is detected on delete');
    need(state.pins[api.memoryTargetKey('kv', 'otherkey', '', 'user')]?.pinned !== true, 'a different kv key must not read as pinned');
    const kCore = api.memoryTargetKey('core', '- (2026-01-01) [fact] a durable thing', '/ws');
    need(typeof kCore === 'string' && kCore.startsWith('core:'), 'core pin key must derive a stable digest');
    need(api.memoryTargetKey('core', 'x', '/ws') === api.memoryTargetKey('core', 'x', '/ws'), 'core pin key must be deterministic');
  }
} catch (error) {
  need(false, 'executable memory-helper check threw: ' + (error?.message || error));
}

                                                                                     

                                                                              
                                                                              
                                                                                 
                                                                              
                   
const viewFn = main.match(/function memoryAutoWriteView\([\s\S]*?\n\}/)?.[0] || '';
need(!!viewFn, 'memoryAutoWriteView must exist');
need(!/pinned:\s*entry\.pinned\s*\?\?/.test(viewFn),
  'memoryAutoWriteView must not let the stale inline entry.pinned override durable canonical pin truth');
need(/autoWriteLinkedKey\(entry\)/.test(viewFn),
  'memoryAutoWriteView must resolve pin truth from the canonical linked key (the same key brain hits use)');
need(!/state\.pins\[autoKey\]/.test(viewFn),
  'memoryAutoWriteView must not read the divergent per-row auto:<id> alias for pin truth');

                                                                                   
                                                                                  
                                           
need(/\n\s*broadcastAutoMemoryChanged\(source\.audit\);/.test(pin) && !/if \(source\.audit\)\s*broadcastAutoMemoryChanged/.test(pin),
  'pinMemoryEntry must broadcast memory:auto-writes-changed on EVERY mutation (incl non-audit hits)');
need(/\n\s*broadcastAutoMemoryChanged\(source\.audit\);/.test(promote) && !/if \(source\.audit\)\s*broadcastAutoMemoryChanged/.test(promote),
  'promoteMemoryEntry must broadcast memory:auto-writes-changed on EVERY mutation (incl non-audit hits)');

                                                                                      
try {
  const names = ['normalizeWsKey', 'canonicalCoreIdentity', 'memoryTargetKey', 'autoWriteLinkedKey', 'memoryAutoWriteView', 'memoryHitState'];
  const srcs = names.map((n) => main.match(new RegExp(`function ${n}\\([\\s\\S]*?\\n\\}`))?.[0] || '');
  need(srcs.every(Boolean), 'could not extract memory view helpers for the convergence check');
  if (srcs.every(Boolean)) {
    const harness = `
      const AGENT_MEMORY_SCOPES = ['user','project','local'];
      function agentMemoryScope(raw){ const s=String(raw||'user').toLowerCase(); return AGENT_MEMORY_SCOPES.includes(s)?s:'user'; }
      ${srcs.join('\n')}
      ;globalThis.__view = { memoryTargetKey, autoWriteLinkedKey, memoryAutoWriteView, memoryHitState };
    `;
    const js = ts.transpileModule(harness, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const context = { crypto, path, process, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const V = context.__view;
    const epid = 'ep_conv_1';
    const ws = '/ws/x';
                                                                                   
                                                                                  
                                                                                  
                                                      
    const entry = { id: 'aw_conv_1', ts: 1, sessionId: 's1', workspaceDir: ws, hook: 'turn-end', surface: 'episode', target: epid, claim: 'a durable fact', category: 'fact', pinned: true };
    const autoK = V.memoryTargetKey('auto', entry.id, ws);
    const linkedK = V.autoWriteLinkedKey(entry);
    const state = { pins: { [autoK]: { pinned: true, ts: 2 }, [linkedK]: { pinned: false, ts: 3 } }, promotions: {} };
    const view = V.memoryAutoWriteView(entry, state);
    const hit = V.memoryHitState({ surface: 'episode', id: epid, snippet: '' }, ws, state);
    need(view.pinned === hit.pinned, 'pin truth must converge: the auto-write row and the episode brain hit cannot disagree after unpin via a different alias');
    need(view.pinned === false, 'canonical unpin (durable linked key) must win over the stale auto-alias/inline entry.pinned');
                                                                        
    const state2 = { pins: { [linkedK]: { pinned: true, ts: 5 } }, promotions: {} };
    const view2 = V.memoryAutoWriteView({ ...entry, pinned: undefined }, state2);
    const hit2 = V.memoryHitState({ surface: 'episode', id: epid, snippet: '' }, ws, state2);
    need(view2.pinned === true && hit2.pinned === true, 'a canonical pin must surface on both the audit row and the brain hit');

                                                                                  
                                                                               
                                                                           
    const common = 'X'.repeat(300);                                                      
    const claimA = `${common} TAIL_ALPHA`;                                                 
    const claimB = `${common} TAIL_BETA`;
    const lineA = `- (2026-02-02) [fact] ${claimA}`;                                           
    const lineB = `- (2026-02-02) [fact] ${claimB}`;
    need(lineA.slice(0, 300) === lineB.slice(0, 300) && lineA !== lineB, 'fixture: lineA/lineB share 300 chars, differ past it');
    const kA = V.memoryTargetKey('core', lineA, ws);
    const kB = V.memoryTargetKey('core', lineB, ws);
    need(kA !== kB, 'Finding 2: two >300-char entries differing only past char 300 must NOT collide (full record hashed)');
                                                                                    
                                                           
    const kAudit = V.autoWriteLinkedKey({ surface: 'core', target: lineA, workspaceDir: ws });
    const kStripped = V.memoryTargetKey('core', claimA, ws);
    need(kAudit === kA, 'Finding 2: audit-target key must converge with the bullet key for a >300-char entry');
    need(kStripped === kA, 'Finding 2: stripped claim and full "- (date) [cat] ..." bullet must converge to one key');
                                                                                    
    const pinnedState = { pins: { [kA]: { pinned: true, ts: 9 } }, promotions: {} };
    const hitA = V.memoryHitState({ surface: 'core', snippet: lineA.slice(0, 300), fullText: lineA }, ws, pinnedState);
    const hitBeta = V.memoryHitState({ surface: 'core', snippet: lineB.slice(0, 300), fullText: lineB }, ws, pinnedState);
    need(hitA.pinned === true, 'Finding 2: a core hit must detect a pin set on the FULL-record key via fullText');
    need(hitBeta.pinned === false, 'Finding 2: a different >300-char entry must not inherit a foreign pin');

                                                                                  
                                                                       
    const base2k = 'Z'.repeat(2000);
    const long1 = `- (2026-03-03) [fact] ${base2k} ALPHA_TAIL`;
    const long2 = `- (2026-03-03) [fact] ${base2k} BETA_TAIL`;
    need(long1.slice(0, 2022) === long2.slice(0, 2022) && long1 !== long2, 'fixture: >2k records share first 2k, differ after');
    need(V.memoryTargetKey('core', long1, ws) !== V.memoryTargetKey('core', long2, ws),
      'P2-A: records identical in the first 2000 chars but differing after must produce DIFFERENT core keys (no identity truncation)');
  }
} catch (error) {
  need(false, 'executable pin-convergence check threw: ' + (error?.message || error));
}

                                                                                   
need(!main.includes('memoryTargetKey(surface, bullet.slice(0, 300)'), 'Finding 2: resolveMemoryMutation core key must not use a 300-char bullet slice');
need(!/memoryTargetKey\('core',\s*\w+\.slice\(0, 300\)/.test(main), 'Finding 2: no core pin key may be derived from a 300-char slice');
need(/function canonicalCoreIdentity\(/.test(main), 'Finding 2: canonical core identity helper must exist');
need(/const coreId = canonicalCoreIdentity\(String\(identity \|\| ''\)\);/.test(main), 'Finding 2/P2-A: memoryTargetKey must hash the FULL canonical record — no identity-time truncation');
need(!/canonicalCoreIdentity\([^;]*\)\.slice\(/.test(main), 'P2-A: core identity must NOT be truncated (a truncated identity lets two long records collide)');
need(/const MAX_CORE_LINE_CHARS = \d/.test(main) && /\.trim\(\)\.slice\(0, MAX_CORE_LINE_CHARS\)/.test(main), 'P2-A: core records must be hard byte-capped at INGESTION (not at identity time)');

                                                                             
                                                                           
                                          
try {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-core-replace-'));
  try {
    const source = `
      const MAX_CORE_LINE_CHARS = 4000, CORE_MEMORY_CAP_CHARS = 8000, TOPIC_MEMORY_CAP_CHARS = 20000;
      const TOPIC_MEMORY_GENRES = ['gotchas', 'conventions', 'env'];
      function coreMemoryFile(ws){ return path.join(ws,'.apex','MEMORY.md'); }
      ${canonicalCoreSource}
      ${readProjectMemoryFiles}
      ${readCoreMemorySource}
      let __writes = 0;
      function writeCoreMemoryDurableSync(file,payload){ __writes++; fs.writeFileSync(file,payload); }
      function looksSecret(){ return false; }
      function loadMaintenanceState(){ return { pins:{} }; }
      function memoryTargetKey(){ return 'k'; }
      ${editCore}
      ;globalThis.__coreEdit={ editCoreMemory, writes:()=>__writes };
    `;
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const context = { fs, path, crypto, globalThis: {} }; context.globalThis = context;
    vm.createContext(context); new vm.Script(js).runInContext(context);
    const file = path.join(dir, '.apex', 'MEMORY.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const base = '# Project memory\n\n- (2026-01-01) [fact] short\n';
    fs.writeFileSync(file, base);
    const oversize = context.__coreEdit.editCoreMemory(dir, 'replace', { index:1 }, 'x'.repeat(4001));
    need(oversize.ok === false && fs.readFileSync(file,'utf8') === base && context.__coreEdit.writes() === 0,
      'P1 core replace: oversized line must reject with old bytes intact and zero writes');
    const nearCap = '# Project memory\n' + 'padding '.repeat(650) + '\n- (2026-01-01) [fact] short\n';
    fs.writeFileSync(file, nearCap);
    const overflow = context.__coreEdit.editCoreMemory(dir, 'replace', { index:1 }, 'y'.repeat(3500));
    need(overflow.ok === false && fs.readFileSync(file,'utf8') === nearCap && context.__coreEdit.writes() === 0,
      'P1 core replace: total-cap overflow must reject with old bytes intact and zero writes');
    fs.writeFileSync(file, base);
    const valid = context.__coreEdit.editCoreMemory(dir, 'replace', { index:1 }, 'bounded replacement');
    need(valid.ok === true && /bounded replacement/.test(fs.readFileSync(file,'utf8')) && context.__coreEdit.writes() === 1,
      'P1 core replace: valid bounded replacement must still commit exactly once');
  } finally { fs.rmSync(dir, { recursive:true, force:true }); }
} catch (error) {
  need(false, 'P1 executable core-replacement cap check threw: ' + (error?.message || error));
}

                                                                                  
try {
  const bcast = main.match(/function broadcastAutoMemoryChanged\([\s\S]*?\n\}/)?.[0] || '';
  need(!!bcast && !!pin && !!promote, 'could not extract pin/promote/broadcast producers for the executable broadcast check');
  if (bcast && pin && promote) {
    const harness = `
      const __sent = [];
      let win = { isDestroyed: () => false, webContents: { send: (ch, payload) => __sent.push({ ch, payload }) } };
      let __state = { pins: {}, promotions: {}, autoWrites: [] };
      function loadMaintenanceState(){ return __state; }
      let __failSave = false;
      function saveMaintenanceState(s){ if (__failSave) return false; __state = s; return true; }
      function looksSecret(){ return false; }
      function isTransientClaim(){ return false; }
      function appendProjectMemoryLine(){ return { ok: true, line: '- durable', already: false }; }
      function removeCoreLineExact(){ return 'removed'; }
      let __resolved = { ok: true, value: { surface: 'episode', sourceKey: 'episode:ep1', claim: 'a durable fact', category: 'fact', workspaceDir: '/ws' } };
      function resolveMemoryMutation(){ return __resolved; }
      ${bcast}
      ${pin}
      ${promote}
      ;globalThis.__prod = { pinMemoryEntry, promoteMemoryEntry, sent: __sent,
        reset(fail=false){ __sent.length = 0; __failSave = fail; __state = { pins:{}, promotions:{}, autoWrites:[] }; } };
    `;
    const js = ts.transpileModule(harness, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const context = { Date, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const prod = context.__prod;
                                                                                  
    prod.reset();
    prod.pinMemoryEntry({ surface: 'episode', id: 'ep1', pinned: true });
    need(prod.sent.length === 1 && prod.sent[0].ch === 'memory:auto-writes-changed',
      'pinMemoryEntry must broadcast memory:auto-writes-changed for a non-audit hit');
                                                             
    prod.reset();
    prod.promoteMemoryEntry({ surface: 'episode', id: 'ep1' });
    need(prod.sent.length === 1 && prod.sent[0].ch === 'memory:auto-writes-changed',
      'promoteMemoryEntry must broadcast memory:auto-writes-changed for a non-audit hit');
                                                                              
    prod.reset(true);
    const pinFailed = prod.pinMemoryEntry({ surface: 'episode', id: 'ep1', pinned: true });
    need(pinFailed.ok === false && prod.sent.length === 0, 'P2-1: failed Pin persistence must return ok:false and emit no event');
    prod.reset(true);
    const promoteFailed = prod.promoteMemoryEntry({ surface: 'episode', id: 'ep1' });
    need(promoteFailed.ok === false && prod.sent.length === 0, 'P2-1: failed Promote persistence must return ok:false and emit no event');
  }
} catch (error) {
  need(false, 'executable broadcast-producer check threw: ' + (error?.message || error));
}

                                                                                 
                                                                                    
                                                                               
                                                                                  
need(/autoWriteEvents: Array<\{ ts: number; kind: 'write' \| 'undo'; surface\?: AutoMemorySurface \}>/.test(main),
  'P1-A: state must carry a durable timestamped write/undo event ledger');
need(/const counts = autoMemoryCounts\(state\)/.test(autoStatus), 'P1-A: autoStatus must derive counts from the event ledger');
need(/writes24h: counts\.writes/.test(autoStatus) && /undone24h: counts\.undone/.test(autoStatus),
  'P1-A: writes24h/undone24h must be the EXACT rolling-24h ledger counts (no calendar-day, no audit-floor hack)');
need(/function appendAutoMemoryAudit\(entry: AutoMemoryAuditEntry\): boolean \{[\s\S]*?recordAutoWriteEvent\(state, 'write', entry\.ts, entry\.surface\);[\s\S]*?saveMaintenanceState\(state\)/.test(main),
  'P1-A: the write event must be recorded in the SAME transaction as the audit row (no crash-gap undercount)');
need((main.match(/recordAutoWriteEvent\(state, 'undo', (?:entry\.undoneAt|pendingAt), entry\.surface\)/g) || []).length === 2,
  'P1-A: BOTH undo paths (self-heal + normal) must record an undo event atomically with the undoneAt mark');
need(!/autoWriteDaily|\bbumpDailyUndone\b|autoMemoryDailyTotals|incrementAutoMemoryRate/.test(main),
  'P1-A: the old calendar-day bucket ledger must be fully removed (single coherent event source)');
need(/const since = now - 24 \* 60 \* 60 \* 1000/.test(main), 'P1-A: counts must use a rolling 24h window, not a calendar day');
try {
  const names1 = ['autoMemoryCounts', 'recordAutoWriteEvent', 'pruneAutoWriteEvents'];
  const s1 = names1.map((n) => main.match(new RegExp(`function ${n}\\([\\s\\S]*?\\n\\}`))?.[0] || '');
  need(s1.every(Boolean), 'P1-A: could not extract event-ledger helpers');
  if (s1.every(Boolean)) {
    const preamble = 'const AUTO_WRITE_EVENT_RETENTION_MS = 48*60*60*1000; const AUTO_WRITE_EVENT_CAP = 500;';
    const harness = `${preamble}\n${s1.join('\n')}\n;globalThis.__f1 = { autoMemoryCounts, recordAutoWriteEvent, pruneAutoWriteEvents };`;
    const js = ts.transpileModule(harness, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    const context = { Date, Array, Object, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const F = context.__f1;
    const now = Date.now();
    const HOUR = 3600_000;

                                                                                    
                                                                                        
    const st = { autoWrites: [], autoWriteEvents: [] };
    for (let i = 0; i < 24; i++) {
      st.autoWrites.push({ id: 'aw' + i, ts: now - i * 1000, surface: 'episode' });
      st.autoWrites = st.autoWrites.slice(-20);
      F.recordAutoWriteEvent(st, 'write', now - i * 1000, 'episode');
    }
    need(F.autoMemoryCounts(st, now).writes === 24, `P1-A: 24 atomic writes must report 24 (got ${F.autoMemoryCounts(st, now).writes})`);
    need(st.autoWrites.length === 20, 'P1-A: audit ring capped at 20 (an audit-derived count is the crash-gap "24->20" undercount bug)');
    for (let i = 0; i < 5; i++) F.recordAutoWriteEvent(st, 'undo', now - i * 500, 'episode');
    need(F.autoMemoryCounts(st, now).undone === 5, 'P1-A: 5 undos report 5 (no double count)');

                                                                                      
                                                                                       
                                                                                
    const mid = new Date(); mid.setUTCHours(0, 30, 0, 0); const nowMid = mid.getTime();
    const st2 = { autoWrites: [], autoWriteEvents: [] };
    F.recordAutoWriteEvent(st2, 'write', nowMid - 1 * HOUR, 'episode');                        
    F.recordAutoWriteEvent(st2, 'write', nowMid - 2 * HOUR, 'episode');                        
    F.recordAutoWriteEvent(st2, 'write', nowMid - 0.2 * HOUR, 'episode');         
    need(F.autoMemoryCounts(st2, nowMid).writes === 3, `P1-A: rolling-24h counts writes across a UTC midnight (got ${F.autoMemoryCounts(st2, nowMid).writes})`);
    const calDay = st2.autoWriteEvents.filter((e) => new Date(e.ts).toISOString().slice(0, 10) === new Date(nowMid).toISOString().slice(0, 10)).length;
    need(calDay === 1, `P1-A: a calendar-day count would UNDERCOUNT (${calDay}) vs the exact rolling 3 — the reviewer's midnight repro`);

                                                   
    const restarted = JSON.parse(JSON.stringify(st));
    need(F.autoMemoryCounts(restarted, now).writes === 24 && F.autoMemoryCounts(restarted, now).undone === 5, 'P1-A: counts survive restart (JSON round-trip)');
    const st3 = { autoWrites: [], autoWriteEvents: [] };
    F.recordAutoWriteEvent(st3, 'write', now - 25 * HOUR, 'episode');
    F.recordAutoWriteEvent(st3, 'write', now - 1 * HOUR, 'episode');
    need(F.autoMemoryCounts(st3, now).writes === 1, 'P1-A: an event older than 24h is excluded from the rolling count');
    need(st3.autoWriteEvents.length === 2, 'P1-A: retention keeps the 25h event (<48h) for a later window');

                                                     
    const st4 = { autoWrites: [], autoWriteEvents: [] };
    F.recordAutoWriteEvent(st4, 'write', now, 'episode'); F.recordAutoWriteEvent(st4, 'write', now, 'core');
    const c4 = F.autoMemoryCounts(st4, now);
    need(c4.writes === 2 && c4.core === 1, 'P1-A: core count tracks only core-surface writes');
    const st5 = { autoWrites: [], autoWriteEvents: [] };
    for (let i = 0; i < 700; i++) F.recordAutoWriteEvent(st5, 'write', now - (i % 40) * 60000, 'episode');
    need(st5.autoWriteEvents.length <= 500, `P1-A: event ring is hard-capped against unbounded growth (got ${st5.autoWriteEvents.length})`);
  }
} catch (error) {
  need(false, 'P1-A event-ledger check threw: ' + (error?.message || error));
}

                                                                                    
                                                                                 
                                         
need(/fs\.fsyncSync\(fd\)/.test(main) && /fs\.renameSync\(tmp, file\)/.test(main),
  'Finding 5: fsync + atomic rename durability must be preserved (not weakened)');
need(/function atomicWriteSync\(/.test(main) && /function atomicTmpPath\(/.test(main) && /function sweepAtomicOrphans\(/.test(main),
  'Finding 5: atomic-write + per-target temp-hygiene helpers must exist');
need(/catch \(e\) \{\s*if \(fd !== null\) \{ try \{ fs\.closeSync\(fd\); \} catch \{\} \}\s*try \{ fs\.unlinkSync\(tmp\); \} catch \{\}\s*sweepAtomicOrphans\(file, true\);\s*throw e;/.test(main),
  'Finding 5: on write error the own temp is unlinked and orphans force-swept before rethrow');
need(/function writeJson\([\s\S]*?atomicWriteSync\(file, json\);/.test(main), 'Finding 5: writeJson must route through the hardened atomic writer');
                                                                       
need(/function atomicRenameWithRetry\(/.test(main), 'P2-C: rename contention must go through a bounded-retry helper');
need(/const backoff = \[0, 5, 15, 40, 90\]/.test(main), 'P2-C: retry backoff must be bounded');
need(/code !== 'EPERM' && code !== 'EACCES' && code !== 'EBUSY'\) throw e;[\s\S]*?throw lastErr;/.test(main), 'P2-C: non-transient errors fail fast; after the budget the real error is thrown (honest failure)');
                                                                                  
need(/const ATOMIC_TMP_MARK = '__apextmp__'/.test(main), 'P2-D: temps must use an unambiguous sentinel namespace');
need(/escapeRegExpLiteral\(path\.basename\(file\)\)/.test(main), 'P2-D: the sweep must match the EXACT (regex-escaped) target basename');
try {
  const fnNames = ['escapeRegExpLiteral', 'atomicTmpPath', 'sweepAtomicOrphans', 'atomicSyncSleep', 'atomicRenameWithRetry', 'atomicWriteSync'];
  const extractFn = (n) => {
                                                                                      
                                                                  
    const oneLiner = main.match(new RegExp(`^function ${n}\\(.*$`, 'm'));
    if (oneLiner && oneLiner[0].trimEnd().endsWith('}')) return oneLiner[0];
    return main.match(new RegExp(`function ${n}\\([\\s\\S]*?\\n\\}`))?.[0] || '';
  };
  const fnSrc = fnNames.map(extractFn);
  need(fnSrc.every(Boolean), 'Finding 5: could not extract atomic-write helpers');
  if (fnSrc.every(Boolean)) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-atomic-'));
    const preamble = "let __atomicWriteSeq = 0; const __atomicSweepAt = new Map(); const ATOMIC_TMP_MARK = '__apextmp__';";
    const writeAllSrc = durableFs.match(/export function writeAllSync\([\s\S]*?\n\}/)?.[0]
      ?.replace(/^export\s+/, '') || '';
    need(Boolean(writeAllSrc), 'Finding 5: could not extract the shared durable write-all helper');
    const helperTs = `${preamble}\n${writeAllSrc}\n${fnSrc.join('\n')}`;
    const helperJs = ts.transpileModule(helperTs, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    try {
      const frozenNow = Date.now();
      const FrozenDate = class extends Date { static now() { return frozenNow; } };
      const js = `${helperJs}\n;globalThis.__f5 = { atomicTmpPath, sweepAtomicOrphans, atomicWriteSync };`;
      const context = { fs, path, crypto, process, Date: FrozenDate, Map, Set, Buffer, RegExp, Atomics, Int32Array, SharedArrayBuffer, globalThis: {} };
      context.globalThis = context;
      vm.createContext(context);
      new vm.Script(js).runInContext(context);
      const F = context.__f5;
      const target = path.join(dir, 'store.json');
                                                                                      
      const tmps = new Set();
      for (let i = 0; i < 3000; i++) tmps.add(F.atomicTmpPath(target));
      need(tmps.size === 3000, `Finding 5: tmp paths must be unique within a single millisecond (got ${tmps.size}/3000)`);
      need([...tmps][0].includes('.__apextmp__.'), 'P2-D: temp path must carry the sentinel namespace');
                                                                                   
      for (let i = 0; i < 50; i++) F.atomicWriteSync(target, `payload-${i}`);
      need(fs.readFileSync(target, 'utf8') === 'payload-49', 'Finding 5: last write wins with intact content (no corruption)');
      const leftover = fs.readdirSync(dir).filter((n) => n.startsWith('.store.json.') && n.endsWith('.tmp'));
      need(leftover.length === 0, `Finding 5: no orphan temps accumulate after normal writes (found ${leftover.length})`);
                                                                                     
      const orphan = path.join(dir, '.store.json.99999.111.aaaa.tmp');                           
      fs.writeFileSync(orphan, 'stale');
      const oldSecs = (frozenNow - 5 * 60_000) / 1000;
      fs.utimesSync(orphan, oldSecs, oldSecs);
      const inflight = path.join(dir, `.store.json.__apextmp__.222.bbbb.tmp`);
      fs.writeFileSync(inflight, 'inflight');
                                                                                         
      const bakOrphan = path.join(dir, '.store.json.bak.__apextmp__.9.9.tmp');
      fs.writeFileSync(bakOrphan, 'sibling');
      fs.utimesSync(bakOrphan, oldSecs, oldSecs);                                        
      F.sweepAtomicOrphans(target, true);
      need(!fs.existsSync(orphan), 'Finding 5: a stale (>60s) crash-orphan temp must be swept');
      need(fs.existsSync(inflight), 'Finding 5: a fresh in-flight temp must NOT be swept (concurrency safe)');
      need(fs.existsSync(bakOrphan), "P2-D: sweeping `store.json` must NEVER delete `store.json.bak`'s temp (prefix-collision)");
                                                                                    
      const buf = Buffer.from([0, 1, 2, 3, 255, 128]);
      F.atomicWriteSync(target, buf);
      need(Buffer.compare(fs.readFileSync(target), buf) === 0, 'Finding 5: Buffer payloads persist byte-exact');

                                                                                     
                                                                                 
                                                                               
      const worker = path.join(dir, 'worker.mjs');
      fs.writeFileSync(worker, `import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';\n${helperJs}\nconst t=process.argv[2], id=process.argv[3], n=Number(process.argv[4]);\nfor(let i=0;i<n;i++){ try{ atomicWriteSync(t, 'p-'+id+'-'+i); }catch(e){ /* honest failure under extreme contention is acceptable */ } }\n`);
      const ctarget = path.join(dir, 'concurrent.json');
      const kids = [];
      for (let k = 0; k < 6; k++) kids.push(cp.spawn(process.execPath, [worker, ctarget, String(k), '40'], { stdio: 'ignore' }));
      await Promise.all(kids.map((p) => new Promise((r) => p.on('exit', r))));
      need(fs.existsSync(ctarget) && /^p-[0-5]-\d+$/.test(fs.readFileSync(ctarget, 'utf8')),
        `P2-C: concurrent processes must leave ONE valid (uncorrupted) payload (got ${JSON.stringify(fs.existsSync(ctarget) ? fs.readFileSync(ctarget, 'utf8') : '<missing>').slice(0, 40)})`);
      const cOrphans = fs.readdirSync(dir).filter((n) => n.startsWith('.concurrent.json.') && n.endsWith('.tmp'));
      need(cOrphans.length === 0, `P2-C: no orphan temps after concurrent-process contention (found ${cOrphans.length})`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
} catch (error) {
  need(false, 'Finding 5 atomic-write check threw: ' + (error?.message || error));
}

if (failures.length) {
  console.error('check-second-brain-main: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('check-second-brain-main: OK');
