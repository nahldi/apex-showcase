                                                                              
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const app = read('src/App.tsx');
const chat = read('src/components/ChatPane.tsx');
const sessionWindow = read('src/components/SessionWindow.tsx');
const browser = read('src/components/BrowserPane.tsx');
const editor = read('src/components/CodeEditorPane.tsx');
const vantage = read('src/components/vantage/VantageView.tsx');
const sessions = read('src/stores/sessions.ts');
const failures = [];
let mutationsProven = 0;
const need = (condition, message) => { if (!condition) failures.push(message); };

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
  if (mutant === src) failures.push(`${label}: mutation was a no-op`);
  else if (assertion(mutant)) failures.push(`${label}: mutation did not trip the assertion`);
  else mutationsProven++;
}

                                                                               
                                                 
need(/setSessionQueue\(s\.id, \(queue\) => \[\.\.\.queue, prompt\]\)/.test(app), 'routine spawn prompt must enter the durable target queue');
need(/if \(!queueDrain\.hasSender\(s\.id\)\)[\s\S]{0,180}?setBgSenderIds/.test(app), 'routine spawn must bootstrap a sender when chat is hidden');
need(/detail: \{ prompt, sessionId: s\.id, queued: true \}/.test(app), 'routine spawn nudge must carry the new session id');
need(/const timer = window\.setTimeout\([\s\S]{0,400}?cab:routine-auto-send/.test(app), 'routine spawn send must defer until ChatPane can bind');
need(/function onAutoSend[\s\S]{0,900}?if \(!isPrimaryCommandPaneRef\.current\) return;[\s\S]{0,300}?ev\.type === 'cab:routine-auto-send' && !detail\?\.sessionId/.test(chat), 'ChatPane must reject untagged or non-primary routine sends');
need(/ev\.type === 'cab:routine-auto-send' && detail\.queued[\s\S]{0,120}?notifyTurnEnded\(detail\.sessionId\)/.test(chat), 'queued routine nudge must not append the prompt twice');
need(/function onRemoteSteer[\s\S]{0,260}?if \(!isPrimaryCommandPaneRef\.current\) return;/.test(chat), 'remote steer must not fan out across duplicate split leaves');
need(/pendingTimers\.delete\(t\);\s*if \(!isPrimaryCommandPaneRef\.current\) return;/.test(chat), 'deferred remote delivery must recheck primary-pane ownership');
                                                                             
                                                                                
                                                               


need(!/quick\.onPrompt/.test(chat), 'the dead quick.onPrompt subscription must stay removed from ChatPane');
need(/useEffect\(\(\) => \{\s*if \(!isPrimaryCommandPane\) return;[\s\S]{0,180}?cab:focus-chat-input/.test(chat), 'focus-chat command must not fan out to background panes');
need(/useEffect\(\(\) => \{\s*if \(!isPrimaryCommandPane\) return;[\s\S]{0,180}?routine\.onFire/.test(chat), 'untagged routine inject must target only the primary pane');
need(
  /const rollbackToRoundBase = async \(\) => \{[\s\S]{0,900}?await useSessions\.getState\(\)\.resetMessageStream\([\s\S]{0,700}?toolCallCount: roundBase\.toolCallCount/.test(chat)
    && /async resetMessageStream[\s\S]{0,500}?lastActivityAt: nextSessionActivityClock\(x\)[\s\S]{0,1600}?forcePersistNow\(sessionId\)/.test(sessions),
  'destructive stream retry rollback must use the authoritative clocked force-persist transaction',
);
need(/mergePeerSessionState\(cur, inc, localStreaming\)/.test(app), 'main peer sync must use the shared metadata/transcript/queue merge');
need(app.includes('const storeLoadBarrierRef = useRef<Promise<void>>(Promise.resolve())')
  && app.includes('let syncChain: Promise<void> = storeLoadBarrierRef.current.catch(() => {})')
  && app.includes('syncChain = syncChain.then(async () => {'), 'main peer deltas must serialize behind initial hydration in revision order');
need(app.includes('while (!disposed)')
  && app.includes('await window.api.store.getSessions(ids)')
  && app.includes('await window.api.store.get()')
  && app.includes('retry below without advancing the accepted revision'), 'main peer fetch failure must recover without accepting/lossily dropping the revision');
need(/if \(reconciliationIds\.size\)[\s\S]{0,500}?state\.persist\(id\)[\s\S]{0,400}?forcePersistNow/.test(app), 'main peer reconciliation must converge immediately to disk');
need(/let allDirty = info\.allDirty === true[\s\S]{0,3000}?if \(allDirty\)[\s\S]{0,500}?for \(const inc of changed\)/.test(app), 'main window must adopt authoritative allDirty session order');
need(/pinSession\(id, pinned\)[\s\S]{0,260}?updatedAt: nextSessionStructuralClock\(x\)[\s\S]{0,120}?persist\(id\)/.test(read('src/stores/sessions.ts')), 'pin changes need an authoritative metadata clock');
need(/async saveCheckpoint[\s\S]{0,2600}?checkpoints:[\s\S]{0,400}?updatedAt: nextSessionStructuralClock\(x\)[\s\S]{0,300}?persist\(sessionId\)/.test(read('src/stores/sessions.ts')), 'checkpoint creation needs an authoritative metadata clock');
need(/restoreCheckpoint[\s\S]{0,1500}?const restoreAt = nextSessionActivityClock\(x\)[\s\S]{0,260}?lastActivityAt: restoreAt/.test(read('src/stores/sessions.ts')), 'checkpoint restore needs an authoritative transcript clock');
const readBadgeClearsDurably = (src) => {
  const body = section(src, '  setActive(id) {', '\n  deleteSession(');
  return (
    body.includes('if (prev === id && !target?.unreadCount) return;')
    && body.includes('unreadCount: 0,')
    && /unreadUpdatedAt:\s*Math\.max\(Date\.now\(\), Number\(session\.unreadUpdatedAt \|\| 0\) \+ 1\)/.test(body)
    && body.includes('if (clearedUnread) void get().persist(id);')
  );
};
need(readBadgeClearsDurably(sessions), 'read-badge clearing needs a durable field clock');
proveMutation(
  'read badge reselect still clears unread',
  sessions,
  (src) => mutateSection(
    src,
    '  setActive(id) {',
    '\n  deleteSession(',
    (body) => body.replace('if (prev === id && !target?.unreadCount) return;', 'if (prev === id) return;'),
  ),
  readBadgeClearsDurably,
);
proveMutation(
  'read badge field clock advances',
  sessions,
  (src) => mutateSection(
    src,
    '  setActive(id) {',
    '\n  deleteSession(',
    (body) => body.replace(/\s*unreadUpdatedAt:\s*Math\.max\([^\n]+\),/, ''),
  ),
  readBadgeClearsDurably,
);
proveMutation(
  'read badge clearing persists',
  sessions,
  (src) => mutateSection(
    src,
    '  setActive(id) {',
    '\n  deleteSession(',
    (body) => body.replace('if (clearedUnread) void get().persist(id);', ''),
  ),
  readBadgeClearsDurably,
);
need(/const mergeOne = \(current: any, incoming: any\)[\s\S]{0,400}?mergePeerSessionState\(current, incoming, localStreaming\)/.test(sessionWindow), 'side window must merge all changed sessions without losing local live state');
need(/const loadBarrier = Promise\.resolve\(load\(\)\)[\s\S]{0,1000}?let syncChain: Promise<void> = loadBarrier\.catch[\s\S]{0,1800}?syncChain = syncChain\.then\(async \(\) =>/.test(sessionWindow), 'side-window peer deltas must serialize behind initial hydration in revision order');
need(sessionWindow.includes('while (!disposed)')
  && sessionWindow.includes('await window.api.store.getSessions(ids)')
  && sessionWindow.includes('await window.api.store.get()')
  && sessionWindow.includes('retry without accepting this revision'), 'side-window peer fetch failure must recover without dropping the revision');
need(/const removedSet = new Set\(removedIds\)[\s\S]{0,1800}?removedSet\.has\(current\.id\)/.test(sessionWindow), 'side window must apply unrelated removals to its complete local index');
need(/if \(reconciliationIds\.size\)[\s\S]{0,500}?state\.persist\(id\)[\s\S]{0,400}?forcePersistNow/.test(sessionWindow), 'side-window reconciliation must converge to disk');
need(/let allDirty = info\.allDirty === true[\s\S]{0,2800}?if \(allDirty\)[\s\S]{0,500}?for \(const incoming of changed\)/.test(sessionWindow), 'side window must adopt authoritative allDirty session order');
need(/sessions[\s\S]{0,900}?queuedAttachments[\s\S]{0,300}?!queueDrain\.hasSender\(session\.id\)[\s\S]{0,500}?setBgSenderIds/.test(app), 'peer/reloaded queue work must bootstrap a main-renderer sender');

                                                                               
                                                                                
need(/function shouldHandleBrowserEvent[\s\S]{0,650}?return !!mine && mine === activeIdRef\.current;/.test(browser), 'untagged browser events must be active-session scoped');
need(/function onKey\(e: KeyboardEvent\) \{[\s\S]{0,260}?if \(!shouldHandleBrowserEvent\(\)\) return;/.test(browser), 'native browser shortcuts must run in the active overridden browser pane');
need(/e\.stopImmediatePropagation\(\)/.test(browser), 'owned native browser shortcuts must not double-fire through App global bindings');
need(/async function onReaderMode\(e: Event\) \{[\s\S]{0,180}?shouldHandleBrowserEvent/.test(browser), 'reader mode must check pane ownership');
need(/async function onSendSelection\(e: Event\) \{[\s\S]{0,180}?shouldHandleBrowserEvent/.test(browser), 'send selection must check pane ownership');
need(/function onBookmarkCurrent\(e: Event\) \{[\s\S]{0,180}?shouldHandleBrowserEvent/.test(browser), 'bookmark current must check pane ownership');
need(/detail: \{ text: ctx, sessionId: sourceSessionId \}/.test(browser), 'selection prefill must carry its source session');
need(/setSessionDraft\(sourceSessionId, ctx\)/.test(browser), 'selection prefill must persist to its source session draft');
need(/const visiblePrefillPane = isPrimaryCommandPane \|\| !!splitLabel/.test(chat), 'tagged prefill must reach a visible split but not a background sender');
need(/if \(!visiblePrefillPane \|\| toSessionId !== targetId\) return;/.test(chat), 'chat prefill must reject a different target session');
need(/else if \(!isPrimaryCommandPane\)/.test(chat), 'untagged prefill must remain primary-only');

                                                                            
                                                                           
need(/previewPhoneIdsRef = useRef<Set<number>>\(new Set\(\)\)/.test(browser), 'mobile preview must track all coordinated webContents ids');
const mobilePreviewReceiptCoordinator = section(
  browser,
  '// MOBILE_LAYOUT_PREVIEW_RECEIPT_START',
  '// MOBILE_LAYOUT_PREVIEW_RECEIPT_END',
);
need(/for \(const id of ids\)[\s\S]{0,180}?await request\(id, on\)/.test(mobilePreviewReceiptCoordinator)
  && /if \(receipt\.applied\)[\s\S]{0,180}?trackedIds\.(add|delete)\(id\)/.test(mobilePreviewReceiptCoordinator)
  && /Array\.from\(previewPhoneIdsRef\.current\)[\s\S]{0,260}?settleMobileLayoutPreviewTransition/.test(browser),
'mobile preview restore must await every tracked id and retain failed ids for retry');
need(/await restoreMobileLayoutPreview\(id\);[\s\S]{0,220}?settleMobileLayoutPreviewTransition\([\s\S]{0,80}?\[id\]/.test(browser),
  'tab switch must restore the prior UA before awaiting and tracking the new id');
need(/return \(\) => \{\s*restoreMobileLayoutPreview\(\)\.catch\(\(\) => \{\}\);\s*\};/.test(browser),
  'mobile preview must restore all ids on unmount without an unhandled rejection');
need(/function closeTab\(i: number\)[\s\S]{0,140}?phoneView && i === activeTab\) applyMobileLayoutPreview\(false\)/.test(browser), 'mobile preview must restore an active guest before destroying its tab');
need((browser.match(/<PhoneFrame\b/g) || []).length === 1
  && browser.includes('<PhoneFrame active={phoneView}>')
  && !browser.includes('prevPhoneViewRef'), 'mobile preview must keep one stable PhoneFrame subtree');

                                                                          
                                                                                 
need(/const editorScopeKey = `\$\{activeId \|\| ''\}\\u0000\$\{workspace \|\| ''\}`/.test(editor), 'editor scope key must include session and workspace');
need(/const editorScopeGenerationRef = useRef\(0\)/.test(editor), 'editor needs a monotonic generation to reject A-B-A async completions');
need(/editorScopeGenerationRef\.current \+= 1/.test(editor), 'editor scope generation must advance on every transition');
need(/dirtyBuffersByScopeRef = useRef\(new Map/.test(editor), 'editor scope switches must retain bounded dirty buffers instead of dropping unsaved work');
need(/const dirtyTabs = openTabsRef\.current\.filter\(\(tab\) => tab\.dirty\)[\s\S]{0,900}?const saved = dirtyBuffersByScopeRef\.current\.get\(editorScopeKey\)/.test(editor), 'editor must save outgoing dirty tabs and restore only the target scope');
need(/useLayoutEffect\(\(\) => \{[\s\S]*?setTabs\(\[\]\);[\s\S]{0,160}?setActiveTab\(null\);[\s\S]{0,900}?setTabs\(restoredTabs\)/.test(editor), 'editor must invalidate old tabs then restore exact-scope dirty buffers before paint');
need(/rootRefreshGenerationRef\.current \+= 1;[\s\S]{0,1400}?setTree\(\[\]\);[\s\S]{0,400}?setClaudeMdPath\(null\)/.test(editor), 'editor scope switch must invalidate old tree loads and clear old rows before paint');
need(/const generation = \+\+rootRefreshGenerationRef\.current;[\s\S]{0,500}?await window\.api\.workspace\.listDir[\s\S]{0,420}?generation !== rootRefreshGenerationRef\.current[\s\S]{0,120}?setTree\(entries\)/.test(editor), 'old root refresh completion must not replace the current workspace tree');
need(/const reloadScope = editorScopeRef\.current;[\s\S]{0,420}?await window\.api\.workspace\.listDir\(dir[\s\S]{0,420}?editorScopeRef\.current !== reloadScope/.test(editor), 'expanded-directory refresh must be scope guarded');
need(/editorScopeRef\.current !== editorScopeKey \|\| !isPathInsideWorkspace\(activeTab, workspace\)/.test(editor), 'save must reject a stale scope or foreign path');
const saveRejectsStaleCompletion = (src) => {
  const body = section(src, '  async function save() {', '\n  saveRef.current = save;');
  const writeAt = body.indexOf('await window.api.workspace.writeFile(savePath, savedContent)');
  const staleGuardAt = body.indexOf(
    'editorScopeRef.current !== saveScope\n      || editorScopeGenerationRef.current !== saveScopeGeneration',
    writeAt,
  );
  const clearDirtyAt = body.indexOf('setTabs((cur) => cur.map', writeAt);
  return body.includes('const saveScopeGeneration = editorScopeGenerationRef.current;')
    && writeAt >= 0
    && staleGuardAt > writeAt
    && clearDirtyAt > staleGuardAt;
};
need(saveRejectsStaleCompletion(editor), 'save completion must reject a switched or A-B-A editor scope');
proveMutation(
  'save completion generation guard',
  editor,
  (src) => mutateSection(
    src,
    '  async function save() {',
    '\n  saveRef.current = save;',
    (body) => body.replace(
      'editorScopeRef.current !== saveScope\n      || editorScopeGenerationRef.current !== saveScopeGeneration',
      'editorScopeRef.current !== saveScope',
    ),
  ),
  saveRejectsStaleCompletion,
);
need(/t\.path === savePath && t\.content === savedContent \? \{ \.\.\.t, dirty: false \}/.test(editor), 'save must not clear a buffer changed during the write');
need(/if \(!isPathInsideWorkspace\(info\.path, eventWorkspace\)\) return;/.test(editor), 'file edit events must be workspace scoped');
need(/const openScopeGeneration = editorScopeGenerationRef\.current;[\s\S]{0,1800}?editorScopeGenerationRef\.current !== openScopeGeneration[\s\S]{0,180}?!isPathInsideWorkspace\(p, workspaceRef\.current\)/.test(editor), 'async file reads must not land after a switched or A-B-A scope');
need(/const finderScope = editorScopeRef\.current;[\s\S]{0,650}?walkFiles\(finderWorkspace[\s\S]{0,420}?editorScopeRef\.current !== finderScope/.test(editor), 'quick-open results must not land in a different workspace');
need(/const searchScope = editorScopeRef\.current;[\s\S]{0,650}?searchInFiles\(searchWorkspace[\s\S]{0,500}?editorScopeRef\.current !== searchScope/.test(editor), 'search results must not land in a different workspace');
need(/function openSearchMatch[\s\S]{0,500}?matchScopeGeneration[\s\S]{0,500}?editorScopeGenerationRef\.current === matchScopeGeneration[\s\S]{0,200}?activeTabRef\.current === m\.path/.test(editor), 'delayed search jumps must not cross a session/workspace scope');
need(/async function newFile\(\)[\s\S]{0,700}?editorScopeRef\.current !== createScope[\s\S]{0,260}?workspace\.newFile\(createWorkspace/.test(editor), 'new-file prompt must recheck scope before mutating its captured workspace');
need(/async function newFile\(\)[\s\S]{0,1500}?await refreshRoot\(\);[\s\S]{0,300}?editorScopeGenerationRef\.current !== createScopeGeneration[\s\S]{0,200}?openFile\(created\)/.test(editor), 'new-file completion must recheck its original generation after refresh');
const deleteRejectsStaleTreeRows = (src) => {
  const body = section(src, '  async function deleteFile(p: string) {', '\n  // Parent dir of a path');
  const confirmAt = body.indexOf('await askConfirm(');
  const deleteAt = body.indexOf('await window.api.workspace.delete(p)');
  const scopeGuardAt = body.indexOf('editorScopeRef.current !== deleteScope', confirmAt);
  const generationGuardAt = body.indexOf('editorScopeGenerationRef.current !== deleteScopeGeneration', confirmAt);
  const workspaceGuardAt = body.indexOf('workspaceRef.current !== deleteWorkspace', confirmAt);
  const pathGuardAt = body.indexOf('!isPathInsideWorkspace(p, workspaceRef.current)', confirmAt);
  return body.includes('if (!isPathInsideWorkspace(p, deleteWorkspace)) return;')
    && confirmAt >= 0
    && scopeGuardAt > confirmAt && scopeGuardAt < deleteAt
    && generationGuardAt > confirmAt && generationGuardAt < deleteAt
    && workspaceGuardAt > confirmAt && workspaceGuardAt < deleteAt
    && pathGuardAt > confirmAt && pathGuardAt < deleteAt;
};
need(deleteRejectsStaleTreeRows(editor), 'delete must reject stale or foreign tree rows');
proveMutation(
  'delete completion generation guard',
  editor,
  (src) => mutateSection(
    src,
    '  async function deleteFile(p: string) {',
    '\n  // Parent dir of a path',
    (body) => body.replace('|| editorScopeGenerationRef.current !== deleteScopeGeneration\n', ''),
  ),
  deleteRejectsStaleTreeRows,
);
need(/async function renameEntry\(p: string\)[\s\S]{0,1200}?!isPathInsideWorkspace\(p, renameWorkspace\)[\s\S]{0,800}?workspace\.rename\(p/.test(editor), 'rename must reject stale or foreign tree rows');
need(/async function newFileInDir\(dir: string\)[\s\S]{0,850}?!isPathInsideWorkspace\(dir, createWorkspace\)[\s\S]{0,500}?workspace\.newFile\(dir/.test(editor), 'directory create must reject stale or foreign tree rows');
need(/async function newFileInDir\(dir: string\)[\s\S]{0,1800}?await refreshAfterMutation[\s\S]{0,300}?editorScopeGenerationRef\.current !== createScopeGeneration[\s\S]{0,200}?openFile\(created\)/.test(editor), 'directory create must recheck its original generation after refresh');
need(/clearTimeout\(editFollowTimerRef\.current\)[\s\S]{0,900}?publishEditorContextCandidate\(null\)/.test(editor), 'scope switch must cancel old editor timers and clear the attachable selection candidate');
need(/scope: editorScopeRef\.current/.test(editor) && /sessionId,/.test(editor), 'editor selection candidate must carry its session/workspace scope');
need(/const expectedScope = `\$\{targetId\}\\u0000\$\{current\?\.workspaceDir \|\| ''\}`;[\s\S]{0,180}?candidate\.scope !== expectedScope/.test(chat), 'chat must reject an editor selection candidate from another session/workspace');

                                                                               
                                                                          
                                                                              
                                                                         
                                      
need(/const durable = await forcePersistNow\(s\.id\);\s*if \(!durable\) \{[\s\S]{0,1400}?emitCompactionState\('error', 'Compaction result is not durable yet'\);\s*return;/.test(chat), 'Claude compaction must roll back and stop when persistence fails');
need(/const durable = await forcePersistNow\(s\.id\);[\s\S]{0,260}?emitNative\('error'/.test(chat), 'native compaction must not report success before its local receipt is durable');
need(/const inspectReceipt = \(receipt: QueueDeliveryReceipt\)[\s\S]{0,1600}?MESSAGE_QUEUE_RECEIPT_FIELD/.test(app), 'phone delivery must verify exact pending/resident queue identities');
need(/confirmExactReceipt[\s\S]{0,1600}?forcePersistNow\(sid\)[\s\S]{0,500}?inspectReceipt\(receipt\)/.test(app), 'phone ACK must recheck exact receipt identity after persistence');
need(/prior\.status === 'retryable' && prior\.receipt[\s\S]{0,180}?confirmExactReceipt\(prior\.receipt\)/.test(app), 'same-id phone retry must confirm prior side effects instead of appending again');

                                                                                
                                
need(/const \[pf, sb, st\] = await Promise\.all/.test(vantage), 'Vantage load must await all data sources');
const vantageLoadIsTruthful = (src) => {
  const body = section(src, '  const load = useCallback((soft = false): Promise<void> => {', '\n  useEffect(() => {');
  return /\} catch \{[\s\S]{0,420}?pollGenerationRef\.current === generation[\s\S]{0,100}?loadRequestRef\.current === request[\s\S]{0,120}?setPhase\(\(p\) => \(p === 'ok' \? 'ok' : 'down'\)\)/.test(body)
    && /\} finally \{[\s\S]{0,240}?pollGenerationRef\.current === generation[\s\S]{0,100}?loadRequestRef\.current === request[\s\S]{0,100}?!loadQueuedRef\.current[\s\S]{0,80}?setRefreshing\(false\)/.test(body);
};
need(vantageLoadIsTruthful(vantage), 'Vantage rejection and refresh state must be owned by the current queued load');
proveMutation(
  'Vantage queued refresh ownership',
  vantage,
  (src) => mutateSection(
    src,
    '  const load = useCallback((soft = false): Promise<void> => {',
    '\n  useEffect(() => {',
    (body) => body.replace('            && !loadQueuedRef.current\n', ''),
  ),
  vantageLoadIsTruthful,
);

if (failures.length) {
  console.error('check-renderer-state-fixes: FAIL');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log(`check-renderer-state-fixes: OK (${mutationsProven} mutation self-tests)`);
