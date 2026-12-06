                                                                                          
                                                                                       
                                                                                    
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const channel = channelConfig('dev');
const exe = executablePath(root, channel, 'win32', 'x64');
const outDir = path.join(root, '.apex-artifacts', 'redesign');
fs.mkdirSync(outDir, { recursive: true });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer(); s.unref(); s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`], {
  cwd: path.dirname(exe),
  windowsHide: true,
  env: { ...process.env, APEX_TEST_BACKGROUND: '1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let id = 0; const pending = new Map();
const connect = (url) => new Promise((resolve, reject) => { const ws = new WebSocket(url); ws.onopen = () => resolve(ws); ws.onerror = () => reject(new Error('ws error')); });
const send = (ws, method, params = {}) => new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
const evalJs = async (ws, expression) => {
  const r = await send(ws, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r?.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r?.result?.value;
};
async function shot(ws, name) {
  const r = await send(ws, 'Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  if (r?.data) { fs.writeFileSync(path.join(outDir, name), Buffer.from(r.data, 'base64')); return true; }
  return false;
}

let ws; let exitCode = 1;
try {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const cand = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (cand) {
        const probe = await connect(cand.webSocketDebuggerUrl);
        probe.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
        await send(probe, 'Runtime.enable');
        await send(probe, 'Page.enable');
        if (await evalJs(probe, '!!window.api')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(500);
  }
  if (!ws) throw new Error('no renderer target');

                                                 
  await evalJs(ws, 'window.api?.window?.maximize?.()');
  await delay(1500);

                                                                     
  await shot(ws, '1-boot.png');

                                                                                    
  await evalJs(ws, `(()=>{ try { const s = window.__APEX_STORE__ || null; } catch {} ; return true; })()`);
  await delay(300);

                                                                             
  await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:toggle-pane', { detail: 'browser' }))`);
  await delay(600);
  await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: { url: 'https://news.ycombinator.com' } }))`);
  await delay(2500);
  await shot(ws, '2-browser.png');

                                                                                  
  await evalJs(ws, `(()=>{ const b=[...document.querySelectorAll('button[aria-label=Tools]')][0]; if(b){ b.click(); return true;} return false; })()`);
  await delay(500);
  await shot(ws, '3-toolsmenu.png');

  exitCode = 0;
  console.log('OK shots saved to', outDir);
} catch (e) {
  console.error('FAIL', e?.message || e);
} finally {
  try { ws && ws.close(); } catch {}
  try { child.kill(); } catch {}
  await delay(300);
  process.exit(exitCode);
}
