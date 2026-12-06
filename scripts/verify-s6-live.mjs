                                                                                           
                                                                                          
                                                                                            
                                                                                      
                                                                                           
                                                                                   
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = String((process.argv.includes('--port') && process.argv[process.argv.indexOf('--port') + 1]) || '9351');
const DEV_EXE = path.join(root, 'release', 'dev', 'Apex Dev-win32-x64', 'Apex Dev.exe');
const log = (...a) => console.log('[s6-live]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function killTree(pid) { try { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' }); } catch {} }

function seed() {
  const ud = path.join(os.tmpdir(), `apex-smoke-s6-${Date.now()}`);
  fs.mkdirSync(ud, { recursive: true });
  const now = Date.now();
  const big = Array.from({ length: 600 }, (_, i) => ({ id: `bm${i}`, role: i % 2 ? 'assistant' : 'user', content: `big message number ${i}`, ts: now - (600 - i) * 1000 }));
  const small = Array.from({ length: 6 }, (_, i) => ({ id: `sm${i}`, role: i % 2 ? 'assistant' : 'user', content: `small message ${i}`, ts: now - (6 - i) * 1000 }));
  const mk = (id, title, msgs) => ({ id, cliSessionId: 'cli_' + id, cwd: root, originCwd: root, title, titleSource: 'auto', model: 'claude-opus-4-8', provider: 'claude', effort: 'high', permissionMode: 'default', isArchived: false, toolsEnabled: true, messages: msgs, createdAt: now - 86400000, updatedAt: now - 60000, lastActivityAt: now - 60000 });
  fs.writeFileSync(path.join(ud, 'store.json'), JSON.stringify({ sessions: [mk('s6big', 'Big session', big), mk('s6small', 'Small session', small)], activeId: 's6small' }, null, 2));
  fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ onboardingDismissed: true }, null, 2));
  return ud;
}

async function cdp(port) {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    try { const list = await (await fetch(`http://localhost:${port}/json`)).json(); page = list.find((t) => t.type === 'page' && t.url.includes('index.html')); } catch {}
    if (!page) await sleep(500);
  }
  if (!page) throw new Error('CDP page never appeared on ' + port);
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map(); const consoleErrors = [];
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws error')); });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { const cb = pending.get(msg.id); pending.delete(msg.id); cb(msg.result); }
    else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') consoleErrors.push((msg.params.args || []).map((a) => a.value || a.description || '').join(' '));
  };
  const send = (method, params = {}, t = 8000) => new Promise((r) => { const mid = ++id; const to = setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); r(null); } }, t); pending.set(mid, (v) => { clearTimeout(to); r(v); }); ws.send(JSON.stringify({ id: mid, method, params })); });
  await send('Runtime.enable');
  return { send, consoleErrors, close: () => { try { ws.close(); } catch {} } };
}

async function main() {
  if (!fs.existsSync(DEV_EXE)) { console.error('[s6-live] dev exe missing - run `npm run package:dev` first'); process.exit(2); }
  const ud = seed();
  log('seeded 600-msg sandbox:', ud);
  const child = spawn(DEV_EXE, [`--remote-debugging-port=${PORT}`, '--no-first-run'], { detached: true, stdio: 'ignore', env: { ...process.env, APEX_TEST_BACKGROUND: '1', APEX_USER_DATA_DIR: ud } });
  let fails = 0; const ok = (c, m) => { if (!c) { console.error('  FAIL: ' + m); fails++; } else console.log('  ok: ' + m); };
  try {
    const c = await cdp(PORT);
    await sleep(2000);
    const evalJs = async (expr) => { const r = await c.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r?.result?.value; };

                                                                  
    const jsonlExists = fs.existsSync(path.join(ud, 'sessions', 's6big.jsonl'));
    ok(jsonlExists, 'boot migrated the big session to per-session JSONL');

                                                                        
    const got = await evalJs(`(async () => { const s = await window.api.store.get(); const b = s.sessions.find(x=>x.id==='s6big'); const sm = s.sessions.find(x=>x.id==='s6small'); return { bLen: b?.messages.length, bStart: b?.msgWindowStart, bTotal: b?.msgTotal, bFirst: b?.messages[0]?.id, bLast: b?.messages[b.messages.length-1]?.id, smLen: sm?.messages.length, smStart: sm?.msgWindowStart||0 }; })()`);
    ok(got && got.bLen === 500, `store:get windowed big session to 500 (got ${got?.bLen})`);
    ok(got && got.bStart === 100, `msgWindowStart == 100 (got ${got?.bStart})`);
    ok(got && got.bTotal === 600, `msgTotal == 600 (got ${got?.bTotal})`);
    ok(got && got.bFirst === 'bm100' && got.bLast === 'bm599', `window is the NEWEST 500 (bm100..bm599, got ${got?.bFirst}..${got?.bLast})`);
    ok(got && got.smLen === 6 && got.smStart === 0, `small session untouched (6 msgs, windowStart 0)`);

                                                                 
    const older = await evalJs(`(async () => { const r = await window.api.store.hydrateOlder('s6big', 100, 100); return { n: r.messages.length, start: r.startIndex, first: r.messages[0]?.id, last: r.messages[r.messages.length-1]?.id }; })()`);
    ok(older && older.n === 100 && older.start === 0, `hydrateOlder(100,100) -> 100 msgs, startIndex 0 (got n=${older?.n} start=${older?.start})`);
    ok(older && older.first === 'bm0' && older.last === 'bm99', `older slice is bm0..bm99 (got ${older?.first}..${older?.last})`);

                                                           
    const full = await evalJs(`(async () => { const r = await window.api.store.getFullMessages('s6big'); return { n: r.messages.length, first: r.messages[0]?.id, last: r.messages[r.messages.length-1]?.id }; })()`);
    ok(full && full.n === 600 && full.first === 'bm0' && full.last === 'bm599', `getFullMessages -> all 600 in order (got n=${full?.n})`);

                                                                                      
    const rendered = await evalJs(`(() => { const el=[...document.querySelectorAll('button')].find(b=>/Load \\d+ earlier/.test(b.textContent||'')); return { hasLoadEarlier: !!el, label: el?.textContent?.trim()||null }; })()`);
                                                                                         
                                                                                             
                                                                                                  
    log('  (soft) load-earlier affordance:', JSON.stringify(rendered));

    const errCount = c.consoleErrors.length;
    ok(errCount === 0, `boot console-error clean (got ${errCount}${errCount ? ': ' + c.consoleErrors.slice(0,3).join(' | ') : ''})`);
    c.close();
    killTree(child.pid);
    console.log(fails ? `\nverify-s6-live: FAIL (${fails})` : '\nverify-s6-live: OK - windowing pipeline works live end-to-end');
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch {}
    process.exit(fails ? 1 : 0);
  } catch (e) {
    console.error('[s6-live] ERROR', e && e.stack || e);
    killTree(child.pid);
    try { fs.rmSync(ud, { recursive: true, force: true }); } catch {}
    process.exit(1);
  }
}
main();
