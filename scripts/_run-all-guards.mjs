import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureProcessIdentity, createCommandTokenIdentity, killOwnedProcessTreeAsync } from './lib/owned-process.mjs';
import {
  createDigestCache,
  createExternalCache,
  createListingCache,
  fingerprintFromTrace,
  fingerprintMatches,
  guardIsCacheable,
  loadCache,
  readTraceDirectory,
  saveCache,
} from './lib/guard-input-cache.mjs';

const p_raw = readFileSync('package.json', 'utf8');
const p = JSON.parse(p_raw);
let manifestDigest = '';
let guardInvocations = new Map();
let committedGuardFloor = null;
const ks = Object.keys(p.scripts).filter((k) => k.startsWith('check:'));

                                                                             
                                                                               
                                                                             
                                                                          
                                                                        
                                                                       
{
  const floorPath = new URL('./guard-floor.json', import.meta.url);
  try {
    committedGuardFloor = JSON.parse(readFileSync(floorPath, 'utf8'));
  } catch (error) {
    console.error(`guard runner: cannot read the committed guard floor (${error?.message || error}). Refusing to report success.`);
    process.exit(1);
  }
  const { validateGuardFloor } = await import('./lib/guard-floor.mjs');
  const floorValidation = validateGuardFloor({ registeredCount: ks.length, floor: committedGuardFloor });
  if (!floorValidation.ok) {
    console.error(
      `guard runner: committed guard floor is invalid; refusing to start a child.\n  ${floorValidation.errors.join('\n  ')}\n` +
      'Raise minimumGuards when guards are added. Lower it only with an intentional reviewed removal.',
    );
    process.exit(1);
  }

                                                                             
                                                                               
                                                                                  
                                                                             
                                                                               
                   
  const { loadManifest, readRegistry, validateRegistryAgainstManifest } =
    await import('./lib/guard-manifest.mjs');
  const loaded = loadManifest();
  if (loaded.errors.length) {
    console.error(`guard runner: guard manifest is invalid; refusing to certify anything.\n  ${loaded.errors.join('\n  ')}`);
    process.exit(1);
  }
  const registry = readRegistry(p_raw);
  if (registry.problems.length) {
    console.error(`guard runner: malformed guard commands (a shell-masked command can hide a nonzero exit).\n  ${registry.problems.join('\n  ')}`);
    process.exit(1);
  }
  const drift = validateRegistryAgainstManifest(loaded.manifest, registry);
  if (drift.length) {
    console.error(
      'guard runner: the live guard registry does not match the committed manifest.\n  ' +
      drift.slice(0, 20).join('\n  ') +
      '\nIf the change is intentional, run `npm run guards:manifest` in the same reviewed change.',
    );
    process.exit(1);
  }
  guardInvocations = new Map(registry.entries.map((entry) => [entry.id, entry]));
  manifestDigest = loaded.manifest.manifestDigest;
}

                                                                              
                                                                                 
                                                                
const { guardFailureEvidence } = await import('./lib/guard-failure-evidence.mjs');
const { mergeGuardHistory, planGuardSchedule, runGuardSchedule, validateGuardSchedule } = await import('./lib/guard-scheduler.mjs');
let guardSchedule;
try {
  guardSchedule = JSON.parse(readFileSync(new URL('./guard-schedule.json', import.meta.url), 'utf8'));
} catch (error) {
  console.error(`guard runner: cannot read the independent scheduling registry (${error?.message || error}). Refusing to start a child.`);
  process.exit(1);
}
const validatedSchedule = validateGuardSchedule({
  guardIds: ks,
  manifestDigest,
  expectedPolicyDigest: committedGuardFloor.executionPolicyDigest,
  registry: guardSchedule,
});
if (!validatedSchedule.ok) {
  console.error(`guard runner: scheduling registry is invalid; refusing to start a child.\n  ${validatedSchedule.errors.join('\n  ')}`);
  process.exit(1);
}

const historyPath = fileURLToPath(new URL('../release/.guard-run-history.json', import.meta.url));

function readGuardHistory() {
  try {
    if (statSync(historyPath).size > 512 * 1024) return {};
    return JSON.parse(readFileSync(historyPath, 'utf8'));
  } catch {
    return {};
  }
}

function writeGuardHistory(value) {
  const directory = path.dirname(historyPath);
  const temporary = `${historyPath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  mkdirSync(directory, { recursive: true });
  try {
    writeFileSync(temporary, `${JSON.stringify(value)}\n`, { encoding: 'utf8', mode: 0o600 });
    rmSync(historyPath, { force: true });
    renameSync(temporary, historyPath);
  } finally {
    try { rmSync(temporary, { force: true }); } catch {}
  }
}

function boundedIntegerEnvironment(name, fallback, maximum) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) {
    throw new Error(`${name} must be an integer between 1 and ${maximum}`);
  }
  return value;
}

const PER_GUARD_TIMEOUT_MS = boundedIntegerEnvironment('GUARD_TIMEOUT_MS', 300000, 3600000);
const SETTLE_TIMEOUT_MS = boundedIntegerEnvironment('GUARD_SETTLE_TIMEOUT_MS', 10000, 60000);
const MAX_OUTPUT_BYTES = boundedIntegerEnvironment('GUARD_OUTPUT_BYTES', 262144, 16777216);
const CONFIGURED_CONCURRENCY = boundedIntegerEnvironment('GUARD_CONCURRENCY', validatedSchedule.defaultConcurrency, validatedSchedule.hardConcurrencyCeiling);
                                                                          
                                                                                 
                                                                                  
                                                                          




const CPU_BUDGET = Number(process.env.APEX_LOW_IMPACT_CPUS);
const MAX_CONCURRENCY = Number.isSafeInteger(CPU_BUDGET) && CPU_BUDGET >= 1
  ? Math.min(CONFIGURED_CONCURRENCY, CPU_BUDGET)
  : CONFIGURED_CONCURRENCY;
if (MAX_CONCURRENCY !== CONFIGURED_CONCURRENCY) {
  console.log(`guard runner: concurrency ${CONFIGURED_CONCURRENCY} -> ${MAX_CONCURRENCY} (CPU budget ${CPU_BUDGET})`);
}
const releaseVerification = process.env.APEX_RELEASE_VERIFICATION === '1';

                                                                           
                                                                              
                                                                               
                                                                              
                                                                               
                                                                        
const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const TRACER_PATH = fileURLToPath(new URL("./lib/guard-input-tracer.cjs", import.meta.url));
const CACHE_PATH = path.join(ROOT, "release", ".guard-input-cache.json");
const TRACE_ROOT = path.join(ROOT, "release", ".guard-trace");
const cacheEnabled = process.env.GUARD_CACHE !== "0" && !process.argv.includes("--no-cache");
const inputCache = cacheEnabled ? loadCache(CACHE_PATH) : { schema: "guard_input_cache_v1", guards: {} };
const digestOf = createDigestCache(ROOT);
const listingOf = createListingCache(ROOT);
const externalOf = createExternalCache();
const cacheStats = { hits: 0, stored: 0, uncacheable: 0 };
const wallClockSensitive = validatedSchedule.wallClockSensitive || [];
try { rmSync(TRACE_ROOT, { recursive: true, force: true }); } catch {}

function cacheContextFor(id) {
  return {
    invocation: JSON.stringify(guardInvocations.get(id) || null),
    nodeVersion: process.version,
    policyDigest: String(committedGuardFloor?.executionPolicyDigest || ""),
    digestOf,
    listingOf,
    externalOf,
  };
}

function guardTraceDirectory(id) {
  if (!cacheEnabled || !guardIsCacheable(id, wallClockSensitive)) return null;
  return path.join(TRACE_ROOT, id.replace(/[^a-zA-Z0-9._-]/g, "_"));
}

                                                                            
function cachedPass(id) {
  if (!cacheEnabled || !guardIsCacheable(id, wallClockSensitive)) return false;
  const entry = inputCache.guards?.[id];
  if (!entry) return false;
  return fingerprintMatches(entry, cacheContextFor(id));
}

function rememberPass(id) {
  const traceDir = guardTraceDirectory(id);
  if (!traceDir) return;
  const trace = readTraceDirectory(traceDir);
  const fingerprint = trace ? fingerprintFromTrace(trace, cacheContextFor(id)) : null;
  if (!fingerprint) {
    cacheStats.uncacheable += 1;
    if (inputCache.guards) delete inputCache.guards[id];
    return;
  }
  inputCache.guards[id] = fingerprint;
  cacheStats.stored += 1;
}
const guardHistory = readGuardHistory();
const scheduledGuards = planGuardSchedule(validatedSchedule.entries, guardHistory);
const orderedNames = scheduledGuards.map((entry) => entry.id);

const activeRuns = new Map();
const runnerAbort = new AbortController();
let aborting = false;
let signalExitCode = 0;

function appendBounded(state, value, maximumBytes = MAX_OUTPUT_BYTES) {
  const data = Buffer.isBuffer(value) ? value : Buffer.from(String(value));
  state.chunks.push(data);
  state.bytes += data.length;
  while (state.bytes > maximumBytes && state.chunks.length > 0) {
    const excess = state.bytes - maximumBytes;
    const head = state.chunks[0];
    if (head.length <= excess) {
      state.chunks.shift();
      state.bytes -= head.length;
    } else {
      state.chunks[0] = head.subarray(excess);
      state.bytes -= excess;
    }
    state.truncated = true;
  }
}

function renderedOutput(state) {
  const body = Buffer.concat(state.chunks, state.bytes).toString('utf8');
  return state.truncated ? '[earlier guard output truncated]\n' + body : body;
}

async function stopOwnedRun(owned, reason) {
  if (!owned) return;
  if (!owned.stopping) {
    owned.stopping = true;
    owned.stopReason = reason;
  }
  if (owned.identity && !owned.stopPromise) {
    owned.killRequested = true;
    owned.stopPromise = (async () => {
      let last = { killed: false, reason: 'owned teardown did not run' };
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          last = await killOwnedProcessTreeAsync(owned.identity, { timeoutMs: SETTLE_TIMEOUT_MS });
        } catch (error) {
          last = { killed: false, reason: error?.message || String(error) };
        }
        if (last.killed || owned.child.exitCode !== null) return last;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      owned.teardownFailure = last.reason || 'owned process teardown was refused';
      return last;
    })();
  }
  return owned.stopPromise ? await owned.stopPromise : { killed: false, reason: 'child identity is unavailable' };
}

async function stopAll(reason) {
  await Promise.all([...activeRuns.values()].map((owned) => stopOwnedRun(owned, reason)));
}

for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
  try {
    process.on(sig, () => {
      if (aborting) return;
      aborting = true;
      signalExitCode = 130;
      runnerAbort.abort(Object.assign(new Error(`guard runner interrupted by ${sig}`), { code: sig }));
      void stopAll(sig);
    });
  } catch {}
}

async function runGuard(k, context = {}) {
  const guardStartedAt = Date.now();
  const invocation = guardInvocations.get(k);
  if (!invocation) throw new Error(`validated guard invocation is missing: ${k}`);
                                                                           
                                                                                
  if (cachedPass(k)) {
    cacheStats.hits += 1;
    return { code: 0, out: 'cached: every recorded input is unchanged since this guard last passed\n', cached: true, elapsedMs: Date.now() - guardStartedAt };
  }
  const command = process.execPath;
  const ownerToken = crypto.randomBytes(24).toString('hex');
  const wrapper = fileURLToPath(new URL('./lib/owned-guard-wrapper.mjs', import.meta.url));
  const args = [wrapper, `--apex-owner-token=${ownerToken}`, invocation.target, ...String(invocation.args || '').split(/\s+/).filter(Boolean)];
                                                                                
                                                                             
                                                                                 
  const traceDir = guardTraceDirectory(k);
  const child = spawn(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
    shell: false,
    env: traceDir
      ? {
        ...process.env,
        APEX_GUARD_TRACE_DIR: traceDir,
        APEX_GUARD_TRACE_ROOT: ROOT,
        NODE_OPTIONS: `${process.env.NODE_OPTIONS ? process.env.NODE_OPTIONS + ' ' : ''}--require ${JSON.stringify(TRACER_PATH)}`,
      }
      : process.env,
  });
  const output = { chunks: [], bytes: 0, truncated: false };
  const maxOutputBytes = Number(context.maxOutputBytes) || MAX_OUTPUT_BYTES;
  const appendOutput = (value) => appendBounded(output, value, maxOutputBytes);
  child.stdout.on('data', appendOutput);
  child.stderr.on('data', appendOutput);
                                                                              
                                                                               
                                                                             
                                                                         
                                                                            
                                                                             
                                                         
  const exitPromise = new Promise((resolve) => {
    child.once('error', (error) => resolve({ error }));
    child.once('close', (code, signal) => resolve({ code, signal }));
  });

  const token = Symbol(k);
  const owned = { child, identity: null, stopping: false, stopReason: '', killRequested: false, stopPromise: null, teardownFailure: '' };
  activeRuns.set(token, owned);
  const identity = child.pid
    ? (process.platform === 'win32'
      ? createCommandTokenIdentity(child.pid, ownerToken, command)
      : await captureProcessIdentity(child.pid))
    : null;
  owned.identity = identity;
  if (!identity && child.exitCode === null) {
    appendBounded(output, 'guard runner could not capture the child process identity\n');
  }
  if (owned.stopping && identity) await stopOwnedRun(owned, owned.stopReason || 'deferred-stop');

  return await new Promise((resolve) => {
    let settled = false;
    let timedOut = false;
    let settleTimer = null;

    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      if (settleTimer) clearTimeout(settleTimer);
      context.signal?.removeEventListener('abort', onAbort);
      activeRuns.delete(token);
                                                                                
                                                                  
      if (code === 0 && !timedOut && context.signal?.aborted !== true) {
        try { rememberPass(k); } catch {}
      } else if (inputCache.guards) {
        delete inputCache.guards[k];
      }
      resolve({ code, out: renderedOutput(output), timedOut, cancelled: context.signal?.aborted === true, elapsedMs: Date.now() - guardStartedAt });
    };

    const requestStop = async (reason) => {
      if (!settleTimer) {
        settleTimer = setTimeout(() => {
          appendBounded(output, `guard did not settle within ${SETTLE_TIMEOUT_MS}ms after owned teardown\n`);
          finish(1);
        }, SETTLE_TIMEOUT_MS);
      }
      const teardown = await stopOwnedRun(owned, reason);
      if (!teardown?.killed && child.exitCode === null) {
        appendBounded(output, `owned process teardown refused: ${teardown?.reason || owned.teardownFailure || 'unknown reason'}\n`);
      }
    };

    const onAbort = () => { void requestStop('schedule-abort'); };
    if (context.signal?.aborted) onAbort();
    else context.signal?.addEventListener('abort', onAbort, { once: true });

    const deadline = setTimeout(async () => {
      timedOut = true;
      appendBounded(output, `guard exceeded ${Number(context.timeoutMs) || PER_GUARD_TIMEOUT_MS}ms\n`);
      await requestStop('deadline');
    }, Number(context.timeoutMs) || PER_GUARD_TIMEOUT_MS);

    void exitPromise.then(({ code, signal, error }) => {
      if (error) appendBounded(output, `guard spawn failed: ${error.message}\n`);
      if (signal) appendBounded(output, `guard was terminated by signal ${signal} before it could report\n`);
                                                                             
                                                                             
                           
      const normalExit = !signal && typeof code === 'number';
      if (!normalExit && !signal && !error && !timedOut && !aborting) {
        appendBounded(output, `guard exited with no numeric status (code=${String(code)})\n`);
      }
      finish(error || signal || timedOut || aborting || !normalExit ? 1 : code);
    });
  });
}

let bad = 0;
let scheduleResult = null;
const pendingReceipts = new Map();
const printedReceipts = new Set();
let nextReceiptIndex = 0;

function printSettledResult(r) {
  const index = r.index;
  const k = orderedNames[index];
  if (!k || printedReceipts.has(index) || (releaseVerification && r.cancelled)) return;
  const identity = `${r.code === 0 ? 'PASS' : 'FAIL'} ${k} (${index + 1}/${orderedNames.length})${r.timedOut ? ' (deadline exceeded)' : ''}`;
  console.log(`${r.code === 0 ? 'PASS' : 'FAIL'} ${k} (${index + 1}/${orderedNames.length})${r.timedOut ? ' (deadline exceeded)' : ''}`);
  printedReceipts.add(index);
  if (r.code !== 0) {
    bad += 1;
    const failureDetail = r.failureDetail || guardFailureEvidence(r.out, {
      identity,
      includeIdentity: false,
      maxBytes: 4096,
      maxLines: 20,
    });
    if (failureDetail) console.log(failureDetail);
  }
}

function boundedReceiptResult(result) {
  const k = orderedNames[result.index] || result.id;
  const identity = `${result.code === 0 ? 'PASS' : 'FAIL'} ${k} (${result.index + 1}/${orderedNames.length})${result.timedOut ? ' (deadline exceeded)' : ''}`;
  const failureDetail = result.code === 0 ? '' : guardFailureEvidence(result.out, {
    identity,
    includeIdentity: false,
    maxBytes: 4096,
    maxLines: 20,
  });
  return Object.freeze({ ...result, out: '', failureDetail });
}

function printAvailableReceipts(result) {
  pendingReceipts.set(result.index, boundedReceiptResult(result));
  while (pendingReceipts.has(nextReceiptIndex)) {
    const ready = pendingReceipts.get(nextReceiptIndex);
    pendingReceipts.delete(nextReceiptIndex);
    printSettledResult(ready);
    nextReceiptIndex += 1;
  }
}

try {
  scheduleResult = await runGuardSchedule({
    guards: scheduledGuards,
    maxConcurrency: MAX_CONCURRENCY,
    hardConcurrencyCeiling: validatedSchedule.hardConcurrencyCeiling,
    releaseVerification,
    timeoutMs: PER_GUARD_TIMEOUT_MS,
    maxOutputBytes: MAX_OUTPUT_BYTES,
    signal: runnerAbort.signal,
    runGuard,
    retainResults: false,
    onResult: printAvailableReceipts,
  });
  for (const [index, k] of orderedNames.entries()) {
    const r = scheduleResult.results.find((result) => result.index === index);
    if (!r || printedReceipts.has(index) || (releaseVerification && r.cancelled)) continue;
    printSettledResult(r);
    if (r.code !== 0) {
      if (releaseVerification) break;
    }
  }
} finally {
  await stopAll('runner-finally');
}

if (scheduleResult) {
  try {
    writeGuardHistory(mergeGuardHistory(guardHistory, scheduleResult.results, orderedNames));
  } catch {}
  if (cacheEnabled) {
    try { saveCache(CACHE_PATH, inputCache); } catch {}
    const executed = orderedNames.length - cacheStats.hits;
    console.log(`guard cache: ${cacheStats.hits} skipped as unchanged, ${executed} executed, ${cacheStats.stored} fingerprints stored, ${cacheStats.uncacheable} not fingerprintable`);
  }
  try { rmSync(TRACE_ROOT, { recursive: true, force: true }); } catch {}
}

if (signalExitCode) {
  console.log('\nguard run interrupted; owned child teardown requested');
  process.exit(signalExitCode);
}
if (scheduleResult) {
  console.log(`guard scheduler: total=${scheduleResult.total} launched=${scheduleResult.launched} completed=${scheduleResult.completed} cancelled=${scheduleResult.cancelled} peak=${scheduleResult.peakConcurrency} elapsedMs=${scheduleResult.elapsedMs}`);
                                                                               
                                                                               
                                                                                 
                                                                           
  {
    const timed = (scheduleResult.results || [])
      .filter((r) => Number.isFinite(r?.elapsedMs))
      .sort((a, b) => b.elapsedMs - a.elapsedMs)
      .slice(0, 12);
    if (timed.length) {
      console.log('slowest guards (ms, execution class):');
      for (const r of timed) {
        console.log(`  ${String(r.elapsedMs).padStart(7)}  ${orderedNames[r.index] || r.id}  [${r.executionClass}]`);
      }
    }
  }
}
const exactCompletion = scheduleResult
  && scheduleResult.total === orderedNames.length
  && scheduleResult.launched === orderedNames.length
  && scheduleResult.completed === orderedNames.length
  && scheduleResult.cancelled === 0;
if (!bad && !exactCompletion) {
  bad = 1;
  console.log(`FAIL guard scheduler completeness: expected ${orderedNames.length}, launched ${scheduleResult?.launched || 0}, completed ${scheduleResult?.completed || 0}, cancelled ${scheduleResult?.cancelled || 0}`);
}
console.log(bad ? ('\n' + bad + ' guard(s) failed of ' + orderedNames.length) : ('\nALL ' + orderedNames.length + ' guards pass'));
process.exit(bad ? 1 : 0);
