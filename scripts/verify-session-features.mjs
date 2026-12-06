                                                     
                                                                            
                                                                      
                                                                      
                                                                          
                                                                                   
                                                                               
                                                                              
                                                                                   
                                                                        
                                                                               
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
let ws; let exitCode = 1;
const results = [];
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
        if (await evalJs(probe, '!!window.api && !!window.api.agent && !!window.api.skills')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('host renderer not ready');

                                   
  const aTypes = await evalJs(ws, `JSON.stringify([typeof window.api.agent.getTodos, typeof window.api.agent.clearTodos])`);
  const aOk = aTypes === '["function","function"]';
  results.push(['A1 agent.getTodos + agent.clearTodos are functions', aOk, aTypes]);

                                                                         
  const gt = await evalJs(ws, `(async () => { const r = await window.api.agent.getTodos('__nope__' + Date.now()); return JSON.stringify({ isArr: Array.isArray(r), len: (r||[]).length }); })()`);
  const a2Ok = gt === '{"isArr":true,"len":0}';
  results.push(['A2 getTodos(unknown) → [] (IPC handler live)', a2Ok, gt]);

                                                
  const ct = await evalJs(ws, `(async () => { const r = await window.api.agent.clearTodos('__nope__' + Date.now()); return String(r); })()`);
  const a3Ok = ct === 'true';
  results.push(['A3 clearTodos(x) → true (IPC handler live)', a3Ok, ct]);

                                       
  const sType = await evalJs(ws, `typeof window.api.skills.syncFromFolder`);
  const b1Ok = sType === 'function';
  results.push(['B1 skills.syncFromFolder is a function', b1Ok, sType]);

                                                                   
  const b2 = await evalJs(ws, `(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    // Land on a NORMAL (non-app-view) session first — a dev profile may have an
    // ELXR/Vantage session active, whose layout doesn't host this modal.
    const clickByLabel = (label) => { const b = Array.from(document.querySelectorAll('button')).find((x) => (x.getAttribute('aria-label')||x.getAttribute('title')||'').trim() === label); if (b) { b.click(); return true; } return false; };
    clickByLabel('New session'); await sleep(1500);
    window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'skills' }));
    // Wait up to ~6s for the lazy-loaded Skills modal chunk to render.
    let open = false;
    for (let i = 0; i < 30; i++) {
      await sleep(200);
      open = document.querySelectorAll('[role=dialog]').length > 0 && (document.body.innerText||'').includes('official Anthropic skills');
      if (open && Array.from(document.querySelectorAll('button')).some((b)=>(b.textContent||'').includes('Sync from folder'))) break;
    }
    const allText = document.body.innerText || '';
    const has = (txt) => allText.includes(txt);
    return JSON.stringify({ sync: has('Sync from folder'), importBtn: has('Import local agent skills'), modalOpen: open });
  })()`);
  let b2Ok = false; try { const o = JSON.parse(b2); b2Ok = o.sync === true && o.importBtn === true; } catch {}
  results.push(['B2 Skills modal shows "Sync from folder" + "Import local agent skills"', b2Ok, b2]);

  exitCode = results.every((r) => r[1]) ? 0 : 1;
} catch (e) {
  console.error('ERROR:', e.message);
} finally {
  for (const [label, ok, detail] of results) console.log(`${ok ? 'PASS' : 'FAIL'} — ${label}${ok ? '' : `  (got ${detail})`}`);
  console.log(exitCode === 0 ? '\nPASS — both features wired end-to-end on the real build' : '\nFAIL');
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  try { spawnSync('taskkill', ['/F', '/IM', 'Apex Dev.exe', '/T'], { stdio: 'ignore' }); } catch {}
  await delay(400);
  process.exit(exitCode);
}
