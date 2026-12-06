import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import assert from 'assert';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

const ROOT = process.cwd();
const WORKER_SRC = path.join(ROOT, 'electron', 'sessionPersistenceWorker.ts');
const TMP_OUT = path.join(ROOT, '.tmp', 'sessionPersistenceWorker.bundle.mjs');

console.log('=== check-off-main-session-persistence ===');

const MAIN_SRC = path.join(ROOT, 'electron', 'main.ts');
const CLIENT_SRC = path.join(ROOT, 'electron', 'sessionStoreClient.ts');
const mainSource = fs.readFileSync(MAIN_SRC, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const clientSource = fs.readFileSync(CLIENT_SRC, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));
const workerSource = fs.readFileSync(WORKER_SRC, 'utf8').replace(new RegExp(String.fromCharCode(13) + String.fromCharCode(10), 'g'), String.fromCharCode(10));

function assertMainIntegration(source) {
  assert(source.includes("import { SessionMessageStoreClient, SessionPersistenceError } from './sessionStoreClient.js';"), 'main imports typed async persistence client');
  assert(source.includes('const sessionStoreClient = new SessionMessageStoreClient(userDataDir);'), 'client uses the exact migrated userData/session root');
  const migrationIndex = source.indexOf('migrateStoreToSessionJsonl();');
  const clientIndex = source.indexOf('const sessionStoreClient = new SessionMessageStoreClient(userDataDir);');
  assert(migrationIndex >= 0, 'one-time session JSONL migration must exist');
  assert(clientIndex >= 0, 'session persistence client initialization must exist');
  assert(migrationIndex < clientIndex, 'client initializes only after the one-time migration');

  const hotStart = source.indexOf("ipcMain.handle('store:set'");
  const hotEnd = source.indexOf('// S4: peer windows fetch ONLY', hotStart);
  assert(hotStart >= 0 && hotEnd > hotStart, 'store:set hot path is source-bound');
  const hot = source.slice(hotStart, hotEnd);
  assert(hot.includes('storeSetCommitTail.then(async () =>'), 'store:set commits are serialized across awaits');
  for (const operation of ['byteSize', 'messageCount', 'read', 'write', 'writeWindowed', 'remove']) {
    assert(new RegExp(`await\\s+sessionStoreClient\\.${operation}\\s*\\(`).test(hot), `store:set awaits worker ${operation}`);
  }
  assert(!/\bsessionStore\s*\./.test(hot), 'store:set contains no synchronous SessionMessageStore call');
  assert(!hot.includes('readWholeStoreCompat()'), 'store:set cannot indirectly hydrate JSONL synchronously');
  assert(!hot.includes('readSessionMessages('), 'store:set post-persist reads stay off-main');
  assert(hot.includes('msgs.length === 0 && onDiskBytes > 0 && !ws'), 'empty-write truncation guard preserved');
  assert(hot.indexOf('appendRecallShard(') >= 0 && hot.indexOf('appendRecallShard(') < hot.indexOf('await sessionStoreClient.writeWindowed('), 'recall archive precedes destructive write');
  assert(hot.includes('if (primaryError instanceof SessionPersistenceError) throw primaryError;'), 'typed worker failures cannot fake inline success');
  assert(hot.includes('if (attemptedWindowedPersistence || privacyOffPersistence)'), 'windowed/privacy failures reject unsafe fallback');
  assert(hot.includes('delete (filtered as any).sessions;'), 'privacy-off disk stripping preserved');

  const lastDurableMutation = Math.max(
    hot.lastIndexOf('await sessionStoreClient.write('),
    hot.lastIndexOf('await sessionStoreClient.writeWindowed('),
    hot.lastIndexOf('await sessionStoreClient.remove('),
  );
  const snapshotPublish = hot.indexOf('lastStoreSnapshot = stripped;');
  const revisionPublish = hot.indexOf('storeRev++;');
  const broadcast = hot.indexOf("wc.send('store:sessions-changed'");
  assert(lastDurableMutation >= 0 && lastDurableMutation < snapshotPublish, 'snapshot waits for durable transcript mutation');
  assert(snapshotPublish < revisionPublish && revisionPublish < broadcast, 'revision and broadcast follow durable commit');

  const asyncReadStart = source.indexOf('async function readWholeStoreCompatAsync');
  const asyncReadEnd = source.indexOf('// Read ONE session', asyncReadStart);
  assert(asyncReadStart >= 0 && asyncReadEnd > asyncReadStart, 'async whole-store reader exists');
  const asyncRead = source.slice(asyncReadStart, asyncReadEnd);
  assert(asyncRead.includes('await sessionStoreClient.read(session.id)'), 'async whole-store reader fences JSONL reads');
  assert(!/\bsessionStore\s*\./.test(asyncRead), 'async whole-store reader has no sync JSONL access');

  const getStart = source.indexOf("ipcMain.handle('store:get'");
  const getEnd = source.indexOf("ipcMain.handle('store:set'", getStart);
  assert(getStart >= 0 && getEnd > getStart, 'store:get handler is source-bound');
  const get = source.slice(getStart, getEnd);
  assert(/ipcMain\.handle\('store:get', async \(\) => rehydrateBlobsForRead\(windowSessionsForRenderer\(\s*applyLivePermissionAuthoritiesToStore\(await readWholeStoreCompatAsync\(\)\),\s*MESSAGE_WINDOW_CAP,\s*\)\)\);/.test(get), 'store:get awaits the async whole-store boundary, applies live authority, then performs bounded blob hydration');
  assert(!get.includes('readWholeStoreCompat()'), 'store:get cannot parse whole-session JSONL on Electron main');

  const getSessionsStart = source.indexOf("ipcMain.handle('store:getSessions'");
  const getSessionsEnd = source.indexOf("ipcMain.handle('store:hydrateOlder'", getSessionsStart);
  assert(getSessionsStart >= 0 && getSessionsEnd > getSessionsStart, 'store:getSessions handler is source-bound');
  const getSessions = source.slice(getSessionsStart, getSessionsEnd);
  assert(getSessions.includes("ipcMain.handle('store:getSessions', async (_e, ids: unknown) => {"), 'store:getSessions handler is async');
  assert(getSessions.includes(': await readWholeStoreCompatAsync(); // cold (first fetch after boot): hydrate messages from JSONL'), 'store:getSessions cold fallback awaits the async whole-store boundary');
  assert(!getSessions.includes('readWholeStoreCompat()'), 'store:getSessions cannot parse whole-session JSONL on Electron main');

  const hydrateStart = source.indexOf("ipcMain.handle('store:hydrateOlder'");
  const hydrateEnd = source.indexOf("ipcMain.handle('window:minimize'", hydrateStart);
  const hydrate = source.slice(hydrateStart, hydrateEnd);
  assert(hydrate.includes("ipcMain.handle('store:hydrateOlder', async"), 'hydrateOlder is async');
  assert(hydrate.includes('await sessionStoreClient.readRange('), 'hydrateOlder reads through worker');
  assert(hydrate.includes("ipcMain.handle('store:getFullMessages', async"), 'getFullMessages is async');
  assert(hydrate.includes('await sessionStoreClient.read(id)'), 'getFullMessages reads through worker');
  assert(!/\bsessionStore\s*\./.test(hydrate), 'live hydration has no sync JSONL reads');

  assert(source.includes('await Promise.race([\n      storeSetCommitTail,'), 'quit waits boundedly for accepted store:set commits');
  assert(source.includes('await sessionStoreClient.close(5_000, 1_000);'), 'quit performs bounded client drain and worker close');
  assert(source.includes('closeSessionPersistenceForQuit()'), 'before-quit joins the persistence barrier');
}

function expectMutationKilled(label, mutate) {
  const mutant = mutate(mainSource);
  assert.notStrictEqual(mutant, mainSource, `${label} mutation applied`);
  let rejected = false;
  try { assertMainIntegration(mutant); } catch { rejected = true; }
  assert(rejected, `${label} mutation must fail integration guard`);
}

assertMainIntegration(mainSource);
expectMutationKilled('sync byteSize regression', (source) =>
  source.replace('await sessionStoreClient.byteSize(id)', 'sessionStore.byteSize(id)'));
expectMutationKilled('sync full-write regression', (source) =>
  source.replace('await sessionStoreClient.write(id, msgs)', 'sessionStore.write(id, msgs)'));
expectMutationKilled('unawaited remove regression', (source) =>
  source.replace('await sessionStoreClient.remove(id)', 'sessionStoreClient.remove(id)'));
expectMutationKilled('unserialized handler regression', (source) =>
  source.replace('storeSetCommitTail.then(async () =>', 'storeSetCommitTail.then(() =>'));
expectMutationKilled('sync store:get whole-read regression', (source) =>
  source.replace('applyLivePermissionAuthoritiesToStore(await readWholeStoreCompatAsync()),', 'applyLivePermissionAuthoritiesToStore(readWholeStoreCompat()),'));
expectMutationKilled('sync store:getSessions cold-read regression', (source) =>
  source.replace(': await readWholeStoreCompatAsync(); // cold (first fetch after boot): hydrate messages from JSONL', ': readWholeStoreCompat(); // cold (first fetch after boot): hydrate messages from JSONL'));
expectMutationKilled('typed worker failure fallback regression', (source) =>
  source.replaceAll('if (primaryError instanceof SessionPersistenceError) throw primaryError;', ''));
expectMutationKilled('early revision regression', (source) => {
  const without = source.replace('  storeRev++;', '');
  return without.replace('  lastStoreSnapshot = stripped;', '  storeRev++;\n  lastStoreSnapshot = stripped;');
});
expectMutationKilled('missing migration regression', (source) =>
  source.replace('migrateStoreToSessionJsonl();', 'void 0;'));

assert(clientSource.includes('export const SESSION_PERSISTENCE_MAX_QUEUE = 32;'), 'client queue cap is exactly 32');
assert(clientSource.includes("this.sessionsDir = path.join(this.userDataDir, 'sessions');"), 'client public sessionsDir matches canonical SessionMessageStore root');
assert(clientSource.includes('return this.queue.length + (this.inFlight ? 1 : 0);'), 'queue cap is global across queued and in-flight work');
assert(clientSource.includes('immutablePayload = cloneInput(payload);'), 'client clones caller input before enqueue');
assert(clientSource.includes("operation === 'write' && tail?.operation === 'write' && tail.sessionId === sessionId"), 'only adjacent same-session full writes coalesce');
assert(clientSource.includes('if (this.outstandingCount() >= this.maxQueue)'), 'client rejects over-cap work');
assert(clientSource.includes('if (this.closing || this.inFlight || !this.queue.length) return;'), 'single in-flight pump preserves FIFO/read fences');
assert(clientSource.includes("new SessionPersistenceError('WORKER_CRASHED'"), 'worker crashes surface typed errors');
assert(clientSource.includes("new SessionPersistenceError('DRAIN_TIMEOUT'"), 'drain timeout is typed and bounded');
assert(workerSource.includes('store.has(payload?.id) || store.byteSize(payload?.id) > 0'), 'worker verifies removal before acknowledging durability');

                                            
fs.mkdirSync(path.dirname(TMP_OUT), { recursive: true });
execSync(`npx esbuild "${WORKER_SRC}" --bundle --platform=node --format=esm --outfile="${TMP_OUT}"`, { stdio: 'inherit' });
assert(fs.existsSync(TMP_OUT), 'bundle failed');

                                                                                                                                                                                                  
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-persist-test-'));
const clientMod = await import(pathToFileURL(path.join(ROOT, 'electron', 'sessionStoreClient.ts')).href);
const { SessionMessageStoreClient, SessionPersistenceError } = clientMod;

const client = new SessionMessageStoreClient(tmpRoot, { allowTestOperations: true, workerPath: TMP_OUT });
assert.strictEqual(client.sessionsDir, path.join(tmpRoot, 'sessions'), 'public sessionsDir parity');

async function run() {
  const sidA = 'sess-A';
  const sidB = 'sess-B';

                                                                                     
  await client.write(sidA, [{ role: 'user', content: 'a1' }, { role: 'assistant', content: 'b1' }]);
  await client.write(sidB, [{ role: 'user', content: 'x1' }]);
  const readA = await client.read(sidA);
  assert(Array.isArray(readA) && readA.length === 2, 'read A');
  const tailA = await client.readTail(sidA, 1);
  assert(tailA.messages.length === 1 && tailA.total === 2, 'tail A');
  const rangeA = await client.readRange(sidA, 0, 1);
  assert(rangeA.length === 1, 'range A');
  await client.writeWindowed(sidA, 1, [{ role: 'assistant', content: 'b2' }]);
  const afterWin = await client.read(sidA);
  assert(afterWin.length === 2 && afterWin[1].content === 'b2', 'windowed A');

  assert((await client.messageCount(sidA)) === 2, 'count A');
  assert((await client.byteSize(sidA)) > 0, 'size A');
  const ids = await client.listIds();
  assert(ids.includes(sidA) && ids.includes(sidB), 'listIds');

  const pruned = await client.prune(new Set([sidA]));
  assert(pruned === 1, 'prune removed B');
  assert(await client.has(sidB) === false, 'B gone after prune');

  await client.remove(sidA);
  assert(await client.has(sidA) === false, 'remove A');

                                                                  
  await client.write(sidA, [{ role: 'user', content: 'fence' }]);
  const fenceRead = await client.read(sidA);
  assert(fenceRead.length === 1 && fenceRead[0].content === 'fence', 'read-after-write fence');

                                                                                  
  const input = [{ role: 'user', content: 'imm' }];
  const cloneFence = client.testDelay(50);
  const immutableWrite = client.write(sidB, input);
  input.push({ role: 'assistant', content: 'mut' });
  await cloneFence;
  await immutableWrite;
  const immRead = await client.read(sidB);
  assert(immRead.length === 1, 'queued input was cloned immutably');

                                                                                
  const coalesceFence = client.testDelay(50);
  const firstWrite = client.write(sidA, [{ role: 'user', content: 'coalesce-1' }]);
  const secondWrite = client.write(sidA, [{ role: 'user', content: 'coalesce-2' }]);
  await coalesceFence;
  await Promise.all([firstWrite, secondWrite]);
  const coalesced = await client.read(sidA);
  assert(coalesced.length === 1 && coalesced[0].content === 'coalesce-2', 'adjacent full-write coalescing');

                                                                                 
  const pending = [];
  for (let i = 0; i < 32; i++) pending.push(client.testDelay(50));
  let queueFullHit = false;
  try { await client.testDelay(50); } catch (e) { if (e instanceof SessionPersistenceError && e.code === 'QUEUE_FULL') queueFullHit = true; }
  assert(queueFullHit, 'queue bound 32 enforced');
  await Promise.all(pending);
  await client.drain(10000);

                                                                                          
  let crashTyped = false;
  try { await client.testCrash(); } catch (error) {
    crashTyped = error instanceof SessionPersistenceError && error.code === 'WORKER_CRASHED';
  }
  assert(crashTyped, 'worker crash surfaces WORKER_CRASHED');
  await client.write(sidA, [{ role: 'user', content: 'postcrash' }]);
  const post = await client.read(sidA);
  assert(post.length === 1, 'lazy restart after crash');

                                                                                      
  const slowDrainWork = client.testDelay(100);
  let drainTyped = false;
  try { await client.drain(10); } catch (error) {
    drainTyped = error instanceof SessionPersistenceError && error.code === 'DRAIN_TIMEOUT';
  }
  assert(drainTyped, 'bounded drain surfaces DRAIN_TIMEOUT');
  await slowDrainWork;
  await client.drain(2000);
  await client.close(1000, 500);

  console.log('OK: bundled worker test passed');
}

function cleanupArtifacts() {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
  fs.rmSync(TMP_OUT, { force: true });
  try { fs.rmdirSync(path.dirname(TMP_OUT)); } catch {}
}

run().then(() => {
  cleanupArtifacts();
  process.exit(0);
}).catch(e => {
  console.error('TEST FAILED', e);
  cleanupArtifacts();
  process.exit(1);
});
