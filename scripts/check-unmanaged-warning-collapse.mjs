#!/usr/bin/env node
                                                                                     
                                                                                            
                                                                                     
                                                                                      
                                                                        
import fs from 'node:fs';

let fail = 0;
const err = (m) => { console.error('FAIL:', m); fail++; };

const main = fs.readFileSync('electron/main.ts', 'utf8');
const panel = fs.readFileSync('src/components/ActivityPanel.tsx', 'utf8');
const types = fs.readFileSync('src/types.ts', 'utf8');

                                                                             
if (!main.includes('dedupeKey: `openai:native-tool:${type}`')) err('native-tool dedupeKey must be global `openai:native-tool:${type}` (per-session key floods)');
if (!main.includes('dedupeKey: `openai:worker:${type}`')) err('worker dedupeKey must be global `openai:worker:${type}`');
if (/dedupeKey: `openai:\$\{active\.payload\.sessionId/.test(main)) err('a per-session dedupeKey is still present — will flood again');

                                                                 
if (!/const existing = unmanagedWorkerWarnings\.find\(\(w\) => w\.dedupeKey === args\.dedupeKey\)/.test(main)) err('emitUnmanagedWorkerWarning must fold by dedupeKey (find existing)');
if (!/existing\.count = \(existing\.count \|\| 1\) \+ 1/.test(main)) err('folded warning must increment count');
if (!main.includes('UNMANAGED_WORKER_WARNING_REEMIT_MS')) err('missing REEMIT throttle const');
if (!/id: `unmanaged-\$\{crypto\.createHash\('sha1'\)\.update\(args\.dedupeKey\)/.test(main)) err('warning id must be STABLE (sha1 of dedupeKey), not random');
if (/id: `unmanaged-\$\{crypto\.randomBytes\(6\)/.test(main)) err('warning id still uses randomBytes — collapse breaks (renderer keys by id)');

                                       
if (!/count\?: number;/.test(types.slice(types.indexOf('interface UnmanagedWorkerWarning')))) err('UnmanagedWorkerWarning needs count?: number');

                                                      
if (!/const i = prev\.findIndex\(\(x\) => x\.id === w\.id\)/.test(panel)) err('ActivityPanel must replace same-id warning (fold count), not ignore it');
if (!/w\.count && w\.count > 1 \? ` ×\$\{w\.count\}`/.test(panel)) err('ActivityPanel must render the ×count');

if (fail) { console.error(`\ncheck-unmanaged-warning-collapse: ${fail} FAIL`); process.exit(1); }
console.log('check-unmanaged-warning-collapse: OK (warnings fold to one card per type with ×count)');
