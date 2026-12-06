import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(join(root, path), 'utf8').replace(/\r\n/g, '\n');
const snapshot = { main: read('electron/main.ts'), preload: read('electron/preload.ts'), types: read('src/types.ts') };

function inspect({ main, preload, types }) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(/net\s+as\s+electronNet/.test(main) && /electronOffline\s*=\s*app\.isReady\(\)\s*&&\s*!electronNet\.isOnline\(\)/.test(main), 'Electron net.isOnline derivation missing');
  need(/normalizeAccountUsageError\(error\)\s*!==\s*'offline'/.test(main), 'provider failure classifier is not reused');
  need(/OFFLINE_DEBOUNCE_MS/.test(main) && /setTimeout\([\s\S]{0,500}?OFFLINE_DEBOUNCE_MS/.test(main), 'offline state is not debounced');
  need(/webContents\.send\('offline:state'/.test(main) && main.includes("ipcMain.handle('offline:get'"), 'offline broadcast/get IPC missing');
  need(/OFFLINE_CAPABILITY_MATRIX[\s\S]{0,900}?works[\s\S]{0,350}?queues[\s\S]{0,350}?blocked/.test(main), 'static offline capability matrix missing');
  const runStart = main.indexOf('async function runToolInner');
  const approvalAt = main.indexOf('requestPermission(', runStart);
  const runBeforeApproval = main.slice(runStart, approvalAt);
  need(/offlineRefusalForTool/.test(runBeforeApproval) && /code:\s*'offline'/.test(runBeforeApproval), 'typed offline refusal must run before approval');
  need(/offline:\s*\{[\s\S]{0,350}?get:[\s\S]{0,120}?offline:get[\s\S]{0,250}?onOffline:[\s\S]{0,180}?offline:state/.test(preload), 'offline preload contract missing');
  need(/interface OfflineState/.test(types) && /matrix:\s*OfflineCapabilityMatrix/.test(types) && /onOffline/.test(types), 'offline renderer types missing');
  return failures;
}

const failures = inspect(snapshot);
if (failures.length) throw new Error(`check-offline-mode: ${failures.join('; ')}`);
const mutants = [
  ['net-source', 'main', 'electronOffline = app.isReady() && !electronNet.isOnline()', 'electronOffline = false'],
  ['typed-refusal', 'main', "return JSON.stringify({\n      ok: false,\n      code: 'offline'", "return JSON.stringify({\n      ok: false,\n      code: 'timeout'"],
  ['broadcast', 'main', "webContents.send('offline:state'", "webContents.send('offline:removed'"],
];
for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (inspect(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
console.log(`check-offline-mode: PASS (${mutants.length} mutation teeth rejected)`);
