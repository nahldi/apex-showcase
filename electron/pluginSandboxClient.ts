type ForkFn = (modulePath: string) => PluginWorkerHandle;

interface PluginWorkerHandle {
  postMessage(message: unknown): void;
  on(event: 'message', callback: (message: any) => void): void;
  once(event: 'exit', callback: (code: number) => void): void;
  kill(): boolean;
}

export interface PluginSandboxRequest {
  name: string;
  entry: string;
  source: string;
  input: unknown;
  manifest: Record<string, unknown>;
  maxLogs: number;
  maxResultBytes: number;
}

let forkWorker: ForkFn | null = null;
let workerModulePath = '';
let nextId = 0;

export function configurePluginSandboxWorker(fork: ForkFn, modulePath: string): void {
  forkWorker = fork;
  workerModulePath = modulePath;
}

                                                                                 
                                                                                     
export function runPluginSandboxed(
  request: PluginSandboxRequest,
  timeoutMs: number,
): Promise<Record<string, unknown>> {
  if (!forkWorker || !workerModulePath) {
    return Promise.resolve({ ok: false, error: 'plugin worker unavailable', logs: [] });
  }
  const started = Date.now();
  const id = `plugin-${process.pid}-${++nextId}`;
  let worker: PluginWorkerHandle;
  try {
    worker = forkWorker(workerModulePath);
  } catch (error) {
    return Promise.resolve({
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      logs: [],
      durationMs: Date.now() - started,
    });
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: Record<string, unknown>, kill = true) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (kill) {
        try { worker.kill(); } catch {}
      }
      resolve({ ...result, durationMs: Date.now() - started });
    };
    const timer = setTimeout(() => {
      finish({ ok: false, error: 'sandbox timed out', logs: [] });
    }, Math.max(1, timeoutMs));

    worker.on('message', (message: any) => {
      if (!message || message.id !== id || message.t !== 'plugin_result') return;
      const { t: _type, id: _id, ...result } = message;
      finish(result);
    });
    worker.once('exit', (code) => {
      finish({ ok: false, error: `plugin worker exited before result (code ${code})`, logs: [] }, false);
    });
    try {
      worker.postMessage({ t: 'plugin_run', id, ...request, timeoutMs });
    } catch (error) {
      finish({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        logs: [],
      });
    }
  });
}
