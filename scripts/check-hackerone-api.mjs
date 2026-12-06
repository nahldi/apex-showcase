#!/usr/bin/env node
                                                                                     
                                                                                 
                                                                                  
                                                                             
import { readFileSync } from 'node:fs';

const f = 'electron/tools/elxrPlatforms.ts';
const s = readFileSync(f, 'utf-8');
const fail = (m) => { console.error(`[check-hackerone-api] FAIL: ${m}`); process.exit(1); };

                                   
if (!/programsPath:\s*'\/hackers\/programs'/.test(s)) fail("programsPath must be '/hackers/programs'");
if (!/submissionsPath:\s*'\/hackers\/me\/reports'/.test(s)) fail("submissionsPath must be '/hackers/me/reports'");
if (!/reportByIdPath:\s*\(id\)\s*=>\s*`\/hackers\/reports\//.test(s)) fail('reportByIdPath must map to /hackers/reports/{id}');

                                                               
if (!/apiPath\s*=\s*'\/hackers\/reports'/.test(s)) fail("submit apiPath must be '/hackers/reports'");

                                                                              
if (/programsPath:\s*'\/me\/programs'/.test(s)) fail("regressed to customer path '/me/programs'");
if (/submissionsPath:\s*'\/reports'/.test(s)) fail("regressed to customer path '/reports'");

                                                                                        
if (!/authHint:/.test(s)) fail('authHint missing');
if (!/IDENTIFIER/.test(s)) fail('authHint must explain the token IDENTIFIER vs handle gotcha');
if (!/function httpErr\(/.test(s)) fail('httpErr helper missing');
if ((s.match(/httpErr\(r\.meta,\s*res\.status/g) || []).length < 3) fail('httpErr must be wired into get/request/submit error paths');

console.log('[check-hackerone-api] OK');
