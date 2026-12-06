import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

                                                                                
                                                                                 
                                                                                 
                                                    
export function writeAllSync(
  fd: number,
  payload: string | Buffer,
  position: number | null = 0,
): number {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  let written = 0;
  while (written < data.length) {
    const count = fs.writeSync(
      fd,
      data,
      written,
      data.length - written,
      position === null ? null : position + written,
    );
    if (!Number.isInteger(count) || count <= 0) throw new Error('writeSync made no progress');
    written += count;
  }
  return written;
}

                                                                                  
                                                                                
                                                                                  
export function atomicReplaceFileSync(
  file: string,
  payload: string | Buffer,
  options: { mode?: number } = {},
): void {
  const parent = path.dirname(file);
  fs.mkdirSync(parent, { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  let fd: number | undefined;
  try {
    fd = fs.openSync(tmp, 'wx', options.mode);
    writeAllSync(fd, payload);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(tmp, file);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
  }
}
