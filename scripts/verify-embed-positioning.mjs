                                                                            
                                                                                   
                                                           
                                                                                       
                                                               
                                                                                     
                                                                                      
                                                                              
                                                                            
                                                                         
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
                                                                                  
function guestRect(hwndDec) {
  const ps = `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class Q {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public struct RECT { public int L,T,R,B; }
  public static string T(IntPtr h){int n=GetWindowTextLength(h); if(n<=0) return ""; var sb=new StringBuilder(n+1); GetWindowText(h,sb,sb.Capacity); return sb.ToString();}
}
"@
try { [Q]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch {}
$h=[IntPtr][int64]${hwndDec}
$p=[Q]::GetParent($h)
$t=[Q]::T($p) -replace '"',''
$vis=[Q]::IsWindowVisible($h)
$r=New-Object Q+RECT
[void][Q]::GetWindowRect($h,[ref]$r)
Write-Output ('{"parent":' + $p.ToInt64() + ',"parentTitle":"' + $t + '","visible":' + ($vis.ToString().ToLower()) + ',"w":'+($r.R-$r.L)+',"h":'+($r.B-$r.T)+'}')
`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8' });
  const line = (r.stdout || '').split('\n').map((s) => s.trim()).find((s) => s.startsWith('{'));
  try { return JSON.parse(line); } catch { return { parent: 0, w: 0, h: 0 }; }
}

const isolated = createIsolatedAppData('verify-embed-positioning', {
  trustedFolders: [root, path.dirname(exe)],
});

const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`, isolated.launchArg], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const childIdentity = captureProcessIdentity(child.pid);
let id = 0; const pending = new Map();
const connect = (url) => new Promise((resolve, reject) => { const ws = new WebSocket(url); ws.onopen = () => resolve(ws); ws.onerror = () => reject(new Error('ws error')); });
const send = (ws, method, params = {}) => new Promise((resolve) => { const mid = ++id; pending.set(mid, resolve); ws.send(JSON.stringify({ id: mid, method, params })); });
const evalJs = async (ws, expression) => {
  const r = await send(ws, 'Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r?.exceptionDetails) return { __err: r.exceptionDetails.exception?.description || r.exceptionDetails.text };
  return r?.result?.value;
};

let ws; let exitCode = 1; let embedId = '';
try {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const cand = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (cand) {
        const probe = await connect(cand.webSocketDebuggerUrl);
        probe.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
        await send(probe, 'Runtime.enable');
        if (await evalJs(probe, '!!window.api && !!window.api.embed')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('host renderer (with embed API) not ready');
  await delay(1500);

                                                      
  await evalJs(ws, `(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/open browser/i.test(x.getAttribute('title')||'') || (x.textContent||'').trim()==='Browser'); if(b) b.click(); })()`);
  await delay(2000);

  console.log('1. embed.open(Apex) WITHOUT bounds (pickAndOpen-style, same-exe → proactive isolate):');
  const open = await evalJs(ws, `(async()=>{ try { return await window.api.embed.open({ target: ${JSON.stringify(exe)} }); } catch(e){ return { ok:false, error:String(e) }; } })()`);
  console.log('   →', JSON.stringify(open));
  if (!open || !open.ok || !open.hwnd) throw new Error('embed.open failed: ' + JSON.stringify(open));
  embedId = open.id;

                                                                                       
  let survived = true;
  let lastRect = null;
  for (let i = 0; i < 4; i++) {
    await delay(1500);
    const g = guestRect(open.hwnd);
    lastRect = g;
    const ok = g.parent && Number(g.parent) !== 0 && /apex/i.test(g.parentTitle || '') && g.visible;
    if (!ok) { survived = false; break; }
  }
  console.log('2. guest SURVIVED reparented+visible across 6s (no flash-then-gone):', survived ? 'PASS' : 'FAIL', JSON.stringify(lastRect));

                                                                                 
                                                                                          
  const want = await evalJs(ws, `(()=>{ const body=document.querySelector('.embed-host__body'); if(!body) return null; const r=body.getBoundingClientRect(); const dpr=window.devicePixelRatio||1; return { w: Math.round(r.width*dpr), h: Math.round(r.height*dpr), dpr }; })()`);
  const hasHost = !!want;
  console.log('3. EmbedHost mounted (store populated by embed:opened + stayed):', hasHost ? 'PASS' : 'FAIL');
  let sizeOk = false;
  if (hasHost && lastRect) {
    const dw = Math.abs(lastRect.w - want.w), dh = Math.abs(lastRect.h - want.h);
    const tol = 0.06;                                                                  
    sizeOk = dw <= want.w * tol && dh <= want.h * tol;
    console.log(`4. guest DPI-correct size (matches body ±6%): ${sizeOk ? 'PASS' : 'FAIL'} guest=${lastRect.w}x${lastRect.h} body=${want.w}x${want.h} dpr=${want.dpr} (Δ ${dw},${dh})`);
  } else {
    console.log('4. guest DPI-correct size: FAIL (no host/rect)');
  }

  await evalJs(ws, `window.api.embed.close(${JSON.stringify(embedId)})`);
  exitCode = (survived && hasHost && sizeOk) ? 0 : 1;
  console.log(exitCode === 0 ? '\nALL PASS — embed survives + DPI-correct positioning' : '\nFAILURES');
} catch (e) {
  console.error('ERROR:', e.message);
} finally {
  try { if (embedId && ws) await evalJs(ws, `window.api.embed.close(${JSON.stringify(embedId)})`); } catch {}
  try { ws?.close(); } catch {}
  try { if (childIdentity) killOwnedProcessTree(childIdentity); } catch {}
  try { isolated.cleanup(); } catch {}

  await delay(400);
  process.exit(exitCode);
}
