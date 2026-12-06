import crypto from 'node:crypto';

export type ApprovalActionDecision = 'approved' | 'rejected';

export interface ApprovalActionTokenPair {
  approved: string;
  rejected: string;
  expiresAt: number;
}

interface ApprovalActionTokenRecord {
  approvalId: string;
  decision: ApprovalActionDecision;
  expiresAt: number;
}

   
                                                                        
  
                                                                         
                                                                               
                                                                            
                                                                          
   
export class ApprovalActionTokenRegistry {
  private static readonly MAX_TTL_MS = 10 * 60 * 1000;
  private readonly records = new Map<string, ApprovalActionTokenRecord>();
  private readonly tokensByApproval = new Map<string, Set<string>>();
  private expiryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly ttlMs = 10 * 60 * 1000,
    private readonly now: () => number = Date.now,
  ) {
    if (
      !Number.isSafeInteger(ttlMs) ||
      ttlMs <= 0 ||
      ttlMs > ApprovalActionTokenRegistry.MAX_TTL_MS
    ) {
      throw new Error('approval action token TTL must be an integer from 1ms through 10 minutes');
    }
  }

  issue(approvalId: string): ApprovalActionTokenPair {
    if (typeof approvalId !== 'string' || !approvalId || approvalId !== approvalId.trim()) {
      throw new Error('approval id must be a non-empty canonical string');
    }
    const id = approvalId;

    this.pruneExpired();
    this.revokeApproval(id);

    const issuedAt = this.now();
    if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
      throw new Error('approval action token clock returned an invalid timestamp');
    }
    const expiresAt = issuedAt + this.ttlMs;
    if (!Number.isSafeInteger(expiresAt)) {
      throw new Error('approval action token expiry exceeded the safe timestamp range');
    }
    const approved = this.add(id, 'approved', expiresAt);
    const rejected = this.add(id, 'rejected', expiresAt);
    this.scheduleExpiry();
    return { approved, rejected, expiresAt };
  }

  consume(token: string, approvalId: string, decision: ApprovalActionDecision): boolean {
    this.pruneExpired();
    const record = this.records.get(token);
    if (!record) return false;

                                                                          
                                                                     
    this.revokeApproval(record.approvalId);
    return record.approvalId === approvalId && record.decision === decision;
  }

  revokeApproval(approvalId: string): number {
    const tokens = this.tokensByApproval.get(approvalId);
    if (!tokens) return 0;
    for (const token of tokens) this.records.delete(token);
    this.tokensByApproval.delete(approvalId);
    this.scheduleExpiry();
    return tokens.size;
  }

  clear(): void {
    this.records.clear();
    this.tokensByApproval.clear();
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
  }

  private add(
    approvalId: string,
    decision: ApprovalActionDecision,
    expiresAt: number,
  ): string {
                                                                           
    let token = crypto.randomBytes(24).toString('base64url');
    while (this.records.has(token)) token = crypto.randomBytes(24).toString('base64url');
    this.records.set(token, { approvalId, decision, expiresAt });
    let siblings = this.tokensByApproval.get(approvalId);
    if (!siblings) {
      siblings = new Set<string>();
      this.tokensByApproval.set(approvalId, siblings);
    }
    siblings.add(token);
    return token;
  }

  private pruneExpired(): void {
    const now = this.now();
    const expiredApprovals = new Set<string>();
    for (const record of this.records.values()) {
      if (record.expiresAt <= now) expiredApprovals.add(record.approvalId);
    }
    for (const approvalId of expiredApprovals) this.revokeApproval(approvalId);
  }

  private scheduleExpiry(): void {
    if (this.expiryTimer) clearTimeout(this.expiryTimer);
    this.expiryTimer = null;
    let earliest = Number.POSITIVE_INFINITY;
    for (const record of this.records.values()) earliest = Math.min(earliest, record.expiresAt);
    if (!Number.isFinite(earliest)) return;
    const delay = Math.max(1, earliest - this.now());
    this.expiryTimer = setTimeout(() => {
      this.expiryTimer = null;
      this.pruneExpired();
      this.scheduleExpiry();
    }, delay);
    this.expiryTimer.unref?.();
  }
}
