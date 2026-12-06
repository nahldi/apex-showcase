                                                              
                                               
                                                                                 
                                                                                 
                                                                                  
                                                                                  
                                                               
                                                                            
                                                                                  
                                                                         
                                                                                
                                                          
import fs from 'node:fs';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const main = rd('electron/main.ts');
const store = rd('electron/sessionStore.ts');
const durablePath = path.join(root, 'electron', 'durableFs.ts');
const durable = fs.existsSync(durablePath) ? fs.readFileSync(durablePath, 'utf8').replace(/\r\n/g, '\n') : '';
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

const atomicWriter = main.match(/function atomicWriteSync\([\s\S]*?\n\}/)?.[0] || '';
need(/writeAllSync\(fd, payload, 0\)/.test(atomicWriter), 'main atomic writer must loop until the full payload is written');
need(/fs\.fsyncSync\(fd\)/.test(atomicWriter) && !/try \{ fs\.fsyncSync/.test(atomicWriter), 'main atomic writer must propagate fsync failure');
for (const name of ['saveTokens', 'saveAccountsStore', 'saveOpenAIAccountsStore']) {
  const fn = main.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))?.[0] || '';
                                                                                 
                                                                                
                                                                               
                                              
  const viaHelper = /writeEncryptedCredentialSync\(/.test(fn);
  need(/atomicWriteSync\(/.test(fn) || viaHelper, `${name} must route credential bytes through the strict atomic writer`);
  if (viaHelper) {
    const helper = main.match(/function writeEncryptedCredentialSync\([\s\S]*?\n\}/)?.[0] || '';
    need(/atomicWriteSync\(\s*file\s*,/.test(helper),
      `${name}: writeEncryptedCredentialSync must itself use the strict atomic writer`);
    need(/isEncryptionAvailable\(\)/.test(helper) && /return false/.test(helper),
      `${name}: writeEncryptedCredentialSync must refuse rather than persist cleartext`);
  }
}
const episodeAppend = main.match(/function appendEpisodeRecord\([\s\S]*?\n\}/)?.[0] || '';
const episodeRemove = main.match(/function removeEpisodeById\([\s\S]*?\n\}/)?.[0] || '';
need(/writeAllSync\(fd,[\s\S]*?, null\)/.test(episodeAppend), 'episode append must honor partial writes at append offsets');
need(/atomicWriteSync\(episodesFile,/.test(episodeRemove), 'episode removal must use the strict atomic writer');

                                     
need(/const onDiskBytes = await sessionStoreClient\.byteSize\(id\);/.test(main), 'store:set must await the on-disk JSONL size before writing');
need(/if \(msgs\.length === 0 && onDiskBytes > 0 && !ws\) \{[\s\S]{0,160}continue;/.test(main),
  'store:set must skip an empty split write when the JSONL already has content (never zero history)');

                                                                              
                                                                                 
                                 
need(/const tmp = `\$\{f\}\.\$\{process\.pid\}[\s\S]{0,220}fs\.renameSync\(tmp, f\)/.test(store),
  'SessionMessageStore.write must be an atomic tmp+rename (crash-safe whole-file replace)');
need(/from '\.\/durableFs\.js'/.test(store), 'SessionMessageStore must share the write-all helper');
need(/function writeAllSync\(/.test(durable), 'shared durable write-all helper must exist');
const storeWrite = store.match(/write\(id: string, messages: any\[\]\): boolean \{[\s\S]*?\n  \}/)?.[0] || '';
const appendJournal = store.match(/private appendJournal\([\s\S]*?\n  \}/)?.[0] || '';
need(/writeAllSync\(fd,/.test(storeWrite), 'session main JSONL write must loop through writeAllSync');
need(/writeAllSync\(fd,/.test(appendJournal), 'session WAL append must loop through writeAllSync');
need(/fs\.fsyncSync\(fd\)/.test(storeWrite) && !/try \{ fs\.fsyncSync/.test(storeWrite), 'session main fsync failure must propagate to false');
need(/write\(id: string, messages: any\[\]\): boolean/.test(store) && /return false;[\s\S]{0,80}\n\s*\}/.test(store),
  'SessionMessageStore.write must report an honest boolean failure');
need(/writeWindowed\(id: string, windowStart: number, tailMessages: any\[\]\): boolean/.test(store),
  'SessionMessageStore.writeWindowed must report an honest boolean result');
need(/if \(!await sessionStoreClient\.writeWindowed\(id, ws, msgs\)\) throw/.test(main),
  'store:set must await and reject a failed windowed message write');
need(/else if \(!await sessionStoreClient\.write\(id, msgs\)\) \{\s*throw/.test(main),
  'store:set must await and reject a failed full message write before claiming success');
need(/if \(attemptedWindowedPersistence \|\| privacyOffPersistence\)/.test(main),
  'store:set must never inline-fallback a partial window or privacy-off transcript');

                                                                                   
                                                                                 
                                                               
try {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-session-write-'));
  try {
    const js = ts.transpileModule(store, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      fileName: 'electron/sessionStore.ts',
    }).outputText;
    const modulePath = path.join(temp, 'sessionStore.mjs');
    fs.writeFileSync(modulePath, js);
    const durableJs = ts.transpileModule(durable, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
      fileName: 'electron/durableFs.ts',
    }).outputText;
    fs.writeFileSync(path.join(temp, 'durableFs.js'), durableJs);
    fs.writeFileSync(path.join(temp, 'package.json'), '{"type":"module"}');
    const { SessionMessageStore } = await import(`${pathToFileURL(modulePath).href}?v=${Date.now()}`);
    const good = new SessionMessageStore(path.join(temp, 'good'));
    const realWrite = fs.writeSync;
    fs.writeSync = (fd, data, offset, length, position) => {
      if (Buffer.isBuffer(data)) return realWrite(fd, data, offset, Math.min(length, 3), position);
      return realWrite(fd, data, offset, length);
    };
    try { need(good.write('ok', [{ id: 'm1', text: 'partial-write-fixture' }]) === true, 'partial-write adapter must still commit the full session'); }
    finally { fs.writeSync = realWrite; }
    const sessionFile = path.join(temp, 'good', 'sessions', 'ok.jsonl');
    need(JSON.parse(fs.readFileSync(sessionFile, 'utf8').trim()).text === 'partial-write-fixture', 'partial writes truncated the main JSONL payload');
    const walPrev = sessionFile + '.wal.prev';
    need(fs.existsSync(walPrev) && JSON.parse(fs.readFileSync(walPrev, 'utf8').trim()).m.text === 'partial-write-fixture', 'partial writes truncated the WAL append');
    const oldBytes = fs.readFileSync(sessionFile);
    const realFsync = fs.fsyncSync;
    fs.fsyncSync = () => { throw new Error('simulated fsync failure'); };
    try { need(good.write('ok', [{ id: 'm2', text: 'must-not-replace-old' }]) === false, 'fsync failure must fail the session write'); }
    finally { fs.fsyncSync = realFsync; }
    need(Buffer.compare(fs.readFileSync(sessionFile), oldBytes) === 0, 'fsync failure replaced prior session bytes');
    need(!fs.readdirSync(path.dirname(sessionFile)).some((name) => name.endsWith('.tmp')), 'failed session write leaked its temp');
    need(good.writeWindowed('ok', 99, [{ id: 'tail' }]) === false, 'inconsistent windowed write must fail closed');
    const blocked = path.join(temp, 'blocked-parent');
    fs.writeFileSync(blocked, 'not a directory');
    const bad = new SessionMessageStore(blocked);
    need(bad.write('fail', [{ id: 'm1' }]) === false, 'I/O failure must return false, never false success');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
} catch (error) {
  fails.push(`executable SessionMessageStore failure fixture threw: ${error instanceof Error ? error.message : String(error)}`);
}

                                                                                
                                                                              
                                                                                
                                                          
try {
  const fnNames = ['escapeRegExpLiteral', 'atomicTmpPath', 'sweepAtomicOrphans', 'atomicSyncSleep', 'atomicRenameWithRetry', 'atomicWriteSync'];
  const extractFn = (name) => {
    const oneLine = main.match(new RegExp(`^function ${name}\\(.*$`, 'm'))?.[0] || '';
    if (oneLine.trimEnd().endsWith('}')) return oneLine;
    return main.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n\\}`))?.[0] || '';
  };
  const helperFns = fnNames.map(extractFn);
  const writeAll = durable.match(/export function writeAllSync\([\s\S]*?\n\}/)?.[0]?.replace(/^export\s+/, '') || '';
  need(helperFns.every(Boolean) && Boolean(writeAll), 'could not extract main atomic durability helpers');
  if (helperFns.every(Boolean) && writeAll) {
    const preamble = "let __atomicWriteSeq = 0; const __atomicSweepAt = new Map(); const ATOMIC_TMP_MARK = '__apextmp__';";
    const js = ts.transpileModule(`${preamble}\n${writeAll}\n${helperFns.join('\n')}\n;globalThis.__atomicWriteSync = atomicWriteSync;`, {
      compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = { fs, path, crypto, process, Date, Map, Buffer, RegExp, Atomics, Int32Array, SharedArrayBuffer, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-credential-atomic-'));
    try {
      const target = path.join(temp, 'accounts.bin');
      const oldPayload = Buffer.from('previous-encrypted-credential');
      const newPayload = Buffer.from('complete-replacement-encrypted-credential');
      fs.writeFileSync(target, oldPayload);
      const realWrite = fs.writeSync;
      fs.writeSync = (fd, data, offset, length, position) => realWrite(fd, data, offset, Math.min(length, 3), position);
      try { context.__atomicWriteSync(target, newPayload); }
      finally { fs.writeSync = realWrite; }
      need(Buffer.compare(fs.readFileSync(target), newPayload) === 0, 'short writes truncated an atomic credential payload');

      fs.writeFileSync(target, oldPayload);
      const realFsync = fs.fsyncSync;
      fs.fsyncSync = () => { throw new Error('simulated credential fsync failure'); };
      let rejected = false;
      try { context.__atomicWriteSync(target, newPayload); }
      catch (error) { rejected = /simulated credential fsync failure/.test(String(error)); }
      finally { fs.fsyncSync = realFsync; }
      need(rejected, 'credential fsync failure must reach the caller');
      need(Buffer.compare(fs.readFileSync(target), oldPayload) === 0, 'credential fsync failure replaced the prior credential');
      need(!fs.readdirSync(temp).some((name) => name.includes('__apextmp__')), 'credential fsync failure leaked an atomic temp');
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
} catch (error) {
  fails.push(`executable credential atomic-write fixture threw: ${error instanceof Error ? error.message : String(error)}`);
}

                                        
need(/crash-relaunch\.log/.test(main) && /const CRASH_RELAUNCH_WINDOW_MS = 60_000/.test(main),
  'crash-triggered relaunches must use a PERSISTED 60-second window (crash-relaunch.log)');
need(/function readRecentRelaunches\(\): number\[\]/.test(main) && /function recordRelaunch\(\): void/.test(main), 'recordRelaunch/readRecentRelaunches must persist + read relaunch timestamps across boots');
need(/rendererReloads >= CRASH_RELAUNCH_LIMIT/.test(main), 'the render-gone handler must stop reloading after CRASH_RELAUNCH_LIMIT relaunches (persisted throttle)');

if (fails.length) {
  console.error('check-session-write-guard: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-session-write-guard: OK');
