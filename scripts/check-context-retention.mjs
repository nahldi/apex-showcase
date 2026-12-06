                                                                              
                                                                              
                                                                                
                                                                                   
                                                                                  
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const chat = readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                                 
const prune = (main.match(/function pruneOldScreenshots\(msgs: any\[\], keep: number\): any\[\] \{[\s\S]*?\n\}/) || [''])[0];
need(/if \(msgs\[mi\]\?\.role === 'user'\) \{ lastUserIdx = mi; break; \}/.test(prune), 'pruneOldScreenshots must find the last user message');
need(/const prunable = refs\.filter\(\(r\) => r\.mi !== lastUserIdx\)/.test(prune), 'pruneOldScreenshots must exclude the current (last user) turn media from pruning');
need(/prunable\.slice\(0, prunable\.length - keep\)/.test(prune), 'pruneOldScreenshots must keep the most recent `keep` of the PRUNABLE (non-current-turn) media');
need(/pruneOldScreenshots\(out, 2\)/.test(main), 'the retained-messages prune must keep the current two older media after applying the aggregate media bound');
need(/pruneOldScreenshots\(bodyMessages, 2\)/.test(main), 'the outbound prune must keep the current two older media');
const retained = (main.match(/function pruneRetainedMessages\(messages: any\[\]\): any\[\] \{[\s\S]*?\n\}/) || [''])[0];
need(/approxMessagesBytes\(out\) > 32 \* 1024 \* 1024/.test(retained), 'retained messages must keep the 32MB safety valve');
need(/pruneOldScreenshots\(out, 1\)[\s\S]*?keepRecent: 2, minChars: 1000/.test(retained), 'the 32MB valve must use the current aggressive bounded pass');

                                                                            
                                                                               
                                                       
const supervisor = chat.slice(
  chat.indexOf('HEADLESS_COMPACTION_SUPERVISOR_START'),
  chat.indexOf('HEADLESS_COMPACTION_SUPERVISOR_END'),
);
need(/const usage = contextUsageForSession\(candidate\);/.test(supervisor), 'compaction must use the shared per-session context calculator');
need(/const durableRatio = usage\.totalTokens \/ cap;/.test(supervisor), 'compaction must compute durableRatio from durable entry context');
need(/const shouldFire = durableRatio >= threshold \|\| peakRatio >= 0\.97;/.test(supervisor), 'compaction must fire on the DURABLE ratio (peak only as a >=0.97 near-overflow backstop)');
need(/useSessions\.subscribe/.test(supervisor) && /state\.sessions !== previous\.sessions/.test(supervisor), 'headless compaction must react to every session, not only the focused one');

if (fails.length) {
  console.error('check-context-retention: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-context-retention: OK');
