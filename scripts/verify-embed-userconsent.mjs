                                                                
                                                                                
                                                                                    
                                                                                       
                                                                                     
                                                                     
                                                                        
                                                                                      
                                                                      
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
const target = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'charmap.exe');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer(); s.unref(); s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
                                                         
function parentOf(hwndDec) {
  const ps = `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public class Q {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern IntPtr GetParent(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static string T(IntPtr h){int n=GetWindowTextLength(h); if(n<=0) return ""; var sb=new StringBuilder(n+1); GetWindowText(h,sb,sb.Capacity); return sb.ToString();}
}
"@
try { [Q]::SetProcessDpiAwarenessContext([IntPtr](-4)) | Out-Null } catch {}
$h=[IntPtr][int64]${hwndDec}
$p=[Q]::GetParent($h)
$t=[Q]::T($p) -replace '"',''
$vis=[Q]::IsWindowVisible($h)
Write-Output ('{"parent":' + $p.ToInt64() + ',"parentTitle":"' + $t + '","visible":' + ($vis.ToString().ToLower()) + '}')
`;
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { encoding: 'utf8' });
  const line = (r.stdout || '').split('\n').map((s) => s.trim()).find((s) => s.startsWith('{'));
  try { return JSON.parse(line); } catch { return { parent: 0 }; }
}

                                                                                  
                                                                                      
const isolated = createIsolatedAppData('verify-embed-userconsent', {
                                                                                  
  trustedFolders: [root],
});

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
  await delay(1500);

                                                                                
  console.log('1. embed.open(charmap) WITHOUT userConsent (untrusted → must be rejected):');
  const denied = await evalJs(ws, `(async()=>{ try { return await window.api.embed.open({ target: ${JSON.stringify(target)} }); } catch(e){ return { ok:false, error:String(e) }; } })()`);
  console.log('   →', JSON.stringify(denied));
  const rejectedOk = denied && denied.ok === false && /trusted/i.test(denied.error || '');
  console.log('   trust gate held:', rejectedOk ? 'PASS' : 'FAIL');

                                                                                        
  console.log('2. embed.open(charmap) WITH userConsent (consent → must embed):');
  const open = await evalJs(ws, `(async()=>{ try { return await window.api.embed.open({ target: ${JSON.stringify(target)}, userConsent: true }); } catch(e){ return { ok:false, error:String(e) }; } })()`);
  console.log('   →', JSON.stringify(open));
  const openedOk = !!(open && open.ok && open.hwnd);
  embedId = open?.id || '';
  let reparentedOk = false;
  if (openedOk) {
    await delay(1500);
    const p = parentOf(open.hwnd);
    reparentedOk = p.parent && Number(p.parent) !== 0 && /apex/i.test(p.parentTitle || '');
    console.log('   reparented into Apex:', reparentedOk ? 'PASS' : 'FAIL', JSON.stringify(p));
  } else {
    console.log('   embed failed: FAIL');
  }

  if (embedId) { await evalJs(ws, `window.api.embed.close(${JSON.stringify(embedId)})`); }
  exitCode = (rejectedOk && openedOk && reparentedOk) ? 0 : 1;
  console.log(exitCode === 0 ? '\nALL PASS — folder-button consent path: trust gate holds, consent embeds' : '\nFAILURES');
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
