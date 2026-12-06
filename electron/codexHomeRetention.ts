import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const LOG_DATABASE = 'logs_2.sqlite';
const THREAD_LEDGER = 'apex-thread-ownership-v1.json';
const THREAD_LEDGER_SCHEMA = 1;
const MAX_THREAD_ROWS = 4_096;
const MAX_THREAD_LEDGER_BYTES = 2 * 1024 * 1024;
const LOW_LEVEL_RETENTION_SECONDS = 14 * 86_400;
const IMPORTANT_RETENTION_SECONDS = 30 * 86_400;
const DEFAULT_RETAINED_ESTIMATED_BYTES = 192 * 1024 * 1024;
const MIN_RECLAIMABLE_DATABASE_BYTES = 64 * 1024 * 1024;
const MIN_RECLAIMABLE_PAGE_RATIO = 0.10;
const SUPPORTED_MIGRATIONS = new Map<number, { description: string; checksum: string }>([
  [1, {
    description: 'logs',
    checksum: 'f477e6056db490de009f392c16761f4719b17ba37d043ca92d907b5ff885846f6e8c821a357475d74b6d0d6f511eb279',
  }],
  [2, {
    description: 'logs feedback log body',
    checksum: 'ceb8935d858fdef35f38354c4f31cd6e9c26b869ac5f0a029e80d37ca02695ab9dc8958848d5193c3becc4238cb3b043',
  }],
]);
const REQUIRED_LOG_COLUMNS = [
  'id', 'ts', 'ts_nanos', 'level', 'target', 'feedback_log_body', 'module_path',
  'file', 'line', 'thread_id', 'process_uuid', 'estimated_bytes',
] as const;

type MaintenanceReason = 'app_server_live' | 'missing' | 'unsupported_schema' | 'unsafe_path' | 'maintenance_failed';

export interface CodexHomeMaintenanceReceipt {
  ok: boolean;
  reason?: MaintenanceReason;
  deletedRows: number;
  beforeBytes: number;
  afterBytes: number;
  compacted?: boolean;
}

export interface MaintainStoppedCodexHomeInput {
  codexHome: string;
  appServerStopped: boolean;
  nowSeconds?: number;
  maxRetainedEstimatedBytes?: number;
  triggerBytes?: number;
}

interface OwnedEphemeralThreadRow {
  threadId: string;
  ownerToken: string;
  createdAtMs: number;
  state: 'active' | 'terminal';
  terminalAtMs?: number;
}

interface OwnedEphemeralThreadLedger {
  schemaVersion: 1;
  rows: OwnedEphemeralThreadRow[];
}

function emptyMaintenance(reason: MaintenanceReason, beforeBytes = 0): CodexHomeMaintenanceReceipt {
  return { ok: false, reason, deletedRows: 0, beforeBytes, afterBytes: beforeBytes };
}

function isPlainFile(file: string): boolean {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch {
    return false;
  }
}

function normalizePositiveInteger(value: unknown, fallback: number, minimum = 1): number {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) && parsed >= minimum ? parsed : fallback;
}

function supportedLogSchema(db: DatabaseSync): boolean {
  try {
    const columns = db.prepare('PRAGMA table_info(logs)').all() as Array<{ name?: unknown }>;
    const names = new Set(columns.map((row) => String(row.name || '')));
    if (REQUIRED_LOG_COLUMNS.some((name) => !names.has(name))) return false;
    const migrations = db.prepare('SELECT version, description, success, checksum FROM _sqlx_migrations ORDER BY version').all() as Array<{
      version?: unknown;
      description?: unknown;
      success?: unknown;
      checksum?: unknown;
    }>;
    if (migrations.length !== SUPPORTED_MIGRATIONS.size) return false;
    return migrations.every((row) => {
      const version = Number(row.version);
      const expected = SUPPORTED_MIGRATIONS.get(version);
      if (!expected || Number(row.success) !== 1 || String(row.description || '') !== expected.description) return false;
      try {
        return Buffer.from(row.checksum as Uint8Array).toString('hex') === expected.checksum;
      } catch {
        return false;
      }
    });
  } catch {
    return false;
  }
}

export async function maintainStoppedCodexHome(input: MaintainStoppedCodexHomeInput): Promise<CodexHomeMaintenanceReceipt> {
  const codexHome = path.resolve(String(input.codexHome || ''));
  if (!path.isAbsolute(codexHome) || codexHome === path.parse(codexHome).root) return emptyMaintenance('unsafe_path');
  const databasePath = path.join(codexHome, LOG_DATABASE);
  const beforeBytes = isPlainFile(databasePath) ? fs.statSync(databasePath).size : 0;
  if (!input.appServerStopped) return emptyMaintenance('app_server_live', beforeBytes);
  if (!beforeBytes) return emptyMaintenance('missing');

  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(databasePath);
    db.exec('PRAGMA busy_timeout = 5000');
    if (!supportedLogSchema(db)) return emptyMaintenance('unsupported_schema', beforeBytes);
    const triggerBytes = normalizePositiveInteger(input.triggerBytes, 256 * 1024 * 1024, 64 * 1024);
    const nowSeconds = normalizePositiveInteger(input.nowSeconds, Math.floor(Date.now() / 1000));
    const maxRetainedEstimatedBytes = normalizePositiveInteger(
      input.maxRetainedEstimatedBytes,
      DEFAULT_RETAINED_ESTIMATED_BYTES,
      64 * 1024,
    );
    const logical = db.prepare(`
      SELECT
        coalesce(sum(CASE WHEN level IN ('TRACE','DEBUG','INFO') THEN max(estimated_bytes,0) ELSE 0 END),0) AS low_bytes,
        coalesce(sum(CASE WHEN level IN ('TRACE','DEBUG','INFO') AND ts < ? THEN 1 ELSE 0 END),0) AS expired_low,
        coalesce(sum(CASE WHEN level IN ('WARN','ERROR') AND ts < ? THEN 1 ELSE 0 END),0) AS expired_important
      FROM logs
    `).get(nowSeconds - LOW_LEVEL_RETENTION_SECONDS, nowSeconds - IMPORTANT_RETENTION_SECONDS) as {
      low_bytes?: unknown;
      expired_low?: unknown;
      expired_important?: unknown;
    };
    const needsLogicalPrune = Number(logical.low_bytes || 0) > maxRetainedEstimatedBytes
      || Number(logical.expired_low || 0) > 0
      || Number(logical.expired_important || 0) > 0;
    const pageCount = Number((db.prepare('PRAGMA page_count').get() as { page_count?: unknown })?.page_count || 0);
    const freePages = Number((db.prepare('PRAGMA freelist_count').get() as { freelist_count?: unknown })?.freelist_count || 0);
    const pageSize = Number((db.prepare('PRAGMA page_size').get() as { page_size?: unknown })?.page_size || 0);
    const reclaimableBytes = freePages * pageSize;
    const needsPhysicalReclaim = reclaimableBytes >= MIN_RECLAIMABLE_DATABASE_BYTES
      && pageCount > 0
      && freePages / pageCount >= MIN_RECLAIMABLE_PAGE_RATIO;
    if (!needsLogicalPrune && !needsPhysicalReclaim) {
      return { ok: true, deletedRows: 0, beforeBytes, afterBytes: beforeBytes, compacted: false };
    }
    const beforeRows = Number((db.prepare('SELECT count(*) AS n FROM logs').get() as { n?: unknown })?.n || 0);
    if (needsLogicalPrune) {
      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare("DELETE FROM logs WHERE level IN ('TRACE','DEBUG','INFO') AND ts < ?")
          .run(nowSeconds - LOW_LEVEL_RETENTION_SECONDS);
        db.prepare("DELETE FROM logs WHERE level IN ('WARN','ERROR') AND ts < ?")
          .run(nowSeconds - IMPORTANT_RETENTION_SECONDS);
        db.prepare(`
          DELETE FROM logs
          WHERE level IN ('TRACE','DEBUG','INFO')
            AND id NOT IN (
              SELECT id FROM (
                SELECT id,
                  sum(CASE WHEN estimated_bytes > 0 THEN estimated_bytes ELSE 0 END)
                    OVER (ORDER BY ts DESC, id DESC) AS newest_bytes
                FROM logs
                WHERE level IN ('TRACE','DEBUG','INFO')
              ) retained
              WHERE newest_bytes <= ?
            )
        `).run(maxRetainedEstimatedBytes);
        db.exec('COMMIT');
      } catch (error) {
        try { db.exec('ROLLBACK'); } catch {}
        throw error;
      }
    }
    const afterRows = Number((db.prepare('SELECT count(*) AS n FROM logs').get() as { n?: unknown })?.n || 0);
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    if (beforeRows > afterRows || needsPhysicalReclaim || beforeBytes > triggerBytes) db.exec('VACUUM');
    const integrity = db.prepare('PRAGMA integrity_check').get() as Record<string, unknown> | undefined;
    if (String(integrity?.integrity_check || '') !== 'ok') throw new Error('Codex log database integrity check failed');
    db.close();
    db = null;
    const afterBytes = fs.statSync(databasePath).size;
    return {
      ok: true,
      deletedRows: Math.max(0, beforeRows - afterRows),
      beforeBytes,
      afterBytes,
      compacted: beforeRows > afterRows,
    };
  } catch {
    return emptyMaintenance('maintenance_failed', beforeBytes);
  } finally {
    try { db?.close(); } catch {}
  }
}

function ledgerPath(codexHome: string): string {
  return path.join(path.resolve(codexHome), THREAD_LEDGER);
}

function validThreadRow(value: unknown): value is OwnedEphemeralThreadRow {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<OwnedEphemeralThreadRow>;
  return /^[A-Za-z0-9._:-]{1,256}$/.test(String(row.threadId || ''))
    && /^[A-Za-z0-9._:-]{1,256}$/.test(String(row.ownerToken || ''))
    && Number.isSafeInteger(row.createdAtMs) && Number(row.createdAtMs) >= 0
    && (row.state === 'active' || row.state === 'terminal')
    && (row.terminalAtMs === undefined || (Number.isSafeInteger(row.terminalAtMs) && Number(row.terminalAtMs) >= 0));
}

function readThreadLedger(codexHome: string): OwnedEphemeralThreadLedger {
  const file = ledgerPath(codexHome);
  if (!fs.existsSync(file)) return { schemaVersion: 1, rows: [] };
  if (!isPlainFile(file) || fs.statSync(file).size > MAX_THREAD_LEDGER_BYTES) throw new Error('Unsafe Codex thread ownership ledger');
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<OwnedEphemeralThreadLedger>;
  if (parsed.schemaVersion !== THREAD_LEDGER_SCHEMA || !Array.isArray(parsed.rows)
    || parsed.rows.length > MAX_THREAD_ROWS || parsed.rows.some((row) => !validThreadRow(row))) {
    throw new Error('Invalid Codex thread ownership ledger');
  }
  const seen = new Set<string>();
  for (const row of parsed.rows) {
    if (seen.has(row.threadId)) throw new Error('Duplicate Codex thread ownership row');
    seen.add(row.threadId);
  }
  return { schemaVersion: 1, rows: parsed.rows as OwnedEphemeralThreadRow[] };
}

function writeThreadLedger(codexHome: string, ledger: OwnedEphemeralThreadLedger): void {
  const home = path.resolve(codexHome);
  fs.mkdirSync(home, { recursive: true });
  const file = ledgerPath(home);
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  const bytes = Buffer.from(`${JSON.stringify(ledger)}\n`, 'utf8');
  if (bytes.length > MAX_THREAD_LEDGER_BYTES) throw new Error('Codex thread ownership ledger exceeded its byte cap');
  try {
    const fd = fs.openSync(temporary, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temporary, file);
  } finally {
    try { if (fs.existsSync(temporary)) fs.rmSync(temporary, { force: true }); } catch {}
  }
}

export function recordOwnedEphemeralCodexThread(input: {
  codexHome: string;
  threadId: string;
  createdAtMs: number;
  ownerToken: string;
}): void {
  const row: OwnedEphemeralThreadRow = {
    threadId: String(input.threadId || '').trim(),
    ownerToken: String(input.ownerToken || '').trim(),
    createdAtMs: normalizePositiveInteger(input.createdAtMs, Date.now(), 0),
    state: 'active',
  };
  if (!validThreadRow(row)) throw new Error('Invalid Codex ephemeral thread ownership');
  const ledger = readThreadLedger(input.codexHome);
  const existing = ledger.rows.findIndex((candidate) => candidate.threadId === row.threadId);
  if (existing >= 0) ledger.rows[existing] = row;
  else {
    if (ledger.rows.length >= MAX_THREAD_ROWS) throw new Error('Codex ephemeral thread ownership cap reached');
    ledger.rows.push(row);
  }
  writeThreadLedger(input.codexHome, ledger);
}

export function markOwnedEphemeralCodexThreadTerminal(input: {
  codexHome: string;
  threadId: string;
  terminalAtMs?: number;
}): boolean {
  const ledger = readThreadLedger(input.codexHome);
  const row = ledger.rows.find((candidate) => candidate.threadId === String(input.threadId || '').trim());
  if (!row) return false;
  row.state = 'terminal';
  row.terminalAtMs = normalizePositiveInteger(input.terminalAtMs, Date.now(), 0);
  writeThreadLedger(input.codexHome, ledger);
  return true;
}

export function listOwnedEphemeralCodexThreadCandidates(input: {
  codexHome: string;
  currentOwnerToken?: string;
}): OwnedEphemeralThreadRow[] {
  const owner = String(input.currentOwnerToken || '').trim();
  return readThreadLedger(input.codexHome).rows
    .filter((row) => row.state === 'terminal' || (!!owner && row.ownerToken !== owner))
    .sort((a, b) => a.createdAtMs - b.createdAtMs || a.threadId.localeCompare(b.threadId))
    .map((row) => ({ ...row }));
}

export function ackOwnedEphemeralCodexThreadDeleted(input: { codexHome: string; threadId: string }): boolean {
  const ledger = readThreadLedger(input.codexHome);
  const threadId = String(input.threadId || '').trim();
  const next = ledger.rows.filter((row) => row.threadId !== threadId);
  if (next.length === ledger.rows.length) return false;
  writeThreadLedger(input.codexHome, { schemaVersion: 1, rows: next });
  return true;
}
