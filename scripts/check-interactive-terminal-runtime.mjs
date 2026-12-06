#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs, { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path, { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1));
const phaseArg = process.argv.findIndex((arg) => arg === '--phase');
                                                                               
                                                                                  
                                                                                
const phase = phaseArg >= 0 ? process.argv[phaseArg + 1] : 'all';
const portArg = process.argv.findIndex((arg) => arg === '--cdp-port');
const port = portArg >= 0 ? Number(process.argv[portArg + 1]) : 0;
const asarArg = process.argv.findIndex((arg) => arg === '--asar');
const asarPath = asarArg >= 0 ? resolve(process.argv[asarArg + 1] || '') : '';
const LIVE_PHASES = ['same-pid', 'attach-roundtrip', 'cwd-guard', 'hidden-window', 'lifecycle', 'flood'];
const VALID_PHASES = new Set(['all', 'package-size', ...LIVE_PHASES]);
const TEN_MIB = 10 * 1024 * 1024;
                                                                                
                                                                              
                                                               
const FLOOD_LINES = 22_000;
const FLOOD_PAYLOAD_CHARS = 480;
const MAX_MAIN_LOOP_P95_MS = 100;

const die = (message) => { console.error(`check-interactive-terminal-runtime: FAIL: ${message}`); process.exit(1); };
if (!VALID_PHASES.has(phase)) die(`use --phase ${[...VALID_PHASES].join('|')}`);

if (phase === 'all') {
  if (process.env.APEX_TERMINAL_RUNTIME !== '1') {
    die(`live phases UNVERIFIED (${LIVE_PHASES.join(', ')}): set APEX_TERMINAL_RUNTIME=1`);
  }
  if (process.env.APEX_TERMINAL_FLOOD !== '1') {
    die('live flood phase UNVERIFIED: set APEX_TERMINAL_FLOOD=1');
  }
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    die(`live phases UNVERIFIED (${LIVE_PHASES.join(', ')}): provide --cdp-port for hidden Apex Dev`);
  }
  const script = fileURLToPath(import.meta.url);
  const run = (selected, extra = []) => {
    try {
      execFileSync(process.execPath, [script, '--phase', selected, ...extra], {
        cwd: process.cwd(),
        env: process.env,
        encoding: 'utf8',
        stdio: 'inherit',
        timeout: selected === 'flood' ? 180_000 : 60_000,
        windowsHide: true,
      });
    } catch (error) {
      die(`aggregate phase ${selected} failed: ${error?.message || error}`);
    }
  };
  run('package-size', asarPath ? ['--asar', asarPath] : []);
  for (const selected of LIVE_PHASES) run(selected, ['--cdp-port', String(port)]);
  console.log(`check-interactive-terminal-runtime: PASS all phases=${LIVE_PHASES.length + 1}`);
  process.exit(0);
}

function directoryBytes(path) {
  const stat = lstatSync(path);
  if (!stat.isDirectory()) return stat.size;
  let total = 0;
  for (const entry of readdirSync(path)) total += directoryBytes(join(path, entry));
  return total;
}

if (phase === 'package-size') {
  const packageSource = readFileSync(join(root, 'scripts', 'package.mjs'), 'utf8').replace(/\r\n/g, '\n');
  const filterStart = packageSource.indexOf('const RUNTIME_DEPS = [');
  const packagePathsMarker = 'const RUNTIME_PACKAGE_PATHS = runtimeDependencyClosure();';
  const packagePathsStart = packageSource.indexOf(packagePathsMarker, filterStart);
  const packagePathsEnd = packageSource.indexOf('\n', packagePathsStart) + 1;
  const ignoreStart = packageSource.indexOf('function ignore(', packagePathsEnd);
  const ignoreEnd = packageSource.indexOf('\nfunction iconForPlatform', ignoreStart);
  if (filterStart < 0 || packagePathsStart < filterStart || packagePathsEnd <= packagePathsStart || ignoreStart < packagePathsEnd || ignoreEnd <= ignoreStart) die('cannot extract the executable package dependency closure and filter');
  let packageFilter;
  try {
    packageFilter = new Function('fs', 'path', 'root', `${packageSource.slice(filterStart, packagePathsEnd)}\n${packageSource.slice(ignoreStart, ignoreEnd)}\nreturn { RUNTIME_DEPS, RUNTIME_PACKAGE_PATHS, ignore };`)(fs, path, root);
  } catch (error) {
    die(`package dependency closure/filter fixture failed to load: ${error?.message || error}`);
  }
  const terminalPackages = ['@xterm/headless', '@xterm/addon-serialize'];
  for (const dependency of terminalPackages) {
    if (!packageFilter.RUNTIME_DEPS.includes(dependency)) die(`packager RUNTIME_DEPS omits ${dependency}`);
    for (const fixturePath of [`node_modules/${dependency}/package.json`, `/node_modules/${dependency}/lib/index.js`]) {
      if (packageFilter.ignore(fixturePath) !== false) die(`packager filter prunes ${fixturePath}`);
    }
  }
  const packages = [
    join(root, 'node_modules', '@xterm', 'headless'),
    join(root, 'node_modules', '@xterm', 'addon-serialize'),
  ];
  let bytes = 0;
  try { for (const path of packages) bytes += directoryBytes(path); }
  catch (error) { die(`dependency payload unavailable: ${error?.message || error}`); }
  if (bytes > 3 * 1024 * 1024) die(`attributable dependency bytes ${bytes} exceed 3145728`);
  let packaged = 'fixture';
  if (asarPath) {
    let entries;
    try {
      const { listPackage } = await import('@electron/asar');
      entries = listPackage(asarPath, { isPack: false }).map((entry) => String(entry).replace(/\\/g, '/'));
    } catch (error) {
      die(`cannot inspect packaged asar ${asarPath}: ${error?.message || error}`);
    }
    for (const dependency of terminalPackages) {
      const prefix = `/node_modules/${dependency}/`;
      if (!entries.some((entry) => entry.startsWith(prefix))) die(`packaged asar omits ${dependency}`);
    }
    packaged = asarPath;
  }
  console.log(`check-interactive-terminal-runtime: PASS package-size bytes=${bytes} limit=3145728 inclusion=${packaged}`);
  process.exit(0);
}

if (process.env.APEX_TERMINAL_RUNTIME !== '1') {
  die('set APEX_TERMINAL_RUNTIME=1 to authorize live terminal probes against an existing hidden Apex Dev');
}
if (!Number.isInteger(port) || port < 1024 || port > 65535) die('provide --cdp-port for an already-running hidden Apex Dev');
if (phase === 'flood' && process.env.APEX_TERMINAL_FLOOD !== '1') die('flood additionally requires APEX_TERMINAL_FLOOD=1');

const pages = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const page = pages.find((item) => item.type === 'page' && item.webSocketDebuggerUrl);
if (!page) die(`no renderer page on CDP port ${port}`);
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});
let rpcId = 0;
const pending = new Map();
socket.addEventListener('message', (event) => {
  const message = JSON.parse(String(event.data));
  if (!message.id || !pending.has(message.id)) return;
  const { resolve, reject } = pending.get(message.id);
  pending.delete(message.id);
  if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
});
const rpc = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++rpcId;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async (expression) => {
  const result = await rpc('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || 'renderer evaluation failed');
  return result.result?.value;
};
const api = async (method, args = []) => evaluate(`(async()=>JSON.stringify(await window.api.terminal.${method}(...${JSON.stringify(args)})))()`)
  .then((value) => JSON.parse(value));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const countText = (value, needle) => String(value || '').split(needle).length - 1;
const psDecoded = (value) => {
  const encoded = Buffer.from(value, 'utf8').toString('base64');
  return `[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${encoded}'))`;
};
const comparablePath = (value) => resolve(String(value || '')).toLowerCase();
const processExists = (pid) => {
  try {
    const output = execFileSync('powershell.exe', ['-NoProfile', '-Command', `if (Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue) { 'yes' } else { 'no' }`], { encoding: 'utf8', windowsHide: true });
    return output.trim() === 'yes';
  } catch { return false; }
};
const mainWindowHandle = (pid) => {
  const output = execFileSync('powershell.exe', ['-NoProfile', '-Command', `$p=Get-Process -Id ${Number(pid)} -ErrorAction Stop; [int64]$p.MainWindowHandle`], { encoding: 'utf8', windowsHide: true });
  return Number(output.trim());
};
const create = () => api('create', [{
  shell: 'powershell',
  name: `runtime-${phase}-${Date.now()}`,
  ...(phase === 'cwd-guard' ? { cwd: root } : {}),
  ...(phase === 'flood' ? { cols: 500, rows: 40 } : {}),
}]);
const close = (id) => api('close', [id]).catch(() => null);
const captureKey = `__apexTerminalProbe_${Date.now()}_${Math.random().toString(36).slice(2)}`;
const installCapture = (id) => evaluate(`(() => {
  const key = ${JSON.stringify(captureKey)};
  const prior = window[key];
  try { prior?.off?.(); } catch {}
  const chunked = ${phase === 'flood' ? 'true' : 'false'};
  const state = { raw: '', chunks: [], tail: '', rawBytes: 0, events: [], latencies: [], sampling: false, sampler: null, off: null };
  state.off = window.api.terminal.onData((event) => {
    if (event?.id !== ${JSON.stringify(id)}) return;
    const text = String(event.data || '');
    if (chunked) {
      state.chunks.push(text);
      state.tail = (state.tail + text).slice(-4096);
    } else {
      state.raw += text;
    }
    state.rawBytes += new TextEncoder().encode(text).byteLength;
    state.events.push({ seq: Number(event.seq) });
  });
  window[key] = state;
  return true;
})()`);
const resetCapture = () => evaluate(`(() => {
  const state = window[${JSON.stringify(captureKey)}];
  if (!state) return false;
  state.raw = '';
  state.chunks = [];
  state.tail = '';
  state.rawBytes = 0;
  state.events = [];
  state.latencies = [];
  return true;
})()`);
const captureSummary = (needle = '') => evaluate(`(() => {
  const state = window[${JSON.stringify(captureKey)}];
  if (!state) return null;
  return {
    found: ${JSON.stringify(needle)} ? (state.tail || state.raw).includes(${JSON.stringify(needle)}) : true,
    rawBytes: state.rawBytes,
    eventCount: state.events.length,
    sampleCount: state.latencies.length,
  };
})()`);
const startLatencySampler = () => evaluate(`(() => {
  const state = window[${JSON.stringify(captureKey)}];
  if (!state || state.sampling) return false;
  state.sampling = true;
  state.sampler = (async () => {
    let expected = performance.now() + 20;
    while (state.sampling) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      const woke = performance.now();
      const drift = Math.max(0, woke - expected);
      const started = performance.now();
      await window.api.terminal.list();
      state.latencies.push(drift + (performance.now() - started));
      expected = woke + 20;
    }
  })();
  return true;
})()`);
const stopLatencySampler = () => evaluate(`(async () => {
  const state = window[${JSON.stringify(captureKey)}];
  if (!state) return false;
  state.sampling = false;
  try { await state.sampler; } catch {}
  return true;
})()`);
const disposeCapture = () => evaluate(`(() => {
  const key = ${JSON.stringify(captureKey)};
  const state = window[key];
  if (!state) return false;
  state.sampling = false;
  try { state.off?.(); } catch {}
  delete window[key];
  return true;
})()`).catch(() => null);
const waitForCapture = async (needle, timeoutMs, minimumSamples = 0) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const summary = await captureSummary(needle);
    if (summary?.found && summary.sampleCount >= minimumSamples) return summary;
    await sleep(50);
  }
  throw new Error(`captured stream never contained ${needle}`);
};
const waitSnapshot = async (id, needle, timeoutMs = 10_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const attached = await api('attach', [id]);
    if (String(attached?.snapshotAnsi || '').includes(needle)) return attached;
    await api('detach', [id]).catch(() => null);
    await sleep(100);
  }
  throw new Error(`snapshot never contained ${needle}`);
};

let terminalId = '';
try {
  const created = await create();
  const terminal = created?.terminal || created;
  terminalId = terminal?.id || '';
  if (!terminalId || !Number.isInteger(terminal?.pid)) throw new Error('create did not return terminal id and pid');

  if (phase === 'same-pid') {
    const listed = await api('list');
    const same = listed.find((item) => item.id === terminalId);
    const attached = await api('attach', [terminalId]);
    if (same?.pid !== terminal.pid || attached?.terminal?.pid !== terminal.pid) throw new Error('list/attach do not report one shared pid');
  } else if (phase === 'attach-roundtrip') {
    const first = `APEX_ATTACH_FIRST_${Date.now()}`;
    const second = `APEX_ATTACH_SECOND_${Date.now()}`;
    await installCapture(terminalId);
    await api('input', [terminalId, `Write-Output (${psDecoded(first)})\r`]);
    const initial = await waitSnapshot(terminalId, first);
    if (countText(initial.snapshotAnsi, first) !== 1) throw new Error('late snapshot duplicated or lost the first marker');
    const snapshotSeq = Number(initial.snapshotSeq);
    await resetCapture();
    await api('input', [terminalId, `Write-Output (${psDecoded(second)})\r`]);
    await waitForCapture(second, 10_000);
    const live = await evaluate(`(() => {
      const state = window[${JSON.stringify(captureKey)}];
      const seqs = state.events.map((event) => event.seq);
      return {
        markerCount: state.raw.split(${JSON.stringify(second)}).length - 1,
        seqs,
        strictlyIncreasing: seqs.every((seq, index) => index === 0 || seq > seqs[index - 1]),
      };
    })()`);
    if (live.markerCount !== 1 || !live.strictlyIncreasing || live.seqs.some((seq) => seq <= snapshotSeq)) {
      throw new Error(`snapshot/event boundary duplicated or reordered output: ${JSON.stringify(live)}`);
    }
    await api('detach', [terminalId]);
    const reattached = await api('attach', [terminalId]);
    if (countText(reattached.snapshotAnsi, first) !== 1 || countText(reattached.snapshotAnsi, second) !== 1) {
      throw new Error('reattach snapshot is not exact-once for both markers');
    }
    const maxLiveSeq = live.seqs.length ? Math.max(...live.seqs) : snapshotSeq;
    if (Number(reattached.snapshotSeq) < maxLiveSeq) throw new Error('reattach snapshot sequence trails delivered live output');
  } else if (phase === 'cwd-guard') {
    const outside = dirname(dirname(dirname(root)));
    const marker = `APEX_CWD_OUTSIDE_${Date.now()}`;
    await api('input', [terminalId, `Set-Location (${psDecoded(outside)});Write-Output (${psDecoded(marker)})\r`]);
    await waitSnapshot(terminalId, marker);
    const listed = await api('list');
    const approvedCwd = String(listed.find((item) => item.id === terminalId)?.cwd || '');
    if (comparablePath(approvedCwd) !== comparablePath(root)) throw new Error(`shell output changed immutable approved cwd: ${approvedCwd}`);
  } else if (phase === 'hidden-window') {
    if (mainWindowHandle(terminal.pid) !== 0) throw new Error(`terminal pid ${terminal.pid} owns a visible native window`);
  } else if (phase === 'lifecycle') {
    await close(terminalId);
    terminalId = '';
    for (let i = 0; i < 30 && processExists(terminal.pid); i += 1) await sleep(100);
    if (processExists(terminal.pid)) throw new Error(`terminal pid ${terminal.pid} survived close`);
  } else if (phase === 'flood') {
    const startMarker = `APEX_FLOOD_START_${Date.now()}`;
    const endMarker = `APEX_FLOOD_END_${Date.now()}`;
    await api('attach', [terminalId]);
    await installCapture(terminalId);
    await startLatencySampler();
    const command = `$start=${psDecoded(startMarker)};$end=${psDecoded(endMarker)};Write-Output $start;$p='x'*${FLOOD_PAYLOAD_CHARS};0..${FLOOD_LINES - 1}|ForEach-Object{Write-Output (('{0:D5}:' -f $_)+$p)};Write-Output $end\r`;
    await api('input', [terminalId, command]);
    await waitForCapture(endMarker, 120_000, 20);
    await stopLatencySampler();
    const result = await evaluate(`(() => {
      const state = window[${JSON.stringify(captureKey)}];
      const raw = state.chunks.length ? state.chunks.join('') : state.raw;
      const start = ${JSON.stringify(startMarker)};
      const end = ${JSON.stringify(endMarker)};
      const from = raw.indexOf(start);
      const to = raw.indexOf(end, from + start.length);
      const body = from >= 0 && to > from ? raw.slice(from + start.length, to) : '';
      const lines = body.split(/\\r?\\n/).filter((line) => /^\\d{5}:/.test(line));
      const ordered = lines.length === ${FLOOD_LINES} && lines.every((line, index) => line === String(index).padStart(5, '0') + ':' + 'x'.repeat(${FLOOD_PAYLOAD_CHARS}));
      const payloadBytes = new TextEncoder().encode(lines.join('\\r\\n') + (lines.length ? '\\r\\n' : '')).byteLength;
      const seqs = state.events.map((event) => event.seq);
      const seqOrdered = seqs.every((seq, index) => index === 0 || seq > seqs[index - 1]);
      const latencies = [...state.latencies].sort((a, b) => a - b);
      const p95 = latencies.length ? latencies[Math.max(0, Math.ceil(latencies.length * 0.95) - 1)] : Infinity;
      return { lineCount: lines.length, payloadBytes, ordered, seqOrdered, p95, samples: latencies.length };
    })()`);
    if (!result.ordered || !result.seqOrdered || result.payloadBytes < TEN_MIB) {
      throw new Error(`10 MB stream lost, duplicated, or reordered output: ${JSON.stringify(result)}`);
    }
    if (!Number.isFinite(result.p95) || result.p95 >= MAX_MAIN_LOOP_P95_MS) {
      throw new Error(`main-loop p95 ${Math.round(result.p95)}ms exceeds ${MAX_MAIN_LOOP_P95_MS}ms: ${JSON.stringify(result)}`);
    }
  }
  console.log(`check-interactive-terminal-runtime: PASS ${phase} id=${terminalId || 'closed'} pid=${terminal.pid}`);
} catch (error) {
  die(`${phase}: ${error?.stack || error}`);
} finally {
  await disposeCapture();
  if (terminalId) await close(terminalId);
  socket.close();
}
