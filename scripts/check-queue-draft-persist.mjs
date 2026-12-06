                                                                         
import fs from 'node:fs';
import ts from 'typescript';

const fail = (message) => { throw new Error(message); };
const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const types = read('src/types.ts');
const store = read('src/stores/sessions.ts');
const cost = read('src/lib/cost.ts');
const drain = read('src/lib/queueDrain.ts');
const pane = read('src/components/ChatPane.tsx');
const need = (source, pattern, message) => {
  if (!(pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern))) fail(message);
};
const no = (source, pattern, message) => {
  if (pattern instanceof RegExp ? pattern.test(source) : source.includes(pattern)) fail(message);
};

                                    
need(types, /draft\?: string;/, 'Session.draft field missing');
need(types, /queued\?: string\[\];/, 'Session.queued field missing');
need(store, /setSessionDraft: \(id: string, text: string\) => void;/, 'setSessionDraft missing from store interface');
need(store, /setSessionDraft\(id, text\)[\s\S]{0,900}?markSessionDirty\(id\)[\s\S]{0,80}?schedulePersist\(true\)/, 'draft persistence must mark its exact session for peer broadcast');
need(store, /setSessionQueue: \(id: string, next: string\[\] \| \(\(cur: string\[\]\) => string\[\]\)\) => void;/, 'setSessionQueue missing from store interface');
need(store, /removeSessionQueueEntry: \(id: string, entryId: string\) => void;/, 'exact-id queue removal API missing');
need(store, /replaceSessionQueueEntry: \(id: string, entryId: string, text: string\) => void;/, 'exact-id queue edit API missing');
const queueSetter = store.match(/setSessionQueue\(id, next\) \{[\s\S]*?\n  \},/);
if (!queueSetter) fail('setSessionQueue implementation missing');
need(queueSetter[0], /get\(\)\.persist\(id\)/, 'queued text must persist its exact session without claiming structural order authority');
no(queueSetter[0], /updatedAt: Date\.now\(\)/, 'queue writes must not reorder sessions');

                                                                               
                                                                               
need(drain, /type Sender = \([\s\S]{0,220}?accept: \(\) => void,[\s\S]{0,100}?receipt: QueueDeliveryReceipt,[\s\S]{0,80}?\) => boolean \| Promise<boolean>;/, 'sender must report acceptance and receive a durable receipt');
need(drain, /export function peekQueuedAttachments\(/, 'queued attachments need a non-consuming snapshot API');
no(drain, /export function takeQueuedAttachments\(/, 'take-before-accept attachment API must stay removed');
need(store, /export const SESSION_QUEUED_ATTACHMENTS_FIELD = 'queuedAttachments';/, 'queued attachments must have a shared durable session field');
need(store, /export const QUEUED_ATTACHMENT_ID_FIELD = '__apexQueueId';/, 'queued attachments need stable identities across cloned persistence snapshots');
need(drain, /SESSION_QUEUED_ATTACHMENTS_FIELD/, 'queue drain must use the shared durable attachment field');
need(drain, /addQueuedAttachments[\s\S]{0,500}?writeAttachmentQueueToSession[\s\S]{0,220}?persist\(sessionId\)/, 'queued attachments must persist their exact session before delivery');
need(drain, /const commitAccepted = \(\) => \{[\s\S]{0,1800}?removeAcceptedSessionQueueEntries[\s\S]{0,600}?removeAcceptedAttachments[\s\S]{0,800}?useSessions\.setState[\s\S]{0,1800}?persistAcceptedTurn\(sessionId\)/, 'acceptance callback must consume both snapshots then start an immediate persistence barrier');
need(drain, /mergeSessionQueueTombstones\([\s\S]{0,180}?acceptedIds[\s\S]{0,220}?SESSION_QUEUE_TOMBSTONES_FIELD/, 'acceptance must atomically tombstone consumed text ids');
need(drain, /async function persistAcceptedTurn[\s\S]{0,500}?forcePersistNow\(sessionId\)/, 'resident queued turns need an awaited force-persist barrier');
need(drain, /const durabilityBarriers = new Map<string, Promise<boolean>>\(\)/, 'delivery receipts must track persistence barriers by session');
need(drain, /if \(!pending\) \{[\s\S]{0,240}?waitForDurability\(barrier, deadline - Date\.now\(\)\)/, 'phone delivery must not acknowledge before persistence');
need(drain, /if \(hasLiveRenderMarker\(sessionId\)\)[\s\S]{0,700}?waitForDurability\(persistAcceptedTurn\(sessionId\)/, 'queued-behind-live phone delivery must trust a detached marker and force-persist before ACK');
need(drain, /newQueuedAttachmentId[\s\S]{0,260}?attachment_\$\{lastQueuedAttachmentClock\.toString\(36\)\}/, 'new queued attachments need monotonic cross-window ordering ids');
need(drain, /attachmentSnapshot\.map\(attachmentForDelivery\)[\s\S]{0,80}?commitAccepted/, 'delivery must provide clean attachment copies and the acceptance callback to the sender');
need(drain, /function removeAcceptedAttachments[\s\S]{0,500}?acceptedIds[\s\S]{0,900}?current\.filter/, 'accepted attachments must be removed by stable id even after a peer reorder');
need(drain, /if \(reported === true\) commitAccepted\(\);/, 'a true sender result must commit if no earlier callback did');
need(store, /export function reconcileSessionQueueEntries\(/, 'queued text needs stable runtime item identities');
need(store, /export function removeAcceptedSessionQueueEntries\(/, 'accepted queue removal must be identity-based');
need(store, /export function mutateSessionQueueEntryById\(/, 'queue chip mutations must target stable identities');
need(store, /export const SESSION_QUEUE_ENTRIES_FIELD = 'queuedEntries';/, 'stable queued text ids must persist across reloads/windows');
need(store, /export const SESSION_QUEUE_TOMBSTONES_FIELD = 'queuedEntryTombstones';/, 'queue deletes and edits need durable tombstones');
need(store, /export const SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD = 'queuedAttachmentTombstones';/, 'accepted attachments need durable tombstones');
need(drain, /SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD[\s\S]{0,1200}?acceptedAttachmentIds/, 'attachment acceptance must persist removal tombstones');
need(store, /export function reconcileAcceptedQueuedWork\(/, 'boot must reconcile a resident receipt against stale queue metadata');
need(store, /export async function forcePersistNow[\s\S]{0,1800}?finally \{[\s\S]{0,700}?if \(!durable \|\| persistTrailing\)[\s\S]{0,180}?schedulePersist\(\)/, 'force persistence must reschedule failed writes and mutations that arrive during its IPC');
need(drain, /getSessionQueueEntries\([\s\S]{0,100}?sessionId,[\s\S]{0,100}?currentText,[\s\S]{0,120}?SESSION_QUEUE_ENTRIES_FIELD/, 'drain commit must reconcile persisted stable queue entries');
need(drain, /removeAcceptedSessionQueueEntries\(/, 'drain commit must remove accepted stable ids');
need(drain, /export async function drainQueuedItem\(/, 'Send now must use the same acceptance transaction');
need(drain, /busy\.(has|add|delete)\(/, 'coordinator needs a per-session busy latch');
need(drain, /streamManager\.isActive/, 'coordinator needs the authoritative live-stream gate');

                                                                        
                                                                              
need(pane, /queueDrain\.registerSender\(targetId, \(t, queueAttachments, accept, receipt\) =>/, 'ChatPane sender must implement the receipt contract');
need(pane, /const isDetachedSessionWindow[\s\S]{0,180}?window\.location\.hash\.startsWith\('#\/session'\)/, 'detached session windows must be identifiable as non-owners');
need(pane, /if \(!targetId \|\| isDetachedSessionWindow\) return;[\s\S]{0,520}?queueDrain\.registerSender/, 'detached session windows must not register a duplicate queue drainer');
need(pane, /queueAttachments,\s*\n[\s\S]{0,220}?onQueueAccepted: accept/, 'registered sender must pass the exact attachment snapshot and acceptance callback');
need(pane, /queueReceipt: receipt/, 'registered sender must pass persisted queue ids into the user turn');
need(pane, /const turnAttachments = fromQueue\s*\n\s*\? \(opts\?\.queueAttachments \|\| \[\]\)\.slice\(\)/, 'queued send must use the reserved attachment snapshot');
function queueReceiptAcceptanceProblems(source) {
  const sendStart = source.indexOf('async function sendCore(');
  const sendEnd = source.indexOf('async function buildAugmentedSystem(', sendStart);
  if (sendStart < 0 || sendEnd < 0) return ['sendCore bounded section missing'];
  const sendCore = source.slice(sendStart, sendEnd);
  const userMessageAt = sendCore.indexOf('const userMsg: Message = {');
  const receiptWrite = 'addMessage(s.id, stampQueueReceipt(userMsg));';
  const accept = 'opts?.onQueueAccepted?.();';
  const receiptAt = sendCore.indexOf(receiptWrite, userMessageAt);
  const acceptAt = sendCore.indexOf(accept, userMessageAt);
  const problems = [];
  if (userMessageAt < 0) problems.push('model user-message boundary missing');
  if (receiptAt < 0) problems.push('model user message is not stamped with its durable queue receipt');
  if (acceptAt < 0) problems.push('model queue acceptance boundary missing');
  if (receiptAt >= 0 && acceptAt >= 0 && receiptAt >= acceptAt) {
    problems.push('queue acceptance can run before the receipt-bearing user message is resident');
  }
  return problems;
}
const queueReceiptProblems = queueReceiptAcceptanceProblems(pane);
if (queueReceiptProblems.length) fail(queueReceiptProblems.join('; '));

const receiptWriteAnchor = 'addMessage(s.id, stampQueueReceipt(userMsg));';
const missingReceiptMutant = pane.replace(receiptWriteAnchor, 'addMessage(s.id, userMsg);');
if (missingReceiptMutant === pane || queueReceiptAcceptanceProblems(missingReceiptMutant).length === 0) {
  fail('negative self-test: unstamped queued user-message mutant escaped');
}
const acceptAnchor = 'opts?.onQueueAccepted?.();';
const modelReceiptAt = pane.indexOf(receiptWriteAnchor);
const modelAcceptAt = pane.indexOf(acceptAnchor, modelReceiptAt);
let acceptBeforeReceiptMutant = pane;
if (modelReceiptAt >= 0 && modelAcceptAt > modelReceiptAt) {
  acceptBeforeReceiptMutant =
    pane.slice(0, modelReceiptAt)
    + pane.slice(modelReceiptAt + receiptWriteAnchor.length);
  const movedAcceptAt = acceptBeforeReceiptMutant.indexOf(acceptAnchor, modelReceiptAt);
  const insertAt = movedAcceptAt + acceptAnchor.length;
  acceptBeforeReceiptMutant =
    acceptBeforeReceiptMutant.slice(0, insertAt)
    + '\n      '
    + receiptWriteAnchor
    + acceptBeforeReceiptMutant.slice(insertAt);
}
if (acceptBeforeReceiptMutant === pane || queueReceiptAcceptanceProblems(acceptBeforeReceiptMutant).length === 0) {
  fail('negative self-test: queue acceptance-before-receipt mutant escaped');
}
need(store, /if \(reconcileAcceptedQueuedWork\(s\)\) \{[\s\S]{0,80}?dirty = true;/, 'load must heal the JSONL/store metadata crash seam');
need(pane, /getSessionQueueEntries\(targetId, queued, persistedQueuedEntries \|\| EMPTY_QUEUE_ENTRIES\)/, 'queue UI must use peer-persisted entry ids');
no(pane, /streamManager\.register\(sId, reqId, cleanup\);[\s\S]{0,350}?opts\?\.onQueueAccepted\?\.\(\);/, 'model delivery must not wait until stream registration to accept a resident user turn');
function preStartAuthRejectionProblems(source) {
  const sourceFile = ts.createSourceFile('ChatPane.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let sendCore = null;
  const findSendCore = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'sendCore') sendCore = node;
    node.forEachChild(findSendCore);
  };
  findSendCore(sourceFile);
  if (!sendCore?.body) return ['sendCore function missing'];

  let authBranch = null;
  let hydrationCall = null;
  const visit = (node) => {
    if (ts.isIfStatement(node)) {
      const condition = node.expression.getText(sourceFile);
      if (condition.includes("turnProvider === 'claude'")
        && condition.includes('!liveCredentials.apiKey')
        && condition.includes('!liveCredentials.auth.signedIn')) authBranch = node;
    }
    if (ts.isCallExpression(node)
      && ts.isPropertyAccessExpression(node.expression)
      && node.expression.name.text === 'ensureFullHistory') hydrationCall ??= node;
    node.forEachChild(visit);
  };
  sendCore.body.forEachChild(visit);
  if (!authBranch) return ['live Claude credential rejection branch missing'];

  const returns = [];
  const collectReturns = (node) => {
    if (ts.isReturnStatement(node)) returns.push(node.expression?.getText(sourceFile) || 'void');
    node.forEachChild(collectReturns);
  };
  authBranch.thenStatement.forEachChild(collectReturns);
  const problems = [];
  if (returns.length !== 1 || returns[0] !== 'false') {
    problems.push(`credential rejection must return false exactly once, found ${returns.join(', ') || 'none'}`);
  }
  if (!hydrationCall || authBranch.getStart(sourceFile) >= hydrationCall.getStart(sourceFile)) {
    problems.push('credential rejection must run before full-history hydration and turn construction');
  }
  return problems;
}

const authRejectionProblems = preStartAuthRejectionProblems(pane);
if (authRejectionProblems.length) fail(authRejectionProblems.join('; '));
const authReturnAnchor = '      return false;\n    }\n\n    // A model turn projects';
const authAcceptingMutant = pane.replace(authReturnAnchor, '      return true;\n    }\n\n    // A model turn projects');
if (authAcceptingMutant === pane || preStartAuthRejectionProblems(authAcceptingMutant).length === 0) {
  fail('negative self-test: pre-start auth acceptance mutant escaped');
}
const authAfterHydrationMutant = pane.replace(
  '    const liveCredentials = useSessions.getState();',
  '    await useSessions.getState().ensureFullHistory(turnSessionId);\n    const liveCredentials = useSessions.getState();',
);
if (authAfterHydrationMutant === pane || preStartAuthRejectionProblems(authAfterHydrationMutant).length === 0) {
  fail('negative self-test: auth-after-hydration mutant escaped');
}
need(pane, /const liveCredentials = useSessions\.getState\(\);[\s\S]{0,180}?!liveCredentials\.apiKey && !liveCredentials\.auth\.signedIn/.test(pane), 'retained senders must read current auth state');
need(pane, /queueDrain\.drainQueuedItem\(targetId, i\)/, 'queue chip Send now must not pop before acceptance');
need(pane, /removeSessionQueueEntry\(targetId, entryId\)/, 'queue chip removal must target the rendered stable id');
need(pane, /replaceSessionQueueEntry\(targetId, editingQueueEntryId, v\)/, 'queue chip edits must target the original stable id');
need(pane, /composerTextRef\.current = input/, 'draft writer must mirror current composer text');
need(pane, /setSessionDraft\(targetId, composerTextRef\.current\)/, 'draft sync-to-store missing');
need(pane, /const clearComposer = \(sessionId: string\)[\s\S]{0,500}?composerTextRef\.current = ''[\s\S]{0,300}?setSessionDraft\(sessionId, ''\)/, 'accepted send must clear the durable draft synchronously');
need(pane, /async function steerQueuedAt[\s\S]{0,800}?if \(isDetachedSessionWindow\)/, 'detached steer must not consume work without a sender');
need(pane, /async function sendQueuedNow[\s\S]{0,500}?if \(isDetachedSessionWindow\)/, 'detached send-now must not consume work without a sender');
need(pane, /disabled: isDetachedSessionWindow[\s\S]{0,500}?disabled: isDetachedSessionWindow/, 'detached send/steer menu actions must be visibly disabled');
no(pane, /const \[queued, setQueued\] = useState/, 'queued text must not return to component-only state');

function extractFunction(source, name) {
  const sourceFile = ts.createSourceFile('guard.ts', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  let found = null;
  sourceFile.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(sourceFile);
  });
  if (!found) throw new Error(`${name} not found`);
  return found;
}

const queueHelpersJs = ts.transpileModule(`
  ${extractFunction(store, 'queueEntryOrderKey')}
  ${extractFunction(store, 'reconcileSessionQueueEntries')}
  ${extractFunction(store, 'removeAcceptedSessionQueueEntries')}
  ${extractFunction(store, 'mutateSessionQueueEntryById')}
`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const queueHelpers = await import(`data:text/javascript;base64,${Buffer.from(queueHelpersJs).toString('base64')}`);
const reconcileEntries = queueHelpers.reconcileSessionQueueEntries;
const removeEntries = queueHelpers.removeAcceptedSessionQueueEntries;
const mutateEntry = queueHelpers.mutateSessionQueueEntryById;

const recoveryHelpersJs = ts.transpileModule(`
  let seq = 0;
  const nanoid = () => String(++seq);
  let lastSessionQueueIdClock = 0;
  const sessionQueueEntries = new Map();
  const SESSION_QUEUE_ENTRIES_FIELD = 'queuedEntries';
  const SESSION_QUEUE_TOMBSTONES_FIELD = 'queuedEntryTombstones';
  const SESSION_QUEUED_ATTACHMENTS_FIELD = 'queuedAttachments';
  const SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD = 'queuedAttachmentTombstones';
  const QUEUED_ATTACHMENT_ID_FIELD = '__apexQueueId';
  const MESSAGE_QUEUE_RECEIPT_FIELD = 'queueDeliveryReceipt';
  const PEER_METADATA_CLOCKS = [
    ['draft', 'draftUpdatedAt'],
    ['notes', 'notesUpdatedAt'],
    ['goal', 'goalUpdatedAt'],
    ['muted', 'mutedUpdatedAt'],
    ['voiceId', 'voiceUpdatedAt'],
    ['grokPersona', 'grokPersonaUpdatedAt'],
    ['unreadCount', 'unreadUpdatedAt'],
  ];
  ${extractFunction(cost, 'cleanNonNegative')}
  ${extractFunction(cost, 'normalizedTotals')}
  ${extractFunction(cost, 'normalizedTotalsMap')}
  ${extractFunction(cost, 'normalizeSessionUsageTotals')}
  ${extractFunction(cost, 'mergeSessionUsageTotals')}
  ${extractFunction(store, 'newSessionQueueId')}
  ${extractFunction(store, 'legacySessionQueueId')}
  ${extractFunction(store, 'legacyQueuedAttachmentId')}
  ${extractFunction(store, 'queuedAttachmentOrder')}
  ${extractFunction(store, 'orderMergedQueuedAttachments')}
  ${extractFunction(store, 'queueEntryClock')}
  ${extractFunction(store, 'queueEntryOrderKey')}
  ${extractFunction(store, 'orderMergedSessionQueueEntries')}
  ${extractFunction(store, 'normalizeSessionQueueTombstones')}
  ${extractFunction(store, 'mergeSessionQueueTombstones')}
  ${extractFunction(store, 'reconcileSessionQueueEntries')}
  ${extractFunction(store, 'removeAcceptedSessionQueueEntries')}
  ${extractFunction(store, 'rememberSessionQueueEntries')}
  ${extractFunction(store, 'getSessionQueueEntries')}
  ${extractFunction(store, 'reconcileAcceptedQueuedWork')}
  ${extractFunction(store, 'mergePeerQueueMetadata')}
  ${extractFunction(store, 'legacySessionCheckpointId')}
  ${extractFunction(store, 'compareSessionCheckpointRecords')}
  ${extractFunction(store, 'normalizeSessionCheckpoints')}
  ${extractFunction(store, 'normalizeSessionCheckpointTombstones')}
  ${extractFunction(store, 'mergeSessionCheckpointOrSet')}
  ${extractFunction(store, 'mergePeerCheckpointMetadata')}
  ${extractFunction(store, 'peerCheckpointMetadataSignature')}
  ${extractFunction(store, 'peerCheckpointMetadataNeedsWriteback')}
  ${extractFunction(store, 'toolCallProgressRank')}
  ${extractFunction(store, 'mergePeerToolCallProgress')}
  ${extractFunction(store, 'mergePeerUsageProgress')}
  ${extractFunction(store, 'mergeStreamingMessageProgress')}
  ${extractFunction(store, 'mergePeerTranscriptTail')}
  ${extractFunction(store, 'overlayNewerPeerMetadataFields')}
  ${extractFunction(store, 'normalizedUserMessageLog')}
  ${extractFunction(store, 'mergePeerUserMessageLog')}
  ${extractFunction(store, 'peerUserMessageLogSignature')}
  ${extractFunction(store, 'peerQueueMetadataSignature')}
  ${extractFunction(store, 'peerQueueMetadataNeedsWriteback')}
  ${extractFunction(store, 'peerMessageProgressSignature')}
  ${extractFunction(store, 'peerAuthoritativeStateNeedsWriteback')}
  ${extractFunction(store, 'mergePeerSessionState')}
`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const recoveryHelpers = await import(`data:text/javascript;base64,${Buffer.from(recoveryHelpersJs).toString('base64')}`);

                                                                               
                                                                                 
                                                                            
const forcePersistJs = ts.transpileModule(`
  let persistTimer = null;
  let persistSlowTimer = null;
  let persistInFlight = null;
  let persistTrailing = false;
  let releasePersistIdle = null;
  let resolveFlush;
  let scheduled = 0;
  function markSessionDirty() {}
  function schedulePersist() { scheduled += 1; }
  function flushPersist() {
    return new Promise((resolve) => { resolveFlush = () => resolve(true); });
  }
  ${extractFunction(store, 'forcePersistNow')}
  export function mutateDuringForce() {
    if (persistInFlight) persistTrailing = true;
  }
  export function finishForce() { resolveFlush(); }
  export function scheduledCount() { return scheduled; }
`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
}).outputText;
const forcePersistHarness = await import(`data:text/javascript;base64,${Buffer.from(forcePersistJs).toString('base64')}`);
{
  const pendingForce = forcePersistHarness.forcePersistNow('S');
  forcePersistHarness.mutateDuringForce();
  forcePersistHarness.finishForce();
  if (!await pendingForce) fail('controllable force persistence did not report its successful barrier');
  if (forcePersistHarness.scheduledCount() !== 1) {
    fail(`mutation during force was stranded instead of scheduled: ${forcePersistHarness.scheduledCount()}`);
  }
}

                                                                            
                                                                 
function makeHarness(initialQueue = ['a', 'b']) {
  const state = { queue: initialQueue.slice(), attachments: [{ id: 'img-1', __apexQueueId: 'att-1' }] };
  const busy = new Set();
  const sent = [];
  let sender = async () => false;
  let nextId = 0;
  const makeId = () => `q${++nextId}`;
  let entries = reconcileEntries([], state.queue, makeId);

  const updateQueue = (next) => {
    state.queue = next.slice();
    entries = reconcileEntries(entries, state.queue, makeId);
  };

  const removeEntry = (entryId) => {
    entries = mutateEntry(entries, entryId, null, makeId);
    state.queue = entries.map((entry) => entry.text);
  };
  const replaceEntry = (entryId, text) => {
    entries = mutateEntry(entries, entryId, text, makeId);
    state.queue = entries.map((entry) => entry.text);
  };
  const appendAttachments = (next) => {
    state.attachments = [...state.attachments, ...next].map((attachment) => ({ ...attachment }));
  };
  const prependPeerAttachments = (next) => {
    state.attachments = [...next, ...state.attachments].map((attachment) => ({ ...attachment }));
  };

  async function deliver(textSnapshot) {
    if (busy.has('S') || (state.queue.length === 0 && state.attachments.length === 0)) return false;
    const attachmentSnapshot = state.attachments.slice();
    const combined = textSnapshot.map((entry) => entry.text).join('\n\n');
    const acceptedIds = new Set(textSnapshot.map((entry) => entry.id));
    busy.add('S');
    let accepted = false;
    const accept = () => {
      if (accepted) return;
      entries = removeEntries(entries, acceptedIds);
      state.queue = entries.map((entry) => entry.text);
      const acceptedAttachmentIds = new Set(attachmentSnapshot.map((attachment) => attachment.__apexQueueId));
      state.attachments = state.attachments.filter((attachment) => !acceptedAttachmentIds.has(attachment.__apexQueueId));
      accepted = true;
    };
    try {
      const reported = await sender(combined, attachmentSnapshot.slice(), accept);
      if (reported === true) accept();
    } catch {
                                                                            
    }
    busy.delete('S');
    return accepted;
  }
  const drain = () => deliver(entries.slice());
  const drainOne = (index) => entries[index] ? deliver([entries[index]]) : Promise.resolve(false);
  return {
    state,
    sent,
    drain,
    drainOne,
    updateQueue,
    removeEntry,
    replaceEntry,
    appendAttachments,
    prependPeerAttachments,
    entries: () => entries.slice(),
    setSender: (next) => { sender = next; },
  };
}

                                                                              
                                                                               
{
  const first = {
    id: 'S',
    queued: ['first'],
    queuedEntries: [{ id: 'queue_1_a', text: 'first' }],
    messages: [],
  };
  const second = {
    id: 'S',
    queued: ['second'],
    queuedEntries: [{ id: 'queue_2_b', text: 'second' }],
    messages: [],
  };
  const forward = recoveryHelpers.mergePeerQueueMetadata(first, second);
  const reverse = recoveryHelpers.mergePeerQueueMetadata(second, first);
  const forwardIds = forward.queuedEntries.map((entry) => entry.id).join(',');
  const reverseIds = reverse.queuedEntries.map((entry) => entry.id).join(',');
  if (forwardIds !== 'queue_1_a,queue_2_b' || reverseIds !== forwardIds) {
    fail(`concurrent peer queue order was not lossless/deterministic: ${forwardIds} / ${reverseIds}`);
  }

  const editedFirstEntries = mutateEntry(first.queuedEntries, 'queue_1_a', 'first edited', () => 'queue_z_edit');
  const editedFirst = {
    ...first,
    queued: editedFirstEntries.map((entry) => entry.text),
    queuedEntries: editedFirstEntries,
    queuedEntryTombstones: ['queue_1_a'],
  };
  const editMerged = recoveryHelpers.mergePeerQueueMetadata(editedFirst, second);
  if (
    editMerged.queued.join(',') !== 'first edited,second'
    || !editMerged.queuedEntries[0]?.id.includes('_edit_')
  ) fail(`editing a queued chip changed its replicated position: ${JSON.stringify(editMerged.queuedEntries)}`);

  const attachmentLeft = {
    id: 'S-att-order', messages: [], queued: [],
    queuedAttachments: [{ name: 'later.png', __apexQueueId: 'attachment_2_later' }],
  };
  const attachmentRight = {
    id: 'S-att-order', messages: [], queued: [],
    queuedAttachments: [{ name: 'earlier.png', __apexQueueId: 'attachment_1_earlier' }],
  };
  const attachmentForward = recoveryHelpers.mergePeerQueueMetadata(attachmentLeft, attachmentRight);
  const attachmentReverse = recoveryHelpers.mergePeerQueueMetadata(attachmentRight, attachmentLeft);
  const attachmentIds = (value) => value.queuedAttachments.map((item) => item.__apexQueueId).join(',');
  if (
    attachmentIds(attachmentForward) !== 'attachment_1_earlier,attachment_2_later'
    || attachmentIds(attachmentReverse) !== attachmentIds(attachmentForward)
  ) fail('concurrent queued attachments did not converge to one canonical order');

  const legacyLocal = { id: 'S-legacy', queued: ['same'], messages: [] };
  const legacyPeer = { id: 'S-legacy', queued: ['same'], messages: [] };
  const legacyMerged = recoveryHelpers.mergePeerQueueMetadata(legacyLocal, legacyPeer);
  if (legacyMerged.queuedEntries.length !== 1 || legacyMerged.queued.join(',') !== 'same') {
    fail(`concurrent legacy queue migration duplicated one logical item: ${JSON.stringify(legacyMerged.queuedEntries)}`);
  }

  const edited = {
    id: 'S',
    queued: ['edited'],
    queuedEntries: [{ id: 'queue_3_c', text: 'edited' }],
    queuedEntryTombstones: ['queue_1_a'],
    messages: [],
  };
  const staleOld = recoveryHelpers.mergePeerQueueMetadata(first, edited);
  if (staleOld.queuedEntries.some((entry) => entry.id === 'queue_1_a') || staleOld.queued.join(',') !== 'edited') {
    fail(`peer edit/delete tombstone resurrected stale work: ${JSON.stringify(staleOld.queuedEntries)}`);
  }
}

                                                                           
                                                                 
{
  const local = {
    id: 'S-peer',
    queued: ['local'],
    queuedEntries: [{ id: 'q-local', text: 'local' }],
    messages: [],
  };
  const incoming = {
    id: 'S-peer',
    queued: ['remote'],
    queuedEntries: [{ id: 'q-remote', text: 'remote' }],
    messages: [{
      id: 'peer-receipt',
      queueDeliveryReceipt: { textEntryIds: ['q-local'], attachmentIds: [] },
    }],
  };
  const merged = recoveryHelpers.mergePeerQueueMetadata(local, incoming);
  if (JSON.stringify(merged.queuedEntries) !== JSON.stringify([{ id: 'q-remote', text: 'remote' }])) {
    fail(`peer queue merge lost remote work or resurrected accepted local work: ${JSON.stringify(merged.queuedEntries)}`);
  }
}

                                                                        
                                                                             
                                                                
{
  const base = {
    id: 'S',
    messages: [
      { id: 'm0', role: 'user', content: 'old', ts: 1 },
      { id: 'm1', role: 'assistant', content: 'done', ts: 2 },
    ],
    msgTotal: 2,
  };
  const livePeer = {
    id: 'S',
    msgWindowStart: 1,
    messages: [
      { id: 'm1', role: 'assistant', content: 'done', ts: 2 },
      { id: 'm2', role: 'user', content: 'new', ts: 3 },
      { id: 'm3', role: 'assistant', content: 'partial', ts: 4, streaming: true },
    ],
    msgTotal: 4,
  };
  const liveMerged = recoveryHelpers.mergePeerTranscriptTail(base, livePeer, true);
  if (liveMerged.messages.map((message) => message.id).join(',') !== 'm0,m1,m2,m3') {
    fail(`peer live-tail merge shrank or misordered history: ${liveMerged.messages.map((message) => message.id)}`);
  }
  if (!liveMerged.messages.at(-1)?.streaming || liveMerged.msgTotal !== 4) {
    fail('peer live-tail merge lost its busy marker or total');
  }
  const finalizedPeer = {
    ...livePeer,
    messages: livePeer.messages.map((message) => (
      message.id === 'm3' ? { ...message, content: 'complete', streaming: false } : message
    )),
  };
  const finalized = recoveryHelpers.mergePeerTranscriptTail(liveMerged, finalizedPeer, true);
  if (finalized.messages.at(-1)?.streaming || finalized.messages.at(-1)?.content !== 'complete') {
    fail('peer live-tail merge did not monotonically finalize its streaming tail');
  }
  const delayedPartial = recoveryHelpers.mergePeerTranscriptTail(finalized, livePeer);
  if (delayedPartial.messages.at(-1)?.streaming || delayedPartial.messages.at(-1)?.content !== 'complete') {
    fail('a delayed peer partial snapshot reopened or regressed a finalized turn');
  }

  const shiftedLocal = {
    id: 'S-shift',
    msgWindowStart: 0,
    msgTotal: 3,
    messages: [
      { id: 's0', role: 'user', content: 'zero', ts: 1 },
      { id: 's1', role: 'assistant', content: 'one', ts: 2 },
      { id: 's2', role: 'user', content: 'two', ts: 3 },
    ],
  };
  const shiftedPeer = {
    id: 'S-shift',
    msgWindowStart: 1,
    msgTotal: 4,
    messages: [
      shiftedLocal.messages[1],
      shiftedLocal.messages[2],
      { id: 's3', role: 'assistant', content: 'three', ts: 4 },
    ],
  };
  const shifted = recoveryHelpers.mergePeerTranscriptTail(shiftedLocal, shiftedPeer, true);
  if (shifted.messages.map((message) => message.id).join(',') !== 's0,s1,s2,s3' || shifted.msgWindowStart !== 0) {
    fail(`equal-length shifted peer window dropped the hydrated prefix: ${shifted.messages.map((message) => message.id)}`);
  }

  const oldBranch = {
    id: 'S-branch',
    msgWindowStart: 0,
    msgTotal: 4,
    messages: [
      { id: 'b0', role: 'user', content: 'root', ts: 1 },
      { id: 'b1', role: 'assistant', content: 'shared', ts: 2 },
      { id: 'old-user', role: 'user', content: 'old', ts: 3 },
      { id: 'old-answer', role: 'assistant', content: 'abandoned', ts: 4 },
    ],
  };
  const newBranch = {
    id: 'S-branch',
    msgWindowStart: 1,
    msgTotal: 3,
    messages: [
      oldBranch.messages[1],
      { id: 'new-user', role: 'user', content: 'edited', ts: 5 },
    ],
  };
  const branched = recoveryHelpers.mergePeerTranscriptTail(oldBranch, newBranch, true);
  if (branched.messages.map((message) => message.id).join(',') !== 'b0,b1,new-user' || branched.msgTotal !== 3) {
    fail(`authoritative peer branch retained an abandoned tail: ${branched.messages.map((message) => message.id)}`);
  }

  const disjoint = recoveryHelpers.mergePeerTranscriptTail({
    id: 'S-disjoint', msgWindowStart: 0, msgTotal: 2,
    messages: [{ id: 'old-0', ts: 1 }, { id: 'old-1', ts: 2 }],
  }, {
    id: 'S-disjoint', msgWindowStart: 5, msgTotal: 7,
    messages: [{ id: 'new-5', ts: 5 }, { id: 'new-6', ts: 6 }],
  }, true);
  if (disjoint.msgWindowStart !== 5 || disjoint.messages.map((message) => message.id).join(',') !== 'new-5,new-6') {
    fail('newer authoritative disjoint peer window was hidden behind a stale resident range');
  }
}

                                                                          
                                                                                
                                                                                 
{
  const local = {
    id: 'S-combined',
    title: 'old title',
    model: 'old-model',
    draft: 'locally typed',
    draftUpdatedAt: 50,
    updatedAt: 10,
    lastActivityAt: 10,
    msgWindowStart: 0,
    msgTotal: 2,
    messages: [
      { id: 'c0', role: 'user', content: 'old', ts: 1 },
      { id: 'c1', role: 'assistant', content: 'p', ts: 2, streaming: true },
    ],
    queued: ['local'],
    queuedEntries: [{ id: 'queue_a_local', text: 'local' }],
  };
  const peer1 = {
    ...local,
    title: 'peer title',
    model: 'peer-model',
    draft: 'stale peer draft',
    draftUpdatedAt: 40,
    msgWindowStart: 1,
    messages: [{ id: 'c1', role: 'assistant', content: 'partial', ts: 2, streaming: true }],
    queued: ['remote'],
    queuedEntries: [{ id: 'queue_b_remote', text: 'remote' }],
  };
  const first = recoveryHelpers.mergePeerSessionState(local, peer1, false);
  if (first.session.title !== 'peer title' || first.session.model !== 'peer-model') {
    fail('fuller local history incorrectly blocked newer peer non-transcript metadata');
  }
  if (first.session.draft !== 'locally typed' || first.session.messages.at(-1)?.content !== 'partial') {
    fail('peer merge lost a newer local draft or froze the first live partial');
  }
  if (!first.queueWritebackNeeded || first.session.queuedEntries.length !== 2) {
    fail('concurrent queue union did not request a convergence writeback');
  }
  const converged = recoveryHelpers.mergePeerSessionState(first.session, first.session, false);
  if (converged.writebackNeeded) fail('already-converged session state would ping-pong writebacks');

  const staleMetadata = {
    ...local,
    queued: [],
    queuedEntries: [],
    draft: 'stale peer draft',
    draftUpdatedAt: 40,
  };
  const localMetadata = {
    ...staleMetadata,
    draft: 'new local draft',
    draftUpdatedAt: 50,
  };
  const metadataMerge = recoveryHelpers.mergePeerSessionState(localMetadata, staleMetadata, false);
  if (metadataMerge.session.draft !== 'new local draft' || !metadataMerge.writebackNeeded) {
    fail('newer local draft survived in RAM but did not request durable convergence');
  }
  const equalClockA = { ...staleMetadata, draft: 'alpha', draftUpdatedAt: 50 };
  const equalClockB = { ...staleMetadata, draft: 'beta', draftUpdatedAt: 50 };
  const equalForward = recoveryHelpers.mergePeerSessionState(equalClockA, equalClockB, false);
  const equalReverse = recoveryHelpers.mergePeerSessionState(equalClockB, equalClockA, false);
  if (
    equalForward.session.draft !== equalReverse.session.draft
    || Number(equalForward.writebackNeeded) + Number(equalReverse.writebackNeeded) !== 1
  ) {
    fail('equal-clock metadata conflict did not converge deterministically with a writeback');
  }
  const settledLocal = {
    ...staleMetadata,
    updatedAt: 20,
    lastActivityAt: 20,
    messages: [{ id: 'settled', role: 'assistant', content: 'complete', ts: 3, streaming: false }],
  };
  const staleSettledPeer = {
    ...settledLocal,
    updatedAt: 10,
    lastActivityAt: 10,
    messages: [{ id: 'settled', role: 'assistant', content: 'partial', ts: 3, streaming: true }],
  };
  const settledMerge = recoveryHelpers.mergePeerSessionState(settledLocal, staleSettledPeer, false);
  if (settledMerge.session.messages[0]?.content !== 'complete' || !settledMerge.writebackNeeded) {
    fail('locally-finalized transcript survived in RAM but did not request durable convergence');
  }

  const peer2 = {
    ...peer1,
    messages: [{
      id: 'c1',
      role: 'assistant',
      content: 'partial plus',
      ts: 2,
      streaming: true,
      toolCalls: [{ id: 'tool-1', name: 'read', inProgress: false, result: 'done' }],
    }],
  };
  const second = recoveryHelpers.mergePeerSessionState(first.session, peer2, false).session;
  if (second.messages.at(-1)?.content !== 'partial plus' || second.messages.at(-1)?.toolCalls?.length !== 1) {
    fail('later equal-clock peer live chunk/tool progress froze after the first snapshot');
  }
  const delayedTool = {
    ...peer2,
    messages: [{
      id: 'c1',
      role: 'assistant',
      content: 'partial plus',
      ts: 2,
      streaming: true,
      toolCalls: [{ id: 'tool-1', name: 'read', inProgress: true }],
    }],
  };
  const delayed = recoveryHelpers.mergePeerSessionState(second, delayedTool, false).session;
  if (
    delayed.messages.at(-1)?.content !== 'partial plus'
    || delayed.messages.at(-1)?.toolCalls?.[0]?.result !== 'done'
    || delayed.messages.at(-1)?.toolCalls?.[0]?.inProgress !== false
  ) {
    fail('equal-text delayed peer tool snapshot regressed completed tool progress');
  }
  const crossedProgress = recoveryHelpers.mergePeerSessionState({
    ...second,
    messages: [{
      id: 'c1', role: 'assistant', content: 'longer prose already here', thinking: 'long thought', ts: 2,
      streaming: true, toolCalls: [{ id: 'tool-cross', name: 'read', inProgress: true }],
    }],
  }, {
    ...peer2,
    messages: [{
      id: 'c1', role: 'assistant', content: 'short', thinking: 'tiny', ts: 2,
      streaming: true, toolCalls: [{ id: 'tool-cross', name: 'read', inProgress: false, result: 'finished' }],
    }],
  }, false).session.messages[0];
  if (
    crossedProgress.content !== 'longer prose already here'
    || crossedProgress.thinking !== 'long thought'
    || crossedProgress.toolCalls?.[0]?.result !== 'finished'
  ) fail('shorter equal-clock text suppressed independent forward tool progress');
  const healedFalseMarker = recoveryHelpers.mergePeerSessionState(second, {
    ...peer2,
    messages: peer2.messages.map((message) => ({ ...message, streaming: false })),
  }, false).session;
  if (!healedFalseMarker.messages.at(-1)?.streaming) {
    fail('equal-clock non-authoritative peer snapshot falsely finalized a live turn');
  }
  const readoptedMarker = recoveryHelpers.mergePeerSessionState({
    ...second,
    messages: second.messages.map((message) => ({ ...message, streaming: false })),
  }, peer2, false).session;
  if (!readoptedMarker.messages.at(-1)?.streaming) {
    fail('equal-clock peer owner could not restore a busy marker cleared by a side-window healer');
  }
  const resetPeer = {
    ...peer2,
    updatedAt: 11,
    lastActivityAt: 11,
    messages: [{ id: 'c1', role: 'assistant', content: 'p', ts: 2, streaming: true, toolCalls: [] }],
  };
  const resetApplied = recoveryHelpers.mergePeerSessionState(second, resetPeer, false).session;
  if (resetApplied.messages.at(-1)?.content !== 'p' || resetApplied.messages.at(-1)?.toolCalls?.length) {
    fail('newer authoritative retry rollback did not discard the prior partial/tool tail');
  }

  const cleared = recoveryHelpers.mergePeerSessionState(second, {
    ...peer2,
    title: 'cleared',
    updatedAt: 11,
    lastActivityAt: 11,
    msgWindowStart: 0,
    msgTotal: 0,
    messages: [],
  }, false).session;
  if (cleared.messages.length !== 0 || cleared.msgTotal !== 0 || cleared.title !== 'cleared') {
    fail('authoritative empty peer transcript did not clear a fuller local history');
  }
  const liveOwnerCleared = recoveryHelpers.mergePeerSessionState(second, {
    ...peer2,
    lastActivityAt: 12,
    msgWindowStart: 0,
    msgTotal: 0,
    messages: [],
  }, true).session;
  if (liveOwnerCleared.messages.length !== 0 || liveOwnerCleared.msgTotal !== 0) {
    fail('a live local owner resurrected a strictly-newer authoritative clear');
  }

                                                                              
                                                                               
                                                                            
  const metadataNewer = {
    ...local,
    title: 'renamed in A',
    updatedAt: 300,
    lastActivityAt: 100,
    messages: [{ id: 'cross-0', role: 'user', content: 'base', ts: 1 }],
    msgTotal: 1,
  };
  const transcriptNewer = {
    ...local,
    title: 'stale title from B',
    updatedAt: 200,
    lastActivityAt: 400,
    messages: [
      { id: 'cross-0', role: 'user', content: 'base', ts: 1 },
      { id: 'cross-1', role: 'assistant', content: 'new response', ts: 2, streaming: false },
    ],
    msgTotal: 2,
  };
  for (const [a, b] of [[metadataNewer, transcriptNewer], [transcriptNewer, metadataNewer]]) {
    const crossed = recoveryHelpers.mergePeerSessionState(a, b, false).session;
    if (
      crossed.title !== 'renamed in A'
      || crossed.messages.at(-1)?.id !== 'cross-1'
      || crossed.updatedAt !== 300
      || crossed.lastActivityAt !== 400
    ) {
      fail(`crossed metadata/transcript clocks lost state: ${crossed.title}/${crossed.messages.at(-1)?.id}/${crossed.updatedAt}/${crossed.lastActivityAt}`);
    }
  }

  const compactedWithLog = {
    ...metadataNewer,
    lastActivityAt: 500,
    userMessageLog: [{ ts: 7, content: 'operator ask retained by compaction' }],
  };
  const staleWithoutLog = { ...metadataNewer, lastActivityAt: 100, userMessageLog: [] };
  const logMerged = recoveryHelpers.mergePeerSessionState(compactedWithLog, staleWithoutLog, false);
  if (logMerged.session.userMessageLog?.[0]?.content !== 'operator ask retained by compaction' || !logMerged.writebackNeeded) {
    fail('append-only compacted user-message log was lost or not converged');
  }
}

                                                                             
                                                                                  
{
  const removed = {
    id: 'S-attachment-tombstone',
    messages: [],
    queued: [],
    queuedAttachmentTombstones: ['att-accepted'],
  };
  const stale = {
    id: 'S-attachment-tombstone',
    messages: [],
    queued: [],
    queuedAttachments: [{
      type: 'image', name: 'old.png', size: 1, __apexQueueId: 'att-accepted',
    }],
  };
  const merged = recoveryHelpers.mergePeerQueueMetadata(removed, stale);
  if (merged.queuedAttachments?.length || !merged.queuedAttachmentTombstones?.includes('att-accepted')) {
    fail('stale peer resurrected an accepted attachment despite its durable tombstone');
  }
}

                                                                             
{
  const h = makeHarness();
  h.setSender(async (_text, _attachments, accept) => {
    accept();
    throw new Error('post-accept');
  });
  if (!await h.drain()) fail('post-accept failure lost the acceptance result');
  if (h.state.queue.length || h.state.attachments.length) fail('post-accept failure restored accepted work');
}

                                                                                
                                                                                  
                                                                            
{
  const session = {
    id: 'S-recovery',
    queued: ['repeat', 'repeat'],
    queuedEntries: [
      { id: 'q-old', text: 'repeat' },
      { id: 'q-new', text: 'repeat' },
    ],
    queuedAttachments: [
      { name: 'old.png', __apexQueueId: 'att-old' },
      { name: 'new.png', __apexQueueId: 'att-new' },
    ],
    messages: [{
      id: 'resident-user',
      queueDeliveryReceipt: { textEntryIds: ['q-old'], attachmentIds: ['att-old'] },
    }],
  };
  if (!recoveryHelpers.reconcileAcceptedQueuedWork(session)) fail('crash-seam recovery reported no change');
  if (JSON.stringify(session.queuedEntries) !== JSON.stringify([{ id: 'q-new', text: 'repeat' }])) {
    fail(`crash-seam recovery lost the equal-text sibling: ${JSON.stringify(session.queuedEntries)}`);
  }
  if (session.queuedAttachments?.[0]?.__apexQueueId !== 'att-new' || session.queuedAttachments.length !== 1) {
    fail(`crash-seam recovery lost the newer attachment: ${JSON.stringify(session.queuedAttachments)}`);
  }
  if (!session.queuedAttachmentTombstones?.includes('att-old')) {
    fail('crash-seam recovery did not retain the accepted attachment tombstone');
  }
}

                                                              
{
  const h = makeHarness();
  const beforeQueue = JSON.stringify(h.state.queue);
  const beforeAttachments = JSON.stringify(h.state.attachments);
  h.setSender(async () => false);
  if (await h.drain()) fail('false sender result must not accept');
  if (JSON.stringify(h.state.queue) !== beforeQueue) fail('false sender result changed queued text');
  if (JSON.stringify(h.state.attachments) !== beforeAttachments) fail('false sender result changed queued attachments');
  h.setSender(async () => { throw new Error('pre-start'); });
  if (await h.drain()) fail('throwing sender must not accept');
  if (JSON.stringify(h.state.queue) !== beforeQueue) fail('throwing sender changed queued text');
  if (JSON.stringify(h.state.attachments) !== beforeAttachments) fail('throwing sender changed queued attachments');
}

                                                                           
                                                                             
{
  const h = makeHarness();
  let release;
  h.setSender(async (text, _attachments, accept) => {
    h.sent.push(text);
    await new Promise((resolve) => { release = resolve; });
    accept();
    return true;
  });
  const first = h.drain();
  const duplicate = h.drain();
  h.updateQueue([...h.state.queue, 'c']);
                                                                             
                                                                         
  h.prependPeerAttachments([{ id: 'img-2', __apexQueueId: 'att-2' }]);
  release();
  await Promise.all([first, duplicate]);
  if (h.sent.length !== 1 || h.sent[0] !== 'a\n\nb') fail(`ordered combined send failed: ${JSON.stringify(h.sent)}`);
  if (JSON.stringify(h.state.queue) !== JSON.stringify(['c'])) fail(`concurrent queued text was lost: ${JSON.stringify(h.state.queue)}`);
  if (JSON.stringify(h.state.attachments) !== JSON.stringify([{ id: 'img-2', __apexQueueId: 'att-2' }])) {
    fail(`concurrent queued attachment was lost: ${JSON.stringify(h.state.attachments)}`);
  }
}

                                                                                
                                                  
{
  const h = makeHarness();
  let release;
  h.setSender(async () => {
    await new Promise((resolve) => { release = resolve; });
    return true;
  });
  const pending = h.drain();
  h.updateQueue(['a', 'b edited']);
  release();
  await pending;
  if (JSON.stringify(h.state.queue) !== JSON.stringify(['b edited'])) {
    fail(`accepted unchanged item duplicated after edit: ${JSON.stringify(h.state.queue)}`);
  }
}

                                                                          
                                                                           
{
  const h = makeHarness(['repeat', 'repeat']);
  const [first, survivor] = h.entries();
  let release;
  h.setSender(async (_text, _attachments, accept) => {
    await new Promise((resolve) => { release = resolve; });
    accept();
    return true;
  });
  const pending = h.drainOne(0);
  h.removeEntry(first.id);
  release();
  await pending;
  if (JSON.stringify(h.state.queue) !== JSON.stringify(['repeat'])) {
    fail(`duplicate sibling text was removed by another entry's acceptance: ${JSON.stringify(h.state.queue)}`);
  }
  if (h.entries()[0]?.id !== survivor.id) fail('duplicate sibling lost its stable identity');
}

                                                                            
                                                                                 
{
  const h = makeHarness(['repeat']);
  let release;
  h.setSender(async () => {
    await new Promise((resolve) => { release = resolve; });
    return true;
  });
  const pending = h.drain();
  h.updateQueue([]);
  h.updateQueue(['repeat']);
  release();
  await pending;
  if (JSON.stringify(h.state.queue) !== JSON.stringify(['repeat'])) {
    fail(`new identical queued item was removed with the accepted original: ${JSON.stringify(h.state.queue)}`);
  }
}

console.log('queue draft persistence and acceptance transaction OK (4 mutations)');
