                                                             
  
                                                                        
                                                                            
                                                                          
                                                                             
                                                                               
                                                                         
  
                                                                               
                                                                     
                                                                   
                                                                            
                                                                            
                                                                           
                                    
  
                                                                             
                                                                            

   
                                                   
                                                                              
                                                                            
                                                                        
                                                                              
                                                                          
   
export function isValidPayloadImageUrl(url: unknown): boolean {
  try {
    if (typeof url !== 'string') return false;
    const s = url.trim();
    if (!s) return false;
    if (s !== url) return false;
    if (/\s/.test(s)) return false;
    if (/^data:/i.test(s)) {
      const m = /^data:([^;,]+);base64,([\s\S]*)$/.exec(s);
      if (!m) return false;                                                    
      const mediaType = m[1].trim().toLowerCase();
      if (!/^image\/[a-z0-9.+-]+$/.test(mediaType)) return false;             
      const data = m[2];
      if (data.length < 8 || data.length % 4 !== 0) return false;                   
      return /^[A-Za-z0-9+/]+={0,2}$/.test(data);                             
    }
    if (/^https?:\/\//i.test(s)) {
      try {
        if (!/^https?:\/\/[^/?#]+(?:[/?#]|$)/i.test(s) || s.includes('\\')) return false;
        const parsedUrl = new URL(s);
        if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return false;
        return parsedUrl.hostname.length > 0;
      } catch {
        return false;
      }
    }
                                                                          
    return false;
  } catch {
    return false;
  }
}

   
                                                                       
                                                                           
                                                           
   
export function sanitizePayloadImageUrls(urls: readonly (string | null | undefined)[]): string[] {
  const out: string[] = [];
  try {
    if (!Array.isArray(urls)) return out;
    const seen = new Set<string>();
    for (const u of urls) {
      if (typeof u !== 'string' || !isValidPayloadImageUrl(u)) continue;
      if (seen.has(u)) continue;
      seen.add(u);
      out.push(u);
    }
  } catch {}
  return out;
}

const INVALID_PAYLOAD_IMAGE_NOTE = '[image omitted: invalid url]';

function invalidPayloadImageReplacement(item: Record<string, unknown>): Record<string, unknown> {
  const type = typeof item.type === 'string' ? item.type : '';
  if (type === 'inputImage') return { type: 'inputText', text: INVALID_PAYLOAD_IMAGE_NOTE };
  if (type === 'input_image') return { type: 'input_text', text: INVALID_PAYLOAD_IMAGE_NOTE };
  return { type: 'text', text: INVALID_PAYLOAD_IMAGE_NOTE, text_elements: [] };
}

function nestedPayloadImageUrl(value: unknown): unknown {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  return (value as Record<string, unknown>).url;
}

function sanitizePayloadImageValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sanitizePayloadImageValue(item));
  if (!value || typeof value !== 'object') return value;

  const item = value as Record<string, unknown>;
  if (Object.prototype.hasOwnProperty.call(item, 'imageUrl')) {
    if (!isValidPayloadImageUrl(item.imageUrl)) return invalidPayloadImageReplacement(item);
  }
  if (Object.prototype.hasOwnProperty.call(item, 'image_url')) {
    if (!isValidPayloadImageUrl(nestedPayloadImageUrl(item.image_url))) {
      return invalidPayloadImageReplacement(item);
    }
  }
  if (
    typeof item.type === 'string'
    && /^(?:input_?image|image)$/i.test(item.type)
    && Object.prototype.hasOwnProperty.call(item, 'url')
    && !isValidPayloadImageUrl(item.url)
  ) {
    return invalidPayloadImageReplacement(item);
  }

  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(item)) {
    out[key] = sanitizePayloadImageValue(child);
  }
  return out;
}

   
                                                                              
                                                                             
                                                                         
                                                                         
                                                                   
   
export function sanitizePayloadImageItems(items: readonly unknown[]): unknown[] {
  try {
    if (!Array.isArray(items)) return [];
    return items.map((item) => {
      try {
        return sanitizePayloadImageValue(item);
      } catch {
        return { type: 'text', text: INVALID_PAYLOAD_IMAGE_NOTE };
      }
    });
  } catch {
    return [];
  }
}

export type CodexDynamicToolTextItem = { type: 'inputText'; text: string };
export type CodexTurnImageInput = { type: 'image'; url: string; detail: 'high' };

                                                                            
                                                                             
                                                                          
                                                               
export const CODEX_DYNAMIC_TOOL_IMAGE_LIMITS = Object.freeze({
  maxImages: 6,
  maxImageChars: 4_000_000,
  maxTotalChars: 8_000_000,
  maxImageBytes: 3_000_000,
  maxTotalBytes: 6_000_000,
});

const CODEX_DYNAMIC_IMAGE_LIMIT_NOTE = '[image omitted: exceeds Codex transport limits]';
const CODEX_DYNAMIC_IMAGE_SCHEME_NOTE = '[image omitted: unsupported Codex transport url]';

function dataImageDecodedByteLength(url: string): number | null {
  try {
    const match = /^data:image\/[a-z0-9.+-]+;base64,([A-Za-z0-9+/]+={0,2})$/i.exec(url);
    if (!match) return null;
    const data = match[1];
    const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0;
    return Math.max(0, Math.floor((data.length * 3) / 4) - padding);
  } catch {
    return null;
  }
}

   
                                                                             
                                                                        
                                                                           
                                                                            
                                                                          
   
export function splitCodexDynamicToolImageItems(items: readonly unknown[]): {
  responseItems: CodexDynamicToolTextItem[];
  turnImages: CodexTurnImageInput[];
} {
  const responseItems: CodexDynamicToolTextItem[] = [];
  const turnImages: CodexTurnImageInput[] = [];
  const seen = new Set<string>();
  let totalChars = 0;
  let totalBytes = 0;
  try {
    if (Array.isArray(items)) {
      for (const raw of items) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
        const item = raw as Record<string, unknown>;
        const type = typeof item.type === 'string' ? item.type : '';
        if ((type === 'inputText' || type === 'input_text' || type === 'text') && typeof item.text === 'string') {
          responseItems.push({ type: 'inputText', text: item.text });
          continue;
        }
        if (type === 'inputImage' || type === 'input_image' || type === 'image') {
          const imageUrl = item.imageUrl ?? nestedPayloadImageUrl(item.image_url) ?? item.url;
          if (!isValidPayloadImageUrl(imageUrl)) {
            responseItems.push({ type: 'inputText', text: INVALID_PAYLOAD_IMAGE_NOTE });
            continue;
          }
          const url = String(imageUrl);
          if (seen.has(url)) continue;
          seen.add(url);
                                                                             
                                                                              
                                                                               
          const bytes = dataImageDecodedByteLength(url);
          if (bytes === null) {
            responseItems.push({ type: 'inputText', text: CODEX_DYNAMIC_IMAGE_SCHEME_NOTE });
            continue;
          }
          const overLimit = turnImages.length >= CODEX_DYNAMIC_TOOL_IMAGE_LIMITS.maxImages
            || url.length > CODEX_DYNAMIC_TOOL_IMAGE_LIMITS.maxImageChars
            || bytes > CODEX_DYNAMIC_TOOL_IMAGE_LIMITS.maxImageBytes
            || totalChars + url.length > CODEX_DYNAMIC_TOOL_IMAGE_LIMITS.maxTotalChars
            || totalBytes + bytes > CODEX_DYNAMIC_TOOL_IMAGE_LIMITS.maxTotalBytes;
          if (overLimit) {
            responseItems.push({ type: 'inputText', text: CODEX_DYNAMIC_IMAGE_LIMIT_NOTE });
            continue;
          }
          totalChars += url.length;
          totalBytes += bytes;
          turnImages.push({ type: 'image', url, detail: 'high' });
        }
      }
    }
  } catch {
    responseItems.push({ type: 'inputText', text: '[image result decode failed]' });
  }
  if (turnImages.length > 0) {
    responseItems.push({
      type: 'inputText',
      text: `[${turnImages.length} image(s) retained by Apex. Visual delivery is attempted separately when provider recovery permits; if unavailable, use the saved path or text result.]`,
    });
  }
  if (responseItems.length === 0) responseItems.push({ type: 'inputText', text: '(empty result)' });
  return { responseItems, turnImages };
}

const QUARANTINED_PAYLOAD_IMAGE_NOTE = '[image withheld during automatic provider recovery]';

function payloadValueIsImage(item: Record<string, unknown>): boolean {
  if (Object.prototype.hasOwnProperty.call(item, 'imageUrl')) return true;
  if (Object.prototype.hasOwnProperty.call(item, 'image_url')) return true;
  const type = typeof item.type === 'string' ? item.type : '';
  return /^(?:input_?image|image|image_url|localImage)$/i.test(type);
}

function quarantinePayloadImageValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => quarantinePayloadImageValue(item));
  if (!value || typeof value !== 'object') return value;
  const item = value as Record<string, unknown>;
  if (payloadValueIsImage(item)) {
    const replacement = invalidPayloadImageReplacement(item);
    if (replacement.type === 'inputText') return { type: 'inputText', text: QUARANTINED_PAYLOAD_IMAGE_NOTE };
    if (replacement.type === 'input_text') return { type: 'input_text', text: QUARANTINED_PAYLOAD_IMAGE_NOTE };
    return { type: 'text', text: QUARANTINED_PAYLOAD_IMAGE_NOTE, text_elements: [] };
  }
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(item)) out[key] = quarantinePayloadImageValue(child);
  return out;
}

   
                                                                               
                                                                         
                                                                            
   
export function quarantinePayloadImageItems(items: readonly unknown[]): unknown[] {
  try {
    if (!Array.isArray(items)) return [];
    return items.map((item) => quarantinePayloadImageValue(item));
  } catch {
    return [{ type: 'text', text: QUARANTINED_PAYLOAD_IMAGE_NOTE, text_elements: [] }];
  }
}
