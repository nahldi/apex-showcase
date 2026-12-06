                                 
  
                                                                          
                                                                             
                                                                                
                                                                               
                                             
import fs from 'node:fs';

const fail = (message) => { throw new Error(`check-autoresume-noloop: ${message}`); };
const assert = (condition, message) => { if (!condition) fail(message); };
const read = (path) => fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const types = read('src/types.ts');
const chatPane = read('src/components/ChatPane.tsx');
const app = read('src/App.tsx');
const preload = read('electron/preload.ts');
const mobilePortal = read('electron/mobilePortal.ts');
const mobileApp = read('mobile-portal/web/app.js');

const STATUS_RE = /^\s*STATUS:\s*(complete|blocked)\b/im;
const NON_ACTIONING_LIMIT = 3;
const BLOCKED_STATUS = 'STATUS: blocked - auto-resume stopped after 3 consecutive non-actioning rounds.';
const UNEXECUTED_INTENT_RE = /\b(picking it up now|doing\s+.+\s+now|running tests now|running full verification now|running the full suite before i ship|on it|let me|i(?:'ll| will| am|'m)\s+(?:run|check|verify|do)|going to)\b/i;

                                                                             
                                                                  
const runSequence = (rounds, mutation = {}) => {
  let consecutiveNonActioningRounds = 0;
  let stopped = false;
  let accumulatedProse = '';
  let hasNudged = false;
  const decisions = [];
  const emittedStatuses = [];
  const terminalBubbles = [];

  for (const round of rounds) {
    if (stopped) {
      decisions.push('ignored-after-stop');
      continue;
    }

                                                                                 
    const roundProse = (round.chunks || []).join('');
    accumulatedProse += roundProse;
    const decisionProse = mutation.accumulateDecisionProse ? accumulatedProse : roundProse;
    const terminal = mutation.ignoreTerminalStatus
      ? undefined
      : decisionProse.match(STATUS_RE)?.[1]?.toLowerCase();
    const toolNames = round.toolNames || [];
    const roundHadAction = toolNames.length > 0;

                                                                              
                                                                                
    if (mutation.legacyFenceSuppressesIntent && decisionProse.includes('```') && UNEXECUTED_INTENT_RE.test(roundProse)) {
      stopped = true;
      decisions.push('stop-silent-legacy-fence');
      terminalBubbles.push(roundProse);
      continue;
    }

    if (terminal) {
      stopped = true;
      decisions.push(`stop-${terminal}`);
      emittedStatuses.push(`STATUS: ${terminal}`);
      terminalBubbles.push(mutation.preserveTerminalIntent ? roundProse : `STATUS: ${terminal}`);
      continue;
    }

    if (roundHadAction) {
      if (!mutation.disableActionReset) consecutiveNonActioningRounds = 0;
      decisions.push('continue-action');
      continue;
    }

    consecutiveNonActioningRounds += 1;
    const limit = mutation.disableThreeRoundLimit ? Number.POSITIVE_INFINITY : NON_ACTIONING_LIMIT;
    if (consecutiveNonActioningRounds >= limit) {
      stopped = true;
      decisions.push('stop-blocked-limit');
      emittedStatuses.push(BLOCKED_STATUS);
      terminalBubbles.push(BLOCKED_STATUS);
    } else if (mutation.singleNudgeOnly && hasNudged) {
      stopped = true;
      decisions.push('stop-silent-after-one-nudge');
      terminalBubbles.push(roundProse);
    } else {
      decisions.push('continue-nudge');
      hasNudged = true;
    }
  }

  return { decisions, emittedStatuses, terminalBubbles, consecutiveNonActioningRounds };
};

const cases = [];
const sequence = (name, rounds, decisions, statuses = []) => cases.push({ name, rounds, decisions, statuses });

                                                                        
sequence('three prose-only rounds', [
  { chunks: ['I am checking the first possibility.'] },
  { chunks: ['I am still investigating.'] },
  { chunks: ['I need another pass.'] },
  { chunks: ['This round must never execute.'] },
], ['continue-nudge', 'continue-nudge', 'stop-blocked-limit', 'ignored-after-stop'], [BLOCKED_STATUS]);

                                                      
sequence('tool action resets streak', [
  { chunks: ['First prose-only round.'] },
  { chunks: ['Second prose-only round.'] },
  { chunks: ['Running the check.'], toolNames: ['shell_command'] },
  { chunks: ['New first prose-only round.'] },
  { chunks: ['New second prose-only round.'] },
  { chunks: ['New third prose-only round.'] },
], ['continue-nudge', 'continue-nudge', 'continue-action', 'continue-nudge', 'continue-nudge', 'stop-blocked-limit'], [BLOCKED_STATUS]);

                                                     
sequence('ask_user resets streak', [
  { chunks: ['First prose-only round.'] },
  { chunks: ['Need operator input.'], toolNames: ['ask_user'] },
  { chunks: ['First round after the question.'] },
  { chunks: ['Second round after the question.'] },
  { chunks: ['Third round after the question.'] },
], ['continue-nudge', 'continue-action', 'continue-nudge', 'continue-nudge', 'stop-blocked-limit'], [BLOCKED_STATUS]);

                                                                           
sequence('explicit complete stops once', [
  { chunks: ['Work receipt.\n', 'STATUS: complete'] },
  { chunks: ['STATUS: complete'] },
], ['stop-complete', 'ignored-after-stop'], ['STATUS: complete']);
sequence('explicit blocked stops once', [
  { chunks: ['Cannot continue without credentials.\nSTATUS: blocked'] },
  { chunks: ['STATUS: blocked'] },
], ['stop-blocked', 'ignored-after-stop'], ['STATUS: blocked']);

                                                                            
sequence('round prose is isolated', [
  { chunks: ['STATUS: not-terminal; continuing investigation.'] },
  { chunks: ['STATUS: complete'] },
], ['continue-nudge', 'stop-complete'], ['STATUS: complete']);

                                                                             
                                                                              
sequence('earlier fence cannot suppress current intent', [
  { chunks: ['Earlier receipt:\n```\nnpx tsc -b\nexit 0\n```'], toolNames: ['shell_command'] },
  { chunks: ['running the full suite before I ship'] },
], ['continue-action', 'continue-nudge']);

                                                                             
                                                                   
for (const phrase of [
  'picking it up now',
  'doing X now',
  'running tests now',
  'running full verification now',
  'on it',
]) {
  sequence(`exact intent phrase: ${phrase}`, [{ chunks: [phrase] }], ['continue-nudge']);
}

                                                                             
                                                                
sequence('intent action second intent nudges again', [
  { chunks: ['picking it up now'] },
  { chunks: ['running tests now'], toolNames: ['shell_command'] },
  { chunks: ['running full verification now'] },
], ['continue-nudge', 'continue-action', 'continue-nudge']);

                                                                             
                                                                
sequence('terminal bubble cannot expose intent', [
  { chunks: ['running tests now\nSTATUS: complete'] },
  { chunks: ['This round must never execute.'] },
], ['stop-complete', 'ignored-after-stop'], ['STATUS: complete']);

const verifySequenceContract = (mutation = {}) => {
  for (const c of cases) {
    const actual = runSequence(c.rounds, mutation);
    assert(JSON.stringify(actual.decisions) === JSON.stringify(c.decisions),
      `${c.name}: decisions ${JSON.stringify(actual.decisions)} != ${JSON.stringify(c.decisions)}`);
    assert(JSON.stringify(actual.emittedStatuses) === JSON.stringify(c.statuses),
      `${c.name}: statuses ${JSON.stringify(actual.emittedStatuses)} != ${JSON.stringify(c.statuses)}`);
    for (const bubble of actual.terminalBubbles) {
      assert(!UNEXECUTED_INTENT_RE.test(bubble),
        `${c.name}: terminal bubble exposes unexecuted intent: ${JSON.stringify(bubble)}`);
    }
  }
};

verifySequenceContract();

                                                                             
                                                                  
const mustRejectMutation = (name, mutation) => {
  let rejected = false;
  try { verifySequenceContract(mutation); } catch { rejected = true; }
  assert(rejected, `teeth-negative survived: ${name}`);
};
mustRejectMutation('accumulated prose + legacy fenced-receipt suppression', {
  accumulateDecisionProse: true,
  legacyFenceSuppressesIntent: true,
});
mustRejectMutation('action no longer resets counter', { disableActionReset: true });
mustRejectMutation('single resume-global nudge', { singleNudgeOnly: true });
mustRejectMutation('three-round bound disabled', { disableThreeRoundLimit: true });
mustRejectMutation('explicit terminal status ignored', { ignoreTerminalStatus: true });
mustRejectMutation('terminal bubble preserves unexecuted intent', { preserveTerminalIntent: true });

                                                                           
                                                                               
const CURRENT_BEHAVIOR_EPOCH = 1;
const epochNeedsTransition = (epoch, mutation = {}) => mutation.nonMonotonic
  ? Number(epoch || 0) !== CURRENT_BEHAVIOR_EPOCH
  : Number(epoch || 0) < CURRENT_BEHAVIOR_EPOCH;
assert(epochNeedsTransition(undefined), 'missing legacy epoch must transition');
assert(!epochNeedsTransition(CURRENT_BEHAVIOR_EPOCH), 'current epoch must be a no-op');
assert(!epochNeedsTransition(CURRENT_BEHAVIOR_EPOCH + 1), 'future epoch must be a no-op');
assert(epochNeedsTransition(CURRENT_BEHAVIOR_EPOCH + 1, { nonMonotonic: true }),
  'future-epoch teeth mutant must demonstrate the rejected downgrade');

                                                                           
                                                         
const headlessInitialMessages = (raw, transitioned, mutation = {}) =>
  (mutation.routeRawMessages ? raw : transitioned).slice();
const rawHeadless = [{ role: 'user', content: 'worker result' }];
const transitionedHeadless = [{ role: 'user', content: '<agent_behavior_transition>worker result' }];
assert(headlessInitialMessages(rawHeadless, transitionedHeadless)[0].content.startsWith('<agent_behavior_transition>'),
  'headless loop must route transitioned messages');
assert(!headlessInitialMessages(rawHeadless, transitionedHeadless, { routeRawMessages: true })[0].content.startsWith('<agent_behavior_transition>'),
  'headless-routing teeth mutant must demonstrate the bypass');

const needMain = (re, message) => { if (!re.test(main)) fail(message); };

                                                                            
                                                                
needMain(/let roundProse = '';/,
  'maybeAutoResumeSession must declare roundProse');
needMain(/while \(rounds\+\+ < RESUME_MAX_ROUNDS\) \{[\s\S]{0,2400}?roundProse = '';\s*\n\s*const roundStartResumedProse = resumedProse;\s*\n\s*const roundStartResumedThinking = resumedThinking;\s*\n\s*const roundStartResumedHadThinking = resumedHadThinking;\s*\n\s*const roundStartPhoneStreamed = phoneStreamed;\s*\n\s*const \{ stopReason, finalContent, modelUsed \} = await callClaudeStream\(/,
  'roundProse and cumulative projection snapshots must precede every callClaudeStream round');
needMain(/kind === 'reset'[\s\S]{0,420}?roundProse = ''/,
  'provider reset events must reset roundProse');
needMain(/kind === 'chunk'[\s\S]{0,320}?roundProse = appendBoundedRoundText\(roundProse, t, AUTO_RESUME_ROUND_CAP\)/,
  'provider chunks must append to bounded roundProse');
needMain(/kind === 'chunk'[\s\S]{0,420}?resumedProse = appendBoundedRoundText\(resumedProse, t, AUTO_RESUME_PROSE_CAP\)/,
  'provider chunks must continue accumulating bounded resumedProse for the visible transcript');

                                                                            
                                                          
needMain(/let consecutiveNonActioningRounds = 0;/,
  'maybeAutoResumeSession must declare consecutiveNonActioningRounds');
if (/\blet intentNudged = false;/.test(main))
  fail('the single intentNudged boolean must be replaced by the consecutive-round state machine');
needMain(/(?:const|let) roundHadAction\s*=/,
  'production must classify whether the current round performed an action');
needMain(/roundHadAction[\s\S]{0,500}?consecutiveNonActioningRounds = 0/,
  'a tool action (including ask_user) must reset the non-actioning streak');
needMain(/consecutiveNonActioningRounds\s*\+\+/,
  'a non-actioning round must increment the streak');
needMain(/consecutiveNonActioningRounds\s*>=\s*(?:AUTO_RESUME_)?NON_ACTIONING(?:_ROUND)?_LIMIT/,
  'the third consecutive non-actioning round must enter the bounded terminal branch');
needMain(/(?:AUTO_RESUME_)?NON_ACTIONING(?:_ROUND)?_LIMIT\s*=\s*3/,
  'the non-actioning round limit must remain exactly three');

                                                                              
                                                  
needMain(/STATUS:\\s\*[^\n]{0,80}complete/i,
  'production must parse explicit STATUS: complete markers');
needMain(/STATUS:\\s\*[^\n]{0,80}blocked/i,
  'production must parse explicit STATUS: blocked markers');
needMain(/STATUS: blocked - auto-resume stopped after 3 consecutive non-actioning rounds\./,
  'the bounded fallback must emit the deterministic blocked status');

                                                                          
                                                           
needMain(/Do NOT end this turn on a STATEMENT OF INTENT/,
  'non-ELXR resume instruction must still forbid intent-only stops');
needMain(/DO it with tool calls in THIS turn before yielding/,
  'non-ELXR resume instruction must still demand action in this turn');
needMain(/Incorporate these updates and KEEP WORKING; do not stop or ask, just continue the loop\./,
  'the ELXR incorporate-and-keep-working arm must remain untouched');
needMain(/function hasFreshPendingAgentNotes[\s\S]{0,420}?resumableIndexes\.length > 0/,
  'pending-note continuation must require a freshness-approved resumable entry');
needMain(/function hasFreshResumableDurableResults[\s\S]{0,900}?resumableIndexes[\s\S]{0,500}?canAutoResume/,
  'headless auto-resume must require a freshness-approved durable entry');
{
  const pendingFreshnessMutant = main.replace(
    'return queued.length > 0 && planQueuedAgentNoteConsumption(queued).resumableIndexes.length > 0;',
    'return queued.length > 0;',
  );
  assert(pendingFreshnessMutant !== main,
    'pending freshness mutation anchor must remain live');
  assert(!/function hasFreshPendingAgentNotes[\s\S]{0,420}?resumableIndexes\.length > 0/.test(pendingFreshnessMutant),
    'pending freshness mutation must be killed');
  const durableFreshnessMutant = main.replace(
    'return canAutoResume(arr.filter((r) =>',
    'return true || canAutoResume(arr.filter((r) =>',
  );
  assert(durableFreshnessMutant !== main,
    'durable freshness mutation anchor must remain live');
  assert(!/function hasFreshResumableDurableResults[\s\S]{0,900}?return canAutoResume/.test(durableFreshnessMutant),
    'durable freshness mutation must be killed');
}
needMain(/\[KEEP WORKING\. The operator told you to work and has NOT told you to stop, so you do NOT stop and you do NOT ask\./,
  'the ELXR KEEP WORKING no-notes instruction must remain untouched');

                                                                           
                                                                             
                                                                          
assert(/export const AGENT_BEHAVIOR_EPOCH\s*=\s*\d+/.test(types),
  'shared AGENT_BEHAVIOR_EPOCH constant missing');
assert(/behaviorEpoch\?: number;/.test(types),
  'Session must persist behaviorEpoch');
needMain(/function withAgentBehaviorTransition[\s\S]{0,260}?if \(!agentBehaviorEpochMismatch\(payload\)\) return payload;/,
  'current-epoch payload must remain byte-identical by identity');
needMain(/function agentBehaviorEpochMismatch[\s\S]{0,160}?Number\(payload\.behaviorEpoch \|\| 0\) < AGENT_BEHAVIOR_EPOCH/,
  'only stale epochs may transition');
needMain(/const needsBehaviorEpochTransition = Number\(\(meta as any\)\.behaviorEpoch \|\| 0\) < AGENT_BEHAVIOR_EPOCH/,
  'headless persistence acknowledgment must also be stale-only');
if (/behaviorEpoch \|\| 0\) !== AGENT_BEHAVIOR_EPOCH/.test(main))
  fail('future epochs must never be downgraded by a non-monotonic comparison');
needMain(/agent_behavior_transition[\s\S]{0,700}?STATUS: complete[\s\S]{0,120}?STATUS: blocked/,
  'stale sessions must receive the current actioning transition');
needMain(/let loopMessages:[\s\S]{0,180}?=\s*pruneRetainedMessages\(payload\.messages\.slice\(\)\);/,
  'headless first round must consume and immediately bound the transitioned payload projection');
needMain(/function sanitizeLegacyToolHeadingProjection[\s\S]{0,900}?stripEchoedToolActivity/,
  'stale transition sanitizer must strip known legacy heading echoes');
needMain(/messages: sanitizeLegacyToolHeadingProjection\(payload\.messages\)/,
  'stale transition must sanitize the API-bound message projection');
needMain(/needsBehaviorEpochTransition[\s\S]{0,900}?acknowledgeAgentBehaviorEpoch/,
  'a successful provider round must acknowledge the behavior epoch');
                                                                                 
                                                                                   
                                                                                   
                                                                                  
needMain(/const provider = providerForPayloadMain\(payload\);[\s\S]{0,600}?const needsBehaviorEpochTransition = provider === 'openai' && agentBehaviorEpochMismatch\(payload\);\s*\n\s*if \(needsBehaviorEpochTransition\) payload = withAgentBehaviorTransition\(payload\);/,
  'interactive behavior-epoch transition must be provider-gated to openai AFTER providerForPayloadMain');
{
                                                                               
                                                                                  
                                       
  const reassigns = main.match(/^.*[^.\w]withAgentBehaviorTransition\(payload\).*$/gm) || [];
  assert(reassigns.length >= 1, 'interactive withAgentBehaviorTransition(payload) call site missing');
  for (const line of reassigns) {
    assert(/if \(needsBehaviorEpochTransition\) payload = withAgentBehaviorTransition\(payload\);/.test(line),
      `interactive withAgentBehaviorTransition(payload) must be gated on needsBehaviorEpochTransition (=== 'openai'): ${line.trim()}`);
  }
}
needMain(/claude:behavior-epoch[\s\S]{0,160}?AGENT_BEHAVIOR_EPOCH/,
  'epoch acknowledgment must broadcast the shared current epoch');
assert(/onBehaviorEpoch[\s\S]{0,240}?claude:behavior-epoch/.test(preload),
  'preload must expose the successful epoch acknowledgment');
assert(/onBehaviorEpoch[\s\S]{0,420}?updateSession\(sessionId, \{ behaviorEpoch: epoch \}\)/.test(app),
  'renderer must persist the acknowledged epoch on the target session');

                                                                           
                                                                                 
             
const projectionStart = chatPane.indexOf('const apiMessages = providerProjectionMessages');
const projectionEnd = chatPane.indexOf('const augmentedSystem =', projectionStart);
assert(projectionStart >= 0 && projectionEnd > projectionStart, 'ChatPane API projection bounds missing');
assert(!chatPane.slice(projectionStart, projectionEnd).includes('stripEchoedToolActivity('),
  'normal current-epoch ChatPane projection must remain byte-identical');
assert(/behaviorEpoch:\s*fresh\.behaviorEpoch/.test(chatPane),
  'renderer must send the persisted behavior epoch with the request');
needMain(/replaceForBehaviorEpoch\s*=\s*!!threadId && agentBehaviorEpochMismatch\(payload\)/,
  'epoch-mismatched Codex sessions must force thread replacement');
needMain(/replaceForProviderSwitch \|\| replaceForBehaviorEpoch \|\| replaceForInputSanitizeEpoch \|\| replaceForHostBehaviorEpoch \|\| replaceForActiveSkills \|\| replaceForRewind[\s\S]{0,260}?parentCodexThreadId: threadId/,
  'provider, behavior, input-sanitizer, host-behavior, active-skill, and rewind replacements must link the prior Codex thread as parent');
needMain(/const recent = prior\.slice\(-30\);[\s\S]{0,500}?text\.length > 4_000/,
  'linked rollover transcript must remain bounded');

                                                                                 
                                                                         
                                         
assert(/forwardResumedTurn\([\s\S]{0,500}?t:\s*'resumed\.turn'[\s\S]{0,240}?turnId:\s*requestId[\s\S]{0,120}?msgId:\s*requestId/.test(mobilePortal),
  'MobilePortal must forward resumed.turn frames with one stable turn/message id');
needMain(/notifySessionUpdated\(sid, \{ streaming: true, turnId: requestId \}\)[\s\S]{0,240}?forwardResumedTurn\(sid, 'start', requestId/,
  'headless resume must publish authoritative streaming true before its start frame');
needMain(/kind === 'chunk'[\s\S]{0,600}?forwardResumedTurn\(sid, 'chunk', requestId, t\)/,
  'headless resume chunks must stream through MobilePortal');
needMain(/forwardResumedTurn\(sid, 'done', requestId, text[\s\S]{0,320}?notifySessionUpdated\(sid, \{[\s\S]{0,120}?streaming: false,[\s\S]{0,80}?turnId: requestId/,
  'headless resume must send done then authoritative streaming false');
assert(/relay\.on\('resumed\.turn'[\s\S]{0,900}?f\.phase === 'start'[\s\S]{0,500}?f\.phase === 'chunk'[\s\S]{0,500}?f\.phase === 'done'/.test(mobileApp),
  'phone must handle resumed.turn start, chunk, and done phases');

console.log('check-autoresume-noloop OK: round-local sequence state machine, action resets, explicit terminal statuses, three-round blocked bound, stale-only behavior epoch migration, transitioned headless routing, sanitized linked rollover, stable-id mobile resume streaming, and ELXR invariants verified');
