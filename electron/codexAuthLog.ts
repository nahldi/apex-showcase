                                                
  
                                                                         
                                                                            
                                                                             
                                                                              
                                                                            
                       
  
                                  
                                                                      
                                                                         
                                                                          

import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

const MAX_BYTES = 2 * 1024 * 1024;            
const KEEP_BYTES = 1024 * 1024;                                             
const SIZE_CHECK_EVERY = 25;                                                 

let writes = 0;
let cachedPath: string | null = null;

                                                                               
export function codexAuthLogPath(): string {
  if (!cachedPath) {
    try {
      cachedPath = path.join(app.getPath('userData'), 'codex-auth.log');
    } catch {
                                                                               
      return path.join(process.cwd(), 'codex-auth.log');
    }
  }
  return cachedPath;
}

                                                                           
                                                                         
                                                                               
                                                                           
                  
function redactAuthSecrets(s: string): string {
  return s
    .replace(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/g, '[redacted-jwt]')
    .replace(/(bearer|access_token|refresh_token|id_token)(["'=:\s\\]+)[A-Za-z0-9._-]{8,}/gi, '$1$2[redacted]');
}

                                                                              
                                                                         
                                                                         
export function codexAuthLog(event: string, detail?: Record<string, unknown> | string): void {
  try {
    const now = new Date();
    let local = '';
    try {
      local = now.toLocaleString('en-US', {
        timeZone: 'America/Chicago',
        hour12: true,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });
    } catch {
      local = now.toString();
    }
    let extra = '';
    if (typeof detail === 'string' && detail) {
      extra = ' ' + detail;
    } else if (detail && typeof detail === 'object') {
      try {
        extra = ' ' + JSON.stringify(detail);
      } catch {
        extra = ' [unserializable detail]';
      }
    }
    const line = redactAuthSecrets(`[${local} CT | ${now.toISOString()}] ${event}${extra}`.replace(/[\r\n]+/g, ' ')) + '\n';
    const file = codexAuthLogPath();
                                                                             
                                                                              
                                                                          
    try {
      if (writes % SIZE_CHECK_EVERY === 0 && fs.existsSync(file)) {
        const st = fs.statSync(file);
        if (st.size > MAX_BYTES) {
          const tail = fs.readFileSync(file, 'utf8').slice(-KEEP_BYTES);
                                                                   
          const nl = tail.indexOf('\n');
          fs.writeFileSync(file, `[rotated: oldest entries truncated]\n${nl >= 0 ? tail.slice(nl + 1) : tail}`);
        }
      }
    } catch {                   }
    writes++;
    fs.appendFileSync(file, line);
  } catch {                                           }
}
