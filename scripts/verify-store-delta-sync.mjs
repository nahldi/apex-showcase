                                                                                 
                                                                                
                                                                                   
                                                                                       
                                                                        
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = '9341';
const DEV_EXE = path.join(root, 'release', 'dev', 'Apex Dev-win32-x64', 'Apex Dev.exe');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[delta-verify]', ...a);

function seed() {
  const ud = path.join(os.tmpdir(), `apex-smoke-delta-${Date.now()}`);
  fs.mkdirSync(ud, { recursive: true });
  const now = Date.now();
  const mk = (id, title) => ({
    id, cliSessionId: 'cli_' + id, cwd: root, originCwd: root, title, titleSource: 'auto',
    model: 'claude-opus-4-8', provider: 'claude', effort: 'high', permissionMode: 'default',
    isArchived: false, toolsEnabled: true,
    messages: [{ id: 'm_' + id, role: 'assistant', content: 'seed body for ' + title, ts: now - 60000 }],
    createdAt: now - 86400000, updatedAt: now - 60000, lastActivityAt: now - 60000,
  });
  fs.writeFileSync(path.join(ud, 'store.json'), JSON.stringify({ sessions: [mk('sa', 'Session A'), mk('sb', 'Session B')], activeId: 'sa' }, null, 2));
  fs.writeFileSync(path.join(ud, 'settings.json'), JSON.stringify({ onboardingDismissed: true }, null, 2));
  return ud;
}

async function connect(urlMatch) {
  let page = null;
  for (let i = 0; i < 40 && !page; i++) {
    try {
      const list = await (await fetch(`http://localhost:${PORT}/json`)).json();
      page = list.find((t) => t.type === 'page' && (urlMatch ? t.url.includes(urlMatch) : t.url.includes('index.html')));
    } catch {              }
    if (!page) await sleep(500);
  }
  if (!page) throw new Error('CDP target not found for ' + (urlMatch || 'main'));
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0; const pending = new Map();
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = () => j(new Error('ws error')); });
  ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); } };
  const send = (method, params = {}) => new Promise((r) => { const mid = ++id; const t = setTimeout(() => { if (pending.has(mid)) { pending.delete(mid); r(null); } }, 8000); pending.set(mid, (v) => { clearTimeout(t); r(v); }); ws.send(JSON.stringify({ id: mid, method, params })); });
  await send('Runtime.enable');
  const evalJs = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }))?.result?.value;
  return { send, evalJs, url: page.url, close: () => { try { ws.close(); } catch {} } };
}

function killTree(pid) {
  try {
    if (pid) spawnSync('taskkill', ['/pid', String(pid), '/t', '/f'], { stdio: 'ignore' });
    spawnSync('taskkill', ['/im', 'Apex Dev.exe', '/f'], { stdio: 'ignore' });
  } catch {}
}

async function main() {
  if (!fs.existsSync(DEV_EXE)) { console.error('dev exe missing - run package:dev'); process.exit(2); }
  const ud = seed();
  log('sandbox', ud);
  const child = spawn(DEV_EXE, [`--remote-debugging-port=${PORT}`, '--no-first-run'], { detached: true, stdio: 'ignore', env: { ...process.env, APEX_TEST_BACKGROUND: '1', APEX_USER_DATA_DIR: ud } });
  const results = {};
  try {
    const main = await connect('index.html');
    await sleep(1800);

                                                
    results.setReturnsRev = await main.evalJs(`(async () => {
      const cur = await window.api.store.get();
      const r = await window.api.store.set({ sessions: cur.sessions }, { dirtyIds: ['sb'] });
      return r && typeof r === 'object' ? { ok: r.ok, revIsNum: typeof r.rev === 'number' } : { raw: r };
    })()`);
    results.getSessionsScoped = await main.evalJs(`(async () => {
      const one = await window.api.store.getSessions(['sb']);
      const two = await window.api.store.getSessions(['sa', 'sb']);
      return {
        oneCount: one?.sessions?.length, oneId: one?.sessions?.[0]?.id, oneRevIsNum: typeof one?.rev === 'number',
        twoCount: two?.sessions?.length,
      };
    })()`);

                                            
    await main.evalJs(`window.api.window.openSessionWindow('sb')`);
    await sleep(1500);
    const side = await connect('id=sb');
    await sleep(800);
    results.sideOpened = !!side.url;
                                                     
    const before = await side.evalJs(`(() => { const s = window.__zustandSessions ? null : null; try { return (window.__getSessions ? window.__getSessions() : null); } catch { return null; } })()`);
                                                                                            
                                                                   
    await main.evalJs(`(() => { try { const st = window.__APEX_STORE || null; } catch {} return true; })()`);
                                                                                                        
    const mutated = await main.evalJs(`(async () => {
      // The store is a zustand hook on the module; reach it via the app's global if exposed,
      // else fall back to a direct store:set with a changed title + dirty meta.
      const cur = await window.api.store.get();
      const sb = cur.sessions.find(s => s.id === 'sb');
      if (!sb) return 'no-sb';
      sb.title = 'DELTA-SYNC-OK';
      sb.updatedAt = Date.now();
      await window.api.store.set({ sessions: cur.sessions }, { dirtyIds: ['sb'] });
      return 'set';
    })()`);
    results.mainMutated = mutated;
    await sleep(1500);                                                       
                                                                                          
    results.sideSynced = await side.evalJs(`(async () => {
      const r = await window.api.store.getSessions(['sb']);
      // getSessions reads main's snapshot (authoritative). Also check the rendered DOM
      // to prove the side window's OWN store state updated (not just main's snapshot).
      const domHasTitle = (document.body.innerText || '').includes('DELTA-SYNC-OK');
      return { snapshotTitle: r?.sessions?.[0]?.title, domHasTitle };
    })()`);

    main.close(); side.close();
    killTree(child.pid);
    const pass =
      results.setReturnsRev?.ok === true && results.setReturnsRev?.revIsNum === true &&
      results.getSessionsScoped?.oneCount === 1 && results.getSessionsScoped?.oneId === 'sb' &&
      results.getSessionsScoped?.twoCount === 2 &&
      results.sideOpened === true &&
      results.sideSynced?.snapshotTitle === 'DELTA-SYNC-OK' &&
      results.sideSynced?.domHasTitle === true;
    console.log(JSON.stringify({ pass, results }, null, 2));
    process.exit(pass ? 0 : 1);
  } catch (e) {
    console.error('[delta-verify] FAILED:', e instanceof Error ? e.message : String(e));
    killTree(child.pid);
    process.exit(2);
  }
}
main();
