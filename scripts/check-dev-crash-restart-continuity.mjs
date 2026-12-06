                                         
  
                                                                                              
                                                                                   
                                                                                
                                                                                       
                                                                             
                                                          
  
                                                      
                                                                  
                                                                                 
                                                                               
                                                                             

import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const valueArg = (name) => {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) || '';
};
const devExe = path.resolve(valueArg('exe') || path.join(root, 'release', 'dev', 'Apex Dev-win32-x64', 'Apex Dev.exe'));
const receiptPath = valueArg('receipt') ? path.resolve(valueArg('receipt')) : '';
const expectedArtifactDigest = valueArg('artifact-digest');
const expectedManifestArtifactSha256 = valueArg('manifest-artifact-sha256');
const probeChannel = valueArg('channel') || 'dev';
const smokeLaunchRoot = valueArg('smoke-launch-root') ? path.resolve(valueArg('smoke-launch-root')) : '';
const releaseDevRoot = path.resolve(root, 'release', 'dev');
const releaseSmokeRoot = path.resolve(root, 'release', 'staged', 'smoke-launch');
const isInside = (base, candidate) => {
  const relative = path.relative(base, candidate);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
};
const validDevExe = isInside(releaseDevRoot, devExe);
const validSmokeExe = !!smokeLaunchRoot
  && isInside(releaseSmokeRoot, smokeLaunchRoot)
  && path.resolve(devExe).toLowerCase() === path.join(smokeLaunchRoot, 'CabRuntimeProbe.exe').toLowerCase();
if (!validDevExe && !validSmokeExe) throw new Error(`crash continuity executable escapes approved release roots: ${devExe}`);
const probeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-dev-crash-restart-'));
const userData = path.join(probeRoot, 'userData');
const codexFixtureHome = path.join(probeRoot, 'codex-source');
fs.mkdirSync(userData, { recursive: true });
const sessionId = 'crashprobe';
const jobId = 'job-crashprobe';
const codexAuthDecoy = JSON.stringify({
  tokens: {
    access_token: 'poison-auth-decoy-must-not-import',
    account_id: 'poison-account-decoy-must-not-import',
  },
});
const timeoutMs = Number(process.env.APEX_CRASH_PROBE_TIMEOUT_MS || 90_000);
const failures = [];
const started = [];
let dummy;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const need = (condition, message) => { if (!condition) failures.push(message); };
const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const devLog = (tag) => read(path.join(userData, `${tag}.out.log`)) + read(path.join(userData, `${tag}.err.log`));
const isWithin = (parent, candidate) => {
  const relative = path.relative(path.resolve(parent), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
};
const treeStats = (dir) => {
  let files = 0, bytes = 0;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      try {
        const stat = fs.lstatSync(full);
        if (stat.isSymbolicLink()) continue;
        if (stat.isDirectory()) stack.push(full);
        else if (stat.isFile()) { files++; bytes += stat.size; }
      } catch {}
    }
  }
  return { files, bytes };
};
const crashDumps = () => {
  const crashpad = path.join(userData, 'Crashpad');
  const found = [];
  const stack = [crashpad];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && /\.dmp$/i.test(entry.name)) found.push(full);
    }
  }
  return found;
};
const alive = (pid) => {
  if (!pid) return false;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `if (Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }`],
  { windowsHide: true, stdio: 'ignore' });
  return r.status === 0;
};
const killTree = (pid) => {
  if (!pid) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } else {
    try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch {} }
  }
};

const imageForPid = (pid) => {
  if (!pid || process.platform !== 'win32') return '';
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `$p=Get-CimInstance Win32_Process -Filter 'ProcessId=${Number(pid)}' -ErrorAction SilentlyContinue; if($p){[Console]::Write($p.ExecutablePath)}`],
  { windowsHide: true, encoding: 'utf8' });
  return String(result.stdout || '').trim();
};

const killOwnedDevTree = (child) => {
  if (!child?.pid || child.exitCode !== null) return;
  const image = imageForPid(child.pid);
  if (!image && !alive(child.pid)) return;
  if (path.resolve(image).toLowerCase() !== path.resolve(devExe).toLowerCase()) {
    throw new Error(`refusing to kill pid ${child.pid}: expected exact Apex Dev image ${devExe}, got ${image || 'missing'}`);
  }
  killTree(child.pid);
};

const freePort = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.unref();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : 0;
    server.close((error) => error ? reject(error) : resolve(port));
  });
});

function seed() {
  const sessionsDir = path.join(userData, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  fs.mkdirSync(path.join(userData, 'subagent-output'), { recursive: true });
  fs.writeFileSync(path.join(userData, '.sessions-split'), new Date().toISOString());
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ onboardingDismissed: true }));
  const meta = {
    id: sessionId,
    title: 'Crash restart probe',
    model: 'gpt-5.6-sol',
    provider: 'openai',
    effort: 'ascend',
    permissionMode: 'default',
    isArchived: false,
    toolsEnabled: true,
    createdAt: Date.now() - 10_000,
    updatedAt: Date.now(),
  };
  fs.writeFileSync(path.join(userData, 'store.json'), JSON.stringify({ sessions: [meta], activeId: sessionId }));
  fs.writeFileSync(path.join(sessionsDir, `${sessionId}.jsonl`), JSON.stringify({ id: 'm0', role: 'user', content: 'before crash', ts: 1 }) + '\n');

  fs.mkdirSync(codexFixtureHome, { recursive: true });
  fs.writeFileSync(path.join(codexFixtureHome, 'auth.json'), codexAuthDecoy);
  fs.writeFileSync(path.join(codexFixtureHome, 'config.toml'), 'model = "fixture-only"\n');
  fs.writeFileSync(path.join(codexFixtureHome, 'AGENTS.md'), '# Synthetic packaged-test fixture\n');
}

function startDev(cdpPort, tag) {
  const out = fs.openSync(path.join(userData, `${tag}.out.log`), 'a');
  const err = fs.openSync(path.join(userData, `${tag}.err.log`), 'a');
  const child = spawn(devExe, [`--remote-debugging-port=${cdpPort}`], {
    cwd: path.dirname(devExe),
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: ['ignore', out, err],
    env: {
      ...process.env,
      CAB_APP_CHANNEL: probeChannel,
      APEX_PACKAGED_SMOKE: '1',
      APEX_TEST_BACKGROUND: '1',
      APEX_USER_DATA_DIR: userData,
      APEX_TEST_ROOT: probeRoot,
      APEX_TEST_CODEX_MIGRATION: '1',
      APEX_TEST_CODEX_HOME_SOURCE: codexFixtureHome,
    },
  });
  child.once('exit', () => { try { fs.closeSync(out); } catch {} try { fs.closeSync(err); } catch {} });
  started.push(child);
  return child;
}

async function evaluateAtTarget(wsUrl, expression, timeout = 15_000) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP websocket open timeout')), 5000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP websocket failed')); }, { once: true });
  });
  try {
    const id = 1;
    const result = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP Runtime.evaluate timeout')), timeout);
      ws.addEventListener('message', (event) => {
        const message = JSON.parse(String(event.data || '{}'));
        if (message.id !== id) return;
        clearTimeout(timer);
        if (message.error) reject(new Error(message.error.message || 'CDP evaluate failed'));
        else resolve(message.result);
      });
      ws.send(JSON.stringify({
        id,
        method: 'Runtime.evaluate',
        params: { expression, awaitPromise: true, returnByValue: true },
      }));
    });
    if (result?.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'renderer evaluation threw');
    }
    return result?.result?.value;
  } finally {
    ws.close();
  }
}

async function waitForAppCdp(port, child, tag) {
  const until = Date.now() + timeoutMs;
  let lastTargets = [];
  let lastProbes = [];
  while (Date.now() < until) {
    if (child.exitCode !== null) {
      throw new Error(`${tag} dev launcher exited ${child.exitCode} before its renderer API was ready; targets=${JSON.stringify(lastTargets)}; probes=${JSON.stringify(lastProbes)}; logs: ${devLog(tag).slice(-5000)}`);
    }
    try {
      const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      lastTargets = Array.isArray(targets) ? targets.map((target) => `${target.type}:${target.url || ''}`) : [];
      const pages = Array.isArray(targets)
        ? targets.filter((target) => target.type === 'page' && target.webSocketDebuggerUrl)
        : [];
      lastProbes = [];
      for (const page of pages) {
        try {
                                                                               
                                                                                
                                                         
          const probe = await evaluateAtTarget(page.webSocketDebuggerUrl,
            `({ href: location.href, hasApi: !!window.api, hasStore: !!window.api?.store?.get, hasWorkflow: !!window.api?.workflow?.listInterrupted })`, 2500);
          lastProbes.push(probe);
          if (probe?.hasStore && probe?.hasWorkflow) return page.webSocketDebuggerUrl;
        } catch (error) {
          lastProbes.push({ url: page.url || '', error: error instanceof Error ? error.message : String(error) });
        }
      }
    } catch {}
    await sleep(250);
  }
  throw new Error(`${tag} Apex renderer API did not appear on ${port}; targets=${JSON.stringify(lastTargets)}; logs: ${devLog(tag).slice(-5000)}`);
}

async function closeBrowserOverCdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('CDP close websocket open timeout')), 5000);
    ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP close websocket failed')); }, { once: true });
  });
  try {
    ws.send(JSON.stringify({ id: 1, method: 'Browser.close', params: {} }));
                                                                                
                                                                                
    await Promise.race([
      new Promise((resolve) => ws.addEventListener('close', resolve, { once: true })),
      new Promise((resolve) => ws.addEventListener('message', resolve, { once: true })),
      sleep(2000),
    ]);
  } finally { try { ws.close(); } catch {} }
}

async function waitForBoot(child, tag, cdpPort) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
                                                                                 
                                                                                 
                                                                                   
    if (devLog(tag).includes('[boot] gotLock=true')) return await waitForAppCdp(cdpPort, child, tag);
    if (child.exitCode !== null) {
      throw new Error(`${tag} dev launcher exited ${child.exitCode}; logs: ${devLog(tag).slice(-5000)}`);
    }
    await sleep(250);
  }
  throw new Error(`${tag} boot timeout; logs: ${devLog(tag).slice(-5000)}`);
}

function writeCrashWal() {
                                                                                 
                                         
  const wal = path.join(userData, 'sessions', `${sessionId}.jsonl.wal`);
  const walFd = fs.openSync(wal, 'a');
  try {
    fs.writeSync(walFd, JSON.stringify({ i: 1, m: { id: 'm1', role: 'assistant', content: 'durable tail', ts: 2 } }) + '\n');
    fs.fsyncSync(walFd);
  } finally { fs.closeSync(walFd); }
}

function writeCrashState() {
  const partial = path.join(userData, 'subagent-output', `${jobId}.partial.md`);
  fs.writeFileSync(partial, 'partial worker output before abrupt termination');
  const worker = {
    version: 1,
    jobId,
    agentId: 'wf-crashprobe',
    title: 'Crash probe worker',
    agentType: 'subagent',
    parentSessionId: sessionId,
    model: 'gpt-5.6-sol',
    provider: 'openai',
    effort: 'xhigh',
    permissionMode: 'default',
    prompt: 'Continue the deterministic crash probe.',
    opts: { effort: 'xhigh', enableTools: true },
    maxChars: 200000,
    startedAt: Date.now() - 1000,
    lastProgressAt: Date.now(),
    checkpointPath: partial,
    partialPreview: 'partial worker output before abrupt termination',
    status: 'running',
    updatedAt: Date.now(),
  };
  const recovery = path.join(userData, 'subagent-interrupted.json');
  const tmp = `${recovery}.${process.pid}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeSync(fd, JSON.stringify({ version: 1, savedAt: Date.now(), jobs: [worker] }));
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, recovery);

                                                                              
                                                                                    
                                           
  dummy = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], {
    windowsHide: true,
    detached: process.platform !== 'win32',
    stdio: 'ignore',
  });
  fs.writeFileSync(path.join(userData, '.apex-children.json'), JSON.stringify([
    { pid: dummy.pid, startedAt: Date.now(), kind: 'bg' },
  ]));
}

async function main() {
  if (process.platform !== 'win32') throw new Error('this deterministic probe currently targets the Windows crash/restart contract');
  if (!fs.existsSync(devExe)) throw new Error(`fresh packaged DEV executable missing: ${devExe}`);
  need(isWithin(probeRoot, userData) && isWithin(probeRoot, codexFixtureHome),
    'synthetic Codex source and userData must stay inside the throwaway probe root');
  seed();

  const [cdp1, cdp2] = await Promise.all([freePort(), freePort()]);

  const first = startDev(cdp1, 'boot1');
  const boot1StartedAt = Date.now();
  console.log(`  probe: userData=${userData}`);
  console.log(`  boot1: apexDevPid=${first.pid} cdpPort=${cdp1}`);
  await waitForBoot(first, 'boot1', cdp1);
  const boot1ReadyMs = Date.now() - boot1StartedAt;
  need(boot1ReadyMs < 15_000, `first packaged renderer/preload was not ready within 15s (got ${boot1ReadyMs}ms)`);
  const apexCodexHome = path.join(userData, 'codex-home');
  const apexCodexStatsAtReady = treeStats(apexCodexHome);
  const allowedCodexTopLevel = new Set(['config.toml', 'AGENTS.md', 'skills', 'rules', 'agents', 'codex-home-migration-v2.json']);
  const codexTopLevel = fs.readdirSync(apexCodexHome, { withFileTypes: true }).map((entry) => entry.name);
  const disallowedCodexTopLevel = codexTopLevel.filter((name) => !allowedCodexTopLevel.has(name));
  const migratedAuthFile = path.join(apexCodexHome, 'auth.json');
  need(!fs.existsSync(migratedAuthFile), 'bounded eager migration copied the synthetic auth decoy');
  need(read(path.join(apexCodexHome, 'config.toml')) === read(path.join(codexFixtureHome, 'config.toml')),
    'bounded eager migration did not copy the synthetic config.toml exactly');
  need(read(path.join(apexCodexHome, 'AGENTS.md')) === read(path.join(codexFixtureHome, 'AGENTS.md')),
    'bounded eager migration did not copy the synthetic AGENTS.md exactly');
  need(disallowedCodexTopLevel.length === 0,
    `Codex migration copied disallowed bulk top-level entries: ${disallowedCodexTopLevel.join(',')}`);
  need(crashDumps().length === 0, 'first packaged boot created a Crashpad dump');
  await sleep(1500);
  writeCrashState();
  need(alive(dummy.pid), 'dummy orphan precondition failed: child was not alive before the crash');

                                                                                  
                                                                                      
  killOwnedDevTree(first);
  await sleep(1500);
  need(!fs.existsSync(path.join(userData, 'clean-exit.flag')), 'abrupt dev death incorrectly left clean-exit.flag');
  need(alive(dummy.pid), 'dummy was not orphaned across the abrupt dev death (invalid reaper precondition)');
                                                                              
                                                                               
                                                                                 
  writeCrashWal();

  const second = startDev(cdp2, 'boot2');
  const boot2StartedAt = Date.now();
  console.log(`  boot2: apexDevPid=${second.pid} cdpPort=${cdp2}`);
  const boot2Ws = await waitForBoot(second, 'boot2', cdp2);
  const boot2ReadyMs = Date.now() - boot2StartedAt;
  need(boot2ReadyMs < 15_000, `second packaged renderer/preload was not ready within 15s (got ${boot2ReadyMs}ms)`);
  const orphanUntil = Date.now() + 20_000;
  while (alive(dummy.pid) && Date.now() < orphanUntil) await sleep(100);

                                                                              
                                                                                   
  const hydrated = await evaluateAtTarget(boot2Ws, `(async () => {
    const [store, recovery] = await Promise.all([
      window.api.store.get(),
      window.api.workflow.listInterrupted({ parentSessionId: ${JSON.stringify(sessionId)} }),
    ]);
    const session = (store.sessions || []).find((row) => row.id === ${JSON.stringify(sessionId)});
    return {
      ids: (session?.messages || []).map((message) => message.id),
      tail: session?.messages?.at(-1)?.content,
      interrupted: (recovery?.jobs || []).filter((row) => row.jobId === ${JSON.stringify(jobId)}),
    };
  })()`);

  const persisted = JSON.parse(read(path.join(userData, 'subagent-interrupted.json')) || '{}');
  const rows = Array.isArray(persisted.jobs) ? persisted.jobs.filter((row) => row?.jobId === jobId) : [];
  need(rows.length === 1, `interrupted recovery expected exactly one ${jobId} row, got ${rows.length}`);
  need(rows[0]?.status === 'interrupted', `running worker did not hydrate as interrupted (got ${rows[0]?.status || 'missing'})`);
  need(rows[0]?.checkpointPath && fs.existsSync(rows[0].checkpointPath), 'interrupted worker checkpoint was not preserved');
  need(Array.isArray(hydrated?.interrupted) && hydrated.interrupted.length === 1,
    `workflow IPC expected exactly one visible ${jobId} row, got ${hydrated?.interrupted?.length ?? 'missing'}`);
  need(hydrated?.interrupted?.[0]?.status === 'interrupted' && hydrated?.interrupted?.[0]?.hasCheckpoint === true,
    `workflow IPC did not expose an interrupted resumable checkpoint (${JSON.stringify(hydrated?.interrupted)})`);

  const boot2Log = read(path.join(userData, 'boot2.out.log')) + read(path.join(userData, 'boot2.err.log'));
  const replayedSession = read(path.join(userData, 'sessions', `${sessionId}.jsonl`));
  need(Array.isArray(hydrated?.ids) && hydrated.ids.join(',') === 'm0,m1' && hydrated.tail === 'durable tail',
    `explicit store:get did not hydrate the contiguous WAL tail (${JSON.stringify(hydrated)})`);
  need(!alive(dummy.pid), `boot reaper left orphan pid ${dummy.pid} alive`);
  need(boot2Log.includes(`reaped orphaned bg child pid=${dummy.pid}`), 'boot log did not record the orphan reap');
  need(devLog('boot1').includes('[boot] gotLock=true') && devLog('boot2').includes('[boot] gotLock=true'),
    'expected two independently confirmed isolated Electron boots');
  need(crashDumps().length === 0, 'packaged crash/restart cycle created a Crashpad dump');

                                                                                 
                                                                                 
                                                                               
  need(!fs.existsSync(path.join(userData, 'clean-exit.flag')), 'running second boot manufactured a premature clean-exit marker');
  await closeBrowserOverCdp(boot2Ws);
  const cleanUntil = Date.now() + 10_000;
  while (!fs.existsSync(path.join(userData, 'clean-exit.flag')) && Date.now() < cleanUntil) await sleep(100);
  const cleanExitValue = read(path.join(userData, 'clean-exit.flag')).trim();
  need(/^\d{10,}$/.test(cleanExitValue), `graceful second boot did not write a truthful clean-exit timestamp (got ${JSON.stringify(cleanExitValue)})`);
  need(!fs.existsSync(migratedAuthFile), 'customization slices or restart imported the synthetic auth decoy');
  need(read(path.join(codexFixtureHome, 'auth.json')) === codexAuthDecoy,
    'continuity run modified the synthetic source auth decoy');

  if (failures.length) {
    console.error('check-dev-crash-restart-continuity: FAIL');
    for (const failure of failures) console.error('  - ' + failure);
    console.error('  boot2 log tail: ' + boot2Log.slice(-2000).replace(/\s+/g, ' '));
    console.error('  session jsonl: ' + replayedSession.slice(-1000).replace(/\s+/g, ' '));
    process.exitCode = 1;
  } else {
    console.log('check-dev-crash-restart-continuity: OK');
    console.log('  abrupt dev death: clean-exit marker absent');
    console.log(`  boot: preload ready in ${boot1ReadyMs}ms / ${boot2ReadyMs}ms; no E06D or dump`);
    console.log(`  Codex: synthetic config ready; auth decoy stayed source-only; destination-at-ready=${apexCodexStatsAtReady.bytes}B`);
    console.log('  session: explicit renderer store:get hydrated the WAL tail');
    console.log('  worker: running -> exactly one interrupted row; checkpoint preserved');
    console.log('  child: recorded orphan reaped on next boot');
    console.log('  clean exit: absent while running; timestamp written by graceful second quit');
    if (receiptPath) {
      const transactionsRoot = path.resolve(root, 'release', 'staged', 'transactions');
      const relativeReceipt = path.relative(transactionsRoot, receiptPath);
      if (!relativeReceipt || relativeReceipt.startsWith('..') || path.isAbsolute(relativeReceipt)) {
        throw new Error(`crash continuity receipt escapes immutable transactions root: ${receiptPath}`);
      }
      const receipt = {
        schemaVersion: 'crash_restart_continuity_v1',
        ok: true,
        artifactDigest: expectedArtifactDigest,
        ...(expectedManifestArtifactSha256
          ? { manifestArtifactSha256: expectedManifestArtifactSha256 }
          : {}),
        channel: probeChannel,
        checks: ['wal-tail', 'interrupted-worker', 'orphan-reap', 'abrupt-marker', 'graceful-marker'],
        createdAtCdt: new Intl.DateTimeFormat('en-CA', {
          timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
        }).format(new Date()).replace(', ', 'T') + ' CDT',
      };
      fs.mkdirSync(path.dirname(receiptPath), { recursive: true });
      const temp = `${receiptPath}.${process.pid}.tmp`;
      const fd = fs.openSync(temp, 'w');
      try {
        fs.writeSync(fd, JSON.stringify(receipt, null, 2) + '\n');
        fs.fsyncSync(fd);
      } finally { fs.closeSync(fd); }
      fs.renameSync(temp, receiptPath);
    }
  }
}

try {
  await main();
} catch (error) {
  console.error('check-dev-crash-restart-continuity: ERROR');
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exitCode = 1;
} finally {
  for (const child of started) {
    if (!child?.pid || child.exitCode !== null) continue;
    try { killOwnedDevTree(child); } catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
  }
  if (dummy?.pid && alive(dummy.pid)) killTree(dummy.pid);
  await sleep(500);
  try { fs.rmSync(probeRoot, { recursive: true, force: true }); } catch {}
}
