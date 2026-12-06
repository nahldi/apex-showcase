                                                                                           
                                                                                          
                                                                                              
                                                                                             
                                                                                               
                                                                                                
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const store = rd('electron/sessionStore.ts');
const backup = rd('electron/storeBackup.ts');
const main = rd('electron/main.ts');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                          
need(/\bprivate\s+appendJournal\s*\(\s*id\s*:\s*string\s*,\s*messages\s*:\s*any\[\]\s*\)\s*:\s*void\s*\{/.test(store),
  'sessionStore.appendJournal(id, messages) must exist');
need(/\bprivate\s+replayJournal\s*\(\s*id\s*:\s*string\s*,\s*out\s*:\s*any\[\]\s*\)\s*:\s*any\[\]\s*\{/.test(store),
  'sessionStore.replayJournal(id, out) must exist');
need(/\bprivate\s+truncateJournalOnCommit\s*\(\s*id\s*:\s*string\s*\)\s*:\s*void\s*\{/.test(store),
  'sessionStore.truncateJournalOnCommit(id) must exist');

                                                                         
need(/const\s+fd\s*=\s*fs\.openSync\(this\.walFile\(id\),\s*'a'\)/.test(store) && /fs\.fsyncSync\(fd\)/.test(store),
  'appendJournal must fs.openSync(walFile,"a") + fs.fsyncSync the WAL (durable append)');

                                                                                       
                                                            
need(/this\.appendJournal\(id,\s*arr\)/.test(store), 'write() must call appendJournal(id, arr) before the atomic rewrite');
need(/fs\.renameSync\(tmp,\s*f\)/.test(store), 'write() must still perform the atomic tmp->file rename');
need(/this\.committedCounts\.set\(id,\s*arr\.length\)/.test(store) && /this\.truncateJournalOnCommit\(id\)/.test(store),
  'write() must advance committedCounts and truncateJournalOnCommit(id) only after a successful rename');
                                                                    
{
  const iAppend = store.indexOf('this.appendJournal(id, arr)');
  const iRename = store.indexOf('fs.renameSync(tmp, f)');
  const iTrunc = store.indexOf('this.truncateJournalOnCommit(id)');
  need(iAppend > -1 && iRename > -1 && iTrunc > -1 && iAppend < iRename && iRename < iTrunc,
    'write() ordering must be appendJournal -> rename -> truncateJournalOnCommit');
}

                                                                          
need(/return\s+this\.replayJournal\(id,\s*out\)/.test(store), 'read() must return this.replayJournal(id, out) so a short main file recovers its WAL tail');

                                                                                        
                                                                                    
need(/await sessionStoreClient\.byteSize\(id\)/.test(main), 'the awaited empty-write byteSize guard (sessionStoreClient.byteSize(id) at store:set) must remain');
need(/msgs\.length === 0 && onDiskBytes > 0/.test(main), 'store:set must still refuse an empty payload over a populated JSONL (never zero history)');

                                                                                          
need(/export function isDegradedWrite\(prevCount: number, nextCount: number, prevBytes: number, nextBytes: number\): boolean/.test(backup),
  'storeBackup.isDegradedWrite(prevCount, nextCount, prevBytes, nextBytes) must exist');
need(/nextBytes < prevBytes \* 0\.4/.test(backup), 'isDegradedWrite must treat a >60% byte collapse (next < 40% of prev) as degraded');
need(/isSuspiciousShrink\(prevCount, nextCount,/.test(backup), 'isDegradedWrite must still honor the count-based isSuspiciousShrink');

                                                                                          
                                                                                           
need(/export function sessionIdsInRecentBackups\(backupDir: string, generations = 3\): Set<string>/.test(backup),
  'storeBackup.sessionIdsInRecentBackups(backupDir, generations=3) must exist (feeds the prune allowlist)');
need(/const baks = listStoreBackups\(backupDir\)/.test(backup), 'sessionIdsInRecentBackups must read the last store-index backups via listStoreBackups');
need(/\.slice\(-Math\.max\(1,\s*Math\.floor\(generations\)\)\)/.test(backup), 'sessionIdsInRecentBackups must scan the last `generations` backups');

if (fails.length) {
  console.error('check-session-truncation-guard: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-session-truncation-guard: OK');
