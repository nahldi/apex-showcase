                                                                               
                                                                            
                                                                   
  
                                                                               
                                                                            
                                                                               
                                                                            
                                                                                 
                                                                              
                                                                             
                                    

import { spawn, ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

                                                                                 
                                                                               
                                                                                
                                                                         
const nodeRequire = createRequire(import.meta.url);

                                                                               
                                                                            
                                                                  
const moduleDir: string = (() => {
  try {
    if (typeof __dirname !== 'undefined') return __dirname;
  } catch {}
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
    return process.cwd();
  }
})();

                                                                              
                                                                              
                                                                       
                                                                                
                                               
let pty: any = null;
let ptyLoadError: string | null = null;
(function loadPty() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    pty = nodeRequire('@homebridge/node-pty-prebuilt-multiarch');
    return;
  } catch (e) {
    ptyLoadError = e instanceof Error ? e.message : String(e);
  }
  try {
    const resBase = process.resourcesPath || path.join(moduleDir, '..', '..');
    const p = path.join(resBase, 'node-pty-prebuilt-multiarch', 'lib', 'index.js');
    if (fs.existsSync(p)) {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      pty = nodeRequire(p);
      ptyLoadError = null;
    } else {
      ptyLoadError = (ptyLoadError || '') + ` | not at ${p}`;
    }
  } catch (e2) {
    ptyLoadError = (ptyLoadError || '') + ' | resources: ' + (e2 instanceof Error ? e2.message : String(e2));
  }
})();

                                                                           
// eslint-disable-next-line no-control-regex
const ANSI = /[][[()#;?]*(?:[0-9]{1,4}(?:;[0-9]{0,4})*)?[0-9A-ORZcf-nqry=><]/g;
function stripAnsi(s: string): string {
  return s.replace(ANSI, '');
}

export interface RemoteSession {
  id: string;
  pid?: number;
  sessionUrl?: string;
  status: 'starting' | 'live' | 'exited' | 'error';
  startedAt: number;
  exitedAt?: number;
  exitCode?: number | null;
  recentLog: string[];
  error?: string;
  cabSessionId?: string;
  cwd?: string;
  bin?: string;
  transport?: 'pty' | 'pipe';
}

interface PtyLike {
  pid: number;
  write: (d: string) => void;
  kill: (sig?: string) => void;
  onData: (cb: (d: string) => void) => void;
  onExit: (cb: (e: { exitCode: number }) => void) => void;
}

const sessions = new Map<string, { meta: RemoteSession; term: PtyLike | null; child: ChildProcess | null }>();
let nextLocalId = 1;

type EventBus = (kind: 'update' | 'log' | 'exit', sessionId: string, payload?: any) => void;
let emit: EventBus = () => {};
export function setEventBus(cb: EventBus) {
  emit = cb;
}

                                                                                  
                                                                      
let onChildSpawn: ((pid: number | undefined | null) => void) | null = null;
let onChildExit: ((pid: number | undefined | null) => void) | null = null;
export function setRemoteChildHooks(
  spawn: (pid: number | undefined | null) => void,
  exit: (pid: number | undefined | null) => void,
): void {
  onChildSpawn = spawn;
  onChildExit = exit;
}

async function stopProcessTree(
  pid: number | undefined,
  term: PtyLike | null,
  child: ChildProcess | null,
): Promise<boolean> {
  if (!pid) {
    try {
      if (term) term.kill();
      else if (child) return child.kill('SIGKILL');
      return true;
    } catch { return false; }
  }
  if (process.platform === 'win32') {
    const reaped = await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      let killer: ChildProcess;
      try {
        killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } catch {
        resolve(false);
        return;
      }
      const timer = setTimeout(() => {
        try { killer.kill('SIGKILL'); } catch {}
        finish(false);
      }, 5_000);
      killer.once('error', () => finish(false));
      killer.once('close', (code) => finish(code === 0 || code === 128));
    });
    if (reaped) return true;
    try {
      if (term) term.kill();
      else if (child) return child.kill('SIGKILL');
      return false;
    } catch { return false; }
  }
  let signalled = false;
  try { process.kill(-pid, 'SIGTERM'); signalled = true; }
  catch {
    try {
      if (term) { term.kill('SIGTERM'); signalled = true; }
      else if (child) signalled = child.kill('SIGTERM');
    } catch {}
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
  try { process.kill(-pid, 'SIGKILL'); signalled = true; }
  catch {
    try {
      if (term) { term.kill('SIGKILL'); signalled = true; }
      else if (child) signalled = child.kill('SIGKILL') || signalled;
    } catch {}
  }
  return signalled;
}

export function resolveClaudeBinary(): string | null {
  const isWin = process.platform === 'win32';
  const exeName = isWin ? 'claude.exe' : 'claude';
  const candidates = [
    process.env.CLAUDE_BIN,
    path.join(os.homedir(), '.local', 'bin', exeName),
    path.join(os.homedir(), '.npm-global', 'bin', exeName),
    path.join(os.homedir(), 'AppData', 'Roaming', 'npm', exeName),
    isWin ? path.join(process.env.LOCALAPPDATA || '', 'Programs', 'claude', exeName) : '',
    isWin ? path.join(process.env.LOCALAPPDATA || '', 'AnthropicClaude', exeName) : '',
    path.join(moduleDir, '..', 'resources', 'bin', exeName),
    '/usr/local/bin/claude',
    '/opt/homebrew/bin/claude',
  ].filter(Boolean) as string[];
  for (const c of candidates) {
    try {
      if (c && fs.existsSync(c)) return c;
    } catch {}
  }
  try {
    const { spawnSync } = nodeRequire('node:child_process') as typeof import('node:child_process');
    const cmd = isWin ? 'where' : 'which';
    const r = spawnSync(cmd, ['claude'], { encoding: 'utf-8', windowsHide: true });
    if (r.status === 0) {
      const first = r.stdout.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
      if (first && fs.existsSync(first)) return first;
    }
  } catch {}
  return null;
}

export interface StartOpts {
  name?: string;
  cwd?: string;
  allowBypassPermissions?: boolean;
  cabSessionId?: string;
}

export function listSessions(): RemoteSession[] {
  return Array.from(sessions.values()).map((s) => s.meta);
}

export async function start(opts: StartOpts = {}): Promise<RemoteSession> {
  const id = `rc-${nextLocalId++}`;
  const bin = resolveClaudeBinary();
  const cwd = opts.cwd && fs.existsSync(opts.cwd) ? opts.cwd : os.homedir();

  const meta: RemoteSession = {
    id,
    status: 'starting',
    startedAt: Date.now(),
    recentLog: [],
    cabSessionId: opts.cabSessionId,
    cwd,
    bin: bin || undefined,
    transport: pty ? 'pty' : 'pipe',
  };

  if (!bin) {
    meta.status = 'error';
    meta.error = 'Claude Code CLI not found. Install via `npm i -g @anthropic-ai/claude-code` (or the native installer), then retry.';
    meta.recentLog.push('[cab] ' + meta.error);
    sessions.set(id, { meta, term: null, child: null });
    emit('update', id, meta);
    return meta;
  }

                                                                          
  const args = ['--remote-control'];
  if (opts.name) args.push(opts.name);

  const env = { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'cab', FORCE_COLOR: '1', TERM: 'xterm-256color' };

  const pushLine = (raw: string) => {
    const line = stripAnsi(raw).replace(/\r/g, '').trimEnd();
    if (!line) return;
    meta.recentLog.push(line);
    if (meta.recentLog.length > 80) meta.recentLog.shift();
    emit('log', id, line);
    if (!meta.sessionUrl) {
      const m =
        line.match(/Open in browser:\s+(\S+)/i) ||
        line.match(/(https:\/\/claude\.ai\/code\/s\/\S+)/i) ||
        line.match(/(https:\/\/claude\.ai\/code\/\S+)/i) ||
        line.match(/(https:\/\/claude\.ai\/\S*remote\S*)/i);
      if (m) {
        meta.sessionUrl = m[1].replace(/[).,]+$/, '');
        meta.status = 'live';
        emit('update', id, meta);
      }
    }
  };

                                                           
  if (pty) {
    let term: any;
    try {
      term = pty.spawn(bin, args, { name: 'xterm-256color', cols: 120, rows: 34, cwd, env });
    } catch (err) {
      meta.status = 'error';
      meta.error = 'PTY spawn failed: ' + (err instanceof Error ? err.message : String(err));
      meta.recentLog.push('[cab] ' + meta.error);
      sessions.set(id, { meta, term: null, child: null });
      emit('update', id, meta);
      return meta;
    }
    meta.pid = term.pid;
    try { onChildSpawn?.(term.pid); } catch {                   }
    meta.recentLog.push(`[cab] Spawned ${bin} ${args.join(' ')} in a PTY (cwd=${cwd})`);
    sessions.set(id, { meta, term: term as PtyLike, child: null });
    emit('update', id, meta);

    let buf = '';
    let rawAll = '';
    let sentTrust = false;
    term.onData((d: string) => {
      buf += d;
      rawAll = (rawAll + d).slice(-8000);
                                                                            
                                                                             
                                                                           
                                                                         
                                                       
      if (!sentTrust) {
                                                                        
                                                                      
        const clean = stripAnsi(rawAll);
        if (/trust\s*this\s*folder|quick\s*safety\s*check|Yes,?\s*I\s*trust/i.test(clean)) {
          sentTrust = true;
          meta.recentLog.push('[cab] auto-confirmed folder trust (user-initiated)');
          try { term.write('\r'); } catch {}
          emit('update', id, meta);
        }
      }
      let nl: number;
      while ((nl = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 1);
        pushLine(line);
      }
                                                                              
                                        
      if (!meta.sessionUrl && buf.length) pushLine(buf);
    });
    term.onExit(({ exitCode }: { exitCode: number }) => {
      try { onChildExit?.(term.pid); } catch {}
      meta.status = 'exited';
      meta.exitedAt = Date.now();
      meta.exitCode = exitCode;
      emit('exit', id, { code: exitCode });
      if (sessions.get(id)?.meta === meta) sessions.delete(id);
    });
    const stallTimer = setTimeout(() => {
      if (meta.status === 'starting') {
        meta.recentLog.push('[cab] No session URL after 40s. The CLI may need you to sign in (run `claude` once in a terminal to log in), or remote-control may be disabled for this account.');
        emit('update', id, meta);
      }
    }, 40_000);
    term.onExit(() => clearTimeout(stallTimer));
    emit('update', id, meta);
    return meta;
  }

                                                                              
                                                                 
  meta.recentLog.push(`[cab] node-pty unavailable (${ptyLoadError || 'not built'}); falling back to pipe spawn — remote-control needs a TTY and may not start.`);
  const useShell = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin);
  let child: ChildProcess;
  try {
    child = spawn(useShell ? `"${bin}"` : bin, args, {
      cwd,
      env,
      windowsHide: true,
      shell: useShell,
      detached: process.platform !== 'win32',
    });
  } catch (err) {
    meta.status = 'error';
    meta.error = err instanceof Error ? err.message : String(err);
    sessions.set(id, { meta, term: null, child: null });
    emit('update', id, meta);
    return meta;
  }
  meta.pid = child.pid;
  try { onChildSpawn?.(child.pid); } catch {                   }
  sessions.set(id, { meta, term: null, child });
  child.stdout?.on('data', (d) => String(d).split('\n').forEach(pushLine));
  child.stderr?.on('data', (d) => String(d).split('\n').forEach((l) => pushLine(`[stderr] ${l}`)));
  child.on('exit', (code) => {
    try { onChildExit?.(child.pid); } catch {}
    meta.status = 'exited';
    meta.exitedAt = Date.now();
    meta.exitCode = code;
    emit('exit', id, { code });
    if (sessions.get(id)?.meta === meta) sessions.delete(id);
  });
  child.on('error', (err) => {
    try { onChildExit?.(child.pid); } catch {}
    meta.status = 'error';
    meta.error = err.message;
    emit('update', id, meta);
    if (sessions.get(id)?.meta === meta) sessions.delete(id);
  });
  emit('update', id, meta);
  return meta;
}

export async function stop(id: string): Promise<boolean> {
  const entry = sessions.get(id);
  if (!entry) return false;
  const pid = entry.term?.pid ?? entry.child?.pid;
  const stopped = await stopProcessTree(pid, entry.term, entry.child);
  if (!stopped) throw new Error('remote-control process tree could not be stopped');
  sessions.delete(id);
  try { onChildExit?.(pid); } catch {}
  return true;
}

export function stopAllSync() {
  for (const [, entry] of sessions) {
    const pid = entry.term?.pid ?? entry.child?.pid;
    try {
      if (process.platform === 'win32' && pid) {
        spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
      } else if (entry.term) {
        entry.term.kill();
      } else if (pid) {
        try { process.kill(-pid, 'SIGKILL'); } catch { entry.child?.kill('SIGKILL'); }
      } else {
        entry.child?.kill('SIGKILL');
      }
    } catch {}
  }
  sessions.clear();
}

export function get(id: string): RemoteSession | null {
  return sessions.get(id)?.meta || null;
}

export function getLog(id: string, lastN = 200): string[] {
  return sessions.get(id)?.meta.recentLog.slice(-lastN) || [];
}

                                                                     
export function sendKey(id: string, ch: string): boolean {
  const entry = sessions.get(id);
  if (!entry) return false;
  try {
    if (entry.term) { entry.term.write(ch); return true; }
    if (entry.child?.stdin) { entry.child.stdin.write(ch); return true; }
  } catch {}
  return false;
}
