                                                                               
                                                                                  
                                                                                   
                                                                                   
                                                                                    
                                                                                
import { spawn, spawnSync } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const channel = channelConfig('dev');
const exe = executablePath(root, channel, 'win32', 'x64');

                                                                                   
                                                            
try {
  const udDir = path.join(process.env.APPDATA || '', channel.userDataName || 'Apex Dev');
  fs.mkdirSync(udDir, { recursive: true });
  const sf = path.join(udDir, 'settings.json');
  let s = {};
  try { s = JSON.parse(fs.readFileSync(sf, 'utf8')); } catch {}
  const tf = new Set([...(s.trustedFolders || []), root, path.dirname(exe)]);
  s.trustedFolders = [...tf];
  fs.writeFileSync(sf, JSON.stringify(s, null, 2));
  console.log('0. seeded trusted folders (root + dev exe dir)');
} catch (e) { console.log('0. trust seed warning:', e.message); }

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

  console.log('1. embedding APEX INTO APEX (separateUserData):', exe);
  const open = await evalJs(ws, `(async()=>{ try { return await window.api.embed.open({ target: ${JSON.stringify(exe)}, separateUserData: true, bounds: { x: 60, y: 110, w: 900, h: 600, dpr: window.devicePixelRatio||1 } }); } catch(e){ return { ok:false, error:String(e) }; } })()`);
  console.log('   →', JSON.stringify(open));
  if (!open || !open.ok || !open.hwnd) throw new Error('embed.open(Apex) failed: ' + JSON.stringify(open));
  embedId = open.id;

  await delay(1200);
  const pinfo = parentInfo(open.hwnd);
  console.log('2. guest(2nd Apex) parent info:', JSON.stringify(pinfo));
  const reparented = pinfo.parent && Number(pinfo.parent) !== 0 && /apex/i.test(pinfo.parentTitle || '');
  console.log('   2nd Apex reparented INTO host Apex window:', reparented ? 'PASS' : 'FAIL');

  const list = await evalJs(ws, `window.api.embed.list()`);
  const listed = Array.isArray(list) && list.some((e) => e.id === embedId);
  console.log('3. embed:list shows the embedded Apex:', listed ? 'PASS' : 'FAIL', JSON.stringify(list));

  const sb = await evalJs(ws, `window.api.embed.setBounds({ id: ${JSON.stringify(embedId)}, x: 80, y: 130, w: 760, h: 520, dpr: window.devicePixelRatio||1 })`);
  console.log('4. setBounds:', sb && sb.ok ? 'PASS' : 'FAIL', JSON.stringify(sb));

  await evalJs(ws, `window.api.embed.close(${JSON.stringify(embedId)})`);
  await delay(800);
  const after = parentInfo(open.hwnd);
  const tornDown = !after.parent || Number(after.parent) === 0;
  console.log('5. close → 2nd Apex detached from host:', tornDown ? 'PASS' : 'FAIL', JSON.stringify(after));

  exitCode = (reparented && listed && sb && sb.ok && tornDown) ? 0 : 1;
  console.log(exitCode === 0 ? '\nALL PASS — Apex-in-Apex embedding verified' : '\nFAILURES');
} catch (e) {
  console.error('ERROR:', e.message);
} finally {
  try { if (embedId && ws) await evalJs(ws, `window.api.embed.close(${JSON.stringify(embedId)})`); } catch {}
  try { ws?.close(); } catch {}
  try { child.kill(); } catch {}
                                                                                    
                                                        
  try { spawnSync('taskkill', ['/F', '/IM', 'Apex Dev.exe', '/T'], { stdio: 'ignore' }); } catch {}
  await delay(400);
  process.exit(exitCode);
}
