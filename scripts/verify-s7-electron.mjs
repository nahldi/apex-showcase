                                                                              
                                                                                        
                                                                                              
                                                                                        
                                                                              
import { app, utilityProcess } from 'electron';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const workerPath = path.join(root, 'dist-electron', 'streamWorker.mjs');
const BODY = 'event: message_start\ndata: {"x":1}\n\n' + 'z'.repeat(6000) + '\nevent: done\ndata: {}\n\n';
let failed = 0;
const ok = (c, m) => { if (!c) { console.error('  FAIL: ' + m); failed++; } else console.log('  ok: ' + m); };

const server = http.createServer((req, res) => {
  if (req.url === '/err') { res.writeHead(503, { 'content-type': 'text/plain' }); res.end('overloaded_error x'); return; }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const parts = [BODY.slice(0, 30), BODY.slice(30, 3000), BODY.slice(3000)];
  let i = 0; const tick = () => { if (i < parts.length) { res.write(parts[i++]); setTimeout(tick, 4); } else res.end(); };
  tick();
});

function once(child, url) {
  return new Promise((resolve) => {
    const id = 'r' + Math.random().toString(36).slice(2);
    let head = null; const chunks = []; let errtext = '';
    const onMsg = (msg) => {
      if (!msg || msg.id !== id) return;
      if (msg.t === 'head') head = { ok: msg.ok, status: msg.status };
      else if (msg.t === 'bytes') chunks.push(Buffer.from(msg.chunk));
      else if (msg.t === 'errtext') errtext = msg.text;
      else if (msg.t === 'end' || msg.t === 'error') { child.off('message', onMsg); resolve({ head, body: Buffer.concat(chunks).toString(), errtext, errored: msg.t === 'error' }); }
    };
    child.on('message', onMsg);
    child.postMessage({ t: 'fetch', id, url, headers: {}, body: '{}' });
  });
}

app.whenReady().then(async () => {
  try {
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const port = server.address().port;
    const child = utilityProcess.fork(workerPath);
    await new Promise((r) => child.on('spawn', r));
    ok(true, 'utilityProcess forked the built worker + spawned');

    const okRes = await once(child, `http://127.0.0.1:${port}/ok`);
    ok(okRes.head && okRes.head.ok === true && okRes.head.status === 200, `real IPC head: ok=${okRes.head?.ok} status=${okRes.head?.status}`);
    ok(okRes.body === BODY, `real IPC byte-identical stream (${okRes.body.length}/${BODY.length} chars)`);

    const errRes = await once(child, `http://127.0.0.1:${port}/err`);
    ok(errRes.head && errRes.head.status === 503 && /overloaded_error x/.test(errRes.errtext), `real IPC non-2xx: status=${errRes.head?.status} text carried`);

    child.kill();
  } catch (e) { console.error('verify-s7-electron: ERROR', e && e.stack || e); failed++; }
  finally {
    try { server.close(); } catch {}
    console.log(failed ? `\nverify-s7-electron: FAIL (${failed})` : '\nverify-s7-electron: OK — real utilityProcess IPC streams byte-identically');
    app.exit(failed ? 1 : 0);
  }
});
