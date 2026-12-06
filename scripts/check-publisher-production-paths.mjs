#!/usr/bin/env node

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { canonicalPublishInputs } from './lib/publish-receipt.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schedulerPath = path.join(root, 'scripts', 'lib', 'guard-scheduler.mjs');
const inputSelectorPath = path.join(root, 'scripts', 'lib', 'publish-inputs.mjs');
const scheduleRegistryPath = path.join(root, 'scripts', 'guard-schedule.json');
const guardManifestModulePath = path.join(root, 'scripts', 'lib', 'guard-manifest.mjs');
const guardManifestPath = path.join(root, 'scripts', 'guard-manifest.json');
const shipScorePath = path.join(root, 'scripts', 'ship-score.mjs');
const packagePath = path.join(root, 'scripts', 'publish-package.mjs');
const runnerPath = path.join(root, 'scripts', '_run-all-guards.mjs');
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    console.log(`  ok: ${name}`);
  } catch (error) {
    failures.push(`${name}: ${error?.message || error}`);
  }
}

async function optionalImport(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return import(`${pathToFileURL(filePath).href}?oracle=${Date.now()}-${Math.random()}`);
}

const delay = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  if (!signal) return;
  const abort = () => {
    clearTimeout(timer);
    reject(Object.assign(new Error('cancelled by scheduler'), { name: 'AbortError' }));
  };
  if (signal.aborted) abort();
  else signal.addEventListener('abort', abort, { once: true });
});

const scheduler = await optionalImport(schedulerPath);
const inputSelector = await optionalImport(inputSelectorPath);
const shipScore = await optionalImport(shipScorePath);
const publisherPackage = await optionalImport(packagePath);
const guardManifest = await optionalImport(guardManifestModulePath);

await check('production modules and committed scheduling registry exist', () => {
  assert.ok(scheduler, 'missing scripts/lib/guard-scheduler.mjs');
  assert.ok(inputSelector, 'missing scripts/lib/publish-inputs.mjs');
  assert.ok(fs.existsSync(scheduleRegistryPath), 'missing scripts/guard-schedule.json');
  assert.equal(typeof inputSelector?.digestPublishStagePaths, 'function', 'publish inputs do not export digestPublishStagePaths');
  assert.equal(typeof shipScore?.parseShipScoreCliArgs, 'function', 'ship-score does not export parseShipScoreCliArgs');
  assert.equal(typeof shipScore?.runShipScoreCli, 'function', 'ship-score does not export runShipScoreCli');
});

await check('independent scheduling registry is complete and digest-bound', () => {
  assert.equal(typeof scheduler?.validateGuardSchedule, 'function', 'missing validateGuardSchedule export');
  assert.equal(typeof scheduler?.computeGuardExecutionPolicyDigest, 'function', 'missing execution policy digest export');
  const validRegistry = {
    schemaVersion: 'guard_schedule_v2',
    manifestDigest: 'a'.repeat(64),
    guards: [
      { id: 'check:a', executionClass: 'parallel-safe' },
      { id: 'check:b', executionClass: 'serial-only' },
    ],
    preflight: ['check:a'],
    wallClockSensitive: ['check:b'],
    durationHintsMs: { 'check:a': 100 },
    timeoutOverridesMs: { 'check:b': 900000 },
  };
  const valid = scheduler.validateGuardSchedule({
    guardIds: ['check:a', 'check:b'],
    manifestDigest: 'a'.repeat(64),
    expectedPolicyDigest: scheduler.computeGuardExecutionPolicyDigest(validRegistry),
    registry: validRegistry,
  });
  assert.equal(valid?.ok, true, `valid schedule rejected: ${JSON.stringify(valid?.errors || [])}`);
  assert.equal(valid.entries.find((entry) => entry.id === 'check:b')?.timeoutMs, 900000,
    'validated schedule dropped the exact slow-guard timeout override');
  for (const mutant of [
    { ...validRegistry, guards: validRegistry.guards.slice(0, 1) },
    { ...validRegistry, guards: [...validRegistry.guards, validRegistry.guards[0]] },
    { ...validRegistry, manifestDigest: 'b'.repeat(64) },
    { ...validRegistry, guards: validRegistry.guards.map((entry, index) => index ? { ...entry, executionClass: 'guessed' } : entry) },
    { ...validRegistry, timeoutOverridesMs: { 'check:missing': 900000 } },
    { ...validRegistry, timeoutOverridesMs: { 'check:b': 0 } },
    { ...validRegistry, timeoutOverridesMs: null },
    { ...validRegistry, preflight: ['check:missing'] },
    { ...validRegistry, preflight: ['check:a', 'check:a'] },
    { ...validRegistry, durationHintsMs: { 'check:a': 0 } },
    { ...validRegistry, durationHintsMs: null },
  ]) {
    const rejected = scheduler.validateGuardSchedule({
      guardIds: ['check:a', 'check:b'],
      manifestDigest: 'a'.repeat(64),
      expectedPolicyDigest: scheduler.computeGuardExecutionPolicyDigest(validRegistry),
      registry: mutant,
    });
    assert.equal(rejected?.ok, false, `schedule mutant survived: ${JSON.stringify(mutant)}`);
    assert.ok(Array.isArray(rejected?.errors) && rejected.errors.length > 0, 'schedule rejection omitted exact errors');
  }
  const parallelTimeout = { ...validRegistry, timeoutOverridesMs: { 'check:a': 1000 } };
  const rejectedParallelTimeout = scheduler.validateGuardSchedule({
    guardIds: ['check:a', 'check:b'],
    manifestDigest: 'a'.repeat(64),
    expectedPolicyDigest: scheduler.computeGuardExecutionPolicyDigest(parallelTimeout),
    registry: parallelTimeout,
  });
  assert.equal(rejectedParallelTimeout.ok, false, 'parallel-safe guard accepted a timeout override');
  for (const mutant of [
    { ...validRegistry, wallClockSensitive: null },
    { ...validRegistry, wallClockSensitive: ['check:b', 'check:b'] },
    { ...validRegistry, wallClockSensitive: ['check:missing'] },
    {
      ...validRegistry,
      guards: validRegistry.guards.map((entry) => entry.id === 'check:b'
        ? { ...entry, executionClass: 'parallel-safe' }
        : entry),
    },
  ]) {
    const rejected = scheduler.validateGuardSchedule({
      guardIds: ['check:a', 'check:b'],
      manifestDigest: 'a'.repeat(64),
      expectedPolicyDigest: scheduler.computeGuardExecutionPolicyDigest(mutant),
      registry: mutant,
    });
    assert.equal(rejected?.ok, false, `wall-clock schedule mutant survived: ${JSON.stringify(mutant)}`);
  }
  const liveManifest = guardManifest.loadManifest(fs.readFileSync(guardManifestPath, 'utf8'));
  assert.deepEqual(liveManifest.errors, [], `live guard manifest is invalid: ${liveManifest.errors.join('; ')}`);
  const liveRegistry = JSON.parse(fs.readFileSync(scheduleRegistryPath, 'utf8'));
  const liveFloor = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'guard-floor.json'), 'utf8'));
  const liveGuardIds = Object.keys(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts || {})
    .filter((id) => id.startsWith('check:'));
  const live = scheduler.validateGuardSchedule({
    guardIds: liveGuardIds,
    manifestDigest: liveManifest.digest,
    expectedPolicyDigest: liveFloor.executionPolicyDigest,
    registry: liveRegistry,
  });
  assert.equal(live.ok, true, `committed schedule does not exactly cover the live registry: ${live.errors.join('; ')}`);
});

await check('scheduler composes with the production string-id invocation contract', async () => {
  const validatedInvocations = new Map([['check:fixture', true]]);
  const received = [];
  const summary = await scheduler.runGuardSchedule({
    guards: [{ id: 'check:fixture', executionClass: 'parallel-safe' }],
    maxConcurrency: 1,
    hardConcurrencyCeiling: scheduler.HARD_GUARD_CONCURRENCY_CEILING,
    runGuard: async (guardId) => {
      received.push(guardId);
      if (!validatedInvocations.has(guardId)) throw new Error(`validated guard invocation is missing: ${guardId}`);
      return { code: 0, out: guardId };
    },
  });
  assert.equal(summary.bad, 0, summary.results[0]?.out || 'production invocation composition failed');
  assert.deepEqual(received, ['check:fixture'], 'scheduler did not pass one exact string guard id to the runner');
});

await check('real production runner launches a bounded multi-guard schedule', () => {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-real-guard-runner-'));
  try {
    const scriptsDir = path.join(fixtureRoot, 'scripts');
    const libDir = path.join(scriptsDir, 'lib');
    fs.mkdirSync(libDir, { recursive: true });
    for (const relativePath of [
      'scripts/_run-all-guards.mjs',
      'scripts/lib/guard-failure-evidence.mjs',
      'scripts/lib/guard-manifest.mjs',
      'scripts/lib/guard-scheduler.mjs',
      'scripts/lib/guard-floor.mjs',
      'scripts/lib/owned-guard-wrapper.mjs',
      'scripts/lib/owned-process.mjs',
      'scripts/lib/guard-input-cache.mjs',
      'scripts/lib/guard-input-tracer.cjs',
    ]) {
      const destination = path.join(fixtureRoot, relativePath);
      fs.copyFileSync(path.join(root, relativePath), destination);
    }
    const fixtures = [
      ['check:fixture-a', 'scripts/check-fixture-a.mjs', "await new Promise((resolve) => setTimeout(resolve, 30));\nconsole.log('fixture-a asserted');\n"],
      ['check:fixture-b', 'scripts/check-fixture-b.mjs', "import fs from 'node:fs';\nawait new Promise((resolve) => setTimeout(resolve, 20));\nfs.writeFileSync('main-launched.txt', 'yes');\nconsole.log('fixture-b asserted');\n"],
    ];
    for (const [, target, source] of fixtures) fs.writeFileSync(path.join(fixtureRoot, target), source);
    fs.writeFileSync(path.join(fixtureRoot, 'package.json'), JSON.stringify({
      scripts: Object.fromEntries(fixtures.map(([id, target]) => [id, `node ${target}`])),
    }));
    const manifest = {
      schemaVersion: 'guard_manifest_v1',
      manifestId: 'apex-runner-composition-fixture',
      generatedAtCdt: 'fixture',
      minimumIndependentTargets: fixtures.length,
      requiredBootstrapIds: [fixtures[0][0]],
      guards: fixtures.map(([id, target, source]) => ({
        id,
        target,
        args: '',
        targetDigest: guardManifest.sha256(source),
        proofClass: 'executable-composition-fixture',
      })),
    };
    manifest.manifestDigest = guardManifest.computeManifestDigest(manifest);
    fs.writeFileSync(path.join(scriptsDir, 'guard-manifest.json'), JSON.stringify(manifest));
    const fixtureSchedule = {
      schemaVersion: 'guard_schedule_v2',
      manifestDigest: manifest.manifestDigest,
      defaultConcurrency: 2,
      hardConcurrencyCeiling: scheduler.HARD_GUARD_CONCURRENCY_CEILING,
      classificationPolicy: 'Two isolated executable fixtures reviewed for the composition oracle.',
      preflight: [fixtures[0][0]],
      wallClockSensitive: [],
      durationHintsMs: {},
      parallelSafe: fixtures.map(([id]) => id),
      serialOnly: [],
    };
    fs.writeFileSync(path.join(scriptsDir, 'guard-floor.json'), JSON.stringify({
      minimumGuards: fixtures.length,
      maximumGuardDrift: 0,
      executionPolicyDigest: scheduler.computeGuardExecutionPolicyDigest(fixtureSchedule),
    }));
    fs.writeFileSync(path.join(scriptsDir, 'guard-schedule.json'), JSON.stringify(fixtureSchedule));
    const output = execFileSync(process.execPath, [path.join(scriptsDir, '_run-all-guards.mjs')], {
      cwd: fixtureRoot,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 2 * 1024 * 1024,
      env: {
        ...process.env,
        GUARD_CONCURRENCY: '2',
        GUARD_TIMEOUT_MS: '10000',
        GUARD_SETTLE_TIMEOUT_MS: '5000',
        GUARD_OUTPUT_BYTES: '65536',
      },
    });
    assert.match(output, /PASS check:fixture-a \(1\/2\)/, 'real runner did not launch fixture-a');
    assert.match(output, /PASS check:fixture-b \(2\/2\)/, 'real runner did not launch fixture-b');
    assert.match(output, /guard scheduler: total=2 launched=2 completed=2 cancelled=0 peak=1/, 'real runner omitted bounded phase evidence');
    assert.match(output, /ALL 2 guards pass/, 'real runner did not report the exact completed fixture count');
    assert.doesNotMatch(output, /\[object Object\]|validated guard invocation is missing/, 'real runner still passed a guard object into the string-id lookup');

    const mainMarker = path.join(fixtureRoot, 'main-launched.txt');
    assert.ok(fs.existsSync(mainMarker), 'green composition fixture never reached the main phase');
    fs.rmSync(mainMarker, { force: true });
    const failingSource = "console.error('fixture-a rejected');\nprocess.exitCode = 1;\n";
    fs.writeFileSync(path.join(fixtureRoot, fixtures[0][1]), failingSource);
    manifest.guards[0] = { ...manifest.guards[0], targetDigest: guardManifest.sha256(failingSource) };
    manifest.manifestDigest = guardManifest.computeManifestDigest(manifest);
    fixtureSchedule.manifestDigest = manifest.manifestDigest;
    fs.writeFileSync(path.join(scriptsDir, 'guard-manifest.json'), JSON.stringify(manifest));
    fs.writeFileSync(path.join(scriptsDir, 'guard-schedule.json'), JSON.stringify(fixtureSchedule));
    const failedStartedAt = performance.now();
    const failedRun = spawnSync(process.execPath, [path.join(scriptsDir, '_run-all-guards.mjs')], {
      cwd: fixtureRoot,
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 2 * 1024 * 1024,
      env: {
        ...process.env,
        APEX_RELEASE_VERIFICATION: '1',
        GUARD_CONCURRENCY: '2',
        GUARD_TIMEOUT_MS: '10000',
        GUARD_SETTLE_TIMEOUT_MS: '5000',
        GUARD_OUTPUT_BYTES: '65536',
      },
    });
    const failedOutput = String(failedRun.stdout || '') + String(failedRun.stderr || '');
    assert.notEqual(failedRun.status, 0, 'release preflight failure returned success');
    assert.match(failedOutput, /FAIL check:fixture-a \(1\/2\)/, 'release preflight failure was not surfaced');
    assert.doesNotMatch(failedOutput, /PASS check:fixture-b|ALL 2 guards pass/, 'release main phase ran or aggregate success was emitted after preflight failure');
    assert.ok(!fs.existsSync(mainMarker), 'release main phase launched after preflight failure');
    assert.ok(performance.now() - failedStartedAt < 15_000, 'cheap preflight failure did not surface within 15 seconds');
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

await check('bounded scheduler overlaps safe guards and barriers serial-only guards', async () => {
  assert.equal(typeof scheduler?.runGuardSchedule, 'function', 'missing runGuardSchedule export');
  const guards = [
    { id: 'parallel-a', executionClass: 'parallel-safe', delayMs: 35 },
    { id: 'parallel-b', executionClass: 'parallel-safe', delayMs: 30 },
    { id: 'exclusive', executionClass: 'serial-only', delayMs: 5, timeoutMs: 900000 },
    { id: 'parallel-c', executionClass: 'parallel-safe', delayMs: 5 },
  ];
  const events = [];
  const active = new Set();
  const guardById = new Map(guards.map((guard) => [guard.id, guard]));
  let peak = 0;
  let exclusiveOverlap = false;
  const summary = await scheduler.runGuardSchedule({
    guards,
    maxConcurrency: 2,
    hardConcurrencyCeiling: scheduler.HARD_GUARD_CONCURRENCY_CEILING,
    releaseVerification: false,
    timeoutMs: 3210,
    maxOutputBytes: 7654,
    runGuard: async (guardId, context) => {
      const guard = guardById.get(guardId);
      assert.ok(guard, `scheduler passed unknown guard id ${guardId}`);
      active.add(guard.id);
      peak = Math.max(peak, active.size);
      events.push(`start:${guard.id}`);
      if (guard.executionClass === 'serial-only' && active.size !== 1) exclusiveOverlap = true;
      if (guard.executionClass !== 'serial-only' && active.has('exclusive')) exclusiveOverlap = true;
      assert.equal(context.timeoutMs, guard.timeoutMs ?? 3210, 'scheduler dropped the exact per-guard timeout');
      assert.equal(context.maxOutputBytes, 7654, 'scheduler dropped the output byte cap');
      await delay(guard.delayMs, context.signal);
      active.delete(guard.id);
      events.push(`end:${guard.id}`);
      return { code: 0, out: guard.id };
    },
  });
  assert.equal(exclusiveOverlap, false, `serial-only overlap: ${events.join(',')}`);
  assert.equal(peak, 2, `expected peak concurrency 2, got ${peak}`);
  assert.ok(events.indexOf('start:exclusive') > events.indexOf('end:parallel-a'), 'exclusive guard started before parallel-a drained');
  assert.ok(events.indexOf('start:exclusive') > events.indexOf('end:parallel-b'), 'exclusive guard started before parallel-b drained');
  assert.ok(events.indexOf('start:parallel-c') > events.indexOf('end:exclusive'), 'parallel work crossed the exclusive barrier');
  assert.deepEqual(summary.results.map((result) => result.id), guards.map((guard) => guard.id), 'result order is not registry order');
  assert.equal(summary.peakConcurrency, 2, 'summary peak concurrency is inaccurate');
  assert.equal(summary.bad, 0, 'successful schedule reported a failure');
  await assert.rejects(
    scheduler.runGuardSchedule({ guards, maxConcurrency: scheduler.HARD_GUARD_CONCURRENCY_CEILING + 1, hardConcurrencyCeiling: scheduler.HARD_GUARD_CONCURRENCY_CEILING, runGuard: async () => ({ code: 0 }) }),
    new RegExp(`between 1 and ${scheduler.HARD_GUARD_CONCURRENCY_CEILING}`),
    'scheduler accepted concurrency above the hard ceiling',
  );

  const receipts = [];
  const compact = await scheduler.runGuardSchedule({
    guards: [{ id: 'receipt', executionClass: 'parallel-safe' }],
    maxConcurrency: 1,
    hardConcurrencyCeiling: scheduler.HARD_GUARD_CONCURRENCY_CEILING,
    retainResults: false,
    onResult: (result) => receipts.push(result),
    runGuard: async () => ({ code: 0, out: 'bounded evidence' }),
  });
  assert.equal(receipts[0]?.out, 'bounded evidence', 'settled callback lost failure evidence before rendering');
  assert.equal(Object.hasOwn(compact.results[0], 'out'), false, 'completed output remained retained after its receipt rendered');

  let callbackSiblingSettled = false;
  const callbackFailure = await scheduler.runGuardSchedule({
    guards: [
      { id: 'receipt-failure', executionClass: 'parallel-safe' },
      { id: 'receipt-sibling', executionClass: 'parallel-safe' },
    ],
    maxConcurrency: 2,
    hardConcurrencyCeiling: scheduler.HARD_GUARD_CONCURRENCY_CEILING,
    releaseVerification: true,
    onResult: (result) => { if (result.id === 'receipt-failure') throw new Error('receipt sink failed'); },
    runGuard: async (guardId, context) => {
      if (guardId === 'receipt-failure') return { code: 0, out: 'pass before receipt failure' };
      try { await delay(500, context.signal); }
      catch { callbackSiblingSettled = true; return { code: 1, out: 'cancelled', cancelled: true }; }
      return { code: 0, out: guardId };
    },
  });
  assert.equal(callbackFailure.bad, 1, 'receipt callback failure did not fail closed');
  assert.equal(callbackSiblingSettled, true, 'receipt callback failure returned before sibling teardown');
});

await check('release fails fast while manual mode remains exhaustive', async () => {
  const releaseLaunched = [];
  let active = 0;
  const release = await scheduler.runGuardSchedule({
    guards: [
      { id: 'fail', executionClass: 'parallel-safe' },
      { id: 'slow', executionClass: 'parallel-safe' },
      { id: 'must-not-start', executionClass: 'parallel-safe' },
    ],
    maxConcurrency: 2,
    hardConcurrencyCeiling: scheduler.HARD_GUARD_CONCURRENCY_CEILING,
    releaseVerification: true,
    timeoutMs: 2000,
    maxOutputBytes: 4096,
    runGuard: async (guardId, context) => {
      releaseLaunched.push(guardId);
      active += 1;
      try {
        if (guardId === 'fail') {
          await delay(10, context.signal);
          return { code: 1, out: 'intentional failure' };
        }
        await delay(500, context.signal);
        return { code: 0, out: guardId };
      } catch (error) {
        return { code: 1, out: error.message, cancelled: context.signal.aborted };
      } finally {
        active -= 1;
      }
    },
  });
  assert.equal(releaseLaunched.includes('must-not-start'), false, 'release launched a guard after first failure');
  assert.equal(active, 0, 'release returned before active guard teardown');
  assert.equal(release.bad >= 1, true, 'release lost the failing result');
  assert.equal(release.cancelled >= 1, true, 'release did not cancel already-active work');

  const manualLaunched = [];
  const manual = await scheduler.runGuardSchedule({
    guards: [
      { id: 'manual-a', executionClass: 'parallel-safe' },
      { id: 'manual-b', executionClass: 'parallel-safe' },
      { id: 'manual-c', executionClass: 'serial-only' },
    ],
    maxConcurrency: 2,
    hardConcurrencyCeiling: scheduler.HARD_GUARD_CONCURRENCY_CEILING,
    releaseVerification: false,
    timeoutMs: 1000,
    maxOutputBytes: 4096,
    runGuard: async (guardId) => {
      manualLaunched.push(guardId);
      return { code: guardId === 'manual-b' ? 1 : 0, out: guardId };
    },
  });
  assert.deepEqual(manualLaunched.sort(), ['manual-a', 'manual-b', 'manual-c'], 'manual mode did not exhaust the registry');
  assert.equal(manual.results.length, 3, 'manual mode omitted settled results');
  assert.equal(manual.bad, 1, 'manual mode failure count is inaccurate');
});

await check('CLI defaults to exact receipt and exposes one explicit cold escape', async () => {
  assert.deepEqual(shipScore.parseShipScoreCliArgs([]), { cold: false }, 'empty CLI args are not receipt-aware');
  assert.deepEqual(shipScore.parseShipScoreCliArgs(['--cold']), { cold: true }, '--cold is not the explicit cold escape');
  assert.throws(() => shipScore.parseShipScoreCliArgs(['--wat']), /unknown|unsupported/i, 'unknown CLI flags do not fail closed');
  let cachedCalls = 0;
  let coldCalls = 0;
  const cached = await shipScore.runShipScoreCli({
    argv: [],
    runCached: async () => { cachedCalls += 1; return { ok: true, cacheHit: true }; },
    runCold: () => { coldCalls += 1; return { ok: true, cacheHit: false }; },
  });
  assert.equal(cached.ok, true);
  assert.equal(cachedCalls, 1, 'default CLI did not execute receipt-aware verification');
  assert.equal(coldCalls, 0, 'default CLI also executed the cold verifier');
  await shipScore.runShipScoreCli({
    argv: ['--cold'],
    runCached: async () => { cachedCalls += 1; return { ok: true }; },
    runCold: () => { coldCalls += 1; return { ok: true }; },
  });
  assert.equal(cachedCalls, 1, '--cold touched receipt-aware verification');
  assert.equal(coldCalls, 1, '--cold did not execute exactly one cold verifier');
});

await check('stage-specific paths include functional docs and exclude unrelated docs', () => {
  assert.equal(typeof inputSelector?.selectPublishStagePaths, 'function', 'missing selectPublishStagePaths export');
  assert.equal(typeof inputSelector?.digestPublishStagePaths, 'function', 'missing digestPublishStagePaths export');
  const trackedPaths = [
    'src/main.tsx',
    'electron/main.ts',
    'public/favicon.svg',
    'scripts/check-a.mjs',
    'scripts/package.mjs',
    'scripts/package-runtime-acquire.mjs',
    'scripts/uv-runtime-acquire.mjs',
    'scripts/uv-runtime-lock.json',
    'scripts/build-icon.mjs',
    'scripts/release-history.mjs',
    'scripts/sync-memory-headers.mjs',
    'scripts/apply-staged-update-external.mjs',
    'scripts/lib/atomic-release.mjs',
    'scripts/lib/external-update-bootstrap.mjs',
    'vite.config.ts',
    'tsconfig.electron.json',
    'tsconfig.json',
    'package.json',
    'package-lock.json',
    'CLAUDE.md',
    'AGENTS.md',
    'CODEX.md',
    'RULES.md',
    'ROADMAP-DONE.md',
    'PRE-SHIP-CHECKLIST.md',
    'docs/adr/0051-bounded-release-verifier-scheduler.md',
    'docs/notes/unrelated-release-essay.md',
    '.agent/task/STATE.md',
  ];
  const verification = inputSelector.selectPublishStagePaths({ stage: 'verification', trackedPaths });
  const build = inputSelector.selectPublishStagePaths({ stage: 'build', trackedPaths });
  for (const required of ['src/main.tsx', 'electron/main.ts', 'scripts/check-a.mjs', 'CLAUDE.md', 'AGENTS.md', 'CODEX.md', 'RULES.md', 'ROADMAP-DONE.md', 'PRE-SHIP-CHECKLIST.md']) {
    assert.ok(verification.includes(required), `verification omitted ${required}`);
  }
  for (const required of ['src/main.tsx', 'electron/main.ts', 'public/favicon.svg', 'scripts/package.mjs', 'scripts/package-runtime-acquire.mjs', 'scripts/uv-runtime-acquire.mjs', 'scripts/uv-runtime-lock.json', 'scripts/build-icon.mjs', 'scripts/release-history.mjs', 'scripts/sync-memory-headers.mjs', 'scripts/apply-staged-update-external.mjs', 'scripts/lib/atomic-release.mjs', 'scripts/lib/external-update-bootstrap.mjs', 'vite.config.ts', 'tsconfig.electron.json', 'package.json', 'package-lock.json', 'ROADMAP-DONE.md']) {
    assert.ok(build.includes(required), `build omitted ${required}`);
  }
  for (const excluded of ['docs/notes/unrelated-release-essay.md', '.agent/task/STATE.md']) {
    assert.equal(verification.includes(excluded), false, `verification included unrelated ${excluded}`);
    assert.equal(build.includes(excluded), false, `build included unrelated ${excluded}`);
  }
  assert.equal(build.includes('scripts/check-a.mjs'), false, 'build depends on verification-only guard source');
});

await check('runtime-imported updater scripts invalidate build receipts', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-runtime-build-inputs-'));
  try {
    const trackedPaths = [
      'electron/main.ts',
      'scripts/sync-memory-headers.mjs',
      'scripts/apply-staged-update-external.mjs',
      'scripts/lib/external-update-bootstrap.mjs',
    ];
    for (const relativePath of trackedPaths) {
      const target = path.join(tempRoot, relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${relativePath}:one\n`);
    }
    const selected = inputSelector.selectPublishStagePaths({ stage: 'build', trackedPaths });
    for (const relativePath of trackedPaths) {
      assert.ok(selected.includes(relativePath), `build cache omitted runtime updater input ${relativePath}`);
    }
    const digest = () => inputSelector.digestPublishStagePaths({ root: tempRoot, paths: selected });
    let prior = digest();
    for (const relativePath of trackedPaths.slice(1)) {
      const target = path.join(tempRoot, relativePath);
      const stat = fs.statSync(target);
      fs.appendFileSync(target, 'changed\n');
      fs.utimesSync(target, stat.atime, stat.mtime);
      const next = digest();
      assert.notEqual(next, prior, `same-mtime mutation reused stale build output for ${relativePath}`);
      prior = next;
    }
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

await check('stage selection changes digests only for included bytes', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-stage-inputs-'));
  try {
    const trackedPaths = ['src/a.ts', 'CLAUDE.md', 'docs/notes/unrelated.md'];
    for (const relativePath of [...trackedPaths, 'package-lock.json', 'node_modules/.package-lock.json']) {
      const target = path.join(tempRoot, relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${relativePath}:one\n`);
    }
    const selected = inputSelector.selectPublishStagePaths({ stage: 'verification', trackedPaths });
    const digest = () => canonicalPublishInputs({
      root: tempRoot,
      stage: 'verification',
      sourcePaths: selected,
      sourceTree: inputSelector.digestPublishStagePaths({ root: tempRoot, paths: selected }),
      packageLockPath: 'package-lock.json',
      installedLockPath: 'node_modules/.package-lock.json',
      guardRegistryPaths: [],
      commandSchema: { check: 1 },
      toolchain: { node: process.version },
      environment: {},
      target: {},
    }).inputDigest;
    const baseline = digest();
    const included = path.join(tempRoot, 'CLAUDE.md');
    const includedStat = fs.statSync(included);
    fs.writeFileSync(included, 'CLAUDE.md:two\n');
    fs.utimesSync(included, includedStat.atime, includedStat.mtime);
    const includedDigest = digest();
    assert.notEqual(includedDigest, baseline, 'same-mtime prompt mutation reused verification input');
    const excluded = path.join(tempRoot, 'docs', 'notes', 'unrelated.md');
    fs.writeFileSync(excluded, 'unrelated:two\n');
    assert.equal(digest(), includedDigest, 'unrelated documentation invalidated verification');
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

await check('Vite production env files invalidate build receipts even when gitignored', () => {
  assert.equal(typeof publisherPackage.collectBuildSourcePaths, 'function', 'missing collectBuildSourcePaths export');
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-vite-env-inputs-'));
  try {
    const envPaths = ['.env', '.env.local', '.env.production', '.env.production.local'];
    for (const relativePath of ['src/main.tsx', ...envPaths, '.env.development.local', '.env.example']) {
      const target = path.join(tempRoot, relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, `${relativePath}=one\n`);
    }
    const selected = publisherPackage.collectBuildSourcePaths(tempRoot, {
      mode: 'production',
      trackedPaths: ['src/main.tsx', '.env.example', '.env.development.local'],
    });
    for (const relativePath of envPaths) {
      assert.ok(selected.includes(relativePath), `ignored Vite build input omitted ${relativePath}`);
    }
    assert.equal(selected.includes('.env.development.local'), false, 'development env polluted production build receipt');
    assert.equal(selected.includes('.env.example'), false, 'example env polluted production build receipt');
    const digest = () => inputSelector.digestPublishStagePaths({ root: tempRoot, paths: selected });
    const baseline = digest();
    const local = path.join(tempRoot, '.env.production.local');
    const stat = fs.statSync(local);
    fs.writeFileSync(local, 'VITE_RELEASE_FIXTURE=two\n');
    fs.utimesSync(local, stat.atime, stat.mtime);
    assert.notEqual(digest(), baseline, 'same-mtime Vite env mutation reused stale build output');
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

function sourceControlErrors(sources) {
  const errors = [];
  if (!/await\s+runShipScoreCli\s*\(/.test(sources.shipScore)) errors.push('direct CLI does not await runShipScoreCli');
  if (/CLI[\s\S]{0,500}const\s*\{\s*ok\s*\}\s*=\s*runShipScore\s*\(\s*\)/.test(sources.shipScore)) errors.push('direct CLI bypasses receipts');
  if (!/selectPublishStagePaths\s*\(\s*\{\s*stage:\s*['"]verification['"]/.test(sources.shipScore)) errors.push('verification inputs do not use stage selector');
  if (!/const\s+sourceTree\s*=\s*digestPublishStagePaths\s*\(/.test(sources.shipScore) || !/\n\s*sourceTree,/.test(sources.shipScore)) errors.push('verification sourceTree is not stage-specific');
  if (!/selectPublishStagePaths\s*\(\s*\{\s*stage:\s*['"]build['"]/.test(sources.publishPackage)) errors.push('build inputs do not use stage selector');
  if (!/const\s+sourceTree\s*=\s*digestPublishStagePaths\s*\(/.test(sources.publishPackage) || !/\n\s*sourceTree,/.test(sources.publishPackage)) errors.push('build sourceTree is not stage-specific');
  if (!/releaseNotes:\s*String\(environment\.CAB_PACKAGE_RELEASE_NOTES/.test(sources.publishPackage)) errors.push('build receipt omits release notes that change packaged output');
  if (!/guard-scheduler\.mjs/.test(sources.runner)) errors.push('runner does not import bounded scheduler');
  if (!/guard-schedule\.json/.test(sources.runner)) errors.push('runner does not read independent scheduling registry');
  if (!/validateGuardSchedule/.test(sources.runner)) errors.push('runner does not validate scheduling registry');
  if (!/expectedPolicyDigest/.test(sources.runner)) errors.push('runner does not bind scheduling policy to the independent root');
  if (!/planGuardSchedule/.test(sources.runner)) errors.push('runner does not use the complete tiered plan');
  if (!/owned-guard-wrapper\.mjs/.test(sources.runner) || !/createCommandTokenIdentity/.test(sources.runner)) errors.push('runner does not use token-owned fresh processes');
  if (!/killOwnedProcessTreeAsync/.test(sources.runner)) errors.push('runner teardown blocks on synchronous process inspection');
  if (!/retainResults:\s*false/.test(sources.runner)) errors.push('runner retains every completed guard output');
  if (!/onResult:\s*printAvailableReceipts/.test(sources.runner)) errors.push('runner does not stream settled receipts');
  if (!/pendingReceipts\.set\(result\.index,\s*boundedReceiptResult\(result\)\)/.test(sources.runner)) errors.push('ordered receipt buffer retains full completed guard output');
  if (!/boundedIntegerEnvironment\('GUARD_TIMEOUT_MS'/.test(sources.runner) || !/boundedIntegerEnvironment\('GUARD_OUTPUT_BYTES'/.test(sources.runner)) errors.push('runner accepts unbounded timeout or output configuration');
  if (!/const\s+command\s*=\s*process\.execPath/.test(sources.runner) || !/guardInvocations\.get\(k\)/.test(sources.runner)) errors.push('runner still pays a shell or package-manager hop per guard');
  if (!/PER_GUARD_TIMEOUT_MS/.test(sources.runner) || !/MAX_OUTPUT_BYTES/.test(sources.runner) || !/SETTLE_TIMEOUT_MS/.test(sources.runner)) errors.push('runner lost timeout or output caps');
  if (!/exactCompletion/.test(sources.runner)) errors.push('runner can report success without exact aggregate completion');
  return errors;
}

await check('publisher source-control mutation teeth reject weakened fixtures', () => {
  const synthetic = {
    shipScore: "selectPublishStagePaths({ stage: 'verification', trackedPaths });\nconst sourceTree = digestPublishStagePaths({ root, paths });\nsourceTree,\n// CLI\nawait runShipScoreCli({ argv: process.argv.slice(2) });",
    publishPackage: "selectPublishStagePaths({ stage: 'build', trackedPaths });\nconst sourceTree = digestPublishStagePaths({ root, paths });\nsourceTree, releaseNotes: String(environment.CAB_PACKAGE_RELEASE_NOTES || ''),",
    runner: "import './lib/guard-scheduler.mjs';\nreadFileSync('scripts/guard-schedule.json');\nvalidateGuardSchedule({ expectedPolicyDigest }); planGuardSchedule();\nowned-guard-wrapper.mjs; createCommandTokenIdentity(); killOwnedProcessTreeAsync();\nretainResults: false; onResult: printAvailableReceipts; pendingReceipts.set(result.index, boundedReceiptResult(result));\nboundedIntegerEnvironment('GUARD_TIMEOUT_MS'); boundedIntegerEnvironment('GUARD_OUTPUT_BYTES');\nconst command = process.execPath; guardInvocations.get(k);\nPER_GUARD_TIMEOUT_MS; MAX_OUTPUT_BYTES; SETTLE_TIMEOUT_MS; exactCompletion;",
  };
  assert.deepEqual(sourceControlErrors(synthetic), [], 'source-control green fixture is invalid');
  const mutants = [
    { ...synthetic, shipScore: synthetic.shipScore.replace('await runShipScoreCli', 'runShipScore') },
    { ...synthetic, shipScore: synthetic.shipScore.replace("stage: 'verification'", "stage: 'wrong'") },
    { ...synthetic, shipScore: synthetic.shipScore.replace('const sourceTree = digestPublishStagePaths({ root, paths });', "const sourceTree = gitText(['rev-parse', 'HEAD^{tree}']);") },
    { ...synthetic, publishPackage: synthetic.publishPackage.replace("stage: 'build'", "stage: 'wrong'") },
    { ...synthetic, publishPackage: synthetic.publishPackage.replace('const sourceTree = digestPublishStagePaths({ root, paths });', "const sourceTree = gitText(['rev-parse', 'HEAD^{tree}']);") },
    { ...synthetic, publishPackage: synthetic.publishPackage.replace("releaseNotes: String(environment.CAB_PACKAGE_RELEASE_NOTES || ''),", '') },
    { ...synthetic, runner: synthetic.runner.replace('guard-scheduler.mjs', 'serial-runner.mjs') },
    { ...synthetic, runner: synthetic.runner.replace('guard-schedule.json', 'package.json') },
    { ...synthetic, runner: synthetic.runner.replace('validateGuardSchedule({ expectedPolicyDigest });', '') },
    { ...synthetic, runner: synthetic.runner.replace('expectedPolicyDigest', 'unboundPolicy') },
    { ...synthetic, runner: synthetic.runner.replace('planGuardSchedule();', '') },
    { ...synthetic, runner: synthetic.runner.replace('createCommandTokenIdentity();', '') },
    { ...synthetic, runner: synthetic.runner.replace('killOwnedProcessTreeAsync();', '') },
    { ...synthetic, runner: synthetic.runner.replace('retainResults: false;', '') },
    { ...synthetic, runner: synthetic.runner.replace('onResult: printAvailableReceipts;', '') },
    { ...synthetic, runner: synthetic.runner.replace('boundedReceiptResult(result)', 'result') },
    { ...synthetic, runner: synthetic.runner.replace("boundedIntegerEnvironment('GUARD_OUTPUT_BYTES');", '') },
    { ...synthetic, runner: synthetic.runner.replace('const command = process.execPath;', "const command = 'npm';") },
    { ...synthetic, runner: synthetic.runner.replace('MAX_OUTPUT_BYTES;', '') },
    { ...synthetic, runner: synthetic.runner.replace('exactCompletion;', '') },
  ];
  for (const mutant of mutants) assert.ok(sourceControlErrors(mutant).length > 0, 'production source-control mutant survived');
});

await check('production entrypoints use the new contracts', () => {
  const actual = {
    shipScore: fs.readFileSync(shipScorePath, 'utf8'),
    publishPackage: fs.readFileSync(packagePath, 'utf8'),
    runner: fs.readFileSync(runnerPath, 'utf8'),
  };
  assert.deepEqual(sourceControlErrors(actual), [], sourceControlErrors(actual).join('; '));
});

if (failures.length > 0) {
  console.error(`check-publisher-production-paths: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('check-publisher-production-paths: PASS (11 behavior groups, real runner composition, registry/input mutants, 15 source mutants)');
