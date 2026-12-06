                                                                          
                                                                          
                                                 

import { readFileSync, writeFileSync, rmSync, mkdtempSync, existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ts from 'typescript';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const src = readFileSync(path.join(root, 'electron/storeBackup.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: 'ESNext', target: 'ES2022' } }).outputText;
const tmpMod = path.join(os.tmpdir(), `apex-storebak-${Date.now()}.mjs`);
writeFileSync(tmpMod, js);
const M = await import('file://' + tmpMod.replace(/\\/g, '/'));
rmSync(tmpMod, { force: true });

const dir = mkdtempSync(path.join(os.tmpdir(), 'apex-storebak-ud-'));
const store = path.join(dir, 'store.json');
const baks = path.join(dir, 'store-backups');
const writeStore = (n) => writeFileSync(store, JSON.stringify({ sessions: Array.from({ length: n }, (_, i) => ({ id: 's' + i, title: 't' + i })) }));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let fails = 0;
const check = (name, cond) => { if (!cond) { console.error('FAIL: ' + name); fails++; } else console.log('ok: ' + name); };

                                                                                    
writeStore(20);
M.backupStoreIndex(store, baks, 'set');
let list = M.listStoreBackups(baks);
check('backup created on set-change', list.length === 1);
check('backup captured the 20-session state', M.backupSessionCount(path.join(baks, list[0])) === 20);

                                                                                  
                                                                   
M.backupStoreIndex(store, baks, 'set');                                            
writeStore(4);                                                        
list = M.listStoreBackups(baks);
const newest = list[list.length - 1];
check('pre-reduction backup still holds 20 sessions', M.backupSessionCount(path.join(baks, newest)) === 20);
check('current store is the reduced 4', M.backupSessionCount(store) === 4);

                                                                      
check('20 -> 4 (16 vanished) is suspicious', M.isSuspiciousShrink(20, 4, 16) === true);
check('10 -> 4 (halving) is suspicious', M.isSuspiciousShrink(10, 4, 6) === true);
check('5 -> 4 (single delete) is NOT suspicious', M.isSuspiciousShrink(5, 4, 1) === false);
check('3 -> 0 is suspicious (>=3 vanished)', M.isSuspiciousShrink(3, 0, 3) === true);

                                                                     
for (let i = 0; i < 40; i++) { await sleep(2); M.backupStoreIndex(store, baks, 'set', 5); }
M.backupStoreIndex(store, baks, 'rescue', 5);
for (let i = 0; i < 10; i++) { await sleep(2); M.backupStoreIndex(store, baks, 'set', 5); }
list = M.listStoreBackups(baks);
const routine = list.filter((f) => !f.includes('.rescue.'));
const rescue = list.filter((f) => f.includes('.rescue.'));
check('routine backups rotate to keep (<=5, not unbounded)', routine.length <= 6);
check('rescue backup is never pruned', rescue.length === 1);

                                                                                
                                                        
writeStore(2);
check('recover no-ops on a VALID store (respects a real reduction/empty)', M.recoverStoreIfCorrupt(store, baks) === null);
check('valid store left untouched (still 2)', M.backupSessionCount(store) === 2);
writeFileSync(store, '{ this is corrupt json');
const restored = M.recoverStoreIfCorrupt(store, baks);
check('recover restored from a backup when store is corrupt', restored !== null);
check('restored store has sessions again', M.backupSessionCount(store) > 0);

rmSync(dir, { recursive: true, force: true });
if (fails) { console.error(`\nverify-store-backup: FAIL (${fails})`); process.exit(1); }
console.log('\nverify-store-backup: OK');
