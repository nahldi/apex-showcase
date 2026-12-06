import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const defaultExe = path.join(root, 'release', 'dev', 'Apex Dev-win32-x64', 'Apex Dev.exe');
const exeArg = process.argv.find((arg) => arg.startsWith('--exe='));
const executable = path.resolve(exeArg ? exeArg.slice('--exe='.length) : defaultExe);
const openOnly = process.argv.includes('--open-only');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function waitFor(read, label, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try {
      last = await read();
      if (last) return last;
    } catch (error) {
      last = error instanceof Error ? error.message : String(error);
    }
    await sleep(200);
  }
  throw new Error(`${label} timed out; last=${JSON.stringify(last)}`);
}

async function connectTarget(port, predicate, label) {
  const target = await waitFor(async () => {
    const response = await fetch(`http://127.0.0.1:${port}/json`);
    const targets = await response.json();
    return targets.find((item) => item.type === 'page' && predicate(String(item.url || '')));
  }, `${label} CDP target`);
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let nextId = 0;
  const pending = new Map();
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`${label} CDP websocket failed`));
  });
  ws.onmessage = (event) => {
    const message = JSON.parse(event.data);
    const handler = message.id ? pending.get(message.id) : null;
    if (!handler) return;
    pending.delete(message.id);
    handler(message);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${label} ${method} timed out`));
    }, 10_000);
    pending.set(id, (message) => {
      clearTimeout(timeout);
      if (message.error) reject(new Error(`${label} ${method}: ${message.error.message}`));
      else resolve(message.result);
    });
    ws.send(JSON.stringify({ id, method, params }));
  });
  await send('Runtime.enable');
  return {
    async evaluate(expression) {
      const result = await send('Runtime.evaluate', {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result?.exceptionDetails) throw new Error(`${label} evaluation failed`);
      return result?.result?.value;
    },
    close() {
      try { ws.close(); } catch {}
    },
  };
}

function seedUserData(userData) {
  fs.mkdirSync(userData, { recursive: true });
  const now = Date.now();
  const session = {
    id: 'mission-isolation-session',
    cliSessionId: 'cli-mission-isolation-session',
    cwd: root,
    originCwd: root,
    workspaceDir: root,
    title: 'Mission isolation fixture',
    titleSource: 'manual',
    model: 'grok-4-5',
    provider: 'grok',
    effort: 'high',
    permissionMode: 'default',
    isArchived: false,
    toolsEnabled: true,
    messages: [{ id: 'fixture-message', role: 'assistant', content: 'fixture', ts: now - 1_000 }],
    createdAt: now - 2_000,
    updatedAt: now - 1_000,
    lastActivityAt: now - 1_000,
  };
  fs.writeFileSync(path.join(userData, 'store.json'), JSON.stringify({ sessions: [session], activeId: session.id }, null, 2));
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ onboardingDismissed: true }, null, 2));
}

function sessionSnapshot(userData) {
  const sessionRoot = path.join(userData, 'sessions');
  if (!fs.existsSync(sessionRoot)) return { count: 0, sha256: crypto.createHash('sha256').digest('hex') };
  const rows = [];
  const visit = (directory) => {
    for (const name of fs.readdirSync(directory).sort()) {
      const entry = path.join(directory, name);
      const stat = fs.lstatSync(entry);
      if (stat.isSymbolicLink()) throw new Error(`unexpected link in fixture: ${entry}`);
      if (stat.isDirectory()) visit(entry);
      else if (stat.isFile()) rows.push(`${path.relative(sessionRoot, entry)}\0${fs.readFileSync(entry).toString('base64')}`);
    }
  };
  visit(sessionRoot);
  return {
    count: rows.length,
    sha256: crypto.createHash('sha256').update(rows.join('\n')).digest('hex'),
  };
}

function processAlive(pid) {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

async function stopOwnedTree(child) {
  if (!Number.isInteger(child?.pid) || child.pid <= 0 || !processAlive(child.pid)) return;
  spawnSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {
    windowsHide: true,
    stdio: 'ignore',
  });
  await waitFor(() => !processAlive(child.pid), 'owned Apex process exit', 8_000);
  await sleep(600);
}

function removeOwnedFixture(fixtureRoot) {
  const tempRoot = path.resolve(os.tmpdir());
  const resolved = path.resolve(fixtureRoot);
  const relative = path.relative(tempRoot, resolved);
  if (!path.basename(resolved).startsWith('apex-mission-isolation-')) throw new Error(`refusing fixture cleanup: ${resolved}`);
  if (!relative || relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) throw new Error(`fixture escaped temp: ${resolved}`);
  const visit = (directory) => {
    for (const name of fs.readdirSync(directory)) {
      const entry = path.join(directory, name);
      let stat;
      try { stat = fs.lstatSync(entry); }
      catch (error) {
        if (error?.code === 'ENOENT') continue;
        throw error;
      }
      if (stat.isSymbolicLink()) throw new Error(`refusing linked fixture cleanup: ${entry}`);
      if (stat.isDirectory()) visit(entry);
    }
  };
  visit(resolved);
  fs.rmSync(resolved, { recursive: true, force: false });
}

async function main() {
  if (!fs.existsSync(executable)) throw new Error(`Apex executable missing: ${executable}`);
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-mission-isolation-'));
  const userData = path.join(fixtureRoot, 'userData');
  seedUserData(userData);
  const port = await freePort();
  let stderr = '';
  const child = spawn(executable, [`--remote-debugging-port=${port}`, '--no-first-run'], {
    cwd: path.dirname(executable),
    windowsHide: true,
    stdio: ['ignore', 'ignore', 'pipe'],
    env: {
      ...process.env,
      APEX_PACKAGED_SMOKE: '1',
      APEX_TEST_BACKGROUND: '1',
      APEX_TEST_ROOT: fixtureRoot,
      APEX_USER_DATA_DIR: userData,
    },
  });
  child.stderr.on('data', (chunk) => { stderr = (stderr + chunk.toString()).slice(-8_000); });
  let mainClient;
  let missionClient;
  try {
    mainClient = await connectTarget(port, (url) => url.includes('index.html') && !url.includes('#/'), 'main');
    await waitFor(async () => mainClient.evaluate(`Boolean(window.__APEX_TEST?.useSessions?.getState()?.loaded)`), 'main session hydration');
    const beforeMain = await mainClient.evaluate(`(() => {
      const state = window.__APEX_TEST.useSessions.getState();
      return { sessions: state.sessions.length, activeId: state.activeId };
    })()`);
    await mainClient.evaluate(`(async () => {
      const sessions = window.__APEX_TEST.useSessions.getState().sessions;
      return window.api.store.set({ sessions }, { dirtyIds: sessions.map((session) => session.id) });
    })()`);
    await sleep(500);
    const beforeDisk = sessionSnapshot(userData);
    if (beforeMain?.sessions !== 1 || beforeDisk.count < 1) {
      throw new Error(`fixture did not hydrate and persist: ${JSON.stringify({ beforeMain, beforeDisk })}`);
    }

    await mainClient.evaluate(`window.api.window.openMissionControlWindow()`);
    missionClient = await connectTarget(port, (url) => url.includes('#/mission'), 'mission');
    await waitFor(async () => missionClient.evaluate(`Boolean(window.__APEX_TEST?.useSessions)`), 'mission test hook');
    const missionRendererSessions = await missionClient.evaluate(`window.__APEX_TEST.useSessions.getState().sessions.length`);
    const duringStore = await mainClient.evaluate(`(async () => (await window.api.store.get()).sessions.length)()`);
    const duringMain = await mainClient.evaluate(`window.__APEX_TEST.useSessions.getState().sessions.length`);
    const duringDisk = sessionSnapshot(userData);
    if (openOnly) {
      const result = {
        beforeMainSessions: beforeMain.sessions,
        beforeDisk,
        missionRendererSessions,
        duringStoreSessions: duringStore,
        duringMainSessions: duringMain,
        duringDisk,
      };
      console.log(JSON.stringify(result));
      const preservedWhileOpen = duringStore === 1
        && duringMain === 1
        && duringDisk.count === beforeDisk.count
        && duringDisk.sha256 === beforeDisk.sha256;
      if (!preservedWhileOpen) throw new Error('mission window load must not mutate the persistent session store');
      console.log('check-mission-control-session-isolation: OPEN-ONLY PASS');
      return;
    }
    await missionClient.evaluate(`window.close()`);
    missionClient.close();
    missionClient = null;
    await sleep(1_000);

    const afterStore = await mainClient.evaluate(`(async () => (await window.api.store.get()).sessions.length)()`);
    const afterMain = await mainClient.evaluate(`window.__APEX_TEST.useSessions.getState().sessions.length`);
    const afterText = await mainClient.evaluate(`document.body.innerText`);
    const afterDisk = sessionSnapshot(userData);
    const result = {
      beforeMainSessions: beforeMain.sessions,
      beforeDisk,
      missionRendererSessions,
      duringStoreSessions: duringStore,
      duringMainSessions: duringMain,
      duringDisk,
      afterStoreSessions: afterStore,
      afterMainSessions: afterMain,
      afterDisk,
      renderedNoSessions: String(afterText || '').includes('No sessions'),
    };
    const preserved = afterStore === 1
      && afterMain === 1
      && afterDisk.count === beforeDisk.count
      && afterDisk.sha256 === beforeDisk.sha256;
    console.log(JSON.stringify(result));
    if (!preserved) throw new Error('mission window close must not persist an unhydrated empty session store');
    console.log('check-mission-control-session-isolation: PASS');
  } catch (error) {
    console.error(`check-mission-control-session-isolation: FAIL ${error instanceof Error ? error.message : String(error)}`);
    if (stderr.trim()) console.error(stderr.trim().split(/\r?\n/).slice(-8).join('\n'));
    process.exitCode = 1;
  } finally {
    missionClient?.close();
    mainClient?.close();
    await stopOwnedTree(child);
    removeOwnedFixture(fixtureRoot);
  }
}

await main();
