                                                                                    
                                                                                   
                                                                                 
                                                                               
                                                                
import { execFileSync, spawn } from 'node:child_process';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelConfig, executablePath } from './channel-config.mjs';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const channel = channelConfig('dev');
const exe = executablePath(root, channel, 'win32', 'x64');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const fixtureDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-video-fixture-'));
const fixturePath = path.join(fixtureDir, 'deterministic.mp4');

                                                                                        
let b64;
try {
  execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=black:s=32x32:r=2',
    '-t', '1', '-an', '-c:v', 'mpeg4', '-pix_fmt', 'yuv420p',
    '-fflags', '+bitexact', '-flags:v', '+bitexact', '-map_metadata', '-1',
    '-y', fixturePath,
  ], { cwd: fixtureDir, stdio: 'ignore', windowsHide: true, timeout: 20_000 });
  b64 = fs.readFileSync(fixturePath).toString('base64');
} catch (error) {
  try { fs.rmSync(fixtureDir, { recursive: true, force: true }); } catch {}
  throw error;
}

async function freePort() {
  return await new Promise((resolve, reject) => {
    const s = net.createServer(); s.unref(); s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
  });
}
const port = await freePort();
const child = spawn(exe, [`--remote-debugging-port=${port}`], { cwd: path.dirname(exe), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, APEX_TEST_BACKGROUND: '1' } });
const childIdentity = captureProcessIdentity(child.pid);
if (!childIdentity) {
  try { child.kill(); } catch {}
  try { fs.rmSync(fixtureDir, { recursive: true, force: true }); } catch {}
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
      const c = list.find((t) => t.type === 'page' && /index\.html/.test(t.url || ''));
      if (c) {
        const probe = await connect(c.webSocketDebuggerUrl);
        probe.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
        await send(probe, 'Runtime.enable');
        if (await evalJs(probe, '!!(window.api && window.api.attachment && window.api.attachment.videoFramesFromData)')) { ws = probe; break; }
        probe.close();
      }
    } catch {}
    await delay(300);
  }
  if (!ws) throw new Error('renderer/videoFramesFromData not ready');
  await delay(800);

                                                                                 
  await send(ws, 'Runtime.evaluate', { expression: `window.__clip = ${JSON.stringify(b64)};` });
  const res = await evalJs(ws, `window.api.attachment.videoFramesFromData(window.__clip, 'mp4', 4).then(fr => ({ n: (fr||[]).length, mt: (fr&&fr[0]&&fr[0].media_type)||'', len: (fr&&fr[0]&&fr[0].data&&fr[0].data.length)||0 }))`);

  console.log('\n=== VIDEO FRAMES (phone bytes path) E2E ===');
  console.log(JSON.stringify(res));
  const ok = res && res.n >= 1 && res.mt === 'image/jpeg' && res.len > 100;
  console.log(`\nframes returned: ${res && res.n}`);
  console.log(`first is jpeg:   ${res && res.mt === 'image/jpeg'} (${res && res.len} b64 chars)`);
  console.log(`\n=== ${ok ? 'PASS — phone video bytes extracted to real frames' : 'FAIL'} ===`);
  exitCode = ok ? 0 : 1;
} catch (e) {
  console.error('ERROR', e?.message || e);
} finally {
  try {
    if (ws?.readyState === WebSocket.OPEN) {
      await Promise.race([send(ws, 'Browser.close'), delay(1500)]);
    }
  } catch {}
  try { ws?.close(); } catch {}
  await delay(400);
  try { killOwnedProcessTree(childIdentity); } catch (error) {
    console.error('ERROR owned Apex Dev cleanup failed:', error?.message || error);
    exitCode = 1;
  }
  try { fs.rmSync(fixtureDir, { recursive: true, force: true }); } catch {}
  process.exit(exitCode);
}
