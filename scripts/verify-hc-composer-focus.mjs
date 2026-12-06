                                                                         
  
                                                                               
                                                                                
                                                                                   
                                                                               
                                                                               
                         
  
                                                                                 
                                                                             
                                                                      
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

let ws; let exitCode = 1; const fails = [];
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
                                                                           
  await send(ws, 'Emulation.setFocusEmulationEnabled', { enabled: true });
  await delay(1200);

                                                                            
  const setup = await evalJs(ws, `(() => {
    const html = document.documentElement;
    html.classList.add('high-contrast');
    const tas = [...document.querySelectorAll('textarea')];
    const ta = tas.find(t => /for commands/i.test(t.placeholder || '')) || tas[0];
    if (!ta) return { found:false };
    ta.scrollIntoView({ block:'center' });
    ta.setAttribute('data-probe','1');
    ta.focus();
    const cs = getComputedStyle(ta);
    const wrap = ta.closest('.rounded-xl') || ta.parentElement;
    const wcs = getComputedStyle(wrap);
    return {
      found:true,
      hc: html.classList.contains('high-contrast'),
      accent: cs.getPropertyValue('--accent') || getComputedStyle(html).getPropertyValue('--accent'),
      ta_outlineStyle: cs.outlineStyle,
      ta_outlineColor: cs.outlineColor,
      ta_outlineWidth: cs.outlineWidth,
      ta_radius: cs.borderTopLeftRadius,
      wrap_radius: wcs.borderTopLeftRadius,
      wrap_border: wcs.borderTopColor,
      wrap_shadow: wcs.boxShadow.slice(0,80),
      focused: document.activeElement === ta,
    };
  })()`);
  console.log('setup:', JSON.stringify(setup, null, 0));
  if (!setup || !setup.found) throw new Error('composer not found');
  if (!setup.hc) fails.push('high-contrast class not applied');
  if (!setup.focused) fails.push('textarea not focused');

                                                                              
  if (setup.ta_outlineStyle !== 'none') fails.push(`square still present: textarea outline-style=${setup.ta_outlineStyle} (expected none)`);
  else console.log('PASS: focused composer textarea outline-style = none (no square)');

                                                                         
  const clip = await evalJs(ws, `(() => {
    const ta = document.querySelector('textarea[data-probe]');
    const wrap = ta.closest('.rounded-xl') || ta.parentElement;
    const r = wrap.getBoundingClientRect(); const pad = 16;
    return { x: Math.max(0,r.x-pad), y: Math.max(0,r.y-pad), width: r.width+pad*2, height: r.height+pad*2 };
  })()`);
  const shot = await send(ws, 'Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 2 }, captureBeyondViewport: false });
  if (shot?.data) { fs.writeFileSync(path.join(outDir, 'hc-composer-focused.png'), Buffer.from(shot.data, 'base64')); console.log('saved .apex-artifacts/hc-composer-focused.png'); }

                                                                                      
  const baseline = await evalJs(ws, `(() => {
    const ta = document.querySelector('textarea[data-probe]');
    let deleted = 0; const removed = [];
    for (const sheet of document.styleSheets) {
      let rules; try { rules = sheet.cssRules; } catch { continue; }
      if (!rules) continue;
      for (let i = rules.length - 1; i >= 0; i--) {
        const sel = rules[i].selectorText || '';
        // our two HC text-field rules both contain high-contrast + textarea/select/input + focus-visible
        if (/high-contrast/.test(sel) && /focus-visible/.test(sel) && /(textarea|input|select)/.test(sel)) {
          removed.push(sel.slice(0,80)); sheet.deleteRule(i); deleted++;
        }
      }
    }
    ta.blur(); ta.focus();
    const cs = getComputedStyle(ta);
    return { deleted, removed, ta_outlineStyle: cs.outlineStyle, ta_outlineWidth: cs.outlineWidth, ta_outlineColor: cs.outlineColor };
  })()`);
  console.log('after deleting our rule:', JSON.stringify(baseline));
  if (baseline.deleted === 0) fails.push('could not find our suppression rule to delete (test inconclusive)');
  else if (baseline.ta_outlineStyle === 'none') fails.push('square did NOT return after deleting our rule -> our rule may not be the cause');
  else console.log(`PASS (non-trivial): deleting our ${baseline.deleted} rule(s) brings the square BACK (outline=${baseline.ta_outlineStyle} ${baseline.ta_outlineWidth}) -> our fix is what removes it`);

  console.log('\n' + (fails.length ? 'FAIL:\n - ' + fails.join('\n - ') : 'ALL PASS — high-contrast composer square fixed (verified in a real focused context)'));
  exitCode = fails.length ? 1 : 0;
} catch (e) {
  console.error('ERR', e?.message || e);
} finally {
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
  await delay(300);
  process.exit(exitCode);
}
