                                                                           
  
                                                                                 
                                                                                  
                                                                                  
                                                                                    
                                                                                  
                                                                                
  
                                                                                  
                                                                                   
                                                                                
  
                                                       
                                                                                  
                                                                                   
                                                  
                                                                               
  
                                                                                  
                                                                                   
                                                                               

export interface WebReadRequest {
  urls: string[];
  maxCharsPerDoc?: number;
  includeLinks?: boolean;
  concurrency?: number;
}

export interface WebReadDoc {
  url: string;
  finalUrl?: string;
  ok: boolean;
  status?: number;
  contentType?: string;
  title?: string;
  text?: string;
  links?: { href: string; text: string }[];
  bytes?: number;
  truncated?: boolean;
                                                                                                  
  reason?: 'blocked_address' | 'blocked_scheme' | 'too_large' | 'unsupported_type' | 'http_error' | 'network_error' | 'empty_extraction';
  detail?: string;
}

export const WEB_READ_MAX_URLS = 10;
export const WEB_READ_MAX_BYTES = 5 * 1024 * 1024;
export const WEB_READ_DEFAULT_CHARS = 40_000;
export const WEB_READ_MAX_CHARS = 200_000;
export const WEB_READ_DEFAULT_CONCURRENCY = 4;
export const WEB_READ_MAX_CONCURRENCY = 8;

const TEXTUAL_TYPES = [
  'text/html', 'application/xhtml+xml', 'text/plain', 'text/markdown',
  'application/json', 'application/ld+json', 'text/xml', 'application/xml',
];

                                                                                  
const STRIP_TAGS = [
  'script', 'style', 'noscript', 'template', 'svg', 'canvas', 'iframe', 'object', 'embed',
  'nav', 'aside', 'footer', 'header', 'form', 'button', 'select', 'label',
];

function stripTag(html: string, tag: string): string {
                                                                    
  const paired = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?<\\/${tag}\\s*>`, 'gi');
  const dangling = new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*$`, 'i');
  return html.replace(paired, ' ').replace(dangling, ' ');
}

export function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number(code);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    });
}

export function extractTitle(html: string): string {
  const og = /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i.exec(html);
  if (og?.[1]) return decodeEntities(og[1]).trim();
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (title?.[1]) return decodeEntities(title[1]).replace(/\s+/g, ' ').trim();
  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  if (h1?.[1]) return decodeEntities(h1[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
  return '';
}

export function extractLinks(html: string, baseUrl: string): { href: string; text: string }[] {
  const out: { href: string; text: string }[] = [];
  const seen = new Set<string>();
  const re = /<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(html)) !== null && out.length < 200) {
    let href = match[1].trim();
    if (/^(javascript|mailto|tel|data):/i.test(href)) continue;
    try { href = new URL(href, baseUrl).toString(); } catch { continue; }
    if (seen.has(href)) continue;
    seen.add(href);
    const text = decodeEntities(match[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    out.push({ href, text: text.slice(0, 200) });
  }
  return out;
}

   
                                            
  
                                                                                  
                                                                                   
                                                                                    
                                                                       
   
export function htmlToReadableText(html: string): string {
                                                                                    
                                                                                 
                                                                               
  let work = html.replace(/<head\b[^>]*>[\s\S]*?<\/head\s*>/i, ' ');
  for (const tag of STRIP_TAGS) work = stripTag(work, tag);
  work = work.replace(/<!--[\s\S]*?-->/g, ' ');

                                               
  work = work.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_m, level: string, inner: string) => {
    const text = decodeEntities(inner.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    return text ? `\n\n${'#'.repeat(Number(level))} ${text}\n\n` : '\n\n';
  });
  work = work.replace(/<li\b[^>]*>/gi, '\n- ');
  work = work.replace(/<br\s*\/?>/gi, '\n');
  work = work.replace(/<\/(p|div|section|article|tr|ul|ol|blockquote|pre|table|h[1-6])\s*>/gi, '\n\n');
  work = work.replace(/<td\b[^>]*>/gi, ' | ');

  work = work.replace(/<[^>]+>/g, ' ');
  work = decodeEntities(work);
  work = work.replace(/[ \t ]+/g, ' ');
  work = work.replace(/ *\n */g, '\n');
  work = work.replace(/\n{3,}/g, '\n\n');
  return work.trim();
}

export function isTextualContentType(contentType: string): boolean {
  const base = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (!base) return true;                                                                     
  return TEXTUAL_TYPES.includes(base) || base.startsWith('text/');
}

export function normalizeRequest(input: Partial<WebReadRequest> & { url?: string }): WebReadRequest {
  const raw = Array.isArray(input.urls) ? input.urls : (input.url ? [input.url] : []);
  const urls = raw.map((u) => String(u || '').trim()).filter(Boolean).slice(0, WEB_READ_MAX_URLS);
  const maxCharsPerDoc = Math.min(
    WEB_READ_MAX_CHARS,
    Math.max(1_000, Number(input.maxCharsPerDoc) || WEB_READ_DEFAULT_CHARS),
  );
  const concurrency = Math.min(
    WEB_READ_MAX_CONCURRENCY,
    Math.max(1, Number(input.concurrency) || WEB_READ_DEFAULT_CONCURRENCY),
  );
  return { urls, maxCharsPerDoc, includeLinks: input.includeLinks === true, concurrency };
}

export interface WebReadDeps {
                                                                                              
  fetchUrl: (url: string) => Promise<{
    status: number;
    finalUrl: string;
    contentType: string;
    body: string;
    bytes: number;
  }>;
                                                                                                  
  assertPublicAddress: (url: string) => Promise<void>;
}

export async function webRead(request: WebReadRequest, deps: WebReadDeps): Promise<WebReadDoc[]> {
  const { urls, maxCharsPerDoc, includeLinks, concurrency } = request;
  const results: WebReadDoc[] = new Array(urls.length);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= urls.length) return;
      results[index] = await readOne(urls[index], maxCharsPerDoc!, includeLinks === true, deps);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency!, urls.length || 1) }, worker));
  return results;
}

async function readOne(
  url: string,
  maxChars: number,
  includeLinks: boolean,
  deps: WebReadDeps,
): Promise<WebReadDoc> {
  let parsed: URL;
  try { parsed = new URL(url); } catch {
    return { url, ok: false, reason: 'blocked_scheme', detail: 'not a valid absolute URL' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { url, ok: false, reason: 'blocked_scheme', detail: `refused scheme ${parsed.protocol}` };
  }
  try {
    await deps.assertPublicAddress(url);
  } catch (error) {
                                                                                   
                                             
    return { url, ok: false, reason: 'blocked_address', detail: error instanceof Error ? error.message : String(error) };
  }

  let response;
  try {
    response = await deps.fetchUrl(url);
  } catch (error) {
    return { url, ok: false, reason: 'network_error', detail: error instanceof Error ? error.message : String(error) };
  }

  if (response.bytes > WEB_READ_MAX_BYTES) {
    return { url, ok: false, status: response.status, reason: 'too_large', detail: `${response.bytes} bytes exceeds the ${WEB_READ_MAX_BYTES} cap` };
  }
  if (!isTextualContentType(response.contentType)) {
    return {
      url, ok: false, status: response.status, contentType: response.contentType,
      reason: 'unsupported_type',
      detail: `${response.contentType} is not readable as text; use download_website or http_request for binary content`,
    };
  }
  if (response.status >= 400) {
    return { url, ok: false, status: response.status, finalUrl: response.finalUrl, reason: 'http_error', detail: `HTTP ${response.status}` };
  }

  const base = String(response.contentType || '').split(';')[0].trim().toLowerCase();
  const isHtml = base === 'text/html' || base === 'application/xhtml+xml' || /^\s*<(?:!doctype|html)/i.test(response.body);

  let title = '';
  let text = response.body;
  let links: { href: string; text: string }[] | undefined;
  if (isHtml) {
    title = extractTitle(response.body);
    text = htmlToReadableText(response.body);
    if (includeLinks) links = extractLinks(response.body, response.finalUrl || url);
  }

  if (!text.trim()) {
    return {
      url, ok: false, status: response.status, finalUrl: response.finalUrl, title,
      reason: 'empty_extraction',
      detail: 'no readable text; the page is probably rendered client-side, so use the browser_* tools for it',
    };
  }

  const truncated = text.length > maxChars;
  return {
    url,
    finalUrl: response.finalUrl,
    ok: true,
    status: response.status,
    contentType: response.contentType,
    title,
    text: truncated ? `${text.slice(0, maxChars)}\n\n[truncated at ${maxChars} characters]` : text,
    ...(links ? { links } : {}),
    bytes: response.bytes,
    truncated,
  };
}
