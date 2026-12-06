import type { Session } from '../types';

export interface WorkspaceGroup {
  key: string;                                                            
  label: string;                                                    
  fullPath: string;                                                        
  sessions: Session[];
}

                                                                               
                                                                          
                                                                            
                                                                            
                                                                                
                                                      
export interface SessionWorkspaceSource {
  workspaceDir?: string | null;
  cwd?: string | null;
  originCwd?: string | null;
}

export function resolveSessionWorkspace(session: SessionWorkspaceSource | null | undefined): string {
  if (!session) return '';
  const raw = [session.workspaceDir, session.cwd, session.originCwd]
    .find((value): value is string => typeof value === 'string' && value.trim().length > 0);
  return raw ? raw.trim() : '';
}

export function normalizeWorkspaceKey(dir?: string | null): string {
  if (!dir) return '';
  return dir.replace(/[\\/]+$/, '').toLowerCase();
}

export function workspaceLabel(dir: string): string {
  if (!dir) return 'No workspace';
  return dir.split(/[\\/]/).filter(Boolean).pop() || dir;
}

                                                                                 
                                                                             
                                                                                
                                                                               
                                                                                          
export function groupSessionsByWorkspaceDir(ordered: Session[]): WorkspaceGroup[] {
  const map = new Map<string, WorkspaceGroup>();
  for (const s of ordered) {
    const dir = resolveSessionWorkspace(s as SessionWorkspaceSource);
    const key = normalizeWorkspaceKey(dir);
    let g = map.get(key);
    if (!g) {
      g = { key, label: workspaceLabel(dir), fullPath: dir, sessions: [] };
      map.set(key, g);
    }
    g.sessions.push(s);
  }
  const groups = [...map.values()];
                                                                            
  return groups.sort((a, b) => (a.key === '' ? 1 : 0) - (b.key === '' ? 1 : 0));
}
