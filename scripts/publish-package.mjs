#!/usr/bin/env node

import crypto from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  canonicalPublishInputs,
  digestOutputTree,
  digestRequiredFiles,
  runReceiptStage,
} from './lib/publish-receipt.mjs';
import { digestPublishIndexPaths, digestPublishStagePaths, selectPublishStagePaths, viteEnvironmentPaths } from './lib/publish-inputs.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function hashBytes(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function trackedSourcePaths(rootDir) {
  return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: rootDir, encoding: 'utf8', windowsHide: true })
    .split('\0')
    .filter(Boolean)
    .filter((relativePath) => fs.existsSync(path.join(rootDir, relativePath)));
}

export function collectBuildSourcePaths(rootDirValue, options = {}) {
  const rootDir = path.resolve(rootDirValue || root);
  const mode = String(options.mode || 'production');
  const trackedPaths = Array.isArray(options.trackedPaths) ? options.trackedPaths : trackedSourcePaths(rootDir);
  return selectPublishStagePaths({
    stage: 'build',
    mode,
    trackedPaths: [...trackedPaths, ...viteEnvironmentPaths({ root: rootDir, mode })],
  });
}

function outputEnvironment(environment) {
  const entries = Object.entries(environment)
    .filter(([name]) => name === 'NODE_ENV' || name === 'NODE_OPTIONS' || name === 'NODE_PATH' || name.startsWith('VITE_'))
    .sort(([left], [right]) => left.localeCompare(right));
  return Object.fromEntries(entries.map(([name, value]) => [name, String(value || '')]));
}

function rollupBindingPath(requireFromRoot) {
  const bindings = {
    'win32-arm64': 'win32-arm64-msvc',
    'win32-ia32': 'win32-ia32-msvc',
    'win32-x64': 'win32-x64-msvc',
  };
  const binding = bindings[`${process.platform}-${process.arch}`];
  if (!binding) throw new Error(`required Rollup native binding is unsupported for ${process.platform}-${process.arch}`);
  return requireFromRoot.resolve(`@rollup/rollup-${binding}`);
}

function buildToolchain(rootDir) {
  const requireFromRoot = createRequire(path.join(rootDir, 'package.json'));
  const viteEntry = requireFromRoot.resolve('vite');
  const viteRoot = path.resolve(path.dirname(viteEntry), '..', '..');
  const rollupEntry = requireFromRoot.resolve('rollup');
  const rollupDist = path.dirname(rollupEntry);
  const packagerEntry = requireFromRoot.resolve('@electron/packager');
  const packagerDist = path.dirname(packagerEntry);
  const executablePaths = {
    node: process.execPath,
    viteLauncher: path.join(viteRoot, 'bin', 'vite.js'),
    viteCli: path.join(viteRoot, 'dist', 'node', 'cli.js'),
    viteEntry,
    rollupEntry,
    rollupNativeLoader: path.join(rollupDist, 'native.js'),
    rollupNativeBinding: rollupBindingPath(requireFromRoot),
    packagerEntry,
    packagerImplementation: path.join(packagerDist, 'packager.js'),
    iconBuilder: path.join(rootDir, 'scripts', 'build-icon.mjs'),
    packageScript: path.join(rootDir, 'scripts', 'package.mjs'),
  };
  return {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    executables: digestRequiredFiles(executablePaths),
  };
}

function atomicWrite(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
  try {
    fs.writeFileSync(tempPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, filePath);
  } finally {
    try { fs.rmSync(tempPath, { force: true }); } catch {}
  }
}

function publishProgress(event) {
  console.log(`PUBLISH_PROGRESS ${JSON.stringify(event)}`);
}

function resolveRunConfig(options) {
  const rootDir = path.resolve(options.rootDir || root);
  const environment = options.environment || process.env;
  const releaseRoot = path.resolve(options.releaseRoot || environment.CAB_PACKAGE_RELEASE_ROOT || path.join(rootDir, 'release'));
  const transactionId = String(options.transactionId || environment.APEX_PUBLISH_TRANSACTION || '').trim();
  const stagingOut = path.resolve(options.stagingOut || environment.CAB_PACKAGE_OUT || '');
  const transactionManifest = path.resolve(options.transactionManifest || environment.CAB_PACKAGE_RELEASE_MANIFEST || '');
  return {
    rootDir,
    environment,
    releaseRoot,
    cacheDir: path.resolve(options.cacheDir || path.join(releaseRoot, '.publish-cache', 'receipts')),
    transactionId,
    stagingOut,
    transactionManifest,
    buildReceiptPath: path.join(stagingOut, 'build-receipt.json'),
  };
}

function validateAuthority(config) {
  const { releaseRoot, transactionId, stagingOut, transactionManifest } = config;
  const transactionRoot = path.join(releaseRoot, 'staged', 'transactions');
  const expectedOut = path.join(transactionRoot, transactionId);
  if (
    !/^[a-z0-9][a-z0-9._-]{15,160}$/i.test(transactionId)
    || stagingOut !== path.resolve(expectedOut)
    || transactionManifest !== path.join(stagingOut, 'transaction-manifest.json')
  ) {
    throw new Error('Refusing build-once packaging outside the exact production transaction boundary.');
  }
}

export function canonicalBuildInputs(options = {}) {
  const rootDir = path.resolve(options.rootDir || root);
  const environment = options.environment || process.env;
  const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const sourcePaths = collectBuildSourcePaths(rootDir, { mode: 'production' });
  const sourceTree = digestPublishStagePaths({ root: rootDir, paths: sourcePaths });
  const reviewedIndexTree = digestPublishIndexPaths({ root: rootDir, paths: sourcePaths });
  return canonicalPublishInputs({
    root: rootDir,
    stage: 'build',
    sourcePaths,
    sourceTree,
    reviewedIndexTree,
    runtimeDirtyDigest: hashBytes(`${sourceTree}:${reviewedIndexTree}`),
    packageLockPath: 'package-lock.json',
    installedLockPath: 'node_modules/.package-lock.json',
    guardRegistryPaths: [
      'package.json',
      'scripts/guard-manifest.json',
      'scripts/guard-floor.json',
      'scripts/_run-all-guards.mjs',
    ],
    commandSchema: {
      schemaVersion: 1,
      build: ['npx vite build', 'node scripts/build-icon.mjs'],
      package: ['node scripts/package.mjs --channel=prod'],
      packageScript: packageJson.scripts?.['internal:publish-package'] || '',
    },
    toolchain: buildToolchain(rootDir),
    environment: outputEnvironment(environment),
    target: {
      channel: 'prod',
      version: String(environment.CAB_PACKAGE_APP_VERSION || packageJson.version || ''),
      sourceCommit: String(environment.CAB_PACKAGE_SOURCE_COMMIT || ''),
      releaseNotes: String(environment.CAB_PACKAGE_RELEASE_NOTES || ''),
      platform: String(environment.CAB_PACKAGE_PLATFORM || 'win32'),
      arch: String(environment.CAB_PACKAGE_ARCH || 'x64'),
    },
  });
}

export async function runPublishPackage(options = {}) {
  const config = resolveRunConfig(options);
  validateAuthority(config);
  const buildOutputs = options.buildOutputs || [
    path.join(config.rootDir, 'dist'),
    path.join(config.rootDir, 'dist-electron'),
    path.join(config.rootDir, 'build', 'icon.ico'),
  ];
  const exec = options.exec || ((command) => execSync(command, {
    cwd: config.rootDir,
    env: config.environment,
    stdio: 'inherit',
  }));
  const onProgress = options.onProgress || publishProgress;
  const deriveInputs = options.deriveInputs || (() => canonicalBuildInputs({
    rootDir: config.rootDir,
    environment: config.environment,
  }));
  const stageResult = await runReceiptStage({
    cacheDir: config.cacheDir,
    stage: 'build',
    deriveInputs,
    outputPath: buildOutputs,
    onProgress,
    execute: () => {
      exec('npx vite build');
      exec('node scripts/build-icon.mjs');
      return { commands: 2 };
    },
  });

  const packageStartedAt = performance.now();
  onProgress({
    stage: 'package', state: 'running', elapsedMs: 0, attempt: 1, cacheHit: false,
    receiptId: stageResult.receiptId, receiptDigest: stageResult.receiptDigest,
    detail: 'mandatory once per version and transaction',
  });
  const outputLeaseBeforeDigest = digestOutputTree(buildOutputs);
  if (outputLeaseBeforeDigest !== stageResult.receipt.outputDigest) {
    const error = new Error('build-output package lease changed immediately before package consumption');
    error.code = 'BUILD_OUTPUT_LEASE_CHANGED';
    throw error;
  }
  exec('node scripts/package.mjs --channel=prod');
  const outputLeaseAfterDigest = digestOutputTree(buildOutputs);
  if (outputLeaseAfterDigest !== outputLeaseBeforeDigest || outputLeaseAfterDigest !== stageResult.receipt.outputDigest) {
    const error = new Error('build-output package lease changed during package consumption');
    error.code = 'BUILD_OUTPUT_LEASE_CHANGED';
    throw error;
  }
  const manifest = JSON.parse(fs.readFileSync(config.transactionManifest, 'utf8'));
  const artifactPath = path.resolve(String(manifest.artifactPath || ''));
  const handoff = {
    schemaVersion: 1,
    transactionId: config.transactionId,
    version: String(config.environment.CAB_PACKAGE_APP_VERSION || ''),
    sourceCommit: String(config.environment.CAB_PACKAGE_SOURCE_COMMIT || ''),
    verificationReceipt: String(config.environment.APEX_VERIFICATION_RECEIPT || ''),
    buildReceipt: {
      receiptId: stageResult.receiptId,
      receiptDigest: stageResult.receiptDigest,
      inputDigest: stageResult.receipt.inputDigest,
      outputDigest: stageResult.receipt.outputDigest,
      cacheHit: stageResult.cacheHit,
    },
    packageReceipt: {
      executionCount: 1,
      artifactDigest: digestOutputTree(artifactPath),
      manifestDigest: digestRequiredFiles({ transactionManifest: config.transactionManifest }).transactionManifest,
      elapsedMs: Math.max(0, Math.round(performance.now() - packageStartedAt)),
      outputLeaseBeforeDigest,
      outputLeaseAfterDigest,
    },
  };
  handoff.receiptDigest = hashBytes(JSON.stringify(handoff));
  atomicWrite(config.buildReceiptPath, handoff);
  onProgress({
    stage: 'package', state: 'complete', elapsedMs: handoff.packageReceipt.elapsedMs, attempt: 1, cacheHit: false,
    receiptId: stageResult.receiptId, receiptDigest: handoff.receiptDigest,
    detail: `artifact ${handoff.packageReceipt.artifactDigest.slice(0, 12)}`,
  });
  return handoff;
}

const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) await runPublishPackage();
