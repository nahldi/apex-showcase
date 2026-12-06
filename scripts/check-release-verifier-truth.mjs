#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-release-verifier-truth-'));
const failures = [];
let checks = 0;
let mutantsKilled = 0;

function read(relative) {
  return fs.readFileSync(path.join(root, relative), 'utf8').replace(/\r\n/g, '\n');
}

function check(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}

function splitTopLevel(command) {
  const segments = [];
  let current = '';
  let quote = '';
  let escaped = false;
  for (let index = 0; index < String(command).length; index += 1) {
    const char = command[index];
    const next = command[index + 1] || '';
    if (escaped) {
      current += char;
      escaped = false;
      continue;
    }
    if (char === '\\' && quote !== "'") {
      current += char;
      escaped = true;
      continue;
    }
    if (quote) {
      current += char;
      if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }
    if ((char === '&' && next === '&') || (char === '|' && next === '|')) {
      if (current.trim()) segments.push(current.trim());
      current = '';
      index += 1;
      continue;
    }
    if (char === ';') {
      if (current.trim()) segments.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  if (current.trim()) segments.push(current.trim());
  return segments;
}

const HEAVY = /(?:^|\s)(?:tsc(?:\.cmd)?\b|vite\b|electron-packager\b|npm(?:\.cmd)?\s+run\s+internal:(?:build|package|publish|check)|node\s+scripts\/(?:package(?:-linux)?|publish-update|_run-all-guards)\.mjs\b)/i;
const REQUIRED_HEAVY_ENTRIES = ['check', 'build', 'package', 'package:prod', 'package:dev', 'package:linux', 'publish:prod'];

function heavyWorkflowFailures(scripts) {
  const result = [];
  for (const name of REQUIRED_HEAVY_ENTRIES) {
    const command = scripts?.[name];
    if (typeof command !== 'string' || !command.trim()) {
      result.push(`${name} is missing from heavy-workflow inventory`);
      continue;
    }
    for (const [index, segment] of splitTopLevel(command).entries()) {
      if (HEAVY.test(segment) && !/node(?:\.exe)?\s+scripts\/run-low-impact\.mjs\s+--/.test(segment)) {
        result.push(`${name} segment ${index + 1} runs heavy work outside run-low-impact`);
      }
    }
  }
  const ship = scripts?.['ship:prod'];
  if (typeof ship === 'string') {
    for (const [index, segment] of splitTopLevel(ship).entries()) {
      if (HEAVY.test(segment) && !/node(?:\.exe)?\s+scripts\/run-low-impact\.mjs\s+--/.test(segment)) {
        result.push(`ship:prod segment ${index + 1} runs heavy work outside run-low-impact`);
      }
    }
  }
  return result;
}

function checkHeavyWorkflows() {
  const pkg = JSON.parse(read('package.json'));
  for (const issue of heavyWorkflowFailures(pkg.scripts)) failures.push(`heavy workflow: ${issue}`);
  checks += REQUIRED_HEAVY_ENTRIES.length;

  const prefixed = {
    ...pkg.scripts,
    'package:dev': `tsc -b && ${pkg.scripts['package:dev']}`,
  };
  const caughtPrefix = heavyWorkflowFailures(prefixed).some((issue) => issue.startsWith('package:dev segment 1'));
  check(caughtPrefix, 'raw-heavy-prefix mutant escaped');
  if (caughtPrefix) mutantsKilled += 1;

  const omitted = { ...pkg.scripts };
  delete omitted['package:linux'];
  const caughtOmission = heavyWorkflowFailures(omitted).some((issue) => issue.startsWith('package:linux is missing'));
  check(caughtOmission, 'package:linux inventory mutant escaped');
  if (caughtOmission) mutantsKilled += 1;
}

function checkLedgerAuthority() {
  const source = read('scripts/check-ledger-sync.mjs');
  check(!/WARN:\s*skipped unreadable release\/prod\/latest-prod\.json/.test(source), 'malformed production manifest is still warning-only');
  check(/latest-prod\.json[\s\S]{0,500}(?:fail|throw)/.test(source), 'existing malformed production manifest is not fatal');

  const healthyFixture = source;
  const warningMutant = healthyFixture.replace(
    /fail\(`cannot parse existing release\/prod\/latest-prod\.json \([^;]+;/,
    "console.warn('skipped unreadable release/prod/latest-prod.json');",
  );
  const changed = warningMutant !== healthyFixture;
  const caught = changed && /WARN|console\.warn/.test(warningMutant.slice(warningMutant.indexOf('prodManifestPath')))
    && !/WARN|console\.warn/.test(healthyFixture.slice(healthyFixture.indexOf('prodManifestPath')));
  check(caught, 'malformed-manifest warning mutant fixture was not detected');
  if (caught) mutantsKilled += 1;
}

function checkRequiredCrashContinuityStage() {
  const publisher = read('scripts/publish-update.mjs');
  const closeout = read('scripts/check-release-closeout.mjs');
  const packageJson = read('package.json');
  check(/dev-crash-restart-continuity/.test(publisher), 'publisher does not run packaged crash-restart continuity');
  check(/crash-restart-continuity[^\n]*(?:receipt|json)/i.test(publisher), 'publisher does not persist a crash-restart stage receipt');
  check(/crash-restart-continuity[^\n]*(?:receipt|json)/i.test(closeout), 'release closeout does not require the crash-restart stage receipt');
  check(/crashContinuityReceipt\?\.artifactDigest\s*===\s*receipt\?\.buildReceipt\?\.artifactDigest/.test(closeout)
    && /manifestArtifactSha256\s*===\s*manifest\?\.artifactSha256/.test(closeout),
  'release closeout does not bind crash continuity to both publisher and served artifact digests');
  check(/"verify:dev-crash-restart-continuity"/.test(packageJson), 'packaged crash-restart verifier is not registered');
}

function stressFailures(receipt) {
  const result = [];
  if (receipt?.ok !== true) result.push('stress receipt is not green');
  if (!Array.isArray(receipt?.metrics) || receipt.metrics.length === 0) result.push('stress metrics are empty');
  if (Array.isArray(receipt?.metrics) && receipt.metrics.some((row) => !row || typeof row !== 'object')) result.push('stress metrics contain a non-object sample');
  return result;
}

function checkStressEvidence() {
                                                                                 
                                                                                  
                                                                                 
                                         
  const emptyMutant = stressFailures({ ok: true, metrics: [] });
  check(emptyMutant.some((issue) => issue.includes('empty')), 'empty stress-metrics mutant escaped');
  const redMutant = stressFailures({ ok: false, metrics: [{ rss: 1 }] });
  check(redMutant.some((issue) => issue.includes('not green')), 'non-green stress receipt mutant escaped');
  mutantsKilled += 2;
  const receiptPath = path.join(root, '.apex-artifacts', 'stress', 'packaged-runtime-stress.json');
  if (fs.existsSync(receiptPath)) {
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    for (const issue of stressFailures(receipt)) failures.push(`current packaged stress: ${issue}`);
    checks += 2;
  }
}

function checkNamedPartialVerification() {
  const source = read('scripts/check-finish-total-verify.mjs');
  check(!/Number\(process\.argv\[2\]\)/.test(source), 'partial total verify still accepts an unnamed numeric cursor');
  check(/--resume(?:-at)?/.test(source), 'partial total verify lacks named resume syntax');
  check(/skipped/i.test(source), 'partial total verify does not disclose skipped guard IDs');
  check(/guards\.length/.test(source) && /ran/i.test(source), 'partial total verify does not report ran N/total');
  const pkg = JSON.parse(read('package.json'));
  const releaseCommands = [pkg.scripts?.package, pkg.scripts?.['publish:prod'], pkg.scripts?.['ship:prod']].filter(Boolean).join('\n');
  check(!/check-finish-total-verify\.mjs\s+(?!(?:&&|\|\||;))(?:(?:--resume(?:-at)?)\s+)?[A-Za-z0-9_.:-]+/.test(releaseCommands), 'release path invokes a partial total verification');
}

function checkReleaseHistoryIsolation() {
  const source = read('scripts/check-release-history.mjs');
  check(/mkdtempSync\(path\.join\(os\.tmpdir\(\)/.test(source), 'release-history cleanup fixture is not isolated under OS temp');
  check(!/generateReleaseHistory\(\{\s*root,\s*currentVersion/.test(source), 'release-history guard still invokes the generator against the real repo root');
  check(/finally\s*\{[\s\S]{0,500}?rmSync\([^\n]*recursive:\s*true/.test(source), 'release-history isolated fixture lacks finally cleanup');
}

function checkPythonProjectAbsenceFails() {
  const missing = path.join(scratch, 'missing-vantage');
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'check-python-dependencies.mjs')], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
    env: { ...process.env, VANTAGE_PROJECT_ROOT: missing, APEX_RELEASE_VERIFY: '1' },
  });
  check(!result.error && result.status !== 0, 'release-mode Python dependency guard accepts an absent VANTAGE root');
}

function checkGpuMutantsDefault() {
  const result = spawnSync(process.execPath, [path.join(root, 'scripts', 'check-renderer-gpu-budget.mjs')], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30_000,
  });
  check(!result.error && result.status === 0, `default GPU guard failed: ${result.error?.message || result.stderr || result.status}`);
  check(/mutants all caught/.test(result.stdout || ''), 'default GPU guard did not execute its mutation fixtures');
}

try {
  checkHeavyWorkflows();
  checkLedgerAuthority();
  checkRequiredCrashContinuityStage();
  checkStressEvidence();
  checkNamedPartialVerification();
  checkReleaseHistoryIsolation();
  checkPythonProjectAbsenceFails();
  checkGpuMutantsDefault();
} catch (error) {
  failures.push(`oracle crashed: ${error?.stack || error}`);
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}

if (failures.length) {
  console.error(`check-release-verifier-truth: RED ${failures.length}/${checks} checks failed; ${mutantsKilled} mutants killed`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-release-verifier-truth: PASS ${checks}/${checks}; ${mutantsKilled} mutants killed`);
