                                                                          
                                              
                                                                            
                                                                              
                                                                                
                                                                     
                                                                            
                                                                       
                                                                              
                                                                                   
                                                                            
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:memory-system FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const main = read('electron/main.ts');
const migration = read('electron/memoryWorkspaceMigration.ts');
const sem = read('electron/tools/semanticIndex.ts');

                                                                              
if (!/kvRaw\.version === 2 && kvRaw\.scopes/.test(sem)) fail('searchMemory must branch on the V2 {version,scopes} shape');
if (!/for \(const scope of \['user', 'project', 'local'\]/.test(sem)) fail('searchMemory must iterate the per-scope KV entries (V2)');
if (!/kv:\$\{scope\}:\$\{key\}/.test(sem)) fail('searchMemory must id V2 KV docs by scope:key');

                                                                              
if (!/_episodesCache/.test(main)) fail('loadEpisodes must use an mtime-keyed parse cache (_episodesCache)');
if (!/function loadEpisodesAll\(\)/.test(main)) fail('loadEpisodesAll (cached full load) must exist');
if (!/_episodesCache\.mtimeMs === mtimeMs/.test(main)) fail('the episode cache must be keyed by file mtime');
if (!/_episodesCache = null;.*invalidate/s.test(main)) fail('recordEpisode must invalidate the episode cache');
if (!/for \(const ep of loadEpisodesAll\(\)\) if \(ep\.id === id\)/.test(main)) fail('episodeExists must reuse the cached parse (not re-read the whole file)');

                                                                              
const recall = (main.match(/function recallEpisodes\([\s\S]*?\n\}/) || [''])[0];
if (!recall) fail('recallEpisodes not found');
if (!/bm25Rank\(docs, query/.test(recall)) fail('recallEpisodes must rank via bm25Rank (not bare token overlap)');
if (!/seen\.has\(sk\)/.test(recall) || !/ep!\.sessionId \|\| ep!\.id/.test(recall)) fail('recallEpisodes must dedup by sessionId');

                                                                              
const compose = (main.match(/function composeSubagentSystemPrompt\([\s\S]*?\n\}/) || [''])[0];
if (!compose) fail('composeSubagentSystemPrompt not found');
if (!/\.apex', 'MEMORY\.md'/.test(compose)) fail('composeSubagentSystemPrompt must read .apex/MEMORY.md');
if (!/<project_memory/.test(compose)) fail('composeSubagentSystemPrompt must inject a <project_memory> block for subagents');

                                                                              
if (!/const WS_MEM_SEP = /.test(main)) fail('per-workspace memory separator (WS_MEM_SEP) must exist');
if (!/function agentMemoryStoreKey\(scope: AgentMemoryScope, key: string, sessionId\?: string\)/.test(main)) fail('agentMemoryStoreKey (per-workspace namespacing) must exist');
if (!/scope === 'user' \? key : `\$\{agentMemoryWsKey\(sessionId\)\}\$\{WS_MEM_SEP\}\$\{key\}`/.test(main)) fail('project/local keys must be namespaced by workspace; user stays global');
                                                                              
                                                                            
                                                                               
                                
                                                                               
                                                                               
                                                             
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

function runMemoryGetSuite(source) {
  const problems = [];
  const handler = braceBlock(source, MEMORY_GET_ANCHOR);
  if (!handler) return ['memory_get handler block not found'];
                                                                               
                                                          
  const harness = [
    migration.replace(/\bexport\s+/g, ''),
    "const WS_SEP = '\\u0000';",
    'let DB = null;',
    'function agentMemoryScope(raw) { const s = String(raw || "project"); return (s === "user" || s === "local") ? s : "project"; }',
    'function agentMemoryWsKey(sessionId) { return "ws-" + String(sessionId || "s"); }',
    'function agentMemoryStoreKey(scope, key, sessionId) { return scope === "user" ? key : ("ws-" + String(sessionId || "s") + WS_SEP + key); }',
    'function loadAgentMemoryDb() { return DB; }',
    'function callMemoryGet(db, input, sessionId) {',
    '  DB = db;',
    '  const name = "memory_get";',
    '  ' + handler,
    '  return "__NO_MATCH__";',
    '}',
    'globalThis.__callMemoryGet = callMemoryGet;',
  ].join('\n');
  let call;
  try {
    const js = ts.transpileModule(harness, {
      compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = { Buffer, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    call = context.__callMemoryGet;
  } catch (error) {
    return ['memory_get harness failed to build: ' + (error instanceof Error ? error.message : String(error))];
  }
  if (typeof call !== 'function') return ['memory_get harness did not expose a callable handler'];

  const PLAIN = 'the release gate runs the guard suite before publish';
  const SECRET = 'sk-live-0123456789abcdefghij';
  const makeDb = () => ({
    scopes: {
      user: {},
      project: {
        ['ws-S1\u0000owned']: { value: 'owned-per-workspace-value' },
        notes: { value: PLAIN },
        vercel_token: { value: 'plain-looking-but-key-is-a-credential' },
        deploy_hook: { value: SECRET },
      },
      local: {},
    },
  });

                                                          
  let db = makeDb();
  let out = call(db, { key: 'owned', scope: 'project' }, 'S1');
  if (out !== 'owned-per-workspace-value') problems.push('an owned per-workspace entry must be returned verbatim (got: ' + JSON.stringify(String(out).slice(0, 60)) + ')');

                                                                               
  db = makeDb();
  out = call(db, { key: 'notes', scope: 'project' }, 'S1');
  if (String(out).includes(PLAIN)) problems.push('memory_get must not echo an unowned legacy row');
  if (!/^error:/.test(String(out)) || !/memory_put/.test(String(out))) problems.push('legacy quarantine must return an actionable memory_put error');
  if (!('notes' in db.scopes.project)) problems.push('legacy quarantine must preserve operator data');

                                                                              
  for (const [key, hidden] of [['vercel_token', 'plain-looking-but-key-is-a-credential'], ['deploy_hook', SECRET]]) {
    db = makeDb();
    out = String(call(db, { key, scope: 'project' }, 'S1'));
    if (out.includes(hidden)) problems.push('a credential-shaped legacy entry must not be echoed across a workspace boundary (' + key + ')');
    if (!/memory_put/.test(out)) problems.push('the withheld-credential message must tell the caller how to claim it (memory_put) for ' + key);
    if (!(key in db.scopes.project)) problems.push('withholding a legacy credential must NEVER delete the operator data (' + key + ')');
  }

                                                                        
  db = makeDb();
  db.scopes.project['ws-OTHER\u0000secretive'] = { value: 'other-workspace-only' };
  out = call(db, { key: 'secretive', scope: 'project' }, 'S1');
  if (out !== '') problems.push("another workspace's namespaced entry must not resolve here");

                                                                     
  db = makeDb();
  out = call(db, { key: 'nothing-here', scope: 'user' }, 'S1');
  if (out !== '') problems.push('a user-scope miss must return empty');
  return problems;
}

const memoryGetProblems = runMemoryGetSuite(main);
if (memoryGetProblems.length) fail('memory_get behavior: ' + memoryGetProblems.join(' | '));

                                                                                
                                                              
const MEMORY_GET_MUTANTS = [
  ['production migration helper unwired',
    'readWorkspaceMemoryEntry(m.scopes[scope], key, agentMemoryWsKey(sessionId))',
    'readWorkspaceMemoryEntry_UNWIRED(m.scopes[scope], key, agentMemoryWsKey(sessionId))'],
  ['owned and quarantined decisions reversed',
    "if (memoryRead.status === 'found') return memoryRead.value;",
    "if (memoryRead.status !== 'found') return memoryRead.value;"],
  ['quarantine deletes the operator entry instead of withholding it',
    "      return 'error: \"' + key + '\" is a quarantined legacy entry whose workspace owner cannot be proven, so its value is '",
    "      delete m.scopes[scope][key];\n      return 'error: \"' + key + '\" is a quarantined legacy entry whose workspace owner cannot be proven, so its value is '"],
];
let memoryGetMutantsCaught = 0;
for (const [label, from, to] of MEMORY_GET_MUTANTS) {
  if (!main.includes(from)) fail('memory_get mutation fixture no longer matches source (' + label + '): the guard tooth is a silent no-op');
  const mutated = main.replace(from, to);
  if (mutated === main) fail('memory_get mutation did not alter source: ' + label);
  let caught = false;
  try {
    caught = runMemoryGetSuite(mutated).length > 0;
  } catch {
    caught = true;
  }
  if (!caught) fail('memory_get mutant went undetected: ' + label);
  memoryGetMutantsCaught++;
}
if (memoryGetMutantsCaught !== MEMORY_GET_MUTANTS.length) fail('memory_get mutation teeth did not all run');
                                                                             
if (!/k\.slice\(0, sepIdx\) !== curWsKey\) return \[\]/.test(main)) fail('memory_list must hide project/local entries from other workspaces');

                                                                       
const DASH = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH.test(read('scripts/check-memory-system.mjs'))) fail('this guard contains an em/en dash');

console.log('check:memory-system OK');
