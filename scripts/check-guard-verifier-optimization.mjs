#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  computeGuardExecutionPolicyDigest,
  planGuardSchedule,
  REQUIRED_WALL_CLOCK_SENSITIVE_IDS,
  runGuardSchedule,
  validateGuardSchedule,
} from './lib/guard-scheduler.mjs';
import { canonicalShipScoreInputs, parseGuardCompletion, verificationArtifactPointerState } from './ship-score.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schedule = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'guard-schedule.json'), 'utf8'));
const floor = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'guard-floor.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'scripts', 'guard-manifest.json'), 'utf8'));
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const guardIds = Object.keys(packageJson.scripts).filter((id) => id.startsWith('check:'));
const wrapper = path.join(root, 'scripts', 'lib', 'owned-guard-wrapper.mjs');
const runnerSource = fs.readFileSync(path.join(root, 'scripts', '_run-all-guards.mjs'), 'utf8').replace(/\r\n/g, '\n');
const shipScoreSource = fs.readFileSync(path.join(root, 'scripts', 'ship-score.mjs'), 'utf8').replace(/\r\n/g, '\n');
let checks = 0;
const check = (condition, message) => { checks += 1; assert.ok(condition, message); };

const validated = validateGuardSchedule({
  guardIds,
  manifestDigest: manifest.manifestDigest,
  expectedPolicyDigest: floor.executionPolicyDigest,
  registry: schedule,
});
check(validated.ok, `schedule v2 rejected: ${validated.errors.join('; ')}`);
check(computeGuardExecutionPolicyDigest(schedule) === floor.executionPolicyDigest, 'execution policy drift escaped the independent root');
check(schedule.schemaVersion === 'guard_schedule_v2', 'schedule is not v2');
check(new Set(schedule.preflight).size === schedule.preflight.length, 'preflight contains duplicates');
check(schedule.preflight.every((id) => guardIds.includes(id)), 'preflight contains an unknown guard');
check(Array.isArray(schedule.wallClockSensitive), 'wall-clock-sensitive inventory is missing');
check(new Set(schedule.wallClockSensitive).size === schedule.wallClockSensitive.length,
  'wall-clock-sensitive inventory contains duplicates');
check(schedule.wallClockSensitive.every((id) => schedule.serialOnly.includes(id)),
  'a wall-clock-sensitive guard can run under contention');
check(REQUIRED_WALL_CLOCK_SENSITIVE_IDS.filter((id) => guardIds.includes(id))
  .every((id) => schedule.wallClockSensitive.includes(id)),
  'source-reviewed wall-clock-sensitive inventory was weakened');

const planned = planGuardSchedule(validated.entries, {});
check(planned.length === guardIds.length, 'planner changed guard count');
check(new Set(planned.map((entry) => entry.id)).size === guardIds.length, 'planner duplicated or dropped a guard');
const firstMain = planned.findIndex((entry) => entry.phase === 'main');
check(firstMain === schedule.preflight.length, 'main phase starts before every preflight guard finishes');
check(planned.slice(0, firstMain).every((entry) => entry.phase === 'preflight'), 'preflight is not contiguous');
const weakenedSchedule = { ...schedule, preflight: schedule.preflight.filter((id) => id !== 'check:guard-root') };
check(!validateGuardSchedule({
  guardIds,
  manifestDigest: manifest.manifestDigest,
  expectedPolicyDigest: computeGuardExecutionPolicyDigest(weakenedSchedule),
  registry: weakenedSchedule,
}).ok, 'required preflight removal escaped policy validation');
const requiredClockId = REQUIRED_WALL_CLOCK_SENSITIVE_IDS.find((id) => guardIds.includes(id));
const weakenedClockSchedule = {
  ...schedule,
  wallClockSensitive: schedule.wallClockSensitive.filter((id) => id !== requiredClockId),
};
check(!validateGuardSchedule({
  guardIds,
  manifestDigest: manifest.manifestDigest,
  expectedPolicyDigest: computeGuardExecutionPolicyDigest(weakenedClockSchedule),
  registry: weakenedClockSchedule,
}).ok, 'required wall-clock-sensitive removal escaped policy validation');
const parallelClockSchedule = {
  ...schedule,
  parallelSafe: [...schedule.parallelSafe, requiredClockId],
  serialOnly: schedule.serialOnly.filter((id) => id !== requiredClockId),
};
check(!validateGuardSchedule({
  guardIds,
  manifestDigest: manifest.manifestDigest,
  expectedPolicyDigest: computeGuardExecutionPolicyDigest(parallelClockSchedule),
  registry: parallelClockSchedule,
}).ok, 'wall-clock-sensitive guard accepted parallel execution');

const ranked = planGuardSchedule([
  { id: 'check:a', executionClass: 'parallel-safe', phase: 'main', durationHintMs: 10 },
  { id: 'check:b', executionClass: 'parallel-safe', phase: 'main', durationHintMs: 100 },
  { id: 'check:c', executionClass: 'parallel-safe', phase: 'main', durationHintMs: 1 },
], { schemaVersion: 'guard_run_history_v1', guards: { 'check:c': { elapsedMs: 2, failedLastRun: true } } });
check(ranked.map((entry) => entry.id).join(',') === 'check:c,check:b,check:a', 'planner does not prioritize previous failure then longest work');

const launched = [];
const preflightResult = await runGuardSchedule({
  guards: [
    { id: 'check:preflight-a', executionClass: 'parallel-safe', phase: 'preflight' },
    { id: 'check:preflight-b', executionClass: 'parallel-safe', phase: 'preflight' },
    { id: 'check:main-sentinel', executionClass: 'parallel-safe', phase: 'main' },
  ],
  maxConcurrency: 2,
  releaseVerification: true,
  runGuard: async (id) => { launched.push(id); return { code: id.startsWith('check:preflight') ? 1 : 0, out: '' }; },
});
check(launched.includes('check:preflight-a') && launched.includes('check:preflight-b'), 'release preflight did not collect every indicator failure');
check(!launched.includes('check:main-sentinel'), 'release main body launched after preflight failure');
check(preflightResult.bad === 2 && preflightResult.launched === 2, 'preflight failure accounting is inaccurate');

check(parseGuardCompletion('guard scheduler: total=2 launched=2 completed=2 cancelled=0 peak=2 elapsedMs=10\nALL 2 guards pass\n').ok,
  'exact aggregate completion was rejected');
check(!parseGuardCompletion('guard scheduler: total=2 launched=1 completed=1 cancelled=0 peak=1 elapsedMs=10\nALL 2 guards pass\n').ok,
  'incomplete aggregate was accepted');
check(!parseGuardCompletion('ALL 2 guards pass\nALL 2 guards pass\n').ok, 'duplicate success claims were accepted');

check(/owned-guard-wrapper\.mjs/.test(runnerSource) && /createCommandTokenIdentity/.test(runnerSource), 'runner does not use command-token ownership');
check(/killOwnedProcessTreeAsync/.test(runnerSource), 'runner teardown still blocks its scheduler on synchronous process inspection');
check(!/const\s+identity\s*=\s*child\.pid\s*\?\s*await\s+captureProcessIdentity\(child\.pid\)/.test(runnerSource),
  'runner still pays an eager identity probe on every guard');
for (const required of ['guard-schedule.json', 'guard-scheduler.mjs', 'owned-guard-wrapper.mjs', 'current-dev.json', 'latest-dev.json', 'latest-prod.json']) {
  check(shipScoreSource.includes(required), `verification receipt does not name ${required}`);
}

fs.mkdirSync(path.join(root, 'release'), { recursive: true });
const fixtureRoot = fs.mkdtempSync(path.join(root, 'release', '.guard-verifier-fixture-'));
try {
  const target = path.join(fixtureRoot, 'argv-fixture.mjs');
  fs.writeFileSync(target, 'console.log(JSON.stringify(process.argv.slice(1)));\n', 'utf8');
  const relativeTarget = path.relative(root, target);
  const token = 'ab'.repeat(24);
  const wrapped = spawnSync(process.execPath, [wrapper, `--apex-owner-token=${token}`, relativeTarget, 'alpha', 'two words'], {
    cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10_000,
  });
  check(wrapped.status === 0, `owned wrapper failed: ${wrapped.stderr || wrapped.status}`);
  const argv = JSON.parse(String(wrapped.stdout || '').trim());
  check(argv[0] === target && argv[1] === 'alpha' && argv[2] === 'two words', 'owned wrapper changed guard argv');
  check(!String(wrapped.stdout).includes(token), 'owned wrapper leaked its ownership token into guard argv');
  const invalid = spawnSync(process.execPath, [wrapper, '--apex-owner-token=bad', relativeTarget], { cwd: root, encoding: 'utf8', windowsHide: true });
  check(invalid.status !== 0, 'owned wrapper accepted an invalid token');

  fs.mkdirSync(path.join(fixtureRoot, 'release', 'dev'), { recursive: true });
  fs.mkdirSync(path.join(fixtureRoot, 'release', 'prod'), { recursive: true });
  const artifactPath = path.join(fixtureRoot, 'release', 'dev', 'Apex Dev-win32-x64');
  fs.mkdirSync(artifactPath, { recursive: true });
  fs.writeFileSync(path.join(artifactPath, 'payload.bin'), 'artifact-one');
  fs.writeFileSync(path.join(fixtureRoot, 'release', 'dev', 'current-dev.json'), '{"source":"one","artifactPath":"release/dev/Apex Dev-win32-x64"}\n');
  fs.writeFileSync(path.join(fixtureRoot, 'release', 'dev', 'latest-dev.json'), '{"source":"one","artifactPath":"release/dev/Apex Dev-win32-x64"}\n');
  const before = verificationArtifactPointerState({ root: fixtureRoot });
  const beforeReceipt = canonicalShipScoreInputs({ artifactPointerRoot: fixtureRoot }).inputDigest;
  fs.writeFileSync(path.join(fixtureRoot, 'release', 'dev', 'current-dev.json'), '{"source":"two","artifactPath":"release/dev/Apex Dev-win32-x64"}\n');
  const after = verificationArtifactPointerState({ root: fixtureRoot });
  const afterReceipt = canonicalShipScoreInputs({ artifactPointerRoot: fixtureRoot }).inputDigest;
  check(before[0].sha256 !== after[0].sha256, 'artifact pointer mutation did not change receipt state');
  check(beforeReceipt !== afterReceipt, 'artifact pointer mutation replayed the same verification receipt input');
  fs.writeFileSync(path.join(artifactPath, 'payload.bin'), 'artifact-two');
  const artifactReceipt = canonicalShipScoreInputs({ artifactPointerRoot: fixtureRoot }).inputDigest;
  check(afterReceipt !== artifactReceipt, 'artifact byte mutation replayed the same verification receipt input');
  check(after[2].state === 'missing', 'missing Prod pointer is not represented explicitly');
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

console.log(`check-guard-verifier-optimization: PASS ${checks}/${checks}`);
