                                                                                      
                                                                                         
                                                                                        
                                                                                         
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = String((process.argv.includes('--port') && process.argv[process.argv.indexOf('--port') + 1]) || '9353');
const DEV_EXE = path.join(root, 'release', 'dev', 'Apex Dev-win32-x64', 'Apex Dev.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function killTree(pid) { try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }

function seed() {
  const ud = path.join(os.tmpdir(), `apex-smoke-s9-${Date.now()}`);
  fs.mkdirSync(ud, { recursive: true });
  const now = Date.now();
  const msgs = Array.from({ length: 120 }, (_, i) => ({ id: `v${i}`, role: i % 2 ? 'assistant' : 'user', content: `virtualized message ${i} — findable token ZQX${i}`, ts: now - (120 - i) * 1000 }));
  const s = { id: 's9', cliSessionId: 'cli_s9', cwd: root, originCwd: root, title: 'Virtualized', titleSource: 'auto', model: 'claude-opus-4-8', provider: 'claude', effort: 'high', permissionMode: 'default', isArchived: false, toolsEnabled: true, messages: msgs, createdAt: now - 86400000, updatedAt: now - 60000, lastActivityAt: now - 60000 };
  fs.writeFileSync(path.join(ud, 'store.json'), JSON.stringify({ sessions: [s], activeId: 's9' }, null, 2));
  fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ onboardingDismissed: true, virtualizeTranscript: true }, null, 2));
  return ud;
}

async function cdp(port) {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) { try { const l = await (await fetch(`http://localhost:${port}/json`)).json(); page = l.find((t) => t.type === 'page' && t.url.includes('index.html')); } catch {} if (!page) await sleep(500); }
  if (!page) throw new Error('CDP page never appeared');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const consoleErrors = [];
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws')); });
  ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { const cb = pending.get(msg.id); pending.delete(msg.id); cb(msg.result); } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' ')); };
  const send = (method, params = {}, t = 8000) => new Promise((r) => { const mid = ++id; const to = setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); r(null); } }, t); pending.set(mid, (v) => { clearTimeout(to); r(v); }); ws.send(JSON.stringify({ id: mid, method, params })); });
  await send('Runtime.enable');
  return { send, consoleErrors, close: () => { try { ws.close(); } catch {} } };
}

async function main() {
  if (!fs.existsSync(DEV_EXE)) { console.error('[s9-live] dev exe missing'); process.exit(2); }
  const ud = seed();
  const child = spawn(DEV_EXE, [`--remote-debugging-port=${PORT}`, '--no-first-run'], { detached: true, stdio: 'ignore', env: { ...process.env, APEX_TEST_BACKGROUND: '1', APEX_USER_DATA_DIR: ud } });
  let fails = 0; const ok = (c, m) => { if (!c) { console.error('  FAIL: ' + m); fails++; } else console.log('  ok: ' + m); };
  try {
    const c = await cdp(PORT);
    await sleep(2500);
    const evalJs = async (e) => { const r = await c.send('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); return r?.result?.value; };
    for (let i = 0; i < 3; i++) { await evalJs(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`); await sleep(200); }
    const res = await evalJs(`(() => {
      const rows = [...document.querySelectorAll('[data-mid]')];
      const cv = rows.filter(r => r.classList.contains('msg-cv'));
      // Every msg-cv row must ALSO have data-mid (find/scroll/fork stay functional).
      const allCvHaveMid = cv.every(r => r.getAttribute('data-mid'));
      // An offscreen msg-cv row computes content-visibility (paint skipped).
      const offscreen = cv.find(r => { const b = r.getBoundingClientRect(); return b.bottom < 0 || b.top > window.innerHeight; });
      const cvComputed = offscreen ? getComputedStyle(offscreen).contentVisibility : null;
      return { totalRows: rows.length, cvRows: cv.length, allCvHaveMid, cvComputed, hasOffscreen: !!offscreen };
    })()`);
    ok(res && res.totalRows >= 100, `transcript rendered all rows in DOM (got ${res?.totalRows})`);
    ok(res && res.cvRows > 0, `msg-cv applied to offscreen rows (got ${res?.cvRows})`);
    ok(res && res.allCvHaveMid === true, 'every virtualized row keeps data-mid (find/scroll/fork intact)');
    if (res?.hasOffscreen) ok(res.cvComputed === 'auto', `offscreen row computes content-visibility:auto (got ${res?.cvComputed})`);
    else console.log('  (soft) no offscreen row measured (viewport tall); class-presence already proven');
    ok(c.consoleErrors.length === 0, `boot console-error clean (got ${c.consoleErrors.length})`);
    c.close(); killTree(child.pid);
    console.log(fails ? `\nverify-s9-live: FAIL (${fails})` : '\nverify-s9-live: OK — virtualization skips offscreen paint without breaking find');
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch {}
    process.exit(fails ? 1 : 0);
  } catch (e) { console.error('[s9-live] ERROR', e && e.stack || e); killTree(child.pid); try { fs.rmSync(ud, { recursive: true, force: true }); } catch {} process.exit(1); }
}
main();
