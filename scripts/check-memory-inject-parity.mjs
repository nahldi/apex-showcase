#!/usr/bin/env node
                                                                             
                                                                                
                                                                                  
                                                                                
                                                                                  
                                                                            
                                                                                
                                                              
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let failures = 0;
const ok = (m) => console.log(`ok: ${m}`);
const fail = (m) => { console.error(`FAIL: ${m}`); failures++; };
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

const main = read('electron/main.ts');
const chat = read('src/components/ChatPane.tsx');

                                                                          
const capM = main.match(/const CORE_MEMORY_CAP_CHARS = (\d+)/);
if (!capM) { fail('CORE_MEMORY_CAP_CHARS constant not found in main.ts'); }
const cap = capM ? Number(capM[1]) : 0;
if (cap >= 6000) ok(`CORE_MEMORY_CAP_CHARS = ${cap} (write-cap; single source of truth)`);
else fail(`CORE_MEMORY_CAP_CHARS = ${cap} is implausibly small`);

                                                                               
const injectSites = main.match(/newestCompleteMemoryEntries\(fs\.readFileSync\(memPath, 'utf-?8'\), ([A-Za-z0-9_]+)\)/g) || [];
if (injectSites.length < 2) fail(`expected >=2 main.ts memory inject sites, found ${injectSites.length}`);
let allConst = injectSites.length >= 2;
for (const s of injectSites) {
  if (!/CORE_MEMORY_CAP_CHARS/.test(s)) { allConst = false; fail(`main.ts memory inject site uses a hardcoded budget, must be CORE_MEMORY_CAP_CHARS: ${s}`); }
}
if (allConst) ok(`both main.ts inject sites bind to CORE_MEMORY_CAP_CHARS (subagent + main re-inject)`);

                                                                               
if (/newestCompleteMemoryEntries\(fs\.readFileSync\(memPath, 'utf-?8'\), \d/.test(main))
  fail('a main.ts memory inject site still uses a hardcoded numeric budget (must be CORE_MEMORY_CAP_CHARS)');
else ok('no main.ts memory inject site uses a hardcoded numeric budget');

                                                                             
                                                                                 
const chatM = chat.match(/# Project memory \(\.apex\/MEMORY\.md[^`]*\)\\n\$\{projMem\.slice\(0, (\d+)\)\}/);
if (!chatM) { fail('ChatPane.tsx MEMORY.md inject slice not found'); }
else {
  const chatBudget = Number(chatM[1]);
  if (chatBudget >= cap) ok(`ChatPane.tsx injects projMem.slice(0, ${chatBudget}) >= cap ${cap} (whole file injects interactive)`);
  else fail(`ChatPane.tsx injects only ${chatBudget} < cap ${cap} - standing orders can truncate off the top`);
}

                                                                          
                                                                           
                                                                         
                              

const entryRe = /let \{ payload \} = args;\s*\n\s*let \{ messages \} = args;\s*\n\s*const \{ emit, ac \} = args;\s*\n\s*payload = withNewestCompleteProjectMemory\(payload\);/;
                                                                             
                                                                           

const openaiRe = /if \(provider === 'openai'\) payload = withNewestCompleteProjectMemory\(payload\);\s*\n\s*const codexPayload = provider === 'openai' \? \{ \.\.\.enrichedCodexPayload\(payload\), persistThread: true \} : payload;/;
if (entryRe.test(main)) ok('callClaudeStream entry applies withNewestCompleteProjectMemory (Claude/xAI/Moonshot + workers)');
else fail('callClaudeStream entry no longer applies withNewestCompleteProjectMemory');
if (openaiRe.test(main)) ok('interactive OpenAI branch wraps payload in withNewestCompleteProjectMemory before codexBridge.chat');
else fail('interactive OpenAI branch (claude:chat, persistThread:true site) does NOT apply withNewestCompleteProjectMemory - GPT lane sees stale oldest-prefix memory');

                                                                                
                                                                                       
                                                                            
                                                                               
const boundaryMatch = main.match(/const nextBlock = tail\.search\((\/[^\n;]+\/)\);/);
if (!boundaryMatch) fail('withNewestCompleteProjectMemory nextBlock boundary search not found');
else {
  const litSrc = boundaryMatch[1];
  if (litSrc.includes('# Second brain|')) ok('boundary regex lists # Second brain as a safe end-boundary');
  else fail('boundary regex does NOT list # Second brain - normalization can swallow the Second Brain block');
  let boundaryRe = null;
  try { boundaryRe = new Function(`return ${litSrc};`)(); } catch (e) { fail(`boundary regex did not evaluate: ${e.message}`); }
  if (boundaryRe) {
    const tailFix = '\nold stale memory line\nmore stale memory\n\n# Second brain (compounding knowledge vault)\nBRAIN CONTENT\n\n<available_skills note="x">';
    const idx = tailFix.search(boundaryRe);
    const brainAt = tailFix.indexOf('\n\n# Second brain');
    if (idx === brainAt && idx >= 0) ok('behavior: boundary stops replacement BEFORE the Second Brain block (brain text preserved)');
    else fail(`behavior: boundary matched at ${idx}, expected ${brainAt} - Second Brain text would be replaced`);
  }
}

                                                                                  
                                                                                         
                                                                               
                                               
const writerRe = /if \(appended\.length > CORE_MEMORY_CAP_CHARS\) \{[\s\S]{0,700}?pinState = loadMaintenanceStateStrict\(\);[\s\S]{0,600}?return \{ ok: false,[\s\S]{0,600}?pinLookup = \(blockLines\) => isCoreBlockPinned\(pinState, ws, blockLines\);[\s\S]{0,200}?const capped = evictOldestCoreEntriesToCap\(appended, CORE_MEMORY_CAP_CHARS, pinLookup\);\s*\n\s*if \(capped === null\) \{\s*\n\s*return \{ ok: false,[\s\S]{0,500}?writeCoreMemoryDurableSync\(file, capped\);/;
if (writerRe.test(main)) ok('appendProjectMemoryLine: strict pin-state load ONCE (refuse on corrupt) -> capped eviction -> refuse on null -> write');
else fail('appendProjectMemoryLine no longer does strict-load-once + capped eviction + null refusal before writing');

                                                                           
                                                                           
                                                                            
                                                                              
                                                                               
                                                                      
                                                                             
                                                                               
                                                   
const strictRe = /function loadMaintenanceStateStrict\(\)[\s\S]{0,400}?try \{\s*\n\s*st = fs\.statSync\(memoryMaintenanceFile\);\s*\n\s*\} catch \(err\) \{\s*\n\s*if \(\(err as NodeJS\.ErrnoException\)\?\.code === 'ENOENT'\) return emptyMaintenanceState\(\);\s*\n\s*throw err;[\s\S]{0,200}?if \(!st\.isFile\(\)\) throw new Error[\s\S]{0,200}?const raw = JSON\.parse\(fs\.readFileSync\(memoryMaintenanceFile, 'utf8'\)\);[^\n]*\n\s*if \(!raw \|\| typeof raw !== 'object' \|\| Array\.isArray\(raw\)\) throw new Error/;
if (strictRe.test(main)) ok('loadMaintenanceStateStrict: statSync ENOENT-only absence, rethrow other stat errors, regular-file + object-parse required');
else fail('strict stat/parse validation missing/weakened in loadMaintenanceStateStrict (existsSync conflates unreadable with absent)');
                                                                              
                                                                           
                                    
const strictPinsRe = /if \(raw\.pins === undefined\) return s;[^\n]*\n\s*if \(raw\.pins === null \|\| typeof raw\.pins !== 'object' \|\| Array\.isArray\(raw\.pins\)\) throw new Error\('memory maintenance pins is not an object'\)[\s\S]{0,500}?throw new Error\('memory maintenance pin record is malformed'\)/;
if (strictPinsRe.test(main)) ok('strict loader: pins undefined=empty, null=malformed, per-record boolean-pinned validation with fail-closed throws');
else fail('strict loader pins/record validation missing or weakened (null pins must throw, undefined = empty)');
                                                                                
                                                                             
const blockPinRe = /function isCoreBlockPinned\(pinState: MemoryMaintenanceState, ws: string, blockLines: string\[\]\): boolean \{\s*\n\s*for \(const rawLine of blockLines\)/;
if (blockPinRe.test(main)) ok('isCoreBlockPinned iterates every bullet line of the block (nested pins protect the parent block)');
else fail('block-level pin lookup missing - a pinned nested bullet could be evicted with its parent');
const strictOccurrences = (main.match(/loadMaintenanceStateStrict\(\)/g) || []).length;
if (strictOccurrences === 2) ok('strict loader: exactly one call site + one definition (single load per append, no per-bullet reparse)');
else fail(`expected exactly 1 call site + 1 definition of loadMaintenanceStateStrict, found ${strictOccurrences} occurrences`);
const sStart = main.indexOf('function loadMaintenanceStateStrict(');
const sEnd = sStart >= 0 ? main.indexOf('\n}\n', sStart) : -1;
if (sStart < 0 || sEnd < 0) fail('loadMaintenanceStateStrict not found in main.ts');
else {
  const sSrcFull = main.slice(sStart, sEnd + 2);
  const sSrc = sSrcFull
    .replace('): MemoryMaintenanceState {', ') {')
    .replace('(err as NodeJS.ErrnoException)?.code', 'err?.code');
                                                                                
                                                                               
                                                                             
                               
  const codeOnly = (s) => s.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/.*$/, '')).join('\n');
  if (!codeOnly(sSrc).includes('loadMaintenanceState(')) ok('strict loader never calls forgiving loadMaintenanceState (no reread/TOCTOU)');
  else fail('strict loader calls loadMaintenanceState() - second read reintroduces the TOCTOU/fail-open gap');
  if ((sSrc.match(/readFileSync/g) || []).length === 1 && (sSrc.match(/JSON\.parse/g) || []).length === 1)
    ok('strict loader: exactly one readFileSync + one JSON.parse');
  else fail('strict loader must read and parse the file exactly once');
  let mk = null;
  try {
    mk = new Function('fs', 'memoryMaintenanceFile', 'emptyMaintenanceState', 'loadMaintenanceState', `${sSrc}; return loadMaintenanceStateStrict;`);
  } catch (e) { fail(`loadMaintenanceStateStrict did not evaluate as JS after type-strip: ${e.message}`); }
  if (mk) {
    let forgivingCalls = 0;
    const forgivingSpy = () => { forgivingCalls++; return { pins: {} }; };
    const run = (fsStub) => mk(fsStub, 'mem.json', () => ({ pins: {} }), forgivingSpy);
    const regular = { isFile: () => true };
    const statOk = (content) => ({ statSync: () => regular, readFileSync: () => content });
    const errWithCode = (code) => { const e = new Error(code); e.code = code; return e; };
    try {
      const r = run({ statSync: () => { throw errWithCode('ENOENT'); }, readFileSync: () => { throw new Error('unreachable'); } })();
      if (r && r.pins && Object.keys(r.pins).length === 0) ok('behavior: stat ENOENT = valid absent/empty pin state (no throw)');
      else fail('behavior: ENOENT case did not return an empty state');
    } catch { fail('behavior: stat ENOENT must NOT throw'); }
    let readCalls = 0;
    let threwStat = false;
    try { run({ statSync: () => { throw errWithCode('EACCES'); }, readFileSync: () => { readCalls++; return '{}'; } })(); } catch { threwStat = true; }
    if (threwStat && readCalls === 0) ok('behavior: stat EACCES THROWS before any read (unreadable is never conflated with absent)');
    else fail(`behavior: stat EACCES ${threwStat ? '' : 'did not throw'}${readCalls ? ' and the file was still read' : ''} (fail-open)`);
    let threwDir = false;
    try { run({ statSync: () => ({ isFile: () => false }), readFileSync: () => '{}' })(); } catch { threwDir = true; }
    if (threwDir) ok('behavior: non-regular-file maintenance path THROWS');
    else fail('behavior: non-regular file accepted');
    let threwCorrupt = false;
    try { run(statOk('{not valid json'))(); } catch { threwCorrupt = true; }
    if (threwCorrupt) ok('behavior: corrupt maintenance JSON THROWS (fail closed - never silently empty pins)');
    else fail('behavior: corrupt maintenance JSON was silently accepted (fail-open regression)');
    let threwArray = false;
    try { run(statOk('[1,2]'))(); } catch { threwArray = true; }
    if (threwArray) ok('behavior: valid-JSON-but-not-object maintenance file THROWS');
    else fail('behavior: non-object maintenance JSON accepted');
    let threwRead = false;
    try { run({ statSync: () => regular, readFileSync: () => { throw errWithCode('EACCES'); } })(); } catch { threwRead = true; }
    if (threwRead) ok('behavior: unreadable maintenance file THROWS');
    else fail('behavior: unreadable maintenance file accepted');
    let threwNullPins = false;
    try { run(statOk('{"pins":null}'))(); } catch { threwNullPins = true; }
    if (threwNullPins) ok('behavior: pins:null is MALFORMED and THROWS (only undefined means absent/empty)');
    else fail('behavior: pins:null accepted as empty (fail-open regression)');
    try {
      const r = run(statOk('{"other":1}'))();
      if (r && r.pins && Object.keys(r.pins).length === 0) ok('behavior: valid object without pins = valid empty pin state');
      else fail('behavior: pins-absent object did not yield empty pins');
    } catch { fail('behavior: valid object without pins must not throw'); }
    try {
      const r = run(statOk('{"pins":{"k1":{"pinned":true,"ts":"x"},"k2":{"pinned":false}}}'))();
      if (r.pins.k1 && r.pins.k1.pinned === true && r.pins.k1.ts === 0 && r.pins.k2 && r.pins.k2.pinned === false)
        ok('behavior: well-formed pins normalized from the SAME parsed object (boolean pinned kept, ts numeric-coerced)');
      else fail('behavior: well-formed pins not normalized correctly');
    } catch { fail('behavior: well-formed pins must not throw'); }
    let threwPinsArr = false;
    try { run(statOk('{"pins":[1]}'))(); } catch { threwPinsArr = true; }
    if (threwPinsArr) ok('behavior: pins-as-array THROWS');
    else fail('behavior: pins-as-array accepted');
    let threwBadRec = false;
    try { run(statOk('{"pins":{"k":{"pinned":"yes"}}}'))(); } catch { threwBadRec = true; }
    if (threwBadRec) ok('behavior: malformed pin record (non-boolean pinned) THROWS (fail closed, never reads as unpinned)');
    else fail('behavior: malformed pin record accepted (fail-open regression)');
    let threwNullRec = false;
    try { run(statOk('{"pins":{"k":null}}'))(); } catch { threwNullRec = true; }
    if (threwNullRec) ok('behavior: null pin record THROWS');
    else fail('behavior: null pin record accepted');
    try {
      const longKey = 'k'.repeat(1_500);
      const r = run(statOk(`{"pins":{"${longKey}":{"pinned":true},"ok":{"pinned":true}}}`))();
      if (!r.pins[longKey] && r.pins.ok) ok('behavior: over-bound key skipped (same key bound as loadMaintenanceState), valid keys kept');
      else fail('behavior: key bound not preserved');
    } catch { fail('behavior: over-bound key must be skipped, not throw'); }
    if (forgivingCalls === 0) ok('behavior: forgiving loadMaintenanceState was NEVER invoked by the strict loader');
    else fail(`behavior: strict loader invoked forgiving loadMaintenanceState ${forgivingCalls}x (reread/TOCTOU)`);
  }
}

                                                                              
                                                                            
                                                                             
                                                                        
const fnStart = main.indexOf('function evictOldestCoreEntriesToCap(');
const fnEnd = fnStart >= 0 ? main.indexOf('\n}\n', fnStart) : -1;
if (fnStart < 0 || fnEnd < 0) fail('evictOldestCoreEntriesToCap not found in main.ts');
else {
  const jsSrc = main.slice(fnStart, fnEnd + 2)
    .replace('body: string,', 'body,')
    .replace('cap: number,', 'cap,')
    .replace('isPinned?: (blockLines: string[]) => boolean,', 'isPinned,')
    .replace('): string | null {', ') {')
    .replace('const bulletIdx: number[] = []', 'const bulletIdx = []')
    .replace('const blocks: Array<{ start: number; end: number }> = []', 'const blocks = []')
    .replace('new Set<number>()', 'new Set()');
  let evict;
  try {
    evict = new Function(`${jsSrc}; return evictOldestCoreEntriesToCap;`)();
  } catch (e) {
    fail(`evictOldestCoreEntriesToCap did not evaluate as JS after type-strip: ${e.message}`);
  }
  if (evict) {
                                                                               
    const header = '# Project memory\n\n\nDurable learnings. Keep sharp.\n';
    const bullets = [];
    for (let i = 0; i < 40; i++) bullets.push(`- (2026-07-${String((i % 28) + 1).padStart(2, '0')}) [fact] entry ${i} ${'x'.repeat(300)}`);
    const big = header + bullets.join('\n') + '\n';
    const capped = evict(big, cap);
    if (capped !== null && capped.length <= cap) ok(`behavior: over-cap body (${big.length}) evicted down to ${capped.length} <= cap ${cap}`);
    else fail(`behavior: over-cap body not reduced to <= cap ${cap} (got ${capped === null ? 'null' : capped.length})`);
    if (capped !== null && capped.startsWith(header)) ok('behavior: preamble retained byte-for-byte (incl. triple newline)');
    else fail('behavior: preamble was altered or evicted');
    if (capped !== null && capped.includes('entry 39')) ok('behavior: newest (just-appended) entry retained');
    else fail('behavior: newest entry was evicted');
    if (capped !== null && !capped.includes('entry 0 ') && capped.includes('entry 38')) ok('behavior: oldest entries evicted first, newest kept');
    else fail('behavior: eviction order wrong (oldest must go first, newest must stay)');
    const small = header + '- (2026-07-21) [fact] tiny\n';
    if (evict(small, cap) === small) ok('behavior: under-cap body returned unchanged');
    else fail('behavior: under-cap body was modified');
    const pinnedKept = evict(big, cap, (blockLines) => blockLines.some((l) => l.includes('entry 1 ')));
    if (pinnedKept !== null && pinnedKept.includes('entry 1 ')) ok('behavior: pinned oldest entry survives eviction');
    else fail('behavior: pinned entry was evicted (or refusal misfired)');
                                                                                
                                                                  
    const multi = header
      + '- (2026-07-01) [gotcha] oldest multi-line entry ' + 'y'.repeat(200) + '\n'
      + '  continuation line one ORPHANMARK\n'
      + '  continuation line two ORPHANMARK\n'
      + bullets.slice(0, 30).join('\n') + '\n';
    const multiCapped = evict(multi, cap);
    if (multiCapped !== null && !multiCapped.includes('oldest multi-line entry') && !multiCapped.includes('ORPHANMARK'))
      ok('behavior: multi-line oldest entry evicted WHOLE (continuation lines removed, no orphans)');
    else fail('behavior: continuation lines orphaned (or multi-line oldest entry not evicted)');
                                                                               
                                                                  
    const impossible = evict(big, cap, () => true);
    if (impossible === null) ok('behavior: all-old-entries-pinned over-cap case returns null (refusal, never over-cap output)');
    else fail(`behavior: pinned-impossible case returned a ${impossible.length}-char body instead of null`);
    const singleBullet = header + '- (2026-07-21) [fact] huge ' + 'z'.repeat(cap) + '\n';
    if (evict(singleBullet, cap) === null) ok('behavior: single over-cap newest-only entry returns null (newest never evicted)');
    else fail('behavior: newest-only over-cap body was not refused');
                                                                             
                                                                                
                                                                                
                                                                          
    const nested = header
      + '- (2026-07-01) [gotcha] parent entry ' + 'y'.repeat(200) + '\n'
      + '  - nested sub-bullet NESTMARK\n'
      + bullets.slice(0, 30).join('\n') + '\n';
    const nestedCapped = evict(nested, cap);
    if (nestedCapped !== null && !nestedCapped.includes('parent entry') && !nestedCapped.includes('NESTMARK'))
      ok('behavior: indented nested bullet evicted only WITH its whole parent entry (no orphan)');
    else fail('behavior: nested sub-bullet orphaned (treated as its own top-level entry) or parent not evicted');
    const nestedPinnedParent = evict(nested, cap, (blockLines) => blockLines.some((l) => l.includes('parent entry')));
    if (nestedPinnedParent !== null && nestedPinnedParent.includes('NESTMARK') && nestedPinnedParent.includes('parent entry'))
      ok('behavior: nested bullet survives with its pinned parent');
    else fail('behavior: nested bullet did not survive with its pinned parent');
                                                                                
                                                                              
    const nestedChildPinned = evict(nested, cap, (blockLines) => blockLines.some((l) => l.trim().startsWith('- ') && l.includes('NESTMARK')));
    if (nestedChildPinned !== null && nestedChildPinned.length <= cap && nestedChildPinned.includes('NESTMARK') && nestedChildPinned.includes('parent entry'))
      ok('behavior: pinned NESTED child (parent unpinned) preserves the whole parent block');
    else fail('behavior: block with a pinned nested child was evicted (nested pins ignored)');
                                                                               
                                                                                   
    let threw = false;
    const throwing = evict(big, cap, () => { threw = true; throw new Error('pin store unreadable'); });
    if (threw && throwing === null) ok('behavior: throwing pin lookup fails CLOSED (refusal, nothing evicted)');
    else fail(`behavior: throwing pin lookup did not refuse (got ${throwing === null ? 'null without invoking predicate' : 'an evicted body - fail-open'})`);
  }
}

                                                                                 
                                                                              
                                                                             
const mutOpenai = main.replace(/[ \t]*if \(provider === 'openai'\) payload = withNewestCompleteProjectMemory\(payload\);\r?\n/, '');
if (mutOpenai !== main && !openaiRe.test(mutOpenai)) ok('mutation: removing the openai-only withNewestCompleteProjectMemory reassignment is detected');
else fail('mutation: guard would NOT catch removal of the OpenAI normalizer reassignment (toothless)');
const mutWriter = main.replace('const capped = evictOldestCoreEntriesToCap(appended, CORE_MEMORY_CAP_CHARS, pinLookup);', 'const capped = appended;');
if (mutWriter !== main && !writerRe.test(mutWriter)) ok('mutation: removing the writer cap is detected');
else fail('mutation: guard would NOT catch removal of the writer cap (toothless)');
const mutStrictSwap = main.replace('pinState = loadMaintenanceStateStrict();', 'pinState = loadMaintenanceState();');
if (mutStrictSwap !== main && !writerRe.test(mutStrictSwap)) ok('mutation: swapping the strict loader for forgiving loadMaintenanceState is detected');
else fail('mutation: guard would NOT catch bypassing strict validation via loadMaintenanceState (toothless)');
const mutStrictThrow = main.replace(/\s*if \(!raw \|\| typeof raw !== 'object' \|\| Array\.isArray\(raw\)\) throw new Error\([^\n]*\n/, '\n');
if (mutStrictThrow !== main && !strictRe.test(mutStrictThrow)) ok('mutation: removing the strict object-validation throw is detected');
else fail('mutation: guard would NOT catch removal of the object-validation throw (toothless)');
const strictSliceForMut = sStart >= 0 && sEnd >= 0 ? main.slice(sStart, sEnd + 2) : '';
const mutRereadSlice = strictSliceForMut.replace('const s = emptyMaintenanceState();', 'return loadMaintenanceState();');
const mutRereadCode = mutRereadSlice.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\/\/.*$/, '')).join('\n');
if (strictSliceForMut && mutRereadSlice !== strictSliceForMut && mutRereadCode.includes('loadMaintenanceState('))
  ok('mutation: reintroducing a forgiving loadMaintenanceState() reread inside the strict loader is detected');
else fail('mutation: guard would NOT catch a forgiving reread inside the strict loader (toothless)');
const mutBadRec = main.replace("throw new Error('memory maintenance pin record is malformed');", 'continue;');
if (mutBadRec !== main && !strictPinsRe.test(mutBadRec)) ok('mutation: downgrading the malformed-pin-record throw to a skip is detected');
else fail('mutation: guard would NOT catch removal of the malformed-pin-record refusal (toothless)');
const mutStatOpen = main.replace(/throw err; \/\/ EACCES[^\n]*/, 'return emptyMaintenanceState();');
if (mutStatOpen !== main && !strictRe.test(mutStatOpen)) ok('mutation: downgrading non-ENOENT stat errors to absent/empty is detected');
else fail('mutation: guard would NOT catch the stat fail-open (toothless)');
const mutNullPins = main.replace('if (raw.pins === undefined) return s;', 'if (raw.pins === undefined || raw.pins === null) return s;');
if (mutNullPins !== main && !strictPinsRe.test(mutNullPins)) ok('mutation: treating pins:null as absent/empty again is detected');
else fail('mutation: guard would NOT catch the pins:null fail-open (toothless)');
const mutRefusal = main.replace(/if \(capped === null\) \{\s*\n\s*return \{ ok: false,[^\n]*\n\s*\}/, '');
if (mutRefusal !== main && !writerRe.test(mutRefusal)) ok('mutation: removing the null-refusal branch is detected');
else fail('mutation: guard would NOT catch removal of the null-refusal branch (toothless)');
const mutBoundary = main.replace('# Second brain|', '');
const mutBoundaryLit = mutBoundary.match(/const nextBlock = tail\.search\((\/[^\n;]+\/)\);/)?.[1] || '';
if (mutBoundary !== main && !mutBoundaryLit.includes('# Second brain|')) ok('mutation: removing the Second Brain boundary is detected');
else fail('mutation: guard would NOT catch removal of the Second Brain boundary (toothless)');

if (failures) { console.error(`\ncheck-memory-inject-parity: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-memory-inject-parity: all checks passed');
