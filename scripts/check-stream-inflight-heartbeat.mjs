                                                                               
                                                                  
import { build } from 'esbuild';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const chat = read('src/components/ChatPane.tsx');
const fail = (message) => { console.error(`check-stream-inflight-heartbeat: FAIL - ${message}`); process.exit(1); };

function functionSource(source, name) {
  const plain = source.indexOf(`function ${name}(`);
  const start = plain >= 0 ? plain : source.indexOf(`function ${name}<`);
  if (start < 0) fail(`missing pure helper ${name}`);
  const body = source.indexOf('{', start);
  let depth = 0;
  for (let i = body; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  fail(`could not extract ${name}`);
}

const semanticStart = chat.indexOf('export function semanticStallAction(');
const semanticEnd = chat.indexOf('// Tools whose ENTIRE job', semanticStart);
if (semanticStart < 0 || semanticEnd < 0) fail('missing bounded semanticStallAction source');
const semanticStallSource = chat.slice(semanticStart, semanticEnd).trim().replace(/^export\s+/, '');
const tmp = mkdtempSync(path.join(tmpdir(), 'apex-stream-liveness-'));
try {
  const entry = path.join(tmp, 'harness.ts');
  const out = path.join(tmp, 'harness.mjs');
  writeFileSync(entry, `${functionSource(main, 'streamLivenessHardLimitMs')}\n${functionSource(main, 'streamLivenessDeadlineAt')}\n${functionSource(main, 'streamLivenessExpired')}\n${functionSource(main, 'streamLivenessPhaseForToolName')}\n${functionSource(main, 'earliestStreamLivenessClock')}\n${functionSource(main, 'firstExpiredStreamLiveness')}\n${functionSource(main, 'noteStreamToolProgress')}\n${semanticStallSource}\nexport { streamLivenessHardLimitMs, streamLivenessDeadlineAt, streamLivenessExpired, streamLivenessPhaseForToolName, earliestStreamLivenessClock, firstExpiredStreamLiveness, noteStreamToolProgress, semanticStallAction };`);
  await build({ entryPoints: [entry], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const H = await import(pathToFileURL(out).href);
  const minute = 60_000;
  const base = 1_000_000;
  const state = (phase, ageMin, progressAgeMin = ageMin, effort = 'xhigh') => ({ phase, effort, phaseStartedAt: base - ageMin * minute, lastProgressAt: base - progressAgeMin * minute });
  if (H.streamLivenessExpired(base, state('provider', 114))) fail('114-minute xhigh provider reasoning must remain alive');
  if (!H.streamLivenessExpired(base, state('provider', 181))) fail('provider silence must still hit a finite xhigh hard bound');
  if (H.streamLivenessExpired(base, state('tool', 9))) fail('a progressing tool must remain alive inside its ten-minute quiet lease');
  if (!H.streamLivenessExpired(base, state('tool', 11))) fail('a generic tool silent for ten minutes must expire');
  if (H.streamLivenessExpired(base, state('subagent-wait', 24 * 60))) fail('an allowed 24-hour sub-agent wait must remain alive');
  if (!H.streamLivenessExpired(base, state('subagent-wait', 26 * 60 + 1))) fail('even a sub-agent wait needs a finite outer hard bound');
  if (H.streamLivenessExpired(base, state('tool', 120, 1))) fail('fresh actual progress must renew the current phase lease');
  if (H.streamLivenessPhaseForToolName('bash') !== 'tool') fail('ordinary tools must use the finite generic-tool phase');
  if (H.streamLivenessPhaseForToolName('await_subagents') !== 'subagent-wait' || H.streamLivenessPhaseForToolName('message_subagent') !== 'subagent-wait') fail('only explicit long sub-agent waits may receive the 26-hour phase');
  const parallel = [
    { ...state('subagent-wait', 24 * 60), id: 'wait', name: 'await_subagents' },
    { ...state('tool', 11), id: 'hung', name: 'browser_observe' },
  ];
  if (H.firstExpiredStreamLiveness(base, parallel)?.id !== 'hung') fail('a legal 24h sub-agent wait must not mask a parallel hung generic tool');
  const parallelState = new Map(parallel.map((clock) => [clock.id, { ...clock }]));
  const hungBefore = parallelState.get('hung').lastProgressAt;
  H.noteStreamToolProgress(parallelState, 'wait', base);
  if (parallelState.get('hung').lastProgressAt !== hungBefore) fail('attributed chatty-sibling progress must not renew a parallel hung generic tool');
  H.noteStreamToolProgress(parallelState, undefined, base);
  if (parallelState.get('hung').lastProgressAt !== hungBefore) fail('unattributed progress must not renew either clock while parallel tools are in flight');
  H.noteStreamToolProgress(parallelState, 'missing-tool', base);
  if (parallelState.get('hung').lastProgressAt !== hungBefore) fail('an unknown attributed id must not fall back to renewing a sibling');
  if (H.firstExpiredStreamLiveness(base, parallelState.values())?.id !== 'hung') fail('a 91m hung generic tool must still win after chatty 24h sibling masking attempts');
  parallelState.delete('wait');
  H.noteStreamToolProgress(parallelState, undefined, base);
  if (parallelState.get('hung').lastProgressAt !== base) fail('unattributed progress may renew the tool clock when exactly one tool is in flight');
  const semantic = (now, overrides = {}) => H.semanticStallAction({
    now,
    lastSemanticProgressAt: base,
    probeMs: 60_000,
    settleMs: 75_000,
    lastTransportHeartbeatAt: 0,
    transportGraceMs: 60_000,
    authoritativeProviderDeadlineAt: 0,
    declaredLongWaitDeadlineAt: 0,
    healthProbeIssuedForProgressAt: 0,
    ...overrides,
  });
  if (semantic(base + 59_999) !== 'none') fail('semantic watchdog must stay quiet before 60s');
  if (semantic(base + 60_000) !== 'probe') fail('semantic watchdog must issue its health probe at 60s');
  if (semantic(base + 60_001, { healthProbeIssuedForProgressAt: base }) !== 'none') fail('a semantic epoch may issue only one health probe');
  if (semantic(base + 75_000, { lastTransportHeartbeatAt: base + 74_999 }) !== 'settle') fail('transport heartbeats alone must not prevent 75s settlement');
  if (semantic(base + 75_000, {
    lastTransportHeartbeatAt: base + 74_999,
    authoritativeProviderDeadlineAt: base + 180 * minute,
  }) !== 'none') fail('a fresh authoritative provider lease must prevent a false 75s settlement during high-effort reasoning');
  if (semantic(base + 75_000, {
    lastTransportHeartbeatAt: base,
    authoritativeProviderDeadlineAt: base + 180 * minute,
  }) !== 'settle') fail('a stale transport heartbeat must not keep an authoritative provider lease alive');
  if (semantic(base + 180 * minute, {
    lastTransportHeartbeatAt: base + 180 * minute - 1,
    authoritativeProviderDeadlineAt: base + 180 * minute,
  }) !== 'settle') fail('an authoritative provider lease must settle at its exact finite deadline');
  if (semantic(base + 75_000, {
    lastTransportHeartbeatAt: base + 74_999,
    declaredLongWaitDeadlineAt: base + 120_000,
  }) !== 'none') fail('a fresh declared long wait may defer settlement only to its deadline');
  if (semantic(base + 120_000, {
    lastTransportHeartbeatAt: base + 119_999,
    declaredLongWaitDeadlineAt: base + 120_000,
  }) !== 'settle') fail('a declared long wait must settle at its exact deadline');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (!/const STREAM_HEARTBEAT_MS\s*=\s*15_000/.test(main)) fail('main must retain the 15s heartbeat cadence');
const heartbeatStart = main.indexOf('streamHeartbeatTimer = setInterval');
const heartbeatEnd = main.indexOf('}, STREAM_HEARTBEAT_MS);', heartbeatStart);
const heartbeatLoop = main.slice(heartbeatStart, heartbeatEnd);
if (!heartbeatLoop.includes('firstExpiredStreamLiveness(at, livenessTools.values())') || !heartbeatLoop.includes('earliestStreamLivenessClock(livenessTools.values())') || !heartbeatLoop.includes('livenessExpiredReason = reason.message') || !heartbeatLoop.includes("reason.name = 'LivenessTimeoutError'") || !heartbeatLoop.includes("status: 'expired'") || !heartbeatLoop.includes('ac.abort(reason)') || !heartbeatLoop.includes("status: 'active'")) fail('shared-provider heartbeat must enforce the earliest per-tool deadline with a typed exact-request abort');
if (!/phase:\s*(?:expiredClock|heartbeatClock)\.phase[\s\S]{0,240}?lastProgressAt:\s*(?:expiredClock|heartbeatClock)\.lastProgressAt[\s\S]{0,240}?hardDeadlineAt/.test(main)) fail('main heartbeat must carry the selected per-tool/provider clock and hard deadline');
if (!/new Map<string, SharedProviderToolLivenessClock>\(\)/.test(main) || !/phase:\s*streamLivenessPhaseForToolName\(name\)[\s\S]{0,180}?phaseStartedAt:\s*at[\s\S]{0,80}?lastProgressAt:\s*at/.test(main)) fail('shared-provider tools must each register an independent phase/progress clock');
if (!/if \(!id \|\| !livenessTools\.delete\(id\)\) return;[\s\S]{0,220}?if \(livenessTools\.size === 0\) resetProviderLivenessPhase\(\)/.test(main)) fail('an attributed tool_result must complete only its own tool and reset provider time only after the final sibling');
if (!/livenessTools\.size > 0\) noteStreamToolProgress\(livenessTools, undefined, at\)/.test(main)) fail('unattributed shared-provider progress must use the conservative per-tool progress helper');
if (!/awaitAbortable\([\s\S]{0,180}?runTool\(/.test(main)) fail('tool execution must unwind the live request when its liveness AbortSignal fires');
function codexToolOnlyRecoveryProblems(source) {
  const deadlineStart = source.indexOf('private scheduleCodexToolDeadline(');
  const deadlineEnd = source.indexOf('private startCodexToolLiveness(', deadlineStart);
  const deadlineOwner = deadlineStart >= 0 && deadlineEnd > deadlineStart ? source.slice(deadlineStart, deadlineEnd) : '';
  const callbackStart = deadlineOwner.indexOf('const timer = setTimeout(() => {');
  const callbackEnd = deadlineOwner.indexOf('}, delayMs);', callbackStart);
  const recoveryStart = source.indexOf('private async failCodexToolOnly(');
  const recoveryEnd = source.indexOf('private codexLivenessClock(', recoveryStart);
  if (deadlineStart < 0 || deadlineEnd < 0 || callbackStart < 0 || callbackEnd < 0 || recoveryStart < 0 || recoveryEnd < 0) {
    return ['Codex exact-item deadline/recovery bounded sections are missing'];
  }
  const expiry = deadlineOwner.slice(callbackStart, callbackEnd);
  const recovery = source.slice(recoveryStart, recoveryEnd);
  const problems = [];
  if (!expiry.includes('void this.failCodexToolOnly(active, still)')) {
    problems.push('exact-item Codex deadline callback must delegate to failCodexToolOnly');
  }
  for (const forbidden of ['clearInterval(doneTimer)', 'active.done = true', 'ac.abort(', 'active.ac.abort(', 'reject(', "'turn/interrupt'"]) {
    if (expiry.includes(forbidden)) problems.push(`exact-item Codex deadline callback tears down the whole turn via ${forbidden}`);
  }
  if (!/const message = `error: \$\{tool\.name\} made no progress for \$\{quietMinutes\}m/.test(recovery)
    || !/active\.emit\('tool_result', \{ id: tool\.id, name: tool\.name, result: message \}\)/.test(recovery)) {
    problems.push('tool-only recovery must visibly fail the exact tool with its name and quiet minutes');
  }
  if (!/this\.forceDenyCodexApprovalWaitsForOwner\(active, message, tool\.id\)/.test(recovery)) {
    problems.push('tool-only recovery must force-deny only approval waiters owned by the exact itemId');
  }
  const shellStart = recovery.indexOf("if (tool.name === 'codex_shell') {");
  const shellEnd = recovery.indexOf('if (!this.activeTurnIsCurrent(active)', shellStart);
  const shell = shellStart >= 0 && shellEnd > shellStart ? recovery.slice(shellStart, shellEnd) : '';
  const terminateCalls = shell.match(/'thread\/backgroundTerminals\/terminate'/g)?.length || 0;
  if (!/'thread\/backgroundTerminals\/list'/.test(shell)
    || !/rows\.find\(\(row: any\) => String\(row\?\.itemId \|\| ''\) === tool\.id\)/.test(shell)
    || !/'thread\/backgroundTerminals\/terminate'[\s\S]*?\{ threadId: active\.threadId, processId \}/.test(shell)
    || terminateCalls !== 1) {
    problems.push('codex_shell recovery must terminate only the process resolved from the matching itemId');
  }
  return problems;
}
const codexToolRecoveryProblems = codexToolOnlyRecoveryProblems(main);
if (codexToolRecoveryProblems.length) fail(codexToolRecoveryProblems.join('; '));
const wholeTurnAbortMutant = main.replace(
  'void this.failCodexToolOnly(active, still);',
  "active.done = true; active.ac.abort(new Error('timeout')); reject(new Error('timeout'));",
);
if (wholeTurnAbortMutant === main || codexToolOnlyRecoveryProblems(wholeTurnAbortMutant).length === 0) {
  fail('negative self-test: whole-turn abort/reject mutant escaped');
}
if (!/startCodexToolLiveness\(active, meta, activityAt\)/.test(main) || !/completeCodexToolLiveness\(active, terminalItemId, activityAt\)/.test(main)) fail('Codex item start/completion must drive the per-tool liveness state machine');
if (!/inFlightToolLiveness\.size === 1[\s\S]{0,260}?lastProgressAt/.test(main)) fail('unattributed Codex progress may renew a deadline only when exactly one tool is in flight');
if (!/isUnattributedToolProgress = \/\^item\\\/\(\?!agentMessage[\s\S]{0,300}?isUnattributedToolProgress && active\.inFlightToolLiveness\.size === 1/.test(main)) fail('provider heartbeats/token usage must not masquerade as unattributed tool progress');
if (!/finally \{[\s\S]{0,180}?if \(streamHeartbeatTimer\) clearInterval\(streamHeartbeatTimer\)/.test(main)) fail('heartbeat timer must clear on every terminal path');
if (!/claude:heartbeat:\$\{id\}/.test(preload)) fail('preload must expose request-scoped heartbeat');
if (!/status:\s*'active'\s*\|\s*'expired'[\s\S]{0,300}?phase:\s*'provider'\s*\|\s*'tool'\s*\|\s*'subagent-wait'[\s\S]{0,300}?hardDeadlineAt/.test(types)) fail('renderer heartbeat type must expose status + phase + deadline');
const rendererHeartbeat = chat.slice(chat.indexOf('onHeartbeat(reqId'), chat.indexOf('onProviderState(reqId', chat.indexOf('onHeartbeat(reqId')));
if (!rendererHeartbeat.includes('lastTransportHeartbeatAt = now')
  || !rendererHeartbeat.includes('noteAuthoritativeProviderProgress(info?.lastProgressAt)')
  || !rendererHeartbeat.includes("info?.status === 'active'")
  || !rendererHeartbeat.includes("info.phase === 'provider'")
  || !rendererHeartbeat.includes('authoritativeProviderDeadlineAt')
  || !rendererHeartbeat.includes("info.phase === 'tool'")
  || !rendererHeartbeat.includes("info.phase === 'subagent-wait'")
  || !rendererHeartbeat.includes('info.hardDeadlineAt > now')
  || !rendererHeartbeat.includes('LONG_WAIT_TOOL_SET.has(name)')) {
  fail('renderer heartbeats must stay transport-only except for newer progress, a bounded provider lease, and bounded declared long waits');
}
if (!/const NO_WORK_HEALTH_PROBE_MS\s*=\s*60_000/.test(chat) || !/const NO_WORK_SETTLE_MS\s*=\s*75_000/.test(chat)) fail('renderer must probe at 60s and settle semantic silence at 75s');
if (/msg\.toolCalls\?\.some\(\(tc: any\) => tc\.inProgress\)[\s\S]{0,120}?(?:lastSemanticProgressAt|markSemanticProgress)/.test(chat)) fail('an in-progress tool chip must not refresh semantic progress forever');

console.log('check-stream-inflight-heartbeat: OK (behavioral phase deadlines + runtime wiring)');
