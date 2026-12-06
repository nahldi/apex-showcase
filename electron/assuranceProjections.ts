                                                                               
                                                                    
  
                                                                             
                                                                            
                                                                                   
                                                              
  
                                                                                 
                                                                               
                                                                                  
                                                                             
                                                                                   
                                                                               
                                                

export const CAUSAL_EDGE_SCHEMA = 'causal_edge_v1';
export const RETURN_SNAPSHOT_SCHEMA = 'return_snapshot_v1';

export type ConfidenceClass = 'explicit' | 'unknown';

export interface CausalEdge {
  schema: typeof CAUSAL_EDGE_SCHEMA;
  childId: string;
  childType: string;
  parentId: string | null;
  parentType: string | null;
  producer: string;
  receiptDigest: string | null;
  confidence: ConfidenceClass;
  createdAtCdt: string;
}

export interface ReceiptInput {
  id: string;
  type: string;
  producer: string;
                                                                                      
  declaredParentId?: string | null;
  declaredParentType?: string | null;
  receiptDigest?: string | null;
  createdAtCdt: string;
  verified?: boolean;
  summary?: string;
}

   
                                    
  
                                                                                   
                                                                                 
                                                                             
                                                                                   
                                                                                  
   
export function buildCausalEdges(receipts: ReceiptInput[]): CausalEdge[] {
  const known = new Set(receipts.map((r) => r.id));
  return receipts.map((r) => {
    const declared = r.declaredParentId ?? null;
    const resolvable = declared !== null && known.has(declared);
    return {
      schema: CAUSAL_EDGE_SCHEMA,
      childId: r.id,
      childType: r.type,
      parentId: resolvable ? declared : null,
      parentType: resolvable ? (r.declaredParentType ?? null) : null,
      producer: r.producer,
      receiptDigest: r.receiptDigest ?? null,
      confidence: resolvable ? 'explicit' : 'unknown',
      createdAtCdt: r.createdAtCdt,
    };
  });
}

export interface ReturnSnapshot {
  schema: typeof RETURN_SNAPSHOT_SCHEMA;
  goal: string | null;
  lastVerifiedCompletedAction: string | null;
  unresolvedDecision: string | null;
  nextConcreteAction: string | null;
  activeEffect: string | null;
  activeEffectState: 'active' | 'unknown' | 'none';
  owner: string | null;
  evidenceIds: string[];
  freshnessCdt: string | null;
                                                                                            
  degraded: boolean;
}

export interface SnapshotInput {
  goal?: string | null;
  owner?: string | null;
  receipts: ReceiptInput[];
  openDecisions?: { id: string; question: string }[];
  plannedNext?: { id: string; action: string } | null;
  activeEffects?: { id: string; state: 'active' | 'unknown' }[];
  nowCdt: string;
}

   
                                                     
  
                                                                              
                                                                                   
                                                                              
                                                
   
export function buildReturnSnapshot(input: SnapshotInput): ReturnSnapshot {
  const verified = input.receipts.filter((r) => r.verified === true);
  const lastVerified = verified.length ? verified[verified.length - 1] : null;
  const decision = input.openDecisions?.length ? input.openDecisions[0] : null;
  const active = input.activeEffects?.find((e) => e.state === 'active')
    ?? input.activeEffects?.find((e) => e.state === 'unknown')
    ?? null;
  const evidenceIds = verified.map((r) => r.id);
  return {
    schema: RETURN_SNAPSHOT_SCHEMA,
    goal: input.goal ?? null,
    lastVerifiedCompletedAction: lastVerified ? (lastVerified.summary ?? lastVerified.id) : null,
    unresolvedDecision: decision ? decision.question : null,
    nextConcreteAction: input.plannedNext ? input.plannedNext.action : null,
    activeEffect: active ? active.id : null,
    activeEffectState: active ? active.state : 'none',
    owner: input.owner ?? null,
    evidenceIds,
    freshnessCdt: lastVerified ? lastVerified.createdAtCdt : null,
    degraded: lastVerified === null,
  };
}

                                                                               
                                                                                  
                                                                                  
                                                                                  
                                                                                  

export interface ScoreResult {
  score: number;
  passed: boolean;
  threshold: number;
  detail: string[];
}

   
                                                                              
                                                                              
                                                                                   
                                                                                  
   
export function scoreReturnSnapshot(cases: { input: SnapshotInput; expectDegraded: boolean }[]): ScoreResult {
  const detail: string[] = [];
  let earned = 0;
  let possible = 0;
  for (const [index, testCase] of cases.entries()) {
    const snap = buildReturnSnapshot(testCase.input);
    possible += 2;
    if (snap.degraded === testCase.expectDegraded) earned += 1;
    else detail.push(`case ${index}: degraded flag was ${snap.degraded}, expected ${testCase.expectDegraded}`);
                                                                                
    const claimsWithoutEvidence = snap.lastVerifiedCompletedAction !== null && snap.evidenceIds.length === 0;
    if (!claimsWithoutEvidence) earned += 1;
    else detail.push(`case ${index}: reported a completed action with no evidence id`);
  }
  const score = possible === 0 ? 0 : earned / possible;
  return { score, passed: score >= 1, threshold: 1, detail };
}

   
                                                                                 
                                                                               
                                                                                
   
export function scoreEvidenceMap(receipts: ReceiptInput[]): ScoreResult {
  const edges = buildCausalEdges(receipts);
  const known = new Set(receipts.map((r) => r.id));
  const detail: string[] = [];
  let fabricated = 0;
  for (const edge of edges) {
    if (edge.parentId !== null && !known.has(edge.parentId)) {
      fabricated += 1;
      detail.push(`edge ${edge.childId} points at unknown parent ${edge.parentId}`);
    }
    if (edge.confidence === 'explicit' && edge.parentId === null) {
      fabricated += 1;
      detail.push(`edge ${edge.childId} claims explicit confidence with no parent`);
    }
  }
  const score = fabricated === 0 ? 1 : 0;
  return { score, passed: fabricated === 0, threshold: 1, detail };
}
