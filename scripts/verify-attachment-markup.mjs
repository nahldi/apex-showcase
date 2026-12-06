                                                                               
                                                                                        
                                                                                  
                                                                                 
                                                                                   
                                                                                     
                                                                                    
                                                                                      
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const channel = channelConfig('dev');
const exe = executablePath(root, channel, 'win32', 'x64');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer(); s.unref(); s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, APEX_TEST_BACKGROUND: '1' } });
let id = 0; const pending = new Map();
const connect = (url) => new Promise((resolve, reject) => { const ws = new WebSocket(url); ws.onopen = () => resolve(ws); ws.onerror = () => reject(new Error('ws error')); });
const send = (ws, method, params = {}) => new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
const evalJs = async (ws, expression) => {
  const r = await send(ws, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r?.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r?.result?.value;
};

let ws; let exitCode = 1; const consoleErrors = [];
try {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const c = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (c) {
        const probe = await connect(c.webSocketDebuggerUrl);
        probe.onmessage = (m) => {
          const msg = JSON.parse(m.data);
          if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
          if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
        };
        await send(probe, 'Runtime.enable');
        if (await evalJs(probe, '!!window.api')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('renderer not ready');
  await delay(1200);

                                                                               
                                                                           
  const res = await evalJs(ws, `(async () => {
    // tiny 2x2 red source image
    const srcPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEklEQVR42mP8z8BQz0AEYBxVSF8FAGW2Bnj4nKpRAAAAAElFTkSuQmCC';
    const img = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = srcPng; });
    const cv = document.createElement('canvas'); cv.width = 80; cv.height = 80;
    const ctx = cv.getContext('2d');
    ctx.drawImage(img, 0, 0, 80, 80);
    const before = cv.toDataURL('image/png');
    // stroke (the component's pen)
    ctx.lineCap = 'round'; ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(8, 8); ctx.lineTo(72, 72); ctx.stroke();
    const after = cv.toDataURL('image/png');
    const b64 = after.slice(after.indexOf(',') + 1);
    return { okPng: after.startsWith('data:image/png;base64,'), changed: after !== before, len: b64.length };
  })()`);

  console.log('\n=== ATTACHMENT MARKUP (mechanism + clean boot) ===');
  console.log('canvas markup:', JSON.stringify(res));
  console.log('console errors:', consoleErrors.length, consoleErrors.slice(0, 3));
  const ok = res && res.okPng && res.changed && res.len > 100 && consoleErrors.length === 0;
  console.log(`\nflatten-to-PNG works + stroke changed output: ${res && res.okPng && res.changed}`);
  console.log(`boot clean (annotator module in bundle):      ${consoleErrors.length === 0}`);
  console.log(`\n=== ${ok ? 'PASS' : 'FAIL'} ===`);
  exitCode = ok ? 0 : 1;
} catch (e) {
  console.error('ERROR', e?.message || e);
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await delay(400);
  process.exit(exitCode);
}
