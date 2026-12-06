                                                                                     
                                                                                
                                 
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const must = (cond, msg) => {
  if (!cond) { failures++; console.error('FAIL: ' + msg); }
};

                                                                                      
const main = read('electron/main.ts');
must(main.includes("ipcMain.handle('app:lastExitDiagnosis'"), "main.ts registers ipcMain.handle('app:lastExitDiagnosis')");
must(main.includes('function diagnoseLastExit()'), 'main.ts has the diagnoseLastExit() classifier');
                                                                      
must(main.includes("'EXIT code='"), "classifier references the 'EXIT code=' orderly-exit anchor");
must(main.includes("'=== boot '"), "classifier references the '=== boot ' boot-marker anchor");
must(main.includes("'render-process-gone'"), "classifier references the 'render-process-gone' crash.log anchor");
must(main.includes("'renderer-unresponsive'"), "classifier references the 'renderer-unresponsive' crash.log anchor");
must(main.includes('HB gap='), "classifier references the heartbeat 'HB gap=' anchor (hang detection)");
must(/wscript\|relaunch\|spawnApplyHelper/.test(main), 'classifier attributes updater-driven quits (wscript|relaunch|spawnApplyHelper)');
must(main.includes("'prior-native-crash'"), "classifier references the 'prior-native-crash' minidump note");
must(main.includes('crashDumps'), 'classifier corroborates native aborts against Crashpad minidumps');
                                                                
for (const kind of ['orderly', 'update', 'native-abort', 'renderer-crash', 'hang', 'unknown']) {
  must(main.includes(`'${kind}'`), `main.ts LastExitKind includes '${kind}'`);
}
must(main.includes('sessionsSafe: true'), 'diagnosis carries sessionsSafe: true');

                     
const preload = read('electron/preload.ts');
must(preload.includes("ipcRenderer.invoke('app:lastExitDiagnosis')"), 'preload.ts exposes app:lastExitDiagnosis');
must(preload.includes('lastExitDiagnosis:'), 'preload.ts app.lastExitDiagnosis bridge exists');

                     
const types = read('src/types.ts');
must(types.includes('lastExitDiagnosis: () => Promise<{'), 'src/types.ts declares app.lastExitDiagnosis');

                                                                            
const dataLayer = read('src/components/RecoveryBanner.tsx');
must(dataLayer.includes('useLastExitDiagnosis'), 'RecoveryBanner.tsx has the useLastExitDiagnosis hook');
must(dataLayer.includes('lastExitDiagnosis'), 'hook calls window.api.app.lastExitDiagnosis');
must(dataLayer.includes("['native-abort', 'renderer-crash', 'hang']"), 'hook surfaces crash-class kinds only (CRASH_KINDS)');
must(dataLayer.includes('sessionStorage'), 'hook dedupes once-per-boot via sessionStorage');
must(dataLayer.includes('export function crashReason'), 'RecoveryBanner.tsx exports the plain-language crashReason helper');
must(dataLayer.includes('The app was force-closed or lost power.'), 'native-abort reads naturally (power-off wording)');
                                                                                      
must(!dataLayer.includes('export function CrashRecoveryBanner'), 'RecoveryBanner.tsx no longer defines the old CrashRecoveryBanner strip');
must(!dataLayer.includes('Apex restarted after an unexpected close'), 'old alarming strip headline is gone');

                                                                                   
const modal = read('src/components/CrashRecoveryModal.tsx');
must(/import\s*\{[^}]*Modal[^}]*\}\s*from\s*'\.\/ui'/.test(modal), 'CrashRecoveryModal routes through the sanctioned Modal primitive (backdrop, focus trap, Escape, X)');
must(/import\s*\{[^}]*Button[^}]*\}\s*from\s*'\.\/ui'/.test(modal), 'CrashRecoveryModal uses the sanctioned Button primitive');
must(modal.includes('useLastExitDiagnosis'), 'modal consumes useLastExitDiagnosis');
must(modal.includes('useLastSessionDigest'), 'modal consumes useLastSessionDigest (digest lives INSIDE the modal now)');
must(modal.includes('Apex recovered your work'), "modal headline is the calm 'Apex recovered your work'");
must(modal.includes('crashReason(diag)'), 'modal renders the exit reason in plain language via crashReason');
must(modal.includes('What you were doing'), "modal has the 'What you were doing' digest section");
must(modal.includes('Your sessions, messages, and memory were all saved.'), 'modal carries the reassurance line');
must(modal.includes('Continue where I left off'), "modal has the primary 'Continue where I left off' action");
must(modal.includes('Dismiss'), "modal has the secondary 'Dismiss' action");
must(modal.includes('What happened?'), "modal keeps the 'What happened?' detail expander");
must(modal.includes('CRASH_KINDS.includes(diag.kind)'), 'modal renders nothing for orderly/update/unknown/null exits');
                                                                               
must(!/#[0-9a-fA-F]{3,8}\b/.test(modal), 'modal uses design tokens, not raw hex');
must(!/box-shadow:|shadow-\[/.test(modal), 'modal uses sanctioned shadow tokens (no raw shadow values)');
must(!modal.includes('fixed inset-0'), 'modal does not hand-roll its own overlay (Modal primitive owns it)');

                                                        
const appTsx = read('src/App.tsx');
must(appTsx.includes('<ConnectedCrashRecoveryModal />'), 'App.tsx mounts ConnectedCrashRecoveryModal');
must(!appTsx.includes('ConnectedCrashRecoveryBanner'), 'App.tsx no longer mounts the old ConnectedCrashRecoveryBanner strip');
must(!appTsx.includes('ConnectedRecoveryBanner'), 'App.tsx no longer mounts the old always-on ConnectedRecoveryBanner strip');

if (failures) {
  console.error(`\ncheck-crash-recovery-banner: ${failures} assertion(s) failed`);
  process.exit(1);
}
console.log('check-crash-recovery-banner: OK (IPC + preload + types + modal + mount all wired)');
