#!/usr/bin/env node
                                                                                
                                                                                 
                                                                                
                                                                               



import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const appJs = readFileSync(path.join(root, 'mobile-portal', 'web', 'app.js'), 'utf8');
const portalTs = readFileSync(path.join(root, 'electron', 'mobilePortal.ts'), 'utf8');

let failures = 0;
const check = (name, ok, detail) => {
  if (ok) console.log('PASS ' + name);
  else { failures++; console.error('FAIL ' + name + (detail ? ' — ' + detail : '')); }
};

                                                                                
function sliceFunction(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return null;
  const open = src.indexOf('{', at);
  if (open < 0) return null;
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
  }
  return null;
}

                                                                                
const salfText = sliceFunction(appJs, 'function shouldApplyLiveFrame');
const mergeText = sliceFunction(appJs, 'function mergeSessionListLiveState');
const trustLine = (appJs.match(/const LIVE_SNAPSHOT_TRUST_MS\s*=\s*[\d_]+;/) || [])[0] || '';

check('phone: shouldApplyLiveFrame extractable', !!salfText);
check('phone: mergeSessionListLiveState exists', !!mergeText && !!trustLine,
  'list snapshots need an ordering merge — wholesale replace ends live turns');

if (salfText) {
  const finalized = new Set(['TDONE']);
  const salf = new Function('finalizedSet',
    `const isFinalizedTurn = (id) => finalizedSet.has(id); ${salfText}; return shouldApplyLiveFrame;`)(finalized);

                                                                                      
                                                                                      
  check('T1 phone: heartbeat frame cannot terminate a live turn',
    salf(true, 'T1', { streaming: false, turnId: 'T1', hbAt: Date.now() }) === false,
    'heartbeat (hbAt) accepted as terminal — the reported early "thinking stopped"');

                                                                         
  check('T2 phone: real terminal still lands',
    salf(true, 'T1', { streaming: false, turnId: 'T1' }) === true);

                                                                                
  check('T2b phone: live heartbeat still refreshes',
    salf(true, 'T1', { streaming: true, turnId: 'T1', hbAt: Date.now() }) === true);
}

if (mergeText && trustLine) {
  const merge = new Function('finalized', 'nowFn',
    `${trustLine} const isFinalizedTurn = finalized; const now = nowFn; ${mergeText}; return mergeSessionListLiveState;`)(
    (id) => id === 'TDONE', Date.now);
  const now = Date.now();

                                                                                 
                                                             
  const kept = merge({ streaming: true, turnId: 'T1', _liveAt: now - 2000 }, { id: 'a', streaming: false }, now);
  check('T3 phone: fresh live turn survives list downgrade',
    !!kept && kept.streaming === true && kept.turnId === 'T1',
    'stale sessions.list snapshot still ends a live turn');

                                                                                      
  const done = merge({ streaming: true, turnId: 'TDONE', _liveAt: now - 2000 }, { id: 'a', streaming: false }, now);
  check('T4 phone: finalized turn accepts downgrade', !!done && done.streaming === false);

                                                                                         
  const stale = merge({ streaming: true, turnId: 'T1', _liveAt: now - 30000 }, { id: 'a', streaming: false }, now);
  check('T5 phone: stale liveness accepts downgrade', !!stale && stale.streaming === false);

                                                                 
  const live = merge({ streaming: true, turnId: 'T1', _liveAt: now }, { id: 'a', streaming: true, turnId: 'T2' }, now);
  check('T5b phone: non-downgrade passthrough', !!live && live.streaming === true && live.turnId === 'T2');
}

                                                                               
                                                                   
check('T6a phone: sessions.list.result uses mergeSessionListLiveState',
  /sessions\.list\.result[\s\S]{0,2200}mergeSessionListLiveState\(/.test(appJs));
check('T6b phone: session.updated stamps _liveAt on liveness',
  /_liveAt\s*=\s*Date\.now\(\)/.test(appJs));

                                                                                
const overlayText = sliceFunction(portalTs, 'private overlayLiveState');
check('T7 desktop: overlayLiveState method exists', !!overlayText,
  'portal must overlay liveTurn authority on outgoing session metas');

if (overlayText) {
  const jsBody = overlayText
    .replace(/^private overlayLiveState\([^)]*\)[^{]*{/, 'function overlayLiveState(sessions) {')
    .replace(/:\s*SessionMetaLite(\[\])?/g, '');
  const ctx = {
    liveTurn: new Map([['a', 'T9']]),
    liveThinkStart: new Map([['a', 1234]]),
  };
  const overlay = new Function(`${jsBody}; return overlayLiveState;`)().bind(ctx);
  const out = overlay.call(ctx, [
    { id: 'a', streaming: false },
    { id: 'b', streaming: false },
  ]);
  const a = out.find((s) => s.id === 'a');
  const b = out.find((s) => s.id === 'b');
  check('T7a desktop: live session forced streaming+turnId+thinkStart',
    !!a && a.streaming === true && a.turnId === 'T9' && a.thinkingStartedAt === 1234,
    'renderer-lag snapshot still reported a live turn as idle');
  check('T7b desktop: idle session untouched', !!b && b.streaming === false && b.turnId == null);
}

                                                           
const listCase = portalTs.slice(portalTs.indexOf("case 'sessions.list':"), portalTs.indexOf("case 'sessions.list':") + 1400);
check('T8a desktop: sessions.list reply overlays live state',
  listCase.includes('overlayLiveState('));
const pushBlock = sliceFunction(portalTs, 'private async pushSessionsListIfChanged');
check('T8b desktop: store push overlays live state',
  !!pushBlock && pushBlock.includes('overlayLiveState('));
const hbBlock = sliceFunction(portalTs, 'private startHeartbeat');
check('T8c desktop: heartbeat overlays live state',
  !!hbBlock && hbBlock.includes('overlayLiveState('));
check('T8d desktop: heartbeat still gates on working sessions',
  !!hbBlock && /s\.streaming\s*\|\|\s*\(s\.workersActive/.test(hbBlock));

if (failures) {
  console.error(`\ncheck-mobile-thinking-continuity: ${failures} failure(s)`);
  process.exit(1);
}
console.log('\ncheck-mobile-thinking-continuity: all green');
