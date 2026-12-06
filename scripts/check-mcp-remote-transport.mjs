                                                                                   
                                                                                         
                                                                                        
                                                                               
                                                                                
                                                                                    
                                                                                      
                                                                                     
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:mcp-remote-transport FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const registry = read('electron/connectorRegistry.ts');
const types = read('src/types.ts');

                                                                                      
                                                                                   
if (!/interface MCPServer\s+extends\s+ConnectorConfig/.test(main)) fail('MCPServer (main.ts) must extend the shared ConnectorConfig');
if (!/url\?:\s*string;[\s\S]{0,120}transport\?:\s*ConnectorTransport/.test(registry) || !/export type ConnectorTransport\s*=\s*'stdio'\s*\|\s*'http'\s*\|\s*'sse'/.test(registry)) fail('ConnectorConfig must have url + stdio/http/sse transport fields');
if (!/url\?:\s*string;[\s\S]{0,120}transport\?:\s*'stdio'\s*\|\s*'http';/.test(types)) fail('MCPServer (src/types.ts) must have url + transport fields');
if (!/interface McpProcess\s*\{[\s\S]*?child\?:\s*ReturnType<typeof spawn>;[\s\S]*?http\?:\s*HttpMcpConn;/.test(main)) fail('McpProcess must have an OPTIONAL child + an http?: HttpMcpConn');
if (!/interface HttpMcpConn\s*\{[\s\S]*?url:\s*string;[\s\S]*?sessionId\?:\s*string;/.test(main)) fail('HttpMcpConn must carry url + sessionId (Mcp-Session-Id)');

                                                                                  
if (!/if \(srv\.url \|\| srv\.transport === 'http' \|\| srv\.transport === 'sse'\) return startHttpMcpServer\(srv, opts\)/.test(main)) fail('startMcpServer must branch to startHttpMcpServer for a remote (url/http/sse) server');
if (!/async function startHttpMcpServer\(srv: MCPServer, opts\?: \{ interactive\?: boolean \}\)/.test(main)) fail('startHttpMcpServer(srv, {interactive}) must exist');
                                                    
if (!/if \(p\.http\) return httpMcpSend\(name, p, method, params, timeoutMs\)/.test(main)) fail('mcpSend must route remote procs through httpMcpSend');

                                                                                
                                                                                   
                                                                                  
const httpSend = (main.match(/function httpMcpSend\([\s\S]*?\n\}/) || [''])[0];
if (!httpSend) fail('httpMcpSend must exist');
if (!/Accept:\s*'application\/json, text\/event-stream'/.test(httpSend)) fail('httpMcpSend must Accept application/json + text/event-stream');
if (!/'MCP-Protocol-Version'/.test(httpSend)) fail('httpMcpSend must send MCP-Protocol-Version');
if (!/headers\.Authorization = `Bearer \$\{conn\.token\}`/.test(httpSend)) fail('httpMcpSend must attach the bearer token');
if (!/conn\.sessionId = sid/.test(httpSend)) fail('httpMcpSend must capture the Mcp-Session-Id response header');
if (!/new AbortController\(\)/.test(httpSend) || !/signal:\s*ctrl\.signal/.test(httpSend)) fail('httpMcpSend must abort its fetch on timeout (AbortController)');
if (!/text\/event-stream/.test(httpSend) || !/mcpConsumeSse\(name/.test(httpSend)) fail('httpMcpSend must consume an SSE response body');
if (!/new McpAuthRequired\(parseResourceMetadata/.test(httpSend)) fail('a hard 401 must throw McpAuthRequired w/ the resource_metadata challenge');

                                                                                   
const sse = (main.match(/async function mcpConsumeSse\([\s\S]*?\n\}/) || [''])[0];
if (!/dataLines\.push\(line\.slice\(5\)/.test(sse)) fail('mcpConsumeSse must accumulate data: lines');
if (!/dataLines\.join\('\\n'\)/.test(sse)) fail('mcpConsumeSse must join multi-line data with newlines (framing)');
if (!/if \(line === ''\) \{ flush\(\)/.test(sse)) fail('mcpConsumeSse must flush the event on a blank line');

                                                                                  
                                                                                   
if (!/async function mcpDiscoverAuth\(/.test(main)) fail('mcpDiscoverAuth (OAuth discovery) must exist');
if (!/\.well-known\/oauth-protected-resource/.test(main)) fail('discovery must read the protected-resource metadata');
if (!/\.well-known\/oauth-authorization-server/.test(main)) fail('discovery must read the authorization-server metadata');
if (!/async function mcpRegisterClient\(/.test(main)) fail('mcpRegisterClient (RFC 7591 dynamic registration) must exist');
if (!/token_endpoint_auth_method:\s*'none'/.test(main)) fail('dynamic registration must register a public client (auth method none)');
const oauth = (main.match(/async function mcpRunOAuth\([\s\S]*?\n\}\n/) || [''])[0];
if (!/code_challenge_method:\s*'S256'/.test(oauth)) fail('mcpRunOAuth must use PKCE S256');
if (!/createHash\('sha256'\)\.update\(verifier\)/.test(oauth)) fail('mcpRunOAuth must derive the S256 challenge from the verifier');
if (!/listen\(0,\s*'127\.0\.0\.1'/.test(oauth)) fail('mcpRunOAuth must bind the loopback callback to 127.0.0.1 (not 0.0.0.0)');
if (!/shell\.openExternal\(authUrl\)/.test(oauth)) fail('mcpRunOAuth must open the browser for the login');
if (!/if \(resource\) authQ\.set\('resource', resource\)/.test(oauth)) fail('mcpRunOAuth must pass the RFC-8707 resource (when present) on authorize');
if (!/if \(resource\) body\.set\('resource', resource\)/.test(oauth)) fail('mcpRunOAuth must pass the RFC-8707 resource (when present) on the token exchange');
if (!/grant_type:\s*'authorization_code'/.test(oauth)) fail('mcpRunOAuth must exchange the code (authorization_code)');
                                                                                               
if (!/clientId = await mcpRegisterClient\(disc\.registrationEndpoint, redirectUri\)/.test(oauth)) fail('mcpRunOAuth must register a fresh client bound to this run redirect (discovery path)');
                               
if (!/async function mcpRefreshTokenCore\(/.test(main) || !/function mcpRefreshToken\(/.test(main)) fail('mcpRefreshToken core + single-flight wrapper must exist');
if (!/const mcpRefreshFlights = new Map/.test(main)
  || !/const existing = mcpRefreshFlights\.get\(key\);[\s\S]{0,120}if \(existing\) return existing/.test(main)
  || !/mcpRefreshTokenCore\(serverName\)\.finally/.test(main)) fail('silent refresh must be single-flight per server');
if (!/grant_type:\s*'refresh_token'/.test(main)) fail('refresh must use grant_type refresh_token');
                                                                                           
const refreshMutant = main.replace(
  '  const existing = mcpRefreshFlights.get(key);\n  if (existing) return existing;',
  '  const existing = mcpRefreshFlights.get(key);\n  void existing; // mutation: duplicate refresh',
);
if (refreshMutant === main || /const existing = mcpRefreshFlights\.get\(key\);[\s\S]{0,120}if \(existing\) return existing/.test(refreshMutant)) fail('single-flight refresh mutation escaped guard');

                                                                                       
                                                                                      
                                                                                   
                                                                                        
                                                                                        
if (!/function firstPartyMcpOAuth\(mcpUrl: string\)/.test(main)) fail('firstPartyMcpOAuth registry must exist (baked OAuth for discovery-less first-party MCPs)');
const fpFn = (main.match(/function firstPartyMcpOAuth\([\s\S]*?\n\}\n/) || [''])[0];
if (!/host === 'api\.anthropic\.com' && path === '\/v1\/design\/mcp'/.test(fpFn)) fail('firstPartyMcpOAuth must map the Claude Design endpoint (api.anthropic.com/v1/design/mcp)');
if (!/authorizationEndpoint:\s*OAUTH_AUTHORIZE/.test(fpFn) || !/tokenEndpoint:\s*OAUTH_TOKEN/.test(fpFn) || !/clientId:\s*OAUTH_CLIENT_ID/.test(fpFn)) fail('Claude Design first-party config must reuse Apex OWN OAuth (OAUTH_AUTHORIZE/OAUTH_TOKEN/OAUTH_CLIENT_ID)');
if (!/user:design:read user:design:write/.test(fpFn)) fail('Claude Design first-party config must request the design scopes (user:design:read + user:design:write)');
                                                                                       
if (!/const fp = firstPartyMcpOAuth\(mcpUrl\)/.test(oauth)) fail('mcpRunOAuth must check firstPartyMcpOAuth before discovery');
const iFp = oauth.indexOf('const fp = firstPartyMcpOAuth(mcpUrl)');
const iElse = oauth.indexOf('} else {', iFp);
const iDisc = oauth.indexOf('mcpDiscoverAuth(mcpUrl, resourceMetadataUrl)');
if (!(iFp >= 0 && iElse > iFp && iDisc > iElse)) fail('mcpRunOAuth must SKIP discovery for a first-party server (mcpDiscoverAuth only in the else branch, after the fp check)');

                                                                                  
                                                                                   
if (!/function assertOauthUrlSafe\(/.test(main)) fail('assertOauthUrlSafe (https + SSRF guard) must exist');
if (!/assertOauthUrlSafe\(prmUrl,/.test(main)) fail('the untrusted resource_metadata URL must be SSRF-guarded before fetch');
if (!/assertOauthUrlSafe\(out\.tokenEndpoint,/.test(main)) fail('the discovered token_endpoint must be https/non-private guarded');
if (!/function mcpHostIsPrivate\(/.test(main)) fail('mcpHostIsPrivate (private/metadata host check) must exist');
if (!/169\.254\.169\.254/.test(main)) fail('the SSRF guard must block the cloud-metadata IP');
if (!/rec\?\.token && rec\.mcpUrl === url/.test(main)) fail('a stored token must be attached ONLY when it was minted for the exact current url');
if (!/function scrubBearer\(/.test(main)) fail('scrubBearer must exist (never echo a bearer a hostile server reflects)');
if (!/u\.protocol === 'http:' && !mcpHostIsPrivate\(u\.hostname\)/.test(main)) fail('startHttpMcpServer must require https except for a localhost dev server');

                                                                                      
                                                                             
                                                                                
                                                                            
                                                              
{
  const interactiveOAuthGateIsSafe = (text) => {
    const startFn = (text.match(/async function startHttpMcpServer\([\s\S]*?\nasync function startMcpServer(?:Core)?\(/) || [''])[0];
    const gateAt = startFn.indexOf('if (!opts?.interactive) {');
    const returnAt = startFn.indexOf('return { ok: false, error: reason, tools: 0 };', gateAt);
    const oauthAt = startFn.indexOf('const auth = await mcpRunOAuth(', gateAt);
    return gateAt >= 0 && returnAt > gateAt && oauthAt > returnAt;
  };
  if (!interactiveOAuthGateIsSafe(main)) fail('startHttpMcpServer must return from the non-interactive auth branch before mcpRunOAuth');
  const gateMutant = main.replace('if (!opts?.interactive) {', 'if (false) {');
  if (gateMutant === main || interactiveOAuthGateIsSafe(gateMutant)) fail('interactive OAuth gate mutation escaped guard');
}
if (!/return startMcpServer\(srv, \{ interactive: true \}\)/.test(main)) fail('the mcp:start IPC must start interactively (allowed to run the login)');

                                                                                   
if (!/if \(p\.http\) \{[\s\S]{0,200}endHttpMcpSession\(p\)/.test(main)) fail('stopMcpServer must end a remote http session (no child to kill)');
if (!/if \(proc\.child\) treeKill\(proc\.child\); else if \(proc\.http\) endHttpMcpSession\(proc\)/.test(main)) fail('the shutdown kill loop must handle a child-less remote proc');

                                                                                    
                                                                                        
                                                                                       
                                                                       
const modal = read('src/components/MCPModal.tsx');
if (!/'robinhood-trading':\s*\{[^}]*url:\s*'https:\/\/agent\.robinhood\.com\/mcp\/trading'[^}]*transport:\s*'http'[^}]*autostart:\s*false/.test(main)) fail('MCP_PRESETS must carry the on-demand Robinhood remote preset');
if (!/'claude-design':\s*\{[^}]*url:\s*'https:\/\/api\.anthropic\.com\/v1\/design\/mcp'[^}]*transport:\s*'http'[^}]*autostart:\s*false/.test(main)) fail('MCP_PRESETS must carry the on-demand Claude Design remote preset (api.anthropic.com/v1/design/mcp)');
if (!/name:\s*'claude-design',[\s\S]{0,160}url:\s*'https:\/\/api\.anthropic\.com\/v1\/design\/mcp',[\s\S]{0,80}transport:\s*'http'/.test(modal)) fail('MCPModal PRESETS must offer the Claude Design one-click remote connector');

                                                                         
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-mcp-remote-transport.mjs'))) fail('this guard contains an em/en dash');

                                                                                    
                                                                                         
                                                                                           
                                                                                           
                                                                       
if (!/const fp0 = firstPartyMcpOAuth\(mcpUrl\)/.test(oauth)) fail('mcpRunOAuth must short-circuit first-party OAuth at the top (fp0)');
if (!/runOAuthSignIn\(\{ partition: 'persist:claude-oauth', scope: fp0\.scope \}\)/.test(oauth)) fail('first-party OAuth must reuse the in-app Claude sign-in window with the design scopes (the connect fix)');
const iFp0 = oauth.indexOf('const fp0 = firstPartyMcpOAuth(mcpUrl)');
const iHttp = oauth.indexOf("await import('node:http')");
if (!(iFp0 >= 0 && iHttp > iFp0)) fail('the first-party short-circuit must run BEFORE the loopback/external-browser flow');
                                                                                         
if (!/function runOAuthSignIn\(opts: \{ partition: string; scope\?: string \}\)/.test(main)) fail('runOAuthSignIn must accept an optional scope override');
if (!/encodeURIComponent\(opts\.scope \|\| OAUTH_SCOPES\)/.test(main)) fail('runOAuthSignIn must use the scope override in the authorize URL');
                                                                                                
if (!/const isFirstParty = rec\.clientId === OAUTH_CLIENT_ID \|\| rec\.tokenEndpoint === OAUTH_TOKEN/.test(main)) fail('mcpRefreshToken must detect the first-party token endpoint');
if (!/if \(isFirstParty\)[\s\S]{0,240}'Content-Type': 'application\/json'/.test(main)) fail('mcpRefreshToken must refresh the first-party token with a JSON body');

console.log('check:mcp-remote-transport OK');
