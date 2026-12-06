                                                                           
                              
  
                                                                      
                                                                    
                                                                        
                                                       


  
                                                                                  
                                 
import fs from 'node:fs';
import path from 'node:path';

                                                                                
export function listStoreBackups(backupDir: string): string[] {
  try {
    return fs.readdirSync(backupDir)
      .filter((f) => /^store\..*\.json$/.test(f))
      .sort();
  } catch { return []; }
}

                                                                     
export function backupSessionCount(file: string): number {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8')) as { sessions?: unknown[] };
    return Array.isArray(j.sessions) ? j.sessions.length : 0;
  } catch { return 0; }
}

   
                                                                           
                                                                                   
                                                          
   
export function backupStoreIndex(storeFile: string, backupDir: string, reason: string, keep = 30): void {
  try {
    if (!fs.existsSync(storeFile)) return;
    fs.mkdirSync(backupDir, { recursive: true });
    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    fs.copyFileSync(storeFile, path.join(backupDir, `store.${ts}.${reason}.json`));
    const routine = listStoreBackups(backupDir).filter((f) => !f.includes('.rescue.'));
    for (const old of routine.slice(0, Math.max(0, routine.length - keep))) {
      try { fs.unlinkSync(path.join(backupDir, old)); } catch {              }
    }
  } catch {                                                    }
}

   
                                                                               
                                                                                  
                                                                                  
                                                                                 
   
export function recoverStoreIfCorrupt(storeFile: string, backupDir: string): string | null {
  try {
    if (fs.existsSync(storeFile)) {
      try { JSON.parse(fs.readFileSync(storeFile, 'utf8')); return null; } catch {                          }
    }
    const baks = listStoreBackups(backupDir);
    for (let i = baks.length - 1; i >= 0; i--) {
      const f = path.join(backupDir, baks[i]);
      if (backupSessionCount(f) > 0) {
        fs.copyFileSync(f, storeFile);
        return baks[i];
      }
    }
  } catch {                               }
  return null;
}

   
                                                                              
                                                                             
                                                                              
   
export function isSuspiciousShrink(prevCount: number, nextCount: number, deletedCount: number): boolean {
  return deletedCount >= 3 || (prevCount >= 5 && nextCount <= Math.floor(prevCount / 2));
}

   
                                                                              
                                                                                   
                                                         
                                                                             
                                                              
   
export function isDegradedWrite(prevCount: number, nextCount: number, prevBytes: number, nextBytes: number): boolean {
  if (isSuspiciousShrink(prevCount, nextCount, Math.max(0, prevCount - nextCount))) return true;
  if (prevBytes > 0 && nextBytes < prevBytes * 0.4) return true;                      
  return false;
}

   
                                                                            
                                                                                  
                                                                                   
                                                                                   
                                                                             
                                                              
   
export function sessionIdsInRecentBackups(backupDir: string, generations = 3): Set<string> {
  const ids = new Set<string>();
  const baks = listStoreBackups(backupDir);
  const recent = baks.slice(-Math.max(1, Math.floor(generations)));
  for (const name of recent) {
    try {
      const j = JSON.parse(fs.readFileSync(path.join(backupDir, name), 'utf8')) as { sessions?: Array<{ id?: unknown }> };
      for (const s of j.sessions || []) if (s && typeof s.id === 'string') ids.add(s.id);
    } catch {                              }
  }
  return ids;
}
