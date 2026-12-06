                                                       
                                                                              
                                                                             
                                                                                
                                                    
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
    const s = net.createServer();
    s.unref();
    s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}

const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, APEX_TEST_BACKGROUND: '1' } });
let stderr = '';
child.stderr.on('data', (c) => { stderr = (stderr + c.toString()).slice(-4000); });

let id = 0;
const pending = new Map();
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.onopen = () => resolve(ws);
    ws.onerror = () => reject(new Error('ws error'));
  });
}
const send = (ws, method, params = {}) => new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
const evalJs = async (ws, expression) => {
  const r = await send(ws, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r?.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r?.result?.value;
};

let ws;
let exitCode = 1;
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
  if (!ws) throw new Error('renderer not ready');
  await send(ws, 'Page.enable');
  await delay(1500);

                                                                         
  const setup = await evalJs(ws, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const clickByLabel = (label) => { const b = Array.from(document.querySelectorAll('button')).find((x) => (x.getAttribute('aria-label')||x.getAttribute('title')||'').trim() === label); if (b) { b.click(); return true; } return false; };
    clickByLabel('New session');
    await sleep(1200);
    if (!document.querySelector('webview') && document.querySelectorAll('input').length <= 1) { clickByLabel('Open browser'); await sleep(900); }
    function setReactValue(el, value) { const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value'); d.set.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); }
    const inputs = Array.from(document.querySelectorAll('input'));
    const pick = inputs.find((i) => /url or search|https:\\/\\/|search/i.test(i.placeholder || '')) || inputs.find((i) => i.placeholder && (i.offsetWidth || i.offsetHeight));
    if (!pick) return { ok: false, stage: 'find-input' };
    pick.focus(); setReactValue(pick, 'about:blank');
    await sleep(60);
    pick.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    await sleep(1200);
    return { ok: true, webviewCount: document.querySelectorAll('webview').length };
  })()`);
  if (!setup || !setup.ok) throw new Error('setup failed: ' + JSON.stringify(setup));

                                                                             
  const planted = await evalJs(ws, `(async () => {
    const wv = document.querySelector('webview[data-active="true"]') || document.querySelector('webview');
    if (!wv) return { ok: false, stage: 'no-webview' };
    const uid = wv.getAttribute('data-uid');
    const js = "document.body.innerHTML='<div style=\\"height:6000px\\">TAB0 CONTENT</div>'; document.title='TAB0_TITLE'; window.__cabMark='MARK_'+Date.now(); window.scrollTo(0,1500); (window.__cabMark+'|'+window.scrollY);";
    let res = null;
    try { res = await wv.executeJavaScript(js, true); } catch (e) { return { ok: false, stage: 'exec', err: String(e) }; }
    return { ok: true, uid, res };
  })()`);
  if (!planted || !planted.ok) throw new Error('plant failed: ' + JSON.stringify(planted));
  const plantedMark = String(planted.res || '').split('|')[0];
  const plantedScroll = Number(String(planted.res || '').split('|')[1] || 0);

                                                               
  await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:browser-open-tab', { detail: { url: 'about:blank' } }))`);
  await delay(1400);
  const afterOpen = await evalJs(ws, `(() => ({ webviewCount: document.querySelectorAll('webview').length, active: (document.querySelector('webview[data-active="true"]')||{}).getAttribute ? document.querySelector('webview[data-active="true"]').getAttribute('data-uid') : null }))()`);

                             
  await evalJs(ws, `window.dispatchEvent(new CustomEvent('cab:switch-tab', { detail: { index: 0 } }))`);
  await delay(1200);

                                                                                   
  const check = await evalJs(ws, `(async () => {
    const wv = document.querySelector('webview[data-active="true"]') || document.querySelector('webview');
    if (!wv) return { ok: false, stage: 'no-webview' };
    const uid = wv.getAttribute('data-uid');
    let res = null;
    try { res = await wv.executeJavaScript("((window.__cabMark||'GONE')+'|'+window.scrollY+'|'+document.title)", true); } catch (e) { return { ok: false, stage: 'exec', err: String(e) }; }
    return { ok: true, uid, res, webviewCount: document.querySelectorAll('webview').length };
  })()`);

  const parts = String((check && check.res) || '').split('|');
  const mark = parts[0];
  const scroll = Number(parts[1] || 0);
  const title = parts[2] || '';

  console.log('\n=== TAB PERSISTENCE E2E ===');
  console.log(JSON.stringify({ setup, planted: { uid: planted.uid, mark: plantedMark, scroll: plantedScroll }, afterOpen, check }, null, 2));

  const markPreserved = mark === plantedMark && plantedMark.startsWith('MARK_');
  const scrollPreserved = scroll === plantedScroll && plantedScroll > 0;
  const sameUid = check && planted && check.uid === planted.uid;
  const bothMounted = afterOpen && afterOpen.webviewCount >= 2;
  const pass = markPreserved && scrollPreserved && sameUid && bothMounted;

  console.log(`\nplanted marker: ${plantedMark} @ scrollY=${plantedScroll}`);
  console.log(`after switch back: marker=${mark} scrollY=${scroll} title="${title}" uid=${check && check.uid}`);
  console.log(`marker preserved (NO reload): ${markPreserved}`);
  console.log(`scrollY preserved:            ${scrollPreserved}`);
  console.log(`same webview element (uid):   ${sameUid}`);
  console.log(`both tabs mounted:            ${bothMounted} (count=${afterOpen && afterOpen.webviewCount})`);
  console.log(`\n=== ${pass ? 'PASS — tab kept its live page across a switch' : 'FAIL — tab reloaded / lost state'} ===`);
  exitCode = pass ? 0 : 1;
} catch (err) {
  console.error('E2E error:', err.message);
  if (stderr) console.error('stderr tail:\n' + stderr);
} finally {
  try { ws && ws.close(); } catch {}
  try { if (child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch {}
  await delay(500);
  process.exit(exitCode);
}
