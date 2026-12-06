                                         
                                                                                   
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:mcp-on-demand FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const main = read('electron/main.ts');
const registry = read('electron/connectorRegistry.ts');

                                                                                 
if (!/interface MCPServer\s+extends\s+ConnectorConfig/.test(main)) fail('MCPServer must extend the shared ConnectorConfig');
if (!/autostart\?:\s*boolean;/.test(registry)) fail('ConnectorConfig must have an optional autostart flag');
if (!/enabled\?:\s*boolean;/.test(registry)) fail('ConnectorConfig must have an optional enabled flag (persisted operator on/off across sessions + reboots)');

                                                                                      
                                                                                      
                                                                                          
                                                                       
if (!/srv\.autostart === false && srv\.enabled !== true\)\s*\{[\s\S]{0,200}continue;/.test(main)) fail('the boot MCP autostart scan must skip on-demand (autostart:false) servers unless explicitly enabled (continue)');
if (!/srv\.enabled === false\)\s*\{[\s\S]{0,200}continue;/.test(main)) fail('the boot MCP autostart scan must skip operator-disabled (enabled:false) servers (continue)');

                                                                                  
if (!/async function setMcpEnabled\(/.test(main)) fail('main.ts missing setMcpEnabled (persist operator on/off to mcp.json)');
if (!/setMcpEnabled\([^,]+,\s*false\)/.test(main)) fail('stop paths must persist enabled:false via setMcpEnabled');
if (!/setMcpEnabled\([^,]+,\s*true\)/.test(main)) fail('start paths must persist enabled:true via setMcpEnabled');

                                                                                       
if (!/name:\s*'connector_control'/.test(main)) fail('main.ts missing the connector_control tool definition');
const def = (main.match(/name:\s*'connector_control',[\s\S]*?input_schema:[\s\S]*?\},/) || [''])[0];
for (const a of ['list', 'start', 'stop', 'set_autostart']) {
  if (!def.includes(`'${a}'`)) fail(`connector_control schema must offer the '${a}' action`);
}
if (!/if \(name === 'connector_control'\)/.test(main)) fail('main.ts missing the connector_control dispatcher');
const disp = (main.match(/if \(name === 'connector_control'\)\s*\{[\s\S]*?\n {4}\}/) || [''])[0];
if (!/startMcpServer\(srv, \{ interactive: true \}\)/.test(disp)) fail("connector_control 'start' must call startMcpServer interactively (allowed to run a remote OAuth login)");
if (!/stopMcpServer\(srv\.name\)/.test(disp)) fail("connector_control 'stop' must call stopMcpServer");
if (!/srv\.autostart\s*=\s*want\s*\?\s*undefined\s*:\s*false/.test(disp)) fail("connector_control 'set_autostart' must persist the autostart flag");

                                                                                  
if (!/async function mcpRelistTools\(name: string\)/.test(main)) fail('main.ts missing mcpRelistTools (re-query tools/list)');
if (!/tools\\\/list_changed\$\/\.test\(msg\.method\)/.test(main)) fail('mcpHandleLine must honor a tools/list_changed notification and re-list');
if (!/void mcpRelistTools\(name\)/.test(main)) fail('a tools/list_changed notification must trigger mcpRelistTools');
if (!/function scheduleEmptyToolsRetry\(name: string\)/.test(main)) fail('main.ts missing scheduleEmptyToolsRetry (late-bind 0-tools backoff)');
if (!/if \(proc\.tools\.length === 0\) scheduleEmptyToolsRetry\(srv\.name\)/.test(main)) fail('startMcpServer must schedule the empty-tools retry when a server comes up with 0 tools');

                                                                                  
if (!/function startRobloxMcpIfConfigured\(\)/.test(main)) fail('main.ts missing startRobloxMcpIfConfigured');

                                                                                       
                                                                                     
                                                                                       
                                                                                     
if (!/'robinhood-trading':\s*\{[\s\S]*?url:\s*'https:\/\/agent\.robinhood\.com\/mcp\/trading'[\s\S]*?transport:\s*'http'[\s\S]*?autostart:\s*false/.test(main)) fail('MCP_PRESETS must include robinhood-trading as a native remote url+transport:http entry, autostart:false');
                                                                                     
if (!/autostart:\s*p\.autostart !== false/.test(main)) fail('connector_presets add must preserve the legacy always-on default while carrying explicit on-demand false');

                                                                                             
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-mcp-on-demand.mjs'))) fail('this guard contains an em/en dash');

console.log('check:mcp-on-demand OK');
