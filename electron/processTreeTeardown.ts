import { execFile } from 'node:child_process';

export interface WindowsProcessTreeTeardownOptions {
  timeoutMs?: number;
  snapshotTimeoutMs?: number;
  verifyTimeoutMs?: number;
}

export interface WindowsProcessTreeTeardownReceipt {
  rootPid: number;
  verifiedPids: number[];
}

function processPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0 || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException | null)?.code === 'EPERM';
  }
}

function execFileText(
  file: string,
  args: string[],
  timeoutMs: number,
): Promise<{ error: Error | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(file, args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024,
    }, (error, stdout, stderr) => {
      resolve({
        error: error instanceof Error ? error : null,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
      });
    });
  });
}

async function snapshotWindowsProcessTree(rootPid: number, timeoutMs: number): Promise<Set<number>> {
  const pids = new Set<number>([rootPid]);
  const script = [
    '$rows = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId',
    '$pending = [System.Collections.Generic.Queue[int]]::new()',
    '$seen = [System.Collections.Generic.HashSet[int]]::new()',
    `$pending.Enqueue(${rootPid})`,
    'while ($pending.Count -gt 0) { $current = $pending.Dequeue(); if ($seen.Add($current)) { foreach ($row in $rows) { if ([int]$row.ParentProcessId -eq $current) { $pending.Enqueue([int]$row.ProcessId) } } } }',
    '[Console]::Out.Write((($seen | Sort-Object) -join ","))',
  ].join('; ');
  const result = await execFileText('powershell.exe', [
    '-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script,
  ], timeoutMs);
  if (result.error) return pids;
  for (const value of result.stdout.split(',')) {
    const pid = Number(value.trim());
    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) pids.add(pid);
  }
  return pids;
}

async function waitForPidsGone(pids: ReadonlySet<number>, timeoutMs: number): Promise<number[]> {
  const deadline = Date.now() + Math.max(0, timeoutMs);
  let survivors = [...pids].filter(processPidAlive);
  while (survivors.length > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    survivors = [...pids].filter(processPidAlive);
  }
  return survivors.sort((a, b) => a - b);
}

   
                                                                            
                                                                               
                                                                  
   
export async function killWindowsProcessTreeAndWait(
  rootPid: number,
  opts: WindowsProcessTreeTeardownOptions = {},
): Promise<WindowsProcessTreeTeardownReceipt> {
  if (process.platform !== 'win32') {
    throw new Error('killWindowsProcessTreeAndWait is Windows-only');
  }
  if (!Number.isInteger(rootPid) || rootPid <= 0 || rootPid === process.pid) {
    throw new Error(`invalid process-tree root PID ${String(rootPid)}`);
  }
  const timeoutMs = Math.max(1_000, opts.timeoutMs ?? 10_000);
  const snapshotTimeoutMs = Math.max(500, opts.snapshotTimeoutMs ?? 2_500);
  const verifyTimeoutMs = Math.max(250, opts.verifyTimeoutMs ?? 2_000);
  const knownPids = await snapshotWindowsProcessTree(rootPid, snapshotTimeoutMs);
  const taskkill = await execFileText(
    'taskkill',
    ['/PID', String(rootPid), '/T', '/F'],
    timeoutMs,
  );
  for (const match of `${taskkill.stdout}\n${taskkill.stderr}`.matchAll(/\bPID\s+(\d+)\b/gi)) {
    const pid = Number(match[1]);
    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid) knownPids.add(pid);
  }
  const survivors = await waitForPidsGone(knownPids, verifyTimeoutMs);
  if (survivors.length > 0) {
    const detail = taskkill.error?.message || taskkill.stderr.trim() || taskkill.stdout.trim() || 'taskkill completed without a diagnostic';
    throw new Error(`process tree teardown verification failed; surviving PID(s): ${survivors.join(', ')}; ${detail}`);
  }
  return { rootPid, verifiedPids: [...knownPids].sort((a, b) => a - b) };
}
