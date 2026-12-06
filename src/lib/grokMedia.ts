                                                                                   
  
                                                                                  
                                                                            
                                                                                
                                                                                 
                                                
  
                         
                                                                              
                                                                                
                                                     
                                                                              
                                                                                   
                                                                         
  
                                                                       

export type GrokMediaKind = 'image' | 'video' | 'audio' | 'file';

export interface GrokMediaItem {
  kind: GrokMediaKind;
                                                                      
  path?: string;
                                                                    
  url?: string;
  mime?: string;
  name?: string;
  sizeBytes?: number;
  sha256?: string;
}

                                                                            
export const GROK_MEDIA_TOOLS = new Set<string>([
  'generate_grok_image',
  'edit_grok_image',
  'generate_grok_video',
  'poll_grok_video',
  'edit_grok_video',
  'extend_grok_video',
  'synthesize_speech',
  'download_grok_file',
]);

                                                                             
const GROK_TOOL_RE = /^mcp__grok[-_]?mcp__(.+)$/i;

                                                                                      
export function isGrokToolName(apiName: string): boolean {
  return GROK_TOOL_RE.test(String(apiName || ''));
}

                                                                                  
export function isGrokMediaToolName(apiName: string): boolean {
  const m = GROK_TOOL_RE.exec(String(apiName || ''));
  if (!m) return false;
  return GROK_MEDIA_TOOLS.has(m[1].trim());
}

function kindFromMime(mime?: string, fallbackPathOrUrl?: string): GrokMediaKind {
  const mt = String(mime || '').toLowerCase();
  if (mt.startsWith('image/')) return 'image';
  if (mt.startsWith('video/')) return 'video';
  if (mt.startsWith('audio/')) return 'audio';
                                                  
  const s = String(fallbackPathOrUrl || '').toLowerCase().split(/[?#]/)[0];
  const ext = s.slice(s.lastIndexOf('.'));
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'].includes(ext)) return 'image';
  if (['.mp4', '.webm', '.mov', '.m4v', '.ogv'].includes(ext)) return 'video';
  if (['.mp3', '.wav', '.m4a', '.flac', '.aac', '.opus', '.oga'].includes(ext)) return 'audio';
  return 'file';
}

function baseName(pathOrUrl?: string): string | undefined {
  if (!pathOrUrl) return undefined;
  const s = String(pathOrUrl).split(/[?#]/)[0];
  const seg = s.split(/[\\/]/).filter(Boolean).pop();
  return seg || undefined;
}

                                                                               
                                                                            
                                                                            
                                                                       
function coerceGrokResult(input: unknown): any | null {
  if (input == null) return null;
                                                                                   
  if (typeof input === 'string') {
    const s = input.trim();
    if (!s || (s[0] !== '{' && s[0] !== '[')) return null;
    try {
      return coerceGrokResult(JSON.parse(s));
    } catch {
      return null;
    }
  }
  if (typeof input !== 'object') return null;
  const obj = input as Record<string, unknown>;

                         
  if (Array.isArray(obj.artifacts) || Array.isArray(obj.urls)) return obj;

                                                                                              
  if (Array.isArray((obj as any).content)) {
    const textPart = (obj as any).content.find(
      (c: any) => c && c.type === 'text' && typeof c.text === 'string',
    );
    if (textPart) {
      const inner = coerceGrokResult(textPart.text);
      if (inner) return inner;
    }
  }
  if ((obj as any).structuredContent && typeof (obj as any).structuredContent === 'object') {
    const inner = coerceGrokResult((obj as any).structuredContent);
    if (inner) return inner;
  }
                                                               
  if ((obj as any).result && typeof (obj as any).result === 'object') {
    const inner = coerceGrokResult((obj as any).result);
    if (inner) return inner;
  }
  return null;
}

   
                                                                                
                                                                                 
                                                                                  
                                                       
   
export function parseGrokMedia(input: unknown): GrokMediaItem[] {
  const root = coerceGrokResult(input);
  if (!root) return [];
  const items: GrokMediaItem[] = [];
  const seen = new Set<string>();

  const push = (it: GrokMediaItem) => {
                                                                            
                                                                                   
                                                       
    const keys = [it.path, it.url].filter(Boolean).map((k) => String(k).toLowerCase());
    if (keys.length === 0) return;
    if (keys.some((k) => seen.has(k))) return;
    keys.forEach((k) => seen.add(k));
    items.push(it);
  };

                                                                         
  const arts = Array.isArray(root.artifacts) ? root.artifacts : [];
  for (const a of arts) {
    if (!a || typeof a !== 'object') continue;
    const path = typeof a.path === 'string' ? a.path : undefined;
    const url = typeof a.source_url === 'string' ? a.source_url : undefined;
    if (!path && !url) continue;
    const mime = typeof a.mime_type === 'string' ? a.mime_type : undefined;
    push({
      kind: (typeof a.kind === 'string' && ['image', 'video', 'audio', 'file'].includes(a.kind)
        ? a.kind
        : kindFromMime(mime, path || url)) as GrokMediaKind,
      path,
      url,
      mime,
      name: baseName(path || url),
      sizeBytes: typeof a.size_bytes === 'number' ? a.size_bytes : undefined,
      sha256: typeof a.sha256 === 'string' ? a.sha256 : undefined,
    });
  }

                                                                             
  const urls = Array.isArray(root.urls) ? root.urls : [];
  for (const u of urls) {
    if (typeof u !== 'string' || !u) continue;
    if (seen.has(u.toLowerCase())) continue;
    push({ kind: kindFromMime(undefined, u), url: u, name: baseName(u) });
  }

                                                                                 
                                                                 
  if (items.length === 0 && root.data && typeof root.data === 'object') {
    const inner = Array.isArray((root.data as any).data) ? (root.data as any).data : [];
    for (const d of inner) {
      if (!d || typeof d !== 'object') continue;
      const url = typeof d.url === 'string' ? d.url : undefined;
      if (!url) continue;
      push({ kind: kindFromMime(d.mime_type, url), url, mime: d.mime_type, name: baseName(url) });
    }
  }

  return items;
}
