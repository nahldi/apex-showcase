                                     
  
                                                                            
                                                                                
                                                                              
                                                                             
                                               

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveDevArtifact } from './dev-package-artifact.mjs';
import { captureProcessIdentity, killOwnedProcessTree, sameProcessIdentity } from './lib/owned-process.mjs';
import {
  captureDevArtifactSourceBinding,
  devArtifactMatchesCandidate,
} from './lib/dev-artifact-freshness.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let artifact = resolveDevArtifact(root, { strictPointer: true });
let devExe = artifact.executablePath;
const outputDir = path.join(root, '.apex-artifacts', 'stress');
const receiptPath = path.join(outputDir, 'packaged-runtime-stress.json');
const probeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-packaged-stress-'));
const userData = path.join(probeRoot, 'userData');
const stdoutPath = path.join(probeRoot, 'apex-dev.out.log');
const stderrPath = path.join(probeRoot, 'apex-dev.err.log');
const sessionCount = 12;
const tabsPerSession = 6;
const workerCount = 16;
const switchCycles = 3;
const guestsPerPane = 3;
const maxWebviews = 3 * guestsPerPane;
                                                                          
                                                                            
                                                                              
                                                 



const totalSystemBytes = os.totalmem();
const limits = {
  workingSetBytes: Math.max(2_500 * 1024 * 1024, Math.floor(totalSystemBytes * 0.15)),
  finalWorkingSetGrowthBytes: 384 * 1024 * 1024,
  handleCount: 25_000,
  finalHandleGrowth: 2_500,
  processCount: 48,
  diskBytes: 256 * 1024 * 1024,
  initialDiskGrowthBytes: 80 * 1024 * 1024,
  steadyDiskGrowthBytes: 8 * 1024 * 1024,
  gracefulExitMs: 45_000,
};

const receipt = {
  schemaVersion: 1,
  startedAt: new Date().toISOString(),
  ok: false,
  artifact: {
    source: artifact.source,
    path: artifact.artifactPath,
    executable: devExe,
    sourceCommit: artifact.pointer?.sourceCommit || null,
    sha256: null,
  },
  fixture: { sessionCount, tabsPerSession, workerCount, switchCycles, guestsPerPane, maxWebviews },
  limits,
  package: {},
  metrics: [],
  guards: [],
  failures: [],
  cleanup: {},
};

let child = null;
let childIdentity = null;
let cdp = null;
let stdoutFd = null;
let stderrFd = null;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fail = (message) => receipt.failures.push(String(message));
const need = (condition, message) => { if (!condition) fail(message); };
const normalizePath = (value) => path.resolve(String(value || '')).replaceAll('\\', '/').toLowerCase();

function headCommit() {
  return String(execFileSync('git', ['rev-parse', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
  })).trim();
}

function assessDevArtifact(sourceCommit) {
  const candidate = captureDevArtifactSourceBinding(root);
  const commitMatches = artifact.pointer?.sourceCommit === sourceCommit;
  const bindingMatches = devArtifactMatchesCandidate(artifact.pointer, candidate);
  return {
    stale: !commitMatches || !bindingMatches,
    reason: !commitMatches ? 'commit-drift' : bindingMatches ? 'exact-source-binding' : 'source-binding-drift',
    candidate,
  };
}

function recordFreshness(assessment, rebuilt) {
  receipt.artifact.freshness = {
    stale: assessment.stale,
    reason: assessment.reason,
    rebuilt,
    sourceBinding: assessment.candidate,
  };
}

function ensureCurrentDevArtifact() {
  const sourceCommit = headCommit();
  const assessment = assessDevArtifact(sourceCommit);
  recordFreshness(assessment, false);
  if (!assessment.stale) return;
  const existingPids = exactDevPids();
  if (existingPids.length > 0) {
    throw new Error(`cannot refresh stale Dev artifact while exact-image process is live: ${existingPids.join(',')}`);
  }
  console.log(`packaged stress: refreshing stale Dev artifact ${artifact.pointer?.sourceCommit || 'unknown'} -> ${sourceCommit} (${assessment.reason})`);
  const packaged = spawnSync('cmd.exe', ['/d', '/s', '/c', 'npm.cmd run internal:package-dev'], {
    cwd: root,
    stdio: 'inherit',
    windowsHide: true,
    timeout: 600_000,
  });
  if (packaged.error || packaged.status !== 0) {
    throw new Error(`current Dev artifact package failed: ${packaged.error?.message || `exit ${packaged.status}`}`);
  }
  artifact = resolveDevArtifact(root, { strictPointer: true });
  devExe = artifact.executablePath;
  if (artifact.pointer?.sourceCommit !== sourceCommit) {
    throw new Error(`refreshed Dev artifact source mismatch: ${artifact.pointer?.sourceCommit || 'missing'} != ${sourceCommit}`);
  }
  const refreshed = assessDevArtifact(sourceCommit);
  recordFreshness(refreshed, true);
  if (refreshed.stale) {
    throw new Error(`refreshed Dev artifact is still stale (${refreshed.reason})`);
  }
  receipt.artifact.source = artifact.source;
  receipt.artifact.path = artifact.artifactPath;
  receipt.artifact.executable = devExe;
  receipt.artifact.sourceCommit = artifact.pointer.sourceCommit;
}

const mainSource = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
need(
  /const admittedBeforeQuitClose = !sessionPersistenceQuitting;[\s\S]{0,240}storeSetCommitTail\.then\(async \(\) => \{[\s\S]{0,160}if \(!admittedBeforeQuitClose\) \{[\s\S]{0,160}return \{ ok: true, durable: true, skipped: 'quit-closed' as const \};/.test(mainSource),
  'store:set must snapshot admission before its ordered durable quit no-op receipt',
);

function sha256(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    for (;;) {
      const read = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!read) break;
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function atomicWriteJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  const fd = fs.openSync(temp, 'w');
  try {
    fs.writeSync(fd, JSON.stringify(value, null, 2) + '\n');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temp, file);
}

function treeStats(dir) {
  let files = 0;
  let bytes = 0;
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
        else if (stat.isFile()) { files += 1; bytes += stat.size; }
      } catch {}
    }
  }
  return { files, bytes };
}

function topLevelTreeStats(dir) {
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  return entries.slice(0, 256).map((entry) => {
    const full = path.join(dir, entry.name);
    try {
      const stat = fs.lstatSync(full);
      if (stat.isSymbolicLink()) return null;
      if (stat.isDirectory()) return { name: entry.name, ...treeStats(full) };
      if (stat.isFile()) return { name: entry.name, files: 1, bytes: stat.size };
    } catch {}
    return null;
  }).filter(Boolean).sort((left, right) => right.bytes - left.bytes).slice(0, 32);
}

function crashDumps(dir) {
  const found = [];
  const stack = [path.join(dir, 'Crashpad')];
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
}

function exactDevPids() {
  if (process.platform !== 'win32') return [];
  const script = [
    '$expected = [IO.Path]::GetFullPath($env:APEX_STRESS_EXE)',
    '$rows = Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -and ([IO.Path]::GetFullPath($_.ExecutablePath) -ieq $expected) }',
    '@($rows | ForEach-Object { [int]$_.ProcessId }) | ConvertTo-Json -Compress',
  ].join('; ');
  const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15_000,
    env: { ...process.env, APEX_STRESS_EXE: devExe },
  }).trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed.map(Number) : [Number(parsed)];
}

function killSpawnedChildTreeWithoutIdentity(spawned, label) {
  if (!spawned?.pid || spawned.exitCode !== null || spawned.signalCode !== null) return { skipped: true };
  if (process.platform === 'win32') {
    const result = spawnSync('taskkill.exe', ['/PID', String(spawned.pid), '/T', '/F'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15_000,
    });
    let stillAlive = true;
    try { process.kill(spawned.pid, 0); } catch { stillAlive = false; }
    if (result.error || (result.status !== 0 && stillAlive)) {
      throw new Error(`${label} fallback tree cleanup failed: ${result.error?.message || result.stderr || result.stdout || `exit ${result.status}`}`);
    }
    return { pid: spawned.pid, method: 'taskkill-tree', status: result.status };
  }
  try { process.kill(-spawned.pid, 'SIGKILL'); }
  catch (error) {
    let stillAlive = true;
    try { process.kill(spawned.pid, 0); } catch { stillAlive = false; }
    if (stillAlive) throw new Error(`${label} fallback process-group cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return { pid: spawned.pid, method: 'process-group-sigkill' };
}

function ownedProcessMetrics(rootPid) {
  if (process.platform !== 'win32') throw new Error('packaged runtime process metrics currently require Windows');
  const script = [
    '$root = [int]$env:APEX_STRESS_PID',
    '$all = @(Get-CimInstance Win32_Process)',
    '$rootRow = $all | Where-Object { [int]$_.ProcessId -eq $root } | Select-Object -First 1',
    'if ($null -eq $rootRow) { @() | ConvertTo-Json -Compress; exit 0 }',
    '$rootCreated = $rootRow.CreationDate',
    '$ids = New-Object "System.Collections.Generic.HashSet[int]"',
    '[void]$ids.Add($root)',
    'do {',
    '  $changed = $false',
    '  foreach ($row in $all) {',
    '    if ($row.CreationDate -ge $rootCreated -and $ids.Contains([int]$row.ParentProcessId) -and $ids.Add([int]$row.ProcessId)) { $changed = $true }',
    '  }',
    '} while ($changed)',
    '$result = @()',
    'foreach ($id in $ids) {',
    '  $p = Get-Process -Id $id -ErrorAction SilentlyContinue',
    '  if ($null -ne $p) {',
    '    $result += [PSCustomObject]@{ pid = [int]$p.Id; name = [string]$p.ProcessName; workingSet = [int64]$p.WorkingSet64; handles = [int]$p.HandleCount }',
    '  }',
    '}',
    '@($result) | ConvertTo-Json -Compress',
  ].join('\n');
  const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 20_000,
    env: { ...process.env, APEX_STRESS_PID: String(rootPid) },
  }).trim();
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  return Array.isArray(parsed) ? parsed : [parsed];
}

function sampleMetrics(label, dom = null) {
  const processes = ownedProcessMetrics(child.pid);
  const disk = treeStats(userData);
  const row = {
    label,
    at: new Date().toISOString(),
    processCount: processes.length,
    workingSetBytes: processes.reduce((sum, item) => sum + Number(item.workingSet || 0), 0),
    handles: processes.reduce((sum, item) => sum + Number(item.handles || 0), 0),
    pids: processes.map((item) => Number(item.pid)),
    diskFiles: disk.files,
    diskBytes: disk.bytes,
    diskTopLevel: topLevelTreeStats(userData),
    ...(dom ? { dom } : {}),
  };
  receipt.metrics.push(row);
  return row;
}

function seedFixture() {
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(path.join(userData, 'subagent-output'), { recursive: true });
  const now = Date.now();
  const sessions = [];
  for (let index = 0; index < sessionCount; index += 1) {
    const id = `stress-s${String(index).padStart(2, '0')}`;
    const previewTabs = Array.from({ length: tabsPerSession }, (_, tabIndex) => {
      const body = `<html><body style="font-family:sans-serif;background:#171411;color:#eee"><h1>${id} tab ${tabIndex}</h1><input value="retained-${id}-${tabIndex}"><div>${'x'.repeat(2048)}</div></body></html>`;
      return `data:text/html;charset=utf-8,${encodeURIComponent(body)}`;
    });
    const messages = Array.from({ length: 40 }, (_, messageIndex) => ({
      id: `${id}-m${messageIndex}`,
      role: messageIndex % 2 === 0 ? 'user' : 'assistant',
      content: `${id} stress message ${messageIndex} ${'y'.repeat(256)}`,
      ts: now - (40 - messageIndex) * 1000,
    }));
    sessions.push({
      id,
      cliSessionId: `cli-${id}`,
      cwd: root,
      originCwd: root,
      title: `Stress session ${index + 1}`,
      titleSource: 'auto',
      model: index % 2 ? 'gpt-5.6-sol' : 'claude-opus-4-8',
      provider: index % 2 ? 'openai' : 'claude',
      effort: 'high',
      permissionMode: 'default',
      isArchived: false,
      toolsEnabled: true,
      previewTabs,
      previewUrl: previewTabs[0],
      messages,
      createdAt: now - 60_000,
      updatedAt: now,
      lastActivityAt: now,
    });
  }
  fs.writeFileSync(path.join(userData, 'store.json'), JSON.stringify({
    sessions,
    activeId: sessions[0].id,
  }));
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({
    onboardingDismissed: true,
    minimizeToTrayOnClose: false,
  }));

  const jobs = [];
  for (let index = 0; index < workerCount; index += 1) {
    const jobId = `stress-worker-${String(index).padStart(2, '0')}`;
    const checkpointPath = path.join(userData, 'subagent-output', `${jobId}.partial.md`);
    fs.writeFileSync(checkpointPath, `durable partial output for ${jobId}`);
    jobs.push({
      version: 1,
      jobId,
      agentId: `wf-${jobId}`,
      title: `Stress worker ${index + 1}`,
      agentType: 'subagent',
      parentSessionId: sessions[index % sessions.length].id,
      model: 'gpt-5.6-sol',
      provider: 'openai',
      effort: 'high',
      permissionMode: 'default',
      prompt: 'Continue the deterministic packaged stress fixture.',
      opts: { effort: 'high', enableTools: true },
      maxChars: 200000,
      startedAt: now - 10_000,
      lastProgressAt: now - 1_000,
      checkpointPath,
      partialPreview: `durable partial output for ${jobId}`,
      status: 'running',
      updatedAt: now,
    });
  }
  fs.writeFileSync(path.join(userData, 'subagent-interrupted.json'), JSON.stringify({ version: 1, savedAt: now, jobs }));
}

function freePort() {
  const probe = spawnSync(process.execPath, ['-e', [
    "const n=require('net').createServer();",
    "n.listen(0,'127.0.0.1',()=>{console.log(n.address().port);n.close()})",
  ].join('')], { encoding: 'utf8', windowsHide: true, timeout: 10_000 });
  if (probe.status !== 0) throw new Error(`free-port probe failed: ${probe.stderr || `exit ${probe.status}`}`);
  const port = Number(String(probe.stdout || '').trim());
  if (!Number.isSafeInteger(port) || port <= 0) throw new Error(`free-port probe returned ${JSON.stringify(probe.stdout)}`);
  return port;
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.consoleErrors = [];
    ws.addEventListener('message', (event) => void this.onMessage(event));
    ws.addEventListener('close', () => this.rejectAll(new Error('CDP socket closed')));
    ws.addEventListener('error', () => this.rejectAll(new Error('CDP socket error')));
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('CDP websocket open timeout')), 5000);
      ws.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP websocket failed')); }, { once: true });
    });
    return new CdpClient(ws);
  }

  async onMessage(event) {
    const text = typeof event.data === 'string' ? event.data : await event.data.text();
    let message;
    try { message = JSON.parse(text); } catch { return; }
    if (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error') {
      const frame = message.params.stackTrace?.callFrames?.[0];
      const location = frame?.url ? ` @ ${frame.url}:${Number(frame.lineNumber || 0) + 1}` : '';
      this.consoleErrors.push((message.params.args || []).map((arg) => arg.value || arg.description || '').join(' ') + location);
    }
    if (message.method === 'Log.entryAdded' && message.params?.entry?.level === 'error') {
      const entry = message.params.entry;
      const location = entry.url ? ` @ ${entry.url}:${Number(entry.lineNumber || 0) + 1}` : '';
      this.consoleErrors.push(String(entry.text || 'renderer log error') + location);
    }
    if (!message.id) return;
    const pending = this.pending.get(message.id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(message.id);
    if (message.error) pending.reject(new Error(message.error.message || JSON.stringify(message.error)));
    else pending.resolve(message.result);
  }

  rejectAll(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  send(method, params = {}, timeoutMs = 15_000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  close() { try { this.ws.close(); } catch {} }
}

async function evaluate(expression, timeoutMs = 20_000) {
  const response = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, timeoutMs);
  if (response?.exceptionDetails) {
    throw new Error(response.exceptionDetails.exception?.description || response.exceptionDetails.text || 'Runtime.evaluate failed');
  }
  return response?.result?.value;
}

async function activateSessionTabs(sessionId) {
  await evaluate(`window.dispatchEvent(new CustomEvent('cab:focus-session', { detail: ${JSON.stringify(sessionId)} })); true`);
  await sleep(500);
  return await evaluate(`(async () => {
    const sessionId = ${JSON.stringify(sessionId)};
    const deadline = Date.now() + 10000;
    let owner = null;
    while (Date.now() < deadline && !owner) {
      owner = [...document.querySelectorAll('[data-motion-session-id]')]
        .find((node) => node.getAttribute('data-motion-session-id') === sessionId && node.getAttribute('aria-hidden') === 'false');
      if (!owner) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    if (!owner) throw new Error('active browser owner not found for ' + sessionId);
    const strip = owner.querySelector('[role="tablist"][aria-label="Open browser tabs"]');
    const tabs = [...(strip?.querySelectorAll('[role="tab"]') || [])];
    for (const tab of tabs) {
      tab.click();
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return { tabButtons: tabs.length, webviews: document.querySelectorAll('webview').length };
  })()`, 20_000);
}

async function connectRenderer(port) {
  const deadline = Date.now() + 60_000;
  let lastError = null;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Apex Dev exited before renderer readiness with code ${child.exitCode}`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(1500) });
      const targets = await response.json();
      for (const target of targets) {
        if (target.type !== 'page' || !target.webSocketDebuggerUrl) continue;
        let candidate = null;
        try {
          candidate = await CdpClient.connect(target.webSocketDebuggerUrl);
          const hasApi = await candidate.send('Runtime.evaluate', { expression: '!!window.api', returnByValue: true }, 3000);
          if (hasApi?.result?.value) return candidate;
        } catch (error) {
          lastError = error;
        }
        candidate?.close();
      }
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw new Error(`Apex Dev renderer did not become ready${lastError ? `: ${lastError.message}` : ''}`);
}

async function waitForExit(timeoutMs) {
  if (!child || child.exitCode !== null) return true;
  return await new Promise((resolve) => {
    const timer = setTimeout(() => { child.off('exit', onExit); resolve(false); }, timeoutMs);
    const onExit = () => { clearTimeout(timer); resolve(true); };
    child.once('exit', onExit);
  });
}

function runGuard(label, relativeScript, timeoutMs = 120_000) {
  const result = spawnSync(process.execPath, [path.join(root, relativeScript)], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: timeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });
  const entry = {
    label,
    script: relativeScript,
    exitCode: result.status,
    signal: result.signal || null,
    stdoutTail: String(result.stdout || '').slice(-4000),
    stderrTail: String(result.stderr || '').slice(-4000),
  };
  receipt.guards.push(entry);
  need(result.status === 0, `${label} failed: ${entry.stderrTail || entry.stdoutTail || `exit ${result.status}`}`);
}

async function runPackagedStress() {
  if (process.platform !== 'win32') throw new Error('packaged runtime stress currently targets Windows');
  if (!fs.existsSync(devExe)) throw new Error(`Apex Dev executable missing: ${devExe}`);
  const beforePids = exactDevPids();
  need(beforePids.length === 0, `refusing duplicate Apex Dev launch; exact-image pids already running: ${beforePids.join(',')}`);
  if (beforePids.length) return;

  seedFixture();
  const port = freePort();
  stdoutFd = fs.openSync(stdoutPath, 'a');
  stderrFd = fs.openSync(stderrPath, 'a');
  child = spawn(devExe, [`--remote-debugging-port=${port}`, '--no-first-run'], {
    cwd: path.dirname(devExe),
    detached: process.platform !== 'win32',
    windowsHide: true,
    stdio: ['ignore', stdoutFd, stderrFd],
    env: {
      ...process.env,
      CAB_APP_CHANNEL: 'dev',
      APEX_PACKAGED_SMOKE: '1',
      APEX_TEST_BACKGROUND: '1',
      APEX_USER_DATA_DIR: userData,
    },
  });
  child.once('exit', () => {
    try { if (stdoutFd !== null) fs.closeSync(stdoutFd); } catch {}
    try { if (stderrFd !== null) fs.closeSync(stderrFd); } catch {}
    stdoutFd = null;
    stderrFd = null;
  });
  childIdentity = captureProcessIdentity(child.pid);
  if (!childIdentity) {
    receipt.cleanup.identityFailureKill = killSpawnedChildTreeWithoutIdentity(child, 'Apex Dev');
    throw new Error('could not capture Apex Dev process identity; spawned tree was reaped');
  }
  need(normalizePath(childIdentity.executable) === normalizePath(devExe),
    `spawned process image mismatch: ${childIdentity.executable || 'missing'}`);

  cdp = await connectRenderer(port);
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');
  const ready = await evaluate(`(async () => {
    const deadline = Date.now() + 45000;
    let last = { sessions: -1, interrupted: -1, webviews: -1, storeError: null, workflowError: null };
    while (Date.now() < deadline) {
      let store = { sessions: [] };
      let interrupted = { jobs: [] };
      let storeError = null;
      let workflowError = null;
      try { store = await window.api.store.get(); } catch (error) { storeError = error?.message || String(error); }
      try { interrupted = await window.api.workflow.listInterrupted({}); } catch (error) { workflowError = error?.message || String(error); }
      const webviews = document.querySelectorAll('webview').length;
      last = { sessions: (store.sessions || []).length, interrupted: (interrupted.jobs || []).length, webviews, storeError, workflowError };
      if ((store.sessions || []).length === ${sessionCount} && (interrupted.jobs || []).length === ${workerCount} && webviews >= 1) {
        return { ...last, timedOut: false };
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return { ...last, timedOut: true };
  })()`, 60_000);
  receipt.package.ready = ready;
  need(ready.sessions === sessionCount, `expected ${sessionCount} hydrated sessions, got ${ready.sessions}${ready.storeError ? ` (${ready.storeError})` : ''}`);
  need(ready.interrupted === workerCount, `expected ${workerCount} interrupted workers, got ${ready.interrupted}${ready.workflowError ? ` (${ready.workflowError})` : ''}`);
  need(ready.webviews >= 1, `expected at least one mounted webview, got ${ready.webviews}`);
  if (ready.timedOut) return;

  for (const index of [0, 1, 2]) {
    const activated = await activateSessionTabs(`stress-s${String(index).padStart(2, '0')}`);
    need(activated.tabButtons === tabsPerSession, `warmup session ${index} exposed ${activated.tabButtons} tabs instead of ${tabsPerSession}`);
  }
  await sleep(1500);
  const baselineDom = await evaluate(`(() => {
    const webviews = [...document.querySelectorAll('webview')];
    const owners = [...new Set(webviews.map((node) => node.closest('[data-motion-session-id]')?.getAttribute('data-motion-session-id')).filter(Boolean))];
    return { webviews: webviews.length, warmSessions: owners.length, owners };
  })()`);
  const baseline = sampleMetrics('baseline-warm-pool', baselineDom);

  for (let cycle = 0; cycle < switchCycles; cycle += 1) {
    for (let index = 0; index < sessionCount; index += 1) {
      const sessionId = `stress-s${String(index).padStart(2, '0')}`;
      const activated = await activateSessionTabs(sessionId);
      need(activated.tabButtons === tabsPerSession, `cycle ${cycle + 1} session ${sessionId} exposed ${activated.tabButtons} tabs instead of ${tabsPerSession}`);
    }
    await sleep(1000);
    const dom = await evaluate(`(() => {
      const webviews = [...document.querySelectorAll('webview')];
      const owners = [...new Set(webviews.map((node) => node.closest('[data-motion-session-id]')?.getAttribute('data-motion-session-id')).filter(Boolean))];
      const active = document.querySelector('[data-motion-session-id]:not([aria-hidden="true"])')?.getAttribute('data-motion-session-id') || null;
      return { webviews: webviews.length, warmSessions: owners.length, owners, active };
    })()`);
    const row = sampleMetrics(`cycle-${cycle + 1}`, dom);
    need(dom.webviews <= maxWebviews, `cycle ${cycle + 1} mounted ${dom.webviews} webviews above cap ${maxWebviews}`);
    need(dom.warmSessions <= 3, `cycle ${cycle + 1} retained ${dom.warmSessions} warm browser sessions above cap 3`);
    need(row.processCount <= limits.processCount, `cycle ${cycle + 1} process count ${row.processCount} exceeds ${limits.processCount}`);
    need(row.workingSetBytes <= limits.workingSetBytes, `cycle ${cycle + 1} working set ${row.workingSetBytes} exceeds ${limits.workingSetBytes}`);
    need(row.handles <= limits.handleCount, `cycle ${cycle + 1} handles ${row.handles} exceeds ${limits.handleCount}`);
  }

  await sleep(2500);
  const finalDom = await evaluate(`(() => ({
    webviews: document.querySelectorAll('webview').length,
    visibleErrors: [...document.querySelectorAll('[role="alert"]')].map((node) => node.textContent || '').filter(Boolean).slice(0, 20),
  }))()`);
  const final = sampleMetrics('final-settled', finalDom);
  const firstCycle = receipt.metrics.find((row) => row.label === 'cycle-1');
  need(final.workingSetBytes - baseline.workingSetBytes <= limits.finalWorkingSetGrowthBytes,
    `final working-set growth ${final.workingSetBytes - baseline.workingSetBytes} exceeds ${limits.finalWorkingSetGrowthBytes}`);
  need(final.handles - baseline.handles <= limits.finalHandleGrowth,
    `final handle growth ${final.handles - baseline.handles} exceeds ${limits.finalHandleGrowth}`);
  need(final.diskBytes <= limits.diskBytes, `userData size ${final.diskBytes} exceeds ${limits.diskBytes}`);
  need(final.diskBytes - baseline.diskBytes <= limits.initialDiskGrowthBytes,
    `initial userData growth ${final.diskBytes - baseline.diskBytes} exceeds ${limits.initialDiskGrowthBytes}`);
  need(firstCycle && final.diskBytes - firstCycle.diskBytes <= limits.steadyDiskGrowthBytes,
    `steady userData growth ${firstCycle ? final.diskBytes - firstCycle.diskBytes : 'missing cycle-1'} exceeds ${limits.steadyDiskGrowthBytes}`);
  need(crashDumps(userData).length === 0, 'packaged session/tab churn produced a Crashpad dump');
  need(cdp.consoleErrors.length === 0, `renderer emitted console errors: ${cdp.consoleErrors.slice(0, 5).join(' | ')}`);
  receipt.package.consoleErrors = cdp.consoleErrors;
  receipt.package.visibleErrors = finalDom.visibleErrors;

                                                                                 
                                                                                
                                                             
  receipt.package.visualReceipt = 'scripts/self-test.mjs';

  const lastProcessIdentities = [...new Set(receipt.metrics.flatMap((row) => row.pids))]
    .map((pid) => captureProcessIdentity(pid))
    .filter(Boolean);
  const quitStartedAt = Date.now();
  try { await cdp.send('Browser.close', {}, 2000); } catch {}
  const exited = await waitForExit(limits.gracefulExitMs);
  receipt.package.gracefulExitMs = Date.now() - quitStartedAt;
  need(exited, `Apex Dev did not exit within ${limits.gracefulExitMs} ms after Browser.close`);
  need(cdp.consoleErrors.length === 0,
    `renderer emitted shutdown console errors: ${cdp.consoleErrors.slice(0, 5).join(' | ')}`);
  receipt.package.consoleErrors = [...cdp.consoleErrors];
  cdp.close();
  cdp = null;
  await sleep(1500);
  const leaked = lastProcessIdentities
    .filter((identity) => sameProcessIdentity(identity, captureProcessIdentity(identity.pid)))
    .map((identity) => identity.pid);
  need(leaked.length === 0, `owned packaged processes survived graceful quit: ${leaked.join(',')}`);
  const afterPids = exactDevPids();
  need(afterPids.length === 0, `exact Apex Dev image remained after graceful quit: ${afterPids.join(',')}`);
  const cleanExit = (() => { try { return fs.readFileSync(path.join(userData, 'clean-exit.flag'), 'utf8').trim(); } catch { return ''; } })();
  need(/^\d{10,}$/.test(cleanExit), `graceful packaged quit did not write a clean-exit timestamp: ${JSON.stringify(cleanExit)}`);
  const stderr = (() => { try { return fs.readFileSync(stderrPath, 'utf8'); } catch { return ''; } })();
  need(!stderr.includes('[s5] migration failed'), 'packaged inline-store migration logged a failure');
  receipt.package.cleanExit = cleanExit;
  receipt.package.exitCode = child.exitCode;
}

async function main() {
  ensureCurrentDevArtifact();
  receipt.artifact.sha256 = sha256(devExe);
  await runPackagedStress();
  if (receipt.failures.length === 0) {
    runGuard('native lifecycle schedules', 'scripts/check-runtime-crash-resilience.mjs');
    runGuard('verifier transport health', 'scripts/check-verifier-transport-health.mjs');
    runGuard('verifier outage aggregation', 'scripts/check-verifier-outage-aggregation.mjs');
    runGuard('verifier unavailable policy', 'scripts/check-verifier-unavailable-policy.mjs');
    runGuard('packaged crash restart continuity', 'scripts/check-dev-crash-restart-continuity.mjs', 180_000);
  }
}

try {
  await main();
} catch (error) {
  fail(error instanceof Error ? error.stack || error.message : String(error));
} finally {
  try { receipt.package.stdoutTail = fs.readFileSync(stdoutPath, 'utf8').slice(-12_000); } catch {}
  try { receipt.package.stderrTail = fs.readFileSync(stderrPath, 'utf8').slice(-12_000); } catch {}
  if (cdp) cdp.close();
  if (childIdentity) {
    const live = captureProcessIdentity(childIdentity.pid);
    if (sameProcessIdentity(childIdentity, live)) {
      try { receipt.cleanup.fallbackKill = killOwnedProcessTree(childIdentity); }
      catch (error) { fail(error instanceof Error ? error.message : String(error)); }
    }
  } else if (child) {
    try { receipt.cleanup.identityFailureKill = killSpawnedChildTreeWithoutIdentity(child, 'Apex Dev'); }
    catch (error) { fail(error instanceof Error ? error.message : String(error)); }
  }
  if (child) {
    const processExitDeadline = Date.now() + 10_000;
    while (Date.now() < processExitDeadline && childIdentity && sameProcessIdentity(childIdentity, captureProcessIdentity(childIdentity.pid))) {
      await sleep(250);
    }
    const ownedRootStillLive = childIdentity && sameProcessIdentity(childIdentity, captureProcessIdentity(childIdentity.pid));
    if (ownedRootStillLive) fail(`owned packaged root remained before temp cleanup: ${childIdentity.pid}`);
  }
  try { if (stdoutFd !== null) fs.closeSync(stdoutFd); } catch {}
  try { if (stderrFd !== null) fs.closeSync(stderrFd); } catch {}
  receipt.cleanup.tempRootRemoved = false;
  try {
    fs.rmSync(probeRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    receipt.cleanup.tempRootRemoved = !fs.existsSync(probeRoot);
  } catch (error) {
    fail(`throwaway stress root cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  receipt.finishedAt = new Date().toISOString();
  receipt.ok = receipt.failures.length === 0;
  atomicWriteJson(receiptPath, receipt);
}

if (!receipt.ok) {
  console.error('check-packaged-runtime-stress: FAIL');
  for (const failure of receipt.failures) console.error(`  - ${failure}`);
  console.error(`  receipt: ${receiptPath}`);
  process.exit(1);
}

const baseline = receipt.metrics.find((row) => row.label === 'baseline-warm-pool');
const final = receipt.metrics.find((row) => row.label === 'final-settled');
console.log('check-packaged-runtime-stress: OK');
console.log(`  fixture: ${sessionCount} sessions, ${sessionCount * tabsPerSession} tab definitions, ${workerCount} interrupted workers, ${switchCycles} switch cycles`);
console.log(`  resources: workingSet ${baseline.workingSetBytes} -> ${final.workingSetBytes}; handles ${baseline.handles} -> ${final.handles}; disk ${baseline.diskBytes} -> ${final.diskBytes}`);
console.log(`  package: ${receipt.artifact.sha256}; cleanExit=${receipt.package.cleanExit}`);
console.log(`  companions: ${receipt.guards.length} passed`);
console.log(`  receipt: ${receiptPath}`);
