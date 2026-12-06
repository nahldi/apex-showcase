#!/usr/bin/env node
                                                                               
                                                                             
                                                                           
                                                                        
                                                                              
                                                                              
                                                                           
  
                                               

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const src = readFileSync(mainPath, 'utf8');

const fail = (msg) => { console.error(`check:mcp-oauth-ssrf FAIL: ${msg}`); process.exit(1); };

                                                                                           
const helperDef = /async function assertHostNotPrivateResolved\s*\(/;
if (!helperDef.test(src)) fail('missing shared helper assertHostNotPrivateResolved()');
const helperBody = src.slice(src.search(helperDef), src.search(helperDef) + 1400);
if (!/dns\.lookup\(/.test(helperBody)) fail('assertHostNotPrivateResolved does not call dns.lookup');
if (!/isPrivateIp\(/.test(helperBody)) fail('assertHostNotPrivateResolved does not reject private IPs');

                                                                                      
if (!/async function assertSafeInstallUrl[\s\S]{0,400}assertHostNotPrivateResolved\(/.test(src)) {
  fail('assertSafeInstallUrl does not reuse assertHostNotPrivateResolved');
}

                                                                                           
const oauthSafe = /async function assertOauthUrlSafe\s*\([\s\S]{0,700}?\n\}/.exec(src);
if (!oauthSafe) fail('assertOauthUrlSafe is not an async function');
const oauthBody = oauthSafe[0];
if (!/u\.protocol !== 'https:'/.test(oauthBody)) fail('assertOauthUrlSafe lost https-only enforcement');
if (!/assertHostNotPrivateResolved\(/.test(oauthBody)) fail('assertOauthUrlSafe does not apply the DNS-resolution guard');

                                                                           
                                                                               
                                                                                     
if (!/mcpDiscoverAuth\s*\(/.test(src)) fail('could not locate mcpDiscoverAuth');
if (!/await assertOauthUrlSafe\(\s*prmUrl/.test(src)) {
  fail('discovery does not await assertOauthUrlSafe on the resource_metadata URL (prmUrl)');
}
if (!/await assertOauthUrlSafe\(\s*out\.tokenEndpoint/.test(src)) {
  fail('discovery does not await the token_endpoint validation');
}

                                                                                        
if (!/if \(u\.protocol === 'https:'\) await assertHostNotPrivateResolved\(/.test(src)) {
  fail('startHttpMcpServer does not apply the DNS-resolution guard to the https connect host');
}
if (!/await assertOauthUrlSafe\(\s*rec\.tokenEndpoint/.test(src)) {
  fail('mcpRefreshToken does not re-validate the stored token endpoint');
}

                                                                                    
                                                                                       
                                                                                       
                                                                                      
                                                                    
const helper = /async function safeMcpFetch\s*\(/;
if (!helper.test(src)) fail('missing pinned-IP helper safeMcpFetch()');
const sfStart = src.search(helper);
const sfBody = src.slice(sfStart, sfStart + 3600);
if (!/dns\.lookup\(/.test(sfBody)) fail('safeMcpFetch does not dns.lookup the host once');
if (!/isPrivateIp\(/.test(sfBody)) fail('safeMcpFetch does not reject resolved private IPs');
if (!/new UndiciAgent\(/.test(sfBody)) fail('safeMcpFetch does not build an undici Agent to pin the connection');
if (!/connect:\s*\{[\s\S]{0,120}lookup/.test(sfBody)) fail('safeMcpFetch Agent has no pinned connect.lookup');
if (!/dispatcher:\s*agent/.test(sfBody)) fail('safeMcpFetch does not pass the pinned dispatcher to fetch');

                                                                                  
if (!/const r = await safeMcpFetch\(url/.test(src)) fail('mcpFetchJson (discovery + registration) does not use safeMcpFetch');
if (!/await safeMcpFetch\(\s*tokenEndpoint/.test(src)) fail('token exchange does not use safeMcpFetch');
if (!/await safeMcpFetch\(\s*rec\.tokenEndpoint/.test(src)) fail('token refresh does not use safeMcpFetch');
if (!/return safeMcpFetch\(\s*conn\.url/.test(src)) fail('httpMcpSend transport POST does not use safeMcpFetch');

                                                                                       
if (/[^a-zA-Z]fetch\(\s*tokenEndpoint/.test(src)) fail('token exchange still uses a raw fetch (pinning bypassed)');
if (/[^a-zA-Z]fetch\(\s*rec\.tokenEndpoint/.test(src)) fail('token refresh still uses a raw fetch (pinning bypassed)');
if (/[^a-zA-Z]fetch\(\s*conn\.url/.test(src)) fail('the remote MCP transport still uses a raw fetch (pinning bypassed)');

                                                                                  
if (!/function scrubBearer\s*\(/.test(src)) fail('scrubBearer scrubber was removed');

console.log('check:mcp-oauth-ssrf OK: native MCP OAuth path applies the DNS-resolution SSRF guard and pins validated IPs via safeMcpFetch');
