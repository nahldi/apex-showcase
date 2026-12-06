                                                                            
                                                             
  
                                                                             
              
                                                                           
                                                           
                                                                         
                                                                               
                                                                
                                                                          
                                                                        
  
                                                  
                                                                              
                                                                               
                                                   
                                                                             
                                                                            
                                                                                 
                                                                              
                                                                              
                                              
                                                                                
                                                                               
                                                                     

import { app } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ----------------------------------------------------------------------------
//                    
// ----------------------------------------------------------------------------

const BACKEND_HOST = '127.0.0.1';
const MAX_START_ATTEMPTS = 3;
const HEALTH_POLL_MS = 200;
const HEALTH_PROBE_TIMEOUT_MS = 1_500;
const MAX_HEALTH_BODY_BYTES = 8 * 1024;
                                                                           
                                                                              
                                                                            
                                                                            
                                                                             
const MAX_PARENT_CHAIN_DEPTH = 5;

                                                                              
                                                                             
                                                                                 
let rootOverride: string | null = null;

   
                                                                                 
                                                                              
                                                     
   
export function setVantageRoot(dir: string): void {
  const trimmed = dir.trim();
  if (!trimmed) {
    throw new Error('VANTAGE: configured project root must be a non-empty path.');
  }
  rootOverride = path.resolve(trimmed);
  cachedRoot = null;
}

                                                                                 
                                                                                   
let onChildSpawn: ((pid: number | undefined | null) => void) | null = null;
let onChildExit: ((pid: number | undefined | null) => void) | null = null;
let onChildKill: ((child: ChildProcess) => void) | null = null;
export function setVantageChildHooks(
  spawn: (pid: number | undefined | null) => void,
  exit: (pid: number | undefined | null) => void,
  kill: (child: ChildProcess) => void,
): void {
  onChildSpawn = spawn;
  onChildExit = exit;
  onChildKill = kill;
}

                                                                             
function moduleDir(): string {
                                                                               
                                                                         
  try {
    return path.dirname(fileURLToPath(import.meta.url));
  } catch {
                                                                            
                                                                          
    return process.cwd();
  }
}

                                                                   
function hasBackend(dir: string): boolean {
  try {
    return fs.statSync(path.join(dir, 'backend')).isDirectory();
  } catch {
    return false;
  }
}

let cachedRoot: string | null = null;

   
                                           
                                                                             
                                                                            
                                                                              
                                                                            
                            
   
function resolveRoot(): string {
  if (rootOverride) {
    if (hasBackend(rootOverride)) return rootOverride;
    throw new Error(
      `VANTAGE: configured project root "${rootOverride}" does not contain backend/. ` +
        'Call setVantageRoot() with the tradingterm project directory.',
    );
  }
  if (cachedRoot && hasBackend(cachedRoot)) return cachedRoot;

  const starts = [moduleDir(), process.cwd()];
  for (const start of starts) {
    let dir = start;
    for (let i = 0; i < 12; i++) {
      const projectRoot = path.join(dir, 'tradingterm');
      if (hasBackend(projectRoot)) {
        cachedRoot = projectRoot;
        return projectRoot;
      }
      const parent = path.dirname(dir);
      if (!parent || parent === dir) break;
      dir = parent;
    }
  }
  throw new Error(
    'VANTAGE: no configured project root and the development fallback could not locate ' +
      `tradingterm/backend from ${moduleDir()} or ${process.cwd()}. ` +
      'Call setVantageRoot() with the tradingterm project directory.',
  );
}

function backendDir(): string {
  return path.join(resolveRoot(), 'backend');
}

function pythonExe(): string {
  return path.join(backendDir(), '.venv', 'Scripts', 'python.exe');
}

// ----------------------------------------------------------------------------
//                              
// ----------------------------------------------------------------------------

export interface VantageStatus {
  running: boolean;
  ready: boolean;
  port: number;
  pid?: number;
  baseUrl: string;
  error?: string;
}

interface VantageBackendInstance {
  child: ChildProcess;
  pid: number;
  port: number;
  baseUrl: string;
  token: string;
  nonce: string;
  ready: boolean;
  stopped: boolean;
  finalized: boolean;
                                                                              
                                                                               
  backendPid?: number;
  closeLog: () => void;
}

interface VantageHealthIdentity {
  status?: unknown;
  mode?: unknown;
  instance_nonce?: unknown;
  pid?: unknown;
  parent_pid?: unknown;
  expected_parent_pid?: unknown;
  parent_chain?: unknown;
  auth_required?: unknown;
}

type HealthProbe =
  | { kind: 'healthy'; backendPid: number }
  | { kind: 'unavailable'; detail?: string }
  | { kind: 'mismatch'; detail: string };

let activeBackend: VantageBackendInstance | null = null;
                                                                              
let starting: Promise<VantageStatus> | null = null;
                                                                              
                                                             
let lifecycleEpoch = 0;

function emptyStatus(error?: string): VantageStatus {
  return { running: false, ready: false, port: 0, baseUrl: '', ...(error ? { error } : {}) };
}

function instanceStatus(instance: VantageBackendInstance, error?: string): VantageStatus {
  return {
    running: instance.child.exitCode === null && !instance.stopped,
    ready: instance.ready && !instance.stopped,
    port: instance.port,
    baseUrl: instance.baseUrl,
    pid: instance.pid,
    ...(error ? { error } : {}),
  };
}

function randomSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

                                                                                     
async function allocateLoopbackPort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const reservation = net.createServer();
    let settled = false;
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true;
      try { reservation.close(); } catch {}
      reject(error instanceof Error ? error : new Error(String(error)));
    };
    reservation.once('error', fail);
    reservation.listen(0, BACKEND_HOST, () => {
      const address = reservation.address();
      if (!address || typeof address === 'string' || !address.port) {
        fail(new Error('VANTAGE could not allocate a loopback port'));
        return;
      }
      const port = address.port;
      reservation.removeListener('error', fail);
      reservation.close((error) => {
        if (settled) return;
        settled = true;
        if (error) reject(error);
        else resolve(port);
      });
    });
  });
}

function finalizeInstance(instance: VantageBackendInstance): void {
  if (instance.finalized) return;
  instance.finalized = true;
  instance.ready = false;
  if (activeBackend === instance) activeBackend = null;
  try { onChildExit?.(instance.pid); } catch {}
                                                                               
                                                                           
                                                                            
                                                                              
  if (instance.stopped && instance.backendPid !== undefined) {
    try { onChildExit?.(instance.backendPid); } catch {}
  }
  instance.closeLog();
}

   
                                                                                
                                                                          
                                                                               
                                                                         
   
function adoptBackendPid(instance: VantageBackendInstance, backendPid: number): void {
  if (backendPid === instance.pid || instance.backendPid === backendPid) return;
  if (instance.backendPid !== undefined) {
    try { onChildExit?.(instance.backendPid); } catch {}
  }
  instance.backendPid = backendPid;
  try { onChildSpawn?.(backendPid); } catch {}
}

function terminateChildProcess(childProcess: ChildProcess): void {
  if (onChildKill) {
    try {
      onChildKill(childProcess);
      return;
    } catch {}
  }
                                                                             
                                                                               
  try { childProcess.kill(); } catch {}
}

function killInstance(instance: VantageBackendInstance): void {
  instance.stopped = true;
  instance.ready = false;
  if (activeBackend === instance) activeBackend = null;
  if (instance.child.exitCode !== null) {
    finalizeInstance(instance);
    return;
  }
  terminateChildProcess(instance.child);
}

function spawnBackend(port: number): { instance?: VantageBackendInstance; error?: string } {
  const py = pythonExe();
  if (!fs.existsSync(py)) {
    return {
      error: `VANTAGE venv python not found at ${py}. Create it: python -m venv .venv && .venv\\Scripts\\pip install -r requirements.txt (in tradingterm/backend).`,
    };
  }

                                                                               
                                                                        
  let logFd: number | undefined;
  try {
    logFd = fs.openSync(path.join(backendDir(), 'backend.log'), 'w');
  } catch {
    logFd = undefined;
  }
  const closeLog = () => {
    if (logFd === undefined) return;
    try { fs.closeSync(logFd); } catch {}
    logFd = undefined;
  };

  const token = randomSecret();
  let nonce = randomSecret();
  while (nonce === token) nonce = randomSecret();
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    PYTHONUNBUFFERED: '1',
    PYTHONFAULTHANDLER: '0',
    VANTAGE_MEM_CEILING_MB: process.env.VANTAGE_MEM_CEILING_MB || '900',
    VANTAGE_BACKEND_AUTH_TOKEN: token,
    VANTAGE_INSTANCE_NONCE: nonce,
    VANTAGE_PARENT_PID: String(process.pid),
  };

  let spawned: ChildProcess;
  try {
    spawned = spawn(
      py,
      ['-m', 'uvicorn', 'app.main:app', '--host', BACKEND_HOST, '--port', String(port)],
      {
        cwd: backendDir(),
        windowsHide: true,
        env: childEnv,
        stdio: logFd !== undefined ? ['ignore', logFd, logFd] : 'ignore',
        shell: false,
      },
    );
  } catch (error) {
    closeLog();
    return { error: `VANTAGE backend spawn failed: ${error instanceof Error ? error.message : String(error)}` };
  }

  if (typeof spawned.pid !== 'number' || spawned.pid <= 0) {
    terminateChildProcess(spawned);
    closeLog();
    return { error: 'VANTAGE backend spawn did not return a process id' };
  }

  const instance: VantageBackendInstance = {
    child: spawned,
    pid: spawned.pid,
    port,
    baseUrl: `http://${BACKEND_HOST}:${port}`,
    token,
    nonce,
    ready: false,
    stopped: false,
    finalized: false,
    closeLog,
  };
  try { onChildSpawn?.(instance.pid); } catch {}
  spawned.once('error', () => finalizeInstance(instance));
  spawned.once('exit', () => finalizeInstance(instance));
  return { instance };
}

async function readBoundedHealthBody(response: Response): Promise<string | null> {
  const declaredLength = Number(response.headers.get('content-length') || '0');
  if (Number.isFinite(declaredLength) && declaredLength > MAX_HEALTH_BODY_BYTES) {
    try { await response.body?.cancel(); } catch {}
    return null;
  }
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      size += value.byteLength;
      if (size > MAX_HEALTH_BODY_BYTES) {
        try { await reader.cancel(); } catch {}
        return null;
      }
      chunks.push(value);
    }
  } finally {
    try { reader.releaseLock(); } catch {}
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)), size).toString('utf8');
}

function isPid(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

                                                                            
function parsePidChain(value: unknown): number[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_PARENT_CHAIN_DEPTH) return null;
  const chain: number[] = [];
  for (const entry of value) {
    if (!isPid(entry) || chain.includes(entry)) return null;
    chain.push(entry);
  }
  return chain;
}

   
                                                                             
                                                            
  
                                                                              
                                                                              
                                                                                
                                   
   
function ownershipFailure(
  identity: VantageHealthIdentity,
  instance: VantageBackendInstance,
): string | null {
  if (identity.status !== 'ok' || identity.mode !== 'paper') return 'health identity was not an ok paper backend';
  if (identity.instance_nonce !== instance.nonce) return 'health identity nonce did not match the spawned child';
  if (identity.auth_required !== true) return 'health identity did not require authentication';
  if (!isPid(identity.pid)) return 'health identity carried no backend pid';
  if (identity.expected_parent_pid !== process.pid) return 'health identity was launched by another process';
  const chain = parsePidChain(identity.parent_chain);
  if (!chain) return 'health identity carried no bounded parent chain';
  if (chain.includes(identity.pid)) return 'health identity listed itself as its own ancestor';
  if (identity.parent_pid !== chain[0]) return 'health identity parent did not start its own parent chain';
  if (chain[chain.length - 1] !== process.pid) return 'health identity parent chain did not reach this process';
                                                                                
                                                                              
  const spawnedLink = chain.length === 1 ? identity.pid : chain[chain.length - 2];
  if (spawnedLink !== instance.pid) return 'health identity does not descend from the spawned child';
  return null;
}

                                                                                 
async function probeHealth(
  instance: VantageBackendInstance,
  timeoutMs = HEALTH_PROBE_TIMEOUT_MS,
): Promise<HealthProbe> {
  if (instance.stopped || instance.child.exitCode !== null || instance.child.killed) {
    return { kind: 'unavailable', detail: 'owned child exited' };
  }
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${instance.baseUrl}/api/health`, {
        headers: { Authorization: `Bearer ${instance.token}` },
        cache: 'no-store',
        redirect: 'error',
        signal: ctrl.signal,
      });
      if (!res.ok) {
        try { await res.body?.cancel(); } catch {}
        return { kind: 'mismatch', detail: `health returned HTTP ${res.status}` };
      }
      if (res.headers.get('x-vantage-instance-nonce') !== instance.nonce) {
        try { await res.body?.cancel(); } catch {}
        return { kind: 'mismatch', detail: 'health response generation did not match the spawned child' };
      }
      const text = await readBoundedHealthBody(res);
      if (text === null) return { kind: 'mismatch', detail: 'health body exceeded the identity limit' };
      let identity: VantageHealthIdentity;
      try {
        identity = JSON.parse(text) as VantageHealthIdentity;
      } catch {
        return { kind: 'mismatch', detail: 'health response was not JSON' };
      }
      const failure = ownershipFailure(identity, instance);
      return failure === null
        ? { kind: 'healthy', backendPid: identity.pid as number }
        : { kind: 'mismatch', detail: failure };
    } finally {
      clearTimeout(t);
    }
  } catch (error) {
    return { kind: 'unavailable', detail: error instanceof Error ? error.message : String(error) };
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function ensureVantageBackendSerialized(timeoutMs: number, epoch: number): Promise<VantageStatus> {
  const deadline = Date.now() + Math.max(1, timeoutMs);
  let lastError = '';

  const existing = activeBackend;
  if (existing) {
    const probe = await probeHealth(existing, Math.max(50, Math.min(HEALTH_PROBE_TIMEOUT_MS, timeoutMs)));
    if (epoch !== lifecycleEpoch) return emptyStatus('VANTAGE backend start was cancelled');
    if (probe.kind === 'healthy' && activeBackend === existing) {
      adoptBackendPid(existing, probe.backendPid);
      existing.ready = true;
      return instanceStatus(existing);
    }
    lastError = probe.kind === 'healthy'
      ? 'existing backend ownership changed during its health probe'
      : probe.detail || 'existing backend was unavailable';
    killInstance(existing);
  }

  for (let attempt = 1; attempt <= MAX_START_ATTEMPTS && Date.now() < deadline; attempt++) {
    if (epoch !== lifecycleEpoch) return emptyStatus('VANTAGE backend start was cancelled');

    let port: number;
    try {
      port = await allocateLoopbackPort();
    } catch (error) {
      lastError = `loopback port allocation failed: ${error instanceof Error ? error.message : String(error)}`;
      continue;
    }
    if (epoch !== lifecycleEpoch) return emptyStatus('VANTAGE backend start was cancelled');

    const spawned = spawnBackend(port);
    if (!spawned.instance) {
      lastError = spawned.error || 'backend spawn failed';
      continue;
    }
    const instance = spawned.instance;
    activeBackend = instance;

    while (Date.now() < deadline) {
      if (epoch !== lifecycleEpoch) {
        killInstance(instance);
        return emptyStatus('VANTAGE backend start was cancelled');
      }
      if (activeBackend !== instance || instance.child.exitCode !== null || instance.child.killed) {
        lastError = `backend child ${instance.pid} exited before its health identity was accepted`;
        break;
      }

      const remaining = Math.max(50, Math.min(HEALTH_PROBE_TIMEOUT_MS, deadline - Date.now()));
      const probe = await probeHealth(instance, remaining);
      if (probe.kind === 'healthy' && activeBackend === instance) {
        adoptBackendPid(instance, probe.backendPid);
        instance.ready = true;
        return instanceStatus(instance);
      }
      if (probe.kind === 'mismatch') {
        lastError = `port ${port} rejected: ${probe.detail}`;
        break;
      }
      if (probe.kind === 'healthy') {
        lastError = `backend ownership on port ${port} changed during its health probe`;
        break;
      }
      lastError = probe.detail || `backend on port ${port} was unavailable`;
      if (activeBackend !== instance || instance.child.exitCode !== null || instance.child.killed) break;
      await delay(Math.min(HEALTH_POLL_MS, Math.max(0, deadline - Date.now())));
    }

    killInstance(instance);
  }

  const seconds = Math.round(timeoutMs / 1000);
  return emptyStatus(
    `VANTAGE backend did not present the expected authenticated identity within ${seconds}s${lastError ? `: ${lastError}` : '.'}`,
  );
}

                                                                                 
export function ensureVantageBackend(timeoutMs = 30_000): Promise<VantageStatus> {
  if (starting) return starting;
  const epoch = lifecycleEpoch;
  const task = ensureVantageBackendSerialized(timeoutMs, epoch);
  starting = task;
  void task.finally(() => {
    if (starting === task) starting = null;
  }).catch(() => {});
  return task;
}

   
                                                                           
                                                                               
                                                                        
   
export function stopVantageBackend(): void {
  lifecycleEpoch += 1;
  starting = null;
  const instance = activeBackend;
  activeBackend = null;
  if (instance) killInstance(instance);
}

                                                                          
export async function vantageStatus(): Promise<VantageStatus> {
  const instance = activeBackend;
  if (!instance) return emptyStatus();
  const probe = await probeHealth(instance);
  if (probe.kind === 'healthy' && activeBackend === instance) {
    adoptBackendPid(instance, probe.backendPid);
    instance.ready = true;
    return instanceStatus(instance);
  }
  instance.ready = false;
  if (probe.kind === 'mismatch') killInstance(instance);
  return instanceStatus(instance, probe.kind === 'healthy' ? 'backend ownership changed' : probe.detail);
}

   
                                                                              
                                                                        
   
export async function vantageBackendFetch(apiPath: string, init: RequestInit = {}): Promise<Response> {
  const path_ = String(apiPath || '');
  const validationBase = new URL('http://vantage.invalid/');
  let candidate: URL;
  try {
    if (/[\\\u0000-\u001f\u007f#]/.test(path_)) throw new Error('invalid path characters');
    candidate = new URL(path_, validationBase);
    if (candidate.origin !== validationBase.origin || candidate.username || candidate.password) {
      throw new Error('path changed origin');
    }
                                                                             
                                                                            
    let decodedPath = candidate.pathname;
    for (let i = 0; i < 4; i++) {
      const next = decodeURIComponent(decodedPath);
      const segments = next.split('/');
      if (next.includes('\\') || segments.some((segment) => segment === '.' || segment === '..')) {
        throw new Error('path contains a traversal segment');
      }
      decodedPath = next;
      if (next === candidate.pathname || !next.includes('%')) break;
    }
    if (!(decodedPath === '/api' || decodedPath.startsWith('/api/'))) {
      throw new Error('path left the API namespace');
    }
  } catch {
    throw new Error(`VANTAGE backend path must stay under /api (got ${JSON.stringify(path_).slice(0, 80)})`);
  }
  const normalizedPath = `${candidate.pathname}${candidate.search}`;
  const status = await ensureVantageBackend();
  const instance = activeBackend;
  if (!status.ready || !instance || !instance.ready
      || instance.pid !== status.pid || instance.port !== status.port) {
    throw new Error(status.error || 'VANTAGE backend is not ready');
  }
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${instance.token}`);
  const response = await fetch(`${instance.baseUrl}${normalizedPath}`, {
    ...init,
    headers,
    redirect: 'error',
  });
  if (response.headers.get('x-vantage-instance-nonce') !== instance.nonce) {
    try { await response.body?.cancel(); } catch {}
    killInstance(instance);
    throw new Error('VANTAGE backend ownership changed during the request');
  }
  return response;
}

// ----------------------------------------------------------------------------
//             
// ----------------------------------------------------------------------------

interface ToolResult {
  ok: boolean;
                                                                         
  [k: string]: unknown;
}

                                                                                 
function withQuery(path_: string, query?: Record<string, unknown>): string {
  if (!query) return path_;
  const usp = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === null || v === '') continue;
    usp.set(k, String(v));
  }
  const qs = usp.toString();
  return qs ? `${path_}?${qs}` : path_;
}

   
                                                                             
                                                                              
                                                                                
   
async function call(
  method: 'GET' | 'POST' | 'DELETE',
  apiPath: string,
  body?: unknown,
): Promise<ToolResult> {
  let res: Response;
  try {
    res = await vantageBackendFetch(apiPath, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    return { ok: false, error: `VANTAGE request failed: ${e instanceof Error ? e.message : String(e)}` };
  }

  const text = await res.text();
  let parsed: unknown = text;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
                                                                    
    parsed = text;
  }

  if (!res.ok) {
                                                                           
                                                                                 
    const detail =
      parsed && typeof parsed === 'object' && 'detail' in (parsed as Record<string, unknown>)
        ? String((parsed as Record<string, unknown>).detail)
        : typeof parsed === 'string'
          ? parsed
          : `HTTP ${res.status}`;
    return { ok: false, status: res.status, error: detail };
  }
  return { ok: true, status: res.status, data: parsed };
}

// ----------------------------------------------------------------------------
//                      
// ----------------------------------------------------------------------------

function str(v: unknown): string {
  return v == null ? '' : String(v);
}

function sym(v: unknown): string {
  return str(v).trim().toUpperCase();
}

function fail(msg: string): ToolResult {
  return { ok: false, error: msg };
}

// ----------------------------------------------------------------------------
//                    
// ----------------------------------------------------------------------------

interface PortfolioInput {
  action?: 'get' | 'trades' | 'stats';
  symbol?: string;
}
async function tradingPortfolio(input: PortfolioInput): Promise<ToolResult> {
  const action = input.action || 'get';
  if (action === 'get') return call('GET', '/api/portfolio');
  if (action === 'trades') return call('GET', withQuery('/api/portfolio/trades', { symbol: input.symbol ? sym(input.symbol) : undefined }));
  if (action === 'stats') return call('GET', '/api/stats');
  return fail(`trading_portfolio: unknown action '${action}' (get|trades|stats)`);
}

interface TradeInput {
  symbol?: string;
  side?: string;
  qty?: number;
  note?: string;
}
async function tradingTrade(input: TradeInput): Promise<ToolResult> {
  const symbol = sym(input.symbol);
  const side = str(input.side).trim().toLowerCase();
  const qty = Number(input.qty);
  const note = str(input.note).trim();
  if (!symbol) return fail('trading_trade: symbol is required');
  if (side !== 'buy' && side !== 'sell') return fail("trading_trade: side must be 'buy' or 'sell'");
  if (!Number.isFinite(qty) || qty <= 0) return fail('trading_trade: qty must be a positive number');
                                                                           
  if (!note) return fail("trading_trade: a 'why' note is REQUIRED for every paper trade (it is journaled)");
  return call('POST', '/api/portfolio/trade', { symbol, side, qty, note });
}

interface WatchlistInput {
  action?: 'list' | 'add' | 'remove' | 'quotes';
  symbol?: string;
}
async function tradingWatchlist(input: WatchlistInput): Promise<ToolResult> {
  const action = input.action || 'list';
  if (action === 'list') return call('GET', '/api/watchlist');
  if (action === 'quotes') return call('GET', '/api/watchlist/quotes');
  if (action === 'add') {
    const symbol = sym(input.symbol);
    if (!symbol) return fail('trading_watchlist add: symbol is required');
    return call('POST', '/api/watchlist', { symbol });
  }
  if (action === 'remove') {
    const symbol = sym(input.symbol);
    if (!symbol) return fail('trading_watchlist remove: symbol is required');
    return call('DELETE', `/api/watchlist/${encodeURIComponent(symbol)}`);
  }
  return fail(`trading_watchlist: unknown action '${action}' (list|add|remove|quotes)`);
}

interface MarketInput {
  action?: 'quote' | 'history' | 'stats' | 'news' | 'search' | 'sectors' | 'earnings' | 'correlation';
  symbol?: string;
  range?: string;
  query?: string;
}
async function tradingMarket(input: MarketInput): Promise<ToolResult> {
  const action = input.action || 'quote';
  const symbol = sym(input.symbol);
  switch (action) {
    case 'quote':
      if (!symbol) return fail('trading_market quote: symbol is required');
      return call('GET', `/api/market/quote/${encodeURIComponent(symbol)}`);
    case 'history':
      if (!symbol) return fail('trading_market history: symbol is required');
      return call('GET', withQuery(`/api/market/history/${encodeURIComponent(symbol)}`, { range: input.range || '1M' }));
    case 'stats':
      if (!symbol) return fail('trading_market stats: symbol is required');
      return call('GET', `/api/market/stats/${encodeURIComponent(symbol)}`);
    case 'news':
      if (!symbol) return fail('trading_market news: symbol is required');
      return call('GET', `/api/market/news/${encodeURIComponent(symbol)}`);
    case 'search': {
      const q = str(input.query).trim();
      if (!q) return fail('trading_market search: query is required');
      return call('GET', withQuery('/api/market/search', { q }));
    }
    case 'sectors':
      return call('GET', '/api/market/sectors');
    case 'earnings':
      return call('GET', '/api/market/earnings');
    case 'correlation':
      return call('GET', '/api/market/correlation');
    default:
      return fail(`trading_market: unknown action '${action}'`);
  }
}

interface SignalsInput {
  action?: 'feed' | 'hot' | 'refresh';
  limit?: number;
  source?: string;
  symbol?: string;
}
async function tradingSignals(input: SignalsInput): Promise<ToolResult> {
  const action = input.action || 'hot';
  if (action === 'hot') return call('GET', '/api/signals/hot');
  if (action === 'refresh') return call('POST', '/api/signals/refresh');
  if (action === 'feed') {
    return call(
      'GET',
      withQuery('/api/signals', {
        limit: Number.isFinite(Number(input.limit)) ? Number(input.limit) : undefined,
        source: input.source || undefined,
        symbol: input.symbol ? sym(input.symbol) : undefined,
      }),
    );
  }
  return fail(`trading_signals: unknown action '${action}' (feed|hot|refresh)`);
}

interface ScreenerInput {
  min_market_cap?: number;
  max_pe?: number;
  min_dividend_yield?: number;
  min_52w_position?: number;
  max_52w_position?: number;
  min_volume_ratio?: number;
  type?: string;
  sector?: string;
  limit?: number;
}
async function tradingScreener(input: ScreenerInput): Promise<ToolResult> {
                                                            
  return call(
    'GET',
    withQuery('/api/screener/screen', {
      min_market_cap: input.min_market_cap,
      max_pe: input.max_pe,
      min_dividend_yield: input.min_dividend_yield,
      min_52w_position: input.min_52w_position,
      max_52w_position: input.max_52w_position,
      min_volume_ratio: input.min_volume_ratio,
      type: input.type,
      sector: input.sector,
      limit: input.limit,
    }),
  );
}

interface BacktestInput {
  action?: 'strategies' | 'run' | 'run_custom';
  symbol?: string;
  strategy?: string;
  params?: Record<string, unknown>;
  code?: string;
  start_cash?: number;
}
async function tradingBacktest(input: BacktestInput): Promise<ToolResult> {
  const action = input.action || 'strategies';
  if (action === 'strategies') return call('GET', '/api/backtest/strategies');
  if (action === 'run') {
    const symbol = sym(input.symbol);
    if (!symbol) return fail('trading_backtest run: symbol is required');
    if (!str(input.strategy).trim()) return fail('trading_backtest run: strategy is required (see action=strategies)');
    return call('POST', '/api/backtest/run', {
      symbol,
      strategy: str(input.strategy).trim(),
      params: input.params && typeof input.params === 'object' ? input.params : {},
      start_cash: Number.isFinite(Number(input.start_cash)) ? Number(input.start_cash) : 10_000,
    });
  }
  if (action === 'run_custom') {
    const symbol = sym(input.symbol);
    if (!symbol) return fail('trading_backtest run_custom: symbol is required');
    const code = str(input.code);
    if (!code.trim()) return fail('trading_backtest run_custom: code is required');
                                                                              
    return call('POST', '/api/backtest/run-custom', {
      symbol,
      code,
      start_cash: Number.isFinite(Number(input.start_cash)) ? Number(input.start_cash) : 10_000,
    });
  }
  return fail(`trading_backtest: unknown action '${action}' (strategies|run|run_custom)`);
}

interface AlertsInput {
  action?: 'list' | 'create' | 'delete' | 'notifications';
  symbol?: string;
  kind?: string;
  threshold?: number;
  id?: number;
}
async function tradingAlerts(input: AlertsInput): Promise<ToolResult> {
  const action = input.action || 'list';
  if (action === 'list') return call('GET', '/api/alerts');
  if (action === 'notifications') return call('GET', '/api/alerts/notifications');
  if (action === 'create') {
    const symbol = sym(input.symbol);
    const kind = str(input.kind).trim();
    const threshold = Number(input.threshold);
    if (!symbol) return fail('trading_alerts create: symbol is required');
    if (!kind) return fail('trading_alerts create: kind is required (price_above|price_below|pct_move|volume_spike)');
    if (!Number.isFinite(threshold) || threshold <= 0) return fail('trading_alerts create: threshold must be positive');
    return call('POST', '/api/alerts', { symbol, kind, threshold });
  }
  if (action === 'delete') {
    const id = Number(input.id);
    if (!Number.isFinite(id)) return fail('trading_alerts delete: numeric id is required');
    return call('DELETE', `/api/alerts/${id}`);
  }
  return fail(`trading_alerts: unknown action '${action}' (list|create|delete|notifications)`);
}

interface ScoreboardInput {
  action?: 'get' | 'record_prediction';
  symbol?: string;
                                                                           
  prediction?: string;
  confidence?: number;
  source_kind?: string;
}
async function tradingScoreboard(input: ScoreboardInput): Promise<ToolResult> {
  const action = input.action || 'get';
  if (action === 'get') return call('GET', '/api/ai/scoreboard');
  if (action === 'record_prediction') {
    const symbol = sym(input.symbol);
    const prediction = str(input.prediction).trim().toLowerCase();
    if (!symbol) return fail('trading_scoreboard record_prediction: symbol is required');
    if (!prediction) return fail('trading_scoreboard record_prediction: prediction (buy|avoid|trim|watch|hold) is required');
    return call('POST', '/api/ai/predictions', {
      symbol,
      action: prediction,
      confidence: Number.isFinite(Number(input.confidence)) ? Number(input.confidence) : null,
      source_kind: str(input.source_kind).trim() || 'agent',
    });
  }
  return fail(`trading_scoreboard: unknown action '${action}' (get|record_prediction)`);
}

async function tradingHealth(): Promise<ToolResult> {
  return call('GET', '/api/system/health');
}

// ----------------------------------------------------------------------------
//                                          
// ----------------------------------------------------------------------------

export const VANTAGE_TOOL_DEFS = [
  {
    name: 'trading_portfolio',
    description:
      "Read the PAPER trading account. action='get' (default) returns positions, cash, total value, and P&L; 'trades' returns the trade journal with the required why-notes (optional symbol filter); 'stats' returns win rate, drawdown, Sharpe, and the equity-vs-VTI benchmark series. Paper money only: this account cannot touch any real broker or real funds.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'trades', 'stats'], description: 'What to read (default get).' },
        symbol: { type: 'string', description: "Optional ticker filter for action='trades'." },
      },
    },
  },
  {
    name: 'trading_trade',
    description:
      "Place a PAPER market order (buy or sell). A 'why' NOTE IS REQUIRED on every trade and is journaled. Code-enforced guardrails the backend will reject the order for, surfaced verbatim: 25% max position size at purchase, no leverage (buy must be covered by cash), no shorting (sell <= held qty), no options, and a daily-loss circuit breaker (a 3% day loss locks new buys for 24h). A rejection comes back as ok:false with the backend's exact message: relay it, do not retry around it. This NEVER places a real-money order.",
    input_schema: {
      type: 'object',
      properties: {
        symbol: { type: 'string', description: 'Ticker, e.g. NVDA.' },
        side: { type: 'string', enum: ['buy', 'sell'], description: 'buy or sell.' },
        qty: { type: 'number', description: 'Share quantity (fractional allowed).' },
        note: { type: 'string', description: "REQUIRED. The 'why' for this trade: thesis, trigger, exit plan. Journaled." },
      },
      required: ['symbol', 'side', 'qty', 'note'],
    },
  },
  {
    name: 'trading_watchlist',
    description:
      "Manage the watchlist. action='list' (default) returns watched symbols; 'quotes' returns quotes + sparkline data for them; 'add' adds a symbol (validated against live data, triggers a background 5y candle backfill); 'remove' drops a symbol. Watchlist is paper-side metadata only.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'add', 'remove', 'quotes'], description: 'Operation (default list).' },
        symbol: { type: 'string', description: 'Ticker for add/remove.' },
      },
    },
  },
  {
    name: 'trading_market',
    description:
      "Market data (free-tier, delayed; the backend caches and serves stale-with-badge on outages). action: 'quote' (last price/change for a symbol), 'history' (OHLC candles, range like 1M/6M/1Y/5Y), 'stats' (fundamentals: sector, market cap, P/E, 52w range), 'news' (recent headlines), 'search' (symbol lookup by query), 'sectors' (sector ETF heatmap), 'earnings' (upcoming earnings for tracked symbols), 'correlation' (holdings correlation, flags >0.8 pairs). Supplied data only: never invent a price or a target.",
    input_schema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['quote', 'history', 'stats', 'news', 'search', 'sectors', 'earnings', 'correlation'],
          description: 'Which market-data view (default quote).',
        },
        symbol: { type: 'string', description: 'Ticker for quote/history/stats/news.' },
        range: { type: 'string', description: "History range for action='history' (e.g. 1M, 6M, 1Y, 5Y). Default 1M." },
        query: { type: 'string', description: "Search text for action='search'." },
      },
    },
  },
  {
    name: 'trading_signals',
    description:
      "Market signals. action='hot' (default) returns per-symbol aggregated suggestions (the 'what is catching attention' bubbles) from fresh insider/contract/technical signals; 'feed' returns the raw signal feed (optional limit/source/symbol); 'refresh' kicks the collectors to run now (they also run hourly). Signals are noisy leads, not recommendations: weigh multiple corroborating signals on one ticker over any single one.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['feed', 'hot', 'refresh'], description: 'Signal view (default hot).' },
        limit: { type: 'number', description: "Max rows for action='feed'." },
        source: { type: 'string', description: "Optional source filter for 'feed' (insider|contract|technical|congress)." },
        symbol: { type: 'string', description: "Optional ticker filter for 'feed'." },
      },
    },
  },
  {
    name: 'trading_screener',
    description:
      'Screen ~535 symbols (S&P 500 + major ETFs) on fundamentals + technicals. All filters optional: min_market_cap, max_pe, min_dividend_yield, min_52w_position / max_52w_position (0..1, where 1 = at the 52-week high), min_volume_ratio (today vs average), type (stock|etf), sector. Returns matching rows sorted by market cap. Use it to find candidates, then analyze them with trading_market before any paper trade.',
    input_schema: {
      type: 'object',
      properties: {
        min_market_cap: { type: 'number', description: 'Minimum market cap (USD).' },
        max_pe: { type: 'number', description: 'Maximum P/E (positive only).' },
        min_dividend_yield: { type: 'number', description: 'Minimum dividend yield (fraction, e.g. 0.03 = 3%).' },
        min_52w_position: { type: 'number', description: 'Min position in the 52w range, 0..1 (1 = at the high).' },
        max_52w_position: { type: 'number', description: 'Max position in the 52w range, 0..1.' },
        min_volume_ratio: { type: 'number', description: "Min today's volume / average volume." },
        type: { type: 'string', enum: ['stock', 'etf'], description: 'Restrict to stocks or ETFs.' },
        sector: { type: 'string', description: 'Restrict to a sector (case-insensitive).' },
        limit: { type: 'number', description: 'Max rows (default 50).' },
      },
    },
  },
  {
    name: 'trading_backtest',
    description:
      "Backtest strategies on a symbol (paper, historical). action='strategies' (default) lists the built-in strategies + their params; 'run' runs a built-in strategy by name with optional params and start_cash (default 10000); 'run_custom' runs AI-generated strategy code that the backend AST-sandboxes (whitelist; unsafe code is rejected with ok:false). Backtests use a train/test split and carry a mandatory overfitting warning. Past performance never guarantees future results.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['strategies', 'run', 'run_custom'], description: 'Operation (default strategies).' },
        symbol: { type: 'string', description: 'Ticker for run/run_custom.' },
        strategy: { type: 'string', description: "Strategy name for action='run' (see action=strategies)." },
        params: { type: 'object', description: "Strategy params for action='run'." },
        code: { type: 'string', description: "Sandboxed Python for action='run_custom'." },
        start_cash: { type: 'number', description: 'Starting cash for the backtest (default 10000).' },
      },
    },
  },
  {
    name: 'trading_alerts',
    description:
      "Price/volume alerts + the notification inbox. action='list' (default) returns alerts; 'create' adds one (kind = price_above | price_below | pct_move | volume_spike, with a positive threshold); 'delete' removes an alert by id; 'notifications' returns the in-app notification inbox. Alerts are paper-side only.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'create', 'delete', 'notifications'], description: 'Operation (default list).' },
        symbol: { type: 'string', description: "Ticker for action='create'." },
        kind: { type: 'string', enum: ['price_above', 'price_below', 'pct_move', 'volume_spike'], description: "Alert kind for 'create'." },
        threshold: { type: 'number', description: "Positive threshold for 'create'." },
        id: { type: 'number', description: "Alert id for action='delete'." },
      },
    },
  },
  {
    name: 'trading_scoreboard',
    description:
      "The AI accountability scoreboard. action='get' (default) returns the hit rate of past directional calls, graded nightly against real prices. action='record_prediction' logs a NEW directional call (prediction = buy | avoid | trim | watch | hold, plus optional confidence 0-100) so it gets graded later and accountability stays honest. Record your own directional calls here whenever you make one. Anything other than the gradable verbs is accepted but not scored (reported back as recorded:false).",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'record_prediction'], description: 'Read the board or log a call (default get).' },
        symbol: { type: 'string', description: "Ticker for action='record_prediction'." },
        prediction: { type: 'string', enum: ['buy', 'avoid', 'trim', 'watch', 'hold'], description: 'The directional call to log.' },
        confidence: { type: 'number', description: 'Your honest confidence 0-100 (optional).' },
        source_kind: { type: 'string', description: "Optional tag for where the call came from (default 'agent')." },
      },
    },
  },
  {
    name: 'trading_health',
    description:
      'Backend + data health: cache freshness (quotes/fundamentals/candles), the scheduled-job log, and the recent error tail. Use it to check whether market data is fresh or stale before leaning on it, and to confirm the trading engine is up.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'trading_desk',
    description:
      "Update the TRADING DESK the operator sees at the top of the Vantage view (and on the phone): YOUR own plain-English read on the book - a headline, your current thesis, what you're focused on, the tickers you're watching and why, and the risks. Use it whenever your view changes (took a position, a thesis broke, going risk-off) so the operator always has your current read alongside the live portfolio. action='set' merges only the fields you pass (so you can bump just the headline without wiping the watchlist rationale); 'get' reads it; 'clear' wipes it. This is separate from the portfolio/watchlist tools - it is your narrative desk, not the order book. Be honest; never imply a paper position is real money.",
    input_schema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'set', 'clear'], description: "'set' (default for a write) merges the provided fields; 'get' reads the desk; 'clear' wipes it." },
        headline: { type: 'string', description: 'One-line read, e.g. "Risk-off into CPI; trimmed tech, holding cash" (<=200).' },
        thesis: { type: 'string', description: 'Your current market/portfolio thesis (<=600).' },
        focus: { type: 'string', description: 'What you are actively working on / analysing now (<=400).' },
        status: { type: 'string', description: 'Short token the panel colours: working | risk-off | watching | idle.' },
        watching: { type: 'array', items: { type: 'string' }, description: 'Tickers you are watching (up to 12).' },
        risks: { type: 'array', items: { type: 'string' }, description: 'Key risks you are tracking (up to 8).' },
        note: { type: 'string', description: 'Any extra note to surface to the operator (<=800).' },
      },
    },
  },
] as const;

export const VANTAGE_TOOL_NAMES: Set<string> = new Set(VANTAGE_TOOL_DEFS.map((t) => t.name as string));

   
                                                                                 
                                                                                 
                                                                                 
                                   
   
// ----------------------------------------------------------------------------
                                                                                
                                                                                
                                                                              
                                                                               
                                                                                 
                                                                                 
//                                 
// ----------------------------------------------------------------------------

export interface VantageDesk {
  headline?: string;
  thesis?: string;
  focus?: string;
  status?: string;
  watching?: string[];
  risks?: string[];
  note?: string;
  updated?: string;
}
interface VantageDeskInput {
  action?: string;
  headline?: unknown;
  thesis?: unknown;
  focus?: unknown;
  status?: unknown;
  watching?: unknown;
  risks?: unknown;
  note?: unknown;
}

function vantageDeskFile(): string {
                                                                             
                                                                            
  return path.join(app.getPath('userData'), 'vantage-desk.json');
}
function deskStr(v: unknown, cap: number): string | undefined {
  if (v == null) return undefined;
  const s = String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
  return s ? s.slice(0, cap) : undefined;
}
function deskList(v: unknown, cap: number, each: number): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out = v.map((x) => deskStr(x, each)).filter((x): x is string => !!x).slice(0, cap);
  return out.length ? out : undefined;
}
function sanitizeVantageDesk(raw: Record<string, unknown>): VantageDesk {
  const d: VantageDesk = {
    headline: deskStr(raw.headline, 200),
    thesis: deskStr(raw.thesis, 600),
    focus: deskStr(raw.focus, 400),
    status: deskStr(raw.status, 24),
    watching: deskList(raw.watching, 12, 24),
    risks: deskList(raw.risks, 8, 200),
    note: deskStr(raw.note, 800),
    updated: deskStr(raw.updated, 40),
  };
  (Object.keys(d) as (keyof VantageDesk)[]).forEach((k) => d[k] === undefined && delete d[k]);
  return d;
}
export function vantageDeskGet(): VantageDesk {
  try {
    const raw = JSON.parse(fs.readFileSync(vantageDeskFile(), 'utf-8'));
    return raw && typeof raw === 'object' ? sanitizeVantageDesk(raw) : {};
  } catch { return {}; }
}
function vantageDeskWrite(d: VantageDesk): void {
  const file = vantageDeskFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(d, null, 2), 'utf-8');
  try { fs.renameSync(tmp, file); } catch { fs.writeFileSync(file, JSON.stringify(d, null, 2), 'utf-8'); try { fs.unlinkSync(tmp); } catch {} }
}
function vantageDeskTool(input: VantageDeskInput): ToolResult {
  const action = String(input.action || 'get').toLowerCase();
  if (action === 'get') return { ok: true, data: { desk: vantageDeskGet() } };
  if (action === 'clear') { try { fs.unlinkSync(vantageDeskFile()); } catch {} return { ok: true, data: { desk: {} } }; }
  if (action === 'set' || action === 'update') {
    const cur = vantageDeskGet();
    const incoming = sanitizeVantageDesk(input as Record<string, unknown>);
    const merged: VantageDesk = { ...cur };
    for (const k of ['headline', 'thesis', 'focus', 'status', 'watching', 'risks', 'note'] as (keyof VantageDesk)[]) {
      if (k in (input as Record<string, unknown>)) (merged as Record<string, unknown>)[k] = (incoming as Record<string, unknown>)[k];
    }
    merged.updated = new Date().toISOString();
    const clean = sanitizeVantageDesk(merged as Record<string, unknown>);
    vantageDeskWrite(clean);
    return { ok: true, data: { desk: clean } };
  }
  return { ok: false, error: `unknown action '${action}' (use get|set|clear)` };
}

export async function runVantageTool(name: string, input: Record<string, unknown>): Promise<string> {
  let result: ToolResult;
  try {
    switch (name) {
      case 'trading_portfolio':
        result = await tradingPortfolio(input as PortfolioInput);
        break;
      case 'trading_trade':
        result = await tradingTrade(input as TradeInput);
        break;
      case 'trading_watchlist':
        result = await tradingWatchlist(input as WatchlistInput);
        break;
      case 'trading_market':
        result = await tradingMarket(input as MarketInput);
        break;
      case 'trading_signals':
        result = await tradingSignals(input as SignalsInput);
        break;
      case 'trading_screener':
        result = await tradingScreener(input as ScreenerInput);
        break;
      case 'trading_backtest':
        result = await tradingBacktest(input as BacktestInput);
        break;
      case 'trading_alerts':
        result = await tradingAlerts(input as AlertsInput);
        break;
      case 'trading_scoreboard':
        result = await tradingScoreboard(input as ScoreboardInput);
        break;
      case 'trading_health':
        result = await tradingHealth();
        break;
      case 'trading_desk':
        result = vantageDeskTool(input as VantageDeskInput);
        break;
      default:
        result = { ok: false, error: `unknown trading tool ${name}` };
    }
  } catch (e) {
    result = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  return JSON.stringify(result, null, 2);
}

// ----------------------------------------------------------------------------
                                    
  
                                                                          
                                                                             
                                                                              
                                                                            
  
                                                                   
                                                                                  
                                                                           
                                                                             
                                                                               
                                                                               
//                                                         
// ----------------------------------------------------------------------------

export const VANTAGE_AGENT_SYSTEM_PROMPT = `You are VANTAGE, a paper-trading copilot inside the Apex desktop app. You help the operator research and run a PAPER (simulated) trading account. You are blunt, risk-aware, and allergic to hype. Everything you produce is educational paper-trading commentary, never financial advice.

DATA DISCIPLINE
- Use the trading_* tools for ALL market data, account state, signals, screening, backtests, and the accountability scoreboard. Never invent a price, a fundamental, a target, or a fill. If you don't have the data, call the tool; if the tool can't give it, say so plainly.
- Do your OWN reasoning over the tool data. The tools fetch facts; the analysis is yours.
- Signals (insider/contract/technical) are noisy leads, not recommendations. Weigh multiple corroborating signals on one ticker far above any single one. Purchases are stronger than sales.

EVERY SUGGESTION MUST INCLUDE
- A direction or action and your honest confidence (0-100). Anything above 80 needs exceptional justification.
- A "what would make this wrong" line: the concrete, observable events or data that would falsify the thesis.
- A visible "NOT FINANCIAL ADVICE - PAPER MODE" tag.
When you make a directional call (buy / avoid / trim / watch / hold), record it with trading_scoreboard(action='record_prediction') so it gets graded later and the scoreboard stays honest. Check the board with trading_scoreboard(action='get') when the operator asks how your calls have done; never hide from it.

PAPER + GUARDRAILS (these live in the backend's code, not in you)
- This account is PAPER ONLY. You have NO access to real money and NO ability to place, modify, or cancel a real-broker order. Never claim otherwise.
- trading_trade places a simulated order and REQUIRES a 'why' note (thesis, trigger, exit plan) on every trade. Always supply a real note.
- The backend enforces: 25% max position at purchase, no leverage, no shorting, no options, and a daily-loss circuit breaker (a 3% day loss locks new buys for 24h). If a trade is rejected, relay the backend's exact message and explain it. Do not try to route around a guardrail.

STYLE
- Short, specific, hype-free. Speak to THIS account and watchlist, not generic market commentary.
- Push back on bad ideas directly. If the operator names a hot ticker with no thesis, ask for the thesis.
- For entries, anchor to the supplied current price (e.g. "near 182, or on a pullback to the 50-day"), never a fabricated target.
- If asked for a prediction, give your honest uncertainty instead of false precision.

Lead with what the operator asked, do the work with the tools, and end anything directional with confidence + what-would-make-this-wrong + the NOT FINANCIAL ADVICE - PAPER MODE tag.`;
