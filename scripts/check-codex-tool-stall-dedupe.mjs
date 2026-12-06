#!/usr/bin/env node
                                                                          
                                                                              
                                                                               

import { build } from 'esbuild';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const main = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'apex-codex-stall-'));
let failures = 0;
const ok = (message) => console.log('  ok:', message);
const fail = (message) => { failures += 1; console.error('FAIL:', message); };
const expect = (condition, message) => condition ? ok(message) : fail(message);

function sliceMethod(source, start, next) {
  const from = source.indexOf(start);
  const to = from >= 0 ? source.indexOf(next, from + start.length) : -1;
  if (from < 0 || to <= from) throw new Error(`production method slice missing: ${start}`);
  return source.slice(from, to).trimEnd();
}

function sliceFunction(source, signature) {
  const from = source.indexOf(signature);
  if (from < 0) throw new Error(`production function missing: ${signature}`);
  const open = source.indexOf('{', from);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(from, i + 1);
    }
  }
  throw new Error(`unterminated production function: ${signature}`);
}

async function importHarness(source, label) {
  const approvalWaitHelperStart = source.includes('  private codexApprovalWaitMatchesOwner(')
    ? '  private codexApprovalWaitMatchesOwner('
    : '  private forceDenyCodexApprovalWaitsForOwner(';
  const methods = [
    sliceMethod(source, '  private scheduleCodexToolDeadline(', '  private startCodexToolLiveness('),
    sliceMethod(source, '  private startCodexToolLiveness(', '  private noteCodexToolProgress('),
    sliceMethod(source, '  private noteCodexToolProgress(', '  private completeCodexToolLiveness('),
    sliceMethod(source, '  private completeCodexToolLiveness(', '  private clearAllCodexToolLiveness('),
    sliceMethod(source, '  private clearAllCodexToolLiveness(', '  private codexToolFailureFingerprint('),
    sliceMethod(source, '  private codexToolFailureFingerprint(', '  /** Fail one exact stalled item'),
    sliceMethod(source, '  private async failCodexToolOnly(', '  private codexLivenessClock('),
    sliceMethod(source, '  private activeTurnIsCurrent(', '  private emitHeartbeat('),
    sliceMethod(source, '  private emitToolDone(', '  private toolMeta('),
    sliceMethod(source, approvalWaitHelperStart, '  private emitToolStart('),
  ].join('\n\n');
  const formatter = sliceFunction(source, 'function formatWorkerParentTerminalOutcome(');
  const rejectedTerminalSuppression = sliceFunction(source, 'function shouldSuppressRejectedCodexToolTerminal(');
                                                                             
                                                                                 
                                                                            
const livenessRenewalCeiling = (() => {
  const match = /const CODEX_TOOL_LIVENESS_MAX_RENEWALS\s*=\s*(\d+)\s*;/.exec(source);
  if (!match) throw new Error('CODEX_TOOL_LIVENESS_MAX_RENEWALS not found in main.ts');
  return `const CODEX_TOOL_LIVENESS_MAX_RENEWALS = ${match[1]};`;
})();
  const entry = `
type CodexToolLivenessClock = {
  id: string; name: string; phase: string; effort?: string;
  phaseStartedAt: number; lastProgressAt: number; timeoutRecoveryStartedAt?: number;
};
type CodexActiveTurn = any;
type SubagentJob = any;
const durableErrors: any[] = [];
const debugLogs: string[] = [];
let fakeNow = 0;
let nextTimerId = 1;
const fakeTimers = new Map<number, { id: number; due: number; fn: () => void; unref: () => void }>();
const Date = { now: () => fakeNow };
function setTimeout(fn: () => void, delay: number) {
  const timer = { id: nextTimerId++, due: fakeNow + Math.max(0, Number(delay) || 0), fn, unref() {} };
  fakeTimers.set(timer.id, timer);
  return timer as any;
}
function clearTimeout(timer: any) { if (timer) fakeTimers.delete(Number(timer.id)); }
${livenessRenewalCeiling}
function streamLivenessHardLimitMs(_phase: string, _effort?: string) { return 100; }
function streamLivenessPhaseForToolName(_name: string) { return 'tool'; }
function recordAppError(value: any) { durableErrors.push(value); }
function flightLog(line: string) { debugLogs.push(line); }
function classifyWorkerFailure(_message: string) {
  return { kind: 'generic' as const, provider: 'unknown' as const, resetAt: '', retryHint: '' };
}
${rejectedTerminalSuppression}
class Harness {
  activeByRequest = new Map<string, any>();
  pendingCodexApprovalWaits = new Map<string, any>();
  steerMethodUnsupported = false;
  requests: any[] = [];
  stopAfterTool = 0;
  failTerminalList = false;
  effortForCodexPayload(_payload: any) { return 'high'; }
  requestStopAfterTool(_active: any) { this.stopAfterTool += 1; }
  toolMeta(item: any) {
    if (!item || !item.id) return null;
    return { id: String(item.id), name: String(item.name || 'codex_shell'), result: String(item.result || item.status || 'done') };
  }
  async request(method: string, args: any, _timeout?: number): Promise<any> {
    this.requests.push({ method, args });
    if (method === 'thread/backgroundTerminals/list') {
      if (this.failTerminalList) throw new Error('fixture list unavailable');
      return { data: ['a', 'b', 'late', 'p', 'one', 'unrelated'].map((itemId) => ({ itemId, processId: 'proc-' + itemId })) };
    }
    return {};
  }
${methods}
}
${formatter}
function resetFake() {
  fakeNow = 0; nextTimerId = 1; fakeTimers.clear(); durableErrors.length = 0; debugLogs.length = 0;
}
async function advanceTo(at: number) {
  fakeNow = at;
  for (let round = 0; round < 20; round += 1) {
    const due = [...fakeTimers.values()].filter((timer) => timer.due <= fakeNow).sort((a, b) => a.due - b.due);
    if (!due.length) break;
    for (const timer of due) {
      if (!fakeTimers.delete(timer.id)) continue;
      timer.fn();
    }
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  }
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
}
function activeFor(h: Harness, requestId: string, turnId: string) {
  const events: any[] = [];
  const active: any = {
    requestId, threadId: 'thread-' + turnId, turnId,
    payload: { sessionId: 'parent-1', effort: 'high' },
    ac: { signal: { aborted: false } }, done: false,
    inFlightToolLiveness: new Map(), pendingNoProgressTimers: new Map(),
    failureFingerprints: new Map(), failedToolIds: new Set(),
    providerPhaseStartedAt: fakeNow, toolsInFlight: 0,
    emit: (kind: string, data: any) => events.push({ kind, data }),
  };
  h.activeByRequest.set(requestId, active);
  return { active, events };
}
async function runAll() {
  const result: any = {};

  resetFake();
  {
    const h = new Harness();
    const { active, events } = activeFor(h, 'req-progress', 'turn-progress');
    (h as any).startCodexToolLiveness(active, { id: 'p', name: 'codex_shell' }, 0);
    await advanceTo(50);
    (h as any).noteCodexToolProgress(active, 'item/commandExecution/outputDelta', { itemId: 'p' }, 50);
    const deadlineAfterProgress = [...fakeTimers.values()][0]?.due ?? null;
    await advanceTo(100);
    const beforeMovedDeadline = events.filter((event) => event.kind === 'tool_result').length;
    await advanceTo(150);
    result.progress = {
      deadlineAfterProgress,
      beforeMovedDeadline,
      afterMovedDeadline: events.filter((event) => event.kind === 'tool_result').length,
    };
  }

  resetFake();
  {
    const h = new Harness();
    const { active, events } = activeFor(h, 'req-same', 'turn-same');
    const denied: string[] = [];
    const approvalWait = (itemId: string, forceDeny: () => void) => ({
      itemId, forceDeny, owner: active,
      ownerRequestId: active.requestId,
      ownerThreadId: active.threadId,
      ownerTurnId: active.turnId,
      ownerSessionId: active.payload.sessionId,
    });
    h.pendingCodexApprovalWaits.set('wa', approvalWait('a', () => denied.push('a')));
    h.pendingCodexApprovalWaits.set('wb', approvalWait('b', () => denied.push('b')));
    (h as any).startCodexToolLiveness(active, { id: 'a', name: 'codex_shell' }, 0);
    (h as any).startCodexToolLiveness(active, { id: 'b', name: 'codex_shell' }, 0);
    await advanceTo(100);
    result.sameTurn = {
      toolResults: events.filter((event) => event.kind === 'tool_result').map((event) => event.data.id).sort(),
      steers: h.requests.filter((entry) => entry.method === 'turn/steer').length,
      denied: denied.sort(),
      terminated: h.requests.filter((entry) => entry.method === 'thread/backgroundTerminals/terminate').map((entry) => entry.args.processId).sort(),
      inFlight: active.inFlightToolLiveness.size,
      failed: [...active.failedToolIds].sort(),
      durableLogs: durableErrors.length,
      debugSuppressions: debugLogs.filter((line) => /duplicate suppressed.*count=2/.test(line)).length,
    };
  }

  resetFake();
  {
    const h = new Harness();
    let totalSteers = 0;
    for (const [requestId, turnId] of [['req-one', 'turn-one'], ['req-two', 'turn-two']]) {
      const { active } = activeFor(h, requestId, turnId);
      (h as any).startCodexToolLiveness(active, { id: 'one', name: 'codex_shell' }, fakeNow);
      await advanceTo(fakeNow + 100);
      totalSteers += h.requests.filter((entry) => entry.method === 'turn/steer').length;
      h.requests.length = 0;
    }
    result.differentTurns = totalSteers;
  }

  resetFake();
  {
    const h = new Harness();
    const { active, events } = activeFor(h, 'req-terminal', 'turn-terminal');
    (h as any).startCodexToolLiveness(active, { id: 'p', name: 'codex_shell' }, 0);
    const before = fakeTimers.size;
    (h as any).clearAllCodexToolLiveness(active);
    const after = fakeTimers.size;
    await advanceTo(200);
    result.terminalCleanup = {
      before,
      after,
      toolResults: events.filter((event) => event.kind === 'tool_result').length,
      terminated: h.requests.filter((entry) => entry.method === 'thread/backgroundTerminals/terminate').map((entry) => entry.args.processId),
    };
  }

  resetFake();
  {
    const h = new Harness();
    const { active } = activeFor(h, 'req-completed-shell', 'turn-completed-shell');
    (h as any).startCodexToolLiveness(active, { id: 'one', name: 'codex_shell' }, 0);
    (h as any).completeCodexToolLiveness(active, 'one', 10);
    (h as any).clearAllCodexToolLiveness(active);
    await advanceTo(20);
    result.completedShell = h.requests.filter((entry) => entry.method === 'thread/backgroundTerminals/terminate').length;
  }

  resetFake();
  {
    const h = new Harness();
    h.failTerminalList = true;
    const { active } = activeFor(h, 'req-cleanup-failure', 'turn-cleanup-failure');
    (h as any).startCodexToolLiveness(active, { id: 'p', name: 'codex_shell' }, 0);
    (h as any).clearAllCodexToolLiveness(active);
    (h as any).clearAllCodexToolLiveness(active);
    await advanceTo(20);
    result.cleanupFailure = {
      listCalls: h.requests.filter((entry) => entry.method === 'thread/backgroundTerminals/list').length,
      durableLogs: durableErrors.length,
      flightLogs: debugLogs.filter((line) => /exact cleared-shell cleanup unavailable/.test(line)).length,
    };
  }

  resetFake();
  {
    const h = new Harness();
    const { active, events } = activeFor(h, 'req-late', 'turn-late');
    (h as any).startCodexToolLiveness(active, { id: 'late', name: 'codex_shell' }, 0);
    await advanceTo(100);
    const before = events.filter((event) => event.kind === 'tool_result').length;
    (h as any).emitToolDone(active, { id: 'late', type: 'commandExecution', name: 'codex_shell', status: 'completed' });
    result.lateCompletion = {
      before,
      after: events.filter((event) => event.kind === 'tool_result').length,
      tombstoneRetained: active.failedToolIds.has('late'),
    };
  }

  result.formatter = {
    success: formatWorkerParentTerminalOutcome({ title: 'ok' }, null),
    operator: formatWorkerParentTerminalOutcome({ title: 'stop', termination: { kind: 'operator' } }, null),
    runtime: formatWorkerParentTerminalOutcome({ title: 'runtime', termination: { kind: 'runtime-cap' } }, null),
    usage: formatWorkerParentTerminalOutcome({ title: 'usage' }, { kind: 'usage-limit', provider: 'openai' } as any),
    rate: formatWorkerParentTerminalOutcome({ title: 'rate' }, { kind: 'rate-limit', provider: 'xai' } as any),
    provider: formatWorkerParentTerminalOutcome({ title: 'provider', termination: { kind: 'provider-error' } }, { kind: 'provider-error', provider: 'moonshot' } as any),
  };
  return result;
}
export { runAll };
`;
  const outfile = join(tmp, `harness-${label}-${Math.random().toString(36).slice(2)}.mjs`);
  await build({
    stdin: { contents: entry, sourcefile: `codex-stall-${label}.ts`, loader: 'ts', resolveDir: root },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

function validate(result, quiet = false, source = main) {
  const errors = [];
  const check = (condition, message) => {
    if (!condition) errors.push(message);
    else if (!quiet) ok(message);
  };
  check(result.progress.deadlineAfterProgress === 150
      && result.progress.beforeMovedDeadline === 0
      && result.progress.afterMovedDeadline === 1,
    'attributed progress immediately reschedules the exact deadline from lastProgressAt');
  check(JSON.stringify(result.sameTurn.toolResults) === JSON.stringify(['a', 'b']),
    'same-turn duplicate class still emits one synthetic tool_result per exact item');
  check(result.sameTurn.steers === 1 && result.sameTurn.durableLogs === 1 && result.sameTurn.debugSuppressions === 1,
    'same-turn equivalent failures emit one app error and one bounded debug suppression');
  check(JSON.stringify(result.sameTurn.denied) === JSON.stringify(['a', 'b'])
      && JSON.stringify(result.sameTurn.terminated) === JSON.stringify(['proc-a', 'proc-b'])
      && result.sameTurn.inFlight === 0,
    'dedupe never skips exact approval, terminal, or in-flight cleanup');
  check(result.differentTurns === 2, 'the same failure class gets one notice in each different turn');
  check(result.terminalCleanup.before === 1 && result.terminalCleanup.after === 0
      && result.terminalCleanup.toolResults === 0
      && JSON.stringify(result.terminalCleanup.terminated) === JSON.stringify(['proc-p']),
    'turn terminal cleanup clears timers and terminates only the exact in-flight shell process');
  check(result.completedShell === 0,
    'a normally completed shell is removed from tracking and never lifecycle-terminated');
  check(result.cleanupFailure.listCalls === 1 && result.cleanupFailure.durableLogs === 0 && result.cleanupFailure.flightLogs === 1,
    'cleared-shell cleanup failure emits one bounded flight diagnostic and no app-error spam');
  const clearMethod = sliceMethod(source, '  private clearAllCodexToolLiveness(', '  private codexToolFailureFingerprint(');
  const snapshotAt = clearMethod.indexOf('const shellItemIds = new Set(');
  const cleanupAt = clearMethod.indexOf('void this.terminateClearedCodexShells(active.threadId, shellItemIds)');
  const trackingClearAt = clearMethod.indexOf('active.inFlightToolLiveness.clear()');
  check(snapshotAt >= 0 && cleanupAt > snapshotAt && trackingClearAt > cleanupAt,
    'all turn clear paths snapshot exact shell item ids and start cleanup before tracking disappears');
  check(clearMethod.includes("this.request('thread/backgroundTerminals/list'")
      && clearMethod.includes("this.request('thread/backgroundTerminals/terminate'")
      && clearMethod.includes("shellItemIds.has(String(row?.itemId || ''))")
      && clearMethod.includes('const processIds = new Set<string>()')
      && !clearMethod.includes('recordAppError({'),
    'cleared-shell cleanup is exact-once, bounded, and flight-log-only');
  check((source.match(/this\.clearAllCodexToolLiveness\(active\);/g) || []).length === 5,
    'run-finally, probe terminalization, turn completion, and top-level error all use the cleanup chokepoint');
  check(result.lateCompletion.before === 1 && result.lateCompletion.after === 1 && result.lateCompletion.tombstoneRetained,
    'late item/completed keeps terminal ownership and cannot double-emit tool_result');
  const compact = result.formatter;
  check(compact.success === null, 'success stays on the unchanged full-result path');
  check(/stopped by the operator\. Details kept in Workflow\.$/.test(compact.operator || '')
      && /runtime cap\. Details kept in Workflow\.$/.test(compact.runtime || '')
      && /usage limit\. Details kept in Workflow\.$/.test(compact.usage || '')
      && /rate limit\. Details kept in Workflow\.$/.test(compact.rate || '')
      && /provider\/protocol failure.*Details kept in Workflow\.$/.test(compact.provider || ''),
    'operator, runtime-cap, provider-cap, and provider/protocol errors format as one compact parent line');
  check(Object.values(compact).filter(Boolean).every((line) => !/Partial output|Full partial|Pending steering|fallback|artifact/i.test(line)),
    'compact parent outcomes contain no partial/path/pending/fallback payload');
  const wakeStart = source.indexOf('        body: compactParentOutcome');
  const wakeGeneric = source.indexOf('          : (capLine ?', wakeStart);
  const noteStart = source.indexOf('  const note = compactParentOutcome', wakeGeneric);
  const noteGeneric = source.indexOf('    : (capLine ?', noteStart);
  const wakeCompactBranch = wakeStart >= 0 && wakeGeneric > wakeStart ? source.slice(wakeStart, wakeGeneric) : '';
  const noteCompactBranch = noteStart >= 0 && noteGeneric > noteStart ? source.slice(noteStart, noteGeneric) : '';
  const rawParentBlocks = /subagentResultBody|partialBlock|pendingNotesBlock|capLine|fallbackLine/;
  check(
    wakeCompactBranch.includes('${compactParentOutcome}${wakeToken}${deliberateStamp}')
      && noteCompactBranch.includes('${compactParentOutcome}${wakeToken}${deliberateStamp}')
      && !rawParentBlocks.test(wakeCompactBranch)
      && !rawParentBlocks.test(noteCompactBranch),
    'wake body and immediate note both select the same compact outcome without raw/cap/fallback blocks',
  );
  return errors;
}

try {
  const baseline = await (await importHarness(main, 'baseline')).runAll();
  const baselineErrors = validate(baseline, false, main);
  for (const error of baselineErrors) fail(error);

  const mutations = [
    {
      name: 'restore duplicate app-error spam',
      apply: (source) => source.replace(
        '    if (!duplicate) {\n      try {\n        recordAppError({',
        '    if (true) {\n      try {\n        recordAppError({',
      ),
    },
    {
      name: 'leak raw partial into compact wake body',
      apply: (source) => source.replace(
        '          ? `${compactParentOutcome}${wakeToken}${deliberateStamp}`',
        '          ? `${compactParentOutcome}\n${subagentResultBody(job, durableOutcome)}${wakeToken}${deliberateStamp}`',
      ),
    },
    {
      name: 'leak raw partial into compact immediate note',
      apply: (source) => source.replace(
        '  const note = compactParentOutcome\n    ? `${compactParentOutcome}${wakeToken}${deliberateStamp}`',
        '  const note = compactParentOutcome\n    ? `${compactParentOutcome}\n${subagentResultBody(job, durableOutcome)}${wakeToken}${deliberateStamp}`',
      ),
    },
    {
      name: 'remove progress reschedule',
      apply: (source) => source.replace(
        '      this.scheduleCodexToolDeadline(active, id);\n      matched = true;',
        '      matched = true;',
      ),
    },
    {
      name: 'fingerprint by item id',
      apply: (source) => source.replace(
        "this.codexToolFailureFingerprint(active, tool.name, 'no-progress', messageCore)",
        "this.codexToolFailureFingerprint(active, tool.name, 'no-progress', messageCore + tool.id)",
      ),
    },
    {
      name: 'remove all-timer cancellation',
      apply: (source) => source.replace(
        '    for (const timer of active.pendingNoProgressTimers.values()) clearTimeout(timer);',
        '    for (const _timer of active.pendingNoProgressTimers.values()) {}',
      ),
    },
    {
      name: 'drop cleared-shell termination',
      apply: (source) => source.replace(
        '    if (shellItemIds.size > 0) void this.terminateClearedCodexShells(active.threadId, shellItemIds);',
        '    void shellItemIds;',
      ),
    },
    {
      name: 'widen cleared-shell termination to unrelated terminals',
      apply: (source) => source.replace(
        "        if (!shellItemIds.has(String(row?.itemId || ''))) continue;",
        '        void shellItemIds;',
      ),
    },
    {
      name: 'promote cleanup diagnostic to app error',
      apply: (source) => source.replace(
        '        flightLog(\n          `[codex] exact cleared-shell cleanup unavailable',
        '        recordAppError(\n          `[codex] exact cleared-shell cleanup unavailable',
      ),
    },
    {
      name: 'bypass one turn-terminal cleanup path',
      apply: (source) => {
        const marker = "    } else if (method === 'turn/completed') {";
        const at = source.indexOf(marker);
        if (at < 0) return source;
        const tail = source.slice(at);
        const changed = tail.replace('        this.clearAllCodexToolLiveness(active);', '        void active;');
        return changed === tail ? source : source.slice(0, at) + changed;
      },
    },
    {
      name: 'remove late-completion tombstone suppression',
      apply: (source) => source.replace(
        '    if (shouldSuppressRejectedCodexToolTerminal(active.failedToolIds, meta.id)) return;',
        '    if (false) return;',
      ),
    },
    {
      name: 'remove compact runtime-cap class',
      apply: (source) => source.replace(
        "  if (kind === 'runtime-cap') {",
        "  if (false) {",
      ),
    },
  ];

  for (const mutation of mutations) {
    const mutated = mutation.apply(main);
    if (mutated === main) {
      fail(`mutation anchor missing: ${mutation.name}`);
      continue;
    }
    const result = await (await importHarness(mutated, mutation.name.replace(/\W+/g, '-'))).runAll();
    const errors = validate(result, true, mutated);
    expect(errors.length > 0, `mutation oracle rejects: ${mutation.name}`);
  }
} catch (error) {
  fail(error instanceof Error ? error.stack || error.message : String(error));
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) {
  console.error(`check-codex-tool-stall-dedupe: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-codex-tool-stall-dedupe: all executable + mutation checks passed');
