                                                                    
                                                                    
import fs from 'node:fs';

const read = (p) => fs.readFileSync(p, 'utf8');
const fail = (m) => { console.error('FAIL: ' + m); process.exit(1); };

                                                
const main = read('electron/main.ts');
for (const needle of [
  'function launchSubagentJob',                                    
  'subagentJobs',                                       
  'pendingAgentNotes',                                                    
  'function enqueueAgentNote',                                 
  'function deliverSubagentResult',                               
  'sessionLiveRequest',                                                
  "name === 'check_subagents'",                      
  "name === 'await_subagents'",                       
  'claude:subagent-done',                                        
]) {
  if (!main.includes(needle)) fail(`main.ts missing "${needle}" (non-blocking sub-agents)`);
}
                                                                                 
                                                                       
if (!/const job = preallocateQueuedSubagentJob\(prompt, model, opts, sessionId, maxChars\)[\s\S]{0,220}queueSubagentLaunch\(job, prompt, model, permissionMode, opts, sessionId, maxChars, orchestratorParent\)/.test(main)) {
  fail('spawn_subagent must preallocate a durable handle and queue detached admission');
}
if (!/function admitAndLaunchQueuedSubagent[\s\S]{0,4500}const capacityBeforeGate = queuedWorkerCapacityError\(job, orchestratorParent\)[\s\S]{0,1800}const capacityAfterGate = queuedWorkerCapacityError\(job, orchestratorParent\)[\s\S]{0,500}launchSubagentJob\(prompt, model, permissionMode, opts, parentSessionId, maxChars, job\)/.test(main)) {
  fail('queued admission must reuse the exact durable handle at physical launch');
}
                                                                            
if (!main.includes('check_subagents:') || !main.includes('await_subagents:')) {
  fail('check_subagents/await_subagents missing from the tool risk map');
}

                                  
const portal = read('electron/mobilePortal.ts');
for (const needle of ['class MobilePortal', 'forwardDelta', "'sessions.list.result'", 'reconnect', '/agent?token=']) {
  if (!portal.includes(needle)) fail(`mobilePortal.ts missing "${needle}"`);
}
                                                            
if (!main.includes('mobilePortal?.forwardDelta(payload.sessionId')) {
  fail('main.ts safeEmit must mirror deltas to the portal');
}
                         
for (const needle of ['mobile-portal:get', 'mobile-portal:set-enabled', 'mobile-portal:sign-in', 'function initMobilePortal']) {
  if (!main.includes(needle)) fail(`main.ts missing portal IPC/init "${needle}"`);
}

                                
const preload = read('electron/preload.ts');
if (!preload.includes('mobilePortal:') || !preload.includes('onSubagentDone')) {
  fail('preload.ts missing mobilePortal bridge or onSubagentDone');
}
const titlebar = read('src/components/TitleBar.tsx');
if (!titlebar.includes('<MobilePortalButton')) fail('TitleBar must mount <MobilePortalButton>');

                                     
for (const p of [
  'mobile-portal/ROADMAP.md',
  'mobile-portal/web/index.html',
  'mobile-portal/web/app.js',
  'mobile-portal/relay/src/worker.ts',
  'mobile-portal/relay/src/bridge.ts',
]) {
  if (!fs.existsSync(p)) fail(`missing portal artifact ${p}`);
}

console.log('ok check-subagents-mobile-portal');
