                                                                                           
  
                                                                                 
                                                                             
                                                                             
                                                                                
                                                                  
import fs from 'node:fs';

const src = fs.readFileSync('electron/main.ts', 'utf-8');

                                                                               
                                                                               
                                                                  
const denylistMatch = src.match(/const OAUTH_EXTRA_USAGE_TOOL_NAMES = new Set\(\[([\s\S]*?)\]\);/);
const expected = ['mcp_call', 'mcp_tools'];
if (denylistMatch) {
  const denylist = Array.from(denylistMatch[1].matchAll(/'([^']+)'/g), (m) => m[1]).sort();
  if (JSON.stringify(denylist) !== JSON.stringify(expected)) {
    throw new Error(`unexpected retired extra-usage denylist: ${denylist.join(', ')}`);
  }
  if (!/function filterOAuthSubscriptionTools/.test(src)) {
    throw new Error('retired extra-usage denylist has no filterOAuthSubscriptionTools helper');
  }
  if (!src.includes("/^mcp_(?!_)/.test(n)")) {
    throw new Error('retired filterOAuthSubscriptionTools must keep stripping single-underscore mcp_* tools');
  }
}

const claudeStart = src.indexOf('// Renderer-provided apiKey is IGNORED');
const claudeEnd = src.indexOf('\nfunction midStreamRetryNotice', claudeStart);
const claudeRoute = claudeStart >= 0 && claudeEnd > claudeStart ? src.slice(claudeStart, claudeEnd) : '';
if (!claudeRoute) {
  throw new Error('could not locate the Claude inference region');
}
if (!/resolveClaudeInferenceCredential\(\)/.test(claudeRoute)
  || !/headers\[['"]x-api-key['"]\]\s*=/.test(claudeRoute)) {
  throw new Error('Claude inference is missing supported Console API-key routing');
}
                                                                             
                                                                           
if (!/Authorization['"]?\s*\]?\s*=\s*`Bearer/.test(claudeRoute)
  || !/oauth-2025-04-20/.test(claudeRoute)
  || !/accessToken \? filterOAuthSubscriptionTools\(TOOL_DEFS\) : TOOL_DEFS/.test(claudeRoute)) {
  throw new Error('Claude inference OAuth branch must carry the CLI betas and the extra-usage tool filter');
}

const toolDefsMatch = src.match(/const TOOL_DEFS = \[([\s\S]*?)\];\s*\/\/ Empirical billing bisect/);
if (!toolDefsMatch) {
  throw new Error('could not locate TOOL_DEFS block for billing scan');
}

const literalNames = Array.from(toolDefsMatch[1].matchAll(/\bname:\s*['"]([^'"]+)['"]/g), (m) => m[1]);
const allowedStrippedMetaTools = new Set(expected);
const unsafeNames = literalNames.filter((name) => /^mcp_(?!_)/.test(name) && !allowedStrippedMetaTools.has(name));
if (unsafeNames.length > 0) {
  throw new Error(`TOOL_DEFS contains reserved single-underscore mcp_* tool names: ${unsafeNames.join(', ')}`);
}

                                                                             
                                                                          
                                                                             
                                                                              
                                                                          
const allLiteralNames = Array.from(src.matchAll(/\bname:\s*['"]([^'"]+)['"]/g), (match) => match[1]);
const allUnsafeNames = [...new Set(allLiteralNames.filter((name) => /^mcp_(?!_)/.test(name)))].sort();
const unexpectedUnsafeNames = allUnsafeNames.filter((name) => !allowedStrippedMetaTools.has(name));
if (unexpectedUnsafeNames.length > 0) {
  throw new Error(`main.ts registers reserved single-underscore mcp_* tools: ${unexpectedUnsafeNames.join(', ')}`);
}

                                                                                
                                                                              
                                                              
if (!/const composedToolDefs = mcpDefs\.length \? \[\.\.\.baseToolDefs, \.\.\.mcpDefs\] : baseToolDefs;[\s\S]{0,180}?body\.tools = composedToolDefs;/.test(src)) {
  throw new Error('Claude API-key route must send the final composed tool catalog verbatim');
}
                                                                       
                                                                      
                                                      
if (/filterOAuthSubscriptionTools\(composedToolDefs\)/.test(claudeRoute)) {
  throw new Error('OAuth extra-usage filter must apply to base TOOL_DEFS, never the composed catalog');
}

                                                                           
                                          
const movedFilterBranch = claudeRoute.replace(
  'body.tools = composedToolDefs;',
  'body.tools = accessToken ? filterOAuthSubscriptionTools(composedToolDefs) : composedToolDefs;',
);
if (movedFilterBranch === claudeRoute
  || !/filterOAuthSubscriptionTools\(composedToolDefs\)/.test(movedFilterBranch)) {
  throw new Error('billing guard negative fixture failed to model a post-composition filter');
}

const appendedUnsafeFixture = `${src}\nTOOL_DEFS.push({ name: 'mcp_future' });\n`;
const fixtureUnsafeNames = Array.from(appendedUnsafeFixture.matchAll(/\bname:\s*['"]([^'"]+)['"]/g), (match) => match[1])
  .filter((name) => /^mcp_(?!_)/.test(name) && !allowedStrippedMetaTools.has(name));
if (!fixtureUnsafeNames.includes('mcp_future')) {
  throw new Error('billing guard negative fixture failed to detect an appended mcp_* tool');
}

console.log('billing-safe Claude Console API-key route: no subscription OAuth credential, no revived extra-usage tool branch, reserved mcp_* namespace intact');
