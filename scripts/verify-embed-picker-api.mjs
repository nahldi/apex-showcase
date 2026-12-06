                                                                                  
                                                                                    
                                                                                      
                                                                                    
                                                                                          
import { spawn } from 'node:child_process';
import { createIsolatedAppData } from './lib/isolated-app-data.mjs';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';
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
const isolated = createIsolatedAppData('apex-embed-picker-');
const child = spawn(exe, [`--remote-debugging-port=${port}`, isolated.launchArg], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, APEX_TEST_BACKGROUND: '1', APEX_USER_DATA_DIR: isolated.dir } });
const childIdentity = await captureProcessIdentity(child.pid);
if (!childIdentity) throw new Error('could not capture ownership of embed picker verifier');
let id = 0; const pending = new Map();
const connect = (url) => new Promise((resolve, reject) => { const ws = new WebSocket(url); ws.onopen = () => resolve(ws); ws.onerror = () => reject(new Error('ws error')); });
const send = (ws, method, params = {}) => new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
const evalJs = async (ws, expression) => {
  const r = await send(ws, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r?.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r?.result?.value;
};
let ws; let exitCode = 1;
try {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const candidate = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (candidate) {
        const probe = await connect(candidate.webSocketDebuggerUrl);
        probe.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
        await send(probe, 'Runtime.enable');
        if (await evalJs(probe, '!!window.api && !!window.api.embed')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('host renderer not ready');

  const apiType = await evalJs(ws, `typeof window.api.embed.pickAndOpen`);
  const apiOk = apiType === 'function';
  console.log('1. window.api.embed.pickAndOpen is a function:', apiOk ? 'PASS' : 'FAIL', `(${apiType})`);

                                                                                   
                                     
  const btn = await evalJs(ws, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const clickByLabel = (label) => { const b = Array.from(document.querySelectorAll('button')).find((x) => (x.getAttribute('aria-label')||x.getAttribute('title')||'').trim() === label); if (b) { b.click(); return true; } return false; };
    clickByLabel('New session'); await sleep(1200);
    if (!document.querySelector('webview') && document.querySelectorAll('input').length <= 1) { clickByLabel('Open browser'); await sleep(1000); }
    return !!document.querySelector('[aria-label="Embed an app inside Apex"]');
  })()`);
  const btnOk = btn === true;
  console.log('2. "Embed an app" toolbar control present in DOM:', btnOk ? 'PASS' : 'FAIL');

  exitCode = (apiOk && btnOk) ? 0 : 1;
  console.log(exitCode === 0 ? '\nPASS — user-facing embed picker API is wired to the renderer' : '\nFAIL');
} catch (e) {
  console.error('ERROR:', e.message);
} finally {
  try { ws?.close(); } catch {}
  await killOwnedProcessTree(childIdentity);
  isolated.cleanup();
  await delay(400);
  process.exit(exitCode);
}
