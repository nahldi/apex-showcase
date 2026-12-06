#!/usr/bin/env node

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPackage } from '@electron/asar';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerSourcePath = path.join(root, 'electron', 'updateStagingWorker.ts');
const clientSourcePath = path.join(root, 'electron', 'updateStagingClient.ts');
const mainPath = path.join(root, 'electron', 'main.ts');
const preloadPath = path.join(root, 'electron', 'preload.ts');
const typesPath = path.join(root, 'src', 'types.ts');
const aboutPath = path.join(root, 'src', 'components', 'AboutModal.tsx');
const vitePath = path.join(root, 'vite.config.ts');
const failures = [];

async function check(name, fn) {
  try {
    await fn();
    console.log(`  ok: ${name}`);
  } catch (error) {
    failures.push(`${name}: ${error?.message || error}`);
  }
}

async function bundleModule(entry, outfile, options = {}) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: options.format || 'esm',
    target: 'node22',
    external: ['electron', 'node:*'],
    logLevel: 'silent',
  });
}

function canonicalDirectoryDigest(rootDir) {
  const hash = crypto.createHash('sha256');
  let bytesTotal = 0;
  let filesTotal = 0;
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = path.relative(rootDir, full).replace(/\\/g, '/');
        const data = fs.readFileSync(full);
        hash.update(rel);
        hash.update('\0');
        hash.update(data);
        hash.update('\0');
        bytesTotal += data.length;
        filesTotal += 1;
      }
    }
  };
  walk(rootDir);
  return { sha256: hash.digest('hex'), bytesTotal, filesTotal };
}

function assertMonotonicProgress(events, expected) {
  assert.ok(events.length >= 2, 'worker emitted fewer than two progress events');
  let bytes = -1;
  let files = -1;
  for (const event of events) {
    assert.ok(['scan', 'copy', 'hash', 'complete'].includes(event.phase), `unknown progress phase ${event.phase}`);
    assert.ok(Number.isSafeInteger(event.bytesDone) && event.bytesDone >= bytes, 'bytesDone regressed');
    assert.ok(Number.isSafeInteger(event.filesDone) && event.filesDone >= files, 'filesDone regressed');
    assert.ok(Number.isSafeInteger(event.bytesTotal) && event.bytesTotal >= event.bytesDone, 'bytesTotal is below bytesDone');
    assert.ok(Number.isSafeInteger(event.filesTotal) && event.filesTotal >= event.filesDone, 'filesTotal is below filesDone');
    bytes = event.bytesDone;
    files = event.filesDone;
  }
  const final = events.at(-1);
  assert.equal(final.phase, 'complete', 'final progress phase is not complete');
  assert.equal(final.bytesDone, expected.bytesTotal, 'final progress byte count is not exact');
  assert.equal(final.bytesTotal, expected.bytesTotal, 'final byte total is not exact');
  assert.equal(final.filesDone, expected.filesTotal, 'final progress file count is not exact');
  assert.equal(final.filesTotal, expected.filesTotal, 'final file total is not exact');
}

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-update-staging-oracle-'));
const bundledWorker = path.join(tempRoot, 'update-staging-worker.mjs');
let worker = null;

await check('worker module bundles and exports transfer operations', async () => {
  assert.ok(fs.existsSync(workerSourcePath), 'missing electron/updateStagingWorker.ts');
  await bundleModule(workerSourcePath, bundledWorker);
  worker = await import(`${pathToFileURL(bundledWorker).href}?oracle=${Date.now()}`);
  assert.equal(typeof worker.transferAndHashDirectory, 'function', 'missing transferAndHashDirectory export');
  assert.equal(typeof worker.copyAndHashFile, 'function', 'missing copyAndHashFile export');
  assert.equal(typeof worker.hashDirectory, 'function', 'missing hashDirectory export');
});

async function runElectronAsarCopy(workerPath, suffix) {
  const source = path.join(tempRoot, `electron-asar-source-${suffix}`);
  const destination = path.join(tempRoot, `electron-asar-target-${suffix}`);
  const asarInput = path.join(tempRoot, `electron-asar-input-${suffix}`);
  fs.mkdirSync(path.join(source, 'resources'), { recursive: true });
  fs.mkdirSync(asarInput, { recursive: true });
  fs.writeFileSync(path.join(asarInput, 'package.json'), '{"name":"fixture","version":"1.0.0"}\n');
  await createPackage(asarInput, path.join(source, 'resources', 'app.asar'));
  const harness = path.join(tempRoot, `electron-asar-harness-${suffix}.cjs`);
  fs.writeFileSync(harness, `
const { app } = require('electron');
const { pathToFileURL } = require('node:url');
app.whenReady().then(async () => {
  try {
    const worker = await import(pathToFileURL(process.env.APEX_WORKER_MODULE).href);
    const result = await worker.transferAndHashDirectory({
      source: process.env.APEX_COPY_SOURCE,
      destination: process.env.APEX_COPY_DESTINATION,
    });
    process.stdout.write(JSON.stringify({ ok: true, filesTotal: result.filesTotal }));
    app.quit();
  } catch (error) {
    process.stderr.write(String(error?.message || error));
    app.exit(17);
  }
});
`);
  const electronExe = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  const result = spawnSync(electronExe, [harness], {
    cwd: root,
    encoding: 'utf8',
    timeout: 15_000,
    env: {
      ...process.env,
      APEX_WORKER_MODULE: workerPath,
      APEX_COPY_SOURCE: source,
      APEX_COPY_DESTINATION: destination,
    },
  });
  return { result, destination };
}

await check('Electron copies app.asar as raw bytes and mutation reopens the field failure', async () => {
  const workerSource = fs.readFileSync(workerSourcePath, 'utf8');
  assert.match(workerSource, /process\.noAsar\s*=\s*true/, 'staging worker does not disable Electron ASAR interception');
  const actual = await runElectronAsarCopy(bundledWorker, 'actual');
  assert.equal(actual.result.status, 0, actual.result.stderr || actual.result.stdout || 'Electron staging fixture failed');
  assert.equal(fs.existsSync(path.join(actual.destination, 'resources', 'app.asar')), true, 'Electron staging did not copy app.asar');

  const mutantSource = path.join(tempRoot, 'update-staging-worker-asar-mutant.ts');
  const mutantWorker = path.join(tempRoot, 'update-staging-worker-asar-mutant.mjs');
  fs.writeFileSync(mutantSource, workerSource.replace(/process\.noAsar\s*=\s*true\s*;?/, ''));
  await bundleModule(mutantSource, mutantWorker);
  const mutant = await runElectronAsarCopy(mutantWorker, 'mutant');
  assert.notEqual(mutant.result.status, 0, 'removing raw ASAR mode did not reopen the Electron staging failure');
  assert.match(`${mutant.result.stderr}\n${mutant.result.stdout}`, /Invalid package[\s\S]*app\.asar/, 'mutant did not reproduce the exact invalid-package failure');
});

await check('no-copy directory hash is exact, cancellable, and leaves source intact', async () => {
  const source = path.join(tempRoot, 'hash-only-source');
  fs.mkdirSync(path.join(source, 'empty'), { recursive: true });
  fs.writeFileSync(path.join(source, 'a.bin'), crypto.randomBytes(384 * 1024 + 9));
  fs.writeFileSync(path.join(source, 'z.txt'), 'hash-only fixture\n');
  const expected = canonicalDirectoryDigest(source);
  const events = [];
  const result = await worker.hashDirectory({
    source,
    progressIntervalMs: 10,
    onProgress: (event) => events.push(event),
  });
  assert.deepEqual(result, expected, 'no-copy directory digest differs from canonical digest');
  assert.deepEqual(canonicalDirectoryDigest(source), expected, 'no-copy hash changed source bytes');
  assert.equal(fs.existsSync(path.join(source, 'empty')), true, 'no-copy hash removed an empty source directory');
  assertMonotonicProgress(events, expected);

  const controller = new AbortController();
  await assert.rejects(
    worker.hashDirectory({
      source,
      signal: controller.signal,
      progressIntervalMs: 1,
      onProgress: (event) => { if (event.bytesDone > 0) controller.abort(new Error('hash oracle cancel')); },
    }),
    /abort|cancel/i,
    'cancelled no-copy hash resolved successfully',
  );
  assert.deepEqual(canonicalDirectoryDigest(source), expected, 'cancelled no-copy hash changed source bytes');
});

await check('directory copy and digest are exact with monotonic bounded progress', async () => {
  const source = path.join(tempRoot, 'directory-source');
  const destination = path.join(tempRoot, 'directory-target');
  fs.mkdirSync(path.join(source, 'deep'), { recursive: true });
  fs.writeFileSync(path.join(source, 'a.bin'), Buffer.alloc(192 * 1024, 0x11));
  fs.writeFileSync(path.join(source, 'deep', 'b.bin'), Buffer.alloc(64 * 1024, 0x22));
  fs.writeFileSync(path.join(source, 'deep', 'empty.txt'), '');
  const expected = canonicalDirectoryDigest(source);
  const events = [];
  const result = await worker.transferAndHashDirectory({
    source,
    destination,
    progressIntervalMs: 10,
    onProgress: (event) => events.push(event),
  });
  assert.equal(result.sha256, expected.sha256, 'worker directory digest differs from canonical digest');
  assert.equal(result.bytesTotal, expected.bytesTotal, 'worker byte total is inaccurate');
  assert.equal(result.filesTotal, expected.filesTotal, 'worker file total is inaccurate');
  assert.deepEqual(canonicalDirectoryDigest(destination), expected, 'destination bytes differ from source bytes');
  assertMonotonicProgress(events, expected);
  assert.ok(events.length <= Math.ceil(expected.bytesTotal / 16_384) + expected.filesTotal + 10, 'progress event count is unbounded');
});

await check('100k-file progress is coalesced behind one bounded interval', async () => {
  assert.equal(typeof worker.createProgressCoalescer, 'function', 'missing createProgressCoalescer export');
  let nowMs = 0;
  const emitted = [];
  const coalescer = worker.createProgressCoalescer({
    intervalMs: 100,
    now: () => nowMs,
    emit: (event) => emitted.push(event),
  });
  for (let i = 1; i <= 100_000; i += 1) {
    nowMs = i;
    coalescer.update({ phase: 'copy', bytesDone: i, bytesTotal: 100_000, filesDone: i, filesTotal: 100_000 });
  }
  coalescer.finish({ phase: 'complete', bytesDone: 100_000, bytesTotal: 100_000, filesDone: 100_000, filesTotal: 100_000 });
  assert.ok(emitted.length <= 1002, `100k updates produced ${emitted.length} renderer events`);
  assertMonotonicProgress(emitted, { bytesTotal: 100_000, filesTotal: 100_000 });
  assert.ok(Number.isFinite(coalescer.intervalMs) && coalescer.intervalMs >= 50 && coalescer.intervalMs <= 1000, 'progress coalescer has no bounded interval');
});

await check('single-file copy and digest are exact', async () => {
  const source = path.join(tempRoot, 'file-source.zip');
  const destination = path.join(tempRoot, 'file-target.zip');
  const data = crypto.randomBytes(256 * 1024 + 17);
  fs.writeFileSync(source, data);
  const events = [];
  const result = await worker.copyAndHashFile({
    source,
    destination,
    progressIntervalMs: 10,
    onProgress: (event) => events.push(event),
  });
  const digest = crypto.createHash('sha256').update(data).digest('hex');
  assert.equal(result.sha256, digest, 'worker file digest is inaccurate');
  assert.deepEqual(fs.readFileSync(destination), data, 'worker file copy changed bytes');
  assertMonotonicProgress(events, { bytesTotal: data.length, filesTotal: 1 });
});

await check('cancellation removes incomplete destination', async () => {
  const source = path.join(tempRoot, 'cancel-source');
  const destination = path.join(tempRoot, 'cancel-target');
  fs.mkdirSync(source, { recursive: true });
  fs.writeFileSync(path.join(source, 'large.bin'), Buffer.alloc(8 * 1024 * 1024, 0x44));
  const controller = new AbortController();
  let aborted = false;
  await assert.rejects(
    worker.transferAndHashDirectory({
      source,
      destination,
      signal: controller.signal,
      progressIntervalMs: 1,
      onProgress: (event) => {
        if (!aborted && event.bytesDone > 0) {
          aborted = true;
          controller.abort(new Error('oracle cancel'));
        }
      },
    }),
    /abort|cancel/i,
    'cancelled transfer resolved successfully',
  );
  assert.equal(fs.existsSync(destination), false, 'cancelled transfer left incomplete destination');
});

function clientSourceErrors(source) {
  const errors = [];
  if (!/configureUpdateStagingWorker/.test(source)) errors.push('missing worker configuration API');
  if (!/stageDirectoryOffMain/.test(source) || !/stageFileOffMain/.test(source) || !/hashDirectoryOffMain/.test(source)) errors.push('missing off-main stage APIs');
  if (!/disposeUpdateStagingWorker/.test(source)) errors.push('missing worker disposal API');
  if (!/getUpdateStagingWorkerState/.test(source)) errors.push('missing worker state API');
  if (!/cleanupRoot/.test(source)) errors.push('client lacks crash and cancellation cleanup ownership');
  if (!/exit/.test(source) || !/replacement|respawn|restart/i.test(source)) errors.push('client does not gate replacement on worker exit');
  return errors;
}

await check('client owns crash cleanup, pending rejection, disposal, and replacement order', async () => {
  assert.ok(fs.existsSync(clientSourcePath), 'missing electron/updateStagingClient.ts');
  const source = fs.readFileSync(clientSourcePath, 'utf8');
  assert.deepEqual(clientSourceErrors(source), [], clientSourceErrors(source).join('; '));
  const bundledClient = path.join(tempRoot, 'update-staging-client.mjs');
  await bundleModule(clientSourcePath, bundledClient);
  const client = await import(`${pathToFileURL(bundledClient).href}?oracle=${Date.now()}`);
  for (const symbol of ['configureUpdateStagingWorker', 'stageDirectoryOffMain', 'stageFileOffMain', 'hashDirectoryOffMain', 'disposeUpdateStagingWorker', 'getUpdateStagingWorkerState']) {
    assert.equal(typeof client[symbol], 'function', `missing ${symbol} export`);
  }

  let currentHandle = null;
  let exited = true;
  const forkEvents = [];
  const makeHandle = () => {
    assert.equal(exited, true, 'replacement worker started before old worker exit');
    exited = false;
    const listeners = { message: [], exit: [] };
    const handle = {
      postMessage(message) {
        if (message.t === 'start') setTimeout(() => {
          exited = true;
          for (const callback of listeners.exit) callback(91);
        }, 5);
      },
      on(event, callback) { listeners[event].push(callback); },
      once(event, callback) { listeners[event].push(callback); },
      kill() {
        setTimeout(() => {
          exited = true;
          for (const callback of listeners.exit) callback(0);
        }, 5);
        return true;
      },
    };
    currentHandle = handle;
    forkEvents.push('fork');
    return handle;
  };
  client.configureUpdateStagingWorker(makeHandle, 'fixture-worker.mjs', { exitTimeoutMs: 200 });
  const cleanupRoot = path.join(tempRoot, 'crash-cleanup');
  fs.mkdirSync(cleanupRoot, { recursive: true });
  fs.writeFileSync(path.join(cleanupRoot, 'partial'), 'partial');
  await assert.rejects(
    client.stageDirectoryOffMain({ source: tempRoot, destination: path.join(cleanupRoot, 'package'), cleanupRoot }),
    /worker|exit|crash/i,
    'worker crash did not reject pending transfer',
  );
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.equal(fs.existsSync(cleanupRoot), false, 'worker crash left incomplete stage root');
  let state = client.getUpdateStagingWorkerState();
  assert.equal(state.running, false, 'crashed worker still reports running');
  assert.equal(state.pending, 0, 'crashed worker left pending work');

  client.configureUpdateStagingWorker(makeHandle, 'fixture-worker.mjs', { exitTimeoutMs: 200 });
  const disposeCleanupRoot = path.join(tempRoot, 'dispose-cleanup');
  const pending = client.stageFileOffMain({ source: path.join(tempRoot, 'missing'), destination: path.join(disposeCleanupRoot, 'never'), cleanupRoot: disposeCleanupRoot });
  await client.disposeUpdateStagingWorker('app-quit');
  await assert.rejects(pending, /dispose|quit|cancel|worker/i, 'dispose did not reject pending work');
  state = client.getUpdateStagingWorkerState();
  assert.equal(state.running, false, 'disposed client still has a running worker');
  assert.equal(state.pending, 0, 'disposed client still has pending work');
  assert.ok(forkEvents.length >= 2, 'crash path never permitted a replacement worker');
  assert.ok(currentHandle, 'worker fixture never started');

  const hashClient = await import(`${pathToFileURL(bundledClient).href}?hashOracle=${Date.now()}`);
  let startMessage = null;
  const hashHandle = (() => {
    const listeners = { message: [], exit: [] };
    return {
      postMessage(message) {
        if (message.t !== 'start') return;
        startMessage = message;
        setTimeout(() => {
          for (const callback of listeners.message) callback({
            t: 'progress',
            id: message.id,
            progress: { phase: 'complete', bytesDone: 12, bytesTotal: 12, filesDone: 2, filesTotal: 2 },
          });
          for (const callback of listeners.message) callback({
            t: 'result',
            id: message.id,
            result: { sha256: 'a'.repeat(64), bytesTotal: 12, filesTotal: 2 },
          });
        }, 1);
      },
      on(event, callback) { listeners[event].push(callback); },
      once(event, callback) { listeners[event].push(callback); },
      kill() {
        setTimeout(() => { for (const callback of listeners.exit) callback(0); }, 1);
        return true;
      },
    };
  })();
  hashClient.configureUpdateStagingWorker(() => hashHandle, 'fixture-worker.mjs', { exitTimeoutMs: 200 });
  const hashProgress = [];
  const hashResult = await hashClient.hashDirectoryOffMain({ source: tempRoot, onProgress: (progress) => hashProgress.push(progress) });
  assert.equal(hashResult.sha256, 'a'.repeat(64), 'client changed no-copy hash result');
  assert.equal(hashProgress.at(-1)?.phase, 'complete', 'client dropped valid hash progress');
  assert.equal(startMessage?.kind, 'hash-directory', 'client did not dispatch hash-directory work');
  assert.equal(Object.hasOwn(startMessage || {}, 'destination'), false, 'no-copy hash dispatch included a destination');
  await hashClient.disposeUpdateStagingWorker('hash-oracle-complete');

  const protocolClient = await import(`${pathToFileURL(bundledClient).href}?protocolOracle=${Date.now()}`);
  const protocolListeners = { message: [], exit: [] };
  const protocolHandle = {
    postMessage(message) {
      if (message.t === 'start') setTimeout(() => {
        for (const callback of protocolListeners.message) callback({ t: 'result', id: message.id, result: { sha256: 'not-a-digest', bytesTotal: -1, filesTotal: 0 } });
      }, 1);
    },
    on(event, callback) { protocolListeners[event].push(callback); },
    once(event, callback) { protocolListeners[event].push(callback); },
    kill() {
      setTimeout(() => { for (const callback of protocolListeners.exit) callback(0); }, 1);
      return true;
    },
  };
  protocolClient.configureUpdateStagingWorker(() => protocolHandle, 'fixture-worker.mjs', { exitTimeoutMs: 200 });
  const protocolCleanup = path.join(tempRoot, 'protocol-cleanup');
  const protocolSource = path.join(protocolCleanup, 'package');
  fs.mkdirSync(protocolSource, { recursive: true });
  await assert.rejects(
    protocolClient.hashDirectoryOffMain({ source: protocolSource, cleanupRoot: protocolCleanup }),
    /invalid result|protocol/i,
    'malformed worker result resolved successfully',
  );
  assert.equal(fs.existsSync(protocolCleanup), false, 'protocol failure left owned stage bytes behind');
  await protocolClient.disposeUpdateStagingWorker('protocol-oracle-complete');

  const timeoutClient = await import(`${pathToFileURL(bundledClient).href}?timeoutOracle=${Date.now()}`);
  const timeoutHandle = {
    postMessage() {},
    on() {},
    once() {},
    kill() { return true; },
  };
  timeoutClient.configureUpdateStagingWorker(() => timeoutHandle, 'fixture-worker.mjs', { exitTimeoutMs: 15 });
  const timeoutCleanup = path.join(tempRoot, 'timeout-cleanup');
  fs.mkdirSync(timeoutCleanup, { recursive: true });
  fs.writeFileSync(path.join(timeoutCleanup, 'partial'), 'partial');
  const timeoutPending = timeoutClient.stageFileOffMain({
    source: path.join(tempRoot, 'file-source.zip'),
    destination: path.join(timeoutCleanup, 'partial.zip'),
    cleanupRoot: timeoutCleanup,
  });
  const pendingRejected = assert.rejects(timeoutPending, /dispose|timeout|worker/i, 'dispose timeout left pending request unresolved');
  await assert.rejects(timeoutClient.disposeUpdateStagingWorker('timeout-oracle'), /did not exit|timeout/i, 'dispose timeout reported success');
  await pendingRejected;
  assert.equal(timeoutClient.getUpdateStagingWorkerState().pending, 0, 'dispose timeout left pending bookkeeping');
  assert.equal(fs.existsSync(timeoutCleanup), false, 'dispose timeout left owned stage bytes behind');
});

function productionSourceErrors(sources) {
  const errors = [];
  if (!/configureUpdateStagingWorker/.test(sources.main) || !/stageDirectoryOffMain/.test(sources.main) || !/stageFileOffMain/.test(sources.main) || !/hashDirectoryOffMain/.test(sources.main)) errors.push('main does not wire off-main staging');
  if (!/disposeUpdateStagingWorker/.test(sources.main) || !/before-quit/.test(sources.main)) errors.push('app quit does not cancel staging worker');
  const stageStart = sources.main.indexOf('async function appUpdateStageInner');
  const stageEnd = sources.main.indexOf('function spawnApplyHelper', stageStart);
  const stage = stageStart >= 0 && stageEnd > stageStart ? sources.main.slice(stageStart, stageEnd) : '';
  if (!stage) errors.push('cannot isolate appUpdateStageInner');
  if (/fs\.(?:cpSync|copyFileSync)\s*\(/.test(stage)) errors.push('staging still copies synchronously on Electron main');
  if (/\b(?:hashDirectory|hashStagedPackageTree|hashFile)\s*\(/.test(stage)) errors.push('staging still hashes synchronously on Electron main');
  if (!/catch\s*\([^)]*\)\s*\{[\s\S]{0,500}fs\.promises\.rm\(\s*stageRoot/.test(stage)) errors.push('post-transfer staging failure does not remove the owned stage root');
  if (!/const\s+stageAbort\s*=\s*new\s+AbortController\(\)/.test(stage) || (stage.match(/signal:\s*stageAbort\.signal/g) || []).length < 3) errors.push('staging operations do not share one cancellation signal');
  if (!/extractZip\([^)]*stageAbort\.signal/.test(stage)) errors.push('ZIP extraction does not observe staging cancellation');
  if (!/readUpdateManifest\(source,\s*stageAbort\.signal\)/.test(stage) || !/fetchHttpsBuffer\([^;\n]*stageAbort\.signal/.test(stage)) errors.push('remote manifest or artifact download does not observe staging cancellation');
  if (!/cancelUpdateStagingForQuit\s*\(/.test(sources.main) || !/await\s+cancelUpdateStagingForQuit\s*\(/.test(sources.main)) errors.push('app quit does not abort, await, and clean the full staging transaction');
  if (!/updateBroadcast\s*\(\s*\{[\s\S]{0,280}(?:phase|bytesDone|filesDone)/.test(sources.main)) errors.push('main does not broadcast structured staging progress');
  if (!/onUpdaterState/.test(sources.preload)) errors.push('preload does not expose updater events');
  if (!/(?:phase|bytesDone|filesDone|bytesTotal|filesTotal)/.test(sources.types)) errors.push('renderer updater event type lacks progress fields');
  if (!/onUpdaterState/.test(sources.about) || !/(?:bytesDone|filesDone|phase)/.test(sources.about)) errors.push('About UI does not render live staging progress');
  if (!/updateStagingWorker\.ts/.test(sources.vite) || !/updateStagingWorker\.mjs/.test(sources.vite)) errors.push('Vite does not package staging worker entry');
  return errors;
}

await check('update source-control mutation teeth reject main-thread regressions', () => {
  const synthetic = {
    main: "configureUpdateStagingWorker(); before-quit; disposeUpdateStagingWorker(); await cancelUpdateStagingForQuit();\nasync function cancelUpdateStagingForQuit(){}\nasync function appUpdateStageInner(){ let stageRoot; const stageAbort = new AbortController(); try { await readUpdateManifest(source, stageAbort.signal); await fetchHttpsBuffer(url, cap, redirects, stageAbort.signal); await stageDirectoryOffMain({ signal: stageAbort.signal }); await stageFileOffMain({ signal: stageAbort.signal }); await hashDirectoryOffMain({ signal: stageAbort.signal }); await extractZip(zip, dest, stageAbort.signal); updateBroadcast({ phase, bytesDone, filesDone }); } catch (error) { await fs.promises.rm(stageRoot); } }\nfunction spawnApplyHelper(){}",
    preload: 'onUpdaterState',
    types: 'phase bytesDone filesDone bytesTotal filesTotal',
    about: 'onUpdaterState phase bytesDone filesDone',
    vite: "entry: 'electron/updateStagingWorker.ts'; entryFileNames: 'updateStagingWorker.mjs'",
  };
  assert.deepEqual(productionSourceErrors(synthetic), [], 'source-control green fixture is invalid');
  const mutants = [
    { ...synthetic, main: synthetic.main.replace('await stageDirectoryOffMain({ signal: stageAbort.signal });', 'fs.cpSync(source, destination);') },
    { ...synthetic, main: synthetic.main.replace('await stageFileOffMain({ signal: stageAbort.signal });', 'fs.copyFileSync(source, destination); hashFile(destination);') },
    { ...synthetic, main: synthetic.main.replace('await hashDirectoryOffMain({ signal: stageAbort.signal });', 'hashStagedPackageTree(root);') },
    { ...synthetic, main: synthetic.main.replace('await fs.promises.rm(stageRoot);', '') },
    { ...synthetic, main: synthetic.main.replace('await extractZip(zip, dest, stageAbort.signal);', 'await extractZip(zip, dest);') },
    { ...synthetic, main: synthetic.main.replace('await readUpdateManifest(source, stageAbort.signal);', 'await readUpdateManifest(source);') },
    { ...synthetic, main: synthetic.main.replace('await cancelUpdateStagingForQuit();', '') },
    { ...synthetic, main: synthetic.main.replace('updateBroadcast({ phase, bytesDone, filesDone });', '') },
    { ...synthetic, main: synthetic.main.replace('disposeUpdateStagingWorker();', '') },
    { ...synthetic, about: 'onUpdaterState' },
    { ...synthetic, vite: '' },
  ];
  for (const mutant of mutants) assert.ok(productionSourceErrors(mutant).length > 0, 'production source-control mutant survived');
});

await check('Electron main stays nonblocking and renderer receives structured progress', () => {
  const actual = {
    main: fs.readFileSync(mainPath, 'utf8'),
    preload: fs.readFileSync(preloadPath, 'utf8'),
    types: fs.readFileSync(typesPath, 'utf8'),
    about: fs.readFileSync(aboutPath, 'utf8'),
    vite: fs.readFileSync(vitePath, 'utf8'),
  };
  assert.deepEqual(productionSourceErrors(actual), [], productionSourceErrors(actual).join('; '));
});

try {
  if (failures.length > 0) {
    console.error(`check-update-staging-progress: FAIL (${failures.length})`);
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
  } else {
    console.log('check-update-staging-progress: PASS (9 behavior groups, crash/cancel/dispose, 12 source mutants)');
  }
} finally {
  try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
}
