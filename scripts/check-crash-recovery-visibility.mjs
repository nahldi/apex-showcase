                                                                                  
                                                                              
                                                      
import fs from 'node:fs';

const fail = (m) => { throw new Error(m); };
const read = (p) => fs.readFileSync(p, 'utf-8').replace(/\r\n/g, '\n');
const need = (src, re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(m); };
const forbid = (src, re, m) => { if (re instanceof RegExp ? re.test(src) : src.includes(re)) fail(m); };

                                           
if (!fs.existsSync('electron/main.ts')) fail('electron/main.ts missing');
const main = read('electron/main.ts');
need(main, /path\.join\(userDataDir, 'clean-exit\.flag'\)/, "clean-exit.flag path (under userDataDir) missing");
                                                             
need(main, /const priorRunCrashed = !fs\.existsSync\(cleanExitFlagFile\)/, 'boot must derive prior-crash from the flag ABSENCE');
need(main, /fs\.unlinkSync\(cleanExitFlagFile\)/, 'boot must clear (unlink) clean-exit.flag');
need(main, /function wasAbnormalExit\(\): boolean/, 'wasAbnormalExit() helper missing');
                                                                
const bootClearIdx = main.indexOf('fs.unlinkSync(cleanExitFlagFile)');
const quitWriteIdx = main.indexOf('fs.writeFileSync(cleanExitFlagFile');
if (bootClearIdx < 0 || quitWriteIdx < 0 || bootClearIdx > quitWriteIdx) {
  fail('clean-exit.flag must be cleared at boot (before the before-quit write)');
}
                                              
need(main, /app\.on\('before-quit'/, "before-quit handler missing");
need(main, /fs\.writeFileSync\(cleanExitFlagFile, String\(Date\.now\(\)\)\)/, 'before-quit must WRITE clean-exit.flag');
const beforeQuitStart = main.lastIndexOf("app.on('before-quit'");
const beforeQuit = main.slice(beforeQuitStart, main.indexOf("app.on('will-quit'", beforeQuitStart));
const barrierIdx = beforeQuit.indexOf('reapRegisteredChildrenForCleanExit()');
const markerIdx = beforeQuit.indexOf('fs.writeFileSync(cleanExitFlagFile');
if (barrierIdx < 0 || markerIdx < 0 || markerIdx < barrierIdx) {
  fail('clean-exit.flag must be written only after the synchronous child/teardown barrier');
}

                                                                                 
need(main, /ipcMain\.handle\('continuity:last-session'/, "continuity:last-session IPC handler missing");
need(main, /if \(!wasAbnormalExit\(\)\) return null/, 'IPC must return null on a clean (non-abnormal) boot');
need(main, /return readLastSession\(userDataDir\)/, 'IPC must return readLastSession(userDataDir) after an abnormal exit');

                                       
if (!fs.existsSync('electron/preload.ts')) fail('electron/preload.ts missing');
const preload = read('electron/preload.ts');
need(preload, /continuity:\s*\{/, 'preload must expose a continuity bridge group');
need(preload, /ipcRenderer\.invoke\('continuity:last-session'\)/, 'preload must invoke continuity:last-session');

                                                                            
                                                                             
if (!fs.existsSync('src/components/RecoveryBanner.tsx')) fail('src/components/RecoveryBanner.tsx missing');
const dataLayer = read('src/components/RecoveryBanner.tsx');
need(dataLayer, /export function useLastSessionDigest/, 'useLastSessionDigest must stay exported (data layer)');
need(dataLayer, /continuity:last-session/, 'hook must reference the continuity:last-session IPC');
need(dataLayer, /onDismiss/, 'recovery surface contract must carry a dismiss affordance (onDismiss)');
forbid(dataLayer, /Picked up where the last session left off/, 'the always-on top-strip headline must be GONE (operator: too intrusive)');
forbid(dataLayer, /export function RecoveryBanner/, 'the RecoveryBanner strip component must no longer exist');

                                                                           
                                                          
if (!fs.existsSync('src/components/CrashRecoveryModal.tsx')) fail('src/components/CrashRecoveryModal.tsx missing');
const modal = read('src/components/CrashRecoveryModal.tsx');
need(modal, /useLastSessionDigest/, 'CrashRecoveryModal must consume useLastSessionDigest (digest shown ONLY in the modal)');
need(modal, /useLastExitDiagnosis/, 'CrashRecoveryModal must gate on useLastExitDiagnosis (abnormal exits only)');
need(modal, /export function ConnectedCrashRecoveryModal/, 'CrashRecoveryModal must export the connected wrapper');
need(modal, /What you were doing/, "modal must summarize the in-flight work ('What you were doing')");

                                                           
if (!fs.existsSync('src/App.tsx')) fail('src/App.tsx missing');
const app = read('src/App.tsx');
need(app, /import \{ ConnectedCrashRecoveryModal \} from '\.\/components\/CrashRecoveryModal'/, 'App.tsx must import ConnectedCrashRecoveryModal');
need(app, /<ConnectedCrashRecoveryModal \/>/, 'App.tsx must render the crash-recovery modal');
forbid(app, /<ConnectedRecoveryBanner \/>/, 'App.tsx must NOT render the old always-on recovery strip');
forbid(app, /<ConnectedCrashRecoveryBanner \/>/, 'App.tsx must NOT render the old crash strip (promoted to modal)');
forbid(app, /from '\.\/components\/RecoveryBanner'/, 'App.tsx should not import the strip module anymore (modal owns the hooks)');

                                 
const pkg = read('package.json');
need(pkg, /"check:crash-recovery-visibility": "node scripts\/check-crash-recovery-visibility\.mjs"/, 'check:crash-recovery-visibility not registered in package.json');

console.log('crash-recovery visibility: clean-exit flag lifecycle + last-session IPC + modal-only surface OK');
