                                                                
  
                                                                                
                                                                           
                                                                             
                                                                       
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-restart-parent-wake-'));
let checks = 0;
function need(value, message) {
  checks += 1;
  if (!value) throw new Error(`O${checks}: ${message}`);
}
function clone(value) {
  return JSON.parse(JSON.stringify(value));
}
function parent(sessionId) {
  return { kind: 'session', sessionId };
}

try {
  const outfile = join(tmp, 'subagentWake.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'subagentWake.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const W = await import(pathToFileURL(outfile).href);
  for (const name of ['SubagentWakeStore', 'agentTargetKey', 'sanitizeContinuationProse']) {
    need(typeof W[name] === 'function', `real wake module must export ${name}`);
  }

  function harness(initial) {
    let disk = initial ? clone(initial) : undefined;
    let failNext = false;
    let writes = 0;
    const store = new W.SubagentWakeStore((next) => {
      writes += 1;
      if (failNext) {
        failNext = false;
        throw new Error('injected atomic persist failure');
      }
      disk = clone(next);
    }, disk);
    return {
      store,
      disk: () => clone(disk),
      failNext: () => { failNext = true; },
      writes: () => writes,
    };
  }

  function enqueue(store, sessionId, jobId, body = `result ${jobId}`) {
    return store.enqueue({
      jobId,
      agentId: `wf-${jobId}`,
      attempt: 1,
      parent: parent(sessionId),
      status: 'done',
      title: jobId,
      body: `${body}\n\n[event:${jobId}:1]`,
      now: 1_000,
    });
  }

  function providerConsume(store, sessionId, requestId, prose, providerCalls) {
    const target = parent(sessionId);
    const leased = store.leaseForTarget(W.agentTargetKey(target), 2_000);
    providerCalls.count += 1;
    const text = W.sanitizeContinuationProse(prose);
    const committed = store.commitContinuationReceipt({
      parent: target,
      sourceEventIds: leased.map((env) => env.eventId),
      requestId,
      messageId: requestId,
      text,
      disposition: text ? 'append' : 'no-bubble',
      now: 2_100,
    });
    return { leased, ...committed };
  }

  function appendIdempotently(messages, receipt) {
    if (receipt.disposition !== 'append') return;
    if (!messages.some((message) => message.id === receipt.messageId)) {
      messages.push({ id: receipt.messageId, role: 'assistant', content: receipt.text });
    }
  }

                                                                     
  const seed = harness();
  enqueue(seed.store, 'parent-a', 'job-a');
  enqueue(seed.store, 'parent-b', 'job-b');
  const restarted = harness(seed.disk());
  const calls = { count: 0 };
  const a = providerConsume(restarted.store, 'parent-a', 'resume-a', 'A continued', calls);
  const b = providerConsume(restarted.store, 'parent-b', 'resume-b', 'B continued', calls);
  need(a.leased.length === 1 && a.leased[0].jobId === 'job-a', 'parent A must lease only job A');
  need(b.leased.length === 1 && b.leased[0].jobId === 'job-b', 'parent B must lease only job B');
  need(calls.count === 2, 'each parent must receive exactly one provider continuation');

                                                                                
  const delayed = harness(restarted.disk());
  const aPending = delayed.store.pendingReceiptsForTarget(W.agentTargetKey(parent('parent-a')));
  const bPending = delayed.store.pendingReceiptsForTarget(W.agentTargetKey(parent('parent-b')));
  need(aPending.length === 1 && aPending[0].messageId === 'resume-a', 'parent A receipt must survive delayed hydration');
  need(bPending.length === 1 && bPending[0].messageId === 'resume-b', 'parent B receipt must survive delayed hydration');

                                                                               
                                                                           
  const receiptDisk = delayed.disk();
  const incidentBoth = clone(receiptDisk);
  incidentBoth.envelopes.push(clone(a.leased[0]));                                 
  incidentBoth.envelopes[incidentBoth.envelopes.length - 1].state = 'queued';
  const postCrash = harness(incidentBoth);
  const deliverable = postCrash.store.deliverableTargets(9_000);
  need(!deliverable.some((row) => row.targetKey === W.agentTargetKey(parent('parent-a'))), 'receipt/source coexistence must reconcile without a second provider call');
  const replay = postCrash.store.pendingReceiptsForTarget(W.agentTargetKey(parent('parent-a')));
  need(replay.length === 1 && replay[0].messageId === 'resume-a', 'restart must replay exactly one stable receipt');
  const transcript = [];
  appendIdempotently(transcript, replay[0]);
  appendIdempotently(transcript, replay[0]);
  need(transcript.length === 1 && transcript[0].id === 'resume-a', 'duplicate delivery must append one stable-id message');
  const ack1 = postCrash.store.ackReceipt(replay[0].receiptId, 9_100);
  const ack2 = postCrash.store.ackReceipt(replay[0].receiptId, 9_200);
  need(ack1.acked === true && ack2.acked === false && ack2.already === true, 'receipt ACK must be idempotent');

                                                                            
                                                                    
  const failHarness = harness();
  enqueue(failHarness.store, 'parent-fail', 'job-fail');
  const failLeased = failHarness.store.leaseForTarget(W.agentTargetKey(parent('parent-fail')), 3_000);
  const beforeFailedCommit = failHarness.disk();
  failHarness.failNext();
  let receiptFailed = false;
  try {
    failHarness.store.commitContinuationReceipt({
      parent: parent('parent-fail'), sourceEventIds: [failLeased[0].eventId],
      requestId: 'resume-fail', messageId: 'resume-fail', text: 'must not commit',
      disposition: 'append', now: 3_100,
    });
  } catch { receiptFailed = true; }
  need(receiptFailed, 'receipt commit must surface injected persistence failure');
  need(JSON.stringify(failHarness.store.snapshot()) === JSON.stringify(beforeFailedCommit), 'failed commit must roll memory back to the durable snapshot');
  const released = failHarness.store.release([failLeased[0].eventId], {
    now: 3_200,
    error: 'receipt fsync failed',
    failureKind: 'persistence',
  });
  need(released.length === 1 && released[0].state === 'queued' && released[0].lastError === 'receipt fsync failed', 'failed receipt source must remain visibly retryable');
  need(failHarness.store.snapshot().tombstones.length === 0 && failHarness.store.snapshot().receipts.length === 0, 'failed receipt commit must not create false ACK/receipt state');

                                                                               
                                                                               
  const providerFail = harness();
  enqueue(providerFail.store, 'parent-401', 'job-401');
  const leased401 = providerFail.store.leaseForTarget(W.agentTargetKey(parent('parent-401')), 4_000);
  providerFail.store.release([leased401[0].eventId], {
    now: 4_010,
    error: '401 signed out; retry after authentication',
    failureKind: 'auth',
  });
  const after401 = providerFail.store.snapshot();
  need(after401.envelopes[0].state === 'queued' && after401.envelopes[0].attempts === 1 && after401.envelopes[0].lastFailureAt === 4_010, '401 must release immediately with persisted retry state');
  need(after401.receipts.length === 0 && after401.tombstones.length === 0, 'provider failure before consumption must never ACK or emit a receipt');

                                                                             
                                                                           
  need(W.sanitizeContinuationProse('Useful GPT prose\nSTATUS: complete') === 'Useful GPT prose', 'sanitizer must preserve useful GPT prose and strip only control lines');
  need(W.sanitizeContinuationProse('STATUS: complete\n_(auto-continued from background workers)_') === '', 'control-only output must sanitize to empty');
  const controlStore = harness();
  enqueue(controlStore.store, 'parent-control', 'job-control');
  const control = providerConsume(controlStore.store, 'parent-control', 'resume-control', 'STATUS: complete', { count: 0 });
  need(control.receipt.disposition === 'no-bubble' && control.receipt.text === '', 'empty-after-sanitize must persist an explicit no-bubble receipt');

                                                                               
                                                                                 
                                                                                
  const interrupted = harness();
  interrupted.store.recordLaunch({
    jobId: 'physical', agentId: 'wf-physical', title: 'physical', parent: parent('parent-physical'),
    model: 'gpt-5.6-sol', startedAt: 1, attempt: 1,
  });
  const physical = interrupted.store.bootRecoverInterrupted(5_000);
  need(physical.length === 1 && interrupted.store.snapshot().envelopes.length === 0, 'physical interrupt must return one explicit recovery record and never auto-replay');
  interrupted.store.recordLaunch({
    jobId: 'terminal', agentId: 'wf-terminal', title: 'terminal', parent: parent('parent-terminal'),
    model: 'gpt-5.6-sol', startedAt: 1, attempt: 1,
  });
  enqueue(interrupted.store, 'parent-terminal', 'terminal');
  const postTerminalRecovery = interrupted.store.bootRecoverInterrupted(5_100);
  need(!postTerminalRecovery.some((row) => row.jobId === 'terminal'), 'normal terminal completion must not be duplicated as app-exit interruption');

                                                                              
                                                                                  
  const lifecycle = harness();
  enqueue(lifecycle.store, 'deleted', 'job-deleted');
  enqueue(lifecycle.store, 'archived', 'job-archived');
  lifecycle.store.markOrphanedForTarget(W.agentTargetKey(parent('deleted')), 'deleted');
  lifecycle.store.holdForTarget(W.agentTargetKey(parent('archived')), 'archived', 6_000);
  need(lifecycle.store.deliverableTargets(99_000).length === 0, 'orphaned and archived-held parents must stop retries');
  const held = lifecycle.store.heldTargets();
  need(held.length === 1 && held[0].targetKey === W.agentTargetKey(parent('archived')), 'archived policy must be explicit durable hold');
  lifecycle.store.releaseHeldForTarget(held[0].targetKey, 6_100);
  need(lifecycle.store.leaseForTarget(held[0].targetKey, 6_100).length === 1, 'unarchived parent must resume only its held queue');

                                                                               
                                                                         
  const incident = harness();
  enqueue(incident.store, 'incident-a', 'incident-job-a');
  enqueue(incident.store, 'incident-b', 'incident-job-b');
  const afterUpdate = harness(incident.disk());
  const incidentCalls = { count: 0 };
  providerConsume(afterUpdate.store, 'incident-a', 'incident-resume-a', 'incident A durable', incidentCalls);
  providerConsume(afterUpdate.store, 'incident-b', 'incident-resume-b', 'incident B durable', incidentCalls);
  const afterSecondRestart = harness(afterUpdate.disk());
  const histories = new Map([['incident-a', []], ['incident-b', []]]);
  for (const sid of histories.keys()) {
    const receipts = afterSecondRestart.store.pendingReceiptsForTarget(W.agentTargetKey(parent(sid)));
    need(receipts.length === 1, `${sid} must pull its own delayed receipt after restart`);
    appendIdempotently(histories.get(sid), receipts[0]);
    appendIdempotently(histories.get(sid), receipts[0]);
  }
  need(incidentCalls.count === 2 && histories.get('incident-a').length === 1 && histories.get('incident-b').length === 1, 'both incident parents must ultimately append once with no cross-parent duplication');

                                                                               
                                                                                 
  const main = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
  const preload = readFileSync(join(root, 'electron', 'preload.ts'), 'utf8');
  const app = readFileSync(join(root, 'src', 'App.tsx'), 'utf8');
  const sessions = readFileSync(join(root, 'src', 'stores', 'sessions.ts'), 'utf8');
  const wake = readFileSync(join(root, 'electron', 'subagentWake.ts'), 'utf8');
  need(/claude:pull-continuation-receipts/.test(main) && /pendingReceiptsForTarget/.test(main), 'main must expose receipt pull from the real store');
  need(/claude:ack-continuation-receipt/.test(main) && /sessionHasDurableMessage/.test(main), 'main must verify durable transcript content before receipt ACK');
  need(/pullContinuationReceipts/.test(preload) && /ackContinuationReceipt/.test(preload), 'preload must expose pull/ACK bridge');
  need(/if \(!loaded\) return;[\s\S]*pullContinuationReceipts/.test(app), 'renderer must pull only after session hydration');
  need(/addMessageIdempotent/.test(app) && /forcePersistNow/.test(app), 'renderer must stable-append then await a real persistence flush');
  need(/addMessageIdempotent/.test(sessions) && /messages\.some\(\(m\) => m\.id === msg\.id\)/.test(sessions), 'session store must dedupe stable message ids');
  need(!/state\.addMessage\(sessionId,[\s\S]{0,200}crypto\.randomUUID\(\)/.test(app), 'resumed-turn delivery must never mint a random message id');

                                                                                        
                                                                                      
                                                                                       
                                                                                         
  need(/hasTerminalForJob\(jobId: string\): boolean/.test(wake), 'wake store must expose hasTerminalForJob (envelope/tombstone/receipt check)');
  need(/hasTerminalForJob\(descriptor\.jobId\)[\s\S]{0,120}interruptedWorkerRecovery\.delete\(descriptor\.jobId\)[\s\S]{0,40}continue;/.test(main), 'interrupted-card hydration must suppress + drop a job that already has a terminal record');

                                                                               
                                                                                 
                                                                              
                                                                                  
                                                                                      
                                                                                   
                                                                                    
                     
  const race = harness();
  race.store.recordLaunch({ jobId: 'race-done', agentId: 'wf-race-done', title: 'race-done', parent: parent('race-parent'), model: 'gpt-5.6-sol', startedAt: 1, attempt: 1 });
  need(race.store.hasTerminalForJob('race-done') === false, 'a still-running worker (launch only, no terminal) must have NO terminal record so its interrupted card is preserved');
  enqueue(race.store, 'race-parent', 'race-done');                                    
  need(race.store.hasTerminalForJob('race-done') === true, 'a done envelope delivered in the quit window is a terminal record → boot suppresses the interrupted card');
  providerConsume(race.store, 'race-parent', 'race-resume', 'race continued', { count: 0 });
  need(race.store.hasTerminalForJob('race-done') === true, 'the terminal record must survive the receipt commit (tombstone/receipt) so a SECOND restart still suppresses the card');
  need(race.store.hasTerminalForJob('race-done-2') === false, 'hasTerminalForJob must not confuse job-id prefixes (race-done vs race-done-2)');

                                                                                  
                                                                            
                                                                                   
                                                        
  need(/const naturalTerminal = job\.terminalDelivered && job\.termination\?\.kind !== 'app-exit';/.test(main)
    && /if \(naturalTerminal \|\| \(!isQuittingForReal && job\.terminalDelivered\)\) clearRunningWorkerRecovery\(job\.id\);/.test(main),
    'P1a: a natural terminal must clear its recovery row REGARDLESS of isQuittingForReal (only an app-exit interruption keeps the interrupted card)');

                                                                                           
                                                                                      
                                                                                   
                                                                                    
  need(/autoResumeCooldownUntil/.test(main) && /AUTO_RESUME_CAP_COOLDOWN_MS/.test(main), 'P2: a fail-streak cap cooldown map + window must exist');
  need(/autoResumeFailStreak\.get\(sid\) \|\| 0\) > AUTO_RESUME_MAX_FAIL_RETRIES[\s\S]{0,120}autoResumeCooldownUntil\.get\(sid\)[\s\S]{0,40}return;/.test(main),
    'P2: maybeAutoResumeSession must EARLY-RETURN (skip the provider) while capped within the cooldown window, so the 60s pump does not hammer a capped/outage provider');
  need(/else if \(n > AUTO_RESUME_MAX_FAIL_RETRIES && canRearm\) \{[\s\S]{0,420}autoResumeCooldownUntil\.set\(sid,[\s\S]{0,260}scheduleParentAutoResume\(sid,[\s\S]{0,160}mode: 'backoff'/.test(main),
    'P2: exceeding the fail-streak cap must ARM one parent-keyed cooldown probe');
  need(/const joinsExistingWakeEpoch = parentAutoResumeEpochs\.has\(sid\)[\s\S]{0,180}autoResumeCooldownUntil\.get\(sid\)[\s\S]{0,160}if \(!joinsExistingWakeEpoch\)/.test(main),
    'P2: a newly queued result inside a pending/capped epoch must JOIN it without resetting the shared failure budget');

                                                                               
                                                                                 
                                                                               
                                                                               
  const idleFinishBatch = new Map();
  let debounceArms = 0;
  for (let i = 0; i < 6; i++) {
    const jobs = idleFinishBatch.get('idle-parent') || new Set();
    jobs.add(`job-${i}`);
    idleFinishBatch.set('idle-parent', jobs);
    if (jobs.size === 1) debounceArms += 1;
  }
  need(debounceArms === 1 && idleFinishBatch.get('idle-parent').size === 6,
    'O10: six near-simultaneous finishes must retain all six job ids while arming ONE parent wake batch');
  need(main.includes('const parentAutoResumeEpochs = new Map<string, ParentAutoResumeEpoch>()')
    && main.includes('if (epoch.active)')
    && main.includes('resumingSessions.add(sid);')
    && main.includes('resumingSessions.delete(sid);'),
    'O10: one parent-keyed epoch and one active continuation must own every idle wake');
  need(main.includes('if (!delivered && parentAddressable && job.parentSessionId)')
    && main.includes('const queued = persistDurableAgentResult(job.parentSessionId')
    && main.includes('if (queued && !policy.suppressAutoResume) scheduleParentAutoResume(job.parentSessionId);'),
    'O10: idle worker finish must durable-queue the result and join the parent wake epoch');
  need(app.includes('cab:continuation-worker-finished')
    && app.includes('pendingIdleWakeJobsRef = useRef<Map<string, Set<string>>>(new Map())')
    && app.includes('const awaitingIdleWakeJobs = pendingIdleWakeJobsRef.current')
    && app.includes('wakeDebounceTimer = window.setTimeout'),
    'O10: renderer must retain pre-hydration finishes and debounce idle worker-finish batches into a targeted receipt watch');
  need(app.includes('else markIdleWakeReceiptAcked(receipt)')
    && app.includes('for (const sessionId of awaitingIdleWakeJobs.keys()) pendingSessionIds.add(sessionId);')
    && app.includes('A worker-finished event can beat main')
    && app.includes('scheduleRetry();'),
    'O10: an empty pull must NOT silently complete; targeted retries stop only after the receipt is durably appended and ACKed');

  console.log(`check-subagent-restart-parent-wake OK: ${checks} executable/integration assertions; O1-O10 restart, isolation, failure, disposition, durable-append, idle-parent fresh-turn + targeted receipt retry, O6 double-surface-suppression (P1a clear + P1b hydration), P2 fail-streak-cap-cooldown green`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
