                                                                               
                                                                            
                                                                              
                                                                                 
                                                                               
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

let ws; let exitCode = 1;
try {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const c = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (c) {
        const probe = await connect(c.webSocketDebuggerUrl);
        probe.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
        await send(probe, 'Runtime.enable');
        if (await evalJs(probe, '!!window.api')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('renderer not ready');
  await delay(1500);

                                         
  await evalJs(ws, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const clickByLabel = (label) => { const b = Array.from(document.querySelectorAll('button')).find((x) => (x.getAttribute('aria-label')||x.getAttribute('title')||'').trim() === label); if (b) { b.click(); return true; } return false; };
    clickByLabel('New session'); await sleep(1100);
    if (!document.querySelector('webview')) { clickByLabel('Open browser'); await sleep(800); }
    function setReactValue(el, v){ const d=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value'); d.set.call(el,v); el.dispatchEvent(new Event('input',{bubbles:true})); }
    const pick = Array.from(document.querySelectorAll('input')).find((i)=>/url or search|https|search/i.test(i.placeholder||''));
    if (pick) { pick.focus(); setReactValue(pick,'about:blank'); pick.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); }
    await sleep(1000);
  })()`);

  const readUA = async () => evalJs(ws, `(async () => {
    const wv = document.querySelector('webview[data-active="true"]') || document.querySelector('webview');
    if (!wv) return 'NO-WV';
    try { return await wv.executeJavaScript('navigator.userAgent', true); } catch (e) { return 'ERR:'+e; }
  })()`);
                                                                       
  const pickUA = async (label) => evalJs(ws, `(async () => {
    const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
    const menuBtn = Array.from(document.querySelectorAll('button')).find(b => (b.getAttribute('aria-label')||'')==='Page actions');
    if (!menuBtn) return { ok:false, stage:'no-menu-btn' };
    menuBtn.click(); await sleep(300);
    const item = Array.from(document.querySelectorAll('button')).find(b => (b.textContent||'').trim().toLowerCase() === '${label}');
    if (!item) return { ok:false, stage:'no-item' };
    item.click(); await sleep(1600);
    return { ok:true };
  })()`);

  const uaDefault = await readUA();
  const pm = await pickUA('mobile');
  const uaMobile = await readUA();
  await pickUA('auto');
  const uaBack = await readUA();

  console.log('\n=== PER-SITE UA E2E ===');
  console.log('default UA:', String(uaDefault).slice(0, 80));
  console.log('mobile  UA:', String(uaMobile).slice(0, 80));
  console.log('back    UA:', String(uaBack).slice(0, 80));

  const wasDesktop = /Windows|Macintosh|X11/.test(uaDefault);
  const isMobile = /Mobile|Android|iPhone/.test(uaMobile);
  const backDesktop = !/Mobile|Android|iPhone/.test(uaBack);
  const pass = pm.ok && wasDesktop && isMobile && backDesktop;
  console.log(`\nmenu drove the change: ${pm.ok}`);
  console.log(`default = desktop UA:  ${wasDesktop}`);
  console.log(`mobile  = mobile UA:   ${isMobile}`);
  console.log(`auto    = back to desktop: ${backDesktop}`);
  console.log(`\n=== ${pass ? 'PASS — per-tab UA override flips Desktop<->Mobile' : 'FAIL'} ===`);
  exitCode = pass ? 0 : 1;
} catch (e) {
  console.error('ERROR', e?.message || e);
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await delay(400);
  process.exit(exitCode);
}
