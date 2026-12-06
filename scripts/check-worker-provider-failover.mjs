#!/usr/bin/env node
                                                                                
                                                                          
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const main = readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const wake = readFileSync(new URL('../electron/subagentWake.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function functionText(source, name, fileName = 'main.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = source.slice(node.getStart(sf), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function variableOptionText(source, variableName, optionName, fileName = 'main.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (found) return;
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === variableName
      && ts.isNewExpression(node.initializer) && node.initializer.arguments?.length) {
      const options = node.initializer.arguments[0];
      if (ts.isObjectLiteralExpression(options)) {
        const option = options.properties.find((property) =>
          ts.isPropertyAssignment(property) && property.name.getText(sf) === optionName);
        if (option && ts.isPropertyAssignment(option)) found = option.initializer.getText(sf);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };
const canonical = functionText(main, 'canonicalWorkerModelId');
const choose = functionText(main, 'chooseWorkerRecoveryTarget');
const run = functionText(main, 'runSubagent');
const catalog = functionText(main, 'workerRecoveryCatalog');
const preallocate = functionText(main, 'preallocateQueuedSubagentJob');
const launch = functionText(main, 'launchSubagentJob');
const capacity = functionText(main, 'queuedWorkerCapacityError');
const scheduleCapacityRetry = functionText(main, 'scheduleQueuedSubagentAdmissionRetry');
const clearCapacityRetry = functionText(main, 'clearQueuedSubagentAdmissionRetry');
const admitQueued = functionText(main, 'admitAndLaunchQueuedSubagent');
const queueLaunch = functionText(main, 'queueSubagentLaunch');
const terminalizeQueued = functionText(main, 'terminalizeQueuedSubagentJob');
const reapJob = functionText(main, 'reapSubagentJob');
const pruneJobRecords = functionText(main, 'pruneSubagentJobRecords');
const hydrateRecovery = functionText(main, 'hydrateInterruptedWorkerRecovery');
const drainQueued = functionText(main, 'drainQueuedSubagentAdmissions');
const classify = functionText(wake, 'classifyWorkerFailure', 'subagentWake.ts');
const reap = functionText(main, 'reapUnreferencedSubagentPartials');

let classifyFailure;
try {
  const compiledClassifier = ts.transpileModule(/^export\s/.test(classify) ? classify : 'export ' + classify, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, strict: true },
    fileName: 'subagentWake.ts',
  }).outputText;
  classifyFailure = (await import('data:text/javascript;base64,' + Buffer.from(compiledClassifier).toString('base64'))).classifyWorkerFailure;
} catch (error) {
  failures.push('worker failure classifier did not execute: ' + (error instanceof Error ? error.message : String(error)));
}

async function loadResolvedReceiptPolicy(source = main) {
  const policySource = variableOptionText(source, 'contextFabricRuntime', 'isSuccessfulToolResult');
  if (!policySource) throw new Error('main ContextFabric runtime receipt policy is missing');
  const toolFailedSource = functionText(source, 'toolFailed');
  if (!toolFailedSource) throw new Error('main tool failure classifier is missing');
  const compiled = ts.transpileModule(`${toolFailedSource}\nexport const policy = ${policySource};`, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, strict: true },
    fileName: 'context-fabric-main-policy.ts',
  }).outputText;
  return (await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'))).policy;
}

async function runResolvedReceiptOracle(policy, needFn = need, persistResolvedFailures = true) {
  const need = needFn;
  const receipts = new Map();
  let executions = 0;
  const executeExactlyOnce = async (requestId, toolCallId, execute) => {
    const key = `${requestId}:${toolCallId}`;
    if (receipts.has(key)) return receipts.get(key).result;
    const result = await execute();
    const receipt = { status: policy(result) ? 'completed' : 'failed', result };
    if (receipt.status === 'completed' || persistResolvedFailures) receipts.set(key, receipt);
    return result;
  };

  const first = await executeExactlyOnce('request-error-receipt', 'tool-error-receipt', async () => {
    executions += 1;
    return 'error: mutator timed out after committing';
  });
  const replay = await executeExactlyOnce('request-error-receipt', 'tool-error-receipt', async () => {
    executions += 1;
    return 'duplicate mutation';
  });
  need(executions === 1 && replay === first,
    'live receipt oracle: a resolved error result must execute once and replay by requestId+toolCallId');
  need(receipts.get('request-error-receipt:tool-error-receipt')?.status === 'failed',
    'live receipt oracle: a resolved error result must persist with failed status');

  let thrownExecutions = 0;
  await executeExactlyOnce('request-thrown', 'tool-thrown', async () => {
    thrownExecutions += 1;
    throw new Error('execution rejected before returning a receipt');
  }).then(
    () => need(false, 'live receipt oracle: a thrown execution must still reject'),
    () => {},
  );
  const recovered = await executeExactlyOnce('request-thrown', 'tool-thrown', async () => {
    thrownExecutions += 1;
    return 'resolved after retry';
  });
  need(thrownExecutions === 2 && recovered === 'resolved after retry',
    'live receipt oracle: only a thrown execution may remain unreceipted and retry');
}

try {
  await runResolvedReceiptOracle(await loadResolvedReceiptPolicy());
  const mutationFailures = [];
  await runResolvedReceiptOracle(await loadResolvedReceiptPolicy(), (condition, message) => {
    if (!condition) mutationFailures.push(message);
  }, false);
  need(mutationFailures.some((message) => /resolved error result/.test(message)),
    'mutation tooth: dropping failed resolved receipts must flip the live receipt oracle red');
} catch (error) {
  failures.push('resolved receipt live oracle did not execute: ' + (error instanceof Error ? error.message : String(error)));
}

async function runCapacityQueueOracle(overrides = {}, needFn = need) {
  const need = needFn;
  const legacyExpiryMs = Number(overrides.legacyExpiryMs ?? (
    /SUBAGENT_QUEUED_HANDLE_TTL_MS\s*=\s*5\s*\*\s*60_000/.test(main) &&
    /admissionWatchdog\s*=\s*setTimeout/.test(preallocate)
      ? 5 * 60_000
      : 0
  ));
  const harnessSource = `
const SUBAGENT_CAPACITY_RETRY_MS = 1_000;
const GLOBAL_WORKER_CAP = 4;
const LEGACY_QUEUE_EXPIRY_MS = ${legacyExpiryMs};
let clock = 100;
let timerSeq = 0;
const timers = new Map();
const subagentJobs = new Map();
const physicallyActiveWorkers = new Set();
const launches = [];
const terminals = [];
const isQuittingForReal = false;
const Date = { now: () => clock };
function setTimeout(fn, ms) {
  const timer = { id: ++timerSeq, at: clock + ms, fn, unref() {} };
  timers.set(timer.id, timer);
  return timer;
}
function clearTimeout(timer) { if (timer) timers.delete(timer.id); }
function globalRunningWorkers() { return physicallyActiveWorkers.size; }
function orchestratorWorkerProvider(provider) { return provider === 'anthropic' ? 'claude' : provider; }
function orchestratorWorkerCap(provider) { return provider === 'openai' ? 1 : 2; }
function providerForModelMain() { return 'openai'; }
async function tryAdmitWorker() { return { admitted: true, queued: false }; }
function clearRunningWorkerRecovery() {}
function forgetQueuedSubagentLaunch() {}
function scheduleQueuedSubagentDrain() {}
function scheduleSubagentSnapshot() {}
function deliverSubagentResult() { return Promise.resolve(); }
function settleSubagentJobError(job, reason) {
  if (job.status !== 'queued' && job.status !== 'running') return false;
  job.status = 'error';
  job.error = String(reason);
  terminals.push({ id: job.id, reason: String(reason) });
  return true;
}
${overrides.clearCapacityRetry || clearCapacityRetry}
${overrides.scheduleCapacityRetry || scheduleCapacityRetry}
${overrides.capacity || capacity}
${overrides.terminalizeQueued || terminalizeQueued}
function launchSubagentJob(prompt, model, permissionMode, opts, parentSessionId, maxChars, job) {
  if (job.status !== 'queued') throw new Error('duplicate launch');
  clearQueuedSubagentAdmissionRetry(job);
  if (job.admissionWatchdog) clearTimeout(job.admissionWatchdog);
  job.admissionWatchdog = undefined;
  job.status = 'running';
  job.queuedAt = undefined;
  job.admissionExpiresAt = undefined;
  physicallyActiveWorkers.add(job.id);
  launches.push(job.id);
  return job;
}
${overrides.admitQueued || admitQueued}
let jobSeq = 0;
function makeJob() {
  const id = 'job-' + (++jobSeq);
  const job = {
    id,
    parentSessionId: 'parent',
    provider: 'openai',
    status: 'queued',
    startedAt: clock,
    queuedAt: clock,
  };
  subagentJobs.set(id, job);
  if (LEGACY_QUEUE_EXPIRY_MS > 0) {
    job.admissionExpiresAt = clock + LEGACY_QUEUE_EXPIRY_MS;
    job.admissionWatchdog = setTimeout(() => {
      terminalizeQueuedSubagentJob(job, 'worker admission expired before launch; no provider work was started');
    }, LEGACY_QUEUE_EXPIRY_MS);
  }
  clock += 1;
  return job;
}
async function admit(job) {
  await admitAndLaunchQueuedSubagent(job, 'brief', 'gpt-5.6-sol', 'workspace-write', {}, 'parent', 1_000, true);
}
function complete(job) {
  physicallyActiveWorkers.delete(job.id);
  job.status = 'done';
}
function restartQueued(job) {
  clearQueuedSubagentAdmissionRetry(job);
  if (job.admissionWatchdog) clearTimeout(job.admissionWatchdog);
  const durable = JSON.parse(JSON.stringify({
    id: job.id,
    parentSessionId: job.parentSessionId,
    provider: job.provider,
    status: job.status,
    startedAt: job.startedAt,
    queuedAt: job.queuedAt,
  }));
  subagentJobs.delete(job.id);
  subagentJobs.set(durable.id, durable);
  return durable;
}
function stop(job) { terminalizeQueuedSubagentJob(job, 'stopped deliberately'); }
async function flush() { for (let i = 0; i < 5; i += 1) await Promise.resolve(); }
async function advance(ms) {
  const target = clock + ms;
  for (;;) {
    const due = [...timers.values()]
      .filter((timer) => timer.at <= target)
      .sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!due) break;
    clock = due.at;
    timers.delete(due.id);
    due.fn();
    await flush();
  }
  clock = target;
  await flush();
}
function snapshot(job) {
  return {
    status: job.status,
    error: job.error,
    retryArmed: !!job.admissionRetry,
    watchdogArmed: !!job.admissionWatchdog,
    launchCount: launches.filter((id) => id === job.id).length,
    terminalCount: terminals.filter((entry) => entry.id === job.id).length,
    timerCount: timers.size,
  };
}
export { makeJob, admit, complete, restartQueued, stop, advance, snapshot };
`;
  const compiled = ts.transpileModule(harnessSource, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    fileName: 'capacity-queue-harness.ts',
  }).outputText;
  const harness = await import('data:text/javascript;base64,' + Buffer.from(compiled).toString('base64'));

  const first = harness.makeJob();
  await harness.admit(first);
  const second = harness.makeJob();
  await harness.admit(second);
  await harness.admit(second);
  let state = harness.snapshot(second);
  need(state.status === 'queued' && state.terminalCount === 0,
    'live capacity oracle: second GPT job must remain queued without an Activity error');
  need(state.retryArmed && state.timerCount === 1,
    'live capacity oracle: repeated admission must retain exactly one retry timer');

  await harness.advance(31 * 60_000);
  state = harness.snapshot(second);
  need(state.status === 'queued' && state.terminalCount === 0 && state.retryArmed,
    'live capacity oracle: over 30 minutes of healthy capacity pressure must remain queued without an error');

  const restored = harness.restartQueued(second);
  await harness.admit(restored);
  await harness.admit(restored);
  state = harness.snapshot(restored);
  need(state.status === 'queued' && state.terminalCount === 0 && state.retryArmed && state.timerCount === 1,
    'live capacity oracle: restart snapshot must restore one durable queued job with one retry');

  harness.complete(first);
  await harness.advance(1_000);
  state = harness.snapshot(restored);
  need(state.status === 'running' && state.launchCount === 1 && state.terminalCount === 0,
    'live capacity oracle: first completion must admit the second job exactly once');
  await harness.advance(2_000);
  need(harness.snapshot(restored).launchCount === 1,
    'live capacity oracle: a launched job must never be launched again');

  const stopped = harness.makeJob();
  await harness.admit(stopped);
  need(harness.snapshot(stopped).retryArmed,
    'live capacity oracle: stopped-job fixture must begin with an armed capacity retry');
  harness.stop(stopped);
  state = harness.snapshot(stopped);
  need(!state.retryArmed && state.timerCount === 0,
    'live capacity oracle: deliberate stop must clear its capacity retry');
}

try {
  await runCapacityQueueOracle();

  const mutationFailures = async (overrides) => {
    const caught = [];
    await runCapacityQueueOracle(overrides, (condition, message) => {
      if (!condition) caught.push(message);
    });
    return caught;
  };
  const duplicateTimerFailures = await mutationFailures({
    scheduleCapacityRetry: scheduleCapacityRetry.replace('  if (job.admissionRetry) return;\n', ''),
  });
  need(duplicateTimerFailures.some((message) => /exactly one retry timer/.test(message)),
    'mutation tooth: removing the single-timer latch must flip the live capacity oracle red');

  const stopCleanupFailures = await mutationFailures({
    terminalizeQueued: terminalizeQueued.replace('  clearQueuedSubagentAdmissionRetry(job);\n', ''),
  });
  need(stopCleanupFailures.some((message) => /deliberate stop must clear/.test(message)),
    'mutation tooth: removing terminal retry cleanup must flip the live stop oracle red');

  const expiryMutationFailures = await mutationFailures({ legacyExpiryMs: 5 * 60_000 });
  need(expiryMutationFailures.some((message) => /over 30 minutes/.test(message)),
    'mutation tooth: restoring a five-minute queued admission expiry must flip the live capacity oracle red');
} catch (error) {
  failures.push('capacity queue live oracle did not execute: ' + (error instanceof Error ? error.message : String(error)));
}

need(pkg.scripts?.['check:worker-provider-failover'] === 'node scripts/check-worker-provider-failover.mjs',
  'package.json must register check:worker-provider-failover');
need(!!canonical && /fable-5[\s\S]*claude-fable-5/.test(main),
  'canonicalWorkerModelId must map literal fable-5 to claude-fable-5');
need(/canonicalWorkerModelId\([\s\S]{0,240}orchestratorWorkerModelFloor/.test(main),
  'spawn handlers must canonicalize before the orchestrator model floor');
need(/canonicalWorkerModelId\(/.test(preallocate) && /canonicalWorkerModelId\(/.test(launch),
  'queue and launch seams must defensively canonicalize model ids');

need(/admissionRetry\?: NodeJS\.Timeout/.test(main),
  'queued jobs must own exactly one replaceable capacity re-admission timer');
need(/for \(const candidate of subagentJobs\.values\(\)\)/.test(capacity) && /if \(candidate\.id === job\.id\) break/.test(capacity),
  'capacity FIFO must follow durable allocation order rather than lexicographic job ids');
need(/earlierGlobalQueued/.test(capacity) && /earlierParentQueued/.test(capacity) && /earlierProviderQueued/.test(capacity),
  'capacity admission must preserve FIFO across global, parent, and provider lanes');
need(/SUBAGENT_CAPACITY_RETRY_MS/.test(scheduleCapacityRetry) && !/admissionExpiresAt|admissionWatchdog/.test(scheduleCapacityRetry),
  'capacity re-admission must use one low-cost cadence without a queue-time expiry');
need(/if \(job\.admissionRetry\) return/.test(scheduleCapacityRetry),
  'capacity pressure must never arm duplicate re-admission timers');
need(/scheduleQueuedSubagentAdmissionRetry\(/.test(admitQueued),
  'capacity pressure must schedule re-admission instead of terminalizing the durable job');
need(!/capacityError[\s\S]{0,180}terminalizeQueuedSubagentJob/.test(admitQueued),
  'capacity pressure must not publish a terminal Activity failure');
need(!/SUBAGENT_QUEUED_HANDLE_TTL_MS|admissionExpiresAt|admissionWatchdog/.test(main),
  'normal queued workers must have no fixed admission expiry or watchdog');
need(/status:\s*'queued'/.test(hydrateRecovery) && /queueSubagentLaunch|queuedSubagentLaunches/.test(hydrateRecovery),
  'restart hydration must preserve queued jobs and put them back into admission');
need(/job\.status === 'queued' \|\| job\.status === 'running'/.test(pruneJobRecords) && /!activeIds\.has\(value\.id\)/.test(pruneJobRecords),
  'history pruning must never delete queued or running durable job records');
need(/for \(const job of subagentJobs\.values\(\)\)/.test(drainQueued) && /status !== 'queued'/.test(drainQueued),
  'worker completion must drive an event-based FIFO queued-admission drain');
need(/scheduleQueuedSubagentDrain\(\)/.test(launch),
  'physical worker completion must schedule the queued-admission drain');
need(!/admission_expires_in_ms/.test(functionText(main, 'subagentJobView')),
  'public queued projection must not expose an admission countdown or expiry');
need(/rememberQueuedSubagentLaunch\(/.test(queueLaunch),
  'queue acceptance must durably record the restart launch descriptor before admission');
need(/forgetQueuedSubagentLaunch\(/.test(terminalizeQueued) && /forgetQueuedSubagentLaunch\(/.test(reapJob),
  'terminalization and reap must remove queued restart state');
need(/!gate\.admitted[\s\S]{0,220}scheduleQueuedSubagentAdmissionRetry/.test(admitQueued),
  'transient native compaction denial must requeue instead of terminalizing');
need(/job\.status === 'queued'\) clearQueuedSubagentAdmissionRetry\(job\)/.test(main),
  'clean quit must clear queued retry timers while preserving durable queue state');
for (const [label, body] of [
  ['launch', launch],
  ['terminalization', terminalizeQueued],
  ['reap', reapJob],
]) {
  need(/clearQueuedSubagentAdmissionRetry\(/.test(body), `${label} must clear queued capacity retry state`);
}
need(/clearTimeout\(job\.admissionRetry\)/.test(clearCapacityRetry) && /job\.admissionRetry = undefined/.test(clearCapacityRetry),
  'capacity retry cleanup must cancel and forget the timer');

need(!!choose, 'chooseWorkerRecoveryTarget pure policy must exist');
for (const token of ['triedTargets', 'unavailableProviders', "failureKind === 'generic'"]) {
  need(choose.includes(token), `worker recovery policy must account for ${token}`);
}
                                                                               
                                                         

const aliasCatalog = functionText(main, 'workerModelAliasCatalog');
need(/workerModelAliasCatalog\(\)/.test(catalog), 'worker recovery must consume the shared alias catalog');
need(/MOONSHOT_MODELS_MAIN/.test(aliasCatalog), 'worker recovery availability must include Moonshot models');
need(/CLAUDE_MODELS_MAIN/.test(aliasCatalog) && /XAI_MODELS_MAIN/.test(aliasCatalog), 'the shared alias catalog must include Claude and xAI models');
need(/const cls = classifyWorkerFailure\(rawMsg\);\s*if \(cls\.kind === 'generic'\) throw err;/.test(run),
  'generic application failures must preserve their original terminal error');
need(/failedAttempts/.test(run) && /attemptTrail/.test(run) && /recordTypedStop\(stopKind, exhausted\.message\)/.test(run),
  'runSubagent must settle one typed terminal error carrying the bounded attempt trail');
need(/buildWorkerAttemptRecoveryContext/.test(run) && /untrusted/i.test(run),
  'failed partial output must become bounded untrusted recovery context');
need(/roundAttemptProgress/.test(run) && /const failedProgress = roundAttemptProgress/.test(run),
  'failed-attempt thinking progress must survive a full rolling progress buffer');
need(/checkpointPartial\(true/.test(run), 'failed attempts must checkpoint partial output before reroute');
need(/wfEmit\('text',[\s\S]{0,500}(?:provider-failover|provider fallback|worker recovery)/i.test(run),
  'recovered provider attempts must remain visible as Workflow fallback text');
need(/workerToolReceiptKey/.test(run) && /getWorkerToolReceipt/.test(run) && /putWorkerToolReceipt/.test(run),
  'worker tools must reuse the shared requestId+toolCallId receipt cache');
need(main.includes('active.payload.workerJobId') && main.includes('workerToolReceiptKey(active.requestId'),
  'Codex dynamic worker tools must use the same receipt cache');
need(/stableToolCacheJson\(input\)/.test(functionText(main, 'workerToolInputFingerprint')),
  'tool receipts must reuse the existing stable executor serializer');
need(/codexBridge\.health\(\)\.authUnavailable/.test(functionText(main, 'locallyUnavailableWorkerProviders')),
  'recovery must skip OpenAI when its local auth circuit proves unavailable');
need(!/wfEmit\('error'[\s\S]{0,900}continue;/.test(run),
  'a recovered attempt must not emit a terminal Workflow error before continuing');

need(!!classify, 'worker failure classifier must exist');
for (const kind of ['auth-error', 'protocol-error', 'missing-model', 'provider-error', 'usage-limit', 'rate-limit']) {
  need(wake.includes(`'${kind}'`), `worker failure classifier must expose ${kind}`);
}
need(/\b403\b/.test(classify) && /revoked|unauthor|forbidden/i.test(classify),
  'classifier must recognize revoked/403 authentication');
need(/\b404\b/.test(classify) && /model/i.test(classify),
  'classifier must recognize missing-model 404s');
if (classifyFailure) {
  const kimi403 = classifyFailure('Kimi provider HTTP 403: authentication revoked');
  need(kimi403.kind === 'auth-error' && kimi403.provider === 'moonshot',
    'live oracle: Kimi HTTP 403 revoked auth must reroute as moonshot auth-error');
  const grokCap = classifyFailure('Grok xAI usage limit reached; credits exhausted');
  need(grokCap.kind === 'usage-limit' && grokCap.provider === 'xai',
    'live oracle: Grok usage cap must reroute as xAI usage-limit');
  const fable404 = classifyFailure('Anthropic API error 404 not_found_error: model fable-5');
  need(fable404.kind === 'missing-model' && fable404.provider === 'anthropic',
    'live oracle: literal fable-5 Anthropic 404 must reroute as missing-model');
}

need(!!reap, 'partial artifact reconciliation must exist');
need(/snapshot\.receipts/.test(reap) && /sourceArtifacts/.test(reap),
  'artifact reconciliation must protect receipt-owned recovery artifacts');
need(/lstatSync/.test(reap) && /isSymbolicLink/.test(reap) && /isFile/.test(reap),
  'artifact reconciliation must refuse links and delete regular files only');
need(/path\.relative/.test(reap) && /path\.isAbsolute/.test(reap),
  'artifact reconciliation must refuse path escapes');

if (failures.length) {
  for (const failure of failures) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('check-worker-provider-failover: PASS');
