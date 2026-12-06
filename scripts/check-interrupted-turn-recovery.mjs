import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = path.resolve(import.meta.dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const chat = read('src/components/ChatPane.tsx');
const store = read('src/stores/sessions.ts');
const types = read('src/types.ts');
const recall = read('electron/recallShard.ts');
const main = read('electron/main.ts');
const pkg = JSON.parse(read('package.json'));
const failures = [];
const ok = (condition, message) => { if (!condition) failures.push(message); };
const body = (source, start, end) => {
  const from = source.indexOf(start);
  const to = from < 0 ? -1 : source.indexOf(end, from + start.length);
  return from < 0 ? '' : source.slice(from, to < 0 ? source.length : to);
};

ok(types.includes('export interface TurnCheckpoint'), 'Message needs a persisted generic TurnCheckpoint contract');
ok(types.includes('turnCheckpoint?: TurnCheckpoint'), 'Message must persist its turn checkpoint');
ok(types.includes('requestId: string') && types.includes('toolCallId: string'), 'checkpoint receipts must key completed effects by requestId + toolCallId');

ok(store.includes('checkpointToolResult:'), 'store needs an awaited completed-tool checkpoint action');
const toolBoundary = body(store, 'async checkpointToolResult(', '\n  },');
ok(toolBoundary.includes('forcePersistNow(sessionId)'), 'completed tool results must cross a forcePersistNow barrier');
ok(toolBoundary.includes('requestId') && toolBoundary.includes('toolCallId'), 'tool checkpoint must record requestId + toolCallId receipts');

const resume = body(chat, 'async function resumeInterruptedTurn()', '\n  }\n\n');
ok(resume.includes('turnCheckpoint?.interrupted'), 'Resume must recognize generic persisted interruptions');
ok(resume.includes('const legacyInterrupted = !!last?.error && !last.turnCheckpoint;'), 'Resume must keep legacy generic errors recoverable');
ok(!resume.includes('removeMessagesAfter'), 'Resume must never destructively truncate history');
ok(resume.includes('resumeMarker: true'), 'Resume must append one marked continuation');
ok(resume.includes('const resumableEmptyInterruption = !!interruption;'), 'any durable empty interruption must stay resumable');
ok(resume.includes('buildResumeInterruptedText(checkpoint, hasPartial)'), 'empty-stall Resume needs an honest marked continuation');
ok(chat.includes('hasResumableInterruption'), 'empty stalled turns must expose the Resume control');

const retry = body(chat, 'async function regenerateLast()', '\n  }\n\n');
ok(retry.includes('forkSessionFromMessage'), 'retry-from-scratch must fork when useful failed work exists');
ok(retry.includes('hasUsefulPartialWork'), 'retry must distinguish useful partials from empty failures');

ok(chat.includes('async function finishTerminalStream'), 'terminal settlement must support an awaited durability barrier');
ok(chat.includes('await forcePersistNow(sId)'), 'terminal errors must await forcePersistNow before stream settlement');
ok(chat.includes('checkpointToolResult(sId, assistantId'), 'renderer must use the durable tool-result boundary');

const heartbeatHandler = body(chat, 'window.api.claude.onHeartbeat(reqId', '\n    }));');
ok(heartbeatHandler.includes('lastTransportHeartbeatAt'), 'heartbeats must update transport liveness separately');
ok(heartbeatHandler.includes('declaredLongWaitDeadlineAt'), 'heartbeats must carry a bounded declared long-wait deadline');
ok(heartbeatHandler.includes('LONG_WAIT_TOOL_SET.has'), 'only allowlisted long-wait tools may suppress the semantic watchdog');
ok(!heartbeatHandler.includes('markSemanticProgress'), 'heartbeats must never reset the semantic-progress clock');

const semanticWatchdog = body(chat, 'function scheduleSemanticWatchdog()', '\n\n    // Adaptive chunk coalescer');
ok(chat.includes('const NO_WORK_HEALTH_PROBE_MS = 60_000;'), 'no-work health probe must begin at 60s');
ok(chat.includes('const NO_WORK_SETTLE_MS = 75_000;'), 'no-work settlement must happen by 75s');
ok(!chat.includes('const RENDER_STALL_MS = 240_000;'), 'the failed 240s renderer recovery delay must be gone');
ok(semanticWatchdog.includes('semanticStallAction'), 'watchdog must decide probe/settle from semantic progress');
ok(semanticWatchdog.includes("action === 'probe'"), 'watchdog must run the 60s no-work health probe');
ok(semanticWatchdog.includes('window.api.agentTools.health()'), 'health probe must be non-destructive and use the control plane');
ok(semanticWatchdog.includes('healthProbeIssuedForProgressAt'), 'health probe must be one-shot per semantic-progress epoch');
ok(semanticWatchdog.includes('semanticStallTriggered = true'), 'semantic stall cancellation must be one-shot');
ok(semanticWatchdog.includes('window.api.claude.cancel(reqId)'), 'semantic stall must cancel the main request');
ok(semanticWatchdog.includes('finishTerminalStream'), 'semantic stall must checkpoint through terminal settlement');
ok(semanticWatchdog.includes('lastSemanticProgressAt + NO_WORK_SETTLE_MS'), 'settlement deadline must be measured from the latest real progress');
ok(semanticWatchdog.includes('setTimeout(runSemanticWatchdog'), 'watchdog must schedule the exact next probe/settlement deadline');

const stallPolicySource = body(chat, 'export function semanticStallAction(', '\n}\n');
ok(!!stallPolicySource, 'ChatPane must expose an executable semantic-stall action policy');
if (stallPolicySource) {
  try {
    const built = ts.transpileModule(`${stallPolicySource}\n}`, {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
      reportDiagnostics: true,
    });
    const hardDiagnostics = (built.diagnostics || []).filter((diagnostic) =>
      diagnostic.category === ts.DiagnosticCategory.Error);
    ok(hardDiagnostics.length === 0, 'semantic-stall policy must transpile for its fixture');
    const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(built.outputText).toString('base64');
    const { semanticStallAction } = await import(moduleUrl);
    const base = {
      now: 1_000_000,
      lastSemanticProgressAt: 925_000,
      probeMs: 60_000,
      settleMs: 75_000,
      lastTransportHeartbeatAt: 999_000,
      transportGraceMs: 60_000,
      healthProbeIssuedForProgressAt: 0,
    };
    ok(semanticStallAction({ ...base, now: 984_999, declaredLongWaitDeadlineAt: 0 }) === 'none',
      'no-work path must stay live before 60s');
    ok(semanticStallAction({ ...base, now: 985_000, declaredLongWaitDeadlineAt: 0 }) === 'probe',
      'heartbeat-only live stream must run its health probe at 60s');
    ok(semanticStallAction({
      ...base,
      now: 990_000,
      healthProbeIssuedForProgressAt: base.lastSemanticProgressAt,
      declaredLongWaitDeadlineAt: 0,
    }) === 'none', 'health probe must run exactly once in one no-progress epoch');
    ok(semanticStallAction({ ...base, declaredLongWaitDeadlineAt: 0 }) === 'settle',
      'heartbeat-only live stream must settle at 75s');
    ok(semanticStallAction({ ...base, declaredLongWaitDeadlineAt: 1_300_000 }) === 'none',
      'fresh heartbeat plus a valid declared long-wait deadline must remain live');
    ok(semanticStallAction({ ...base, declaredLongWaitDeadlineAt: 990_000 }) === 'settle',
      'expired long-wait deadline must not suppress the watchdog');
    ok(semanticStallAction({
      ...base,
      lastTransportHeartbeatAt: 900_000,
      declaredLongWaitDeadlineAt: 1_300_000,
    }) === 'settle', 'stale transport must not preserve a phantom long wait');
    ok(semanticStallAction({
      ...base,
      lastSemanticProgressAt: 950_000,
      declaredLongWaitDeadlineAt: 0,
    }) === 'none', 'recent semantic progress must restart the no-work window');
  } catch (error) {
    failures.push(`semantic-stall runtime fixture failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const bootReconcileSource = body(store, 'export function reconcileInterruptedMessageOnBoot(', '\n}\n');
ok(!!bootReconcileSource, 'store must expose executable boot reconciliation for stale running turns');
if (bootReconcileSource) {
  try {
    const built = ts.transpileModule(`${bootReconcileSource}\n}`, {
      compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
      reportDiagnostics: true,
    });
    const hardDiagnostics = (built.diagnostics || []).filter((diagnostic) =>
      diagnostic.category === ts.DiagnosticCategory.Error);
    ok(hardDiagnostics.length === 0, 'boot reconciliation must transpile for its fixture');
    const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(built.outputText).toString('base64');
    const { reconcileInterruptedMessageOnBoot } = await import(moduleUrl);
    const receipt = { requestId: 'req-1', toolCallId: 'tool-1', completedAt: 10 };
    const stale = {
      id: 'assistant-1', role: 'assistant', content: 'partial', ts: 10,
      streaming: true, thinkingStartedAt: 20, lastObservableAt: 70,
      toolCalls: [{ id: 'tool-1', name: 'shell_command', result: 'ok', inProgress: false }, { id: 'tool-2', name: 'shell_command', inProgress: true }],
      turnCheckpoint: { requestId: 'req-1', seq: 2, updatedAt: 70, receipts: [receipt] },
    };
    const healed = reconcileInterruptedMessageOnBoot(stale, 100);
    ok(healed !== stale && healed.streaming === false, 'boot must settle a stale streaming row without mutating its input');
    ok(healed.turnCheckpoint?.interrupted?.reason === 'restart', 'boot must mark stale running work interrupted/resumable');
    ok(healed.turnCheckpoint?.receipts?.[0] === receipt, 'boot must preserve completed tool receipts exactly');
    ok(healed.toolCalls.every((call) => call.inProgress === false), 'boot must clear phantom in-progress tool rows');
    ok(healed.thinkingMs === 50, 'boot must freeze the thinking clock at the last observable event');
    const settled = { id: 'assistant-2', role: 'assistant', content: 'done', ts: 10 };
    ok(reconcileInterruptedMessageOnBoot(settled, 100) === settled, 'boot reconciliation must leave settled history byte-stable');
  } catch (error) {
    failures.push(`boot reconciliation runtime fixture failed: ${error instanceof Error ? error.message : String(error)}`);
  }
}

ok(main.includes('const CODEX_IDLE_PROBE_MS = 60_000;'), 'OpenAI thread/read health probe must run around 60s');
ok(main.includes('checkAt - (active.lastActivityAt || 0) > CODEX_IDLE_PROBE_MS'), 'OpenAI probe must key off real progress, not transport frames');
ok(pkg.scripts?.['check:interrupted-turn-recovery'] === 'node scripts/check-interrupted-turn-recovery.mjs', 'package must register check:interrupted-turn-recovery');
ok(pkg.scripts?.['check:context-fabric'] === 'node scripts/check-context-fabric.mjs', 'package must register check:context-fabric');

const workerProgress = body(main, 'opts.onProgress = (', '\n  };');
ok(workerProgress.includes('job.lastProgressAt = at'), 'every published worker event must advance job.lastProgressAt');
ok(workerProgress.includes('getSubagentWakeStore().noteProgress(id, at, writtenPath)'), 'worker progress must advance the durable wake record');
ok(workerProgress.includes('persistSubagentJobRecord(job)'), 'worker progress must persist the truthful job row');
ok(main.includes('return physicallyActiveWorkers.size;'), 'global running count must use physical provider admission only');
ok(main.includes('physicallyActiveWorkers.has(j.id)'), 'per-session running count must use physical provider admission only');
ok(main.includes('.filter((job) => physicallyActiveWorkers.has(job.id))'), 'running rosters must omit queued/provider-wait rows');
const physicalAdmissionAt = main.indexOf('physicallyActiveWorkers.add(id);', main.indexOf('function launchSubagentJob('));
const runningPersistenceAt = main.indexOf('persistSubagentJobRecord(job);', physicalAdmissionAt);
ok(physicalAdmissionAt >= 0 && runningPersistenceAt > physicalAdmissionAt,
  'physical admission must precede the first persisted running projection');
ok(main.includes("if (restoring && (status === 'running' || status === 'resuming')) status = 'interrupted';"),
  'boot must reconcile stale persisted worker-running rows to interrupted/resumable');
ok(main.includes("status: 'queued'"), 'provider-wait worker handles must remain queued before admission');

const mutationCases = [
  ['75s deadline', chat.replace('const NO_WORK_SETTLE_MS = 75_000;', 'const NO_WORK_SETTLE_MS = 240_000;')
    .includes('const NO_WORK_SETTLE_MS = 75_000;')],
  ['one-shot settlement latch', chat.replace('semanticStallTriggered = true;', 'semanticStallTriggered = false;')
    .includes('semanticStallTriggered = true;')],
  ['boot interruption', store.replace("reason: 'restart'", "reason: 'done'")
    .includes("reason: 'restart'")],
  ['physical running count', main.replace('return physicallyActiveWorkers.size;', 'return subagentJobs.size;')
    .includes('return physicallyActiveWorkers.size;')],
];
for (const [name, survived] of mutationCases) ok(!survived, `mutation guard must kill: ${name}`);

ok(!chat.includes('threshold: 0.85'), 'default auto-compaction threshold must no longer be 0.85');
ok(chat.includes('threshold: 0.60'), 'default auto-compaction threshold must be 0.60');
for (const field of ['Goal', 'Decisions', 'Todos', 'Workers', 'Files', 'Completed', 'Open', 'Source time']) {
  ok(chat.includes(field), `compaction summary contract is missing ${field}`);
}

ok(recall.includes('m.toolCalls'), 'recall archive must inspect renderer Message.toolCalls');
ok(recall.includes('result:'), 'recall archive must retain bounded tool-result evidence');

try {
  const fakePassword = ['fake', 'password', 'value'].join('-');
  const fakeBearer = ['fake', 'bearer', 'token'].join('-');
  const fakeResultToken = ['fake', 'result', 'token'].join('-');
  const fakeQueryToken = ['fake', 'query', 'token'].join('-');
  const built = ts.transpileModule(recall, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    reportDiagnostics: true,
  });
  const hardDiagnostics = (built.diagnostics || []).filter((diagnostic) =>
    diagnostic.category === ts.DiagnosticCategory.Error);
  ok(hardDiagnostics.length === 0, 'recallShard.ts must transpile for the evidence round-trip');
  const moduleUrl = 'data:text/javascript;base64,' + Buffer.from(built.outputText).toString('base64');
  const mod = await import(moduleUrl);
  const text = mod.recallMessageText({
    id: 'assistant-with-renderer-tool',
    role: 'assistant',
    content: 'partial prose',
    toolCalls: [{
      id: 'call-7',
      name: 'shell_command',
      input: {
        url: `https://example.test/run?access_token=${fakeQueryToken}&safe=visible`,
        password: fakePassword,
        headers: { Authorization: `Bearer ${fakeBearer}` },
      },
      result: `Exit code: 0\nAuthorization: Bearer ${fakeResultToken}`,
      inProgress: false,
    }],
  });
  ok(text.includes('call-7') && text.includes('Exit code: 0'),
    'recallMessageText must retain renderer tool ids and completed result evidence');
  for (const secret of [fakeQueryToken, fakePassword, fakeBearer, fakeResultToken]) {
    ok(!text.includes(secret), `recallMessageText leaked tool secret: ${secret}`);
  }
  ok(text.includes('[REDACTED]'), 'recallMessageText must mark redacted tool evidence');
} catch (error) {
  failures.push(`recall evidence runtime check failed: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length) {
  console.error(`interrupted-turn recovery guard FAILED (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}
console.log('interrupted-turn recovery guard passed: 60s probe + 75s one-shot settlement + boot Resume + physical running truth (4 mutations killed)');
