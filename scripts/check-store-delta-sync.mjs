                                                                                   
                                                                                       
                                                                                      
                                                              
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const preload = readFileSync(path.join(root, 'electron/preload.ts'), 'utf8');
const store = readFileSync(path.join(root, 'src/stores/sessions.ts'), 'utf8');
const app = readFileSync(path.join(root, 'src/App.tsx'), 'utf8');
const sideWin = readFileSync(path.join(root, 'src/components/SessionWindow.tsx'), 'utf8');
const fails = [];
const need = (cond, m) => { if (!cond) fails.push(m); };

                                                                                        
need(!/webContents\.send\('store:changed', data\)/.test(main), 'the whole-store store:changed push broadcast must be removed (it was the multi-window amplifier)');
                                                                           
need(/const appWindows = new Set<number>\(\)/.test(main), 'main must maintain an appWindows registry (webContents ids)');
need(/function registerAppWindow\(w: BrowserWindow\)/.test(main), 'main must define registerAppWindow');
need(/registerAppWindow\(win\)/.test(main), 'the main window must register as an app window');
need(/registerAppWindow\(w\); \/\/ S4/.test(main), 'the side (session) window must register as an app window');
need(/for \(const wcId of appWindows\)[\s\S]{0,220}send\('store:sessions-changed', notify\)/.test(main), 'the delta notify must be sent to the appWindows set, not getAllWindows');
                                                        
need(/let storeRev = 0/.test(main) && /storeRev\+\+/.test(main), 'store:set must maintain + bump a monotonic storeRev');
need(/return \{ ok: true, rev: storeRev \}/.test(main), 'store:set must return { ok, rev }');
                                                                         
need(/ipcMain\.handle\('store:getSessions'/.test(main), 'main must expose store:getSessions');
                                                                                            
need(/wantSet\.has\(s\.id\)/.test(main) && /rehydrateBlobsForRead\(\{ sessions: windowed\.sessions \}\)/.test(main), 'store:getSessions must pick only requested ids + rehydrate their blobs');
                                                                                
                                              
need(/lastStoreSnapshot = stripped/.test(main), 'store:set must keep a blob-free lastStoreSnapshot for peer fetches (updated even under incognito)');
                                       
need(/getSessions: \(ids: string\[\]\) => ipcRenderer\.invoke\('store:getSessions', ids\)/.test(preload), 'preload must expose store.getSessions');
need(/onSessionsChanged:/.test(preload) && /ipcRenderer\.on\('store:sessions-changed'/.test(preload), 'preload must expose store.onSessionsChanged');
need(/set: \(data: unknown, meta\?: unknown\) => ipcRenderer\.invoke\('store:set', data, meta\)/.test(preload), 'preload store.set must forward the meta arg');
                                                                                       
need(/const dirtySessionIds = new Set<string>\(\)/.test(store) && /function markSessionDirty/.test(store), 'the store must track dirty session ids');
need(/markSessionDirty\(sessionId\);\s*\n\s*schedulePersist\(true\)/.test(store), 'the streaming mutators must mark their session id dirty');
need(/markSessionRemoved\(id\)/.test(store), 'deleteSession must mark the removed id');
need(/store\.set\(\s*\{ sessions \},\s*\n\s*all \? \{ allDirty: true, removedIds \} : \{ dirtyIds, removedIds \}/.test(store), 'flushPersist must send the dirty/removed ids as meta');
                                                                                   
need(/onSessionsChanged\(\(info: any\) =>/.test(app), 'App must subscribe to onSessionsChanged');
need(/storeLoadBarrierRef\.current = loadBarrier/.test(app)
  && /syncChain: Promise<void> = storeLoadBarrierRef\.current\.catch/.test(app), 'App deltas must wait for initial store hydration');
need(/highestQueuedRev/.test(app) && /processedRev/.test(app) && !/lastRev = info\.rev/.test(app), 'App must not accept a revision before its fetch/merge succeeds');
need(/window\.api\.store\.getSessions\(ids\)/.test(app) && /window\.api\.store\.get\(\)/.test(app), 'App delta fetch must have a whole-store recovery path');
need(/next\.push\(cur\); \/\/ untouched: same ref/.test(app), 'App merge must preserve the ref of an untouched session');
                                                                             
                                                                              
need(/const localStreaming =[\s\S]{0,700}?mergePeerSessionState\(cur, inc, localStreaming\)/.test(app), 'App merge must preserve local live progress through the shared peer merge');
need(/onSessionsChanged\(\(info: any\) =>/.test(sideWin), 'SessionWindow must subscribe to onSessionsChanged');
need(/syncChain: Promise<void> = loadBarrier\.catch/.test(sideWin), 'SessionWindow deltas must wait for initial store hydration');
need(/highestQueuedRev/.test(sideWin) && /processedRev/.test(sideWin) && !/lastRev = info\.rev/.test(sideWin), 'SessionWindow must not accept a revision before fetch/merge succeeds');
need(/window\.api\.store\.getSessions\(ids\)/.test(sideWin) && /window\.api\.store\.get\(\)/.test(sideWin), 'SessionWindow delta fetch must have a whole-store recovery path');
need(/mergePeerSessionState\(current, incoming, localStreaming\)/.test(sideWin), 'SessionWindow must use the shared lossless peer merge');

if (fails.length) {
  console.error('check-store-delta-sync: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-store-delta-sync: OK');
