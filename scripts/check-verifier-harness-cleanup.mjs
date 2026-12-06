#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const files = [
  'scripts/shot-modals.mjs',
  'scripts/check-mobile-optic-runtime.mjs',
  'scripts/check-packaged-runtime-stress.mjs',
  'scripts/check-multisession-render-perf.mjs',
];
const liveSources = new Map(files.map((file) => [file, readFileSync(resolve(root, file), 'utf8').replace(/\r\n/g, '\n')]));

function contractFailures(sources) {
  const failures = [];
  for (const file of files) {
    const source = sources.get(file) || '';
    if (!/captureProcessIdentity/.test(source) || !/killOwnedProcessTree/.test(source)) {
      failures.push(`${file} lacks process-identity ownership cleanup`);
    }
    if (!/taskkill\.exe['"], \['\/PID', String\([^)]*\.pid\), '\/T', '\/F'\]/.test(source)) {
      failures.push(`${file} lacks Windows descendant tree cleanup`);
    }
    if (/\b(?:child|previewChild|spawned|retry)\.kill\s*\(/.test(source)) {
      failures.push(`${file} uses direct child.kill instead of owned tree cleanup`);
    }
    if (!/process\.kill\(-(?:child|spawned)\.pid, 'SIGKILL'\)/.test(source)) {
      failures.push(`${file} lacks POSIX process-group fallback cleanup`);
    }
    if (!/detached:\s*process\.platform !== 'win32'/.test(source)) {
      failures.push(`${file} does not isolate POSIX descendants in a process group`);
    }
  }

  const shot = sources.get('scripts/shot-modals.mjs') || '';
  if (!/verifySourceContract\(\);\s*\nif \(process\.argv\.includes\('--cleanup-fixture'\)\)/.test(shot)) {
    failures.push('shot-modals default must execute the no-launch source contract before optional modes');
  }
  if (!/AbortSignal\.timeout\(timeoutMs\)/.test(shot) || !/CDP \$\{method\} timeout/.test(shot)) {
    failures.push('shot-modals CDP discovery and commands must be bounded');
  }
  if (!/if \(!identity\) \{\s*killSpawnedTreeWithoutIdentity\(child, 'modal capture identity failure'\)/.test(shot)) {
    failures.push('shot-modals must kill the spawned tree immediately when identity capture fails');
  }

  const optic = sources.get('scripts/check-mobile-optic-runtime.mjs') || '';
  if (!/if \(!previewIdentity\) \{\s*killSpawnedTreeWithoutIdentity\(previewChild, 'mobile preview server'\)/.test(optic)) {
    failures.push('mobile optic preview must clean up immediately after identity failure');
  }
  if (!/if \(!childIdentity\) \{\s*killSpawnedTreeWithoutIdentity\(child, 'mobile optic browser'\)/.test(optic)) {
    failures.push('mobile optic browser must clean up immediately after identity failure');
  }
  if (!/AbortSignal\.timeout\(2000\)/.test(optic) || !/CDP \$\{method\} timed out/.test(optic)) {
    failures.push('mobile optic CDP discovery and commands must be bounded');
  }

  const stress = sources.get('scripts/check-packaged-runtime-stress.mjs') || '';
  if (!/if \(!childIdentity\) \{\s*receipt\.cleanup\.identityFailureKill = killSpawnedChildTreeWithoutIdentity\(child, 'Apex Dev'\);\s*throw new Error\(/.test(stress)) {
    failures.push('packaged stress must clean up immediately after identity failure');
  }
  if (!/AbortSignal\.timeout\(1500\)/.test(stress) || !/CDP \$\{method\} timed out/.test(stress)) {
    failures.push('packaged stress CDP discovery and commands must be bounded');
  }

  const perf = sources.get('scripts/check-multisession-render-perf.mjs') || '';
  if (!/if \(!childIdentity\) \{\s*killSpawnedTreeWithoutIdentity\(child, 'renderer benchmark process'\)/.test(perf)) {
    failures.push('multisession performance guard must clean up immediately after identity failure');
  }
  if (!/boundedFetchJson/.test(perf) || !/CDP \$\{method\} timed out/.test(perf)) {
    failures.push('multisession CDP discovery and commands must be bounded');
  }
  return failures;
}

const failures = contractFailures(liveSources);
const treeMutant = new Map(liveSources);
treeMutant.set('scripts/shot-modals.mjs', treeMutant.get('scripts/shot-modals.mjs').replace("'/T', '/F'", "'/F'"));
if (!contractFailures(treeMutant).some((failure) => failure.includes('shot-modals') && failure.includes('descendant tree'))) {
  failures.push('Windows descendant-tree mutant survived');
}
const timeoutMutant = new Map(liveSources);
timeoutMutant.set('scripts/check-multisession-render-perf.mjs', timeoutMutant.get('scripts/check-multisession-render-perf.mjs').replace('CDP ${method} timed out', 'unbounded command'));
if (!contractFailures(timeoutMutant).some((failure) => failure.includes('multisession CDP'))) {
  failures.push('multisession CDP-timeout mutant survived');
}

const fixture = spawnSync(process.execPath, ['scripts/shot-modals.mjs', '--cleanup-fixture'], {
  cwd: root,
  encoding: 'utf8',
  windowsHide: true,
  timeout: 30_000,
  maxBuffer: 4 * 1024 * 1024,
});
if (fixture.error || fixture.status !== 0 || !fixture.stdout.includes('PASS identity-failure descendant cleanup fixture')) {
  failures.push(`identity-failure descendant cleanup fixture failed: ${(fixture.error?.message || fixture.stderr || fixture.stdout || `exit ${fixture.status}`).trim()}`);
}

if (failures.length) {
  console.error(`check-verifier-harness-cleanup: ${failures.length} failure(s)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-verifier-harness-cleanup: PASS (4 harnesses, live descendant fixture, 2 mutants rejected)');
