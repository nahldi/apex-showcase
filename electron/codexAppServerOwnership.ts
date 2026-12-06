import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

export type CodexProcessIdentity = {
  pid: number;
                                                                                   
  creationId: string;
  executablePath: string;
  commandLine: string;
};

export type CodexProcessProbe =
  | { status: 'live'; identity: CodexProcessIdentity }
  | { status: 'absent' }
  | { status: 'unknown'; error: string };

export type CodexLeaseIdentity = {
  pid: number;
  creationId: string;
  executablePath: string;
  commandHash: string;
};

export type CodexAppServerLeaseV2 = {
  version: 2;
  generation: string;
  homeFingerprint: string;
  owner: CodexLeaseIdentity;
  root: CodexLeaseIdentity | null;
  createdAt: number;
  updatedAt: number;
};

export type CodexMutationLockV2 = {
  version: 2;
  generation: string;
  homeFingerprint: string;
  owner: CodexLeaseIdentity;
  createdAt: number;
};

export type CodexOwnershipPermit = {
  generation: string;
  homeFingerprint: string;
  owner: CodexLeaseIdentity;
};

export type CodexLeaseClassification =
  | { status: 'active-owner'; detail: string }
  | { status: 'live-orphan'; detail: string }
  | { status: 'uncertain'; detail: string }
  | { status: 'stale' };

export type CodexMutationLockClassification =
  | { status: 'active-owner'; detail: string }
  | { status: 'uncertain'; detail: string }
  | { status: 'stale' };

export type CodexOwnershipOptions = {
  home: string;
  ownerPid?: number;
  queryProcess?: (pid: number) => Promise<CodexProcessProbe>;
  now?: () => number;
  randomGeneration?: () => string;
};

const LEASE_FILE = '.apex-app-server-owner-v2.json';
const LEGACY_PIDFILE = '.apex-app-server.pid';

type MutationLockFileIdentity = { dev: bigint; ino: bigint };
type MutationLockHandle = {
  generation: string;
  fileIdentity: MutationLockFileIdentity;
};

function hash(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function normalizedPath(value: string): string {
  let resolved = path.resolve(value);
  try { resolved = fs.realpathSync.native(resolved); } catch {                                   }
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function leaseIdentity(identity: CodexProcessIdentity): CodexLeaseIdentity {
  if (!Number.isInteger(identity.pid) || identity.pid <= 0) throw new Error('process pid is invalid');
  if (!/^\d+$/.test(identity.creationId) || identity.creationId === '0') throw new Error('process creation identity is unavailable');
  if (!identity.executablePath.trim()) throw new Error('process executable path is unavailable');
  if (!identity.commandLine.trim()) throw new Error('process command line is unavailable');
  return {
    pid: identity.pid,
    creationId: identity.creationId,
    executablePath: normalizedPath(identity.executablePath),
    commandHash: hash(identity.commandLine),
  };
}

export function codexLeaseIdentityMatches(recorded: CodexLeaseIdentity, live: CodexProcessIdentity): boolean {
  let observed: CodexLeaseIdentity;
  try { observed = leaseIdentity(live); } catch { return false; }
  return recorded.pid === observed.pid
    && recorded.creationId === observed.creationId
    && recorded.executablePath === observed.executablePath
    && recorded.commandHash === observed.commandHash;
}

function isLeaseIdentity(value: unknown): value is CodexLeaseIdentity {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return Number.isInteger(item.pid) && Number(item.pid) > 0
    && typeof item.creationId === 'string' && /^\d+$/.test(item.creationId) && item.creationId !== '0'
    && typeof item.executablePath === 'string' && item.executablePath.length > 0
    && typeof item.commandHash === 'string' && /^[a-f0-9]{64}$/.test(item.commandHash);
}

export function parseCodexAppServerLeaseV2(raw: string): CodexAppServerLeaseV2 | null {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (value.version !== 2
      || typeof value.generation !== 'string' || !/^[a-f0-9]{32}$/.test(value.generation)
      || typeof value.homeFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(value.homeFingerprint)
      || !isLeaseIdentity(value.owner)
      || (value.root !== null && !isLeaseIdentity(value.root))
      || !Number.isFinite(value.createdAt)
      || !Number.isFinite(value.updatedAt)) return null;
    return value as unknown as CodexAppServerLeaseV2;
  } catch {
    return null;
  }
}

export function parseCodexMutationLockV2(raw: string): CodexMutationLockV2 | null {
  try {
    const value = JSON.parse(raw) as Record<string, unknown>;
    if (value.version !== 2
      || typeof value.generation !== 'string' || !/^[a-f0-9]{32}$/.test(value.generation)
      || typeof value.homeFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(value.homeFingerprint)
      || !isLeaseIdentity(value.owner)
      || !Number.isFinite(value.createdAt)) return null;
    return value as unknown as CodexMutationLockV2;
  } catch {
    return null;
  }
}

export function classifyCodexMutationLockV2(
  lock: CodexMutationLockV2,
  expectedHomeFingerprint: string,
  ownerProbe: CodexProcessProbe,
): CodexMutationLockClassification {
  if (lock.homeFingerprint !== expectedHomeFingerprint) {
    return { status: 'uncertain', detail: 'mutation lock belongs to a different isolated home' };
  }
  if (ownerProbe.status === 'unknown') {
    return { status: 'uncertain', detail: `mutation lock owner identity query failed: ${ownerProbe.error}` };
  }
  if (ownerProbe.status === 'live' && codexLeaseIdentityMatches(lock.owner, ownerProbe.identity)) {
    return { status: 'active-owner', detail: `live mutation lock owner PID ${lock.owner.pid}` };
  }
                                                                               
                                                                      
  return { status: 'stale' };
}

                                                                                
export function classifyCodexAppServerLeaseV2(
  lease: CodexAppServerLeaseV2,
  expectedHomeFingerprint: string,
  ownerProbe: CodexProcessProbe,
  rootProbe?: CodexProcessProbe,
): CodexLeaseClassification {
  if (lease.homeFingerprint !== expectedHomeFingerprint) {
    return { status: 'uncertain', detail: 'lease belongs to a different isolated home' };
  }
  if (ownerProbe.status === 'unknown') {
    return { status: 'uncertain', detail: `Apex owner identity query failed: ${ownerProbe.error}` };
  }
  if (ownerProbe.status === 'live' && codexLeaseIdentityMatches(lease.owner, ownerProbe.identity)) {
    return { status: 'active-owner', detail: `live Apex owner PID ${lease.owner.pid}` };
  }
                                                                           
                                                                             
                                                                            
                                                                             
                                                                              
  if (!lease.root) {
    return {
      status: 'uncertain',
      detail: 'Codex ownership claim has no bound root identity; its owner is gone and an unrecorded app-server may still be running',
    };
  }
  if (!rootProbe) return { status: 'uncertain', detail: 'Codex root identity was not queried' };
  if (rootProbe.status === 'unknown') {
    return { status: 'uncertain', detail: `Codex root identity query failed: ${rootProbe.error}` };
  }
  if (rootProbe.status === 'live' && codexLeaseIdentityMatches(lease.root, rootProbe.identity)) {
    return { status: 'live-orphan', detail: `live orphaned Codex root PID ${lease.root.pid}` };
  }
                                                                         
  return { status: 'stale' };
}

function actionable(message: string, leasePath: string): Error {
  return new Error(`${message} Apex did not stop any process. Close the owning Apex instance, then retry. If every Apex instance is closed, inspect ${leasePath} before removing the stale lease.`);
}

function execFileText(command: string, args: string[]): Promise<{ ok: boolean; stdout: string; code?: number; error?: string }> {
  return new Promise((resolve) => {
    execFile(command, args, { encoding: 'utf8', timeout: 8_000, windowsHide: true }, (error, stdout) => {
      const code = typeof (error as NodeJS.ErrnoException | null)?.code === 'number'
        ? Number((error as NodeJS.ErrnoException).code)
        : undefined;
      resolve({ ok: !error, stdout: String(stdout || ''), code, error: error ? error.message : undefined });
    });
  });
}

                                                                          
export async function queryCodexProcessIdentity(pid: number): Promise<CodexProcessProbe> {
  if (!Number.isInteger(pid) || pid <= 0) return { status: 'unknown', error: 'invalid pid' };
  if (process.platform === 'win32') {
    const script = [
      `$p = Get-CimInstance Win32_Process -Filter \"ProcessId=${pid}\" -ErrorAction Stop`,
      'if ($null -eq $p) { exit 3 }',
      '$o = [PSCustomObject]@{',
      'pid = [int]$p.ProcessId;',
      'creationId = ([DateTimeOffset]$p.CreationDate).UtcDateTime.ToFileTimeUtc().ToString();',
      'executablePath = [string]$p.ExecutablePath;',
      'commandLine = [string]$p.CommandLine',
      '}',
      '$o | ConvertTo-Json -Compress',
                                                                                  
                                                                                
                                                                              
                                                                              
                                                                             
                                                                                  
                                                                                 
                                                                               
    ].join('\n');
    const result = await execFileText('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
    if (!result.ok) {
      if (result.code === 3) return { status: 'absent' };
      return { status: 'unknown', error: result.error || 'Windows process query failed' };
    }
    if (!result.stdout.trim()) return { status: 'absent' };
    try {
      const value = JSON.parse(result.stdout) as CodexProcessIdentity;
      leaseIdentity(value);
      return { status: 'live', identity: value };
    } catch (error) {
      return { status: 'unknown', error: `Windows process identity was incomplete: ${error instanceof Error ? error.message : String(error)}` };
    }
  }

                                                                             
                                                                         
  if (process.platform === 'linux') {
    const proc = `/proc/${pid}`;
    try {
      const stat = fs.readFileSync(path.join(proc, 'stat'), 'utf8');
      const close = stat.lastIndexOf(')');
      if (close < 0) throw new Error('malformed /proc stat');
      const tail = stat.slice(close + 2).trim().split(/\s+/);
      const startTicks = tail[19] || '';
      const executablePath = fs.readlinkSync(path.join(proc, 'exe'));
      const commandLine = fs.readFileSync(path.join(proc, 'cmdline'), 'utf8').split('\0').filter(Boolean).join('\0');
      if (!/^\d+$/.test(startTicks) || startTicks === '0') throw new Error('missing process start ticks');
      return {
        status: 'live',
        identity: { pid, creationId: startTicks, executablePath, commandLine },
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return { status: 'absent' };
      return { status: 'unknown', error: `Linux process query failed: ${error instanceof Error ? error.message : String(error)}` };
    }
  }
  return { status: 'unknown', error: `exact process identity is unsupported on ${process.platform}` };
}

   
                                                                             
                                                                          
                                                                      
   
export class CodexAppServerOwnership {
  readonly home: string;
  readonly leasePath: string;
  readonly legacyPidfilePath: string;
  readonly lockPath: string;
  readonly homeFingerprint: string;
  private readonly ownerPid: number;
  private readonly queryProcess: (pid: number) => Promise<CodexProcessProbe>;
  private readonly now: () => number;
  private readonly randomGeneration: () => string;

  constructor(options: CodexOwnershipOptions) {
    this.home = normalizedPath(options.home);
    this.leasePath = path.join(this.home, LEASE_FILE);
    this.legacyPidfilePath = path.join(this.home, LEGACY_PIDFILE);
    this.lockPath = path.join(this.home, `${LEASE_FILE}.lock`);
    this.homeFingerprint = hash(this.home);
    this.ownerPid = options.ownerPid ?? process.pid;
    this.queryProcess = options.queryProcess ?? queryCodexProcessIdentity;
    this.now = options.now ?? Date.now;
    this.randomGeneration = options.randomGeneration ?? (() => crypto.randomBytes(16).toString('hex'));
  }

  private usableFileIdentity(stat: { dev: bigint; ino: bigint }): MutationLockFileIdentity | null {
    if (stat.dev < 0n || stat.ino <= 0n) return null;
    return { dev: stat.dev, ino: stat.ino };
  }

  private pathMatches(filePath: string, identity: MutationLockFileIdentity): boolean {
    try {
      const observed = this.usableFileIdentity(fs.statSync(filePath, { bigint: true }));
      return !!observed && observed.dev === identity.dev && observed.ino === identity.ino;
    } catch {
      return false;
    }
  }

                                                                              
                                                                              
  private cleanupFailedMutationTemp(
    fd: number | null,
    tempPath: string,
    identity: MutationLockFileIdentity | null,
  ): void {
    if (fd !== null) { try { fs.closeSync(fd); } catch {} }
    if (!identity || !this.pathMatches(tempPath, identity)) return;
    try { fs.unlinkSync(tempPath); } catch {}
  }

  private tryCreateMutationLock(owner: CodexLeaseIdentity): MutationLockHandle | null {
    const generation = crypto.randomBytes(16).toString('hex');
    const tempPath = `${this.lockPath}.${process.pid}.${generation}.tmp`;
    let fd: number | null = null;
    let fileIdentity: MutationLockFileIdentity | null = null;
    try {
      fd = fs.openSync(tempPath, 'wx', 0o600);
      fileIdentity = this.usableFileIdentity(fs.fstatSync(fd, { bigint: true }));
      if (!fileIdentity) throw new Error('exact lock-file identity is unavailable');
      const record: CodexMutationLockV2 = {
        version: 2,
        generation,
        homeFingerprint: this.homeFingerprint,
        owner,
        createdAt: this.now(),
      };
      fs.writeFileSync(fd, `${JSON.stringify(record)}\n`, 'utf8');
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = null;
    } catch (error) {
      this.cleanupFailedMutationTemp(fd, tempPath, fileIdentity);
      throw actionable(`The Codex ownership mutation lock could not be initialized (${error instanceof Error ? error.message : String(error)}).`, this.lockPath);
    }

    try {
                                                                           
                                                                              
                                     
      fs.linkSync(tempPath, this.lockPath);
    } catch (error) {
      this.cleanupFailedMutationTemp(null, tempPath, fileIdentity);
      if ((error as NodeJS.ErrnoException)?.code === 'EEXIST') return null;
      throw actionable(`The Codex ownership mutation lock could not be published (${error instanceof Error ? error.message : String(error)}).`, this.lockPath);
    }
    try { fs.unlinkSync(tempPath); } catch {                                                     }
    return { generation, fileIdentity: fileIdentity! };
  }

  private async resolveExactOwnerIdentity(): Promise<CodexLeaseIdentity> {
    const probe = await this.queryProcess(this.ownerPid);
    if (probe.status !== 'live' || probe.identity.pid !== this.ownerPid) {
      const detail = probe.status === 'unknown' ? probe.error : 'owner process disappeared or changed';
      throw actionable(`Apex could not establish the mutation lock owner identity (${detail}).`, this.lockPath);
    }
    let owner: CodexLeaseIdentity;
    try { owner = leaseIdentity(probe.identity); }
    catch (error) {
      throw actionable(`Apex mutation lock owner identity is incomplete (${error instanceof Error ? error.message : String(error)}).`, this.lockPath);
    }
    return owner;
  }

                                                                               
                                                                             
  private quarantineMutationLockIfExact(
    generation: string,
    identity: MutationLockFileIdentity,
  ): 'removed' | 'missing' | 'changed' {
                                                                             
                                                                           
    let currentIdentity: MutationLockFileIdentity | null = null;
    let current: CodexMutationLockV2 | null = null;
    try {
      currentIdentity = this.usableFileIdentity(fs.statSync(this.lockPath, { bigint: true }));
      current = parseCodexMutationLockV2(fs.readFileSync(this.lockPath, 'utf8'));
    } catch (error) {
      return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'missing' : 'changed';
    }
    if (!currentIdentity
      || currentIdentity.dev !== identity.dev
      || currentIdentity.ino !== identity.ino
      || current?.generation !== generation) return 'changed';

    const quarantine = `${this.lockPath}.${process.pid}.${crypto.randomBytes(16).toString('hex')}.quarantine`;
    try { fs.renameSync(this.lockPath, quarantine); }
    catch (error) {
      return (error as NodeJS.ErrnoException)?.code === 'ENOENT' ? 'missing' : 'changed';
    }

    let movedIdentity: MutationLockFileIdentity | null = null;
    let moved: CodexMutationLockV2 | null = null;
    try {
      movedIdentity = this.usableFileIdentity(fs.statSync(quarantine, { bigint: true }));
      moved = parseCodexMutationLockV2(fs.readFileSync(quarantine, 'utf8'));
    } catch {                                }
    const matches = !!movedIdentity
      && movedIdentity.dev === identity.dev
      && movedIdentity.ino === identity.ino
      && moved?.generation === generation;
    if (matches) {
      try { fs.unlinkSync(quarantine); return 'removed'; }
      catch {
        try { fs.linkSync(quarantine, this.lockPath); } catch {}
        return 'changed';
      }
    }

                                                                             
                                                                             
                                                                   
    try {
      fs.linkSync(quarantine, this.lockPath);
      try { fs.unlinkSync(quarantine); } catch {}
    } catch {                                                              }
    return 'changed';
  }

  private async retireConfirmedDeadMutationLock(): Promise<void> {
    let raw: string;
    let identity: MutationLockFileIdentity | null;
    try {
      identity = this.usableFileIdentity(fs.statSync(this.lockPath, { bigint: true }));
      raw = fs.readFileSync(this.lockPath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
      throw actionable(`The Codex ownership mutation lock could not be read (${error instanceof Error ? error.message : String(error)}).`, this.lockPath);
    }
    if (!identity) throw actionable('The Codex ownership mutation lock has no exact file identity.', this.lockPath);
    const lock = parseCodexMutationLockV2(raw);
    if (!lock) throw actionable('The Codex ownership mutation lock is corrupt or has an unsupported version.', this.lockPath);
    if (lock.homeFingerprint !== this.homeFingerprint) {
      throw actionable('The Codex ownership mutation lock belongs to a different isolated home.', this.lockPath);
    }
    const ownerProbe = await this.queryProcess(lock.owner.pid);
    const classification = classifyCodexMutationLockV2(lock, this.homeFingerprint, ownerProbe);
    if (classification.status !== 'stale') {
      throw actionable(`${classification.detail}.`, this.lockPath);
    }
    const removed = this.quarantineMutationLockIfExact(lock.generation, identity);
    if (removed === 'changed') {
      throw actionable('The confirmed-dead Codex ownership mutation lock changed while Apex was checking it.', this.lockPath);
    }
  }

  private async openMutationLock(): Promise<MutationLockHandle> {
    const owner = await this.resolveExactOwnerIdentity();
    for (let attempt = 0; attempt < 4; attempt++) {
      const created = this.tryCreateMutationLock(owner);
      if (created) return created;
      await this.retireConfirmedDeadMutationLock();
    }
    throw actionable('The Codex ownership mutation lock changed repeatedly during acquisition.', this.lockPath);
  }

  private ownerIdentityForSynchronousRelease(permit: CodexOwnershipPermit): CodexLeaseIdentity {
    if (permit.homeFingerprint === this.homeFingerprint
      && isLeaseIdentity(permit.owner)
      && permit.owner.pid === this.ownerPid) {
      return permit.owner;
    }
    throw actionable('Apex has no exact owner identity for synchronous Codex ownership release.', this.lockPath);
  }

  private openMutationLockSync(owner: CodexLeaseIdentity): MutationLockHandle {
    const created = this.tryCreateMutationLock(owner);
    if (created) return created;
    throw actionable('The Codex ownership mutation lock is busy; synchronous release does not guess that its owner is stale.', this.lockPath);
  }

  private closeMutationLock(handle: MutationLockHandle): void {
                                                                          
                                                                         
    this.quarantineMutationLockIfExact(handle.generation, handle.fileIdentity);
  }

  private removeIfGeneration(generation: string): boolean {
    let current: CodexAppServerLeaseV2 | null = null;
    try { current = parseCodexAppServerLeaseV2(fs.readFileSync(this.leasePath, 'utf8')); } catch { return false; }
    if (!current || current.generation !== generation) return false;
    try { fs.unlinkSync(this.leasePath); return true; } catch { return false; }
  }

  private async retireConfirmedDeadLegacyPidfile(): Promise<void> {
    let raw = '';
    try { raw = fs.readFileSync(this.legacyPidfilePath, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return;
      throw actionable(`The legacy Codex ownership record could not be read (${error instanceof Error ? error.message : String(error)}).`, this.legacyPidfilePath);
    }
    let pid = 0;
    try {
      const parsed = JSON.parse(raw) as { pid?: unknown };
      pid = Number(parsed.pid);
      if (!Number.isInteger(pid) || pid <= 0) throw new Error('invalid pid');
    } catch {
      throw actionable('The legacy Codex ownership record is corrupt.', this.legacyPidfilePath);
    }
    const probe = await this.queryProcess(pid);
    if (probe.status === 'unknown') throw actionable(`The legacy Codex owner could not be classified (${probe.error}).`, this.legacyPidfilePath);
    if (probe.status === 'live') throw actionable(`A live process still matches the legacy Codex owner PID ${pid}; legacy records lack enough identity data for a safe reap.`, this.legacyPidfilePath);
    try { fs.unlinkSync(this.legacyPidfilePath); }
    catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
        throw actionable(`The confirmed-dead legacy Codex record could not be retired (${error instanceof Error ? error.message : String(error)}).`, this.legacyPidfilePath);
      }
    }
  }

  private async classifyExistingLease(): Promise<'cleared'> {
    let raw: string;
    try { raw = fs.readFileSync(this.leasePath, 'utf8'); }
    catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return 'cleared';
      throw actionable(`The Codex ownership lease could not be read (${error instanceof Error ? error.message : String(error)}).`, this.leasePath);
    }
    const lease = parseCodexAppServerLeaseV2(raw);
    if (!lease) throw actionable('The Codex ownership lease is corrupt or has an unsupported version.', this.leasePath);
    if (lease.homeFingerprint !== this.homeFingerprint) {
      throw actionable('The Codex ownership lease belongs to a different isolated home.', this.leasePath);
    }
    const owner = await this.queryProcess(lease.owner.pid);
    let root: CodexProcessProbe | undefined;
    if (lease.root) {
      const ownerIsExact = owner.status === 'live' && codexLeaseIdentityMatches(lease.owner, owner.identity);
      if (!ownerIsExact && owner.status !== 'unknown') root = await this.queryProcess(lease.root.pid);
    }
    const classification = classifyCodexAppServerLeaseV2(lease, this.homeFingerprint, owner, root);
    if (classification.status !== 'stale') {
      throw actionable(`${classification.detail}.`, this.leasePath);
    }

    if (!this.removeIfGeneration(lease.generation)) {
      throw actionable('The confirmed-dead Codex lease changed while Apex was checking it.', this.leasePath);
    }
    return 'cleared';
  }

  async acquire(): Promise<CodexOwnershipPermit> {
    fs.mkdirSync(this.home, { recursive: true });
    const mutationLock = await this.openMutationLock();
    try {
      await this.retireConfirmedDeadLegacyPidfile();
      for (let attempt = 0; attempt < 3; attempt++) {
        const ownerProbe = await this.queryProcess(this.ownerPid);
        if (ownerProbe.status !== 'live') {
          const detail = ownerProbe.status === 'unknown' ? ownerProbe.error : 'owner process disappeared';
          throw actionable(`Apex could not establish its exact process identity (${detail}).`, this.leasePath);
        }
        let owner: CodexLeaseIdentity;
        try { owner = leaseIdentity(ownerProbe.identity); }
        catch (error) { throw actionable(`Apex process identity is incomplete (${error instanceof Error ? error.message : String(error)}).`, this.leasePath); }
        const generation = this.randomGeneration();
        if (!/^[a-f0-9]{32}$/.test(generation)) throw new Error('Codex ownership generation must be 128-bit lowercase hex');
        const now = this.now();
        const lease: CodexAppServerLeaseV2 = {
          version: 2,
          generation,
          homeFingerprint: this.homeFingerprint,
          owner,
          root: null,
          createdAt: now,
          updatedAt: now,
        };
        try {
          const fd = fs.openSync(this.leasePath, 'wx', 0o600);
          try { fs.writeFileSync(fd, `${JSON.stringify(lease)}\n`, 'utf8'); fs.fsyncSync(fd); }
          finally { fs.closeSync(fd); }
          return { generation, homeFingerprint: this.homeFingerprint, owner };
        } catch (error) {
          if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') {
            throw actionable(`Apex could not claim the isolated Codex home (${error instanceof Error ? error.message : String(error)}).`, this.leasePath);
          }
        }
        await this.classifyExistingLease();
      }
      throw actionable('The Codex ownership lease changed repeatedly during acquisition.', this.leasePath);
    } finally {
      this.closeMutationLock(mutationLock);
    }
  }

  async bindRoot(permit: CodexOwnershipPermit, rootPid: number): Promise<void> {
    if (permit.homeFingerprint !== this.homeFingerprint) throw new Error('Codex ownership permit belongs to a different home');
    const mutationLock = await this.openMutationLock();
    try {
      const probe = await this.queryProcess(rootPid);
      if (probe.status !== 'live') {
        const detail = probe.status === 'unknown' ? probe.error : 'spawned process disappeared';
        throw new Error(`Could not bind exact Codex app-server identity: ${detail}`);
      }
      const root = leaseIdentity(probe.identity);
      let lease: CodexAppServerLeaseV2 | null = null;
      try { lease = parseCodexAppServerLeaseV2(fs.readFileSync(this.leasePath, 'utf8')); } catch {                     }
      if (!lease || lease.generation !== permit.generation || lease.homeFingerprint !== permit.homeFingerprint) {
        throw new Error('Codex ownership lease changed before the spawned root was bound');
      }
      lease.root = root;
      lease.updatedAt = this.now();
      const temp = `${this.leasePath}.${process.pid}.${crypto.randomBytes(8).toString('hex')}.tmp`;
      let fd: number | null = null;
      try {
        fd = fs.openSync(temp, 'wx', 0o600);
        fs.writeFileSync(fd, `${JSON.stringify(lease)}\n`, 'utf8');
        fs.fsyncSync(fd);
        fs.closeSync(fd);
        fd = null;
        const current = parseCodexAppServerLeaseV2(fs.readFileSync(this.leasePath, 'utf8'));
        if (!current || current.generation !== permit.generation) {
          throw new Error('Codex ownership lease changed during root binding');
        }
        fs.renameSync(temp, this.leasePath);
      } finally {
        if (fd !== null) { try { fs.closeSync(fd); } catch {} }
        try { fs.unlinkSync(temp); } catch {}
      }
    } finally {
      this.closeMutationLock(mutationLock);
    }
  }

                                                                              
  release(permit: CodexOwnershipPermit, deathConfirmed: boolean): boolean {
    if (!deathConfirmed || permit.homeFingerprint !== this.homeFingerprint) return false;
    const owner = this.ownerIdentityForSynchronousRelease(permit);
    const mutationLock = this.openMutationLockSync(owner);
    try { return this.removeIfGeneration(permit.generation); }
    finally { this.closeMutationLock(mutationLock); }
  }
}

export const CODEX_APP_SERVER_LEASE_FILE = LEASE_FILE;
