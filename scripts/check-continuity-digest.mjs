                                                                             
                                                                       
                                                                                 
                                                                                 
                                                                     
                                                                             
                                                          
                                                                               
                                                                
                                                                        
                                                      
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const fail = (m) => { throw new Error(m); };
const read = (p) => fs.readFileSync(p, 'utf-8').replace(/\r\n/g, '\n');
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };
const no = (src, re, m) => { if ((re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };

                                                               
if (!fs.existsSync('electron/continuityDigest.ts')) fail('electron/continuityDigest.ts missing');
const mod = read('electron/continuityDigest.ts');
need(mod, /export interface ContinuityDigest \{/, 'ContinuityDigest type not exported');
for (const field of ['sessionId', 'title', 'updatedAt', 'goal', 'status', 'filesTouched', 'decisions', 'lastActions', 'messageCount', 'todos', 'workers', 'provider', 'model', 'effort']) {
  need(mod, new RegExp(`\\b${field}\\??:`), `ContinuityDigest missing field ${field}`);
}
need(mod, /export type ContinuityDigestUpdate/, 'ContinuityDigestUpdate type not exported');
need(mod, /export class ContinuityDigestStore/, 'ContinuityDigestStore not exported');
need(mod, /update\(sessionId: string, partial: ContinuityDigestUpdate\)/, 'store.update(sessionId, partial) missing');
need(mod, /flushNow\(sessionId: string\)/, 'store.flushNow(sessionId) missing');
need(mod, /flushAll\(\)/, 'store.flushAll() missing');
need(mod, /startHeartbeat\(\)/, 'store.startHeartbeat() missing');
need(mod, /stopHeartbeat\(\)/, 'store.stopHeartbeat() missing');
need(mod, /export function readDigest\(\s*userDataDir: string,\s*sessionId: string,?\s*\)/, 'readDigest(userDataDir, sessionId) reader missing');
need(mod, /export function readLastSession\(userDataDir: string\)/, 'readLastSession(userDataDir) reader missing');

                                                                                   
                          
no(mod, /from ['"]electron['"]/, 'continuityDigest.ts must not import electron');
no(mod, /app\.getPath/, 'continuityDigest.ts must take userDataDir as a parameter, not app.getPath');
no(mod, /from ['"]\.\/main/, 'continuityDigest.ts must not import from main.ts');

                                                                                 
need(mod, /\.tmp`/, 'atomic write must stage into a same-dir .tmp file');
need(mod, /fsyncSync\(/, 'atomic write must fsync before rename');
need(mod, /writeAllSync\(fd,\s*JSON\.stringify\(digest, null, 2\) \+ '\\n',\s*0\)/, 'atomic write must loop until the entire digest payload is written');
no(mod, /fs\.writeSync\(fd,\s*JSON\.stringify\(digest/, 'atomic digest persistence must not rely on one possibly short writeSync call');
need(mod, /renameSync\(tmp, target\)/, 'atomic write must rename tmp over the target');
need(mod, /unlinkSync\(tmp\)/, 'failed atomic write must clean up the tmp file');
                                                                       
no(mod, /writeFileSync?\([^)]*digestPath/, 'must not bare-writeFile over the digest target');
no(mod, /fs\.writeFileSync/, 'must not use writeFileSync at all (atomic fd path only)');
need(mod, /mkdirSync\(dir, \{ recursive: true \}\)/, 'must create the continuity dir if missing');

                                                                   
need(mod, /path\.join\(userDataDir, 'continuity'\)/, "digest dir must be 'continuity' under the userData param");
need(mod, /\.digest\.json/, 'digest files must be *.digest.json');

                                                                              
                                                         
need(mod, /debounceMs \?\? 5_?000/, 'debounce default must be ~5000ms');
need(mod, /if \(entry\.timer\) return;/, 'debounce must coalesce onto an existing pending timer');
need(mod, /setTimeout\(/, 'debounce needs a trailing setTimeout');
need(mod, /this\.debounceMs\);?/, 'debounced write must be scheduled at debounceMs');

                                                                                  
need(mod, /heartbeatMs \?\? 30_?000/, 'heartbeat default must be ~30000ms');
need(mod, /setInterval\(/, 'heartbeat needs a setInterval');
need(mod, /unref\?\.\(\)/, 'timers must be unref()d');

                                                                               
if (!fs.existsSync('src/components/RecoveryBanner.tsx')) fail('src/components/RecoveryBanner.tsx missing');
const banner = read('src/components/RecoveryBanner.tsx');
need(banner, /import type \{ ContinuityDigest \}/, 'RecoveryBanner must import the ContinuityDigest type');
need(banner, /useLastSessionDigest/, 'useLastSessionDigest hook stub missing');
need(banner, /continuity:last-session/, 'hook must target the continuity:last-session IPC bridge');
need(banner, /onDismiss/, 'RecoveryBanner needs a dismiss affordance');
no(banner, /#[0-9a-fA-F]{3,8}\b/, 'RecoveryBanner must use design tokens, not raw hex');

                                                                      
const pkg = read('package.json');
need(pkg, /"check:continuity-digest": "node scripts\/check-continuity-digest\.mjs"/, 'check:continuity-digest not registered in package.json');

                                                                                     
                                                                  
const main = read('electron/main.ts');
need(main, /import \{[^}]*ContinuityDigestStore[^}]*readLastSession[^}]*\} from '\.\/continuityDigest\.js'/, 'main.ts must import ContinuityDigestStore + readLastSession');
need(main, /new ContinuityDigestStore\(\s*userDataDir(?:\s*,|\s*\))/, 'main.ts must instantiate ContinuityDigestStore with userDataDir');
                                                              
need(main, /continuityDigestStore\.update\(payload\.sessionId, buildContinuityUpdate\(payload\.sessionId/, 'trigger (a): turn-complete continuityDigestStore.update(payload.sessionId,...) missing');
                              
need(main, /continuityDigestStore\.startHeartbeat\(\)/, 'trigger (b): continuityDigestStore.startHeartbeat() missing');
                                                            
need(main, /continuityDigestStore\.update\(old\.id, buildContinuityUpdate\(old\.id,[^;]*'ended'\)\)/, "trigger (c): final 'ended' digest update missing");
need(main, /continuityDigestStore\.flushNow\(old\.id\)/, 'trigger (c): synchronous flushNow(old.id) missing');
                                                                              
                                    
function endedFlushPrecedesAwaitedRemoval(source) {
  const storeSetIdx = source.indexOf("ipcMain.handle('store:set'");
  const storeGetIdx = source.indexOf("ipcMain.handle('store:getSessions'", storeSetIdx);
  if (storeSetIdx < 0 || storeGetIdx < 0) return false;
  const block = source.slice(storeSetIdx, storeGetIdx);
  const endedUpdateIdx = block.indexOf("continuityDigestStore.update(old.id, buildContinuityUpdate(old.id, (old as any).messages || [], 'ended'))");
  const endedFlushIdx = block.indexOf('continuityDigestStore.flushNow(old.id);', endedUpdateIdx);
  const unlinkIdx = block.indexOf('await sessionStoreClient.remove(id);', endedFlushIdx);
  return endedUpdateIdx >= 0 && endedFlushIdx > endedUpdateIdx && unlinkIdx > endedFlushIdx;
}
if (!endedFlushPrecedesAwaitedRemoval(main)) {
  fail("final 'ended' digest flush must run BEFORE awaited sessionStoreClient.remove(id)");
}

function orderingMutationMustFail(label, mutate) {
  const changed = mutate(main);
  if (changed === main) fail(`continuity ordering mutation anchor stale: ${label}`);
  if (endedFlushPrecedesAwaitedRemoval(changed)) fail(`continuity ordering mutation escaped guard: ${label}`);
}
orderingMutationMustFail('ended digest flush removed', (source) => source.replace(
  'continuityDigestStore.flushNow(old.id);',
  'void old.id;',
));
orderingMutationMustFail('session removal no longer awaited', (source) => source.replace(
  'await sessionStoreClient.remove(id);',
  'sessionStoreClient.remove(id);',
));

const unlinkIdx = main.indexOf('await sessionStoreClient.remove(id);');
                                                                                           
const pruneKeep = mod.match(/prune\(keep = (\d+)\)/);
if (!pruneKeep || Number(pruneKeep[1]) < 200) fail('module prune() default must retain >=200 digests');
const bootPruneIdx = main.indexOf('continuityDigestStore.prune()');
if (bootPruneIdx < 0) fail('main.ts must call continuityDigestStore.prune() at boot');
                                                                                  
if (bootPruneIdx < unlinkIdx) fail('continuityDigestStore.prune() must not run in the store:set/unlink path');

                                                                                 
                                                                                 
                                             
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-continuity-write-all-'));
try {
  const out = path.join(temp, 'continuityDigest.mjs');
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  execFileSync('npx', [
    'esbuild',
    path.join(repoRoot, 'electron/continuityDigest.ts'),
    '--bundle',
    '--format=esm',
    '--platform=node',
    `--outfile=${out}`,
  ], { stdio: 'pipe', shell: process.platform === 'win32' });
  const runtime = await import(pathToFileURL(out).href);
  const userData = path.join(temp, 'userData');
  const errors = [];
  const store = new runtime.ContinuityDigestStore(userData, {
    debounceMs: 60_000,
    now: () => 123456,
    onError: (error) => errors.push(error),
  });
  const realWrite = fs.writeSync;
  fs.writeSync = (fd, data, offset, length, position) => realWrite(fd, data, offset, Math.min(length, 3), position);
  try {
    store.update('short-write', {
      title: 'short writes still persist the complete digest',
      goal: 'exercise write-all persistence',
      status: 'active',
      filesTouched: ['electron/continuityDigest.ts'],
      decisions: ['loop until complete'],
      lastActions: ['flush'],
      messageCount: 42,
      todos: [{ content: 'keep the task structured', status: 'in_progress' }],
      workers: [{ id: 'worker-1', jobId: 'job-1', title: 'continuity lane', status: 'running', provider: 'openai', model: 'gpt-5.6-sol', effort: 'xhigh', startedAt: 100, lastActivityAt: 120 }],
      provider: 'openai',
      model: 'gpt-5.6-sol',
      effort: 'xhigh',
    });
    store.flushNow('short-write');
  } finally {
    fs.writeSync = realWrite;
  }
  const persisted = runtime.readDigest(userData, 'short-write');
  if (!(
    persisted?.title === 'short writes still persist the complete digest'
    && persisted?.messageCount === 42
    && persisted?.provider === 'openai'
    && persisted?.model === 'gpt-5.6-sol'
    && persisted?.effort === 'xhigh'
    && persisted?.todos?.[0]?.content === 'keep the task structured'
    && persisted?.workers?.[0]?.jobId === 'job-1'
  )) {
    fail('short write or readback regression dropped structured provider-switch continuity');
  }
  if (errors.length !== 0) fail('short writes must not be reported as a digest persistence failure');

  const digestPath = path.join(userData, 'continuity', 'short-write.digest.json');
  const before = fs.readFileSync(digestPath);
  fs.writeSync = () => 0;
  try {
    store.update('short-write', { title: 'must not replace prior digest' });
    store.flushNow('short-write');
  } finally {
    fs.writeSync = realWrite;
  }
  if (errors.length !== 1) fail('zero-progress write must reach the digest error sink');
  if (Buffer.compare(fs.readFileSync(digestPath), before) !== 0) fail('failed digest write replaced the prior digest');
  if (fs.readdirSync(path.dirname(digestPath)).some((name) => name.endsWith('.tmp'))) fail('failed digest write leaked its temp file');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

console.log('continuity digest: atomic + debounced + heartbeat + readers + tokenized banner + 3 main.ts triggers OK');
