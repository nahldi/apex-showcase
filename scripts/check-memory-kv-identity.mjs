import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const main = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };
const handler = main.match(/ipcMain\.handle\('memoryCenter:kvDelete'[\s\S]*?\n\}\);/)?.[0] || '';

need(/function resolveMemoryKvDeleteAddress\(/.test(main), 'exact KV delete address helper missing');
need(/const address = resolveMemoryKvDeleteAddress\(/.test(handler), 'KV delete IPC must resolve one explicit address');
need(/delete m\.scopes\[scope\]\[address\.storeKey\]/.test(handler), 'KV delete IPC must delete only the resolved exact store key');
need(/kvDeletionBlocked\(scope, key, address\.force\)/.test(handler), 'KV delete IPC must consult the pin guard for the exact resolved address');
need(!/if \(hadNs\)[\s\S]*?if \(hadLegacy\)/.test(handler), 'KV delete IPC must never delete namespaced and legacy entries together');

try {
  const source = main.match(/type MemoryKvDeleteAddress[\s\S]*?function resolveMemoryKvDeleteAddress\([\s\S]*?\n\}/)?.[0] || '';
  need(Boolean(source), 'could not extract exact KV delete address helper');
  if (source) {
    const js = ts.transpileModule(`${source}\n;globalThis.__resolve=resolveMemoryKvDeleteAddress;`, {
      compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = { globalThis: {} }; context.globalThis = context;
    vm.createContext(context); new vm.Script(js).runInContext(context);
    const resolve = context.__resolve;
    const namespaced = 'workspace::same-key';
    need(resolve('project', 'same-key', namespaced, undefined).storeKey === namespaced,
      'safe default must address only the current-workspace namespaced entry');
    need(resolve('project', 'same-key', namespaced, { legacyGlobal: true }).storeKey === 'same-key',
      'legacy-global deletion must require and honor an explicit address flag');
    need(resolve('project', 'same-key', namespaced, { force: true }).force === true
      && resolve('project', 'same-key', namespaced, { force: true }).legacyGlobal === false,
      'force must not implicitly widen deletion to the legacy-global entry');
    need(resolve('user', 'same-key', 'same-key', { legacyGlobal: true }).storeKey === 'same-key',
      'user scope must keep its one unnamespaced identity');
  }
} catch (error) {
  failures.push(`executable KV identity fixture threw: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length) {
  console.error('check-memory-kv-identity: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-memory-kv-identity: OK');
