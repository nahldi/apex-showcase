                                                                                      
                                                                                         
                                                                                          
                                                                                  
                                                                                        
                                                                                        
                                                                                      
                                                   
import { build } from 'esbuild';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-s7-'));
let failed = 0;
const ok = (c, m) => { if (!c) { console.error('  FAIL: ' + m); failed++; } else console.log('  ok: ' + m); };

async function transpile(src, out) { await build({ entryPoints: [path.join(root, src)], outfile: path.join(tmp, out), format: 'esm', platform: 'node', bundle: false }); return import(pathToFileURL(path.join(tmp, out)).href); }

                                                                                      
                                                                                     
const BODY = 'event: message_start\ndata: {"x":1}\n\n' + 'a'.repeat(5000) + '\nevent: done\ndata: {}\n\n';
let slowRequests = 0;
let slowActive = 0;
let slowMaxActive = 0;
const server = http.createServer((req, res) => {
  if (req.url === '/err') { res.writeHead(500, { 'content-type': 'text/plain' }); res.end('overloaded_error boom'); return; }
  if (req.url === '/slow-head') {
    slowRequests++;
    slowActive++;
    slowMaxActive = Math.max(slowMaxActive, slowActive);
    let settled = false;
    const settle = () => { if (!settled) { settled = true; slowActive--; } };
    res.once('close', settle);
    res.once('finish', settle);
    if (slowRequests === 1) {
      setTimeout(() => {
        if (res.destroyed || res.writableEnded) return;
        res.writeHead(200, { 'content-type': 'text/plain' });
        res.end('late worker response');
      }, 500);
    } else {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('inline fallback response');
    }
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream', 'anthropic-ratelimit-x': '42' });
                                                           
  const parts = [BODY.slice(0, 40), BODY.slice(40, 2000), BODY.slice(2000)];
  let i = 0;
  const tick = () => { if (i < parts.length) { res.write(parts[i++]); setTimeout(tick, 5); } else res.end(); };
  tick();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

try {
                                                                           
  const clientMod = await transpile('electron/streamWorkerClient.ts', 'client.mjs');

                                                                                      
  let workerOnMessage = null;                                                
  const clientMsgListeners = [];                                                  
  const workerMessages = [];
  globalThis.process.parentPort = {
    on: (_ev, cb) => { workerOnMessage = cb; },
    postMessage: (msg) => { workerMessages.push(msg); for (const l of clientMsgListeners) l(msg); },                    
  };
  const workerMod = await transpile('electron/streamWorker.ts', 'worker.mjs');                             
  void workerMod;

  const handle = {
    postMessage: (msg) => { if (workerOnMessage) workerOnMessage({ data: msg }); },                    
    on: (_ev, cb) => { clientMsgListeners.push(cb); },
    once: () => {},
    kill: () => true,
  };
  clientMod.configureStreamWorker(() => handle, path.join(tmp, 'worker.mjs'));

                                                        
  const resp = await clientMod.workerFetch(`${base}/ok`, { 'x-test': '1' }, '{"body":true}');
  ok(resp.ok === true && resp.status === 200, `head arrived: ok=${resp.ok} status=${resp.status}`);
  ok(resp.headers.get('anthropic-ratelimit-x') === '42', 'response headers preserved (rate-limit header)');
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let got = '';
  for (;;) { const { done, value } = await reader.read(); if (done) break; got += dec.decode(value, { stream: true }); }
  got += dec.decode();
  ok(got === BODY, `reassembled body is byte-identical (${got.length} chars, expected ${BODY.length})`);

                                                                 
  const errResp = await clientMod.workerFetch(`${base}/err`, {}, '{}');
  ok(errResp.ok === false && errResp.status === 500, `error head: ok=${errResp.ok} status=${errResp.status}`);
  const et = await errResp.text();
  ok(/overloaded_error boom/.test(et), 'text() returns the error body for a non-2xx');

                                                                     
  const trackedController = new AbortController();
  let abortAdds = 0;
  let abortRemoves = 0;
  const trackedSignal = {
    get aborted() { return trackedController.signal.aborted; },
    addEventListener: (...args) => { abortAdds++; trackedController.signal.addEventListener(...args); },
    removeEventListener: (...args) => { abortRemoves++; trackedController.signal.removeEventListener(...args); },
  };
  const trackedResp = await clientMod.workerFetch(`${base}/err`, {}, '{}', trackedSignal);
  await trackedResp.text();
  ok(abortAdds === 1 && abortRemoves === 1, 'terminal cleanup removes the abort listener exactly once');

                                                                                      
  clientMod.configureStreamWorker(() => handle, path.join(tmp, 'worker.mjs'), {
    headTimeoutMs: 25,
    cancelAckTimeoutMs: 250,
    killExitTimeoutMs: 250,
  });
  let timeoutError = null;
  try { await clientMod.workerFetch(`${base}/slow-head`, {}, '{}'); } catch (e) { timeoutError = e; }
  ok(timeoutError?.message === clientMod.WORKER_UNAVAILABLE, 'slow head reports unavailable only after cancellation');
  ok(workerMessages.some((msg) => msg.t === 'cancelled' && msg.started === true), 'worker acknowledged the started fetch after abort settled');
  ok(slowActive === 0, 'timed-out worker POST is inactive before inline fallback starts');
  const fallback = await fetch(`${base}/slow-head`, { method: 'POST', body: '{}' });
  ok(await fallback.text() === 'inline fallback response', 'inline fallback runs after the teardown barrier');
  ok(slowRequests === 2 && slowMaxActive === 1, 'timeout and fallback never overlap provider POSTs');

                                                                                    
  clientMod.disposeStreamWorker();
  let stuckMessageListener = null;
  let stuckExitListener = null;
  let stuckCancelSeen = false;
  let stuckKilled = false;
  const stuckHandle = {
    postMessage: (msg) => { if (msg.t === 'cancel') stuckCancelSeen = true; },
    on: (_ev, cb) => { stuckMessageListener = cb; },
    once: (_ev, cb) => { stuckExitListener = cb; },
    kill: () => { stuckKilled = true; queueMicrotask(() => stuckExitListener?.(0)); return true; },
  };
  void stuckMessageListener;
  clientMod.configureStreamWorker(() => stuckHandle, path.join(tmp, 'worker.mjs'), {
    headTimeoutMs: 10,
    cancelAckTimeoutMs: 10,
    killExitTimeoutMs: 100,
  });
  let killedWorkerError = null;
  try { await clientMod.workerFetch(`${base}/ok`, {}, '{}'); } catch (e) { killedWorkerError = e; }
  ok(stuckCancelSeen && stuckKilled, 'missing cancel acknowledgement terminates the worker');
  ok(killedWorkerError?.message === clientMod.WORKER_UNAVAILABLE, 'confirmed worker exit permits fallback');

                                                                                     
  let noExitCancelSeen = false;
  const noExitHandle = {
    postMessage: (msg) => { if (msg.t === 'cancel') noExitCancelSeen = true; },
    on: () => {},
    once: () => {},
    kill: () => true,
  };
  clientMod.configureStreamWorker(() => noExitHandle, path.join(tmp, 'worker.mjs'), {
    headTimeoutMs: 10,
    cancelAckTimeoutMs: 10,
    killExitTimeoutMs: 10,
  });
  let unconfirmedError = null;
  try { await clientMod.workerFetch(`${base}/ok`, {}, '{}'); } catch (e) { unconfirmedError = e; }
  ok(noExitCancelSeen, 'unresponsive worker still receives cancel before termination');
  ok(unconfirmedError?.message === clientMod.WORKER_CANCEL_TIMEOUT && unconfirmedError?.name === 'AbortError',
    'missing teardown barrier fails closed without inline fallback or retry');
  clientMod.disposeStreamWorker();

                                                                                              
  clientMod.configureStreamWorker(() => null, path.join(tmp, 'worker.mjs'));
  let threw = null;
  try { await clientMod.workerFetch(`${base}/ok`, {}, '{}'); } catch (e) { threw = e; }
  ok(threw && threw.message === clientMod.WORKER_UNAVAILABLE, 'workerFetch throws WORKER_UNAVAILABLE when the worker cannot fork');

  console.log(failed ? `\nverify-s7-stream: FAIL (${failed})` : '\nverify-s7-stream: OK — worker streams byte-identically, non-2xx + fallback handled');
} catch (e) {
  console.error('verify-s7-stream: ERROR', e && e.stack || e); failed++;
} finally {
  try { server.close(); } catch {}
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
