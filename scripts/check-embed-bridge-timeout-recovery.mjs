import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import process from 'node:process';
import vm from 'node:vm';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'electron', 'appEmbed.ts');
const source = fs.readFileSync(sourcePath, 'utf8');
const compiled = await transform(source, {
  loader: 'ts',
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  sourcemap: false,
});

class FakeReadable extends EventEmitter {
  destroyed = false;
  setEncoding() {}
  destroy() { this.destroyed = true; }
}

class FakeStdin extends EventEmitter {
  writable = true;
  destroyed = false;
  commands = [];
  write(value) {
    if (!this.writable) throw new Error('stdin closed');
    this.commands.push(String(value).trim());
    return true;
  }
  end() { this.writable = false; }
  destroy() { this.destroyed = true; this.writable = false; }
}

class FakeChild extends EventEmitter {
  constructor(pid) {
    super();
    this.pid = pid;
    this.descendant = { pid: pid + 1, alive: true };
  }
  stdout = new FakeReadable();
  stderr = new FakeReadable();
  stdin = new FakeStdin();
  alive = true;
  killCalls = 0;
                                                                               
  kill() { this.killCalls += 1; this.alive = false; return true; }
}

const children = [];
const taskkillCalls = [];
const killers = [];
let nextPid = 4_000;
const fakeSpawn = (command, args = []) => {
  if (command === 'taskkill') {
    taskkillCalls.push([...args]);
    const pidArg = args.indexOf('/PID');
    const targetPid = Number(args[pidArg + 1]);
    const target = children.find((child) => child.pid === targetPid);
    if (target) {
      target.alive = false;
      target.descendant.alive = false;
    }
    const killer = new EventEmitter();
    killers.push(killer);
    setTimeout(() => killer.emit('exit', target ? 0 : 128), 0);
    return killer;
  }
  const child = new FakeChild(nextPid);
  nextPid += 10;
  children.push(child);
  setTimeout(() => child.stdout.emit('data', 'READY\n'), 0);
  return child;
};

const nativeRequire = createRequire(import.meta.url);
const moduleRecord = { exports: {} };
const sandboxProcess = Object.create(process);
Object.defineProperty(sandboxProcess, 'platform', { value: 'win32' });
const sandbox = {
  module: moduleRecord,
  exports: moduleRecord.exports,
  require: (id) => id === 'node:child_process'
    ? { spawn: fakeSpawn }
    : id === './apexOwnedStateHygiene.js'
      ? { writeApexTransientOwnershipManifest: () => {} }
      : nativeRequire(id),
  __filename: sourcePath,
  __dirname: path.dirname(sourcePath),
  Buffer,
  console,
  process: sandboxProcess,
  setTimeout,
  clearTimeout,
};
vm.runInNewContext(compiled.code, sandbox, { filename: sourcePath });
const { WinEmbedBridge } = moduleRecord.exports;
assert.equal(typeof WinEmbedBridge, 'function', 'compiled bridge export should load');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate, message, timeoutMs = 500) => {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() >= deadline) assert.fail(message);
    await sleep(2);
  }
};

const bridge = new WinEmbedBridge();
bridge.isWindows = () => true;

try {
  assert.equal(await bridge.start(), true, 'first helper should become ready');
  assert.equal(children.length, 1, 'start should create one helper generation');
  const firstChild = children[0];

  const startedAt = Date.now();
  const first = bridge.send('first', 25);
  const queuedBehindIt = bridge.send('second', 1_000);
  await waitFor(() => firstChild.stdin.commands.length === 2, 'both commands should enter the first FIFO generation');
  const [firstResult, secondResult] = await Promise.all([first, queuedBehindIt]);
  const failAllElapsed = Date.now() - startedAt;
  await sleep(5);

  assert.match(firstResult.error, /helper reset after command timeout/, 'timed out command should report generation reset');
  assert.match(secondResult.error, /helper reset after command timeout/, 'commands behind the missing line should fail together');
  assert.ok(failAllElapsed < 500, `fail-all should not wait for the later 1000ms timer (elapsed ${failAllElapsed}ms)`);
  assert.equal(bridge.queue.length, 0, 'timeout recovery should leave no settled FIFO placeholders');
  assert.deepEqual(taskkillCalls[0], ['/PID', String(firstChild.pid), '/T', '/F'], 'timeout recovery should taskkill the complete Windows process tree');
  assert.equal(firstChild.alive, false, 'taskkill should terminate the immediate helper');
  assert.equal(firstChild.descendant.alive, false, 'taskkill /T should terminate helper descendants');
  assert.equal(firstChild.killCalls, 0, 'successful tree kill should not use immediate-only child.kill');
  assert.equal(killers[0].listenerCount('exit'), 0, 'completed taskkill exit listener should be detached');
  assert.equal(killers[0].listenerCount('error'), 0, 'completed taskkill error listener should be detached');
  assert.equal(firstChild.stdout.listenerCount('data'), 0, 'poisoned helper stdout listener should be detached');
  assert.equal(firstChild.stderr.listenerCount('data'), 0, 'poisoned helper stderr listener should be detached');
  assert.equal(firstChild.listenerCount('exit'), 0, 'poisoned helper exit listener should be detached');
  assert.equal(firstChild.listenerCount('error'), 0, 'poisoned helper error listener should be detached');

  let thirdSettled = false;
  const third = bridge.send('third', 500).then((value) => { thirdSettled = true; return value; });
  const fourth = bridge.send('fourth', 500);
  await waitFor(() => children.length === 2 && children[1].stdin.commands.length === 2, 'next sends should lazily start one fresh helper');
  const secondChild = children[1];

  firstChild.stdout.emit('data', '{"ok":true,"tag":"stale"}\n');
  await sleep(20);
  assert.equal(thirdSettled, false, 'late output from a retired generation must not satisfy a new command');

  secondChild.stdout.emit('data', '{"ok":true,"tag":"third"}\n{"ok":true,"tag":"fourth"}\n');
  assert.equal((await third).tag, 'third', 'fresh responses should preserve FIFO order');
  assert.equal((await fourth).tag, 'fourth', 'second fresh response should reach the second command');
  assert.equal(bridge.queue.length, 0, 'successful responses should drain the fresh queue');

  const pendingAtDispose = bridge.send('pending-at-dispose', 1_000);
  await waitFor(() => secondChild.stdin.commands.includes('pending-at-dispose'), 'dispose fixture command should be queued');
  bridge.dispose();
  assert.match((await pendingAtDispose).error, /bridge disposed/, 'dispose should settle queued callers');
  await sleep(5);
  assert.equal(bridge.queue.length, 0, 'dispose should clear every pending timer entry');
  assert.deepEqual(taskkillCalls[1], ['/PID', String(secondChild.pid), '/T', '/F'], 'dispose should use the same Windows tree-kill lifecycle');
  assert.equal(secondChild.alive, false, 'dispose should terminate the active helper');
  assert.equal(secondChild.descendant.alive, false, 'dispose should terminate active helper descendants');
  assert.equal(secondChild.killCalls, 0, 'successful dispose tree kill should not use immediate-only child.kill');
  assert.equal(killers[1].listenerCount('exit'), 0, 'dispose taskkill exit listener should be detached');
  assert.equal(killers[1].listenerCount('error'), 0, 'dispose taskkill error listener should be detached');
  assert.equal(secondChild.stdout.listenerCount('data'), 0, 'dispose should detach active stdout listener');
} finally {
  bridge.dispose();
}

console.log('check-embed-bridge-timeout-recovery: OK');
