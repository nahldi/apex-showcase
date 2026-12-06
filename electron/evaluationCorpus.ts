                                                                   
  
                                                                       
                                                                          
                                                                      
  
                                                                      
                                                                           
                                                                        
                                                            
  
                                                                          
                                                                          
                                                 
  
                                                                              
                                                                         
                                                                              
                                                                              

                                             
                                                                                 
                                                                                 
  
                  
                                                                                 
                                                                              
                                                                               
                                                                              
                                                                               
                                                            
  
                                                        
                                                                     
                                                                                
                                                                              
                                                                               
                                                                            
                                                             
                                                                                
                                                                                
                                                                               
                                                                               
                                                                                 
                                                                                 
                                                                                 
  
       
                                                                             
                                                                                
                              

import { canonicalJson, sha256Hex } from './boundedContracts.js';

// ---------------------------------------------------------------------------
//      
// ---------------------------------------------------------------------------

export const CORPUS_SPLITS = ['train', 'validation', 'replay', 'test'] as const;
export type CorpusSplit = (typeof CORPUS_SPLITS)[number];

const SPLIT_BIT: Readonly<Record<CorpusSplit, number>> = Object.freeze({
  train: 1, validation: 2, replay: 4, test: 8,
});

                                                                     
export const MAX_CORPUS_TWINS = 50_000;
                                               
export const MAX_PARENTS_PER_TWIN = 64;

export interface TaskTwinManifest {
  twinId: string;
                                                                              
  familyId: string;
                                                                               
  sourceRoot: string;
                                                                                     
  parentIds: readonly string[];
  split: CorpusSplit;
                                                                         
  relationBodyHash: string;
                                                                              
  sealedPayloadHash: string;
                                                                                  
  generationId?: string;
}

export type CorpusViolationKind =
  | 'malformed_manifest'
  | 'duplicate_twin_id'
  | 'unknown_parent'
  | 'self_parent'
  | 'parent_cycle'
  | 'family_spans_splits'
  | 'source_root_spans_splits'
  | 'lineage_spans_splits'
  | 'payload_reused_across_splits'
  | 'relation_reused_across_splits'
  | 'generation_id_on_non_test'
  | 'missing_generation_id'
  | 'test_split_too_small'
  | 'corpus_too_large';

export interface CorpusViolation {
  kind: CorpusViolationKind;
                                                            
  key: string;
                                   
  splits: readonly CorpusSplit[];
                                                               
  twinIds: readonly string[];
}

export interface CorpusPolicy {
                                                                              
  minTestTwins: number;
                                                                               
  minValidationTwins: number;
}

export const DEFAULT_CORPUS_POLICY: Readonly<CorpusPolicy> = Object.freeze({
  minTestTwins: 12,
  minValidationTwins: 12,
});

export interface CorpusAudit {
                                                                        
  clean: boolean;
  violations: readonly CorpusViolation[];
  splitCounts: Readonly<Record<CorpusSplit, number>>;
                                                                             
  testGenerationIds: readonly string[];
     
                                                                                 
                                                                    
     
  corpusHash: string;
  auditHash: string;
}

const CORPUS_HASH_DOMAIN = 'apex-evaluation-corpus-v1';
const AUDIT_HASH_DOMAIN = 'apex-corpus-audit-v1';

                                                                                    
const MAX_IDS_PER_VIOLATION = 24;

// ---------------------------------------------------------------------------
//        
// ---------------------------------------------------------------------------

function nonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}

function manifestMalformed(m: TaskTwinManifest): boolean {
  if (!m || typeof m !== 'object') return true;
  if (!nonEmptyString(m.twinId)) return true;
  if (!nonEmptyString(m.familyId)) return true;
  if (!nonEmptyString(m.sourceRoot)) return true;
  if (!nonEmptyString(m.relationBodyHash)) return true;
  if (!nonEmptyString(m.sealedPayloadHash)) return true;
  if (!(CORPUS_SPLITS as readonly string[]).includes(m.split)) return true;
  if (!Array.isArray(m.parentIds)) return true;
  if (m.parentIds.length > MAX_PARENTS_PER_TWIN) return true;
  if (m.parentIds.some((p) => !nonEmptyString(p))) return true;
  if (new Set(m.parentIds).size !== m.parentIds.length) return true;
  if (m.generationId !== undefined && !nonEmptyString(m.generationId)) return true;
  return false;
}

function maskToSplits(mask: number): CorpusSplit[] {
  return CORPUS_SPLITS.filter((s) => (mask & SPLIT_BIT[s]) !== 0);
}

function bounded(ids: Iterable<string>): string[] {
  return [...new Set(ids)].sort().slice(0, MAX_IDS_PER_VIOLATION);
}

   
                                                                                
                                                                             
                                                                
   
function crossSplitByKey(
  manifests: readonly TaskTwinManifest[],
  kind: CorpusViolationKind,
  keyOf: (m: TaskTwinManifest) => string,
): CorpusViolation[] {
  const groups = new Map<string, { mask: number; ids: Set<string> }>();
  for (const m of manifests) {
    const key = keyOf(m);
    let group = groups.get(key);
    if (!group) { group = { mask: 0, ids: new Set<string>() }; groups.set(key, group); }
    group.mask |= SPLIT_BIT[m.split];
    group.ids.add(m.twinId);
  }
  const out: CorpusViolation[] = [];
  for (const [key, group] of groups) {
    const splits = maskToSplits(group.mask);
    if (splits.length > 1) out.push({ kind, key, splits, twinIds: bounded(group.ids) });
  }
  return out;
}

// ---------------------------------------------------------------------------
//      
// ---------------------------------------------------------------------------

   
                                                                         
  
                                                                             
                                                                           
                                                
   
export function auditCorpus(
  manifests: readonly TaskTwinManifest[],
  policy: CorpusPolicy = DEFAULT_CORPUS_POLICY,
): CorpusAudit {
  const violations: CorpusViolation[] = [];
  const list = Array.isArray(manifests) ? manifests : [];

  const emptyCounts = { train: 0, validation: 0, replay: 0, test: 0 } as Record<CorpusSplit, number>;

  if (list.length > MAX_CORPUS_TWINS) {
    return finish([{ kind: 'corpus_too_large', key: String(list.length), splits: [], twinIds: [] }], emptyCounts, [], '');
  }

                                                                               
  const byId = new Map<string, TaskTwinManifest>();
  const dupes = new Set<string>();
  let structurallyBroken = false;
  for (const m of list) {
    if (manifestMalformed(m)) {
      violations.push({
        kind: 'malformed_manifest',
        key: (m && typeof m === 'object' && nonEmptyString(m.twinId)) ? m.twinId : '<unnamed>',
        splits: [], twinIds: [],
      });
      structurallyBroken = true;
      continue;
    }
    if (byId.has(m.twinId)) { dupes.add(m.twinId); structurallyBroken = true; }
    byId.set(m.twinId, m);
  }
  for (const id of [...dupes].sort()) {
    violations.push({ kind: 'duplicate_twin_id', key: id, splits: [], twinIds: [id] });
  }

  const valid = [...byId.values()];

  const splitCounts: Record<CorpusSplit, number> = { train: 0, validation: 0, replay: 0, test: 0 };
  for (const m of valid) splitCounts[m.split] += 1;

                                                                              
  const testGenerations = new Set<string>();
  for (const m of valid) {
    if (m.split === 'test') {
      if (!nonEmptyString(m.generationId)) {
        violations.push({ kind: 'missing_generation_id', key: m.twinId, splits: ['test'], twinIds: [m.twinId] });
      } else {
        testGenerations.add(m.generationId as string);
      }
    } else if (m.generationId !== undefined) {
      violations.push({ kind: 'generation_id_on_non_test', key: m.twinId, splits: [m.split], twinIds: [m.twinId] });
    }
  }

                                                                               
  for (const m of valid) {
    if (m.parentIds.includes(m.twinId)) {
      violations.push({ kind: 'self_parent', key: m.twinId, splits: [m.split], twinIds: [m.twinId] });
      structurallyBroken = true;
    }
    for (const parent of m.parentIds) {
      if (!byId.has(parent)) {
                                                                                 
                                                                 
        violations.push({ kind: 'unknown_parent', key: parent, splits: [m.split], twinIds: [m.twinId] });
        structurallyBroken = true;
      }
    }
  }

  if (!structurallyBroken) {
    const children = new Map<string, string[]>();
    for (const m of valid) {
      for (const parent of m.parentIds) {
        const kids = children.get(parent);
        if (kids) kids.push(m.twinId); else children.set(parent, [m.twinId]);
      }
    }

                                                                              
                                                                      
    const WHITE = 0, GREY = 1, BLACK = 2;
    const colour = new Map<string, number>();
    const mask = new Map<string, number>();
    const cycleNodes = new Set<string>();

    const solve = (start: string): number => {
                                                                    
      const stack: Array<{ id: string; index: number }> = [{ id: start, index: 0 }];
      colour.set(start, GREY);
      mask.set(start, SPLIT_BIT[byId.get(start)!.split]);
      while (stack.length > 0) {
        const frame = stack[stack.length - 1];
        const kids = children.get(frame.id) ?? [];
        if (frame.index < kids.length) {
          const kid = kids[frame.index];
          frame.index += 1;
          const kidColour = colour.get(kid) ?? WHITE;
          if (kidColour === GREY) { cycleNodes.add(kid); cycleNodes.add(frame.id); continue; }
          if (kidColour === BLACK) { mask.set(frame.id, (mask.get(frame.id) ?? 0) | (mask.get(kid) ?? 0)); continue; }
          colour.set(kid, GREY);
          mask.set(kid, SPLIT_BIT[byId.get(kid)!.split]);
          stack.push({ id: kid, index: 0 });
        } else {
          colour.set(frame.id, BLACK);
          stack.pop();
          const parentFrame = stack[stack.length - 1];
          if (parentFrame) {
            mask.set(parentFrame.id, (mask.get(parentFrame.id) ?? 0) | (mask.get(frame.id) ?? 0));
          }
        }
      }
      return mask.get(start) ?? 0;
    };

    for (const m of valid) {
      if ((colour.get(m.twinId) ?? WHITE) === WHITE) solve(m.twinId);
    }

    if (cycleNodes.size > 0) {
      violations.push({
        kind: 'parent_cycle', key: [...cycleNodes].sort()[0] ?? '',
        splits: [], twinIds: bounded(cycleNodes),
      });
    } else {
                                                                          
                                                                       
      for (const m of valid) {
        const splits = maskToSplits(mask.get(m.twinId) ?? 0);
        if (splits.length > 1) {
          const descendants = new Set<string>([m.twinId]);
          const queue = [m.twinId];
          while (queue.length > 0 && descendants.size <= MAX_IDS_PER_VIOLATION) {
            const next = queue.shift() as string;
            for (const kid of children.get(next) ?? []) {
              if (!descendants.has(kid)) { descendants.add(kid); queue.push(kid); }
            }
          }
          violations.push({
            kind: 'lineage_spans_splits', key: m.twinId, splits, twinIds: bounded(descendants),
          });
        }
      }
    }
  }

                                                                                
  violations.push(...crossSplitByKey(valid, 'family_spans_splits', (m) => m.familyId));
  violations.push(...crossSplitByKey(valid, 'source_root_spans_splits', (m) => m.sourceRoot));
                                                                     
  violations.push(...crossSplitByKey(valid, 'payload_reused_across_splits', (m) => m.sealedPayloadHash));
  violations.push(...crossSplitByKey(valid, 'relation_reused_across_splits', (m) => m.relationBodyHash));

                                                                               
  const minTest = Number.isInteger(policy?.minTestTwins) && policy.minTestTwins >= 0
    ? policy.minTestTwins : DEFAULT_CORPUS_POLICY.minTestTwins;
  const minValidation = Number.isInteger(policy?.minValidationTwins) && policy.minValidationTwins >= 0
    ? policy.minValidationTwins : DEFAULT_CORPUS_POLICY.minValidationTwins;
  if (splitCounts.test < minTest) {
    violations.push({
      kind: 'test_split_too_small', key: `${splitCounts.test}/${minTest}`, splits: ['test'], twinIds: [],
    });
  }
  if (splitCounts.validation < minValidation) {
    violations.push({
      kind: 'test_split_too_small', key: `validation:${splitCounts.validation}/${minValidation}`,
      splits: ['validation'], twinIds: [],
    });
  }

  const corpusHash = sha256Hex(CORPUS_HASH_DOMAIN + '\n' + canonicalJson(
    [...valid]
      .sort((a, b) => (a.twinId < b.twinId ? -1 : a.twinId > b.twinId ? 1 : 0))
      .map((m) => ({
        twinId: m.twinId, familyId: m.familyId, sourceRoot: m.sourceRoot,
        parentIds: [...m.parentIds].sort(), split: m.split,
        relationBodyHash: m.relationBodyHash, sealedPayloadHash: m.sealedPayloadHash,
        generationId: m.generationId ?? null,
      })),
  ));

  return finish(violations, splitCounts, [...testGenerations].sort(), corpusHash);
}

function finish(
  violations: CorpusViolation[],
  splitCounts: Record<CorpusSplit, number>,
  testGenerationIds: string[],
  corpusHash: string,
): CorpusAudit {
  const sorted = [...violations].sort((a, b) => {
    if (a.kind !== b.kind) return a.kind < b.kind ? -1 : 1;
    if (a.key !== b.key) return a.key < b.key ? -1 : 1;
    return 0;
  });
  const clean = sorted.length === 0;
  const auditHash = sha256Hex(AUDIT_HASH_DOMAIN + '\n' + canonicalJson({
    clean, corpusHash, splitCounts, testGenerationIds,
    violations: sorted.map((v) => ({ kind: v.kind, key: v.key, splits: v.splits, twinIds: v.twinIds })),
  }));
  return {
    clean,
    violations: sorted,
    splitCounts: Object.freeze({ ...splitCounts }),
    testGenerationIds,
    corpusHash,
    auditHash,
  };
}
