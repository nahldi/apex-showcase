                                                                                 
                                                                                 
                                        
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');

const fail = (msg) => {
  console.error(`check-mcp-tool-timeout: FAIL - ${msg}`);
  process.exit(1);
};

if (!/const MCP_TOOL_CALL_TIMEOUT_MS\s*=\s*300_000/.test(main)) {
  fail('main.ts must define MCP_TOOL_CALL_TIMEOUT_MS = 300_000');
}

if (!/function mcpSend\([^)]*timeoutMs\s*=\s*30_000/.test(main)) {
  fail('mcpSend must keep a default timeout parameter for handshake/list requests');
}

const callSites = main.match(/mcpSend\(\s*(?:server|srv\.name)\s*,\s*['"]tools\/call['"][\s\S]{0,140}?MCP_TOOL_CALL_TIMEOUT_MS/g) || [];
if (callSites.length < 2) {
  fail('both agent mcp_call and renderer mcp:call paths must pass MCP_TOOL_CALL_TIMEOUT_MS to tools/call');
}

if (!/mcp \${name} \${method} timed out after \${Math\.round\(timeoutMs \/ 1000\)}s/.test(main)) {
  fail('MCP timeout errors should include the actual timeout seconds');
}

console.log('check-mcp-tool-timeout: OK');
