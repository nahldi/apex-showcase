                                                                                    
                                                                                    
                                                                                    
                                                                                      
                                                                                     
                                                                                    
                                                                                         
                                                                                    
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
function ps(script) {
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { encoding: 'utf8' });
  const line = (r.stdout || '').split('\n').map((s) => s.trim()).find((s) => s.startsWith('{'));
  try { return JSON.parse(line); } catch { return {}; }
}
                                                                                   
const PRE = `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class Q {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ScreenToClient(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] public static extern IntPtr SetParent(IntPtr c, IntPtr p);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(POINT p);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  public struct RECT { public int L,T,R,B; }
  public struct POINT { public int x,y; }
  public static string T(IntPtr h){int n=GetWindowTextLength(h); if(n<=0) return ""; var sb=new StringBuilder(n+1); GetWindowText(h,sb,sb.Capacity); return sb.ToString();}
}
"@
try { [Q]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch {}
`;
function info(hwnd) {
  return ps(`${PRE}
$h=[IntPtr][int64]${hwnd}; $p=[Q]::GetParent($h)
$r=New-Object Q+RECT; [void][Q]::GetWindowRect($h,[ref]$r)
$pt=New-Object Q+POINT; $pt.x=$r.L; $pt.y=$r.T; if($p -ne [IntPtr]::Zero){[void][Q]::ScreenToClient($p,[ref]$pt)}
$t=[Q]::T($p) -replace '"',''
Write-Output ('{"parent":'+$p.ToInt64()+',"parentTitle":"'+$t+'","visible":'+([Q]::IsWindowVisible($h).ToString().ToLower())+',"sx":'+$r.L+',"sy":'+$r.T+',"w":'+($r.R-$r.L)+',"h":'+($r.B-$r.T)+',"cx":'+$pt.x+',"cy":'+$pt.y+'}')`);
}
                                                                                     
                                                                                             
function driftAndRead(hwnd, cx, cy, w, h) {
  return ps(`${PRE}
$h=[IntPtr][int64]${hwnd}; $p=[Q]::GetParent($h)
[void][Q]::SetWindowPos($h,[IntPtr]::Zero,${cx},${cy},${w},${h},0x10)
$r=New-Object Q+RECT; [void][Q]::GetWindowRect($h,[ref]$r)
$pt=New-Object Q+POINT; $pt.x=$r.L; $pt.y=$r.T; if($p -ne [IntPtr]::Zero){[void][Q]::ScreenToClient($p,[ref]$pt)}
Write-Output ('{"cx":'+$pt.x+',"cy":'+$pt.y+'}')`);
}
                                                                                          
function escapeAndRead(hwnd) {
  return ps(`${PRE}
$h=[IntPtr][int64]${hwnd}; [void][Q]::SetParent($h,[IntPtr]::Zero); [void][Q]::SetWindowPos($h,[IntPtr]::Zero,60,60,800,600,0x10)
$p=[Q]::GetParent($h)
Write-Output ('{"parent":'+$p.ToInt64()+'}')`);
}
function foreground(hwnd) {
  ps(`${PRE}
$h=[IntPtr][int64]${hwnd}; [void][Q]::SetForegroundWindow($h); Write-Output '{"ok":true}'`);
}
                                                                                   
                                                                                        
                                                                                   
function hitTestWalk(x, y, guestHwnd) {
  return ps(`${PRE}
$pt=New-Object Q+POINT; $pt.x=${Math.round(x)}; $pt.y=${Math.round(y)}
$h=[Q]::WindowFromPoint($pt); $pidv=0; [void][Q]::GetWindowThreadProcessId($h,[ref]$pidv)
$found=$false; $cur=$h; $depth=0
while($cur -ne [IntPtr]::Zero -and $depth -lt 24){ if($cur.ToInt64() -eq ${guestHwnd}){$found=$true;break}; $cur=[Q]::GetParent($cur); $depth++ }
Write-Output ('{"hwnd":'+$h.ToInt64()+',"pid":'+$pidv+',"inGuest":'+($found.ToString().ToLower())+'}')`);
}

const isolated = createIsolatedAppData('verify-embed-input', {
  trustedFolders: [root, path.dirname(exe)],
});

const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`, isolated.launchArg], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
const hostPid = child.pid;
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

  console.log('embed.open(Apex) — same-exe proactive isolate:');
  const open = await evalJs(ws, `(async()=>{ try { return await window.api.embed.open({ target: ${JSON.stringify(exe)} }); } catch(e){ return { ok:false, error:String(e) }; } })()`);
  console.log('   →', JSON.stringify(open));
  if (!open || !open.ok || !open.hwnd) throw new Error('embed.open failed: ' + JSON.stringify(open));
  embedId = open.id;
  const guestPid = open.pid;
  await delay(2500);                                                      

  const base = info(open.hwnd);
  const host = base.parent;
  console.log('   baseline:', JSON.stringify(base), 'hostPid=', hostPid, 'guestPid=', guestPid);

                                                                                        
                                                                  
  const drift = driftAndRead(open.hwnd, base.cx + 260, base.cy + 190, base.w, base.h);
  const drifted = Math.abs(drift.cx - base.cx) > 100;
  await delay(1700);
  const back = info(open.hwnd);
  const snapped = Math.abs(back.cx - base.cx) < 16 && Math.abs(back.cy - base.cy) < 16;
  const A = drifted && snapped;
  console.log(`A. DRIFT snap-back: ${A ? 'PASS' : 'FAIL'} (drifted=${drifted} cx ${base.cx}->${drift.cx}; snappedBack=${snapped} ->${back.cx})`);

                                                                                    
  const esc = escapeAndRead(open.hwnd);
  const escaped = Number(esc.parent) !== Number(host);
  await delay(1800);
  const adopt = info(open.hwnd);
  const readopted = Number(adopt.parent) === Number(host);
  const B = escaped && readopted;
  console.log(`B. ESCAPE re-adoption: ${B ? 'PASS' : 'FAIL'} (escaped=${escaped} parent ${host}->${esc.parent}; readopted=${readopted} ->${adopt.parent})`);

                                                                                          
                                                                                      
                                                                             
  await delay(600);
  let cur = info(open.hwnd);
  let C = false, hit = {};
  for (let attempt = 0; attempt < 3 && !C; attempt++) {
    foreground(host); await delay(400);
    cur = info(open.hwnd);
    const cx = cur.sx + Math.round(cur.w / 2), cy = cur.sy + Math.round(cur.h / 2);
    hit = hitTestWalk(cx, cy, open.hwnd);
    C = !!hit.inGuest && Number(hit.pid) !== Number(hostPid);
    if (!C) await delay(500);
  }
  console.log(`C. clicks route to guest (hit window is inside guest subtree): ${C ? 'PASS' : 'FAIL'} (inGuest=${hit.inGuest} hitPid=${hit.pid} guestPid=${guestPid} hostPid=${hostPid})`);

  await evalJs(ws, `window.api.embed.close(${JSON.stringify(embedId)})`);
  exitCode = (A && B && C) ? 0 : 1;
  console.log(exitCode === 0 ? '\nALL PASS — embed drift/escape recovery + clicks reach the guest' : '\nFAILURES');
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
