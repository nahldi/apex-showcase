#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createPackage } from '@electron/asar';
import { buildSync } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-update-apply-asar-'));

function writeTree(target, marker, asarPath) {
  fs.mkdirSync(path.join(target, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(target, 'Apex.exe'), `exe-${marker}`);
  fs.copyFileSync(asarPath, path.join(target, 'resources', 'app.asar'));
  fs.writeFileSync(path.join(target, 'resources', 'channel.json'), JSON.stringify({
    channel: 'prod', buildId: marker, sourceCommit: marker,
  }));
}

try {
  const asarInput = path.join(scratch, 'asar-input');
  const asarPath = path.join(scratch, 'fixture.asar');
  fs.mkdirSync(path.join(asarInput, 'nested'), { recursive: true });
  fs.writeFileSync(path.join(asarInput, 'package.json'), JSON.stringify({ name: 'asar-fixture', version: '1.0.0' }));
  fs.writeFileSync(path.join(asarInput, 'nested', 'payload.txt'), 'physical archive payload');
  await createPackage(asarInput, asarPath);

  const updatesDir = path.join(scratch, 'updates');
  const sourceDir = path.join(updatesDir, 'staged-prod-asar-probe', 'package');
  const installDir = path.join(scratch, 'install');
  const backupDir = path.join(updatesDir, 'rollback');
  writeTree(sourceDir, 'next', asarPath);
  writeTree(installDir, 'current', asarPath);
  writeTree(backupDir, 'current', asarPath);

  const receiptPath = path.join(scratch, 'receipt.json');
  const harnessPath = path.join(scratch, 'harness.cjs');
  const bundlePath = path.join(scratch, 'external-update-bootstrap.cjs');
  buildSync({
    entryPoints: [path.join(root, 'scripts', 'lib', 'external-update-bootstrap.mjs')],
    outfile: bundlePath,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    external: ['electron', 'original-fs'],
    logLevel: 'silent',
  });
  fs.writeFileSync(harnessPath, `
const { Readable } = require('node:stream');
const { app } = require('electron');
const rawFs = require('original-fs');
const receiptPath = process.env.PROBE_RECEIPT;
const sourceDir = process.env.PROBE_SOURCE;
const installDir = process.env.PROBE_INSTALL;
const backupDir = process.env.PROBE_BACKUP;
const updatesDir = process.env.PROBE_UPDATES;
function settle(promise) {
  return promise.then(
    (value) => ({ kind: 'completed', value }),
    (error) => ({ kind: 'threw', error: String(error && error.message || error) }),
  );
}
app.whenReady().then(async () => {
  const lib = require(process.env.PROBE_LIB);
  const patched = await settle(lib.buildBootstrapTreeManifestResponsive(installDir, 'Apex.exe'));
  const progress = [];
  const raw = await settle(lib.buildBootstrapTreeManifestResponsive(installDir, 'Apex.exe', {
    filesystem: rawFs,
    signal: AbortSignal.timeout(5_000),
    phase: 'install',
    onProgress(value) { progress.push(value); },
  }));
  const transaction = await settle(lib.writeExternalUpdateTransactionResponsive({
    updatesDir, sourceDir, installDir, backupDir,
    executableName: 'Apex.exe', channel: 'prod', mode: 'update', clearStagedState: true,
  }, {
    filesystem: rawFs,
    signal: AbortSignal.timeout(5_000),
    onProgress(value) { progress.push(value); },
  }));
  const stalledFs = Object.create(rawFs);
  Object.defineProperty(stalledFs, 'promises', { value: rawFs.promises });
  Object.defineProperty(stalledFs, 'createReadStream', { value() { return new Readable({ read() {} }); } });
  const abortStarted = Date.now();
  const aborted = await settle(lib.buildBootstrapTreeManifestResponsive(installDir, 'Apex.exe', {
    filesystem: stalledFs,
    signal: AbortSignal.timeout(50),
    phase: 'abort-probe',
  }));
  const preListenerFs = Object.create(rawFs);
  Object.defineProperty(preListenerFs, 'promises', {
    value: {
      async stat(target) {
        await new Promise((resolve) => setTimeout(resolve, 80));
        return rawFs.promises.stat(target);
      },
    },
  });
  Object.defineProperty(preListenerFs, 'createReadStream', { value() { return new Readable({ read() {} }); } });
  const preListenerStarted = Date.now();
  const preListenerAbort = await Promise.race([
    settle(lib.buildBootstrapTreeManifestResponsive(installDir, 'Apex.exe', {
      filesystem: preListenerFs,
      signal: AbortSignal.timeout(20),
      phase: 'pre-listener-abort-probe',
    })),
    new Promise((resolve) => setTimeout(() => resolve({ kind: 'hung' }), 500)),
  ]);
  rawFs.writeFileSync(receiptPath, JSON.stringify({
    patched: patched.kind === 'threw' ? patched : {
      kind: patched.kind, fileCount: patched.value.fileCount,
      paths: patched.value.files.map((entry) => entry.path),
    },
    raw: raw.kind === 'threw' ? raw : {
      kind: raw.kind, fileCount: raw.value.fileCount,
      paths: raw.value.files.map((entry) => entry.path),
    },
    transaction: transaction.kind === 'threw' ? transaction : {
      kind: transaction.kind,
      sourceFiles: transaction.value.sourceManifest.fileCount,
      installFiles: transaction.value.installManifest.fileCount,
      transactionId: transaction.value.transactionId,
    },
    progress, aborted, abortElapsedMs: Date.now() - abortStarted,
    preListenerAbort, preListenerElapsedMs: Date.now() - preListenerStarted,
    transactionExists: rawFs.existsSync(require('node:path').join(updatesDir, 'bootstrap-transaction.json')),
  }));
  app.exit(0);
}).catch((error) => {
  rawFs.writeFileSync(receiptPath, JSON.stringify({ fatal: String(error && error.stack || error) }));
  app.exit(9);
});
`);

  const electronExe = path.join(root, 'node_modules', 'electron', 'dist', 'electron.exe');
  const child = spawnSync(electronExe, [harnessPath], {
    cwd: root, encoding: 'utf8', timeout: 30_000,
    env: {
      ...process.env,
      PROBE_RECEIPT: receiptPath, PROBE_SOURCE: sourceDir, PROBE_INSTALL: installDir,
      PROBE_BACKUP: backupDir, PROBE_UPDATES: updatesDir,
      PROBE_LIB: bundlePath,
    },
  });
  assert.equal(child.error, undefined, `Electron ASAR harness failed to start: ${child.error?.message || ''}`);
  const receiptText = fs.existsSync(receiptPath) ? fs.readFileSync(receiptPath, 'utf8') : '';
  assert.equal(child.status, 0, `Electron ASAR harness failed: ${receiptText || child.stderr || child.stdout || 'no receipt'}`);
  const receipt = JSON.parse(receiptText);
  assert.equal(receipt.fatal, undefined, receipt.fatal);
  assert.deepEqual(receipt.patched, {
    kind: 'threw', error: 'bootstrap manifest is missing required file: resources/app.asar',
  }, 'fixture no longer reproduces Electron ASAR interception through patched fs');
  assert.equal(receipt.raw.kind, 'completed', `raw filesystem manifest failed: ${JSON.stringify(receipt.raw)}`);
  assert.equal(receipt.raw.fileCount, 3, 'raw filesystem manifest did not preserve the physical three-file tree');
  assert.deepEqual(receipt.raw.paths, ['Apex.exe', 'resources/app.asar', 'resources/channel.json']);
  assert.equal(receipt.transaction.kind, 'completed', `raw filesystem transaction failed: ${JSON.stringify(receipt.transaction)}`);
  assert.equal(receipt.transaction.sourceFiles, 3);
  assert.equal(receipt.transaction.installFiles, 3);
  assert.equal(receipt.transactionExists, true, 'transaction was not durably armed after raw manifests');
  assert.equal(receipt.aborted.kind, 'threw', 'stalled manifest ignored its deadline signal');
  assert.ok(receipt.abortElapsedMs < 1_000, `stalled manifest exceeded bounded abort: ${receipt.abortElapsedMs}ms`);
  assert.equal(receipt.preListenerAbort.kind, 'threw',
    'manifest missed a deadline that fired while the pre-stream stat was pending');
  assert.ok(receipt.preListenerElapsedMs < 500,
    `pre-listener abort exceeded bounded rejection: ${receipt.preListenerElapsedMs}ms`);
  assert.ok(receipt.progress.some((entry) => entry.phase === 'install' && entry.filesDone === 3),
    'raw manifest did not report completed install progress');
  assert.ok(receipt.progress.some((entry) => entry.phase === 'source-manifest'),
    'transaction did not identify source manifest progress');
  assert.ok(receipt.progress.some((entry) => entry.phase === 'backup-manifest'),
    'transaction did not identify rollback manifest progress');
  console.log('check-update-apply-transaction-asar: PASS (Electron failure reproduced; raw physical manifest, deadline, progress, and transaction verified)');
} finally {
  fs.rmSync(scratch, { recursive: true, force: true });
}
