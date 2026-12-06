                                                             
  
                                                                              
                                                                               
                                                                               
                                                 
                                                                                      
                                                                                   
                                                
  
                                                  
                                                                             
                                       
                                                                           
                                                                        
                                                                               
                                                                           
                                                                             
                                                                               
                                                                            
                                                         

import { spawn } from 'node:child_process';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import https from 'node:https';

const execFileP = promisify(execFile);

export interface BountyCtx {
                                                                      
  workspaceDir?: string;
                                                                         
  findingId?: string;
                                                                               
  dryRun?: boolean;
  signal?: AbortSignal;
}

export interface BountyResult {
  ok: boolean;
  summary: string;
  data: Record<string, unknown>;
  artifactsDir?: string;
  runLogPath?: string;
  error?: string;
                                                                                
  requires_image?: string;
}

export interface SandboxLabCleanup {
  status: 'removed' | 'not-created' | 'preserved';
  attempted: boolean;
  warning?: string;
}

const OUT_CAP = 120_000;                          
const RUNLOG = 'run-log.txt';
export const DOCKER_IMAGE_REF_RE = /^[A-Za-z0-9][A-Za-z0-9._/:@-]{0,255}$/;
export function isSafeDockerImageRef(image: unknown): boolean {
  return typeof image === 'string' && DOCKER_IMAGE_REF_RE.test(image);
}

export function sha256(buf: Buffer | string): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function slug(s: string | undefined, fallback: string): string {
                                                                             
                                                                            
                                                                          
                                                                
  const v = (s || '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 64);
  return v || fallback;
}

function rand(n = 6): string {
                                                                               
                                                                      
  return crypto.randomBytes(n).toString('hex');
}

                                                                            
export function bountyRoot(ctx: BountyCtx): string {
  const ws = ctx.workspaceDir && ctx.workspaceDir.trim() ? path.resolve(ctx.workspaceDir) : '';
  return ws ? path.join(ws, '.apexbounty') : path.join(os.tmpdir(), 'apex-bounty');
}

                                                                             
export function resolveFindingDir(ctx: BountyCtx, tool: string): { dir: string } | { err: string } {
  const ws = ctx.workspaceDir && ctx.workspaceDir.trim() ? path.resolve(ctx.workspaceDir) : '';
  const root = ws ? path.join(ws, '.apexbounty') : path.join(os.tmpdir(), 'apex-bounty');
  const fid = slug(ctx.findingId, `${tool}-${rand(3)}`);
  const dir = path.join(root, fid);
  const resolved = path.resolve(dir);
                                                                                  
  if (!resolved.startsWith(path.resolve(root) + path.sep) && resolved !== path.resolve(root)) {
    return { err: `refused: finding dir escapes the workspace bounty root (${fid})` };
  }
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (e) {
    return { err: `could not create finding dir: ${e instanceof Error ? e.message : String(e)}` };
  }
  return { dir };
}

function ts(): string {
                                                                                 
                                                                                
                                   
  return new Date().toISOString();
}

class RunLog {
  private lines: string[] = [];
  constructor(private file: string, header: string) {
    this.lines.push(`# ${header}`);
    this.lines.push(`# started ${ts()}`);
  }
  add(line: string) {
    this.lines.push(line);
  }
  section(title: string) {
    this.lines.push('', `== ${title} ==`);
  }
  async flush(): Promise<boolean> {
    try {
      await fsp.writeFile(this.file, this.lines.join('\n') + '\n', 'utf-8');
      return true;
    } catch {
      return false;
    }
  }
}

let dockerCache: { ok: boolean; version?: string; error?: string } | null = null;

export async function dockerAvailable(force = false): Promise<{ ok: boolean; version?: string; error?: string }> {
  if (dockerCache && !force) return dockerCache;
  try {
    const { stdout } = await execFileP('docker', ['version', '--format', '{{.Server.Version}}'], {
      timeout: 8000,
      windowsHide: true,
    });
    const version = String(stdout).trim();
    dockerCache = version ? { ok: true, version } : { ok: false, error: 'docker reported no server version (is Docker Desktop running?)' };
  } catch (e) {
    dockerCache = { ok: false, error: `docker not available: ${e instanceof Error ? e.message : String(e)}` };
  }
  return dockerCache;
}

interface ExecCapture { code: number | null; stdout: string; stderr: string; timedOut: boolean; }

                                                                                
function runCapture(
  cmd: string,
  args: string[],
  opts: { cwd?: string; timeoutMs: number; signal?: AbortSignal; onTimeout?: () => void },
): Promise<ExecCapture> {
  return new Promise((resolve) => {
    let out = '';
    let err = '';
    let timedOut = false;
    let done = false;
    const child = spawn(cmd, args, { cwd: opts.cwd, windowsHide: true });
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      resolve({ code, stdout: out.slice(0, OUT_CAP), stderr: err.slice(0, OUT_CAP), timedOut });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try { opts.onTimeout?.(); } catch {}
      try { child.kill('SIGKILL'); } catch {}
      finish(null);
    }, opts.timeoutMs);
    const onAbort = () => {
      timedOut = true;
      try { opts.onTimeout?.(); } catch {}
      try { child.kill('SIGKILL'); } catch {}
      finish(null);
    };
    if (opts.signal) {
      if (opts.signal.aborted) onAbort();
      else opts.signal.addEventListener('abort', onAbort, { once: true });
    }
    child.stdout?.on('data', (d) => { if (out.length < OUT_CAP * 2) out += String(d); });
    child.stderr?.on('data', (d) => { if (err.length < OUT_CAP * 2) err += String(d); });
    child.on('error', (e) => { err += `\n[spawn error] ${e.message}`; finish(null); });
    child.on('close', (code) => finish(code));
  });
}

                                                                                      
function reapContainer(name: string): void {
  try { spawn('docker', ['rm', '-f', name], { windowsHide: true }).on('error', () => {}); } catch {              }
}

// ----------------------------------------------------------------------------
                                                                               
                                                                           
//                                                                          
// ----------------------------------------------------------------------------

interface ImageGate { ok: boolean; pulled?: boolean; error?: string; requires_image?: string; pullLog?: string; }

async function ensureImage(
  image: string,
  allowPull: boolean,
  log: RunLog,
  signal?: AbortSignal,
): Promise<ImageGate> {
  if (!isSafeDockerImageRef(image)) {
    return { ok: false, error: `invalid Docker image reference: ${image.slice(0, 80)}` };
  }
  const docker = await dockerAvailable();
  if (!docker.ok) {
    return { ok: false, error: docker.error || 'docker not available (is Docker Desktop running?)' };
  }
  const inspect = await runCapture('docker', ['image', 'inspect', image], { timeoutMs: 15_000, signal });
  if (inspect.code === 0) {
    log.add(`image present: ${image}`);
    return { ok: true };
  }
  if (!allowPull) {
    return {
      ok: false,
      requires_image: image,
      error: `requires docker image ${image} - docker pull ${image} or allow_pull:true`,
    };
  }
  log.section('docker pull');
  log.add(`pulling ${image} (allow_pull=true): this can be large + slow`);
  const pull = await runCapture('docker', ['pull', image], { timeoutMs: 1_800_000, signal });
  log.add(`pull exit=${pull.code}${pull.timedOut ? ' (TIMED OUT)' : ''}`);
  if (pull.code !== 0) {
    return {
      ok: false,
      requires_image: image,
      error: `docker pull ${image} failed (exit ${pull.code}${pull.timedOut ? ', timed out' : ''}): ${pull.stderr.slice(0, 600) || 'see run-log'}`,
      pullLog: pull.stdout.slice(0, 4000) + pull.stderr.slice(0, 4000),
    };
  }
  return { ok: true, pulled: true, pullLog: pull.stdout.slice(0, 4000) };
}

// ----------------------------------------------------------------------------
                                                                                
                                                                               
                                                                           
                                                                               
                                                                                
//                                                                         
// ----------------------------------------------------------------------------

interface LeasedLab { expires_at: number; finding?: string; image: string; created_at: number; }

const leasedLabs = new Map<string, LeasedLab>();

                                                                                      
export function expiredLeasedLabs(now = Date.now()): string[] {
  const dead: string[] = [];
  for (const [name, lab] of leasedLabs) if (lab.expires_at <= now) dead.push(name);
  return dead;
}

// ----------------------------------------------------------------------------
//            
// ----------------------------------------------------------------------------

export interface SandboxInput {
  image?: string;
  repo_url?: string;
  files?: Array<{ path: string; content: string }>;
  setup_cmds?: string[];
  run_cmd?: string;
  success_pattern?: string;
  timeout_sec?: number;
  network?: 'none' | 'bridge';
  mem_mb?: number;
  cpus?: number;
}

function safeRel(base: string, rel: string): string | null {
  const resolved = path.resolve(base, rel);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) return null;
  return resolved;
}

export type SandboxTerminalOutcome = 'success' | 'failure' | 'timeout' | 'setup-failure';

export interface SandboxLabFinalization {
  terminalOutcome: SandboxTerminalOutcome | null;
  reproDurable: boolean;
  runLogDurable: boolean;
  inputSnapshotDurable: boolean;
  dryRun: boolean;
}

export interface SandboxInputSnapshot {
  durable: boolean;
  snapshotDir: string;
  files: string[];
  warning?: string;
}

                                                                                     
export async function snapshotSandboxInlineFiles(
  findingDir: string,
  files: SandboxInput['files'],
): Promise<SandboxInputSnapshot> {
  const snapshotDir = path.join(findingDir, 'repro-inputs');
  const pendingDir = path.join(findingDir, `.repro-inputs-${rand(8)}`);
  const written: string[] = [];
  try {
    await fsp.mkdir(pendingDir, { recursive: true });
    for (const file of files || []) {
      const dest = safeRel(pendingDir, String(file.path || ''));
      if (!dest) continue;
      const content = String(file.content ?? '');
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.writeFile(dest, content, 'utf-8');
      if (await fsp.readFile(dest, 'utf-8') !== content) {
        throw new Error(`snapshot verification failed for ${file.path}`);
      }
      written.push(path.relative(pendingDir, dest));
    }
    try {
      const existingSnapshot = await fsp.lstat(snapshotDir);
      if (!existingSnapshot.isDirectory() || existingSnapshot.isSymbolicLink()) {
        throw new Error('refusing to replace unsafe repro-inputs path');
      }
      const [resolvedSnapshot, resolvedFindingDir] = await Promise.all([
        fsp.realpath(snapshotDir),
        fsp.realpath(findingDir),
      ]);
      if (
        path.basename(resolvedSnapshot) !== 'repro-inputs'
        || path.dirname(resolvedSnapshot) !== resolvedFindingDir
      ) {
        throw new Error('refusing to replace repro-inputs outside its real finding directory');
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
    await fsp.rm(snapshotDir, { recursive: true, force: true });
    await fsp.rename(pendingDir, snapshotDir);
    return { durable: true, snapshotDir, files: written };
  } catch (e) {
    await fsp.rm(pendingDir, { recursive: true, force: true }).catch(() => {});
    return {
      durable: false,
      snapshotDir,
      files: written,
      warning: `inline input snapshot failed: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

function shQuote(value: string): string {
  return `'${value.replace(/'/g, `'\"'\"'`)}'`;
}

function sandboxReproText(
  input: SandboxInput,
  opts: { container: string; image: string; network: string; mem: number; cpus: number; script: string; repoHead?: string },
): string {
  const lines = [
    '#!/bin/sh',
    '# Auto-generated by Apex sandbox_run. Disposable lab; safe to re-run.',
    'SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)',
    'LAB_DIR="$SCRIPT_DIR/lab"',
    'rm -rf -- "$LAB_DIR"',
    'mkdir -p "$LAB_DIR/src"',
  ];
  if (input.repo_url) {
    lines.push('git -C "$LAB_DIR/src" init');
    lines.push(`git -C "$LAB_DIR/src" remote add origin ${shQuote(String(input.repo_url))}`);
    if (opts.repoHead) {
      lines.push(`# exact clone HEAD: ${opts.repoHead}`);
      lines.push(`git -C "$LAB_DIR/src" fetch --depth 1 origin ${shQuote(opts.repoHead)}`);
      lines.push('git -C "$LAB_DIR/src" checkout --detach FETCH_HEAD');
    } else {
      lines.push('# clone HEAD will be pinned here after the initial clone succeeds');
      lines.push('git -C "$LAB_DIR/src" fetch --depth 1 origin HEAD');
      lines.push('git -C "$LAB_DIR/src" checkout --detach FETCH_HEAD');
    }
  }
  if (Array.isArray(input.files)) {
    lines.push('cp -R "$SCRIPT_DIR/repro-inputs/." "$LAB_DIR/src/"');
  }
  lines.push(
    `docker rm -f ${shQuote(opts.container)} >/dev/null 2>&1 || true`,
    `docker run --name ${shQuote(opts.container)} --network ${shQuote(opts.network)} --memory=${opts.mem}m --cpus=${opts.cpus} --pids-limit=256 -v "$LAB_DIR:/work" -w /work/src -- ${shQuote(opts.image)} sh -lc ${shQuote(opts.script)}`,
    `docker diff ${shQuote(opts.container)}; docker rm -f ${shQuote(opts.container)}`,
    '',
  );
  return lines.join('\n');
}

                                                                
export async function cleanupSandboxLab(labDir: string, findingDir: string): Promise<SandboxLabCleanup> {
  const resolvedFinding = path.resolve(findingDir);
  const bountyDir = path.dirname(resolvedFinding);
  const expectedLab = path.join(resolvedFinding, 'lab');
  if (path.resolve(labDir) !== expectedLab) {
    return {
      status: 'preserved',
      attempted: false,
      warning: 'sandbox lab cleanup refused: target is not the exact finding lab directory',
    };
  }

  let labStat: fs.Stats;
  try {
    labStat = await fsp.lstat(labDir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      return { status: 'not-created', attempted: false };
    }
    return {
      status: 'preserved',
      attempted: false,
      warning: `sandbox lab cleanup refused: lstat failed: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
  if (!labStat.isDirectory() || labStat.isSymbolicLink()) {
    return {
      status: 'preserved',
      attempted: false,
      warning: 'sandbox lab cleanup refused: target is not a real directory',
    };
  }

  try {
    const [bountyStat, findingStat] = await Promise.all([
      fsp.lstat(bountyDir),
      fsp.lstat(findingDir),
    ]);
    if (
      !bountyStat.isDirectory()
      || bountyStat.isSymbolicLink()
      || !findingStat.isDirectory()
      || findingStat.isSymbolicLink()
    ) {
      return {
        status: 'preserved',
        attempted: false,
        warning: 'sandbox lab cleanup refused: containment directories must be real directories',
      };
    }

    const [realBounty, realFinding, realLab] = await Promise.all([
      fsp.realpath(bountyDir),
      fsp.realpath(findingDir),
      fsp.realpath(labDir),
    ]);
    if (
      path.dirname(realFinding) !== realBounty
      || path.dirname(realLab) !== realFinding
      || path.basename(realLab) !== 'lab'
    ) {
      return {
        status: 'preserved',
        attempted: false,
        warning: 'sandbox lab cleanup refused: real path escapes the finding directory',
      };
    }

    await fsp.rm(labDir, { recursive: true, force: true });
    try {
      await fsp.lstat(labDir);
      return {
        status: 'preserved',
        attempted: true,
        warning: 'sandbox lab cleanup failed; target still exists after removal',
      };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        return { status: 'removed', attempted: true };
      }
      return {
        status: 'preserved',
        attempted: true,
        warning: `sandbox lab cleanup could not verify removal: ${e instanceof Error ? e.message : String(e)}`,
      };
    }
  } catch (e) {
    return {
      status: 'preserved',
      attempted: true,
      warning: `sandbox lab cleanup failed; lab may be partially retained: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
}

                                                                       
export async function finalizeSandboxLab(
  labDir: string,
  findingDir: string,
  state: SandboxLabFinalization,
): Promise<SandboxLabCleanup> {
  if (state.dryRun) {
    return { status: 'preserved', attempted: false };
  }
  if (!state.terminalOutcome) {
    return {
      status: 'preserved',
      attempted: false,
      warning: 'sandbox lab cleanup skipped: the run did not reach a terminal outcome',
    };
  }
  if (!state.reproDurable || !state.runLogDurable || !state.inputSnapshotDurable) {
    const missing = [
      !state.reproDurable ? 'repro.sh' : '',
      !state.runLogDurable ? RUNLOG : '',
      !state.inputSnapshotDurable ? 'replay input snapshot' : '',
    ].filter(Boolean).join(' and ');
    return {
      status: 'preserved',
      attempted: false,
      warning: `sandbox lab cleanup skipped: durable ${missing} evidence was not confirmed`,
    };
  }
  return cleanupSandboxLab(labDir, findingDir);
}

export async function sandboxRun(input: SandboxInput, ctx: BountyCtx): Promise<BountyResult> {
  const fd = resolveFindingDir(ctx, 'sandbox');
  if ('err' in fd) return { ok: false, summary: 'sandbox_run refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const labDir = path.join(dir, 'lab');
  const srcDir = path.join(labDir, 'src');
  const log = new RunLog(path.join(dir, RUNLOG), `sandbox_run ${ctx.findingId || ''}`.trim());
  const cleanup: SandboxLabCleanup = { status: 'not-created', attempted: false };

  const image = (input.image && String(input.image).trim()) || 'alpine:3.20';
  const network: 'none' | 'bridge' = input.network === 'bridge' ? 'bridge' : 'none';
  const mem = Math.min(8192, Math.max(64, Number(input.mem_mb) || 1024));
  const cpus = Math.min(8, Math.max(1, Number(input.cpus) || 2));
  const timeoutSec = Math.min(1800, Math.max(5, Number(input.timeout_sec) || 180));
  const runCmd = String(input.run_cmd || '').trim();
  const setup = (Array.isArray(input.setup_cmds) ? input.setup_cmds : []).map(String).filter(Boolean);
  const container = `apex-lab-${rand(6)}`;
  const script = [...setup, runCmd].filter(Boolean).join(' && ') || 'echo "(no run_cmd)"';
  if (!isSafeDockerImageRef(image)) {
    log.add(`invalid Docker image reference: ${image.slice(0, 80)}`);
    await log.flush();
    return {
      ok: false,
      summary: 'sandbox_run refused',
      data: { lab_cleanup: cleanup },
      error: 'invalid Docker image reference',
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  }

                                                  
  const dockerArgs = [
    'run', '--name', container,
    '--network', network,
    `--memory=${mem}m`, `--cpus=${cpus}`, '--pids-limit=256',
    '-v', `${labDir}:/work`, '-w', '/work/src',
    '--', image, 'sh', '-lc', script,
  ];
  let reproText = sandboxReproText(input, { container, image, network, mem, cpus, script });

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(reproText);
    await log.flush();
    return {
      ok: true,
      summary: `dry run: would launch ${image} (network=${network}) and run the PoC; no container started`,
      data: {
        dryRun: true,
        image,
        network,
        container,
        script,
        docker_args: dockerArgs,
        lab_cleanup: cleanup,
      },
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  }

  const docker = await dockerAvailable();
  if (!docker.ok) {
    log.add(`docker unavailable: ${docker.error}`);
    await log.flush();
    return {
      ok: false,
      summary: 'Docker is required for sandbox_run',
      data: { docker, lab_cleanup: cleanup },
      error: docker.error,
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  }

  let terminalOutcome: SandboxTerminalOutcome | null = null;
  let reproDurable = false;
  let runLogDurable = false;
  let inputSnapshotDurable = !Array.isArray(input.files) && !input.repo_url;

  try {
                                                                                 
    if (Array.isArray(input.files)) {
      const snapshot = await snapshotSandboxInlineFiles(dir, input.files);
      inputSnapshotDurable = snapshot.durable;
      log.section('replay input snapshot');
      log.add(snapshot.durable
        ? `saved ${snapshot.files.length} inline file(s) under repro-inputs/`
        : snapshot.warning || 'inline input snapshot failed');
      if (!snapshot.durable) {
        terminalOutcome = 'setup-failure';
        return {
          ok: false,
          summary: 'sandbox_run could not preserve replay inputs',
          data: { lab_cleanup: cleanup },
          error: snapshot.warning || 'inline input snapshot failed',
          artifactsDir: dir,
          runLogPath: path.join(dir, RUNLOG),
        };
      }
    }
    if (!input.repo_url) {
      await fsp.writeFile(path.join(dir, 'repro.sh'), reproText, 'utf-8');
      reproDurable = true;
      inputSnapshotDurable = true;
    }
    await fsp.mkdir(srcDir, { recursive: true });

                                                                               
                                                               
    if (input.repo_url) {
      const url = String(input.repo_url);
      if (!/^(https?|git):\/\//i.test(url)) {
        terminalOutcome = 'setup-failure';
        return {
          ok: false,
          summary: 'sandbox_run refused',
          data: { lab_cleanup: cleanup },
          error: `repo_url must be http(s)/git (got ${url.slice(0, 80)})`,
          artifactsDir: dir,
          runLogPath: path.join(dir, RUNLOG),
        };
      }
      log.section('clone');
      log.add(`git clone --depth 1 ${url}`);
      const clone = await runCapture(
        'git',
        ['clone', '--depth', '1', url, srcDir],
        { timeoutMs: Math.min(300_000, timeoutSec * 1000), signal: ctx.signal },
      );
      log.add(`exit=${clone.code}${clone.timedOut ? ' (TIMED OUT)' : ''}`);
      if (clone.code !== 0) {
        log.add(clone.stderr);
        terminalOutcome = clone.timedOut ? 'timeout' : 'setup-failure';
        return {
          ok: false,
          summary: clone.timedOut ? 'git clone timed out' : 'git clone failed',
          data: { stderr: clone.stderr.slice(0, 4000), lab_cleanup: cleanup },
          error: clone.timedOut ? 'clone timed out' : 'clone failed',
          artifactsDir: dir,
          runLogPath: path.join(dir, RUNLOG),
        };
      }
      const head = await runCapture('git', ['-C', srcDir, 'rev-parse', 'HEAD'], {
        timeoutMs: 15_000,
        signal: ctx.signal,
      });
      const repoHead = head.stdout.trim();
      if (head.code !== 0 || !/^[a-f0-9]{40,64}$/i.test(repoHead)) {
        terminalOutcome = 'setup-failure';
        log.add(`could not record clone HEAD: ${head.stderr || head.stdout}`);
        return {
          ok: false,
          summary: 'sandbox_run could not preserve an exact repo replay',
          data: { lab_cleanup: cleanup },
          error: 'clone HEAD could not be recorded; lab preserved',
          artifactsDir: dir,
          runLogPath: path.join(dir, RUNLOG),
        };
      }
      log.add(`clone HEAD=${repoHead}`);
      reproText = sandboxReproText(input, { container, image, network, mem, cpus, script, repoHead });
      await fsp.writeFile(path.join(dir, 'repro.sh'), reproText, 'utf-8');
      reproDurable = true;
      inputSnapshotDurable = !Array.isArray(input.files) || inputSnapshotDurable;
    }
    if (Array.isArray(input.files)) {
      log.section('write files');
      for (const f of input.files) {
        const dest = safeRel(srcDir, String(f.path || ''));
        if (!dest) {
          log.add(`refused path: ${f.path}`);
          continue;
        }
        await fsp.mkdir(path.dirname(dest), { recursive: true });
        await fsp.writeFile(dest, String(f.content ?? ''), 'utf-8');
        log.add(`wrote ${path.relative(srcDir, dest)}`);
      }
    }

    log.section('run');
    log.add(`image=${image} network=${network} mem=${mem}m cpus=${cpus} timeout=${timeoutSec}s`);
    log.add(`script: ${script}`);
    const res = await runCapture('docker', dockerArgs, {
      timeoutMs: timeoutSec * 1000,
      signal: ctx.signal,
      onTimeout: () => {
        spawn('docker', ['kill', container], { windowsHide: true }).on('error', () => {});
      },
    });
    terminalOutcome = res.timedOut ? 'timeout' : res.code === 0 ? 'success' : 'failure';
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout');
    log.add(res.stdout);
    log.section('stderr');
    log.add(res.stderr);

                                                                   
    let fsDiff = '';
    try {
      const diff = await runCapture('docker', ['diff', container], { timeoutMs: 15_000 });
      fsDiff = diff.stdout.slice(0, 20_000);
      log.section('docker diff');
      log.add(fsDiff);
    } catch {}

    const success = input.success_pattern
      ? new RegExp(String(input.success_pattern)).test(res.stdout + '\n' + res.stderr)
      : undefined;

    return {
      ok: !res.timedOut && res.code === 0,
      summary: res.timedOut
        ? `lab timed out after ${timeoutSec}s`
        : `lab exited ${res.code}${success !== undefined ? `, success_pattern ${success ? 'MATCHED' : 'not matched'}` : ''}`,
      data: {
        image,
        network,
        container,
        exit_code: res.code,
        timed_out: res.timedOut,
        success,
        stdout: res.stdout,
        stderr: res.stderr,
        fs_diff: fsDiff,
        repro_script: path.join(dir, 'repro.sh'),
        lab_cleanup: cleanup,
      },
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    terminalOutcome ??= 'setup-failure';
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    return {
      ok: false,
      summary: 'sandbox_run error',
      data: { lab_cleanup: cleanup },
      error: e instanceof Error ? e.message : String(e),
      artifactsDir: dir,
      runLogPath: path.join(dir, RUNLOG),
    };
  } finally {
                                                                                       
    const containerCleanup = await runCapture('docker', ['rm', '-f', container], { timeoutMs: 15_000 });
    if (containerCleanup.code !== 0) {
      log.add(`container cleanup warning: exit=${containerCleanup.code}${containerCleanup.timedOut ? ' (TIMED OUT)' : ''} ${containerCleanup.stderr}`);
    }

    runLogDurable = await log.flush();
    Object.assign(cleanup, await finalizeSandboxLab(labDir, dir, {
      terminalOutcome,
      reproDurable,
      runLogDurable,
      inputSnapshotDurable,
      dryRun: false,
    }));
    if (cleanup.warning) {
      log.add(`CLEANUP WARNING: ${cleanup.warning}`);
      await log.flush();
    }
  }
}

// ----------------------------------------------------------------------------
// static_scan                         
// ----------------------------------------------------------------------------

export type StaticScanEngine = 'semgrep' | 'codeql';

const CODEQL_IMG = 'ghcr.io/github/codeql-action/codeql';
const CODEQL_LANGS = new Set(['javascript', 'python', 'java', 'go', 'cpp', 'csharp', 'ruby']);

export interface StaticScanInput {
  path: string;                                                 
  engine?: StaticScanEngine;                                  
  config?: string;                                         
                 
  language?: string;                                                                      
  query_suite?: string;                                                                        
  allow_pull?: boolean;                                                  
  timeout_sec?: number;
  max_findings?: number;
}

export async function staticScan(input: StaticScanInput, ctx: BountyCtx): Promise<BountyResult> {
  const engine: StaticScanEngine = input.engine === 'codeql' ? 'codeql' : 'semgrep';
  if (engine === 'codeql') return codeqlScan(input, ctx);

  const fd = resolveFindingDir(ctx, 'static-scan');
  if ('err' in fd) return { ok: false, summary: 'static_scan refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `static_scan ${ctx.findingId || ''}`.trim());

  const target = path.resolve(String(input.path || ''));
  if (!input.path || !fs.existsSync(target)) {
    return { ok: false, summary: 'static_scan refused', data: {}, error: `path does not exist: ${input.path}`, artifactsDir: dir };
  }
  const config = String(input.config || 'auto');
  const timeoutSec = Math.min(1800, Math.max(10, Number(input.timeout_sec) || 300));
  const maxFindings = Math.min(500, Math.max(1, Number(input.max_findings) || 100));

  const dockerArgs = [
    'run', '--rm', '--network', 'none',
    '-v', `${target}:/src:ro`,
    'returntocorp/semgrep',
    'semgrep', '--config', config, '--json', '--quiet', '--timeout', String(Math.floor(timeoutSec / 2)), '/src',
  ];
                                                                              
                                                                            
                                                                               
  if (config === 'auto') dockerArgs[dockerArgs.indexOf('none')] = 'bridge';

  if (ctx.dryRun) {
    log.section('DRY RUN'); log.add(`docker ${dockerArgs.join(' ')}`); await log.flush();
    return { ok: true, summary: `dry run: would run semgrep (${config}) on ${target}`, data: { dryRun: true, docker_args: dockerArgs }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const docker = await dockerAvailable();
  if (!docker.ok) {
    return { ok: false, summary: 'Docker is required for static_scan', data: { docker }, error: docker.error, artifactsDir: dir };
  }

  log.section('semgrep'); log.add(`config=${config} target=${target}`);
  const res = await runCapture('docker', dockerArgs, { timeoutMs: timeoutSec * 1000, signal: ctx.signal });
  log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);

  let parsed: any = null;
  const tryParse = (s: string): any => { try { return JSON.parse(s); } catch { return null; } };
  parsed = tryParse(res.stdout);
  if (!parsed) {
                                                                                 
                                                                                
                                                                      
    const a = res.stdout.indexOf('{');
    const b = res.stdout.lastIndexOf('}');
    if (a >= 0 && b > a) parsed = tryParse(res.stdout.slice(a, b + 1));
  }
  try { await fsp.writeFile(path.join(dir, 'semgrep.json'), res.stdout.slice(0, 4_000_000), 'utf-8'); } catch {}

  if (!parsed || !Array.isArray(parsed.results)) {
    log.add('could not parse semgrep JSON'); log.section('stderr'); log.add(res.stderr); await log.flush();
    return { ok: false, summary: 'semgrep produced no parseable results', data: { stderr: res.stderr.slice(0, 4000), exit_code: res.code }, error: 'no results', artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const findings = parsed.results.slice(0, maxFindings).map((r: any) => ({
    check_id: r.check_id,
    path: r.path,
    start_line: r.start?.line,
    end_line: r.end?.line,
    severity: r.extra?.severity,
    message: typeof r.extra?.message === 'string' ? r.extra.message.slice(0, 600) : undefined,
    dataflow: r.extra?.dataflow_trace ? summarizeDataflow(r.extra.dataflow_trace) : undefined,
  }));
  const bySeverity: Record<string, number> = {};
  for (const f of findings) bySeverity[f.severity || 'INFO'] = (bySeverity[f.severity || 'INFO'] || 0) + 1;
  log.add(`findings=${parsed.results.length} (showing ${findings.length})`);
  await log.flush();

  return {
    ok: true,
    summary: `semgrep: ${parsed.results.length} findings (${Object.entries(bySeverity).map(([k, v]) => `${v} ${k}`).join(', ') || 'none'})`,
    data: { total: parsed.results.length, by_severity: bySeverity, findings, semgrep_json: path.join(dir, 'semgrep.json') },
    artifactsDir: dir,
    runLogPath: path.join(dir, RUNLOG),
  };
}

function summarizeDataflow(tr: any): string | undefined {
  try {
    const src = tr.taint_source?.[1]?.location ?? tr.taint_source?.location;
    const sink = tr.taint_sink?.[1]?.location ?? tr.taint_sink?.location;
    const loc = (l: any) => (l ? `${l.path}:${l.start?.line}` : '?');
    if (src || sink) return `${loc(src)} -> ${loc(sink)}`;
  } catch {}
  return undefined;
}

// ----------------------------------------------------------------------------
// static_scan                                                               
                                                                               
                                                                           
//                                                               
// ----------------------------------------------------------------------------

                                                                                  
function sarifRuleSeverity(rule: any): string | undefined {
  if (!rule) return undefined;
  const p = rule.properties || {};
                                                                          
                                                                                  
  const sev = p['security-severity'] ?? p.severity ?? p['problem.severity']
    ?? rule.defaultConfiguration?.level;
  return sev !== undefined && sev !== null ? String(sev) : undefined;
}

async function codeqlScan(input: StaticScanInput, ctx: BountyCtx): Promise<BountyResult> {
  const fd = resolveFindingDir(ctx, 'static-scan');
  if ('err' in fd) return { ok: false, summary: 'static_scan refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `static_scan codeql ${ctx.findingId || ''}`.trim());

  const target = path.resolve(String(input.path || ''));
  if (!input.path || !fs.existsSync(target)) {
    return { ok: false, summary: 'static_scan refused', data: {}, error: `path does not exist: ${input.path}`, artifactsDir: dir };
  }
  const language = String(input.language || '').trim().toLowerCase();
  if (!language) {
    return { ok: false, summary: 'static_scan refused', data: {}, error: `engine 'codeql' requires a language (one of ${[...CODEQL_LANGS].join('|')}): the CodeQL DB build needs the source language up front`, artifactsDir: dir };
  }
  if (!CODEQL_LANGS.has(language)) {
    return { ok: false, summary: 'static_scan refused', data: {}, error: `unsupported codeql language '${language}'; use one of ${[...CODEQL_LANGS].join('|')}`, artifactsDir: dir };
  }
                                                                            
                                                                         
                                                             
  const rawSuite = String(input.query_suite || 'security-and-quality').trim();
  const querySuite = /\.qls$/i.test(rawSuite) || rawSuite.includes('/')
    ? rawSuite
    : `${language}-${rawSuite}.qls`;
  const timeoutSec = Math.min(3600, Math.max(60, Number(input.timeout_sec) || 1200));
  const maxFindings = Math.min(500, Math.max(1, Number(input.max_findings) || 100));

                                                                               
                                                                              
  const labDir = path.join(dir, 'codeql');
  const dbName = 'db';
  const sarifName = 'results.sarif';
  const container = `apex-lab-${rand(6)}`;
  const mem = Math.min(8192, Math.max(64, Number((input as any).mem_mb) || 4096));
  const cpus = Math.min(8, Math.max(1, Number((input as any).cpus) || 2));

                                                                                 
                                                                              
  const inLab = [
    `codeql database create /out/${dbName} --language=${language} --source-root=/src --overwrite`,
    `codeql database analyze /out/${dbName} ${querySuite} --format=sarif-latest --output=/out/${sarifName} --threads=0`,
  ].join(' && ');

  const dockerArgs = [
    'run', '--name', container, '--rm',
    '--network', 'bridge',                                                                                                                                            
    `--memory=${mem}m`, `--cpus=${cpus}`, '--pids-limit=512',
    '-v', `${target}:/src:ro`,
    '-v', `${labDir}:/out`,
    CODEQL_IMG, 'sh', '-lc', inLab,
  ];

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`engine=codeql image=${CODEQL_IMG} language=${language} suite=${querySuite}`);
    log.add(`docker ${dockerArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    await log.flush();
    return {
      ok: true,
      summary: `dry run: would build a CodeQL ${language} database from ${target} and run ${querySuite} (note: DB build is slow, minutes)`,
      data: { dryRun: true, engine: 'codeql', image: CODEQL_IMG, language, query_suite: querySuite, requires_image: CODEQL_IMG, docker_args: dockerArgs },
      artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
    };
  }

  const gate = await ensureImage(CODEQL_IMG, !!input.allow_pull, log, ctx.signal);
  if (!gate.ok) {
    await log.flush();
    return {
      ok: false,
      summary: gate.requires_image ? `static_scan(codeql): missing engine image ${gate.requires_image}` : 'static_scan(codeql): docker unavailable',
      data: { engine: 'codeql', requires_image: gate.requires_image, pull_log: gate.pullLog },
      error: gate.error,
      requires_image: gate.requires_image,
      artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
    };
  }

  try {
    await fsp.mkdir(labDir, { recursive: true });
    log.section('codeql');
    log.add(`image=${CODEQL_IMG} language=${language} suite=${querySuite} mem=${mem}m cpus=${cpus} timeout=${timeoutSec}s`);
    log.add('NOTE: CodeQL database create is slow (often minutes): it compiles/extracts the whole source.');
    log.add(`script: ${inLab}`);
    const res = await runCapture('docker', dockerArgs, {
      timeoutMs: timeoutSec * 1000,
      signal: ctx.signal,
      onTimeout: () => reapContainer(container),
    });
    log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
    log.section('stdout'); log.add(res.stdout);
    log.section('stderr'); log.add(res.stderr);

    const sarifPath = path.join(labDir, sarifName);
    let sarif: any = null;
    try { sarif = JSON.parse(await fsp.readFile(sarifPath, 'utf-8')); } catch {                                                     }

    if (!sarif || !Array.isArray(sarif.runs)) {
      await log.flush();
      return {
        ok: false,
        summary: res.timedOut ? `codeql timed out after ${timeoutSec}s (DB build is slow; raise timeout_sec)` : 'codeql produced no parseable SARIF',
        data: { engine: 'codeql', language, query_suite: querySuite, exit_code: res.code, timed_out: res.timedOut, stderr: res.stderr.slice(0, 4000) },
        error: res.timedOut ? 'codeql timed out' : 'no SARIF results',
        artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
      };
    }

                                                                                
                                                                                  
    const findings: Array<Record<string, unknown>> = [];
    let total = 0;
    for (const run of sarif.runs) {
                                                                                         
      const rules: any[] = run?.tool?.driver?.rules || [];
      const ruleById = new Map<string, any>();
      for (const r of rules) if (r && r.id) ruleById.set(String(r.id), r);
      const results: any[] = Array.isArray(run.results) ? run.results : [];
      for (const r of results) {
        total++;
        if (findings.length >= maxFindings) continue;
        const ruleId = r.ruleId ?? r.rule?.id;
        const loc0 = r.locations?.[0]?.physicalLocation;
        const region = loc0?.region;
        const msg = typeof r.message?.text === 'string' ? r.message.text : undefined;
        findings.push({
          check_id: ruleId,
          path: loc0?.artifactLocation?.uri,
          start_line: region?.startLine,
          end_line: region?.endLine ?? region?.startLine,
          severity: sarifRuleSeverity(ruleById.get(String(ruleId))) ?? r.level,
          message: msg ? msg.slice(0, 600) : undefined,
        });
      }
    }
    const bySeverity: Record<string, number> = {};
    for (const f of findings) { const k = String((f.severity as string) ?? 'unknown'); bySeverity[k] = (bySeverity[k] || 0) + 1; }
    log.add(`findings=${total} (showing ${findings.length})`);
    await log.flush();

    return {
      ok: true,
      summary: `codeql (${language}, ${querySuite}): ${total} finding(s)${total > findings.length ? ` (showing ${findings.length})` : ''}`,
      data: {
        engine: 'codeql', language, query_suite: querySuite, image: CODEQL_IMG,
        total, by_severity: bySeverity, findings,
        sarif_path: sarifPath, db_path: path.join(labDir, dbName),
        note: 'CodeQL DB build is slow (minutes) and requires the source language to be specified.',
        exit_code: res.code, timed_out: res.timedOut,
      },
      artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
    };
  } catch (e) {
    log.add(`error: ${e instanceof Error ? e.message : String(e)}`);
    await log.flush();
    return { ok: false, summary: 'static_scan(codeql) error', data: { engine: 'codeql' }, error: e instanceof Error ? e.message : String(e), artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  } finally {
    reapContainer(container);                                                                         
    await log.flush();
  }
}

// ----------------------------------------------------------------------------
//                                                       
// ----------------------------------------------------------------------------

export interface PatchDiffInput {
  advisory: string;                                                                     
  sweep_path?: string;                                                         
  max_hunks?: number;
}

function ghGet(url: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      headers: { 'User-Agent': 'apex-bounty', Accept: 'application/vnd.github+json' },
      timeout: 20_000,
    }, (res) => {
      let body = '';
      res.on('data', (c) => { if (body.length < 4_000_000) body += String(c); });
      res.on('end', () => resolve({ status: res.statusCode || 0, body }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.end();
  });
}

function parseCommitRef(advisory: string): { owner: string; repo: string; sha: string } | null {
  const a = advisory.trim();
  let m = a.match(/github\.com\/([^/]+)\/([^/]+)\/commit\/([0-9a-f]{7,40})/i);
  if (m) return { owner: m[1], repo: m[2].replace(/\.git$/, ''), sha: m[3] };
  m = a.match(/^([^/\s]+)\/([^/@\s]+)[@/](?:commit\/)?([0-9a-f]{7,40})$/i);
  if (m) return { owner: m[1], repo: m[2].replace(/\.git$/, ''), sha: m[3] };
  return null;
}

export async function patchDiff(input: PatchDiffInput, ctx: BountyCtx): Promise<BountyResult> {
  const fd = resolveFindingDir(ctx, 'patch-diff');
  if ('err' in fd) return { ok: false, summary: 'patch_diff refused', data: {}, error: fd.err };
  const dir = fd.dir;
  const log = new RunLog(path.join(dir, RUNLOG), `patch_diff ${ctx.findingId || ''}`.trim());
  const maxHunks = Math.min(60, Math.max(1, Number(input.max_hunks) || 20));

  const ref = parseCommitRef(String(input.advisory || ''));
  if (!ref) {
    return { ok: false, summary: 'patch_diff refused', data: {}, error: 'advisory must be a GitHub commit URL or owner/repo@sha (CVE/GHSA resolution is a later upgrade)', artifactsDir: dir };
  }

  if (ctx.dryRun) {
    await log.flush();
    return { ok: true, summary: `dry run: would fetch ${ref.owner}/${ref.repo}@${ref.sha}`, data: { dryRun: true, ref }, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  log.section('fetch commit');
  const api = `https://api.github.com/repos/${ref.owner}/${ref.repo}/commits/${ref.sha}`;
  log.add(api);
  let commit: any;
  try {
    const r = await ghGet(api);
    log.add(`status=${r.status}`);
    if (r.status !== 200) {
      await log.flush();
      return { ok: false, summary: `GitHub API ${r.status}`, data: { status: r.status, body: r.body.slice(0, 600) }, error: `GitHub API returned ${r.status}${r.status === 403 ? ' (rate limited — try later)' : ''}`, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
    }
    commit = JSON.parse(r.body);
    try { await fsp.writeFile(path.join(dir, 'commit.json'), r.body.slice(0, 4_000_000), 'utf-8'); } catch {}
  } catch (e) {
    return { ok: false, summary: 'fetch failed', data: {}, error: e instanceof Error ? e.message : String(e), artifactsDir: dir };
  }

  const files = (Array.isArray(commit.files) ? commit.files : []).slice(0, maxHunks).map((f: any) => ({
    filename: f.filename,
    status: f.status,
    additions: f.additions,
    deletions: f.deletions,
    patch: typeof f.patch === 'string' ? f.patch.slice(0, 6000) : undefined,
  }));

                                                                          
  const removedLines: string[] = [];
  for (const f of files) {
    if (!f.patch) continue;
    for (const ln of f.patch.split('\n')) {
      if (ln.startsWith('-') && !ln.startsWith('---')) {
        const code = ln.slice(1).trim();
        if (code.length >= 12 && code.length <= 200 && /[A-Za-z]/.test(code)) removedLines.push(code);
      }
    }
  }
  const patterns = Array.from(new Set(removedLines)).slice(0, 25);

                                                                               
                                            
  let siblings: Array<{ pattern: string; hits: Array<{ file: string; line: number; text: string }> }> = [];
  if (input.sweep_path && fs.existsSync(path.resolve(String(input.sweep_path)))) {
    const sweepDir = path.resolve(String(input.sweep_path));
    log.section('sibling sweep'); log.add(`grep ${patterns.length} patterns in ${sweepDir}`);
    siblings = await sweepPatterns(sweepDir, patterns, ctx.signal);
  }

  log.add(`files=${files.length} patterns=${patterns.length} sibling_hits=${siblings.reduce((n, s) => n + s.hits.length, 0)}`);
  await log.flush();

  return {
    ok: true,
    summary: `${ref.owner}/${ref.repo}@${ref.sha.slice(0, 8)}: ${files.length} files changed; ${patterns.length} vuln patterns; ${siblings.reduce((n, s) => n + s.hits.length, 0)} sibling hits`,
    data: {
      ref,
      message: typeof commit.commit?.message === 'string' ? commit.commit.message.slice(0, 1000) : undefined,
      files,
      vuln_patterns: patterns,
      siblings,
      commit_json: path.join(dir, 'commit.json'),
    },
    artifactsDir: dir,
    runLogPath: path.join(dir, RUNLOG),
  };
}

                                                                                   
async function sweepPatterns(
  root: string,
  patterns: string[],
  signal?: AbortSignal,
): Promise<Array<{ pattern: string; hits: Array<{ file: string; line: number; text: string }> }>> {
  const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'release', '.next', 'out', 'vendor', '__pycache__']);
  const results = patterns.map((p) => ({ pattern: p, hits: [] as Array<{ file: string; line: number; text: string }> }));
  const MAX_FILES = 5000;
  let scanned = 0;
  const stack = [root];
  while (stack.length) {
    if (signal?.aborted) break;
    const cur = stack.pop()!;
    let entries: fs.Dirent[];
    try { entries = await fsp.readdir(cur, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      if (ent.isDirectory()) {
        if (!SKIP.has(ent.name) && !ent.name.startsWith('.')) stack.push(full);
        continue;
      }
      if (scanned >= MAX_FILES) break;
                                                       
      let stat: fs.Stats;
      try { stat = await fsp.stat(full); } catch { continue; }
      if (stat.size > 1_000_000) continue;
      scanned++;
      let text: string;
      try { text = await fsp.readFile(full, 'utf-8'); } catch { continue; }
      const lines = text.split('\n');
      for (const r of results) {
        if (r.hits.length >= 20) continue;
        for (let i = 0; i < lines.length; i++) {
          if (lines[i].includes(r.pattern)) {
            r.hits.push({ file: path.relative(root, full), line: i + 1, text: lines[i].trim().slice(0, 200) });
            if (r.hits.length >= 20) break;
          }
        }
      }
    }
  }
  return results.filter((r) => r.hits.length > 0);
}

// ----------------------------------------------------------------------------
//                                                                   
// ----------------------------------------------------------------------------

async function labList(): Promise<BountyResult> {
  const docker = await dockerAvailable();
  if (!docker.ok) return { ok: false, summary: 'docker unavailable', data: { docker }, error: docker.error };
  const r = await runCapture('docker', ['ps', '-a', '--filter', 'name=apex-lab-', '--format', '{{.Names}}\t{{.Status}}\t{{.Image}}'], { timeoutMs: 10_000 });
  const labs = r.stdout.split('\n').filter(Boolean).map((line) => {
    const [name, status, image] = line.split('\t');
    return { name, status, image };
  });
  return { ok: true, summary: `${labs.length} apex lab container(s)`, data: { labs } };
}

async function labTeardown(input: Record<string, unknown>): Promise<BountyResult> {
  const c = String(input.container || '');
  if (!c) return { ok: false, summary: 'refused', data: {}, error: 'container name required' };
  if (!/^apex-lab-/.test(c)) return { ok: false, summary: 'refused', data: {}, error: 'only apex-lab-* containers can be torn down here' };
  const r = await runCapture('docker', ['rm', '-f', c], { timeoutMs: 15_000 });
  if (r.code === 0) leasedLabs.delete(c);                                       
  return { ok: r.code === 0, summary: r.code === 0 ? `removed ${c}` : `failed to remove ${c}`, data: { container: c, stderr: r.stderr.slice(0, 1000) } };
}

async function labReap(): Promise<BountyResult> {
  const docker = await dockerAvailable();
  if (!docker.ok) return { ok: false, summary: 'docker unavailable', data: { docker }, error: docker.error };
  const ls = await runCapture('docker', ['ps', '-aq', '--filter', 'name=apex-lab-'], { timeoutMs: 10_000 });
  const ids = ls.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
  if (ids.length === 0) { leasedLabs.clear(); return { ok: true, summary: 'no apex labs to reap', data: { reaped: 0 } }; }
  const rm = await runCapture('docker', ['rm', '-f', ...ids], { timeoutMs: 30_000 });
  if (rm.code === 0) leasedLabs.clear();                                         
  return { ok: rm.code === 0, summary: `reaped ${ids.length} apex lab(s)`, data: { reaped: ids.length, ids } };
}

// ----------------------------------------------------------------------------
                                                                                
                                                                               
                                                                            
                                                                             
//                                                                         
// ----------------------------------------------------------------------------

                                                                                        
function isApexLab(id: unknown): id is string {
  return typeof id === 'string' && /^apex-lab-[a-z0-9]+$/i.test(id);
}

interface LabCreateInput {
  image?: string;
  name?: string;
  ttl_sec?: number;
  mem_mb?: number;
  cpus?: number;
  network?: 'none' | 'bridge';
  finding_id?: string;
}

async function labCreate(input: LabCreateInput, ctx: BountyCtx): Promise<BountyResult> {
  const fd = resolveFindingDir(ctx, 'lab');
  if ('err' in fd) return { ok: false, summary: 'lab_create refused', data: {}, error: fd.err };
  const image = (input.image && String(input.image).trim()) || 'alpine:3.20';
  const network: 'none' | 'bridge' = input.network === 'bridge' ? 'bridge' : 'none';
  const mem = Math.min(8192, Math.max(64, Number(input.mem_mb) || 1024));
  const cpus = Math.min(8, Math.max(1, Number(input.cpus) || 2));
  const ttlSec = Math.min(86_400, Math.max(30, Number(input.ttl_sec) || 1800));
                                                                                
                                                                    
  const suffix = input.name ? slug(String(input.name), '').replace(/[^a-z0-9]/gi, '').slice(0, 16) : '';
  const container = `apex-lab-${rand(6)}${suffix ? '-' + suffix.toLowerCase() : ''}`;
                                                                                   
                                                                              
                                                                                
                                                                                       
  const dir = path.join(fd.dir, container);
  try { fs.mkdirSync(dir, { recursive: true }); } catch {}
  const log = new RunLog(path.join(dir, RUNLOG), `lab_create ${ctx.findingId || ''}`.trim());
  if (!isSafeDockerImageRef(image)) {
    log.add(`invalid Docker image reference: ${image.slice(0, 80)}`);
    await log.flush();
    return { ok: false, summary: 'lab_create refused', data: {}, error: 'invalid Docker image reference', artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

                                                                                
                                                                              
                                                                  
  const dockerArgs = [
    'run', '-d', '--name', container,
    '--network', network,
    `--memory=${mem}m`, `--cpus=${cpus}`, '--pids-limit=256',
    '--', image, 'sh', '-lc', `sleep ${ttlSec}`,
  ];

  if (ctx.dryRun) {
    log.section('DRY RUN (no execution)');
    log.add(`docker ${dockerArgs.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
    await log.flush();
    return {
      ok: true,
      summary: `dry run: would lease ${image} as ${container} (network=${network}, ttl=${ttlSec}s); no container started`,
      data: { dryRun: true, image, network, lab_id: container, ttl_sec: ttlSec, docker_args: dockerArgs },
      artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
    };
  }

  const docker = await dockerAvailable();
  if (!docker.ok) {
    log.add(`docker unavailable: ${docker.error}`); await log.flush();
    return { ok: false, summary: 'Docker is required for lab_create', data: { docker }, error: docker.error, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  log.section('lab_create');
  log.add(`image=${image} network=${network} mem=${mem}m cpus=${cpus} ttl=${ttlSec}s id=${container}`);
  const res = await runCapture('docker', dockerArgs, { timeoutMs: 60_000, signal: ctx.signal });
  log.add(`exit=${res.code}${res.timedOut ? ' (TIMED OUT)' : ''}`);
  if (res.code !== 0) {
    log.section('stderr'); log.add(res.stderr); await log.flush();
                                                               
    reapContainer(container);
    return { ok: false, summary: 'lab_create failed to start container', data: { stderr: res.stderr.slice(0, 4000), image }, error: `docker run -d failed (exit ${res.code})`, artifactsDir: dir, runLogPath: path.join(dir, RUNLOG) };
  }

  const createdAt = Date.now();
  const expiresAt = createdAt + ttlSec * 1000;
  leasedLabs.set(container, { expires_at: expiresAt, finding: ctx.findingId, image, created_at: createdAt });
  log.add(`leased: expires_at=${new Date(expiresAt).toISOString()}`);
  await log.flush();

  return {
    ok: true,
    summary: `leased lab ${container} (${image}, network=${network}); exec into it with lab_exec, tear down with lab_teardown`,
    data: {
      lab_id: container, image, network, ttl_sec: ttlSec,
      expires_at: new Date(expiresAt).toISOString(),
      finding_id: ctx.findingId,
      container_id: res.stdout.trim().slice(0, 64) || undefined,
    },
    artifactsDir: dir, runLogPath: path.join(dir, RUNLOG),
  };
}

interface LabExecInput {
  lab_id?: string;
  cmd?: string;
  timeout_sec?: number;
  workdir?: string;
}

async function labExec(input: LabExecInput): Promise<BountyResult> {
  const labId = String(input.lab_id || '');
  if (!isApexLab(labId)) {
    return { ok: false, summary: 'lab_exec refused', data: {}, error: 'lab_id must be an apex-lab-* container created by lab_create' };
  }
  const cmd = String(input.cmd || '').trim();
  if (!cmd) return { ok: false, summary: 'lab_exec refused', data: {}, error: 'cmd is required' };
  const timeoutSec = Math.min(1800, Math.max(1, Number(input.timeout_sec) || 120));
  const workdir = input.workdir ? String(input.workdir) : '';

  const docker = await dockerAvailable();
  if (!docker.ok) return { ok: false, summary: 'docker unavailable', data: { docker }, error: docker.error };

                                                                                
                          
  const insp = await runCapture('docker', ['inspect', '-f', '{{.State.Running}}', labId], { timeoutMs: 10_000 });
  if (insp.code !== 0) {
    return { ok: false, summary: 'lab_exec refused', data: { lab_id: labId }, error: `no such lab ${labId} (it may have expired or been torn down)` };
  }
  if (insp.stdout.trim() !== 'true') {
    leasedLabs.delete(labId);
    return { ok: false, summary: 'lab_exec refused', data: { lab_id: labId }, error: `lab ${labId} is not running (TTL expired?); recreate with lab_create` };
  }

  const args = ['exec', ...(workdir ? ['-w', workdir] : []), labId, 'sh', '-lc', cmd];
  const res = await runCapture('docker', args, { timeoutMs: timeoutSec * 1000 });
  return {
    ok: !res.timedOut && res.code === 0,
    summary: res.timedOut
      ? `lab_exec timed out after ${timeoutSec}s in ${labId}`
      : `lab_exec in ${labId} exited ${res.code}`,
    data: {
      lab_id: labId, cmd, workdir: workdir || undefined,
      exit_code: res.code, timed_out: res.timedOut,
      stdout: res.stdout, stderr: res.stderr,
    },
  };
}

interface LabCopyInInput {
  lab_id?: string;
  local_path?: string;
  dest?: string;
}

async function labCopyIn(input: LabCopyInInput): Promise<BountyResult> {
  const labId = String(input.lab_id || '');
  if (!isApexLab(labId)) {
    return { ok: false, summary: 'lab_copy_in refused', data: {}, error: 'lab_id must be an apex-lab-* container created by lab_create' };
  }
  const local = path.resolve(String(input.local_path || ''));
  if (!input.local_path || !fs.existsSync(local)) {
    return { ok: false, summary: 'lab_copy_in refused', data: {}, error: `local_path does not exist: ${input.local_path}` };
  }
  const dest = String(input.dest || '/work');

  const docker = await dockerAvailable();
  if (!docker.ok) return { ok: false, summary: 'docker unavailable', data: { docker }, error: docker.error };

  const insp = await runCapture('docker', ['inspect', '-f', '{{.State.Running}}', labId], { timeoutMs: 10_000 });
  if (insp.code !== 0) {
    return { ok: false, summary: 'lab_copy_in refused', data: { lab_id: labId }, error: `no such lab ${labId} (expired or torn down)` };
  }

  const res = await runCapture('docker', ['cp', local, `${labId}:${dest}`], { timeoutMs: 120_000 });
  return {
    ok: res.code === 0,
    summary: res.code === 0 ? `copied ${local} -> ${labId}:${dest}` : `lab_copy_in failed (exit ${res.code})`,
    data: { lab_id: labId, local_path: local, dest, exit_code: res.code, stderr: res.stderr.slice(0, 2000) },
  };
}

async function spillageScan(ctx: BountyCtx): Promise<BountyResult> {
                                                                          
                                                                     
  const ws = ctx.workspaceDir ? path.resolve(ctx.workspaceDir) : '';
  const bases = Array.from(new Set([os.homedir(), path.join(os.homedir(), 'Desktop'), path.join(os.homedir(), 'Downloads'), os.tmpdir()]));
  const flagged: Array<{ path: string; kind: string }> = [];
  for (const base of bases) {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
    for (const ent of entries) {
      if (/apex[-_]/i.test(ent.name)) {
        const full = path.join(base, ent.name);
        if (ws && (full === ws || full.startsWith(ws + path.sep))) continue;                           
        flagged.push({ path: full, kind: ent.isDirectory() ? 'dir' : 'file' });
      }
    }
  }
  return { ok: true, summary: flagged.length === 0 ? 'clean — no stray apex artifacts outside the workspace' : `${flagged.length} stray apex artifact(s) flagged (NOT deleted)`, data: { flagged, scanned: bases } };
}

// ----------------------------------------------------------------------------
//                     
// ----------------------------------------------------------------------------

export const BOUNTY_TOOL_DEFS = [
  {
    name: 'sandbox_run',
    description:
      "Disposable Docker lab to PROVE a vulnerability runs. Clones a repo (or writes inline files) on the host, then builds + runs a proof-of-concept INSIDE a throwaway container (default network=none / deny-egress), captures stdout/stderr/exit + a filesystem diff, writes a repro.sh, and force-removes the container. Untrusted/PoC code only ever runs in the container, never on the host. Artifacts land under the workspace .apexbounty/<finding_id>/. Use network='bridge' only when setup needs to fetch dependencies. Set dry_run to preview the exact commands.",
    input_schema: {
      type: 'object',
      properties: {
        image: { type: 'string', description: "Docker image (default 'alpine:3.20'). e.g. 'node:20', 'python:3.12'." },
        repo_url: { type: 'string', description: 'http(s)/git repo to clone (shallow) on the host into the lab.' },
        files: { type: 'array', description: 'Inline files to drop into the lab src dir, instead of/in addition to a repo.', items: { type: 'object', properties: { path: { type: 'string' }, content: { type: 'string' } }, required: ['path', 'content'] } },
        setup_cmds: { type: 'array', description: 'Build/setup commands run in the container before the PoC (e.g. ["npm i"]). Needs network=bridge if they fetch deps.', items: { type: 'string' } },
        run_cmd: { type: 'string', description: 'The proof-of-concept command to run in the container.' },
        success_pattern: { type: 'string', description: 'Optional regex; if it matches stdout/stderr the run is flagged success.' },
        network: { type: 'string', enum: ['none', 'bridge'], description: "Container network (default 'none' = deny egress)." },
        timeout_sec: { type: 'number', description: 'Max seconds for the run (default 180, max 1800).' },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 1024).' },
        cpus: { type: 'number', description: 'CPU cap (default 2).' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the commands without launching anything.' },
      },
      required: ['run_cmd'],
    },
  },
  {
    name: 'static_scan',
    description:
      "Static analysis over a local repo/dir, in a container (no host install). engine='semgrep' (default): Semgrep with source->sink dataflow where available (taint paths, not just string hits); writes semgrep.json. engine='codeql': builds a CodeQL database then runs the standard <language>-security-and-quality suite and parses the SARIF into the same findings shape; writes the DB + results.sarif under the finding dir. CodeQL needs `language` and uses image ghcr.io/github/codeql-action/codeql; if that image is missing it returns requires_image unless allow_pull:true (and the DB build is SLOW, often minutes). Use to find real injection/SSRF/deserialization sinks and filter unreachable noise.",
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute path to the repo/dir to scan (mounted read-only).' },
        engine: { type: 'string', enum: ['semgrep', 'codeql'], description: "Analysis engine (default 'semgrep')." },
        config: { type: 'string', description: "[semgrep] Semgrep config (default 'auto'; or a registry id like 'p/owasp-top-ten', or a rule file path inside the repo)." },
        language: { type: 'string', enum: ['javascript', 'python', 'java', 'go', 'cpp', 'csharp', 'ruby'], description: '[codeql] REQUIRED: source language for the CodeQL DB build.' },
        query_suite: { type: 'string', description: "[codeql] Suite (default 'security-and-quality' -> <lang>-security-and-quality.qls). Accepts a bare suite name (security-and-quality, security-extended) or a full .qls path." },
        allow_pull: { type: 'boolean', description: '[codeql] Pull the CodeQL image if missing (large/slow). Otherwise a missing image returns requires_image.' },
        timeout_sec: { type: 'number', description: 'Max seconds (semgrep default 300; codeql default 1200, the DB build is slow).' },
        max_findings: { type: 'number', description: 'Cap findings returned (default 100).' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview the command without running.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'patch_diff',
    description:
      'N-day / fresh-patch-sibling harness. Given a GitHub fixing commit (URL or owner/repo@sha), fetch the diff, extract the vulnerable (removed) line patterns + the fix, and optionally sweep a local repo for unpatched SIBLING spots that still match the vulnerable pattern. Read-only network (GitHub API) + read-only filesystem sweep. Writes commit.json under the finding dir.',
    input_schema: {
      type: 'object',
      properties: {
        advisory: { type: 'string', description: 'GitHub commit URL, or owner/repo@sha, or owner/repo/commit/sha.' },
        sweep_path: { type: 'string', description: 'Optional local repo dir to grep for unpatched siblings.' },
        max_hunks: { type: 'number', description: 'Cap changed files inspected (default 20).' },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/.' },
        dry_run: { type: 'boolean', description: 'Preview without fetching.' },
      },
      required: ['advisory'],
    },
  },
  {
    name: 'lab_create',
    description:
      "Lease a LONG-LIVED Docker lab (apex-lab-*) the agent can exec into repeatedly with lab_exec, unlike sandbox_run which is one-shot. Starts a detached container that stays alive for ttl_sec (default 1800), default network='none' (deny egress). Returns the lab_id (container name). Build/install once, then run many commands in the SAME environment. The container self-exits at TTL; force-kill earlier with lab_teardown, and it's listed by lab_list / reaped by lab_reap.",
    input_schema: {
      type: 'object',
      properties: {
        image: { type: 'string', description: "Docker image (default 'alpine:3.20')." },
        name: { type: 'string', description: 'Optional label folded into the apex-lab-* name (sanitized).' },
        ttl_sec: { type: 'number', description: 'Seconds to keep the lab alive (default 1800, max 86400).' },
        mem_mb: { type: 'number', description: 'Memory cap MB (default 1024).' },
        cpus: { type: 'number', description: 'CPU cap (default 2).' },
        network: { type: 'string', enum: ['none', 'bridge'], description: "Container network (default 'none' = deny egress)." },
        finding_id: { type: 'string', description: 'Groups artifacts under .apexbounty/<finding_id>/ and tags the lease.' },
        dry_run: { type: 'boolean', description: 'Preview the command without launching.' },
      },
    },
  },
  {
    name: 'lab_exec',
    description:
      'Run a command inside a leased lab (from lab_create) via docker exec, capturing stdout/stderr/exit. Reuses the SAME built environment across calls. Refuses any lab_id that is not an existing, running apex-lab-* container.',
    input_schema: {
      type: 'object',
      properties: {
        lab_id: { type: 'string', description: 'The apex-lab-* id returned by lab_create.' },
        cmd: { type: 'string', description: 'Shell command to run (sh -lc).' },
        timeout_sec: { type: 'number', description: 'Max seconds (default 120, max 1800).' },
        workdir: { type: 'string', description: 'Optional working directory inside the lab.' },
      },
      required: ['lab_id', 'cmd'],
    },
  },
  {
    name: 'lab_copy_in',
    description:
      'Copy a host file/dir INTO a leased lab via docker cp (host-side staging only; never executes it). local_path must exist on the host. Use to drop a target/PoC into a leased lab built with network=none.',
    input_schema: {
      type: 'object',
      properties: {
        lab_id: { type: 'string', description: 'The apex-lab-* id returned by lab_create.' },
        local_path: { type: 'string', description: 'Existing host path to copy in.' },
        dest: { type: 'string', description: "Destination path inside the lab (default '/work')." },
      },
      required: ['lab_id', 'local_path'],
    },
  },
  { name: 'lab_list', description: 'List disposable Docker lab containers (apex-lab-*) with status + image.', input_schema: { type: 'object', properties: {} } },
  { name: 'lab_teardown', description: 'Force-remove a specific apex-lab-* container. sandbox_run self-reaps, but use this to clean a leaked lab.', input_schema: { type: 'object', properties: { container: { type: 'string', description: 'apex-lab-* container name.' } }, required: ['container'] } },
  { name: 'lab_reap', description: 'Force-remove ALL apex-lab-* containers (no orphans). Returns the count reaped.', input_schema: { type: 'object', properties: {} } },
  { name: 'spillage_scan', description: 'Read-only scan of Desktop/Downloads/TEMP/home for stray apex-* artifacts created OUTSIDE the workspace. Flags them (never deletes). Run at end of a cycle to confirm disk delta ~ 0.', input_schema: { type: 'object', properties: {} } },
] as const;

export const BOUNTY_TOOL_NAMES: Set<string> = new Set(BOUNTY_TOOL_DEFS.map((t) => t.name as string));

                                                                                   
export async function runBountyTool(
  name: string,
  input: Record<string, unknown>,
  ctx: BountyCtx,
): Promise<string> {
  const withId: BountyCtx = { ...ctx, findingId: ctx.findingId || (input.finding_id ? String(input.finding_id) : undefined), dryRun: ctx.dryRun || !!input.dry_run };
  let result: BountyResult;
  try {
    if (name === 'sandbox_run') result = await sandboxRun(input as unknown as SandboxInput, withId);
    else if (name === 'static_scan') result = await staticScan(input as unknown as StaticScanInput, withId);
    else if (name === 'patch_diff') result = await patchDiff(input as unknown as PatchDiffInput, withId);
    else if (name === 'lab_create') result = await labCreate(input as unknown as LabCreateInput, withId);
    else if (name === 'lab_exec') result = await labExec(input as unknown as LabExecInput);
    else if (name === 'lab_copy_in') result = await labCopyIn(input as unknown as LabCopyInInput);
    else if (name === 'lab_list') result = await labList();
    else if (name === 'lab_teardown') result = await labTeardown(input);
    else if (name === 'lab_reap') result = await labReap();
    else if (name === 'spillage_scan') result = await spillageScan(withId);
    else return JSON.stringify({ ok: false, error: `unknown bounty tool ${name}` });
  } catch (e) {
    result = { ok: false, summary: `${name} crashed`, data: {}, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}
