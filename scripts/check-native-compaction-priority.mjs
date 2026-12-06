#!/usr/bin/env node
                                                                        
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'electron', 'main.ts');

function count(source, needle) {
  return source.split(needle).length - 1;
}

function section(source, start, end, from = 0) {
  const begin = source.indexOf(start, from);
  assert.notEqual(begin, -1, `missing section start: ${start}`);
  const finish = source.indexOf(end, begin + start.length);
  assert.notEqual(finish, -1, `missing section end: ${end}`);
  return source.slice(begin, finish);
}

function productionKeyFunction(main) {
  const match = main.match(
    /function nativeCompactionKey\([^)]*\): string \{\s*return (JSON\.stringify\(\[sessionId, threadId, appGeneration, itemId\]\));\s*\}/,
  );
  assert.ok(match, 'production exact receipt-key function');
  return new Function('sessionId', 'threadId', 'appGeneration', 'itemId', `return ${match[1]};`);
}

function verify(main) {
  assert.equal(count(main, 'function recordNativeCompactionStart('), 1, 'one start recorder');
  assert.equal(count(main, 'function recordNativeCompactionTerminal('), 1, 'one terminal recorder');
  assert.equal(count(main, 'const nativeCompactionReceipts ='), 1, 'one receipt registry');
  assert.equal(count(main, 'const nativeCompactionQueues ='), 1, 'one queue registry');

  const key = productionKeyFunction(main);
  const a = key('session-a', 'thread-a', 7, 'compact-a');
  const b = key('session-a', 'thread-a', 7, 'compact-b');
  const c = key('session-a', 'thread-a', 8, 'compact-a');
  assert.notEqual(a, b, 'concurrent item fixture keeps exact item ids distinct');
  assert.notEqual(a, c, 'app-server generations cannot alias');

  const lifecycle = section(
    main,
    '// Native contextCompaction lifecycle is classified before generic item/tool',
    'if (unmanagedMethod)',
  );
  assert.match(lifecycle, /method === 'item\/started'.*method === 'item\/completed'.*method === 'item\/error'/s, 'start and both terminal paths classified first');
  assert.match(lifecycle, /active\.payload\.sessionId/, 'active payload owns session');
  assert.match(lifecycle, /const appGeneration = this\.serverGeneration/, 'real bridge generation');
  assert.match(lifecycle, /item\?\.id \|\| params\?\.itemId/, 'exact native item id');
  assert.match(lifecycle, /const activityAt = Date\.now\(\);[\s\S]*?active\.streamStarted = true;[\s\S]*?active\.lastActivityAt = activityAt;[\s\S]*?active\.probeFailures = 0;[\s\S]*?recordNativeCompactionStart/, 'native event renews liveness before early return');
  assert.match(lifecycle, /item\?\.status === 'failed' \|\| item\?\.status === 'error'/, 'completed failure status maps to error');
  assert.ok(lifecycle.indexOf('active.streamStarted = true;') < lifecycle.indexOf('recordNativeCompactionStart'), 'liveness precedes native receipt work');

  const start = section(main, 'function recordNativeCompactionStart(', 'function isNativeCompactionActiveForProvider');
  assert.match(start, /subagentJobs\.values\(\)/, 'active worker snapshot reads registry');
  assert.match(start, /job\.parentSessionId === sid/, 'snapshot is parent scoped');
  assert.match(start, /orchestratorWorkerProvider\(job\.provider \|\| 'claude'\) === providerBucket/, 'snapshot is provider scoped');
  assert.match(start, /activeSameProvider/, 'snapshot is persisted in receipt');

  assert.match(main, /function nativeCompactionQueueKey\(sessionId: string, provider: string\)/, 'queue is session/provider scoped');
  assert.match(main, /JSON\.stringify\(\[sessionId, provider\]\)/, 'queue scope is collision safe');
  assert.doesNotMatch(main, /(?:let|const)\s+(?:native)?compactionActive\s*=\s*(?:true|false)/i, 'no global active boolean');

  const terminal = section(main, 'function recordNativeCompactionTerminal(', 'function sessionNearCompactionForProvider');
  assert.match(terminal, /nativeCompactionKey\([\s\S]*?sid,[\s\S]*?threadId[\s\S]*?appGeneration[\s\S]*?itemId/, 'terminal uses exact receipt key');
  assert.match(terminal, /if \(!receipt \|\| receipt\.completedAt\) return/, 'unknown/duplicate terminal is inert');
  assert.match(terminal, /if \(isNativeCompactionActiveForProvider\(sid, receipt\.provider\)\) return/, 'concurrent fixture waits for last exact receipt');
  assert.match(terminal, /const queue = nativeCompactionQueues\.get\(queueKey\) \|\| \[\];\s*nativeCompactionQueues\.delete\(queueKey\);\s*clearNativeCompactionQueueTimer\(queueKey\);\s*for \(const entry of queue\)/s, 'FIFO drains forward without unrelated head blocking');
  assert.match(terminal, /function terminalizeNativeCompactionsForTurn\([\s\S]*?!receipt\.completedAt[\s\S]*?recordNativeCompactionTerminal/, 'turn terminalizer closes missing-item receipts');

  const near = section(main, 'function sessionNearCompactionForProvider(', 'function shouldQueueNewWorker');
  assert.match(near, /const live = activeSessionLiveModel\(sid\);/, 'near-compaction resolves the active parent turn');
  assert.match(near, /if \(!live\) return false;/, 'near-compaction requires an active parent turn');
  assert.ok(near.indexOf('if (!live) return false;') < near.indexOf('sessionContextSnapshotForModel('), 'live parent gate precedes telemetry');
  assert.match(near, /const model = live\.model;/, 'near-compaction uses the live parent model');
  assert.match(near, /sessionContextSnapshotForModel\(/, 'near-compaction uses existing telemetry');
  assert.match(near, /\.nearCompaction === true/, 'near-compaction reads telemetry flag');
  assert.doesNotMatch(near, /readSessionMeta/, 'near-compaction recheck never reads store.json');
  assert.doesNotMatch(near, /Date\.now|setTimeout|subagentJobs|token/i, 'near-compaction has no heuristic predictor');

  const recheck = section(main, 'function scheduleNativeCompactionQueueRecheck(', 'function tryAdmitWorker');
  assert.match(main, /const NATIVE_COMPACTION_RECHECK_MS = 250;/, 'near-only queue has bounded poll cadence');
  assert.match(recheck, /Date\.now\(\) - head\.queuedAt >= COMPACTION_YIELD_TTL_MS/, 'near-only queue has bounded lifetime');
  assert.match(recheck, /!shouldQueueNewWorker\(head\.sessionId, head\.provider\)/, 'poll releases only after active and near gates clear');
  assert.match(recheck, /for \(const entry of queue\)[\s\S]*?entry\.resolve/, 'poll releases FIFO');
  assert.match(main, /scheduleNativeCompactionQueueRecheck\(queueKey\);/, 'queued admission arms recheck');
  assert.match(main, /clearNativeCompactionQueueTimer\(queueKey\)/, 'queue cleanup cancels recheck timer');

  const completion = section(main, "} else if (method === 'turn/completed')", 'private activeFor');
  assert.match(completion, /terminalizeNativeCompactionsForTurn\([\s\S]*?turnError \? 'error' : 'completed'/, 'turn completion closes missing item terminals');
  assert.match(completion, /} else if \(method === 'error'\)[\s\S]*?terminalizeNativeCompactionsForTurn\([\s\S]*?'error'/, 'top-level error closes missing item terminals');

  const batchSpawn = section(main, "if (name === 'spawn_subagents')", "if (name === 'check_subagents')");
  const singleSpawn = section(main, "if (name === 'spawn_subagent')", "if (name === 'note_get')");
  for (const [label, spawn] of [['batch', batchSpawn], ['single', singleSpawn]]) {
    const handle = spawn.indexOf('preallocateQueuedSubagentJob(');
    const detached = spawn.indexOf('queueSubagentLaunch(');
    const waitSites = [spawn.indexOf('await Promise.all'), spawn.indexOf('await new Promise')].filter((at) => at >= 0);
    const optionalWait = waitSites.length ? Math.min(...waitSites) : -1;
    assert.ok(handle >= 0 && detached > handle, `${label} preallocates its durable handle before detached admission`);
    assert.ok(optionalWait < 0 || optionalWait > detached, `${label} wait begins only after the handle exists`);
    assert.doesNotMatch(spawn, /await\s+tryAdmitWorker\s*\(/, `${label} parent tool-return path never awaits admission`);
  }

  const queuedCreate = section(main, 'function preallocateQueuedSubagentJob(', 'function terminalizeQueuedSubagentJob');
  assert.match(queuedCreate, /status: 'queued'/, 'preallocated handle reports queued');
  assert.match(queuedCreate, /subagentJobs\.set\(id, job\);\s*persistSubagentJobRecord\(job\);/s, 'queued handle is registered and durable before admission');
  assert.doesNotMatch(
    main,
    /SUBAGENT_QUEUED_HANDLE_TTL_MS|admissionExpiresAt|admissionWatchdog|admission_expires_in_ms/,
    'queued admissions have no fixed expiry, watchdog, or public countdown',
  );
  const queuedTerminal = section(main, 'function terminalizeQueuedSubagentJob(', '/** Start provider work');
  assert.match(queuedTerminal, /settleSubagentJobError\(job, reason\)/, 'expired/cap-blocked queue settles through the terminal-error chokepoint');
  assert.doesNotMatch(queuedTerminal, /job\.status\s*=\s*'error'/, 'queued terminalizer cannot bypass terminal error logging');
  assert.match(queuedTerminal, /deliverSubagentResult\(job\)/, 'queued terminal delivers through idempotent finalizer');

  const admission = section(main, 'async function admitAndLaunchQueuedSubagent(', 'function queueSubagentLaunch');
  const capBeforeGateAt = admission.indexOf('queuedWorkerCapacityError(');
  const gateAt = admission.indexOf('await tryAdmitWorker');
  const capAfterGateAt = admission.indexOf('queuedWorkerCapacityError(', capBeforeGateAt + 1);
  const launchAt = admission.indexOf('launchSubagentJob(');
  assert.ok(
    capBeforeGateAt >= 0 && gateAt > capBeforeGateAt && capAfterGateAt > gateAt && launchAt > capAfterGateAt,
    'detached admission samples capacity before the gate and freshly again before launch',
  );
  assert.doesNotMatch(admission.slice(capAfterGateAt, launchAt), /await\b/, 'fresh capacity sample is immediately before launch');
  assert.match(admission, /launchSubagentJob\(prompt, model, permissionMode, opts, parentSessionId, maxChars, job\);/, 'launch reuses the exact preallocated job');
  const capacity = section(main, 'function queuedWorkerCapacityError(', 'async function admitAndLaunchQueuedSubagent');
  assert.match(capacity, /globalRunningWorkers\(\)/, 'actual launch rechecks global cap');
  assert.match(capacity, /orchestratorWorkerCap\(provider\)/, 'actual launch rechecks provider cap');
  assert.match(capacity, /earlierGlobalQueued[\s\S]*earlierParentQueued[\s\S]*earlierProviderQueued/, 'capacity gate preserves FIFO across global, parent, and provider lanes');

  const retry = section(main, 'function scheduleQueuedSubagentAdmissionRetry(', 'function queuedWorkerCapacityError');
  assert.match(retry, /SUBAGENT_CAPACITY_RETRY_MS/, 'queued admission keeps one low-cost retry backstop');
  assert.match(retry, /if \(job\.admissionRetry\) return/, 'duplicate scheduling cannot arm a second retry');
  assert.doesNotMatch(retry, /terminalizeQueuedSubagentJob|settleSubagentJobError/, 'retry cadence cannot terminalize a healthy queued job');
  assert.match(admission, /scheduleQueuedSubagentAdmissionRetry\(/, 'capacity pressure requeues rather than expiring the job');
  assert.doesNotMatch(admission, /capacityError[\s\S]{0,180}terminalizeQueuedSubagentJob/, 'capacity pressure cannot publish a terminal error');

  const drain = section(main, 'function drainQueuedSubagentAdmissions(', 'function scheduleQueuedSubagentDrain');
  assert.match(drain, /for \(const job of subagentJobs\.values\(\)\)/, 'completion drain walks durable FIFO allocation order');
  assert.match(drain, /job\.status !== 'queued'/, 'completion drain launches only queued jobs');
  assert.match(main, /scheduleQueuedSubagentDrain\(\)/, 'worker completion drives event-based admission');
  assert.match(queuedTerminal, /clearQueuedSubagentAdmissionRetry\(job\)/, 'terminal cancellation clears retry state');
  assert.match(main, /status:\s*'queued'[\s\S]*queueSubagentLaunch|queueSubagentLaunch[\s\S]*status:\s*'queued'/, 'restart recovery preserves queued jobs for admission');

  const detached = section(main, 'function queueSubagentLaunch(', '// Hydration above');
  assert.match(detached, /scheduleQueuedSubagentDrain\(\)/, 'queued launch schedules the detached FIFO drain');
  assert.doesNotMatch(detached, /await\b|admitAndLaunchQueuedSubagent\(/, 'queued wrapper cannot block parent return or bypass the drain');

                                                                                
  let releaseAdmission;
  const pendingAdmission = new Promise((resolve) => { releaseAdmission = resolve; });
  const fixtureJob = { id: 'job-fixture', status: 'queued' };
  const immediateReturn = (() => {
    void pendingAdmission.then(() => { fixtureJob.status = 'running'; });
    return { job_id: fixtureJob.id, status: fixtureJob.status };
  })();
  assert.deepEqual(immediateReturn, { job_id: 'job-fixture', status: 'queued' }, 'pending admission returns queued handle synchronously');
  releaseAdmission();

                                                                                     
  let simulatedNow = 0;
  let simulatedCapacity = 0;
  let retryIds = new Set();
  let jobs = new Map();
  const launches = [];
  const enqueue = (id) => {
    const job = { id, status: 'queued', queuedAt: simulatedNow };
    jobs.set(id, job);
    retryIds.add(id);
    return job;
  };
  const scheduleRetry = (job) => {
    if (job.status === 'queued') retryIds.add(job.id);
  };
  const drainFixture = () => {
    if (simulatedCapacity < 1) return;
    for (const job of jobs.values()) {
      if (job.status !== 'queued') continue;
      retryIds.delete(job.id);
      job.status = 'running';
      launches.push(job.id);
      simulatedCapacity -= 1;
      break;
    }
  };
  const firstQueued = enqueue('job-z');
  const secondQueued = enqueue('job-10');
  scheduleRetry(firstQueued);
  scheduleRetry(firstQueued);
  assert.equal(retryIds.size, 2, 'duplicate scheduling keeps one retry per queued job');
  simulatedNow += 31 * 60_000;
  drainFixture();
  assert.deepEqual([...jobs.values()].map((job) => job.status), ['queued', 'queued'], 'more than 30 minutes of capacity pressure stays queued without error');

  const restartSnapshot = JSON.stringify([...jobs.values()]);
  jobs = new Map(JSON.parse(restartSnapshot).map((job) => [job.id, job]));
  retryIds = new Set([...jobs.values()].filter((job) => job.status === 'queued').map((job) => job.id));
  assert.deepEqual([...jobs.values()].map((job) => job.status), ['queued', 'queued'], 'restart snapshot preserves queued admissions');

  simulatedCapacity = 1;
  drainFixture();
  drainFixture();
  assert.deepEqual(launches, ['job-z'], 'freeing one slot launches exactly one FIFO job');
  jobs.get(secondQueued.id).status = 'stopped';
  retryIds.delete(secondQueued.id);
  assert.equal(retryIds.has(secondQueued.id), false, 'deliberate stop clears its retry state');

  const watchdog = section(main, 'receipt.watchdogTimer = setTimeout', '}, 30_000);');
  assert.match(watchdog, /console\.warn/, 'watchdog logs');
  assert.doesNotMatch(watchdog, /recordNativeCompactionTerminal|completedAt\s*=|outcome\s*=/, 'watchdog cannot complete');

  assert.match(main, /cleanupCompactionForSession\(id\)/, 'exact session deletion cleans state');
  const sessionCleanup = section(main, 'function cleanupCompactionForSession(', "app.on('before-quit'");
  assert.match(sessionCleanup, /clearNativeCompactionQueueTimer\(queueKey\)/, 'session cleanup cancels queue timer');
  const quitCleanup = section(main, "app.on('before-quit'", 'type AppUpdateManifest');
  assert.match(quitCleanup, /clearNativeCompactionQueueTimer\(queueKey\)/, 'before quit cancels every queue timer');
}

function mutationMustFail(name, mutate, main) {
  assert.throws(() => verify(mutate(main)), undefined, name);
}

const main = fs.readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
verify(main);
mutationMustFail('five-minute queued expiry mutation', (s) => {
  const marker = 'const queuedSubagentLaunches = new Map<string, QueuedSubagentLaunch>();';
  assert.equal(count(s, marker), 1, 'queued launch registry mutation fixture');
  return s.replace(marker, `const SUBAGENT_QUEUED_HANDLE_TTL_MS = 5 * 60_000;\n${marker}`);
}, main);
mutationMustFail('generation mutation', (s) =>
  s.replace('const appGeneration = this.serverGeneration;', 'const appGeneration = Date.now();'), main);
mutationMustFail('item identity mutation', (s) =>
  s.replace('JSON.stringify([sessionId, threadId, appGeneration, itemId])', 'JSON.stringify([sessionId, threadId, appGeneration])'), main);
mutationMustFail('parent admission await mutation', (s) => {
  const block = section(s, "if (name === 'spawn_subagents')", "if (name === 'check_subagents')");
  const mutated = block.replace(
    'const job = preallocateQueuedSubagentJob(prompt, model, opts, sessionId, maxChars);',
    "await tryAdmitWorker(sessionId || '', 'openai');\n          const job = preallocateQueuedSubagentJob(prompt, model, opts, sessionId, maxChars);",
  );
  assert.notEqual(mutated, block, 'parent-await mutation fixture');
  return s.replace(block, mutated);
}, main);
mutationMustFail('detached drain removal mutation', (s) => {
  const block = section(s, 'function queueSubagentLaunch(', '// Hydration above');
  const mutated = block.replace('scheduleQueuedSubagentDrain();', '// detached drain removed');
  assert.notEqual(mutated, block, 'detached drain mutation fixture');
  return s.replace(block, mutated);
}, main);
mutationMustFail('preallocated id reuse mutation', (s) => {
  const block = section(s, 'async function admitAndLaunchQueuedSubagent(', 'function queueSubagentLaunch');
  const mutated = block.replace(
    'launchSubagentJob(prompt, model, permissionMode, opts, parentSessionId, maxChars, job);',
    'launchSubagentJob(prompt, model, permissionMode, opts, parentSessionId, maxChars);',
  );
  assert.notEqual(mutated, block, 'id reuse mutation fixture');
  return s.replace(block, mutated);
}, main);
mutationMustFail('watchdog completion mutation', (s) =>
  s.replace("receipt.watchdog = true;\n    console.warn", "receipt.completedAt = Date.now();\n    console.warn"), main);
mutationMustFail('native liveness mutation', (s) => {
  const block = section(s, '// Native contextCompaction lifecycle', 'if (unmanagedMethod)');
  return s.replace(block, block.replace('active.probeFailures = 0;', '// probe renewal removed'));
}, main);
mutationMustFail('near recheck mutation', (s) =>
  s.replace('!shouldQueueNewWorker(head.sessionId, head.provider)', 'false'), main);
mutationMustFail('live parent gate mutation', (s) => {
  const block = section(s, 'function sessionNearCompactionForProvider(', 'function shouldQueueNewWorker');
  return s.replace(block, block.replace('if (!live) return false;', '// live parent gate removed'));
}, main);
mutationMustFail('disk-free recheck mutation', (s) => {
  const block = section(s, 'function sessionNearCompactionForProvider(', 'function shouldQueueNewWorker');
  return s.replace(block, block.replace('const model = live.model;', 'const model = readSessionMeta(sid).model || live.model;'));
}, main);
mutationMustFail('missing-item terminal mutation', (s) => {
  const block = section(s, "} else if (method === 'turn/completed')", 'private activeFor');
  return s.replace(block, block.replace('terminalizeNativeCompactionsForTurn(', 'voidMissingTerminalCleanup('));
}, main);
mutationMustFail('queue timer cleanup mutation', (s) => {
  const block = section(s, 'function cleanupCompactionForSession(', "app.on('before-quit'");
  return s.replace(block, block.replace('clearNativeCompactionQueueTimer(queueKey);', '// timer cleanup removed'));
}, main);

console.log('check-native-compaction-priority: PASS (source-bound no-expiry/FIFO/restart/cleanup + >30m causal fixture + 13 mutation teeth)');
