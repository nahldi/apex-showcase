import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const SESSION_PERSISTENCE_MAX_QUEUE = 32;

export type SessionPersistenceErrorCode =
  | 'CLIENT_CLOSED'
  | 'DRAIN_TIMEOUT'
  | 'INVALID_INPUT'
  | 'QUEUE_FULL'
  | 'SUSPICIOUS_STORE_SHRINK'
  | 'TERMINATE_TIMEOUT'
  | 'WORKER_CRASHED'
  | 'WORKER_OPERATION_FAILED'
  | 'WORKER_PROTOCOL_ERROR';

export class SessionPersistenceError extends Error {
  readonly code: SessionPersistenceErrorCode;
  readonly cause?: unknown;

  constructor(code: SessionPersistenceErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = 'SessionPersistenceError';
    this.code = code;
    this.cause = cause;
  }
}

type Operation =
  | 'has'
  | 'byteSize'
  | 'messageCount'
  | 'read'
  | 'readTail'
  | 'readRange'
  | 'write'
  | 'writeWindowed'
  | 'remove'
  | 'listIds'
  | 'prune'
  | 'testDelay'
  | 'testCrash';

type WorkerRequest = { requestId: number; operation: Operation; payload?: unknown };
type WorkerReply = {
  requestId: number;
  ok: boolean;
  result?: unknown;
  error?: { code?: string; message?: string };
};
type Waiter = { resolve: (value: unknown) => void; reject: (reason: unknown) => void };
type QueueItem = WorkerRequest & { waiters: Waiter[]; sessionId?: string };

export type SessionMessageStoreClientOptions = {
  workerPath?: string;
  maxQueue?: number;
  allowTestOperations?: boolean;
};

function cloneInput<T>(value: T): T {
  try {
    return structuredClone(value);
  } catch (error) {
    throw new SessionPersistenceError('INVALID_INPUT', 'session persistence input is not structured-cloneable', error);
  }
}

function boundedPositiveInteger(value: number | undefined, fallback: number, maximum: number): number {
  if (!Number.isFinite(value) || (value as number) <= 0) return fallback;
  return Math.min(maximum, Math.floor(value as number));
}

   
                                                                                
                                                                                 
                                                                               
                                                                                  
   
export class SessionMessageStoreClient {
  readonly sessionsDir: string;

  private readonly userDataDir: string;
  private readonly configuredWorkerPath?: string;
  private readonly maxQueue: number;
  private readonly allowTestOperations: boolean;
  private worker: Worker | null = null;
  private queue: QueueItem[] = [];
  private inFlight: QueueItem | null = null;
  private nextRequestId = 1;
  private closing = false;
  private idleListeners = new Set<() => void>();

  constructor(storeRoot: string, options: SessionMessageStoreClientOptions = {}) {
      this.userDataDir = path.resolve(storeRoot);
      this.sessionsDir = path.join(this.userDataDir, 'sessions');
      this.configuredWorkerPath = options.workerPath;
      this.maxQueue = boundedPositiveInteger(options.maxQueue, SESSION_PERSISTENCE_MAX_QUEUE, SESSION_PERSISTENCE_MAX_QUEUE);
      this.allowTestOperations = options.allowTestOperations === true;
    }

  private workerPath(): string {
    if (this.configuredWorkerPath) return path.resolve(this.configuredWorkerPath);
    const here = fileURLToPath(import.meta.url);
    return path.join(path.dirname(here), 'sessionPersistenceWorker.mjs');
  }

  private outstandingCount(): number {
    return this.queue.length + (this.inFlight ? 1 : 0);
  }

  private notifyIdle(): void {
    if (this.outstandingCount() !== 0) return;
    for (const listener of this.idleListeners) listener();
    this.idleListeners.clear();
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    if (this.closing) throw new SessionPersistenceError('CLIENT_CLOSED', 'session persistence client is closing');
    const worker = new Worker(this.workerPath(), {
      workerData: {
        userDataDir: this.userDataDir,
        allowTestOperations: this.allowTestOperations,
      },
    });
    this.worker = worker;
    worker.on('message', (message: unknown) => this.onWorkerMessage(worker, message));
    worker.on('error', (error) => this.onWorkerFailure(worker, error));
    worker.on('exit', (code) => {
      if (this.worker !== worker) return;
      if (this.closing && code === 0) {
        this.worker = null;
        return;
      }
      this.onWorkerFailure(worker, new Error(`session persistence worker exited with code ${code}`));
    });
    return worker;
  }

  private onWorkerMessage(worker: Worker, message: unknown): void {
    if (worker !== this.worker || !message || typeof message !== 'object') return;
    const reply = message as WorkerReply;
    if (!Number.isInteger(reply.requestId)) return;
    const current = this.inFlight;
    if (!current || current.requestId !== reply.requestId) {
      this.onWorkerFailure(worker, new SessionPersistenceError(
        'WORKER_PROTOCOL_ERROR',
        `unexpected session persistence reply ${String(reply.requestId)}`,
      ));
      return;
    }
    this.inFlight = null;
    if (reply.ok) {
      for (const waiter of current.waiters) waiter.resolve(reply.result);
    } else {
      const failure = new SessionPersistenceError(
        'WORKER_OPERATION_FAILED',
        reply.error?.message || `session persistence ${current.operation} failed`,
      );
      for (const waiter of current.waiters) waiter.reject(failure);
    }
    this.pump();
    this.notifyIdle();
  }

  private onWorkerFailure(worker: Worker, cause: unknown): void {
    if (worker !== this.worker) return;
    this.worker = null;
    const current = this.inFlight;
    this.inFlight = null;
    if (current) {
      const failure = new SessionPersistenceError(
        'WORKER_CRASHED',
        `session persistence worker crashed during ${current.operation}`,
        cause,
      );
      for (const waiter of current.waiters) waiter.reject(failure);
    }
    if (!this.closing && this.queue.length) queueMicrotask(() => this.pump());
    this.notifyIdle();
  }

  private pump(): void {
    if (this.closing || this.inFlight || !this.queue.length) return;
    const item = this.queue.shift()!;
    this.inFlight = item;
    try {
      this.ensureWorker().postMessage({
        requestId: item.requestId,
        operation: item.operation,
        payload: item.payload,
      } satisfies WorkerRequest);
    } catch (error) {
      const worker = this.worker;
      if (worker) this.onWorkerFailure(worker, error);
      else {
        this.inFlight = null;
        const failure = error instanceof SessionPersistenceError
          ? error
          : new SessionPersistenceError('WORKER_CRASHED', 'failed to start session persistence worker', error);
        for (const waiter of item.waiters) waiter.reject(failure);
        if (!this.closing && this.queue.length) queueMicrotask(() => this.pump());
      }
    }
  }

  private enqueue<T>(operation: Operation, payload?: unknown, sessionId?: string): Promise<T> {
    if (this.closing) return Promise.reject(new SessionPersistenceError('CLIENT_CLOSED', 'session persistence client is closing'));
    let immutablePayload: unknown;
    try { immutablePayload = cloneInput(payload); }
    catch (error) { return Promise.reject(error); }

    return new Promise<T>((resolve, reject) => {
      const waiter: Waiter = { resolve: resolve as (value: unknown) => void, reject };
      const tail = this.queue[this.queue.length - 1];
      if (operation === 'write' && tail?.operation === 'write' && tail.sessionId === sessionId) {
        tail.payload = immutablePayload;
        tail.waiters.push(waiter);
        return;
      }
      if (this.outstandingCount() >= this.maxQueue) {
        reject(new SessionPersistenceError('QUEUE_FULL', `session persistence queue is full (${this.maxQueue})`));
        return;
      }
      this.queue.push({
        requestId: this.nextRequestId++,
        operation,
        payload: immutablePayload,
        waiters: [waiter],
        sessionId,
      });
      this.pump();
    });
  }

  private isSafeId(id: unknown): id is string {
    return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[A-Za-z0-9_.-]+$/.test(id);
  }

  has(id: string): Promise<boolean> {
    return this.isSafeId(id) ? this.enqueue<boolean>('has', { id }, id) : Promise.resolve(false);
  }

  byteSize(id: string): Promise<number> {
    return this.isSafeId(id) ? this.enqueue<number>('byteSize', { id }, id) : Promise.resolve(0);
  }

  messageCount(id: string): Promise<number> {
    return this.isSafeId(id) ? this.enqueue<number>('messageCount', { id }, id) : Promise.resolve(0);
  }

  read(id: string): Promise<any[]> {
    return this.isSafeId(id) ? this.enqueue<any[]>('read', { id }, id) : Promise.resolve([]);
  }

  readTail(id: string, n: number): Promise<{ messages: any[]; total: number; startIndex: number }> {
    return this.isSafeId(id)
      ? this.enqueue('readTail', { id, n }, id)
      : Promise.resolve({ messages: [], total: 0, startIndex: 0 });
  }

  readRange(id: string, start: number, count: number): Promise<any[]> {
    return this.isSafeId(id) ? this.enqueue<any[]>('readRange', { id, start, count }, id) : Promise.resolve([]);
  }

  write(id: string, messages: any[]): Promise<boolean> {
    return this.isSafeId(id) ? this.enqueue<boolean>('write', { id, messages }, id) : Promise.resolve(false);
  }

  writeWindowed(id: string, windowStart: number, tailMessages: any[]): Promise<boolean> {
    return this.isSafeId(id)
      ? this.enqueue<boolean>('writeWindowed', { id, windowStart, tailMessages }, id)
      : Promise.resolve(false);
  }

  remove(id: string): Promise<void> {
    return this.isSafeId(id) ? this.enqueue<void>('remove', { id }, id) : Promise.resolve();
  }

  listIds(): Promise<string[]> {
    return this.enqueue<string[]>('listIds');
  }

  prune(liveIds: ReadonlySet<string>): Promise<number> {
    return this.enqueue<number>('prune', { liveIds: [...liveIds] });
  }

  testDelay(milliseconds: number): Promise<void> {
    return this.enqueue<void>('testDelay', { milliseconds });
  }

  testCrash(): Promise<never> {
    return this.enqueue<never>('testCrash');
  }

  drain(timeoutMs = 5_000): Promise<void> {
    if (this.outstandingCount() === 0) return Promise.resolve();
    const boundedTimeout = boundedPositiveInteger(timeoutMs, 5_000, 60_000);
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const onIdle = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.idleListeners.delete(onIdle);
        resolve();
      };
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.idleListeners.delete(onIdle);
        reject(new SessionPersistenceError('DRAIN_TIMEOUT', `session persistence drain exceeded ${boundedTimeout}ms`));
      }, boundedTimeout);
      timer.unref?.();
      this.idleListeners.add(onIdle);
      this.notifyIdle();
    });
  }

  async close(drainTimeoutMs = 5_000, terminateTimeoutMs = 1_000): Promise<void> {
    let drainFailure: unknown;
    try { await this.drain(drainTimeoutMs); } catch (error) { drainFailure = error; }
    this.closing = true;
    const closed = new SessionPersistenceError('CLIENT_CLOSED', 'session persistence client closed');
    if (this.inFlight) for (const waiter of this.inFlight.waiters) waiter.reject(closed);
    for (const item of this.queue) for (const waiter of item.waiters) waiter.reject(closed);
    this.inFlight = null;
    this.queue = [];
    this.notifyIdle();

    const worker = this.worker;
    this.worker = null;
    if (worker) {
      const boundedTimeout = boundedPositiveInteger(terminateTimeoutMs, 1_000, 10_000);
      let timer: NodeJS.Timeout | undefined;
      try {
        await Promise.race([
          worker.terminate(),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => reject(new SessionPersistenceError(
              'TERMINATE_TIMEOUT',
              `session persistence worker termination exceeded ${boundedTimeout}ms`,
            )), boundedTimeout);
            timer.unref?.();
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    if (drainFailure) throw drainFailure;
  }
}
