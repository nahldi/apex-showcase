                                                              
  
                                                                             
                                  
                                                                               
                              
                                                                                  
                                                                          
                                                                            
                                                      
  
                                                                            
                                                                          
                                                                        
                                                       
                                                                          
                                                                              
                                                                               
                                                            
                                                                       
                                                                      

export function sanitizeTopLevelToolSchema(schema: unknown): unknown {
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return schema;
  const s = schema as Record<string, unknown>;
  const unionKey = (['oneOf', 'allOf', 'anyOf'] as const).find((k) => Array.isArray(s[k]));
  if (!unionKey) return schema;

  const branches = (s[unionKey] as unknown[]).filter(
    (b): b is Record<string, unknown> => !!b && typeof b === 'object' && !Array.isArray(b),
  );
  const mergedProps: Record<string, unknown> = {};
  const requiredSet = new Set<string>();
  let sawObjectBranch = false;
  for (const b of branches) {
    if (b.type === 'object' || (b.properties && typeof b.properties === 'object')) {
      sawObjectBranch = true;
      if (b.properties && typeof b.properties === 'object') Object.assign(mergedProps, b.properties);
      if (unionKey === 'allOf' && Array.isArray(b.required)) {
        for (const r of b.required) requiredSet.add(String(r));
      }
    }
  }

  const out: Record<string, unknown> = {
    type: 'object',
    properties: sawObjectBranch ? mergedProps : {},
    required: [...requiredSet],
  };
  if (!sawObjectBranch) out.additionalProperties = true;
  if (typeof s.description === 'string') out.description = s.description;
  if (s.additionalProperties !== undefined) out.additionalProperties = s.additionalProperties;
  return out;
}

                                                                                 
                                                                                  
export function sanitizeToolsForAnthropic<T extends { input_schema?: unknown }>(tools: T[]): T[] {
  return tools.map((t) => {
    const fixed = sanitizeTopLevelToolSchema(t?.input_schema);
    return fixed === t?.input_schema ? t : { ...t, input_schema: fixed };
  });
}
