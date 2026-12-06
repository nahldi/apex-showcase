                                                                                
                                                                            
                                                                   
                                                                                
                                                                               
                                               
  
                                                                              
                                                                                 
                                                           
                                                               
  
                                                                             
                                                                          
                                                                             
                                                                         
                                                                                  
                                                                              
                       





import crypto from 'node:crypto';

export const CODEX_DYNAMIC_TOOL_NAMESPACE = 'apex';
                                                                            
                                                                           
                                                                        
                                                                           
                                            
export const CODEX_EMPTY_CATALOG_FINGERPRINT = 'empty-catalog';
export const CODEX_MCP_TOOL_PREFIX = 'apex_mcp_';
export const CODEX_SAFE_DYNAMIC_TOOL_NAME = /^[A-Za-z0-9_-]{1,128}$/;

export type CodexDynamicToolDef = {
  namespace: string;
  name: string;
  description: string;
  inputSchema: unknown;
  deferLoading?: boolean;
};

export type CodexDynamicToolCatalog = {
                                                                                
  tools: CodexDynamicToolDef[];
                                                                               
  apexNameByOfferedName: Map<string, string>;
};

export function codexOfferedToolName(apexName: string): string {
  return apexName.startsWith('mcp__')
    ? `${CODEX_MCP_TOOL_PREFIX}${apexName.slice('mcp__'.length)}`
    : apexName;
}

                                                                             
                                                                              
                                                                             
                                                                 
export function isReservedCanonicalToolName(name: string): boolean {
  return name.startsWith(CODEX_MCP_TOOL_PREFIX);
}

                                                                            
                                                                            
                                                                            
                                                                            
                                                                               
export function assertCanonicalToolNamesNotReserved(names: Iterable<string>): void {
  for (const raw of names) {
    const name = String(raw || '');
    if (isReservedCanonicalToolName(name)) {
      throw new Error(
        `[codex] canonical tool name '${name}' is inside the reserved '${CODEX_MCP_TOOL_PREFIX}' alias namespace; ` +
        'rename the tool. The prefix is reserved so the Codex offered-name encoding stays injective by construction.',

      );
    }
  }
}

                                                                           
                                                                          
                                                                               
                                                                              
                                                                
export function buildCodexDynamicToolCatalog(
  offerable: Array<{ name?: unknown; description?: unknown; input_schema?: unknown }>,
  eagerCanonicalNames: ReadonlySet<string>,
  warn: (message: string) => void = (message) => console.warn(message),
): CodexDynamicToolCatalog {
  const apexNameByOfferedName = new Map<string, string>();
                                                                         
                                                                       
                                          
  const byApexName = new Map<string, any[]>();
  for (const def of offerable) {
    if (!def || typeof (def as any).name !== 'string') continue;
    const apexName = String((def as any).name).trim();
    if (!apexName) continue;
    const group = byApexName.get(apexName);
    if (group) group.push(def); else byApexName.set(apexName, [def]);
  }
  const tools: CodexDynamicToolDef[] = [];
  const collidedOfferedNames = new Set<string>();
  for (const [apexName, group] of byApexName) {
    if (group.length > 1) {
      warn(`[codex] dynamic tool catalog: ${group.length} definitions share the canonical name '${apexName}'; excluding all of them (fail closed)`);
      continue;
    }
                                                                             
                                                                               
                                                                              
                                                                             
                                                                         
    if (isReservedCanonicalToolName(apexName)) {
      warn(`[codex] dynamic tool catalog: canonical tool name '${apexName}' is inside the reserved '${CODEX_MCP_TOOL_PREFIX}' alias namespace; excluding it (fail closed)`);
      continue;
    }
                                                                          
                                                                           
                                                                 
    if (/^mcp__codex__/i.test(apexName)) continue;
    const offeredName = codexOfferedToolName(apexName);
    if (offeredName === 'mcp' || offeredName.startsWith('mcp__') || !CODEX_SAFE_DYNAMIC_TOOL_NAME.test(offeredName)) {
      warn(`[codex] dynamic tool catalog: offered name '${offeredName}' (for '${apexName}') violates the app-server name contract; excluding it`);
      continue;
    }
    const priorApexName = apexNameByOfferedName.get(offeredName);
    if (priorApexName !== undefined && priorApexName !== apexName) {
                                                                          
                                                                          
                                                                         
                                                                      
                                                       
      collidedOfferedNames.add(offeredName);
      warn(`[codex] dynamic tool catalog: offered name '${offeredName}' maps to both '${priorApexName}' and '${apexName}'; excluding both (fail closed)`);
      continue;
    }
    apexNameByOfferedName.set(offeredName, apexName);
    const tool = group[0];
    tools.push({
      namespace: CODEX_DYNAMIC_TOOL_NAMESPACE,
      name: offeredName,
      description: String((tool as any).description || ''),
      inputSchema: (tool as any).input_schema || { type: 'object', properties: {} },
                                                                         
                                    
      deferLoading: !eagerCanonicalNames.has(apexName),
    });
  }
  if (collidedOfferedNames.size) {
    for (const name of collidedOfferedNames) apexNameByOfferedName.delete(name);
    return {
      tools: tools.filter((tool) => !collidedOfferedNames.has(tool.name)),
      apexNameByOfferedName,
    };
  }
  return { tools, apexNameByOfferedName };
}

                                                                           
                                                                              
                                                                             
                                                                           
                                                                              
                                                                           
                                                                       
                                                                         
                                                                            
                                                          
export function fingerprintForDynamicToolBindings(apexNameByOfferedName: ReadonlyMap<string, string>): string {
  const set: string[] = [];
  for (const [offeredName, apexName] of apexNameByOfferedName) {
    const offered = String(offeredName || '').trim();
    if (!offered) continue;
                                                                             
                                           
    set.push(`${offered}\u0000${String(apexName || '').trim()}`);
  }
  set.sort();
  if (!set.length) return CODEX_EMPTY_CATALOG_FINGERPRINT;
  return crypto.createHash('sha1').update(set.join('\n')).digest('hex').slice(0, 16);
}

                                                                              
                                                                           
                                                                            
                                                                      
                                                                  
                                                           
export function codexCatalogRolloverNeeded(priorFingerprint: unknown, currentFingerprint: string): boolean {
  if (typeof priorFingerprint !== 'string' || !priorFingerprint) return false;
  return currentFingerprint !== priorFingerprint;
}

                                                                            
                                                                           
                                                                              
                                                                              
                                                                 
export function resolveCodexDynamicToolCall(
  namespace: unknown,
  offeredTool: unknown,
  apexNameByOfferedName: ReadonlyMap<string, string> | null | undefined,
): string | null {
  if (!apexNameByOfferedName) return null;
  if (String(namespace || '').trim() !== CODEX_DYNAMIC_TOOL_NAMESPACE) return null;
  const offered = String(offeredTool || '').trim();
  if (!offered) return null;
  return apexNameByOfferedName.get(offered) ?? null;
}

                                                                         
                                                                        
export function serializeOfferedToolAliases(apexNameByOfferedName: ReadonlyMap<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [offeredName, apexName] of apexNameByOfferedName) {
    const offered = String(offeredName || '').trim();
    const canonical = String(apexName || '').trim();
    if (!offered || !canonical) continue;
    out[offered] = canonical;
  }
  return out;
}

                                                                
                                                                            
                                                                          
                                                                            
                                                                     
export function offeredToolAliasesFromPersisted(persisted: unknown): Map<string, string> | null {
  if (!persisted || typeof persisted !== 'object' || Array.isArray(persisted)) return null;
  const map = new Map<string, string>();
  for (const [offeredName, apexName] of Object.entries(persisted as Record<string, unknown>)) {
    const offered = String(offeredName || '').trim();
    if (!offered || typeof apexName !== 'string') continue;
    const canonical = apexName.trim();
    if (!canonical) continue;
    map.set(offered, canonical);
  }
  return map;
}
