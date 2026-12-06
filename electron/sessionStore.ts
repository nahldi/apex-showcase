import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAllSync } from './durableFs.js';

                                                                                       
                                                                             
                                                                                  
                                                                                     
                                                                                        
                                                                                
                                                                                   
                                                       
  
                  
                                                                                       
                                                                                       
                                                                                       
                                                                                             
                                                                                      
                                                                                     
                                                                                           
                                                              

                                                                                
                                                                                
export function splitStore(store: { sessions?: any[] } & Record<string, any>): {
  index: { sessions: any[] } & Record<string, any>;
  messagesById: Map<string, any[]>;
} {
  const messagesById = new Map<string, any[]>();
  const sessions = (store.sessions || []).map((s) => {
    if (s && typeof s.id === 'string') {
      messagesById.set(s.id, Array.isArray(s.messages) ? s.messages : []);
      const meta = { ...s };
      delete meta.messages;
      return meta;
    }
    return s;
  });
  return { index: { ...store, sessions }, messagesById };
}

                                                                                       
                                                            
                                                                                     
  
                                                                                    
                                                                                       
                                                                                    
                                                                                       
export function hydrateStore(
  index: { sessions?: any[] } & Record<string, any>,
  read: (id: string) => any[],
): { sessions: any[] } & Record<string, any> {
  const sessions = (index.sessions || []).map((s) => {
    if (!s || typeof s.id !== 'string') return s;
    if (Array.isArray(s.messages) && s.messages.length) return s;                          
    return { ...s, messages: read(s.id) };
  });
  return { ...index, sessions };
}

export class SessionMessageStore {
  private dir: string;
                                                                                    
                                                                                     
                                                                                 
                                                                                      
  private committedCounts = new Map<string, number>();
  constructor(userDataDir: string) {
    this.dir = path.join(userDataDir, 'sessions');
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch {}
  }

  get sessionsDir(): string {
    return this.dir;
  }

  private isSafeId(id: unknown): id is string {
                                                                                     
                                            
    return typeof id === 'string' && id.length > 0 && id.length <= 128 && /^[A-Za-z0-9_.-]+$/.test(id);
  }
  private fileFor(id: string): string {
    return path.join(this.dir, id + '.jsonl');
  }
                                                                                              
  private walFile(id: string): string {
    return this.fileFor(id) + '.wal';
  }

  has(id: string): boolean {
    if (!this.isSafeId(id)) return false;
    try { return fs.existsSync(this.fileFor(id)); } catch { return false; }
  }

                                                                              
                                                                                
                                                                              
  byteSize(id: string): number {
    if (!this.isSafeId(id)) return 0;
    let mainBytes = 0;
    let walBytes = 0;
    try { mainBytes = fs.statSync(this.fileFor(id)).size; } catch {}
    try { walBytes = fs.statSync(this.walFile(id)).size; } catch {}
    return mainBytes + walBytes;
  }

                                                                                
                                                                              
  messageCount(id: string): number {
    if (!this.isSafeId(id)) return 0;
    return this.committedCount(id);
  }

                                                                                     
  read(id: string): any[] {
    if (!this.isSafeId(id)) return [];
    let raw = '';
    try { raw = fs.readFileSync(this.fileFor(id), 'utf8'); } catch {                                                    }
                                                                                     
                                                                                       
                                                                                     
    if (!raw) return this.replayJournal(id, []);
    const lines = raw.split('\n');
    const out: any[] = [];
    for (let i = 0; i < lines.length; i++) {
      const ln = lines[i];
      if (!ln.trim()) continue;
      try { out.push(JSON.parse(ln)); }
      catch {
                                                                                          
                                                                                  
        const rest = lines.slice(i + 1).some((l) => l.trim());
        if (rest) console.warn(`[sessionStore] corrupt line ${i} in ${id}.jsonl (kept ${out.length} msgs)`);
        else console.warn(`[sessionStore] dropped torn trailing line in ${id}.jsonl`);
        break;
      }
    }
                                                                                       
                                                                                
    return this.replayJournal(id, out);
  }

                                                                                       
                                                                                          
                                                                                           
                                                                                          
                                                                                            
                                                                                          
                                                                                          
                                                                                              
                                                                                          
  private replayJournal(id: string, out: any[]): any[] {
    let raw: string;
    try { raw = fs.readFileSync(this.walFile(id), 'utf8'); } catch { return out; }                             
    if (!raw) return out;
    const pending = new Map<number, any>();
    for (const ln of raw.split('\n')) {
      if (!ln.trim()) continue;
      try {
        const rec = JSON.parse(ln) as { i?: unknown; m?: unknown };
        if (rec && typeof rec.i === 'number' && Number.isInteger(rec.i) && rec.i >= 0) pending.set(rec.i, rec.m);
      } catch {                                                                           }
    }
    if (!pending.size) return out;
                                                                                  
                               
    let idx = out.length;
    let folded = 0;
    while (pending.has(idx)) { out.push(pending.get(idx)); idx++; folded++; }
    if (folded) console.warn(`[sessionStore] replayed ${folded} WAL entr${folded === 1 ? 'y' : 'ies'} into ${id}.jsonl (main file was short after a crash)`);
    return out;
  }

                                                                                       
                                                                                           
                                                                                          
  private committedCount(id: string): number {
    const cached = this.committedCounts.get(id);
    if (cached !== undefined) return cached;
    const n = this.read(id).length;
    this.committedCounts.set(id, n);
    return n;
  }

                                                                                        
                                                                                           
                                                                                            
                                                                                     
                                                                                           
                                                                                            
                                                            
  private appendJournal(id: string, messages: any[]): void {
    if (!this.isSafeId(id)) return;
    const arr = Array.isArray(messages) ? messages : [];
    const prev = this.committedCount(id);
    if (arr.length <= prev) return;                                       
    const lines: string[] = [];
    for (let i = prev; i < arr.length; i++) lines.push(JSON.stringify({ i, m: arr[i] }));
    if (!lines.length) return;
    try {
      const fd = fs.openSync(this.walFile(id), 'a');
      try { writeAllSync(fd, lines.join('\n') + '\n', null); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    } catch (e) {
      console.warn(`[sessionStore] appendJournal ${id}.wal failed:`, e instanceof Error ? e.message : String(e));
    }
  }

                                                                                        
                                                                                            
                                                                                          
                                                                                        
  private truncateJournalOnCommit(id: string): void {
    if (!this.isSafeId(id)) return;
    const wal = this.walFile(id);
    try {
      if (!fs.existsSync(wal)) return;
      try { fs.renameSync(wal, wal + '.prev'); }
      catch { try { fs.unlinkSync(wal); } catch {              } }
    } catch {                                 }
  }

                                                                                   
                                                                                       
                                                                                        
                                                                                        
                                                                                         
                                                                                        
                                                                                          
  readTail(id: string, n: number): { messages: any[]; total: number; startIndex: number } {
    const all = this.read(id);
    const total = all.length;
    if (!Number.isFinite(n) || n <= 0 || n >= total) return { messages: all, total, startIndex: 0 };
    const start = total - Math.floor(n);
    return { messages: all.slice(start), total, startIndex: start };
  }

                                                                                         
                                                                                     
                                                                                      
  readRange(id: string, start: number, count: number): any[] {
    if (!Number.isFinite(count) || count <= 0) return [];
    const all = this.read(id);
    const s = Math.max(0, Math.floor(start));
    return all.slice(s, s + Math.floor(count));
  }

                                                                                       
                                                                                          
                                                                                           
                                                                                         
                                                                                         
                                                                                            
                                                                      
                                                                                               
                                                                 
                                                                                          
                                                                                           
                                                                               
  writeWindowed(id: string, windowStart: number, tailMessages: any[]): boolean {
    if (!this.isSafeId(id)) return false;
    const tail = Array.isArray(tailMessages) ? tailMessages : [];
    if (!Number.isFinite(windowStart) || windowStart <= 0) return this.write(id, tail);
    const ws = Math.floor(windowStart);
    const existing = this.read(id);
    if (existing.length < ws) {
      console.warn(`[sessionStore] windowed write for ${id}: disk has ${existing.length} < windowStart ${ws}; skipping to avoid loss`);
      return false;                                                   
    }
    return this.write(id, existing.slice(0, ws).concat(tail));
  }

                                                                                        
                                                                                
  write(id: string, messages: any[]): boolean {
    if (!this.isSafeId(id)) return false;
    const f = this.fileFor(id);
    const arr = Array.isArray(messages) ? messages : [];
                                                                                      
                                                                         
    this.appendJournal(id, arr);
    const body = arr.map((m) => JSON.stringify(m)).join('\n');
    const tmp = `${f}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
    try {
      const fd = fs.openSync(tmp, 'wx', 0o600);
      try { writeAllSync(fd, body ? body + '\n' : '', 0); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
      fs.renameSync(tmp, f);
                                                                                   
                                                                  
      this.committedCounts.set(id, arr.length);
      this.truncateJournalOnCommit(id);
      return true;
    } catch (e) {
      try { fs.unlinkSync(tmp); } catch {}
      console.warn(`[sessionStore] write ${id}.jsonl failed:`, e instanceof Error ? e.message : String(e));
      return false;
    }
  }

                                                                    
  remove(id: string): void {
    if (!this.isSafeId(id)) return;
    try { fs.unlinkSync(this.fileFor(id)); } catch {}
                                                                                       
    try { fs.unlinkSync(this.walFile(id)); } catch {}
    try { fs.unlinkSync(this.walFile(id) + '.prev'); } catch {}
    this.committedCounts.delete(id);
  }

                                                                                     
                                                                                          
                                                    
  listIds(): string[] {
    try {
      return fs.readdirSync(this.dir)
        .filter((f) => f.endsWith('.jsonl'))
        .map((f) => f.slice(0, -6));
    } catch { return []; }
  }

                                                                                   
                                                                                     
  prune(liveIds: Set<string>): number {
    let removed = 0;
    for (const id of this.listIds()) {
      if (liveIds.has(id)) continue;
      this.remove(id);
      removed++;
    }
    return removed;
  }
}
