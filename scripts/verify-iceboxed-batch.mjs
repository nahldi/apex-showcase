                                                                               
                                                                                 
                                                                              
                                                                               
                                               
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

let ws; let exitCode = 1; const consoleErrors = [];
try {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const c = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (c) {
        const probe = await connect(c.webSocketDebuggerUrl);
        probe.onmessage = (m) => {
          const msg = JSON.parse(m.data);
          if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
          if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
            consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
          }
        };
        await send(probe, 'Runtime.enable');
        if (await evalJs(probe, '!!window.api')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('renderer not ready');
  await delay(1500);

                   
  const title = await evalJs(ws, 'document.title');
  const hasApi = await evalJs(ws, '!!(window.api && window.api.claude && window.api.claude.listModels)');
  console.log('title:', title, '| listModels api:', hasApi);

                                                                               
                                                                              
  const models = await evalJs(ws, 'window.api.claude.listModels().then(m => m.map(x => ({ id: x.id, ctx: x.contextWindow, src: x.source })))');
  const claude = (models || []).filter((m) => /^claude-/.test(m.id));
  const openai = (models || []).filter((m) => /^gpt-/.test(m.id));
  console.log('models:', (models || []).length, '| claude:', claude.length, '| openai:', openai.length);
  console.log('sample:', JSON.stringify((models || []).slice(0, 4)));

  const ok = hasApi === true
    && Array.isArray(models) && models.length >= 4
    && claude.length >= 3 && openai.length >= 1
    && claude.every((m) => m.ctx > 0)
    && consoleErrors.length === 0;
  console.log('console errors:', consoleErrors.length, consoleErrors.slice(0, 3));
  console.log(ok ? '\nPASS — boot healthy + catalog intact' : '\nFAIL');
  exitCode = ok ? 0 : 1;
} catch (e) {
  console.error('ERROR', e?.message || e);
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await delay(400);
  process.exit(exitCode);
}
