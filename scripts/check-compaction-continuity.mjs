#!/usr/bin/env node
                                                                                 
                                                                            
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const snapshot = {
  types: read('src/types.ts'),
  store: read('src/stores/sessions.ts'),
  chat: read('src/components/ChatPane.tsx'),
  overlay: read('src/components/CompactionOverlay.tsx'),
  meter: read('src/components/chat/ContextMeter.tsx'),
  pkg: read('package.json'),
};

function validate(s) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  need(/interface PendingCompaction/.test(s.types) && /pendingCompaction\?: PendingCompaction/.test(s.types),
    'Session must persist a typed pendingCompaction marker');
  need(/interface ContextCompactionBoundary/.test(s.types) && /contextCompactionBoundary\?: ContextCompactionBoundary/.test(s.types),
    'Session must persist the post-compaction context boundary');
  need(/function mergePendingCompaction/.test(s.store)
    && /local\.pending && incoming\.pending/.test(s.store)
    && /reason: local\.reason === 'manual' \|\| incoming\.reason === 'manual' \? 'manual' : 'auto'/.test(s.store),
    'peer merge must be monotonic; equal-revision clear wins and manual wins');
  need(/queueCompaction: \(sessionId: string, reason: 'auto' \| 'manual'\) => boolean/.test(s.store)
    && /consumeQueuedCompaction: \(sessionId: string\) => PendingCompaction \| null/.test(s.store),
    'store must expose atomic queue and consume actions');
  need(/queueCompaction\(sessionId, reason\)/.test(s.store)
    && /consumeQueuedCompaction\(sessionId\)/.test(s.store)
    && /pending: false/.test(s.store),
    'queue/consume implementations and durable clear tombstone must exist');

  const executor = s.chat.slice(s.chat.indexOf('async function onCompact'), s.chat.indexOf('function expandSessionMentions'));
  const activeGate = executor.slice(
    executor.indexOf("const reason: 'auto' | 'manual'"),
    executor.indexOf('if (usesPaneCompactingFlag && compactingRef.current)'),
  );
  need(/if \(isSessionTurnLive\(s\.id\)\)/.test(activeGate)
    && /queueCompaction\(s\.id, reason\)/.test(activeGate),
    'active manual/auto compaction must queue instead of dispatch');
  need(!/if \(isSessionTurnLive\(s\.id\)\)[\s\S]{0,500}stopStream\(/.test(executor),
    'active compaction gate must never stop the turn');
  const drain = executor.slice(executor.indexOf('COMPACTION_QUEUE_DRAIN_START'), executor.indexOf('COMPACTION_QUEUE_DRAIN_END'));
  const consumeAt = drain.indexOf('consumeQueuedCompaction');
  const persistAt = drain.indexOf('forcePersistNow');
  const dispatchAt = drain.indexOf("cab:compact-current");
  need(consumeAt >= 0 && persistAt > consumeAt && dispatchAt > persistAt,
    'idle drain must atomically consume/clear, persist, then dispatch exactly once');
  need(/if \(isSessionTurnLive\(session\.id\)\)[\s\S]{0,260}queueCompaction\(session\.id, queued\.reason\)/.test(drain),
    'reactivation after claim must requeue without dispatch');
  need(/compactionQueueDrainInFlight\.delete\(session\.id\)[\s\S]{0,900}compactionDrainRearmedRef\.current\.add\(session\.id\)[\s\S]{0,180}setCompactionDrainEpoch\(\(epoch\) => epoch \+ 1\)/.test(drain),
    'failed persistence must re-arm once after releasing the drain lock');
  need(/function waitForCompactionRetry\(ms: number\): Promise<void>[\s\S]{0,180}globalThis\.setTimeout\(resolve, ms\)/.test(s.chat)
    && /await waitForCompactionRetry\(750\)/.test(drain)
    && !/new Promise<void>\(\(resolve\) => safeTimeout\(resolve, 750\)\)/.test(drain),
    'persistence retry delay must survive ChatPane unmount so finally releases the drain lock');
  need(/recordContextCompactionBoundary\(s\.id\)/.test(executor),
    'native GPT success must record a durable context boundary');
  const usageHelper = s.chat.slice(
    s.chat.indexOf('function contextUsageForSession(session: Session | undefined)'),
    s.chat.indexOf('// A clear receipt may need one bounded persistence retry.'),
  );
  need(/const boundary = session\?\.contextCompactionBoundary;/.test(usageHelper)
    && /contextMessages = boundaryIndex >= 0/.test(usageHelper)
    && /const contextRecalculating = !!boundary/.test(usageHelper),
    'shared meter/supervisor math must ignore pre-boundary text/usage and expose unknown state');
  need(/recalculating\?: boolean/.test(s.meter)
    && /Recalculating context/.test(s.meter)
    && /compactionQueued/.test(s.meter)
    && /Waiting for fresh provider usage/.test(s.meter),
    'ContextMeter must render queued and honest recalculating states');
  need(/"check:compaction-continuity": "node scripts\/check-compaction-continuity\.mjs"/.test(s.pkg),
    'package.json must register check:compaction-continuity');

                                                                                
                                                                          
                                                                                
                                                                     
  need(/useEffect\(\(\) => \{\s*clearTimers\(\);\s*setExiting\(false\);\s*setState\(null\);\s*\}, \[activeSessionId\]\);/.test(s.overlay),
    'CompactionOverlay must clear overlay state when activeSessionId changes');
  const stuckMatch = /const STUCK_START_MS = ([0-9_]+);/.exec(s.overlay);
  const stuckMs = stuckMatch ? Number(stuckMatch[1].replace(/_/g, '')) : 0;
  need(stuckMs >= 180000,
    "stuck 'start' watchdog must exist and stay >= 3 minutes (Claude compaction is genuinely slow)");
  need(/stuckTimer\.current = setTimeout\(/.test(s.overlay)
    && /if \(stuckTimer\.current != null\) \{\s*clearTimeout\(stuckTimer\.current\);/.test(s.overlay),
    'watchdog must be armed on start and cancelled through clearTimers');
  need(/clearTimers\(\);[\s\S]{0,900}detail\.phase === 'done'/.test(s.overlay),
    'every incoming phase must cancel the watchdog before handling done/error');
  need(/prev && prev\.phase === 'start' \? null : prev/.test(s.overlay),
    "watchdog must fail soft and only clear a still-stuck 'start' phase");
  need(/const compactionOwnedSessionRef = useRef<string \| null>\(null\);/.test(s.chat),
    'ChatPane must record which session THIS pane put into the shared in-flight lock');
  const count = (hay, re) => (hay.match(re) || []).length;
  const addSites = count(s.chat, /compactionInFlight\.add\(s\.id\);/g);
  const ownSites = count(s.chat, /compactionInFlight\.add\(s\.id\); ownCompactionLock\(s\.id\);/g);
  need(addSites > 0 && addSites === ownSites,
    'EVERY acquire of the cross-pane lock must record pane ownership');
  const delSites = count(s.chat, /compactionInFlight\.delete\(s\.id\);/g);
  const disownSites = count(s.chat, /compactionInFlight\.delete\(s\.id\); disownCompactionLock\(s\.id\);/g);
  need(delSites > 0 && delSites === disownSites,
    'EVERY release of the cross-pane lock must drop pane ownership');
  need(/const owned = compactionOwnedSessionRef\.current;[\s\S]{0,320}compactionInFlight\.delete\(owned\);[\s\S]{0,240}compactingRef\.current = false;[\s\S]{0,80}\}, \[targetId\]\);/.test(s.chat),
    'ChatPane must release only its OWN in-flight entry on unmount and on session change');
  return failures;
}

                                                                                     
                                                                      
const queue = (state, reason, now) => {
  if (state?.pending && (state.reason === 'manual' || reason === 'auto')) return state;
  return {
    revision: Math.max(now, Number(state?.revision || 0) + 1),
    requestedAt: state?.pending ? state.requestedAt : now,
    reason: (state?.pending && state.reason === 'manual') || reason === 'manual' ? 'manual' : 'auto',
    pending: true,
  };
};
const consume = (state) => state?.pending ? [{ ...state }, { ...state, pending: false, revision: state.revision + 1 }] : [null, state];
const merge = (a, b) => {
  if (!a) return b;
  if (!b) return a;
  if (a.revision !== b.revision) return a.revision > b.revision ? a : b;
  return { ...a, pending: a.pending && b.pending, reason: a.reason === 'manual' || b.reason === 'manual' ? 'manual' : 'auto' };
};
const drain = (state, activeBefore, activeAfter) => {
  if (activeBefore || !state?.pending) return { state, dispatches: 0 };
  const [claimed, cleared] = consume(state);
  if (activeAfter) return { state: queue(cleared, claimed.reason, cleared.revision + 1), dispatches: 0 };
  return { state: cleared, dispatches: 1, clearObservedBeforeDispatch: !cleared.pending };
};
let q = queue(null, 'auto', 10);
const duplicateRevision = q.revision;
q = queue(q, 'auto', 11);
if (q.revision !== duplicateRevision) throw new Error('duplicate auto request did not coalesce');
q = queue(q, 'manual', 12);
if (q.reason !== 'manual') throw new Error('manual did not win over queued auto');
const held = drain(q, true, false);
if (held.dispatches || held.state !== q) throw new Error('active request dispatched');
const reactivated = drain(q, false, true);
if (reactivated.dispatches || !reactivated.state.pending) throw new Error('reactivation did not requeue');
const idle = drain(reactivated.state, false, false);
if (idle.dispatches !== 1 || idle.state.pending || !idle.clearObservedBeforeDispatch) throw new Error('idle claim was not clear-first/exactly-once');
if (drain(idle.state, false, false).dispatches !== 0) throw new Error('remount redispatched consumed request');
if (queue(idle.state, 'auto', 100).reason !== 'auto') throw new Error('old manual tombstone tainted a new auto request');

const simulatePersistFailure = (postUnlockRearm) => {
  let pending = true;
  let locked = false;
  let scheduledRenders = 1;
  let attempts = 0;
  let rearmed = false;
  while (scheduledRenders > 0) {
    scheduledRenders -= 1;
    if (!pending || locked) continue;
    locked = true;
    attempts += 1;
    pending = false;                     
    pending = true;                                        
    if (locked && pending) {
                                                                     
    }
    locked = false;
    if (postUnlockRearm && pending && !rearmed) {
      rearmed = true;
      scheduledRenders += 1;
    }
  }
  return { attempts, pending, rearmed };
};
const stranded = simulatePersistFailure(false);
if (stranded.attempts !== 1 || !stranded.pending) throw new Error('reference model did not reproduce the old stranded queue');
const recovered = simulatePersistFailure(true);
if (recovered.attempts !== 2 || !recovered.pending || !recovered.rearmed) {
  throw new Error('post-lock re-arm was not bounded to one recovery attempt');
}
                                                                               
                                                                                
const retryDelayResolvesAfterUnmount = (mountScoped) => {
  let resolved = false;
  const mountTimers = [];
  const durableTimers = [];
  (mountScoped ? mountTimers : durableTimers).push(() => { resolved = true; });
  mountTimers.length = 0;                            
  durableTimers.forEach((run) => run());
  return resolved;
};
if (retryDelayResolvesAfterUnmount(true)) throw new Error('unmount mutant did not reproduce the stranded retry');
if (!retryDelayResolvesAfterUnmount(false)) throw new Error('durable retry did not resolve after unmount');

const sameRevPending = { revision: 50, requestedAt: 1, reason: 'auto', pending: true };
const sameRevClear = { ...sameRevPending, pending: false };
if (merge(sameRevPending, sameRevClear).pending) throw new Error('peer merge resurrected explicit clear');
const meter = (messages, boundaryId) => {
  const i = messages.findIndex((m) => m.id === boundaryId);
  const fresh = messages.slice(i < 0 ? messages.length : i + 1).findLast((m) => Number(m.usage?.context_entry) > 0);
  return fresh ? { unknown: false, tokens: fresh.usage.context_entry } : { unknown: true, tokens: null };
};
const ms = [{ id: 'old', usage: { context_entry: 90000 } }, { id: 'boundary' }];
if (!meter(ms, 'boundary').unknown || meter([...ms, { id: 'fresh', usage: { context_entry: 1200 } }], 'boundary').tokens !== 1200) {
  throw new Error('meter boundary/fresh-usage replacement failed');
}

const failures = validate(snapshot);
if (failures.length) {
  console.error('check-compaction-continuity: FAIL');
  failures.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

                                                                                  
const mutants = [
  ['types', 'pendingCompaction?: PendingCompaction', 'pendingCompaction?: never'],
  ['store', 'local.pending && incoming.pending', 'incoming.pending'],
  ['store', 'pending: false', 'pending: true'],
  ['chat', 'if (isSessionTurnLive(s.id))', 'if (false)'],
  ['chat', 'recordContextCompactionBoundary(s.id)', 'void 0'],
  ['chat', 'COMPACTION_QUEUE_DRAIN_START', 'REMOVED_DRAIN_START'],
  ['chat', 'setCompactionDrainEpoch((epoch) => epoch + 1)', 'void compactionDrainEpoch'],
  ['chat', 'await waitForCompactionRetry(750);', 'await new Promise<void>((resolve) => safeTimeout(resolve, 750));'],
  ['meter', 'Recalculating context', 'Unknown context'],
  ['overlay', 'setExiting(false);\n    setState(null);\n  }, [activeSessionId]);', 'setExiting(false);\n  }, [activeSessionId]);'],
  ['overlay', 'const STUCK_START_MS = 300_000;', 'const STUCK_START_MS = 5_000;'],
  ['overlay', "prev && prev.phase === 'start' ? null : prev", 'null'],
  ['chat', 'compactionInFlight.add(s.id); ownCompactionLock(s.id);', 'compactionInFlight.add(s.id);'],
  ['chat', 'compactionInFlight.delete(owned);', 'void owned;'],
  ['pkg', '"check:compaction-continuity"', '"check:compaction-continuity-removed"'],
];
for (const [file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error('mutant target missing: ' + file + ':' + from);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (validate(mutant).length === 0) throw new Error('removal mutant survived: ' + file + ':' + from);
}
                                                                              
                                                                                
                                                                                 
                                                                             
                                                                         
  
                                                                             
                                                                                 
                                                                                    
                                                                            
                                                                                
                                                                                
                                                                               
                                              
                                                                             
                                                                
                                                                              
const require_ = createRequire(import.meta.url);
const ts = require_('typescript');
const MAIN_REL = 'electron/main.ts';
const PIN = '\u{1F4CC}';                                                             
const mainSrc = read(MAIN_REL);

const parseMain = (source) => ts.createSourceFile(MAIN_REL, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

function fnIndex(sf) {
  const out = new Map();
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name) out.set(node.name.text, node);
    else if (ts.isVariableDeclaration(node) && node.name && ts.isIdentifier(node.name) && node.initializer
      && (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))) {
      out.set(node.name.text, node.initializer);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sf, visit);
  return out;
}
function callsTo(sf, name) {
  const hits = [];
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) hits.push(node);
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sf, visit);
  return hits;
}
function enclosingStatementText(sf, node) {
  let cur = node;
  while (cur && !ts.isStatement(cur)) cur = cur.parent;
  return cur ? cur.getText(sf) : '';
}
   
                                                                                
                                                                              
                                                     
   
function enclosingFunction(sf, node) {
  let cur = node.parent;
  while (cur) {
    if (ts.isFunctionDeclaration(cur) || ts.isFunctionExpression(cur) || ts.isArrowFunction(cur)
      || ts.isMethodDeclaration(cur)) {
      let name = '<anonymous>';
      if (ts.isFunctionDeclaration(cur) && cur.name) name = cur.name.text;
      else if (ts.isMethodDeclaration(cur) && cur.name && ts.isIdentifier(cur.name)) name = cur.name.text;
      else if (cur.parent && ts.isVariableDeclaration(cur.parent) && ts.isIdentifier(cur.parent.name)) {
        name = cur.parent.name.text;
      }
      return { name, text: cur.getText(sf) };
    }
    cur = cur.parent;
  }
  return { name: '<top-level>', text: sf.getText() };
}

const PRODUCERS = ['operatorStandingOrdersBlock', 'postCompactionRecallBlock'];
const DEDUPE_HELPERS = ['pushSystemBlockOnce', 'systemBlockOnceIn'];
const CANONICAL_PIN_SOURCE = '^\\s*-\\s*' + PIN + '\\s+';

let guardedSeamCount = 0;

function validateMain(source) {
  const out = [];
  const need = (c, m) => { if (!c) out.push(m); };
  let sf;
  try { sf = parseMain(source); } catch (err) { return ['main.ts failed to parse: ' + (err && err.message)]; }
  const fns = fnIndex(sf);

                                                                              
  const push = fns.get('pushSystemBlockOnce');
  const onceIn = fns.get('systemBlockOnceIn');
  need(!!push, 'pushSystemBlockOnce (block-array dedupe chokepoint) must exist');
  need(!!onceIn, 'systemBlockOnceIn (string-concat dedupe chokepoint) must exist');
  if (push) {
    const t = push.getText(sf);
                                                                                
                                                                          
    need(/const tag = namedSystemBlockTag\(/.test(t),
      'pushSystemBlockOnce must derive the named tag from the block text');
    need(/if \(tag && systemBlocks\.some\([^\n]*systemTextHasNamedBlock\([^\n]*\)\) return false;/.test(t),
      'pushSystemBlockOnce must skip a block whose named tag is ALREADY staged in systemBlocks');
  }
  if (onceIn) {
    const t = onceIn.getText(sf);
    need(/const tag = namedSystemBlockTag\(/.test(t),
      'systemBlockOnceIn must derive the named tag from the block text');
    need(/if \(tag && systemTextHasNamedBlock\([^\n]*\)\) return '';/.test(t),
      'systemBlockOnceIn must suppress a block whose named tag is already in the composed prompt');
  }
  const tagsDecl = /NAMED_SYSTEM_BLOCK_TAGS[^=]*=\s*\[([^\]]*)\]/.exec(source);
  need(!!tagsDecl, 'NAMED_SYSTEM_BLOCK_TAGS registry must exist');
  if (tagsDecl) {
    for (const tag of ['operator_standing_orders', 'post_compaction_recall']) {
      need(tagsDecl[1].includes("'" + tag + "'"),
        'NAMED_SYSTEM_BLOCK_TAGS must register ' + tag + ' or the chokepoint silently no-ops for it');
    }
  }
  let seams = 0;
  for (const producer of PRODUCERS) {
    const calls = callsTo(sf, producer).filter((c) => !enclosingStatementText(sf, c).startsWith('function ' + producer));
    need(calls.length > 0, 'no call sites found for ' + producer + ' - seam analysis would be vacuous');
    for (const call of calls) {
      seams++;
      const owner = enclosingFunction(sf, call);
      const stmt = enclosingStatementText(sf, call);
                                                                                    
                                                                                 
      let consumed = DEDUPE_HELPERS.some((h) => new RegExp(h + '\\s*\\(').test(stmt));
      if (!consumed) {
        const decl = /(?:const|let)\s+([A-Za-z0-9_$]+)\s*[:=]/.exec(stmt);
        if (decl) {
          consumed = DEDUPE_HELPERS.some((h) => new RegExp(h + '\\s*\\([^;]*\\b' + decl[1] + '\\b').test(owner.text));
        }
      }
      need(consumed, 'named-block producer ' + producer + ' in ' + owner.name
        + ' reaches the prompt without passing through pushSystemBlockOnce/systemBlockOnceIn'
        + ' - that seam can inject the block twice');
    }
  }
  guardedSeamCount = seams;
  need(seams >= 8, 'expected at least 8 guarded producer call sites across the compose seams, saw ' + seams);

                                                                              
  const listIdx = source.indexOf("if (name === 'memory_list')");
  need(listIdx !== -1, 'memory_list handler must exist');
  if (listIdx !== -1) {
    const listBody = source.slice(listIdx, listIdx + 3200);
    need(/!==\s*curWsKey\)\s*return \[\];/.test(listBody),
      'memory_list must drop entries namespaced to a DIFFERENT workspace');
    need(/\[hidden: legacy entry is not scoped to this workspace\]/.test(listBody),
      'memory_list must WITHHOLD legacy un-namespaced content, not print another workspace it may belong to');
    need(/memoryKeyLooksSecret\s*\(/.test(listBody) && /redactMemoryPreview\s*\(/.test(listBody),
      'memory_list must redact both credential-shaped KEYS and credential-shaped VALUES');
  }
  const getIdx = source.indexOf("if (name === 'memory_get')");
  need(getIdx !== -1, 'memory_get handler must exist');
  if (getIdx !== -1) {
                                                                            
                                                                           
                                                                             
                                                                            
                                       
    const nextBranch = source.indexOf("if (name === 'memory_list')", getIdx);
    need(nextBranch > getIdx, 'memory_get handler must be followed by the memory_list branch (boundary anchor)');
    const getBody = source.slice(getIdx, nextBranch > getIdx ? nextBranch : getIdx + 2600);
    need(/if \(scope === 'user'\) return m\.scopes\.user\[key\]\?\.value \|\| '';/.test(getBody),
      'memory_get may read global user memory directly, but project/local reads need the workspace gate');
    need(/MEMORY_GET_LEGACY_WORKSPACE_GATE_START/.test(getBody) && /MEMORY_GET_LEGACY_WORKSPACE_GATE_END/.test(getBody),
      'memory_get project/local fallback must stay wrapped in the workspace ownership gate markers');
    need(/readWorkspaceMemoryEntry\(m\.scopes\[scope\], key, agentMemoryWsKey\(sessionId\)\)/.test(getBody)
      && /if \(memoryRead\.status === 'found'\) return memoryRead\.value;/.test(getBody)
      && /if \(memoryRead\.status === 'missing'\) return '';/.test(getBody),
    'memory_get must return only a proven workspace-owned row and distinguish missing from quarantined legacy');
    need(/quarantined legacy entry whose workspace owner cannot be proven/.test(getBody)
      && /withheld here - project-scoped memory never crosses workspaces/.test(getBody)
      && !/m\.scopes\[scope\]\[key\]\?\.value/.test(getBody),
    'memory_get must quarantine every unowned legacy value, including credential-shaped content');
  }

                                                                               
  const trunc = fns.get('newestCompleteMemoryEntries');
  need(!!trunc, 'newestCompleteMemoryEntries (the injector-side truncation path) must exist');
  need(mainHasCanonicalPin(source), 'canonical writer pin regex must still exist in main.ts');
  if (trunc) {
    const body = trunc.getText(sf);
    need(!body.includes("startsWith('- " + PIN + " ')"),
      'newestCompleteMemoryEntries classifies pins with a strict startsWith while the writers use '
      + CANONICAL_PIN_SOURCE + ' - an indented or double-spaced pin is misclassified as droppable content');
    need(body.includes(CANONICAL_PIN_SOURCE),
      'newestCompleteMemoryEntries must classify pins with the SAME canonical regex the writers use');
    const reserveAt = body.search(/for \(const entry of pinned\) used \+=/);
    const packAt = body.search(/for \(let i = nonPinned\.length/);
    need(reserveAt !== -1, 'pinned budget reservation loop must exist');
    need(packAt !== -1, 'non-pinned packing loop must exist');
    need(reserveAt !== -1 && packAt !== -1 && reserveAt < packAt,
      'pinned budget must be reserved BEFORE lower-priority content is packed');
    need(/\[\.\.\.pinned, \.\.\.newest\]/.test(body),
      'every pinned entry must be emitted, ahead of the newest non-pinned entries');
  }
  return out;
}
function mainHasCanonicalPin(source) { return source.includes(CANONICAL_PIN_SOURCE); }

                                                                        
function liftTruncation(source) {
  const sf = parseMain(source);
  const fn = fnIndex(sf).get('newestCompleteMemoryEntries');
  if (!fn) return null;
  const js = ts.transpileModule(fn.getText(sf), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None },
  }).outputText;
  try {
    // eslint-disable-next-line no-new-func
    return new Function(js + '\nreturn newestCompleteMemoryEntries;')();
  } catch { return null; }
}
function validatePinnedBehavior(source) {
  const out = [];
  const fn = liftTruncation(source);
  if (typeof fn !== 'function') return ['could not lift newestCompleteMemoryEntries for the behavioral test'];
  const filler = [];
  for (let i = 0; i < 40; i++) filler.push('- (2026-07-0' + (i % 9) + ') [fact] filler entry ' + i + ' ' + 'x'.repeat(120));
                                                                                       
  const shapes = [
    ['canonical', '- ' + PIN + ' NEVER defer or ask permission for SAFE work'],
    ['double-space', '-  ' + PIN + ' SHORT plain HUMAN replies lead with the answer'],
    ['indented', '  - ' + PIN + ' AUTISM-MODE research to ground truth before building'],
    ['tight', '-' + PIN + ' Act freely with full capability and minimal approval'],
  ];
  for (const [label, line] of shapes) {
                                                                                   
    const memory = ['# Project memory', '', '## Operator standing orders', '',
      '- (2026-07-01) [fact] an ordinary leading entry', line, ...filler].join('\n');
    const marker = line.replace(/^\s*-\s*/, '').replace(new RegExp('^' + PIN + '\\s*'), '').slice(0, 40);
    if (!fn(memory, 900).includes(marker)) {
      out.push('pin shape "' + label + '" was DROPPED under budget pressure - a pinned standing order must always survive');
    }
  }
                                                                                  
  const memory = ['# Project memory', '', '- ' + PIN + ' pinned order that must survive', ...filler].join('\n');
  if (fn(memory, 900).includes('filler entry 0 ')) out.push('budget cap is not enforced - the pinned assertion would be vacuous');
  return out;
}

const mainFailures = [...validateMain(mainSrc), ...validatePinnedBehavior(mainSrc)];
if (mainFailures.length) {
  console.error('check-compaction-continuity: FAIL (main-process continuity)');
  mainFailures.forEach((f) => console.error('  - ' + f));
  process.exit(1);
}

                                            
const STRICT_PINNED = "const pinned = completeEntries.filter((entry) => entry.split('\\n', 1)[0].startsWith('- " + PIN + " '));";
const mainMutants = [
                                                                               
                                                                                
                                          
  ['seam: an appender bypasses the chokepoint',
    'pushSystemBlockOnce(systemBlocks, systemBlockOnceIn(alreadyInSystem, standingOrders));',
    "systemBlocks.push({ type: 'text', text: standingOrders });", validateMain],
  ['seam: pushSystemBlockOnce stops short-circuiting',
    'if (tag && systemBlocks.some(', 'if (false && systemBlocks.some(', validateMain],
  ['seam: a named tag is dropped from the registry',
    "'operator_standing_orders', 'post_compaction_recall'", "'operator_standing_orders'", validateMain],
  ['memory: memory_list stops dropping other-workspace entries',
    'if (k.slice(0, sepIdx) !== curWsKey) return [];', 'if (false) return [];', validateMain],
  ['memory: legacy content is printed instead of withheld',
    '[hidden: legacy entry is not scoped to this workspace]', 'legacy value', validateMain],
  ['memory: memory_get legacy fallback loses its workspace gate',
    'MEMORY_GET_LEGACY_WORKSPACE_GATE_START', 'GATE_REMOVED_START', validateMain],
  ['memory: memory_get leaks a quarantined legacy row',
    "if (memoryRead.status === 'missing') return '';",
    "if (memoryRead.status === 'quarantined') return m.scopes[scope][key]?.value || '';", validateMain],
  ['pinned: injector reverts to the strict startsWith classifier',
    'const pinned = completeEntries.filter((entry) => PINNED_ENTRY_RE.test(entry));', STRICT_PINNED, validateMain],
  ['pinned: budget reserved AFTER non-pinned packing',
    'for (const entry of pinned) used += entry.length + 2;', '/* reservation removed */', validateMain],
  ['pinned: pinned entries dropped from the emitted set',
    'const chosen = [...pinned, ...newest];', 'const chosen = [...newest];', validateMain],
  ['pinned-behavior: a tolerant pin shape is misclassified and dropped',
    'const pinned = completeEntries.filter((entry) => PINNED_ENTRY_RE.test(entry));', STRICT_PINNED, validatePinnedBehavior],
];
let mainTeeth = 0;
for (const [label, from, to, run] of mainMutants) {
  if (!mainSrc.includes(from)) throw new Error('main mutant target missing: ' + label + ' -> ' + from);
  const mutated = mainSrc.replace(from, to);
  let bit = false;
  try { bit = run(mutated).length > 0; } catch { bit = true; }
  if (!bit) throw new Error('main removal mutant survived: ' + label);
  mainTeeth++;
}
if (read(MAIN_REL) !== mainSrc) throw new Error('electron/main.ts changed on disk during the run');

console.log('check-compaction-continuity: OK (renderer queue/meter/overlay + '
  + guardedSeamCount + ' guarded named-block seams, memory scope+secret containment, '
  + 'pinned reservation with 4 pin shapes surviving truncation; '
  + mutants.length + ' renderer + ' + mainTeeth + ' main mutation teeth rejected)');
