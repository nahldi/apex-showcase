import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import ts from 'typescript';

const fail = (message) => { throw new Error(`check-codex-home-migration-v2: ${message}`); };
const check = (condition, message) => { if (!condition) fail(message); };
const source = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');

check(!/fs\.cpSync\(defaultCodexHome,\s*apexCodexHome/.test(source),
  'module boot must never recursively copy the external Codex home');
check(/createWindow\(\);[\s\S]{0,500}scheduleApexCodexCustomizationImport\(\)/.test(source),
  'customization import must be scheduled only after createWindow returns');
check(!/path\.join\(defaultCodexHome,\s*['"]auth\.json['"]\)/.test(source),
  'default-home auth.json must never be addressed by main');

const begin = '// CODEX_HOME_MIGRATION_V2_TESTABLE_START';
const end = '// CODEX_HOME_MIGRATION_V2_TESTABLE_END';
const startAt = source.indexOf(begin);
const endAt = source.indexOf(end);
check(startAt >= 0 && endAt > startAt, 'testable migration-v2 helper block is missing');

const block = source.slice(startAt + begin.length, endAt);
const js = ts.transpileModule(`${block}\n;globalThis.__migrationV2 = {\n  prepareCodexHomeEssentials, runCodexHomeCustomizationSlice,\n  CODEX_HOME_EAGER_FILE_LIMIT, CODEX_HOME_EAGER_TOTAL_LIMIT,\n  CODEX_HOME_CUSTOM_FILE_LIMIT, CODEX_HOME_SLICE_ENTRY_LIMIT,\n  CODEX_HOME_SLICE_BYTE_LIMIT, CODEX_HOME_SLICE_TIME_LIMIT_MS\n};`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
}).outputText;

const counters = { cp: 0, readdir: 0, readBytes: 0, fsync: 0, rename: 0, authTouches: 0 };
let forbiddenSourceAuth = '';
const markAuthTouch = (value) => {
  if (forbiddenSourceAuth && typeof value === 'string' && path.resolve(value) === path.resolve(forbiddenSourceAuth)) {
    counters.authTouches++;
  }
};
const probedFs = new Proxy(fs, {
  get(target, prop, receiver) {
    if (prop === 'cpSync') return (...args) => { markAuthTouch(args[0]); counters.cp++; return target.cpSync(...args); };
    if (prop === 'readdirSync') return (...args) => { counters.readdir++; return target.readdirSync(...args); };
    if (prop === 'readFileSync') return (...args) => {
      markAuthTouch(args[0]);
      const value = target.readFileSync(...args);
      counters.readBytes += Buffer.isBuffer(value) ? value.length : Buffer.byteLength(value);
      return value;
    };
    if (['existsSync', 'lstatSync', 'statSync', 'openSync', 'copyFileSync', 'createReadStream'].includes(String(prop))) {
      return (...args) => {
        markAuthTouch(args[0]);
        return target[prop](...args);
      };
    }
    if (prop === 'fsyncSync') return (...args) => { counters.fsync++; return target.fsyncSync(...args); };
    if (prop === 'renameSync') return (...args) => { counters.rename++; return target.renameSync(...args); };
    return Reflect.get(target, prop, receiver);
  },
});

const context = {
  fs: probedFs, path, crypto, process, Buffer, console,
  setTimeout, clearTimeout, setImmediate, clearImmediate,
};
vm.createContext(context);
vm.runInContext(js, context, { filename: 'codex-home-migration-v2.helpers.js' });
const api = context.__migrationV2;
check(api, 'migration-v2 helpers did not load');
check(api.CODEX_HOME_EAGER_FILE_LIMIT === 1024 * 1024, 'eager per-file cap must be 1 MiB');
check(api.CODEX_HOME_EAGER_TOTAL_LIMIT === 4 * 1024 * 1024, 'eager total cap must be 4 MiB');
check(api.CODEX_HOME_CUSTOM_FILE_LIMIT === 64 * 1024 * 1024, 'custom file cap must be 64 MiB');
check(api.CODEX_HOME_SLICE_ENTRY_LIMIT === 128, 'slice entry cap must be 128');
check(api.CODEX_HOME_SLICE_BYTE_LIMIT === 16 * 1024 * 1024, 'slice byte cap must be 16 MiB');
check(api.CODEX_HOME_SLICE_TIME_LIMIT_MS === 50, 'slice wall-time cap must be 50 ms');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-codex-migration-v2-'));
try {
const src = path.join(root, 'source');
const dst = path.join(root, 'destination');
const outside = path.join(root, 'outside');
fs.mkdirSync(src, { recursive: true });
fs.mkdirSync(dst, { recursive: true });
fs.mkdirSync(outside, { recursive: true });

const auth = { tokens: { access_token: 'poison-source-token', account_id: 'poison-source-account' }, marker: 'must-not-import' };
fs.writeFileSync(path.join(src, 'auth.json'), JSON.stringify(auth));
forbiddenSourceAuth = path.join(src, 'auth.json');
fs.writeFileSync(path.join(src, 'config.toml'), 'source-config=true\n');
fs.writeFileSync(path.join(src, 'AGENTS.md'), 'source agents\n');
for (const dir of ['skills', 'rules', 'agents', 'plugins/cache', 'sessions', 'archived_sessions', 'generated_images', 'sandboxes', 'tmp']) {
  fs.mkdirSync(path.join(src, dir), { recursive: true });
}
fs.writeFileSync(path.join(src, 'skills', 'tool.md'), 'source tool\n');
fs.writeFileSync(path.join(src, 'rules', 'rule.md'), 'source rule\n');
fs.mkdirSync(path.join(src, 'agents', 'nested'), { recursive: true });
fs.writeFileSync(path.join(src, 'agents', 'nested', 'agent.md'), 'source agent\n');
fs.writeFileSync(path.join(outside, 'escape.txt'), 'must not import\n');
let madeReparse = false;
try {
  fs.symlinkSync(outside, path.join(src, 'skills', 'outside-link'), process.platform === 'win32' ? 'junction' : 'dir');
  madeReparse = true;
} catch {}
check(madeReparse, 'synthetic reparse fixture could not be created');
fs.writeFileSync(path.join(src, 'skills', 'oversized.bin'), 'x');
fs.truncateSync(path.join(src, 'skills', 'oversized.bin'), 65 * 1024 * 1024);
fs.writeFileSync(path.join(src, 'skills', 'chunked.bin'), 'x');
fs.truncateSync(path.join(src, 'skills', 'chunked.bin'), 20 * 1024 * 1024);
let tooDeep = path.join(src, 'agents');
for (let i = 0; i < 34; i++) {
  tooDeep = path.join(tooDeep, `d${i}`);
  fs.mkdirSync(tooDeep);
}
fs.writeFileSync(path.join(tooDeep, 'too-deep.md'), 'must defer\n');
for (const decoy of ['plugins/cache/cache.bin', 'sessions/thread.jsonl', 'archived_sessions/old.jsonl', 'generated_images/image.bin', 'sandboxes/state.bin', 'tmp/work.bin']) {
  fs.writeFileSync(path.join(src, decoy), 'decoy');
}
fs.writeFileSync(path.join(src, 'plugins', 'cache', 'huge-sparse.bin'), 'x');
fs.truncateSync(path.join(src, 'plugins', 'cache', 'huge-sparse.bin'), 4_760_000_000);

                                                                              
const destinationAuthBytes = JSON.stringify({ tokens: { access_token: 'dest-token', account_id: 'dest-account' }, marker: 'isolated' });
fs.writeFileSync(path.join(dst, 'auth.json'), destinationAuthBytes);
fs.writeFileSync(path.join(dst, 'config.toml'), 'destination-config=true\n');
fs.mkdirSync(path.join(dst, 'skills'), { recursive: true });
fs.writeFileSync(path.join(dst, 'skills', 'tool.md'), 'destination tool\n');

const sourceSnapshot = [
  fs.readFileSync(path.join(src, 'auth.json'), 'utf8'),
  fs.readFileSync(path.join(src, 'config.toml'), 'utf8'),
  fs.statSync(path.join(src, 'plugins', 'cache', 'huge-sparse.bin')).size,
  crypto.createHash('sha256').update(fs.readFileSync(path.join(src, 'skills', 'tool.md'))).digest('hex'),
  crypto.createHash('sha256').update(fs.readFileSync(path.join(src, 'rules', 'rule.md'))).digest('hex'),
  crypto.createHash('sha256').update(fs.readFileSync(path.join(src, 'agents', 'nested', 'agent.md'))).digest('hex'),
];
counters.readBytes = 0;
const essentials = api.prepareCodexHomeEssentials(src, dst);
check(essentials.ready === true, 'valid essentials must validate');
check(counters.cp === 0 && counters.readdir === 0, 'eager path must not recurse or enumerate the source root');
check(counters.readBytes <= api.CODEX_HOME_EAGER_TOTAL_LIMIT, 'eager path exceeded total byte budget');
check(counters.authTouches === 0, 'eager migration touched source auth.json');
check(essentials.skipped.includes('auth.json:isolated'), 'eager migration did not record isolated auth skip');
check(fs.readFileSync(path.join(dst, 'auth.json'), 'utf8') === destinationAuthBytes, 'valid isolated destination auth changed');
check(fs.readFileSync(path.join(dst, 'config.toml'), 'utf8') === 'destination-config=true\n', 'destination config must win');

const largeDestination = path.join(root, 'large-destination');
fs.mkdirSync(largeDestination, { recursive: true });
fs.writeFileSync(path.join(largeDestination, 'auth.json'), JSON.stringify({ tokens: { access_token: 'dest-token', account_id: 'dest-account' } }));
fs.writeFileSync(path.join(largeDestination, 'config.toml'), 'x');
fs.truncateSync(path.join(largeDestination, 'config.toml'), 2 * 1024 * 1024);
check(api.prepareCodexHomeEssentials(src, largeDestination).ready === true, 'existing regular destination config must win without being read or capped');
check(fs.statSync(path.join(largeDestination, 'config.toml')).size === 2 * 1024 * 1024, 'large destination config was overwritten');

                                                                                
                                                                      
const missingAuth = path.join(root, 'missing-auth');
fs.mkdirSync(missingAuth, { recursive: true });
api.prepareCodexHomeEssentials(src, missingAuth);
check(!fs.existsSync(path.join(missingAuth, 'auth.json')), 'missing isolated auth was imported');

const corruptAuth = path.join(root, 'corrupt-auth');
fs.mkdirSync(corruptAuth, { recursive: true });
fs.writeFileSync(path.join(corruptAuth, 'auth.json'), '{broken');
const fsyncBefore = counters.fsync;
const renameBefore = counters.rename;
const corruptResult = api.prepareCodexHomeEssentials(src, corruptAuth);
check(corruptResult.ready === true, 'corrupt isolated auth must not block non-auth migration');
check(fs.readFileSync(path.join(corruptAuth, 'auth.json'), 'utf8') === '{broken', 'corrupt isolated auth was replaced');
check(counters.fsync - fsyncBefore >= 2 && counters.rename - renameBefore >= 2,
  'config/AGENTS atomic writes must fsync and rename same-directory temps');

let ledger = null;
let priorCopiedBytes = 0;
let sawResume = false;
for (let i = 0; i < 40; i++) {
  ledger = api.runCodexHomeCustomizationSlice(src, dst);
  const sliceBytes = ledger.stats.copiedBytes - priorCopiedBytes;
  check(sliceBytes <= api.CODEX_HOME_SLICE_BYTE_LIMIT, `slice ${i} exceeded byte budget`);
  check(ledger.lastSlice.entries <= api.CODEX_HOME_SLICE_ENTRY_LIMIT, `slice ${i} exceeded entry budget`);
  check(ledger.lastSlice.elapsedMs <= api.CODEX_HOME_SLICE_TIME_LIMIT_MS + 25, `slice ${i} exceeded yielding wall-time tolerance`);
  if (ledger.status !== 'complete') sawResume = true;
  priorCopiedBytes = ledger.stats.copiedBytes;
  if (ledger.status === 'complete') break;
}
check(ledger?.status === 'complete', 'bounded customization import did not resume to completion');
check(counters.authTouches === 0, 'customization slices touched source auth.json');
check(sawResume, 'pathological tree must require at least one resumable yield');
check(fs.existsSync(path.join(dst, 'codex-home-migration-v2.json')), 'versioned migration ledger missing');
const diskLedger = JSON.parse(fs.readFileSync(path.join(dst, 'codex-home-migration-v2.json'), 'utf8'));
check(diskLedger.version === 2 && diskLedger.status === 'complete', 'atomic ledger did not persist completion');
check(fs.readFileSync(path.join(dst, 'skills', 'tool.md'), 'utf8') === 'destination tool\n', 'customization destination must win');
check(fs.readFileSync(path.join(dst, 'rules', 'rule.md'), 'utf8') === 'source rule\n', 'allowed rules file was not imported');
check(fs.readFileSync(path.join(dst, 'agents', 'nested', 'agent.md'), 'utf8') === 'source agent\n', 'allowed nested agent file was not imported');
check(!fs.existsSync(path.join(dst, 'plugins')), 'plugins/cache must remain source-owned');
check(!fs.existsSync(path.join(dst, 'sessions')), 'sessions must remain source-owned');
check(!fs.existsSync(path.join(dst, 'archived_sessions')), 'archived sessions must remain source-owned');
check(!fs.existsSync(path.join(dst, 'generated_images')), 'generated images must remain source-owned');
check(!fs.existsSync(path.join(dst, 'sandboxes')), 'sandboxes must remain source-owned');
check(!fs.existsSync(path.join(dst, 'tmp')), 'tmp/process state must remain source-owned');
check(!fs.existsSync(path.join(dst, 'skills', 'oversized.bin')), 'oversized customization file must be deferred');
check(diskLedger.deferred.some((row) => row.path === 'skills/oversized.bin'), 'oversized file deferral must be visible in ledger');
check(diskLedger.deferred.some((row) => row.reason === 'maximum depth 32 exceeded'), 'depth-limit deferral must be visible in ledger');
if (madeReparse) {
  check(!fs.existsSync(path.join(dst, 'skills', 'outside-link')), 'reparse target must not be imported');
  check(diskLedger.deferred.some((row) => row.path === 'skills/outside-link'), 'reparse rejection must be visible in ledger');
}

                                                                           
diskLedger.status = 'pending';
diskLedger.queue = [{ path: 'plugins/cache/huge-sparse.bin', depth: 0 }];
fs.writeFileSync(path.join(dst, 'codex-home-migration-v2.json'), JSON.stringify(diskLedger));
for (let i = 0; i < 20; i++) {
  ledger = api.runCodexHomeCustomizationSlice(src, dst);
  if (ledger.status === 'complete') break;
}
check(ledger?.status === 'complete', 'invalid-ledger recovery did not converge');
check(!fs.existsSync(path.join(dst, 'plugins')), 'tampered ledger escaped the customization allowlist');

check(fs.readFileSync(path.join(src, 'auth.json'), 'utf8') === sourceSnapshot[0], 'source auth changed');
check(fs.readFileSync(path.join(src, 'config.toml'), 'utf8') === sourceSnapshot[1], 'source config changed');
check(fs.statSync(path.join(src, 'plugins', 'cache', 'huge-sparse.bin')).size === sourceSnapshot[2], 'source decoy changed');
check(crypto.createHash('sha256').update(fs.readFileSync(path.join(src, 'skills', 'tool.md'))).digest('hex') === sourceSnapshot[3], 'source skill changed');
check(crypto.createHash('sha256').update(fs.readFileSync(path.join(src, 'rules', 'rule.md'))).digest('hex') === sourceSnapshot[4], 'source rule changed');
check(crypto.createHash('sha256').update(fs.readFileSync(path.join(src, 'agents', 'nested', 'agent.md'))).digest('hex') === sourceSnapshot[5], 'source agent changed');

} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('check-codex-home-migration-v2: OK');
