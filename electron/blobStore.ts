import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { writeAllSync } from './durableFs.js';
import { getColdStoreReadRoots } from './coldStore.js';

                                                                                 
                                                                               
                                                                         
                                                                              
                                                                          
                                                                              
                                           
export class BlobStore {
  private dir: string;
  constructor(root: string) {
    this.dir = path.join(root, 'blobs');
    try { fs.mkdirSync(this.dir, { recursive: true }); } catch {}
  }

  get blobsDir(): string {
    return this.dir;
  }

  private fileFor(sha: string): string {
    return path.join(this.dir, sha + '.bin');
  }
  private isSha(s: unknown): s is string {
    return typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
  }

  private readDirs(): string[] {
    return getColdStoreReadRoots(path.dirname(this.dir)).map((root) => path.join(root, 'blobs'));
  }

  private fileMatchesSha(file: string, expectedSha: string): boolean {
    let fd: number | null = null;
    try {
      fd = fs.openSync(file, 'r');
      const hash = crypto.createHash('sha256');
      const chunk = Buffer.allocUnsafe(64 * 1024);
      while (true) {
        const count = fs.readSync(fd, chunk, 0, chunk.length, null);
        if (count === 0) break;
        hash.update(chunk.subarray(0, count));
      }
      return hash.digest('hex') === expectedSha;
    } catch {
      return false;
    } finally {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch {}
      }
    }
  }

  private findReadableFile(sha: string): string | null {
    for (const dir of this.readDirs()) {
      const candidate = path.join(dir, sha + '.bin');
      if (this.fileMatchesSha(candidate, sha)) return candidate;
    }
    return null;
  }

  private touch(file: string): void {
    try {
      const now = new Date();
      fs.utimesSync(file, now, now);
    } catch {}
  }

  has(sha: string): boolean {
    if (!this.isSha(sha)) return false;
    return this.findReadableFile(sha) !== null;
  }

                                                                                  
                                                            
  putBuffer(buf: Buffer): string {
    const sha = crypto.createHash('sha256').update(buf).digest('hex');
    const f = this.fileFor(sha);
    let tmp: string | null = null;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      if (fs.existsSync(f)) {
        if (!this.fileMatchesSha(f, sha)) {
          throw new Error(`BlobStore found invalid existing content for ${sha}`);
        }
                                                                                   
                                                                              
                                                                                  
        this.touch(f);
        return sha;
      }

      tmp = `${f}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      const fd = fs.openSync(tmp, 'wx', 0o600);
      try {
        writeAllSync(fd, buf, 0);
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }

      try {
        fs.renameSync(tmp, f);
        tmp = null;
      } catch (renameError) {
                                                                            
                                                                                   
        if (this.fileMatchesSha(f, sha)) {
          if (tmp) {
            try { fs.unlinkSync(tmp); } catch {}
          }
          tmp = null;
          this.touch(f);
          return sha;
        }
        throw renameError;
      }

      if (!this.fileMatchesSha(f, sha)) {
        throw new Error(`BlobStore could not verify persisted content for ${sha}`);
      }
      return sha;
    } catch (error) {
      if (tmp) {
        try { fs.unlinkSync(tmp); } catch {}
      }
      throw error;
    }
  }

                                                                                     
  putBase64(b64: string): string {
    const raw = b64.startsWith('data:') ? b64.slice(b64.indexOf(',') + 1) : b64;
    return this.putBuffer(Buffer.from(raw, 'base64'));
  }

                                                                    
  getBase64(sha: string): string | null {
    const value = this.getBuffer(sha);
    return value ? value.toString('base64') : null;
  }

  getBuffer(sha: string): Buffer | null {
    if (!this.isSha(sha)) return null;
    for (const dir of this.readDirs()) {
      try {
        const value = fs.readFileSync(path.join(dir, sha + '.bin'));
        const actual = crypto.createHash('sha256').update(value).digest('hex');
        if (actual === sha) return value;
      } catch {}
    }
    return null;
  }

                                                                           
                                                                               
                                                                             
                                                                        
                                                                        
                                                         
                                                                                 
                                                                               
                                                                            
                                                                
  gc(refs: { used: Set<string>; complete: boolean }, graceMs = 0): { removed: number; kept: number; aborted?: boolean } {
    if (!refs || refs.complete !== true || !(refs.used instanceof Set)) {
      return { removed: 0, kept: 0, aborted: true };
    }
    const used = refs.used;
    let removed = 0;
    let kept = 0;
    let entries: string[] = [];
    try {
      entries = fs.readdirSync(this.dir);
    } catch {
      return { removed, kept };
    }
    const now = Date.now();
    for (const e of entries) {
      if (!e.endsWith('.bin')) continue;
      const sha = e.slice(0, -4);
      if (used.has(sha)) {
        kept++;
        continue;
      }
      const full = path.join(this.dir, e);
      if (graceMs > 0) {
        try {
          if (now - fs.statSync(full).mtimeMs < graceMs) { kept++; continue; }
        } catch {                                                   }
      }
      try {
        fs.unlinkSync(full);
        removed++;
      } catch {}
    }
    return { removed, kept };
  }
}
