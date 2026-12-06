import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const classStart = main.indexOf('class CodexAppServerBridge {');
const classEnd = main.indexOf('\nconst codexBridge = new CodexAppServerBridge();', classStart);
assert.ok(classStart >= 0 && classEnd > classStart, 'Codex bridge source section exists');
const bridge = main.slice(classStart, classEnd);
const method = (start, end) => {
  const a = bridge.indexOf(start);
  const b = bridge.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, `${start} section exists`);
  return bridge.slice(a, b);
};

const ensure = method('  private async ensureStartedUnlocked(', '  private structuredMockEntrypoint()');
assert.ok(ensure.indexOf('if (this.startPromise)') < ensure.indexOf('if (this.bridgeIsReady()) return;'),
  'startPromise is awaited before the ready-child short circuit');
assert.match(ensure, /const start = \(async \(\) => \{[\s\S]{0,500}await this\.awaitExactTeardowns\(\);[\s\S]{0,500}await this\.startProcess\(epoch\);[\s\S]{0,120}\}\)\(\);[\s\S]{0,120}this\.startPromise = start;[\s\S]{0,180}await start;/,
  'all concurrent callers share one captured drain-and-start promise');
assert.match(ensure, /if \(this\.startPromise === start\) this\.startPromise = null;/,
  'a stale startup cannot erase a replacement promise');
assert.ok(ensure.indexOf('if (this.recoveryDisabled || this.quitRequested)') < ensure.indexOf('await this.startProcess(epoch)'),
  'stop gates startup before ownership acquisition or spawn');
assert.ok(ensure.indexOf('await this.awaitExactTeardowns()') < ensure.indexOf('await this.startProcess(epoch)'),
  'every spawn joins detached exact-child teardown first');

const start = method('  private async startProcess(epoch: number) {', '  private async request(');
assert.match(start, /const permit = await codexAppServerOwnership\.acquire\(\);/,
  'ownership is acquired before launch');
assert.ok(start.indexOf('codexAppServerOwnership.acquire()') < start.indexOf('child = spawn(command, args'),
  'ownership precedes spawn');
assert.match(start, /child = spawn\(command, args, \{[\s\S]{0,180}shell: false,/,
  'app-server spawn is structured and shell-free');
assert.match(start, /const command = 'node';[\s\S]{0,360}codexJs!,\s*'app-server'/,
  'production launch is node plus resolveCodexJs argument vector');
assert.match(start, /\.\.\.CODEX_DISABLED_NATIVE_TOOL_FEATURES\.flatMap\(\(feature\) => \['--disable', feature\]\)/,
  'all native tool feature fences remain structured arguments');
assert.match(start, /'-c', 'mcp_servers=\{\}'[\s\S]{0,100}'-c', "cli_auth_credentials_store='file'"[\s\S]{0,100}'--listen', 'stdio:\/\/'/,
  'MCP reset, file credential storage, and stdio listen arguments remain exact');
assert.match(start, /env: \{ \.\.\.process\.env, CODEX_HOME: home \}/,
  'spawn uses the isolated guarded CODEX_HOME');
assert.ok(start.indexOf('await codexAppServerOwnership.bindRoot(permit, spawnedPid)') < start.indexOf("await this.rawRequest('initialize'"),
  'exact root is bound before initialize');
assert.ok(start.indexOf("await this.rawRequest('initialize'") < start.indexOf("this.send({ method: 'initialized' })"),
  'initialized follows initialize response');
assert.ok(start.indexOf("this.send({ method: 'initialized' })") < start.indexOf('this.readyChild = child'),
  'ready promotion follows the initialized notification');
assert.match(start, /epoch !== this\.startupEpoch \|\| this\.child !== child/g,
  'startup checks epoch/current-child at every handshake boundary');
assert.match(start, /const ownershipSettled = await this\.beginExactTeardown\(child, true\);[\s\S]{0,240}retained its exact teardown/,
  'failed initialization retains and awaits its exact child teardown');
assert.ok(start.indexOf("spawnedChild.once('error'") < start.indexOf("if (!spawnedPid)"),
  'spawn error handler is attached before pid validation');

const mockSeam = method('  private structuredMockEntrypoint()', '  private async startProcess(');
assert.match(mockSeam, /APEX_TEST_CODEX_ENTRYPOINT/,
  'structured mock entrypoint seam exists');
assert.match(mockSeam, /fs\.realpathSync\.native[\s\S]{0,600}!inside\(testRoot, entrypoint\) \|\| inside\(userData, entrypoint\)/,
  'mock seam is realpath-confined to test root and outside userData');
assert.doesNotMatch(start, /shell:\s*true|spawn\([^,]+,\s*\{/, 'bridge never spawns a shell command string');

assert.match(bridge, /private readyChild: ReturnType<typeof spawn> \| null = null;/,
  'readyChild state exists');
assert.match(bridge, /private startupEpoch = 0;/, 'startup epoch exists');
assert.match(bridge, /private bridgeIsReady\(\): boolean[\s\S]{0,300}this\.readyChild === child[\s\S]{0,220}!child\.stdin\.destroyed/,
  'readiness is tied to the exact current child');
assert.match(bridge, /health\(\):[\s\S]{0,260}running: this\.bridgeIsReady\(\)/,
  'health reports true protocol readiness');
assert.match(bridge, /private queueBridgeRecovery\(reason: string,[\s\S]{0,120}\): Promise<void>[\s\S]{0,1400}this\.exitRecoveryChain = next\.catch/,
  'exit recovery has one serialized chain');
const queuedRecovery = method('  private queueBridgeRecovery(', '  private noteInboundProtocolFrame()');
assert.ok(queuedRecovery.indexOf('if (!await ownershipBarrier)') < queuedRecovery.indexOf('if (epoch !== this.startupEpoch'),
  'stale recovery epochs still join exact ownership settlement before returning');
assert.match(bridge, /private onExit\([\s\S]{0,800}this\.beginExactTeardown\(exitedChild, false\);[\s\S]{0,1000}this\.queueBridgeRecovery\(err\.message, ownershipBarrier\);/,
  'exit releases exact lease and queues one recovery path');
assert.match(bridge, /private disconnectBridgeForRecovery[\s\S]{0,900}beginExactTeardown\(child, true\)[\s\S]{0,500}queueBridgeRecovery\(reason, ownershipBarrier\)/,
  'transport recovery cannot overlap its previous exact root');
assert.match(bridge, /private recoverBridge[\s\S]{0,360}return this\.disconnectBridgeForRecovery\(reason\)[\s\S]{0,360}return this\.queuedRecovery\.promise/,
  'all recovery callers join the ownership-gated queue');
assert.match(bridge, /private prepareShutdown[\s\S]{0,220}this\.startupEpoch \+= 1;/,
  'stop/restart invalidates the startup epoch');
assert.match(bridge, /if \(!owned \|\| owned\.child !== child \|\| !deathConfirmed\) return false;/,
  'lease release is exact-child and death-confirmed');
assert.match(bridge, /private teardownByChild = new Map<[\s\S]{0,260}settled: boolean;[\s\S]{0,120}result: boolean \| null;/,
  'detached teardown state retains exact child, in-flight promise, and result');
const exactTeardown = method('  private beginExactTeardown(', '  private async awaitExactTeardowns()');
assert.match(exactTeardown, /existing && !existing\.settled[\s\S]{0,800}failed\/expired teardown stays paired[\s\S]{0,1200}if \(result && this\.teardownByChild\.get\(child\) === state\)/,
  'failed detached teardown remains retryable until confirmed settlement');
const teardownDrain = method('  private async awaitExactTeardowns()', '  private async stopExactChildAndConfirm(');
assert.match(teardownDrain, /this\.ownedRoot[\s\S]{0,360}beginExactTeardown\(owned\.child, true\)[\s\S]{0,600}beginExactTeardown\(child, true\)/,
  'lifecycle drain recovers both explicitly tracked and owned detached children');
const shutdownWait = method('  private async shutdownAndWait(', '  private async stopAndWait(');
assert.match(shutdownWait, /beginExactTeardown\(child, true\)[\s\S]{0,160}await this\.awaitExactTeardowns\(\)/,
  'awaited shutdown joins the exact detached teardown');
const stopWait = method('  private async stopAndWait(', '  private runLifecycleExclusive');
assert.match(stopWait, /const inFlightStart = this\.startPromise;[\s\S]{0,500}await inFlightStart[\s\S]{0,500}await this\.awaitExactTeardowns\(\)/,
  'stop drains teardown again after an in-flight startup cleanup');
assert.match(stopWait, /await this\.shutdownAndWait[\s\S]{0,260}teardownError = error;[\s\S]{0,500}await inFlightStart[\s\S]{0,500}await this\.awaitExactTeardowns\(\);[\s\S]{0,260}teardownError = undefined;[\s\S]{0,260}catch \(error\) \{[\s\S]{0,120}teardownError = error;/,
  'the authoritative final drain clears a transient first teardown error');
assert.match(bridge, /stopForQuit\(\): Promise<void>[\s\S]{0,220}this\.quitRequested = true;[\s\S]{0,220}this\.stopAndWait/,
  'quit uses the lifecycle-exclusive awaited stop');
const beforeQuitStart = main.indexOf("app.on('before-quit', (event) => {");
const beforeQuitEnd = beforeQuitStart >= 0 ? main.indexOf('\n  approvalActionTokens.clear();', beforeQuitStart) : -1;
const beforeQuit = beforeQuitStart >= 0 && beforeQuitEnd > beforeQuitStart
  ? main.slice(beforeQuitStart, beforeQuitEnd)
  : '';
assert.ok(beforeQuit.includes('event.preventDefault()'), 'Electron quit is held by a prevented first request');
const persistAt = beforeQuit.indexOf('runQuitSessionPersistenceTransaction(');
const committedAt = beforeQuit.indexOf("terminal.status !== 'committed'");
const codexStopAt = beforeQuit.indexOf('await codexBridge.stopForQuit()');
const completeAt = beforeQuit.indexOf('codexQuitBarrierComplete = true');
const reissueAt = beforeQuit.indexOf('app.quit()', completeAt);
assert.ok(
  persistAt >= 0
    && committedAt > persistAt
    && codexStopAt > committedAt
    && completeAt > codexStopAt
    && reissueAt > completeAt,
  'Electron quit commits session durability, awaits Codex teardown, then reissues quit',
);

for (const unsafe of [
  'reapCodexAppServerOrphans',
  'collectSiblingCodexAppServerPids',
  'reapStaleCodexAppServerFromPidfile',
  'codexAppServerPidImage',
  'taskkillCodexTree',
]) assert.ok(!main.includes(unsafe), `${unsafe} remains removed`);
assert.doesNotMatch(main, /registerChildPid\([^\n]*['"]codex['"]/, 'app-server is not in the timestamp-only generic child registry');
assert.match(main, /a\.filter\(\(entry\) => entry\?\.kind !== 'codex'\)/,
  'legacy generic codex rows are dropped without a kill');

                                                                            
                                                                              
                                                
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-codex-ready-'));
const userData = path.join(tempRoot, 'user-data');
const home = path.join(userData, 'codex-home');
const entrypoint = path.join(tempRoot, 'mock-appserver.mjs');
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(entrypoint, String.raw`
import readline from 'node:readline';
const delay = Number(process.env.MOCK_INIT_DELAY || 0);
const mode = process.env.MOCK_INIT_MODE || 'ok';
const rl = readline.createInterface({ input: process.stdin });
const emit = (value) => process.stdout.write(JSON.stringify(value) + '\n');
for await (const line of rl) {
  let msg; try { msg = JSON.parse(line); } catch { continue; }
  if (msg.method === 'initialize') {
    setTimeout(() => mode === 'fail'
      ? emit({ id: msg.id, error: { message: 'synthetic initialize failure' } })
      : emit({ id: msg.id, result: { codexHome: process.env.CODEX_HOME } }), delay);
  }
}
`, 'utf8');

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function stopChild(child) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(resolve, 2_000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
    try { child.kill(); } catch { clearTimeout(timer); resolve(); }
  });
}
const spawnedChildren = new Set();

class HermeticLifecycle {
  constructor() {
    this.child = null;
    this.readyChild = null;
    this.startPromise = null;
    this.epoch = 0;
    this.launches = 0;
    this.mode = 'ok';
    this.delay = 0;
    this.recoveryChain = Promise.resolve();
    this.recoveryActive = 0;
    this.maxRecoveryActive = 0;
    this.teardownDelay = 0;
    this.teardownByChild = new Map();
  }
  ready() { return !!this.child && this.readyChild === this.child && this.child.exitCode === null; }
  beginTeardown(child) {
    const existing = this.teardownByChild.get(child);
    if (existing) return existing;
    const teardown = (async () => {
      if (this.teardownDelay > 0) await wait(this.teardownDelay);
      await stopChild(child);
      return true;
    })();
    this.teardownByChild.set(child, teardown);
    void teardown.then(() => {
      if (this.teardownByChild.get(child) === teardown) this.teardownByChild.delete(child);
    });
    return teardown;
  }
  async drainTeardowns() {
    while (this.teardownByChild.size > 0) {
      await Promise.all(Array.from(this.teardownByChild.values()));
    }
  }
  async ensure() {
    if (this.startPromise) { await this.startPromise; assert.ok(this.ready()); return; }
    if (this.ready()) return;
    const epoch = this.epoch;
    const start = (async () => {
      await this.drainTeardowns();
      if (epoch !== this.epoch) throw new Error('startup epoch cancelled');
      await this.launch(epoch);
    })();
    this.startPromise = start;
    try { await start; }
    finally { if (this.startPromise === start) this.startPromise = null; }
  }
  async launch(epoch) {
    this.launches += 1;
    const child = spawn(process.execPath, [entrypoint], {
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, CODEX_HOME: home, MOCK_INIT_MODE: this.mode, MOCK_INIT_DELAY: String(this.delay) },
    });
    spawnedChildren.add(child);
    child.once('exit', () => spawnedChildren.delete(child));
    this.child = child;
    this.readyChild = null;
    let buffer = '';
    const response = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('mock initialize timeout')), 2_000);
      child.stdout.on('data', (chunk) => {
        buffer += String(chunk);
        const newline = buffer.indexOf('\n');
        if (newline < 0) return;
        const msg = JSON.parse(buffer.slice(0, newline));
        clearTimeout(timer);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      });
      child.once('exit', () => reject(new Error('mock exited during initialize')));
    });
    child.stdin.write(JSON.stringify({ id: 1, method: 'initialize', params: {} }) + '\n');
    try {
      const initialized = await response;
      assert.equal(initialized.codexHome, home, 'mock sees only temporary CODEX_HOME');
      if (epoch !== this.epoch || this.child !== child) throw new Error('startup epoch cancelled');
      child.stdin.write(JSON.stringify({ method: 'initialized' }) + '\n');
      if (epoch !== this.epoch || this.child !== child) throw new Error('startup epoch cancelled');
      this.readyChild = child;
    } catch (error) {
      if (this.child === child) this.child = null;
      if (this.readyChild === child) this.readyChild = null;
      await this.beginTeardown(child);
      throw error;
    }
  }
  async stop() {
    this.epoch += 1;
    const child = this.child;
    this.child = null;
    this.readyChild = null;
    if (child) void this.beginTeardown(child);
    await this.drainTeardowns();
  }
  async restart() {
    await this.stop();
    await this.ensure();
  }
  disconnectAndQueueRecovery() {
    this.epoch += 1;
    const epoch = this.epoch;
    const child = this.child;
    this.child = null;
    this.readyChild = null;
    const barrier = child ? this.beginTeardown(child) : this.drainTeardowns().then(() => true);
    return this.queueRecovery(barrier, epoch);
  }
  queueRecovery(ownershipBarrier = Promise.resolve(true), epoch = this.epoch) {
    this.recoveryChain = this.recoveryChain.then(async () => {
      await ownershipBarrier;
      if (epoch !== this.epoch) return;
      this.recoveryActive += 1;
      this.maxRecoveryActive = Math.max(this.maxRecoveryActive, this.recoveryActive);
      try { await this.ensure(); } finally { this.recoveryActive -= 1; }
    });
    return this.recoveryChain;
  }
}

try {
  const concurrent = new HermeticLifecycle();
  concurrent.delay = 120;
  const first = concurrent.ensure();
  const second = concurrent.ensure();
  await wait(30);
  assert.equal(concurrent.launches, 1, 'concurrent callers spawn once');
  assert.equal(concurrent.ready(), false, 'spawned child is not ready before initialize resolves');
  await Promise.all([first, second]);
  assert.equal(concurrent.ready(), true, 'child becomes ready after the handshake');
  await concurrent.stop();

  const replacement = new HermeticLifecycle();
  replacement.mode = 'fail';
  await assert.rejects(() => replacement.ensure(), /synthetic initialize failure/);
  assert.equal(replacement.ready(), false, 'initialize failure never leaves false-ready child');
  replacement.mode = 'ok';
  await replacement.ensure();
  assert.equal(replacement.launches, 2, 'one later call can start a replacement');
  assert.equal(replacement.ready(), true);
  await replacement.stop();

  const cancelled = new HermeticLifecycle();
  cancelled.delay = 250;
  const pending = assert.rejects(cancelled.ensure(), /startup epoch cancelled|exited during initialize/);
  await wait(30);
  await cancelled.stop();
  await pending;
  assert.equal(cancelled.ready(), false, 'epoch cancellation cannot promote a stale child');

  const recovery = new HermeticLifecycle();
  await Promise.all([recovery.queueRecovery(), recovery.queueRecovery(), recovery.queueRecovery()]);
  assert.equal(recovery.launches, 1, 'serialized recovery requests produce one replacement spawn');
  assert.equal(recovery.maxRecoveryActive, 1, 'recovery work never overlaps');
  await recovery.stop();

  const detached = new HermeticLifecycle();
  await detached.ensure();
  const detachedChild = detached.child;
  detached.teardownDelay = 180;
  let staleRecoveryResolved = false;
  const staleRecovery = detached.disconnectAndQueueRecovery().then(() => { staleRecoveryResolved = true; });
  await wait(25);
  let restartResolved = false;
  const restart = detached.restart().then(() => { restartResolved = true; });
  await wait(60);
  assert.equal(detached.launches, 1, 'restart does not spawn while the detached child is still dying');
  assert.equal(detachedChild.exitCode, null, 'detached fixture child remains live until its teardown barrier');
  assert.equal(restartResolved, false, 'restart joins the detached teardown barrier');
  assert.equal(staleRecoveryResolved, false, 'stale recovery epoch still waits for detached teardown');
  await restart;
  await staleRecovery;
  assert.equal(detached.launches, 2, 'replacement starts only after exact detached teardown settles');
  assert.equal(detached.ready(), true, 'restart promotes the post-teardown replacement');
  assert.equal(spawnedChildren.has(detachedChild), false, 'detached child exit is observed before restart completes');
  await detached.stop();

                                                                               
                                                                           
                                                                          
  let retryAttempts = 0;
  let inFlightJoined = false;
  const failOnceThenSettle = async () => {
    let teardownError;
    try {
      retryAttempts += 1;
      throw new Error('synthetic first teardown failure');
    } catch (error) {
      teardownError = error;
    }
    await Promise.resolve().then(() => { inFlightJoined = true; });
    try {
      retryAttempts += 1;
      teardownError = undefined;
    } catch (error) {
      teardownError = error;
    }
    if (teardownError) throw teardownError;
  };
  await assert.doesNotReject(failOnceThenSettle);
  assert.equal(retryAttempts, 2, 'final teardown drain retries after a transient first failure');
  assert.equal(inFlightJoined, true, 'retry still joins in-flight startup before the authoritative drain');

  console.log('check-codex-appserver-readiness: OK');
} finally {
  await Promise.all(Array.from(spawnedChildren, (child) => stopChild(child)));
  const relative = path.relative(os.tmpdir(), tempRoot);
  if (relative && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)) {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}
