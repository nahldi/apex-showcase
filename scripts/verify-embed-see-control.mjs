                                                                     
                                                                                     
                                                                        
                                                                                     
                                                        
                                                                                       
                                                                                   
                                                                                
                                                                                
                                                                                      
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';
import { createIsolatedAppData } from './lib/isolated-app-data.mjs';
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
function pngStats(dataUrl) {
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) return { bytes: 0, distinct: 0 };
  const buf = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64');
  const seen = new Set();
  for (let i = 0; i < buf.length; i += Math.max(1, Math.floor(buf.length / 4096))) seen.add(buf[i]);
  return { bytes: buf.length, distinct: seen.size };
}
                                         
async function cdpClient(port, match, timeoutMs = 45000) {
  let idc = 0; const pending = new Map(); let ws;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const cand = list.find((t) => t.type === 'page' && match(t));
      if (cand) {
        ws = await new Promise((res, rej) => { const w = new WebSocket(cand.webSocketDebuggerUrl); w.onopen = () => res(w); w.onerror = () => rej(new Error('ws')); });
        ws.onmessage = (m) => { const x = JSON.parse(m.data); if (x.id && pending.has(x.id)) { pending.get(x.id)(x.result); pending.delete(x.id); } };
        const send = (method, params = {}) => new Promise((res) => { const mid = ++idc; pending.set(mid, res); ws.send(JSON.stringify({ id: mid, method, params })); });
        await send('Runtime.enable');
        return {
          send,
          eval: async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r?.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text }; return r?.result?.value; },
          close: () => { try { ws.close(); } catch {} },
        };
      }
    } catch {}
    await delay(300);
  }
  return null;
}

const hostPort = await freePort();
const guestPort = await freePort();
const isolated = createIsolatedAppData('verify-embed-see-control', {
  trustedFolders: [root, path.dirname(exe)],
});

const child = spawn(exe, [`--remote-debugging-port=${hostPort}`, isolated.launchArg], { cwd: path.dirname(exe), windowsHide: false, stdio: ['ignore', 'pipe', 'pipe'] });
const childIdentity = captureProcessIdentity(child.pid);
let exitCode = 1; const results = {}; let host, guest, embedId;
try {
  host = await cdpClient(hostPort, (t) => /index\.html/.test(t.url || ''));
  if (!host) throw new Error('host renderer not ready');
  if (!(await host.eval('!!window.api?.embed?.screenshot'))) throw new Error('embed see/control API missing');
  await delay(1200);
  await host.eval(`(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/open browser/i.test(x.getAttribute('title')||'')); if(b) b.click(); })()`);
  await delay(1500);

                                                                
  console.log('Embedding Apex-in-Apex (guest debug port', guestPort + ')...');
  const open = await host.eval(`(async()=>{ try { return await window.api.embed.open({ target: ${JSON.stringify(exe)}, args: ['--remote-debugging-port=${guestPort}'] }); } catch(e){ return {ok:false,error:String(e)}; } })()`);
  console.log('  open →', JSON.stringify(open));
  if (!open?.ok || !open.id) throw new Error('embed.open failed');
  embedId = open.id;
  await delay(3500);                                          

                     
  const shot = await host.eval(`(async()=>{ const r=await window.api.embed.screenshot(${JSON.stringify(embedId)}); return {ok:r.ok,w:r.w,h:r.h,dataUrl:r.dataUrl,error:r.error}; })()`);
  const st = pngStats(shot?.dataUrl);
                                                                                      
                                                                    
  results.A = !!(shot?.ok && shot.w > 200 && shot.h > 200 && st.bytes > 25000 && st.distinct > 200);
  console.log(`A. SEE — screenshot ok=${shot?.ok} ${shot?.w}x${shot?.h} pngBytes=${st.bytes} distinct=${st.distinct} → ${results.A ? 'PASS' : 'FAIL'}`);

                                                     
  guest = await cdpClient(guestPort, (t) => /index\.html/.test(t.url || ''), 20000);
  if (!guest) { console.log('   (guest CDP not reachable — cannot verify B/C)'); results.B = false; results.C = false; }
  else {
    await guest.eval(`(()=>{
      const d=document.createElement('div'); d.id='__et';
      d.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#1b1b1b';
      d.innerHTML='<input id="__ei" style="position:absolute;left:120px;top:260px;width:640px;height:140px;font-size:28px;padding:8px"><div id="__lg" style="position:absolute;left:120px;top:120px;color:#0f0;font:20px monospace">noclick</div>';
      document.body.appendChild(d);
      window.__clicks=[]; window.__keys=[];
      d.addEventListener('click',e=>{ window.__clicks.push({x:e.clientX,y:e.clientY}); document.getElementById('__lg').textContent='click '+e.clientX+','+e.clientY; });
      document.addEventListener('keydown',e=>window.__keys.push(e.key),true);
      return true;
    })()`);
    await delay(400);

                                                                                    
                                                                                         
                                                                                        
                                                 
    const dpr = (await guest.eval('window.devicePixelRatio')) || 1;
    const csx = 440, csy = 330;                                                         
    const tx = Math.round(csx * dpr), ty = Math.round(csy * dpr);
    const clk = await host.eval(`(async()=>{ try { return await window.api.embed.click({ id:${JSON.stringify(embedId)}, x:${tx}, y:${ty} }); } catch(e){ return {ok:false,error:String(e)}; } })()`);
    await delay(500);
    const clicks = await guest.eval('JSON.stringify(window.__clicks||[])');
    let arr = []; try { arr = JSON.parse(clicks); } catch {}
    const near = arr.find((c) => Math.abs(c.x - csx) <= 16 && Math.abs(c.y - csy) <= 16);
    results.B = !!(clk?.ok && near);
    console.log(`B. CLICK — embed.click(${tx},${ty}) [dpr=${dpr} → expect DOM ~(${csx},${csy})] ok=${clk?.ok}; guest DOM clicks=${clicks} → ${results.B ? 'PASS' : 'FAIL'}${near ? '' : ' (no DOM click near target)'}`);

                                                                                
    const activeBefore = await guest.eval(`(document.activeElement||{}).id`);
    await host.eval(`(async()=>{ return await window.api.embed.type({ id:${JSON.stringify(embedId)}, text:'hello' }); })()`);
    await delay(400);
    const v1 = await guest.eval(`(document.getElementById('__ei')||{}).value`);
    const keys = await guest.eval('JSON.stringify(window.__keys||[])');
    const activeAfter = await guest.eval(`(document.activeElement||{}).id`);
    await host.eval(`(async()=>{ return await window.api.embed.key({ id:${JSON.stringify(embedId)}, vk:0x08 }); })()`);             
    await delay(400);
    const v2 = await guest.eval(`(document.getElementById('__ei')||{}).value`);
    results.C = v1 === 'hello' && v2 === 'hell';
    console.log(`   [diag] activeElement before=${activeBefore} after=${activeAfter} guestKeys=${keys}`);
    console.log(`C. TYPE+KEY — after type="${v1}", after Backspace="${v2}" → ${results.C ? 'PASS' : 'FAIL'}`);
  }

  await host.eval(`window.api.embed.close(${JSON.stringify(embedId)})`);
  exitCode = (results.A && results.B && results.C) ? 0 : 1;
  console.log(exitCode === 0 ? '\nALL PASS — agent can SEE + CONTROL embedded apps (verified via guest Chromium DOM)' : '\nFAILURES: ' + JSON.stringify(results));
} catch (e) {
  console.error('ERROR:', e.message);
} finally {
  try { if (embedId && host) await host.eval(`window.api.embed.close(${JSON.stringify(embedId)})`); } catch {}
  try { guest?.close(); } catch {}
  try { host?.close(); } catch {}
  try { if (childIdentity) killOwnedProcessTree(childIdentity); } catch {}
  try { isolated.cleanup(); } catch {}

  await delay(400);
  process.exit(exitCode);
}
