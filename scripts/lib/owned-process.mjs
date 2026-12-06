import fs from 'node:fs';
import { execFile, execFileSync, spawnSync } from 'node:child_process';

function normalizeExecutable(value) {
  return String(value || '').replaceAll('\\', '/').toLowerCase();
}

const OWNER_TOKEN_PREFIX = '--apex-owner-token=';
const WINDOWS_IDENTITY_SCRIPT = [
  '$pidValue = [int]$env:APEX_OWNER_PID',
  '$p = Get-CimInstance Win32_Process -Filter "ProcessId = $pidValue" -ErrorAction Stop',
  'if ($null -eq $p) { exit 3 }',
  '[PSCustomObject]@{ pid = [int]$p.ProcessId; ownerStart = $p.CreationDate.ToUniversalTime().ToString("o"); executable = [string]$p.ExecutablePath; commandLine = [string]$p.CommandLine } | ConvertTo-Json -Compress',
].join('; ');

function boundedTimeout(value, fallback, maximum = 60_000) {
  const numeric = Number(value);
  return Number.isSafeInteger(numeric) && numeric >= 1 ? Math.min(numeric, maximum) : fallback;
}

function windowsIdentityArgs() {
  return ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_IDENTITY_SCRIPT];
}

function windowsIdentityOptions(pid, timeoutMs) {
  return {
    encoding: 'utf8',
    windowsHide: true,
    timeout: timeoutMs,
    env: { ...process.env, APEX_OWNER_PID: String(pid) },
  };
}

function parseWindowsIdentity(raw, numericPid) {
  const parsed = JSON.parse(String(raw || '').trim());
  return {
    pid: numericPid,
    ownerStart: String(parsed.ownerStart || ''),
    executable: normalizeExecutable(parsed.executable),
    commandLine: String(parsed.commandLine || ''),
  };
}

function commandLineHasOwnerToken(commandLine, token) {
  const value = String(commandLine || '').toLowerCase();
  const marker = `${OWNER_TOKEN_PREFIX}${token}`;
  let offset = 0;
  for (;;) {
    const index = value.indexOf(marker, offset);
    if (index < 0) return false;
    const before = index === 0 ? '' : value[index - 1];
    const afterIndex = index + marker.length;
    const after = afterIndex === value.length ? '' : value[afterIndex];
    if ((!before || /[\s"']/.test(before)) && (!after || /[\s"']/.test(after))) return true;
    offset = index + 1;
  }
}

export function createCommandTokenIdentity(pid, token, executable = process.execPath) {
  const numericPid = Number(pid);
  const ownerToken = String(token || '').toLowerCase();
  if (!Number.isSafeInteger(numericPid) || numericPid <= 0) return null;
  if (!/^[0-9a-f]{32,64}$/.test(ownerToken)) return null;
  return Object.freeze({
    pid: numericPid,
    ownerToken,
    executable: normalizeExecutable(executable),
  });
}

export function captureProcessIdentity(pid, options = {}) {
  const numericPid = Number(pid);
  if (!Number.isSafeInteger(numericPid) || numericPid <= 0) return null;
  const platform = options.platform || process.platform;
  const exec = options.execFileSync || execFileSync;
  try {
    if (platform === 'win32') {
      const raw = exec('powershell.exe', windowsIdentityArgs(), windowsIdentityOptions(
        numericPid,
        boundedTimeout(options.timeoutMs, 10_000),
      ));
      return parseWindowsIdentity(raw, numericPid);
    }

    if (platform === 'linux') {
      const stat = fs.readFileSync(`/proc/${numericPid}/stat`, 'utf8');
      const close = stat.lastIndexOf(')');
      const fields = stat.slice(close + 2).trim().split(/\s+/);
      const procStartTicks = fields[19];
      const executable = normalizeExecutable(fs.realpathSync(`/proc/${numericPid}/exe`));
      return { pid: numericPid, ownerStart: `linux-ticks:${procStartTicks}`, executable };
    }

    const ownerStart = exec('ps', ['-o', 'lstart=', '-p', String(numericPid)], {
      encoding: 'utf8',
      timeout: 5_000,
    }).trim();
    if (!ownerStart) return null;
    return { pid: numericPid, ownerStart: `ps:${ownerStart}`, executable: '' };
  } catch {
    return null;
  }
}

export async function captureProcessIdentityAsync(pid, options = {}) {
  const numericPid = Number(pid);
  if (!Number.isSafeInteger(numericPid) || numericPid <= 0) return null;
  const platform = options.platform || process.platform;
  if (platform !== 'win32') return captureProcessIdentity(numericPid, options);
  const run = options.execFile || execFile;
  return await new Promise((resolve) => {
    try {
      run(
        'powershell.exe',
        windowsIdentityArgs(),
        windowsIdentityOptions(numericPid, boundedTimeout(options.timeoutMs, 2_500)),
        (error, stdout) => {
          if (error) return resolve(null);
          try { resolve(parseWindowsIdentity(stdout, numericPid)); } catch { resolve(null); }
        },
      );
    } catch {
      resolve(null);
    }
  });
}

export function sameProcessIdentity(recorded, live) {
  if (!recorded || !live || Number(recorded.pid) !== Number(live.pid)) return false;
  const recordedExecutable = normalizeExecutable(recorded.executable);
  const liveExecutable = normalizeExecutable(live.executable);
  if (recordedExecutable && liveExecutable && recordedExecutable !== liveExecutable) return false;
  if (recorded.ownerToken) {
    const token = String(recorded.ownerToken || '').toLowerCase();
    if (!/^[0-9a-f]{32,64}$/.test(token)) return false;
    return commandLineHasOwnerToken(live.commandLine, token);
  }
  if (!recorded.ownerStart || recorded.ownerStart !== live.ownerStart) return false;
  return true;
}

export function killOwnedProcessTree(identity, options = {}) {
  const timeoutMs = boundedTimeout(options.timeoutMs, 10_000);
  const getIdentity = options.captureProcessIdentity
    || ((pid) => captureProcessIdentity(pid, { platform: options.platform, timeoutMs: Math.min(timeoutMs, 2_500) }));
  let live = null;
  const identityAttempts = Math.max(1, Math.min(3, Number(options.identityAttempts) || 2));
  for (let attempt = 0; attempt < identityAttempts; attempt += 1) {
    live = getIdentity(identity?.pid);
    if (sameProcessIdentity(identity, live)) break;
  }
  if (!sameProcessIdentity(identity, live)) {
    return { killed: false, reason: 'process identity no longer matches' };
  }
  const platform = options.platform || process.platform;
  const spawn = options.spawnSync || spawnSync;
  const result = platform === 'win32'
    ? spawn('taskkill.exe', ['/PID', String(identity.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: Math.min(timeoutMs, 5_000) })
    : spawn('kill', ['-TERM', String(identity.pid)], { stdio: 'ignore', timeout: Math.min(timeoutMs, 5_000) });
  if (result.error || result.status !== 0) {
                                                                                  
                                                                                   
                                                                                      
                                                                       



    const after = getIdentity(identity?.pid);
    if (after && !sameProcessIdentity(identity, after)) {
      return { killed: true, reason: 'process exited before the kill landed' };
    }
    if (!after) return { killed: false, reason: 'process state could not be verified after the kill failed' };
    throw new Error(`owned process teardown failed for pid ${identity.pid}: ${result.error?.message || `exit ${result.status}`}`);
  }
  return { killed: true };
}

function runCommandAsync(executable, args, options = {}) {
  const run = options.execFile || execFile;
  return new Promise((resolve) => {
    try {
      run(executable, args, {
        windowsHide: true,
        timeout: boundedTimeout(options.timeoutMs, 5_000),
        encoding: 'utf8',
      }, (error) => resolve({ error: error || null }));
    } catch (error) {
      resolve({ error });
    }
  });
}

export async function killOwnedProcessTreeAsync(identity, options = {}) {
  const timeoutMs = boundedTimeout(options.timeoutMs, 10_000);
  const getIdentity = options.captureProcessIdentityAsync
    || ((pid) => captureProcessIdentityAsync(pid, { platform: options.platform, timeoutMs: Math.min(timeoutMs, 2_500) }));
  const identityAttempts = Math.max(1, Math.min(3, Number(options.identityAttempts) || 2));
  let live = null;
  for (let attempt = 0; attempt < identityAttempts; attempt += 1) {
    live = await getIdentity(identity?.pid);
    if (sameProcessIdentity(identity, live)) break;
  }
  if (!sameProcessIdentity(identity, live)) {
    return { killed: false, reason: 'process identity no longer matches' };
  }
  const platform = options.platform || process.platform;
  const runKill = options.runKill || ((executable, args) => runCommandAsync(executable, args, {
    execFile: options.execFile,
    timeoutMs: Math.min(timeoutMs, 5_000),
  }));
  const result = platform === 'win32'
    ? await runKill('taskkill.exe', ['/PID', String(identity.pid), '/T', '/F'])
    : await runKill('kill', ['-TERM', String(identity.pid)]);
  if (result?.error) {
    let after = null;
    for (let attempt = 0; attempt < identityAttempts; attempt += 1) {
      after = await getIdentity(identity?.pid);
      if (!sameProcessIdentity(identity, after)) break;
    }
    if (after && !sameProcessIdentity(identity, after)) {
      return { killed: true, reason: 'process exited before the kill landed' };
    }
    if (!after) return { killed: false, reason: 'process state could not be verified after the kill failed' };
    throw new Error(`owned process teardown failed for pid ${identity.pid}: ${result.error?.message || result.error}`);
  }
  return { killed: true };
}
