import fs from 'node:fs';
import path from 'node:path';
import type { ContextFabricAckReceipt } from './contextFabricRuntime.js';

type DeliveryIdentity = { deliveryId?: string; sessionId?: string; requestId?: string; provider?: string };
export type QuarantineRow = {
  deliveryId: string;
  sessionId: string;
  requestId: string;
  provider: string;
  receipt: ContextFabricAckReceipt;
  quarantinedAt: number;
};
export type ArchivedQuarantineRow = QuarantineRow & { archivedAt: number; reason: string };

type SettlementState = {
  version: 2;
  revision: number;
  bootId: string;
  rows: QuarantineRow[];
  archived: ArchivedQuarantineRow[];
};

const MAX_STATE_BYTES = 4 * 1024 * 1024;
const MAX_REASON_CHARS = 500;

function escapedRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function syncDirectory(directoryPath: string): void {
  let descriptor: number | undefined;
  try {
    descriptor = fs.openSync(directoryPath, 'r');
    fs.fsyncSync(descriptor);
  } catch {
                                                                               
                                                                                 
  } finally {
    if (descriptor !== undefined) try { fs.closeSync(descriptor); } catch {}
  }
}

function receiptFor(row: QuarantineRow): ContextFabricAckReceipt {
  return {
    ...row.receipt,
    status: 'accepted_unsettled',
    retrySafe: false,
    deliveryId: row.deliveryId,
  };
}

function validRow(value: unknown): QuarantineRow | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as QuarantineRow;
  if (!row.deliveryId || typeof row.deliveryId !== 'string'
    || typeof row.sessionId !== 'string'
    || typeof row.requestId !== 'string'
    || typeof row.provider !== 'string'
    || !Number.isFinite(row.quarantinedAt)
    || !row.receipt || row.receipt.status !== 'accepted_unsettled') return null;
  return { ...row, receipt: receiptFor(row) };
}

function validArchivedRow(value: unknown): ArchivedQuarantineRow | null {
  const active = validRow(value);
  if (!active || !value || typeof value !== 'object') return null;
  const archived = value as ArchivedQuarantineRow;
  if (!Number.isFinite(archived.archivedAt) || typeof archived.reason !== 'string' || !archived.reason.trim()) return null;
  return { ...active, archivedAt: archived.archivedAt, reason: archived.reason.slice(0, MAX_REASON_CHARS) };
}

function readState(file: string): SettlementState | null {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > MAX_STATE_BYTES) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      version?: unknown;
      revision?: unknown;
      bootId?: unknown;
      rows?: unknown;
      archived?: unknown;
    };
    if (parsed.version !== 1 && parsed.version !== 2) return null;
    const rows = Array.isArray(parsed.rows) ? parsed.rows.map(validRow) : [];
    const archived = Array.isArray(parsed.archived) ? parsed.archived.map(validArchivedRow) : [];
    if (rows.some((row) => row === null) || archived.some((row) => row === null)) return null;
    return {
      version: 2,
      revision: Number.isSafeInteger(parsed.revision) && Number(parsed.revision) >= 0
        ? Number(parsed.revision)
        : 0,
      bootId: typeof parsed.bootId === 'string' ? parsed.bootId : '',
      rows: rows as QuarantineRow[],
      archived: archived as ArchivedQuarantineRow[],
    };
  } catch {
    return null;
  }
}

export class AcceptedUnsettledDeliveryGate {
  private readonly stateFile: string;
  private readonly bootId: string;
  private readonly rows = new Map<string, QuarantineRow>();
  private readonly archived = new Map<string, ArchivedQuarantineRow>();
  private readonly singleflight = new Map<string, Promise<ContextFabricAckReceipt>>();
  private revision = 0;

  constructor(options: { stateFile: string; bootId: string }) {
    this.stateFile = path.resolve(options.stateFile);
    this.bootId = options.bootId;
    this.load();
  }

  private applyState(state: SettlementState): void {
    this.revision = state.revision;
    this.rows.clear();
    this.archived.clear();
    for (const row of state.rows) this.rows.set(row.deliveryId, row);
    for (const row of state.archived) {
      this.rows.delete(row.deliveryId);
      this.archived.set(row.deliveryId, row);
    }
  }

  private tempFiles(): string[] {
    const directory = path.dirname(this.stateFile);
    const basename = path.basename(this.stateFile);
    const grammar = new RegExp(`^${escapedRegExp(basename)}\\.\\d+\\.\\d+\\.tmp$`);
    try {
      return fs.readdirSync(directory)
        .filter((name) => grammar.test(name))
        .map((name) => path.join(directory, name))
        .sort((a, b) => {
          try { return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs; } catch { return 0; }
        });
    } catch {
      return [];
    }
  }

  private load(): void {
    const finalExisted = fs.existsSync(this.stateFile);
    const durable = readState(this.stateFile);
    const temps = this.tempFiles();
    const candidates: Array<{ file: string; state: SettlementState; modifiedAt: number; final: boolean }> = [];
    if (durable) {
      candidates.push({
        file: this.stateFile,
        state: durable,
        modifiedAt: fs.statSync(this.stateFile).mtimeMs,
        final: true,
      });
    }
    for (const temp of temps) {
      const state = readState(temp);
      if (!state) continue;
      candidates.push({ file: temp, state, modifiedAt: fs.statSync(temp).mtimeMs, final: false });
    }
    if (candidates.length > 0) {
      candidates.sort((left, right) => (
        right.state.revision - left.state.revision
        || right.modifiedAt - left.modifiedAt
        || Number(right.final) - Number(left.final)
      ));
      const recovered = candidates[0];
      if (!recovered.final) {
                                                                              
                             
        fs.renameSync(recovered.file, this.stateFile);
        syncDirectory(path.dirname(this.stateFile));
      }
      this.applyState(recovered.state);
      for (const stale of candidates) {
        if (stale.final || stale.file === recovered.file) continue;
        try { fs.rmSync(stale.file, { force: true }); } catch {}
      }
                                                                    
      return;
    }
    if (finalExisted || temps.length > 0) {
      throw new Error('accepted-unsettled state is corrupt; provider delivery remains fail-closed');
    }
  }

  private persist(): void {
    fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
    const temp = `${this.stateFile}.${process.pid}.${Date.now()}.tmp`;
    const nextRevision = this.revision + 1;
    const state: SettlementState = {
      version: 2,
      revision: nextRevision,
      bootId: this.bootId,
      rows: [...this.rows.values()],
      archived: [...this.archived.values()],
    };
    const bytes = JSON.stringify(state);
    if (Buffer.byteLength(bytes, 'utf8') > MAX_STATE_BYTES) {
      throw new Error('accepted-unsettled state exceeds its durable bound');
    }
    let descriptor: number | undefined;
    try {
      descriptor = fs.openSync(temp, 'wx', 0o600);
      fs.writeFileSync(descriptor, bytes, 'utf8');
      fs.fsyncSync(descriptor);
      // Accepted-unsettled crash cut: file fsync complete.
      fs.closeSync(descriptor);
      descriptor = undefined;
      fs.renameSync(temp, this.stateFile);
      // Accepted-unsettled crash cut: rename complete.
      syncDirectory(path.dirname(this.stateFile));
      // Accepted-unsettled crash cut: directory fsync complete.
      this.revision = nextRevision;
    } finally {
      if (descriptor !== undefined) try { fs.closeSync(descriptor); } catch {}
                                                                                
                                                                  
    }
  }

  isQuarantined(deliveryId: string): boolean {
    const id = String(deliveryId || '');
    return this.rows.has(id) || this.archived.has(id);
  }

  inspect(): { active: QuarantineRow[]; archived: ArchivedQuarantineRow[] } {
    return {
      active: [...this.rows.values()].map((row) => ({ ...row, receipt: { ...row.receipt } })),
      archived: [...this.archived.values()].map((row) => ({ ...row, receipt: { ...row.receipt } })),
    };
  }

  archive(deliveryId: string, options: { reason: string; at?: number }): { ok: boolean; archived: boolean } {
    const id = String(deliveryId || '');
    if (this.archived.has(id)) return { ok: true, archived: true };
    const row = this.rows.get(id);
    if (!row) return { ok: false, archived: false };
    const reason = String(options?.reason || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_REASON_CHARS);
    if (!reason) return { ok: false, archived: false };
    const archivedAt = Number.isFinite(options?.at) ? Number(options.at) : Date.now();
    const archivedRow: ArchivedQuarantineRow = { ...row, archivedAt, reason };
    this.rows.delete(id);
    this.archived.set(id, archivedRow);
    try {
      this.persist();
      return { ok: true, archived: true };
    } catch (error) {
      this.archived.delete(id);
      this.rows.set(id, row);
      throw error;
    }
  }

  async settleAccepted(
    delivery: DeliveryIdentity,
    callback: () => Promise<ContextFabricAckReceipt> | ContextFabricAckReceipt,
  ): Promise<ContextFabricAckReceipt> {
    const deliveryId = String(delivery.deliveryId || '');
    const prior = this.rows.get(deliveryId) ?? this.archived.get(deliveryId);
    if (prior) return receiptFor(prior);
    const existing = this.singleflight.get(deliveryId);
    if (existing) return existing;
    const flight = (async () => {
      const receipt = await callback();
      if (receipt.status === 'accepted_unsettled') {
        if (!deliveryId) throw new Error('accepted-unsettled delivery is missing its durable identity');
        const row: QuarantineRow = {
          deliveryId,
          sessionId: String(delivery.sessionId || ''),
          requestId: String(delivery.requestId || ''),
          provider: String(delivery.provider || ''),
          receipt: { ...receipt, status: 'accepted_unsettled', retrySafe: false, deliveryId },
          quarantinedAt: Date.now(),
        };
        this.rows.set(deliveryId, row);
        this.persist();
      }
      return receipt;
    })();
    this.singleflight.set(deliveryId, flight);
    try { return await flight; }
    finally { if (this.singleflight.get(deliveryId) === flight) this.singleflight.delete(deliveryId); }
  }

  async reconcile(
    delivery: DeliveryIdentity,
    callback: () => Promise<ContextFabricAckReceipt> | ContextFabricAckReceipt,
  ): Promise<ContextFabricAckReceipt> {
    const deliveryId = String(delivery.deliveryId || '');
    const retired = this.archived.get(deliveryId);
    if (retired) return receiptFor(retired);
    const receipt = await callback();
    if (receipt.status === 'acked') {
      const prior = this.rows.get(deliveryId);
      if (prior) {
        this.rows.delete(deliveryId);
        try { this.persist(); }
        catch (error) {
          this.rows.set(deliveryId, prior);
          throw error;
        }
      }
    }
    return receipt;
  }
}
