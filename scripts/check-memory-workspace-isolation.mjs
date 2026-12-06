#!/usr/bin/env node
                                   
  
                                                                              
                                                                          
                                                                         
                                                                              
                                  
  
                                                                               
                                                                              
                                                                               
                                                        
  
                     
                                                       
                                                                                
                                                                      
                                                                                 
                                                                                   
                                                                               
  
                                                              
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
import vm from 'node:vm';
import ts from 'typescript';

const root = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const main = fs.readFileSync(mainPath, 'utf8');
const migration = fs.readFileSync(path.join(root, 'electron', 'memoryWorkspaceMigration.ts'), 'utf8');
const problems = [];
const fail = (msg) => problems.push(msg);

                                                                              
                                                                              
                                                                              
const braceBlock = (src, signature) => {
  const at = src.indexOf(signature);
  if (at < 0) return null;
  let i = src.indexOf('{', at);
  if (i < 0) return null;
  let depth = 0;
  for (; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') depth++;
    else if (ch === '}') { depth--; if (depth === 0) { i++; break; } }
  }
  return src.slice(at, i);
};

const MEMORY_GET_ANCHOR = "if (name === 'memory_get') {";
                                                                       
function buildMemoryGet(source) {
  const handler = braceBlock(source, MEMORY_GET_ANCHOR);
  if (!handler) throw new Error('memory_get handler block not found');
  const harness = [
    migration.replace(/\bexport\s+/g, ''),
    "const WS_SEP = '\\u0000';",
    'let DB = null;',
    'function agentMemoryScope(raw) { const s = String(raw || "project"); return (s === "user" || s === "local") ? s : "project"; }',
    'function agentMemoryWsKey(sessionId) { return "ws-" + String(sessionId || "s"); }',
    'function agentMemoryStoreKey(scope, key, sessionId) { return scope === "user" ? key : (agentMemoryWsKey(sessionId) + WS_SEP + key); }',
    'function loadAgentMemoryDb() { return DB; }',
    'function callMemoryGet(db, input, sessionId) {',
    '  DB = db;',
    '  const name = "memory_get";',
    '  ' + handler,
    '  return "__NO_MATCH__";',
    '}',
    'globalThis.__callMemoryGet = callMemoryGet;',
  ].join('\n');
  const js = ts.transpileModule(harness, {
    compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const context = { Buffer, globalThis: {} };
  context.globalThis = context;
  vm.createContext(context);
  vm.runInContext(js, context, { timeout: 5000 });
  const call = context.__callMemoryGet;
  if (typeof call !== 'function') throw new Error('failed to lift memory_get');
  return call;
}

const SEP = '\u0000';
const OWN_WS = 'ws-S1';                                                    
const OTHER_WS = 'ws-S2';
const OWNED = 'value owned by this workspace';
const FOREIGN = 'apex-dev roadmap note that must not reach another project';
const MINE = 'legacy note this workspace stamped';
const PRESCOPE = 'pre-scoping note nobody can be proven to own';

                                                                                   
const makeDb = () => ({
  scopes: {
    project: {
      [`${OWN_WS}${SEP}owned`]: { value: OWNED, scope: 'project', workspaceKey: OWN_WS },
                                                                      
      foreign_note: { value: FOREIGN, scope: 'project', workspaceKey: OTHER_WS },
                                                        
      mine_note: { value: MINE, scope: 'project', workspaceKey: OWN_WS },
                                                                 
      claimed_note: { value: FOREIGN, scope: 'project' },
      [`${OTHER_WS}${SEP}claimed_note`]: { value: 'their own copy', scope: 'project', workspaceKey: OTHER_WS },
                                                
      orphan_note: { value: PRESCOPE, scope: 'project' },
    },
    local: {},
    user: { shared: { value: 'user scope is global on purpose', scope: 'user' } },
  },
});

                                                                                 
function runSuite(call) {
  const bad = [];
  const db = makeDb();
  const get = (key, scope = 'project', sessionId = 'S1') => call(db, { key, scope }, sessionId);

                                  
  if (get('owned') !== OWNED) bad.push('A: an entry this workspace owns must be returned verbatim');

                                                                             
  const b = get('foreign_note');
  if (b.includes(FOREIGN)) bad.push('B: a legacy entry stamped for ANOTHER workspace must not be echoed here');
  if (!/^error:/.test(b)) bad.push('B: the cross-workspace refusal must be an explicit error, not empty');
  if (!/memory_put/.test(b)) bad.push('B: the refusal must tell the caller how to claim the entry (memory_put)');
  if (!('foreign_note' in db.scopes.project)) bad.push('B: withholding must NEVER delete the operator data');

                                                           
  if (get('mine_note') !== MINE) bad.push('C: a legacy entry this workspace wrote must still be found (no data loss)');

                                                                        
  const d = get('claimed_note');
  if (d.includes(FOREIGN)) bad.push('D: a legacy key another workspace has claimed must not be echoed here');
  if (!/^error:/.test(d)) bad.push('D: the claimed-elsewhere refusal must be an explicit error');

                                                            
  const e = get('orphan_note');
  if (e.includes(PRESCOPE)) bad.push('E: unattributable pre-scoping data must not enter an arbitrary workspace');
  if (!/^error:/.test(e) || !/memory_put/.test(e)) bad.push('E: quarantine must explain explicit memory_put recovery');
  if (!('orphan_note' in db.scopes.project)) bad.push('E: quarantine must preserve the operator data');

                                                               
  if (get('shared', 'user') !== 'user scope is global on purpose') bad.push('F: user scope must not be workspace-gated');

                                                                                
  const other = makeDb();
  const otherGet = (key) => call(other, { key, scope: 'project' }, 'S2');
  if (otherGet('mine_note').includes(MINE)) bad.push('F2: workspace S2 must not read a legacy entry stamped for S1');
  return bad;
}

                                                                              
                                                                    
                                                                              
const gateStart = main.indexOf('MEMORY_GET_LEGACY_WORKSPACE_GATE_START');
const gateEnd = main.indexOf('MEMORY_GET_LEGACY_WORKSPACE_GATE_END');
const secretGate = main.indexOf('MEMORY_GET_LEGACY_SECRET_GATE_END');
if (gateStart < 0 || gateEnd < 0) fail('memory_get must carry an explicit legacy workspace gate (marker missing)');
else {
  if (!(gateStart < gateEnd)) fail('legacy workspace gate markers are inverted');
  if (!(gateEnd < secretGate)) fail('the workspace gate must live inside the legacy fallback, before the secret gate closes');
}

                                                                              
                                     
                                                                              
let liveCall = null;
try {
  liveCall = buildMemoryGet(main);
  for (const p of runSuite(liveCall)) fail(p);
} catch (err) {
  fail('could not run the real memory_get handler: ' + (err && err.message ? err.message : String(err)));
}

                                                                              
                                                                
                                                                              
const MUTANTS = [
  ['production helper unwired',
    'readWorkspaceMemoryEntry(m.scopes[scope], key, agentMemoryWsKey(sessionId))',
    'readWorkspaceMemoryEntry_UNWIRED(m.scopes[scope], key, agentMemoryWsKey(sessionId))'],
  ['owned decision dropped',
    "if (memoryRead.status === 'found') return memoryRead.value;",
    "if (false) return memoryRead.value;"],
  ['missing decision over-applied',
    "if (memoryRead.status === 'missing') return '';",
    "if (memoryRead.status !== 'found') return '';"],
  ['quarantine disabled (legacy value leaks)',
    "      return 'error: \"' + key + '\" is a quarantined legacy entry whose workspace owner cannot be proven, so its value is '",
    '      return m.scopes[scope][key].value;'],
  ['quarantine silently deletes operator data',
    "      return 'error: \"' + key + '\" is a quarantined legacy entry whose workspace owner cannot be proven, so its value is '",
    "      delete m.scopes[scope][key];\n      return 'error: \"' + key + '\" is a quarantined legacy entry whose workspace owner cannot be proven, so its value is '"],
  ['quarantine loses actionable remedy',
    "+ 'Re-save it with memory_put to claim it for this workspace.';",
    "+ 'Nothing you can do.';"],
];

let teeth = 0;
for (const [label, from, to] of MUTANTS) {
  if (!main.includes(from)) { fail('mutation anchor missing (guard is stale): ' + label); continue; }
  const mutated = main.replace(from, to);
  if (mutated === main) { fail('mutation produced no change: ' + label); continue; }
  let caught = false;
  try {
    const call = buildMemoryGet(mutated);
    caught = runSuite(call).length > 0;
  } catch {
    caught = true;                                           
  }
  if (!caught) fail('MUTANT SURVIVED (the gate is not load-bearing): ' + label);
  else teeth++;
}

if (problems.length) {
  console.error('check:memory-workspace-isolation FAILED');
  for (const p of problems) console.error('  - ' + p);
  process.exit(1);
}
console.log(`check:memory-workspace-isolation OK (${MUTANTS.length} mutation teeth, ${teeth} caught)`);
