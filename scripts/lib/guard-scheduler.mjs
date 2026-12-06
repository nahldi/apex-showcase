import crypto from 'node:crypto';

                                                                                
                                                                         
                                                                           
                                                                                  
                                                
export const DEFAULT_GUARD_CONCURRENCY = 12;
export const HARD_GUARD_CONCURRENCY_CEILING = 16;
export const GUARD_SCHEDULE_SCHEMA_VERSION = 'guard_schedule_v2';
export const MAX_SCHEDULE_TIMEOUT_OVERRIDE_MS = 900_000;
export const REQUIRED_PREFLIGHT_IDS = Object.freeze([
  'check:guard-verifier-optimization',
  'check:guard-verifier-benchmark',
  'check:guard-runner-integrity',
  'check:guard-runner-progress',
  'check:guard-root',
  'check:guard-health',
  'check:version-compliance',
  'check:memory-headers-fresh',
  'check:release-history',
  'check:release-notes',
  'check:release-source-binding-v2',
  'check:publisher-fast-path',
  'check:publisher-production-paths',
  'check:apex-dev-public-readiness',
  'check:apex-prod-public-readiness',
  'check:update-apply-transaction-asar',
]);

                                                                              
                                                                             
                                                                           
export const REQUIRED_WALL_CLOCK_SENSITIVE_IDS = Object.freeze([
  'check:action-approval',
  'check:codex-home-migration-v2',
  'check:codex-home-retention',
  'check:cognitive-transaction',
  'check:context-fabric-existing-lineage',
  'check:context-poisoning',
  'check:context-sidecar-compaction',
  'check:dev-agent-observability',
  'check:effect-gateway-captured',
  'check:elxr-store-performance',
  'check:embed-bridge-timeout-recovery',
  'check:evaluation-corpus',
  'check:extension-runtime-readiness',
  'check:free-browser-vpn',
  'check:free-tor-route-host',
  'check:lab-engine-bounded-read',
  'check:mobile-optic-runtime',
  'check:publisher-production-paths',
  'check:release-transaction',
  'check:round-reset-preservation',
  'check:update-apply-transaction-asar',
  'check:verifier-chain-budget',
]);

const VALID_CLASSES = new Set(['parallel-safe', 'serial-only']);

function scheduleEntries(registry) {
  if (Array.isArray(registry?.guards)) return registry.guards;
  const parallelSafe = Array.isArray(registry?.parallelSafe) ? registry.parallelSafe : [];
  const serialOnly = Array.isArray(registry?.serialOnly) ? registry.serialOnly : [];
  return [
    ...parallelSafe.map((id) => ({ id, executionClass: 'parallel-safe' })),
    ...serialOnly.map((id) => ({ id, executionClass: 'serial-only' })),
  ];
}

export function computeGuardExecutionPolicyDigest(registry = {}) {
  const entries = scheduleEntries(registry)
    .map((entry) => ({ id: String(entry?.id || ''), executionClass: String(entry?.executionClass || '') }))
    .sort((left, right) => left.id.localeCompare(right.id));
  const preflight = (Array.isArray(registry.preflight) ? registry.preflight : []).map(String).sort();
  const wallClockSensitive = (Array.isArray(registry.wallClockSensitive) ? registry.wallClockSensitive : [])
    .map(String)
    .sort();
  const timeoutOverridesMs = Object.fromEntries(Object.entries(
    registry.timeoutOverridesMs && typeof registry.timeoutOverridesMs === 'object' && !Array.isArray(registry.timeoutOverridesMs)
      ? registry.timeoutOverridesMs
      : {},
  ).sort(([left], [right]) => left.localeCompare(right)).map(([id, value]) => [id, Number(value)]));
  const policy = {
    schemaVersion: String(registry.schemaVersion || ''),
    defaultConcurrency: Number(registry.defaultConcurrency ?? DEFAULT_GUARD_CONCURRENCY),
    hardConcurrencyCeiling: Number(registry.hardConcurrencyCeiling ?? HARD_GUARD_CONCURRENCY_CEILING),
    entries,
    preflight,
    wallClockSensitive,
    timeoutOverridesMs,
  };
  return crypto.createHash('sha256').update(JSON.stringify(policy)).digest('hex');
}

export function validateGuardSchedule(options = {}) {
  const guardIds = [...(options.guardIds || [])].map(String);
  const manifestDigest = String(options.manifestDigest || '');
  const expectedPolicyDigest = String(options.expectedPolicyDigest || '').toLowerCase();
  const registry = options.registry || {};
  const errors = [];
  if (registry.schemaVersion !== GUARD_SCHEDULE_SCHEMA_VERSION) {
    errors.push(`schemaVersion must be ${GUARD_SCHEDULE_SCHEMA_VERSION}`);
  }
  if (!/^[0-9a-f]{64}$/i.test(manifestDigest)) errors.push('live manifest digest is invalid');
  if (String(registry.manifestDigest || '').toLowerCase() !== manifestDigest.toLowerCase()) {
    errors.push('schedule manifestDigest does not match the committed guard manifest');
  }
  if (!/^[0-9a-f]{64}$/.test(expectedPolicyDigest)) errors.push('committed execution policy digest is invalid');
  else if (computeGuardExecutionPolicyDigest(registry) !== expectedPolicyDigest) {
    errors.push('schedule execution policy does not match the committed independent digest');
  }
  const entries = scheduleEntries(registry);
  const byId = new Map();
  for (const raw of entries) {
    const id = String(raw?.id || '');
    const executionClass = String(raw?.executionClass || '');
    if (!id.startsWith('check:')) errors.push(`invalid guard id: ${id || '(empty)'}`);
    if (!VALID_CLASSES.has(executionClass)) errors.push(`${id || '(empty)'} has invalid executionClass ${executionClass || '(empty)'}`);
    if (byId.has(id)) errors.push(`duplicate guard schedule entry: ${id}`);
    else byId.set(id, executionClass);
  }
  const timeoutOverridesMs = Object.hasOwn(registry, 'timeoutOverridesMs') ? registry.timeoutOverridesMs : {};
  const validTimeoutOverrides = timeoutOverridesMs && typeof timeoutOverridesMs === 'object' && !Array.isArray(timeoutOverridesMs);
  if (!validTimeoutOverrides) {
    errors.push('timeoutOverridesMs must be an object when present');
  }
  const guardSet = new Set(guardIds);
  for (const id of guardIds) if (!byId.has(id)) errors.push(`missing guard schedule entry: ${id}`);
  for (const id of byId.keys()) if (!guardSet.has(id)) errors.push(`stale guard schedule entry: ${id}`);
  const wallClockSensitive = Array.isArray(registry.wallClockSensitive)
    ? registry.wallClockSensitive.map(String)
    : [];
  if (!Array.isArray(registry.wallClockSensitive)) errors.push('wallClockSensitive must be an array');
  const seenWallClockSensitive = new Set();
  for (const id of wallClockSensitive) {
    if (seenWallClockSensitive.has(id)) errors.push(`duplicate wall-clock-sensitive guard: ${id}`);
    seenWallClockSensitive.add(id);
    if (!guardSet.has(id)) errors.push(`unknown wall-clock-sensitive guard: ${id}`);
    if (guardSet.has(id) && byId.get(id) !== 'serial-only') {
      errors.push(`${id} wall-clock-sensitive guard requires serial-only execution`);
    }
  }
  for (const id of REQUIRED_WALL_CLOCK_SENSITIVE_IDS) {
    if (guardSet.has(id) && !seenWallClockSensitive.has(id)) {
      errors.push(`required wall-clock-sensitive guard is missing: ${id}`);
    }
  }
  for (const [id, rawTimeout] of Object.entries(
    validTimeoutOverrides ? timeoutOverridesMs : {},
  )) {
    const timeoutMs = Number(rawTimeout);
    if (!guardSet.has(id)) errors.push(`stale guard timeout override: ${id}`);
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_SCHEDULE_TIMEOUT_OVERRIDE_MS) {
      errors.push(`${id} timeout override must be an integer between 1 and ${MAX_SCHEDULE_TIMEOUT_OVERRIDE_MS}`);
    }
    if (byId.get(id) !== 'serial-only') errors.push(`${id} timeout override requires serial-only execution`);
  }
  const preflight = Array.isArray(registry.preflight) ? registry.preflight.map(String) : [];
  if (!Array.isArray(registry.preflight) || preflight.length === 0) errors.push('preflight must be a non-empty array');
  const seenPreflight = new Set();
  for (const id of preflight) {
    if (seenPreflight.has(id)) errors.push(`duplicate preflight guard: ${id}`);
    seenPreflight.add(id);
    if (!guardSet.has(id)) errors.push(`unknown preflight guard: ${id}`);
  }
  for (const id of REQUIRED_PREFLIGHT_IDS) {
    if (guardSet.has(id) && !seenPreflight.has(id)) errors.push(`required preflight guard is missing: ${id}`);
  }
  const durationHintsMs = Object.hasOwn(registry, 'durationHintsMs') ? registry.durationHintsMs : {};
  const validDurationHints = durationHintsMs && typeof durationHintsMs === 'object' && !Array.isArray(durationHintsMs);
  if (!validDurationHints) {
    errors.push('durationHintsMs must be an object when present');
  }
  for (const [id, rawDuration] of Object.entries(
    validDurationHints ? durationHintsMs : {},
  )) {
    const durationMs = Number(rawDuration);
    if (!guardSet.has(id)) errors.push(`stale guard duration hint: ${id}`);
    if (!Number.isSafeInteger(durationMs) || durationMs < 1 || durationMs > 3_600_000) {
      errors.push(`${id} duration hint must be an integer between 1 and 3600000`);
    }
  }
  const defaultConcurrency = Number(registry.defaultConcurrency ?? DEFAULT_GUARD_CONCURRENCY);
  const hardConcurrencyCeiling = Number(registry.hardConcurrencyCeiling ?? HARD_GUARD_CONCURRENCY_CEILING);
  if (!Number.isSafeInteger(defaultConcurrency) || defaultConcurrency < 1 || defaultConcurrency > HARD_GUARD_CONCURRENCY_CEILING) {
    errors.push(`defaultConcurrency must be between 1 and ${HARD_GUARD_CONCURRENCY_CEILING}`);
  }
  if (hardConcurrencyCeiling !== HARD_GUARD_CONCURRENCY_CEILING) {
    errors.push(`hardConcurrencyCeiling must equal ${HARD_GUARD_CONCURRENCY_CEILING}`);
  }
  return Object.freeze({
    ok: errors.length === 0,
    errors: Object.freeze(errors),
    entries: Object.freeze(guardIds.map((id) => Object.freeze({
      id,
      executionClass: byId.get(id) || 'invalid',
      phase: seenPreflight.has(id) ? 'preflight' : 'main',
      durationHintMs: validDurationHints && Object.hasOwn(durationHintsMs, id) ? Number(durationHintsMs[id]) : 0,
      ...(validTimeoutOverrides && Object.hasOwn(timeoutOverridesMs, id) ? { timeoutMs: Number(timeoutOverridesMs[id]) } : {}),
    }))),
    preflight: Object.freeze(preflight),
    wallClockSensitive: Object.freeze(wallClockSensitive),
    defaultConcurrency,
    hardConcurrencyCeiling,
  });
}

function validHistoryRecord(value) {
  const elapsedMs = Number(value?.elapsedMs);
  if (!Number.isSafeInteger(elapsedMs) || elapsedMs < 1 || elapsedMs > 3_600_000) return null;
  return Object.freeze({ elapsedMs, failedLastRun: value?.failedLastRun === true });
}

export function normalizeGuardHistory(value, guardIds = []) {
  const source = value?.schemaVersion === 'guard_run_history_v1' && value.guards && typeof value.guards === 'object'
    ? value.guards
    : {};
  const guards = {};
  for (const id of guardIds.map(String)) {
    const record = validHistoryRecord(source[id]);
    if (record) guards[id] = record;
  }
  return Object.freeze({ schemaVersion: 'guard_run_history_v1', guards: Object.freeze(guards) });
}

export function planGuardSchedule(entries = [], historyValue = {}) {
  const ids = entries.map((entry) => String(entry?.id || ''));
  const history = normalizeGuardHistory(historyValue, ids).guards;
  const ranked = entries.map((entry, index) => ({
    ...entry,
    _index: index,
    _elapsedMs: history[entry.id]?.elapsedMs || Number(entry.durationHintMs) || 0,
    _failedLastRun: history[entry.id]?.failedLastRun === true,
  }));
  const rank = (left, right) => Number(right._failedLastRun) - Number(left._failedLastRun)
    || right._elapsedMs - left._elapsedMs
    || left._index - right._index;
  const group = (phase, executionClass) => ranked
    .filter((entry) => entry.phase === phase && entry.executionClass === executionClass)
    .sort(rank)
    .map(({ _index, _elapsedMs, _failedLastRun, ...entry }) => Object.freeze(entry));
  const planned = [
    ...group('preflight', 'parallel-safe'),
    ...group('preflight', 'serial-only'),
    ...group('main', 'parallel-safe'),
    ...group('main', 'serial-only'),
  ];
  if (planned.length !== entries.length || new Set(planned.map((entry) => entry.id)).size !== entries.length) {
    throw new Error('guard schedule planner did not preserve every guard exactly once');
  }
  return Object.freeze(planned);
}

export function mergeGuardHistory(previousValue, results = [], guardIds = []) {
  const previous = normalizeGuardHistory(previousValue, guardIds).guards;
  const guards = { ...previous };
  for (const result of results) {
    if (!result || result.cancelled === true || !guardIds.includes(result.id)) continue;
    const elapsedMs = Math.max(1, Math.min(3_600_000, Math.round(Number(result.elapsedMs) || 1)));
    const oldElapsed = previous[result.id]?.elapsedMs;
    guards[result.id] = {
      elapsedMs: oldElapsed ? Math.round((oldElapsed * 3 + elapsedMs) / 4) : elapsedMs,
      failedLastRun: Number(result.code) !== 0,
    };
  }
  return Object.freeze({ schemaVersion: 'guard_run_history_v1', guards: Object.freeze(guards) });
}

function normalizedResult(guard, index, value, error, cancelled, failureCause) {
  const code = error || !value || typeof value.code !== 'number' ? 1 : value.code;
  return Object.freeze({
    id: guard.id,
    index,
    executionClass: guard.executionClass,
    ...(value && typeof value === 'object' ? value : {}),
    code,
    out: error ? String(error?.stack || error?.message || error) : String(value?.out || ''),
    cancelled: cancelled === true || value?.cancelled === true,
    failureCause: failureCause === true,
  });
}

export async function runGuardSchedule(options = {}) {
  const guards = [...(options.guards || [])].map((guard) => ({
    ...guard,
    id: String(guard?.id || ''),
    executionClass: String(guard?.executionClass || ''),
    phase: String(guard?.phase || 'main'),
  }));
  for (const guard of guards) {
    if (!guard.id || !VALID_CLASSES.has(guard.executionClass)) throw new Error(`invalid scheduled guard: ${guard.id || '(empty)'}`);
    if (guard.phase !== 'preflight' && guard.phase !== 'main') throw new Error(`invalid guard phase: ${guard.id}`);
    if (guard.timeoutMs !== undefined
      && (!Number.isSafeInteger(Number(guard.timeoutMs)) || Number(guard.timeoutMs) < 1 || Number(guard.timeoutMs) > 3_600_000)) {
      throw new Error(`invalid guard timeout: ${guard.id}`);
    }
  }
  const hardConcurrencyCeiling = Number(options.hardConcurrencyCeiling ?? HARD_GUARD_CONCURRENCY_CEILING);
  if (hardConcurrencyCeiling !== HARD_GUARD_CONCURRENCY_CEILING) {
    throw new Error(`guard hard concurrency ceiling must equal ${HARD_GUARD_CONCURRENCY_CEILING}`);
  }
  const maxConcurrency = Number(options.maxConcurrency ?? DEFAULT_GUARD_CONCURRENCY);
  if (!Number.isSafeInteger(maxConcurrency) || maxConcurrency < 1 || maxConcurrency > hardConcurrencyCeiling) {
    throw new Error(`guard concurrency must be between 1 and ${hardConcurrencyCeiling}`);
  }
  if (typeof options.runGuard !== 'function') throw new Error('runGuard is required');

  const startedAt = performance.now();
  const results = new Array(guards.length);
  const controller = new AbortController();
  const externalSignal = options.signal;
  const abortFromExternal = () => controller.abort(externalSignal?.reason || new Error('guard schedule aborted'));
  if (externalSignal?.aborted) abortFromExternal();
  else externalSignal?.addEventListener('abort', abortFromExternal, { once: true });
  let active = 0;
  let peakConcurrency = 0;
  let launched = 0;
  let firstFailureIndex = -1;
  let preflightFailed = false;

  const execute = async (guard, index) => {
    if (controller.signal.aborted) return;
    active += 1;
    launched += 1;
    peakConcurrency = Math.max(peakConcurrency, active);
    let value;
    let error;
    try {
      value = await options.runGuard(guard.id, {
        signal: controller.signal,
        timeoutMs: guard.timeoutMs === undefined ? options.timeoutMs : Number(guard.timeoutMs),
        maxOutputBytes: options.maxOutputBytes,
      });
    } catch (caught) {
      error = caught;
    } finally {
      active -= 1;
    }
    const failed = !!error || !value || typeof value.code !== 'number' || value.code !== 0;
    const cancelled = controller.signal.aborted && firstFailureIndex >= 0 && index !== firstFailureIndex;
    const failureCause = failed && firstFailureIndex < 0 && !cancelled;
    if (failureCause) firstFailureIndex = index;
    if (failed && guard.phase === 'preflight') preflightFailed = true;
    let result = normalizedResult(guard, index, value, error, cancelled, failureCause);
    results[index] = result;
    if (failed && guard.phase !== 'preflight' && options.releaseVerification === true && !controller.signal.aborted) {
      controller.abort(Object.assign(new Error(`release guard failed: ${guard.id}`), { code: 'GUARD_RELEASE_FAIL_FAST' }));
    }
    if (typeof options.onResult === 'function') {
      try {
        await options.onResult(result);
      } catch (callbackError) {
        if (firstFailureIndex < 0) firstFailureIndex = index;
        result = normalizedResult(guard, index, value, callbackError, false, true);
        results[index] = result;
        if (guard.phase === 'preflight') preflightFailed = true;
        if (guard.phase !== 'preflight' && options.releaseVerification === true && !controller.signal.aborted) {
          controller.abort(Object.assign(new Error(`release guard receipt failed: ${guard.id}`), { code: 'GUARD_RELEASE_RECEIPT_FAILED' }));
        }
      }
    }
    if (options.retainResults === false) {
      const { out: _discardedOutput, ...compact } = result;
      results[index] = Object.freeze(compact);
    }
  };

  const runParallelLane = async (lane) => {
    let cursor = 0;
    const workers = Array.from({ length: Math.min(maxConcurrency, lane.length) }, async () => {
      for (;;) {
        if (controller.signal.aborted) return;
        const current = cursor;
        cursor += 1;
        if (current >= lane.length) return;
        const { guard, index } = lane[current];
        await execute(guard, index);
      }
    });
    await Promise.all(workers);
  };

  try {
                                                                                 
                                                                                 
                                                                
                                                                                  
                                                                                 
                                                                                
    let cursor = 0;
    while (cursor < guards.length && !controller.signal.aborted) {
      const guard = guards[cursor];
      if (guard.phase === 'main' && preflightFailed && options.releaseVerification === true) {
        controller.abort(Object.assign(new Error('release preflight failed'), { code: 'GUARD_RELEASE_PREFLIGHT_FAILED' }));
        break;
      }
      if (guard.executionClass === 'serial-only') {
        await execute(guard, cursor);
        cursor += 1;
        continue;
      }
      const lane = [];
      const lanePhase = guard.phase;
      while (cursor < guards.length
        && guards[cursor].executionClass === 'parallel-safe'
        && guards[cursor].phase === lanePhase) {
        lane.push({ guard: guards[cursor], index: cursor });
        cursor += 1;
      }
      await runParallelLane(lane);
    }
  } finally {
    externalSignal?.removeEventListener('abort', abortFromExternal);
  }

  const settled = results.filter(Boolean);
  const bad = settled.filter((result) => result.code !== 0 && !result.cancelled).length;
  const cancelled = settled.filter((result) => result.cancelled).length;
  return Object.freeze({
    results: Object.freeze(settled),
    total: guards.length,
    launched,
    completed: settled.length,
    bad,
    cancelled,
    firstFailureIndex,
    peakConcurrency,
    elapsedMs: Math.max(0, Math.round(performance.now() - startedAt)),
    aborted: controller.signal.aborted,
  });
}
