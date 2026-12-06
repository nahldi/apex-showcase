#!/usr/bin/env node
   
                                                                                 
                                   
  
                                                                               
                                                                          
                                                                               
                                                                           
                                                                                 
                                                                              
                                                                     
  
                                                                                     
                                                                              
                                                                         
                                                                      
                                                                              
                                                                                  
                                                                          
                                                                                  
                                                                             
                                                                     
                                                                               
                                                                                
                                                                          
                                                                               
                                                                                
   
import { readFileSync } from 'node:fs';

const norm = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const main = norm('electron/main.ts');
const app = norm('src/App.tsx');
const phone = norm('mobile-portal/web/app.js');

let failures = 0;
const fail = (msg) => { failures++; console.error('FAIL: ' + msg); };
const ok = (msg) => console.log('  ok: ' + msg);

                                                                                                                       
function extractStrip(src, tsMode, where) {
  const reM = src.match(/const WORKER_CONTROL_LINE_RE = (\/[^\n]+\/i);/);
  const fnM = tsMode
    ? src.match(/function stripWorkerControlLines\(text: string\): string \{([\s\S]*?)\n\}/)
    : src.match(/function stripWorkerControlLines\(text\) \{([\s\S]*?)\n\}/);
  if (!reM || !fnM) { fail(`${where}: WORKER_CONTROL_LINE_RE / stripWorkerControlLines missing (sanitizer removed = status-leak bug returns)`); return null; }
  try {
    return (0, eval)(`(() => { const WORKER_CONTROL_LINE_RE = ${reM[1]};\nfunction stripWorkerControlLines(text) {${fnM[1]}\n}\nreturn stripWorkerControlLines; })()`);
  } catch (e) { fail(`${where}: sanitizer failed to evaluate: ${e.message}`); return null; }
}

const BLOCKED_STATUS = 'STATUS: blocked - auto-resume stopped after 3 consecutive non-actioning rounds.';
function runSanitizerTests(strip, where) {
  if (!strip) return;
  const mustErase = [
    'STATUS: blocked',
    'STATUS: complete',
    '  STATUS: blocked  ',
    BLOCKED_STATUS,
    '(auto-continued from background workers)',
    '_(auto-continued from background workers)_',
    'STATUS: complete\nSTATUS: blocked',
  ];
  for (const t of mustErase) {
    if (strip(t).trim() !== '') fail(`${where}: control text survived the sanitizer and would render as a chat bubble: ${JSON.stringify(t)}`);
  }
                                                                               
  const mixed = strip('I finished the audit.\nSTATUS: complete\nTwo findings were filed.');
  if (!/I finished the audit\./.test(mixed) || !/Two findings were filed\./.test(mixed)) fail(`${where}: sanitizer over-stripped genuine prose`);
  if (/STATUS:/.test(mixed)) fail(`${where}: embedded STATUS: control line leaked through the sanitizer`);
                                                            
  const prose = 'The build status: blocked pipelines were retried.\nSet STATUS handling later.';
  if (strip(prose).trim() !== prose.trim()) fail(`${where}: sanitizer false-positived on prose that merely mentions status`);
  ok(`${where}: sanitizer functional tests (erases control text, keeps prose)`);
}
runSanitizerTests(extractStrip(main, true, 'main.ts'), 'main.ts');

                                                                                                                                
const resumeStart = main.indexOf('async function maybeAutoResumeSession');
const resumeEnd = resumeStart >= 0 ? main.indexOf('\nfunction ', resumeStart + 10) : -1;
const resume = resumeStart >= 0 && resumeEnd > resumeStart ? main.slice(resumeStart, resumeEnd) : '';
if (!resume) fail('main.ts: could not slice maybeAutoResumeSession');

                                                                    
if (/resumedProse = `STATUS: \$\{terminalStatus\}`/.test(resume)) fail('main.ts: terminal STATUS marker is assigned to resumedProse again — the literal "STATUS: blocked" bubble bug is BACK');
if (/resumedProse = AUTO_RESUME_BLOCKED_STATUS;/.test(resume)) fail('main.ts: AUTO_RESUME_BLOCKED_STATUS is assigned to resumedProse again — the control-text bubble bug is BACK');
if (/const text = resumedProse\.trim\(\);/.test(resume)) fail('main.ts: an emit site reads raw resumedProse.trim() — resumed-turn text is no longer sanitized');
                                                                               
                                                                       
if (!/const text = ac\.signal\.aborted \? '' : sanitizeContinuationProse\(resumedProse\);/.test(resume))
  fail('main.ts: resumed prose is not sanitized before durable receipt persistence');
if (!/commitContinuationReceipt\(\{[\s\S]{0,500}?text,[\s\S]{0,200}?disposition: text \? 'append' : 'no-bubble'/.test(resume))
  fail('main.ts: sanitized prose must become an explicit append/no-bubble continuation receipt');
function validateReceiptNudge(body) {
  const errors = [];
  if (!/if \(continuationReceipt\)\s*(?:\{\s*)?nudgeContinuationReceipt\(continuationReceipt\);/.test(body)) {
    errors.push('renderer nudge must be gated on and reference the durable receipt');
  }
  if (/nudgeContinuationReceipt\([^)]*resumedProse/.test(body)) {
    errors.push('renderer nudge must never carry raw resumed prose');
  }
  return errors;
}
for (const error of validateReceiptNudge(resume)) fail(`main.ts: ${error}`);
{
  const mutants = [
    [
      'receipt gate removed',
      'if (continuationReceipt) {',
      'if (true) {',
      'gated on and reference',
    ],
    [
      'raw prose substituted',
      'nudgeContinuationReceipt(continuationReceipt);',
      'nudgeContinuationReceipt(resumedProse);',
      'gated on and reference',
    ],
  ];
  for (const [label, from, to, expected] of mutants) {
    const changed = resume.replace(from, to);
    if (changed === resume) fail(`main.ts: receipt nudge mutation anchor stale: ${label}`);
    if (!validateReceiptNudge(changed).some((error) => error.includes(expected))) {
      fail(`main.ts: receipt nudge mutation escaped guard: ${label}`);
    }
  }
}
                                                                                          
if (!/phoneStreamed\.trim\(\) !== text\)[\s\S]{0,200}?forwardResumedTurn\(sid, 'reset', requestId\)/.test(resume))
  fail("main.ts: phone done frame no longer resets a bubble whose live-streamed content (e.g. a STATUS: line) differs from the sanitized final text");
if (failures === 0) ok('main.ts: durable continuation receipt is sanitized; raw STATUS assignments gone');

                                                                                                                                     
                                                                           
                                                               
                                                                              
                                                                             
if (!/if \(terminalStatus === 'blocked' && !ac\.signal\.aborted\) \{[\s\S]{0,300}?queueBlockedResumeApproval\(sid, blockedResumeDetail\(roundProse\)\);/.test(resume))
  fail('main.ts: a BLOCKED terminal no longer routes to queueBlockedResumeApproval(blockedResumeDetail(roundProse)) — the blocker (WITH its same-line detail) must reach the orchestrator as an actionable item, not chat');
if (!/queueBlockedResumeApproval\(sid, blockedResumeDetail\(roundProse\) \|\| AUTO_RESUME_BLOCKED_STATUS\);/.test(resume))
  fail('main.ts: the non-actioning-limit blocked path no longer routes to the approval queue');
                                                                                     
if (/queueBlockedResumeApproval\(sid, stripWorkerControlLines\(/.test(resume))
  fail('main.ts: a blocked-approval card is built from bare stripWorkerControlLines(...) again — the detail after "STATUS: blocked - ..." is stripped off the approval card (F0003)');

                                                                          
function extractBlockedDetail(src) {
  const reM = src.match(/const WORKER_CONTROL_LINE_RE = (\/[^\n]+\/i);/);
  const dreM = src.match(/const BLOCKED_DETAIL_RE = (\/[^\n]+\/i);/);
  const stripM = src.match(/function stripWorkerControlLines\(text: string\): string \{([\s\S]*?)\n\}/);
  const fnM = src.match(/function blockedResumeDetail\(text: string\): string \{([\s\S]*?)\n\}/);
  if (!reM || !dreM || !stripM || !fnM) { fail('main.ts: blockedResumeDetail / BLOCKED_DETAIL_RE missing — the same-line blocker detail is no longer recoverable for the approval card (F0003)'); return null; }
  try {
    return (0, eval)(`(() => { const WORKER_CONTROL_LINE_RE = ${reM[1]}; const BLOCKED_DETAIL_RE = ${dreM[1]};\nfunction stripWorkerControlLines(text) {${stripM[1]}\n}\nfunction blockedResumeDetail(text) {${fnM[1]}\n}\nreturn blockedResumeDetail; })()`);
  } catch (e) { fail('main.ts: blockedResumeDetail failed to evaluate: ' + e.message); return null; }
}
const bdetail = extractBlockedDetail(main);
if (bdetail) {
                                              
  const got = bdetail('STATUS: blocked - choose database A or B');
  if (!/choose database A or B/.test(got)) fail('main.ts: same-line blocker detail is STRIPPED from the approval card again (F0003 repro "STATUS: blocked - choose database A or B")');
  if (/STATUS:\s*blocked/i.test(got)) fail('main.ts: the raw control marker leaked into the approval-card detail');
  const both = bdetail('I need a decision from the operator.\nSTATUS: blocked - choose database A or B');
  if (!/I need a decision from the operator\./.test(both) || !/choose database A or B/.test(both)) fail('main.ts: blockedResumeDetail dropped surrounding prose or the same-line detail');
  if (bdetail('STATUS: blocked').trim() !== '' || bdetail('STATUS: blocked.').trim() !== '') fail('main.ts: a BARE STATUS: blocked marker must contribute no detail (the caller no-detail fallback covers it)');
  if (failures === 0) ok('main.ts: blockedResumeDetail preserves same-line blocker detail (functional)');
}

                                                                       
                                                                                 
                                                                                
                                                                              
const qDeclStart = main.indexOf('let blockedApprovalSeq');
const qStart = main.indexOf('function queueBlockedResumeApproval');
const q = qDeclStart >= 0 && qStart > qDeclStart ? main.slice(qDeclStart, qStart + 4500) : '';
if (!q) fail('main.ts: queueBlockedResumeApproval (with its generation-scoped id machinery) missing');
else {
                                                                          
                                                                               
                                                                               
                       
  if (/`agent-blocked-\$\{sid\}`/.test(q)) fail('main.ts: blocked-approval id is the fixed per-session string again — ids get REUSED across blocker generations and a stale approve/deny action can resolve a newer, unrelated blocker (F0004)');
                                                                                
                                                                         
  if (!/agent-blocked-\$\{sid\}-g\$\{\+\+blockedApprovalSeq\}/.test(q)) fail('main.ts: blocked-approval card id is not generation-scoped (session + monotonic instance token)');
  if (!/blockedApprovalLatest\.set\(sid, id\)/.test(q)) fail('main.ts: the latest blocker-card id is not tracked per session — re-block dedupe breaks');
  if (!/const existing = latestId \? approvalQueue\.get\(latestId\) : undefined;/.test(q)) fail('main.ts: pending-card dedupe no longer keys off the tracked latest-card id');
  if (!/existing\.status === 'pending'/.test(q) || !/existing\.preview = preview/.test(q)) fail('main.ts: a re-blocked loop no longer refreshes the existing pending card (stacking returns)');
  if (!/approvalQueue\.set\(id, req\);/.test(q)) fail('main.ts: blocked card never enters the approval queue');
  if (!/approvalWaiters\.set\(id,/.test(q)) fail('main.ts: blocked card has no approve/deny waiter — it is not ACTIONABLE');
  if (!/APPROVED/.test(q) || !/REJECTED/.test(q)) fail('main.ts: approve/deny decisions are not relayed back to the agent');
  if (!/persistDurableAgentResult\(/.test(q)) fail('main.ts: the operator decision is not queued durably for the agent');
  const validateApprovedWake = (body) => {
    const errors = [];
    if (!/if \(decision === 'approved'\)\s*scheduleParentAutoResume\(sid, \{ delayMs: 50 \}\);/.test(body)) {
      errors.push('only an APPROVED blocker may enter the parent scheduler');
    }
    const persistAt = body.indexOf('persistDurableAgentResult(');
    const scheduleAt = body.indexOf("if (decision === 'approved') scheduleParentAutoResume");
    if (!(persistAt >= 0 && scheduleAt > persistAt)) {
      errors.push('the durable operator decision must be queued before its approved wake');
    }
    if (/maybeAutoResumeSession\(sid\)/.test(body)) {
      errors.push('blocked approval must not bypass the parent scheduler');
    }
    return errors;
  };
  for (const error of validateApprovedWake(q)) fail(`main.ts: ${error}`);
  {
    const mutants = [
      [
        'approved gate removed',
        "if (decision === 'approved') scheduleParentAutoResume(sid, { delayMs: 50 });",
        'scheduleParentAutoResume(sid, { delayMs: 50 });',
        'only an APPROVED blocker',
      ],
      [
        'decision inverted',
        "if (decision === 'approved') scheduleParentAutoResume(sid, { delayMs: 50 });",
        "if (decision === 'rejected') scheduleParentAutoResume(sid, { delayMs: 50 });",
        'only an APPROVED blocker',
      ],
      [
        'scheduler bypassed',
        'scheduleParentAutoResume(sid, { delayMs: 50 })',
        'maybeAutoResumeSession(sid)',
        'parent scheduler',
      ],
    ];
    for (const [label, from, to, expected] of mutants) {
      const changed = q.replace(from, to);
      if (changed === q) fail(`main.ts: approved-wake mutation anchor stale: ${label}`);
      if (!validateApprovedWake(changed).some((error) => error.includes(expected))) {
        fail(`main.ts: approved-wake mutation escaped guard: ${label}`);
      }
    }
  }
  if (/claude:resumed-turn/.test(q)) fail('main.ts: queueBlockedResumeApproval emits chat — blockers must never render as chat bubbles');
  if (failures === 0) ok('main.ts: blocked -> deduped, actionable approve/deny approval card (generation-scoped id, detail preserved)');
}
                                                                              
                                                                               
                                                                       
if (!/if \(!a \|\| a\.status !== 'pending'\) return false;/.test(main))
  fail("main.ts: resolveApproval no longer no-ops a missing/non-pending approval id — a stale notification action could resolve or double-resolve a blocker (F0004)");

                                                                                                                       
const receiptStart = app.indexOf('// Durable parent-continuation delivery.');
                                                                         
                                                                               
                                                                              
                                                                            
                                                                              
                                                                               
                                                                                 
                                                                                
                                                                                    
const receiptFlow = receiptStart >= 0 ? app.slice(receiptStart, receiptStart + 6000) : '';
if (!receiptFlow) fail('App.tsx: durable parent-continuation receipt flow missing');
else {
  if (!/if \(!loaded\) return;/.test(receiptFlow)) fail('App.tsx: continuation receipts may be pulled before session hydration');
  if (!/pullContinuationReceipts\(sessionIds\)/.test(receiptFlow)) fail('App.tsx: renderer no longer pulls durable receipts after hydration');
  if (!/addMessageIdempotent\(receipt\.parent\.sessionId/.test(receiptFlow) || !/id: receipt\.messageId/.test(receiptFlow))
    fail('App.tsx: receipt delivery no longer dedupes by the stable messageId');
  if (!/const persisted = await forcePersistNow\(\)/.test(receiptFlow)) fail('App.tsx: receipt append is not followed by a real durable store flush');
  const iFlush = receiptFlow.indexOf('const persisted = await forcePersistNow()');
  const iAck = receiptFlow.indexOf('ackContinuationReceipt(receipt.receiptId)', iFlush);
  if (iFlush < 0 || iAck <= iFlush) fail('App.tsx: append receipt may be ACKed before durable flush confirmation');
  if (/\.endsWith\(/.test(receiptFlow)) fail('App.tsx: loose content-suffix dedupe returned; receipt identity must be stable-id based');
  if (failures === 0) ok('App.tsx: post-hydration pull + stable-id append + durable flush-before-ACK present');
}

                                                                                                                                    
                                                                              
                                                                               
                                                                                  
                                                                  
                                                                               
                                                                              
                                                                                
                                                                            
runSanitizerTests(extractStrip(phone, false, 'mobile-portal app.js'), 'mobile-portal app.js');

function sliceBraced(src, marker, from = 0) {
  const i = src.indexOf(marker, from);
  if (i < 0) return null;
  let depth = 0;
  for (let j = i + marker.length - 1; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}') { depth--; if (depth === 0) return src.slice(i, j + 1); }
  }
  return null;
}

const resumedStart = phone.indexOf("relay.on('resumed.turn'");
const phoneResumed = resumedStart >= 0 ? phone.slice(resumedStart, resumedStart + 9000) : '';

                                                                               
if (/a\.content = \(a\.content \|\| ''\) \+ \(f\.text \|\| ''\);/.test(phoneResumed))
  fail('app.js: raw unfiltered chunk append is back — STATUS: lines render live on the phone');
if (!/a\._raw = appendBoundedResumedRaw\(a\._raw \|\| a\.content \|\| '', f\.text \|\| ''\);\s*\n\s*a\.content = projectStreamingRaw\(a\._raw\);/.test(phoneResumed))
  fail('app.js: chunk path no longer renders the projectStreamingRaw(_raw) projection (F0005 incomplete-line buffering)');
if (!/if \(typeof f\.text === 'string' && f\.text\) a\.content = stripWorkerControlLines\(f\.text\);/.test(phoneResumed))
  fail('app.js: done frame no longer strips control lines');
if (!/else if \(typeof a\._raw === 'string'\) a\.content = stripWorkerControlLines\(a\._raw\);/.test(phoneResumed))
  fail('app.js: done frame without f.text no longer flushes the _raw accumulator — a genuinely-held trailing fragment is lost (or a held control tail lingers)');

                                                                             
const helperEnd = phone.match(/function appendBoundedResumedRaw\(current, addition\) \{[\s\S]*?\n\}/);
const helperStart = phone.indexOf('const WORKER_CONTROL_LINE_RE');
const helpersSrc = (helperEnd && helperStart >= 0)
  ? phone.slice(helperStart, phone.indexOf(helperEnd[0]) + helperEnd[0].length) : null;
const chunkStmt = sliceBraced(phone, "if (f.phase === 'chunk') {", resumedStart);
const doneStmt = sliceBraced(phone, "if (f.phase === 'done') {", resumedStart);
if (!helpersSrc || !chunkStmt || !doneStmt) {
  fail('app.js: could not extract projectStreamingRaw helpers / chunk block / done block — F0005 buffering code is missing or restructured');
} else {
                                                                               
                                                                                
  if (/a\.content = stripWorkerControlLines\(a\._raw\);/.test(chunkStmt))
    fail('app.js: chunk path renders stripWorkerControlLines(a._raw) directly again — a SPLIT control line ("STATUS: blo"/"cked") transiently paints on the phone (F0005)');
  const phoneHarness = (() => {
    try {
      const runChunk = new Function('f', 'isFinalizedTurn', 'bubble', 'renderThreadIncremental',
        helpersSrc + '\n' + chunkStmt);
      const runDone = new Function('f', 'state', 'assistantMessageById', 'replaceMessages', 'markTurnFinalized', 'setComposerStreaming', 'hasPendingTurn', 'renderThread',
        helpersSrc + '\n' + doneStmt);
      return (chunks, withDone) => {
        const a = { role: 'assistant', id: 'm1', content: '', _raw: '' };
        const paints = [];
        for (const text of chunks) {
          runChunk({ phase: 'chunk', msgId: 'm1', turnId: 't1', text }, () => false, () => a, (b) => paints.push(String(b.content)));
        }
        let kept = true;
        if (withDone) {
          const state = { messages: [a], activeTurnId: 't1', streaming: true, finalizedTurnIds: new Set() };
          runDone({ phase: 'done', msgId: 'm1', turnId: 't1' }, state, (id) => (id === 'm1' ? a : null), (arr) => { state.messages = arr; }, () => {}, () => {}, () => false, () => {});
          kept = state.messages.includes(a);
        }
        return { paints, final: String(a.content), kept };
      };
    } catch (e) { fail('app.js: extracted phone chunk/done harness failed to evaluate: ' + e.message); return null; }
  })();
  if (phoneHarness) {
                                                                                               
    let r = phoneHarness(['STATUS: blo', 'cked'], true);
    for (const p of r.paints) if (p.trim() !== '') fail(`app.js F0005 repro: split control line transiently painted on the phone: ${JSON.stringify(p)}`);
    if (/STATUS/i.test(r.final) || r.kept) fail('app.js F0005 repro: bare split "STATUS: blocked" survived done (content or bubble kept)');
                                                                                              
    r = phoneHarness(['STATUS: blocked - choose data', 'base A or B\nDone.'], false);
    for (const p of r.paints) if (/STATUS|choose|base A/i.test(p)) fail(`app.js F0005: split blocker-detail line painted as chat prose: ${JSON.stringify(p)}`);
    if (r.final !== 'Done.') fail(`app.js F0005: prose after a completed control line should paint exactly "Done.", got ${JSON.stringify(r.final)}`);
                                                                                     
    r = phoneHarness(['Here is the ', 'plan.'], false);
    if (r.paints[0] !== 'Here is the ') fail(`app.js F0005: normal prose no longer streams immediately (first paint ${JSON.stringify(r.paints[0])})`);
    if (r.final !== 'Here is the plan.') fail('app.js F0005: prose projection corrupted the streamed text');
                                                                                                
    r = phoneHarness(['STATUS'], true);
    if (r.paints.some((p) => p.trim() !== '')) fail('app.js F0005: ambiguous control-prefix tail painted before it completed');
    if (r.final !== 'STATUS' || !r.kept) fail(`app.js F0005: genuine trailing fragment held for F0005 was LOST at done (got ${JSON.stringify(r.final)}, kept=${r.kept})`);
                                                                      
    r = phoneHarness(['STATUS: complete\nAll finished.'], false);
    for (const p of r.paints) if (/STATUS/i.test(p)) fail(`app.js F0005: completed control line painted: ${JSON.stringify(p)}`);
    if (r.final !== 'All finished.') fail(`app.js F0005: prose after stripped control line wrong: ${JSON.stringify(r.final)}`);
  }
}
if (failures === 0) ok('app.js: phone strips control lines on chunk + done, and F0005 split-chunk buffering holds (production harness)');

                                                                                                                                          
                                                                                
                                                                              
                                                                              
                                                                           
                                                                                
                                                                                
                                                                    
{
  const fnM = main.match(/function isSuppressedApprovalPing\(note: string\): boolean \{([\s\S]*?)\n\}/);
  if (!fnM) fail('main.ts: isSuppressedApprovalPing missing (bypass-ping chat flood returns)');
  else {
    let pred = null;
    try { pred = (0, eval)(`(function isSuppressedApprovalPing(note) {${fnM[1]}\n})`); }
    catch (e) { fail(`main.ts: isSuppressedApprovalPing failed to evaluate: ${e.message}`); }
    if (pred) {
      const bypassPing =
        '[action-approval] Worker "researcher" attempted a Tier-2 bash action: run a shell command. ' +
        'Decision: bypass-auto-allow (operator delegated; agent-approved without verifier). Awareness only — no action needed.';
      if (!pred(bypassPing)) fail('main.ts: isSuppressedApprovalPing must suppress the per-command bypass-auto-allow ping');
                                                                
      const mustFlow = [
        '[action-approval] Worker "researcher" attempted a Tier-3 bash action: rm -rf. Decision: hard-deny (destructive). Awareness only — no action needed.',
        '[action-approval] Worker "w" attempted a Tier-2 bash action: x. Decision: verifier-deny (unsafe). Awareness only — no action needed.',
        '[action-approval] Worker "w" attempted a Tier-2 bash action: x. Decision: verifier-allow (fine). Awareness only — no action needed.',
        '[action-approval] Worker "w" attempted a Tier-2 bash action: x. Decision: verifier-modify (narrowed). Awareness only — no action needed.',
        '[worker model-fallback] Background sub-agent "lane" (sa1) was rerouted to Opus 4.8.',
        '[worker cap] Sub-agent "lane" hit the runtime cap.',
        'A worker result that merely QUOTES: Decision: bypass-auto-allow inside prose.',
      ];
      for (const n of mustFlow) if (pred(n)) fail(`main.ts: isSuppressedApprovalPing over-suppresses an actionable note: ${JSON.stringify(n.slice(0, 60))}`);
    }
                                                                   
    if (!/function enqueueAgentNote\(requestId: string, text: string\): boolean \{[\s\S]{0,600}isSuppressedApprovalPing\(t\)/.test(main)) {
      fail('main.ts: enqueueAgentNote no longer suppresses bypass-auto-allow pings (live-turn flood returns)');
    }
    if (!/function persistDurableAgentResult\([\s\S]{0,900}isSuppressedApprovalPing\(t\)/.test(main)) {
      fail('main.ts: persistDurableAgentResult no longer suppresses bypass-auto-allow pings (per-command wake-bubble flood returns)');
    }
  }
  if (failures === 0) ok('main.ts: bypass-auto-allow per-command pings suppressed in delivery plumbing; denials/caps/results still flow (functional)');
}

if (failures) { console.error(`\ncheck:worker-status-leak FAILED (${failures})`); process.exit(1); }
console.log('check:worker-status-leak PASS');
