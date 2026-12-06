                                                                                
                                                                          
                                                                              
                                                                

export const GROK_SERVER = 'grok-mcp';

export interface GrokCallResult {
  ok: boolean;
                                                                                     
  result?: any;
  error?: string;
}

   
                                                                                  
                                                                             
                                                 
   
export async function grokCall(tool: string, args: Record<string, unknown>): Promise<GrokCallResult> {
  let r: { ok: boolean; result?: any; error?: string };
  try {
    r = await window.api.mcp.call(GROK_SERVER, tool, args);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  if (!r || !r.ok) {
    return { ok: false, error: r?.error || 'Grok did not respond.' };
  }
                                                                              
  const res = r.result;
  if (res && typeof res === 'object' && res.isError) {
    return { ok: false, error: grokErrorText(res) || 'Grok returned an error.' };
  }
  return { ok: true, result: res };
}

                                                                                  
export function grokJson(result: any): any | null {
  if (!result || typeof result !== 'object') return null;
  if (result.structuredContent && typeof result.structuredContent === 'object') {
    return result.structuredContent;
  }
  const content = Array.isArray(result.content) ? result.content : [];
  const textPart = content.find((c: any) => c && c.type === 'text' && typeof c.text === 'string');
  if (!textPart) return null;
  const s = String(textPart.text).trim();
  if (!s || (s[0] !== '{' && s[0] !== '[')) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

                                                                          
export function grokErrorText(result: any): string | undefined {
  const content = Array.isArray(result?.content) ? result.content : [];
  const textPart = content.find((c: any) => c && c.type === 'text' && typeof c.text === 'string');
  if (!textPart) return undefined;
  const raw = String(textPart.text).trim();
                                                                                 
  try {
    const j = JSON.parse(raw);
    if (j && typeof j === 'object') {
      return String(j.error || j.message || j.detail || raw);
    }
  } catch {
                                
  }
  return raw;
}
