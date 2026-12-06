export const TOOL_IMAGE_SENTINEL = '\0CAB_IMG\0';

export interface ToolImageResultEnvelope {
  text?: unknown;
  images?: unknown[];
  [key: string]: unknown;
}

export type DecodedToolImageResult =
  | { ok: true; envelope: ToolImageResultEnvelope }
  | { ok: false; error: string };

export function isToolImageResult(value: unknown): boolean {
  return typeof value === 'string' && value.startsWith(TOOL_IMAGE_SENTINEL);
}

function decodeFailure(value: string, body: string, error: unknown): string {
  const chars = value.length;
  const lower = body.toLowerCase();
  if (/truncated\s+\d+\s+chars|\d+\s+chars\s+truncated/.test(lower)) {
    return `image result envelope truncated at ${chars} chars before decode`;
  }
  if (lower.includes('more characters not shown: beyond the secret-scan limit')
    || lower.includes('[masked]')
    || lower.includes('[redacted]')) {
    return `image result envelope was changed by secret masking at ${chars} chars before decode`;
  }
  const detail = error instanceof Error ? error.message : String(error || 'invalid JSON object');
  return `image result envelope malformed at ${chars} chars: ${detail}`;
}

                                                                           
export function decodeToolImageResult(value: string): DecodedToolImageResult | null {
  if (!isToolImageResult(value)) return null;
  const body = value.slice(TOOL_IMAGE_SENTINEL.length);
  try {
    const parsed = JSON.parse(body) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: decodeFailure(value, body, 'expected a JSON object') };
    }
    return { ok: true, envelope: parsed as ToolImageResultEnvelope };
  } catch (error) {
    return { ok: false, error: decodeFailure(value, body, error) };
  }
}

   
                                                                               
                                                                             
                                                                             
                                                                               
   
export function transformToolResultText(
  value: string,
  transform: (text: string) => string,
): string {
  const decoded = decodeToolImageResult(value);
  if (!decoded) return transform(value);
  if (!decoded.ok) return value;
  if (!Object.prototype.hasOwnProperty.call(decoded.envelope, 'text')) return value;
  const sourceText = String(decoded.envelope.text ?? '');
  const transformedText = transform(sourceText);
  if (transformedText === sourceText) return value;
  return TOOL_IMAGE_SENTINEL + JSON.stringify({
    ...decoded.envelope,
    text: transformedText,
  });
}
