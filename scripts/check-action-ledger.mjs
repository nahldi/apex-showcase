import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => {
  const full = join(root, path);
  return existsSync(full) ? readFileSync(full, 'utf8').replace(/\r\n/g, '\n') : '';
};
const snapshot = { ledger: read('electron/actionLedger.ts'), main: read('electron/main.ts'), preload: read('electron/preload.ts'), types: read('src/types.ts') };

function inspect({ ledger, main, preload, types }) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(ledger.length > 0 && !/from\s+['"]electron['"]/.test(ledger), 'action ledger must exist and remain pure Node');
  need(ledger.includes('action-ledger.jsonl') && /ACTION_LEDGER_MAX_(?:BYTES|LINES)/.test(ledger), 'bounded action JSONL missing');
  need(/\.1/.test(ledger) && /rotateActionLedger/.test(ledger), 'action ledger rotation missing');
  need(/export function redactActionSummary/.test(ledger) && /Bearer|token|password|secret/i.test(ledger), 'secret redaction missing');
  need(/export function appendActionLedger[\s\S]{0,2200}?try\s*\{[\s\S]{0,1800}?catch\s*\{[\s\S]{0,120}?return false/.test(ledger), 'ledger sink is not never-throwing');
  const permissionStart = main.indexOf('async function requestPermission');
  const permissionEnd = main.indexOf('\n}\n', permissionStart) + 3;
  const permission = main.slice(permissionStart, permissionEnd);
  need(permission.includes('finishPermission') && permission.includes('recordActionDecision'), 'shared requestPermission chokepoint is not ledgered');
  need(/function recordActionDecision[\s\S]{0,1800}?appendActionLedger\(\{/.test(main), 'shared decision sink is not wired to durable ledger');
  need(permission.includes("'approve'") && permission.includes("'deny'") && permission.includes("'auto-allow'"), 'approve/deny/auto-allow decisions are not all represented');
  need(/summary:\s*redactActionSummary/.test(main), 'main-process summary redaction missing');
  need(main.includes('computer-use-ledger.jsonl') && main.includes("ipcMain.handle('computerUsePolicy:ledger'"), 'existing computer-use ledger path/IPC not preserved');
  need(main.includes("ipcMain.handle('actionLedger:list'"), 'action ledger IPC missing');
  need(/actionLedger:\s*\{[\s\S]{0,250}?list:[\s\S]{0,130}?actionLedger:list/.test(preload), 'action ledger preload bridge missing');
  need(/interface ActionLedgerFilter[\s\S]{0,400}?tool\?:[\s\S]{0,100}?decision\?:[\s\S]{0,100}?sessionId\?:[\s\S]{0,100}?limit\?:/.test(types), 'action ledger filter types missing');
  return failures;
}

const failures = inspect(snapshot);
if (failures.length) throw new Error(`check-action-ledger: ${failures.join('; ')}`);
const mutants = [
  ['chokepoint', 'main', 'appendActionLedger({', 'void ({'],
  ['redaction', 'ledger', 'export function redactActionSummary', 'function redactActionSummary'],
  ['computer-ledger', 'main', 'computer-use-ledger.jsonl', 'computer-use-ledger.removed'],
];
for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (inspect(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
console.log(`check-action-ledger: PASS (${mutants.length} mutation teeth rejected)`);
