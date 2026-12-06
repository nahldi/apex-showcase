                                                                              
                                                                 
                                                                                  
                                                                       
                                                                             
                                                                           
                                                                              
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const main = fs.readFileSync('electron/main.ts', 'utf-8');
const sync = fs.readFileSync('electron/sync.ts', 'utf-8');
const fail = (m) => { throw new Error(m); };
const need = (re, m) => { if (!(re instanceof RegExp ? re.test(main) : main.includes(re))) fail(m); };

                                             
need(/const fableFallbacksFile = path\.join\(userDataDir, 'fable-fallbacks\.jsonl'\)/, 'missing fableFallbacksFile path');
need(/function recordFableFallback\(/, 'missing recordFableFallback');
need(/function loadFableFallbacks\(/, 'missing loadFableFallbacks');
need(/function fableFallbacksForSession\(/, 'missing fableFallbacksForSession');
need(/function resolveFableFallbacks\(/, 'missing resolveFableFallbacks');

                                                                               
need(/const FABLE_FALLBACK_MODEL = 'claude-opus-5';/, 'Fable fallback target must be Opus 5');
need(/const fallbackFromFable = async \(why: string, kind: FableFallback\['kind'\]\) =>/, 'fallbackFromFable must take a kind (async: it releases the prepared Fabric view before rerouting)');
const fbBody = main.match(/const fallbackFromFable =[\s\S]*?return callClaudeStream\(\{ \.\.\.args/);
if (!fbBody || !/recordFableFallback\(/.test(fbBody[0])) fail('fallbackFromFable must call recordFableFallback');
for (const kind of ['http-reject', 'stream-kill', 'refusal']) {
  if (!new RegExp(`fallbackFromFable\\([\\s\\S]*?'${kind}'\\)`).test(main)) fail(`a fallbackFromFable call site is missing kind '${kind}'`);
}

                                                                              
                                                  
const inj = main.match(/if \(model === FABLE_FALLBACK_MODEL && payload\.sessionId\) \{[\s\S]*?systemBlocks\.push/);
if (!inj) fail('injection must be gated on the fallback model + a session id, then push a system block');
if (!/fableFallbacksForSession\(payload\.sessionId\)/.test(inj[0])) fail('injection must read the session declines');
if (!/Why you \(Opus 5\) are running this Fable 5 session/.test(inj[0])) fail('injection must identify Opus 5 as the fallback model');

                                                                    
need(/name: 'fable_fallback_log'/, 'fable_fallback_log not in TOOL_DEFS');
if (/name:\s*'mcp_[^_]/.test("name: 'fable_fallback_log'")) fail('tool name must not be billing-unsafe mcp_*');
const disp = main.match(/if \(name === 'fable_fallback_log'\)[\s\S]*?\n    \}/);
if (!disp) fail('missing fable_fallback_log dispatch');
if (!/resolveFableFallbacks\(/.test(disp[0])) fail('dispatch must support resolve');
if (!/loadFableFallbacks\(/.test(disp[0])) fail('dispatch must support list');

                      
if (!/'fable-fallbacks\.jsonl'/.test(sync)) fail('fable-fallbacks.jsonl must be in sync ROOT_FILES');

                                                                         
                                                                                
                                                                          
                                                                            
const blocked = main.match(/const FABLE_BLOCKED_TOOL_NAMES: Set<string> = new Set<string>\(\[([\s\S]*?)\]\);/);
if (!blocked || !/'fable_fallback_log'/.test(blocked[1])) fail('fable_fallback_log must be in FABLE_BLOCKED_TOOL_NAMES');
if (!/if \(isFable\) baseToolDefs = baseToolDefs\.filter\(\(t\) => !FABLE_BLOCKED_TOOL_NAMES\.has/.test(main))
  fail('FABLE_BLOCKED_TOOL_NAMES must be applied to Fable tool defs');

                                                                             
                                                                                
                                                 
if (JSON.stringify([1, 2, 3].slice(-Infinity)) !== JSON.stringify([1, 2, 3])) fail('slice(-Infinity) assumption broken');

                                                                                     
const tmp = path.join(os.tmpdir(), `fable-fb-${Date.now()}.jsonl`);
try {
  const rec = (e) => fs.appendFileSync(tmp, JSON.stringify(e) + '\n');
  rec({ id: 's1:1', ts: 1, sessionId: 's1', kind: 'refusal', why: 'safety refusal', resolved: false });
  rec({ id: 's1:2', ts: 2, sessionId: 's1', kind: 'stream-kill', why: 'stream stopped', resolved: false });
  rec({ id: 's2:1', ts: 3, sessionId: 's2', kind: 'http-reject', why: 'HTTP 400', resolved: false });
  const load = (limit = 500) =>
    fs.readFileSync(tmp, 'utf-8').split('\n').filter(Boolean).slice(-limit).map((l) => JSON.parse(l));
  const s1 = load().filter((f) => f.sessionId === 's1');
  if (s1.length !== 2) fail(`session filter wrong: ${s1.length}`);
                    
  const all = load(Infinity);
  let n = 0;
  for (const f of all) if (f.sessionId === 's1' && !f.resolved) { f.resolved = true; n++; }
  fs.writeFileSync(tmp, all.map((f) => JSON.stringify(f)).join('\n') + '\n');
  if (n !== 2) fail(`resolve count wrong: ${n}`);
  const after = load(Infinity);
  if (after.length !== 3) fail('resolve dropped rows');
  if (after.filter((f) => f.resolved).length !== 2) fail('resolve did not persist');
  if (after.find((f) => f.sessionId === 's2').resolved) fail('resolve leaked across sessions');
} finally {
  try { fs.unlinkSync(tmp); } catch {}
}

console.log('fable fallback learning loop wired + JSONL semantics OK');
