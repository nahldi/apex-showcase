#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export class ProbeFailure extends Error {
  constructor(code, message, detail = undefined) {
    super(message);
    this.name = 'ProbeFailure';
    this.code = code;
    this.detail = detail;
  }
}

export function parseArgs(argv = process.argv.slice(2)) {
  const values = new Map();
  const flags = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg.startsWith('--')) throw new ProbeFailure('bad-argument', `Unexpected argument: ${arg}`);
    const equalsAt = arg.indexOf('=');
    if (equalsAt > 2) {
      values.set(arg.slice(2, equalsAt), arg.slice(equalsAt + 1));
      continue;
    }
    const key = arg.slice(2);
    const next = argv[index + 1];
    if (next && !next.startsWith('--')) {
      values.set(key, next);
      index += 1;
    } else {
      flags.add(key);
    }
  }
  return { values, flags };
}

export function option(cli, name, envName, fallback = '') {
  const value = cli.values.get(name) ?? (envName ? process.env[envName] : undefined) ?? fallback;
  return typeof value === 'string' ? value.trim() : value;
}

export function resolveProbeConfig(cli, probeName) {
  const portText = option(cli, 'cdp-port', 'APEX_CDP_PORT');
  const timeoutText = option(cli, 'timeout-ms', 'APEX_RUNTIME_TIMEOUT_MS', '180000');
  const buildId = option(cli, 'build-id', 'APEX_EXPECTED_BUILD_ID');
  const artifactSha = option(cli, 'artifact-sha', 'APEX_EXPECTED_ARTIFACT_SHA').toLowerCase();
  const timeoutMs = Number(timeoutText);
  const cdpPort = Number(portText || 0);
  const dryRun = cli.flags.has('dry-run');
  const selfTest = cli.flags.has('self-test');
  const liveAuthorized = cli.flags.has('live') || process.env.APEX_DEV_RUNTIME_PROBE === '1';

  if (!Number.isFinite(timeoutMs) || timeoutMs < 10_000 || timeoutMs > 900_000) {
    throw new ProbeFailure('bad-timeout', '--timeout-ms must be between 10000 and 900000');
  }
  if (!dryRun && !selfTest) {
    if (!liveAuthorized) {
      throw new ProbeFailure(
        'live-not-authorized',
        'Live probing requires --live or APEX_DEV_RUNTIME_PROBE=1; the script never launches Apex itself.',
      );
    }
    if (!Number.isInteger(cdpPort) || cdpPort < 1024 || cdpPort > 65535) {
      throw new ProbeFailure('bad-cdp-port', 'Provide the existing hidden Apex Dev CDP port with --cdp-port.');
    }
    if (!buildId) throw new ProbeFailure('missing-build-id', 'Provide --build-id for the exact DEV artifact.');
    if (!/^[a-f0-9]{64}$/.test(artifactSha)) {
      throw new ProbeFailure('bad-artifact-sha', 'Provide the exact 64-character --artifact-sha.');
    }
  }
  return {
    probeName,
    cdpPort,
    timeoutMs,
    buildId,
    artifactSha,
    dryRun,
    selfTest,
    liveAuthorized,
  };
}

export function bindDevArtifact(config) {
  const manifestPath = path.join(repoRoot, 'release', 'dev', 'latest-dev.json');
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new ProbeFailure('manifest-unreadable', 'Could not read release/dev/latest-dev.json.', safeError(error));
  }
  if (manifest?.channel !== 'dev') throw new ProbeFailure('wrong-manifest-channel', 'latest-dev.json is not a DEV manifest.');
  if (!/^dev-[a-z0-9._-]+$/i.test(String(manifest?.buildId || ''))) {
    throw new ProbeFailure('bad-manifest-build', 'DEV manifest has no valid buildId.');
  }
  if (!/^[a-f0-9]{64}$/.test(String(manifest?.artifactSha256 || '').toLowerCase())) {
    throw new ProbeFailure('bad-manifest-sha', 'DEV manifest has no valid artifactSha256.');
  }

  const expectedBuildId = config.buildId || String(manifest.buildId);
  const expectedSha = config.artifactSha || String(manifest.artifactSha256).toLowerCase();
  if (String(manifest.buildId) !== expectedBuildId) {
    throw new ProbeFailure('build-id-mismatch', 'Requested buildId does not match latest-dev.json.');
  }
  if (String(manifest.artifactSha256).toLowerCase() !== expectedSha) {
    throw new ProbeFailure('artifact-sha-mismatch', 'Requested artifact SHA does not match latest-dev.json.');
  }
  if (manifest.artifactKind !== 'directory') {
    throw new ProbeFailure('wrong-artifact-kind', 'Runtime probes require the raw DEV directory artifact.');
  }

  const artifactPath = path.resolve(String(manifest.artifactPath || ''));
  const executablePath = path.join(artifactPath, 'Apex Dev.exe');
  if (!fs.existsSync(executablePath)) throw new ProbeFailure('artifact-missing', 'Bound Apex Dev.exe does not exist.');
  let contentsVerified = false;
  if (!config.dryRun && !config.selfTest) {
    const digest = createHash('sha256');
    let bytes = 0;
    let files = 0;
    const rootDir = fs.realpathSync(artifactPath);
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile()) {
          const relative = path.relative(rootDir, full).replace(/\\/g, '/');
          const data = fs.readFileSync(full);
          digest.update(relative);
          digest.update('\0');
          digest.update(data);
          digest.update('\0');
          bytes += data.length;
          files += 1;
        }
      }
    };
    walk(rootDir);
    const actualSha = digest.digest('hex');
    if (actualSha !== expectedSha
      || (Number.isFinite(Number(manifest.artifactSize)) && bytes !== Number(manifest.artifactSize))
      || (Number.isFinite(Number(manifest.artifactFileCount)) && files !== Number(manifest.artifactFileCount))) {
      throw new ProbeFailure('artifact-content-mismatch', 'DEV artifact contents do not match the bound manifest SHA/size/file count.');
    }
    contentsVerified = true;
  }
  return {
    manifestPath,
    artifactPath,
    executablePath,
    channel: 'dev',
    version: String(manifest.version || ''),
    buildId: expectedBuildId,
    artifactSha256: expectedSha,
    sourceCommit: typeof manifest.sourceCommit === 'string' ? manifest.sourceCommit : null,
    contentsVerified,
  };
}

export function publicArtifactSummary(artifact) {
  return {
    channel: artifact.channel,
    version: artifact.version,
    buildId: artifact.buildId,
    artifactSha256: artifact.artifactSha256,
    sourceCommit: artifact.sourceCommit,
    executable: path.basename(artifact.executablePath),
    contentsVerified: artifact.contentsVerified,
  };
}

export function safeError(error) {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error || 'unknown error');
  return redactString(text).slice(0, 2000);
}

export function redactString(value) {
  return String(value || '')
    .replace(/Bearer\s+[A-Za-z0-9._~+\/-]+/gi, 'Bearer [redacted]')
    .replace(/\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{10,}\b/g, '[redacted-jwt]')
    .replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, '[redacted-image-data]')
    .replace(/([?&](?:access_?token|token|api_?key|key|auth|code)=)[^&#\s]+/gi, '$1[redacted]')
    .replace(/\b[A-Za-z0-9+/=_-]{160,}\b/g, '[redacted-opaque-data]');
}

export function sanitize(value, depth = 0) {
  if (depth > 8) return '[depth-limit]';
  if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return redactString(value).slice(0, 12_000);
  if (Array.isArray(value)) return value.slice(0, 200).map((item) => sanitize(item, depth + 1));
  if (typeof value === 'object') {
    const out = {};
    for (const [key, item] of Object.entries(value).slice(0, 200)) {
      if (/(?:token|secret|password|credential|authorization|cookie|imageUrl|image_url|base64)/i.test(key)) {
        out[key] = '[redacted]';
      } else {
        out[key] = sanitize(item, depth + 1);
      }
    }
    return out;
  }
  return redactString(String(value));
}

export function emitJson(value, exitCode = undefined) {
  process.stdout.write(`${JSON.stringify(sanitize(value), null, 2)}\n`);
  if (typeof exitCode === 'number') process.exitCode = exitCode;
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(url, timeoutMs = 2500) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const response = await fetch(url, { signal: ac.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export class CdpClient {
  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
    socket.addEventListener('message', (event) => void this.#onMessage(event));
    socket.addEventListener('close', () => this.#rejectAll(new Error('CDP socket closed')));
    socket.addEventListener('error', () => this.#rejectAll(new Error('CDP socket error')));
  }

  static async connect(url, timeoutMs = 5000) {
    if (typeof WebSocket !== 'function') throw new ProbeFailure('node-version', 'Node 22+ global WebSocket is required.');
    const socket = new WebSocket(url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out connecting to CDP.')), timeoutMs);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, { once: true });
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('CDP connection failed.')); }, { once: true });
    });
    return new CdpClient(socket);
  }

  async #onMessage(event) {
    let raw = '';
    if (typeof event.data === 'string') raw = event.data;
    else if (event.data instanceof ArrayBuffer) raw = Buffer.from(event.data).toString('utf8');
    else if (event.data && typeof event.data.text === 'function') raw = await event.data.text();
    else raw = String(event.data || '');
    let message;
    try { message = JSON.parse(raw); } catch { return; }
    if (message.id) {
      const pending = this.pending.get(message.id);
      if (!pending) return;
      clearTimeout(pending.timer);
      this.pending.delete(message.id);
      if (message.error) pending.reject(new Error(message.error.message || 'CDP request failed'));
      else pending.resolve(message.result);
      return;
    }
    const listeners = this.listeners.get(message.method);
    if (!listeners) return;
    for (const listener of listeners) {
      try { listener(message.params || {}); } catch {}
    }
  }

  #rejectAll(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  on(method, listener) {
    const listeners = this.listeners.get(method) || new Set();
    listeners.add(listener);
    this.listeners.set(method, listeners);
    return () => listeners.delete(listener);
  }

  send(method, params = {}, timeoutMs = 10_000) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP ${method} timed out.`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.socket.send(JSON.stringify({ id, method, params }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  close() {
    try { this.socket.close(); } catch {}
  }
}

export async function evaluate(cdp, expression, timeoutMs = 10_000) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  }, timeoutMs);
  if (result?.exceptionDetails) {
    const message = result.exceptionDetails.exception?.description || result.exceptionDetails.text || 'Renderer evaluation failed.';
    throw new Error(message);
  }
  return result?.result?.value;
}

export async function waitFor(check, { timeoutMs = 10_000, intervalMs = 100, label = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await sleep(intervalMs);
  }
  throw new ProbeFailure('wait-timeout', `Timed out waiting for ${label}.`, lastError ? safeError(lastError) : undefined);
}

export async function connectBoundDevRenderer(config, artifact) {
  const deadline = Date.now() + Math.min(config.timeoutMs, 60_000);
  let lastError;
  while (Date.now() < deadline) {
    try {
      const targets = await fetchJson(`http://127.0.0.1:${config.cdpPort}/json/list`);
      const pages = Array.isArray(targets)
        ? targets.filter((item) => item?.type === 'page' && item.webSocketDebuggerUrl)
        : [];
      for (const target of pages) {
        let cdp;
        try {
          cdp = await CdpClient.connect(target.webSocketDebuggerUrl, 3000);
          const channel = await evaluate(cdp, `(async () => {
            if (!window.api?.app?.channelInfo) return null;
            return await window.api.app.channelInfo();
          })()`, 5000);
          if (!channel) throw new Error('Renderer has no Apex API.');
          if (channel.channel !== 'dev') throw new ProbeFailure('prod-target-refused', 'CDP target is not Apex Dev.');
          if (channel.buildId !== artifact.buildId) throw new ProbeFailure('renderer-build-mismatch', 'Renderer buildId does not match bound artifact.');
          if (artifact.sourceCommit && channel.sourceCommit && channel.sourceCommit !== artifact.sourceCommit) {
            throw new ProbeFailure('renderer-commit-mismatch', 'Renderer sourceCommit does not match bound artifact.');
          }
          return { cdp, target: { id: target.id, type: target.type }, channel };
        } catch (error) {
          cdp?.close();
          if (error instanceof ProbeFailure && error.code === 'prod-target-refused') throw error;
          lastError = error;
        }
      }
    } catch (error) {
      if (error instanceof ProbeFailure && error.code === 'prod-target-refused') throw error;
      lastError = error;
    }
    await sleep(250);
  }
  throw new ProbeFailure('cdp-unavailable', 'Could not bind to the exact hidden Apex Dev renderer.', safeError(lastError));
}

export async function waitForRendererApi(cdp, artifact, timeoutMs = 30_000) {
  return await waitFor(async () => {
    const channel = await evaluate(cdp, `(async () => {
      if (!window.api?.app?.channelInfo) return null;
      return await window.api.app.channelInfo();
    })()`, 3000);
    if (!channel) return null;
    if (channel.channel !== 'dev' || channel.buildId !== artifact.buildId) {
      throw new ProbeFailure('renderer-reload-mismatch', 'Reloaded renderer no longer matches the bound DEV artifact.');
    }
    return channel;
  }, { timeoutMs, intervalMs: 150, label: 'Apex Dev renderer API after reload' });
}

export function installConsoleFailureCapture(cdp) {
  const failures = [];
  const project = (value) => redactString(value).slice(0, 1000);
  const offConsole = cdp.on('Runtime.consoleAPICalled', (params) => {
    if (params.type !== 'error' && params.type !== 'assert') return;
    const text = (params.args || []).map((arg) => arg.value ?? arg.description ?? '').join(' ');
    failures.push({ kind: `console:${params.type}`, text: project(text) });
  });
  const offException = cdp.on('Runtime.exceptionThrown', (params) => {
    const text = params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'renderer exception';
    failures.push({ kind: 'exception', text: project(text) });
  });
  return {
    failures,
    async enable() { await cdp.send('Runtime.enable'); },
    dispose() { offConsole(); offException(); },
  };
}

export function scanRelevantVisibleWindows(executablePath, extraRootPids = []) {
  if (process.platform !== 'win32') return { pids: [], visibleHandles: [], visibleCount: 0, platformSkipped: true };
  const extra = extraRootPids.filter((pid) => Number.isInteger(pid) && pid > 0).join(',');
  const script = String.raw`
$ErrorActionPreference='Stop'
$expected=[IO.Path]::GetFullPath($env:APEX_PROBE_EXE)
$all=@(Get-CimInstance Win32_Process)
$wanted=New-Object 'System.Collections.Generic.HashSet[int]'
foreach($row in $all){
  if($row.ExecutablePath -and [IO.Path]::GetFullPath($row.ExecutablePath).Equals($expected,[StringComparison]::OrdinalIgnoreCase)){
    [void]$wanted.Add([int]$row.ProcessId)
  }
}
foreach($raw in @($env:APEX_PROBE_EXTRA -split ',')){
  $pidValue=0
  if([int]::TryParse($raw,[ref]$pidValue) -and $pidValue -gt 0){ [void]$wanted.Add($pidValue) }
}
$changed=$true
while($changed){
  $changed=$false
  foreach($row in $all){
    if($wanted.Contains([int]$row.ParentProcessId) -and -not $wanted.Contains([int]$row.ProcessId)){
      [void]$wanted.Add([int]$row.ProcessId); $changed=$true
    }
  }
}
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
public static class ApexRuntimeProbeWindows {
  private delegate bool EnumProc(IntPtr hwnd, IntPtr lParam);
  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc callback, IntPtr lParam);
  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hwnd);
  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
  public static long[] Visible(int[] pids) {
    var wanted = new HashSet<uint>();
    foreach (var pid in pids) if (pid > 0) wanted.Add((uint)pid);
    var hits = new List<long>();
    EnumWindows((hwnd, _) => {
      uint pid;
      GetWindowThreadProcessId(hwnd, out pid);
      if (wanted.Contains(pid) && IsWindowVisible(hwnd)) hits.Add(hwnd.ToInt64());
      return true;
    }, IntPtr.Zero);
    return hits.ToArray();
  }
}
'@
$pids=@($wanted | Sort-Object)
$handles=@([ApexRuntimeProbeWindows]::Visible([int[]]$pids))
[pscustomobject]@{ pids=$pids; visibleHandles=$handles; visibleCount=$handles.Count } | ConvertTo-Json -Compress -Depth 3
`;
  let parsed;
  try {
    const stdout = execFileSync('powershell.exe', [
      '-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script,
    ], {
      encoding: 'utf8',
      timeout: 15_000,
      windowsHide: true,
      env: { ...process.env, APEX_PROBE_EXE: executablePath, APEX_PROBE_EXTRA: extra },
    });
    parsed = JSON.parse(stdout.trim());
  } catch (error) {
    throw new ProbeFailure('window-scan-failed', 'Could not inspect DEV/terminal Win32 windows.', safeError(error));
  }
  const pids = Array.isArray(parsed.pids) ? parsed.pids : parsed.pids == null ? [] : [parsed.pids];
  const handles = Array.isArray(parsed.visibleHandles)
    ? parsed.visibleHandles
    : parsed.visibleHandles == null ? [] : [parsed.visibleHandles];
  if (pids.length === 0) throw new ProbeFailure('dev-process-missing', 'No process belongs to the bound Apex Dev executable.');
  if (handles.length > 0 || Number(parsed.visibleCount || 0) > 0) {
    throw new ProbeFailure('visible-window', 'Apex Dev or a terminal descendant owns a visible Win32 window.', {
      relevantPidCount: pids.length,
      visibleCount: handles.length,
    });
  }
  return { relevantPidCount: pids.length, visibleCount: 0, platformSkipped: false };
}

export function processExists(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
}

export async function waitForProcessGone(pid, timeoutMs = 10_000) {
  await waitFor(() => !processExists(pid), { timeoutMs, intervalMs: 100, label: `process ${pid} to exit` });
  return true;
}

                                                                            
                                                                          
                                                         
export function forceKillOwnedProcessTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0 || !processExists(pid)) return true;
  try {
    if (process.platform === 'win32') {
      execFileSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
        timeout: 10_000,
        windowsHide: true,
        stdio: 'ignore',
      });
    } else {
      process.kill(pid, 'SIGKILL');
    }
  } catch {}
  return !processExists(pid);
}

export function selfTestCommon() {
  const cli = parseArgs(['--cdp-port=9333', '--build-id', 'dev-test', '--dry-run']);
  if (cli.values.get('cdp-port') !== '9333' || cli.values.get('build-id') !== 'dev-test' || !cli.flags.has('dry-run')) {
    throw new Error('CLI fixture failed.');
  }
  const redacted = sanitize({ token: 'abc', body: 'Bearer verysecret', image_url: 'data:image/png;base64,AAAA' });
  if (redacted.token !== '[redacted]' || String(redacted.body).includes('verysecret') || redacted.image_url !== '[redacted]') {
    throw new Error('Redaction fixture failed.');
  }
  return { cli: true, redaction: true, nodeWebSocket: typeof WebSocket === 'function' };
}
