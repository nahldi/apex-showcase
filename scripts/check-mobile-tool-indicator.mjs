                                                                                     
                                                                                      
                                                                               
                                                                                    
                                                                                   
                                                                                    
                                                                                 
                                   
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:mobile-tool-indicator FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

                                                                                        
                                                                                   
const portal = read('electron/mobilePortal.ts');
if (!/forwardDelta\(sessionId[^)]*kind: string/.test(portal)) fail('mobilePortal.ts missing forwardDelta(kind) signature');
if (!/if \(kind === 'tool_use'\) kind = 'tool';/.test(portal)) fail("forwardDelta must remap 'tool_use' -> 'tool' (else live tool events are dropped on the relay)");
if (!/else if \(kind === 'tool'\)[\s\S]{0,200}payload\.name = d\?\.name/.test(portal)) fail("forwardDelta's 'tool' branch must populate the tool name for the phone");
if (!/payload\.callId = d\?\.id/.test(portal)) fail("forwardDelta's 'tool' branch must carry the callId (for the phone's dedup + tool_result matching)");

                                                                                       
                                                                          
const main = read('electron/main.ts');
if (!/const portalData = mobileThinkingDataForRelay\([\s\S]{0,1200}mobilePortal\?\.forwardDelta\(payload\.sessionId, kind, portalData/.test(main)) fail('main.ts safeEmit must forward every stream kind through the mobile-only relay payload');
if (!/emit\('tool_use'/.test(main)) fail('main.ts stream must emit tool_use (the source of the live tool events)');

                                                                                    
                                                                                      
                                                                                  
const app = read('mobile-portal/web/app.js');
if (!/case 'tool':/.test(app)) fail("app.js applyDelta must handle the 'tool' delta");
if (!/f\.callId != null \? a\.toolCalls\.find\(\(x\) => x\.callId === f\.callId\)/.test(app)) fail('app.js tool case must dedup by callId (avoid double chips per tool)');
if (!/a\.toolCalls\.push\(\{ name: f\.name, summary: f\.summary, callId: f\.callId, done: false/.test(app)) fail('app.js tool case must push a new live (done:false) tool chip when callId is new');
                                                                                   
                                                                                      
if (!/renderThreadIncremental\(last\);\s*\n\}/.test(app)) fail('app.js applyDelta must end with renderThreadIncremental so a tool delta repaints live');
if (!/Running ' \+ \(running\[0\]\.name/.test(app)) fail('app.js toolRun must show a live "Running <tool>" label while a tool is in flight');

                                                                 
const sw = read('mobile-portal/web/sw.js');
const m = sw.match(/apex-portal-v(\d+)/);
if (!m || Number(m[1]) < 66) fail('sw.js cache version must be >= v66 (so the phone fetches the tool-indicator fix)');

                                                          
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-mobile-tool-indicator.mjs'))) fail('this guard contains an em/en dash');

console.log('check:mobile-tool-indicator OK');
