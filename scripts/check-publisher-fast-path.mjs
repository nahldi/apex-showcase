#!/usr/bin/env node

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const receiptModulePath = path.join(root, 'scripts', 'lib', 'publish-receipt.mjs');
const publisherModulePath = path.join(root, 'scripts', 'publish-package.mjs');
const shipScoreModulePath = path.join(root, 'scripts', 'ship-score.mjs');
const guardEvidenceModulePath = path.join(root, 'scripts', 'lib', 'guard-failure-evidence.mjs');
const failures = [];
const cases = [];
const timings = {};
const fail = (name, error) => failures.push(`${name}: ${error?.message || error}`);
const pass = (name) => cases.push(name);
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8').replace(/\r\n/g, '\n');

async function check(name, fn) {
  try {
    await fn();
    pass(name);
  } catch (error) {
    fail(name, error);
  }
}

if (!fs.existsSync(receiptModulePath)) {
  console.error('check-publisher-fast-path: FAIL (1)');
  console.error('- receipt-module: scripts/lib/publish-receipt.mjs is missing');
  process.exit(1);
}

const receipt = await import(`${pathToFileURL(receiptModulePath).href}?guard=${Date.now()}`);
const publisherPackage = await import(`${pathToFileURL(publisherModulePath).href}?guard=${Date.now()}`);
const shipScore = await import(`${pathToFileURL(shipScoreModulePath).href}?guard=${Date.now()}`);

await check('release-notes-preflight-before-verification', () => {
  const publisher = read('scripts/publish-update.mjs');
  const notesPreflight = publisher.indexOf('const canonicalNotes = defaultReleaseNotes(targetVersion)');
  const verification = publisher.indexOf('await runShipScoreWithReceipt');
  assert.ok(notesPreflight >= 0, 'publisher does not execute canonical release-notes preflight');
  assert.ok(verification >= 0, 'publisher does not execute the receipt-aware release verifier');
  assert.ok(notesPreflight < verification, 'publisher runs the expensive release verifier before rejecting missing release notes');
});

for (const symbol of [
  'canonicalPublishInputs',
  'createPublishProgressEvent',
  'digestOutputTree',
  'prunePublishReceiptCache',
  'runReceiptStage',
  'validateStageReceipt',
  'writeStageReceipt',
]) {
  if (typeof receipt[symbol] !== 'function') fail('exports', `missing ${symbol}`);
}

if (failures.length === 0) {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-publish-receipt-'));
  const cacheDir = path.join(tempRoot, 'cache');
  const outputDir = path.join(tempRoot, 'dist');
  const sourceFile = path.join(tempRoot, 'src', 'entry.ts');
  const packageLock = path.join(tempRoot, 'package-lock.json');
  const installedLock = path.join(tempRoot, 'node_modules', '.package-lock.json');
  const guardManifest = path.join(tempRoot, 'scripts', 'guard-manifest.json');
  const guardFloor = path.join(tempRoot, 'scripts', 'guard-floor.json');
  const guardRunner = path.join(tempRoot, 'scripts', '_run-all-guards.mjs');

  fs.mkdirSync(path.dirname(sourceFile), { recursive: true });
  fs.mkdirSync(path.dirname(installedLock), { recursive: true });
  fs.mkdirSync(path.dirname(guardManifest), { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(sourceFile, 'export const value = "alpha";\n');
  fs.writeFileSync(packageLock, '{"lockfileVersion":3,"packages":{}}\n');
  fs.writeFileSync(installedLock, '{"lockfileVersion":3,"packages":{"node_modules/x":{"version":"1"}}}\n');
  fs.writeFileSync(guardManifest, '{"guards":["check:a"]}\n');
  fs.writeFileSync(guardFloor, '{"minimum":684}\n');
  fs.writeFileSync(guardRunner, 'console.log("ALL 684 guards pass")\n');
  fs.writeFileSync(path.join(outputDir, 'bundle.js'), 'bundle-alpha\n');

  const baseOptions = () => ({
    root: tempRoot,
    stage: 'verification',
    sourcePaths: ['src/entry.ts'],
    sourceTree: 'source-tree-fixture',
    reviewedIndexTree: 'reviewed-tree-fixture',
    runtimeDirtyDigest: 'runtime-clean-fixture',
    packageLockPath: 'package-lock.json',
    installedLockPath: 'node_modules/.package-lock.json',
    guardRegistryPaths: [
      'scripts/guard-manifest.json',
      'scripts/guard-floor.json',
      'scripts/_run-all-guards.mjs',
    ],
    commandSchema: {
      stage: 'verification',
      commands: ['npx tsc -b', 'node scripts/_run-all-guards.mjs'],
    },
    toolchain: {
      node: '22.fixture',
      npm: '10.fixture',
      platform: 'win32',
      arch: 'x64',
      executables: { node: 'node-bytes-fixture', npm: 'npm-bytes-fixture' },
    },
    environment: { NODE_OPTIONS: '', CI: '' },
    target: { channel: 'prod', version: '6.4.8' },
  });

  const canonical = () => receipt.canonicalPublishInputs(baseOptions());
  const mutateAndRestore = (file, next, run) => {
    const prior = fs.readFileSync(file);
    const stat = fs.statSync(file);
    try {
      fs.writeFileSync(file, next);
      fs.utimesSync(file, stat.atime, stat.mtime);
      return run();
    } finally {
      fs.writeFileSync(file, prior);
      fs.utimesSync(file, stat.atime, stat.mtime);
    }
  };

  await check('canonical-schema', () => {
    const value = canonical();
    for (const field of [
      'schemaVersion', 'stage', 'sourceTree', 'reviewedIndexTree', 'runtimeDirtyDigest',
      'packageLockDigest', 'installedLockDigest', 'guardRegistryDigest', 'commandSchemaDigest',
      'toolchain', 'toolchainDigest', 'environmentDigest', 'targetDigest', 'inputDigest',
    ]) assert.ok(value[field], `canonical inputs omit ${field}`);
  });

  await check('verification-artifact-pointer-invalidation', () => {
    assert.equal(typeof shipScore.verificationArtifactPointerState, 'function', 'ship-score does not export artifact pointer canonicalization');
    const devDir = path.join(tempRoot, 'release', 'dev');
    const prodDir = path.join(tempRoot, 'release', 'prod');
    fs.mkdirSync(devDir, { recursive: true });
    fs.mkdirSync(prodDir, { recursive: true });
    const currentDev = path.join(devDir, 'current-dev.json');
    fs.writeFileSync(currentDev, '{"source":"alpha"}\n');
    fs.writeFileSync(path.join(devDir, 'latest-dev.json'), '{"source":"alpha"}\n');
    fs.writeFileSync(path.join(prodDir, 'latest-prod.json'), '{"source":"alpha"}\n');
    const before = shipScore.verificationArtifactPointerState({ root: tempRoot });
    const after = mutateAndRestore(currentDev, '{"source":"omega"}\n', () => shipScore.verificationArtifactPointerState({ root: tempRoot }));
    assert.notEqual(after[0].sha256, before[0].sha256, 'current-dev pointer mutation returned a stale verification input');
    assert.deepEqual(after.map((record) => record.path), [
      'release/dev/current-dev.json',
      'release/dev/latest-dev.json',
      'release/prod/latest-prod.json',
    ], 'artifact pointer closure is incomplete');
  });

  await check('same-mtime-source-mutation', () => {
    const before = canonical().inputDigest;
    const after = mutateAndRestore(sourceFile, 'export const value = "omega";\n', () => canonical().inputDigest);
    assert.notEqual(after, before, 'same-mtime source byte mutation returned a cache hit');
  });

  for (const [name, file, bytes] of [
    ['package-lock-tamper', packageLock, '{"lockfileVersion":3,"packages":{"x":{}}}\n'],
    ['installed-lock-tamper', installedLock, '{"lockfileVersion":3,"packages":{"node_modules/x":{"version":"2"}}}\n'],
    ['guard-manifest-tamper', guardManifest, '{"guards":["check:b"]}\n'],
    ['guard-floor-tamper', guardFloor, '{"minimum":999}\n'],
    ['guard-runner-tamper', guardRunner, 'console.log("ALL 1 guards pass")\n'],
  ]) {
    await check(name, () => {
      const before = canonical().inputDigest;
      const after = mutateAndRestore(file, bytes, () => canonical().inputDigest);
      assert.notEqual(after, before, `${name} did not invalidate canonical inputs`);
    });
  }

  await check('toolchain-env-command-target-tamper', () => {
    const baseline = canonical().inputDigest;
    for (const mutate of [
      (options) => { options.toolchain.executables.node = 'changed-node-bytes'; },
      (options) => { options.environment.NODE_OPTIONS = '--conditions=changed'; },
      (options) => { options.commandSchema.commands.push('node scripts/new-check.mjs'); },
      (options) => { options.target.version = '6.4.9'; },
    ]) {
      const options = baseOptions();
      mutate(options);
      assert.notEqual(receipt.canonicalPublishInputs(options).inputDigest, baseline, 'canonical input mutant survived');
    }
  });

  await check('apex-guard-environment-invalidation', () => {
    const hadPrior = Object.hasOwn(process.env, 'APEX_GUARD_FIXTURE_MUTATION');
    const prior = process.env.APEX_GUARD_FIXTURE_MUTATION;
    try {
      process.env.APEX_GUARD_FIXTURE_MUTATION = 'fixture-one';
      const before = shipScore.canonicalShipScoreInputs({ artifactPointerRoot: tempRoot }).inputDigest;
      process.env.APEX_GUARD_FIXTURE_MUTATION = 'fixture-two';
      const after = shipScore.canonicalShipScoreInputs({ artifactPointerRoot: tempRoot }).inputDigest;
      assert.notEqual(after, before, 'APEX_GUARD_FIXTURE_MUTATION returned an unsafe verification cache hit');
    } finally {
      if (hadPrior) process.env.APEX_GUARD_FIXTURE_MUTATION = prior;
      else delete process.env.APEX_GUARD_FIXTURE_MUTATION;
    }
  });

  await check('guard-concurrency-invalidation', () => {
    const hadPrior = Object.hasOwn(process.env, 'GUARD_CONCURRENCY');
    const prior = process.env.GUARD_CONCURRENCY;
    try {
      process.env.GUARD_CONCURRENCY = '2';
      const before = shipScore.canonicalShipScoreInputs({ artifactPointerRoot: tempRoot }).inputDigest;
      process.env.GUARD_CONCURRENCY = '3';
      const after = shipScore.canonicalShipScoreInputs({ artifactPointerRoot: tempRoot }).inputDigest;
      assert.notEqual(after, before, 'GUARD_CONCURRENCY mutation returned an unsafe verification cache hit');
    } finally {
      if (hadPrior) process.env.GUARD_CONCURRENCY = prior;
      else delete process.env.GUARD_CONCURRENCY;
    }
  });

  await check('windows-case-insensitive-apex-environment', () => {
    const key = 'apex_lowercase_probe';
    const hadPrior = Object.hasOwn(process.env, key);
    const prior = process.env[key];
    try {
      process.env[key] = 'lowercase-one';
      const before = shipScore.canonicalShipScoreInputs({ artifactPointerRoot: tempRoot }).inputDigest;
      process.env[key] = 'lowercase-two';
      const after = shipScore.canonicalShipScoreInputs({ artifactPointerRoot: tempRoot }).inputDigest;
      assert.notEqual(after, before, 'lowercase Windows APEX environment mutation returned a stale verification receipt');
    } finally {
      if (hadPrior) process.env[key] = prior;
      else delete process.env[key];
    }
    assert.equal(typeof shipScore.shipScoreEnvironment, 'function', 'ship score environment canonicalizer is not exported');
    const collision = shipScore.shipScoreEnvironment({
      apex_collision_probe: 'first',
      APEX_COLLISION_PROBE: 'last',
    }, { caseInsensitive: true });
    assert.equal(collision.APEX_COLLISION_PROBE, 'last', 'case-insensitive environment collisions are not deterministic last-write-wins');
    assert.equal(Object.keys(collision).filter((name) => name === 'APEX_COLLISION_PROBE').length, 1,
      'case-insensitive environment collision emitted duplicate canonical names');
  });

  await check('executed-toolchain-byte-closure', () => {
    assert.equal(typeof receipt.digestRequiredFiles, 'function', 'required toolchain digester is not exported');
    assert.throws(
      () => receipt.digestRequiredFiles({ missingFixture: path.join(tempRoot, 'missing-toolchain-entry.js') }),
      /required toolchain file.*missing/i,
      'missing toolchain executable did not fail closed',
    );
    const digest = (filePath) => crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    const verification = shipScore.canonicalShipScoreInputs({ artifactPointerRoot: tempRoot }).toolchain.executables;
    const build = publisherPackage.canonicalBuildInputs().toolchain.executables;
    const expected = {
      typescriptLauncher: path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
      typescriptEntry: path.join(root, 'node_modules', 'typescript', 'lib', 'tsc.js'),
      typescriptCompiler: path.join(root, 'node_modules', 'typescript', 'lib', '_tsc.js'),
      viteLauncher: path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
      viteCli: path.join(root, 'node_modules', 'vite', 'dist', 'node', 'cli.js'),
      viteEntry: path.join(root, 'node_modules', 'vite', 'dist', 'node', 'index.js'),
      rollupEntry: path.join(root, 'node_modules', 'rollup', 'dist', 'rollup.js'),
      rollupNativeLoader: path.join(root, 'node_modules', 'rollup', 'dist', 'native.js'),
      rollupNativeBinding: path.join(root, 'node_modules', '@rollup', 'rollup-win32-x64-msvc', 'rollup.win32-x64-msvc.node'),
      packagerEntry: path.join(root, 'node_modules', '@electron', 'packager', 'dist', 'index.js'),
      packagerImplementation: path.join(root, 'node_modules', '@electron', 'packager', 'dist', 'packager.js'),
    };
    for (const name of ['typescriptLauncher', 'typescriptEntry', 'typescriptCompiler']) {
      assert.equal(verification[name], digest(expected[name]), `verification toolchain omits executed ${name} bytes`);
    }
    for (const name of [
      'viteLauncher', 'viteCli', 'viteEntry', 'rollupEntry', 'rollupNativeLoader',
      'rollupNativeBinding', 'packagerEntry', 'packagerImplementation',
    ]) {
      assert.equal(build[name], digest(expected[name]), `build toolchain omits executed ${name} bytes`);
    }
  });

  await check('release-guard-failure-tail-and-fail-fast', async () => {
    assert.equal(typeof shipScore.guardFailureEvidence, 'function', 'ship score has no bounded guard failure evidence formatter');
    assert.equal(typeof shipScore.guardRunnerInvocation, 'function', 'ship score has no release guard invocation contract');
    const exactAssertion = '- output-lease: concurrent dist mutation did not fail closed';
    const guardIdentity = 'FAIL check:publisher-fast-path (3/688)';
    const rawGuardOutput = [
      'check-publisher-fast-path: FAIL (1)',
      exactAssertion,
      ...Array.from({ length: 50 }, (_, index) => `cleanup line ${index}`),
    ].join('\n');
    const sharedEvidence = fs.existsSync(guardEvidenceModulePath)
      ? await import(`${pathToFileURL(guardEvidenceModulePath).href}?guard=${Date.now()}`)
      : null;
    const runnerFailureBlock = sharedEvidence
      ? [
          guardIdentity,
          sharedEvidence.guardFailureEvidence(rawGuardOutput, {
            identity: guardIdentity,
            includeIdentity: false,
            maxBytes: 4096,
            maxLines: 20,
          }),
        ].filter(Boolean).join('\n')
      : [guardIdentity, rawGuardOutput.split('\n').slice(-20).join('\n')].join('\n');
    assert.ok(Buffer.byteLength(runnerFailureBlock, 'utf8') <= 4096, 'runner guard evidence exceeded its byte cap');
    assert.ok(runnerFailureBlock.split('\n').length <= 20, 'runner guard evidence exceeded its line cap');
    const noisyOutput = [
      ...Array.from({ length: 80 }, (_, index) => `PASS check:fixture-${index} (${index + 1}/688)`),
      runnerFailureBlock,
      '1 guard(s) failed of 688',
    ].join('\n');
    const evidence = shipScore.guardFailureEvidence(noisyOutput, { maxBytes: 2048, maxLines: 20 });
    assert.match(evidence, /FAIL check:publisher-fast-path \(3\/688\)/, 'guard evidence lost the failing guard identity');
    assert.match(evidence, /concurrent dist mutation did not fail closed/, 'guard evidence lost the exact assertion');
    assert.ok(Buffer.byteLength(evidence, 'utf8') <= 2048, 'guard evidence exceeded its byte cap');
    assert.equal(typeof sharedEvidence?.guardFailureEvidence, 'function', 'runner and ship score do not share the bounded evidence formatter');
    const releaseInvocation = shipScore.guardRunnerInvocation({ releaseVerification: true, environment: { FIXTURE: '1' } });
    const manualInvocation = shipScore.guardRunnerInvocation({ releaseVerification: false, environment: { FIXTURE: '1' } });
    assert.equal(releaseInvocation.environment.APEX_RELEASE_VERIFICATION, '1', 'release ship score does not request guard fail-fast');
    assert.equal(manualInvocation.environment.APEX_RELEASE_VERIFICATION, undefined, 'manual guard run was changed to fail-fast');
    const guardRunner = read('scripts/_run-all-guards.mjs');
    assert.match(guardRunner, /import\('\.\/lib\/guard-failure-evidence\.mjs'\)/, 'guard runner does not load the shared evidence formatter');
    assert.match(guardRunner, /guardFailureEvidence\(r\.out, \{[\s\S]*?includeIdentity: false,/, 'guard runner does not execute the shared formatter over raw guard output');
    assert.match(guardRunner, /APEX_RELEASE_VERIFICATION/, 'guard runner does not consume the release-only fail-fast contract');
    assert.match(guardRunner, /if \(releaseVerification\) break;/, 'release guard runner does not stop after the first failure');
  });

  await check('atomic-receipt-and-output-tamper', () => {
    const inputs = canonical();
    const written = receipt.writeStageReceipt({ cacheDir, stage: 'verification', inputs, outputPath: outputDir });
    assert.ok(fs.existsSync(written.path), 'receipt was not atomically published');
    assert.equal(fs.readdirSync(cacheDir).some((name) => name.includes('.tmp-')), false, 'temporary receipt survived rename');
    assert.equal(receipt.validateStageReceipt({ cacheDir, stage: 'verification', inputs, outputPath: outputDir }).hit, true);
    const output = path.join(outputDir, 'bundle.js');
    const stat = fs.statSync(output);
    fs.writeFileSync(output, 'bundle-tampered\n');
    fs.utimesSync(output, stat.atime, stat.mtime);
    const invalid = receipt.validateStageReceipt({ cacheDir, stage: 'verification', inputs, outputPath: outputDir });
    assert.equal(invalid.hit, false, 'same-mtime output tamper returned a cache hit');
    assert.match(invalid.reason, /output.*digest|digest.*output/i);
    fs.writeFileSync(output, 'bundle-alpha\n');
  });

  await check('receipt-self-tamper', () => {
    const inputs = canonical();
    const written = receipt.writeStageReceipt({ cacheDir, stage: 'verification', inputs, outputPath: outputDir });
    const parsed = JSON.parse(fs.readFileSync(written.path, 'utf8'));
    parsed.outputDigest = '0'.repeat(64);
    fs.writeFileSync(written.path, JSON.stringify(parsed));
    const invalid = receipt.validateStageReceipt({ cacheDir, stage: 'verification', inputs, outputPath: outputDir });
    assert.equal(invalid.hit, false, 'tampered receipt returned a cache hit');
    assert.match(invalid.reason, /receipt.*digest|output.*digest/i);
  });

  await check('single-execution-hit-and-progress', async () => {
    let executions = 0;
    const progress = [];
    const deriveInputs = () => receipt.canonicalPublishInputs({ ...baseOptions(), stage: 'build', commandSchema: { stage: 'build', commands: ['vite build'] } });
    const execute = () => {
      executions += 1;
      fs.writeFileSync(path.join(outputDir, 'bundle.js'), `build-${executions}\n`);
    };
    const first = await receipt.runReceiptStage({ cacheDir, stage: 'build', deriveInputs, outputPath: outputDir, execute, onProgress: (event) => progress.push(event) });
    const second = await receipt.runReceiptStage({ cacheDir, stage: 'build', deriveInputs, outputPath: outputDir, execute, onProgress: (event) => progress.push(event) });
    assert.equal(first.cacheHit, false);
    assert.equal(second.cacheHit, true);
    assert.equal(executions, 1, 'exact stage executed more than once');
    timings.missMs = Math.max(0, Math.round(first.elapsedMs * 1000) / 1000);
    timings.hitMs = Math.max(0, Math.round(second.elapsedMs * 1000) / 1000);
    assert.ok(progress.some((event) => event.state === 'miss' && event.cacheHit === false));
    assert.ok(progress.some((event) => event.state === 'hit' && event.cacheHit === true));
    for (const event of progress) {
      for (const field of ['stage', 'state', 'elapsedMs', 'attempt', 'cacheHit', 'receiptId', 'receiptDigest', 'detail']) {
        assert.ok(Object.hasOwn(event, field), `progress omits ${field}`);
      }
    }
  });

  await check('source-lease-race', async () => {
    const raceFile = path.join(tempRoot, 'src', 'race.ts');
    fs.writeFileSync(raceFile, 'before\n');
    const deriveInputs = () => receipt.canonicalPublishInputs({ ...baseOptions(), stage: 'race', sourcePaths: ['src/entry.ts', 'src/race.ts'] });
    let error = null;
    try {
      await receipt.runReceiptStage({
        cacheDir,
        stage: 'race',
        deriveInputs,
        outputPath: outputDir,
        execute: () => fs.writeFileSync(raceFile, 'after\n'),
      });
    } catch (caught) {
      error = caught;
    }
    assert.equal(error?.code, 'SOURCE_LEASE_CHANGED', 'source lease mutation did not fail closed');
    const after = deriveInputs();
    assert.equal(receipt.validateStageReceipt({ cacheDir, stage: 'race', inputs: after, outputPath: outputDir }).hit, false, 'race committed a reusable receipt');
  });

  await check('crash-cut-no-receipt', async () => {
    const deriveInputs = () => receipt.canonicalPublishInputs({ ...baseOptions(), stage: 'crash' });
    await assert.rejects(
      receipt.runReceiptStage({
        cacheDir,
        stage: 'crash',
        deriveInputs,
        outputPath: outputDir,
        execute: () => { throw new Error('fixture crash cut'); },
      }),
      /fixture crash cut/,
    );
    assert.equal(receipt.validateStageReceipt({ cacheDir, stage: 'crash', inputs: deriveInputs(), outputPath: outputDir }).hit, false);
  });

  await check('immutable-artifact-smoke-binding', async () => {
    const artifactDir = path.join(tempRoot, 'artifact');
    fs.mkdirSync(artifactDir, { recursive: true });
    const artifactFile = path.join(artifactDir, 'Apex.exe');
    fs.writeFileSync(artifactFile, 'artifact-a\n');
    let smokeRuns = 0;
    const deriveInputs = () => receipt.canonicalPublishInputs({
      ...baseOptions(),
      stage: 'smoke',
      sourcePaths: ['artifact/Apex.exe'],
      target: { artifactDigest: receipt.digestOutputTree(artifactDir), smoke: 'packaged-boot' },
    });
    const smokeOutput = path.join(tempRoot, 'smoke-output');
    const execute = () => {
      smokeRuns += 1;
      fs.mkdirSync(smokeOutput, { recursive: true });
      fs.writeFileSync(path.join(smokeOutput, 'passed.json'), JSON.stringify({ artifactDigest: receipt.digestOutputTree(artifactDir) }));
    };
    await receipt.runReceiptStage({ cacheDir, stage: 'smoke', deriveInputs, outputPath: smokeOutput, execute });
    await receipt.runReceiptStage({ cacheDir, stage: 'smoke', deriveInputs, outputPath: smokeOutput, execute });
    assert.equal(smokeRuns, 1, 'unchanged exact artifact smoke ran twice');
    const stat = fs.statSync(artifactFile);
    fs.writeFileSync(artifactFile, 'artifact-b\n');
    fs.utimesSync(artifactFile, stat.atime, stat.mtime);
    await receipt.runReceiptStage({ cacheDir, stage: 'smoke', deriveInputs, outputPath: smokeOutput, execute });
    assert.equal(smokeRuns, 2, 'artifact byte mutation reused old smoke receipt');
  });

  await check('bounded-lru', () => {
    for (let index = 0; index < 5; index += 1) {
      const options = baseOptions();
      options.stage = `lru-${index}`;
      options.target.version = `6.4.${index}`;
      receipt.writeStageReceipt({ cacheDir, stage: options.stage, inputs: receipt.canonicalPublishInputs(options), outputPath: outputDir, nowMs: index + 1 });
    }
    const result = receipt.prunePublishReceiptCache({ cacheDir, maxEntries: 2, maxBytes: 1024 * 1024 });
    assert.ok(result.entries <= 2, `LRU entry cap exceeded: ${result.entries}`);
    const byteResult = receipt.prunePublishReceiptCache({ cacheDir, maxEntries: 2, maxBytes: 1 });
    assert.equal(byteResult.bytes, 0, `LRU byte cap exceeded: ${byteResult.bytes}`);
  });

  await check('crash-residue-cache-cap', () => {
    fs.mkdirSync(cacheDir, { recursive: true });
    const residue = path.join(cacheDir, '.build-fixture.json.tmp-crash');
    const unrelated = path.join(cacheDir, 'operator-note.tmp');
    fs.writeFileSync(residue, 'x'.repeat(128));
    fs.writeFileSync(unrelated, 'preserve unrelated cache sibling\n');
    const result = receipt.prunePublishReceiptCache({ cacheDir, maxEntries: 50, maxBytes: 1024 * 1024 });
    assert.equal(fs.existsSync(residue), false, 'atomic JSON crash residue survived cache pruning');
    assert.equal(fs.existsSync(unrelated), true, 'cache pruning removed an unrelated non-receipt file');
    assert.ok(result.removed >= 1, 'crash residue was not counted as a pruned cache entry');
  });

  await check('executable-publish-package-and-output-lease', async () => {
    const pkg = JSON.parse(read('package.json'));
    assert.match(String(pkg.scripts?.['internal:publish-package'] || ''), /scripts\/publish-package\.mjs/,
      'internal package command does not use runPublishPackage');
    assert.equal(typeof publisherPackage.runPublishPackage, 'function', 'runPublishPackage is not executable');
    const fixtureReleaseRoot = path.join(tempRoot, 'release');
    const fixtureBuildOutputs = [
      path.join(tempRoot, 'dist'),
      path.join(tempRoot, 'dist-electron'),
      path.join(tempRoot, 'build', 'icon.ico'),
    ];
    let viteRuns = 0;
    let iconRuns = 0;
    let packageRuns = 0;
    const deriveBuildInputs = () => receipt.canonicalPublishInputs({
      ...baseOptions(),
      stage: 'build',
      commandSchema: { stage: 'build', commands: ['npx vite build', 'node scripts/build-icon.mjs'] },
      target: { channel: 'prod', version: '6.4.8', sourceCommit: 'a'.repeat(40) },
    });
    const runFixtureTransaction = async (suffix, mutateDuringPackage = false) => {
      const fixtureTransactionId = `prod-fixture-transaction-${suffix}`;
      const fixtureStagingOut = path.join(fixtureReleaseRoot, 'staged', 'transactions', fixtureTransactionId);
      const fixtureManifest = path.join(fixtureStagingOut, 'transaction-manifest.json');
      return publisherPackage.runPublishPackage({
        rootDir: tempRoot,
        releaseRoot: fixtureReleaseRoot,
        cacheDir: path.join(fixtureReleaseRoot, '.publish-cache', 'receipts'),
        transactionId: fixtureTransactionId,
        stagingOut: fixtureStagingOut,
        transactionManifest: fixtureManifest,
        buildOutputs: fixtureBuildOutputs,
        deriveInputs: deriveBuildInputs,
        environment: {
          CAB_PACKAGE_APP_VERSION: '6.4.8',
          CAB_PACKAGE_SOURCE_COMMIT: 'a'.repeat(40),
          APEX_VERIFICATION_RECEIPT: 'f'.repeat(64),
        },
        onProgress: () => {},
        exec: (command) => {
          if (command === 'npx vite build') {
            viteRuns += 1;
            fs.mkdirSync(fixtureBuildOutputs[0], { recursive: true });
            fs.mkdirSync(fixtureBuildOutputs[1], { recursive: true });
            fs.writeFileSync(path.join(fixtureBuildOutputs[0], 'bundle.js'), 'renderer fixture\n');
            fs.writeFileSync(path.join(fixtureBuildOutputs[1], 'main.js'), 'main fixture\n');
            return;
          }
          if (command === 'node scripts/build-icon.mjs') {
            iconRuns += 1;
            fs.mkdirSync(path.dirname(fixtureBuildOutputs[2]), { recursive: true });
            fs.writeFileSync(fixtureBuildOutputs[2], 'icon fixture\n');
            return;
          }
          if (command === 'node scripts/package.mjs --channel=prod') {
            packageRuns += 1;
            const artifactPath = path.join(fixtureStagingOut, 'Apex-win32-x64');
            fs.mkdirSync(artifactPath, { recursive: true });
            fs.writeFileSync(path.join(artifactPath, 'Apex.exe'), `artifact ${suffix}\n`);
            fs.writeFileSync(fixtureManifest, JSON.stringify({
              version: '6.4.8', sourceCommit: 'a'.repeat(40), artifactPath,
            }) + '\n');
            if (mutateDuringPackage) fs.writeFileSync(path.join(fixtureBuildOutputs[0], 'bundle.js'), 'concurrent mutation\n');
            return;
          }
          throw new Error(`unexpected fixture command: ${command}`);
        },
      });
    };
    const first = await runFixtureTransaction('0001');
    const second = await runFixtureTransaction('0002');
    assert.equal(first.buildReceipt.cacheHit, false, 'first exact build was not a cache miss');
    assert.equal(second.buildReceipt.cacheHit, true, 'second exact build was not a cache hit');
    assert.equal(viteRuns, 1, 'Vite executed more than once for exact build inputs');
    assert.equal(iconRuns, 1, 'icon builder executed more than once for exact build inputs');
    assert.equal(packageRuns, 2, 'mandatory package did not execute exactly once per transaction');
    await assert.rejects(
      runFixtureTransaction('0003', true),
      (error) => error?.code === 'BUILD_OUTPUT_LEASE_CHANGED',
      'concurrent dist mutation during package consumption did not fail closed',
    );
    assert.equal(fs.existsSync(path.join(
      fixtureReleaseRoot, 'staged', 'transactions', 'prod-fixture-transaction-0003', 'build-receipt.json',
    )), false, 'output lease failure committed a package handoff');
  });

  try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
}

if (failures.length > 0) {
  console.error(`check-publisher-fast-path: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`check-publisher-fast-path: PASS (${cases.length} behavioral cases)`);
console.log(`check-publisher-fast-path: TIMING missMs=${timings.missMs} hitMs=${timings.hitMs}`);
