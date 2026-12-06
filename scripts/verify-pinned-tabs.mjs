                                                                                   
                                                                          
                                                                      
                                                                 
                                                                                         
                                                                                  
                                                           
import { spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';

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
const childIdentity = captureProcessIdentity(child.pid);
if (!childIdentity) {
  try { child.kill(); } catch {}
  throw new Error('failed to capture exact Apex Dev process identity');
}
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
    clickByLabel('New session'); await sleep(1100);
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

  const plantOnActive = async (mark, scroll) => evalJs(ws, `(async () => {
    const wv = document.querySelector('webview[data-active="true"]') || document.querySelector('webview');
    if (!wv) return { ok:false };
    const uid = wv.getAttribute('data-uid');
    // Tall content so scrollY is meaningful (about:blank can't otherwise scroll),
    // plus a window marker — both are wiped by a reload, so they prove no reload.
    try { await wv.executeJavaScript("document.body.innerHTML='<div style=\\"height:5000px\\">'+'${mark}'+'</div>'; window.__pm='${mark}'; window.scrollTo(0,${scroll});", true); } catch (e) { return { ok:false, err:String(e) }; }
    return { ok:true, uid };
  })()`);
  const readActive = async () => evalJs(ws, `(async () => {
    const wv = document.querySelector('webview[data-active="true"]') || document.querySelector('webview');
    if (!wv) return { ok:false };
    const uid = wv.getAttribute('data-uid');
    let res=''; try { res = await wv.executeJavaScript("((window.__pm||'GONE')+'|'+window.scrollY)", true); } catch (e) { return { ok:false, err:String(e) }; }
    return { ok:true, uid, mark:res.split('|')[0], scroll:Number(res.split('|')[1]||0), count: document.querySelectorAll('webview').length };
  })()`);
  const switchTab = async (idx) => { await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:switch-tab', { detail: { index: ${idx} } }))`); await delay(900); };

                                                                                  
  const t2 = await plantOnActive('T2', 0);                   
  await switchTab(0);
  const t0 = await plantOnActive('T0', 800);                   

                                                           
  const pinned = await evalJs(ws, `(async () => {
    const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
    const tabs = Array.from(document.querySelectorAll('[title*="tab actions"]'));
    if (tabs.length < 3) return { ok:false, stage:'find-tabs', n: tabs.length };
    const target = tabs[2];
    const r = target.getBoundingClientRect();
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles:true, clientX:r.left+5, clientY:r.top+5 }));
    await sleep(350);
    const item = Array.from(document.querySelectorAll('button,[role="menuitem"]')).find(b => (b.textContent||'').trim() === 'Pin tab');
    if (!item) return { ok:false, stage:'no-pin-item' };
    item.click(); await sleep(900);
    return { ok:true };
  })()`);

                                                                                
  const afterActive = await readActive();
                                                                           
  await switchTab(0);
  const atIndex0 = await readActive();
                                                                                        
  const firstTabPinned = await evalJs(ws, `(() => {
    const tabDivs = Array.from(document.querySelectorAll('.flex.items-end')).map(d => d.querySelector('[title]')).filter(Boolean);
    // The pinned tab title contains "Pinned tab"; count pinned + check first.
    const titles = Array.from(document.querySelectorAll('[title]')).map(e => e.getAttribute('title')||'');
    const pinnedCount = titles.filter(t => /Pinned tab/.test(t)).length;
    return { pinnedCount };
  })()`);

  console.log('\n=== PINNED TABS E2E ===');
  console.log(JSON.stringify({ t2, t0, pinned, afterActive, atIndex0, firstTabPinned }, null, 2));

  const activePreserved = afterActive.ok && afterActive.uid === t0.uid && afterActive.mark === 'T0' && afterActive.scroll === 800;
  const movedToFront = atIndex0.ok && atIndex0.uid === t2.uid && atIndex0.mark === 'T2';
  const countOk = afterActive.count === 3;
  const isPinnedVisual = firstTabPinned.pinnedCount === 1;
  const pass = pinned.ok && activePreserved && movedToFront && countOk && isPinnedVisual;

  console.log(`\npin action ran:                 ${pinned.ok}`);
  console.log(`active tab NOT reloaded (T0):   ${activePreserved} (uid ${afterActive.uid===t0.uid}, mark ${afterActive.mark}, scroll ${afterActive.scroll})`);
  console.log(`pinned tab moved to index 0:    ${movedToFront} (uid ${atIndex0.uid===t2.uid}, mark ${atIndex0.mark})`);
  console.log(`webview count still 3:          ${countOk}`);
  console.log(`exactly 1 pinned visual:        ${isPinnedVisual} (count=${firstTabPinned.pinnedCount})`);
  console.log(`\n=== ${pass ? 'PASS — pin reorders + preserves every live webview' : 'FAIL'} ===`);
  exitCode = pass ? 0 : 1;
} catch (e) {
  console.error('ERROR', e?.message || e);
  if (stderr) console.error('stderr tail:\n' + stderr);
} finally {
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      await Promise.race([send(ws, 'Browser.close'), delay(1500)]);
    }
  } catch {}
  try { ws?.close(); } catch {}
  await delay(400);
  try { killOwnedProcessTree(childIdentity); } catch (error) {
    console.error('ERROR owned Apex Dev cleanup failed:', error?.message || error);
    exitCode = 1;
  }
  process.exit(exitCode);
}
