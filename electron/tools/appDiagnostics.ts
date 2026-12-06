import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { maskSecrets } from '../../src/lib/secretMask.js';

export const DIAGNOSTIC_PAGE_MAX_RECORDS = 200;
export const DIAGNOSTIC_PAGE_MAX_BYTES = 256 * 1024;
export const DIAGNOSTIC_PAGE_DEADLINE_MS = 2_000;
export const DIAGNOSTIC_CURSOR_TTL_MS = 5 * 60_000;
const DIAGNOSTIC_SCAN_MAX_BYTES = 1024 * 1024;
const DIAGNOSTIC_QUERY_SCAN_MAX_BYTES = 4 * 1024 * 1024;

export interface DiagnosticCorrelation {
  sessionId?: string; requestId?: string; toolCallId?: string; workerId?: string; transactionId?: string;
}
export interface AppDiagnosticsCtx {
  userDataDir: string; bootId: string; cursorSecret: Buffer | string; now?: () => number; redactToolPreview?: (value: string) => string;
}
type SourceSpec = { sourceId: string; fileName: string; format: 'jsonl' | 'text'; description: string };

export const DIAGNOSTIC_SOURCE_REGISTRY: readonly SourceSpec[] = Object.freeze([
  { sourceId: 'error_log', fileName: 'error-log.jsonl', format: 'jsonl', description: 'Structured Apex errors' },
  { sourceId: 'lifecycle', fileName: 'lifecycle.log', format: 'text', description: 'Process lifecycle and heartbeat records' },
  { sourceId: 'action_ledger', fileName: 'action-ledger.jsonl', format: 'jsonl', description: 'Tool authorization decisions' },
  { sourceId: 'subagent_wake', fileName: 'subagent-wake.jsonl', format: 'jsonl', description: 'Subagent wake and recovery receipts' },
  { sourceId: 'release_transactions', fileName: 'release-transactions.jsonl', format: 'jsonl', description: 'Update and release transaction receipts' },
  { sourceId: 'crash', fileName: 'crash.log', format: 'text', description: 'Crash flight-recorder records' },
  { sourceId: 'crash_relaunch', fileName: 'crash-relaunch.log', format: 'text', description: 'Crash relaunch throttle records' },
]);
const EXPLICIT_OMISSIONS = Object.freeze([
  'credential and token files are stat-only in app_doctor and never readable here',
  'full private transcripts and browser storage are not registered diagnostic sources',
  'renderer console is omitted until bounded persistence exists',
]);
const SECRET_PATTERNS = [
  /\b(?:sk|sk-ant|xai)-[A-Za-z0-9_-]{12,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+\/-]{12,}\b/gi,
  /\b(?:api[_-]?key|access[_-]?token|refresh[_-]?token|password)\s*[:=]\s*[^\s,;"}]+/gi,
  /-----BEGIN [A-Z ]+PRIVATE KEY-----[\s\S]*?-----END [A-Z ]+PRIVATE KEY-----/g,
] as const;

type SourceSnapshot = { sourceGeneration: string; anchorBytes: number; snapshotEnd: number };
type CursorPayload = SourceSnapshot & { v: 1; bootId: string; sourceId: string; offset: number; issuedAt: number };

function sourceFor(sourceId: unknown): SourceSpec | undefined { return DIAGNOSTIC_SOURCE_REGISTRY.find((row) => row.sourceId === String(sourceId || '')); }
function sourcePath(ctx: AppDiagnosticsCtx, source: SourceSpec): string { return path.join(ctx.userDataDir, source.fileName); }
function sourceSnapshot(file: string, anchorBytes?: number, snapshotEnd?: number): SourceSnapshot | null {
  try {
    const stat = fs.statSync(file);
    const boundedAnchor = Math.max(0, Math.min(stat.size, anchorBytes ?? 4_096));
    const prefix = Buffer.alloc(boundedAnchor);
    const fd = fs.openSync(file, 'r');
    try { if (boundedAnchor) fs.readSync(fd, prefix, 0, boundedAnchor, 0); } finally { fs.closeSync(fd); }
    const sourceGeneration = crypto.createHash('sha256')
      .update(`${stat.dev}:${stat.ino}:${stat.birthtimeMs}:${boundedAnchor}:`)
      .update(prefix)
      .digest('hex');
    return { sourceGeneration, anchorBytes: boundedAnchor, snapshotEnd: snapshotEnd ?? stat.size };
  } catch { return null; }
}
function generation(file: string): string {
  return sourceSnapshot(file)?.sourceGeneration ?? 'missing';
}
function scrub(value: string, ctx: AppDiagnosticsCtx): string {
  let out = maskSecrets(String(value || ''), { scanCap: DIAGNOSTIC_PAGE_MAX_BYTES * 2 }).masked;
  try { out = ctx.redactToolPreview?.(out) ?? out; } catch {}
  for (const pattern of SECRET_PATTERNS) { pattern.lastIndex = 0; out = out.replace(pattern, '[redacted]'); }
  return out;
}
function secret(ctx: AppDiagnosticsCtx): Buffer { return Buffer.isBuffer(ctx.cursorSecret) ? ctx.cursorSecret : Buffer.from(String(ctx.cursorSecret), 'utf8'); }
function sign(payload: string, ctx: AppDiagnosticsCtx): string { return crypto.createHmac('sha256', secret(ctx)).update(payload).digest('base64url'); }
function mintCursor(payload: CursorPayload, ctx: AppDiagnosticsCtx): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${body}.${sign(body, ctx)}`;
}
function parseCursor(token: unknown, ctx: AppDiagnosticsCtx): { ok: true; value: CursorPayload } | { ok: false; code: string } {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return { ok: false, code: 'invalid_cursor' };
  const expected = Buffer.from(sign(parts[0], ctx)); const actual = Buffer.from(parts[1]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return { ok: false, code: 'invalid_cursor' };
  try {
    const value = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as CursorPayload;
    if (value.v !== 1 || !sourceFor(value.sourceId) || !Number.isSafeInteger(value.offset) || value.offset < 0
      || !Number.isSafeInteger(value.anchorBytes) || value.anchorBytes < 0
      || !Number.isSafeInteger(value.snapshotEnd) || value.snapshotEnd < value.offset) return { ok: false, code: 'invalid_cursor' };
    if (value.bootId !== ctx.bootId) return { ok: false, code: 'stale_cursor' };
    if ((ctx.now?.() ?? Date.now()) - value.issuedAt > DIAGNOSTIC_CURSOR_TTL_MS) return { ok: false, code: 'expired_cursor' };
    return { ok: true, value };
  } catch { return { ok: false, code: 'invalid_cursor' }; }
}
function parseRecord(line: string, source: SourceSpec, index: number): Record<string, unknown> {
  if (source.format === 'jsonl') {
    try { const parsed = JSON.parse(line); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed; }
    catch {}
  }
  return { index, message: line };
}
function correlationMatches(record: Record<string, unknown>, correlation: DiagnosticCorrelation): boolean {
  return (Object.keys(correlation) as Array<keyof DiagnosticCorrelation>).every((key) => !correlation[key] || String(record[key] ?? '') === String(correlation[key]));
}
function safeSerialized(value: Record<string, unknown>, ctx: AppDiagnosticsCtx): string {
  let serialized = scrub(JSON.stringify(value), ctx);
  if (Buffer.byteLength(serialized, 'utf8') <= DIAGNOSTIC_PAGE_MAX_BYTES) return serialized;
  const fallback = { ok: false, code: 'page_byte_cap', bootId: ctx.bootId, sourceId: value.sourceId ?? null, sourceGeneration: value.sourceGeneration ?? null, cursor: value.cursor ?? null, records: [], omitted: EXPLICIT_OMISSIONS, truncated: true };
  serialized = scrub(JSON.stringify(fallback), ctx);
  return serialized;
}
function readPage(source: SourceSpec, offset: number, limit: number, ctx: AppDiagnosticsCtx, correlation?: DiagnosticCorrelation, frozen?: SourceSnapshot) {
  const started = Date.now(); const file = sourcePath(ctx, source); const snapshot = frozen ?? sourceSnapshot(file);
  if (!snapshot) return { ok: true, bootId: ctx.bootId, sourceId: source.sourceId, sourceGeneration: 'missing', cursor: null, records: [], omitted: EXPLICIT_OMISSIONS, truncated: false };
  const { sourceGeneration, anchorBytes, snapshotEnd } = snapshot;
  const remaining = Math.max(0, snapshotEnd - offset);
  const readBytes = Math.min(remaining, correlation ? DIAGNOSTIC_QUERY_SCAN_MAX_BYTES : DIAGNOSTIC_SCAN_MAX_BYTES);
  const buffer = Buffer.alloc(readBytes); const fd = fs.openSync(file, 'r');
  try { if (readBytes) fs.readSync(fd, buffer, 0, readBytes, offset); } finally { fs.closeSync(fd); }
  const text = buffer.toString('utf8'); const lines = text.split('\n'); const records: Record<string, unknown>[] = [];
  let consumed = 0; let scanned = 0; let truncated = false;
  for (const line of lines) {
    if (!line && consumed + 1 >= readBytes) { consumed = readBytes; break; }
    const lineBytes = Buffer.byteLength(line, 'utf8') + 1; scanned += 1;
    if (Date.now() - started >= DIAGNOSTIC_PAGE_DEADLINE_MS) { truncated = true; break; }
    const record = parseRecord(line, source, scanned - 1);
    if (!correlation || correlationMatches(record, correlation)) {
      const recordBytes = Buffer.byteLength(JSON.stringify(record), 'utf8');
      if (recordBytes > DIAGNOSTIC_PAGE_MAX_BYTES - 8_192) {
        records.push({ omitted: true, reason: 'record_byte_cap', offset: offset + consumed, bytes: recordBytes });
        consumed += lineBytes;
        truncated = true;
        continue;
      }
      const candidate = [...records, record];
      const preview = JSON.stringify({ records: candidate, omitted: EXPLICIT_OMISSIONS });
      if (Buffer.byteLength(preview, 'utf8') > DIAGNOSTIC_PAGE_MAX_BYTES - 4_096 || records.length >= limit) { truncated = true; break; }
      records.push(record);
    }
    consumed += lineBytes;
    if (correlation && records.length >= limit) { truncated = true; break; }
  }
  const nextOffset = Math.min(snapshotEnd, offset + consumed);
  const hasMore = nextOffset < snapshotEnd;
  const now = ctx.now?.() ?? Date.now();
  return { ok: true, bootId: ctx.bootId, sourceId: source.sourceId, sourceGeneration, cursor: hasMore ? mintCursor({ v: 1, bootId: ctx.bootId, sourceId: source.sourceId, sourceGeneration, anchorBytes, snapshotEnd, offset: nextOffset, issuedAt: now }, ctx) : null, records, omitted: EXPLICIT_OMISSIONS, truncated: truncated || hasMore };
}

export const APP_DIAGNOSTICS_TOOL_DEFS = [{
  name: 'app_diagnostics',
  description: 'Read complete paged, redacted Apex diagnostics from a fixed source registry. Exact Apex development workspace only.',
  input_schema: { type: 'object', additionalProperties: false, properties: { action: { type: 'string', enum: ['list_sources', 'query', 'read_page'] }, source_id: { type: 'string' }, cursor: { type: 'string' }, limit: { type: 'integer', minimum: 1, maximum: DIAGNOSTIC_PAGE_MAX_RECORDS }, correlation: { type: 'object', additionalProperties: false, properties: { sessionId: { type: 'string' }, requestId: { type: 'string' }, toolCallId: { type: 'string' }, workerId: { type: 'string' }, transactionId: { type: 'string' } } } }, required: ['action'] },
}];
export const APP_DIAGNOSTICS_TOOL_NAMES = new Set(APP_DIAGNOSTICS_TOOL_DEFS.map((row) => row.name));

export async function runAppDiagnosticsTool(name: string, input: Record<string, unknown>, ctx: AppDiagnosticsCtx): Promise<string> {
  try {
    if (name !== 'app_diagnostics') return safeSerialized({ ok: false, code: 'unknown_tool' }, ctx);
    const action = String(input.action || '');
    if (action === 'list_sources') return safeSerialized({ ok: true, bootId: ctx.bootId, sources: DIAGNOSTIC_SOURCE_REGISTRY.map((row) => ({ sourceId: row.sourceId, description: row.description, sourceGeneration: generation(sourcePath(ctx, row)) })), omitted: EXPLICIT_OMISSIONS, truncated: false }, ctx);
    let source: SourceSpec | undefined; let offset = 0; let frozen: SourceSnapshot | undefined;
    if (input.cursor) {
      const parsed = parseCursor(input.cursor, ctx); if (!parsed.ok) return safeSerialized({ ok: false, code: parsed.code, bootId: ctx.bootId, omitted: EXPLICIT_OMISSIONS, truncated: false }, ctx);
      source = sourceFor(parsed.value.sourceId); offset = parsed.value.offset;
      if (source) {
        const file = sourcePath(ctx, source);
        const current = sourceSnapshot(file, parsed.value.anchorBytes, parsed.value.snapshotEnd);
        let tooShort = true;
        try { tooShort = fs.statSync(file).size < parsed.value.snapshotEnd; } catch {}
        if (!current || current.sourceGeneration !== parsed.value.sourceGeneration || tooShort) {
          return safeSerialized({ ok: false, code: 'stale_generation', bootId: ctx.bootId, sourceId: source.sourceId, sourceGeneration: current?.sourceGeneration ?? 'missing', omitted: EXPLICIT_OMISSIONS, truncated: false }, ctx);
        }
        frozen = { sourceGeneration: parsed.value.sourceGeneration, anchorBytes: parsed.value.anchorBytes, snapshotEnd: parsed.value.snapshotEnd };
      }
    } else source = sourceFor(input.source_id);
    if (!source) return safeSerialized({ ok: false, code: 'unknown_source', bootId: ctx.bootId, omitted: EXPLICIT_OMISSIONS, truncated: false }, ctx);
    const limit = Math.max(1, Math.min(DIAGNOSTIC_PAGE_MAX_RECORDS, Math.floor(Number(input.limit) || DIAGNOSTIC_PAGE_MAX_RECORDS)));
    const correlation = action === 'query' && input.correlation && typeof input.correlation === 'object' ? input.correlation as DiagnosticCorrelation : undefined;
    return safeSerialized(readPage(source, offset, limit, ctx, correlation, frozen), ctx);
  } catch (error) {
    return safeSerialized({ ok: false, code: 'diagnostic_failure', message: error instanceof Error ? error.message : String(error), bootId: ctx.bootId, omitted: EXPLICIT_OMISSIONS, truncated: false }, ctx);
  }
}
