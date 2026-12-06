#!/usr/bin/env node
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packagePath = path.join(root, 'scripts', 'package.mjs');
const artifactPath = path.join(root, 'scripts', 'dev-package-artifact.mjs');
const selfTestPath = path.join(root, 'scripts', 'self-test.mjs');
const packageSource = fs.readFileSync(packagePath, 'utf8').replace(/\r\n/g, '\n');
const artifactSource = fs.readFileSync(artifactPath, 'utf8').replace(/\r\n/g, '\n');
const selfTestSource = fs.readFileSync(selfTestPath, 'utf8').replace(/\r\n/g, '\n');

function contractFailures(pkgCandidate, artifactCandidate, selfTestCandidate) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  need(/export function promotePackagedOutput\s*\(/.test(pkgCandidate),
    'package.mjs must export the promotion seam');
  need(/function createDevStagingRoot\s*\(/.test(pkgCandidate) && /mkdtempSync\s*\(/.test(pkgCandidate),
    'dev packaging must create a unique staging root');
  need(/const devStagingRoot = plan\.channel === ['"]dev['"] \? createDevStagingRoot\(\) : null;/.test(pkgCandidate),
    'only dev may select unique staging');
  need(/const packagingOut = devStagingRoot \|\| plan\.out;/.test(pkgCandidate) && /out:\s*packagingOut,/.test(pkgCandidate),
    'electron-packager must target staging, not canonical dev output');
  need(/promotePackagedOutput\s*\(\s*out\[0\]/.test(pkgCandidate),
    'completed staging must attempt canonical promotion');
  need(pkgCandidate.includes('artifact preserved at'),
    'promotion failure must report the preserved artifact');
  need(pkgCandidate.includes('activating the immutable staged artifact instead'),
    'promotion failure must activate the immutable fallback');
  need(/acquirePackageSingleFlight\(plan\.out, plan\.channel\)/.test(pkgCandidate)
      && /finally\s*\{\s*releasePackageLock\(\);/.test(pkgCandidate),
    'packaging must hold and release a single-flight lock');
  need(/captureDevArtifactSourceBinding\(root\)/.test(pkgCandidate)
      && /writeDevArtifactPointer\(root, out\[0\], \{ \.\.\.channelManifest, sourceBinding: devSourceBinding \}\)/.test(pkgCandidate),
    'successful or fallback Dev output must update the active pointer with its exact source binding');
  need(/export function pruneInactiveDevStages\s*\(/.test(pkgCandidate),
    'package.mjs must export the inactive Dev stage retention seam');
  const pointerWriteIndex = pkgCandidate.indexOf('writeDevArtifactPointer(root, out[0], { ...channelManifest, sourceBinding: devSourceBinding })');
  const retentionCallIndex = pkgCandidate.indexOf('const devRetention = devPointer ? pruneInactiveDevStages(plan.out, out[0]) : null;');
  need(pointerWriteIndex >= 0 && retentionCallIndex > pointerWriteIndex,
    'inactive Dev stage retention must run only after the durable pointer write');
  need(/readDevCleanupPointer\([^\n]+['"]current['"]/.test(pkgCandidate)
      && /readDevCleanupPointer\([^\n]+['"]latest['"]/.test(pkgCandidate),
    'retention must protect both current and latest Dev pointers');
  need(pkgCandidate.includes('const expectedOutputName = path.basename(currentOutput);')
      && pkgCandidate.includes('path.basename(resolved) !== expectedOutputName'),
    'retention must derive the platform-specific output basename from the current build');
  need(pkgCandidate.includes('pointer.schemaVersion !== 1')
      && pkgCandidate.includes('pointer.manifestVersion !== 1'),
    'retention must validate current pointer schemaVersion and latest manifestVersion');
  need(/entry\.name\.startsWith\(DEV_STAGE_PREFIX\)/.test(pkgCandidate)
      && /!protectedStages\.has\(key\)/.test(pkgCandidate),
    'retention must prune only inactive .package-stage-* siblings');
  need(/entry\.isSymbolicLink\(\)/.test(pkgCandidate)
      && /assertPlainTree\(fsOps, stageRoot, platform\)/.test(pkgCandidate),
    'retention must fail closed on linked or reparse stage trees');
  need(/function inspectExactWindowsProcess\s*\(/.test(pkgCandidate),
    'promotion failure must inspect the exact Windows executable path');
  need(/if \(isDirectExecution\) await main\(\);/.test(pkgCandidate),
    'package.mjs must stay import-safe');
  need(!/\btaskkill\b/i.test(pkgCandidate),
    'packaging must not kill processes');

  need(/import \{ atomicWriteJsonSync \} from ['"]\.\/lib\/atomic-release\.mjs['"]/.test(artifactCandidate)
      && /export function writeDevArtifactPointer\s*\(/.test(artifactCandidate)
      && /atomicWriteJsonSync\(pointerPath, payload, \{ fsOps \}\)/.test(artifactCandidate),
    'Dev pointer update must be atomic');
  need(/export function resolveDevArtifact\s*\(/.test(artifactCandidate)
      && /isSubpath\(releaseRoot, artifactPath\)/.test(artifactCandidate),
    'Dev resolver must contain artifact paths under release/dev');
  need(/metadata\.sourceBinding/.test(artifactCandidate),
    'Dev pointer must persist the exact source binding captured before packaging');
  need(/export function acquirePackageSingleFlight\s*\(/.test(artifactCandidate)
      && /openSync\(lockPath, ['"]wx['"]\)/.test(artifactCandidate),
    'single-flight must use exclusive creation');

  need(/resolveDevArtifact\(root\)/.test(selfTestCandidate)
      && /const DEV_EXE = DEV_ARTIFACT\.executablePath;/.test(selfTestCandidate),
    'self-test must launch the active Dev pointer result');
  return failures;
}

const baselineFailures = contractFailures(packageSource, artifactSource, selfTestSource);
if (baselineFailures.length) {
  console.error('check-dev-package-promotion: FAIL');
  for (const failure of baselineFailures) console.error('  - ' + failure);
  process.exit(1);
}

const { promotePackagedOutput, pruneInactiveDevStages } = await import(pathToFileURL(packagePath).href);
const {
  writeDevArtifactPointer,
  resolveDevArtifact,
  acquirePackageSingleFlight,
} = await import(pathToFileURL(artifactPath).href);
assert.equal(typeof promotePackagedOutput, 'function');
assert.equal(typeof pruneInactiveDevStages, 'function');
assert.equal(typeof resolveDevArtifact, 'function');

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-package-promotion-'));
const exactProcess = 'pid=4242 path=C:\\fixture\\Apex Dev.exe';
const options = {
  platform: 'win32',
  processExecutable: 'C:\\fixture\\Apex Dev.exe',
  inspectProcess: () => exactProcess,
  token: 'guard',
};
const writeTree = (dir, marker) => {
  fs.mkdirSync(path.join(dir, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'resources', 'app.asar'), marker);
  fs.writeFileSync(path.join(dir, 'Apex Dev.exe'), marker);
};
const readMarker = (dir) => fs.readFileSync(path.join(dir, 'resources', 'app.asar'), 'utf8');
const writeRetentionPointers = (project, currentArtifact, latestArtifact = currentArtifact) => {
  const releaseRoot = path.join(project, 'release', 'dev');
  writeDevArtifactPointer(project, currentArtifact, { buildId: 'retention-fixture' });
  fs.writeFileSync(path.join(releaseRoot, 'latest-dev.json'), JSON.stringify({
    manifestVersion: 1,
    channel: 'dev',
    artifactKind: 'directory',
    artifactPath: path.resolve(latestArtifact),
  }));
  return releaseRoot;
};
const captureError = (fn) => {
  try { fn(); } catch (error) { return error; }
  assert.fail('expected failure');
};
const busy = (message) => Object.assign(new Error(message), { code: 'EBUSY' });

let promotionCases = 0;
let retentionCases = 0;
let resolverCases = 0;
try {
  {
    const caseRoot = path.join(fixtureRoot, 'success');
    const canonical = path.join(caseRoot, 'Apex Dev-win32-x64');
    const staged = path.join(caseRoot, '.package-stage-1', 'Apex Dev-win32-x64');
    writeTree(canonical, 'old');
    writeTree(staged, 'new');
    const result = promotePackagedOutput(staged, canonical, options);
    assert.equal(readMarker(canonical), 'new');
    assert.equal(fs.existsSync(staged), false);
    assert.equal(result.outputDir, path.resolve(canonical));
    promotionCases += 1;
  }
  {
    const caseRoot = path.join(fixtureRoot, 'rename-resistant-prior');
    const canonical = path.join(caseRoot, 'Apex Dev-win32-x64');
    const staged = path.join(caseRoot, '.package-stage-2', 'Apex Dev-win32-x64');
    writeTree(canonical, 'old');
    writeTree(staged, 'new');
    const canonicalResolved = path.resolve(canonical);
    const fsOps = { ...fs, renameSync(from, to) {
      if (path.resolve(from) === canonicalResolved) throw busy('simulated locked prior app.asar');
      return fs.renameSync(from, to);
    }};
    const error = captureError(() => promotePackagedOutput(staged, canonical, { ...options, fsOps, token: 'guard-busy' }));
    assert.match(error.message, /artifact preserved at/i);
    assert.match(error.message, /pid=4242/);
    assert.equal(readMarker(canonical), 'old');
    assert.equal(readMarker(staged), 'new');
    promotionCases += 1;
  }
  {
    const caseRoot = path.join(fixtureRoot, 'external-handle');
    const canonical = path.join(caseRoot, 'Apex Dev-win32-x64');
    const staged = path.join(caseRoot, '.package-stage-external', 'Apex Dev-win32-x64');
    writeTree(canonical, 'old');
    writeTree(staged, 'new');
    const canonicalResolved = path.resolve(canonical);
    const fsOps = { ...fs, renameSync(from, to) {
      if (path.resolve(from) === canonicalResolved) throw busy('simulated external handle');
      return fs.renameSync(from, to);
    }};
    const error = captureError(() => promotePackagedOutput(staged, canonical, {
      ...options, fsOps, inspectProcess: () => 'none at exact path C:\\fixture\\Apex Dev.exe', token: 'guard-external',
    }));
    assert.match(error.message, /No exact Apex Dev process owns/);
    assert.match(error.message, /do not retry in a loop/);
    assert.equal(readMarker(staged), 'new');
    promotionCases += 1;
  }
  {
    const caseRoot = path.join(fixtureRoot, 'stage-rename-failure');
    const canonical = path.join(caseRoot, 'Apex Dev-win32-x64');
    const staged = path.join(caseRoot, '.package-stage-3', 'Apex Dev-win32-x64');
    writeTree(canonical, 'old');
    writeTree(staged, 'new');
    const stagedResolved = path.resolve(staged);
    const fsOps = { ...fs, renameSync(from, to) {
      if (path.resolve(from) === stagedResolved) throw busy('simulated stage promotion failure');
      return fs.renameSync(from, to);
    }};
    const error = captureError(() => promotePackagedOutput(staged, canonical, { ...options, fsOps, token: 'guard-rollback' }));
    assert.match(error.message, /previous canonical output restored/i);
    assert.equal(readMarker(canonical), 'old');
    assert.equal(readMarker(staged), 'new');
    promotionCases += 1;
  }
  {
    const caseRoot = path.join(fixtureRoot, 'locked-retired-cleanup');
    const canonical = path.join(caseRoot, 'Apex Dev-win32-x64');
    const staged = path.join(caseRoot, '.package-stage-4', 'Apex Dev-win32-x64');
    writeTree(canonical, 'old');
    writeTree(staged, 'new');
    const fsOps = { ...fs, rmSync(target, rmOptions) {
      if (path.basename(path.resolve(target)).includes('.retired-')) throw busy('simulated old cleanup lock');
      return fs.rmSync(target, rmOptions);
    }};
    const result = promotePackagedOutput(staged, canonical, { ...options, fsOps, token: 'guard-cleanup' });
    assert.equal(readMarker(canonical), 'new');
    assert.match(result.cleanupWarning || '', /pid=4242/);
    assert.ok(result.retiredOutputDir && fs.existsSync(result.retiredOutputDir));
    promotionCases += 1;
  }

  {
    const project = path.join(fixtureRoot, 'retention-success');
    const releaseRoot = path.join(project, 'release', 'dev');
    const canonical = path.join(releaseRoot, 'Apex Dev-win32-x64');
    const currentStage = path.join(releaseRoot, '.package-stage-current', 'Apex Dev-win32-x64');
    const latestStage = path.join(releaseRoot, '.package-stage-latest', 'Apex Dev-win32-x64');
    const staleOne = path.join(releaseRoot, '.package-stage-stale-1', 'Apex Dev-win32-x64');
    const staleTwo = path.join(releaseRoot, '.package-stage-stale-2', 'Apex Dev-win32-x64');
    for (const [dir, marker] of [
      [canonical, 'canonical'],
      [currentStage, 'current'],
      [latestStage, 'latest'],
      [staleOne, 'stale-1'],
      [staleTwo, 'stale-2'],
    ]) writeTree(dir, marker);
    writeRetentionPointers(project, currentStage, latestStage);
    const result = pruneInactiveDevStages(releaseRoot, currentStage);
    assert.equal(readMarker(canonical), 'canonical');
    assert.equal(readMarker(currentStage), 'current');
    assert.equal(readMarker(latestStage), 'latest');
    assert.equal(fs.existsSync(path.dirname(staleOne)), false);
    assert.equal(fs.existsSync(path.dirname(staleTwo)), false);
    assert.equal(result.pruned.length, 2);
    retentionCases += 1;
  }
  {
    const project = path.join(fixtureRoot, 'retention-linux-basename');
    const releaseRoot = path.join(project, 'release', 'dev');
    const outputName = 'Apex Dev-linux-x64';
    const canonical = path.join(releaseRoot, outputName);
    const active = path.join(releaseRoot, '.package-stage-active', outputName);
    const stale = path.join(releaseRoot, '.package-stage-stale', outputName);
    for (const [dir, marker] of [[canonical, 'canonical'], [active, 'active'], [stale, 'stale']]) {
      writeTree(dir, marker);
    }
    fs.writeFileSync(path.join(releaseRoot, 'current-dev.json'), JSON.stringify({
      schemaVersion: 1,
      artifactPath: active,
      executablePath: path.join(active, 'Apex Dev.exe'),
    }));
    fs.writeFileSync(path.join(releaseRoot, 'latest-dev.json'), JSON.stringify({
      manifestVersion: 1,
      channel: 'dev',
      artifactKind: 'directory',
      artifactPath: active,
    }));
    const result = pruneInactiveDevStages(releaseRoot, active);
    assert.equal(readMarker(canonical), 'canonical');
    assert.equal(readMarker(active), 'active');
    assert.equal(fs.existsSync(path.dirname(stale)), false);
    assert.equal(result.pruned.length, 1);
    retentionCases += 1;
  }
  {
    const project = path.join(fixtureRoot, 'retention-malformed');
    const releaseRoot = path.join(project, 'release', 'dev');
    const active = path.join(releaseRoot, '.package-stage-active', 'Apex Dev-win32-x64');
    const stale = path.join(releaseRoot, '.package-stage-stale', 'Apex Dev-win32-x64');
    writeTree(active, 'active');
    writeTree(stale, 'stale');
    writeRetentionPointers(project, active);
    fs.writeFileSync(path.join(releaseRoot, 'latest-dev.json'), '{ malformed');
    assert.match(captureError(() => pruneInactiveDevStages(releaseRoot, active)).message, /Malformed latest Dev pointer/);
    assert.equal(readMarker(active), 'active');
    assert.equal(readMarker(stale), 'stale');
    retentionCases += 1;
  }
  {
    const project = path.join(fixtureRoot, 'retention-pointer-versions');
    const releaseRoot = path.join(project, 'release', 'dev');
    const active = path.join(releaseRoot, '.package-stage-active', 'Apex Dev-win32-x64');
    const stale = path.join(releaseRoot, '.package-stage-stale', 'Apex Dev-win32-x64');
    writeTree(active, 'active');
    writeTree(stale, 'stale');
    writeRetentionPointers(project, active);
    fs.writeFileSync(path.join(releaseRoot, 'current-dev.json'), JSON.stringify({
      schemaVersion: 2,
      artifactPath: active,
      executablePath: path.join(active, 'Apex Dev.exe'),
    }));
    assert.match(captureError(() => pruneInactiveDevStages(releaseRoot, active)).message, /Malformed current Dev/);
    assert.equal(readMarker(stale), 'stale');

    writeRetentionPointers(project, active);
    fs.writeFileSync(path.join(releaseRoot, 'latest-dev.json'), JSON.stringify({
      manifestVersion: 2,
      channel: 'dev',
      artifactKind: 'directory',
      artifactPath: active,
    }));
    assert.match(captureError(() => pruneInactiveDevStages(releaseRoot, active)).message, /Malformed latest Dev release manifest/);
    assert.equal(readMarker(active), 'active');
    assert.equal(readMarker(stale), 'stale');
    retentionCases += 2;
  }
  {
    const project = path.join(fixtureRoot, 'retention-escaped');
    const releaseRoot = path.join(project, 'release', 'dev');
    const active = path.join(releaseRoot, '.package-stage-active', 'Apex Dev-win32-x64');
    const stale = path.join(releaseRoot, '.package-stage-stale', 'Apex Dev-win32-x64');
    const outside = path.join(project, 'outside', 'Apex Dev-win32-x64');
    writeTree(active, 'active');
    writeTree(stale, 'stale');
    writeTree(outside, 'outside');
    writeRetentionPointers(project, active);
    fs.writeFileSync(path.join(releaseRoot, 'current-dev.json'), JSON.stringify({
      schemaVersion: 1,
      artifactPath: outside,
      executablePath: path.join(outside, 'Apex Dev.exe'),
    }));
    assert.match(captureError(() => pruneInactiveDevStages(releaseRoot, active)).message, /escaped Dev artifact pointer/);
    assert.equal(readMarker(stale), 'stale');
    assert.equal(readMarker(outside), 'outside');
    retentionCases += 1;
  }
  {
    const project = path.join(fixtureRoot, 'retention-linked');
    const releaseRoot = path.join(project, 'release', 'dev');
    const active = path.join(releaseRoot, '.package-stage-active', 'Apex Dev-win32-x64');
    const stale = path.join(releaseRoot, '.package-stage-stale', 'Apex Dev-win32-x64');
    const outside = path.join(project, 'outside-linked-target');
    const linkedStage = path.join(releaseRoot, '.package-stage-linked');
    writeTree(active, 'active');
    writeTree(stale, 'stale');
    writeTree(path.join(outside, 'Apex Dev-win32-x64'), 'outside');
    writeRetentionPointers(project, active);
    fs.symlinkSync(outside, linkedStage, process.platform === 'win32' ? 'junction' : 'dir');
    assert.match(captureError(() => pruneInactiveDevStages(releaseRoot, active)).message, /linked|symlink|reparse/i);
    assert.equal(readMarker(stale), 'stale');
    assert.equal(readMarker(path.join(outside, 'Apex Dev-win32-x64')), 'outside');
    retentionCases += 1;
  }
  {
    const project = path.join(fixtureRoot, 'retention-before-pointer');
    const releaseRoot = path.join(project, 'release', 'dev');
    const current = path.join(releaseRoot, '.package-stage-current', 'Apex Dev-win32-x64');
    const stale = path.join(releaseRoot, '.package-stage-stale', 'Apex Dev-win32-x64');
    writeTree(current, 'current');
    writeTree(stale, 'stale');
    captureError(() => pruneInactiveDevStages(releaseRoot, current));
    assert.equal(readMarker(current), 'current');
    assert.equal(readMarker(stale), 'stale');
    retentionCases += 1;
  }

  {
    const project = path.join(fixtureRoot, 'resolver-pointer');
    const staged = path.join(project, 'release', 'dev', '.package-stage-1', 'Apex Dev-win32-x64');
    writeTree(staged, 'new');
    const pointer = writeDevArtifactPointer(project, staged, { buildId: 'fixture-1' });
    const replacementStage = path.join(project, 'release', 'dev', '.package-stage-2', 'Apex Dev-win32-x64');
    writeTree(replacementStage, 'newer');
    const replacementPointer = writeDevArtifactPointer(project, replacementStage, { buildId: 'fixture-2' });
    const resolved = resolveDevArtifact(project, { strictPointer: true });
    assert.equal(resolved.source, 'pointer');
    assert.equal(resolved.artifactPath, path.resolve(replacementStage));
    assert.equal(pointer.buildId, 'fixture-1');
    assert.equal(replacementPointer.buildId, 'fixture-2');
    resolverCases += 1;
  }
  {
    const project = path.join(fixtureRoot, 'resolver-canonical');
    const canonical = path.join(project, 'release', 'dev', 'Apex Dev-win32-x64');
    writeTree(canonical, 'old');
    const resolved = resolveDevArtifact(project);
    assert.equal(resolved.source, 'canonical');
    resolverCases += 1;
  }
  {
    const project = path.join(fixtureRoot, 'resolver-boundary');
    const releaseRoot = path.join(project, 'release', 'dev');
    const outside = path.join(project, 'outside', 'Apex Dev-win32-x64');
    writeTree(outside, 'outside');
    fs.mkdirSync(releaseRoot, { recursive: true });
    fs.writeFileSync(path.join(releaseRoot, 'current-dev.json'), JSON.stringify({
      schemaVersion: 1,
      artifactPath: outside,
      executablePath: path.join(outside, 'Apex Dev.exe'),
    }));
    assert.throws(() => resolveDevArtifact(project, { strictPointer: true }), /escapes release\/dev/);
    resolverCases += 1;
  }
  {
    const lockRoot = path.join(fixtureRoot, 'single-flight');
    const release = acquirePackageSingleFlight(lockRoot, 'dev', { token: 'first' });
    assert.throws(() => acquirePackageSingleFlight(lockRoot, 'dev', { token: 'second' }), /already active/);
    release();
    const releaseAgain = acquirePackageSingleFlight(lockRoot, 'dev', { token: 'third' });
    releaseAgain();
    resolverCases += 1;
  }
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

const mutations = [
  ['remove-dev-stage-selection', packageSource.replace("const devStagingRoot = plan.channel === 'dev' ? createDevStagingRoot() : null;", 'const devStagingRoot = null;'), artifactSource, selfTestSource],
  ['restore-in-place-output', packageSource.replace('out: packagingOut,', 'out: plan.out,'), artifactSource, selfTestSource],
  ['remove-promotion', packageSource.replace('promotePackagedOutput(out[0]', 'skipPromotion(out[0]'), artifactSource, selfTestSource],
  ['remove-fallback', packageSource.replace('activating the immutable staged artifact instead', 'promotion failed'), artifactSource, selfTestSource],
  ['remove-single-flight', packageSource.replace('acquirePackageSingleFlight(plan.out, plan.channel)', 'skipSingleFlight(plan.out, plan.channel)'), artifactSource, selfTestSource],
  ['remove-pointer-write', packageSource.replace('writeDevArtifactPointer(root, out[0], { ...channelManifest, sourceBinding: devSourceBinding })', 'skipPointer(root, out[0], { ...channelManifest, sourceBinding: devSourceBinding })'), artifactSource, selfTestSource],
  ['remove-pointer-source-binding', packageSource.replace('sourceBinding: devSourceBinding', 'sourceBinding: null'), artifactSource, selfTestSource],
  ['remove-stage-retention', packageSource.replace('const devRetention = devPointer ? pruneInactiveDevStages(plan.out, out[0]) : null;', 'const devRetention = null;'), artifactSource, selfTestSource],
  ['prune-active-stage', packageSource.replace('if (!protectedStages.has(key)) prune.push(stageRoot);', 'if (true) prune.push(stageRoot);'), artifactSource, selfTestSource],
  ['widen-stage-matcher', packageSource.replace('if (!entry.name.startsWith(DEV_STAGE_PREFIX)) continue;', 'if (false) continue;'), artifactSource, selfTestSource],
  ['allow-linked-stage', packageSource.replace('entry.isSymbolicLink()', 'false'), artifactSource, selfTestSource],
  ['ignore-latest-pointer', packageSource.replace("readDevCleanupPointer(fsOps, path.join(releaseRoot, 'latest-dev.json'), releaseRoot, 'latest', platform, expectedOutputName)", 'verifiedCurrentOutput'), artifactSource, selfTestSource],
  ['hardcode-windows-output-basename', packageSource.replace('const expectedOutputName = path.basename(currentOutput);', "const expectedOutputName = 'Apex Dev-win32-x64';"), artifactSource, selfTestSource],
  ['skip-current-pointer-schema', packageSource.replace('pointer.schemaVersion !== 1', 'false'), artifactSource, selfTestSource],
  ['skip-latest-manifest-schema', packageSource.replace('pointer.manifestVersion !== 1', 'false'), artifactSource, selfTestSource],
  ['remove-process-inspection', packageSource.replace('function inspectExactWindowsProcess(', 'function removedProcessInspection('), artifactSource, selfTestSource],
  ['remove-import-safety', packageSource.replace('if (isDirectExecution) await main();', 'await main();'), artifactSource, selfTestSource],
  ['weaken-exclusive-lock', packageSource, artifactSource.replace("openSync(lockPath, 'wx')", "openSync(lockPath, 'w')"), selfTestSource],
  ['remove-pointer-boundary', packageSource, artifactSource.replaceAll('isSubpath(releaseRoot, artifactPath)', 'true'), selfTestSource],
  ['restore-hardcoded-self-test', packageSource, artifactSource, selfTestSource.replace('const DEV_EXE = DEV_ARTIFACT.executablePath;', "const DEV_EXE = path.join(root, 'release', 'dev', 'Apex Dev-win32-x64', 'Apex Dev.exe');")],
];
let caughtMutants = 0;
for (const [name, pkgMutant, artifactMutant, selfTestMutant] of mutations) {
  assert.ok(pkgMutant !== packageSource || artifactMutant !== artifactSource || selfTestMutant !== selfTestSource,
    `mutation fixture did not alter source: ${name}`);
  assert.ok(contractFailures(pkgMutant, artifactMutant, selfTestMutant).length > 0,
    `mutation escaped guard: ${name}`);
  caughtMutants += 1;
}

console.log('check-dev-package-promotion: PASS');
console.log(`  promotion cases: ${promotionCases}/5`);
console.log(`  retention cases: ${retentionCases}/8`);
console.log(`  pointer/lock cases: ${resolverCases}/4`);
console.log(`  removal mutants caught: ${caughtMutants}/${mutations.length}`);
