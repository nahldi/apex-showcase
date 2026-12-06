#!/usr/bin/env node
                                                                      
                                                                          
                                                            
  
                                                           
                                                                             
                                     
                                                                              
                                                                           
                                                                           
                 
                                                                               
                                                                              
import fs from 'node:fs';

const file = 'electron/main.ts';
const src = fs.readFileSync(file, 'utf8');
const fail = (msg) => { console.error(`check-kimi-worker-roster FAIL: ${msg}`); process.exit(1); };

                                                      
if (!/MODEL ROUTING:[^]*?Kimi K3/.test(src)) {
  fail('MODEL ROUTING guidance string does not name "Kimi K3" as a routing lane (electron/main.ts orchestrator prompt).');
}
                                                                                       
if (!/\u2192 Kimi K3/.test(src)) {
  fail('Kimi K3 lane is not arrow-delimited ("\u2192 Kimi K3") in the MODEL ROUTING guidance.');
}

                                                                                                
if (!/if\s*\(\s*\/\^\(kimi\|moonshot\)\/i\.test\(id\)\s*\)\s*return\s*'moonshot'/.test(src)) {
  fail('explicitProviderForModelMain no longer routes /^(kimi|moonshot)/ ids to the moonshot provider.');
}
if (!/if\s*\(\s*provider === 'moonshot'(?:\s*\|\|\s*provider === 'xai')?\s*\)\s*return\s*model;/.test(src)) {
  fail('orchestratorWorkerModelFloor no longer passes the moonshot provider through (kimi-k3 workers could be floored away).');
}

                                                                                               
                                                                                             
const modelGuard = /typeof payload\.model !== 'string' \|\| payload\.model\.length > 128 \|\| !\/\^\[a-z0-9\.\\-\]\+\$\/i\.test\(payload\.model\)/;
if (!modelGuard.test(src)) {
  fail('claude:chat model-format validation changed shape; cannot confirm kimi-k3 is still accepted. Re-verify manually.');
}
                                                                                 
if (!/^[a-z0-9.\-]+$/i.test('kimi-k3')) {
  fail('kimi-k3 does not satisfy the model-format regex used by the spawn path.');
}
                                                                                                
if (!/id:\s*'kimi-k3'/.test(src)) {
  fail('kimi-k3 is not present as a known model row in electron/main.ts static catalog.');
}

console.log('check-kimi-worker-roster OK: Kimi K3 named in MODEL ROUTING, routes -> moonshot, combined provider floor passes it through, spawn validation accepts kimi-k3.');
