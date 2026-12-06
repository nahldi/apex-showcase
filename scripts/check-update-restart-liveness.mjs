#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const clientPath = path.join(root, 'electron', 'updateStagingClient.ts');
const workerPath = path.join(root, 'electron', 'updateStagingWorker.ts');
const mainPath = path.join(root, 'electron', 'main.ts');
const aboutPath = path.join(root, 'src', 'components', 'AboutModal.tsx');
const titleBarPath = path.join(root, 'src', 'components', 'TitleBar.tsx');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-update-restart-liveness-'));
const bundledClient = path.join(tempRoot, 'update-staging-client.mjs');
const bundledWorker = path.join(tempRoot, 'update-staging-worker.mjs');
let client = null;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function fakeWorker(factoryIndex, counters) {
  const listeners = { message: [], exit: [] };
  let exited = false;
  const emit = (event, value) => {
    for (const callback of listeners[event]) callback(value);
  };
  return {
    postMessage(message) {
      if (message?.t !== 'start') return;
      setTimeout(() => emit('message', { t: 'ack', id: message.id }), 1);
      if (factoryIndex === 1) {
        setTimeout(() => emit('message', {
          t: 'progress',
          id: message.id,
          progress: { phase: 'complete', bytesDone: 12, bytesTotal: 12, filesDone: 2, filesTotal: 2 },
        }), 3);
        return;
      }
      const events = [
        [5, { phase: 'scan', bytesDone: 0, bytesTotal: 12, filesDone: 0, filesTotal: 2 }],
        [20, { phase: 'hash', bytesDone: 4, bytesTotal: 12, filesDone: 0, filesTotal: 2 }],
        [35, { phase: 'hash', bytesDone: 8, bytesTotal: 12, filesDone: 1, filesTotal: 2 }],
        [50, { phase: 'complete', bytesDone: 12, bytesTotal: 12, filesDone: 2, filesTotal: 2 }],
      ];
      for (const [afterMs, progress] of events) {
        setTimeout(() => emit('message', { t: 'progress', id: message.id, progress }), afterMs);
      }
      setTimeout(() => emit('message', {
        t: 'result',
        id: message.id,
        result: { sha256: 'a'.repeat(64), bytesTotal: 12, filesTotal: 2 },
      }), 52);
    },
    on(event, callback) { listeners[event].push(callback); },
    once(event, callback) { listeners[event].push(callback); },
    kill() {
      counters.kills += 1;
      if (!exited) {
        exited = true;
        setTimeout(() => emit('exit', 0), 1);
      }
      return true;
    },
  };
}

function noExitWorker(counters) {
  const listeners = { message: [], exit: [] };
  const emit = (event, value) => {
    for (const callback of listeners[event]) callback(value);
  };
  return {
    postMessage(message) {
      if (message?.t !== 'start') return;
      counters.starts += 1;
      setTimeout(() => emit('message', { t: 'ack', id: message.id }), 1);
      setTimeout(() => emit('message', {
        t: 'progress',
        id: message.id,
        progress: { phase: 'complete', bytesDone: 12, bytesTotal: 12, filesDone: 2, filesTotal: 2 },
      }), 3);
    },
    on(event, callback) { listeners[event].push(callback); },
    once(event, callback) { listeners[event].push(callback); },
    kill() {
      counters.kills += 1;
      return false;
    },
  };
}

try {
  await build({
    entryPoints: [clientPath],
    outfile: bundledClient,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['node:*'],
    logLevel: 'silent',
  });
  await build({
    entryPoints: [workerPath],
    outfile: bundledWorker,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['node:*'],
    logLevel: 'silent',
  });
  client = await import(`${pathToFileURL(bundledClient).href}?run=${Date.now()}`);
  const counters = { forks: 0, kills: 0 };
  client.configureUpdateStagingWorker(
    () => fakeWorker(++counters.forks, counters),
    'fixture-update-worker.mjs',
    { exitTimeoutMs: 100, requestTimeoutMs: 25, acknowledgementTimeoutMs: 15, progressIntervalMs: 50 },
  );

  const firstCleanupRoot = path.join(tempRoot, 'first-attempt');
  const firstSource = path.join(firstCleanupRoot, 'package');
  fs.mkdirSync(firstSource, { recursive: true });
  fs.writeFileSync(path.join(firstSource, 'payload.bin'), 'fixture');
  const first = client.hashDirectoryOffMain({ source: firstSource, cleanupRoot: firstCleanupRoot });
  const firstOutcome = await Promise.race([
    first.then(
      () => ({ kind: 'resolved' }),
      (error) => ({ kind: 'rejected', error }),
    ),
    delay(400).then(() => ({ kind: 'oracle-deadline' })),
  ]);
  assert.equal(firstOutcome.kind, 'rejected', 'silent terminal worker left Restarting pending past the oracle deadline');
  assert.equal(firstOutcome.error?.code, 'UPDATE_STAGING_RESPONSE_TIMEOUT', 'silent worker did not preserve the response-timeout cause');
  assert.match(String(firstOutcome.error?.message || ''), /response|timeout|stalled/i, 'timeout error is not actionable');
  assert.equal(counters.kills, 1, 'timed out request did not retire the silent worker');
  assert.equal(fs.existsSync(firstCleanupRoot), false, 'timed out request left its owned cleanup root');
  assert.deepEqual(
    client.getUpdateStagingWorkerState(),
    { running: false, pending: 0, replacementBlocked: false },
    'timed out worker did not fully leave the client state',
  );

  const secondSource = path.join(tempRoot, 'retry-source');
  fs.mkdirSync(secondSource, { recursive: true });
  fs.writeFileSync(path.join(secondSource, 'payload.bin'), 'retry');
  const retry = await client.hashDirectoryOffMain({ source: secondSource });
  assert.equal(retry.sha256, 'a'.repeat(64), 'retry changed the verified result');
  assert.equal(counters.forks, 2, 'retry reused the silent worker instead of a clean generation');
  assert.equal(client.getUpdateStagingWorkerState().pending, 0, 'successful retry left pending bookkeeping');
  await delay(40);
  assert.equal(counters.kills, 1, 'stale watchdog killed a completed retry');

  const blockedClient = await import(`${pathToFileURL(bundledClient).href}?blocked=${Date.now()}`);
  const blockedCounters = { forks: 0, starts: 0, kills: 0 };
  blockedClient.configureUpdateStagingWorker(
    () => {
      blockedCounters.forks += 1;
      return blockedCounters.forks === 1
        ? noExitWorker(blockedCounters)
        : fakeWorker(2, blockedCounters);
    },
    'fixture-no-exit-worker.mjs',
    { exitTimeoutMs: 25, requestTimeoutMs: 100, acknowledgementTimeoutMs: 15, progressIntervalMs: 50 },
  );
  const blockedSource = path.join(tempRoot, 'blocked-source');
  fs.mkdirSync(blockedSource, { recursive: true });
  fs.writeFileSync(path.join(blockedSource, 'payload.bin'), 'blocked');
  const blockedOutcome = await blockedClient.hashDirectoryOffMain({ source: blockedSource }).then(
    () => ({ kind: 'resolved' }),
    (error) => ({ kind: 'rejected', error }),
  );
  assert.equal(blockedOutcome.kind, 'rejected', 'no-exit worker did not reject after its retirement deadline');
  assert.equal(blockedOutcome.error?.code, 'UPDATE_STAGING_RESPONSE_TIMEOUT', 'no-exit worker lost the response-timeout cause');
  assert.deepEqual(
    blockedClient.getUpdateStagingWorkerState(),
    { running: false, pending: 0, replacementBlocked: false },
    'unreaped worker generation was not detached after its bounded deadline',
  );
  const blockedRetry = await blockedClient.hashDirectoryOffMain({ source: blockedSource });
  assert.equal(blockedRetry.sha256, 'a'.repeat(64), 'retry after a no-exit generation did not use a clean worker');
  assert.equal(blockedCounters.forks, 2, 'retry did not fork a fresh worker generation');
  assert.equal(blockedCounters.starts, 1, 'old generation received a second start request');

  const utilitySource = path.join(tempRoot, 'utility-source');
  fs.mkdirSync(utilitySource, { recursive: true });
  fs.writeFileSync(path.join(utilitySource, 'a.txt'), 'actual utility process');
  fs.writeFileSync(path.join(utilitySource, 'b.txt'), 'second file');
  const utilityHarness = path.join(tempRoot, 'utility-harness.cjs');
  fs.writeFileSync(utilityHarness, `
const { app, utilityProcess } = require('electron');
const { pathToFileURL } = require('node:url');
app.whenReady().then(async () => {
  try {
    const client = await import(pathToFileURL(process.env.APEX_CLIENT_MODULE).href);
    client.configureUpdateStagingWorker(
      (modulePath) => utilityProcess.fork(modulePath),
      process.env.APEX_WORKER_MODULE,
      { acknowledgementTimeoutMs: 1000, requestTimeoutMs: 2000, exitTimeoutMs: 1000 },
    );
    const first = await client.hashDirectoryOffMain({ source: process.env.APEX_HASH_SOURCE });
    const second = await client.hashDirectoryOffMain({ source: process.env.APEX_HASH_SOURCE });
    await client.disposeUpdateStagingWorker('actual-utility-oracle');
    process.stdout.write(JSON.stringify({ ok: true, same: first.sha256 === second.sha256, pending: client.getUpdateStagingWorkerState().pending }));
    app.quit();
  } catch (error) {
    process.stderr.write(String(error?.stack || error));
    app.exit(19);
  }
});
`);
  const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const utilityResult = spawnSync(electronExe, [utilityHarness], {
    cwd: root,
    encoding: 'utf8',
    timeout: 10_000,
    env: {
      ...process.env,
      APEX_CLIENT_MODULE: bundledClient,
      APEX_WORKER_MODULE: bundledWorker,
      APEX_HASH_SOURCE: utilitySource,
    },
  });
  assert.equal(utilityResult.status, 0, utilityResult.stderr || utilityResult.stdout || 'actual utility worker failed');
  const utilityReceipt = JSON.parse(String(utilityResult.stdout || '{}'));
  assert.deepEqual(utilityReceipt, { ok: true, same: true, pending: 0 }, 'actual utility worker did not settle two sequential requests');

  const clientSource = fs.readFileSync(clientPath, 'utf8');
  const workerSource = fs.readFileSync(workerPath, 'utf8');
  const mainSource = fs.readFileSync(mainPath, 'utf8');
  const aboutSource = fs.readFileSync(aboutPath, 'utf8');
  const titleBarSource = fs.readFileSync(titleBarPath, 'utf8');
  assert.match(clientSource, /requestTimeoutMs/, 'client has no configurable request liveness bound');
  assert.match(clientSource, /UPDATE_STAGING_RESPONSE_TIMEOUT/, 'client has no exact stalled-response error');
  assert.match(workerSource, /t:\s*['"]ack['"]/, 'worker does not acknowledge accepted requests');
  assert.match(mainSource, /prepareLiveRollbackSlot[\s\S]*if\s*\(!prepared\.ok\)[\s\S]*error/, 'main does not return rollback preparation failure');
  assert.match(aboutSource, /applyUpdate\(\)[\s\S]*!r\.ok[\s\S]*setCheck[\s\S]*finally[\s\S]*setRestarting\(false\)/, 'About does not show apply failure and clear Restarting');
  assert.match(titleBarSource, /oneClickRestart[\s\S]*applyUpdate\(\)[\s\S]*setUpdateErr[\s\S]*setUpdating\(['"]idle['"]\)/, 'top-bar restart does not return to a visible retry state');

  await client.disposeUpdateStagingWorker('restart-liveness-oracle');
  client = null;
  assert.equal(counters.kills, 2, 'oracle cleanup did not retire the retry worker');
  console.log('check-update-restart-liveness: PASS (silent response bounded, clean retry, progress-safe watchdog, real utility round trip, visible failure)');
} catch (error) {
  console.error(`check-update-restart-liveness: FAIL: ${error?.message || error}`);
  process.exitCode = 1;
} finally {
  if (client) {
    try { await client.disposeUpdateStagingWorker('restart-liveness-oracle-finally'); } catch {}
  }
  try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
}
