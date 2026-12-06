                                                        
  
                                                                         
                                                                              
                                                                             
                                                                 
                                                                               
                                                                            
                                                                              
                                                                             
                  
  
                                                                           
                                                                         
                                                                           
                                                             
                                                                              
                               
                                                                            
                       
                                                    
                                                                            
                                                                                
                                                                     
  
                                                                             
                                                                          
                                                                            
                                                                            
                                                                          
                                                                              
                                                                         
                                                                    
                                                                               
  
                                                                          

export interface ToolActivityCall {
                                                                              
                                                                          
                                                                              
                                                          
  id?: string;
  name?: string;
  input?: unknown;
  result?: string;
  inProgress?: boolean;
}

export interface ToolActivityOptions {
                                                                       
  maxInputChars?: number;
                                                                        
  maxResultChars?: number;
                                                                  
  maxCalls?: number;
                                                                    
  maxTotalChars?: number;
                                                                            
  heading?: string;
}

                                                                           
                                                                             
                                                                            
                                                                                
export const TOOL_ACTIVITY_HEADING =
  'Earlier host actions this turn (a plain record for continuity, not a format to imitate):';

                                                                             
                                        
export const LEGACY_TOOL_ACTIVITY_HEADING = '[tool activity]';

const DEFAULTS: Required<Omit<ToolActivityOptions, 'heading'>> & { heading: string } = {
  maxInputChars: 220,
  maxResultChars: 320,
  maxCalls: 40,
  maxTotalChars: 6000,
  heading: TOOL_ACTIVITY_HEADING,
};

                                                                        
                                                                           
                                                                   
                                                                            
                                                                            
                                                                        
                                                                   
const ECHOED_HEADING_RE =
  /(^|\n)[ \t]*(?:\[tool activity\]|Earlier host actions this turn \(a plain record for continuity, not a format to imitate\):)[ \t]*/g;
                                                                           
                                                                
const TRAILING_ECHO_RE =
  /(^|\n)[ \t]*(?:\[tool activity\]|Earlier host actions this turn \(a plain record for continuity, not a format to imitate\):)[ \t]*$/;

function hasHeadingToken(text: string): boolean {
  return (
    text.indexOf(LEGACY_TOOL_ACTIVITY_HEADING) !== -1 ||
    text.indexOf('Earlier host actions this turn') !== -1
  );
}

   
                                                                          
                                                                            
                                                                               
                                                                          
                                                           
   
export function stripEchoedToolActivity(text: string): string {
  if (!text) return text;
  const stripped = hasHeadingToken(text) ? text.replace(ECHOED_HEADING_RE, '$1') : text;
  return healRunawayRepetition(stripped);
}

   
                                                                             
                                                                              
                                                                       
   
export function stripTrailingToolActivityEcho(text: string): string {
  if (!text || !hasHeadingToken(text)) return text;
  return text.replace(TRAILING_ECHO_RE, '$1');
}

function collapse(s: string): string {
  return String(s).replace(/\s+/g, ' ').trim();
}

function clip(s: string, max: number): string {
  const c = collapse(s);
  if (c.length <= max) return c;
  return `${c.slice(0, Math.max(0, max - 3))}...`;
}

                                                                          
                                                                
function plainValue(v: unknown): string {
  if (v == null) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  try {
    return JSON.stringify(v).replace(/[{}\[\]"]/g, ' ').replace(/\s+/g, ' ').trim();
  } catch {
    return String(v);
  }
}

                                                                               
export function summarizeToolInput(input: unknown, maxChars = DEFAULTS.maxInputChars): string {
  if (input == null) return '';
  if (typeof input === 'string') return clip(input, maxChars);
  if (typeof input === 'object' && !Array.isArray(input)) {
    const parts = Object.entries(input as Record<string, unknown>)
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `${k} ${plainValue(v)}`.trim());
    return clip(parts.join('; '), maxChars);
  }
  return clip(plainValue(input), maxChars);
}

                                                                         
function looksLikeImageResult(result: string): boolean {
  const r = result.trim();
  if (!r) return false;
  if (/^data:image\//i.test(r)) return true;
  if (/^\[image\]$/i.test(r)) return true;
  if (/"type"\s*:\s*"image"/i.test(r) && r.length < 400) return true;
  return false;
}

                                                           
export function summarizeToolResult(result: string | undefined, maxChars = DEFAULTS.maxResultChars): string {
  if (!result) return '';
  if (looksLikeImageResult(result)) return '[image result]';
  return clip(result, maxChars);
}

   
                                                                         
                                                                               
                                                         
  
                                                                     
                                                                                             
                                                                                    
                                                                      
                                                                               
                                                               
   
export function toolActivityRecord(
  calls: ToolActivityCall[] | undefined | null,
  options: ToolActivityOptions = {},
): string {
  if (!Array.isArray(calls) || calls.length === 0) return '';
  const opt = { ...DEFAULTS, ...options };
  const completed = calls.filter((c) => c && !c.inProgress && (c.name || c.result != null));
  if (completed.length === 0) return '';

                                                                 
  const kept = completed.length > opt.maxCalls ? completed.slice(-opt.maxCalls) : completed;
  const droppedForCount = completed.length - kept.length;

  const lines: string[] = [];
  kept.forEach((c) => {
    const name = collapse(c.name || 'tool') || 'tool';
    const inSummary = summarizeToolInput(c.input, opt.maxInputChars);
    const resSummary = summarizeToolResult(c.result, opt.maxResultChars);
    let line = `- ${name}`;
    if (inSummary) line += `, input: ${inSummary}`;
    if (resSummary) line += `; result: ${resSummary}`;
    const id = collapse(String(c.id || ''));
    if (id && !/[\[\]\s]/.test(id)) line += ` [id:${id}]`;
    lines.push(line);
  });

  let body = lines.join('\n');
  if (droppedForCount > 0) {
    body = `(${droppedForCount} earlier tool call(s) omitted)\n${body}`;
  }

  let record = `${opt.heading}\n${body}`;
  if (record.length > opt.maxTotalChars) {
    record = `${record.slice(0, opt.maxTotalChars - 20).trim()}\n(record truncated)`;
  }
  return record;
}

   
                                                                          
                                                                             
                                                                             
                                                                     
   
export function contentWithToolActivity(
  content: string,
  calls: ToolActivityCall[] | undefined | null,
  options: ToolActivityOptions = {},
): string {
  const record = toolActivityRecord(calls, options);
  const base = (content || '').trim();
  if (!record) return base;
  if (!base) return record;
  return `${base}\n\n${record}`;
}

// ---------------------------------------------------------------------------
                                          
  
                                                                             
                                                                              
                                                   
                                                                              
                                                                            
                                                                            
                                                                          
                                               
                                                                    
  
                                                                          
                                                                             
                                                                           
                                                                     
                                                                          
//                                          
// ---------------------------------------------------------------------------

export interface RunawayHit {
                                                                            
  start: number;
                            
  unit: string;
                                         
  count: number;
                                                                    
  reason: string;
}

                                                                               
                                                      
const TAG_UNIT_RE = /<\/parameter>(?:"\})?[ \t]*(?:\r?\n)?/g;
const TAG_TRIP_MIN = 3;
const GENERIC_MIN_UNIT = 4;
const GENERIC_MAX_UNIT = 128;
const GENERIC_MIN_REPS = 8;
const SPAN_TRIP = 256;
                                                                  
const TAIL_WINDOW = 4096;
                                                                              
                                                              
const TAG_PARTIAL_MAX = '</parameter>"}'.length;

function isDegenerateUnit(unit: string): boolean {
                                                                          
                                                
  if (!unit.trim()) return false;
  const first = unit[0];
  for (let i = 1; i < unit.length; i++) if (unit[i] !== first) return true;
  return false;
}

                                                                                 
                                                                                 
function countRepsEndingAt(text: string, end: number, unitLen: number): number {
  let count = 0;
  let pos = end;
  while (pos - unitLen >= 0) {
    let ok = true;
    for (let i = 0; i < unitLen; i++) {
      if (text.charCodeAt(pos - unitLen + i) !== text.charCodeAt(end - unitLen + i)) {
        ok = false;
        break;
      }
    }
    if (!ok) break;
    count++;
    pos -= unitLen;
  }
  return count;
}

   
                                                                          
                                                                             
                                                                       
                                                                   
   
export function findRunawayRepetition(text: string): RunawayHit | null {
  if (!text || text.length < TAG_TRIP_MIN * 12) return null;
  const n = text.length;
  const from = Math.max(0, n - TAIL_WINDOW);
  const tail = text.slice(from);

                                                                         
                                                                           
  if (tail.indexOf('</parameter>') !== -1) {
    TAG_UNIT_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    let runStart = -1;
    let runEnd = -1;
    let runCount = 0;
    let best: { start: number; count: number; end: number } | null = null;
    while ((m = TAG_UNIT_RE.exec(tail)) !== null) {
      if (runEnd === m.index) {
        runCount++;
        runEnd = m.index + m[0].length;
      } else {
        if (runCount >= TAG_TRIP_MIN) best = { start: runStart, count: runCount, end: runEnd };
        runStart = m.index;
        runEnd = m.index + m[0].length;
        runCount = 1;
      }
    }
    if (runCount >= TAG_TRIP_MIN) best = { start: runStart, count: runCount, end: runEnd };
                                                                        
                                                                          
    if (best && tail.length - best.end <= TAG_PARTIAL_MAX) {
      return { start: from + best.start, unit: '</parameter>', count: best.count, reason: 'parameter_tag' };
    }
  }

                                                                
  let bestHit: RunawayHit | null = null;
  let bestSpan = 0;
  const maxUnit = Math.min(GENERIC_MAX_UNIT, Math.floor(n / 2));
  for (let L = 1; L <= maxUnit; L++) {
                                                                     
    let eq = true;
    for (let i = 0; i < L; i++) {
      if (text.charCodeAt(n - 1 - i) !== text.charCodeAt(n - 1 - L - i)) {
        eq = false;
        break;
      }
    }
    if (!eq) continue;
    const count = countRepsEndingAt(text, n, L);
    const span = count * L;
    const unit = text.slice(n - L);
    const degenerate = isDegenerateUnit(unit);
    const unitTrip = degenerate && L >= GENERIC_MIN_UNIT && count >= GENERIC_MIN_REPS;
    const spanTrip = span >= SPAN_TRIP;
    if ((unitTrip || spanTrip) && span > bestSpan) {
      bestSpan = span;
      bestHit = { start: n - span, unit, count, reason: unitTrip ? 'unit_reps' : 'span' };
    }
  }
  return bestHit;
}

                                                                         
                                                                  
const TAG_RUN_RE = /(?:<\/parameter>(?:"\})?[ \t]*(?:\r?\n)?){3,}/g;

   
                                                                        
                                   
                                                                               
                                                 
                                                                          
                                                                 
                                                                            
                                    
   
export function healRunawayRepetition(text: string): string {
  if (!text || text.length < TAG_TRIP_MIN * 12) return text;
  let out = text;
  if (out.indexOf('</parameter>') !== -1) {
    out = out.replace(TAG_RUN_RE, (run) => {
                                                                         
      const reps = run.split('</parameter>').length - 1;
      return reps >= TAG_TRIP_MIN ? '' : run;
    });
    out = out.replace(/[ \t]+$/, '');
  }
                                                             
  const n = out.length;
  let bestSpan = 0;
  let bestUnitLen = 0;
  const maxUnit = Math.min(GENERIC_MAX_UNIT, Math.floor(n / 2));
  for (let L = 1; L <= maxUnit; L++) {
    let eq = true;
    for (let i = 0; i < L; i++) {
      if (out.charCodeAt(n - 1 - i) !== out.charCodeAt(n - 1 - L - i)) {
        eq = false;
        break;
      }
    }
    if (!eq) continue;
    const count = countRepsEndingAt(out, n, L);
    const span = count * L;
    const unit = out.slice(n - L);
    const degenerate = isDegenerateUnit(unit);
    const unitTrip = degenerate && L >= GENERIC_MIN_UNIT && count >= GENERIC_MIN_REPS;
    const spanTrip = span >= SPAN_TRIP;
    if ((unitTrip || spanTrip) && span > bestSpan) {
      bestSpan = span;
      bestUnitLen = L;
    }
  }
  if (bestSpan > 0) out = out.slice(0, n - bestSpan + bestUnitLen);
  return out;
}
