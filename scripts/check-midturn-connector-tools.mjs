#!/usr/bin/env node
                                                                         
                                                                                 
                                                                                     
                                                                              
  
                                                                                    
                                                                              
                                                                                     
                                                                              
                                                                                       
  
                            
                                                                                   
                                                                     
                                                                                   
                                                                                      
                                                                                  
                                                                               
                                                                                    
                                                                              
import fs from 'node:fs';

const file = 'electron/main.ts';
const src = fs.readFileSync(file, 'utf8');
const fail = (msg) => { console.error(`check-midturn-connector-tools FAIL: ${msg}`); process.exit(1); };

                                    
if (!/let\s+mcpToolCatalogEpoch\s*=\s*0;/.test(src)) fail('mcpToolCatalogEpoch counter not defined.');
if (!/function\s+bumpMcpToolCatalogEpoch\s*\(/.test(src)) fail('bumpMcpToolCatalogEpoch() not defined.');
if (!/function\s+mcpToolCatalogEpochValue\s*\(\s*\)\s*:\s*number/.test(src)) fail('mcpToolCatalogEpochValue() accessor not defined.');
                                                                                
if (!/function\s+mcpToolCatalogEpochValue[^]*?function collectMcpToolDefs\(/.test(src)) {
  fail('epoch primitives are not co-located above collectMcpToolDefs (contract drift risk).');
}

                                                  
for (const reason of ['connector-register', 'connector-start', 'connector-stop']) {
  const re = new RegExp(`bumpMcpToolCatalogEpoch\\('${reason}'\\)`);
  if (!re.test(src)) fail(`connector mutation '${reason}' does not bump the tool-catalog epoch.`);
}
                                                                                             
if (!/registerMcpConnector\([^]*?bumpMcpToolCatalogEpoch\('connector-register'\)/.test(src)) {
  fail("bumpMcpToolCatalogEpoch('connector-register') is not wired after registerMcpConnector.");
}
if (!/startMcpServer\(srv[^]*?bumpMcpToolCatalogEpoch\('connector-start'\)/.test(src)) {
  fail("bumpMcpToolCatalogEpoch('connector-start') is not wired into the connector_control start action.");
}
if (!/stopMcpServer\(srv\.name\);\s*\n\s*bumpMcpToolCatalogEpoch\('connector-stop'\)/.test(src)) {
  fail("bumpMcpToolCatalogEpoch('connector-stop') is not wired into the connector_control stop action.");
}

                                                                                            
                                                                                       
                                                                                      
                                  
const collectSites = (src.match(/collectMcpToolDefs\(payload\.sessionId, payload\.mcpAllowlist\)/g) || []).length;
if (collectSites < 2) {
  fail(`expected >=2 per-round collectMcpToolDefs(payload...) call sites in the request path, found ${collectSites}.`);
}

                                                                                         
if (!/let\s+lastMcpCatalogEpoch\s*=\s*mcpToolCatalogEpochValue\(\);/.test(src)) {
  fail('interactive round loop does not capture lastMcpCatalogEpoch before the loop.');
}
if (!/const\s+nowMcpEpoch\s*=\s*mcpToolCatalogEpochValue\(\);\s*\n\s*if\s*\(\s*nowMcpEpoch\s*!==\s*lastMcpCatalogEpoch\s*\)/.test(src)) {
  fail('interactive round loop does not compare the tool-catalog epoch per round.');
}
if (!/safeEmit\('mcp_tools_refreshed'/.test(src)) {
  fail('interactive round loop does not emit an observable refresh when the catalog changed mid-turn.');
}
                                                                                       
                                                                                        
if (!/if\s*\(\s*nowMcpEpoch\s*!==\s*lastMcpCatalogEpoch\s*\)[^]*?const \{ stopReason, stopDetails, finalContent, usage, modelUsed \} = await callClaudeStream\(\{/.test(src)) {
  fail('epoch compare is not positioned before the per-round callClaudeStream request.');
}
                                                                                         
                                                                         
if (/if\s*\([^)]*mcpToolCatalogEpoch[^)]*\)\s*\{?\s*[^]{0,40}collectMcpToolDefs\(payload\.sessionId/.test(src)) {
  fail('collectMcpToolDefs appears gated behind the epoch flag — recollection must stay unconditional (cache-safe).');
}

console.log('check-midturn-connector-tools OK: per-round MCP recollection + epoch dirty-signal wired for claude/xai/moonshot; connector start/stop/register bump it; loop emits on change; tool send is not gated.');
