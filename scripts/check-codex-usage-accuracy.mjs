                                                                                 
                                                                               
                                
  
                                                                              
                                                    
                                                                            
                                                              
                                                                       
  
                                                                               
                                                                                
                                                                                
                                                                         
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(path.join(root, 'src/lib/usageWindows.ts'), 'utf8');
const fail = (m) => { console.error(`check-codex-usage-accuracy: FAIL - ${m}`); process.exit(1); };

const fn = src.match(/export function parseOpenAIRateLimitWindows[\s\S]*?\n\}/);
if (!fn) fail('could not find parseOpenAIRateLimitWindows');
const body = fn[0];

                                                           
if (!/numField\(w, 'usedPercent', 'used_percent'\)/.test(body)) {
  fail('must read used percent tolerantly (usedPercent / used_percent)');
}
if (!/used \/ 100/.test(body)) fail('usedPercent is 0-100 and must be divided by 100');

                                                                  
if (!/windowMins\(/.test(body)) fail('must read each window duration (windowDurationMins)');
if (!/windowDurationMins/.test(src) || !/window_duration_mins/.test(src)) {
  fail('windowMins must accept windowDurationMins AND window_duration_mins');
}
if (!/const DAY_MINS = 24 \* 60;/.test(body)) {
  fail('must use a ~1-day boundary to split the 5-hour vs weekly window');
}
if (!/mins != null \? mins > DAY_MINS : which === 'secondary'/.test(body)) {
  fail('must classify weekly-vs-5h by duration, with a primary/secondary fallback only when duration is absent');
}

                                                                                
if (!/label: '5-hour'/.test(body)) fail("the short window must be labeled '5-hour' (matching the Codex app)");
if (!/label: 'Weekly'/.test(body)) fail("the long window must be labeled 'Weekly' (matching the Codex app)");
const fhIdx = body.indexOf("label: '5-hour'");
const wkIdx = body.indexOf("label: 'Weekly'");
if (fhIdx < 0 || wkIdx < 0 || fhIdx > wkIdx) fail('the 5-hour window must be pushed BEFORE the weekly window (headline order)');

                                                                              
const reset = src.match(/function resetAtFromWindow[\s\S]*?\n\}/);
if (!reset) fail('could not find resetAtFromWindow');
if (!/resetsAt', 'resets_at'/.test(reset[0])) fail('reset must read resetsAt / resets_at (camel + snake)');
if (!/v > 1e12 \? Math\.round\(v\) : Math\.round\(v \* 1000\)/.test(reset[0])) {
  fail('resets_at is epoch SECONDS -> *1000 ms (with an already-ms guard)');
}
if (!/Date\.parse\(v\)/.test(reset[0])) fail('reset must also tolerate an ISO timestamp string');

console.log('check-codex-usage-accuracy: OK');
