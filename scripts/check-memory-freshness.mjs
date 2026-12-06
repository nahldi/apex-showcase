                                                                         
                                                                             
                                                                                 
                                                                           
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  formatCdtDate,
  formatCdtTimestamp,
  inspectMemoryFreshness,
  readMemoryGroundTruth,
} from './sync-memory-headers.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const syncHeadersSource = fs.readFileSync(path.join(root, 'scripts', 'sync-memory-headers.mjs'), 'utf8');

const fail = (message) => {
  console.error(`check:memory-freshness FAIL: ${message}`);
  process.exit(1);
};

if (syncHeadersSource.includes("new Date().toISOString().slice(0, 10)")) {
  fail('memory header reconciliation still derives calendar dates from UTC instead of fixed CDT');
}
const utcRollover = new Date('2026-08-16T00:30:00.000Z');
if (formatCdtDate(utcRollover) !== '2026-08-15') {
  fail('memory header reconciliation does not keep the calendar date in fixed CDT at UTC rollover');
}
if (formatCdtTimestamp(utcRollover) !== '2026-08-15T19:30:00.000-05:00') {
  fail('memory status timestamps do not carry the fixed CDT offset');
}

let truth;
try {
  truth = readMemoryGroundTruth(root);
} catch (error) {
  fail(error?.message || String(error));
}

const freshness = inspectMemoryFreshness(root, truth, { requireAllDurable: true });
if (!freshness.ok) fail(freshness.issues.join('; '));

const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
function hasBootMemoryReconciliation(source) {
                                                                                
                                                                                    
  const readyMatch = /^[ \t]*app\.whenReady\(\)\.then\(\s*(?:async\s*)?\(\)\s*=>\s*\{/m.exec(source);
  if (!readyMatch) return false;
  const ready = readyMatch.index;
  const bootReconcile = source.indexOf('reconcileWorkspaceMemoryHeadersAtBoot();', ready);
  const bootReplay = source.indexOf('reconcileUnreceiptedPersistedTurnsAtBoot();', ready);
  const createWindowMatch = /\btry\s*\{\s*createWindow\(\);/.exec(source.slice(ready));
  const createWindow = createWindowMatch ? ready + createWindowMatch.index : -1;
  return bootReconcile >= ready
    && bootReplay > bootReconcile
    && createWindow > bootReplay;
}
if (!hasBootMemoryReconciliation(main)) {
  fail('boot no longer reconciles headers + unreceipted persisted turns from app.whenReady');
}
function hasDurableTurnEndOrdering(source) {
  const storeSet = source.indexOf("ipcMain.handle('store:set'");
  const storeGet = source.indexOf("ipcMain.handle('store:getSessions'", storeSet);
  if (storeSet < 0 || storeGet < 0) return false;
  const block = source.slice(storeSet, storeGet);
  const chainedCommit = block.indexOf('const commit = storeSetCommitTail.then(async () => {');
  const windowedWrite = block.indexOf('await sessionStoreClient.writeWindowed(');
  const wholeWrite = block.indexOf('await sessionStoreClient.write(');
  const persistedRead = block.indexOf('await sessionStoreClient.read(candidate.id)');
  const persistedReconcile = block.indexOf('reconcilePersistedTurnMemory({ ...candidate, messages });');
  const advanceTail = block.indexOf('storeSetCommitTail = commit.then(', persistedReconcile);
  const returnCommit = block.indexOf('return commit;', advanceTail);
  return chainedCommit >= 0 &&
    windowedWrite > chainedCommit &&
    wholeWrite > chainedCommit &&
    persistedRead > windowedWrite &&
    persistedRead > wholeWrite &&
    persistedReconcile > persistedRead &&
    advanceTail > persistedReconcile &&
    returnCommit > advanceTail;
}
if (!hasDurableTurnEndOrdering(main)) {
  fail('turn-end memory reconcile must follow awaited storeSetCommitTail/sessionStoreClient persistence');
}

function mutationMustFail(label, mutate) {
  const changed = mutate(main);
  if (changed === main) fail(`memory freshness mutation anchor stale: ${label}`);
  if (hasDurableTurnEndOrdering(changed)) fail(`memory freshness mutation escaped guard: ${label}`);
}
mutationMustFail('store commit detached from tail', (source) => source.replace(
  'const commit = storeSetCommitTail.then(async () => {',
  'const commit = Promise.resolve().then(async () => {',
));
mutationMustFail('session JSONL write no longer awaited', (source) => source.replace(
  'else if (!await sessionStoreClient.write(id, msgs))',
  'else if (!sessionStoreClient.write(id, msgs))',
));
mutationMustFail('IPC returns before queued commit', (source) => source.replace(
  '  return commit;\n});\n// S4: peer windows',
  '  return true;\n});\n// S4: peer windows',
));
if (!main.includes("persisted-turn-receipts.json") || main.includes('scheduleAutoMemoryHook(')) {
  fail('crash receipt is missing or the skippable timer-based turn-end hook returned');
}

console.log(
  `check:memory-freshness OK — all durable memory surfaces = v${truth.version} @ ${truth.sha}`,
);
