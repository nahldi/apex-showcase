#!/usr/bin/env node
                                                                        
                                                                                  

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MANIFEST_PATH = path.join(__dirname, 'surface-manifest.json');

const argv = process.argv.slice(2);
const DRY = argv.includes('--dry-run');
const INCLUDE_DANGEROUS = argv.includes('--include-dangerous');

function getArgValue(flag) {
  const eq = argv.find(a => a.startsWith(flag + '='));
  if (eq) return eq.split('=')[1] || '';
  const idx = argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < argv.length && !argv[idx + 1].startsWith('--')) return argv[idx + 1];
  return '';
}

const ONLY = getArgValue('--only').split(',').filter(Boolean);
const FROM = getArgValue('--from');
const IDS = getArgValue('--ids').split(',').filter(Boolean);
const PORT = parseInt(getArgValue('--port') || '9222', 10);

let MANIFEST = [];
try {
  MANIFEST = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
} catch (e) {
  console.error('FATAL: cannot read manifest', e.message);
  process.exit(1);
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

function filterManifest() {
                                                                             
                                                                                
                                                            
  let m = MANIFEST.filter((x) => x.status !== 'removed');
  if (ONLY.length) m = m.filter((x) => ONLY.includes(x.area));
  if (FROM) {
    const idx = m.findIndex((x) => x.id === FROM);
    if (idx >= 0) m = m.slice(idx);
  }
  if (IDS.length) m = m.filter((x) => IDS.includes(x.id));
  return m;
}

async function getPage() {
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch(`http://localhost:${PORT}/json`, { signal: AbortSignal.timeout(2500) })).json();
      const p = list.find((t) => t.type === 'page' && (t.url.includes('index.html') || t.url.startsWith('file')));
      if (p) return p;
    } catch {              }
    await sleep(400);
  }
  throw new Error('no CDP page target on port ' + PORT);
}

async function connectCDP() {
  const page = await getPage();
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const consoleLines = [];
  const net = [];
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { try { ws.close(); } catch {} reject(new Error('CDP websocket open timed out')); }, 8000);
    ws.onopen = () => { clearTimeout(timer); resolve(); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('ws error')); };
  });
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result); pending.delete(msg.id); }
    else if (msg.method === 'Runtime.consoleAPICalled') { consoleLines.push(`[${msg.params.type}] ` + (msg.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ').slice(0, 240)); }
    else if (msg.method === 'Runtime.exceptionThrown') { consoleLines.push('[exception] ' + (msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || '').slice(0, 300)); }
    else if (msg.method === 'Network.responseReceived') { net.push(`${msg.params.response.status} ${msg.params.type} ${msg.params.response.url.slice(0, 130)}`); }
  };
  const send = (method, params = {}, timeoutMs = 12000) => new Promise((resolve, reject) => {
    const mid = ++id;
    const timer = setTimeout(() => { pending.delete(mid); reject(new Error(`CDP ${method} timed out`)); }, timeoutMs);
    pending.set(mid, (value) => { clearTimeout(timer); resolve(value); });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  await send('Runtime.enable'); await send('Network.enable'); await send('Page.enable');
  const evalJs = async (expr) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r?.exceptionDetails) return 'EVAL-EXCEPTION: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r?.result?.value;
  };
                          
  const dispatchKey = async (key, modifiers = 0) => {
    const map = {
      Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
      Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
      Tab: { key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 },
      ArrowDown: { key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 },
      ArrowUp: { key: 'ArrowUp', code: 'ArrowUp', windowsVirtualKeyCode: 38 },
      ArrowLeft: { key: 'ArrowLeft', code: 'ArrowLeft', windowsVirtualKeyCode: 37 },
      ArrowRight: { key: 'ArrowRight', code: 'ArrowRight', windowsVirtualKeyCode: 39 },
      Delete: { key: 'Delete', code: 'Delete', windowsVirtualKeyCode: 46 },
      Backspace: { key: 'Backspace', code: 'Backspace', windowsVirtualKeyCode: 8 },
      ' ': { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }
    };
    let k = map[key] || { key, code: key.length === 1 ? `Key${key.toUpperCase()}` : key, windowsVirtualKeyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0 };
    if (key.length === 1) k.text = key;
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...k, modifiers });
    if (k.text) await send('Input.dispatchKeyEvent', { type: 'char', text: k.text, key: k.key, code: k.code, windowsVirtualKeyCode: k.windowsVirtualKeyCode, modifiers });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...k, modifiers });
  };
  const parseChord = (chord) => {
    let mods = 0;
    let base = chord;
    if (chord.includes('Ctrl+')) { mods |= 2; base = base.replace('Ctrl+', ''); }
    if (chord.includes('Shift+')) { mods |= 8; base = base.replace('Shift+', ''); }
    if (chord.includes('Alt+')) { mods |= 1; base = base.replace('Alt+', ''); }
    if (chord.includes('Meta+') || chord.includes('Cmd+')) { mods |= 4; base = base.replace(/Meta\+|Cmd\+/, ''); }
    return { base, mods };
  };
  return { ws, send, evalJs, dispatchKey, parseChord, consoleLines, net, pending, close: () => { try { ws.close(); } catch {} } };
}

function escapeForJs(str) {
  return JSON.stringify(str);
}

async function findTextElement(evalJs, text) {
  const candidates = ['button', '[role=button]', 'a', '[role=menuitem]', '[role=tab]', 'label', 'summary', 'div[role]', 'span[role]'];
  const q = escapeForJs(text.trim());
  for (const sel of candidates) {
    const found = await evalJs(`(function(){const els=[...document.querySelectorAll('${sel}')]; for(const el of els){const t=(el.textContent||'').trim(); if(t===${q}||t.toLowerCase()===${q}.toLowerCase()) return true;} return false;})()`);
    if (found) {
      return `(function(){const els=[...document.querySelectorAll('${sel}')]; for(const el of els){const t=(el.textContent||'').trim(); if(t===${q}||t.toLowerCase()===${q}.toLowerCase()) return el;} return null;})()`;
    }
  }
  return null;
}

function resolveSelector(sel, evalJs) {
  if (!sel || sel === 'item text' || sel.startsWith('aria-labels') || sel === 'text presence') return null;
  if (sel.includes('[') || sel.includes('#') || sel.includes('.')) return sel;
                                                        
  return { type: 'text', value: sel };
}

async function runOpenSteps(cdp, steps) {
  for (const step of steps) {
    if (step.click) {
      const sel = resolveSelector(step.click);
      if (!sel) continue;
      if (typeof sel === 'string') {
        await cdp.evalJs(`(async()=>{const el=document.querySelector(${escapeForJs(sel)}); if(el){el.click(); return true;} return false;})()`);
      } else if (sel.type === 'text') {
        const fn = await findTextElement(cdp.evalJs, sel.value);
        if (fn) await cdp.evalJs(`(async()=>{const el=${fn}; if(el){el.click(); return true;} return false;})()`);
      }
      await sleep(120);
    }
    if (step.press) {
      const { base, mods } = cdp.parseChord(step.press);
      await cdp.dispatchKey(base, mods);
      await sleep(80);
    }
  }
}

async function runRestore(cdp, steps) {
  for (const step of steps) {
    if (step.press) {
      const { base, mods } = cdp.parseChord(step.press);
      await cdp.dispatchKey(base, mods);
      await sleep(80);
    }
    if (step.click) {
      const sel = resolveSelector(step.click);
      if (!sel) continue;
      if (typeof sel === 'string') {
        await cdp.evalJs(`(async()=>{const el=document.querySelector(${escapeForJs(sel)}); if(el){el.click(); return true;} return false;})()`);
      } else if (sel.type === 'text') {
        const fn = await findTextElement(cdp.evalJs, sel.value);
        if (fn) await cdp.evalJs(`(async()=>{const el=${fn}; if(el){el.click(); return true;} return false;})()`);
      }
      await sleep(120);
    }
  }
}

async function assertNoOpenModal(evalJs) {
  const modals = await evalJs(`(function(){const m=document.querySelectorAll('[role=dialog],.modal,[aria-modal=true]'); return m.length;})()`);
  return modals === 0;
}

async function forceCleanState(cdp) {
  await cdp.dispatchKey('Escape');
  await sleep(120);
  await cdp.evalJs(`(function(){const safe=document.querySelector('body'); if(safe) safe.click();})()`);
  await sleep(80);
}

async function runItem(cdp, item) {
  const start = Date.now();
  const result = { id: item.id, area: item.area, path: item.path, selector: item.selector, status: 'SKIP', reason: '', durationMs: 0, console: [], net: [] };
  if (item.status === 'needs-probe' || !item.selector) {
    result.status = 'NEEDS-PROBE';
    result.reason = item.why || 'no grounded selector';
    result.durationMs = Date.now() - start;
    return result;
  }
  if (item.risk === 'dangerous' && !INCLUDE_DANGEROUS) {
    result.status = 'SKIP';
    result.reason = 'dangerous (skipped)';
    return result;
  }
  if (item.action === 'keyboard') {
    const beforeErr = cdp.consoleLines.length;
    const { base, mods } = cdp.parseChord(item.selector.replace('keyboard shortcut', '').trim());
    await cdp.dispatchKey(base, mods);
    await sleep(200);
    const afterErr = cdp.consoleLines.length;
    const newErr = cdp.consoleLines.slice(beforeErr);
    const hasErr = newErr.some(l => l.includes('[error]') || l.includes('[exception]'));
    if (item.expect?.type === 'noerror' && !hasErr) {
      result.status = 'PASS';
      result.reason = 'keyboard dispatched, no new error';
    } else if (hasErr) {
      result.status = 'FAIL';
      result.reason = 'keyboard produced console error';
    } else {
      result.status = 'NEEDS-PROBE';
      result.reason = 'keyboard dispatched but cannot assert effect';
    }
    result.durationMs = Date.now() - start;
    result.console = cdp.consoleLines.slice(-4);
    return result;
  }

  const selInfo = resolveSelector(item.selector);
  if (!selInfo) {
    result.status = 'NEEDS-PROBE';
    result.reason = 'no resolvable selector';
    result.durationMs = Date.now() - start;
    return result;
  }

  try {
    await runOpenSteps(cdp, item.open || []);
    await sleep(100);

    let exists = false;
    if (typeof selInfo === 'string') {
      exists = await cdp.evalJs(`(!!document.querySelector(${escapeForJs(selInfo)}))`);
    } else if (selInfo.type === 'text') {
      const fn = await findTextElement(cdp.evalJs, selInfo.value);
      exists = !!(fn && await cdp.evalJs(`(!!${fn})`));
    }
    if (!exists) {
      result.status = 'FAIL';
      result.reason = `selector not found: ${JSON.stringify(selInfo)}`;
      result.durationMs = Date.now() - start;
      return result;
    }

    if (item.action === 'exists') {
      result.status = 'PASS';
      result.reason = 'element present';
    } else if (item.action === 'click') {
      if (typeof selInfo === 'string') {
        await cdp.evalJs(`(async()=>{const el=document.querySelector(${escapeForJs(selInfo)}); if(el){el.click(); return true;} return false;})()`);
      } else if (selInfo.type === 'text') {
        const fn = await findTextElement(cdp.evalJs, selInfo.value);
        if (fn) await cdp.evalJs(`(async()=>{const el=${fn}; if(el){el.click(); return true;} return false;})()`);
      }
      await sleep(180);
                         
      if (item.expect?.type === 'visible' && item.expect.selector) {
        const post = await cdp.evalJs(`(!!document.querySelector(${escapeForJs(item.expect.selector)}))`);
        result.status = post ? 'PASS' : 'FAIL';
        result.reason = post ? 'clicked and target visible' : 'clicked but target not visible';
      } else {
        result.status = 'PASS';
        result.reason = 'clicked';
      }
    } else if (item.action === 'type') {
      if (typeof selInfo === 'string') {
        await cdp.evalJs(`document.querySelector(${escapeForJs(selInfo)}).focus()`);
      }
      await cdp.evalJs(`document.execCommand('insertText', false, 'test')`);
      result.status = 'PASS';
      result.reason = 'typed';
    } else {
      result.status = 'NEEDS-PROBE';
      result.reason = `unknown action: ${item.action}`;
    }

    await runRestore(cdp, item.restore || []);
    await sleep(100);

                                                                           
                                                                               
                                     
    const mutating = item.action !== 'exists';
    const clean = mutating ? await assertNoOpenModal(cdp.evalJs) : true;
    if (!clean) {
      result.status = 'DIRTY';
      result.reason = (result.reason || '') + ' | state not restored (modal left open)';
      await forceCleanState(cdp);
    }

    result.durationMs = Date.now() - start;
    result.console = cdp.consoleLines.slice(-8);
    result.net = cdp.net.slice(-6);
    return result;
  } catch (e) {
    result.status = 'FAIL';
    result.reason = e.message || String(e);
    result.durationMs = Date.now() - start;
    return result;
  }
}

function validateManifest(m) {
  const errors = [];
  const knownActions = new Set(['exists', 'click', 'type', 'select', 'keyboard']);
  const knownRisk = new Set(['safe', 'dangerous']);
  for (const item of m) {
    if (!item.id || !item.area || !item.path) errors.push(`${item.id || '??'}: missing id/area/path`);
    if (!knownActions.has(item.action)) errors.push(`${item.id}: unknown action ${item.action}`);
    if (!knownRisk.has(item.risk)) errors.push(`${item.id}: unknown risk ${item.risk}`);
    if (item.open && !Array.isArray(item.open)) errors.push(`${item.id}: open must be array`);
    if (item.restore && !Array.isArray(item.restore)) errors.push(`${item.id}: restore must be array`);
    if (item.expect && typeof item.expect !== 'object') errors.push(`${item.id}: expect must be object`);
  }
  return errors;
}

async function main() {
  if (DRY) {
    const errs = validateManifest(MANIFEST);
    if (errs.length) {
      console.error('DRY-RUN FAIL');
      errs.forEach((e) => console.error('  ' + e));
      process.exit(1);
    }
    const byArea = {};
    let dangerous = 0;
    let needsProbe = 0;
    let safe = 0;
    let grounded = 0;
    let repaired = 0;
    const removed = MANIFEST.filter((x) => x.status === 'removed');
    const live = MANIFEST.filter((x) => x.status !== 'removed');
    for (const item of live) {
      byArea[item.area] = (byArea[item.area] || 0) + 1;
      if (item.risk === 'dangerous') dangerous++;
      else safe++;
      if (item.status === 'grounded') grounded++;
      else if (item.status === 'repaired') repaired++;
      else if (item.status === 'needs-probe' || !item.selector) needsProbe++;
    }
    console.log('DRY-RUN OK');
    console.log('Manifest rows:', MANIFEST.length, '(runnable:', live.length + ', removed:', removed.length + ')');
    console.log('Areas:', Object.keys(byArea).sort().join(' '));
    console.log('Risk: safe=' + safe + ' dangerous=' + dangerous);
    console.log('Grounding: GROUNDED=' + grounded + ' REPAIRED=' + repaired + ' NEEDS-PROBE=' + needsProbe);
    console.log('Removed (surface does not exist in this codebase):', removed.length);
    for (const r of removed) console.log('  - ' + r.id + ' ' + r.path + ' :: ' + r.why);
    console.log('Run: node scripts/sweep/run-surface-sweep.mjs --dry-run');
    return;
  }

                                              
  const items = filterManifest();
  const cdp = await connectCDP();
  const results = [];
  for (const item of items) {
    const r = await runItem(cdp, item);
    results.push(r);
    if (r.status === 'DIRTY') {
      console.warn('DIRTY row', r.id, r.reason);
    }
  }
  cdp.close();

  const pass = results.filter(r => r.status === 'PASS').length;
  const fail = results.filter(r => r.status === 'FAIL').length;
  const skip = results.filter(r => r.status === 'SKIP').length;
  const probe = results.filter(r => r.status === 'NEEDS-PROBE').length;
  const dirty = results.filter(r => r.status === 'DIRTY').length;

  console.log('=== SURFACE SWEEP RESULTS ===');
  console.log('PASS:', pass, 'FAIL:', fail, 'SKIP:', skip, 'NEEDS-PROBE:', probe, 'DIRTY:', dirty);
  const byArea = {};
  for (const r of results) {
    const a = r.area || '?';
    if (!byArea[a]) byArea[a] = { PASS: 0, FAIL: 0, SKIP: 0, NEEDS_PROBE: 0, DIRTY: 0 };
    byArea[a][r.status === 'NEEDS-PROBE' ? 'NEEDS_PROBE' : r.status]++;
  }
  console.table(Object.entries(byArea).sort((a,b)=>a[0].localeCompare(b[0])).map(([k,v])=>({area:k,...v})));

  const artifact = { ts: new Date().toISOString(), total: results.length, pass, fail, skip, probe, dirty, results };
  fs.writeFileSync(path.join(__dirname, 'sweep-results.json'), JSON.stringify(artifact, null, 2));
  console.log('Artifact: scripts/sweep/sweep-results.json');
}

main().catch(e => { console.error(e); process.exit(1); });