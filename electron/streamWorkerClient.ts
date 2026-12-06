                                                                                       
                                                                                        
                                                                                        

export const WORKER_UNAVAILABLE = 'APEX_STREAM_WORKER_UNAVAILABLE';
export const WORKER_CANCEL_TIMEOUT = 'APEX_STREAM_WORKER_CANCEL_TIMEOUT';

type ForkFn = (modulePath: string) => WorkerHandle;
interface WorkerHandle {
  postMessage(msg: any): void;
  on(ev: 'message', cb: (msg: any) => void): void;
  once(ev: 'exit', cb: (code: number) => void): void;
  kill(): boolean;
}
interface StreamWorkerOptions { headTimeoutMs?: number; cancelAckTimeoutMs?: number; killExitTimeoutMs?: number; }

const defaults = { head: 30_000, cancel: 2_000, exit: 2_000 };
let timeouts = { ...defaults };
let forkFn: ForkFn | null = null;
let workerModulePath = '';
let worker: WorkerHandle | null = null;
let nextId = 0;
const sinks = new Map<string, (msg: any) => void>();

function positiveMs(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) && Number(value) > 0 ? Number(value) : fallback;
}

export function configureStreamWorker(fork: ForkFn, modulePath: string, options: StreamWorkerOptions = {}): void {
  forkFn = fork;
  workerModulePath = modulePath;
  timeouts = {
    head: positiveMs(options.headTimeoutMs, defaults.head),
    cancel: positiveMs(options.cancelAckTimeoutMs, defaults.cancel),
    exit: positiveMs(options.killExitTimeoutMs, defaults.exit),
  };
}

function ensureWorker(): WorkerHandle | null {
  if (worker) return worker;
  if (!forkFn || !workerModulePath) return null;
  try {
    const w = forkFn(workerModulePath);
    if (!w) return null;
    w.on('message', (msg: any) => { const sink = msg && sinks.get(msg.id); if (sink) sink(msg); });
    w.once('exit', () => {
      if (worker === w) worker = null;
      for (const [, sink] of [...sinks]) {
        try { sink({ t: 'worker_exit', message: 'stream worker exited', name: 'WorkerExit' }); } catch {}
      }
    });
    worker = w;
    return w;
  } catch {
    worker = null;
    return null;
  }
}

export function disposeStreamWorker(): void {
  const w = worker;
  worker = null;
  if (!w) return;
  try { w.kill(); } catch {}
  for (const [, sink] of [...sinks]) {
    try { sink({ t: 'worker_exit', message: 'stream worker disposed', name: 'WorkerExit' }); } catch {}
  }
}

function abortError(message = 'The operation was aborted'): Error {
  return Object.assign(new Error(message), { name: 'AbortError' });
}

class WorkerResponse {
  ok = false;
  status = 0;
  headers: Headers = new Headers();
  private _text = '';
  private queue: Uint8Array[] = [];
  private done = false;
  private ended = false;
  private err: Error | null = null;
  private pendingRead: ((r: { done: boolean; value?: Uint8Array }) => void) | null = null;
  private pendingReject: ((e: Error) => void) | null = null;
  private endWaiters: (() => void)[] = [];

  constructor(private cancelRequest: () => Promise<void>, private cleanup: () => void) {}

  private settleEnd(): void {
    this.ended = true;
    const waiters = this.endWaiters;
    this.endWaiters = [];
    for (const waiter of waiters) { try { waiter(); } catch {} }
  }

  feed(msg: any): void {
    if (this.ended) return;
    if (msg.t === 'errtext') { this._text = String(msg.text || ''); return; }
    if (msg.t === 'bytes') {
      const chunk = msg.chunk instanceof Uint8Array ? msg.chunk : new Uint8Array(msg.chunk);
      if (this.pendingRead) {
        const resolve = this.pendingRead;
        this.pendingRead = null;
        this.pendingReject = null;
        resolve({ done: false, value: chunk });
      } else this.queue.push(chunk);
      return;
    }
    if (msg.t === 'end') {
      this.done = true;
      if (this.pendingRead) {
        const resolve = this.pendingRead;
        this.pendingRead = null;
        this.pendingReject = null;
        resolve({ done: true });
      }
      this.settleEnd();
      this.cleanup();
      return;
    }
    if (msg.t === 'error' || msg.t === 'worker_exit') {
      this.err = Object.assign(new Error(msg.message || 'stream worker error'), { name: msg.name || 'Error' });
      if (this.pendingReject) {
        const reject = this.pendingReject;
        this.pendingRead = null;
        this.pendingReject = null;
        reject(this.err);
      }
      this.settleEnd();
      this.cleanup();
    }
  }

  finishCancelled(error: Error | null): void {
    if (this.ended) return;
    this.queue = [];
    if (error) {
      this.err = error;
      if (this.pendingReject) {
        const reject = this.pendingReject;
        this.pendingRead = null;
        this.pendingReject = null;
        reject(error);
      }
    } else {
      this.done = true;
      if (this.pendingRead) {
        const resolve = this.pendingRead;
        this.pendingRead = null;
        this.pendingReject = null;
        resolve({ done: true });
      }
    }
    this.settleEnd();
    this.cleanup();
  }

  async text(): Promise<string> {
    if (!this.ended) await new Promise<void>((resolve) => this.endWaiters.push(resolve));
    return this._text;
  }

  get body(): { getReader: () => { read: () => Promise<{ done: boolean; value?: Uint8Array }>; cancel: () => Promise<void> } } {
    return { getReader: () => ({
      read: () => new Promise<{ done: boolean; value?: Uint8Array }>((resolve, reject) => {
        if (this.err) { reject(this.err); return; }
        if (this.queue.length) { resolve({ done: false, value: this.queue.shift() }); return; }
        if (this.done) { resolve({ done: true }); return; }
        this.pendingRead = resolve;
        this.pendingReject = reject;
      }),
      cancel: async () => { if (!this.ended) await this.cancelRequest(); },
    }) };
  }
}

type CancelKind = 'head-timeout' | 'signal' | 'reader';

                                                                                          
                                                                                             
export function workerFetch(url: string, headers: Record<string, string>, body: string, signal?: AbortSignal): Promise<WorkerResponse> {
  const found = ensureWorker();
  if (!found) return Promise.reject(new Error(WORKER_UNAVAILABLE));
  if (signal?.aborted) return Promise.reject(abortError());
  const w = found;
  const id = 'sw' + (++nextId);

  return new Promise<WorkerResponse>((resolve, reject) => {
    let headed = false;
    let closed = false;
    let cancelKind: CancelKind | null = null;
    let cancelPromise: Promise<void> | null = null;
    let cancelResolve: (() => void) | null = null;
    let cancelReject: ((error: Error) => void) | null = null;
    let headTimer: ReturnType<typeof setTimeout> | null = null;
    let barrierTimer: ReturnType<typeof setTimeout> | null = null;

    function cleanup(): void {
      if (closed) return;
      closed = true;
      if (headTimer) clearTimeout(headTimer);
      if (barrierTimer) clearTimeout(barrierTimer);
      signal?.removeEventListener('abort', onAbort);
      sinks.delete(id);
    }

    const resp = new WorkerResponse(() => beginCancel('reader'), cleanup);

    function finishCancel(): void {
      if (!cancelKind || closed) return;
      const kind = cancelKind;
      cancelKind = null;
      if (kind === 'head-timeout') { cleanup(); reject(new Error(WORKER_UNAVAILABLE)); }
      else if (kind === 'signal') {
        const error = abortError();
        if (headed) resp.finishCancelled(error);
        else { cleanup(); reject(error); }
      } else resp.finishCancelled(null);
      cancelResolve?.();
      cancelResolve = null;
      cancelReject = null;
    }

    function failBarrier(): void {
      if (!cancelKind || closed) return;
      const kind = cancelKind;
      cancelKind = null;
      const error = abortError(WORKER_CANCEL_TIMEOUT);
      if (kind === 'reader') { resp.finishCancelled(error); cancelReject?.(error); }
      else if (headed) resp.finishCancelled(error);
      else { cleanup(); reject(kind === 'signal' ? abortError() : error); }
      cancelResolve = null;
      cancelReject = null;
    }

    function beginCancel(kind: CancelKind): Promise<void> {
      if (closed) return Promise.resolve();
      if (cancelPromise) return cancelPromise;
      cancelKind = kind;
      cancelPromise = new Promise<void>((resolvePending, rejectPending) => {
        cancelResolve = resolvePending;
        cancelReject = rejectPending;
      });
      try { w.postMessage({ t: 'cancel', id }); } catch {}
      barrierTimer = setTimeout(() => {
        try { w.kill(); } catch {}
        if (!closed && cancelKind) barrierTimer = setTimeout(failBarrier, timeouts.exit);
      }, timeouts.cancel);
      return cancelPromise;
    }

    function onAbort(): void { void beginCancel('signal').catch(() => {}); }

    sinks.set(id, (msg: any) => {
      if (closed) return;
      if (msg.t === 'cancelled') { finishCancel(); return; }
      if (msg.t === 'worker_exit') {
        if (cancelKind) finishCancel();
        else if (!headed) { cleanup(); reject(new Error(WORKER_UNAVAILABLE)); }
        else resp.feed(msg);
        return;
      }
      if (msg.t === 'head') {
        if (cancelKind) return;
        headed = true;
        if (headTimer) clearTimeout(headTimer);
        resp.ok = !!msg.ok;
        resp.status = Number(msg.status) || 0;
        try { resp.headers = new Headers(msg.headers || {}); } catch { resp.headers = new Headers(); }
        resolve(resp);
        return;
      }
      if (cancelKind && (msg.t === 'end' || msg.t === 'error')) { finishCancel(); return; }
      if (!headed) {
        if (msg.t === 'end' || msg.t === 'error') { cleanup(); reject(new Error(WORKER_UNAVAILABLE)); }
        return;
      }
      resp.feed(msg);
    });

    signal?.addEventListener('abort', onAbort, { once: true });
    headTimer = setTimeout(() => {
      if (!headed && !closed) void beginCancel('head-timeout').catch(() => {});
    }, timeouts.head);
    try { w.postMessage({ t: 'fetch', id, url, headers, body }); }
    catch { cleanup(); reject(new Error(WORKER_UNAVAILABLE)); }
  });
}
