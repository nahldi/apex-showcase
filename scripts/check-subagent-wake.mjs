                                                                              
  
                                                                                
                                                             

                                                                                 
                                                                               
                                                                               
                                                                
                                                                                
                                                                          
                                                                             
import fs from 'node:fs';

function read(p) {
  return fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

                                                                           
const mod = read('electron/subagentWake.ts');
assert(/export class SubagentWakeStore/.test(mod), 'subagentWake.ts must export SubagentWakeStore');
for (const m of ['recordLaunch', 'clearLaunch', 'enqueue', 'leaseForTarget', 'ack(', 'ackByJobIds', 'release(', 'recoverExpiredLeases', 'bootRecoverInterrupted', 'deliverableTargets', 'hasQueuedForTarget', 'markOrphanedForTarget', 'commitContinuationReceipt', 'pendingReceiptsForTarget', 'ackReceipt']) {
  assert(mod.includes(m), `SubagentWakeStore must keep ${m}`);
}
for (const fn of ['extractEventIds', 'formatFallbackNote', 'agentTargetKey']) {
  assert(new RegExp(`export function ${fn}`).test(mod), `subagentWake.ts must export ${fn}`);
}

const main = read('electron/main.ts');

                                                                                     
assert(/from '\.\/subagentWake\.js'/.test(main), 'main.ts must import ./subagentWake.js');
assert(/SubagentWakeStore/.test(main) && /new SubagentWakeStore\(/.test(main), 'main.ts must instantiate SubagentWakeStore');
assert(/subagent-completions\.json/.test(main), 'wake store must persist to subagent-completions.json in userData');
assert(/function getSubagentWakeStore\(\)/.test(main), 'main.ts must have the lazy getSubagentWakeStore accessor');

                                                                             
                                                                               
                                                                             
                                                                
assert(/getSubagentWakeStore\(\)\.recordLaunch|store\.recordLaunch\(|\.recordLaunch\(\{\s*\n?\s*jobId: id/.test(main), 'launchSubagentJob must recordLaunch for crash recovery');
assert(/nextAttemptForJob\(job\.id\)/.test(main), 'deliverSubagentResult must derive the envelope attempt from the store');
assert(/store\.enqueue\(\{\s*\n\s*jobId: job\.id/.test(main), 'deliverSubagentResult must enqueue a wake envelope for the terminal event');
assert(/\[event:\$\{job\.id\}:\$\{attempt\}\]/.test(main), 'the note text must carry the [event:jobId:attempt] ack token');
assert(/clearLaunch\(job\.id\)/.test(main), 'no-parent jobs must clearLaunch (no envelope, no phantom boot recovery)');
assert(/if \(job\.parentTarget\) \{/.test(main) && !/if \(!job\.killed && job\.parentTarget\)/.test(main),
  'the envelope gate must be parentTarget-only: killed/stopped jobs get an envelope too (no job.killed exclusion)');
assert(/suppressAutoResume: policy\.suppressAutoResume \|\| undefined/.test(main),
  'the terminal envelope must carry the suppressAutoResume delivery policy');
assert(/terminationKind: job\.termination\?\.kind/.test(main), 'the terminal envelope must carry the typed stop kind');
assert(/partialPath: job\.partialPath \|\| undefined/.test(main), 'the terminal envelope must carry the partial-output path');

                                                                              
                                                                                   
                                                                                
                                                                
assert(/function ackWakeEventsInText/.test(main), 'main.ts must define ackWakeEventsInText');
const ackCalls = main.match(/ackWakeEventsInText\(/g) || [];
assert(ackCalls.length === 2, `ackWakeEventsInText must be definition + interactive loop only (found ${ackCalls.length}); headless resume must use durable receipts`);
assert(/wakeAckText/.test(main), 'the interactive loop must track injected note text and ack after the round returns');
assert(/pendingAckIds/.test(main) && /consumedAckIds/.test(main), 'maybeAutoResumeSession must track pending vs provider-consumed source ids without retaining duplicate note bodies');
assert(/commitContinuationReceipt\(\{/.test(main), 'headless auto-resume must atomically commit a continuation receipt before source ACK');
assert(!/ackWakeEventsInText\(consumedAckText/.test(main), 'headless auto-resume must not early-ACK source envelopes outside the receipt transaction');
assert(/ackByJobIds\(jobIds\)/.test(main), 'inline await/check delivery (dropQueuedAgentNotesForJobs) must ack by job id');

                                                                               
                                                                              
                                                                 
const finishIdx = main.indexOf('function finishLiveSessionRequest');
assert(finishIdx > 0, 'finishLiveSessionRequest must exist');
const finishBody = main.slice(finishIdx, finishIdx + 6000);
assert(/hasFreshResumableDurableResults\(wakeSid\)/.test(finishBody), 'finishLiveSessionRequest must check fresh RESUMABLE durable results at turn end (Codex parent wake; suppressed-only batches must not kick a resume)');
assert(!/hasFreshDurableResults\(wakeSid\)/.test(finishBody), 'the turn-end wake check must NOT use the untyped freshness predicate (review defect #1)');
assert(/hasResumableQueuedForTarget\(agentTargetKey\(\{ kind: 'session', sessionId: wakeSid \}\)\)/.test(finishBody), 'finishLiveSessionRequest must check the wake store for resumable queued envelopes (suppressed stops must not wake)');
assert(/scheduleParentAutoResume\(wakeSid, \{ delayMs: 100 \}\)/.test(finishBody), 'finishLiveSessionRequest must queue wake work through the parent coalescer');

                                                                                  
                                                                                      
assert(/onModelFallback\?: \(info: ModelFallbackInfo\) => void/.test(main), 'FetchStreamArgs/SubagentOpts must carry the onModelFallback hook');
assert(/args\.onModelFallback\?\.\(\{/.test(main), 'fallbackToOpus must invoke onModelFallback the moment it reroutes');
assert(/onModelFallback: opts\.onModelFallback/.test(main), 'runSubagent must pass the hook into callClaudeStream');
assert(/function notifyParentOfModelFallback/.test(main), 'main.ts must define notifyParentOfModelFallback');
assert(/notifyParentOfModelFallback\(job, info\)/.test(main), 'launchSubagentJob must push fallbacks to the parent instantly');
assert(/\[worker model-fallback\]/.test(main), 'the fallback note must be an explicit push (worker model-fallback marker)');
assert(/Reason: \$\{info\.why\}/.test(main) && /new Date\(info\.at\)\.toISOString\(\)/.test(main), 'the fallback note must say WHY and WHEN');
assert(/formatFallbackNote\(job\.fallbacks\)/.test(main), 'the terminal envelope/note must summarize fallbacks via formatFallbackNote');

                                                                           
                                                                                
                                                                                  
assert(/function bootRecoverSubagentWake/.test(main) && /bootRecoverInterrupted\(\)/.test(main), 'boot recovery must run bootRecoverInterrupted');
assert(/bootRecoverInterrupted[\s\S]{0,500}next\.running = \[\]/.test(mod), 'boot recovery must clear wake-store physical-running mirrors without synthesizing auto-replay envelopes');
assert(/bootRecoverSubagentWake\(\); \} catch/.test(main) || /try \{ bootRecoverSubagentWake\(\)/.test(main), 'app.whenReady must call bootRecoverSubagentWake');
assert(/function redeliverWakeEnvelopes/.test(main) && /recoverExpiredLeases\(\)/.test(main) && /deliverableTargets\(\)/.test(main), 'redeliverWakeEnvelopes must recover leases and re-deliver due envelopes');
assert(/subagentWakeRetryTimer/.test(main), 'the wake retry pump timer must exist');
assert(/markOrphanedForTarget\(targetKey, 'deleted'\)/.test(main), 'deleted parents must be marked attributable orphans, not retried forever');

                                                                             
                                                                            
                                                                            
                                                                            
                                                                             
                                               
assert(/codexBridge\.isActiveRequest\(reqId\)[\s\S]{0,500}injectAgentNoteActiveTurn\(reqId, note\)[\s\S]{0,500}recordActiveTurnInjectedWake\(reqId, note\)[\s\S]{0,500}if \(!delivered && reqId && parentAddressable\)[\s\S]{0,180}enqueueAgentNote\(reqId, note, terminalMetadata, \{ suppressAutoResume: policy\.suppressAutoResume \}\)/.test(main),
  'terminal events must inject into a live parent whenever the parent is addressable (killed jobs included; no job.killed gate)');
assert(/ackActiveTurnInjectedWakes\(turnPayload\.requestId\)[\s\S]{0,7000}hasFreshResumableDurableResults\(wakeSid\)/.test(main),
  'native active-turn delivery must ACK before the turn-end fresh-work probe');
assert(!/if \(reqId && !job\.killed\) delivered/.test(main), 'the old killed-job delivery suppression must NOT come back');
assert(/const policy = terminalDeliveryPolicy\(\{ termination: job\.termination, parentAddressable \}\)/.test(main),
  'delivery must be decided by the typed terminalDeliveryPolicy (subagentLifecycle)');
assert(/if \(queued && !policy\.suppressAutoResume\) scheduleParentAutoResume\(job\.parentSessionId\)/.test(main),
  'parent-scheduled auto-resume after a durable queue must honor suppressAutoResume (deliberate stops deliver but never auto-restart)');
assert(/if \(!env\.suppressAutoResume\) resumableAny = true/.test(main),
  'the redelivery pump must honor env.suppressAutoResume before kicking auto-resume');
assert(/if \(!persisted\) throw new Error\(`terminal wake envelope/.test(main), 'terminal envelope creation must fail closed');
                                                                               
                                                                                
                                                             


assert(/catch \(error\) \{[\s\S]{0,4000}deliverSubagentResult\(job\)[\s\S]{0,200}return;/.test(main), 'a terminal persist failure must retry the exact finalizer without delivering');
assert(/SUBAGENT_ENVELOPE_RETRY_MAX_ATTEMPTS/.test(main) && /attemptNo >= SUBAGENT_ENVELOPE_RETRY_MAX_ATTEMPTS/.test(main),
  'the fail-closed retry must stop at a hard attempt cap, not spin forever');
assert(/subagentEnvelopeRetryDelayMs\(attemptNo\)/.test(main),
  'the fail-closed retry must back off instead of re-firing at a flat ~1Hz');
assert(/subagentEnvelopeRetryNotified\.has\(targetKey\)/.test(main),
  'the fail-closed retry must notify at most once per target, not once per attempt');
const enqueueIdx = main.indexOf('const persisted = store.enqueue({');
const deliveredLatchIdx = main.indexOf('job.terminalDelivered = true;', enqueueIdx);
assert(enqueueIdx >= 0 && deliveredLatchIdx > enqueueIdx, 'terminalDelivered may advance only after durable envelope enqueue');

                                                                              
                                                                           
                                                                     
                                                                           
                                                                       
                                                                    
assert(/if \(!hasFreshResumableDurableResults\(sid\) && !elxrWorkMandate\.has\(sid\)\) return;/.test(main),
  'maybeAutoResumeSession (the central resume gate every kick funnels through) must bail when only suppressed results are fresh');
assert(/return canAutoResume\(arr\.filter\(/.test(main),
  'hasFreshResumableDurableResults must run the pure canAutoResume decision (guard-executable logic)');
assert(/shouldResumeAfterRedelivery\(\{ queuedAny, resumableAny, hasFreshResumable: hasFreshResumableDurableResults\(sid\) \}\)/.test(main),
  'the ~60s retry pump must decide via the pure shouldResumeAfterRedelivery (initial AND retry gated on a non-suppressed envelope)');
assert(!/!queuedAny && hasFreshDurableResults\(/.test(main),
  'the retry pump must NEVER fall back to untyped session-wide freshness (the exact review-defect-#1 resume leak)');
assert(/const canRearm = hasFreshResumableDurableResults\(sid\)/.test(main),
  'the failed-resume rearm timer must gate on RESUMABLE results (suppressed-only batches never rearm)');
assert(/persistDurableAgentResult\(\s*job\.parentSessionId,\s*note,\s*job\.id,\s*job\.parentRequestId,\s*\{[\s\S]{0,180}?suppressAutoResume: policy\.suppressAutoResume,[\s\S]{0,120}?metadata: terminalMetadata,\s*\}\s*\)/.test(main),
  'the immediate delivery must stamp suppression and exact terminal metadata so retries stay safe');

                                                                              
                                                                          
assert(/ackByJobIds\(jobIds: string\[\], now\?: number\): SubagentCompletionEnvelope\[\]/.test(mod),
  'ackByJobIds must return the acked ENVELOPES (not ids) so the host can clean their artifacts');
assert(/schedulePartialCleanupAfterAck\(acked\)/.test(main),
  'the ackWakeEventsInText path must route acked envelopes into artifact cleanup');
assert(/schedulePartialCleanupAfterAck\(getSubagentWakeStore\(\)\.ackByJobIds\(jobIds\)\)/.test(main),
  'the inline await/check ack path must ALSO route acked envelopes into artifact cleanup');
assert(/schedulePartialCleanupAfterAck\(result\.receipt\?\.sourceArtifacts \|\| \[\]\)/.test(main),
  'the receipt ACK path must reclaim source artifacts only after durable transcript confirmation');
const cleanupIdx = main.indexOf('function schedulePartialCleanupAfterAck');
assert(cleanupIdx > 0, 'schedulePartialCleanupAfterAck must exist');
const cleanupBody = main.slice(cleanupIdx, cleanupIdx + 1600);
assert(/env\?\.partialPath, env\?\.spillPath/.test(cleanupBody), 'cleanup must cover partialPath AND spillPath');
assert(/path\.relative\(artifactRoot, rp\)/.test(cleanupBody) && /rel\.startsWith\('\.\.'\)/.test(cleanupBody) && /path\.isAbsolute\(rel\)/.test(cleanupBody),
  'cleanup must traversal-guard: only files resolving INSIDE userData/subagent-output/ may ever be unlinked');

                                                                            
for (const f of ['scripts/check-subagent-wake.mjs']) {
  const s = read(f);
  for (const ch of s) {
    const c = ch.codePointAt(0);
    assert(c !== 0x2014 && c !== 0x2013, `${f} must not contain em/en dashes`);
  }
}

console.log('check-subagent-wake OK: wake store wired (terminal envelopes + durable continuation receipts), Codex turn-end wake present, explicit physical recovery + retry pump armed');
