import type { Attachment } from '../../types';

   
                                           
  
                                                                                    
                                                                           
  
                                               
                                                                    
  
                                                                                
                                                                                  
                                                                                   
                                                                              
                                                            
  
                                                                          
                                                                                 
                                                     
                                                               
                                                                         
                                                                        
                                                                         
                                                               
                                                                              
  
                                                                                
                                                      
   

export type AttachmentOutcome =
  | { kind: 'ok'; attachment: Attachment }
                                                                                
  | { kind: 'empty' }
                                                           
  | { kind: 'error'; reason: string };

const ATTACHMENT_TYPES = new Set(['text', 'image', 'video', 'audio', 'pdf', 'note']);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

                                                                          
export function isAttachment(v: unknown): v is Attachment {
  if (!isRecord(v)) return false;
  if (typeof v.type !== 'string' || !ATTACHMENT_TYPES.has(v.type)) return false;
  if (typeof v.name !== 'string' || !v.name) return false;
  if (typeof v.size !== 'number' || !Number.isFinite(v.size)) return false;
  return true;
}

function bytes(n: number): string {
  if (!Number.isFinite(n) || n < 0) return `${n}`;
  if (n < 1024) return `${n} B`;
  const mb = n / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(n / 1024)} KB`;
}

   
                                                                              
                                                                                
                                                                                    
   
function describeFailure(payload: Record<string, unknown>, raw: string): string {
  const num = (...keys: string[]): number | null => {
    for (const k of keys) {
      const v = payload[k];
      if (typeof v === 'number' && Number.isFinite(v)) return v;
    }
    return null;
  };
  let actual = num('size', 'bytes', 'actual', 'length');
  let limit = num('limit', 'max', 'cap', 'maxBytes', 'limitBytes');
                                                                     
  if (actual === null || limit === null) {
    const m = raw.match(/(\d{3,})\s*bytes?\s*>\s*(\d{3,})/);
    if (m) {
      if (actual === null) actual = Number(m[1]);
      if (limit === null) limit = Number(m[2]);
    }
  }
  if (actual !== null && limit !== null) {
    return `Image too large to attach — ${bytes(actual)} exceeds the ${bytes(limit)} clipboard limit. Save it to a file and attach the file instead.`;
  }
  return raw || 'Could not read that attachment.';
}

                                                                            
function failureMessage(v: Record<string, unknown>): string | null {
  for (const k of ['error', 'reason', 'message', 'detail']) {
    const m = v[k];
    if (typeof m === 'string' && m) return m;
                                                    
    if (isRecord(m) && typeof m.message === 'string' && m.message) return m.message;
  }
  if (v.error === true) return 'Could not read that attachment.';
  return null;
}

   
                                                                               
                                            
   
export function readAttachmentOutcome(res: unknown): AttachmentOutcome {
  if (res === null || res === undefined) return { kind: 'empty' };
  if (!isRecord(res)) return { kind: 'error', reason: 'Could not read that attachment.' };

                                            
  if (typeof res.ok === 'boolean') {
    if (res.ok) {
      const inner = isRecord(res.attachment) ? res.attachment : isRecord(res.value) ? res.value : res;
      if (isAttachment(inner)) return { kind: 'ok', attachment: inner };
      return { kind: 'error', reason: 'Attachment came back in an unexpected shape.' };
    }
    const raw = failureMessage(res) || 'Could not read that attachment.';
    return { kind: 'error', reason: describeFailure(res, raw) };
  }

                                                                                
                                                                               
                                                                        
  const raw = failureMessage(res);
  if (raw !== null) {
    return { kind: 'error', reason: describeFailure(res, raw) };
  }

  if (isAttachment(res)) return { kind: 'ok', attachment: res };
  return { kind: 'error', reason: 'Attachment came back in an unexpected shape.' };
}

   
                                                                        
                                                             
   
export function attachmentOrReason(res: unknown): { attachment: Attachment | null; reason: string | null } {
  const out = readAttachmentOutcome(res);
  if (out.kind === 'ok') return { attachment: out.attachment, reason: null };
  if (out.kind === 'empty') return { attachment: null, reason: null };
  return { attachment: null, reason: out.reason };
}
