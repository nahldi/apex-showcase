#!/usr/bin/env node
                                                                             
                                                                         
  
                                                                               
                                                                                
                                                                               
                                                                           
  
                                                      
                                                       
                                                                               
                                                                            
                                                                              
  
                                                                           
                                                                                 

import crypto from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { guardFailureEvidence } from './lib/guard-failure-evidence.mjs';
import { canonicalPublishInputs, digestOutputTree, digestRequiredFiles, runReceiptStage } from './lib/publish-receipt.mjs';
import { digestPublishIndexPaths, digestPublishStagePaths, selectPublishStagePaths } from './lib/publish-inputs.mjs';

export { guardFailureEvidence } from './lib/guard-failure-evidence.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cmd, opts = {}) => execSync(cmd, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, ...opts });
const digestText = (value) => crypto.createHash('sha256').update(String(value || '')).digest('hex');

                                                                                 
const IGNORED_UNTRACKED = [/^handoff\//, /^\.apex\//, /^\.apex-artifacts\//, /^release\//, /^node_modules\//];

function checkTypes() {
  try {
    const out = run('npx tsc -b');
    return { ok: true, evidence: 'tsc -b exit 0', command: 'npx tsc -b', outputDigest: digestText(out) };
  }
  catch (e) {
    const out = String(e.stdout || '') + String(e.stderr || '');
    const first = out.split('\n').find((l) => /error TS/.test(l)) || 'tsc failed';
    return { ok: false, evidence: first.trim().slice(0, 140), command: 'npx tsc -b', outputDigest: digestText(out) };
  }
}

export function guardRunnerInvocation(options = {}) {
  const environment = { ...(options.environment || process.env) };
  if (options.releaseVerification === true) environment.APEX_RELEASE_VERIFICATION = '1';
  else delete environment.APEX_RELEASE_VERIFICATION;
  return Object.freeze({ command: 'npm run check', environment: Object.freeze(environment) });
}

function checkGuards() {
  const invocation = guardRunnerInvocation({ releaseVerification: true });
  try {
    const out = run(invocation.command, { env: invocation.environment });
    const completion = parseGuardCompletion(out);
    if (completion.ok) return { ok: true, evidence: `ALL ${completion.total} guards pass`, command: invocation.command, outputDigest: digestText(out) };
    return { ok: false, evidence: guardFailureEvidence(out), command: invocation.command, outputDigest: digestText(out) };
  } catch (e) {
    const out = String(e.stdout || '') + String(e.stderr || '');
    return { ok: false, evidence: guardFailureEvidence(out), command: invocation.command, outputDigest: digestText(out) };
  }
}

export function parseGuardCompletion(output) {
  const text = String(output || '').replace(/\r\n/g, '\n');
  const successLines = [...text.matchAll(/^ALL (\d+) guards pass$/gm)];
  const schedulerLines = [...text.matchAll(/^guard scheduler: total=(\d+) launched=(\d+) completed=(\d+) cancelled=(\d+) peak=\d+ elapsedMs=\d+$/gm)];
  if (successLines.length !== 1 || schedulerLines.length !== 1) return Object.freeze({ ok: false, total: 0 });
  const total = Number(successLines[0][1]);
  const [, scheduledTotal, launched, completed, cancelled] = schedulerLines[0].map(Number);
  const ok = Number.isSafeInteger(total) && total > 0
    && scheduledTotal === total
    && launched === total
    && completed === total
    && cancelled === 0;
  return Object.freeze({ ok, total: ok ? total : 0 });
}

function checkTree() {
  const status = run('git status --porcelain').split('\n').filter(Boolean);
  const unstaged = status.filter((l) => /^ [MD]/.test(l));
  const untracked = status
    .filter((l) => l.startsWith('??'))
    .map((l) => l.slice(3))
    .filter((p) => !IGNORED_UNTRACKED.some((re) => re.test(p)));
  if (unstaged.length === 0 && untracked.length === 0) return { ok: true, evidence: 'clean (nothing unstaged / no stray untracked)' };
  const bits = [];
  if (unstaged.length) bits.push(`${unstaged.length} unstaged`);
  if (untracked.length) bits.push(`untracked: ${untracked.slice(0, 4).join(', ')}`);
  return { ok: false, evidence: bits.join('; ').slice(0, 160) };
}

function checkScratch() {
                                                                                
                                                                                
                                               
  const stray = run('git status --porcelain')
    .split('\n')
    .filter((l) => l.startsWith('??'))
    .map((l) => l.slice(3))
    .filter((p) => /^scripts\/_.*\.(mjs|txt|cjs|js)$/.test(p));
  return stray.length === 0
    ? { ok: true, evidence: 'no untracked throwaway scripts/_* patchers' }
    : { ok: false, evidence: `leftover scratch: ${stray.slice(0, 6).join(', ')}` };
}

function checkVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const v = String(pkg.version || '');
  const parts = v.split('.');
  const ok = parts.length === 3 && parts.every((p) => /^\d+$/.test(p) && Number(p) <= 9);
  return ok ? { ok: true, evidence: `v${v} (odometer-compliant)` } : { ok: false, evidence: `v${v} not odometer-compliant (segment > 9)` };
}

const CHECKS = [
  ['types', checkTypes],
  ['guards', checkGuards],
  ['tree', checkTree],
  ['scratch', checkScratch],
  ['version', checkVersion],
];

export function runShipScore({ quiet = false } = {}) {
  const results = [];
  for (const [name, fn] of CHECKS) {
    const startedAt = performance.now();
    let r;
    try { r = fn(); } catch (e) { r = { ok: false, evidence: 'check threw: ' + (e && e.message || e) }; }
    const durationMs = Math.max(0, Math.round(performance.now() - startedAt));
    results.push({
      name,
      exitCode: r.ok ? 0 : 1,
      durationMs,
      outputDigest: r.outputDigest || digestText(r.evidence),
      ...r,
    });
  }
  const passed = results.filter((r) => r.ok).length;
  const score = passed / results.length;
  if (!quiet) {
    const lines = results.map((r) => `  ${r.ok ? 'PASS' : 'FAIL'}  ${r.name.padEnd(8)} ${r.evidence}`);
    console.log('\nApex ship-score: deployment readiness');
    console.log(lines.join('\n'));
    console.log(`\nscore=${score.toFixed(2)}  (${passed}/${results.length} checks)`);
    console.log(score === 1 ? 'READY: everything is green. Safe to ship.' : 'BLOCKED: fix the FAIL rows above before shipping.\n');
    if (score === 1) {
                                                                                  
                                                                                      
                                                                                    
      console.log('Think-ahead (ship-score cannot grade these. Self-review using PRE-SHIP-CHECKLIST.md):');
      console.log('  · coherence: names/discoverability/cross-surface parity/empty+error states/configurable knobs');
      console.log('  · robustness: edge cases, honest degrade path, no silent truncation, works everywhere claimed');
      console.log('  · observability: errors land in error_log; new invariants ship with a teeth-guard');
      console.log('  · legacy: the pre-existing path stays byte-identical (new behavior gated, not grafted)\n');
    }
  }
  return { ok: score === 1, score, passed, total: results.length, results };
}

const SHIP_SCORE_ENVIRONMENT_KEYS = [
  'CI',
  'ComSpec',
  'GUARD_OUTPUT_BYTES',
  'GUARD_CONCURRENCY',
  'GUARD_SETTLE_TIMEOUT_MS',
  'GUARD_TIMEOUT_MS',
  'NODE_OPTIONS',
  'NODE_PATH',
  'OS',
  'PATHEXT',
  'PROCESSOR_ARCHITECTURE',
  'TS_NODE_PROJECT',
];

function trackedSourcePaths() {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', windowsHide: true })
    .split('\0')
    .filter(Boolean)
    .filter((relativePath) => fs.existsSync(path.join(root, relativePath)));
}

function shipScoreToolchain() {
  const requireFromRoot = createRequire(path.join(root, 'package.json'));
  const executablePaths = {
    node: process.execPath,
    typescriptLauncher: path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
    typescriptEntry: requireFromRoot.resolve('typescript/lib/tsc.js'),
    typescriptCompiler: requireFromRoot.resolve('typescript/lib/_tsc.js'),
    guardRunner: path.join(root, 'scripts', '_run-all-guards.mjs'),
  };
  return {
    node: process.version,
    npm: (() => { try { return run('npm --version').trim(); } catch { return 'unavailable'; } })(),
    platform: process.platform,
    arch: process.arch,
    executables: digestRequiredFiles(executablePaths),
  };
}

export function shipScoreEnvironment(environment = process.env, options = {}) {
  const caseInsensitive = options.caseInsensitive ?? process.platform === 'win32';
  const fold = (key) => caseInsensitive ? String(key).toUpperCase() : String(key);
  const required = new Set(SHIP_SCORE_ENVIRONMENT_KEYS.map(fold));
  const values = new Map();
  for (const [key, value] of Object.entries(environment)) {
    const canonical = fold(key);
    const apexKey = caseInsensitive ? canonical.startsWith('APEX_') : key.startsWith('APEX_');
    if (required.has(canonical) || apexKey) values.set(canonical, String(value || ''));
  }
  for (const key of SHIP_SCORE_ENVIRONMENT_KEYS) {
    const canonical = fold(key);
    if (!values.has(canonical)) values.set(canonical, String(environment[key] || ''));
  }
  return Object.fromEntries([...values.entries()].sort(([left], [right]) => left.localeCompare(right)));
}

function atomicWriteMarker(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, filePath);
  } finally {
    try { fs.rmSync(tempPath, { force: true }); } catch {}
  }
}

export const VERIFICATION_ARTIFACT_POINTER_PATHS = Object.freeze([
  'release/dev/current-dev.json',
  'release/dev/latest-dev.json',
  'release/prod/latest-prod.json',
]);

export function verificationArtifactPointerState(options = {}) {
  const targetRoot = path.resolve(options.root || root);
  const releaseRoot = path.join(targetRoot, 'release');
  const artifactDigests = new Map();
  return Object.freeze(VERIFICATION_ARTIFACT_POINTER_PATHS.map((relativePath) => {
    const absolutePath = path.resolve(targetRoot, relativePath);
    if (!absolutePath.startsWith(`${targetRoot}${path.sep}`)) throw new Error(`artifact pointer escapes root: ${relativePath}`);
    let stat;
    try { stat = fs.lstatSync(absolutePath); } catch (error) {
      return Object.freeze({ path: relativePath, state: error?.code === 'ENOENT' ? 'missing' : `unreadable:${error?.code || 'unknown'}` });
    }
    if (stat.isSymbolicLink() || !stat.isFile()) return Object.freeze({ path: relativePath, state: 'non-regular' });
    const bytes = fs.readFileSync(absolutePath);
    const record = {
      path: relativePath,
      state: 'file',
      bytes: stat.size,
      sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    };
    let pointer;
    try { pointer = JSON.parse(bytes.toString('utf8')); } catch {
      return Object.freeze({ ...record, artifact: Object.freeze({ state: 'pointer-json-invalid' }) });
    }
    const declaredPath = String(pointer?.artifactPath || '').trim();
    if (!declaredPath) return Object.freeze({ ...record, artifact: Object.freeze({ state: 'artifact-path-missing' }) });
    const artifactPath = path.resolve(targetRoot, declaredPath);
    const insideRelease = artifactPath.startsWith(`${releaseRoot}${path.sep}`);
    if (!insideRelease) return Object.freeze({ ...record, artifact: Object.freeze({ state: 'artifact-path-outside-release' }) });
    const normalizedArtifactPath = path.relative(targetRoot, artifactPath).replace(/\\/g, '/');
    let artifactStat;
    try { artifactStat = fs.lstatSync(artifactPath); } catch (error) {
      return Object.freeze({ ...record, artifact: Object.freeze({ path: normalizedArtifactPath, state: error?.code === 'ENOENT' ? 'missing' : `unreadable:${error?.code || 'unknown'}` }) });
    }
    if (artifactStat.isSymbolicLink() || (!artifactStat.isDirectory() && !artifactStat.isFile())) {
      return Object.freeze({ ...record, artifact: Object.freeze({ path: normalizedArtifactPath, state: 'non-regular' }) });
    }
    if (!artifactDigests.has(artifactPath)) artifactDigests.set(artifactPath, digestOutputTree(artifactPath));
    return Object.freeze({
      ...record,
      artifact: Object.freeze({
        path: normalizedArtifactPath,
        state: artifactStat.isDirectory() ? 'directory' : 'file',
        outputTreeDigest: artifactDigests.get(artifactPath),
      }),
    });
  }));
}

export function canonicalShipScoreInputs(options = {}) {
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const sourcePaths = selectPublishStagePaths({ stage: 'verification', trackedPaths: trackedSourcePaths() });
  const sourceTree = digestPublishStagePaths({ root, paths: sourcePaths });
  const reviewedIndexTree = digestPublishIndexPaths({ root, paths: sourcePaths });
  const runtimeDirtyDigest = digestText(`${sourceTree}:${reviewedIndexTree}`);
  const guardCommands = Object.fromEntries(
    Object.entries(packageJson.scripts || {}).filter(([name]) => name.startsWith('check:')).sort(([left], [right]) => left.localeCompare(right)),
  );
  return canonicalPublishInputs({
    root,
    stage: 'verification',
    sourcePaths,
    sourceTree,
    reviewedIndexTree,
    runtimeDirtyDigest,
    packageLockPath: 'package-lock.json',
    installedLockPath: 'node_modules/.package-lock.json',
    guardRegistryPaths: [
      'package.json',
      'scripts/guard-manifest.json',
      'scripts/guard-floor.json',
      'scripts/guard-schedule.json',
      'scripts/_run-all-guards.mjs',
      'scripts/lib/guard-floor.mjs',
      'scripts/lib/guard-scheduler.mjs',
      'scripts/lib/owned-guard-wrapper.mjs',
      'scripts/lib/owned-process.mjs',
    ],
    commandSchema: {
      schemaVersion: 2,
      checks: [
        { id: 'types', command: 'npx tsc -b' },
        { id: 'guards', command: 'npm run check', collectPreflightFailures: true, releaseVerificationFailFastAfterPreflight: true, exactCompletionRequired: true, guardCommands },
        { id: 'tree', command: 'git status --porcelain' },
        { id: 'scratch', command: 'git status --porcelain' },
        { id: 'version', command: 'package.json version odometer' },
      ],
    },
    toolchain: shipScoreToolchain(),
    environment: shipScoreEnvironment(),
    target: {
      stage: 'verification',
      requiredScore: 1,
      guardCount: Object.keys(guardCommands).length,
      artifactPointers: verificationArtifactPointerState({ root: options.artifactPointerRoot || root }),
    },
  });
}

export async function runShipScoreWithReceipt(options = {}) {
  const cacheDir = path.resolve(options.cacheDir || path.join(root, 'release', '.publish-cache', 'receipts'));
  const deriveInputs = () => canonicalShipScoreInputs(options);
  const initialInputs = deriveInputs();
  const markerPath = path.join(cacheDir, 'outputs', `verification-${initialInputs.inputDigest}.json`);
  const publishProgress = typeof options.onProgress === 'function'
    ? options.onProgress
    : (event) => console.log(`PUBLISH_PROGRESS ${JSON.stringify(event)}`);
  try {
    const stageResult = await runReceiptStage({
      cacheDir,
      stage: 'verification',
      deriveInputs,
      initialInputs,
      outputPath: markerPath,
      onProgress: publishProgress,
      execute: () => {
        const scored = runShipScore({ quiet: options.quiet === true });
        if (!scored.ok) {
          const error = new Error(`ship-score failed with score ${scored.score.toFixed(2)}`);
          error.code = 'SHIP_SCORE_FAILED';
          error.shipScore = scored;
          throw error;
        }
        atomicWriteMarker(markerPath, { schemaVersion: 1, inputDigest: initialInputs.inputDigest, scored });
        return scored;
      },
    });
    const scored = stageResult.receipt.result;
    return {
      ...scored,
      cacheHit: stageResult.cacheHit,
      receiptId: stageResult.receiptId,
      receiptDigest: stageResult.receiptDigest,
      inputDigest: stageResult.receipt.inputDigest,
      elapsedMs: Math.max(0, Math.round(stageResult.elapsedMs)),
    };
  } catch (error) {
    if (error?.code === 'SHIP_SCORE_FAILED' && error.shipScore) {
      return { ...error.shipScore, cacheHit: false, receiptId: '', receiptDigest: '', inputDigest: initialInputs.inputDigest };
    }
    throw error;
  }
}

export function parseShipScoreCliArgs(argv = []) {
  let cold = false;
  for (const raw of argv) {
    const value = String(raw || '').trim();
    if (value === '--cold') cold = true;
    else throw new Error(`unknown ship-score option: ${value || '(empty)'}`);
  }
  return Object.freeze({ cold });
}

export async function runShipScoreCli(options = {}) {
  const parsed = parseShipScoreCliArgs(options.argv || []);
  const runCached = options.runCached || runShipScoreWithReceipt;
  const runCold = options.runCold || runShipScore;
  const { argv: _argv, runCached: _runCached, runCold: _runCold, ...runOptions } = options;
  return parsed.cold
    ? await runCold({ ...runOptions, quiet: options.quiet === true })
    : await runCached({ ...runOptions, quiet: options.quiet === true });
}

      
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('ship-score.mjs')) {
  try {
    const { ok } = await runShipScoreCli({ argv: process.argv.slice(2) });
    process.exitCode = ok ? 0 : 1;
  } catch (error) {
    console.error(`ship-score: ${error?.message || error}`);
    process.exitCode = 1;
  }
}
