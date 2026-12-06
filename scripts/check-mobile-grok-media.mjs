                                                                            
                                                                              
                                                                                 
                                                                            
                                                                             
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => { const p = path.join(root, rel); if (!existsSync(p)) fail(`missing ${rel}`); return readFileSync(p, 'utf8'); };
const fail = (m) => { console.error(`check-mobile-grok-media: FAIL - ${m}`); process.exit(1); };
const has = (src, re, m) => { if (!re.test(src)) fail(m); };

                                                                                 
const app = read('src/App.tsx');
has(app, /function resolveGrokMediaForPortal\(/, 'App.tsx must resolve grok media -> portal data URLs');
has(app, /grokDataUrlCache/, 'grok media resolution must cache path -> dataUrl');
has(app, /grokMediaByMsg/, 'history builder must collect grok media per message');
has(app, /isGrokMediaToolName\(tc\.name\)[\s\S]{0,200}parseGrokMedia\(tc\.result\)/, 'history builder must scan assistant toolCalls for grok media');
has(app, /onPortalRequest\(async /, 'the portal request handler must be async (awaits media resolution)');
has(app, /MOBILE_MODELS[^;]*'grok-4\.5'/s, 'mobile capabilities must advertise Grok 4.5 as a chat model');
has(app, /const provider = m\.provider \|\| providerForModel\(m\.id\);/,
  'mobile capabilities must derive each provider from the provider-neutral catalog');
has(app, /const phoneProvider = provider === 'openai' \? 'codex' : provider === 'moonshot' \? 'kimi' : provider;/,
  'mobile capabilities may rename OpenAI/Moonshot families but must preserve xAI as a distinct provider');
has(app, /xai:\s*effortLevelsForProvider\('xai'\)/,
  'mobile capabilities must advertise the xAI effort ladder');

                                                                                
const main = read('electron/main.ts');
has(main, /function resolveGrokArtifacts\(/, 'main.ts must define resolveGrokArtifacts (grok result -> data URLs)');
has(main, /function grokArtifactDataUrl\(/, 'main.ts must define grokArtifactDataUrl (path -> data URL, guarded)');
has(main, /generateGrokMedia:\s*async\s*\(kind/, 'buildMobilePortalDeps must provide generateGrokMedia');
has(main, /grokReady:\s*\(\)\s*=>/, 'buildMobilePortalDeps must provide grokReady');
has(main, /poll_grok_video/, 'generateGrokMedia must poll video to completion');
has(main, /isPathProtected\(filePath, 'read'\)/, 'grokArtifactDataUrl must keep the protected-path guard');

                                                                                
const mp = read('electron/mobilePortal.ts');
has(mp, /case 'grok\.generate':/, 'mobilePortal must handle grok.generate');
has(mp, /private replyGrokMedia\(/, 'mobilePortal must chunk-or-inline media via replyGrokMedia');
has(mp, /t:\s*'media\.chunk'/, 'mobilePortal must send media.chunk frames for big media');
has(mp, /grok\.generate\.result/, 'mobilePortal must reply grok.generate.result');
has(mp, /grokReady:\s*this\.deps\.grokReady/, 'capabilities frame must advertise grokReady');
has(mp, /generateGrokMedia\?:/, 'PortalDeps must declare generateGrokMedia');

                                                                                 
const phone = read('mobile-portal/web/app.js');
has(phone, /'media\.chunk'/, 'phone must reassemble media.chunk frames');
has(phone, /grok\.generate/, 'phone must send grok.generate + handle grok.generate.result');
has(phone, /openGrokPanel/, 'phone must have a Grok Create panel (openGrokPanel)');
has(phone, /grokReady/, 'phone must read the grokReady capability');
has(phone, /msg-att-audio|audio\//, 'phone attachmentNode must render audio');
has(phone, /\{ id: 'grok-4\.5', label: 'Grok 4\.5', provider: 'xai' \}/,
  'phone fallback catalog must include Grok 4.5');
                                                                                   
                                                                                     
                                                                                      
                          
has(phone, /const groups = \[\['claude', 'Claude'\], \['codex', 'Codex'\], \['xai', 'Grok'\](?:, \['kimi', 'Kimi'\])?\];/,
  'phone model picker must render a Grok provider group');
has(phone, /if \(p === 'xai'\) return 'xai';/,
  'phone capability normalization must preserve xAI provider identity');
const sw = read('mobile-portal/web/sw.js');
has(sw, /apex-portal-v\d+/, 'sw.js must carry a cache version');

console.log('check-mobile-grok-media: OK');
