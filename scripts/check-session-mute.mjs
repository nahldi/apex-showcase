                                                                               
                                                                                  
                                                                                
                         
  
                      
                                                                          
                                                                            
                                                                              
                                                                                
                                                                                 
                                                            
                                                                                  
                                                                 
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

                                                                              
{
  const types = read('src/types.ts');
  if (!/muted\?:\s*boolean/.test(types))
    fail('types: Session.muted?: boolean (the persisted session-mute flag) missing');
  const store = read('src/stores/sessions.ts');
  if (!/setSessionMuted:\s*\(id: string, muted: boolean\)\s*=>\s*void/.test(store))
    fail('store: setSessionMuted action type missing');
  if (!/setSessionMuted\(id, muted\)\s*\{/.test(store))
    fail('store: setSessionMuted implementation missing');
                                                                           
  const impl = store.slice(store.indexOf('setSessionMuted(id, muted)'), store.indexOf('setSessionMuted(id, muted)') + 480);
  if (!/get\(\)\.persist\((?:id)?\)/.test(impl))
    fail('store: setSessionMuted must persist (so the mute survives restart)');
  if (/updatedAt:\s*Date\.now\(\)/.test(impl))
    fail('store: setSessionMuted must NOT bump updatedAt (it is metadata, must not reorder sessions)');
}

                                                                               
{
  const bp = read('src/components/BrowserPane.tsx');
                                                    
  if (!/sessionMutedRef\.current = !!session\?\.muted/.test(bp))
    fail('BrowserPane: must read session.muted into sessionMutedRef (live)');
                                                                          
  if (!/tabMutedByUidRef/.test(bp))
    fail('BrowserPane: tabMutedByUidRef (per-tab manual mute, for restore) missing');
                                        
  if (!/const effectiveMute = \(uid: string\) =>\s*\n?\s*sessionMutedRef\.current \|\| !!tabMutedByUidRef\.current\.get\(uid\)/.test(bp))
    fail('BrowserPane: effectiveMute must combine sessionMutedRef + the per-tab manual mute');
                                                                           
  if (!/for \(const \[uid, wv\] of poolRef\.current\.entries\(\)\)/.test(bp))
    fail('BrowserPane: session-mute must walk poolRef (every tab webview), not just the active one');
  if (!/setAudioMuted\?\.\(effectiveMute\(uid\)\)/.test(bp))
    fail('BrowserPane: the pool walk must apply setAudioMuted(effectiveMute(uid))');
                                                                                     
  if (!/\}, \[session\?\.muted, tabUids, activeUid\]\);/.test(bp))
    fail('BrowserPane: the session-mute enforcement effect must depend on [session?.muted, tabUids, activeUid]');
                                                                                 
                                                                            
  if (!/el\.addEventListener\('dom-ready', handler\)/.test(bp))
    fail('BrowserPane: session-mute must attach a dom-ready enforcer per pool webview (covers tabs that load later)');
  if (!/if \(effectiveMute\(activeUidRef\.current\)\) wv\.setAudioMuted\?\.\(true\)/.test(bp))
    fail('BrowserPane: the per-tab navigation reapply must use effectiveMute (else a muted session goes audible after navigation)');
}

                                                                              
{
  const sb = read('src/components/SessionsBar.tsx');
  if (!/setSessionMuted/.test(sb))
    fail('SessionsBar: setSessionMuted not wired');
  if (!/label:\s*s\.muted \? 'Unmute[^']*' : 'Mute[^']*'/.test(sb))
    fail('SessionsBar: Mute/Unmute context-menu item (label reflects s.muted) missing');
  if (!/onClick:\s*\(\)\s*=>\s*setSessionMuted\(s\.id, !s\.muted\)/.test(sb))
    fail('SessionsBar: the Mute item must call setSessionMuted(s.id, !s.muted)');

                                                                                   
  const lr = read('src/components/LeftRailSessions.tsx');
  if (!/label:\s*s\.muted \? 'Unmute[^']*' : 'Mute[^']*'/.test(lr))
    fail('LeftRailSessions: Mute/Unmute context-menu item missing');
  if (!/onClick:\s*\(\)\s*=>\s*setSessionMuted\(s\.id, !s\.muted\)/.test(lr))
    fail('LeftRailSessions: the Mute item must call setSessionMuted(s.id, !s.muted)');
}

if (!process.exitCode)
  console.log('OK: session-mute invariants (persisted Session.muted + pool-wide setAudioMuted enforcement + reversible per-tab mute + Mute/Unmute menu items) hold.');
