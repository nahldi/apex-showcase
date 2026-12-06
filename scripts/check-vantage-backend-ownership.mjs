import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const vantageRoot = path.resolve(process.env.VANTAGE_PROJECT_ROOT || path.join(process.cwd(), '..', 'tradingterm'));
if (!fs.existsSync(vantageRoot)) {
  console.log(`check-vantage-backend-ownership: skipped: VANTAGE project not present at ${vantageRoot}`);
  process.exit(0);
}

const LAUNCHER_EXIT_MUTATION_ARG = '--mutation-launcher-exit-unregister';
const launcherExitMutation = process.argv.includes(LAUNCHER_EXIT_MUTATION_ARG);

if (!launcherExitMutation) {
  const mutationRun = childProcess.spawnSync(
    process.execPath,
    [path.resolve(process.argv[1]), LAUNCHER_EXIT_MUTATION_ARG],
    {
      cwd: process.cwd(),
      env: { ...process.env, VANTAGE_PROJECT_ROOT: vantageRoot },
      encoding: 'utf8',
      windowsHide: true,
      timeout: 30_000,
      maxBuffer: 2 * 1024 * 1024,
    },
  );
  const mutationOutput = `${mutationRun.stdout || ''}\n${mutationRun.stderr || ''}`;
  assert.notEqual(mutationRun.status, 0, 'old launcher-exit unregister behavior must fail this guard');
  assert.match(
    mutationOutput,
    /surviving backend remains registered for clean-exit or next-boot reaping/,
    'mutation must fail the exact wrapper-crash ownership assertion',
  );
  console.log('PASS: wrapper-crash ownership assertion rejects the old unregister behavior');
}

const bundle = path.join(os.tmpdir(), `apex-vantage-ownership-${process.pid}-${Date.now()}.mjs`);
await build({
  entryPoints: [path.resolve('electron/vantage.ts')],
  outfile: bundle,
  bundle: true,
  format: 'esm',
  platform: 'node',
  plugins: [
    {
      name: 'launcher-exit-ownership-mutation',
      setup(build) {
        if (!launcherExitMutation) return;
        build.onLoad({ filter: /[\\/]electron[\\/]vantage\.ts$/ }, async (args) => {
          const source = await fs.promises.readFile(args.path, 'utf8');
          const safeCondition = 'if (instance.stopped && instance.backendPid !== undefined) {';
          assert.equal(
            source.split(safeCondition).length - 1,
            1,
            'launcher-exit mutation target must occur exactly once',
          );
          return {
            contents: source.replace(
              safeCondition,
              'if (instance.backendPid !== undefined) {',
            ),
            loader: 'ts',
            resolveDir: path.dirname(args.path),
          };
        });
      },
    },
    {
      name: 'electron-app-stub',
      setup(build) {
        build.onResolve({ filter: /^electron$/ }, () => ({ path: 'electron', namespace: 'vantage-test' }));
        build.onLoad({ filter: /.*/, namespace: 'vantage-test' }, () => ({
          contents: `export const app = { getPath: () => ${JSON.stringify(process.cwd())} };`,
          loader: 'js',
        }));
      },
    },
  ],
});

const originalSpawn = childProcess.spawn;
const originalCreateServer = net.createServer;
const originalExistsSync = fs.existsSync;
const originalOpenSync = fs.openSync;
const originalFetch = globalThis.fetch;

const portQueue = [];
const portPlans = new Map();
const spawns = [];
const requests = [];
const reservations = [];
let nextPid = 30_000;
let nextApiNonceOverride = null;

class FakeReservation extends EventEmitter {
  constructor(port) {
    super();
    this.port = port;
    this.listening = false;
  }

  listen(_port, host, callback) {
    assert.equal(host, '127.0.0.1', 'port reservation stays on loopback');
    this.listening = true;
    queueMicrotask(callback);
    return this;
  }

  address() {
    return this.listening
      ? { address: '127.0.0.1', family: 'IPv4', port: this.port }
      : null;
  }

  close(callback) {
    this.listening = false;
    if (callback) queueMicrotask(() => callback());
    return this;
  }
}

class FakeChild extends EventEmitter {
  constructor(pid, exitCodeOnSpawn = null) {
    super();
    this.pid = pid;
    this.exitCode = exitCodeOnSpawn;
    this.killed = false;
    this.killCalls = 0;
    if (exitCodeOnSpawn !== null) queueMicrotask(() => this.emit('exit', exitCodeOnSpawn, null));
  }

  kill() {
    this.killCalls += 1;
    if (this.exitCode !== null) return false;
    this.killed = true;
    queueMicrotask(() => {
      if (this.exitCode !== null) return;
      this.exitCode = 0;
      this.emit('exit', 0, null);
    });
    return true;
  }

  crash(code = 1) {
    if (this.exitCode !== null) return;
    this.exitCode = code;
    this.emit('exit', code, null);
  }
}

function planPorts(entries) {
  for (const entry of entries) {
    portQueue.push(entry.port);
    portPlans.set(entry.port, entry);
  }
}

function spawnRecordForPort(port) {
  return [...spawns].reverse().find((record) => record.port === port);
}

function expectedIdentity(record, overrides = {}) {
  return {
    status: 'ok',
    mode: 'paper',
    instance_nonce: record.options.env.VANTAGE_INSTANCE_NONCE,
    pid: record.child.pid,
    parent_pid: process.pid,
    expected_parent_pid: process.pid,
                                                                                
                                                                                
    parent_chain: [process.pid],
    auth_required: true,
    ...overrides,
  };
}

                                                                           
                                                                             
                                                                                
                                                                                
                                                                             
const LAUNCHER_BACKEND_PID_OFFSET = 100_000;

function launcherIdentity(record, overrides = {}) {
  return expectedIdentity(record, {
    pid: record.child.pid + LAUNCHER_BACKEND_PID_OFFSET,
    parent_pid: record.child.pid,
    parent_chain: [record.child.pid, process.pid],
    ...overrides,
  });
}

function jsonResponse(body, status = 200, nonce = null) {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  if (nonce) headers['X-Vantage-Instance-Nonce'] = nonce;
  return new Response(JSON.stringify(body), {
    status,
    headers,
  });
}

function ownedJsonResponse(record, body, status = 200) {
  return jsonResponse(body, status, record.options.env.VANTAGE_INSTANCE_NONCE);
}

async function waitFor(predicate, message) {
  const deadline = Date.now() + 2_000;
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error(`timed out: ${message}`);
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

function pass(message) {
  console.log(`PASS: ${message}`);
}

let vantage;
let mainIntegrationError = null;
try {
  try {
    const mainSource = fs.readFileSync(path.resolve('electron/main.ts'), 'utf8');
    const ipcStart = mainSource.indexOf("ipcMain.handle('vantage:fetch'");
    const ipcEnd = mainSource.indexOf("ipcMain.handle('", ipcStart + 20);
    if (!(ipcStart >= 0 && ipcEnd > ipcStart)) {
      throw new Error('main must expose the VANTAGE IPC proxy');
    }
    const ipcSource = mainSource.slice(ipcStart, ipcEnd);
    if (!/\bvantageBackendFetch\b[\s\S]*?from '\.\/vantage\.js'/.test(mainSource)) {
      throw new Error('main must import vantageBackendFetch from ./vantage.js');
    }
    if (!/\bsetVantageRoot\b[\s\S]*?from '\.\/vantage\.js'/.test(mainSource)) {
      throw new Error('main must import setVantageRoot from ./vantage.js');
    }
    if (!/setVantageRoot\(VANTAGE_DEFAULT_WORKSPACE_DIR\)/.test(mainSource)) {
      throw new Error('main must configure the sibling VANTAGE root before backend use');
    }
    if (!/await vantageBackendFetch\(p,/.test(ipcSource)) {
      throw new Error('main vantage:fetch must call vantageBackendFetch');
    }
    if (/127\.0\.0\.1:8000|(?<![.\w])fetch\s*\(/.test(ipcSource)) {
      throw new Error('main vantage:fetch must not use a fixed port or direct fetch');
    }
    if (!/setVantageChildHooks\([\s\S]{0,240}?treeKill\(child\)/.test(mainSource)) {
      throw new Error('main must inject treeKill into setVantageChildHooks');
    }
    pass('main IPC uses only the authenticated dynamic proxy and injected tree kill');
  } catch (error) {
    mainIntegrationError = error;
    console.error(`DEFERRED MAIN INTEGRATION: ${error instanceof Error ? error.message : String(error)}`);
  }

  const rendererClient = fs.readFileSync(
    path.resolve('src/components/vantage/client.ts'),
    'utf8',
  );
  assert.doesNotMatch(rendererClient, /127\.0\.0\.1:8000|DIRECT_BASE/);
  assert.doesNotMatch(rendererClient, /(?<![.\w])fetch\s*\(/);
  assert.match(rendererClient, /if\s*\(!b\?\.fetch\)/);
  pass('renderer fails closed without IPC and contains no direct fixed-port fetch');

  net.createServer = () => {
    const port = portQueue.shift();
    if (!port) throw new Error('test did not provide another loopback port');
    const reservation = new FakeReservation(port);
    reservations.push(reservation);
    return reservation;
  };
  fs.existsSync = (file) => String(file).endsWith('python.exe') || originalExistsSync(file);
  fs.openSync = (file, ...args) => {
    if (String(file).endsWith('backend.log')) throw new Error('test log disabled');
    return originalOpenSync(file, ...args);
  };
  childProcess.spawn = (_file, args, options) => {
    const port = Number(args.at(-1));
    const plan = portPlans.get(port) || { port, kind: 'healthy' };
    const child = new FakeChild(nextPid++, plan.exitCodeOnSpawn ?? null);
    spawns.push({ port, args: [...args], options, child, plan });
    return child;
  };
  syncBuiltinESMExports();

  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    const port = Number(parsed.port);
    const record = spawnRecordForPort(port);
    const headers = new Headers(init.headers);
    requests.push({ url: parsed.href, port, path: parsed.pathname, headers, init, record });
    if (!record) throw new Error(`no spawned child owns test port ${port}`);
    const plan = record.plan;

    if (parsed.pathname !== '/api/health') {
      const nonce = nextApiNonceOverride ?? record.options.env.VANTAGE_INSTANCE_NONCE;
      nextApiNonceOverride = null;
      return jsonResponse({ ok: true, port, authorized: headers.get('authorization') }, 200, nonce);
    }
    if (plan.gate) await plan.gate.promise;
    if (plan.kind === 'unavailable') throw new Error('connection refused');
    if (plan.kind === 'rogue200') return jsonResponse({ status: 'ok' });
    if (plan.kind === 'wrongToken') return jsonResponse({ detail: 'Unauthorized' }, 401);

    const expectedBearer = `Bearer ${record.options.env.VANTAGE_BACKEND_AUTH_TOKEN}`;
    if (headers.get('authorization') !== expectedBearer) {
      return jsonResponse({ detail: 'Unauthorized' }, 401);
    }
    if (plan.kind === 'wrongNonce') {
      return ownedJsonResponse(record, expectedIdentity(record, { instance_nonce: 'wrong-nonce' }));
    }
    if (plan.kind === 'wrongPid') {
      return ownedJsonResponse(record, expectedIdentity(record, { pid: record.child.pid + 1 }));
    }
    if (plan.kind === 'wrongParent') {
      return ownedJsonResponse(record, expectedIdentity(record, {
        parent_pid: process.pid + 1,
        parent_chain: [process.pid + 1],
      }));
    }
    if (plan.kind === 'launcher') {
      return ownedJsonResponse(record, launcherIdentity(record));
    }
    if (plan.kind === 'strangerChain') {
                                                                           
      return ownedJsonResponse(record, launcherIdentity(record, {
        parent_pid: record.child.pid + 5,
        parent_chain: [record.child.pid + 5, process.pid],
      }));
    }
    if (plan.kind === 'deepChain') {
      return ownedJsonResponse(record, launcherIdentity(record, {
        parent_chain: [record.child.pid, 111, 222, 333, 444, process.pid],
      }));
    }
    if (plan.kind === 'apexlessChain') {
      return ownedJsonResponse(record, launcherIdentity(record, {
        parent_chain: [record.child.pid, process.pid + 1],
      }));
    }
    if (plan.kind === 'emptyChain') {
      return ownedJsonResponse(record, launcherIdentity(record, { parent_chain: [] }));
    }
    return ownedJsonResponse(record, expectedIdentity(record));
  };

  vantage = await import(`${pathToFileURL(bundle).href}?v=${Date.now()}`);
  const missingConfiguredRoot = path.join(vantageRoot, `__missing-configured-root-${process.pid}`);
  vantage.setVantageRoot(missingConfiguredRoot);
  planPorts([{ port: 43_099, kind: 'healthy' }]);
  await assert.rejects(
    () => vantage.ensureVantageBackend(100),
    /configured project root .* does not contain backend\//,
  );
  assert.equal(spawns.length, 0);
  vantage.stopVantageBackend();
  pass('an invalid configured root fails actionably without walking up or spawning');
  vantage.setVantageRoot(vantageRoot);

  const spawnedHooks = [];
  const exitedHooks = [];
  const killHooks = [];
  vantage.setVantageChildHooks(
    (pid) => spawnedHooks.push(pid),
    (pid) => exitedHooks.push(pid),
    (child) => {
      killHooks.push(child.pid);
      child.kill();
    },
  );

                                                                               
                                                                      
  portPlans.set(8000, { port: 8000, kind: 'rogue200' });

                                                                               
  let releaseFirstHealth;
  const firstHealth = new Promise((resolve) => { releaseFirstHealth = resolve; });
  planPorts([{ port: 43_101, kind: 'healthy', gate: { promise: firstHealth } }]);
  const concurrentA = vantage.ensureVantageBackend(2_000);
  const concurrentB = vantage.ensureVantageBackend(2_000);
  const concurrentC = vantage.ensureVantageBackend(2_000);
  assert.strictEqual(concurrentA, concurrentB);
  assert.strictEqual(concurrentB, concurrentC);
  await waitFor(() => spawns.length === 1, 'first child spawn');
  assert.equal(spawns.length, 1);
  releaseFirstHealth();
  const concurrentStatuses = await Promise.all([concurrentA, concurrentB, concurrentC]);
  assert.ok(concurrentStatuses.every((status) => status.ready && status.port === 43_101));
  const first = spawns[0];
  assert.equal(first.args.includes('--host'), true);
  assert.equal(first.args[first.args.indexOf('--host') + 1], '127.0.0.1');
  assert.equal(first.args[first.args.indexOf('--port') + 1], '43101');
  assert.equal(first.options.env.VANTAGE_PARENT_PID, String(process.pid));
  assert.match(first.options.env.VANTAGE_BACKEND_AUTH_TOKEN, /^[a-f0-9]{64}$/);
  assert.match(first.options.env.VANTAGE_INSTANCE_NONCE, /^[a-f0-9]{64}$/);
  assert.notEqual(first.options.env.VANTAGE_BACKEND_AUTH_TOKEN, first.options.env.VANTAGE_INSTANCE_NONCE);
  assert.notEqual(concurrentStatuses[0].port, 8000);
  pass('concurrent starts share one delayed random-port child with distinct bearer and nonce');

  const proxied = await vantage.vantageBackendFetch('/api/test', {
    headers: { Authorization: 'Bearer attacker-value', 'X-Test': 'kept' },
  });
  const proxiedBody = await proxied.json();
  assert.equal(proxiedBody.port, 43_101);
  assert.equal(proxiedBody.authorized, `Bearer ${first.options.env.VANTAGE_BACKEND_AUTH_TOKEN}`);
  const apiRequest = requests.findLast((request) => request.path === '/api/test');
  assert.equal(apiRequest.headers.get('x-test'), 'kept');
  await assert.rejects(() => vantage.vantageBackendFetch('/outside'));
  await assert.rejects(() => vantage.vantageBackendFetch('//example.invalid/api'));
  await assert.rejects(() => vantage.vantageBackendFetch('/api/../outside'));
  await assert.rejects(() => vantage.vantageBackendFetch('/api/%2e%2e/outside'));
  await assert.rejects(() => vantage.vantageBackendFetch('/api/foo%2f..%2foutside'));
  await assert.rejects(() => vantage.vantageBackendFetch('/api\\..\\outside'));
  nextApiNonceOverride = 'rebound-generation';
  await assert.rejects(
    () => vantage.vantageBackendFetch('/api/rebound'),
    /ownership changed during the request/,
  );
  assert.ok(first.child.killed);
  pass('authenticated fetch validates response generation, overwrites caller auth, and rejects traversal');

  vantage.stopVantageBackend();
  await new Promise((resolve) => setTimeout(resolve, 0));

                                                                           
                                                                      
  const beforeRogue = spawns.length;
  planPorts([
    { port: 43_110, kind: 'rogue200' },
    { port: 43_111, kind: 'wrongNonce' },
    { port: 43_112, kind: 'healthy' },
  ]);
  const afterRogue = await vantage.ensureVantageBackend(2_000);
  assert.equal(afterRogue.ready, true);
  assert.equal(afterRogue.port, 43_112);
  const rogueAttempts = spawns.slice(beforeRogue);
  assert.equal(rogueAttempts.length, 3);
  assert.ok(rogueAttempts[0].child.killed);
  assert.ok(rogueAttempts[1].child.killed);
  pass('rogue 200 and wrong nonce cannot satisfy health ownership');

  vantage.stopVantageBackend();
  await new Promise((resolve) => setTimeout(resolve, 0));

  const identityCases = [
    ['wrongToken', 43_120, 43_121],
    ['wrongPid', 43_122, 43_123],
    ['wrongParent', 43_124, 43_125],
  ];
  for (const [kind, badPort, goodPort] of identityCases) {
    const offset = spawns.length;
    planPorts([{ port: badPort, kind }, { port: goodPort, kind: 'healthy' }]);
    const status = await vantage.ensureVantageBackend(2_000);
    assert.equal(status.ready, true);
    assert.equal(status.port, goodPort);
    assert.equal(spawns.length - offset, 2);
    assert.ok(spawns[offset].child.killed);
    vantage.stopVantageBackend();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  pass('wrong bearer response, pid, and parent linkage are rejected and cleaned up');

                                                                                 
                                                                                 
                                                                           
  const beforeLauncher = spawns.length;
  planPorts([{ port: 43_150, kind: 'launcher' }]);
  const launcherStatus = await vantage.ensureVantageBackend(2_000);
  assert.equal(launcherStatus.ready, true);
  assert.equal(launcherStatus.port, 43_150);
  assert.equal(spawns.length - beforeLauncher, 1);
  const launcherRecord = spawns.at(-1);
  assert.equal(launcherStatus.pid, launcherRecord.child.pid);
  const launcherBackendPid = launcherRecord.child.pid + LAUNCHER_BACKEND_PID_OFFSET;
  assert.ok(
    spawnedHooks.includes(launcherBackendPid),
    'the launcher grandchild backend pid is registered for cross-crash reaping',
  );
  const launcherProxied = await vantage.vantageBackendFetch('/api/launcher');
  assert.equal((await launcherProxied.json()).port, 43_150);
  vantage.stopVantageBackend();
  await waitFor(() => exitedHooks.includes(launcherBackendPid), 'launcher grandchild exit hook');
  assert.ok(launcherRecord.child.killed);
  pass('a venv-launcher grandchild backend is accepted, proxied, and reaped by real pid');

                                                                            
                                                                           
                                                                            
  const beforeLauncherCrash = spawns.length;
  planPorts([{ port: 43_155, kind: 'launcher' }]);
  const launcherCrashStatus = await vantage.ensureVantageBackend(2_000);
  assert.equal(launcherCrashStatus.ready, true);
  assert.equal(spawns.length - beforeLauncherCrash, 1);
  const crashedLauncherRecord = spawns.at(-1);
  const retainedBackendPid = crashedLauncherRecord.child.pid + LAUNCHER_BACKEND_PID_OFFSET;
  assert.ok(spawnedHooks.includes(retainedBackendPid));
  crashedLauncherRecord.child.crash();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(exitedHooks.includes(crashedLauncherRecord.child.pid), 'crashed launcher row released');
  assert.ok(
    !exitedHooks.includes(retainedBackendPid),
    'surviving backend remains registered for clean-exit or next-boot reaping',
  );
  const afterLauncherCrash = await vantage.vantageStatus();
  assert.equal(afterLauncherCrash.running, false);
                                                                                
                                                                     
  exitedHooks.push(retainedBackendPid);
  pass('an unexpected launcher exit retains the adopted backend reaper row');

                                                                               
                                                                             
                                              
  const chainCases = [
    ['strangerChain', 43_160, 43_161],
    ['deepChain', 43_162, 43_163],
    ['apexlessChain', 43_164, 43_165],
    ['emptyChain', 43_166, 43_167],
  ];
  for (const [kind, badPort, goodPort] of chainCases) {
    const offset = spawns.length;
    planPorts([{ port: badPort, kind }, { port: goodPort, kind: 'launcher' }]);
    const status = await vantage.ensureVantageBackend(2_000);
    assert.equal(status.ready, true, `${kind}: recovery child accepted`);
    assert.equal(status.port, goodPort, `${kind}: rejected child was not adopted`);
    assert.equal(spawns.length - offset, 2, `${kind}: exactly one retry`);
    assert.ok(spawns[offset].child.killed, `${kind}: rejected child killed`);
    assert.ok(
      !spawnedHooks.includes(spawns[offset].child.pid + LAUNCHER_BACKEND_PID_OFFSET),
      `${kind}: a rejected backend pid is never adopted`,
    );
    vantage.stopVantageBackend();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  pass('stranger, open-ended, apexless, and empty parent chains are all rejected');

                                                                            
                                                                                
  const beforeCollision = spawns.length;
  planPorts([
    { port: 43_130, kind: 'unavailable', exitCodeOnSpawn: 98 },
    { port: 43_131, kind: 'healthy' },
  ]);
  const collisionRecovery = await vantage.ensureVantageBackend(2_000);
  assert.equal(collisionRecovery.ready, true);
  assert.equal(collisionRecovery.port, 43_131);
  assert.equal(spawns.length - beforeCollision, 2);
  const acceptedBeforeCrash = spawns.at(-1);
  acceptedBeforeCrash.child.crash(12);
  planPorts([{ port: 43_132, kind: 'healthy' }]);
  const restarted = await vantage.ensureVantageBackend(2_000);
  assert.equal(restarted.ready, true);
  assert.equal(restarted.port, 43_132);
  const acceptedAfterCrash = spawns.at(-1);
  assert.notEqual(
    acceptedBeforeCrash.options.env.VANTAGE_BACKEND_AUTH_TOKEN,
    acceptedAfterCrash.options.env.VANTAGE_BACKEND_AUTH_TOKEN,
  );
  assert.notEqual(
    acceptedBeforeCrash.options.env.VANTAGE_INSTANCE_NONCE,
    acceptedAfterCrash.options.env.VANTAGE_INSTANCE_NONCE,
  );
  pass('bind collision retries and child exit restarts with a new port and credentials');

  vantage.stopVantageBackend();
  await new Promise((resolve) => setTimeout(resolve, 0));

                                                                                     
  let releaseCancelledHealth;
  const cancelledHealth = new Promise((resolve) => { releaseCancelledHealth = resolve; });
  planPorts([{ port: 43_140, kind: 'healthy', gate: { promise: cancelledHealth } }]);
  const cancelledA = vantage.ensureVantageBackend(2_000);
  const cancelledB = vantage.ensureVantageBackend(2_000);
  await waitFor(() => spawnRecordForPort(43_140), 'cancelled child spawn');
  const cancelledChild = spawnRecordForPort(43_140).child;
  vantage.stopVantageBackend();
  releaseCancelledHealth();
  const cancelledStatuses = await Promise.all([cancelledA, cancelledB]);
  assert.ok(cancelledStatuses.every((status) => !status.ready));
  assert.ok(cancelledChild.killed);
  pass('stop cancels a shared delayed start without publishing the late child');

  const tokens = spawns.map((record) => record.options.env.VANTAGE_BACKEND_AUTH_TOKEN);
  const nonces = spawns.map((record) => record.options.env.VANTAGE_INSTANCE_NONCE);
  assert.equal(new Set(tokens).size, tokens.length);
  assert.equal(new Set(nonces).size, nonces.length);
  const spawnedPids = spawns.map((record) => record.child.pid);
  assert.ok(spawnedPids.every((pid) => spawnedHooks.includes(pid)));
                                                                              
                                                               
  const adoptedPids = spawnedHooks.filter((pid) => !spawnedPids.includes(pid));
  assert.ok(adoptedPids.length > 0);
  assert.equal(new Set(spawnedHooks).size, spawnedHooks.length);
  await waitFor(() => exitedHooks.length === spawnedHooks.length, 'all child exit hooks');
  assert.ok(adoptedPids.every((pid) => exitedHooks.includes(pid)));
  const stopped = await vantage.vantageStatus();
  assert.equal(stopped.running, false);
  assert.equal(stopped.ready, false);
  assert.ok(reservations.every((reservation) => !reservation.listening));
  assert.ok(requests.every((request) => request.port !== 8000));
  assert.ok(killHooks.length > 0);
  assert.ok(spawns.filter((record) => record.child.killed).every((record) => killHooks.includes(record.child.pid)));
  pass('every child is reaped, every reservation closes, and hostile fixed port 8000 is ignored');

  if (mainIntegrationError) {
    throw new Error(
      `VANTAGE ownership dynamics passed, but main integration is pending: ${
        mainIntegrationError instanceof Error ? mainIntegrationError.message : String(mainIntegrationError)
      }`,
      { cause: mainIntegrationError },
    );
  }
  console.log('\nALL VANTAGE BACKEND OWNERSHIP CHECKS PASSED');
} finally {
  try { vantage?.stopVantageBackend(); } catch {}
  globalThis.fetch = originalFetch;
  childProcess.spawn = originalSpawn;
  net.createServer = originalCreateServer;
  fs.existsSync = originalExistsSync;
  fs.openSync = originalOpenSync;
  syncBuiltinESMExports();
  try { fs.rmSync(bundle, { force: true }); } catch {}
}
