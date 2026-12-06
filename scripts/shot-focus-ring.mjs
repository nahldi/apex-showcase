                                                                              
                                                             
                                                                              
                                                                              
                                                                               
                                                                             
                                          
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const channel = channelConfig('dev');
const exe = executablePath(root, channel, 'win32', 'x64');
const outDir = path.join(root, '.apex-artifacts');
fs.mkdirSync(outDir, { recursive: true });
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer(); s.unref(); s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`], {
  cwd: path.dirname(exe), windowsHide: true,
  env: { ...process.env, APEX_TEST_BACKGROUND: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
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
      const cand = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (cand) {
        const probe = await connect(cand.webSocketDebuggerUrl);
        probe.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
        await send(probe, 'Runtime.enable'); await send(probe, 'Page.enable');
        if (await evalJs(probe, '!!window.api')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(500);
  }
  if (!ws) throw new Error('no renderer');
  await delay(1500);

                                                                                 
  const rect = await evalJs(ws, `(() => {
    const ta = document.querySelector('textarea');
    if (!ta) return null;
    ta.blur();
    const wrap = ta.parentElement;
    const wcs = getComputedStyle(wrap);
    window.__beforeFocus = { border: wcs.borderTopColor, shadow: wcs.boxShadow, radius: wcs.borderTopLeftRadius };
    const r = ta.getBoundingClientRect();
    return { x: r.x + r.width/2, y: r.y + r.height/2, w: r.width, h: r.height };
  })()`);
  if (!rect) throw new Error('no composer textarea found');

                                                 
  const pad0 = 16;
  const getClip = async () => await evalJs(ws, `(() => {
    const ta = document.querySelector('textarea');
    const wrap = ta.parentElement;
    const r = wrap.getBoundingClientRect();
    return { x: Math.max(0, r.x-${pad0}), y: Math.max(0, r.y-${pad0}), width: r.width+${pad0*2}, height: r.height+${pad0*2} };
  })()`);
  const clipB = await getClip();
  const sB = await send(ws, 'Page.captureScreenshot', { format: 'png', clip: { ...clipB, scale: 1 }, captureBeyondViewport: false });
  if (sB?.data) fs.writeFileSync(path.join(outDir, 'composer-blurred.png'), Buffer.from(sB.data, 'base64'));

                                                                        
  await send(ws, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send(ws, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await delay(450);

                                                                                
                                                                                
                                                                                 
                                                                                
                                                                              
  const m = await evalJs(ws, `(() => {
    const active = document.activeElement;
    const ta = active && active.tagName === 'TEXTAREA' ? active : document.querySelector('textarea');
    const tcs = getComputedStyle(ta);
    const wrap = ta.parentElement;
    return {
      activeIsTextarea: active && active.tagName === 'TEXTAREA',
      textareaOutlineStyle: tcs.outlineStyle,   // expect 'none'
      textareaOutlineWidth: tcs.outlineWidth,
      wrapRadius: getComputedStyle(wrap).borderTopLeftRadius, // rounded wrapper
    };
  })()`);

                                                                              
  const pad = 14;
  const clip = await evalJs(ws, `(() => {
    const ta = document.querySelector('textarea');
    const wrap = ta.closest('.rounded-xl') || ta.parentElement;
    const r = wrap.getBoundingClientRect();
    return { x: Math.max(0, r.x-${pad}), y: Math.max(0, r.y-${pad}), width: r.width+${pad*2}, height: r.height+${pad*2} };
  })()`);
  const shotRes = await send(ws, 'Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 1 }, captureBeyondViewport: false });
  let bytes = 0;
  if (shotRes?.data) { const buf = Buffer.from(shotRes.data, 'base64'); fs.writeFileSync(path.join(outDir, 'composer-focused.png'), buf); bytes = buf.length; }

  console.log(JSON.stringify({ ...m, shotBytes: bytes }, null, 2));

                                                                                     
                                                                  
  const outlineGone = m.textareaOutlineStyle === 'none' || m.textareaOutlineWidth === '0px';
  const rounded = parseFloat(m.wrapRadius) >= 8;
  exitCode = (m.activeIsTextarea && outlineGone && rounded && bytes > 1500) ? 0 : 2;
  console.log(exitCode === 0
    ? 'PASS — focused composer has no square outline; rounded wrapper preserved (see composer-blurred/focused.png)'
    : 'CHECK — see values above');
} catch (e) {
  console.error('ERR', e?.message || e);
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await delay(300);
  process.exit(exitCode);
}
