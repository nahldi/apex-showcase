                                                                                       
  
                                                                                       
                                                                                         
                                                                                         
                                                                                     
                                                                                        
                                                                                     
  
                                                                                      
                                                                                             
                                                                                             
                                                                                          
                                                                                       
                                                                                   
  
                                                                                         
                                                                                        
                                                                                            
import fs from 'node:fs';

const fail = (m) => { console.error('check-elxr-wake-rest: FAIL - ' + m); process.exit(1); };
const main = fs.readFileSync('electron/main.ts', 'utf8');
const need = (re, m) => { if (!(re instanceof RegExp ? re.test(main) : main.includes(re))) fail(m); };

                                                                                         
need(/const elxrResting = new Set<string>\(\)/, 'elxrResting Set must exist (armed-but-quiet state)');
need(/const ELXR_IDLE_CONCLUSION_RE = \//, 'ELXR_IDLE_CONCLUSION_RE (idle-conclusion detector) must exist');
need(/function clearElxrResting\(sid: string\): void \{[\s\S]{0,160}elxrResting\.delete\(sid\); elxrIdleContinues\.delete\(sid\);/, 'clearElxrResting must clear resting AND reset the idle backoff');

                                                                                          
need(/function elxrConcludesIdle\(text: string\): boolean \{/, 'elxrConcludesIdle helper must exist (conclusion-scoped idle test)');
need(/function elxrConcludesIdle\(text: string\): boolean \{[\s\S]{0,400}\.slice\(-400\)[\s\S]{0,120}ELXR_IDLE_CONCLUSION_RE\.test\(conclusion\)/, 'elxrConcludesIdle must test only the last paragraph / last ~400 chars');

                                                                                      
                                                                                    
                                                                                    
need(/const concludesIdle = elxrConcludesIdle\(lastAssistantText \|\| ''\);/, 'turn-end kick must test the CONCLUSION (elxrConcludesIdle), not the whole reply');
need(/if \(concludesIdle\) \{\s*elxrResting\.add\(keepSid\);/, 'an idle conclusion must SET resting instead of kicking keep-working');
{
  const start = main.indexOf("const concludesIdle = elxrConcludesIdle(lastAssistantText || '');");
  const turnEnd = start >= 0 ? main.slice(start, start + 1250) : '';
  const validateStateAwareTurnEnd = (body) => {
    const errors = [];
    if (!/const activeWorkerCount = \[\.\.\.subagentJobs\.values\(\)\]\.filter\([\s\S]{0,180}?job\.parentSessionId === keepSid && job\.status === 'running'[\s\S]{0,80}?\)\.length;/.test(body)) {
      errors.push('stateIdle must count running workers for this parent');
    }
    if (!/const stateIdle = activeWorkerCount === 0 && !hasFreshResumableDurableResults\(keepSid\);/.test(body)) {
      errors.push('stateIdle must mean zero running workers AND no fresh resumable result');
    }
    if (!/if \(concludesIdle\) \{[\s\S]{0,120}?elxrResting\.add\(keepSid\);[\s\S]{0,120}?\} else \{/.test(body)) {
      errors.push('an idle conclusion must enter resting');
    }
    if (!/if \(stateIdle\) \{\s*elxrResting\.add\(keepSid\);[\s\S]{0,100}?elxrIdleContinues\.delete\(keepSid\);[\s\S]{0,80}?\}/.test(body)) {
      errors.push('wording-nonidle but state-idle must rest and clear idle backoff');
    }
    if (!/else \{\s*elxrResting\.delete\(keepSid\);\s*scheduleParentAutoResume\(keepSid, \{ delayMs: 1500 \}\);\s*\}/.test(body)) {
      errors.push('real worker/result work must clear resting and schedule keep-working');
    }
    if (/elxrWorkMandate\.delete/.test(body)) {
      errors.push('resting must NOT delete the mandate (mandate stays armed)');
    }
    return errors;
  };
  for (const error of validateStateAwareTurnEnd(turnEnd)) fail(error);

  const mutant = (label, from, to, expected) => {
    const changed = turnEnd.replace(from, to);
    if (changed === turnEnd) fail(`stateIdle mutation anchor stale: ${label}`);
    if (!validateStateAwareTurnEnd(changed).some((error) => error.includes(expected))) {
      fail(`stateIdle mutation escaped guard: ${label}`);
    }
  };
  mutant(
    'scheduler removed',
    'scheduleParentAutoResume(keepSid, { delayMs: 1500 });',
    'void keepSid;',
    'schedule keep-working',
  );
  mutant(
    'fresh resumable work misclassified idle',
    'activeWorkerCount === 0 && !hasFreshResumableDurableResults(keepSid)',
    'activeWorkerCount === 0 && hasFreshResumableDurableResults(keepSid)',
    'stateIdle must mean',
  );
  mutant(
    'running worker ignored',
    'activeWorkerCount === 0 && !hasFreshResumableDurableResults(keepSid)',
    'true && !hasFreshResumableDurableResults(keepSid)',
    'stateIdle must mean',
  );
  mutant(
    'stateIdle semantics removed',
    'const stateIdle = activeWorkerCount === 0 && !hasFreshResumableDurableResults(keepSid);',
    'const stateIdle = false;',
    'stateIdle must mean',
  );
}

                                                                                       
                                                        
need(/if \(!elxrWorkMandate\.has\(sid\)\) break;\s*(?:\/\/[^\n]*\n\s*)*if \(elxrResting\.has\(sid\)\) break;/, 'the idle keep-working continuation must NOT inject while resting');
need(/\|\| elxrResting\.has\(sid\)\) break;/, 'the post-backoff re-check must also bail if the session started resting');

                                                                                          
need(/if \(elxrResting\.has\(sid\) && hasFreshResumableDurableResults\(sid\)\) clearElxrResting\(sid\);/, 'a fresh resumable result must clear resting at the top of maybeAutoResumeSession');
                                                                                           
need(/elxrIdleContinues\.delete\(sid\);\s*(?:\/\/[^\n]*\n\s*)*if \(hasFreshResumableDurableResults\(sid\)\) clearElxrResting\(sid\);/, 'the in-loop clear must fire ONLY for a fresh RESUMABLE result (not any note)');

                                                                   
need(/if \(hasWakeWork\) \{\s*(?:\/\/[^\n]*\n\s*)*clearElxrResting\(wakeSid\);/, 'the turn-end worker-wake path must clear resting before resuming');

                                                                                 
need(/operatorHaltedSessions\.delete\(turnPayload\.sessionId\); clearElxrResting\(turnPayload\.sessionId\);/, 'a genuine operator message must clear resting');
                                                  
need(/elxrWorkMandate\.delete\(sid\); elxrIdleContinues\.delete\(sid\); elxrResting\.delete\(sid\);/, 'operatorHaltSession must also clear resting');

                                                                                          
                                                                                        
const reSrc = main.match(/const ELXR_IDLE_CONCLUSION_RE = (\/[\s\S]+?\/i);/);
if (!reSrc) fail('could not extract ELXR_IDLE_CONCLUSION_RE literal for simulation');
// eslint-disable-next-line no-eval
const IDLE = (0, eval)(reSrc[1]);

                                                                            
function concludesIdle(text) {
  const s = (text || '').trim();
  if (!s) return false;
  const paras = s.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const lastPara = paras.length ? paras[paras.length - 1] : s;
  return IDLE.test(lastPara.slice(-400));
}

                                                                                     
const idleReplies = [
  'nothing actionable right now, waiting on responses',
  "we have nothing to submit; I'm waiting on a response from them",
  'No open work at the moment. Standing by.',
  'Blocked on you — I need you to approve the payout before I continue.',
  'STATUS: blocked — nothing for you to do yet',
  'All clean-ready items are gone; nothing clean-ready is pending.',
                                  
  'Everything is submitted. Nothing left to do on my end.',
  'That was the last candidate — no work remains.',
  'Awaiting your decision on the disclosure before I send anything.',
  'Draft is ready; blocked pending your review.',
  'Package is staged — pending your approval to submit.',
  'I have taken this as far as I can; no further action from me for now.',
];
for (const r of idleReplies) if (!concludesIdle(r)) fail('idle conclusion must match (enter resting): ' + JSON.stringify(r));

                                                                         
const midWork = [
  'Finished step 3 (built the guard). Next is step 4: run tsc and the check.',
  'Submitted the torch-export dup. Moving on to the next candidate now.',
  'Draft written; verifying the repro against the oracle next.',
  'Found 2 more leads worth chasing — continuing the hunt.',
];
for (const r of midWork) if (concludesIdle(r)) fail('mid-work reply must NOT match (keeps working): ' + JSON.stringify(r));

                                                                                               
const earlyIdlePhraseButContinuing = [
  "No actionable work in lane A; moving to lane B now.\n\nStarting the lane B scan.",
  "I don't need you to do anything.\n\nContinuing the hunt on the next repo.",
  'Nothing to submit yet from batch 1.\n\nKicking off batch 2 analysis now — several promising leads.',
];
for (const r of earlyIdlePhraseButContinuing) {
  if (concludesIdle(r)) fail('early idle phrase w/ continuing conclusion must NOT rest: ' + JSON.stringify(r));
                                                                                                     
  if (!IDLE.test(r)) fail('sanity: sample must contain an incidental idle phrase somewhere: ' + JSON.stringify(r));
}

                                                                              
function turnEnd(state, { isElxr, mandateArmed, reply }) {
                                                                                
  if (!isElxr || !mandateArmed) return { ...state, kicked: false };                      
  if (concludesIdle(reply)) return { ...state, resting: true, kicked: false };
  return { ...state, resting: false, kicked: true };
}
function idleResume(state, { mandateArmed, freshResumable }) {
                                                                                          
                                                                                         
  let resting = state.resting;
  if (resting && freshResumable) resting = false;
  if (freshResumable) return { resting, injected: true };                                        
  if (!mandateArmed) return { resting, injected: false };
  if (resting) return { resting, injected: false };                                      
  return { resting, injected: true };
}
function loopDeliverNote(state, { freshResumable }) {
                                                                                      
  const resting = freshResumable ? false : state.resting;
  return { resting };
}
const operatorMessage = (state) => ({ ...state, resting: false });                               

                                                                       
let s = turnEnd({ resting: false, kicked: false }, { isElxr: true, mandateArmed: true, reply: idleReplies[0] });
if (!s.resting || s.kicked) fail('sim: idle conclusion must rest and skip the keep-working kick');
if (idleResume(s, { mandateArmed: true, freshResumable: false }).injected) fail('sim: a resting session must NOT idle-wake');

                                                     
s = turnEnd({ resting: false, kicked: false }, { isElxr: true, mandateArmed: true, reply: midWork[0] });
if (s.resting || !s.kicked) fail('sim: a mid-work reply must still kick keep-working');

                                                                           
s = turnEnd({ resting: false, kicked: false }, { isElxr: true, mandateArmed: true, reply: earlyIdlePhraseButContinuing[0] });
if (s.resting || !s.kicked) fail('sim(a): a continuing conclusion (early idle phrase) must still kick keep-working');

                                                                                
s = { resting: true };
const woke = idleResume(s, { mandateArmed: true, freshResumable: true });
if (!woke.injected || woke.resting) fail('sim: a fresh resumable worker result must wake + clear resting');

                                                             
s = loopDeliverNote({ resting: true }, { freshResumable: false });
if (!s.resting) fail('sim(c): a non-resumable delivered note must NOT clear resting');
s = loopDeliverNote({ resting: true }, { freshResumable: true });
if (s.resting) fail('sim(c): a fresh resumable note must clear resting');

                                             
s = operatorMessage({ resting: true });
if (s.resting) fail('sim: a genuine operator message must clear resting');

                                                      
s = turnEnd({ resting: false, kicked: false }, { isElxr: false, mandateArmed: false, reply: idleReplies[0] });
if (s.resting) fail('sim: a non-ELXR session must never enter resting');

console.log('check-elxr-wake-rest: PASS');
