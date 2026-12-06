                                                                                  
                                                                                
                                                                                  
                                                                                   
                                                                                
                                                                                 
                                                                                    
                                                                         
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
function parentInfo(hwndDec) {
  const ps = `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class Q {
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static string T(IntPtr h){int n=GetWindowTextLength(h); if(n<=0) return ""; var sb=new StringBuilder(n+1); GetWindowText(h,sb,sb.Capacity); return sb.ToString();}
}
"@
$h=[IntPtr][int64]${hwndDec}
$p=[Q]::GetParent($h)
$t=[Q]::T($p) -replace '"',''
Write-Output ('{"parent":' + $p.ToInt64() + ',"parentTitle":"' + $t + '"}')
`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8' });
  const line = (r.stdout || '').split('\n').map((s) => s.trim()).find((s) => s.startsWith('{'));
  try { return JSON.parse(line); } catch { return { parent: 0, parentTitle: '', raw: r.stdout, err: r.stderr }; }
}

                                                                                 
const isolated = createIsolatedAppData('verify-embed-autoisolate', {
  trustedFolders: [root, path.dirname(exe)],
});
console.log('0. isolated trusted folders');

const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`, isolated.launchArg], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, APEX_TEST_BACKGROUND: '1' } });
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
      const candidate = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (candidate) {
        const probe = await connect(candidate.webSocketDebuggerUrl);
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

                                                                                  
                                                                     
  await evalJs(ws, `window.__embedOpened = []; (window.api.embed.onOpened||(()=>{}))((info)=>{ try{ window.__embedOpened.push(info); }catch(e){} });`);

  console.log('1. embed.open(Apex) WITHOUT separateUserData (auto-isolate must kick in):', exe);
                                                                                    
                                                                               
  const open = await evalJs(ws, `(async()=>{ try { return await window.api.embed.open({ target: ${JSON.stringify(exe)}, bounds: { x: 60, y: 110, w: 880, h: 580, dpr: window.devicePixelRatio||1 } }); } catch(e){ return { ok:false, error:String(e) }; } })()`);
  console.log('   →', JSON.stringify(open));
  if (!open || !open.ok || !open.hwnd) throw new Error('auto-isolate embed failed (single-instance not auto-handled): ' + JSON.stringify(open));
  embedId = open.id;

  await delay(1200);
  const pinfo = parentInfo(open.hwnd);
  console.log('2. guest parent info:', JSON.stringify(pinfo));
  const reparented = pinfo.parent && Number(pinfo.parent) !== 0 && /apex/i.test(pinfo.parentTitle || '');
  console.log('   reparented INTO host Apex window (via auto-isolate):', reparented ? 'PASS' : 'FAIL');

  const opened = await evalJs(ws, `window.__embedOpened || []`);
  const emitOk = Array.isArray(opened) && opened.some((e) => e && e.id === embedId);
  console.log('3. embed:opened emit populated the store (uniform path):', emitOk ? 'PASS' : 'FAIL', JSON.stringify(opened));

  await evalJs(ws, `window.api.embed.close(${JSON.stringify(embedId)})`);
  await delay(800);
  const after = parentInfo(open.hwnd);
  const tornDown = !after.parent || Number(after.parent) === 0;
  console.log('4. close → detached:', tornDown ? 'PASS' : 'FAIL', JSON.stringify(after));

  exitCode = (reparented && emitOk && tornDown) ? 0 : 1;
  console.log(exitCode === 0 ? '\nALL PASS — embed auto-isolate retry + uniform emit verified' : '\nFAILURES');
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
