                                                                                  
                                                                                      
                                                                                  
                                                                                       
                                                                                      
                                            
import { spawn, spawnSync } from 'node:child_process';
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
                                                                                    
const press = async (ws, init) => evalJs(ws, `(async () => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  window.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ bubbles: true, cancelable: true }, ${JSON.stringify(init)})));
  await sleep(420);
  const tabs = Array.from(document.querySelectorAll('[title*="Right-click for tab actions"]'));
  const active = tabs.findIndex((el) => el.className.split(' ').includes('bg-bg-panel'));
  return { count: tabs.length, active };
})()`);

let ws; let exitCode = 1; const results = [];
const check = (name, cond, detail) => { results.push({ name, ok: !!cond, detail }); console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  ' + detail : ''}`); };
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
        if (await evalJs(probe, '!!window.api')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('host renderer not ready');
  await delay(1200);

                                                                   
  const setup = await evalJs(ws, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const clickByLabel = (label) => { const b = Array.from(document.querySelectorAll('button')).find((x) => (x.getAttribute('aria-label')||x.getAttribute('title')||'').trim() === label); if (b) { b.click(); return true; } return false; };
    clickByLabel('New session'); await sleep(1200);
    if (!document.querySelector('webview') && document.querySelectorAll('input').length <= 1) { clickByLabel('Open browser'); await sleep(1000); }
    function setReactValue(el, value) { const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value'); d.set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); }
    const pick = Array.from(document.querySelectorAll('input')).find((i) => /url or search|https:|search/i.test(i.placeholder || ''));
    if (pick) { pick.focus(); setReactValue(pick, 'about:blank'); await sleep(60); pick.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })); await sleep(900); pick.blur(); }
    const tabs = Array.from(document.querySelectorAll('[title*="Right-click for tab actions"]'));
    return { tabs: tabs.length };
  })()`);
  console.log('setup tabs:', JSON.stringify(setup));

                                            
  let r = await press(ws, { key: 't', ctrlKey: true });
  const base = r.count;                                
  r = await press(ws, { key: 't', ctrlKey: true });
  check('Ctrl+T opens new tabs', r.count >= base + 1 && r.count >= 3, `count=${r.count}`);
  check('Ctrl+T focuses the new (last) tab', r.active === r.count - 1, `active=${r.active}/${r.count}`);
  const total = r.count;

                          
  r = await press(ws, { key: '1', ctrlKey: true });
  check('Ctrl+1 jumps to first tab', r.active === 0, `active=${r.active}`);

                                 
  r = await press(ws, { key: 'Tab', ctrlKey: true });
  check('Ctrl+Tab cycles to next tab', r.active === 1, `active=${r.active}`);

                                             
  r = await press(ws, { key: 'Tab', ctrlKey: true, shiftKey: true });
  check('Ctrl+Shift+Tab cycles to previous tab', r.active === 0, `active=${r.active}`);

                         
  r = await press(ws, { key: '9', ctrlKey: true });
  check('Ctrl+9 jumps to last tab', r.active === total - 1, `active=${r.active}/${total}`);

                                                    
  r = await press(ws, { key: 'w', ctrlKey: true });
  check('Ctrl+W closes the active tab', r.count === total - 1, `count=${r.count} (was ${total})`);

                                  
  const focused = await evalJs(ws, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true, cancelable: true }));
    await sleep(300);
    const a = document.activeElement;
    return { tag: a && a.tagName, ph: a && a.placeholder ? a.placeholder.slice(0, 40) : '' };
  })()`);
  check('Ctrl+L focuses the address bar', focused && focused.tag === 'INPUT', JSON.stringify(focused));

  const allPass = results.every((x) => x.ok);
  exitCode = allPass ? 0 : 1;
  console.log(allPass ? '\nALL PASS — real-browser keyboard shortcuts work' : '\nFAILURES present');
} catch (e) {
  console.error('ERROR:', e.message);
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  try { spawnSync('taskkill', ['/F', '/IM', 'Apex Dev.exe', '/T'], { stdio: 'ignore' }); } catch {}
  await delay(400);
  process.exit(exitCode);
}
