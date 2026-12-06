import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const RECALL_ENTRY_MAX_CHARS = 8_000;
export const RECALL_SHARD_MAX_BYTES = 8 * 1024 * 1024;
export const RECALL_SHARDS_TOTAL_MAX_BYTES = 256 * 1024 * 1024;
export const RECALL_SHARD_TTL_MS = 180 * 24 * 60 * 60 * 1000;

const RECALL_SUFFIX = '.recall.jsonl';
const STATE_SUFFIX = '.recall.state.json';

export interface RecallCompactionHeader {
  kind: 'compaction';
  at: number;
  seq: number;
  removed: number;
  keptFrom?: string;
}

export interface RecallShardEntry {
  kind: 'message';
  seq: number;
  i: number;
  ts: number;
  role: string;
  content: string;
  messageId?: string;
  tools?: Array<{
    type: string;
    name?: string;
    id?: string;
    input?: string;
    result?: string;
  }>;
}

export interface RecallShardSnapshot {
  headers: RecallCompactionHeader[];
  entries: RecallShardEntry[];
  newestSeq: number;
  lastCompactionAt: number;
  lastRecallSurfacedSeq: number;
}

export interface RecallShardSummary {
  entryCount: number;
  newestSeq: number;
  lastCompactionAt: number;
  lastRecallSurfacedSeq: number;
}

interface RecallShardState extends RecallShardSummary {
  updatedAt: number;
}

export interface RecallAppendMeta {
  at?: number;
  keptFrom?: string;
  indices?: number[];
}

type RecallRecord = RecallCompactionHeader | RecallShardEntry;

function safeSessionId(sessionId: unknown): string {
  const safe = String(sessionId || '').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 128);
  if (!safe) throw new Error('recall shard sessionId is required');
  return safe;
}

export function recallDir(userDataDir: string): string {
  return path.join(userDataDir, 'sessions', 'recall');
}

export function recallShardPath(userDataDir: string, sessionId: string): string {
  return path.join(recallDir(userDataDir), safeSessionId(sessionId) + RECALL_SUFFIX);
}

function recallStatePath(userDataDir: string, sessionId: string): string {
  return path.join(recallDir(userDataDir), safeSessionId(sessionId) + STATE_SUFFIX);
}

function clipText(value: string, cap = RECALL_ENTRY_MAX_CHARS): string {
  if (value.length <= cap) return value;
  if (cap <= 1) return value.slice(0, cap);
  return value.slice(0, cap - 1) + '…';
}

function safeJson(value: unknown): string {
  try { return JSON.stringify(value); } catch { return String(value ?? ''); }
}

function redactRecallEvidence(value: string): string {
  return value
    .replace(/\b(Bearer)\s+[A-Za-z0-9._~+/-]+=*/gi, '$1 [REDACTED]')
    .replace(/("(?:authorization|auth|password|passwd|passphrase|secret|client[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|token)"\s*:\s*)"(?:\\.|[^"\\])*"/gi, '$1"[REDACTED]"')
    .replace(/([?&][^?&#=]*(?:authorization|auth|password|passwd|passphrase|secret|client[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|token)[^?&#=]*=)[^&#\s]*/gi, '$1[REDACTED]')
    .replace(/(\b(?:authorization|auth|password|passwd|passphrase|secret|client[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|id[_-]?token|token)\b\s*[:=]\s*)(?!"?\[REDACTED\])(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&]+)/gi, '$1[REDACTED]');
}

function textFromContent(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!Array.isArray(value)) return value == null ? '' : safeJson(value);
  const parts: string[] = [];
  for (const block of value) {
    if (!block || typeof block !== 'object') {
      if (block != null) parts.push(String(block));
      continue;
    }
    const b = block as Record<string, unknown>;
    if (typeof b.text === 'string') parts.push(b.text);
    else if (typeof b.thinking === 'string') parts.push(b.thinking);
    else if (typeof b.content === 'string') parts.push(b.content);
    else if (Array.isArray(b.content)) parts.push(textFromContent(b.content));
    else parts.push(safeJson(b));
  }
  return parts.join('\n');
}

function toolSummaries(
  content: unknown,
  rendererToolCalls?: unknown,
): RecallShardEntry['tools'] | undefined {
  const tools: NonNullable<RecallShardEntry['tools']> = [];
  if (Array.isArray(content)) {
    for (const block of content) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      const type = typeof b.type === 'string' ? b.type : '';
      if (type !== 'tool_use' && type !== 'tool_result') continue;
      tools.push({
        type,
        ...(typeof b.name === 'string' ? { name: b.name } : {}),
        ...(typeof b.id === 'string' ? { id: b.id } : typeof b.tool_use_id === 'string' ? { id: b.tool_use_id } : {}),
        ...(b.input != null ? { input: clipText(redactRecallEvidence(safeJson(b.input)), 600) } : {}),
        ...(b.content != null ? { result: clipText(redactRecallEvidence(textFromContent(b.content)), 1_200) } : {}),
      });
    }
  }
  if (Array.isArray(rendererToolCalls)) {
    for (const raw of rendererToolCalls) {
      if (!raw || typeof raw !== 'object') continue;
      const call = raw as Record<string, unknown>;
      const result = typeof call.result === 'string' ? call.result : '';
      tools.push({
        type: result || call.inProgress === false ? 'tool_result' : 'tool_use',
        ...(typeof call.name === 'string' ? { name: call.name } : {}),
        ...(typeof call.id === 'string' ? { id: call.id } : {}),
        ...(call.input != null ? { input: clipText(redactRecallEvidence(safeJson(call.input)), 600) } : {}),
        ...(result ? { result: clipText(redactRecallEvidence(result), 1_200) } : {}),
      });
    }
  }
  const deduped = new Map<string, NonNullable<RecallShardEntry['tools']>[number]>();
  for (const tool of tools) {
    const key = `${tool.type}:${tool.id || ''}:${tool.name || ''}`;
    deduped.set(key, { ...(deduped.get(key) || {}), ...tool });
  }
  return deduped.size ? [...deduped.values()].slice(-120) : undefined;
}

export function recallMessageText(message: unknown): string {
  if (!message || typeof message !== 'object') return clipText(redactRecallEvidence(textFromContent(message)));
  const m = message as Record<string, unknown>;
  const prose = redactRecallEvidence(textFromContent(m.content));
  const tools = toolSummaries(m.content, m.toolCalls);
  const evidence = clipText((tools || []).map((tool) => {
    const label = `[tool ${tool.type}${tool.name ? ` ${tool.name}` : ''}${tool.id ? ` id:${tool.id}` : ''}]`;
    return [
      label,
      tool.input ? `input: ${tool.input}` : '',
      tool.result ? `result: ${tool.result}` : '',
    ].filter(Boolean).join('\n');
  }).join('\n'), 2_400);
                                                                               
                                                                             
  if (!evidence) return clipText(prose);
  const proseCap = Math.max(0, RECALL_ENTRY_MAX_CHARS - evidence.length - 2);
  return [clipText(prose, proseCap), evidence].filter(Boolean).join('\n\n');
}

export function recallMessageIdentity(message: unknown): string {
  const m = message && typeof message === 'object' ? message as Record<string, unknown> : {};
  const id = typeof m.id === 'string' && m.id ? m.id : typeof m.messageId === 'string' ? m.messageId : '';
  if (id) return 'id:' + id;
  const role = typeof m.role === 'string' ? m.role : '';
  const ts = typeof m.ts === 'number' && Number.isFinite(m.ts) ? m.ts : 0;
  const content = typeof m.content === 'string' ? m.content : recallMessageText(m);
  return 'sig:' + crypto.createHash('sha1').update(role + '\n' + ts + '\n' + content.slice(0, 120)).digest('hex');
}

function parseRecord(line: string): RecallRecord | null {
  try {
    const raw = JSON.parse(line) as Record<string, unknown>;
    if (raw.kind === 'compaction') {
      const seq = Number(raw.seq);
      if (!Number.isInteger(seq) || seq <= 0) return null;
      return {
        kind: 'compaction',
        at: Number.isFinite(Number(raw.at)) ? Number(raw.at) : 0,
        seq,
        removed: Math.max(0, Math.floor(Number(raw.removed) || 0)),
        ...(typeof raw.keptFrom === 'string' && raw.keptFrom ? { keptFrom: raw.keptFrom } : {}),
      };
    }
    if (raw.kind === 'message') {
      const seq = Number(raw.seq);
      if (!Number.isInteger(seq) || seq <= 0) return null;
      return {
        kind: 'message',
        seq,
        i: Math.max(0, Math.floor(Number(raw.i) || 0)),
        ts: Number.isFinite(Number(raw.ts)) ? Number(raw.ts) : 0,
        role: typeof raw.role === 'string' ? raw.role : 'unknown',
        content: clipText(redactRecallEvidence(typeof raw.content === 'string' ? raw.content : textFromContent(raw.content))),
        ...(typeof raw.messageId === 'string' && raw.messageId ? { messageId: raw.messageId } : {}),
        ...(Array.isArray(raw.tools) ? { tools: raw.tools.flatMap((tool) => {
          if (!tool || typeof tool !== 'object') return [];
          const t = tool as Record<string, unknown>;
          if (typeof t.type !== 'string') return [];
          return [{
            type: t.type,
            ...(typeof t.name === 'string' ? { name: t.name } : {}),
            ...(typeof t.id === 'string' ? { id: t.id } : {}),
            ...(typeof t.input === 'string' ? { input: clipText(redactRecallEvidence(t.input), 600) } : {}),
            ...(typeof t.result === 'string' ? { result: clipText(redactRecallEvidence(t.result), 1_200) } : {}),
          }];
        }) } : {}),
      };
    }
  } catch {}
  return null;
}

function readRecords(userDataDir: string, sessionId: string): RecallRecord[] {
  let raw = '';
  try { raw = fs.readFileSync(recallShardPath(userDataDir, sessionId), 'utf8'); } catch { return []; }
  const records: RecallRecord[] = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const parsed = parseRecord(line);
    if (parsed) records.push(parsed);
  }
  return records;
}

function readShardState(userDataDir: string, sessionId: string): Partial<RecallShardState> | null {
  try {
    const raw = JSON.parse(fs.readFileSync(recallStatePath(userDataDir, sessionId), 'utf8')) as Record<string, unknown>;
    if (!raw || typeof raw !== 'object') return null;
    return {
      entryCount: Math.max(0, Math.floor(Number(raw.entryCount) || 0)),
      newestSeq: Math.max(0, Math.floor(Number(raw.newestSeq) || 0)),
      lastCompactionAt: Math.max(0, Number(raw.lastCompactionAt) || 0),
      lastRecallSurfacedSeq: Math.max(0, Math.floor(Number(raw.lastRecallSurfacedSeq) || 0)),
      updatedAt: Math.max(0, Number(raw.updatedAt) || 0),
    };
  } catch {
    return null;
  }
}

function readSurfacedSeq(userDataDir: string, sessionId: string): number {
  return readShardState(userDataDir, sessionId)?.lastRecallSurfacedSeq || 0;
}

function serialized(records: RecallRecord[]): string {
  return records.map((record) => JSON.stringify(record)).join('\n') + (records.length ? '\n' : '');
}

function durableAppend(file: string, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(file, 'a', 0o600);
  try {
    const buffer = Buffer.from(body);
    let offset = 0;
    while (offset < buffer.length) offset += fs.writeSync(fd, buffer, offset, buffer.length - offset, null);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function atomicWrite(file: string, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
  try {
    const fd = fs.openSync(tmp, 'wx', 0o600);
    try {
      const buffer = Buffer.from(body);
      let offset = 0;
      while (offset < buffer.length) offset += fs.writeSync(fd, buffer, offset, buffer.length - offset, null);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, file);
  } catch (error) {
    try { fs.unlinkSync(tmp); } catch {}
    throw error;
  }
}

function persistShardStateBestEffort(userDataDir: string, sessionId: string, records: RecallRecord[]): void {
  try {
    const headers = records.filter((record): record is RecallCompactionHeader => record.kind === 'compaction');
    const entryCount = records.reduce((count, record) => count + (record.kind === 'message' ? 1 : 0), 0);
    const prior = readShardState(userDataDir, sessionId);
    atomicWrite(recallStatePath(userDataDir, sessionId), JSON.stringify({
      entryCount,
      newestSeq: headers.reduce((max, header) => Math.max(max, header.seq), 0),
      lastCompactionAt: headers.reduce((max, header) => Math.max(max, header.at), 0),
      lastRecallSurfacedSeq: prior?.lastRecallSurfacedSeq || 0,
      updatedAt: Date.now(),
    }) + '\n');
  } catch {
                                                                                
                                                                               
  }
}

function trimToSessionCap(records: RecallRecord[]): RecallRecord[] {
  let kept = records.slice();
  const bytes = () => Buffer.byteLength(serialized(kept));
  let sequences = [...new Set(kept.map((record) => record.seq))].sort((a, b) => a - b);
  while (bytes() > RECALL_SHARD_MAX_BYTES && sequences.length > 1) {
    const oldest = sequences.shift();
    kept = kept.filter((record) => record.seq !== oldest);
  }
  while (bytes() > RECALL_SHARD_MAX_BYTES) {
    const firstMessage = kept.findIndex((record) => record.kind === 'message');
    if (firstMessage < 0) break;
    kept.splice(firstMessage, 1);
  }
  return kept;
}

function toRecallEntry(message: unknown, seq: number, i: number): RecallShardEntry {
  const m = message && typeof message === 'object' ? message as Record<string, unknown> : {};
  const messageId = typeof m.id === 'string' && m.id ? m.id : typeof m.messageId === 'string' ? m.messageId : '';
  const tools = toolSummaries(m.content, m.toolCalls);
  return {
    kind: 'message',
    seq,
    i,
    ts: typeof m.ts === 'number' && Number.isFinite(m.ts) ? m.ts : 0,
    role: typeof m.role === 'string' ? m.role : 'unknown',
    content: recallMessageText(m),
    ...(messageId ? { messageId } : {}),
    ...(tools ? { tools } : {}),
  };
}

export function appendRecallShard(
  userDataDir: string,
  sessionId: string,
  messages: unknown[],
  meta: RecallAppendMeta = {},
): { seq: number; appended: number } {
  const records = readRecords(userDataDir, sessionId);
  const snapshot = readRecallShard(userDataDir, sessionId);
  const existing = new Set(snapshot.entries.map((entry) => recallMessageIdentity(entry)));
  const fresh: Array<{ message: unknown; offset: number }> = [];
  for (let offset = 0; offset < (Array.isArray(messages) ? messages.length : 0); offset++) {
    const message = messages[offset];
    const identity = recallMessageIdentity(message);
    if (existing.has(identity)) continue;
    existing.add(identity);
    fresh.push({ message, offset });
  }
  if (!fresh.length) {
    persistShardStateBestEffort(userDataDir, sessionId, records);
    return { seq: snapshot.newestSeq, appended: 0 };
  }

  const seq = snapshot.newestSeq + 1;
  const header: RecallCompactionHeader = {
    kind: 'compaction',
    at: Number.isFinite(Number(meta.at)) ? Number(meta.at) : Date.now(),
    seq,
    removed: fresh.length,
    ...(typeof meta.keptFrom === 'string' && meta.keptFrom ? { keptFrom: meta.keptFrom } : {}),
  };
  const added: RecallRecord[] = [
    header,
    ...fresh.map(({ message, offset }) => toRecallEntry(message, seq, meta.indices?.[offset] ?? offset)),
  ];
  const file = recallShardPath(userDataDir, sessionId);
  const appendBody = serialized(added);
  let currentBytes = 0;
  try { currentBytes = fs.statSync(file).size; } catch {}
  let persistedRecords: RecallRecord[];
  if (currentBytes + Buffer.byteLength(appendBody) <= RECALL_SHARD_MAX_BYTES) {
    durableAppend(file, appendBody);
    persistedRecords = records.concat(added);
  } else {
    persistedRecords = trimToSessionCap(records.concat(added));
    atomicWrite(file, serialized(persistedRecords));
  }
  persistShardStateBestEffort(userDataDir, sessionId, persistedRecords);
                                                                               
                                                                            
  try { pruneRecallShards(userDataDir); } catch {}
  return { seq, appended: fresh.length };
}

export function readRecallShard(userDataDir: string, sessionId: string): RecallShardSnapshot {
  const records = readRecords(userDataDir, sessionId);
  const headers = records.filter((record): record is RecallCompactionHeader => record.kind === 'compaction');
  const entries = records.filter((record): record is RecallShardEntry => record.kind === 'message');
  return {
    headers,
    entries,
    newestSeq: headers.reduce((max, header) => Math.max(max, header.seq), 0),
    lastCompactionAt: headers.reduce((max, header) => Math.max(max, header.at), 0),
    lastRecallSurfacedSeq: readSurfacedSeq(userDataDir, sessionId),
  };
}

export function readRecallShardSummary(userDataDir: string, sessionId: string): RecallShardSummary {
  const state = readShardState(userDataDir, sessionId);
  if (state && (state.newestSeq || state.entryCount)) {
    return {
      entryCount: state.entryCount || 0,
      newestSeq: state.newestSeq || 0,
      lastCompactionAt: state.lastCompactionAt || 0,
      lastRecallSurfacedSeq: state.lastRecallSurfacedSeq || 0,
    };
  }
  const snapshot = readRecallShard(userDataDir, sessionId);
  return {
    entryCount: snapshot.entries.length,
    newestSeq: snapshot.newestSeq,
    lastCompactionAt: snapshot.lastCompactionAt,
    lastRecallSurfacedSeq: snapshot.lastRecallSurfacedSeq,
  };
}

export function markRecallShardSurfaced(userDataDir: string, sessionId: string, seq: number): void {
  if (!Number.isInteger(seq) || seq <= 0) return;
  try {
    const state = readShardState(userDataDir, sessionId);
    const current = state?.lastRecallSurfacedSeq || 0;
    if (seq <= current) return;
    atomicWrite(recallStatePath(userDataDir, sessionId), JSON.stringify({
      entryCount: state?.entryCount || 0,
      newestSeq: state?.newestSeq || seq,
      lastCompactionAt: state?.lastCompactionAt || 0,
      lastRecallSurfacedSeq: seq,
      updatedAt: Date.now(),
    }) + '\n');
  } catch {
                                                                        
                                                                           
  }
}

export function removeRecallShard(userDataDir: string, sessionId: string): void {
  try { fs.unlinkSync(recallShardPath(userDataDir, sessionId)); } catch {}
  try { fs.unlinkSync(recallStatePath(userDataDir, sessionId)); } catch {}
}

export function pruneRecallShards(userDataDir: string, keep = 200, now = Date.now()): number {
  const dir = recallDir(userDataDir);
  let names: string[];
  try { names = fs.readdirSync(dir).filter((name) => name.endsWith(RECALL_SUFFIX)); } catch { return 0; }
  const files = names.flatMap((name) => {
    const file = path.join(dir, name);
    try {
      const stat = fs.statSync(file);
      return [{ name, file, mtimeMs: stat.mtimeMs, size: stat.size }];
    } catch {
      return [];
    }
  });
  let removed = 0;
  const drop = (entry: { name: string; file: string }) => {
    const sessionId = entry.name.slice(0, -RECALL_SUFFIX.length);
    try { fs.unlinkSync(entry.file); removed++; } catch {}
    try { fs.unlinkSync(recallStatePath(userDataDir, sessionId)); } catch {}
  };

  const fresh = files.filter((entry) => {
    if (now - entry.mtimeMs <= RECALL_SHARD_TTL_MS) return true;
    drop(entry);
    return false;
  }).sort((a, b) => b.mtimeMs - a.mtimeMs);

  const boundedKeep = Math.max(0, Math.floor(Number.isFinite(keep) ? keep : 200));
  const retained = fresh.slice(0, boundedKeep);
  for (const entry of fresh.slice(boundedKeep)) drop(entry);

  let total = retained.reduce((sum, entry) => sum + entry.size, 0);
  for (const entry of retained.slice().sort((a, b) => a.mtimeMs - b.mtimeMs)) {
    if (total <= RECALL_SHARDS_TOTAL_MAX_BYTES) break;
    drop(entry);
    total -= entry.size;
  }
  return removed;
}
