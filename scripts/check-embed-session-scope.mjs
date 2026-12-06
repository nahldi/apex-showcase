                                                                      
                                                                            
                                                                              
                                                              



import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:embed-session-scope FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

                                                                                
const main = read('electron/main.ts');
if (!/interface EmbedEntry\s*\{[\s\S]*?sessionId\?:\s*string \| null;[\s\S]*?\}/.test(main)) fail('EmbedEntry must carry sessionId');
if (!/opts\?:\s*\{[^}]*sessionId\?:\s*string \| null;/.test(main)) fail('embedOpenCore opts must accept sessionId');
const emits = main.match(/emitEmbedEvent\('embed:opened',\s*\{[^}]*\}\)/g) || [];
if (emits.length < 2) fail('expected both embed:opened emit sites');
for (const e of emits) if (!/sessionId:\s*entry\.sessionId/.test(e)) fail('every embed:opened event must include the entry sessionId');
                                        
if (!/embedOpenCore\(\{ target: String\(input\.target[\s\S]*?\}, \{ sessionId \}\)/.test(main)) fail('the app_embed_open tool must pass its sessionId to embedOpenCore');
if (!/embedOpenStudio\(sessionId\)/.test(main)) fail('app_embed_roblox_studio must pass sessionId to embedOpenStudio');
if (!/embed:open',[\s\S]{0,400}sessionId:\s*payload\?\.sessionId/.test(main)) fail('the embed:open IPC must thread payload.sessionId');
if (!/embed:pickAndOpen',\s*async \(_e, payload\?:\s*\{ sessionId/.test(main)) fail('the embed:pickAndOpen IPC must accept a sessionId payload');

                                                                                
const preload = read('electron/preload.ts');
if (!/pickAndOpen:\s*\(sessionId\?:\s*string \| null\)/.test(preload)) fail('preload embed.pickAndOpen must accept sessionId');
if (!/onOpened:[\s\S]{0,120}sessionId\?:\s*string \| null/.test(preload)) fail('preload embed.onOpened payload must include sessionId');
const types = read('src/types.ts');
if (!/pickAndOpen:\s*\(sessionId\?:\s*string \| null\)/.test(types)) fail('types embed.pickAndOpen must accept sessionId');
if (!/onOpened:[\s\S]{0,120}sessionId\?:\s*string \| null/.test(types)) fail('types embed.onOpened payload must include sessionId');

                                                                                
const store = read('src/stores/embeds.ts');
if (!/EmbedItem\s*\{[^}]*sessionId\?:\s*string \| null/.test(store)) fail('EmbedItem must carry sessionId');
if (!/add\(\{ id: info\.id, title: info\.title \|\| 'App', sessionId: info\.sessionId/.test(store)) fail('wireEmbedEvents must record the embed sessionId');

                                                                                  
const host = read('src/components/EmbedHost.tsx');
if (!/function EmbedHost\(\{ sessionId[^}]*\}:/.test(host)) fail('EmbedHost must take a sessionId prop');
if (!/const isActivePane = !sessionId \|\| sessionId === globalSession/.test(host)) fail('EmbedHost must compute isActivePane from the active session');
if (!/e\.sessionId \? e\.sessionId === sessionId : isActivePane/.test(host)) fail('EmbedHost must filter embeds to its own session (legacy -> active pane)');
if (!/if \(!isActivePane\)/.test(host)) fail('EmbedHost must early-return / hide when it is not the active pane (no pool-pane fights)');
if (!/if \(!isActivePane \|\| !active\) return null/.test(host)) fail('EmbedHost must only render the overlay in the active pane with an embed');

                                                                                 
const bp = read('src/components/BrowserPane.tsx');
if (!/<EmbedHost sessionId=\{session\?\.id \?\? targetId \?\? null\} \/>/.test(bp)) fail('BrowserPane must pass its session id to <EmbedHost>');
if (!/pickAndOpen\(session\?\.id \?\? targetId \?\? null\)/.test(bp)) fail('the embed picker must pass the pane session id');
if (!/embed\.open\(\{ target: p, userConsent: true, sessionId: session\?\.id \?\? targetId \?\? null \}\)/.test(bp)) fail('the folder-button embed must pass the pane session id');

                                                                              
                                                                                
                                         
if (!/pendingShow\?:\s*boolean;/.test(main)) fail('EmbedEntry must have a pendingShow flag (no-popout)');
if (!/entry\.pendingShow = true;\s*\n\s*try \{ await bridge\.hide\(found\.hwnd\)/.test(main)) fail('embedOpenCore must defer show (hide + pendingShow) when there are no initial bounds');
if (!/if \(e\.pendingShow\) \{ e\.pendingShow = false; try \{ await getEmbedBridge\(\)\.show/.test(main)) fail('embed:setBounds must reveal a pendingShow guest on its first positioned bounds');
if (!/if \(e\.pendingShow\) return \{ ok: true \};/.test(main)) fail('embed:show must honor pendingShow (defer the reveal to first setBounds)');

                                                                              
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-embed-session-scope.mjs'))) fail('this guard contains an em/en dash');
if (DASH_RE.test(host)) fail('EmbedHost.tsx contains an em/en dash (house rule)');

console.log('check:embed-session-scope OK');
