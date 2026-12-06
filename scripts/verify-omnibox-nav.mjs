                                                     
                                                                             
                                                                                
                                                                                
                                                                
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
  let page = null;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const candidate = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (candidate) {
        const probe = await connect(candidate.webSocketDebuggerUrl);
        probe.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
        await send(probe, 'Runtime.enable');
        const hasApi = await evalJs(probe, '!!window.api');
        if (hasApi) { ws = probe; page = candidate; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('renderer not ready');

  await send(ws, 'Page.enable');
  await delay(1500);           

                                                                            
                                                                              
                                                                       
  const driver = `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    function setReactValue(el, value) {
      const proto = Object.getPrototypeOf(el);
      const desc = Object.getOwnPropertyDescriptor(proto, 'value');
      desc.set.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const clickByLabel = (label) => {
      const b = Array.from(document.querySelectorAll('button')).find((x) => (x.getAttribute('aria-label') || x.getAttribute('title') || '').trim() === label);
      if (b) { b.click(); return true; }
      return false;
    };
    // 1) Fresh session so we land on a clean browser welcome/start page.
    clickByLabel('New session');
    await sleep(1200);
    // 2) If this is an app-view (ELXR/VANTAGE) session, reveal the browser pane.
    if (!document.querySelector('webview') && document.querySelectorAll('input').length <= 1) {
      clickByLabel('Open browser');
      await sleep(900);
    }
    const inputs = Array.from(document.querySelectorAll('input'));
    const pick = inputs.find((i) => /url or search|https:\\/\\/|search/i.test(i.placeholder || '')) || inputs.find((i) => i.placeholder && (i.offsetWidth || i.offsetHeight));
    if (!pick) return { ok: false, stage: 'find-input', placeholders: inputs.map((i) => i.placeholder), bodyText: (document.body.innerText||'').slice(0,300) };
    pick.focus();
    setReactValue(pick, ${JSON.stringify(process.argv[2] || 'youtube.com')});
    await sleep(60);
    pick.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true }));
    // Let React commit the navigation + mount/repoint the webview.
    await sleep(1200);
    const wv = document.querySelector('webview');
    const srcAttr = wv ? wv.getAttribute('src') : null;
    let liveUrl = null;
    try { liveUrl = wv && wv.getURL ? wv.getURL() : null; } catch {}
    const addr = inputs.map((i) => i.value).find((v) => v && /youtube|google|http/i.test(v));
    return {
      ok: true,
      usedPlaceholder: pick.placeholder,
      srcAttr,
      liveUrl,
      addressBarValue: addr || null,
      webviewCount: document.querySelectorAll('webview').length,
    };
  })()`;
  const result = await evalJs(ws, driver);

                                                                                
  await delay(2500);
  const liveAfter = await evalJs(ws, `(() => { const wv = document.querySelector('webview'); try { return wv && wv.getURL ? wv.getURL() : null; } catch { return null; } })()`);

  console.log('\n=== OMNIBOX NAV E2E ===');
  console.log(JSON.stringify({ result, liveAfter }, null, 2));

  const query = process.argv[2] || 'youtube.com';
  const expectDomain = query.includes('.') && !query.includes(' ');
  const src = (result && result.srcAttr) || '';
  const live = liveAfter || (result && result.liveUrl) || '';
  const both = (src + ' ' + live).toLowerCase();
  let pass, expectation;
  if (expectDomain) {
                                                                      
    const hitSite = /youtube\.com/i.test(both);
    const stuckOnGoogleHome = /www\.google\.com\/?(\s|$|\?|#)/i.test(both) && !/\/search\?/i.test(both);
    pass = result && result.ok && hitSite && !stuckOnGoogleHome;
    expectation = 'youtube.com loaded (not Google)';
  } else {
                                                                        
    const hitSearch = /google\.com\/search\?q=/i.test(both) && /youtube/i.test(both);
    pass = result && result.ok && hitSearch;
    expectation = 'Google search for the term';
  }
  console.log(`\nquery: ${query}  (expect: ${expectation})`);
  console.log(`webview src: ${src || '(none)'}`);
  console.log(`webview live URL: ${live || '(none)'}`);
  console.log(`\n=== ${pass ? 'PASS — ' + expectation : 'FAIL'} ===`);
  exitCode = pass ? 0 : 1;
} catch (err) {
  console.error('E2E error:', err.message);
  if (stderr) console.error('stderr tail:\n' + stderr);
} finally {
  try { ws && ws.close(); } catch {}
  try {
    if (child.pid) spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  } catch {}
  await delay(500);
  process.exit(exitCode);
}
