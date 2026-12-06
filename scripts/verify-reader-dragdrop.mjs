                                                         
                                                                                
                                                                              
                                                                     
                                                                                    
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

                                                                            
  await evalJs(ws, `(async () => {
    const wv = document.querySelector('webview[data-active="true"]') || document.querySelector('webview');
    const ps = Array.from({length:8}, (_,i)=>'<p>This is article paragraph number '+i+' with enough words to score as real content, commas, and length to beat the link-heavy chrome around it.</p>').join('');
    const html = '<nav>NAVJUNK_MENU</nav><article><h1>REAL_ARTICLE_TITLE</h1>'+ps+'</article><footer>FOOTERJUNK_COPYRIGHT</footer>';
    await wv.executeJavaScript("document.body.innerHTML = " + JSON.stringify(html) + "; document.title='REAL_ARTICLE_TITLE';", true);
  })()`);
  await delay(400);
  await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:browser-reader-mode'))`);
  await delay(900);
  const reader = await evalJs(ws, `(async () => {
    const wv = document.querySelector('webview[data-active="true"]') || document.querySelector('webview');
    const r = await wv.executeJavaScript("(function(){var b=document.querySelector('.cab-reader-body'); var t=(document.querySelector('h1')||{}).textContent||''; var body=document.body.innerText||''; return JSON.stringify({on:!!window.__cabReaderMode, title:t, hasArticle:/article paragraph number 5/.test(body), hasNav:/NAVJUNK_MENU/.test(body), hasFooter:/FOOTERJUNK/.test(body), readMins:/min read/.test(body)}); })()", true);
    return JSON.parse(r);
  })()`);

                                                      
  const drop = await evalJs(ws, `(async () => {
    const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
    const before = document.querySelectorAll('[title*="tab actions"],[title*="Pinned tab"]').length;
    const anyTab = document.querySelector('[title*="tab actions"]');
    const strip = anyTab ? anyTab.closest('.overflow-x-auto') : null;
    if (!strip) return { ok:false, stage:'no-strip' };
    const dt = new DataTransfer();
    dt.setData('text/uri-list', 'https://example.com/');
    strip.dispatchEvent(new DragEvent('dragover', { bubbles:true, cancelable:true, dataTransfer: dt }));
    strip.dispatchEvent(new DragEvent('drop', { bubbles:true, cancelable:true, dataTransfer: dt }));
    await sleep(1000);
    const after = document.querySelectorAll('[title*="tab actions"],[title*="Pinned tab"]').length;
    return { ok:true, before, after };
  })()`);

  console.log('\n=== READER + DRAG-DROP E2E ===');
  console.log('reader:', JSON.stringify(reader));
  console.log('drop:', JSON.stringify(drop));

  const readerOk = reader && reader.on && /REAL_ARTICLE_TITLE/.test(reader.title) && reader.hasArticle && !reader.hasNav && !reader.hasFooter && reader.readMins;
  const dropOk = drop && drop.ok && drop.after === drop.before + 1;
  const pass = readerOk && dropOk;
  console.log(`\nreader extracted article + stripped chrome + reading-time: ${readerOk}`);
  console.log(`drag-drop URL opened a new tab (${drop && drop.before}->${drop && drop.after}): ${dropOk}`);
  console.log(`\n=== ${pass ? 'PASS' : 'FAIL'} ===`);
  exitCode = pass ? 0 : 1;
} catch (e) {
  console.error('ERROR', e?.message || e);
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await delay(400);
  process.exit(exitCode);
}
