                                                          
                                                                                  
                                                                                     
                                                                                   
                                             
                                                                                   
                                                                                    
                                                                           
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'mobile-portal/web/app.js'), 'utf8').replace(/\r\n/g, '\n');
const sw = readFileSync(path.join(root, 'mobile-portal/web/sw.js'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                                                                                 
need(/queuesBySession:\s*\{\}/.test(app), 'state must carry queuesBySession (per-session pending queue)');
need(/function flushQueueFor\(sid\)/.test(app), 'flushQueueFor must exist to deliver a background session\'s queue');
need(/if \(!sid \|\| sid === state\.openId\) return;/.test(app), 'flushQueueFor must no-op for the OPEN session (open path owns it)');
need(/if \(f\.streaming === false && sessionLiveAccepted\) \{[\s\S]{0,180}?flushQueueFor\(f\.sessionId\)/.test(app),
  'an accepted background session turn-end must trigger flushQueueFor');
                                                                       
need(/state\.queuesBySession\[state\.openId\] = state\.queue\.slice\(\)/.test(app), 'the outgoing chat\'s queue must be saved (backToChats + chat-switch), not dropped');
                                                                       
need(/state\.queue = state\.queuesBySession\[id\] \? state\.queuesBySession\[id\]\.slice\(\) : \[\]/.test(app), 'openChat must RESTORE this session\'s queue (not wipe it unconditionally)');
need(!/\n  state\.queue = \[\];\n  \/\/ Scope plan/.test(app), 'the old unconditional openChat queue wipe must be gone');

                                                                                 
need(/_dial\(\)\s*\{/.test(app), 'connect() must be split so a refresh can precede the dial (_dial)');
need(/state\.session\.expires_at\) \? state\.session\.expires_at \* 1000/.test(app), 'connect() must read expires_at to detect a stale token');
need(/expMs - Date\.now\(\) < 60000/.test(app), 'connect() must refresh when the token is expired or within ~60s of expiry');
need(/supabase\.auth\.refreshSession\(\)/.test(app), 'connect() must call refreshSession to mint a fresh token before dialing');
need(/\.finally\(\(\) => \{ this\._refreshing = false; this\._dial\(\); \}\)/.test(app), 'connect() must dial after the refresh settles (success or failure)');

                                               
need(/apex-portal-v9[1-9]|apex-portal-v[1-9]\d\d/.test(sw), 'the service-worker cache must be bumped (>= v91) so the new app.js is fetched');

if (fails.length) {
  console.error('check-mobile-queue-token: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-mobile-queue-token: OK');
