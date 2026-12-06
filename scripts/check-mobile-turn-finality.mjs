                                                                          
                                                                               
                                                      
                                                                                
                                                                                    
                                                            
                                                                                     













import fs from 'node:fs';

const fail = (m) => { throw new Error('check-mobile-turn-finality: ' + m); };
const app = fs.readFileSync('mobile-portal/web/app.js', 'utf-8');
const appNeed = (re, m) => { if (!(re instanceof RegExp ? re.test(app) : app.includes(re))) fail(m); };
const appNo = (re, m) => { if ((re instanceof RegExp ? re.test(app) : app.includes(re))) fail(m); };

                                                                        
                                                                                   
                                                                              
appNeed(/if \(f\.turnId != null\) markTurnFinalized\(f\.turnId\);\s*\n\s*state\.activeTurnId = null;\s*\n\s*state\.streaming = false;[\s\S]{0,700}for \(let k = state\.messages\.length - 1; k >= 0; k--\)[\s\S]{0,320}cm\._closed = true;[\s\S]{0,220}cacheOpenMessages\(\);/,
  'the streaming:false (authoritative turn-end) branch must close the trailing assistant bubble + cache it, so a dropped `done` cannot strand it open');

                                                                   
                                                                                    
                                                                                    
                                                                     
appNo(/if \(!isPartial\) \{\s*\n\s*const lastTurnId = meta \? meta\.lastTurnId : undefined;/,
  'the reopen idle-finalize must NOT be gated on !isPartial (that skips exactly the big sessions where a missed `done` strands the bubble open)');
appNeed(/const priorActiveTurnId = state\.activeTurnId;/,
  'the reopen idle-finalize must capture the active turn before terminal mutation');
appNeed(/const newerLiveTurn = priorActiveTurnId != null && priorActiveTurnId !== lastTurnId;/,
  'the reopen idle-finalize must keep the pre-mutation newerLiveTurn guard');
appNeed(/const matchesLast = tailAsst && tailAsst\.role === 'assistant' && !tailAsst\._closed &&/,
  'the reopen idle-finalize must keep the matchesLast (authoritative tail-id) guard');

                                                                                
appNeed(/if \(a > cursor && a < len && !\/\\s\/\.test\(text\[a - 1\]\) && !\/\\s\/\.test\(text\[a\]\)\) \{[\s\S]{0,220}a = k \+ 1;/,
  'buildTimeline must snap a mid-word tool anchor back to the previous word boundary (no more "`ind"[tools]"ex.css`" chops)');

                                                                                      
appNeed(/no-reply[\s\S]{0,220}ended this turn without a reply/,
  'a closed empty assistant (the "2 in / 2 out" dead bubble) must render an explicit "ended without a reply" line');
appNeed(/!renderedAnyText && !liveThis && !\(m\.content \|\| ''\)\.trim\(\) && !m\.thinking && !m\.error/,
  'the empty-closed placeholder must gate on: no prose, not streaming, no thinking, no error, no tools, no attachments');
appNo(/const streamingThis =/,
  'assistant liveness must not depend on being the final array row because a steer appends a user row');
appNeed(/const liveThis = m\.role === 'assistant' && state\.streaming && m\._closed !== true;/,
  'assistant liveness must follow streaming + explicit finality across a mid-turn steer');

                                                                                      
for (const [file, path] of [['App.tsx', 'src/App.tsx'], ['main.ts', 'electron/main.ts']]) {
  const src = fs.readFileSync(path, 'utf-8');
  const need = (re, m) => { if (!(re instanceof RegExp ? re.test(src) : src.includes(re))) fail(`${file}: ${m}`); };
  const no = (re, m) => { if ((re instanceof RegExp ? re.test(src) : src.includes(re))) fail(`${file}: ${m}`); };
  need(/const capMid = \(v: string, n: number\) => \{[\s\S]{0,320}middle elided[\s\S]{0,120}v\.slice\(-tail\)/,
    'history serializer must use a capMid head+tail sandwich (keeps the closing reply)');
  need(/content: capMid\(/, 'message content must be serialized with capMid (not capHead), so the closing reply survives reopen');
  no(/const capHead = \(v: string, n: number\)/, 'the tail-dropping capHead must be gone from the history serializer');
}

                                                         
const sw = fs.readFileSync('mobile-portal/web/sw.js', 'utf-8');
const cacheMatch = sw.match(/const CACHE = 'apex-portal-v(\d+)'/);
if (!cacheMatch || Number(cacheMatch[1]) < 65) fail('sw.js CACHE must be bumped to >= v65 so the PWA re-fetches the fixed app.js');
if (!/\.bubble\.no-reply/.test(fs.readFileSync('mobile-portal/web/styles.css', 'utf-8'))) fail('styles.css must style .bubble.no-reply');

console.log('check-mobile-turn-finality: OK');
