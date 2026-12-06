                                                                               
                                                                           

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const mod = rd('electron/storeBackup.ts');
const main = rd('electron/main.ts');
const client = rd('electron/sessionStoreClient.ts');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                     
need(/export function backupStoreIndex\(storeFile: string, backupDir: string, reason: string/.test(mod), 'storeBackup must export backupStoreIndex(storeFile, backupDir, reason)');
need(/export function recoverStoreIfCorrupt\(storeFile: string, backupDir: string\)/.test(mod), 'storeBackup must export recoverStoreIfCorrupt');
need(/export function isSuspiciousShrink\(/.test(mod), 'storeBackup must export isSuspiciousShrink');
                                                                           
need(/filter\(\(f\) => !f\.includes\('\.rescue\.'\)\)/.test(mod), 'backupStoreIndex must exclude rescue backups from rotation (keep them forever)');
                                                                                
                                                                            
need(/JSON\.parse\(fs\.readFileSync\(storeFile, 'utf8'\)\); return null;/.test(mod), 'recoverStoreIfCorrupt must no-op (return null) on a VALID store — never auto-revert a real reduction');

                         
need(/import \{[^}]*\bbackupStoreIndex\b[^}]*\brecoverStoreIfCorrupt\b[^}]*\bisSuspiciousShrink\b[^}]*\} from '\.\/storeBackup\.js'/.test(main), 'main must import the store-backup safety net');
need(/const storeBackupDir = path\.join\(userDataDir, 'store-backups'\);/.test(main), 'main must define the store-backups dir');
                                                                              
                                                                          
const recoverIdx = main.indexOf('recoverStoreIfCorrupt(storeFile, storeBackupDir)');
const s5Idx = main.indexOf('[s5] migrated');
need(recoverIdx > 0, 'main must call recoverStoreIfCorrupt at boot');
need(recoverIdx > 0 && s5Idx > 0 && recoverIdx < s5Idx, 'boot recovery must run BEFORE the S5 migration reads/rewrites the store');
                                                                       
                                                                          
need(/backupStoreIndex\(storeFile, storeBackupDir, 'set'\);/.test(main), 'store:set must snapshot the prior index on a session-set change');
need(/if \(isSuspiciousShrink\(prevCount, nextCount, deletedCount\)\) \{[\s\S]{0,200}backupStoreIndex\(storeFile, storeBackupDir, 'rescue'\);/.test(main), 'store:set must keep a permanent rescue backup on a suspicious mass-vanish');
need(/let lastStoreSessionsSig: string \| null = null;/.test(main), 'store:set must use a null initial signature so a first-write sessions=[] payload cannot bypass shrink detection');
need(/class SuspiciousStoreShrinkError extends SessionPersistenceError/.test(main), 'the suspicious-shrink refusal must be a typed SessionPersistenceError');
need(/super\('SUSPICIOUS_STORE_SHRINK', message\);/.test(main), 'the suspicious-shrink refusal must carry the dedicated SUSPICIOUS_STORE_SHRINK code');
need(client.includes("| 'SUSPICIOUS_STORE_SHRINK'"), 'SessionPersistenceErrorCode must include SUSPICIOUS_STORE_SHRINK');
need(/const unexplained = vanishedIds\.filter\(\(id\) => !explicitRemoved\.has\(id\)\);/.test(main), 'mass-delete admission must require an explicit removedIds request for every vanished session');
need(/if \(unexplained\.length\) \{[\s\S]{0,500}throw new SuspiciousStoreShrinkError\(prevCount, nextCount, unexplained\);/.test(main), 'an unexplained suspicious shrink must throw before persistence continues');
need(/if \(error instanceof SessionPersistenceError\) throw error;/.test(main), 'the episode-diff catch must rethrow typed persistence refusals');
const shrinkGateIdx = main.indexOf('if (isSuspiciousShrink(prevCount, nextCount, deletedCount))');
const sigAdvanceIdx = main.indexOf('lastStoreSessionsSig = sig', shrinkGateIdx);
const indexWriteIdx = main.indexOf('writeJson(storeFile, index, true)', shrinkGateIdx);
need(shrinkGateIdx > 0 && sigAdvanceIdx > shrinkGateIdx, 'the session signature must advance only after the shrink gate admits the write');
need(shrinkGateIdx > 0 && indexWriteIdx > shrinkGateIdx, 'the shrink gate must run before the durable store index write');

if (fails.length) {
  console.error('check-store-backup: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-store-backup: OK');
