import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

                                                                                            
                                                                                            
                                                                                            
                                                                                            
                                                                                             
                                                                                       
                                                  
  
                                                                                             
                                                                                          
                                                                                              
                                                                                             
                                                                                                
  
                                                                                              
                                                                                              
                                      

export interface SandboxExecResult {
  stdout: string;
  stderr: string;
  code: number;
  timedOut: boolean;
  sandboxed: true;
  container: string;
}

export interface SandboxStatus {
  available: boolean;
  engine: 'docker' | null;
  version: string | null;
  reason: string | null;
  containers: number;
  image: string;
  dockerAccess: {
    supported: boolean;
    transport: 'unix-socket' | null;
    endpoint: string | null;
    reason: string | null;
  };
  storage: SandboxStorageStatus;
}

export interface SandboxStorageInventory {
  workspaceBytes: number;
  workspaceEntries: number;
  globalBytes: number;
  globalEntries: number;
  freeBytes: number;
  complete?: boolean;
}

export interface SandboxStorageStatus extends SandboxStorageInventory {
  admitted: boolean;
  code: SandboxStorageQuotaCode | null;
  reason: string | null;
  resetTool: 'sandbox_reset';
}

export interface SandboxScratchOwner {
  schema: 'apex-sandbox-owner/v1';
  workspaceKey: string;
  workspaceDir: string;
  createdAt: number;
  lastUsedAt: number;
  generation: string;
}

export interface SandboxScratchInventoryRow {
  workspaceKey: string;
  owner: { workspaceDir: string } | null;
  lastUsedAt: number;
  bytes: number;
  entries: number;
  empty: boolean;
  complete: boolean;
  generation: string | null;
}

export interface SandboxScratchArchiveReceipt {
  schema: 'apex-sandbox-archive-prepare/v1';
  workspaceKey: string;
  workspaceDir: string;
  generation: string;
  bytes: number;
  entries: number;
  treeHash: string;
  preparedAt: number;
}

export type SandboxStorageQuotaCode =
  | 'workspace-bytes'
  | 'workspace-entries'
  | 'global-bytes'
  | 'free-space'
  | 'inventory-incomplete';

export const SANDBOX_STORAGE_LIMITS = Object.freeze({
  workspaceBytes: 4 * 1024 ** 3,
  workspaceEntries: 250_000,
  globalBytes: 12 * 1024 ** 3,
  freeBytesFloor: 10 * 1024 ** 3,
});

export class SandboxStorageQuotaError extends Error {
  readonly code: SandboxStorageQuotaCode;
  readonly storage: SandboxStorageStatus;
  constructor(storage: SandboxStorageStatus) {
    super(storage.reason || 'Sandbox scratch storage admission failed. Use sandbox_reset for this workspace.');
    this.name = 'SandboxStorageQuotaError';
    this.code = storage.code || 'inventory-incomplete';
    this.storage = storage;
  }
}

interface DockerAccessSpec {
  image: string;
  socketSource: string;
}

interface SandboxContainerActivity {
  lastActivityAt: number;
  activeExecs: number;
}

type DockerRunResult = { stdout: string; stderr: string; code: number; timedOut: boolean };
type DockerRunner = (args: string[], timeoutMs: number, input?: string) => Promise<DockerRunResult>;
type SandboxWorkspaceUsage = { workspaceBytes: number; workspaceEntries: number };
type SandboxStorageLedger = {
  workspaces: Map<string, SandboxWorkspaceUsage>;
  globalBytes: number;
  globalEntries: number;
  freeBytes: number;
  complete: boolean;
};

const DEFAULT_IMAGE = 'node:20-bookworm';
const LABEL_KIND = 'apex-sbx';
const MAX_INVENTORY_ENTRIES = 1_000_000;
const MAX_SANDBOX_WORKSPACE_ROOTS = 4_096;
const SANDBOX_OWNER_FILE = '.apex-sandbox-owner.json';

export function sandboxWorkspaceKey(workspaceDir: string): string {
  return crypto.createHash('sha256').update((workspaceDir || 'default').toLowerCase()).digest('hex').slice(0, 12);
}

function normalizedPath(value: string): string {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function exactChild(root: string, name: string): string | null {
  if (!name || path.basename(name) !== name || name === '.' || name === '..') return null;
  const candidate = path.resolve(root, name);
  return path.dirname(candidate) === path.resolve(root) ? candidate : null;
}

function readSandboxOwner(root: string, expectedKey: string): SandboxScratchOwner | null {
  try {
    const ownerPath = path.join(root, SANDBOX_OWNER_FILE);
    const stat = fs.lstatSync(ownerPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 64 * 1024) return null;
    const parsed = JSON.parse(fs.readFileSync(ownerPath, 'utf8')) as SandboxScratchOwner;
    if (parsed.schema !== 'apex-sandbox-owner/v1'
      || parsed.workspaceKey !== expectedKey
      || parsed.workspaceDir.length > 4_096
      || sandboxWorkspaceKey(parsed.workspaceDir) !== expectedKey
      || !Number.isFinite(parsed.createdAt)
      || !Number.isFinite(parsed.lastUsedAt)
      || typeof parsed.generation !== 'string'
      || !/^[a-f0-9]{32}$/.test(parsed.generation)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSandboxOwner(root: string, owner: SandboxScratchOwner): void {
  const target = path.join(root, SANDBOX_OWNER_FILE);
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(temp, 'wx', 0o600);
    fs.writeFileSync(descriptor, JSON.stringify(owner), 'utf8');
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    fs.renameSync(temp, target);
  } finally {
    if (descriptor !== undefined) try { fs.closeSync(descriptor); } catch {}
    try { fs.rmSync(temp, { force: true }); } catch {}
  }
}

async function sandboxTreeHash(root: string): Promise<string> {
  const stat = await fs.promises.lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()
    || normalizedPath(fs.realpathSync.native(root)) !== normalizedPath(root)) {
    throw new Error('Sandbox archive refused an unsafe scratch root.');
  }
  const digest = crypto.createHash('sha256');
  const pending = [root];
  let entries = 0;
  while (pending.length) {
    const current = pending.pop()!;
    const names = (await fs.promises.readdir(current)).sort().reverse();
    for (const name of names) {
      if (!name || path.basename(name) !== name || name === '.' || name === '..') {
        throw new Error('Sandbox archive found an unsafe path segment.');
      }
      entries += 1;
      if (entries > MAX_INVENTORY_ENTRIES) throw new Error('Sandbox archive tree exceeds its bounded inventory.');
      const child = path.join(current, name);
      const childStat = await fs.promises.lstat(child);
      const kind = childStat.isSymbolicLink() ? 'l' : childStat.isDirectory() ? 'd' : childStat.isFile() ? 'f' : 'x';
      if (kind === 'x') throw new Error('Sandbox archive found an unsupported filesystem node.');
      digest.update(JSON.stringify([
        path.relative(root, child).replaceAll('\\', '/'),
        kind,
        Math.max(0, childStat.size),
        childStat.mtimeMs,
      ]));
      if (kind === 'd') pending.push(child);
      if (entries % 1_000 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  return digest.digest('hex');
}

async function freeSandboxStorageBytes(scratchRoot: string): Promise<number | null> {
  try {
    const statfs = await fs.promises.statfs(scratchRoot);
    return Number(statfs.bavail) * Number(statfs.bsize);
  } catch {
    return null;
  }
}

async function inventoryAllSandboxStorage(scratchRoot: string, workspaceKeys: ReadonlySet<string>): Promise<SandboxStorageLedger> {
  const workspaces = new Map<string, SandboxWorkspaceUsage>();
  for (const key of workspaceKeys) workspaces.set(key, { workspaceBytes: 0, workspaceEntries: 0 });
  const ledger: SandboxStorageLedger = {
    workspaces,
    globalBytes: 0,
    globalEntries: 0,
    freeBytes: await freeSandboxStorageBytes(scratchRoot) ?? 0,
    complete: true,
  };
  if (ledger.freeBytes === 0) ledger.complete = false;
  let rootStat: fs.Stats;
  try { rootStat = await fs.promises.lstat(scratchRoot); }
  catch { return ledger; }
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) return { ...ledger, complete: false };
  const pending = [scratchRoot];
  while (pending.length) {
    const current = pending.pop()!;
    let names: string[];
    try { names = await fs.promises.readdir(current); }
    catch { ledger.complete = false; continue; }
    for (const name of names) {
      if (ledger.globalEntries >= MAX_INVENTORY_ENTRIES) return { ...ledger, complete: false };
      if (!name || path.basename(name) !== name || name === '.' || name === '..') {
        ledger.complete = false;
        continue;
      }
      const child = path.join(current, name);
      let stat: fs.Stats;
      try { stat = await fs.promises.lstat(child); }
      catch { ledger.complete = false; continue; }
      ledger.globalEntries += 1;
      ledger.globalBytes += Math.max(0, stat.size);
      const relative = path.relative(scratchRoot, child);
      const first = relative.split(path.sep)[0];
      const workspace = workspaces.get(first);
      if (workspace && relative !== first) {
        workspace.workspaceEntries += 1;
        workspace.workspaceBytes += Math.max(0, stat.size);
      }
      if (stat.isDirectory() && !stat.isSymbolicLink()) pending.push(child);
      if (ledger.globalEntries % 1_000 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  return ledger;
}

async function inventorySandboxStorage(scratchRoot: string, workspaceKey: string): Promise<SandboxStorageInventory> {
  const ledger = await inventoryAllSandboxStorage(scratchRoot, new Set([workspaceKey]));
  const workspace = ledger.workspaces.get(workspaceKey) || { workspaceBytes: 0, workspaceEntries: 0 };
  return { ...workspace, globalBytes: ledger.globalBytes, globalEntries: ledger.globalEntries, freeBytes: ledger.freeBytes, complete: ledger.complete };
}

async function removeExactScratchTree(root: string): Promise<{ removedEntries: number; removedBytes: number }> {
  let rootStat: fs.Stats;
  try { rootStat = fs.lstatSync(root); }
  catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return { removedEntries: 0, removedBytes: 0 };
    throw error;
  }
  const normalized = (value: string) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()
      || normalized(fs.realpathSync.native(root)) !== normalized(root)) {
    throw new Error('Sandbox reset refused an unsafe scratch root.');
  }
  let removedEntries = 0;
  let removedBytes = 0;
  let operations = 0;
  const pending: Array<{ file: string; visited: boolean }> = [{ file: root, visited: false }];
  while (pending.length) {
    const current = pending.pop()!;
    const stat = await fs.promises.lstat(current.file);
    if (stat.isSymbolicLink()) {
      await fs.promises.unlink(current.file);
      removedEntries += 1;
    } else if (stat.isDirectory()) {
      if (!current.visited) {
        pending.push({ file: current.file, visited: true });
        const names = await fs.promises.readdir(current.file);
        for (const name of names) {
          if (!name || path.basename(name) !== name || name === '.' || name === '..') {
            throw new Error('Sandbox reset found an unsafe path segment.');
          }
          pending.push({ file: path.join(current.file, name), visited: false });
        }
      } else {
        await fs.promises.rmdir(current.file);
        removedEntries += 1;
      }
    } else if (stat.isFile()) {
      await fs.promises.unlink(current.file);
      removedEntries += 1;
      removedBytes += Math.max(0, stat.size);
    } else {
      throw new Error(`Sandbox reset found an unsupported filesystem node: ${current.file}`);
    }
    operations += 1;
    if (operations % 1_000 === 0) await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return { removedEntries, removedBytes };
}

                                                                                  
                                                                                  
                                                                                      
                                                                                   
                                                                       
const IMAGE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/:@-]*$/;
function isSafeImage(img: unknown): img is string {
  return typeof img === 'string' && img.length > 0 && img.length <= 256 && IMAGE_REF_RE.test(img);
}

export class SandboxBridge {
  private scratchRoot: string;
  private instanceId: string;
  private image: string;
  private available: boolean | null = null;                                       
  private probeReason: string | null = null;
  private dockerVersion: string | null = null;
  private engineOs: 'linux' | 'windows' | null = null;
  private engineContext: string | null = null;
  private engineEndpoint: string | null = null;
  private dockerAccessReason: string | null = null;
  private dockerImageEnsuring: Promise<DockerAccessSpec | null> | null = null;
  private containers = new Map<string, string>();                                  
  private containerActivity = new Map<string, SandboxContainerActivity>();
  private reaping = new Map<string, Promise<boolean>>();
  private ensuring = new Map<string, Promise<string | null>>();                              
  private resetting = new Set<string>();
  private swept = false;                                                                            
  private shuttingDown = false;
  private inventory: (scratchRoot: string, workspaceKey: string) => SandboxStorageInventory | Promise<SandboxStorageInventory>;
  private monitorInventory: (scratchRoot: string, workspaceKeys: ReadonlySet<string>) => SandboxStorageLedger | Promise<SandboxStorageLedger>;
  private freeSpace: (scratchRoot: string) => number | null | Promise<number | null>;
  private dockerRunner: DockerRunner | null;
  private quotaFreeCheckIntervalMs: number;
  private quotaInventoryIntervalMs: number;
  private storageMonitorP: Promise<void> | null = null;
  private storageMonitorTimer: ReturnType<typeof setTimeout> | null = null;
  private storageMonitorWake: (() => void) | null = null;
  private storageViolations = new Map<string, SandboxStorageStatus>();

  constructor(opts: {
    scratchRoot: string;
    image?: string;
    inventory?: (scratchRoot: string, workspaceKey: string) => SandboxStorageInventory | Promise<SandboxStorageInventory>;
    monitorInventory?: (scratchRoot: string, workspaceKeys: ReadonlySet<string>) => SandboxStorageLedger | Promise<SandboxStorageLedger>;
    freeSpace?: (scratchRoot: string) => number | null | Promise<number | null>;
    dockerRunner?: DockerRunner;
    quotaFreeCheckIntervalMs?: number;
    quotaInventoryIntervalMs?: number;
  }) {
    this.scratchRoot = opts.scratchRoot;
                                                                          
    this.image = isSafeImage(opts.image) ? opts.image : DEFAULT_IMAGE;
                                                                                     
    this.instanceId = `${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    this.inventory = opts.inventory || inventorySandboxStorage;
    this.monitorInventory = opts.monitorInventory || inventoryAllSandboxStorage;
    this.freeSpace = opts.freeSpace || freeSandboxStorageBytes;
    this.dockerRunner = opts.dockerRunner || null;
    this.quotaFreeCheckIntervalMs = Number.isFinite(opts.quotaFreeCheckIntervalMs)
      ? Math.min(5_000, Math.max(1, Number(opts.quotaFreeCheckIntervalMs)))
      : 500;
    this.quotaInventoryIntervalMs = Number.isFinite(opts.quotaInventoryIntervalMs)
      ? Math.min(60_000, Math.max(1, Number(opts.quotaInventoryIntervalMs)))
      : 60_000;
    try { fs.mkdirSync(this.scratchRoot, { recursive: true }); } catch {}
  }

                                                                                 
  setImage(image: string): void { if (isSafeImage(image)) this.image = image; }

                                                                                        
                                                                              
  private runDocker(args: string[], timeoutMs = 20000, input?: string): Promise<DockerRunResult> {
    const safeTimeout = Math.min(600_000, Math.max(1000, timeoutMs));
    if (this.dockerRunner) return this.dockerRunner([...args], safeTimeout, input);
    return new Promise((resolve) => {
      let child;
      try { child = spawn('docker', args, { windowsHide: true }); }
      catch (e) { resolve({ stdout: '', stderr: e instanceof Error ? e.message : String(e), code: -1, timedOut: false }); return; }
      let stdout = '', stderr = '', timedOut = false, settled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const finish = (r: { stdout: string; stderr: string; code: number; timedOut: boolean }) => {
        if (settled) return; settled = true; if (timer) clearTimeout(timer); resolve(r);
      };
      timer = setTimeout(() => { timedOut = true; try { child.kill('SIGKILL'); } catch {} setTimeout(() => finish({ stdout, stderr: stderr + '\n[docker command timed out]', code: -1, timedOut }), 500); }, safeTimeout);
      child.stdout?.on('data', (d) => { stdout += d.toString(); if (stdout.length > 8_000_000) stdout = stdout.slice(-8_000_000); });
      child.stderr?.on('data', (d) => { stderr += d.toString(); if (stderr.length > 2_000_000) stderr = stderr.slice(-2_000_000); });
      child.on('error', (e) => finish({ stdout, stderr: (stderr ? stderr + '\n' : '') + (e instanceof Error ? e.message : String(e)), code: -1, timedOut }));
      child.on('close', (code) => finish({ stdout, stderr, code: code == null ? -1 : code, timedOut }));
      if (input != null) { try { child.stdin?.write(input); child.stdin?.end(); } catch {} }
    });
  }

                                                                                         
  async probe(force = false): Promise<boolean> {
    if (this.available !== null && !force) return this.available;
    if (force) this.dockerAccessReason = null;
    const r = await this.runDocker(
      ['version', '--format', '{{.Server.Version}}|{{.Server.Os}}|{{.Client.Context}}'],
      8000,
    );
    const [version = '', engineOs = '', context = ''] = r.stdout.trim().split('|');
    if (r.code === 0 && version && !/error|cannot find|daemon/i.test(r.stdout)) {
      this.dockerVersion = version;
      this.engineOs = engineOs === 'linux' || engineOs === 'windows' ? engineOs : null;
      this.engineContext = context || null;
      this.engineEndpoint = null;
      if (this.engineContext) {
        const endpoint = await this.runDocker(
          ['context', 'inspect', this.engineContext, '--format', '{{.Endpoints.docker.Host}}'],
          8000,
        );
        if (endpoint.code === 0 && endpoint.stdout.trim()) this.engineEndpoint = endpoint.stdout.trim();
      }
      if (this.engineOs !== 'linux') {
        this.available = false;
        this.probeReason = this.engineOs === 'windows'
          ? 'Docker is using Windows containers; switch Docker Desktop to the Linux Docker engine'
          : 'Docker engine type is unknown; Apex requires a Linux Docker engine';
      } else {
        this.available = true;
        this.probeReason = null;
      }
    } else {
      this.available = false; this.dockerVersion = null;
      this.engineOs = null; this.engineContext = null; this.engineEndpoint = null;
      this.probeReason = (r.stderr || r.stdout || 'docker not reachable').split('\n')[0].slice(0, 200);
    }
    return this.available;
  }

  private keyFor(workspaceDir: string): string {
    return crypto.createHash('sha256').update((workspaceDir || 'default').toLowerCase()).digest('hex').slice(0, 12);
  }
  private containerKeyFor(workspaceDir: string, dockerAccess: boolean): string {
    const workspaceKey = this.keyFor(workspaceDir);
    return dockerAccess ? `${workspaceKey}-docker-${this.instanceId}` : workspaceKey;
  }
  private scratchFor(key: string): string {
    const dir = exactChild(this.scratchRoot, key);
    if (!dir || !/^[a-f0-9]{12}$/.test(key)) throw new Error('Sandbox scratch key is invalid.');
    fs.mkdirSync(dir, { recursive: true });
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || stat.isSymbolicLink()
      || normalizedPath(fs.realpathSync.native(dir)) !== normalizedPath(dir)) {
      throw new Error('Sandbox scratch root is unsafe.');
    }
    return dir;
  }

  async touchWorkspaceScratch(workspaceDir: string, now = Date.now()): Promise<string> {
    const workspaceKey = this.keyFor(workspaceDir);
    const dir = this.scratchFor(workspaceKey);
    const previous = readSandboxOwner(dir, workspaceKey);
    const at = Number.isFinite(now) && now >= 0 ? Number(now) : Date.now();
    writeSandboxOwner(dir, {
      schema: 'apex-sandbox-owner/v1',
      workspaceKey,
      workspaceDir: path.resolve(workspaceDir || 'default'),
      createdAt: previous?.createdAt ?? at,
      lastUsedAt: at,
      generation: crypto.randomBytes(16).toString('hex'),
    });
    return dir;
  }

  private storageStatusFromInventory(inventory: SandboxStorageInventory): SandboxStorageStatus {
    let code: SandboxStorageQuotaCode | null = null;
    let reason: string | null = null;
    if (inventory.complete === false) {
      code = 'inventory-incomplete';
      reason = 'Sandbox scratch inventory could not be completed safely. Use sandbox_reset for this workspace, then retry.';
    } else if (inventory.workspaceBytes >= SANDBOX_STORAGE_LIMITS.workspaceBytes) {
      code = 'workspace-bytes';
      reason = `Sandbox scratch reached the 4 GiB workspace limit (${inventory.workspaceBytes} bytes). Use sandbox_reset for this workspace.`;
    } else if (inventory.workspaceEntries >= SANDBOX_STORAGE_LIMITS.workspaceEntries) {
      code = 'workspace-entries';
      reason = `Sandbox scratch reached the 250000-entry workspace limit (${inventory.workspaceEntries} entries). Use sandbox_reset for this workspace.`;
    } else if (inventory.globalBytes >= SANDBOX_STORAGE_LIMITS.globalBytes) {
      code = 'global-bytes';
      reason = `Sandbox scratch reached the 12 GiB global limit (${inventory.globalBytes} bytes). Reset an affected workspace with sandbox_reset.`;
    } else if (inventory.freeBytes <= SANDBOX_STORAGE_LIMITS.freeBytesFloor) {
      code = 'free-space';
      reason = `Sandbox admission preserves a 10 GiB free-space floor (${inventory.freeBytes} bytes free). Use sandbox_reset for this workspace or free disk space.`;
    }
    return { ...inventory, admitted: code === null, code, reason, resetTool: 'sandbox_reset' };
  }

  async storageStatus(workspaceDir: string): Promise<SandboxStorageStatus> {
    const workspaceKey = this.keyFor(workspaceDir);
    const priorViolation = this.storageViolations.get(workspaceKey);
    if (priorViolation) return priorViolation;
    let inventory: SandboxStorageInventory;
    try { inventory = await this.inventory(this.scratchRoot, workspaceKey); }
    catch {
      inventory = { workspaceBytes: 0, workspaceEntries: 0, globalBytes: 0, globalEntries: 0, freeBytes: 0, complete: false };
    }
    return this.storageStatusFromInventory(inventory);
  }

  async assertStorageAdmission(workspaceDir: string): Promise<SandboxStorageStatus> {
    const storage = await this.storageStatus(workspaceDir);
    if (!storage.admitted) throw new SandboxStorageQuotaError(storage);
    return storage;
  }

  private workspaceKeysWithContainers(): Set<string> {
    const keys = new Set<string>();
    for (const key of this.containers.keys()) keys.add(key.split('-docker-', 1)[0]);
    return keys;
  }

  private async enforceStorageViolation(workspaceKey: string, storage: SandboxStorageStatus): Promise<void> {
    if (!this.storageViolations.has(workspaceKey)) this.storageViolations.set(workspaceKey, storage);
    const targets = [...this.containers.entries()].filter(([key]) => key === workspaceKey || key.startsWith(`${workspaceKey}-docker-`));
    for (const [key, name] of targets) {
      if (this.containers.get(key) !== name) continue;
                                                                               
                                                                               
      const removed = await this.runDocker(['rm', '-f', name], 8000)
        .catch(() => ({ stdout: '', stderr: '', code: -1, timedOut: false }));
      if (removed.code === 0 && this.containers.get(key) === name) {
        this.containers.delete(key);
        this.containerActivity.delete(key);
      }
    }
  }

  private waitForStorageMonitor(): Promise<void> {
    return new Promise((resolve) => {
      this.storageMonitorWake = () => {
        if (this.storageMonitorTimer) clearTimeout(this.storageMonitorTimer);
        this.storageMonitorTimer = null;
        this.storageMonitorWake = null;
        resolve();
      };
      this.storageMonitorTimer = setTimeout(() => this.storageMonitorWake?.(), this.quotaFreeCheckIntervalMs);
    });
  }

  private startStorageMonitor(): void {
    if (this.storageMonitorP || this.shuttingDown || this.containers.size === 0) return;
    this.storageMonitorP = (async () => {
      let nextInventoryAt = 0;
      while (!this.shuttingDown && this.containers.size > 0) {
        const keys = this.workspaceKeysWithContainers();
        const violated = [...keys].filter((key) => this.storageViolations.has(key));
        if (violated.length > 0) {
          for (const workspaceKey of violated) {
            await this.enforceStorageViolation(workspaceKey, this.storageViolations.get(workspaceKey)!);
          }
          if (!this.shuttingDown && this.containers.size > 0) await this.waitForStorageMonitor();
          continue;
        }
        let freeBytes: number | null;
        try { freeBytes = await this.freeSpace(this.scratchRoot); }
        catch { freeBytes = null; }
        if (freeBytes == null || freeBytes <= SANDBOX_STORAGE_LIMITS.freeBytesFloor) {
          for (const workspaceKey of keys) {
            const status = this.storageStatusFromInventory({
              workspaceBytes: 0,
              workspaceEntries: 0,
              globalBytes: 0,
              globalEntries: 0,
              freeBytes: freeBytes ?? 0,
              complete: freeBytes != null,
            });
            await this.enforceStorageViolation(workspaceKey, status);
          }
          continue;
        }
        if (Date.now() >= nextInventoryAt) {
          let ledger: SandboxStorageLedger;
          try { ledger = await this.monitorInventory(this.scratchRoot, keys); }
          catch {
            ledger = { workspaces: new Map(), globalBytes: 0, globalEntries: 0, freeBytes, complete: false };
          }
          nextInventoryAt = Date.now() + this.quotaInventoryIntervalMs;
          for (const workspaceKey of keys) {
            const usage = ledger.workspaces.get(workspaceKey) || { workspaceBytes: 0, workspaceEntries: 0 };
            const status = this.storageStatusFromInventory({
              ...usage,
              globalBytes: ledger.globalBytes,
              globalEntries: ledger.globalEntries,
              freeBytes: ledger.freeBytes,
              complete: ledger.complete,
            });
            if (!status.admitted) await this.enforceStorageViolation(workspaceKey, status);
          }
        }
        if (!this.shuttingDown && this.containers.size > 0) await this.waitForStorageMonitor();
      }
    })().finally(() => {
      this.storageMonitorP = null;
      if (!this.shuttingDown && this.containers.size > 0) this.startStorageMonitor();
    });
  }

  private dockerSocketSource(): string | null {
    if (this.engineOs !== 'linux') {
      this.dockerAccessReason = this.engineOs === 'windows'
        ? 'Docker is using Windows containers; switch Docker Desktop to the Linux Docker engine'
        : 'Docker host access requires a Linux Docker engine';
      return null;
    }
                                                                             
                                                                                
    if (process.platform === 'win32') {
      if (this.engineEndpoint?.startsWith('npipe://')) return '/var/run/docker.sock';
      this.dockerAccessReason = this.engineEndpoint
        ? `Docker context endpoint ${this.engineEndpoint} is not a local Docker Desktop named pipe`
        : 'Docker Desktop context did not expose its local engine named pipe';
      return null;
    }
    if (this.engineEndpoint?.startsWith('unix://')) {
      try { return decodeURIComponent(this.engineEndpoint.slice('unix://'.length)); }
      catch { return this.engineEndpoint.slice('unix://'.length); }
    }
    if (process.platform === 'linux' && fs.existsSync('/var/run/docker.sock')) return '/var/run/docker.sock';
    this.dockerAccessReason = this.engineEndpoint
      ? `Docker context endpoint ${this.engineEndpoint} is not a local Unix socket`
      : 'Docker context did not expose a local Unix socket';
    return null;
  }

  private async ensureDockerAccessImage(): Promise<DockerAccessSpec | null> {
    if (!(await this.probe())) {
      this.dockerAccessReason = this.probeReason || 'Docker engine is not reachable';
      return null;
    }
    const socketSource = this.dockerSocketSource();
    if (!socketSource) return null;
    const cliVersion = this.dockerVersion?.match(/^(\d+\.\d+\.\d+)/)?.[1] || null;
    if (!cliVersion) {
      this.dockerAccessReason = `Docker server version ${this.dockerVersion || '(unknown)'} cannot select a compatible Linux CLI image`;
      return null;
    }
    const safeImage = isSafeImage(this.image) ? this.image : DEFAULT_IMAGE;
    const image = `apex-sbx-docker-${crypto.createHash('sha256').update(`${safeImage}|${cliVersion}`).digest('hex').slice(0, 12)}`;
    const cached = await this.runDocker(['image', 'inspect', image], 8000);
    if (cached.code === 0) {
      this.dockerAccessReason = null;
      return { image, socketSource };
    }
    if (this.dockerImageEnsuring) return this.dockerImageEnsuring;
    this.dockerImageEnsuring = (async () => {
      const dockerfile =
        `FROM docker:${cliVersion}-cli AS docker_cli\n` +
        `FROM ${safeImage}\n` +
        'COPY --from=docker_cli /usr/local/bin/docker /usr/local/bin/docker\n';
      const built = await this.runDocker(['build', '--tag', image, '-'], 180000, dockerfile);
      if (built.code !== 0) {
        const detail = (built.stderr || built.stdout || 'image build failed').trim().split('\n').slice(-1)[0].slice(0, 240);
        this.dockerAccessReason = `Docker client setup failed: ${detail}`;
        return null;
      }
      this.dockerAccessReason = null;
      return { image, socketSource };
    })();
    try { return await this.dockerImageEnsuring; }
    finally { this.dockerImageEnsuring = null; }
  }

                                                                                           
                                                                                          
                                                                                         
  async ensureContainer(workspaceDir: string, ports: number[] = []): Promise<string | null> {
    return this.ensureContainerWithCapabilities(workspaceDir, ports, false);
  }

  private async ensureContainerWithCapabilities(workspaceDir: string, ports: number[] = [], dockerAccess = false): Promise<string | null> {
    if (this.shuttingDown) return null;
    if (!(await this.probe())) return null;
    await this.assertStorageAdmission(workspaceDir);
                                                                                         
                                                                                          
    if (!this.swept) { this.swept = true; void this.sweepOrphansOnBoot().catch(() => {}); }
    const workspaceKey = this.keyFor(workspaceDir);
    if (this.resetting.has(workspaceKey)) throw new Error('Sandbox reset is in progress for this workspace. Retry the command after reset finishes.');
    const key = this.containerKeyFor(workspaceDir, dockerAccess);
                                                                                 
                                                                                
                                                                 
    const reapInFlight = this.reaping.get(key);
    if (reapInFlight) await reapInFlight.catch(() => false);
    const existing = this.containers.get(key);
    if (existing) {
                                                                  
      const insp = await this.runDocker(['inspect', '-f', '{{.State.Running}}', existing], 8000);
      if (insp.code === 0 && insp.stdout.trim() === 'true') {
        const activity = this.containerActivity.get(key) || { lastActivityAt: Date.now(), activeExecs: 0 };
        activity.lastActivityAt = Date.now();
        this.containerActivity.set(key, activity);
        this.startStorageMonitor();
        return existing;
      }
      this.containers.delete(key);
      this.containerActivity.delete(key);
      await this.runDocker(['rm', '-f', existing], 8000).catch(() => {});
    }
                                                         
    const inflight = this.ensuring.get(key);
    if (inflight) return inflight;
    const p = (async (): Promise<string | null> => {
      const dockerSpec = dockerAccess ? await this.ensureDockerAccessImage() : null;
      if (dockerAccess && !dockerSpec) {
        this.ensuring.delete(key);
        return null;
      }
      if (this.shuttingDown) {
        this.ensuring.delete(key);
        return null;
      }
      const name = `apex-sbx-${key}`;
                                                                                          
      await this.runDocker(['rm', '-f', name], 8000).catch(() => {});
                                                                             
                                                                               
      const scratch = await this.touchWorkspaceScratch(workspaceDir);
      const args = ['run', '-d', '--name', name,
        '--label', `${LABEL_KIND}=1`, '--label', `apex-instance=${this.instanceId}`,
        '--label', `apex-workspace=${workspaceKey}`,
        '-v', `${scratch}:/workspace`, '-w', '/workspace',
                                                                                            
        '--memory', '2g', '--cpus', '2', '--pids-limit', '512'];
      for (const port of ports) if (Number.isInteger(port) && port > 0 && port < 65536) args.push('-p', `${port}:${port}`);
      if (dockerSpec) {
        args.push(
          '--mount', `type=bind,source=${dockerSpec.socketSource},target=/var/run/docker.sock`,
          '-e', 'DOCKER_HOST=unix:///var/run/docker.sock',
        );
      }
                                                                                      
                                                                                      
      const safeImage = isSafeImage(this.image) ? this.image : DEFAULT_IMAGE;
      args.push('--', dockerSpec?.image || safeImage, 'sleep', 'infinity');
      const r = await this.runDocker(args, 90000);                                
      if (this.shuttingDown) {
        if (r.code === 0) await this.runDocker(['rm', '-f', name], 8000).catch(() => {});
        this.ensuring.delete(key);
        return null;
      }
      if (r.code !== 0) {
        if (dockerAccess) {
          const detail = (r.stderr || r.stdout || 'container start failed').trim().split('\n')[0].slice(0, 240);
          this.dockerAccessReason = `Docker-capable sandbox could not start: ${detail}`;
        }
        this.ensuring.delete(key);
        return null;                             
      }
      if (dockerSpec) {
        const connected = await this.runDocker(
          ['exec', name, 'docker', 'version', '--format', '{{.Server.Version}}'],
          12000,
        );
        if (connected.code !== 0 || !connected.stdout.trim()) {
          const detail = (connected.stderr || connected.stdout || 'daemon connection failed').trim().split('\n')[0].slice(0, 240);
          this.dockerAccessReason = `Docker socket is not reachable inside the sandbox: ${detail}`;
          await this.runDocker(['rm', '-f', name], 8000).catch(() => {});
          this.ensuring.delete(key);
          return null;
        }
        this.dockerAccessReason = null;
      }
      this.containers.set(key, name);
      this.containerActivity.set(key, { lastActivityAt: Date.now(), activeExecs: 0 });
      this.startStorageMonitor();
      this.ensuring.delete(key);
      return name;
    })();
    this.ensuring.set(key, p);
    return p;
  }

                                                                                            
                                                                                  
  async exec(
    command: string,
    opts: { workspaceDir?: string; timeoutMs?: number; env?: Record<string, string>; signal?: AbortSignal; ports?: number[]; docker?: boolean } = {},
  ): Promise<SandboxExecResult | null> {
    const workspaceDir = opts.workspaceDir || 'default';
    const dockerAccess = opts.docker === true;
    const key = this.containerKeyFor(workspaceDir, dockerAccess);
    const container = await this.ensureContainerWithCapabilities(workspaceDir, opts.ports || [], dockerAccess);
    if (!container) return null;
    const activity = this.containerActivity.get(key) || { lastActivityAt: Date.now(), activeExecs: 0 };
    activity.activeExecs += 1;
    activity.lastActivityAt = Date.now();
    this.containerActivity.set(key, activity);
    try { await this.assertStorageAdmission(workspaceDir); }
    catch (error) {
      activity.activeExecs = Math.max(0, activity.activeExecs - 1);
      activity.lastActivityAt = Date.now();
      throw error;
    }
    const timeoutMs = Math.min(600_000, Math.max(1000, opts.timeoutMs || 60000));
                                                                             
                                                                                  
                                                                               
                                                                              
                                                                              
                                                                          
                                                                            
                                         
    const execTag = `apexsbx-${crypto.randomBytes(8).toString('hex')}`;
    const args = ['exec'];
    for (const [k, v] of Object.entries(opts.env || {})) args.push('-e', `${k}=${v}`);
    args.push('-w', '/workspace', container, 'bash', '-lc', command, execTag);
    //      caller abort                                         
                                                                                 
                                           
    let killed = false;
    let execSettled = false;
    let killInFlight: Promise<void> | null = null;
    const sendScopedSignal = async (signal: 'TERM' | 'KILL'): Promise<void> => {
      await this.runDocker(
        ['exec', '-e', `APEX_SBX_TAG=${execTag}`, container, 'bash', '-lc',
          `for p in $(pgrep -f "$APEX_SBX_TAG" 2>/dev/null); do pkill -${signal} -P "$p" 2>/dev/null; kill -${signal} "$p" 2>/dev/null; done; true`],
        5000,
      ).catch(() => ({ stdout: '', stderr: '', code: -1, timedOut: false }));
    };
    const scopedKill = (forceEscalation = false): Promise<void> => {
      killed = true;
      if (killInFlight) return killInFlight;
      killInFlight = (async () => {
        await sendScopedSignal('TERM');
        if (forceEscalation || !execSettled) await new Promise<void>((resolve) => setTimeout(resolve, 250));
        if (forceEscalation || !execSettled) await sendScopedSignal('KILL');
      })();
      return killInFlight;
    };
    const runP = this.runDocker(args, timeoutMs).then(
      (result) => { execSettled = true; return result; },
      (error) => { execSettled = true; throw error; },
    );

    let removeAbortListener: (() => void) | null = null;
    if (opts.signal) {
      const onAbort = () => { void scopedKill(); };
      if (opts.signal.aborted) onAbort();
      else {
        opts.signal.addEventListener('abort', onAbort, { once: true });
        removeAbortListener = () => opts.signal?.removeEventListener('abort', onAbort);
      }
    }
    let result: DockerRunResult | null = null;
    let runFailure: unknown = null;
    try {
      result = await runP;
                                                                           
                                                                                
      if (result.timedOut) await scopedKill(true);
    } catch (error) {
      runFailure = error;
    } finally {
      removeAbortListener?.();
      await (killInFlight as Promise<void> | null)?.catch(() => {});
                                                                                 
                                                                               
      const live = this.containerActivity.get(key);
      if (live) {
        live.activeExecs = Math.max(0, live.activeExecs - 1);
        live.lastActivityAt = Date.now();
      }
    }
    const quotaError = this.storageViolations.get(this.keyFor(workspaceDir));
    if (quotaError) throw new SandboxStorageQuotaError(quotaError);
    if (runFailure) throw runFailure;
    if (!result) throw new Error('Sandbox exec ended without a result.');
    return { stdout: result.stdout, stderr: killed ? (result.stderr + '\n[aborted]') : result.stderr, code: result.code, timedOut: result.timedOut, sandboxed: true, container };
  }

                                                                                
                                                                                
                                            
  async reapIdle(idleMs: number): Promise<number> {
    const boundedIdleMs = Math.max(60_000, Number(idleMs) || 0);
    const now = Date.now();
    const jobs: Array<Promise<boolean>> = [];
    for (const [key, name] of this.containers) {
      const activity = this.containerActivity.get(key);
      if (!activity || activity.activeExecs > 0 || now - activity.lastActivityAt < boundedIdleMs || this.reaping.has(key)) continue;
      const job = (async () => {
                                                                                  
                                                                    
        const current = this.containerActivity.get(key);
        if (!current || current.activeExecs > 0 || Date.now() - current.lastActivityAt < boundedIdleMs) return false;
        if (this.containers.get(key) !== name) return false;
        this.containers.delete(key);
        this.containerActivity.delete(key);
        const removed = await this.runDocker(['rm', '-f', name], 8000);
        if (removed.code === 0) return true;
                                                                            
                                                                  
        if (!this.shuttingDown) {
          this.containers.set(key, name);
          this.containerActivity.set(key, { lastActivityAt: Date.now(), activeExecs: 0 });
        }
        return false;
      })();
      this.reaping.set(key, job);
      jobs.push(job.finally(() => { if (this.reaping.get(key) === job) this.reaping.delete(key); }));
    }
    if (!jobs.length) return 0;
    const results = await Promise.all(jobs);
    return results.filter(Boolean).length;
  }

  async status(workspaceDir = 'default'): Promise<SandboxStatus> {
    const ok = await this.probe();
    const socketSource = ok ? this.dockerSocketSource() : null;
    return {
      available: ok,
      engine: ok ? 'docker' : null,
      version: this.dockerVersion,
      reason: ok ? null : this.probeReason,
      containers: this.containers.size,
      image: this.image,
      dockerAccess: {
        supported: ok && !!socketSource && !this.dockerAccessReason,
        transport: ok && socketSource ? 'unix-socket' : null,
        endpoint: this.engineEndpoint,
        reason: this.dockerAccessReason || (ok && socketSource ? null : this.probeReason || 'Docker host access is unavailable'),
      },
      storage: await this.storageStatus(workspaceDir),
    };
  }

  async listWorkspaceScratch(): Promise<SandboxScratchInventoryRow[]> {
    const scratchRoot = path.resolve(this.scratchRoot);
    let rootStat: fs.Stats;
    try { rootStat = await fs.promises.lstat(scratchRoot); }
    catch { return []; }
    if (!rootStat.isDirectory() || rootStat.isSymbolicLink()
      || normalizedPath(fs.realpathSync.native(scratchRoot)) !== normalizedPath(scratchRoot)) {
      throw new Error('Sandbox inventory refused an unsafe scratch root.');
    }
    const entries = (await fs.promises.readdir(scratchRoot, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink() && /^[a-f0-9]{12}$/.test(entry.name))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (entries.length > MAX_SANDBOX_WORKSPACE_ROOTS) {
      throw new Error('Sandbox inventory exceeds its bounded workspace-root limit.');
    }
    const keys = new Set(entries.map((entry) => entry.name));
    const ledger = await inventoryAllSandboxStorage(scratchRoot, keys);
    const rows: SandboxScratchInventoryRow[] = [];
    for (const entry of entries) {
      const target = exactChild(scratchRoot, entry.name);
      if (!target) continue;
      let targetStat: fs.Stats;
      try {
        targetStat = await fs.promises.lstat(target);
        if (!targetStat.isDirectory() || targetStat.isSymbolicLink()
          || normalizedPath(fs.realpathSync.native(target)) !== normalizedPath(target)) continue;
      } catch { continue; }
      const owner = readSandboxOwner(target, entry.name);
      const usage = ledger.workspaces.get(entry.name) || { workspaceBytes: 0, workspaceEntries: 0 };
      let ownerBytes = 0;
      if (owner) {
        try { ownerBytes = Math.max(0, (await fs.promises.lstat(path.join(target, SANDBOX_OWNER_FILE))).size); } catch {}
      }
      const entriesWithoutOwner = Math.max(0, usage.workspaceEntries - (owner ? 1 : 0));
      const bytesWithoutOwner = Math.max(0, usage.workspaceBytes - ownerBytes);
      rows.push({
        workspaceKey: entry.name,
        owner: owner ? { workspaceDir: owner.workspaceDir } : null,
        lastUsedAt: owner?.lastUsedAt ?? targetStat.mtimeMs,
        bytes: bytesWithoutOwner,
        entries: entriesWithoutOwner,
        empty: entriesWithoutOwner === 0,
        complete: ledger.complete,
        generation: owner?.generation ?? null,
      });
    }
    return rows;
  }

  private workspaceLifecycleBusy(workspaceKey: string): boolean {
    const matches = (key: string) => key === workspaceKey || key.startsWith(`${workspaceKey}-docker-`);
    if ([...this.ensuring.keys(), ...this.reaping.keys()].some(matches) || this.resetting.has(workspaceKey)) return true;
    return [...this.containers.keys()].some(matches);
  }

  private async workspaceHasForeignMount(workspaceKey: string): Promise<boolean | null> {
    if (!(await this.probe())) return false;
    const mounted = await this.runDocker([
      'ps', '--filter', `label=${LABEL_KIND}=1`,
      '--format', '{{.Names}}|{{.Label "apex-instance"}}|{{.Label "apex-workspace"}}',
    ], 8000);
    if (mounted.code !== 0) return null;
    const ownedNames = new Set(
      [...this.containers.entries()]
        .filter(([key]) => key === workspaceKey || key.startsWith(`${workspaceKey}-docker-`))
        .map(([, name]) => name),
    );
    return mounted.stdout.split('\n').map((line) => line.trim()).filter(Boolean).some((line) => {
      const [name, instance, labelledWorkspace] = line.split('|');
      const legacyWorkspaceMatch = name === `apex-sbx-${workspaceKey}` || name.startsWith(`apex-sbx-${workspaceKey}-docker-`);
      if (labelledWorkspace !== workspaceKey && !legacyWorkspaceMatch) return false;
      return instance !== this.instanceId || !ownedNames.has(name);
    });
  }

  async cleanupEmptyWorkspaceScratch(_options: { now?: number } = {}): Promise<{ removedWorkspaceKeys: string[] }> {
    const removedWorkspaceKeys: string[] = [];
    for (const row of await this.listWorkspaceScratch()) {
      if (!row.owner || !row.complete || !row.empty || this.workspaceLifecycleBusy(row.workspaceKey)) continue;
      if (await this.workspaceHasForeignMount(row.workspaceKey) !== false) continue;
      const target = exactChild(this.scratchRoot, row.workspaceKey);
      if (!target) continue;
      const owner = readSandboxOwner(target, row.workspaceKey);
      if (!owner || owner.generation !== row.generation) continue;
      const names = await fs.promises.readdir(target);
      if (names.some((name) => name !== SANDBOX_OWNER_FILE)) continue;
      await removeExactScratchTree(target);
      removedWorkspaceKeys.push(row.workspaceKey);
    }
    return { removedWorkspaceKeys };
  }

  async prepareWorkspaceScratchArchive(
    workspaceDir: string,
    now = Date.now(),
  ): Promise<SandboxScratchArchiveReceipt> {
    const workspaceKey = this.keyFor(workspaceDir);
    if (this.workspaceLifecycleBusy(workspaceKey)) {
      throw new Error('Sandbox archive refused while this workspace has a live or changing container.');
    }
    if (await this.workspaceHasForeignMount(workspaceKey) !== false) {
      throw new Error('Sandbox archive refused because workspace mounts could not be proven idle.');
    }
    const row = (await this.listWorkspaceScratch()).find((item) => item.workspaceKey === workspaceKey);
    const target = exactChild(this.scratchRoot, workspaceKey);
    if (!row || !row.owner
      || normalizedPath(row.owner.workspaceDir) !== normalizedPath(workspaceDir || 'default')
      || !row.generation || !target) {
      throw new Error('Sandbox archive refused because workspace ownership is not proven.');
    }
    if (!row.complete) throw new Error('Sandbox archive refused an incomplete inventory.');
    return {
      schema: 'apex-sandbox-archive-prepare/v1',
      workspaceKey,
      workspaceDir: row.owner.workspaceDir,
      generation: row.generation,
      bytes: row.bytes,
      entries: row.entries,
      treeHash: await sandboxTreeHash(target),
      preparedAt: Number.isFinite(now) && now >= 0 ? Number(now) : Date.now(),
    };
  }

  async commitWorkspaceScratchArchive(
    receipt: SandboxScratchArchiveReceipt,
    options: { recoveryRoot: string; now?: number },
  ): Promise<{ ok: boolean; recoverable: boolean; workspaceKey: string; recoveryPath?: string; error?: string }> {
    const workspaceKey = String(receipt?.workspaceKey || '');
    if (receipt?.schema !== 'apex-sandbox-archive-prepare/v1'
      || !/^[a-f0-9]{12}$/.test(workspaceKey)
      || sandboxWorkspaceKey(receipt.workspaceDir) !== workspaceKey
      || !/^[a-f0-9]{64}$/.test(String(receipt.treeHash || ''))) {
      return { ok: false, recoverable: false, workspaceKey, error: 'Sandbox archive receipt is invalid.' };
    }
    if (this.workspaceLifecycleBusy(workspaceKey)) {
      return { ok: false, recoverable: false, workspaceKey, error: 'Sandbox archive receipt is stale because the workspace lifecycle changed.' };
    }
    if (await this.workspaceHasForeignMount(workspaceKey) !== false) {
      return { ok: false, recoverable: false, workspaceKey, error: 'Sandbox archive receipt is stale because a workspace mount is live or unknown.' };
    }
    const current = (await this.listWorkspaceScratch()).find((item) => item.workspaceKey === workspaceKey);
    const target = exactChild(this.scratchRoot, workspaceKey);
    let currentTreeHash = '';
    try { if (target) currentTreeHash = await sandboxTreeHash(target); } catch {}
    if (!current || !current.owner
      || normalizedPath(current.owner.workspaceDir) !== normalizedPath(receipt.workspaceDir)
      || current.generation !== receipt.generation || current.bytes !== receipt.bytes
      || current.entries !== receipt.entries || !current.complete || !target
      || currentTreeHash !== receipt.treeHash) {
      return { ok: false, recoverable: false, workspaceKey, error: 'Sandbox archive receipt is stale; no data was moved.' };
    }
    const recoveryRoot = path.resolve(options.recoveryRoot);
    const scratchRoot = path.resolve(this.scratchRoot);
    const relativeRecovery = path.relative(scratchRoot, recoveryRoot);
    if (relativeRecovery === '' || (!relativeRecovery.startsWith(`..${path.sep}`) && relativeRecovery !== '..')) {
      return { ok: false, recoverable: false, workspaceKey, error: 'Sandbox recovery root must be outside active scratch.' };
    }
    try {
      await fs.promises.mkdir(recoveryRoot, { recursive: true });
      const recoveryStat = await fs.promises.lstat(recoveryRoot);
      if (!recoveryStat.isDirectory() || recoveryStat.isSymbolicLink()
        || normalizedPath(fs.realpathSync.native(recoveryRoot)) !== normalizedPath(recoveryRoot)) {
        throw new Error('Sandbox recovery root is unsafe.');
      }
      const at = Number.isFinite(options.now) && Number(options.now) >= 0 ? Number(options.now) : Date.now();
      const basename = `sandbox-${workspaceKey}-${Math.trunc(at)}`;
      const recoveryPath = exactChild(recoveryRoot, basename);
      if (!recoveryPath || fs.existsSync(recoveryPath)) throw new Error('Sandbox recovery destination already exists.');
      await fs.promises.rename(target, recoveryPath);
      this.storageViolations.delete(workspaceKey);
      return { ok: true, recoverable: true, workspaceKey, recoveryPath };
    } catch (error) {
      return {
        ok: false,
        recoverable: false,
        workspaceKey,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async archiveWorkspaceScratch(
    workspaceDir: string,
    options: { recoveryRoot: string; now?: number },
  ): Promise<{ ok: boolean; recoverable: boolean; workspaceKey: string; recoveryPath?: string; error?: string }> {
    try {
      const receipt = await this.prepareWorkspaceScratchArchive(workspaceDir, options.now);
      return this.commitWorkspaceScratchArchive(receipt, options);
    } catch (error) {
      return {
        ok: false,
        recoverable: false,
        workspaceKey: this.keyFor(workspaceDir),
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async resetWorkspace(workspaceDir: string): Promise<{
    ok: boolean;
    workspaceKey: string;
    removedEntries: number;
    removedBytes: number;
    error?: string;
  }> {
    const workspaceKey = this.keyFor(workspaceDir);
    const owned = [...this.containers.entries()].filter(([key]) => key === workspaceKey || key.startsWith(`${workspaceKey}-docker-`));
    const busyKey = [...this.ensuring.keys(), ...this.reaping.keys()]
      .find((key) => key === workspaceKey || key.startsWith(`${workspaceKey}-docker-`));
    if (busyKey) {
      return { ok: false, workspaceKey, removedEntries: 0, removedBytes: 0, error: 'Sandbox reset refused while this workspace lifecycle is changing.' };
    }
    for (const [key] of owned) {
      const activity = this.containerActivity.get(key);
      if (activity && activity.activeExecs > 0) {
        return { ok: false, workspaceKey, removedEntries: 0, removedBytes: 0, error: 'Sandbox reset refused while this workspace has an active command.' };
      }
    }
    if (this.resetting.has(workspaceKey)) {
      return { ok: false, workspaceKey, removedEntries: 0, removedBytes: 0, error: 'Sandbox reset is already in progress for this workspace.' };
    }
    this.resetting.add(workspaceKey);
    try {
                                                                               
                                                                           
                                                                               
      if (await this.probe()) {
        const mounted = await this.runDocker([
          'ps', '--filter', `label=${LABEL_KIND}=1`,
          '--format', '{{.Names}}|{{.Label "apex-instance"}}|{{.Label "apex-workspace"}}',
        ], 8000);
        if (mounted.code !== 0) {
          return { ok: false, workspaceKey, removedEntries: 0, removedBytes: 0, error: 'Sandbox reset could not verify live workspace mounts.' };
        }
        const ownedNames = new Set(owned.map(([, name]) => name));
        const foreign = mounted.stdout.split('\n').map((line) => line.trim()).filter(Boolean).find((line) => {
          const [name, instance, labelledWorkspace] = line.split('|');
          const legacyWorkspaceMatch = name === `apex-sbx-${workspaceKey}` || name.startsWith(`apex-sbx-${workspaceKey}-docker-`);
          if (labelledWorkspace !== workspaceKey && !legacyWorkspaceMatch) return false;
          return instance !== this.instanceId || !ownedNames.has(name);
        });
        if (foreign) {
          return { ok: false, workspaceKey, removedEntries: 0, removedBytes: 0, error: 'Sandbox reset refused because another live Apex instance has this workspace mounted.' };
        }
      }
      for (const [key, name] of owned) {
        const removed = await this.runDocker(['rm', '-f', name], 8000);
        if (removed.code !== 0) {
          return { ok: false, workspaceKey, removedEntries: 0, removedBytes: 0, error: `Sandbox reset could not stop owned container ${name}.` };
        }
        this.containers.delete(key);
        this.containerActivity.delete(key);
      }
      const target = path.resolve(this.scratchRoot, workspaceKey);
      if (path.dirname(target) !== path.resolve(this.scratchRoot)) {
        return { ok: false, workspaceKey, removedEntries: 0, removedBytes: 0, error: 'Sandbox reset target escaped the scratch root.' };
      }
      try {
        const removed = await removeExactScratchTree(target);
        this.storageViolations.delete(workspaceKey);
        return { ok: true, workspaceKey, ...removed };
      } catch (error) {
        return { ok: false, workspaceKey, removedEntries: 0, removedBytes: 0, error: error instanceof Error ? error.message : String(error) };
      }
    } finally {
      this.resetting.delete(workspaceKey);
    }
  }

                                                                                            
                                                                                            
                                                                                           
                                                                                            
                                                                                              
                                                                                           
                                                                                              
                                                                 
  async sweepOrphansOnBoot(): Promise<number> {
    if (!(await this.probe())) return 0;
                                                                                              
    const r = await this.runDocker(['ps', '-a', '--filter', `label=${LABEL_KIND}=1`, '--filter', 'status=exited', '--filter', 'status=created', '--format', '{{.Names}}'], 10000);
    if (r.code !== 0) return 0;
    const names = r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
    let removed = 0;
    for (const n of names) { const rm = await this.runDocker(['rm', '-f', n], 8000); if (rm.code === 0) removed++; }
    return removed;
  }

                                                                                 
  async teardownAll(): Promise<void> {
    this.shuttingDown = true;
    this.storageMonitorWake?.();
    await this.storageMonitorP?.catch(() => {});
    await Promise.allSettled([...this.reaping.values()]);
    const names = Array.from(this.containers.values());
    this.containers.clear();
    this.containerActivity.clear();
    for (const n of names) await this.runDocker(['rm', '-f', n], 8000).catch(() => {});
                                                                                         
    try {
      const r = await this.runDocker(['ps', '-aq', '--filter', `label=apex-instance=${this.instanceId}`], 8000);
      const ids = r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
      for (const id of ids) await this.runDocker(['rm', '-f', id], 8000).catch(() => {});
    } catch {}
  }
}

let singleton: SandboxBridge | null = null;
export function getSandboxBridge(opts?: {
  scratchRoot: string;
  image?: string;
  inventory?: (scratchRoot: string, workspaceKey: string) => SandboxStorageInventory | Promise<SandboxStorageInventory>;
}): SandboxBridge {
  if (!singleton && opts) singleton = new SandboxBridge(opts);
  if (!singleton) throw new Error('SandboxBridge not initialized');
  return singleton;
}
export function maybeSandboxBridge(): SandboxBridge | null { return singleton; }
