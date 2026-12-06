                                                                                  
                                                                                  
                                                                                    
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
let stderr = '';
child.stderr.on('data', (c) => { stderr = (stderr + c.toString()).slice(-3000); });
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
    clickByLabel('New session'); await sleep(1000);
    if (!document.querySelector('webview')) { clickByLabel('Open browser'); await sleep(800); }
    function setReactValue(el, v){ const d=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value'); d.set.call(el,v); el.dispatchEvent(new Event('input',{bubbles:true})); }
    const pick = Array.from(document.querySelectorAll('input')).find((i)=>/url or search|https|search/i.test(i.placeholder||''));
    if (pick) { pick.focus(); setReactValue(pick,'about:blank'); pick.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true})); }
    await sleep(1000);
  })()`);

                                  
  await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:browser-open-tab', { detail: { url: 'about:blank' } }))`);
  await delay(700);
  await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:browser-open-tab', { detail: { url: 'about:blank' } }))`);
  await delay(900);

  const tabSel = '[title*="Right-click for tab actions"]';
  const countTabs = `document.querySelectorAll(${JSON.stringify(tabSel)}).length`;
  const tabs0 = await evalJs(ws, countTabs);

                                                       
  const menu1 = await evalJs(ws, `(async () => {
    const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
    const tabs = document.querySelectorAll(${JSON.stringify(tabSel)});
    if (!tabs.length) return { ok:false, stage:'no-tabs' };
    const r = tabs[0].getBoundingClientRect();
    tabs[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, clientX:r.left+5, clientY:r.top+5 }));
    await sleep(300);
    const labels = Array.from(document.querySelectorAll('button')).map(b=>b.textContent.trim());
    return { ok:true, hasDuplicate: labels.includes('Duplicate tab'), hasCloseRight: labels.includes('Close tabs to the right') };
  })()`);

                                                           
  await evalJs(ws, `(async () => {
    const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
    const btn = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Close tabs to the right');
    if (btn) btn.click();
    await sleep(900);
  })()`);
  const tabsAfterCloseRight = await evalJs(ws, countTabs);

                                                                   
  const dup = await evalJs(ws, `(async () => {
    const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
    const tabs = document.querySelectorAll(${JSON.stringify(tabSel)});
    const r = tabs[0].getBoundingClientRect();
    tabs[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, clientX:r.left+5, clientY:r.top+5 }));
    await sleep(300);
    const btn = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Duplicate tab');
    if (!btn) return { ok:false };
    btn.click(); await sleep(900);
    return { ok:true };
  })()`);
  const tabsAfterDup = await evalJs(ws, countTabs);

                                                                         
  await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:browser-open-tab', { detail: { url: 'about:blank' } }))`);
  await delay(800);
  const before = await evalJs(ws, countTabs);
  const other = await evalJs(ws, `(async () => {
    const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
    const tabs = document.querySelectorAll(${JSON.stringify(tabSel)});
    const r = tabs[0].getBoundingClientRect();
    tabs[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, clientX:r.left+5, clientY:r.top+5 }));
    await sleep(300);
    const has = Array.from(document.querySelectorAll('button')).some(b=>b.textContent.trim()==='Close other tabs');
    const btn = Array.from(document.querySelectorAll('button')).find(b=>b.textContent.trim()==='Close other tabs');
    if (btn) btn.click(); await sleep(900);
    return { has };
  })()`);
  const tabsAfterCloseOthers = await evalJs(ws, countTabs);

  console.log('\n=== TAB MENU ACTIONS E2E ===');
  console.log(JSON.stringify({ tabs0, menu1, tabsAfterCloseRight, dup, tabsAfterDup, before, other, tabsAfterCloseOthers }, null, 2));

  const pass =
    tabs0 === 3 &&
    menu1 && menu1.hasDuplicate && menu1.hasCloseRight &&
    tabsAfterCloseRight === 1 &&
    dup && dup.ok && tabsAfterDup === 2 &&
    other && other.has && tabsAfterCloseOthers === 1;
  console.log(`\nopened 3 tabs:                 ${tabs0 === 3}`);
  console.log(`menu has Duplicate + CloseRight: ${menu1 && menu1.hasDuplicate && menu1.hasCloseRight}`);
  console.log(`Close-tabs-to-right → 1 left:   ${tabsAfterCloseRight === 1}`);
  console.log(`Duplicate → 2 tabs:             ${tabsAfterDup === 2}`);
  console.log(`\n=== ${pass ? 'PASS — tab menu actions work' : 'FAIL'} ===`);
  exitCode = pass ? 0 : 1;
} catch (err) {
  console.error('E2E error:', err.message);
  if (stderr) console.error('stderr tail:\n' + stderr);
} finally {
  try { ws && ws.close(); } catch {}
  try { if (child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {}
  await delay(300);
  process.exit(exitCode);
}
