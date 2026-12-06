                                                                                  
                                                                            
                                                                                 
                                                                                   
                                                                                  
                                                                                
                                                                               
                                                                             
                                                                                
                                                                                
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:memory-p2 FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const main = read('electron/main.ts');
const sem = read('electron/tools/semanticIndex.ts');

                                                                              
if (!/function withPreservedMeta\(/.test(main)) fail('withPreservedMeta (metadata-preserving loader) must exist');
if (!/db\.scopes\[scope\]\[key\] = withPreservedMeta\(/.test(main)) fail('loadAgentMemoryDb must route V2 entries through withPreservedMeta');
for (const f of ['source', 'importance', 'confidence', 'sourceEpisodeIds', 'workspaceKey', 'expiresAt']) {
  if (!new RegExp('\\b' + f + '\\b').test(main)) fail('AgentMemoryEntry metadata field missing: ' + f);
}

                                                                              
const rec = (main.match(/function recordEpisode\(ep: Episode\)[\s\S]*?\n\}/) || [''])[0];
const finishRec = (main.match(/function finishEpisodeRecord\(ep: Episode\)[\s\S]*?\n\}/) || [''])[0];
if (!rec) fail('recordEpisode not found');
if (!/finishEpisodeRecord\(ep\)/.test(rec)) fail('recordEpisode must finalize committed episode maintenance');
if (!/maybePruneEpisodes\('record'\)/.test(finishRec)) fail('finishEpisodeRecord must call maybePruneEpisodes (not FIFO truncation)');
if (!/maybeRunMemoryMaintenance\(ep\)/.test(finishRec)) fail('finishEpisodeRecord must call maybeRunMemoryMaintenance');
if (/lines\.slice\(-2500\)/.test(rec)) fail('recordEpisode must NOT keep the old blind FIFO slice(-2500)');
if (!/function maybeRunMemoryMaintenance\(/.test(main)) fail('maybeRunMemoryMaintenance must exist');
if (!/function runConsolidation\(/.test(main)) fail('runConsolidation must exist');
                                                                
if (!/_consolidateRunning/.test(main)) fail('consolidation must be mutex-guarded (_consolidateRunning)');
                                                                           
if (!/bm25Rank\(docs, epText\(seed\)/.test(main)) fail('consolidation must cluster via bm25Rank (deterministic, no model calls)');

                                                                              
if (!/episodesArchiveFile/.test(main)) fail('episodesArchiveFile sidecar path must exist');
if (!/memory', 'episodes-archive\.jsonl'/.test(main)) fail('episodes-archive.jsonl must be the archive sidecar');
const prune = (main.match(/function pruneEpisodesNow\([\s\S]*?\n\}/) || [''])[0];
if (!prune) fail('pruneEpisodesNow not found');
if (!/appendFileSync\(episodesArchiveFile/.test(prune)) fail('prune must ARCHIVE (append to episodes-archive.jsonl), not delete');
if (!/skipping prune/.test(prune)) fail('prune must skip (no data loss) if the archive append fails');
if (!/renameSync\(tmp, episodesFile\)/.test(prune)) fail('prune must rewrite episodes.jsonl crash-safely (temp + rename)');
                                                                                 
if (!/function markEpisodesAccessed\(/.test(main)) fail('markEpisodesAccessed must exist');
const recall = (main.match(/function recallEpisodes\([\s\S]*?\n\}/) || [''])[0];
if (!/markEpisodesAccessed\(out\.map/.test(recall)) fail('recallEpisodes must mark accessed episodes');

                                                                              
if (!/function evaluatePromotionGate\(/.test(main)) fail('evaluatePromotionGate must exist');
if (!/function looksSecret\(/.test(main)) fail('looksSecret detector must exist');
if (!/function isTransientClaim\(/.test(main)) fail('isTransientClaim detector must exist');
const gate = (main.match(/function evaluatePromotionGate\([\s\S]*?\n\}/) || [''])[0];
if (!/looksSecret\(claim\)/.test(gate)) fail('gate must reject secret-looking claims');
if (!/isTransientClaim\(claim\)/.test(gate)) fail('gate must reject transient claims');
if (!/confidence >= 0\.75/.test(gate)) fail('gate must require confidence >= 0.75 for KV promotion');
if (!/importance >= 0\.6/.test(gate)) fail('gate must require importance >= 0.6 for KV promotion');
if (!/confidence >= 0\.85/.test(gate)) fail('core (MEMORY.md) gate must require confidence >= 0.85');
if (!/importance >= 0\.75/.test(gate)) fail('core (MEMORY.md) gate must require importance >= 0.75');

                                                                              
if (!/const WS_MEM_SEP = /.test(sem)) fail('semanticIndex must know the workspace namespace separator');
if (!/workspaceKey\?: string/.test(sem)) fail('searchMemory must accept an optional workspaceKey');
if (!/if \(workspaceKey && ns !== workspaceKey\) continue;/.test(sem)) fail('searchMemory must skip other-workspace namespaced KV entries');
if (!/workspaceKey\?: string;/.test(sem)) fail('SemanticCtx must carry workspaceKey');
if (!/workspaceKey: agentMemoryWsKey\(sessionId\)/.test(main)) fail('runSemanticTool must be passed the current workspaceKey');
                                                                              
if (!/source: v\?\.source, category: v\?\.category/.test(sem)) fail('searchMemory must surface source/category metadata');

                                                                              
if (!/function appendProjectMemoryLine\(/.test(main)) fail('appendProjectMemoryLine shared writer must exist');
const appender = (main.match(/function appendProjectMemoryLine\([\s\S]*?\n\}/) || [''])[0];
const coreFileHelperLine = (main.match(/function coreMemoryFile\([^\n]+/) || [''])[0];
if (!/coreMemoryFile\(ws\)/.test(appender) || !/'MEMORY\.md'/.test(coreFileHelperLine)) fail('appendProjectMemoryLine must write MEMORY.md');
const remember = (main.match(/if \(name === 'remember'\)[\s\S]*?\n    \}/) || [''])[0];
if (!/appendProjectMemoryLine\(ws, fact/.test(remember)) fail('remember must route through appendProjectMemoryLine');
if (!/fact\.length > 900/.test(remember)) fail('remember must keep the 900-char length guard (W2 raised the cap 600 to 900)');
                                                                 
if (!/appendProjectMemoryLine\(wsDir, candidate\.claim/.test(main)) fail('consolidation must promote to MEMORY.md via the shared appender');

                                                    
const DASH = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH.test(read('scripts/check-memory-p2.mjs'))) fail('this guard contains an em/en dash');

console.log('check:memory-p2 OK');
