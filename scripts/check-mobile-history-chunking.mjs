                                                                                   
  
                                                                                 
                                                                                
                                                                                
                                                                                 
                                                                                
                                                                                   
                                                                                  
                                                                                
                                                                                
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const fail = (msg) => { console.error(`check-mobile-history-chunking: FAIL - ${msg}`); process.exit(1); };
function functionSource(source, name) {
  const start = source.indexOf('function ' + name + '(');
  if (start < 0) fail('missing function ' + name);
  let i = source.indexOf('{', start), depth = 0;
  let quote = '', escaped = false, lineComment = false, blockComment = false;
  for (; i < source.length; i += 1) {
    const ch = source[i], next = source[i + 1];
    if (lineComment) { if (ch === '\n') lineComment = false; continue; }
    if (blockComment) { if (ch === '*' && next === '/') { blockComment = false; i += 1; } continue; }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (ch === '/' && next === '*') { blockComment = true; i += 1; continue; }
    if (ch === "'" || ch === '"' || ch === String.fromCharCode(96)) { quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  fail('unterminated function ' + name);
}

const portal = read('electron/mobilePortal.ts');
const fragmentHelper = read('electron/mobileHistoryFragments.ts');
const main = read('electron/main.ts');
const appTsx = read('src/App.tsx');
const app = read('mobile-portal/web/app.js');
const sw = read('mobile-portal/web/sw.js');

                                                                                 
if (!/import \{ chunkMobileHistoryMessages, mobileHistoryFallbackHead \} from '\.\/mobileHistoryFragments\.js'/.test(portal)) {
  fail('mobilePortal must import the owned lossless history-fragment helper');
}
if (!/private chunkHistory\([\s\S]{0,220}?return chunkMobileHistoryMessages\(msgs\)/.test(portal)) {
  fail('mobilePortal chunkHistory() must delegate to chunkMobileHistoryMessages()');
}
if (!/private historyFallbackHead\([\s\S]{0,220}?return mobileHistoryFallbackHead\(msgs\)/.test(portal)) {
  fail('mobilePortal historyFallbackHead() must delegate to mobileHistoryFallbackHead()');
}
                                                                               
                                                                             
                                                                                  
                                                                                   
                                                                                   
                                                                                     
                                                                                     
                                           
function openFlagFailures(source) {
  const bad = [];
  if (!/const histChunk = !!\(f as any\)\.histChunk;/.test(source)) {
    bad.push('session.open must read the histChunk capability from the phone frame, unwidened');
  }
  const wantFullDecl = /const wantFull = ([^;]+);/.exec(source);
  if (!wantFullDecl) {
    bad.push('session.open must derive wantFull from the phone frame');
  } else {
    const expr = wantFullDecl[1];
    if (!/!!\(f as any\)\.wantFull/.test(expr)) {
      bad.push('wantFull must honor the phone\'s own wantFull flag (an explicit "load it all" tap)');
    }
    if (!/!!this\.liveTurn\.get\(sid\)/.test(expr)) {
      bad.push('wantFull must stay forced while a turn is live, or a background reopen strands the phone on a meta-only snapshot');
    }
    if (/&&/.test(expr)) {
      bad.push('wantFull must be a pure disjunction - an && narrows it and can drop the live-turn override');
    }
  }
  return bad;
}
for (const problem of openFlagFailures(portal)) fail(problem);
if (!/getHistory\(sid, histChunk && wantFull\)/.test(portal)) {
  fail('session.open must fetch the full history only when the phone supports chunking AND wants it');
}
if (!/t: 'history\.chunk', sessionId: sid, histId, idx: i, total: chunks\.length, messages: chunks\[i\]/.test(portal)) {
  fail('session.open must stream the full history as history.chunk frames');
}
if (!/histId, histChunks: chunks\.length,[^\n]*historyFallbackHead\(msgs\)/.test(portal)) {
  fail('the session.history reply must carry the histId ref + the fallback head');
}
                                                                                  
                                                                                  
if (!/const HISTORY_CHUNK_BUDGET = 600 \* 1024;/.test(fragmentHelper)
    || !/Buffer\.byteLength\(json, 'utf8'\)/.test(fragmentHelper)
    || !/jsonBytes\(record\)/.test(fragmentHelper)) {
  fail('mobileHistoryFragments must enforce its 600KiB budget with UTF-8 byte accounting');
}
if (!/total > 64/.test(app) || !/data\.length > 450 \* 1024/.test(app)
    || !/group\.encodedBytes > 32 \* 1024 \* 1024/.test(app)) {
  fail('phone fragment reassembly must keep per-part/count bounds plus the 32MiB aggregate backstop');
}
                                                              
if (!/historyChunking: true/.test(portal)) {
  fail('capabilities frame must advertise historyChunking: true');
}
                                                      
if (!/getHistory: \(sessionId: string, full\?: boolean, replayFence\?: number, prepared\?: boolean\)/.test(portal)) {
  fail('PortalDeps.getHistory must accept a full flag');
}

                                                                                 
if (!/getHistory: async \(sessionId: string, full\?: boolean, replayFence\?: number, prepared\?: boolean\)/.test(main)) {
  fail('main.ts getHistory must accept full');
}
if (!/portalRendererRequest\('history', \{ sessionId, full: !!full, replayFence, prepared \}\)/.test(main)) {
  fail('main.ts getHistory must thread full plus replay ownership to the renderer history request');
}
if (!/const wantFull = !!payload\?\.full;[\s\S]{0,120}?if \(wantFull && !prepared\)/.test(appTsx)
  || !/const full = !!payload\?\.full;/.test(appTsx)) {
  fail('src/App.tsx history handler must honor payload.full');
}
                                                                                   
                                                                                   
                                                                                   
                                                                                             
                                                                                                
                                                                                     
                                                                                        
if (!/complete: !truncatedAny && !droppedAny && !windowed/.test(appTsx)) {
  fail('App.tsx live history path must return complete only when no bytes were trimmed and no older window remains');
}
if (!/const complete = !truncatedAny && !droppedAny;/.test(main)) {
  fail('main.ts disk-fallback history must compute complete = !truncatedAny && !droppedAny');
}
                                                                                    
                                                                              
if (!/messages: diskHistoryMessagesForReplayFence\(replayFence, built\),[\s\S]{0,180}?complete,[\s\S]{0,120}?partial: replayFence != null \? true : !full \|\| !complete/.test(main)) {
  fail('main.ts disk fallback must conservatively fence overlapping replay and mark lossy history partial');
}
                                                                                  
                                                                
                                                                               
                                                                                     
                                                                                         
if (!/\.\.\.live,[\s\S]{0,200}\.\.\.workerMeta,\s*partial: !full \|\| live\.complete === false,?\s*\};/.test(main)) {
  fail('main.ts live-history fast path must return partial: !full || live.complete === false');
}

                                                                                 
const sessionOpenSource = functionSource(app, 'sessionOpenParams');
                                                                                   
                                                                               
                                                                              
                                                                                  
                                                                                 
if (!/histChunk:\s*1/.test(sessionOpenSource) ||
    !/state\.histComplete\[id\]/.test(sessionOpenSource) ||
    !/historyRevision:\s*\(id && state\.historyRevision\[id\]\) \|\| 0/.test(sessionOpenSource)) {
  fail('sessionOpenParams must advertise chunking and derive wantFull/revision from the actual history state');
}
                                                                          
                                                                               
                           
const openState = {
  histComplete: {},
  _lastDeltaTs: { s1: 1234 },
  _lastDeltaSequence: { s1: 8 },
  historyRevision: { s1: 7 },
};
const sessionOpenParams = vm.runInNewContext(
  sessionOpenSource + '\nsessionOpenParams',
  { state: openState },
);
const freshOpen = sessionOpenParams('s1');
if (freshOpen.sessionId !== 's1' || freshOpen.histChunk !== 1 || freshOpen.wantFull !== 1 ||
    freshOpen.since !== 1234 || freshOpen.sinceSequence !== 8 || freshOpen.historyRevision !== 7) {
  fail('actual sessionOpenParams must carry chunking, replay cursor, and transcript revision');
}
                                                                                 
                                                                                    
                                                                                    
                                              
const openShape = Object.keys(freshOpen).sort().join(',');
for (const field of ['sessionId', 'histChunk', 'wantFull', 'since', 'sinceSequence', 'historyRevision', 'authoritative']) {
  if (!(field in freshOpen)) {
    fail(`actual sessionOpenParams dropped the '${field}' field from the session.open frame (shape: ${openShape})`);
  }
}
if (freshOpen.authoritative !== 0) {
  fail('a routine open must NOT claim authority - that is the cheap catch-up path');
}
openState.histComplete.s1 = true;
if (sessionOpenParams('s1').wantFull !== 0) {
  fail('actual sessionOpenParams must suppress a full refetch only after whole history is held');
}
                                                                                   
                                                                                  
const forced = sessionOpenParams('s1', true);
if (forced.wantFull !== 1 || forced.authoritative !== 1 || forced.histChunk !== 1) {
  fail('an authoritative reopen must force wantFull + authoritative while keeping chunking '
    + `(got wantFull=${forced.wantFull}, authoritative=${forced.authoritative}, histChunk=${forced.histChunk})`);
}
                                                                                  
                                                                             
                                                                                 
                                                                                         
                                                                                   
                                                                    
const rawOpens = app.match(/send\('session\.open', \{ sessionId:[^}]*\}/g) || [];
const badRaw = rawOpens.filter((s) => !/histChunk: 1/.test(s) || !/wantFull: 1/.test(s));
if (badRaw.length > 0) {
  fail(`raw session.open must go through sessionOpenParams() or still carry histChunk:1 + wantFull:1; found ${badRaw.length} that drop chunking`);
}
const routedOpens = (app.match(/'session\.open', sessionOpenParams\(/g) || []).length;
if (routedOpens < 3) {
  fail(`expected the 3 session.open sites (openChat + reconnect + resync) to use sessionOpenParams; found ${routedOpens}`);
}
if (!/relay\.on\('history\.chunk',/.test(app)) {
  fail('app.js must handle history.chunk frames to buffer slices');
}
if (!/state\._histChunks\[histId\]/.test(app)) {
  fail('history.chunk handler must buffer by histId in state._histChunks');
}
                                                                                
if (!/incoming = \[\]\.concat\(\.\.\.buf\.parts\)/.test(app)) {
  fail('session.history must reassemble the full history from buffered chunks');
}
if (!/buf\.parts\.filter\(\(p\) => p !== undefined\)\.length === want/.test(app)) {
  fail('session.history must only adopt the chunked set once every slice arrived (else inline fallback)');
}
                                                                       
if (!/if \(usedWhole && f\.complete\) state\.histComplete\[f\.sessionId\] = true/.test(app)) {
  fail('session.history must mark histComplete only when it adopted a whole, complete set');
}
if (!/state\.historyChunking = !!f\.historyChunking/.test(app)) {
  fail('capabilities handler must record the desktop historyChunking flag');
}

                                                                                 
{
  const m = sw.match(/apex-portal-v(\d+)/);
  if (!m || Number(m[1]) < 39) {
    fail(`sw.js cache must be >= apex-portal-v39 so the chunking app.js ships (found ${m ? m[0] : 'none'})`);
  }
}

                                                                                  
                                                                                
                                                                                 
                    
const openMutations = [
  ['wantFull stops honoring the phone\'s own flag',
    () => openFlagFailures(portal.replace(/const wantFull = [^;]+;/,
      'const wantFull = requestedAuthoritative || !!this.liveTurn.get(sid);')).length > 0],
  ['wantFull loses the live-turn override (background reopen strands a live turn on a meta-only snapshot)',
    () => openFlagFailures(portal.replace(/const wantFull = [^;]+;/,
      'const wantFull = requestedAuthoritative || !!(f as any).wantFull;')).length > 0],
  ['wantFull is narrowed with && instead of widened',
    () => openFlagFailures(portal.replace(/const wantFull = [^;]+;/,
      'const wantFull = !!(f as any).wantFull && !!this.liveTurn.get(sid);')).length > 0],
  ['histChunk is widened server-side (old phones get chunks they cannot reassemble)',
    () => openFlagFailures(portal.replace('const histChunk = !!(f as any).histChunk;',
      'const histChunk = !!(f as any).histChunk || requestedAuthoritative;')).length > 0],
  ['an authoritative reopen stops forcing a full refetch (a stale complete cache can never self-heal)',
    () => {
      const broken = vm.runInNewContext(
        sessionOpenSource.replace(/const wantAuthority = [^;]+;/, 'const wantAuthority = false;')
          + '\nsessionOpenParams',
        { state: { histComplete: { s1: true }, _lastDeltaTs: {}, _lastDeltaSequence: {}, historyRevision: {} } },
      );
      return broken('s1', true).wantFull !== 1;
    }],
];
let openSurvivors = 0;
for (const [name, rejects] of openMutations) {
  let rejected = false;
  try { rejected = rejects(); } catch { rejected = true; }
  if (!rejected) { console.error(`check-mobile-history-chunking: FAIL - mutation survived: ${name}`); openSurvivors++; }
}
if (openSurvivors) process.exit(1);

console.log(`check-mobile-history-chunking: OK (${openMutations.length}/${openMutations.length} session.open flag mutations rejected)`);
