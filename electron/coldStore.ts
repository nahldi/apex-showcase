import fs from 'node:fs';
import path from 'node:path';

type ColdStoreResolution = { root: string; isFallback: boolean };

                                                                            
                                                                           
                                                                               
const stickyByUserData = new Map<string, ColdStoreResolution>();
const readRootsByPrimary = new Map<string, string[]>();

function uniqueRoots(roots: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const root of roots) {
    const resolved = path.resolve(root);
    const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(resolved);
  }
  return out;
}

function remember(userDataDir: string, result: ColdStoreResolution, readRoots: string[]): ColdStoreResolution {
  const userKey = path.resolve(userDataDir);
  const stable = { ...result, root: path.resolve(result.root) };
  stickyByUserData.set(userKey, stable);
  readRootsByPrimary.set(stable.root, uniqueRoots([stable.root, ...readRoots]));
  return stable;
}

                                                                              
export function getColdStoreReadRoots(primaryRoot: string): string[] {
  const root = path.resolve(primaryRoot);
  return [...(readRootsByPrimary.get(root) || [root])];
}

                                                                                  
                                                                                  
                                                                                  
                                                                                   
                                                               
                                                                                
                                                                                 
  
                                
                                                                           
                                                             
                                                                                          
export function resolveColdStoreRoot(
  userDataDir: string,
  configured?: string | null,
): { root: string; isFallback: boolean } {
  const userRoot = path.resolve(userDataDir);
  const sticky = stickyByUserData.get(userRoot);
  if (sticky) return { ...sticky };
  const want = (configured || '').trim();
  if (!want) return remember(userRoot, { root: userRoot, isFallback: false }, []);
  const configuredRoot = path.resolve(want);
  try {
    fs.mkdirSync(configuredRoot, { recursive: true });
                                                                                
                                                                             
    const probe = path.join(configuredRoot, `.apex-write-probe-${process.pid}`);
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return remember(userRoot, { root: configuredRoot, isFallback: false }, [userRoot]);
  } catch {
    return remember(userRoot, { root: userRoot, isFallback: true }, [configuredRoot]);
  }
}
