                                                                          
                                                                            
                                                                    



import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:model-logos FAIL: ' + m); process.exit(1); };
const read = (rel) => { const p = path.join(root, rel); if (!fs.existsSync(p)) fail(`missing ${rel}`); return fs.readFileSync(p, 'utf8'); };

                                                                                  
const claude = read('src/components/logos/ClaudeMark.tsx');
read('src/components/logos/OpenAIMark.tsx');
read('src/components/logos/GrokMark.tsx');
const kimi = read('src/components/logos/KimiMark.tsx');
const barrel = read('src/components/logos/index.ts');

                                                                                        
                                    
if (!/viewBox="0 0 125 125"/.test(claude)) fail('ClaudeMark must use the real 0 0 125 125 sunburst viewBox');
if (!/M54\.375/.test(claude)) fail('ClaudeMark must use the real Claude sunburst path (starts M54.375)');
if (!/fill="currentColor"/.test(claude)) fail('ClaudeMark must fill with currentColor (monochrome source-tag, not the accent)');

                                                                              
                                                    
if (!/viewBox="0 0 24 25"/.test(kimi) || !/M21\.7202/.test(kimi)) fail('KimiMark must use the official Kimi K-only silhouette');
if (!/fill="currentColor"/.test(kimi)) fail('KimiMark must fill with currentColor (theme-safe provider source-tag)');

                                                                                       
                                                            
if (!/export function providerMark\(/.test(barrel)) fail('logos/index.ts must export providerMark()');
if (!/return null;?\s*\}/.test(barrel) || !/if \(!key\) return null/.test(barrel)) fail('providerMark must be defensive (empty/unknown -> null)');
if (!/claude\|anthropic/.test(barrel)) fail('providerMark must map claude/anthropic -> ClaudeMark');
if (!/openai\|codex\|gpt/.test(barrel)) fail('providerMark must map openai/codex/gpt -> OpenAIMark');
if (!/grok\|xai/.test(barrel)) fail('providerMark must map grok/xai -> GrokMark');
if (!/kimi\|moonshot/.test(barrel)) fail('providerMark must map kimi/moonshot -> KimiMark');

                                                                                   
const cp = read('src/components/ChatPane.tsx');
if (!/from '\.\/logos'/.test(cp) || !/providerMark\(/.test(cp)) fail('ChatPane must import + call providerMark (the model chip mark)');
if (!/function AvatarWithCard[\s\S]*const AgentMark = ModelMark \|\| providerMark\(provider\)/.test(cp)) fail('reply avatars must resolve the producing model/provider mark');
if (!/function AvatarWithCard[\s\S]*<AgentMark size=\{16\}/.test(cp)) fail('reply avatars must render the resolved provider mark');
const sb = read('src/components/SessionsBar.tsx');
if (!/from '\.\/logos'/.test(sb) || !/providerMark\(/.test(sb)) fail('SessionsBar must import + call providerMark (the session tab mark)');

                                                                         
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-model-logos.mjs'))) fail('this guard contains an em/en dash');

console.log('check:model-logos OK');
