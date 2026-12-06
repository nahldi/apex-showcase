                                                                  
                                                                             
                                                                              
                                                
                                                                              
                                                                            
                                                                  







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

                                                                                     
                                                  
function findHostHwnd() {
  const ps = `
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class H {
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc cb, IntPtr p);
  public delegate bool EnumWindowsProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static List<long> hits = new List<long>();
  static string T(IntPtr h){int n=GetWindowTextLength(h); if(n<=0) return ""; var sb=new StringBuilder(n+1); GetWindowText(h,sb,sb.Capacity); return sb.ToString();}
  public static void Run(){ EnumWindows((h,p)=>{ if(IsWindowVisible(h) && GetParent(h)==IntPtr.Zero){ var t=T(h); if(t.IndexOf("Apex Dev",StringComparison.OrdinalIgnoreCase)>=0) hits.Add(h.ToInt64()); } return true; }, IntPtr.Zero); }
}
"@
[H]::Run()
$H::hits | ForEach-Object { Write-Output $_ }
`.replace('$H::hits', '[H]::hits');
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8' });
  const nums = (r.stdout || '').split('\n').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
  return nums[0] || 0;
}

                                                                                      
                                                                                          
function sendKeysOS(text) {
  const ps = `Add-Type -AssemblyName System.Windows.Forms; Start-Sleep -Milliseconds 120; [System.Windows.Forms.SendKeys]::SendWait(${JSON.stringify(text)})`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8' });
}

                                                                                             
function foreground(hwndDec) {
  const ps = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public class F {
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  public static void Run(IntPtr h){ uint fg=GetWindowThreadProcessId(GetForegroundWindow(),IntPtr.Zero); uint me=GetCurrentThreadId(); bool at=(fg!=0&&fg!=me)&&AttachThreadInput(me,fg,true); BringWindowToTop(h); SetForegroundWindow(h); if(at) AttachThreadInput(me,fg,false); }
}
"@
[F]::Run([IntPtr][int64]${hwndDec})
`;
  spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8' });
}

const isolated = createIsolatedAppData('verify-embed-host-focus', {
  trustedFolders: [root, path.dirname(exe)],
});

const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`, isolated.launchArg], { cwd: path.dirname(exe), windowsHide: false, stdio: ['ignore', 'pipe', 'pipe'] });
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
const measureFocus = async (hostHwnd) => { foreground(hostHwnd); await delay(350); return await evalJs(ws, 'document.hasFocus()'); };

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

  const hostHwnd = findHostHwnd();
  console.log('0. host hwnd:', hostHwnd || '(not found)');
  if (!hostHwnd) throw new Error('could not locate host window');

                                                      
  await evalJs(ws, `(()=>{ const b=[...document.querySelectorAll('button')].find(x=>/open browser/i.test(x.getAttribute('title')||'') || (x.textContent||'').trim()==='Browser'); if(b) b.click(); })()`);
  await delay(1500);

  const baseline = await measureFocus(hostHwnd);
  console.log('1. baseline host.hasFocus() (before embed):', baseline);

  console.log('2. embed Apex-in-Apex (no bounds, same-exe → proactive isolate):');
  const open = await evalJs(ws, `(async()=>{ try { return await window.api.embed.open({ target: ${JSON.stringify(exe)} }); } catch(e){ return { ok:false, error:String(e) }; } })()`);
  console.log('   →', JSON.stringify(open));
  if (!open || !open.ok || !open.hwnd) throw new Error('embed.open failed: ' + JSON.stringify(open));
  embedId = open.id;

                                                                                  
  await delay(3000);

                                                                                      
                                                                                       
                                                                                       
                                                                                         
                                                                                       
  foreground(hostHwnd); await delay(400);

                                                                                      
  const afterEmbed = await evalJs(ws, 'document.hasFocus()');
  console.log('3. host.hasFocus() AFTER embed settles (not hijacked):', afterEmbed, afterEmbed === true ? 'PASS' : 'FAIL');

                                                                                    
                                                                                           
                                                                                      
  await evalJs(ws, `window.api.embed.focus(${JSON.stringify(embedId)})`);
  await delay(500);
  const stoleByGuest = await evalJs(ws, 'document.hasFocus()');
  console.log('4. host.hasFocus() after guest takes focus (expect false = sensitive):', stoleByGuest, stoleByGuest === false ? 'PASS' : '(insensitive)');

                                                                                         
                                                                                  
  await evalJs(ws, 'window.api.embed.hostFocus()');
  await delay(500);
  const afterReclaim = await evalJs(ws, 'document.hasFocus()');
  console.log('5. host.hasFocus() AFTER host-click reclaim (THE CORE FIX):', afterReclaim, afterReclaim === true ? 'PASS' : 'FAIL');

  await evalJs(ws, `window.api.embed.close(${JSON.stringify(embedId)})`);
                                                                                  
  exitCode = (afterEmbed === true && afterReclaim === true) ? 0 : 1;
  console.log(exitCode === 0 ? '\nPASS — host stays usable on embed + reclaims keyboard focus on click' : '\nFAIL');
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
