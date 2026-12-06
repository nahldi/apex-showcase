import crypto from 'node:crypto';

                                                                       
                                                                               
                                                    
export const CONTEXT_RECEIPT_PAGE_MAX_BYTES = 6 * 1024;

export interface ContextReceiptToolContext {
  sessionId?: string;
  resolve: (sessionId: string, spillRef: string) => Promise<unknown>;
}

export const CONTEXT_RECEIPT_TOOL_DEFS = [{
  name: 'context_receipt_read',
  description: 'Read one bounded page from a full Context Fabric tool result referenced in this session. Use the exact spillRef shown in context, then continue with nextOffset until done.',
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      ref: { type: 'string', description: 'Exact context-receipt or legacy receipt reference advertised in this session.' },
      offset: { type: 'integer', minimum: 0, description: 'Character offset returned by the prior page. Defaults to zero.' },
    },
    required: ['ref'],
  },
}];

export const CONTEXT_RECEIPT_TOOL_NAMES = new Set(CONTEXT_RECEIPT_TOOL_DEFS.map((row) => row.name));

function allowedReceiptRef(value: string): boolean {
  return /^context-receipt:\/\/sha256\/[a-f0-9]{64}\/[a-f0-9]{64}$/.test(value)
    || /^receipts\/[a-f0-9]{64}\.json$/.test(value)
    || /^receipts\/terminal-v1\.pack#[a-f0-9]{64}\.json$/.test(value);
}

function receiptContent(value: unknown): { contentType: 'text/plain' | 'application/json'; content: string } {
  if (typeof value === 'string') return { contentType: 'text/plain', content: value };
  const encoded = JSON.stringify(value);
  return { contentType: 'application/json', content: encoded === undefined ? 'null' : encoded };
}

function pageEnd(content: string, offset: number, encodePage: (end: number) => string): number {
  let low = offset;
  let high = content.length;
  while (low < high) {
    const candidate = Math.ceil((low + high) / 2);
    if (Buffer.byteLength(encodePage(candidate), 'utf8') <= CONTEXT_RECEIPT_PAGE_MAX_BYTES) low = candidate;
    else high = candidate - 1;
  }
  let end = Math.max(offset, low);
  if (end < content.length && end > offset) {
    const previous = content.charCodeAt(end - 1);
    if (previous >= 0xd800 && previous <= 0xdbff) end -= 1;
  }
  return end;
}

export async function runContextReceiptTool(
  name: string,
  input: Record<string, unknown>,
  ctx: ContextReceiptToolContext,
): Promise<string> {
  if (name !== 'context_receipt_read') return JSON.stringify({ ok: false, code: 'unknown_tool' });
  const sessionId = String(ctx.sessionId || '').trim();
  if (!sessionId) return JSON.stringify({ ok: false, code: 'session_required' });
  const ref = String(input.ref || '').trim();
  if (!allowedReceiptRef(ref)) return JSON.stringify({ ok: false, code: 'invalid_receipt_ref' });
  const requestedOffset = Number(input.offset ?? 0);
  if (!Number.isSafeInteger(requestedOffset) || requestedOffset < 0) {
    return JSON.stringify({ ok: false, code: 'invalid_offset' });
  }
  try {
    const resolved = await ctx.resolve(sessionId, ref);
    const { contentType, content } = receiptContent(resolved);
    if (requestedOffset > content.length) return JSON.stringify({ ok: false, code: 'offset_out_of_range' });
    const fixed = {
      ok: true,
      ref,
      contentType,
      sha256: crypto.createHash('sha256').update(content, 'utf8').digest('hex'),
      totalBytes: Buffer.byteLength(content, 'utf8'),
      totalCharacters: content.length,
      offset: requestedOffset,
    };
    const encodePage = (end: number) => JSON.stringify({
      ...fixed,
      nextOffset: end,
      done: end >= content.length,
      chunk: content.slice(requestedOffset, end),
    });
    const end = pageEnd(content, requestedOffset, encodePage);
    if (end === requestedOffset && end < content.length) {
      return JSON.stringify({ ok: false, code: 'page_metadata_exceeds_bound' });
    }
    return encodePage(end);
  } catch {
    return JSON.stringify({ ok: false, code: 'receipt_unavailable' });
  }
}
