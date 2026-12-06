import fs from 'node:fs/promises';
import path from 'node:path';
import type { UpdateStagingProgress, UpdateTransferResult } from './updateStagingWorker';

interface WorkerHandle {
  postMessage(message: unknown): void;
  on(event: 'message', callback: (message: any) => void): void;
  once(event: 'exit', callback: (code: number) => void): void;
  kill(): boolean;
}

type ForkWorker = (modulePath: string) => WorkerHandle;

interface ClientOptions {
  exitTimeoutMs?: number;
  progressIntervalMs?: number;
  acknowledgementTimeoutMs?: number;
  requestTimeoutMs?: number;
}

interface StageRequest {
  source: string;
  destination: string;
  cleanupRoot: string;
  signal?: AbortSignal;
  onProgress?: (progress: UpdateStagingProgress) => void;
}

interface HashDirectoryRequest {
  source: string;
  cleanupRoot?: string;
  signal?: AbortSignal;
  onProgress?: (progress: UpdateStagingProgress) => void;
}

interface PendingRequest {
  id: string;
  cleanupRoot?: string;
  resolve: (result: UpdateTransferResult) => void;
  reject: (error: Error) => void;
  onProgress?: (progress: UpdateStagingProgress) => void;
  signal?: AbortSignal;
  onAbort?: () => void;
  lastProgress?: UpdateStagingProgress;
  acknowledgementTimer?: ReturnType<typeof setTimeout>;
  responseTimer?: ReturnType<typeof setTimeout>;
  timedOut?: boolean;
}

let forkWorker: ForkWorker | null = null;
let workerModulePath = '';
let worker: WorkerHandle | null = null;
let exitPromise: Promise<void> | null = null;
let resolveExit: (() => void) | null = null;
let nextId = 0;
let disposed = false;
let options = {
  exitTimeoutMs: 5_000,
  progressIntervalMs: 100,
  acknowledgementTimeoutMs: 5_000,
  requestTimeoutMs: 60_000,
};
const workerExitErrors = new WeakMap<WorkerHandle, Error>();
let workerRetirementTimer: ReturnType<typeof setTimeout> | null = null;
let retiringWorker: WorkerHandle | null = null;
const pending = new Map<string, PendingRequest>();

function positiveMs(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) && Number(value) > 0 ? Math.trunc(Number(value)) : fallback;
}

function errorWithCode(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

function comparablePath(value: string): string {
  return process.platform === 'win32' ? value.toLowerCase() : value;
}

function isSameOrDescendant(candidate: string, root: string): boolean {
  const candidateKey = comparablePath(candidate);
  const rootKey = comparablePath(root);
  return candidateKey === rootKey || candidateKey.startsWith(`${rootKey}${path.sep}`);
}

function validatedRequest(request: StageRequest): StageRequest {
  if (!request.source || !request.destination || !request.cleanupRoot) throw new Error('update staging paths are required');
  const source = path.resolve(String(request.source || ''));
  const destination = path.resolve(String(request.destination || ''));
  const cleanupRoot = path.resolve(String(request.cleanupRoot || ''));
  const parsedRoot = path.parse(cleanupRoot).root;
  if (comparablePath(cleanupRoot) === comparablePath(parsedRoot)) throw new Error('update staging cleanup root is unsafe');
  if (!isSameOrDescendant(destination, cleanupRoot)) {
    throw new Error('update staging destination must stay within cleanup root');
  }
  if (isSameOrDescendant(source, cleanupRoot)) throw new Error('update staging source must stay outside cleanup root');
  return { ...request, source, destination, cleanupRoot };
}

async function cleanupRequest(request: PendingRequest): Promise<void> {
  if (!request.cleanupRoot) return;
  try { await fs.rm(request.cleanupRoot, { recursive: true, force: true }); } catch {}
}

function detachAbort(request: PendingRequest): void {
  if (request.onAbort) request.signal?.removeEventListener('abort', request.onAbort);
}

function clearRequestTimers(request: PendingRequest): void {
  if (request.acknowledgementTimer) clearTimeout(request.acknowledgementTimer);
  if (request.responseTimer) clearTimeout(request.responseTimer);
  request.acknowledgementTimer = undefined;
  request.responseTimer = undefined;
}

function retireSilentWorker(request: PendingRequest, phase: 'acknowledgement' | 'response'): void {
  if (!pending.has(request.id) || request.timedOut) return;
  request.timedOut = true;
  clearRequestTimers(request);
  const timeoutMs = phase === 'acknowledgement' ? options.acknowledgementTimeoutMs : options.requestTimeoutMs;
  const error = errorWithCode(
    phase === 'acknowledgement'
      ? `update staging worker did not acknowledge the request within ${timeoutMs} ms`
      : `update staging worker response stalled for ${timeoutMs} ms`,
    'UPDATE_STAGING_RESPONSE_TIMEOUT',
  );
  const active = worker;
  if (!active) {
    void rejectRequest(request, error);
    return;
  }
  retiringWorker = active;
  workerExitErrors.set(active, error);
  try { active.postMessage({ t: 'cancel', id: request.id, reason: `${phase}-timeout` }); } catch {}
  try { active.kill(); } catch {}
  if (workerRetirementTimer) clearTimeout(workerRetirementTimer);
  workerRetirementTimer = setTimeout(() => {
    workerRetirementTimer = null;
    if (worker !== active) return;
                                                                               
                                                                              
                                                                                 
                                                                   
    worker = null;
    retiringWorker = null;
    workerExitErrors.delete(active);
    const finishExit = resolveExit;
    resolveExit = null;
    exitPromise = null;
    finishExit?.();
    rejectAll(error).catch(() => {});
  }, options.exitTimeoutMs);
}

function armAcknowledgementTimer(request: PendingRequest): void {
  clearRequestTimers(request);
  request.acknowledgementTimer = setTimeout(
    () => retireSilentWorker(request, 'acknowledgement'),
    options.acknowledgementTimeoutMs,
  );
}

function markWorkerResponsive(request: PendingRequest): void {
  if (request.acknowledgementTimer) clearTimeout(request.acknowledgementTimer);
  if (request.responseTimer) clearTimeout(request.responseTimer);
  request.acknowledgementTimer = undefined;
  request.responseTimer = setTimeout(
    () => retireSilentWorker(request, 'response'),
    options.requestTimeoutMs,
  );
}

function validateProgress(request: PendingRequest, raw: unknown): UpdateStagingProgress | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const phase = String(value.phase || '') as UpdateStagingProgress['phase'];
  if (!['scan', 'copy', 'hash', 'complete'].includes(phase)) return null;
  const fields = ['bytesDone', 'bytesTotal', 'filesDone', 'filesTotal'] as const;
  if (fields.some((field) => typeof value[field] !== 'number' || !Number.isSafeInteger(value[field]) || value[field] < 0)) return null;
  const progress = value as unknown as UpdateStagingProgress;
  if (progress.bytesDone > progress.bytesTotal || progress.filesDone > progress.filesTotal) return null;
  const prior = request.lastProgress;
  if (prior && (
    progress.bytesDone < prior.bytesDone
    || progress.filesDone < prior.filesDone
    || progress.bytesTotal !== prior.bytesTotal
    || progress.filesTotal !== prior.filesTotal
  )) return null;
  request.lastProgress = Object.freeze({ ...progress });
  return request.lastProgress;
}

function validateResult(request: PendingRequest, raw: unknown): UpdateTransferResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  if (!/^[0-9a-f]{64}$/i.test(String(value.sha256 || ''))) return null;
  if (typeof value.bytesTotal !== 'number' || !Number.isSafeInteger(value.bytesTotal) || value.bytesTotal < 0) return null;
  if (typeof value.filesTotal !== 'number' || !Number.isSafeInteger(value.filesTotal) || value.filesTotal < 0) return null;
  const result = Object.freeze({
    sha256: String(value.sha256).toLowerCase(),
    bytesTotal: Number(value.bytesTotal),
    filesTotal: Number(value.filesTotal),
  });
  const finalProgress = request.lastProgress;
  if (!finalProgress || finalProgress.phase !== 'complete') return null;
  if (
    finalProgress.bytesDone !== result.bytesTotal
    || finalProgress.bytesTotal !== result.bytesTotal
    || finalProgress.filesDone !== result.filesTotal
    || finalProgress.filesTotal !== result.filesTotal
  ) return null;
  return result;
}

async function rejectRequest(request: PendingRequest, error: Error): Promise<void> {
  if (!pending.delete(request.id)) return;
  clearRequestTimers(request);
  detachAbort(request);
  await cleanupRequest(request);
  request.reject(error);
}

async function rejectAll(error: Error): Promise<void> {
  await Promise.all([...pending.values()].map((request) => rejectRequest(request, error)));
}

function handleMessage(raw: any): void {
  const message = raw && typeof raw === 'object' && 'data' in raw ? raw.data : raw;
  const request = pending.get(String(message?.id || ''));
  if (!request) return;
  if (message?.t === 'ack') {
    markWorkerResponsive(request);
    return;
  }
  if (message?.t === 'progress') {
    const progress = validateProgress(request, message.progress);
    if (!progress) {
      void rejectRequest(request, errorWithCode('update staging worker sent invalid progress', 'UPDATE_STAGING_PROTOCOL_ERROR'));
      return;
    }
    markWorkerResponsive(request);
    try { request.onProgress?.(progress); } catch {}
    return;
  }
  if (message?.t === 'result') {
    const result = validateResult(request, message.result);
    if (!result) {
      void rejectRequest(request, errorWithCode('update staging worker sent an invalid result', 'UPDATE_STAGING_PROTOCOL_ERROR'));
      return;
    }
    pending.delete(request.id);
    clearRequestTimers(request);
    detachAbort(request);
    request.resolve(result);
    return;
  }
  if (message?.t === 'error' || message?.t === 'cancelled') {
    const code = message.t === 'cancelled' ? 'UPDATE_STAGING_CANCELLED' : 'UPDATE_STAGING_WORKER_ERROR';
    void rejectRequest(request, errorWithCode(String(message?.error?.message || code), code));
  }
}

function ensureWorker(): WorkerHandle {
  if (disposed) throw errorWithCode('update staging worker is disposed', 'UPDATE_STAGING_DISPOSED');
  if (worker) {
    if (retiringWorker === worker) {
      throw errorWithCode('update staging worker replacement is waiting for old worker exit', 'UPDATE_STAGING_EXIT_PENDING');
    }
    return worker;
  }
  if (!forkWorker || !workerModulePath) throw errorWithCode('update staging worker is not configured', 'UPDATE_STAGING_UNAVAILABLE');
  if (exitPromise) throw errorWithCode('update staging worker replacement is waiting for old worker exit', 'UPDATE_STAGING_EXIT_PENDING');
  const created = forkWorker(workerModulePath);
  worker = created;
  exitPromise = new Promise((resolve) => { resolveExit = resolve; });
  created.on('message', handleMessage);
  created.once('exit', (code) => {
    if (worker !== created) {
      workerExitErrors.delete(created);
      return;
    }
    worker = null;
    if (retiringWorker === created) retiringWorker = null;
    if (workerRetirementTimer) clearTimeout(workerRetirementTimer);
    workerRetirementTimer = null;
    const exitError = workerExitErrors.get(created)
      || errorWithCode(`update staging worker exited (${code})`, 'UPDATE_STAGING_WORKER_EXIT');
    workerExitErrors.delete(created);
    const finishExit = resolveExit;
    resolveExit = null;
    exitPromise = null;
    finishExit?.();
    void rejectAll(exitError);
  });
  return created;
}

export function configureUpdateStagingWorker(fork: ForkWorker, modulePath: string, nextOptions: ClientOptions = {}): void {
  if (worker || pending.size > 0 || exitPromise) throw new Error('cannot reconfigure a running update staging worker');
  forkWorker = fork;
  workerModulePath = path.resolve(modulePath);
  disposed = false;
  retiringWorker = null;
  options = {
    exitTimeoutMs: positiveMs(nextOptions.exitTimeoutMs, 5_000),
    progressIntervalMs: Math.max(50, Math.min(1000, positiveMs(nextOptions.progressIntervalMs, 100))),
    acknowledgementTimeoutMs: positiveMs(nextOptions.acknowledgementTimeoutMs, 5_000),
    requestTimeoutMs: positiveMs(nextOptions.requestTimeoutMs, 60_000),
  };
}

function stageOffMain(kind: 'directory' | 'file', rawRequest: StageRequest): Promise<UpdateTransferResult> {
  const request = validatedRequest(rawRequest);
  if (request.signal?.aborted) return Promise.reject(errorWithCode('update staging cancelled before start', 'UPDATE_STAGING_CANCELLED'));
  let handle: WorkerHandle;
  try { handle = ensureWorker(); }
  catch (error) { return Promise.reject(error); }
  const id = `update-stage-${process.pid}-${Date.now()}-${++nextId}`;
  return new Promise((resolve, reject) => {
    let dispatched = false;
    const tracked: PendingRequest = {
      id,
      cleanupRoot: request.cleanupRoot,
      resolve,
      reject,
      onProgress: request.onProgress,
      signal: request.signal,
    };
    tracked.onAbort = () => {
      if (!dispatched) {
        void rejectRequest(tracked, errorWithCode('update staging cancelled before dispatch', 'UPDATE_STAGING_CANCELLED'));
        return;
      }
      try { handle.postMessage({ t: 'cancel', id, reason: 'caller-abort' }); }
      catch { void rejectRequest(tracked, errorWithCode('update staging cancellation failed', 'UPDATE_STAGING_CANCEL_FAILED')); }
    };
    request.signal?.addEventListener('abort', tracked.onAbort, { once: true });
    pending.set(id, tracked);
    if (request.signal?.aborted) {
      tracked.onAbort();
      return;
    }
    try {
      dispatched = true;
      armAcknowledgementTimer(tracked);
      handle.postMessage({
        t: 'start',
        id,
        kind,
        source: request.source,
        destination: request.destination,
        progressIntervalMs: options.progressIntervalMs,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void rejectRequest(tracked, errorWithCode(`update staging worker dispatch failed: ${message}`, 'UPDATE_STAGING_DISPATCH_FAILED'));
    }
  });
}

function validatedHashRequest(request: HashDirectoryRequest): HashDirectoryRequest {
  if (!request.source) throw new Error('update staging hash source is required');
  const source = path.resolve(request.source);
  if (!request.cleanupRoot) return { ...request, source };
  const cleanupRoot = path.resolve(request.cleanupRoot);
  if (comparablePath(cleanupRoot) === comparablePath(path.parse(cleanupRoot).root)) {
    throw new Error('update staging hash cleanup root is unsafe');
  }
  if (!isSameOrDescendant(source, cleanupRoot)) {
    throw new Error('update staging hash source must stay within cleanup root');
  }
  return { ...request, source, cleanupRoot };
}

export function hashDirectoryOffMain(rawRequest: HashDirectoryRequest): Promise<UpdateTransferResult> {
  const request = validatedHashRequest(rawRequest);
  if (request.signal?.aborted) return Promise.reject(errorWithCode('update staging cancelled before hash', 'UPDATE_STAGING_CANCELLED'));
  let handle: WorkerHandle;
  try { handle = ensureWorker(); }
  catch (error) { return Promise.reject(error); }
  const id = `update-hash-${process.pid}-${Date.now()}-${++nextId}`;
  return new Promise((resolve, reject) => {
    let dispatched = false;
    const tracked: PendingRequest = {
      id,
      cleanupRoot: request.cleanupRoot,
      resolve,
      reject,
      onProgress: request.onProgress,
      signal: request.signal,
    };
    tracked.onAbort = () => {
      if (!dispatched) {
        void rejectRequest(tracked, errorWithCode('update staging hash cancelled before dispatch', 'UPDATE_STAGING_CANCELLED'));
        return;
      }
      try { handle.postMessage({ t: 'cancel', id, reason: 'caller-abort' }); }
      catch { void rejectRequest(tracked, errorWithCode('update staging hash cancellation failed', 'UPDATE_STAGING_CANCEL_FAILED')); }
    };
    request.signal?.addEventListener('abort', tracked.onAbort, { once: true });
    pending.set(id, tracked);
    if (request.signal?.aborted) {
      tracked.onAbort();
      return;
    }
    try {
      dispatched = true;
      armAcknowledgementTimer(tracked);
      handle.postMessage({
        t: 'start',
        id,
        kind: 'hash-directory',
        source: request.source,
        progressIntervalMs: options.progressIntervalMs,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      void rejectRequest(tracked, errorWithCode(`update staging hash dispatch failed: ${message}`, 'UPDATE_STAGING_DISPATCH_FAILED'));
    }
  });
}

export function stageDirectoryOffMain(request: StageRequest): Promise<UpdateTransferResult> {
  return stageOffMain('directory', request);
}

export function stageFileOffMain(request: StageRequest): Promise<UpdateTransferResult> {
  return stageOffMain('file', request);
}

export function getUpdateStagingWorkerState(): { running: boolean; pending: number; replacementBlocked: boolean } {
  return Object.freeze({ running: worker !== null, pending: pending.size, replacementBlocked: retiringWorker !== null || (exitPromise !== null && worker === null) });
}

export async function disposeUpdateStagingWorker(reason = 'dispose'): Promise<void> {
  disposed = true;
  const active = worker;
  if (!active) {
    await rejectAll(errorWithCode(`update staging disposed: ${reason}`, 'UPDATE_STAGING_DISPOSED'));
    return;
  }
  for (const request of pending.values()) {
    try { active.postMessage({ t: 'cancel', id: request.id, reason }); } catch {}
  }
  try { active.kill(); } catch {}
  const waiting = exitPromise;
  let exitError: Error | null = null;
  if (waiting) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      try {
        await Promise.race([
          waiting,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(errorWithCode('update staging worker did not exit after dispose', 'UPDATE_STAGING_EXIT_TIMEOUT')), options.exitTimeoutMs);
          }),
        ]);
      } catch (error) {
        exitError = error instanceof Error ? error : new Error(String(error));
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  await rejectAll(errorWithCode(`update staging disposed: ${reason}`, 'UPDATE_STAGING_DISPOSED'));
  if (exitError) throw exitError;
}
