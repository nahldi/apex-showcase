                                                                               
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { captureProcessIdentity, killOwnedProcessTree } from './lib/owned-process.mjs';

const sourcePath = path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\//, '')), '..', 'electron', 'appEmbed.ts');
const source = fs.readFileSync(sourcePath, 'utf8');
const match = source.match(/const HELPER_SCRIPT = String\.raw`([\s\S]*?)`;/);
if (!match) throw new Error('could not extract HELPER_SCRIPT from appEmbed.ts');
const scriptPath = path.join(os.tmpdir(), `apex-embed-verify-${process.pid}-${Date.now()}.ps1`);
fs.writeFileSync(scriptPath, match[1], 'utf8');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let helper;
let helperIdentity;
let targetProcess;
let targetIdentity;
let buffer = '';
const queue = [];
let readyResolve;
const ready = new Promise((resolve) => { readyResolve = resolve; });

function send(command, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    if (!helper || helper.exitCode !== null) return reject(new Error('embed helper is not running'));
    const timer = setTimeout(() => {
      const index = queue.findIndex((item) => item.resolve === resolve);
      if (index >= 0) queue.splice(index, 1);
      reject(new Error(`embed helper command timed out: ${command.split(' ')[0]}`));
    }, timeoutMs);
    queue.push({
      resolve,
      finish: (value) => { clearTimeout(timer); resolve(value); },
    });
    helper.stdin.write(command + '\n');
  });
}

try {
  helper = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], {
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  helperIdentity = await captureProcessIdentity(helper.pid);
  if (!helperIdentity) throw new Error('could not capture ownership of embed helper');

  helper.stdout.setEncoding('utf8');
  helper.stdout.on('data', (data) => {
    buffer += data;
    let newline;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newline).replace(/\r$/, '').trim();
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      if (line === 'READY') { readyResolve(true); continue; }
      if (line[0] !== '{') continue;
      const pending = queue.shift();
      if (!pending) continue;
      try { pending.finish(JSON.parse(line)); } catch { pending.finish({ ok: false, error: line }); }
    }
  });
  helper.stderr.on('data', (data) => process.stderr.write(String(data)));

  const didReady = await Promise.race([ready, sleep(8000).then(() => false)]);
  if (!didReady) throw new Error('embed helper did not become ready');
  console.log('1. helper READY: PASS');

  const win32 = process.env.SystemRoot ? path.join(process.env.SystemRoot, 'System32') : 'C:\\Windows\\System32';
  const target = process.env.EMBED_TARGET || path.join(win32, 'mspaint.exe');
  targetProcess = spawn(target, [], { detached: true, stdio: 'ignore' });
  targetIdentity = await captureProcessIdentity(targetProcess.pid);
  if (!targetIdentity) throw new Error('could not capture ownership of embed target');
  console.log(`2. launched ${target} pid=${targetProcess.pid}`);
  await sleep(1500);

  let hwnd = '';
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const result = await send('find ' + targetProcess.pid);
    if (result.ok && result.hwnd && String(result.hwnd) !== '0') {
      hwnd = String(result.hwnd);
      console.log(`3. find by pid: PASS hwnd=${hwnd}`);
      break;
    }
    await sleep(200);
  }
  if (!hwnd) throw new Error('find by pid failed');

  const alive = await send('alive ' + hwnd);
  if (!alive.ok || !alive.alive) throw new Error('alive probe failed');
  console.log('4. alive: PASS');

  const reparent = await send('reparent ' + hwnd + ' 0');
  if (!reparent.ok || !reparent.style) throw new Error('reparent/style probe failed');
  console.log('5. reparent/style: PASS');

  const moved = await send('move ' + hwnd + ' 100 100 500 400');
  if (!moved.ok) throw new Error('move probe failed');
  console.log('6. move: PASS');

  const restored = await send('restore ' + hwnd + ' ' + reparent.style);
  if (!restored.ok) throw new Error('restore probe failed');
  console.log('7. restore: PASS');
} catch (error) {
  console.error('verify-embed-bridge: FAIL - ' + (error?.message || error));
  process.exitCode = 1;
} finally {
  try { if (helper?.exitCode === null) await send('quit', 1500); } catch {}
  if (targetIdentity) await killOwnedProcessTree(targetIdentity);
  if (helperIdentity) await killOwnedProcessTree(helperIdentity);
  try { fs.unlinkSync(scriptPath); } catch {}
}

if (!process.exitCode) console.log('verify-embed-bridge: OK');
