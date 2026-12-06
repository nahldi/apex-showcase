                                                                                     
                                                                                 
                                                                                   
                                                                                     
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const mod = readFileSync(path.join(root, 'electron/sessionStore.ts'), 'utf8').replace(/\r\n/g, '\n');
const sync = readFileSync(path.join(root, 'electron/sync.ts'), 'utf8').replace(/\r\n/g, '\n');
const sessions = readFileSync(path.join(root, 'src/stores/sessions.ts'), 'utf8').replace(/\r\n/g, '\n');
const fails = [];
let mutationsProven = 0;
const need = (cond, m) => { if (!cond) fails.push(m); };

function section(src, startMarker, endMarker) {
  const start = src.indexOf(startMarker);
  if (start < 0) return '';
  const end = src.indexOf(endMarker, start + startMarker.length);
  return src.slice(start, end < 0 ? src.length : end);
}

function mutateSection(src, startMarker, endMarker, mutate) {
  const start = src.indexOf(startMarker);
  if (start < 0) return src;
  const end = src.indexOf(endMarker, start + startMarker.length);
  const stop = end < 0 ? src.length : end;
  return src.slice(0, start) + mutate(src.slice(start, stop)) + src.slice(stop);
}

function proveMutation(label, src, mutate, assertion) {
  const mutant = mutate(src);
  if (mutant === src) {
    fails.push(`${label}: mutation was a no-op`);
  } else if (assertion(mutant)) {
    fails.push(`${label}: mutation did not trip the assertion`);
  } else {
    mutationsProven++;
  }
}

                                                                                       
need(/export function splitStore/.test(mod) && /export function hydrateStore/.test(mod), 'sessionStore must export pure splitStore + hydrateStore');
need(/export class SessionMessageStore/.test(mod), 'sessionStore must export SessionMessageStore');
need(/fs\.fsyncSync\(fd\)/.test(mod) && /fs\.renameSync\(tmp, f\)/.test(mod), 'JSONL writes must be atomic (fsync + rename)');
need(/torn trailing line/.test(mod), 'reader must tolerate a torn trailing line');
need(/isSafeId/.test(mod), 'session ids must be path-traversal guarded');

                                                                                 
need(/new SessionMessageStore\(userDataDir\)/.test(main), 'the session message store must live on userDataDir (fast drive), not the cold store');
need(/function readWholeStoreCompat\(\)/.test(main) && /hydrateStore\(idx, \(id\) => sessionStore\.read\(id\)\)/.test(main), 'readWholeStoreCompat must hydrate messages from JSONL');
need(/function readSessionMessages\(id: string\)/.test(main), 'main must expose readSessionMessages');

                                                                               
need(/function migrateStoreToSessionJsonl\(\)/.test(main), 'a one-time migration must exist');
need(/store\.json\.legacy/.test(main), 'migration must keep a reversible store.json.legacy backup');
need(/round-trip mismatch; store\.json left inline/.test(main), 'migration must verify each session round-trips BEFORE rewriting store.json (never lose messages)');
need(/migrateStoreToSessionJsonl\(\);/.test(main), 'the migration must run at boot');
const migrationCall = main.indexOf('\nmigrateStoreToSessionJsonl();');
const atomicWriteState = main.indexOf('let __atomicWriteSeq = 0;');
const writeJsonDefinition = main.indexOf('function writeJson(file: string, data: unknown, compact = false): void {');
const sessionStoreClientInit = main.indexOf('const sessionStoreClient = new SessionMessageStoreClient(userDataDir);');
need(
  migrationCall > atomicWriteState && migrationCall > writeJsonDefinition,
  'migration must run only after its atomic write state is initialized',
);
need(
  sessionStoreClientInit > migrationCall,
  'the live session-store client must initialize only after the one-time migration',
);

                                                                                  
need(/store:get'[\s\S]{0,260}?rehydrateBlobsForRead\(windowSessionsForRenderer\(\s*applyLivePermissionAuthoritiesToStore\(await readWholeStoreCompatAsync\(\)\)/.test(main), 'store:get must hydrate JSONL, apply live authority, window messages, and rehydrate blobs');
need(/const \{ index, messagesById \} = splitStore\(stripped\)/.test(main), 'store:set must split messages out of the index');
const hasAwaitedWindowedWrite = (src) => /if \(!await sessionStoreClient\.writeWindowed\(id, ws, msgs\)\) throw/.test(src);
const hasAwaitedFullWrite = (src) => /else if \(!await sessionStoreClient\.write\(id, msgs\)\) \{\s*throw/.test(src);
const hasAwaitedRemove = (src) => /await sessionStoreClient\.remove\(id\)/.test(src);
need(hasAwaitedWindowedWrite(main), 'store:set must await and reject a failed windowed JSONL write');
need(hasAwaitedFullWrite(main), 'store:set must await and reject a failed full JSONL write');
need(/writeJson\(storeFile, index, true\)/.test(main), 'store:set must write the metadata-only index to store.json');
need(hasAwaitedRemove(main), "store:set must await removal of a deleted session's JSONL");
proveMutation(
  'store:set awaited windowed persistence',
  main,
  (src) => src.replace('await sessionStoreClient.writeWindowed(id, ws, msgs)', 'sessionStoreClient.writeWindowed(id, ws, msgs)'),
  hasAwaitedWindowedWrite,
);
proveMutation(
  'store:set awaited full persistence',
  main,
  (src) => src.replace('await sessionStoreClient.write(id, msgs)', 'sessionStoreClient.write(id, msgs)'),
  hasAwaitedFullWrite,
);
proveMutation(
  'store:set awaited deletion',
  main,
  (src) => src.replace('await sessionStoreClient.remove(id)', 'sessionStoreClient.remove(id)'),
  hasAwaitedRemove,
);

                                                              
need(/privacyOff[\s\S]{0,400}delete \(filtered as any\)\.sessions/.test(main), 'privacy-off must drop sessions from the index and write no JSONL');

                                                                        
need(/for \(const id of sessionStore\.listIds\(\)\) \{[\s\S]{0,800}?complete = false;[\s\S]{0,400}?scanMsgs\(\[JSON\.parse\(ln\)\]\)/.test(main), 'collectUsedBlobIds must STRICTLY scan every on-disk session JSONL (fail-closed on a bad read), not just the index');
need(/function collectUsedBlobIds\(\): \{ used: Set<string>; complete: boolean \}/.test(main), 'collectUsedBlobIds must report scan completeness so GC can fail closed');

                                                                          
need(/sessionStore\.prune\(keepIds\)/.test(main), 'the janitor must prune orphan session message files');
                                                                                      
                                                                                   
                                                                     
need(/sessionIdsInRecentBackups\(storeBackupDir\)/.test(main), 'the janitor prune must spare sessions present in recent store-backups (sessionIdsInRecentBackups)');

                                  
need(/ROOT_DIRS = \['memory', 'files', 'blobs', 'sessions'\]/.test(sync), 'encrypted sync must include the sessions/ dir');

                                                                                     
                                                                                     
                                                    
const captureRecentEpisodesHydrates = (src) => {
  const body = section(
    src,
    'function captureRecentEpisodes(): void {',
    '\n}\n\n// A completed turn',
  );
  return (
    body.includes('.slice(0, CONTINUITY_TICK_MAX_HYDRATES)')
    && /const messages = Array\.isArray\(s\.messages\) \? s\.messages : readSessionMessages\(String\(s\.id\)\)/.test(body)
    && body.includes('const session = { ...s, messages };')
    && body.includes("autoCaptureEpisode(session as any, 'turn-end')")
    && !body.includes('readWholeStoreCompat(')
  );
};
need(captureRecentEpisodesHydrates(main), 'captureRecentEpisodes must hydrate each bounded recent candidate');
proveMutation(
  'captureRecentEpisodes targeted JSONL hydration',
  main,
  (src) => mutateSection(
    src,
    'function captureRecentEpisodes(): void {',
    '\n}\n\n// A completed turn',
    (body) => body.replace('readSessionMessages(String(s.id))', '[]'),
  ),
  captureRecentEpisodesHydrates,
);
proveMutation(
  'captureRecentEpisodes bounded candidate set',
  main,
  (src) => mutateSection(
    src,
    'function captureRecentEpisodes(): void {',
    '\n}\n\n// A completed turn',
    (body) => body.replace('.slice(0, CONTINUITY_TICK_MAX_HYDRATES)', ''),
  ),
  captureRecentEpisodesHydrates,
);
proveMutation(
  'captureRecentEpisodes hydrated record',
  main,
  (src) => mutateSection(
    src,
    'function captureRecentEpisodes(): void {',
    '\n}\n\n// A completed turn',
    (body) => body.replace('const session = { ...s, messages };', 'const session = s;'),
  ),
  captureRecentEpisodesHydrates,
);

const removeMessagesAfterHydrates = (src) => {
  const body = section(src, '  async removeMessagesAfter(sessionId, messageId) {', '\n  addMessage(');
  const hydrateAt = body.indexOf('await get().ensureFullHistory(sessionId);');
  const mutateAt = body.indexOf('set((s) =>');
  return (
    hydrateAt >= 0
    && mutateAt > hydrateAt
    && /catch \{\s*return false;\s*\}/.test(body)
  );
};
need(removeMessagesAfterHydrates(sessions), 'removeMessagesAfter must hydrate before truncating the transcript');
proveMutation(
  'removeMessagesAfter full-history barrier',
  sessions,
  (src) => mutateSection(
    src,
    '  async removeMessagesAfter(sessionId, messageId) {',
    '\n  addMessage(',
    (body) => body.replace('await get().ensureFullHistory(sessionId);', 'void sessionId;'),
  ),
  removeMessagesAfterHydrates,
);
proveMutation(
  'removeMessagesAfter hydration failure closes the mutation',
  sessions,
  (src) => mutateSection(
    src,
    '  async removeMessagesAfter(sessionId, messageId) {',
    '\n  addMessage(',
    (body) => body.replace('return false;', 'throw new Error();'),
  ),
  removeMessagesAfterHydrates,
);
need(/session_search'[\s\S]{0,400}readWholeStoreCompat/.test(main), 'session_search must hydrate messages');
need(/S5: hydrate messages from JSONL[\s\S]{0,120}readWholeStoreCompat/.test(main), 'before-quit episode sweep must hydrate messages');

if (fails.length) {
  console.error('check-session-jsonl: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log(`check-session-jsonl: OK (${mutationsProven} mutation self-tests)`);
