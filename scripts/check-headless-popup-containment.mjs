import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const root = process.cwd();
const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');

function between(source, startMark, endMark) {
  const start = source.indexOf(startMark);
  const end = source.indexOf(endMark, start + startMark.length);
  assert.notEqual(start, -1, `missing ${startMark}`);
  assert.notEqual(end, -1, `missing ${endMark}`);
  return source.slice(start + startMark.length, end);
}

function functionSource(source, name) {
  const functionStart = source.indexOf(`function ${name}(`);
  assert.notEqual(functionStart, -1, `missing function ${name}`);
  const start = source.slice(Math.max(0, functionStart - 6), functionStart) === 'async '
    ? functionStart - 6
    : functionStart;
  const brace = source.indexOf('{', start);
  let depth = 0;
  for (let i = brace; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  assert.fail(`unbalanced function ${name}`);
}

const containment = between(main, '// HEADLESS_POPUP_CONTAINMENT_START', '// HEADLESS_POPUP_CONTAINMENT_END');
const factory = functionSource(main, 'makeHeadlessTabWindow');
const prune = functionSource(main, 'pruneHeadlessSlot');
const active = functionSource(main, 'headlessActiveWin');
const openTab = functionSource(main, 'headlessOpenTab');
const snapshot = between(main, 'function activityBrowserTargetSnapshot', 'function broadcastActivityBrowserTargets');

for (const [re, message] of [
  [/show:\s*false/, 'factory must start hidden'],
  [/skipTaskbar:\s*true/, 'factory must never create a taskbar item'],
  [/autoHideMenuBar:\s*true/, 'factory must suppress the native menu'],
  [/installHeadlessPopupContainment\(backgroundWindow, meta\)/, 'factory must install containment before navigation'],
]) assert.match(factory, re, message);
for (const [re, message] of [
  [/setWindowOpenHandler/, 'hidden webContents must own a popup policy'],
  [/action:\s*'deny'/, 'native popup creation must always be denied'],
  [/queueHeadlessPopupHandoff/, 'safe http(s) popup must be handed to the hidden pool'],
  [/\.on\('show'/, 'show attempts must be quarantined'],
  [/\.on\('focus'/, 'focus attempts must be quarantined'],
  [/\.hide\(\)/, 'quarantine must hide synchronously'],
  [/\.destroy\(\)/, 'a surfaced target must be destroyed, never reported as hidden'],
  [/removeMenu\(\)|setMenu\(null\)/, 'native menu must be removed'],
  [/emitUnmanagedWorkerWarning/, 'blocked/surfaced popup must emit activity warning'],
  [/HEADLESS_POPUP_PENDING_GLOBAL_CAP/, 'popup handoff must have a hard global pending cap'],
  [/HEADLESS_POPUP_PENDING_PER_SLOT_CAP/, 'popup handoff must have a hard per-slot pending cap'],
  [/HEADLESS_TAB_GLOBAL_CAP/, 'headless pools must have a hard global window cap'],
  [/HEADLESS_TAB_PER_SLOT_CAP/, 'headless pools must have a hard per-slot window cap'],
  [/HEADLESS_POPUP_TAB_GLOBAL_CAP/, 'popup handoffs must have a tighter global window cap'],
  [/HEADLESS_POPUP_TAB_PER_SLOT_CAP/, 'popup handoffs must have a tighter per-slot window cap'],
  [/HEADLESS_POPUP_RATE_WINDOW_MS/, 'popup handoff must have a bounded rate window'],
  [/headlessPopupRecentUrls/, 'popup handoff must dedupe repeated URLs'],
  [/finally\s*\{[\s\S]*?releaseHeadlessPopupReservation/, 'every accepted popup reservation must release counters in finally'],
]) assert.match(containment, re, message);
assert.ok(containment.includes('/^https?:\\/\\//i'), 'only http(s) popup URLs may be handed off');
for (const [re, message] of [
  [/headlessCapacityReason/, 'headlessOpenTab must reject before creating an over-cap BrowserWindow'],
]) assert.match(openTab, re, message);
assert.match(prune, /requireHeadlessWindowContained/, 'slot prune must quarantine visible targets before resolving them');
assert.match(active, /requireHeadlessWindowContained/, 'active target resolution must assert hidden truth');
assert.match(snapshot, /requireHeadlessWindowContained/, 'activity snapshot must never report a surfaced target as hidden');

const compiled = ts.transpileModule(`${containment}\n${factory}\n${prune}\n${openTab}`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  fileName: 'headless-popup-production.ts',
}).outputText;

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-headless-popup-'));
const profile = path.join(tempRoot, 'profile');
const runtime = path.join(tempRoot, 'runtime.cjs');
const runtimeSource = String.raw`
const { app, BrowserWindow } = require('electron');
const { createServer } = require('node:http');
const { execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');

if (process.env.APEX_TEST_BACKGROUND !== '1') throw new Error('background test marker missing');
const BROWSER_PARTITION = 'persist:apex-headless-popup-guard';
const BACKGROUND_BROWSER_ARG = '--apex-background-browser';
const headlessBrowsers = new Map();
const tracked = new Set();
const warnings = [];
const activityRevealedWindows = new WeakSet();
const managedBrowserRouteRuntime = null;
function installBackgroundBrowserPageState() {}
function installHeadlessConnectionTracking() {}
function registerIpcWindowRole() {}
function applyPhoneViewToWebContents() { return { applied: true }; }
function registerActivityBrowserTarget(win, _meta) { tracked.add(win.webContents.id); return 'browser-' + win.webContents.id; }
function scheduleActivityBrowserSnapshot() {}
function scheduleBgTabsMirror() {}
function emitAgentBrowserActivity() {}
function emitUnmanagedWorkerWarning(value) { warnings.push(value); }
function getActingAgent() { return null; }
function actingAgentLabel() { return 'test-agent'; }
function headlessBrowserKey(sessionId) { return sessionId || '__global__'; }
function isInAppNavigable(url) { return /^https?:\/\//i.test(String(url || '')); }
function ensureHeadlessBrowserSlot(sessionId, width, height, opts) {
  const key = headlessBrowserKey(sessionId);
  let slot = headlessBrowsers.get(key);
  if (!slot) {
    slot = { tabs: [], activeIndex: 0, sessionId: sessionId || '', width: width || 800, height: height || 600, auto: !!(opts && opts.auto) };
    headlessBrowsers.set(key, slot);
  }
  return slot;
}
${compiled}

function delay(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
async function waitFor(fn, timeout = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return; await delay(25); }
  throw new Error('waitFor timeout');
}
function win32VisibleCount() {
  if (process.platform !== 'win32') return BrowserWindow.getAllWindows().filter((w) => w.isVisible()).length;
  const script = [
    "Add-Type @'",
    'using System;',
    'using System.Runtime.InteropServices;',
    'public static class ApexVisibleWindows {',
    '  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);',
    '  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc cb, IntPtr lp);',
    '  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hWnd);',
    '  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);',
    '  public static int Count(uint wanted) {',
    '    int count = 0;',
    '    EnumWindows((h, l) => { uint pid; GetWindowThreadProcessId(h, out pid); if (pid == wanted && IsWindowVisible(h)) count++; return true; }, IntPtr.Zero);',
    '    return count;',
    '  }',
    '}',
    "'@",
    '[ApexVisibleWindows]::Count(' + process.pid + ')',
  ].join('\n');
  return Number(execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim());
}

let server;
app.whenReady().then(async () => {
  server = createServer((req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<!doctype html><title>hidden-test</title><body>ok</body>');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const base = 'http://127.0.0.1:' + port;
  const meta = { kind: 'headless', sessionId: 'popup-guard', createdAt: Date.now() };
  const slot = { tabs: [], activeIndex: 0, sessionId: 'popup-guard', width: 800, height: 600, auto: false };
  headlessBrowsers.set('popup-guard', slot);

  const rootWin = makeHeadlessTabWindow(800, 600, meta);
  slot.tabs.push({ win: rootWin, createdAt: Date.now(), url: base });
  await rootWin.loadURL(base);
  assert.equal(rootWin.isVisible(), false);
  assert.equal(rootWin.isMenuBarVisible(), false);
  const initialCount = BrowserWindow.getAllWindows().length;
  const initialVisible = win32VisibleCount();
  assert.equal(initialVisible, 0, 'Win32 must see zero visible top-level test windows');

  // Blocked scheme + page focus cannot create or surface an OS child.
  await rootWin.webContents.executeJavaScript("(() => { const p = window.open('mailto:blocked@example.invalid', '_blank'); try { p && p.focus(); } catch {} window.focus(); return true; })()");
  await delay(150);
  assert.equal(BrowserWindow.getAllWindows().length, initialCount, 'denied popup created a native BrowserWindow');
  assert.equal(rootWin.isVisible(), false, 'page focus surfaced hidden target');
  assert.equal(win32VisibleCount(), 0, 'blocked popup surfaced a Win32 top-level window');

  // Safe popup is denied as an OS child, then appears exactly once in the
  // registered hidden pool via the queued handoff.
  await rootWin.webContents.executeJavaScript("window.open('" + base + "/popup', '_blank'); true");
  await waitFor(() => {
    if (slot.tabs.length !== 2) return false;
    try { return /\/popup$/.test(slot.tabs[1].win.webContents.getURL()); } catch { return false; }
  });
  assert.equal(BrowserWindow.getAllWindows().length, initialCount + 1, 'safe popup must create exactly one tracked hidden pool target');
  assert.equal(tracked.size, 2, 'every hidden target must be registered');
  assert.ok(slot.tabs.every((tab) => !tab.win.isDestroyed() && !tab.win.isVisible()), 'routed target surfaced');
  assert.match(slot.tabs[1].win.webContents.getURL(), /\/popup$/);
  assert.equal(win32VisibleCount(), 0, 'safe handoff surfaced a Win32 top-level window');

  // Flood the exact production queue synchronously. URL dedupe, pending/rate
  // reservations, and the per-slot/global BrowserWindow caps must bound work
  // before any setImmediate callback can allocate a renderer.
  const duplicateAccepted = Array.from({ length: 40 }, () => queueHeadlessPopupHandoff(meta, base + '/dedupe'))
    .filter(Boolean).length;
  assert.equal(duplicateAccepted, 1, 'same popup URL must have one accepted handoff inside the dedupe window');
  for (let i = 0; i < 200; i += 1) queueHeadlessPopupHandoff(meta, base + '/slot-flood/' + i);
  assert.ok(headlessPopupPendingGlobal <= HEADLESS_POPUP_PENDING_GLOBAL_CAP, 'global pending queue exceeded its cap');
  assert.ok((headlessPopupPendingBySlot.get('popup-guard') || 0) <= HEADLESS_POPUP_PENDING_PER_SLOT_CAP, 'slot pending queue exceeded its cap');
  await waitFor(() => headlessPopupPendingGlobal === 0, 10_000);
  assert.equal(headlessPopupPendingBySlot.size, 0, 'pending per-slot counters leaked after completion');
  assert.ok(slot.tabs.length <= HEADLESS_POPUP_TAB_PER_SLOT_CAP, 'popup flood exceeded per-slot BrowserWindow cap');

  for (let i = 0; i < 200; i += 1) {
    const floodMeta = { kind: 'headless', sessionId: 'global-flood-' + (i % 32), createdAt: Date.now() };
    queueHeadlessPopupHandoff(floodMeta, base + '/global-flood/' + i);
  }
  assert.ok(headlessPopupPendingGlobal <= HEADLESS_POPUP_PENDING_GLOBAL_CAP, 'global flood overfilled pending queue');
  await waitFor(() => headlessPopupPendingGlobal === 0, 10_000);
  const maxWindows = BrowserWindow.getAllWindows().length;
  assert.ok(maxWindows <= HEADLESS_POPUP_TAB_GLOBAL_CAP, 'popup flood exceeded global BrowserWindow cap');
  assert.ok(headlessBrowsers.size <= HEADLESS_POPUP_TAB_GLOBAL_CAP, 'rejected popup flood leaked empty slots');
  assert.ok([...headlessBrowsers.values()].every((candidate) => candidate.tabs.length <= HEADLESS_POPUP_TAB_PER_SLOT_CAP), 'a popup slot exceeded its hard tab cap');
  assert.equal(win32VisibleCount(), 0, 'popup flood surfaced a Win32 top-level window');

  // Defensive counter reconciliation: even an injected drift cannot underflow
  // or leave the global count inconsistent with the per-slot source of truth.
  headlessPopupPendingGlobal = 0;
  headlessPopupPendingBySlot.set('drift-test', 1);
  releaseHeadlessPopupReservation({ slotKey: 'drift-test', dedupeKey: 'drift-test' }, meta);
  assert.equal(headlessPopupPendingGlobal, 0, 'drift repair left a phantom global reservation');
  assert.equal(headlessPopupPendingBySlot.has('drift-test'), false, 'drift repair leaked a slot counter');

  // A native show/focus attempt quarantines the compromised target. A fresh
  // factory replacement remains hidden and usable.
  try { rootWin.show(); } catch {}
  try { rootWin.focus(); } catch {}
  await waitFor(() => rootWin.isDestroyed());
  assert.ok(warnings.length >= 2, 'blocked scheme and surfaced target must emit activity warnings');
  const replacement = makeHeadlessTabWindow(800, 600, meta);
  slot.tabs = slot.tabs.filter((tab) => !tab.win.isDestroyed());
  slot.tabs.push({ win: replacement, createdAt: Date.now(), url: '' });
  assert.equal(replacement.isVisible(), false);
  assert.equal(replacement.isMenuBarVisible(), false);
  assert.equal(win32VisibleCount(), 0, 'replacement surfaced a Win32 top-level window');

  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch {} }
  await new Promise((resolve) => server.close(resolve));
  console.log(JSON.stringify({ ok: true, initialCount, routedCount: slot.tabs.length, maxWindows, duplicateAccepted, pendingFinal: headlessPopupPendingGlobal, warnings: warnings.length, win32Visible: 0 }));
  app.quit();
}).catch((error) => {
  console.error(error && error.stack || error);
  try { if (server) server.close(); } catch {}
  for (const w of BrowserWindow.getAllWindows()) { try { w.destroy(); } catch {} }
  app.exit(1);
});
`;
fs.writeFileSync(runtime, runtimeSource, 'utf8');

const electronPath = require('electron');
const child = spawn(electronPath, [runtime, `--user-data-dir=${profile}`, '--no-first-run'], {
  cwd: root,
  windowsHide: true,
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, APEX_TEST_BACKGROUND: '1', ELECTRON_ENABLE_LOGGING: '0' },
});
let stdout = ''; let stderr = '';
child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
let timedOut = false;
const timer = setTimeout(() => {
  timedOut = true;
  try {
    if (process.platform === 'win32') execFileSync('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { windowsHide: true, stdio: 'ignore' });
    else child.kill('SIGKILL');
  } catch {}
}, 40_000);
const exitCode = await new Promise((resolve) => child.once('exit', (code) => resolve(code)));
clearTimeout(timer);
for (let attempt = 0; attempt < 8 && fs.existsSync(tempRoot); attempt += 1) {
  try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch {}
  if (fs.existsSync(tempRoot)) await new Promise((resolve) => setTimeout(resolve, 125));
}
assert.equal(timedOut, false, `isolated Electron runtime timed out\n${stderr}`);
assert.equal(exitCode, 0, `isolated Electron runtime failed\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
const receiptLine = stdout.trim().split(/\r?\n/).find((line) => line.startsWith('{') && line.includes('"ok":true'));
assert.ok(receiptLine, `missing runtime receipt\n${stdout}`);
const receipt = JSON.parse(receiptLine);
assert.equal(receipt.win32Visible, 0);
assert.equal(fs.existsSync(tempRoot), false, 'throwaway Electron profile was not removed');
console.log(`check-headless-popup-containment: PASS (${JSON.stringify(receipt)})`);
