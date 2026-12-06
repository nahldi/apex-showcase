                                                                                  
                                                                              
                                                                                   
                                                                            
                        
  
                                                                             
                                                                              
                             


import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const main = rd('electron/main.ts');
const types = rd('src/types.ts');
const models = rd('src/lib/models.ts');
const chat = rd('src/components/ChatPane.tsx');
const css = rd('src/index.css');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

function unionMembers(src, label) {
                                                
  const m = src.match(/type AIProvider\s*=\s*([^;]+);/);
  if (!m) { fails.push(`${label}: no AIProvider union found`); return new Set(); }
  return new Set([...m[1].matchAll(/'([a-z]+)'/g)].map((x) => x[1]));
}

const mainU = unionMembers(main, 'main');
const rendU = unionMembers(types, 'renderer');
const orderArr = models.match(/PROVIDER_ORDER[^=]*=\s*(\[[^\]]+\])/)?.[1] || '';

                                                            
for (const p of mainU) need(rendU.has(p), `renderer AIProvider missing '${p}' (main emits it)`);
                                      
need(rendU.has('xai'), "renderer AIProvider must include 'xai' (grok-4.3)");
need(/XAI_MODELS_MAIN[\s\S]*provider: 'xai'/.test(main), 'main XAI_MODELS_MAIN still tags provider:xai (guard assumption)');

                                                                            
for (const p of rendU) {
  need(new RegExp(`\\b${p}:\\s*\\[\\]`).test(chat), `ChatPane group literal(s) missing '${p}: []' seed`);
  need(new RegExp(`\\b${p}:\\s*'rgb\\(var`).test(chat), `ChatPane PROVIDER_DOT missing '${p}'`);
  need(new RegExp(`'${p}'`).test(orderArr), `PROVIDER_ORDER missing '${p}'`);
  need(new RegExp(`--provider-${p}-rgb`).test(css), `index.css missing --provider-${p}-rgb`);
}

                                                                           
                                                                                    
for (const p of rendU) {
  const seedCount = chat.match(new RegExp(`\\b${p}:\\s*\\[\\]`, 'g'))?.length || 0;
  need(seedCount >= 2, `both ChatPane provider-group seed literals must include ${p} (found ${seedCount})`);
}
                                                                                     
need(/\|\| byProvider\.claude\)\.push/.test(chat), 'byProvider push must fall back to .claude for an unknown provider');
need(/\|\| acc\.claude\)\.push/.test(chat), 'reduce push must fall back to .claude for an unknown provider');
                        
need(/provider === 'xai'\) return 'Grok'/.test(models), "providerLabel must map 'xai' -> 'Grok'");
need(/\/\^grok\/i\.test\(id\)\) return 'xai'/.test(models), "providerForModel must detect grok ids -> 'xai'");

if (fails.length) {
  console.error('check-provider-union-sync: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-provider-union-sync: OK');
