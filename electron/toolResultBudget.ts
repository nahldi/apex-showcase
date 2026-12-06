                                                                         
  
                                                                           
                                                                              
                                                                          
                                                                            
                                                                            
                                       
  
                                                                          

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { decodeToolImageResult, transformToolResultText } from './toolImageResult.js';

export { TOOL_IMAGE_SENTINEL } from './toolImageResult.js';

export interface BudgetOptions {
                                                                    
  maxChars?: number;
                                                
  toolName?: string;
                                                                                        
  spillDir?: string;
}

export interface BudgetResult {
                                                                                           
  text: string;
                                                                    
  truncated: boolean;
                                                                   
  spillPath?: string;
                                              
  originalChars: number;
}

                                                                      
export const INLINE_TOOL_RESULT_MAX_CHARS = 16_000;
const DEFAULT_MAX = INLINE_TOOL_RESULT_MAX_CHARS;
                                                                          
const HEAD_FRACTION = 0.6;

function safeName(name: string | undefined): string {
  const base = String(name || 'tool').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  return base.slice(0, 40) || 'tool';
}

function countLines(s: string): number {
  if (!s) return 0;
  let n = 1;
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++;
  return n;
}

const SPILL_CREATE_ATTEMPTS = 16;
let spillSequence = 0;

function writeSpillExclusive(dir: string, toolName: string | undefined, src: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (let attempt = 0; attempt < SPILL_CREATE_ATTEMPTS; attempt++) {
    spillSequence = spillSequence >= Number.MAX_SAFE_INTEGER ? 1 : spillSequence + 1;
    const candidate = path.join(dir, `${safeName(toolName)}-${stamp}-${process.pid}-${spillSequence}.txt`);
    try {
      fs.writeFileSync(candidate, src, { encoding: 'utf8', flag: 'wx' });
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'EEXIST') throw error;
    }
  }
  throw new Error(`could not allocate an exclusive spill file after ${SPILL_CREATE_ATTEMPTS} attempts`);
}

   
                                                                      
                                                                             
                                                                              
                                                    
   
function budgetPlainToolResult(src: string, opts: BudgetOptions): BudgetResult {
  const maxChars = Math.max(256, Math.floor(opts.maxChars ?? DEFAULT_MAX));
  const originalChars = src.length;

  if (originalChars <= maxChars) {
    return { text: src, truncated: false, originalChars };
  }

                                                                
  let spillPath: string | undefined;
  try {
    const dir = opts.spillDir || path.join(os.tmpdir(), 'apex-tool-spill');
    fs.mkdirSync(dir, { recursive: true });
    spillPath = writeSpillExclusive(dir, opts.toolName, src);
  } catch {
                                                                                
                                         
    spillPath = undefined;
  }

  const where = spillPath ? `full output saved to ${spillPath}` : 'full output could not be saved';
  const markerFor = (omittedChars: number, omittedLines: number) =>
    `\n\n... [truncated ${omittedChars} chars / ~${omittedLines} lines — ${where}] ...\n\n`;
                                                                               
                                                                
  const markerReserve = markerFor(originalChars, countLines(src)).length;
  const contentBudget = Math.max(1, maxChars - markerReserve);
  const headLen = Math.floor(contentBudget * HEAD_FRACTION);
  const tailLen = contentBudget - headLen;
  const head = src.slice(0, headLen);
  const tail = src.slice(originalChars - tailLen);

  const omittedChars = originalChars - head.length - tail.length;
  const omittedLines = Math.max(0, countLines(src) - countLines(head) - countLines(tail));
  const marker = markerFor(omittedChars, omittedLines);

  return { text: (head + marker + tail).slice(0, maxChars), truncated: true, spillPath, originalChars };
}

   
                                                                            
                                                                               
                                                                                
   
export function budgetToolResult(text: string, opts: BudgetOptions = {}): BudgetResult {
  const src = typeof text === 'string' ? text : String(text ?? '');
  const decoded = decodeToolImageResult(src);
  if (!decoded) return budgetPlainToolResult(src, opts);
  if (!decoded.ok) {
    return { text: src, truncated: false, originalChars: src.length };
  }

  let textBudget: BudgetResult | undefined;
  const mapped = transformToolResultText(src, (humanText) => {
    textBudget = budgetPlainToolResult(humanText, opts);
    return textBudget.text;
  });
  return {
    text: mapped,
    truncated: textBudget?.truncated ?? false,
    spillPath: textBudget?.spillPath,
    originalChars: src.length,
  };
}
