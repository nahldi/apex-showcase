                                                                           
                                                                           
                                                                               
                                                              



import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const store = rd('electron/sessionStore.ts');
const client = rd('electron/sessionStoreClient.ts');
const main = rd('electron/main.ts');
const sessions = rd('src/stores/sessions.ts');
const chat = rd('src/components/ChatPane.tsx');
const app = rd('src/App.tsx');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

need(/readTail\(id: string, n: number\): \{ messages: any\[\]; total: number; startIndex: number \}/.test(store),
  'SessionMessageStore must expose readTail(id, n) returning { messages, total, startIndex }');
need(/const start = total - Math\.floor\(n\);/.test(store),
  'readTail must compute the absolute startIndex (total - n)');
need(/if \(!Number\.isFinite\(n\) \|\| n <= 0 \|\| n >= total\) return \{ messages: all, total, startIndex: 0 \}/.test(store),
  'readTail must return the whole set (startIndex 0) when n is non-positive or >= total');
need(/readRange\(id: string, start: number, count: number\): any\[\]/.test(store),
  'SessionMessageStore must expose readRange(id, start, count) for scroll-up hydration');
need(/return all\.slice\(s, s \+ Math\.floor\(count\)\);/.test(store),
  'readRange must slice [start, start+count) with clamped bounds');
                                                                                
need(/readTail\(id: string[\s\S]*?const all = this\.read\(id\);/.test(store),
  'readTail must read via this.read (torn-line tolerant)');
need(/readRange\(id: string[\s\S]*?const all = this\.read\(id\);/.test(store),
  'readRange must read via this.read (torn-line tolerant)');

                                                                               
                                                                                   
need(/writeWindowed\(id: string, windowStart: number, tailMessages: any\[\]\): boolean/.test(store),
  'sessionStore must expose writeWindowed(id, windowStart, tailMessages)');
need(/if \(!Number\.isFinite\(windowStart\) \|\| windowStart <= 0\) return this\.write\(id, tail\);/.test(store),
  'writeWindowed must full-rewrite when windowStart <= 0');
need(/if \(existing\.length < ws\) \{[\s\S]*?return false; \/\/ keep disk as-is/.test(store),
  'writeWindowed must REFUSE (keep disk) when windowStart exceeds on-disk length (no loss)');
need(/return this\.write\(id, existing\.slice\(0, ws\)\.concat\(tail\)\);/.test(store),
  'writeWindowed must splice on-disk prefix [0, windowStart) + incoming tail');

                                                                                             
need(/const MESSAGE_WINDOW_CAP = \d+;/.test(main), 'main must define MESSAGE_WINDOW_CAP');
need(/function windowSessionsForRenderer/.test(main), 'main must define windowSessionsForRenderer');
need(/if \(Number\.isFinite\(s\.msgWindowStart\) && s\.msgWindowStart > 0\) return s;/.test(main),
  'windowSessionsForRenderer must be idempotent (pass through an already-windowed session)');
need(/store:get'[\s\S]{0,260}windowSessionsForRenderer\(\s*applyLivePermissionAuthoritiesToStore\(await readWholeStoreCompatAsync\(\)\)/.test(main),
  'store:get must window the cold-boot read');
need(/store:getSessions[\s\S]*?windowSessionsForRenderer\(\{ sessions: picked \}/.test(main),
  'store:getSessions must window the fetched sessions');

function asyncPersistenceFailures(mainSource, clientSource) {
  const errors = [];
  const clientWrite = /write\(id: string, messages: any\[\]\): Promise<boolean> \{[\s\S]{0,180}?Promise\.resolve\(false\)/.test(clientSource);
  const clientWindowedWrite = /writeWindowed\(id: string, windowStart: number, tailMessages: any\[\]\): Promise<boolean> \{[\s\S]{0,260}?Promise\.resolve\(false\)/.test(clientSource);
  const failClosedDispatch = /if \(ws\) \{[\s\S]{0,180}?if \(!await sessionStoreClient\.writeWindowed\(id, ws, msgs\)\) throw new Error\(`session \$\{id\} windowed message persistence failed`\);[\s\S]{0,120}?\} else if \(!await sessionStoreClient\.write\(id, msgs\)\) \{[\s\S]{0,120}?throw new Error\(`session \$\{id\} message persistence failed`\);/.test(mainSource);
  if (!clientWrite) errors.push('sessionStoreClient.write must return Promise<boolean> and fail closed for an unsafe id');
  if (!clientWindowedWrite) errors.push('sessionStoreClient.writeWindowed must return Promise<boolean> and fail closed for an unsafe id');
  if (!failClosedDispatch) errors.push('store:set must await and fail closed on async writeWindowed/write results');
  return errors;
}
fails.push(...asyncPersistenceFailures(main, client));
need(/delete s\.msgTotal; delete s\.msgWindowStart;/.test(main),
  'store:set must strip runtime window markers from the persisted index');
need(/ipcMain\.handle\('store:hydrateOlder'/.test(main), 'main must expose store:hydrateOlder IPC');
need(/ipcMain\.handle\('store:getFullMessages'/.test(main), 'main must expose store:getFullMessages IPC');

                                                                              
                                                                           
need(/async hydrateOlderMessages\(id, count\)/.test(sessions), 'store must implement hydrateOlderMessages');
need(/async ensureFullHistory\(id\)/.test(sessions), 'store must implement ensureFullHistory');
need(/mergeHydratedMessageRange\(/.test(sessions),
  'hydrateOlderMessages must merge stale ranges through the idempotent range helper');
need(/currentStart <= responseStart \|\| currentStart > responseBefore/.test(sessions),
  'stale range merge must never move msgWindowStart forward');
const setActiveBody = sessions.slice(sessions.indexOf('  setActive(id) {'), sessions.indexOf('  deleteSession(id) {'));
const executableSetActive = setActiveBody.replace(/^\s*\/\/.*$/gm, '');
need(!/ensureFullHistory\(/.test(executableSetActive),
  'setActive must keep the resident tail bounded instead of hydrating the whole transcript');

                                                                        
const compactExecutor = chat.slice(chat.indexOf('async function onCompact'), chat.indexOf('function expandSessionMentions'));
const ensureHistoryAt = compactExecutor.indexOf('await useSessions.getState().ensureFullHistory(s.id)');
const readMessagesAt = compactExecutor.indexOf("const msgs = (useSessions.getState().sessions.find((x) => x.id === s.id) || s).messages || []", ensureHistoryAt);
need(ensureHistoryAt >= 0 && readMessagesAt > ensureHistoryAt,
  'compaction must await ensureFullHistory before reading messages');
need(/if \(!findOpen\) return;[\s\S]{0,180}?try \{ await useSessions\.getState\(\)\.ensureFullHistory\(id\); \} catch \{\}/.test(chat),
  'find must await ensureFullHistory when the find bar opens');
need(/async forkSession\(id\) \{[\s\S]{0,180}?await get\(\)\.ensureFullHistory\(id\)/.test(sessions),
  'forkSession must own and await full-history hydration');
need(/async forkSessionFromMessage\(id, messageId\) \{[\s\S]{0,180}?await get\(\)\.ensureFullHistory\(id\)/.test(sessions),
  'forkSessionFromMessage must own and await full-history hydration');
need((sessions.match(/!!forkState\.streamingSessions\[id\]/g) || []).length >= 2
  && (sessions.match(/\(src\.messages \|\| \[\]\)\.some\(\(message\) => message\.streaming\)/g) || []).length >= 2,
  'full forks and message branches must fail closed while the source turn is streaming');
need(/void useSessions\.getState\(\)\.forkSession\(id\);/.test(app),
  'fork-session keybind must call the self-hydrating fork action');
need(/msgWindowStart: 0,[\s\S]{0,80}?msgTotal: cloneMessages\.length/.test(sessions),
  'forked and branched sessions must be marked fully resident');
const forkBodies = [...sessions.matchAll(/const fork: Session = \{[\s\S]*?\n    \} as Session;[\s\S]{0,260}?delete \(fork as any\)\[SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD\];/g)];
need(forkBodies.length === 2,
  'both full fork and branch must explicitly remove staged queued attachments');
need(forkBodies.every((match) => /draft: '',[\s\S]{0,80}?queued: \[\]/.test(match[0])),
  'forks must start with empty draft and text queue');
need(forkBodies.every((match) => /delete \(fork as any\)\[SESSION_QUEUE_ENTRIES_FIELD\]/.test(match[0])),
  'forks must remove inherited durable queue ids');
need(forkBodies.every((match) => /delete \(fork as any\)\[SESSION_QUEUE_TOMBSTONES_FIELD\]/.test(match[0])),
  'forks must remove inherited queue-removal tombstones');
need(forkBodies.every((match) => /delete \(fork as any\)\[SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD\]/.test(match[0])),
  'forks must remove inherited attachment-removal tombstones');
                                                                    
need(sessions.includes('const localFuller = localStart < incomingStart')
  && sessions.includes('(localStart === incomingStart && localEnd > incomingEnd)'),
  'peer-merge must preserve an earlier local window even when shifted windows have equal lengths');
need(sessions.includes('if (keepLocalTranscript && !protectLocalStreaming)')
  && sessions.includes('if (incomingTranscriptAuthoritative)')
  && sessions.includes('merged = mergePeerTranscriptTail(merged, incoming, true)'),
  'peer-merge must splice only an authoritative newer peer tail into the preserved prefix');

                                                                              
                                                                                  
                                                      
function extractFunction(source, name) {
  const sourceFile = ts.createSourceFile('guard.ts', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  let found = null;
  sourceFile.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(sourceFile);
  });
  if (!found) throw new Error(`${name} not found`);
  return found;
}

try {
  const helperTs = extractFunction(sessions, 'mergeHydratedMessageRange');
  const helperJs = ts.transpileModule(helperTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const helperMod = await import(`data:text/javascript;base64,${Buffer.from(helperJs).toString('base64')}`);
  const merge = helperMod.mergeHydratedMessageRange;
  const tail = Array.from({ length: 20 }, (_, i) => ({ id: `m${100 + i}` }));
  const partial = Array.from({ length: 20 }, (_, i) => ({ id: `m${80 + i}` }));
  const full = Array.from({ length: 100 }, (_, i) => ({ id: `m${i}` }));

  const fullFirst = merge(tail, 100, full, 0, 100);
  const staleAfterFull = merge(fullFirst.messages, fullFirst.start, partial, 80, 100);
  need(staleAfterFull.start === 0, 'late partial response regressed msgWindowStart after full hydrate');
  need(new Set(staleAfterFull.messages.map((m) => m.id)).size === 120 && staleAfterFull.messages.length === 120,
    'late partial response duplicated messages after full hydrate');

  const partialFirst = merge(tail, 100, partial, 80, 100);
  const fullAfterPartial = merge(partialFirst.messages, partialFirst.start, full, 0, 100);
  need(fullAfterPartial.start === 0, 'full response did not finish a prior partial hydrate');
  need(new Set(fullAfterPartial.messages.map((m) => m.id)).size === 120 && fullAfterPartial.messages.length === 120,
    'partial then full response produced duplicate messages');

  const short = merge(tail, 100, partial.slice(0, 5), 0, 100);
  need(short.start === 100 && short.messages.length === tail.length,
    'short non-contiguous response must fail closed without changing the window');

  const duplicatePrefix = partial.map((message) => ({ ...message }));
  duplicatePrefix[duplicatePrefix.length - 1] = { ...tail[0] };
  const duplicate = merge(tail, 100, duplicatePrefix, 80, 100);
  need(duplicate.start === 100 && duplicate.messages.length === tail.length,
    'a duplicate resident id in a claimed prefix must not lower msgWindowStart and create a hole');
} catch (error) {
  fails.push(`merge helper runtime check failed: ${error instanceof Error ? error.message : String(error)}`);
}

function asyncPersistenceMutationMustFail(label, mutateMain, mutateClient = (value) => value) {
  const changedMain = mutateMain(main);
  const changedClient = mutateClient(client);
  need(changedMain !== main || changedClient !== client, 'mutation anchor stale: ' + label);
  if (changedMain !== main || changedClient !== client) {
    need(asyncPersistenceFailures(changedMain, changedClient).length > 0,
      'mutation escaped async persistence guard: ' + label);
  }
}

asyncPersistenceMutationMustFail(
  'windowed write is no longer awaited',
  (text) => text.replace(
    'if (!await sessionStoreClient.writeWindowed(id, ws, msgs))',
    'if (!sessionStoreClient.writeWindowed(id, ws, msgs))',
  ),
);
asyncPersistenceMutationMustFail(
  'whole write is no longer awaited',
  (text) => text.replace(
    '} else if (!await sessionStoreClient.write(id, msgs)) {',
    '} else if (!sessionStoreClient.write(id, msgs)) {',
  ),
);
asyncPersistenceMutationMustFail(
  'client write accepts an unsafe id',
  (text) => text,
  (text) => text.replace(
    "return this.isSafeId(id) ? this.enqueue<boolean>('write', { id, messages }, id) : Promise.resolve(false);",
    "return this.isSafeId(id) ? this.enqueue<boolean>('write', { id, messages }, id) : Promise.resolve(true);",
  ),
);
asyncPersistenceMutationMustFail(
  'client windowed write accepts an unsafe id',
  (text) => text,
  (text) => text.replace(
    "? this.enqueue<boolean>('writeWindowed', { id, windowStart, tailMessages }, id)\n      : Promise.resolve(false);",
    "? this.enqueue<boolean>('writeWindowed', { id, windowStart, tailMessages }, id)\n      : Promise.resolve(true);",
  ),
);

if (fails.length) {
  console.error('check-message-window: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-message-window: OK');
