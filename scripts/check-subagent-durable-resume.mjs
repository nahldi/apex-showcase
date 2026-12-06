                                                                                  
                                                                              
                                                             
  
                           
                                                                                  
                                        
                                                                                   
                                                                                  
                                                                                     
                                                                             
                                                                                       
                                                                                       
                                              
                                                                                 
                                  
                                                                                      
import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8');
let failures = 0;
function assert(cond, msg) {
  if (!cond) { console.error(`FAIL: ${msg}`); failures += 1; }
}

                                                                           
assert(/const durableAgentResults\s*=\s*loadDurableAgentResultsSnapshot\(\)/.test(main), 'durableAgentResults must initialize from its validated per-session disk snapshot');
assert(/const drainedAgentResultIds = new Set<string>\(\)/.test(main), 'drainedAgentResultIds dedupe set must exist (a result can never re-trigger)');
assert(/const resumingSessions = new Set<string>\(\)/.test(main), 'resumingSessions one-at-a-time latch must exist');
assert(/function persistDurableAgentResult\(/.test(main), 'persistDurableAgentResult must exist');
assert(/function takeDurableAgentResults\(/.test(main), 'takeDurableAgentResults must exist (marks drained)');
assert(/function hasFreshDurableResults\(/.test(main), 'hasFreshDurableResults must exist');
                         
assert(/arr\.some\(\(r\) => r\.jobId === jobId && r\.resultHash === resultHash\)/.test(main), 'persistDurableAgentResult must dedupe by jobId + resultHash');
assert(/drainedAgentResultIds\.add\(`\$\{r\.jobId\}:\$\{r\.resultHash\}`\)/.test(main), 'takeDurableAgentResults must mark drained ids');

                                                                                          
                                                                                
                                                                                 
                                                                                  
                                                                                 
                                                       
const dsrIdx = main.indexOf('function deliverSubagentResult(');
assert(dsrIdx > 0, 'deliverSubagentResult must exist');
                                                                             
                                                                                 
                                                                             
const dsrNext = main.indexOf('\nfunction ', dsrIdx + 20);
const dsrBody = main.slice(dsrIdx, dsrNext > dsrIdx ? dsrNext : dsrIdx + 12000);
assert(/!delivered && parentAddressable && job\.parentSessionId/.test(dsrBody), 'deliverSubagentResult must durable-queue for ANY addressable parent (delivery is unconditional; no job.killed gate)');
assert(!/!delivered && !job\.killed && job\.parentSessionId/.test(dsrBody), 'the old killed-job durable-queue exclusion must NOT come back (deliberate stops deliver too)');
assert(/persistDurableAgentResult\(\s*job\.parentSessionId,\s*note,\s*job\.id,\s*job\.parentRequestId,\s*\{[\s\S]{0,180}?suppressAutoResume: policy\.suppressAutoResume,[\s\S]{0,120}?metadata: terminalMetadata,\s*\}\s*\)/.test(dsrBody), 'deliverSubagentResult must persist by SESSION id with suppression and exact terminal metadata');
function validateDeliverySchedule(body) {
  const errors = [];
  if (!/if \(queued && !policy\.suppressAutoResume\)\s*scheduleParentAutoResume\(job\.parentSessionId\);/.test(body)) {
    errors.push('queued resumable terminals must enter scheduleParentAutoResume behind the suppression gate');
  }
  if (/maybeAutoResumeSession\(job\.parentSessionId\)/.test(body)) {
    errors.push('delivery must not bypass the parent-keyed scheduler');
  }
  return errors;
}
for (const error of validateDeliverySchedule(dsrBody)) assert(false, error);

function deliveryScheduleMutant(label, from, to, expected) {
  const changed = dsrBody.replace(from, to);
  assert(changed !== dsrBody, `delivery scheduling mutation anchor stale: ${label}`);
  if (changed === dsrBody) return;
  assert(
    validateDeliverySchedule(changed).some((error) => error.includes(expected)),
    `delivery scheduling mutation escaped guard: ${label}`,
  );
}
deliveryScheduleMutant(
  'suppression gate removed',
  'if (queued && !policy.suppressAutoResume)',
  'if (queued)',
  'suppression gate',
);
deliveryScheduleMutant(
  'queue success gate removed',
  'if (queued && !policy.suppressAutoResume)',
  'if (!policy.suppressAutoResume)',
  'suppression gate',
);
deliveryScheduleMutant(
  'scheduler bypassed',
  'scheduleParentAutoResume(job.parentSessionId)',
  'maybeAutoResumeSession(job.parentSessionId)',
  'parent-keyed scheduler',
);

                                                                           
                                                                                 
function validateParentScheduler(src) {
  const errors = [];
  const armStart = src.indexOf('function armParentAutoResumeEpoch(');
  const armEnd = src.indexOf('/** Funnel every idle-parent wake trigger', armStart);
  const armBody = armStart >= 0 && armEnd > armStart ? src.slice(armStart, armEnd) : '';
  const scheduleStart = src.indexOf('function scheduleParentAutoResume(');
  const scheduleEnd = src.indexOf('// Operator pressed Stop', scheduleStart);
  const scheduleBody = scheduleStart >= 0 && scheduleEnd > scheduleStart ? src.slice(scheduleStart, scheduleEnd) : '';
  if (!/armParentAutoResumeEpoch\(sid, epoch, incoming\)/.test(scheduleBody)) {
    errors.push('scheduleParentAutoResume must arm the parent-keyed epoch');
  }
  if (!/void maybeAutoResumeSession\(sid\)\.catch\(\(\) => \{\}\)\.finally\(\(\) => \{/.test(armBody)) {
    errors.push('the parent-keyed epoch must invoke maybeAutoResumeSession');
  }
  return errors;
}
for (const error of validateParentScheduler(main)) assert(false, error);
{
  const changed = main.replace(
    'void maybeAutoResumeSession(sid).catch(() => {}).finally(() => {',
    'void Promise.resolve().finally(() => {',
  );
  assert(changed !== main, 'parent scheduler mutation anchor stale: resume invocation');
  assert(
    validateParentScheduler(changed).some((error) => error.includes('invoke maybeAutoResumeSession')),
    'parent scheduler mutation escaped guard: resume invocation removed',
  );
}

                                                                                        
const flsrIdx = main.indexOf('function finishLiveSessionRequest(');
assert(flsrIdx > 0, 'finishLiveSessionRequest must exist');
const flsrBody = main.slice(flsrIdx, flsrIdx + 4200);
function validateLeftoverPromotion(body) {
  const errors = [];
  const takeAt = body.indexOf('const leftoverEntries = takePendingAgentNotes(turnPayload.requestId);');
  const promoteAt = body.indexOf('if (persistDurableAgentResult(');
  const clearLiveAt = body.indexOf('activeLoops.delete(turnPayload.requestId)');
  if (takeAt < 0) errors.push('finishLiveSessionRequest must drain leftovers through takePendingAgentNotes');
  if (body.includes('pendingAgentNotes.delete(turnPayload.requestId)')) errors.push('finishLiveSessionRequest must not bypass the freshness-aware drain');
  if (!(takeAt >= 0 && clearLiveAt > takeAt && promoteAt > clearLiveAt)) {
    errors.push('finishLiveSessionRequest must capture leftovers before live-loop cleanup and durable promotion');
  }
  if (!/const leftoverNotes = leftoverEntries\.map\(\(entry\) => entry\.note\)/.test(body)) {
    errors.push('finishLiveSessionRequest must preserve the typed entry-to-note projection');
  }
  if (!/for \(let i = 0; i < leftoverNotes\.length; i\+\+\)/.test(body) ||
      !/const entry = leftoverEntries\[i\]/.test(body)) {
    errors.push('finishLiveSessionRequest must promote leftovers in stable index order');
  }
  if (!/const suppress = entry\.suppressAutoResume \|\| noteSuppressesAutoResume\(entry\.note\)/.test(body) ||
      !/\{ suppressAutoResume: suppress, metadata: entry\.metadata \}/.test(body)) {
    errors.push('finishLiveSessionRequest must preserve suppression and lifecycle metadata');
  }
  if (!/entry\.note,[\s\S]{0,180}?turnPayload\.requestId,[\s\S]{0,100}?metadata: entry\.metadata/.test(body)) {
    errors.push('finishLiveSessionRequest must hand every typed leftover entry to the durable queue');
  }
  return errors;
}
for (const error of validateLeftoverPromotion(flsrBody)) assert(false, error);

function leftoverMutant(label, from, to, expected) {
  const changed = flsrBody.replace(from, to);
  assert(changed !== flsrBody, `leftover mutation anchor stale: ${label}`);
  if (changed === flsrBody) return;
  assert(
    validateLeftoverPromotion(changed).some((error) => error.includes(expected)),
    `leftover mutation escaped guard: ${label}`,
  );
}
leftoverMutant(
  'freshness-aware drain bypassed',
  'const leftoverEntries = takePendingAgentNotes(turnPayload.requestId);',
  'pendingAgentNotes.delete(turnPayload.requestId); const leftoverEntries = [];',
  'drain leftovers through takePendingAgentNotes',
);
leftoverMutant(
  'stable order reversed',
  'for (let i = 0; i < leftoverNotes.length; i++)',
  'for (let i = leftoverNotes.length - 1; i >= 0; i--)',
  'stable index order',
);
leftoverMutant(
  'metadata dropped',
  '{ suppressAutoResume: suppress, metadata: entry.metadata }',
  '{ suppressAutoResume: suppress }',
  'preserve suppression and lifecycle metadata',
);
leftoverMutant(
  'suppression dropped',
  'const suppress = entry.suppressAutoResume || noteSuppressesAutoResume(entry.note);',
  'const suppress = false;',
  'preserve suppression and lifecycle metadata',
);

                                                           
const marsIdx = main.indexOf('async function maybeAutoResumeSession(');
assert(marsIdx > 0, 'maybeAutoResumeSession must exist');
                                                                               
                                                                                
                                                                                
                                                                               
                                                 
const marsBody = main.slice(marsIdx, marsIdx + 12000);
assert(/if \(resumingSessions\.has\(sid\)\) return/.test(marsBody), 'maybeAutoResumeSession must bail if a resume is already in flight (one-at-a-time)');
assert(/if \(sessionLiveRequest\.has\(sid\)\) return/.test(marsBody), 'maybeAutoResumeSession must bail if a turn is already live (operator-active → in-loop delivery)');
                                                                                     
                                                                                     
                                                                                    
                                              
assert(/if \(!hasFreshDurableResults\(sid\) && !elxrWorkMandate\.has\(sid\)\) return/.test(marsBody), 'maybeAutoResumeSession must bail when there are no fresh results AND no never-stop mandate (no hot-spin)');
assert(/if \(sessionIsArchivedOnDisk\(sid\)\) return/.test(marsBody), 'maybeAutoResumeSession must bail for archived sessions');
assert(/if \(sessionExistsAnywhere\(sid\) !== 'yes'\) return/.test(marsBody), 'maybeAutoResumeSession must fail closed for deleted or unprovable parent sessions');
assert(/resumingSessions\.add\(sid\)/.test(marsBody) && /resumingSessions\.delete\(sid\)/.test(main), 'maybeAutoResumeSession must take + release the one-at-a-time latch');
                                                                                        
                                                                                         
assert(/const batch = takeDurableAgentResults\(sid\)/.test(marsBody) && /const notes = batch\.map\(\(b\) => b\.note\)/.test(marsBody) && /if \(!notes\.length\) \{[\s\S]{0,200}if \(!elxrWorkMandate\.has\(sid\)\) break;/.test(marsBody), 'maybeAutoResumeSession must drain via takeDurableAgentResults into a batch and stop on empty (unless the never-stop mandate is armed)');
                                                                                      
                                                                                           
assert(/if \(!notesConsumed\) \{[\s\S]{0,120}requeueDurableAgentResults\(sid, batch\)/.test(main), 'the resume must re-queue a batch the model never consumed (no silent worker-result loss)');
assert(/commitContinuationReceipt\(\{[\s\S]{0,500}sourceEventIds[\s\S]{0,500}messageId: requestId/.test(main), 'provider-consumed results must transition through a durable continuation receipt with a stable message id');
function validateReceiptRetry(body) {
  const errors = [];
  if (!/if \(receiptCommitError\)(?:\s*\{)?\s*throw receiptCommitError;(?:\s*\})?/.test(body)) {
    errors.push('receipt persistence failure must throw into retry accounting');
  }
  if (!/\} catch \{\s*[\s\S]{0,400}?threw = true;/.test(body)) {
    errors.push('resume failure must set the retryability latch');
  }
  if (!/const hardFail = threw && !deliveredThisRun;/.test(body)) {
    errors.push('retryability must require a thrown run with no delivered receipt');
  }
  if (!/const canRearm = hasFreshResumableDurableResults\(sid\) && !sessionLiveRequest\.has\(sid\) && !sessionIsArchivedOnDisk\(sid\);/.test(body)) {
    errors.push('retry re-arm must require fresh resumable work and an idle live parent');
  }
  if (!/if \(hardFail\) \{[\s\S]{0,900}?scheduleParentAutoResume\(sid, \{ delayMs: delay, mode: 'backoff' \}\);/.test(body)) {
    errors.push('hard failure must retry through scheduler backoff');
  }
  return errors;
}
const marsEnd = main.indexOf('\n/** Snapshot a job', marsIdx);
const marsWhole = marsEnd > marsIdx ? main.slice(marsIdx, marsEnd) : marsBody;
for (const error of validateReceiptRetry(marsWhole)) assert(false, error);

function receiptRetryMutant(label, from, to, expected) {
  const changed = marsWhole.replace(from, to);
  assert(changed !== marsWhole, `receipt retry mutation anchor stale: ${label}`);
  if (changed === marsWhole) return;
  assert(
    validateReceiptRetry(changed).some((error) => error.includes(expected)),
    `receipt retry mutation escaped guard: ${label}`,
  );
}
receiptRetryMutant(
  'receipt throw removed',
  'if (receiptCommitError) throw receiptCommitError;',
  'if (receiptCommitError) void receiptCommitError;',
  'receipt persistence failure',
);
receiptRetryMutant(
  'failure latch removed',
  'threw = true;',
  'threw = false;',
  'retryability latch',
);
receiptRetryMutant(
  'suppressed-only results allowed to retry',
  'const canRearm = hasFreshResumableDurableResults(sid)',
  'const canRearm = hasFreshDurableResults(sid)',
  'fresh resumable work',
);
receiptRetryMutant(
  'backoff scheduler removed',
  "scheduleParentAutoResume(sid, { delayMs: delay, mode: 'backoff' });",
  'void delay;',
  'scheduler backoff',
);
assert(/internalResume: true/.test(marsBody), 'the resume payload must be flagged internalResume (no composer slash/!cmd)');
assert(/enableTools: true/.test(marsBody), 'the resume must run with tools so the agent can keep working');

                                                                           
assert(/parentRequestId\?: string;/.test(main), 'SubagentJob must carry parentRequestId');
assert(/parentRequestId: parentSessionId \? sessionLiveRequest\.get\(parentSessionId\) : undefined/.test(main), 'launchSubagentJob must set parentRequestId from the spawning turn');

                                                  
assert(/block\.name === 'spawn_subagent' \|\| block\.name === 'spawn_subagents'/.test(main), 'runSubagent must block recursive spawn_subagent AND spawn_subagents (depth limit)');

if (failures) {
  console.error(`\ncheck:subagent-durable-resume FAILED (${failures})`);
  process.exit(1);
}
console.log('sub-agent durable result queue + event-driven auto-resume OK');
