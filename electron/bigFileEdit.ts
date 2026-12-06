                                                                   
  
                                                                              
                                                                           
                                                                           
                                                                               
                                                                               
                                  
  
                                                                           
                                                                               
                                                            
                                                                              
                                                                         
                                                                               
                                                                                
                                                                            
                                                                                
                                                                      
                                                                                 
                                                                                 
                                                      

import { secureEditTextFile, type CanonicalMutationTargetOpts } from './pathScope.js';

export type AnchoredAction = 'insert_after' | 'insert_before' | 'replace_range';

export interface AnchorSpec {
                                                              
  start_text?: string;
                                                                                
  symbol?: string;
                                                                        
  line?: number;
                                                                         
  occurrence?: number;
}

export interface AnchoredEditSpec {
  anchor: AnchorSpec;
  action: AnchoredAction;
                                                                  
  end_text?: string;
                                                                        
  end_line?: number;
                                                
  content: string;
}

export interface AnchoredSpliceSummary {
  action: AnchoredAction;
                                             
  anchorLine: number;
                                                                 
  endLine: number | null;
  removedLines: number;
  addedLines: number;
  beforeBytes: number;
  afterBytes: number;
                                                                        
  anchorMatches: number;
}

export type AnchoredSpliceResult =
  | { ok: true; after: string; summary: AnchoredSpliceSummary }
  | { ok: false; error: string; occurrences?: number };

                                                                        
function lineStartOffsets(s: string): number[] {
  const starts = [0];
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) === 10         ) starts.push(i + 1);
  }
  return starts;
}

                                                                       
function lineIndexForOffset(starts: number[], off: number): number {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= off) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

                                                                        
function detectEol(s: string): string {
  let crlf = 0;
  for (let i = 0; i < s.length - 1; i++) {
    if (s.charCodeAt(i) === 13 && s.charCodeAt(i + 1) === 10) crlf++;
  }
  let lf = 0;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) lf++;
  lf -= crlf;
  return crlf > lf ? '\r\n' : '\n';
}

                                                        
function allOccurrences(hay: string, needle: string): number[] {
  const out: number[] = [];
  if (!needle) return out;
  let from = 0;
  for (;;) {
    const idx = hay.indexOf(needle, from);
    if (idx === -1) break;
    out.push(idx);
    from = idx + needle.length;
  }
  return out;
}

function countAddedLines(block: string): number {
  if (block === '') return 0;
  let nl = 0;
  for (let i = 0; i < block.length; i++) if (block.charCodeAt(i) === 10) nl++;
  return block.endsWith('\n') ? nl : nl + 1;
}

   
                                                                    
                                                                             
   
export function resolveAnchoredSplice(before: string, spec: AnchoredEditSpec): AnchoredSpliceResult {
  const action = spec.action;
  if (action !== 'insert_after' && action !== 'insert_before' && action !== 'replace_range') {
    return { ok: false, error: `unknown action '${String(action)}' (insert_after|insert_before|replace_range)` };
  }
  const anchor = spec.anchor || {};
  const content = typeof spec.content === 'string' ? spec.content : '';
  const starts = lineStartOffsets(before);
  const lineCount = starts.length;
  const eol = detectEol(before);

                                                                              
                                                                                 
                                                                              
                                                                        
                                                      
  if (anchor.line != null && (!Number.isFinite(anchor.line) || !Number.isInteger(anchor.line))) {
    return { ok: false, error: `anchor.line must be a finite integer (got ${JSON.stringify(anchor.line)})` };
  }
  if (anchor.occurrence != null && (!Number.isFinite(anchor.occurrence) || !Number.isInteger(anchor.occurrence))) {
    return { ok: false, error: `anchor.occurrence must be a finite integer (got ${JSON.stringify(anchor.occurrence)})` };
  }
  if (spec.end_line != null && (!Number.isFinite(spec.end_line) || !Number.isInteger(spec.end_line))) {
    return { ok: false, error: `end_line must be a finite integer (got ${JSON.stringify(spec.end_line)})` };
  }

                                                                                 
  let anchorLine: number;
  let anchorMatches = 1;
  if (typeof anchor.line === 'number' && Number.isFinite(anchor.line)) {
    const idx = Math.floor(anchor.line) - 1;
    if (idx < 0 || idx >= lineCount) {
      return { ok: false, error: `anchor.line ${anchor.line} is out of range (file has ${lineCount} line${lineCount === 1 ? '' : 's'})` };
    }
    anchorLine = idx;
  } else {
    const searchText = typeof anchor.start_text === 'string' && anchor.start_text
      ? anchor.start_text
      : (typeof anchor.symbol === 'string' ? anchor.symbol : '');
    if (!searchText) {
      return { ok: false, error: 'anchor requires one of start_text, symbol, or line' };
    }
    const hits = allOccurrences(before, searchText);
    anchorMatches = hits.length;
    if (hits.length === 0) {
      return { ok: false, error: `anchor text not found: ${JSON.stringify(searchText.slice(0, 80))}` };
    }
    let chosen: number;
    if (hits.length > 1) {
      if (anchor.occurrence == null) {
        return {
          ok: false,
          error: `anchor is ambiguous: ${hits.length} occurrences of ${JSON.stringify(searchText.slice(0, 80))}; pass anchor.occurrence (1..${hits.length}) or a longer start_text`,
          occurrences: hits.length,
        };
      }
      const occ = Math.floor(anchor.occurrence);
      if (occ < 1 || occ > hits.length) {
        return { ok: false, error: `anchor.occurrence ${anchor.occurrence} out of range (1..${hits.length})`, occurrences: hits.length };
      }
      chosen = hits[occ - 1];
    } else {
      if (anchor.occurrence != null && Math.floor(anchor.occurrence) !== 1) {
        return { ok: false, error: `anchor.occurrence ${anchor.occurrence} out of range (only 1 match)`, occurrences: 1 };
      }
      chosen = hits[0];
    }
    anchorLine = lineIndexForOffset(starts, chosen);
  }

  const anchorLineStart = starts[anchorLine];
  const anchorNextLineStart = anchorLine + 1 < lineCount ? starts[anchorLine + 1] : before.length;

                                                                                 
  if (action === 'insert_after' || action === 'insert_before') {
    let block = content;
    if (block !== '' && !block.endsWith('\n')) block += eol;
    let after: string;
    let splicePoint: number;
    if (action === 'insert_before') {
      splicePoint = anchorLineStart;
      after = before.slice(0, splicePoint) + block + before.slice(splicePoint);
    } else {
      splicePoint = anchorNextLineStart;
                                                                         
      if (splicePoint > 0 && before.charCodeAt(splicePoint - 1) !== 10 && block !== '') {
        block = eol + block;
      }
      after = before.slice(0, splicePoint) + block + before.slice(splicePoint);
    }
    return {
      ok: true,
      after,
      summary: {
        action,
        anchorLine: anchorLine + 1,
        endLine: null,
        removedLines: 0,
        addedLines: countAddedLines(block),
        beforeBytes: Buffer.byteLength(before),
        afterBytes: Buffer.byteLength(after),
        anchorMatches,
      },
    };
  }

                                                                                 
  let endLine: number;
  if (typeof spec.end_line === 'number' && Number.isFinite(spec.end_line)) {
    endLine = Math.floor(spec.end_line) - 1;
    if (endLine < anchorLine) {
      return { ok: false, error: `end_line ${spec.end_line} is before the anchor line ${anchorLine + 1}` };
    }
    if (endLine >= lineCount) {
      return { ok: false, error: `end_line ${spec.end_line} is out of range (file has ${lineCount} line${lineCount === 1 ? '' : 's'})` };
    }
  } else if (typeof spec.end_text === 'string' && spec.end_text) {
    const idx = before.indexOf(spec.end_text, anchorLineStart);
    if (idx === -1) {
      return { ok: false, error: `end_text not found at or after the anchor line: ${JSON.stringify(spec.end_text.slice(0, 80))}` };
    }
    endLine = lineIndexForOffset(starts, idx + Math.max(0, spec.end_text.length - 1));
    if (endLine < anchorLine) endLine = anchorLine;
  } else {
    return { ok: false, error: 'replace_range requires end_line or end_text' };
  }

  const startOffset = anchorLineStart;
  const endOffset = endLine + 1 < lineCount ? starts[endLine + 1] : before.length;
  const removedEndsWithNl = endOffset > startOffset && before.charCodeAt(endOffset - 1) === 10;
  let block = content;
  if (block !== '' && removedEndsWithNl && !block.endsWith('\n')) block += eol;
  const after = before.slice(0, startOffset) + block + before.slice(endOffset);
  return {
    ok: true,
    after,
    summary: {
      action,
      anchorLine: anchorLine + 1,
      endLine: endLine + 1,
      removedLines: endLine - anchorLine + 1,
      addedLines: countAddedLines(block),
      beforeBytes: Buffer.byteLength(before),
      afterBytes: Buffer.byteLength(after),
      anchorMatches,
    },
  };
}

export interface AppliedAnchoredEdit {
  canonicalPath: string;
  before: string;
  after: string;
  summary: AnchoredSpliceSummary;
}

   
                                                                    
                                                                               
                                                                           
                                                                         
                                                                   
   
export function applyAnchoredEdit(
  rawPath: string,
  spec: AnchoredEditSpec,
  opts: CanonicalMutationTargetOpts,
  maxBytes: number,
): AppliedAnchoredEdit {
  let captured: AnchoredSpliceSummary | null = null;
  const edited = secureEditTextFile(rawPath, opts, maxBytes, (before) => {
    const spliced = resolveAnchoredSplice(before, spec);
    if (!spliced.ok) {
                                                                             
      throw new Error(spliced.error);
    }
    captured = spliced.summary;
    return spliced.after;
  });
  if (!captured) throw new Error('anchored edit did not resolve');
  return { canonicalPath: edited.canonicalPath, before: edited.before, after: edited.after, summary: captured };
}
