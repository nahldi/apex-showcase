                                                                                  
                                                                               
                                                    
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => {
  console.error('check:mcp-add-ux FAIL: ' + m);
  process.exit(1);
};
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const src = read('src/components/MCPModal.tsx');

                                                                                  
if (!/function parseQuickAdd\(/.test(src)) fail('MCPModal must define a parseQuickAdd() quick-add parser');
                                                                                      
                                                                                               
if (/['"]mcp-remote['"]/.test(src)) fail('quick-add / presets must NOT use the mcp-remote npx bridge anymore (native remote transport)');
if (!/url:\s*raw/.test(src)) fail('quick-add must store a pasted bare URL as the remote server url');
if (!/transport:\s*'http'/.test(src)) fail('quick-add must mark a pasted-URL server transport: http (native remote)');
if (!/https\?:/.test(src)) fail('quick-add must detect a bare https:// URL');
                                                         
if (!/mcpServers/.test(src)) fail('quick-add JSON parsing must handle the Claude-desktop "mcpServers" shape');
                                  
if (!/function tokenizeShell\(/.test(src)) fail('quick-add must tokenize a shell command (tokenizeShell)');
                              
if (!/runQuickAdd\(/.test(src)) fail('quick-add must expose a Parse action (runQuickAdd)');

                                                                                  
if (!src.includes('https://agent.robinhood.com/mcp/trading'))
  fail('missing the official Robinhood MCP URL https://agent.robinhood.com/mcp/trading');
const robBlock = (src.match(/robinhood-trading[\s\S]{0,320}/) || [''])[0];
if (!/autostart:\s*false/.test(robBlock)) fail('the Robinhood preset must seed on-demand (autostart: false)');
                                                                                             
if (!/url:\s*'https:\/\/agent\.robinhood\.com\/mcp\/trading'/.test(robBlock)) fail('the Robinhood preset must be a native remote url entry');
if (!/transport:\s*'http'/.test(robBlock)) fail('the Robinhood preset must be transport: http (native remote)');
                                                
if (!/const PRESETS\s*:/.test(src)) fail('MCPModal must define a PRESETS array of one-click presets');
for (const pkg of ['server-github', 'server-filesystem', 'server-memory']) {
  if (!src.includes(pkg)) fail(`presets should include the ${pkg} MCP`);
}
                                      
if (!/Robinhood Agentic Trading \(official\)/.test(src)) fail('missing the one-line Robinhood note under the preset');

                                                                                  
if (!/persist\(/.test(src)) fail('MCPModal must still save via persist()');
if (!/saveConfig\(/.test(src)) fail('MCPModal must still reach window.api.mcp.saveConfig');

                                                                                  
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(src)) fail('MCPModal.tsx contains an em/en dash');
if (DASH_RE.test(read('scripts/check-mcp-add-ux.mjs'))) fail('this guard contains an em/en dash');

console.log('check:mcp-add-ux OK');
