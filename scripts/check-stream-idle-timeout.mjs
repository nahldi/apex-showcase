                                                                                
                                                                                
                                                                                


import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const preload = readFileSync(path.join(root, 'electron/preload.ts'), 'utf8');
const chat = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8');
const types = readFileSync(path.join(root, 'src/types.ts'), 'utf8');

const fail = (msg) => {
  console.error(`check-stream-idle-timeout: FAIL - ${msg}`);
  process.exit(1);
};

                                                  
                                                                                  
                                                                               
if (!/const DEAD_MS\s*=\s*getActingAgent\(\)\s*\?\s*180_000\s*:\s*120_000/.test(main)
  || !/const CONTENT_STALL_MS\s*=\s*getActingAgent\(\)\s*\?\s*900_000\s*:\s*420_000/.test(main)) {
  fail('callClaudeStream must define separate worker/interactive transport and content-stall windows');
}
if (!/Promise\.race\(\[\s*readP\s*,\s*streamIdlePromise\s*\]\)/.test(main)) {
  fail('the SSE read must race reader.read() against streamIdlePromise');
}
if (!/decoder\.decode\(value,\s*\{\s*stream:\s*true\s*\}\);\s*lastAnyByteAt = Date\.now\(\)/.test(main)) {
  fail('every yielded SSE byte chunk must renew the transport-liveness clock');
}
                                                                         
if (!/if \(ev\.type !== 'ping'\) lastStreamActivityAt = Date\.now\(\)/.test(main)) {
  fail('lastStreamActivityAt must reset on real events but NOT on SSE ping keepalives');
}
if (!/midStreamRetryable = deadSilent > DEAD_MS[\s\S]{0,180}connection dropped[\s\S]{0,180}no output for/.test(main)) {
  fail('either liveness branch must arm midStreamRetryable so the existing restart path runs');
}
                                                                              
                                                             
if (!/if \(ac\.signal\.aborted\) throw new Error\('aborted'\)/.test(main)) {
  fail('marker+aborted must throw so it is not treated as a normal completion');
}
                                                               
if (!/void reader\.cancel\(\)\.catch\(\(\) => \{\}\)/.test(main)) {
  fail('reader.cancel() rejection must be swallowed (void reader.cancel().catch)');
}
if (!/if \(streamIdleInterval\) clearInterval\(streamIdleInterval\)/.test(main)) {
  fail('the idle interval must be cleared in the reader finally');
}

                                                              
                                                                         
if (!/const CODEX_IDLE_PROBE_MS\s*=\s*60_000/.test(main)) {
  fail('CodexAppServerBridge must probe liveness after 60s of stream silence');
}
if (!/const CODEX_PROBE_TIMEOUT_MS\s*=\s*10_000/.test(main) || !/const CODEX_MAX_PROBE_FAILURES\s*=\s*2/.test(main)) {
  fail('Codex liveness probes must be bounded and require two failures');
}
if (!/streamLivenessHardLimitMs\('provider',\s*this\.effortForCodexPayload\(payload\)\)/.test(main)) {
  fail('Codex quiet-inference hard ceiling must use the shared effort/phase policy');
}
if (!/lastActivityAt\?\:\s*number/.test(main)) {
  fail('CodexActiveTurn must carry lastActivityAt for the idle guard');
}
if (!/\(active\.toolsInFlight \|\| 0\) <= 0 && Date\.now\(\) - \(active\.lastActivityAt \|\| 0\) > active\.hardIdleMs/.test(main)) {
                                                                                
                                
  if (!/\(active\.toolsInFlight \|\| 0\) <= 0 && checkAt - \(active\.lastActivityAt \|\| 0\) > active\.hardIdleMs/.test(main)) {
    fail('the Codex provider-idle guard must be suspended while a tool is in flight');
  }
}
if (!/startCodexToolLiveness\(active, meta, activityAt\)/.test(main)) {
  fail('item/started must register a finite per-tool liveness clock');
}
if (!/this\.request\([\s\S]{0,100}'thread\/read',[\s\S]{0,120}includeTurns:\s*false[\s\S]{0,80}CODEX_PROBE_TIMEOUT_MS/.test(main)) {
  fail('quiet Codex turns must use a cheap thread/read liveness probe');
}
if (!/active\.emit\('heartbeat',[\s\S]{0,300}hardLimitMs:\s*streamLivenessHardLimitMs\(clock\.phase, clock\.effort\)/.test(main)) {
  fail('a responsive active Codex probe must emit the current phase-specific hard bound');
}
if (!/lastProtocolFrameAt:\s*number/.test(main)
  || !/private noteInboundProtocolFrame\(\)[\s\S]{0,220}active\.lastProtocolFrameAt = at/.test(main)
  || !/private onMessage\(msg: any\) \{\s*this\.noteInboundProtocolFrame\(\)/.test(main)) {
  fail('every inbound Codex protocol frame must renew the transport-only liveness clock');
}
if (!/const transportUnavailable =[\s\S]{0,240}this\.disconnectBridgeForRecovery\(/.test(main)) {
  fail('a confirmed unavailable Codex transport must enter automatic bridge recovery');
}
if (!/liveness control probe delayed; preserving quiet active turn:[\s\S]{0,180}this\.emitHeartbeat\(active\)/.test(main)) {
  fail('failed control probes must preserve a live process and keep the quiet turn observable');
}
function codexActivityResetProblems(source) {
  const handlerStart = source.indexOf('private onMessage(msg: any) {');
  const activityStart = source.indexOf('// Any streaming notification for this turn is a sign of life:', handlerStart);
  const activityEnd = source.indexOf("if (method === 'item/agentMessage/delta')", activityStart);
  if (handlerStart < 0 || activityStart < 0 || activityEnd < 0) {
    return ['Codex activity-notification bounded block is missing'];
  }
  const activity = source.slice(activityStart, activityEnd);
  const clockAt = activity.indexOf('const activityAt = Date.now();');
  const activityAt = activity.indexOf('active.lastActivityAt = activityAt;');
  const resetAt = activity.indexOf('active.probeFailures = 0;');
  return clockAt >= 0 && activityAt > clockAt && resetAt > activityAt
    ? []
    : ['real Codex activity must reset the consecutive probe-failure count in its notification block'];
}
const activityResetProblems = codexActivityResetProblems(main);
if (activityResetProblems.length) fail(activityResetProblems.join('; '));
const activityBlockStart = main.indexOf('// Any streaming notification for this turn is a sign of life:');
const activityBlockEnd = main.indexOf("if (method === 'item/agentMessage/delta')", activityBlockStart);
const activityResetMutant = main.slice(0, activityBlockStart)
  + main.slice(activityBlockStart, activityBlockEnd).replace('active.probeFailures = 0;', '/* probe reset removed */')
  + main.slice(activityBlockEnd);
if (activityResetMutant === main || codexActivityResetProblems(activityResetMutant).length === 0) {
  fail('negative self-test: real-activity probe reset mutant escaped');
}
if (!/if \(this\.child !== exitedChild\) \{[\s\S]{0,240}return;/.test(main)) {
  fail('a stale app-server exit event must not clear its restarted replacement');
}
if (!/turn\/interrupt'[\s\S]{0,220}Codex turn made no streamed progress/.test(main)) {
  fail('the effort-aware hard ceiling must interrupt before rejecting');
}
function codexExactDeadlineProblems(source) {
  const ownerStart = source.indexOf('private scheduleCodexToolDeadline(');
  const ownerEnd = source.indexOf('private startCodexToolLiveness(', ownerStart);
  const owner = ownerStart >= 0 && ownerEnd > ownerStart ? source.slice(ownerStart, ownerEnd) : '';
  const callbackStart = owner.indexOf('const timer = setTimeout(() => {');
  const callbackEnd = owner.indexOf('}, delayMs);', callbackStart);
  if (ownerStart < 0 || ownerEnd < 0 || callbackStart < 0 || callbackEnd < 0) {
    return ['Codex exact-item deadline callback is missing'];
  }
  const callback = owner.slice(callbackStart, callbackEnd);
  const problems = [];
  if (!callback.includes('void this.failCodexToolOnly(active, still)')) {
    problems.push('Codex exact-item deadline callback must delegate to tool-only recovery');
  }
  for (const forbidden of ['clearInterval(doneTimer)', 'active.done = true', 'active.error =', 'ac.abort(', 'active.ac.abort(', 'reject(', "'turn/interrupt'"]) {
    if (callback.includes(forbidden)) problems.push(`Codex exact-item deadline callback tears down the enclosing turn via ${forbidden}`);
  }
  return problems;
}
const codexDeadlineProblems = codexExactDeadlineProblems(main);
if (codexDeadlineProblems.length) fail(codexDeadlineProblems.join('; '));
const codexWholeTurnTeardownMutant = main.replace(
  'void this.failCodexToolOnly(active, still);',
  "active.done = true; active.ac.abort(new Error('timeout')); reject(new Error('timeout'));",
);
if (codexWholeTurnTeardownMutant === main || codexExactDeadlineProblems(codexWholeTurnTeardownMutant).length === 0) {
  fail('negative self-test: exact-item deadline whole-turn teardown mutant escaped');
}

                                                    
if (!/const NO_WORK_HEALTH_PROBE_MS\s*=\s*60_000/.test(chat)
  || !/const NO_WORK_SETTLE_MS\s*=\s*75_000/.test(chat)) {
  fail('ChatPane must probe after 60s of semantic silence and settle at 75s');
}
if (!/export function semanticStallAction\(/.test(chat)
  || !/if \(silentMs >= settleMs\) return 'settle'/.test(chat)
  || !/if \(silentMs >= probeMs && healthProbeIssuedForProgressAt !== lastSemanticProgressAt\) return 'probe'/.test(chat)) {
  fail('the renderer watchdog must use the pure one-probe-per-semantic-epoch policy');
}
                                                                           
                                                                            
if (!/lastTransportHeartbeatAt = now;[\s\S]{0,320}?noteAuthoritativeProviderProgress\(info\?\.lastProgressAt\)/.test(chat)
  || !/progressAt <= lastAuthoritativeProviderProgressAt\) return;[\s\S]{0,120}?markSemanticProgress\(progressAt\)/.test(chat)) {
  fail('heartbeats must remain transport-only unless their provider progress clock advances');
}
                                                                                
                                                      
if (!/info\?\.status === 'active'[\s\S]{0,180}?info\.phase === 'tool'[\s\S]{0,80}?info\.phase === 'subagent-wait'[\s\S]{0,220}?info\.hardDeadlineAt > now[\s\S]{0,180}?LONG_WAIT_TOOL_SET\.has/.test(chat)) {
  fail('only active allowlisted long waits with an unexpired main deadline may defer settlement');
}
function rendererTerminalProblems(source) {
  const helperStart = source.indexOf('async function finishTerminalStream(');
  const helperEnd = source.indexOf('const failClosedStreamDurability', helperStart);
  const stallStart = source.indexOf('function runSemanticWatchdog()', helperEnd);
  const stallEnd = source.indexOf('// Adaptive chunk coalescer.', stallStart);
  const problems = [];
  if (helperStart < 0 || helperEnd < 0) {
    problems.push('shared terminal helper bounded section missing');
  } else {
    const helper = source.slice(helperStart, helperEnd);
    const finalizeAt = helper.lastIndexOf('finalizeMessage(sId, assistantId,');
    const streamingAt = helper.lastIndexOf('setSessionStreaming(sId, false)');
    const cleanupAt = helper.lastIndexOf('cleanup()');
    const persistAt = helper.indexOf('await forcePersistNow(sId)');
    if (finalizeAt < 0) problems.push('terminal helper does not finalize the interrupted message');
    if (persistAt < 0) problems.push('terminal helper does not force the durable interrupted checkpoint');
    if (streamingAt < 0) problems.push('terminal helper does not clear session streaming');
    if (cleanupAt < 0) problems.push('terminal helper does not run cleanup');
    if (finalizeAt >= 0 && cleanupAt >= 0 && finalizeAt >= cleanupAt) problems.push('terminal helper cleans up before finalizing');
    if (streamingAt >= 0 && cleanupAt >= 0 && streamingAt >= cleanupAt) problems.push('terminal helper cleans up before clearing session streaming');
  }
  if (stallStart < 0 || stallEnd < 0) {
    problems.push('semantic stall bounded section missing');
  } else {
    const stall = source.slice(stallStart, stallEnd);
    const probeAt = stall.indexOf('window.api.agentTools.health()');
    const latchAt = stall.indexOf('semanticStallTriggered = true');
    const cancelAt = stall.indexOf('window.api.claude.cancel(reqId)');
    const receiptAt = stall.indexOf('queueDrain.queueUnconsumedSteers(sId, reqId, receipt.unconsumed)');
    const terminalAt = stall.indexOf('finishTerminalStream({');
    if (probeAt < 0 || !stall.includes("action === 'probe'")) problems.push('60s health probe is not observational');
    if (latchAt < 0) problems.push('semantic stall has no one-shot settlement latch');
    if (cancelAt < 0) problems.push('semantic stall does not cancel the main request');
    if (receiptAt < 0 || receiptAt < cancelAt) problems.push('semantic stall does not preserve the direct cancel receipt');
    if (terminalAt < 0) problems.push('semantic stall does not enter the shared terminal helper');
    if (cancelAt >= 0 && terminalAt >= 0 && cancelAt >= terminalAt) problems.push('semantic stall can finalize before cancel(reqId)');
  }
  return problems;
}
const rendererProblems = rendererTerminalProblems(chat);
if (rendererProblems.length) fail(rendererProblems.join('; '));

const cancelAfterTerminalMutant = chat.replace(
  '      try {\n        void window.api.claude.cancel(reqId).then((receipt) => {',
  '      void finishTerminalStream({ error: \'mutation\' });\n      try {\n        void window.api.claude.cancel(reqId).then((receipt) => {',
);
if (cancelAfterTerminalMutant === chat || rendererTerminalProblems(cancelAfterTerminalMutant).length === 0) {
  fail('negative self-test: cancel-after-terminal mutant escaped');
}
const missingCleanupMutant = chat.replace('finally { cleanup(); }', 'finally { /* cleanup removed */ }');
if (missingCleanupMutant === chat || rendererTerminalProblems(missingCleanupMutant).length === 0) {
  fail('negative self-test: terminal-helper cleanup mutant escaped');
}
if (!/claude:heartbeat:\$\{id\}/.test(preload) || !/onHeartbeat:\s*\(/.test(types)) {
  fail('the preload bridge and renderer API types must expose Codex heartbeats');
}

console.log('check-stream-idle-timeout: OK');
