import path from 'node:path';
import type { CodexHomeMaintenanceReceipt, MaintainStoppedCodexHomeInput } from './codexHomeRetention.js';

interface WorkerHandle {
  postMessage(message: unknown): void;
  on(event: 'message', callback: (message: any) => void): void;
  once(event: 'exit', callback: (code: number) => void): void;
  kill(): boolean;
}

export type ForkCodexHomeMaintenanceWorker = (modulePath: string) => WorkerHandle;

export class CodexHomeMaintenanceWorkerUnreapedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CodexHomeMaintenanceWorkerUnreapedError';
  }
}

export function runCodexHomeMaintenanceOffMain(input: {
  fork: ForkCodexHomeMaintenanceWorker;
  modulePath: string;
  maintenance: MaintainStoppedCodexHomeInput;
  timeoutMs?: number;
}): Promise<CodexHomeMaintenanceReceipt> {
  const modulePath = path.resolve(String(input.modulePath || ''));
  if (!path.isAbsolute(modulePath)) return Promise.reject(new Error('Codex maintenance worker path is invalid'));
  const timeoutMs = Math.max(25, Math.min(30_000, Math.trunc(Number(input.timeoutMs) || 5_000)));
  const reapMs = Math.min(1_000, Math.max(10, Math.floor(timeoutMs / 5)));
  const workMs = Math.max(10, timeoutMs - reapMs);
  const worker = input.fork(modulePath);
  const id = `codex-maintenance-${process.pid}-${Date.now()}`;
  return new Promise((resolve, reject) => {
    let settled = false;
    let stopping = false;
    let outcomeError: Error | undefined;
    let outcomeReceipt: CodexHomeMaintenanceReceipt | undefined;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(workTimer);
      clearTimeout(hardTimer);
      if (outcomeError) reject(outcomeError);
      else if (outcomeReceipt) resolve(outcomeReceipt);
      else reject(new Error('Codex home maintenance worker exited without a receipt'));
    };
    const stopAndReap = () => {
      if (stopping) return;
      stopping = true;
      try {
        if (!worker.kill()) {
          outcomeError ||= new CodexHomeMaintenanceWorkerUnreapedError('Codex home maintenance worker could not be stopped');
          finish();
        }
      } catch (error) {
        outcomeError ||= new CodexHomeMaintenanceWorkerUnreapedError(
          `Codex home maintenance worker could not be stopped: ${error instanceof Error ? error.message : String(error)}`,
        );
        finish();
      }
    };
    const workTimer = setTimeout(() => {
      outcomeError = new Error('Codex home maintenance timed out');
      stopAndReap();
    }, workMs);
    const hardTimer = setTimeout(() => {
      outcomeError = new CodexHomeMaintenanceWorkerUnreapedError('Codex home maintenance worker did not exit after termination');
      outcomeReceipt = undefined;
      finish();
    }, timeoutMs);
    worker.on('message', (raw: any) => {
      const message = raw && typeof raw === 'object' && 'data' in raw ? raw.data : raw;
      if (String(message?.id || '') !== id) return;
      if (message?.t === 'result' && message.receipt && typeof message.receipt.ok === 'boolean') {
        outcomeReceipt = message.receipt as CodexHomeMaintenanceReceipt;
        stopAndReap();
      } else if (message?.t === 'error') {
        outcomeError = new Error(String(message.error || 'Codex home maintenance worker failed'));
        stopAndReap();
      }
    });
    worker.once('exit', (code) => {
      if (!outcomeReceipt && !outcomeError) outcomeError = new Error(`Codex home maintenance worker exited (${code})`);
      finish();
    });
    try {
      worker.postMessage({ t: 'maintain', id, input: input.maintenance });
    } catch (error) {
      outcomeError = error instanceof Error ? error : new Error(String(error));
      stopAndReap();
    }
  });
}
