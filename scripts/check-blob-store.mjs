                                                                 
  
                                                                                
                                                                             
                                                                                 
                                                             
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function read(p) {
  return fs.readFileSync(p, 'utf8');
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

                                                              
const blob = read('electron/blobStore.ts');
assert(/export class BlobStore/.test(blob), 'blobStore.ts must export class BlobStore');
for (const m of ['putBase64', 'putBuffer', 'getBase64', 'has', 'gc']) {
  assert(new RegExp(`\\b${m}\\b`).test(blob), `BlobStore must have ${m}`);
}
assert(/createHash\('sha256'\)/.test(blob), 'BlobStore must key blobs by sha256 (content-addressed)');
assert(/existsSync\([^)]*\)/.test(blob), 'BlobStore.putBuffer must be write-once (skip if the sha already exists)');

                                                                                
                                                                                     
                                                                         
const cold = read('electron/coldStore.ts');
assert(/export function resolveColdStoreRoot/.test(cold), 'coldStore.ts must export resolveColdStoreRoot');
assert(/isFallback/.test(cold), 'resolveColdStoreRoot must report isFallback');
assert(/writeFileSync\([^)]*probe/i.test(cold), 'resolveColdStoreRoot must probe real writability');
                                                                                               
assert(!/['"][A-Za-z]:[\\/]/.test(cold), 'coldStore.ts must NOT hardcode a drive letter (portable by default)');

                                                                                
                                                                                  
const main = read('electron/main.ts');
assert(/resolveColdStoreRoot\(/.test(main) && /new BlobStore\(/.test(main), 'main.ts must init the blob store on the resolved cold root');
const legacyBlobIpcAbsent = (mainSource) => ['blob:put', 'blob:get', 'blob:gc']
  .every((ipc) => !new RegExp(`ipcMain\\.handle\\('${ipc}'`).test(mainSource));
assert(legacyBlobIpcAbsent(main), 'proven-dead direct blob IPC handlers must stay removed');
assert(!legacyBlobIpcAbsent(`${main}\nipcMain.handle('blob:put', () => null);`),
  'dead-bridge mutation tooth must detect a resurrected blob IPC handler');
assert(/function stripBlobsForPersist/.test(main), 'main.ts must define stripBlobsForPersist (persist choke-point)');
assert(/function rehydrateBlobsForRead/.test(main), 'main.ts must define rehydrateBlobsForRead (read choke-point)');
                                                                                      
                          
assert(/store:get'[^]*?rehydrateBlobsForRead\(windowSessionsForRenderer\(\s*applyLivePermissionAuthoritiesToStore\(await readWholeStoreCompatAsync\(\)\)/.test(main), 'store:get must apply live authority before windowing and re-hydrate blobs for the renderer');
                                                                                       
                                                                                       
                                                                              
assert(/const stripped = stripBlobsForPersist\(d\)/.test(main) && /splitStore\(stripped\)/.test(main) && /writeJson\(storeFile, index, true\)/.test(main), 'store:set must strip blobs then split into a metadata-only index');
assert(/function collectUsedBlobIds/.test(main), 'main.ts must have collectUsedBlobIds so blob:gc never deletes a live blob');

                                                                          
                                                                                
const preload = read('electron/preload.ts');
const legacyBlobBridgeAbsent = (preloadSource) => !/\b(?:blobPut|blobGet|blobGc)\s*:/.test(preloadSource);
assert(legacyBlobBridgeAbsent(preload), 'proven-dead attachment blob bridges must stay removed');
assert(!legacyBlobBridgeAbsent(`${preload}\nblobPut: () => null,`),
  'dead-bridge mutation tooth must detect a resurrected preload method');
const types = read('src/types.ts');
assert(/blobId\?:\s*string/.test(types), 'Attachment must carry an optional blobId (content-addressed pointer)');

                                                                            
const sync = read('electron/sync.ts');
assert(/ROOT_DIRS\s*=\s*\[[^\]]*'blobs'/.test(sync), "sync ROOT_DIRS must include 'blobs'");

                                                                             
                                                                         
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-blob-durability-'));
const compilePair = (outdir) => {
  fs.mkdirSync(outdir, { recursive: true });
  execFileSync('npx', [
    'esbuild',
    path.join(repoRoot, 'electron/blobStore.ts'),
    path.join(repoRoot, 'electron/coldStore.ts'),
    '--bundle',
    '--splitting',
    '--format=esm',
    '--platform=node',
    '--out-extension:.js=.mjs',
    `--outdir=${outdir}`,
  ], { stdio: 'pipe', shell: process.platform === 'win32' });
};

try {
  const bundle1 = path.join(temp, 'bundle1');
  const bundle2 = path.join(temp, 'bundle2');
  compilePair(bundle1);
  compilePair(bundle2);
  const firstBlob = await import(pathToFileURL(path.join(bundle1, 'blobStore.mjs')).href);
  const firstCold = await import(pathToFileURL(path.join(bundle1, 'coldStore.mjs')).href);

  const directRoot = path.join(temp, 'direct');
  const direct = new firstBlob.BlobStore(directRoot);
  const payload = Buffer.from('verified blob payload');
  const sha = direct.putBuffer(payload);
  const blobPath = path.join(directRoot, 'blobs', sha + '.bin');
  assert(fs.existsSync(blobPath), 'putBuffer must persist the returned sha');
  assert(Buffer.compare(fs.readFileSync(blobPath), payload) === 0, 'putBuffer must persist the exact bytes');
  assert(direct.putBuffer(payload) === sha, 'existing correct content must dedupe to the same sha');
  assert(fs.readdirSync(path.dirname(blobPath)).filter((name) => name.endsWith('.bin')).length === 1, 'dedupe must not create a second blob');

  const corruptPayload = Buffer.from('content whose named file is corrupt');
  const corruptSha = crypto.createHash('sha256').update(corruptPayload).digest('hex');
  const corruptPath = path.join(directRoot, 'blobs', corruptSha + '.bin');
  fs.writeFileSync(corruptPath, 'wrong bytes');
  let corruptRejected = false;
  try { direct.putBuffer(corruptPayload); } catch { corruptRejected = true; }
  assert(corruptRejected, 'putBuffer must reject an existing file whose bytes do not match its sha');
  assert(Buffer.compare(fs.readFileSync(corruptPath), Buffer.from('wrong bytes')) === 0, 'corrupt dedupe rejection must not overwrite the existing file');

  const renamePayload = Buffer.from('rename must fail closed');
  const renameSha = crypto.createHash('sha256').update(renamePayload).digest('hex');
  const renamePath = path.join(directRoot, 'blobs', renameSha + '.bin');
  const realRename = fs.renameSync;
  fs.renameSync = (from, to) => {
    if (path.resolve(to) === path.resolve(renamePath)) throw new Error('simulated blob rename failure');
    return realRename(from, to);
  };
  let renameRejected = false;
  try { direct.putBuffer(renamePayload); } catch (error) { renameRejected = /simulated blob rename failure/.test(String(error)); }
  finally { fs.renameSync = realRename; }
  assert(renameRejected, 'putBuffer must propagate a rename failure');
  assert(!fs.existsSync(renamePath), 'rename failure must not return success for a missing blob');
  assert(!fs.readdirSync(path.dirname(renamePath)).some((name) => name.endsWith('.tmp')), 'rename failure must clean its blob temp');

  const writePayload = Buffer.from('write must fail closed');
  const writeSha = crypto.createHash('sha256').update(writePayload).digest('hex');
  const writePath = path.join(directRoot, 'blobs', writeSha + '.bin');
  const realWrite = fs.writeSync;
  fs.writeSync = () => { throw new Error('simulated blob write failure'); };
  let writeRejected = false;
  try { direct.putBuffer(writePayload); } catch (error) { writeRejected = /simulated blob write failure/.test(String(error)); }
  finally { fs.writeSync = realWrite; }
  assert(writeRejected && !fs.existsSync(writePath), 'putBuffer must propagate a write failure without acknowledging a missing blob');

  const verifyPayload = Buffer.from('hash verification must fail closed');
  const verifySha = crypto.createHash('sha256').update(verifyPayload).digest('hex');
  const verifyPath = path.join(directRoot, 'blobs', verifySha + '.bin');
  const realRead = fs.readSync;
  fs.readSync = () => { throw new Error('simulated blob verification failure'); };
  let verifyRejected = false;
  try { direct.putBuffer(verifyPayload); } catch (error) { verifyRejected = /could not verify persisted content/.test(String(error)); }
  finally { fs.readSync = realRead; }
  assert(verifyRejected, 'putBuffer must propagate persisted-hash verification failure');
  assert(fs.existsSync(verifyPath) && direct.has(verifySha), 'verification fault may leave correct bytes, but must not acknowledge them until a later verified read');

  const userData = path.join(temp, 'userData');
  const configured = path.join(temp, 'configured');
  fs.mkdirSync(path.join(configured, 'blobs'), { recursive: true });
  const configuredBytes = Buffer.from('blob from configured root');
  const configuredSha = crypto.createHash('sha256').update(configuredBytes).digest('hex');
  fs.writeFileSync(path.join(configured, 'blobs', configuredSha + '.bin'), configuredBytes);

  const realWriteFile = fs.writeFileSync;
  fs.writeFileSync = (file, ...args) => {
    if (String(file).includes('.apex-write-probe-')) throw new Error('simulated configured-root outage');
    return realWriteFile(file, ...args);
  };
  let fallback;
  try { fallback = firstCold.resolveColdStoreRoot(userData, configured); }
  finally { fs.writeFileSync = realWriteFile; }
  assert(fallback.isFallback && path.resolve(fallback.root) === path.resolve(userData), 'configured-root probe failure must select userData fallback');
  const fallbackStore = new firstBlob.BlobStore(fallback.root);
  assert(Buffer.compare(fallbackStore.getBuffer(configuredSha), configuredBytes) === 0, 'fallback BlobStore must retain a read alias to configured-root blobs');
  const fallbackBytes = Buffer.from('blob written during configured-root outage');
  const fallbackSha = fallbackStore.putBuffer(fallbackBytes);
  assert(fs.existsSync(path.join(userData, 'blobs', fallbackSha + '.bin')), 'outage writes must persist in the selected fallback root');
  const sticky = firstCold.resolveColdStoreRoot(userData, configured);
  assert(sticky.isFallback && path.resolve(sticky.root) === path.resolve(userData), 'resolved write root must stay sticky for the process lifetime');

                                                                               
                                                                              
                                           
  const secondBlob = await import(pathToFileURL(path.join(bundle2, 'blobStore.mjs')).href);
  const secondCold = await import(pathToFileURL(path.join(bundle2, 'coldStore.mjs')).href);
  const recovered = secondCold.resolveColdStoreRoot(userData, configured);
  assert(!recovered.isFallback && path.resolve(recovered.root) === path.resolve(configured), 'fresh process must return to the recovered configured root');
  const recoveredStore = new secondBlob.BlobStore(recovered.root);
  assert(Buffer.compare(recoveredStore.getBuffer(fallbackSha), fallbackBytes) === 0, 'configured-root BlobStore must retain a read alias to outage fallback blobs');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

console.log('blob-store (S3) checks passed');
