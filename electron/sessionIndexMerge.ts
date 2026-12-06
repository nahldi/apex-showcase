export interface SessionStoreDeltaMeta {
  dirtyIds?: string[];
  removedIds?: string[];
  allDirty?: boolean;
}

export interface SessionStoreMergeResult {
  store: { sessions: Record<string, any>[]; [key: string]: unknown };
  changedIds: string[];
  removedIds: string[];
  allDirty: boolean;
}

export interface SessionStoreMergeOptions {
                                                                         
  liveSessionIds?: ReadonlySet<string>;
}

const QUEUE_ENTRIES = 'queuedEntries';
const QUEUE_TOMBSTONES = 'queuedEntryTombstones';
const QUEUED_ATTACHMENTS = 'queuedAttachments';
const ATTACHMENT_TOMBSTONES = 'queuedAttachmentTombstones';
const ATTACHMENT_ID = '__apexQueueId';
const QUEUE_RECEIPT = 'queueDeliveryReceipt';

const FIELD_CLOCKS = [
  ['draft', 'draftUpdatedAt'],
  ['notes', 'notesUpdatedAt'],
  ['goal', 'goalUpdatedAt'],
  ['muted', 'mutedUpdatedAt'],
  ['voiceId', 'voiceUpdatedAt'],
  ['grokPersona', 'grokPersonaUpdatedAt'],
  ['unreadCount', 'unreadUpdatedAt'],
] as const;

function validSession(value: unknown): value is Record<string, any> & { id: string } {
  return !!value && typeof value === 'object' && typeof (value as any).id === 'string' && !!(value as any).id;
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))];
}

function queueEntryClock(entry: any): number | null {
  const match = /^queue_([0-9a-z]+)_/i.exec(String(entry?.id || ''));
  if (!match) return null;
  const value = Number.parseInt(match[1], 36);
  return Number.isSafeInteger(value) ? value : null;
}

function orderQueueEntries(entries: any[]): any[] {
  if (!entries.every((entry) => queueEntryClock(entry) != null)) return entries;
  return entries.slice().sort((a, b) => {
    const byClock = (queueEntryClock(a) || 0) - (queueEntryClock(b) || 0);
    return byClock || String(a.id).localeCompare(String(b.id));
  });
}

function legacyQueuedAttachmentId(sessionId: string, index: number, attachment: any): string {
                                                                                
                                                                               
                                                                            
  let hash = 2166136261;
  const input = [
    sessionId,
    String(index),
    attachment?.type || '',
    attachment?.name || '',
    String(attachment?.size || 0),
    attachment?.mediaType || '',
    attachment?.blobId || '',
    attachment?.path || '',
    attachment?.text || '',
  ].join('\u0000');
  for (let offset = 0; offset < input.length; offset++) {
    hash ^= input.charCodeAt(offset);
    hash = Math.imul(hash, 16777619);
  }
  return `attachment_legacy_${index.toString(36)}_${(hash >>> 0).toString(36)}`;
}

function queuedAttachmentOrder(id: string): { family: number; clock: number; key: string } {
  const legacy = /^attachment_legacy_([0-9a-z]+)_/i.exec(id);
  if (legacy) {
    const index = Number.parseInt(legacy[1], 36);
    if (Number.isSafeInteger(index)) return { family: 0, clock: index, key: id };
  }
  const generated = /^attachment_([0-9a-z]+)_/i.exec(id);
  if (generated) {
    const clock = Number.parseInt(generated[1], 36);
    if (Number.isSafeInteger(clock)) return { family: 1, clock, key: id };
  }
  return { family: 2, clock: 0, key: id };
}

function orderQueuedAttachments(attachments: any[]): any[] {
  return attachments.slice().sort((left, right) => {
    const leftId = String(left?.[ATTACHMENT_ID] || '');
    const rightId = String(right?.[ATTACHMENT_ID] || '');
    const a = queuedAttachmentOrder(leftId);
    const b = queuedAttachmentOrder(rightId);
    return a.family - b.family || a.clock - b.clock || a.key.localeCompare(b.key);
  });
}

function finiteClock(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function messageStart(session: Record<string, any>): number {
  return Number.isFinite(session.msgWindowStart)
    ? Math.max(0, Math.floor(Number(session.msgWindowStart)))
    : 0;
}

function mergeUsageProgress(local: any, incoming: any): any {
  if (!local) return incoming;
  if (!incoming) return local;
  const merged: any = { ...local, ...incoming };
  for (const key of new Set([...Object.keys(local), ...Object.keys(incoming)])) {
    if (typeof local[key] === 'number' && typeof incoming[key] === 'number') {
      merged[key] = Math.max(local[key], incoming[key]);
    }
  }
  const localDetails = local.output_tokens_details;
  const incomingDetails = incoming.output_tokens_details;
  if (localDetails || incomingDetails) {
    merged.output_tokens_details = { ...(localDetails || {}), ...(incomingDetails || {}) };
    for (const key of new Set([
      ...Object.keys(localDetails || {}),
      ...Object.keys(incomingDetails || {}),
    ])) {
      if (typeof localDetails?.[key] === 'number' && typeof incomingDetails?.[key] === 'number') {
        merged.output_tokens_details[key] = Math.max(localDetails[key], incomingDetails[key]);
      }
    }
  }
  return merged;
}

function toolProgressRank(call: any): number {
  if (typeof call?.result === 'string') return 3;
  if (call?.inProgress === false) return 2;
  if (call?.inProgress === true) return 1;
  return 0;
}

function mergeToolProgress(localValue: unknown, incomingValue: unknown): any[] | undefined {
  const local = Array.isArray(localValue) ? localValue : [];
  const incoming = Array.isArray(incomingValue) ? incomingValue : [];
  if (!local.length) return incoming.length ? incoming : undefined;
  if (!incoming.length) return local;
  const merged = local.slice();
  const byId = new Map(merged.map((call, index) => [call?.id, index]));
  for (const call of incoming) {
    const index = byId.get(call?.id);
    if (index == null) {
      byId.set(call?.id, merged.length);
      merged.push(call);
      continue;
    }
    const current = merged[index];
    const currentRank = toolProgressRank(current);
    const nextRank = toolProgressRank(call);
    const currentResultLength = typeof current?.result === 'string' ? current.result.length : -1;
    const nextResultLength = typeof call?.result === 'string' ? call.result.length : -1;
    if (nextRank > currentRank || (nextRank === currentRank && nextResultLength > currentResultLength)) {
      merged[index] = { ...current, ...call };
    }
  }
  return merged;
}

function mergeEqualClockMessage(local: any, incoming: any, liveSession = false): any {
  if (!local || local.id !== incoming?.id) return local;
  const next = { ...local, ...incoming };
  const localContent = typeof local.content === 'string' ? local.content : '';
  const incomingContent = typeof incoming.content === 'string' ? incoming.content : '';
  next.content = incomingContent.length >= localContent.length ? incomingContent : localContent;
  const localThinking = typeof local.thinking === 'string' ? local.thinking : '';
  const incomingThinking = typeof incoming.thinking === 'string' ? incoming.thinking : '';
  if (localThinking || incomingThinking) {
    next.thinking = incomingThinking.length >= localThinking.length ? incomingThinking : localThinking;
  }
                                                                          
                                                                                
                                                                            
  next.streaming = liveSession
    ? Boolean(local.streaming || incoming.streaming)
    : local.streaming;
  const toolCalls = mergeToolProgress(local.toolCalls, incoming.toolCalls);
  if (toolCalls) next.toolCalls = toolCalls;
  else delete next.toolCalls;
  const usage = mergeUsageProgress(local.usage, incoming.usage);
  if (usage) next.usage = usage;
  else delete next.usage;
  return next;
}

function mergeEqualClockTranscript(
  local: Record<string, any>,
  incoming: Record<string, any>,
  liveSession = false,
): Record<string, any> {
  const localMessages = Array.isArray(local.messages) ? local.messages : [];
  const incomingMessages = Array.isArray(incoming.messages) ? incoming.messages : [];
  const localStart = messageStart(local);
  const incomingStart = messageStart(incoming);
  const merged = localMessages.slice();
  const localById = new Map<string, number>();
  for (let index = 0; index < merged.length; index++) {
    if (typeof merged[index]?.id === 'string') localById.set(merged[index].id, index);
  }
  let newestSharedIncoming = -1;
  let changed = false;
  for (let index = 0; index < incomingMessages.length; index++) {
    const message = incomingMessages[index];
    const localIndex = typeof message?.id === 'string' ? localById.get(message.id) : undefined;
    if (localIndex == null) continue;
    newestSharedIncoming = index;
    const progress = mergeEqualClockMessage(merged[localIndex], message, liveSession);
    if (JSON.stringify(progress) !== JSON.stringify(merged[localIndex])) {
      merged[localIndex] = progress;
      changed = true;
    }
  }
  const incomingHasLiveTail = incomingMessages.some((message: any) => message?.streaming);
  const localTailTs = localMessages.length ? finiteClock(localMessages[localMessages.length - 1]?.ts) : -1;
  if (incomingHasLiveTail) {
    for (let index = 0; index < incomingMessages.length; index++) {
      const message = incomingMessages[index];
      if (!message?.id || localById.has(message.id)) continue;
      if (newestSharedIncoming >= 0 ? index <= newestSharedIncoming : finiteClock(message.ts) < localTailTs) continue;
      localById.set(message.id, merged.length);
      merged.push(message);
      changed = true;
    }
  }
  if (!changed) return local;
  return {
    ...local,
    messages: merged,
    msgWindowStart: localStart,
    msgTotal: Math.max(
      localStart + merged.length,
      finiteClock(local.msgTotal),
      incomingStart + incomingMessages.length,
      finiteClock(incoming.msgTotal),
    ),
  };
}

function mergeAuthoritativeTranscript(local: Record<string, any>, incoming: Record<string, any>): Record<string, any> {
  const localMessages = Array.isArray(local.messages) ? local.messages : [];
  const incomingMessages = Array.isArray(incoming.messages) ? incoming.messages : [];
  const localStart = messageStart(local);
  const incomingStart = messageStart(incoming);
  const localEnd = localStart + localMessages.length;
  const incomingEnd = incomingStart + incomingMessages.length;

  if (!incomingMessages.length) {
                                                                            
    if (Number(incoming.msgTotal) !== 0) return local;
    return { ...local, messages: [], msgWindowStart: 0, msgTotal: 0 };
  }

  let messages: any[];
  let start: number;
  if (incomingStart <= localStart) {
    messages = incomingMessages.slice();
    start = incomingStart;
  } else if (incomingStart <= localEnd) {
    messages = [...localMessages.slice(0, incomingStart - localStart), ...incomingMessages];
    start = localStart;
  } else {
    const localById = new Map(localMessages.map((message: any, index: number) => [message?.id, index]));
    const incomingSharedIndex = incomingMessages.findIndex((message: any) => localById.has(message?.id));
    if (incomingSharedIndex < 0) {
                                                                          
                                                                                
                                                                               
                                                                         
      messages = incomingMessages.slice();
      start = incomingStart;
    } else {
      const localSharedIndex = localById.get(incomingMessages[incomingSharedIndex]?.id) as number;
      messages = [...localMessages.slice(0, localSharedIndex), ...incomingMessages.slice(incomingSharedIndex)];
      start = localStart;
    }
  }
  return {
    ...local,
    messages,
    msgWindowStart: start,
    msgTotal: Math.max(start + messages.length, finiteClock(incoming.msgTotal), incomingEnd),
  };
}

function overlayFieldClocks(
  base: Record<string, any>,
  local: Record<string, any>,
  incoming: Record<string, any>,
): Record<string, any> {
  const next = { ...base };
  for (const [field, clock] of FIELD_CLOCKS) {
    const localClock = finiteClock(local[clock]);
    const incomingClock = finiteClock(incoming[clock]);
    let winner: Record<string, any>;
    if (localClock === incomingClock) {
                                                                              
                                                                              
                                                                      
      if (localClock <= 0) continue;
      const signature = (source: Record<string, any>) => (
        Object.prototype.hasOwnProperty.call(source, field)
          ? `1:${JSON.stringify(source[field]) ?? 'undefined'}`
          : '0:'
      );
      const localSignature = signature(local);
      const incomingSignature = signature(incoming);
      if (localSignature === incomingSignature) continue;
      winner = localSignature.localeCompare(incomingSignature) >= 0 ? local : incoming;
    } else {
      winner = localClock > incomingClock ? local : incoming;
    }
    if (Object.prototype.hasOwnProperty.call(winner, field)) next[field] = winner[field];
    else delete next[field];
    next[clock] = Math.max(localClock, incomingClock);
  }
  return next;
}

function mergeAppendOnlyUserLog(local: Record<string, any>, incoming: Record<string, any>): any[] | undefined {
  const values = [
    ...(Array.isArray(local.userMessageLog) ? local.userMessageLog : []),
    ...(Array.isArray(incoming.userMessageLog) ? incoming.userMessageLog : []),
  ];
  if (!values.length) return undefined;
  const seen = new Set<string>();
  const merged: any[] = [];
  for (const item of values) {
    if (!item || typeof item !== 'object' || typeof item.content !== 'string') continue;
    const key = `${finiteClock(item.ts)}\u0000${item.content}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  merged.sort((a, b) => finiteClock(a.ts) - finiteClock(b.ts));
  return merged;
}

function legacyCheckpointId(sessionId: string, index: number, raw: any): string {
  const snapshot = Array.isArray(raw?.snapshot) ? raw.snapshot : [];
  const firstId = typeof snapshot[0]?.id === 'string' ? snapshot[0].id : '';
  const lastId = typeof snapshot[snapshot.length - 1]?.id === 'string'
    ? snapshot[snapshot.length - 1].id
    : '';
  let hash = 2166136261;
  const input = [
    sessionId,
    String(index),
    String(raw?.ts || 0),
    String(raw?.label || ''),
    String(raw?.messages || snapshot.length),
    firstId,
    lastId,
  ].join('\u0000');
  for (let offset = 0; offset < input.length; offset++) {
    hash ^= input.charCodeAt(offset);
    hash = Math.imul(hash, 16777619);
  }
  return `checkpoint_legacy_${index.toString(36)}_${(hash >>> 0).toString(36)}`;
}

function compareCheckpointRecords(left: any, right: any): number {
  return finiteClock(left?.ts) - finiteClock(right?.ts)
    || finiteClock(left?.messages) - finiteClock(right?.messages)
    || String(left?.label || '').localeCompare(String(right?.label || ''))
    || (Array.isArray(left?.snapshot) ? left.snapshot.length : 0)
      - (Array.isArray(right?.snapshot) ? right.snapshot.length : 0);
}

function normalizeCheckpoints(sessionId: string, value: unknown): any[] {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, any>();
  for (let index = 0; index < value.length; index++) {
    const raw = value[index];
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.snapshot)) continue;
    const id = typeof raw.id === 'string' && raw.id
      ? raw.id
      : legacyCheckpointId(sessionId, index, raw);
    const ts = Number.isFinite(raw.ts) ? Math.max(0, Math.floor(Number(raw.ts))) : 0;
    const label = typeof raw.label === 'string' && raw.label.trim()
      ? raw.label
      : `Checkpoint ${index + 1}`;
    const messages = Number.isFinite(raw.messages)
      ? Math.max(0, Math.floor(Number(raw.messages)))
      : raw.snapshot.length;
    const checkpoint = raw.id === id
      && raw.ts === ts
      && raw.label === label
      && raw.messages === messages
      ? raw
      : { id, label, ts, messages, snapshot: raw.snapshot };
    const prior = byId.get(id);
    if (!prior || compareCheckpointRecords(prior, checkpoint) < 0) byId.set(id, checkpoint);
  }
  return [...byId.values()].sort((left, right) => (
    finiteClock(left.ts) - finiteClock(right.ts) || left.id.localeCompare(right.id)
  ));
}

function normalizeCheckpointTombstones(value: unknown): Array<{ id: string; deletedAt: number }> {
  if (!Array.isArray(value)) return [];
  const byId = new Map<string, { id: string; deletedAt: number }>();
  for (const raw of value) {
    const id = typeof raw === 'string'
      ? raw
      : typeof raw?.id === 'string'
        ? raw.id
        : '';
    if (!id) continue;
    const deletedAt = typeof raw === 'object' && raw && Number.isFinite(raw.deletedAt)
      ? Math.max(0, Math.floor(Number(raw.deletedAt)))
      : 0;
    const prior = byId.get(id);
    if (!prior || deletedAt > prior.deletedAt) byId.set(id, { id, deletedAt });
  }
  return [...byId.values()].sort((left, right) => (
    left.deletedAt - right.deletedAt || left.id.localeCompare(right.id)
  ));
}

function mergeCheckpointMetadata(
  base: Record<string, any>,
  local: Record<string, any>,
  incoming: Record<string, any>,
): Record<string, any> {
  const next = { ...base };
  const tombstones = normalizeCheckpointTombstones([
    ...normalizeCheckpointTombstones(local.checkpointTombstones),
    ...normalizeCheckpointTombstones(incoming.checkpointTombstones),
  ]);
  const deletedIds = new Set(tombstones.map((tombstone) => tombstone.id));
  const byId = new Map<string, any>();
  for (const checkpoint of [
    ...normalizeCheckpoints(String(local.id || incoming.id || ''), local.checkpoints),
    ...normalizeCheckpoints(String(local.id || incoming.id || ''), incoming.checkpoints),
  ]) {
    if (deletedIds.has(checkpoint.id)) continue;
    const prior = byId.get(checkpoint.id);
    if (!prior || compareCheckpointRecords(prior, checkpoint) < 0) byId.set(checkpoint.id, checkpoint);
  }
  const checkpoints = [...byId.values()].sort((left, right) => (
    finiteClock(left.ts) - finiteClock(right.ts) || left.id.localeCompare(right.id)
  ));
  if (checkpoints.length) next.checkpoints = checkpoints;
  else delete next.checkpoints;
  if (tombstones.length) next.checkpointTombstones = tombstones;
  else delete next.checkpointTombstones;
  return next;
}

function receiptIds(messages: unknown, field: 'textEntryIds' | 'attachmentIds'): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(messages)) return ids;
  for (const message of messages) {
    const receipt = message?.[QUEUE_RECEIPT];
    for (const id of uniqueStrings(receipt?.[field])) ids.add(id);
  }
  return ids;
}

function mergeQueueMetadata(
  base: Record<string, any>,
  local: Record<string, any>,
  incoming: Record<string, any>,
): Record<string, any> {
  const next = { ...base };
  const tombstones = new Set([
    ...uniqueStrings(local[QUEUE_TOMBSTONES]),
    ...uniqueStrings(incoming[QUEUE_TOMBSTONES]),
  ]);
  const entriesById = new Map<string, any>();
  for (const source of [local[QUEUE_ENTRIES], incoming[QUEUE_ENTRIES]]) {
    if (!Array.isArray(source)) continue;
    for (const entry of source) {
      if (entry && typeof entry.id === 'string' && typeof entry.text === 'string') entriesById.set(entry.id, entry);
    }
  }
  for (const id of [
    ...receiptIds(local.messages, 'textEntryIds'),
    ...receiptIds(incoming.messages, 'textEntryIds'),
  ]) {
    if (entriesById.has(id)) tombstones.add(id);
  }
  const entries = orderQueueEntries(
    [...entriesById.values()].filter((entry) => !tombstones.has(entry.id)),
  );
  if (entriesById.size || tombstones.size) {
    next.queued = entries.map((entry) => entry.text);
    if (entries.length) next[QUEUE_ENTRIES] = entries;
    else delete next[QUEUE_ENTRIES];
    if (tombstones.size) next[QUEUE_TOMBSTONES] = [...tombstones];
    else delete next[QUEUE_TOMBSTONES];
  }

  const attachmentTombstones = new Set([
    ...uniqueStrings(local[ATTACHMENT_TOMBSTONES]),
    ...uniqueStrings(incoming[ATTACHMENT_TOMBSTONES]),
  ]);
  const attachmentsById = new Map<string, any>();
  for (const [sessionId, source] of [
    [String(local.id || ''), local[QUEUED_ATTACHMENTS]],
    [String(incoming.id || ''), incoming[QUEUED_ATTACHMENTS]],
  ] as Array<[string, unknown]>) {
    if (!Array.isArray(source)) continue;
    for (let index = 0; index < source.length; index++) {
      const attachment = source[index];
      if (!attachment || typeof attachment !== 'object') continue;
      const currentId = attachment?.[ATTACHMENT_ID];
      const id = typeof currentId === 'string' && currentId
        ? currentId
        : legacyQueuedAttachmentId(sessionId, index, attachment);
      if (!attachmentsById.has(id)) {
        attachmentsById.set(id, currentId ? attachment : { ...attachment, [ATTACHMENT_ID]: id });
      }
    }
  }
  for (const id of [
    ...receiptIds(local.messages, 'attachmentIds'),
    ...receiptIds(incoming.messages, 'attachmentIds'),
  ]) {
    if (attachmentsById.has(id)) attachmentTombstones.add(id);
  }
  const attachments = orderQueuedAttachments(
    [...attachmentsById.values()]
      .filter((attachment) => !attachmentTombstones.has(attachment[ATTACHMENT_ID])),
  );
  if (attachmentsById.size || attachmentTombstones.size) {
    if (attachments.length) next[QUEUED_ATTACHMENTS] = attachments;
    else delete next[QUEUED_ATTACHMENTS];
    if (attachmentTombstones.size) next[ATTACHMENT_TOMBSTONES] = [...attachmentTombstones];
    else delete next[ATTACHMENT_TOMBSTONES];
  }
  return next;
}

                                                                              
export function mergeCanonicalSession(
  local: Record<string, any>,
  incoming: Record<string, any>,
  liveSession = false,
): Record<string, any> {
  const localMetadataClock = finiteClock(local.updatedAt);
  const incomingMetadataClock = finiteClock(incoming.updatedAt);
  const localActivityClock = finiteClock(local.lastActivityAt);
  const incomingActivityClock = finiteClock(incoming.lastActivityAt);
  const metadataBase = localMetadataClock > incomingMetadataClock ? local : incoming;
  let merged = overlayFieldClocks(metadataBase, local, incoming);

  let transcript = local;
  if (incomingActivityClock > localActivityClock) transcript = mergeAuthoritativeTranscript(local, incoming);
  else if (incomingActivityClock === localActivityClock) {
    transcript = mergeEqualClockTranscript(local, incoming, liveSession);
  }
  merged.messages = Array.isArray(transcript.messages) ? transcript.messages : [];
  if (Object.prototype.hasOwnProperty.call(transcript, 'msgWindowStart')) merged.msgWindowStart = transcript.msgWindowStart;
  else delete merged.msgWindowStart;
  if (Object.prototype.hasOwnProperty.call(transcript, 'msgTotal')) merged.msgTotal = transcript.msgTotal;
  else delete merged.msgTotal;
  merged.lastActivityAt = Math.max(localActivityClock, incomingActivityClock);

  const userMessageLog = mergeAppendOnlyUserLog(local, incoming);
  if (userMessageLog) merged.userMessageLog = userMessageLog;
  else delete merged.userMessageLog;
  merged = mergeQueueMetadata(merged, local, incoming);
  merged = mergeCheckpointMetadata(merged, local, incoming);
  return merged;
}

   
                                                                               
                                                                               
                                                                               
   
export function mergeSessionStoreDelta(
  canonicalRaw: unknown,
  incomingRaw: unknown,
  meta: SessionStoreDeltaMeta = {},
  options: SessionStoreMergeOptions = {},
): SessionStoreMergeResult {
  const canonical = canonicalRaw && typeof canonicalRaw === 'object' && !Array.isArray(canonicalRaw)
    ? canonicalRaw as Record<string, unknown>
    : {};
  const incoming = incomingRaw && typeof incomingRaw === 'object' && !Array.isArray(incomingRaw)
    ? incomingRaw as Record<string, unknown>
    : {};
  const canonicalSessions = Array.isArray(canonical.sessions) ? canonical.sessions.filter(validSession) : [];
  const incomingSessions = Array.isArray(incoming.sessions) ? incoming.sessions.filter(validSession) : [];
  const canonicalById = new Map(canonicalSessions.map((session) => [session.id, session]));
  const explicitPartial = Array.isArray(meta.dirtyIds) && !meta.allDirty;
  const allDirty = !explicitPartial;
  const requestedRemoved = uniqueStrings(meta.removedIds);
  const removed = new Set(requestedRemoved);
  let sessions: Record<string, any>[];
  let changedIds: string[];

  if (allDirty) {
    const seen = new Set<string>();
    sessions = [];
    for (const incomingSession of incomingSessions) {
      if (seen.has(incomingSession.id) || removed.has(incomingSession.id)) continue;
      seen.add(incomingSession.id);
      const local = canonicalById.get(incomingSession.id);
      sessions.push(local
        ? mergeCanonicalSession(local, incomingSession, options.liveSessionIds?.has(incomingSession.id))
        : incomingSession);
    }
    for (const local of canonicalSessions) if (!seen.has(local.id)) removed.add(local.id);
    changedIds = sessions.map((session) => session.id);
  } else {
    const dirty = uniqueStrings(meta.dirtyIds);
    const dirtySet = new Set(dirty);
    sessions = canonicalSessions.filter((session) => !removed.has(session.id));
    const resultIndex = new Map(sessions.map((session, index) => [session.id, index]));
    changedIds = [];
    for (const incomingSession of incomingSessions) {
      if (!dirtySet.has(incomingSession.id) || removed.has(incomingSession.id)) continue;
      const index = resultIndex.get(incomingSession.id);
      const local = canonicalById.get(incomingSession.id);
      const merged = local
        ? mergeCanonicalSession(local, incomingSession, options.liveSessionIds?.has(incomingSession.id))
        : incomingSession;
      if (index == null) {
        resultIndex.set(incomingSession.id, sessions.length);
        sessions.push(merged);
      } else {
        sessions[index] = merged;
      }
      changedIds.push(incomingSession.id);
    }
  }

  const store = { ...canonical, ...incoming, sessions } as SessionStoreMergeResult['store'];
  return { store, changedIds, removedIds: [...removed], allDirty };
}
