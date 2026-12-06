#!/usr/bin/env node
                                                                                    
                                                                                            
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const snapshot = {
  main: read('electron/main.ts'),
  preload: read('electron/preload.ts'),
  app: read('src/App.tsx'),
  chat: read('src/components/ChatPane.tsx'),
  types: read('src/types.ts'),
  pkg: read('package.json'),
};

                                                                               
                                                      
function functionBody(source, signature) {
  const at = source.indexOf(signature);
  if (at < 0) return null;
  let i = source.indexOf('{', at);
  if (i < 0) return null;
  let depth = 0;
  for (; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  return source.slice(at, i);
}

                                                                             
                                                                             
                                                  

const DELIVERY_LADDER = [
  ['live-turn check', 'codexBridge.isActiveRequest(reqId)'],
  ['live-turn injection', 'codexBridge.injectAgentNoteActiveTurn(reqId, note)'],
  ['injected-wake bookkeeping', 'recordActiveTurnInjectedWake(reqId, note)'],
  ['in-memory enqueue fallback', 'enqueueAgentNote(reqId, note, terminalMetadata'],
  ['durable idle resume (last resort)', 'persistDurableAgentResult(job.parentSessionId, note'],
];

function deliveryOrderFailures(main) {
  const body = functionBody(main, 'async function deliverSubagentResult(job: SubagentJob)');
  if (!body) return ['worker delivery must inject into a live Codex turn before falling back to idle durable resume (deliverSubagentResult not found)'];
  let previous = -1;
  for (const [label, marker] of DELIVERY_LADDER) {
    const at = body.indexOf(marker);
    if (at < 0) return [`worker delivery must inject into a live Codex turn before falling back to idle durable resume (missing step: ${label})`];
    if (at <= previous) return [`worker delivery must inject into a live Codex turn before falling back to idle durable resume (out of order: ${label})`];
    previous = at;
  }
                                                                              
                                                                          
  const gated = (marker) => {
    const at = body.indexOf(marker);
    return at > 0 && /!delivered/.test(body.slice(Math.max(0, at - 400), at));
  };
  if (!gated('enqueueAgentNote(reqId, note, terminalMetadata')) return ['worker delivery must inject into a live Codex turn before falling back to idle durable resume (enqueue fallback is not gated on !delivered)'];
  if (!gated('persistDurableAgentResult(job.parentSessionId, note')) return ['worker delivery must inject into a live Codex turn before falling back to idle durable resume (durable resume is not gated on !delivered)'];
  return [];
}

function validate(s) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  need(/type ResumedTurnPhase =[^;]*'start'[^;]*'tool_use'[^;]*'tool_result'[^;]*'done'[^;]*'error'/.test(s.main),
    'main must define a typed desktop resumed-turn lifecycle');
  need(/emitDesktopResumedTurn\(sid, 'start', requestId\)/.test(s.main),
    'headless resume must announce start before provider work');
  need(/emitDesktopResumedTurn\(sid, 'tool_use', requestId, data\)/.test(s.main),
    'headless resume must surface live tool starts');
  need(/emitDesktopResumedTurn\(sid, 'tool_result', requestId,/.test(s.main),
    'headless resume must surface live tool results');
  need(/emitDesktopResumeTerminal\('error', \{ error/.test(s.main)
    && /emitDesktopResumedTurn\(sid, phase, requestId, data\)/.test(s.main),
    'failed resumes must clear the visible live turn through the one-shot terminal emitter');
  need(/phase: 'done'/.test(s.main) && /receiptId: receipt\.receiptId/.test(s.main),
    'durable receipt nudge must terminate the same request id');

  need(/phase: 'start' \| 'thinking' \| 'tool_use' \| 'tool_result' \| 'done' \| 'error' \| 'reset'/.test(s.preload),
    'preload must expose every resumed-turn phase');
  need(/phase: 'start' \| 'thinking' \| 'tool_use' \| 'tool_result' \| 'done' \| 'error' \| 'reset'/.test(s.types),
    'renderer API type must expose every resumed-turn phase');

  const handlerStart = s.app.indexOf('const offResumed = window.api.claude.onResumedTurn');
  const handlerEnd = s.app.indexOf('const offBehaviorEpoch', handlerStart);
  const handler = handlerStart >= 0 && handlerEnd > handlerStart ? s.app.slice(handlerStart, handlerEnd) : '';
  need(/phase === 'start'/.test(handler)
    && /addMessageIdempotent\(sessionId,/.test(handler)
    && /streaming: true/.test(handler)
    && /phase === 'thinking'[\s\S]{0,180}?appendThinking\(sessionId, requestId, thinkingText\)/.test(handler),
    'desktop start must create one visible message by stable request id and start reasoning only on a thinking signal');
  need(/continuationWakeMarkerId\(requestId\)/.test(handler)
    && /role: 'user'/.test(handler)
    && /wakeMarker: true/.test(handler)
    && /AUTO_WAKE_MARKER_TEXT/.test(handler),
    'desktop start must insert one stable synthetic wake event before the assistant turn');
  need(/streamManager\.register\(sessionId, requestId,/.test(handler)
    && /setStreaming\(sessionId, true\)/.test(handler),
    'desktop start must register a stoppable live session');
  need(/phase === 'tool_use'/.test(handler) && /upsertToolCall\(sessionId, requestId,/.test(handler),
    'desktop tool starts must update the live message');
  need(/phase === 'tool_result'/.test(handler) && /inProgress: false/.test(handler),
    'desktop tool results must settle the live tool chip');
  need(/phase === 'done'/.test(handler)
    && /finalizeMessage\(sessionId, requestId,/.test(handler)
    && /setStreaming\(sessionId, false\)/.test(handler)
    && /streamManager\.unregister\(sessionId, requestId\)/.test(handler),
    'done must finalize text and clear the same live request');
  need(/phase === 'error'/.test(handler) && /reconcileContinuationAttemptError\(sessionId, requestId, message\)/.test(handler),
    'error must reconcile its wake marker and retain one useful assistant error');
  need(/cab:continuation-receipt-nudge/.test(handler),
    'done receipt must still nudge the durable pull and ACK path');

  need(/const reconcileContinuationReceiptMessage =/.test(s.app),
    'durable receipt pull must reconcile an already-persisted live placeholder');
  need(/receipt\.disposition === 'no-bubble'[\s\S]{0,900}reconcileContinuationReceiptMessage\(receipt\.parent\.sessionId, receipt\.messageId, ''\)[\s\S]{0,500}forcePersistNow\(\)/.test(s.app),
    'no-bubble receipt must durably remove a persisted live placeholder before ACK');
  need(/addMessageIdempotent\(receipt\.parent\.sessionId,[\s\S]{0,1400}wakeMarker: true[\s\S]{0,1400}reconcileContinuationReceiptMessage\(receipt\.parent\.sessionId, receipt\.messageId, finalContent\)/.test(s.app),
    'append receipt must recover the wake marker and replace a persisted live placeholder before ACK');
  need(/message\.id !== messageId[\s\S]{0,220}message\.id !== continuationWakeMarkerId\(messageId\)/.test(s.app),
    'no-bubble receipt must remove both the assistant placeholder and its wake marker');
  need(/const finalContent = receiptText;/.test(handler)
    && !/auto-continued from background workers[\s\S]{0,80}\$\{receiptText\}/.test(handler),
    'final wake prose must stay clean instead of embedding a raw markdown provenance prefix');
  need(/if \(isUser && m\.wakeMarker\)/.test(s.chat)
    && /Background work finished/.test(s.chat)
    && /continuing the next step/.test(s.chat),
    'ChatPane must render the synthetic wake as a compact explicit continuation event');
  need(/const legacyAutoContinuePrefix =/.test(s.chat)
    && /m\.autoContinued[\s\S]{0,180}replace\(legacyAutoContinuePrefix, ''\)/.test(s.chat)
    && /stripEchoedToolActivity\(visibleContent\)/.test(s.chat),
    'ChatPane must hide the legacy raw receipt prefix while preserving stored history');
  need(/const hasDurableMessage = receipt\.parent\.kind === 'session'[\s\S]{0,500}receipt\.disposition === 'append' && !hasDurableMessage[\s\S]{0,500}receipt\.disposition === 'no-bubble' && hasDurableMessage/.test(s.main),
    'receipt ACK must prove append presence and no-bubble absence in durable session state');
  need(/"check:auto-wake-turn": "node scripts\/check-auto-wake-turn\.mjs"/.test(s.pkg),
    'package.json must register check:auto-wake-turn');
  need(/function sessionHasLiveTurn\(sessionId: string\): boolean[\s\S]{0,500}streamingSessions\?\.\[sessionId\][\s\S]{0,300}streamManager\.isActive\(sessionId\)[\s\S]{0,300}message\.streaming/.test(s.app),
    'renderer must classify a parent as active from store, stream manager, or live message truth');
  need(/const onWorkerFinished =[\s\S]{0,700}if \(sessionHasLiveTurn\(sessionId\)\) return;[\s\S]{0,500}awaitingIdleWakeJobs/.test(s.app),
    'an active parent completion must never enter the idle wake receipt watcher');
  need(/onSubagentDone[\s\S]{0,900}!sessionHasLiveTurn\(sessionId\)[\s\S]{0,500}cab:continuation-worker-finished/.test(s.app),
    'the pre-hydration completion path must queue idle wake work only when the parent is not active');
  need(/async injectAgentNoteActiveTurn\([\s\S]{0,1900}turn\/steer[\s\S]{0,700}return \{ supported: true, accepted: true \}/.test(s.main),
    'Codex bridge must support a silent additive worker-note injection into the current turn');
                                                                                 
                                                                                 
                                                                                
                                                                               
                                                                               
                                                                                 
                                                                            
                                                                 
  for (const failure of deliveryOrderFailures(s.main)) need(false, failure);
  need(/function ackActiveTurnInjectedWakes\(requestId: string\)[\s\S]{0,900}ackByJobIds\(jobIds\)/.test(s.main)
    && /function finishLiveSessionRequest\([\s\S]{0,450}ackActiveTurnInjectedWakes\(turnPayload\.requestId\)/.test(s.main),
    'an accepted active-turn note must ACK its durable envelope only when that provider turn settles');
  return failures;
}

                                                                                        
const messages = new Map();
let streaming = false;
const apply = (event) => {
  const current = messages.get(event.requestId);
  if (event.phase === 'start') {
    const markerId = `${event.requestId}:wake`;
    if (!messages.has(markerId)) messages.set(markerId, { id: markerId, role: 'user', wakeMarker: true });
    if (!current) messages.set(event.requestId, { id: event.requestId, content: '', streaming: true, tools: new Map() });
    streaming = true;
  } else if (event.phase === 'tool_use') {
    const message = messages.get(event.requestId);
    if (message) message.tools.set(event.data.id, { ...event.data, inProgress: true });
  } else if (event.phase === 'tool_result') {
    const message = messages.get(event.requestId);
    if (message) message.tools.set(event.data.id, { ...message.tools.get(event.data.id), ...event.data, inProgress: false });
  } else if (event.phase === 'done') {
    const message = messages.get(event.requestId);
    if (message) Object.assign(message, { content: event.text, streaming: false });
    streaming = false;
  } else if (event.phase === 'error') {
    const message = messages.get(event.requestId);
    if (message) Object.assign(message, { error: event.error, streaming: false });
    streaming = false;
  }
};
apply({ phase: 'start', requestId: 'resume-1' });
apply({ phase: 'start', requestId: 'resume-1' });
apply({ phase: 'tool_use', requestId: 'resume-1', data: { id: 'tool-1', name: 'grep' } });
apply({ phase: 'tool_result', requestId: 'resume-1', data: { id: 'tool-1', result: 'ok' } });
apply({ phase: 'done', requestId: 'resume-1', text: 'continued' });
apply({ phase: 'done', requestId: 'resume-1', text: 'continued' });
if (messages.size !== 2) throw new Error('duplicate wake did not produce exactly one marker plus one assistant turn');
if (!messages.get('resume-1:wake')?.wakeMarker) throw new Error('wake marker missing from reference lifecycle');
const final = messages.get('resume-1');
if (!final || final.streaming || streaming || final.content !== 'continued') throw new Error('wake did not finalize exact request');
if (final.tools.get('tool-1')?.inProgress !== false) throw new Error('tool result did not settle');

                                                                                  
                                                                                
const wakeModel = { active: true, idleJobs: new Set(), resumedTurns: 0, markers: 0, notices: 0 };
const finishWorker = (jobId) => {
  wakeModel.notices += 1;
  if (wakeModel.active) return;
  wakeModel.idleJobs.add(jobId);
};
finishWorker('active-1');
finishWorker('active-2');
if (wakeModel.idleJobs.size || wakeModel.resumedTurns || wakeModel.markers || wakeModel.notices !== 2) {
  throw new Error('active parent completion created an idle wake or lost its notification');
}
wakeModel.active = false;
finishWorker('idle-1');
finishWorker('idle-2');
if (wakeModel.idleJobs.size) {
  wakeModel.resumedTurns += 1;
  wakeModel.markers += 1;
  wakeModel.idleJobs.clear();
}
if (wakeModel.resumedTurns !== 1 || wakeModel.markers !== 1 || wakeModel.notices !== 4) {
  throw new Error('idle completion batch did not coalesce to one resumed turn and one marker');
}

const failures = validate(snapshot);
if (failures.length) {
  console.error('check-auto-wake-turn: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}

const mutants = [
  ['main', "emitDesktopResumedTurn(sid, 'start', requestId)", 'void requestId'],
  ['main', "emitDesktopResumedTurn(sid, 'tool_use', requestId, data)", 'void data'],
  ['main', "receipt.disposition === 'no-bubble' && hasDurableMessage", "receipt.disposition === 'removed-no-bubble' && hasDurableMessage"],
  ['app', "phase === 'start'", "phase === 'removed-start'"],
  ['app', 'id: continuationWakeMarkerId(requestId)', 'id: requestId'],
  ['app', 'message.id !== continuationWakeMarkerId(messageId)', 'true'],
  ['app', 'streamManager.register(sessionId, requestId,', 'void register(sessionId, requestId,'],
  ['app', "phase === 'done'", "phase === 'removed-done'"],
  ['app', 'if (sessionHasLiveTurn(sessionId)) return;', 'if (false) return;'],
  ['main', 'await codexBridge.injectAgentNoteActiveTurn(reqId, note)', 'Promise.resolve({ supported: true, accepted: false })'],
  ['app', 'const finalContent = receiptText;', 'const finalContent = `_(auto-continued from background workers)_\\n\\n${receiptText}`;'],
  ['app', "reconcileContinuationReceiptMessage(receipt.parent.sessionId, receipt.messageId, '')", 'void receipt.messageId'],
  ['app', 'reconcileContinuationReceiptMessage(receipt.parent.sessionId, receipt.messageId, finalContent)', 'void finalContent'],
  ['chat', 'if (isUser && m.wakeMarker)', 'if (isUser && false)'],
  ['chat', "replace(legacyAutoContinuePrefix, '')", "replace(/never-match/, '')"],
  ['pkg', '"check:auto-wake-turn"', '"check:auto-wake-turn-removed"'],
                                                                             
                                                                          

  ['main', 'if (reqId && parentAddressable && codexBridge.isActiveRequest(reqId)) {', 'if (false) {'],
  ['main', 'recordActiveTurnInjectedWake(reqId, note);', 'void note;'],
  ['main', 'if (!delivered && reqId && parentAddressable) {', 'if (reqId && parentAddressable) {'],
  ['main', 'if (!delivered && parentAddressable && job.parentSessionId) {', 'if (parentAddressable && job.parentSessionId) {'],
];
for (const [file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutant target missing: ${file}:${from}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (validate(mutant).length === 0) throw new Error(`removal mutant survived: ${file}:${from}`);
}

console.log('auto-wake turn contract OK');
