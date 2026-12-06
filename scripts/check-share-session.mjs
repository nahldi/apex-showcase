                                                                              
                                                                           
                                                                             
  
                     
                                                         
                                                                           
                                                                          
                                                                 
                                                                              
                                           
                                                                               
                                                                             
                                                                       
                                                                              
                                                                               
                                                
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('FAIL: ' + m); process.exitCode = 1; };
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

                                                                              
{
  const types = read('src/types.ts');
  if (!/sharedContext\?:\s*\{[^}]*fromSessionId:\s*string;[^}]*fromTitle:\s*string;[^}]*msgCount:\s*number;[^}]*live\?:\s*boolean;[^}]*stopped\?:\s*boolean;[^}]*\}/s.test(types))
    fail('types: Message.sharedContext live/stopped carrier missing');
}

                                                                              
{
  const store = read('src/stores/sessions.ts');
  if (!/shareSessionInto:\s*\(sourceId: string, targetId: string\)\s*=>\s*\{\s*ok:\s*boolean;\s*error\?:\s*string\s*\}/.test(store))
    fail('store: shareSessionInto action type missing');
  const at = store.indexOf('shareSessionInto(sourceId, targetId)');
  if (at < 0) { fail('store: shareSessionInto implementation missing'); }
  else {
    const impl = store.slice(at, at + 6500);
    if (!/sourceId === targetId/.test(impl))
      fail('store: shareSessionInto must guard sourceId === targetId');
    if (!/MSG_CAP = 40/.test(impl))
      fail('store: digest must cap at 40 messages (MSG_CAP = 40)');
    if (!/PER_MSG_CAP = 600/.test(impl))
      fail('store: digest must cap each message at ~600 chars (PER_MSG_CAP = 600)');
    if (!/DIGEST_CAP = 12000/.test(impl))
      fail('store: digest must cap the whole digest at ~12000 chars (DIGEST_CAP = 12000)');
    if (!/\[older messages omitted\]/.test(impl))
      fail('store: overflow must be flagged with a leading [older messages omitted] note');
    if (!/kept\.unshift\(lines\[i\]\)/.test(impl))
      fail('store: the total cap must keep the NEWEST messages (walk backwards, unshift)');
    if (!/Shared from session/.test(impl))
      fail('store: digest header # Shared from session "<title>" missing');
    if (!/sharedContext:\s*\{\s*fromSessionId:\s*sourceId,\s*fromTitle,\s*msgCount:\s*kept\.length,\s*live:\s*true\s*\}/.test(impl))
      fail('store: the appended message must carry a live sharedContext marker');
                                                                                
                     
    if (!/get\(\)\.addMessage\(targetId, msg\)/.test(impl))
      fail('store: shareSessionInto must append to the TARGET via get().addMessage(targetId, msg)');
    if (/addMessage\(sourceId/.test(impl))
      fail('store: shareSessionInto must NEVER append to the source session');
  }
}

                                                                              
{
  const lr = read('src/components/LeftRailSessions.tsx');
  if (!/Share with session/.test(lr) || !/Manage shared context/.test(lr))
    fail('LeftRailSessions: share/manage context-menu item missing');
  if (!/setShareFrom\(\{ id: s\.id, title: s\.title \}\)/.test(lr))
    fail('LeftRailSessions: the menu item must open the target picker (setShareFrom)');
  if (!/shareSessionInto\(shareFrom\.id, t\.id\)/.test(lr))
    fail('LeftRailSessions: the picker must call shareSessionInto(shareFrom.id, t.id)');
  if (!/toast\(r\.ok/.test(lr))
    fail('LeftRailSessions: share result must surface via the toast helper (not window.alert)');
}

                                                                              
{
  const cp = read('src/components/ChatPane.tsx');
  if (!/if \(isUser && m\.sharedContext\)/.test(cp))
    fail('ChatPane: must special-case isUser && m.sharedContext (compact chip, not a full bubble)');
  if (!/Shared context from/.test(cp))
    fail('ChatPane: chip label "Shared context from ..." missing');
  if (!/m\.sharedContext\.msgCount/.test(cp))
    fail('ChatPane: chip must show sharedContext.msgCount');
  if (!/a\.m\.sharedContext === b\.m\.sharedContext/.test(cp))
    fail('ChatPane: the MessageRow memo comparator must include m.sharedContext');
}

                                                                                
{
  const sb = read('src/components/SessionsBar.tsx');
  const lr = read('src/components/LeftRailSessions.tsx');
                                                                   
  const at = sb.indexOf('export function shareTargetsFor(');
  if (at < 0) {
    fail('SessionsBar: exported shareTargetsFor helper missing (single source of truth for both pickers)');
  } else {
    const impl = sb.slice(at, at + 1200);
    if (!/!s\.isArchived/.test(impl))
      fail('shareTargetsFor: must reuse the tab bar open-set predicate (!s.isArchived) — no archived/closed sessions in the picker');
    if (!/s\.id !== fromId/.test(impl))
      fail('shareTargetsFor: must exclude the source session (s.id !== fromId)');
    if (!/\(s\.msgTotal \?\? \(s\.messages \|\| \[\]\)\.length\) > 0/.test(impl))
      fail('shareTargetsFor: must exclude never-used empty sessions ((s.msgTotal ?? messages.length) > 0)');
    if (!/lastActivityAt \|\| b\.updatedAt/.test(impl))
      fail('shareTargetsFor: must sort newest activity first');
    if (!/\.slice\(0, 12\)/.test(impl))
      fail('shareTargetsFor: must cap the list at 12');
  }
                                                                               
                                                   
  if (!/shareFrom \? shareTargetsFor\(sessions, shareFrom\.id\)/.test(sb))
    fail('SessionsBar: shareTargets must be built via shareTargetsFor(sessions, shareFrom.id)');
  if (!/shareFrom \? shareTargetsFor\(sessions, shareFrom\.id\)/.test(lr))
    fail('LeftRailSessions: shareTargets must be built via shareTargetsFor(sessions, shareFrom.id)');
  if (!/import \{[^}]*shareTargetsFor[^}]*\} from '\.\/SessionsBar'/.test(lr))
    fail('LeftRailSessions: must import shareTargetsFor from ./SessionsBar (one implementation, not a copy)');
}

if (!process.exitCode)
  console.log('OK: share-with-session invariants (typed sharedContext + capped digest appended to the TARGET + context-menu picker + compact chip render + open-sessions-only picker via shareTargetsFor) hold.');
