                                                                               
                                                                                     
                                                                                       
                                                                                     
                                                                                       
                                                                                   
import { spawn } from 'node:child_process';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';
import net from 'node:net';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const channel = channelConfig('dev');
const exe = executablePath(root, channel, 'win32', 'x64');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function freePort() {
  return await new Promise((res, rej) => { const s = net.createServer(); s.unref(); s.on('error', rej); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
}
const port = await freePort();
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-smoke-'));
const child = spawn(exe, [`--remote-debugging-port=${port}`], {
  cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, APEX_TEST_BACKGROUND: '1', APEX_USER_DATA_DIR: sandbox },
});
const childIdentity = await captureProcessIdentity(child.pid);
if (!childIdentity) throw new Error('could not capture ownership of mobile boot smoke process');
let id = 0; const pending = new Map(); const consoleErrors = [];
const send = (ws, method, params = {}, timeoutMs = 8000) => new Promise((resolve, reject) => {
  const mid = ++id;
  const timer = setTimeout(() => { pending.delete(mid); reject(new Error(`CDP ${method} timed out`)); }, timeoutMs);
  pending.set(mid, (value) => { clearTimeout(timer); resolve(value); });
  ws.send(JSON.stringify({ id: mid, method, params }));
});
const evalJs = async (ws, expr) => { const r = await send(ws, 'Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r?.exceptionDetails) return { __err: r.exceptionDetails.exception?.description }; return r?.result?.value; };
let ws; let exitCode = 1;
try {
  const deadline = Date.now() + 45000; let page;
  while (Date.now() < deadline) {
    try { const list = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) })).json(); page = list.find((t) => t.type === 'page' && t.url.includes('index.html')); if (page) break; } catch {}
    await delay(500);
  }
  if (!page) throw new Error('no page target found within 45s');
  ws = await new Promise((resolve, reject) => {
    const w = new WebSocket(page.webSocketDebuggerUrl);
    const timer = setTimeout(() => { try { w.close(); } catch {} reject(new Error('ws open timed out')); }, 8000);
    w.onopen = () => { clearTimeout(timer); resolve(w); };
    w.onerror = () => { clearTimeout(timer); reject(new Error('ws error')); };
  });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
    else if (msg.method === 'Runtime.exceptionThrown') consoleErrors.push('EXC: ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || ''));
  };
  await send(ws, 'Runtime.enable'); await send(ws, 'Page.enable');
  await delay(2500);
  const mounted = await evalJs(ws, '!!document.getElementById("root") && document.getElementById("root").children.length > 0');
  const hasApi = await evalJs(ws, '!!(window.api && window.api.claude && typeof window.api.claude.chat === "function")');
  const hasPortal = await evalJs(ws, '!!(window.api && window.api.mobilePortal && typeof window.api.mobilePortal.get === "function")');
  const realErrors = consoleErrors.filter((e) => !/DevTools|Autofill|favicon|net::ERR_/i.test(e));
  console.log(`mounted:${mounted} hasApi:${hasApi} hasPortal:${hasPortal} consoleErrors:${realErrors.length}`);
  if (realErrors.length) console.log(realErrors.slice(0, 10).join('\n'));
  exitCode = (mounted && hasApi && hasPortal && realErrors.length === 0) ? 0 : 1;
  console.log(exitCode === 0 ? 'SMOKE PASS' : 'SMOKE FAIL');
} catch (e) { console.error('SMOKE FAIL:', e.message); }
finally {
  try { ws && ws.close(); } catch {}
  await killOwnedProcessTree(childIdentity);
  try { fs.rmSync(sandbox, { recursive: true, force: true }); } catch {}
  process.exit(exitCode);
}
