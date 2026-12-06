import vm from 'node:vm';

                                                                                         
                                                                                          
                                                                                         
                                                                                          
                                                                                          
                                                                                        
                                                                                            
                                                                                     
  
                         
                                                                                  
                                       
                                                                                   
                                                                                                   
                                                                                      
                                    
                                                                                                 
                                                                                         

interface ParentPort { on(ev: 'message', cb: (e: { data: any }) => void): void; postMessage(msg: any): void; }
const parentPort: ParentPort | undefined = (process as unknown as { parentPort?: ParentPort }).parentPort;

const controllers = new Map<string, AbortController>();
                                                                         
                                                                              
                                                                                
                                                                               
                                                                             
const cancelledBeforeStart = new Set<string>();
                                                                                       
                                                                                         
                                                                           
const cancelRequested = new Set<string>();
                                                                                        
                                                                                          
const recentlySettled = new Set<string>();
const settledOrder: string[] = [];

function rememberSettled(id: string): void {
  recentlySettled.add(id);
  settledOrder.push(id);
  if (settledOrder.length > 256) recentlySettled.delete(settledOrder.shift()!);
}

function post(msg: any): void { try { parentPort?.postMessage(msg); } catch {} }

async function runPlugin(msg: any): Promise<void> {
  const id = String(msg.id || '');
  const logs: Array<{ level: 'log' | 'warn' | 'error'; text: string }> = [];
  const maxLogs = Math.max(0, Math.min(100, Number(msg.maxLogs) || 50));
  const maxResultBytes = Math.max(1024, Math.min(1024 * 1024, Number(msg.maxResultBytes) || 64 * 1024));
  const pushLog = (level: 'log' | 'warn' | 'error', args: unknown[]) => {
    if (logs.length >= maxLogs) return;
    const text = args.map((value) => {
      if (typeof value === 'string') return value;
      try { return JSON.stringify(value); } catch { return String(value); }
    }).join(' ').slice(0, 4000);
    logs.push({ level, text });
  };
  try {
    const source = String(msg.source || '');
    if (Buffer.byteLength(source, 'utf8') > 128 * 1024) throw new Error('sandbox entry exceeds byte limit');
    const input = JSON.parse(JSON.stringify(msg.input ?? {}));
    const manifest = JSON.parse(JSON.stringify(msg.manifest ?? {}));
    const api = Object.freeze({
      log: (...args: unknown[]) => pushLog('log', args),
      now: () => new Date().toISOString(),
    });
    const context = vm.createContext({
      input,
      manifest,
      api,
      console: Object.freeze({
        log: (...args: unknown[]) => pushLog('log', args),
        warn: (...args: unknown[]) => pushLog('warn', args),
        error: (...args: unknown[]) => pushLog('error', args),
      }),
      require: undefined,
      process: undefined,
      Buffer: undefined,
      module: undefined,
      exports: undefined,
      __dirname: undefined,
      __filename: undefined,
      fetch: undefined,
      WebSocket: undefined,
      setTimeout: undefined,
      setInterval: undefined,
      setImmediate: undefined,
      clearTimeout: undefined,
      clearInterval: undefined,
      clearImmediate: undefined,
    }, {
      name: `plugin:${String(msg.name || 'unknown')}`,
      origin: `apex-plugin://${String(msg.name || 'unknown')}`,
      codeGeneration: { strings: true, wasm: false },
    });
    const wrapped = `"use strict";\n(async () => {\n${source}\n;if (typeof run === 'function') return await run(input, api);\nif (Object.prototype.hasOwnProperty.call(globalThis, 'result')) return globalThis.result;\nreturn null;\n})()`;
    const script = new vm.Script(wrapped, {
      filename: `plugin://${String(msg.name || 'unknown')}/${String(msg.entry || 'index.js')}`,
    });
    const result = await Promise.resolve(script.runInContext(context, {
      timeout: Math.max(1, Number(msg.timeoutMs) || 1500),
      displayErrors: true,
    }));
    let json = JSON.stringify(result, (_key, value) => typeof value === 'bigint' ? value.toString() : value);
    if (!json) json = 'null';
    const safeResult = Buffer.byteLength(json, 'utf8') > maxResultBytes
      ? { truncated: true, preview: json.slice(0, 8192) }
      : JSON.parse(json);
    post({ t: 'plugin_result', id, ok: true, result: safeResult, logs });
  } catch (error) {
    post({
      t: 'plugin_result',
      id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      logs,
    });
  }
}

async function doFetch(id: string, url: string, headers: Record<string, string>, body: string): Promise<void> {
                                                                              
                                                                                    
                                                                                              
  if (cancelledBeforeStart.delete(id)) {
    cancelRequested.delete(id);
    post({ t: 'cancelled', id, started: false });
    return;
  }
  const ac = new AbortController();
  controllers.set(id, ac);
  let started = false;
  try {
    started = true;
    const r = await fetch(url, { method: 'POST', headers, body, signal: ac.signal });
    const hdr: Record<string, string> = {};
    try { r.headers.forEach((v, k) => { hdr[k] = v; }); } catch {}
    post({ t: 'head', id, ok: r.ok, status: r.status, headers: hdr });
    if (!r.ok || !r.body) {
      let text = '';
      try { text = await r.text(); } catch {}
      if (cancelRequested.has(id) || ac.signal.aborted) return;
      post({ t: 'errtext', id, text });
      post({ t: 'end', id });
      return;
    }
    const reader = r.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value && value.byteLength) {
                                                                                   
                                                                               
        post({ t: 'bytes', id, chunk: new Uint8Array(value) });
      }
    }
    post({ t: 'end', id });
  } catch (e) {
                                                                                       
                                                                                         
                                                                            
    if (!cancelRequested.has(id) && !ac.signal.aborted) {
      const err = e as Error;
      post({ t: 'error', id, message: err?.message || String(e), name: err?.name || 'Error' });
    }
  } finally {
    controllers.delete(id);
    const wasCancelled = cancelRequested.delete(id) || ac.signal.aborted;
    if (wasCancelled) {
                                                                                      
                                                                                         
                                                                                     
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      post({ t: 'cancelled', id, started });
    } else rememberSettled(id);
  }
}

parentPort?.on('message', (e) => {
  const msg = e?.data;
  if (!msg || typeof msg !== 'object') return;
  if (msg.t === 'plugin_run' && typeof msg.id === 'string') {
    void runPlugin(msg);
  } else if (msg.t === 'fetch' && typeof msg.id === 'string') {
    void doFetch(msg.id, String(msg.url), (msg.headers || {}) as Record<string, string>, String(msg.body ?? ''));
  } else if (msg.t === 'cancel' && typeof msg.id === 'string') {
    cancelRequested.add(msg.id);
    const ctrl = controllers.get(msg.id);
    if (ctrl) {
      try { ctrl.abort(); } catch {}
    } else if (recentlySettled.delete(msg.id)) {
      cancelRequested.delete(msg.id);
      post({ t: 'cancelled', id: msg.id, started: true });
    } else {
                                                                                    
                                                                              
      cancelledBeforeStart.add(msg.id);
    }
  }
});
