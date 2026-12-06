                                                    
                                                                                   
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8');
const fail = (msg) => { console.error(`check-mobile-history-integrity: FAIL - ${msg}`); process.exit(1); };

const app = read('mobile-portal/web/app.js');
const appTsx = read('src/App.tsx');
const main = read('electron/main.ts');
const sw = read('mobile-portal/web/sw.js');

                                                                                 
                                                                                      
                                                                              
if (!/function preserveLocalProse\(chosen, local(, live)?\)/.test(app)) {
  fail('app.js must define preserveLocalProse(chosen, local[, live])');
}
                                                                                  
                                                            
if (!/loc\.startsWith\(core\)/.test(app) || !/loc\.endsWith\(core\)/.test(app)) {
  fail('preserveLocalProse must verify the snapshot value is a verbatim prefix/suffix of the fuller local value');
}
if (!/loc\.length > snap\.length/.test(app)) {
  fail('preserveLocalProse must only adopt a strictly-longer local value');
}
                                                                             
if (!/lastChosenAsstIdx/.test(app) || !/lastLocalAsst/.test(app)) {
  fail('preserveLocalProse must positionally pair the last assistant message (the live-streamed tail)');
}
                                                                                   
                                                                                  
                                                                                   
                                                                                    
                                                        
function reconcileBody(source) {
  const start = source.indexOf('function reconcileHistory(');
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  let depth = 0, quote = '', escaped = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  return '';
}
function prosePreservationFailures(source) {
  const bad = [];
  const raw = reconcileBody(source);
  if (!raw) return ['app.js must define reconcileHistory(...)'];
  const body = raw.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

                                                                                   
  const preserveCalls = [...body.matchAll(/preserveLocalProse\(([^)]*)\)/g)].map((hit) => hit[1]);
  if (preserveCalls.length < 2) {
    bad.push(`reconcileHistory must route every snapshot-adopting return through preserveLocalProse (found ${preserveCalls.length})`);
  }
  for (const args of preserveCalls) {
    const parts = args.split(',').map((s) => s.trim());
    if (parts[0] !== 'incoming') bad.push(`preserveLocalProse must be given the incoming snapshot first (got "${parts[0]}")`);
    if (parts.length < 3 || parts[2] !== 'live') {
      bad.push('preserveLocalProse must be given the live turn id, or a lagging snapshot can blank the turn being streamed');
    }
  }
                                                                                     
  const protectedIds = new Set(
    [...body.matchAll(/(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*preserveLocalProse\(/g)].map((hit) => hit[1]),
  );
  let protectedAdoptions = 0;
  for (const hit of body.matchAll(/return\s+([^;]+);/g)) {
    const expr = hit[1].trim();
    const mentionsSnapshot = /\bincoming\b/.test(expr) || [...protectedIds].some((id) => new RegExp('\\b' + id + '\\b').test(expr));
    if (!mentionsSnapshot) continue;                                                           
    const guarded = /preserveLocalProse\(/.test(expr)
      || [...protectedIds].some((id) => new RegExp('\\b' + id + '\\b').test(expr))
      || /\bauthoritative\b/.test(expr);                                                   
    if (guarded) { protectedAdoptions++; continue; }
                                                                                           
    const before = body.slice(Math.max(0, hit.index - 500), hit.index);
    if (!/if \(!local \|\| !local\.length\)|!Array\.isArray\(local\)|local\.length === 0/.test(before)) {
      bad.push(`reconcileHistory returns the raw snapshot (\`${expr}\`) outside the fresh-open branch - `
        + 'locally-streamed prose would be overwritten by a lagging snapshot');
    }
  }
  if (protectedAdoptions < 2) {
    bad.push(`reconcileHistory must keep both protected snapshot adoptions (found ${protectedAdoptions})`);
  }
  return bad;
}
for (const problem of prosePreservationFailures(app)) fail(problem);
                                                                             
if (!/An EMPTY snapshot is NEVER authoritative emptiness/.test(app)) {
  fail('reconcileHistory must keep the empty-snapshot guard (never blank a populated chat)');
}
if (!/incoming\.length >= local\.length \? preserveLocalProse\(incoming, local(, live)?\) : local/.test(app)) {
  fail('reconcileHistory must keep the longer local set when the snapshot is shorter (only adopt once caught up)');
}

                                                                                 
if (!/const THREAD_LS_KEY = 'apex\.openThread'/.test(app)) {
  fail('app.js must persist the open thread under apex.openThread');
}
if (!/function persistOpenThread\(\)/.test(app) || !/function loadPersistedThread\(sid\)/.test(app)) {
  fail('app.js must define persistOpenThread() and loadPersistedThread(sid)');
}
                                                                              
const cacheFn = app.slice(app.indexOf('function cacheOpenMessages('), app.indexOf('function cacheOpenMessages(') + 1600);
if (!/persistOpenThread\(\)/.test(cacheFn)) {
  fail('cacheOpenMessages() must call persistOpenThread()');
}
                                                                               
                                                                                
if (!/const persisted = loadPersistedThread\(id\);/.test(app) || !/cached \|\| persisted \|\| \[\]/.test(app)) {
  fail('openChat must fall back to the persisted thread (cached || persisted || []) when the in-memory cache misses');
}
                                                                                   
                                                                                             
if (!/\.slice\(-200\)/.test(app)) {
  fail('persistOpenThread must bound the persisted thread (last 200 messages)');
}

                                                                                 
                                                                                  
                                                                                   
                                                                               
function fullContentCap(source) {
  const match = /CONTENT_CAP = full \? ([0-9_]+) : 40000/.exec(source);
  return match ? Number(match[1].replace(/_/g, '')) : 0;
}
if (fullContentCap(appTsx) < 400_000 || fullContentCap(appTsx) > 24 * 1024 * 1024) {
  fail('src/App.tsx full-history content cap must stay useful and below the 32MiB reassembly backstop');
}
if (fullContentCap(main) < 400_000 || fullContentCap(main) > 24 * 1024 * 1024) {
  fail('electron/main.ts full-history content cap must stay useful and below the 32MiB reassembly backstop');
}
if (!/FRAME_BUDGET = full \? 6 \* 1024 \* 1024 : 700 \* 1024/.test(appTsx)
    || !/FRAME_BUDGET = full \? 6 \* 1024 \* 1024 : 700 \* 1024/.test(main)) {
  fail('both full-history builders must keep the 6MiB pre-fragment budget');
}
if (!/group\.encodedBytes > 32 \* 1024 \* 1024/.test(app)) {
  fail('phone history reassembly must retain the 32MiB aggregate safety valve');
}
                                                                               
                                                                               
                              
if (!/trimMobileHistoryToByteBudget\(built, FRAME_BUDGET\)/.test(appTsx) ||
    !/trimMobileHistoryToByteBudget\(built, FRAME_BUDGET\)/.test(main)) {
  fail('both history paths must use the shared exact frame-budget helper');
}
if (!/const historyMessages = full \? allMsgs : allMsgs\.slice\(-200\)/.test(appTsx) ||
    !/const historyMessages = full \? allStoreMsgs : allStoreMsgs\.slice\(-200\)/.test(main)) {
  fail('both full-history paths must preserve the complete message window before chunking');
}
if (/const sizeOf = \(\)[\s\S]{0,240}?JSON\.stringify\(built\)/.test(appTsx) ||
    /const sizeOf = \(\)[\s\S]{0,240}?JSON\.stringify\(built\)/.test(main)) {
  fail('quadratic whole-array history re-encoding returned');
}

                                                                                 
{
  const m = sw.match(/apex-portal-v(\d+)/);
  if (!m || Number(m[1]) < 39) {
    fail(`sw.js cache must be >= apex-portal-v39 so the PWA fetches the new app.js (found ${m ? m[0] : 'none'})`);
  }
}

                                                                                   
                                                                                
                                                                               
const proseMutations = [
  ['the ternary adoption drops preservation and takes the raw snapshot',
    app.replace(/incoming\.length >= local\.length \? preserveLocalProse\(incoming, [A-Za-z_$][\w$]*, live\) : local/,
      'incoming.length >= local.length ? incoming : local')],
  ['the settled adoption drops preservation and takes the raw snapshot',
    app.replace(/const settled = preserveLocalProse\(incoming, [A-Za-z_$][\w$]*, live\);/, 'const settled = incoming;')],
  ['preservation stops being told which turn is live (a lagging snapshot blanks it)',
    app.replace(/preserveLocalProse\(incoming, ([A-Za-z_$][\w$]*), live\)/g, 'preserveLocalProse(incoming, $1)')],
];
let proseSurvivors = 0;
for (const [name, mutated] of proseMutations) {
  if (mutated === app) { console.error(`check-mobile-history-integrity: FAIL - mutation probe did not apply: ${name}`); proseSurvivors++; continue; }
  if (prosePreservationFailures(mutated).length === 0) {
    console.error(`check-mobile-history-integrity: FAIL - mutation survived: ${name}`);
    proseSurvivors++;
  }
}
if (proseSurvivors) process.exit(1);

console.log(`check-mobile-history-integrity: OK (${proseMutations.length}/${proseMutations.length} prose-preservation mutations rejected)`);
