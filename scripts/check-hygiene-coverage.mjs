                                                                            
                                                                                 

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const blob = readFileSync(path.join(root, 'electron/blobStore.ts'), 'utf8');
const vantage = readFileSync(path.join(root, 'electron/vantage.ts'), 'utf8');
const remote = readFileSync(path.join(root, 'electron/remoteControl.ts'), 'utf8');
const ownedState = readFileSync(path.join(root, 'electron/apexOwnedStateHygiene.ts'), 'utf8');
const fails = [];
const need = (cond, m) => { if (!cond) fails.push(m); };

                                                                                       
need(/gc\(refs: \{ used: Set<string>; complete: boolean \}, graceMs = 0\)/.test(blob), 'blobStore.gc must take a fail-closed {used, complete} refs object plus the mtime grace param');
need(/refs\.complete !== true[\s\S]{0,160}?aborted: true/.test(blob), 'blobStore.gc must abort (delete nothing) when the reference scan is not provably complete');
need(/const refs = collectUsedBlobIds\(\);[\s\S]{0,400}?blobStore\.gc\(refs, 60 \* 60 \* 1000\)/.test(main), 'janitor must call blobStore.gc(refs, 1h grace) only from a collectUsedBlobIds refs object');
need(/blob GC skipped: blob reference scan incomplete/.test(main), 'janitor must skip blob GC when the reference scan is incomplete (fail-closed)');
const noLegacyBlobGcIpc = (source) => !/ipcMain\.handle\('blob:gc'/.test(source);
need(noLegacyBlobGcIpc(main), 'proven-dead manual blob:gc IPC must stay removed; the janitor owns collection');
need(!noLegacyBlobGcIpc(`${main}\nipcMain.handle('blob:gc', () => null);`),
  'dead-bridge mutation tooth must detect a resurrected manual blob:gc handler');

                                                                                             
                                                                                                
                                                                                 
need(/codexAppServerOwnership\.bindRoot\(permit, spawnedPid\)/.test(main), 'codex app-server must bind its pid to the exact-identity ownership lease');
need(/const ownershipBarrier = this\.beginExactTeardown\(exitedChild/.test(main), 'codex exit must release its ownership lease via exact teardown (restart-safe)');
need(/setVantageChildHooks\(/.test(main) && /export function setVantageChildHooks/.test(vantage), 'vantage uvicorn must register via injected child hooks');
need(/export function setRemoteChildHooks/.test(remote) && /setRemoteChildHooks\(/.test(main), 'remote-control must register via injected child hooks');
need(/registerChildPid\(pid, 'bg'\);\s*\n\s*\n\s*\/\/ Track an EARLY exit/.test(main) || /Record so a crash-orphaned embedded guest/.test(main), 'embedded guest must register its pid');
need(/Record so a crash-orphaned dev server[\s\S]{0,80}registerChildPid\(child\.pid, 'bg'\)/.test(main), 'launchedApps (apps:spawn) must register its pid');
need(/registerPid:\s*\(pid\) => registerChildPid\(pid, 'shell'\)/.test(main), 'ConPTY terminal shell must register its pid (via injected registerPid hook)');

                                                                     
need(/pageSnapshots\.set\(key, cur\.length > 2_000_000/.test(main), 'pageSnapshots must cap the stored value length');
need(/while \(pageSnapshots\.size > 8\)/.test(main), 'pageSnapshots must LRU-cap its size');

                                                               
need(/MAX_CRASH_DUMPS = 5/.test(ownedState) && /kept >= MAX_CRASH_DUMPS/.test(ownedState), 'janitor must keep only the newest 5 crash minidumps');
need(/\\\.heapsnapshot\$/.test(ownedState) && /now - stat\.mtimeMs <= 6 \* HOUR_MS/.test(ownedState), 'janitor must reap stale heapsnapshots');

                                                                                   
                                                                                    
                                              
need(!/function sweepOrphanedLabContainersOnBoot/.test(main), 'the unsafe global docker boot sweep must NOT be in Wave H (owned by S13 with per-instance labels)');

                                                                     
need(/anyDeleted[\s\S]{0,200}setImmediate\(\(\) => \{ try \{ reapOrphanedSessionResources\(\)/.test(main), 'a deleted session must trigger an immediate reap via setImmediate');

                                                                                                  
need(/idle auto-kill: launched app/.test(main), 'reaper must idle-kill leaked launchedApps dev servers');
need(/tore down embedded guest[\s\S]{0,40}for gone session|teardownEmbed\(id, true\); killed\+\+/.test(main), 'reaper must tear down embeds of gone sessions');
need(/::agent:\(\.\+\)\$/.test(main), 'reaper must sweep worker-scoped lastTodos for terminal jobs');
need(/stopped idle webhook_listen server/.test(main), 'reaper must stop an idle webhook_listen server');

                                                                                     
need(/grok-mcp', 'artifacts'/.test(main), 'janitor must age/size-cap the grok-mcp artifacts dir');
need(/episodes-archive\.jsonl[\s\S]{0,300}50 \* 1024 \* 1024/.test(main), 'janitor must tail-cap episodes-archive.jsonl');
need(/autonomousLogsDir[\s\S]{0,400}liveIds/.test(main), 'janitor must unlink autonomous logs of deleted routines');

if (fails.length) {
  console.error('check-hygiene-coverage: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-hygiene-coverage: OK');
