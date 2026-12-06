                                                                         
                                                                               
                                                                               
                                                                                
                                                                                
import { spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';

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
const childIdentity = captureProcessIdentity(child.pid);
if (!childIdentity) {
  try { child.kill(); } catch {}
  throw new Error('failed to capture exact Apex Dev process identity');
}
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
    const tas = [...document.querySelectorAll('textarea')];
    const ta = tas.find(t => /for commands/i.test(t.placeholder || '')) || tas[0];
    if (!ta) return null;
    ta.scrollIntoView({ block: 'center' });
    const r = ta.getBoundingClientRect();
    ta.setAttribute('data-probe-composer','1');
    return { x: r.x + r.width/2, y: r.y + r.height/2, found: !!ta, placeholder: ta.placeholder, count: tas.length };
  })()`);
  if (!rect || !rect.found) throw new Error('composer textarea not found: ' + JSON.stringify(rect));

                                                      
  await send(ws, 'Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send(ws, 'Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await delay(600);

                                                                             
                                                                              
  const dump = await evalJs(ws, `(() => {
    const ACCENT = '204'; // accent rgb starts 204,120,92 (terracotta)
    const isAccent = (s) => typeof s === 'string' && (s.includes('204, 120') || s.includes('cc785c') || s.includes('rgb(204'));
    const describe = (el, tag) => {
      const cs = getComputedStyle(el);
      const square = parseFloat(cs.borderTopLeftRadius) < 4;
      const hasAccentOutline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && isAccent(cs.outlineColor);
      const hasAccentShadow = cs.boxShadow !== 'none' && isAccent(cs.boxShadow);
      const hasAccentBorder = parseFloat(cs.borderTopWidth) > 0 && isAccent(cs.borderTopColor);
      return {
        tag, el: el.tagName.toLowerCase(),
        cls: (el.className && el.className.toString) ? el.className.toString().slice(0,90) : '',
        outline: cs.outlineStyle + ' ' + cs.outlineWidth + ' ' + cs.outlineColor + ' off:' + cs.outlineOffset,
        boxShadow: cs.boxShadow.slice(0, 120),
        border: cs.borderTopWidth + ' ' + cs.borderTopColor,
        radius: cs.borderTopLeftRadius,
        SUSPECT_SQUARE_ACCENT: square && (hasAccentOutline || hasAccentShadow || hasAccentBorder),
      };
    };
    const out = [];
    const active = document.activeElement;
    out.push(describe(active, 'ACTIVE'));
    // ancestors
    let p = active.parentElement; let lvl = 0;
    while (p && lvl < 5) { out.push(describe(p, 'ancestor'+(lvl+1))); p = p.parentElement; lvl++; }
    // wrapper subtree (the rounded-xl) children
    const wrap = active.closest('.rounded-xl');
    if (wrap) [...wrap.querySelectorAll('*')].slice(0,8).forEach((c,i)=>out.push(describe(c,'wrapchild'+i)));
    return { activeTag: active.tagName, activeCls: (active.className||'').toString().slice(0,80), rows: out };
  })()`);

  console.log('composer:', JSON.stringify(rect));
  console.log('activeElement:', dump.activeTag, dump.activeCls);
  console.log('\n=== focus style dump (SUSPECT_SQUARE_ACCENT = the orange rectangle) ===');
  for (const row of dump.rows) {
    const flag = row.SUSPECT_SQUARE_ACCENT ? '  <<<<< SQUARE ACCENT' : '';
    console.log(`[${row.tag}] ${row.el}.${row.cls}`);
    console.log(`    outline: ${row.outline}`);
    console.log(`    shadow:  ${row.boxShadow}`);
    console.log(`    border:  ${row.border}   radius: ${row.radius}${flag}`);
  }

                                         
  const clip = await evalJs(ws, `(() => {
    const ta = document.querySelector('textarea[data-probe-composer]');
    const wrap = ta.closest('.rounded-xl') || ta.parentElement;
    const r = wrap.getBoundingClientRect();
    const pad = 18;
    return { x: Math.max(0, r.x-pad), y: Math.max(0, r.y-pad), width: r.width+pad*2, height: r.height+pad*2 };
  })()`);
  const shot = await send(ws, 'Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 2 }, captureBeyondViewport: false });
  if (shot?.data) { fs.writeFileSync(path.join(outDir, 'composer-inspect.png'), Buffer.from(shot.data, 'base64')); console.log('\nsaved .apex-artifacts/composer-inspect.png'); }
  exitCode = 0;
} catch (e) {
  console.error('ERR', e?.message || e);
} finally {
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      await Promise.race([send(ws, 'Browser.close'), delay(1500)]);
    }
  } catch {}
  try { ws?.close(); } catch {}
  await delay(300);
  try { killOwnedProcessTree(childIdentity); } catch (error) {
    console.error('ERR owned Apex Dev cleanup failed:', error?.message || error);
    exitCode = 1;
  }
  process.exit(exitCode);
}
