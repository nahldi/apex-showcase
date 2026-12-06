#!/usr/bin/env node
                                                                               
                                                                                      

import { build } from 'esbuild';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const lifecyclePath = join(root, 'electron', 'subagentLifecycle.ts');
const wakePath = join(root, 'electron', 'subagentWake.ts');
const artifactDir = join(root, '.apex-artifacts', 'auto-wake-active-notify');
mkdirSync(artifactDir, { recursive: true });

const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const snapshot = {
  main: read(mainPath),
  lifecycle: read(lifecyclePath),
  wake: read(wakePath),
};

function functionBody(source, marker, max = 24000) {
  const start = source.indexOf(marker);
  if (start < 0) return '';
  return source.slice(start, start + max);
}

function validate(s) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  need(/export function completionAutoResumeSuppressed\([\s\S]{0,350}return input\.parentTurnActive \|\| input\.terminalSuppressed;/.test(s.lifecycle),
    'pure completion policy must suppress follow-up wake for active parents and typed deliberate stops');
  need(/completionAutoResumeSuppressed,/.test(s.main),
    'main must import the executable active-parent completion policy');

  const delivery = functionBody(s.main, 'async function deliverSubagentResult');
  const reqAt = delivery.indexOf('const reqId = job.parentSessionId ? sessionLiveRequest.get(job.parentSessionId) : undefined;');
  const envelopeAt = delivery.indexOf('const persisted = store.enqueue({');
  const nativeAwaitAt = delivery.indexOf('await codexBridge.injectAgentNoteActiveTurn(reqId, note)');
  need(reqAt >= 0 && envelopeAt > reqAt && nativeAwaitAt > reqAt,
    'parent liveness must be captured before durable enqueue and before native turn/steer can race turn completion');
  need(/const policy = terminalDeliveryPolicy\(\{ termination: job\.termination, parentAddressable \}\)/.test(delivery),
    'delivery must begin from the typed terminal policy');
  need(/const deliberateStamp = deliberateStopNoteStamp\(policy\.suppressAutoResume\)[\s\S]{0,260}policy\.suppressAutoResume = completionAutoResumeSuppressed\(\{[\s\S]{0,180}parentTurnActive: !!reqId,[\s\S]{0,180}terminalSuppressed: policy\.suppressAutoResume/.test(delivery),
    'typed deliberate marker must be stamped before active-parent routing broadens suppression');
  const policyStamps = delivery.match(/suppressAutoResume: policy\.suppressAutoResume/g) || [];
  need(policyStamps.length >= 3,
    'effective suppression must persist on the restart-safe envelope, live note, and durable queue');
  need(/if \(queued && !policy\.suppressAutoResume\)/.test(delivery),
    'only an idle/resumable completion may call maybeAutoResumeSession');
  need(!/emitDesktopResumedTurn|nudgeContinuationReceipt|safeEmit\('done'\)|finishLiveSessionRequest/.test(delivery.slice(0, delivery.indexOf('/** Fire the renderer', 1))),
    'active completion delivery must not emit a resumed turn, terminal event, or parent finalizer');
  need(/if \(!delivered && reqId && parentAddressable\)[\s\S]{0,180}?enqueueAgentNote\(reqId, note, terminalMetadata, \{ suppressAutoResume: policy\.suppressAutoResume \}\)/.test(delivery),
    'non-Codex active parents must queue the exact terminal metadata inside the current loop');

  const activeAck = functionBody(s.main, 'function recordActiveTurnInjectedWake', 2400);
  need(/if \(!pending\.includes\(note\)\) pending\.push\(note\)/.test(activeAck),
    'duplicate active-turn completion notes must coalesce');
  need(/eventId\.replace\(\/:\\d\+\$\/, ''\)/.test(activeAck)
      && /schedulePartialCleanupAfterAck\(getSubagentWakeStore\(\)\.ackByJobIds\(jobIds\)\)/.test(activeAck),
    'active-turn settlement must ACK bare job ids exactly once and reclaim artifacts');

  const resume = functionBody(s.main, 'async function maybeAutoResumeSession', 1700);
  need(/if \(sessionLiveRequest\.has\(sid\)\) return;/.test(resume),
    'auto-wake must refuse every currently-active parent');
  need(/if \(!hasFreshResumableDurableResults\(sid\) && !elxrWorkMandate\.has\(sid\)\) return;/.test(resume),
    'wholly notify-only/suppressed completion queues must never start a turn');

  const finish = functionBody(s.main, 'function finishLiveSessionRequest', 5200);
  need(/const suppress = entry\.suppressAutoResume \|\| noteSuppressesAutoResume\(entry\.note\);/.test(finish)
      && /if \(queuedResumable\)/.test(finish),
    'terminal-race leftovers must recover envelope suppression before any deferred wake');
  need(/hasResumableQueuedForTarget\(agentTargetKey\(\{ kind: 'session', sessionId: wakeSid \}\)\)/.test(finish),
    'turn settlement must ignore queued deliberate-stop envelopes when deciding whether to wake');
  need(/hasResumableQueuedForTarget[\s\S]{0,500}?!e\.suppressAutoResume/.test(s.wake),
    'wake-store resumable query must exclude suppressAutoResume envelopes');
  return failures;
}

const failures = validate(snapshot);
if (failures.length) {
  console.error('check-auto-wake-active-notify: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}

const lifecycleOut = join(artifactDir, `subagent-lifecycle-${process.pid}.mjs`);
const wakeOut = join(artifactDir, `subagent-wake-${process.pid}.mjs`);
try {
  await Promise.all([
    build({
      entryPoints: [lifecyclePath],
      outfile: lifecycleOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    }),
    build({
      entryPoints: [wakePath],
      outfile: wakeOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    }),
  ]);
  const lifecycle = await import(`${pathToFileURL(lifecycleOut).href}?v=${Date.now()}`);
  const wake = await import(`${pathToFileURL(wakeOut).href}?v=${Date.now()}`);

                                   
  const cases = [
    [{ parentTurnActive: true, terminalSuppressed: false }, true, 'active normal completion'],
    [{ parentTurnActive: true, terminalSuppressed: true }, true, 'active deliberate stop'],
    [{ parentTurnActive: false, terminalSuppressed: true }, true, 'idle deliberate stop'],
    [{ parentTurnActive: false, terminalSuppressed: false }, false, 'idle normal completion'],
  ];
  for (const [input, expected, label] of cases) {
    if (lifecycle.completionAutoResumeSuppressed(input) !== expected) {
      throw new Error(`completion policy mismatch: ${label}`);
    }
  }

                                                                                
                                                                       
  const state = {
    parentActive: true,
    notices: 0,
    activeNotes: new Set(),
    idleJobs: new Set(),
    wakeScheduled: false,
    resumedTurns: 0,
    wakeMarkers: 0,
  };
  const complete = (jobId, terminalSuppressed = false) => {
    state.notices++;
    const suppress = lifecycle.completionAutoResumeSuppressed({
      parentTurnActive: state.parentActive,
      terminalSuppressed,
    });
    if (state.parentActive) {
      state.activeNotes.add(jobId);
      return;
    }
    state.idleJobs.add(jobId);
    if (!suppress) state.wakeScheduled = true;
  };
  complete('active-1');
  complete('active-1');
  complete('active-2');
  if (state.activeNotes.size !== 2 || state.wakeScheduled || state.resumedTurns || state.wakeMarkers) {
    throw new Error('active completion simulation created a synthetic wake or failed to coalesce duplicates');
  }
  state.parentActive = false;
  complete('idle-1');
  complete('idle-2');
  if (state.wakeScheduled) {
    state.resumedTurns++;
    state.wakeMarkers++;
    state.wakeScheduled = false;
    state.idleJobs.clear();
  }
  if (state.resumedTurns !== 1 || state.wakeMarkers !== 1 || state.idleJobs.size !== 0) {
    throw new Error('idle completion batch did not coalesce to one real wake turn');
  }

                                                                                
                                                                 
  let persistedActive;
  const activeStore = new wake.SubagentWakeStore((next) => { persistedActive = structuredClone(next); });
  activeStore.enqueue({
    jobId: 'job-active',
    agentId: 'agent-active',
    attempt: 1,
    parent: { kind: 'session', sessionId: 'session-active' },
    status: 'done',
    title: 'active completion',
    body: 'done [event:job-active:1]',
    suppressAutoResume: true,
  });
  const activeRestart = new wake.SubagentWakeStore(() => {}, persistedActive);
  const activeLeased = activeRestart.leaseForTarget(wake.agentTargetKey({ kind: 'session', sessionId: 'session-active' }));
  if (activeLeased.length !== 1 || lifecycle.canAutoResume(activeLeased) !== false) {
    throw new Error('restart replay laundered an active-origin completion into an auto-wake');
  }
  const activeQueuedStore = new wake.SubagentWakeStore(() => {}, persistedActive);
  if (activeQueuedStore.hasResumableQueuedForTarget(wake.agentTargetKey({ kind: 'session', sessionId: 'session-active' }))) {
    throw new Error('queued deliberate-stop envelope was reported as resumable');
  }

  let persistedIdle;
  const idleStore = new wake.SubagentWakeStore((next) => { persistedIdle = structuredClone(next); });
  for (const jobId of ['job-idle-1', 'job-idle-2']) {
    idleStore.enqueue({
      jobId,
      agentId: `agent-${jobId}`,
      attempt: 1,
      parent: { kind: 'session', sessionId: 'session-idle' },
      status: 'done',
      title: jobId,
      body: `done [event:${jobId}:1]`,
    });
  }
  const idleRestart = new wake.SubagentWakeStore(() => {}, persistedIdle);
  if (!idleRestart.hasResumableQueuedForTarget(wake.agentTargetKey({ kind: 'session', sessionId: 'session-idle' }))) {
    throw new Error('queued ordinary completion was not reported as resumable');
  }
  const idleLeased = idleRestart.leaseForTarget(wake.agentTargetKey({ kind: 'session', sessionId: 'session-idle' }));
  if (idleLeased.length !== 2 || lifecycle.canAutoResume(idleLeased) !== true) {
    throw new Error('restart replay failed to preserve idle completion wakeability');
  }

                                                                              
                                                                           
  let persistedAck;
  const ackStore = new wake.SubagentWakeStore((next) => { persistedAck = structuredClone(next); });
  for (const attempt of [1, 2]) {
    ackStore.enqueue({
      jobId: 'job-ack',
      agentId: 'agent-ack',
      attempt,
      parent: { kind: 'session', sessionId: 'session-ack' },
      status: 'done',
      title: 'ack',
      body: `done [event:job-ack:${attempt}]`,
    });
  }
  const tokens = wake.extractEventIds('done [event:job-ack:1]\ndone [event:job-ack:2]');
  const bareJobIds = [...new Set(tokens.map((eventId) => eventId.replace(/:\d+$/, '')))];
  const acked = ackStore.ackByJobIds(bareJobIds);
  if (bareJobIds.length !== 1 || bareJobIds[0] !== 'job-ack' || acked.length !== 2
      || ackStore.snapshot().envelopes.length !== 0) {
    throw new Error('active completion ACK did not coalesce duplicate attempts exactly once');
  }
} finally {
  rmSync(lifecycleOut, { force: true });
  rmSync(wakeOut, { force: true });
}

const mutants = [
  ['lifecycle', 'return input.parentTurnActive || input.terminalSuppressed;', 'return input.terminalSuppressed;'],
  ['main', 'parentTurnActive: !!reqId,', 'parentTurnActive: false,'],
  ['main', 'const deliberateStamp = deliberateStopNoteStamp(policy.suppressAutoResume);', 'const deliberateStamp = deliberateStopNoteStamp(false);'],
  ['main', 'suppressAutoResume: policy.suppressAutoResume || undefined,', 'suppressAutoResume: false || undefined,'],
  ['main', 'if (queued && !policy.suppressAutoResume)', 'if (queued)'],
  ['main', 'if (!pending.includes(note)) pending.push(note);', 'pending.push(note);'],
  ['main', ".map((eventId) => eventId.replace(/:\\d+$/, ''))", '.map((eventId) => eventId)'],
  ['main', 'if (sessionLiveRequest.has(sid)) return;', 'if (false) return;'],
  ['main', 'const suppress = entry.suppressAutoResume || noteSuppressesAutoResume(entry.note);', 'const suppress = false;'],
  ['main', 'hasResumableQueuedForTarget(agentTargetKey({ kind: \'session\', sessionId: wakeSid }))', 'hasQueuedForTarget(agentTargetKey({ kind: \'session\', sessionId: wakeSid }))'],
  ['wake', '&& !e.suppressAutoResume\n        && e.attempts', '&& e.attempts'],
];
for (const [file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutant target missing: ${file}:${from}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (validate(mutant).length === 0) throw new Error(`removal mutant survived: ${file}:${from}`);
}

console.log('check-auto-wake-active-notify: active notify-only + idle exact-once wake OK');
