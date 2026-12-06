                                                                              
                                                                           
                                                                              
                                              




import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:resource-lifecycle FAIL: ' + m); process.exit(1); };
                                                                             
                                                                               
                                                                             
                                     
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');

                                                                              
                                                                                     
                                                                                        
if (!/const GLOBAL_WORKER_CAP = Math\.max\(6, Math\.min\(16, Math\.floor\(os\.totalmem\(\) \/ [\d.e]+\)\)\);/.test(main)) fail('GLOBAL_WORKER_CAP must be RAM-scaled: Math.max(6, Math.min(16, Math.floor(os.totalmem()/N)))');
if (!/const physicallyActiveWorkers = new Set<string>\(\)/.test(main) || !/function globalRunningWorkers\(\): number \{\s*return physicallyActiveWorkers\.size;\s*\}/.test(main)) fail('global worker truth must come from the exact physical execution set');
                                                                                   
                                                                                  
                                                                    
if (!/function queuedWorkerCapacityError[\s\S]{0,1200}const globalNow = globalRunningWorkers\(\);[\s\S]{0,260}const earlierGlobalQueued = earlierQueued\.length;[\s\S]{0,180}globalNow \+ earlierGlobalQueued \+ 1 > GLOBAL_WORKER_CAP/.test(main)) fail('queued admission must enforce the global cap in durable FIFO order');
if (!/function admitAndLaunchQueuedSubagent[\s\S]{0,4500}const capacityBeforeGate = queuedWorkerCapacityError\(job, orchestratorParent\);[\s\S]{0,1800}const capacityAfterGate = queuedWorkerCapacityError\(job, orchestratorParent\);[\s\S]{0,500}launchSubagentJob\(/.test(main)) fail('detached admission must recheck FIFO capacity before and after async admission');
const capCount = (main.match(/globalRunningWorkers\(\)/g) || []).length;
if (capCount < 2) fail('globalRunningWorkers must be used by its helper and the queued launch capacity gate');
if (!/physicallyActiveWorkers\.add\(id\)[\s\S]{0,1000}recordRunningWorkerRecovery/.test(main)) fail('physical liveness must begin before launch persistence/provider work');
if (!/\.finally\(\(\) => \{\s*physicallyActiveWorkers\.delete\(id\);[\s\S]{0,160}scheduleQueuedSubagentDrain\(\)/.test(main)) fail('physical liveness must retire only when the provider promise really unwinds');

                                                                              
if (!/interface BgProcess \{[^}]*sessionId\?: string/.test(main)) fail('BgProcess must carry an optional sessionId');
if (!/function startBgProcess\(\s*command: string,\s*name: string,\s*cwd: string,\s*sessionId\?: string,/.test(main)) fail('startBgProcess must accept a sessionId');
if (!/startBgProcess\(command, String\(input\.name \|\| ''\), processCwd\.path, sessionId/.test(main)) fail('the process_start dispatch must pass the session id to startBgProcess');
if (!/function reapOrphanedSessionResources\(\)/.test(main)) fail('main.ts must define reapOrphanedSessionResources()');
const reap = (main.match(/function reapOrphanedSessionResources\(\)[\s\S]*?\n\}\n/) || [''])[0];
                                                                              
                                                                               
                                                                                  
                                                                                 
                                                                      
                                                                               
                                                                                
                                                                             
                                                                     
if (!/if \(\(!Array\.isArray\(list\) \|\| list\.length === 0\) && !lastStoreSnapshotSynced\) \{[\s\S]{0,400}?return;/.test(reap)) fail('the reaper must NO-OP its session-scoped sweeps only on a BOOT-TIME empty/failed read (never nuke live work), but still reap the final deleted session after a sync');
if (!/let lastStoreSnapshotSynced = false;/.test(main)) fail('the reaper must track lastStoreSnapshotSynced to tell a real final-session deletion from a boot-time empty read');
if (!/bgProcesses\.delete\(id\)/.test(reap)) fail('the reaper must delete orphaned bg processes');
if (!/persistentShells\.delete\(sid\)/.test(reap)) fail('the reaper must delete orphaned persistent shells');
                                                                                 
                                                                             
                                                                                   
if (!/requestSubagentStop\(j, 'parent-session-deleted'/.test(reap)) fail('the reaper must stop workers of a gone parent via the TYPED requestSubagentStop path');
if (!/settle: true/.test(reap)) fail('the deleted-parent reap must settle the public job terminal while physical liveness remains authoritative');
if (!/GRACE_MS/.test(reap)) fail('the reaper must apply a grace window so it never races session creation');
                                                                            
                                                                               
                                                                              



if (/MAX_WORKER_RUNTIME_MS/.test(reap)) fail('age-only worker kill is FORBIDDEN: the reaper must not enforce a wall-clock max-worker-runtime (a healthy 47-min worker must keep running)');
if (/MAX_WORKER_RUNTIME_MS/.test(main)) fail('MAX_WORKER_RUNTIME_MS must not exist anywhere in main.ts (no age-only kill path)');
if (!/function requestSubagentStop\(/.test(main)) fail('main.ts must define the typed requestSubagentStop helper (single idempotent stop path)');
if (!/lifecycleRequestStop\(job\.termination, kind, detail\)/.test(main)) fail('requestSubagentStop must delegate first-cause-wins semantics to subagentLifecycle.requestStop');
                                                                                      
                                                                                       
                                                                          
if (!/for \(const \[hkey, slot\] of headlessBrowsers\)/.test(reap)) fail('the reaper must iterate headlessBrowsers to reap gone-session hidden windows');
if (!/hkey === '__global__' \|\| !slot\.sessionId \|\| live\.has\(slot\.sessionId\)/.test(reap)) fail('the headless reaper must skip the global slot + LIVE sessions (only reap GONE sessions)');
if (!/headlessBrowsers\.delete\(hkey\)/.test(reap)) fail('the reaper must delete the orphaned headless slot');
if (!/function startOrphanReaper\(\)/.test(main)) fail('main.ts must define startOrphanReaper()');
if (!/startOrphanReaper\(\);/.test(main)) fail('startOrphanReaper must be called at boot');

                                                                             
                                                                         
                                                                                
                                                                               
                                            
const terminalModulePath = path.join(root, 'electron', 'interactiveTerminal.ts');
if (fs.existsSync(terminalModulePath)) {
  const terminal = read('electron/interactiveTerminal.ts');
  if (!/(?:closeAll|disposeAll)\s*\(/.test(terminal)) fail('interactive terminal registry must expose app-wide cleanup');
  if (!/(?:treeKill|killTree)\s*\(/.test(terminal)) fail('interactive terminal cleanup must reap complete process trees');
  if (!/(?:reconcileOwners|closeOwner|disposeOwner|reapOwner)\s*\(/.test(terminal)) fail('interactive terminal registry must expose owner-scoped cleanup');
                                                                                 
                                                                               
                                                                             
                                                                           
                                                                           
                                                                        
  const quitHandlerAt = main.lastIndexOf("app.on('before-quit'");
  if (quitHandlerAt < 0) fail('main has no before-quit handler');
  const quitHandler = main.slice(quitHandlerAt);
  if (!/(?:interactiveTerminal|terminalRegistry)\.(?:closeAll|disposeAll)\s*\(/.test(quitHandler)) {
    fail('before-quit must reap every interactive terminal');
  }
  if (!/(?:interactiveTerminal|terminalRegistry)\.(?:reconcileOwners|closeOwner|disposeOwner|reapOwner)\s*\(/.test(reap)) fail('orphan reaper must clean terminals owned by deleted sessions');
}

                                                                               
const toast = read('src/components/ToastProvider.tsx');
if (/fixed bottom-4 right-4 z-\[80\]/.test(toast)) fail('ToastProvider notifications must not be pinned to the bottom (they cover the chat composer)');
if (!/fixed top-\d+ right-4 z-\[80\]/.test(toast)) fail('ToastProvider notifications must be anchored near the top');
const widgets = read('src/components/AgentWidgets.tsx');
if (/fixed bottom-4 right-4 z-\[60\]/.test(widgets)) fail('AgentWidgets progress bars must not be pinned to the bottom');
if (!/fixed top-\d+ right-4 z-\[60\]/.test(widgets)) fail('AgentWidgets progress bars must be anchored near the top');

                                                                              
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-resource-lifecycle.mjs'))) fail('this guard contains an em/en dash');

console.log('check:resource-lifecycle OK');
