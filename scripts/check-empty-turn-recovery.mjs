                                                                             
                                                                             
                                                                               
                                                                             
                                                                                 
                                         
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
                                                                           
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                                          
                                                                                 
need(/const roundProducedText = finalContent\.some\(/.test(main), 'must compute roundProducedText from finalContent text blocks');
need(/stopReason === 'refusal' && !roundProducedText/.test(main),
  'the refusal guard must key off !roundProducedText (NOT finalContent.length === 0, which missed refusal-after-thinking)');
                            
need(/let turnProducedText = false;/.test(main), 'must track turnProducedText across the turn');
need(/let emptyTurnRetries = 0;/.test(main), 'must bound recovery with emptyTurnRetries');
need(/turnProducedText = true;/.test(main), 'must set turnProducedText when a round emits non-empty text');
need(/b\.type === 'text' && String\(\(b as \{ text\?: string \}\)\.text \|\| ''\)\.trim\(\)\.length > 0/.test(main),
  'answer detection must require a non-whitespace text block (thinking does not count)');

                                        
need(/if \((?:usesStreamedEmptyTurnRecovery && )?!turnProducedText && stopReason !== 'refusal' && !ac\.signal\.aborted\) \{/.test(main),
  'recovery must fire only on an empty, non-refusal, non-aborted terminal round');
                                                                              
                                                                              
need(/const FABLE_FALLBACK_MODEL = 'claude-opus-5';/.test(main),
  'silent-Fable recovery must target Opus 5');
need(/const onModelFallback = \(info: ModelFallbackInfo\) => \{\s*payload\.model = info\.toModel;\s*\};/.test(main),
  'shared fallback callback must pin the active turn to the model that continues');
const softStart = main.indexOf('if (isFableNow && fableFbOn && emptyTurnRetries === 0)');
const softEnd = main.indexOf('// Still Fable here means auto-fallback is OFF', softStart);
const softEmpty = softStart >= 0 && softEnd > softStart ? main.slice(softStart, softEnd) : '';
need(softEmpty.length > 0, 'silent-Fable recovery branch must be inspectable');
need((softEmpty.match(/onModelFallback\(fallbackInfo\)/g) || []).length === 1,
  'silent-Fable recovery must pin through onModelFallback exactly once');
need((softEmpty.match(/broadcastCab\('cab:model-fell-back'/g) || []).length === 1,
  'silent-Fable recovery must notify the renderer exactly once');
need(/toModel:\s*FABLE_FALLBACK_MODEL[\s\S]*?onModelFallback\(fallbackInfo\)[\s\S]*?broadcastCab\('cab:model-fell-back'[\s\S]*?continuing on Opus 5[\s\S]*?continue;/.test(softEmpty),
  'silent-Fable recovery must pin, notify, explain, and continue on Opus 5 in that order');
                                                                                 
                                                                            
                                                      
need(/const silentFableWhy = '[^']*soft refusal[^']*';/.test(main)
  && /why: silentFableWhy/.test(softEmpty),
  'the Fable empty reroute must be logged as a soft refusal');
                                                                    
need(/if \(emptyTurnRetries === 0\) \{ emptyTurnRetries\+\+; continue; \}/.test(main),
  'must coax exactly one silent re-issue before surfacing a message');
need(/ended the turn without a reply/.test(main),
  'must surface a visible retryable message instead of a blank when still empty');
                                                                               
                                                          
need(/if \(isFableNow\) \{[\s\S]*?safety classifier most likely declined[\s\S]*?break;/.test(main),
  'a silent Fable turn with auto-fallback off must surface a Fable-aware message and stop (no useless coax)');

if (fails.length) {
  console.error('check-empty-turn-recovery: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-empty-turn-recovery: OK');
