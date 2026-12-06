                                    
  
                                                                              
                                                                          
                                                                               
                                                                               
                     
  
                                                                               
                                                                            
                                                                                 
                                                                            
                                                    
                                                                                
                                                                                 
                                
                                                                                 
                                        
                                                                                   
                                                                                 
                                                                             
                                                        
  
                                                                              
                                     

import {
  forcePersistNow,
  getSessionQueueEntries,
  mergeSessionQueueTombstones,
  QUEUED_ATTACHMENT_ID_FIELD,
  removeAcceptedSessionQueueEntries,
  SESSION_QUEUE_ENTRIES_FIELD,
  SESSION_QUEUE_TOMBSTONES_FIELD,
  SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD,
  SESSION_QUEUED_ATTACHMENTS_FIELD,
  useSessions,
  type QueueDeliveryReceipt,
  type SessionQueueEntry,
} from '../stores/sessions';
import { nanoid } from 'nanoid';
import * as streamManager from './streamManager';
import type { Attachment } from '../types';

                                                                           
                                                                             
                                                            
                                                 
type Sender = (
  text: string,
  attachments: Attachment[],
  accept: () => void,
  receipt: QueueDeliveryReceipt,
) => boolean | Promise<boolean>;

const senders = new Map<string, Sender>();
const busy = new Set<string>();
                                                                              
                                                                           
                                                                              
                                                     
const durabilityBarriers = new Map<string, Promise<boolean>>();
                                                                              
                                                                                 
                                                                                  
                                                                                
                                                                                
const ACTIVE_MISMATCH_GRACE_MS = 2_000;
const activeMismatchSince = new Map<string, number>();
let loop: ReturnType<typeof setInterval> | null = null;
let kickTimer: ReturnType<typeof setTimeout> | null = null;
const pendingDrainIds = new Set<string>();

function stopDrainTimers(): void {
  if (loop) {
    clearInterval(loop);
    loop = null;
  }
  if (kickTimer) {
    clearTimeout(kickTimer);
    kickTimer = null;
  }
  pendingDrainIds.clear();
}

function scheduleDrain(sessionId: string): void {
  if (!sessionId) return;
  pendingDrainIds.add(sessionId);
  if (kickTimer) return;
  kickTimer = setTimeout(() => {
    kickTimer = null;
    const ids = Array.from(pendingDrainIds);
    pendingDrainIds.clear();
    for (const id of ids) void drainSession(id);
  }, 0);
}

                                                                   
                                                                                
                                                                           
                                                                       
                                                   
type TurnEndedObserver = (sessionId: string) => void;
const turnEndedObservers = new Set<TurnEndedObserver>();

                                                                         
                      
export function registerTurnEndedObserver(fn: TurnEndedObserver): () => void {
  turnEndedObservers.add(fn);
  return () => {
    turnEndedObservers.delete(fn);
  };
}

                                                                            
                                                                             
                                                                               
                                                                              
                                                                             
const queuedAttachments = new Map<string, Attachment[]>();
let lastQueuedAttachmentClock = 0;

function newQueuedAttachmentId(): string {
  lastQueuedAttachmentClock = Math.max(Date.now(), lastQueuedAttachmentClock + 1);
  return `attachment_${lastQueuedAttachmentClock.toString(36)}_${nanoid(8)}`;
}

function withAttachmentQueueId(attachment: Attachment, fresh = false): Attachment {
  const currentId = (attachment as any)[QUEUED_ATTACHMENT_ID_FIELD];
  return {
    ...attachment,
    [QUEUED_ATTACHMENT_ID_FIELD]: !fresh && typeof currentId === 'string' && currentId
      ? currentId
      : newQueuedAttachmentId(),
  } as Attachment;
}

function attachmentQueueId(attachment: Attachment): string | undefined {
  const id = (attachment as any)?.[QUEUED_ATTACHMENT_ID_FIELD];
  return typeof id === 'string' && id ? id : undefined;
}

function attachmentForDelivery(attachment: Attachment): Attachment {
  const copy = { ...attachment } as any;
  delete copy[QUEUED_ATTACHMENT_ID_FIELD];
  return copy as Attachment;
}

function attachmentQueueFor(sessionId: string): Attachment[] {
  const session = useSessions.getState().sessions.find((item) => item.id === sessionId) as any;
  if (!session) {
    queuedAttachments.delete(sessionId);
    return [];
  }
  const raw = Array.isArray(session[SESSION_QUEUED_ATTACHMENTS_FIELD])
    ? session[SESSION_QUEUED_ATTACHMENTS_FIELD] as Attachment[]
    : [];
  if (raw.length === 0) {
    queuedAttachments.delete(sessionId);
    return [];
  }
  const cached = queuedAttachments.get(sessionId);
  if (
    cached?.length === raw.length
    && raw.every((attachment, index) => {
      const id = attachmentQueueId(attachment);
      return !!id && attachmentQueueId(cached[index]) === id;
    })
  ) return cached;
  const persisted = raw.map((attachment) => withAttachmentQueueId(attachment));
  queuedAttachments.set(sessionId, persisted);
  return persisted;
}

function writeAttachmentQueueToSession(sessionId: string, attachments: readonly Attachment[]): void {
  const nextAttachments = attachments.map((attachment) => ({ ...attachment }));
  if (nextAttachments.length) queuedAttachments.set(sessionId, nextAttachments);
  else queuedAttachments.delete(sessionId);
  useSessions.setState((state) => ({
    sessions: state.sessions.map((session) => {
      if (session.id !== sessionId) return session;
      const next = { ...session } as any;
      if (nextAttachments.length) next[SESSION_QUEUED_ATTACHMENTS_FIELD] = nextAttachments;
      else delete next[SESSION_QUEUED_ATTACHMENTS_FIELD];
      return next;
    }),
  }));
}
                                                                             
                                                                           
                                                                                 
const recoveredSteerReceipts = new Map<string, number>();
const RECOVERED_STEER_RECEIPT_CAP = 256;

export function mergeUnconsumedSteers(current: string[], unconsumed: readonly string[]): string[] {
  const valid = unconsumed.filter((text): text is string => typeof text === 'string' && text.trim().length > 0);
  return valid.length ? [...current, ...valid] : current;
}

                                                                              
                                                                    
export function queueUnconsumedSteers(
  sessionId: string | null | undefined,
  requestId: string | null | undefined,
  unconsumed: readonly string[] | null | undefined,
): number {
  if (!sessionId || !requestId || !Array.isArray(unconsumed) || unconsumed.length === 0) return 0;
  const valid = unconsumed.filter((text): text is string => typeof text === 'string' && text.trim().length > 0);
  if (valid.length === 0) return 0;
  const receiptKey = `${sessionId}::${requestId}`;
  if (recoveredSteerReceipts.has(receiptKey)) return 0;
  recoveredSteerReceipts.set(receiptKey, Date.now());
  while (recoveredSteerReceipts.size > RECOVERED_STEER_RECEIPT_CAP) {
    const oldest = recoveredSteerReceipts.keys().next().value;
    if (typeof oldest !== 'string') break;
    recoveredSteerReceipts.delete(oldest);
  }
  useSessions.getState().setSessionQueue(sessionId, (current) => mergeUnconsumedSteers(current, valid));
  return valid.length;
}

   
                                                                            
                                                                              
                                                                             
                                                              
   
export async function supersedeLocalStream(sessionId: string): Promise<boolean> {
  if (!sessionId) return false;
                                                                                 
                                                                          
  const reqId = streamManager.stop(sessionId);
  try { useSessions.getState().setStreaming(sessionId, false); } catch {}
  if (reqId) {
    let unconsumed: string[] = [];
    try {
      const receipt = await window.api.claude.cancel(reqId);
      if (receipt?.unconsumed?.length) unconsumed = receipt.unconsumed;
    } catch {}
    if (useSessions.getState().sessions.some((session) => session.id === sessionId)) {
      queueUnconsumedSteers(sessionId, reqId, unconsumed);
    }
  }
  notifyTurnEnded(sessionId);
  return !!reqId;
}

export function addQueuedAttachments(sessionId: string, atts: Attachment[]): void {
  if (!sessionId || !atts?.length) return;
  const cur = attachmentQueueFor(sessionId);
  writeAttachmentQueueToSession(sessionId, [
    ...cur,
    ...atts.map((attachment) => withAttachmentQueueId(attachment, true)),
  ]);
  useSessions.getState().persist(sessionId);
}

                                                                           
                                                     
export function peekQueuedAttachments(sessionId: string | null | undefined): Attachment[] {
  if (!sessionId) return [];
  return attachmentQueueFor(sessionId).slice();
}

export function hasQueuedAttachments(sessionId: string | null | undefined): boolean {
  return !!sessionId && attachmentQueueFor(sessionId).length > 0;
}

                                                                               
                                                                      
export function registerSender(sessionId: string, fn: Sender): void {
  if (!sessionId) return;
  senders.set(sessionId, fn);
  ensureLoop();
                                                                                  
                                                                                
                                                                               
                                                                          
                                                                                
                                     
  if (queueFor(sessionId).length || hasQueuedAttachments(sessionId)) {
    scheduleDrain(sessionId);
  }
}

                                                                  
export function dropSender(sessionId: string): void {
  senders.delete(sessionId);
  busy.delete(sessionId);
  durabilityBarriers.delete(sessionId);
  activeMismatchSince.delete(sessionId);
  queuedAttachments.delete(sessionId);
  for (const key of recoveredSteerReceipts.keys()) {
    if (key.startsWith(`${sessionId}::`)) recoveredSteerReceipts.delete(key);
  }
  if (senders.size === 0) stopDrainTimers();
}

export function hasSender(sessionId: string | null | undefined): boolean {
  return !!sessionId && senders.has(sessionId);
}

function removeAcceptedAttachments(sessionId: string, snapshot: readonly Attachment[]): Attachment[] {
  const current = attachmentQueueFor(sessionId);
  if (snapshot.length === 0) return current.slice();
  const acceptedIds = new Set(
    snapshot.map(attachmentQueueId).filter((id): id is string => !!id),
  );
  const acceptedLegacy = new Set(snapshot.filter((attachment) => !attachmentQueueId(attachment)));
                                                                               
                                                                            
                                                                            
                                                                                  
  return current.filter((attachment) => {
    const id = attachmentQueueId(attachment);
    return id ? !acceptedIds.has(id) : !acceptedLegacy.has(attachment);
  });
}

function queueFor(sessionId: string): string[] {
  const s = useSessions.getState().sessions.find((x) => x.id === sessionId);
  return Array.isArray(s?.queued) ? (s!.queued as string[]) : [];
}

function queueEntriesFor(sessionId: string): SessionQueueEntry[] {
  const session = useSessions.getState().sessions.find((item) => item.id === sessionId) as any;
  return getSessionQueueEntries(
    sessionId,
    queueFor(sessionId),
    session?.[SESSION_QUEUE_ENTRIES_FIELD],
  );
}

function hasLiveRenderMarker(sessionId: string): boolean {
  const state = useSessions.getState();
  const session = state.sessions.find((s) => s.id === sessionId);
  return !!state.streamingSessions[sessionId]
    || !!session?.messages?.some((message: any) => message?.streaming === true);
}

function reconcileStaleActiveHandle(sessionId: string): void {
  if (!streamManager.isActive(sessionId)) return;
                                                                                  
                                                                                 
                                                        
  if (hasLiveRenderMarker(sessionId)) {
    activeMismatchSince.delete(sessionId);
    return;
  }
  const now = Date.now();
  const mismatchAt = activeMismatchSince.get(sessionId) ?? now;
  if (!activeMismatchSince.has(sessionId)) activeMismatchSince.set(sessionId, mismatchAt);
  if (now - mismatchAt < ACTIVE_MISMATCH_GRACE_MS) return;

  const reqId = streamManager.stop(sessionId);
  activeMismatchSince.delete(sessionId);
  if (reqId) {
    try {
      void window.api.claude.cancel(reqId).then((receipt) => {
        if (receipt?.unconsumed?.length) {
          queueUnconsumedSteers(sessionId, reqId, receipt.unconsumed);
          notifyTurnEnded(sessionId);
        }
      }).catch(() => {});
    } catch {}
  }
  try { useSessions.getState().setStreaming(sessionId, false); } catch {}
}

function isIdle(sessionId: string): boolean {
                                                                                 
                                                                          
                                                                 
  reconcileStaleActiveHandle(sessionId);
  if (!streamManager.isActive(sessionId)) {
    activeMismatchSince.delete(sessionId);
                                                                            
                                                                            
                                                                              
                                                     
    if (hasLiveRenderMarker(sessionId)) return false;
    return true;
  }
  return !streamManager.isActive(sessionId);
}

async function persistAcceptedTurn(sessionId: string): Promise<boolean> {
                                                                               
                                                                               
                                        
  for (let attempt = 0; attempt < 3; attempt++) {
    if (await forcePersistNow(sessionId)) return true;
    await new Promise<void>((resolve) => setTimeout(resolve, 50 * (attempt + 1)));
  }
  return false;
}

async function waitForDurability(barrier: Promise<boolean>, timeoutMs: number): Promise<boolean> {
  if (timeoutMs <= 0) return false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      barrier,
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function trackDurabilityBarrier(sessionId: string, barrier: Promise<boolean>): Promise<boolean> {
  durabilityBarriers.set(sessionId, barrier);
  void barrier.then((durable) => {
                                                                                
                                                                               
                                       
    if (durable && durabilityBarriers.get(sessionId) === barrier) {
      durabilityBarriers.delete(sessionId);
    }
  });
  return barrier;
}

   
                                                                            
                                                                                  
                                                                              
                                                                                 
   
export async function confirmDelivery(sessionId: string, timeoutMs = 3_000): Promise<boolean> {
  if (!sessionId) return false;
  const deadline = Date.now() + Math.max(250, timeoutMs);
  while (Date.now() <= deadline) {
    const state = useSessions.getState();
    if (!state.sessions.some((s) => s.id === sessionId)) return false;
    const pending = queueFor(sessionId).length > 0 || hasQueuedAttachments(sessionId);
    if (!pending) {
      const barrier = durabilityBarriers.get(sessionId);
      if (!barrier) return true;
      if (await waitForDurability(barrier, deadline - Date.now())) return true;
      if (Date.now() >= deadline) return false;
                                                                           
                                                                             
                                                                               
                         
      const retry = trackDurabilityBarrier(sessionId, persistAcceptedTurn(sessionId));
      return waitForDurability(retry, deadline - Date.now());
    }
                                                                                 
    if (hasLiveRenderMarker(sessionId)) {
                                                                               
                                                                           
                                                                               
                                                                              
                                                                             
      return waitForDurability(persistAcceptedTurn(sessionId), deadline - Date.now());
    }
                                                                                 
                                                                                 
    void drainSession(sessionId);
    await new Promise<void>((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

   
                                                                                  
                                                                             
                           
   
async function deliverSnapshot(
  sessionId: string,
  textSnapshot: SessionQueueEntry[],
): Promise<boolean> {
  const fn = senders.get(sessionId);
  if (!fn) return false;
  const attachmentSnapshot = peekQueuedAttachments(sessionId);
  if (textSnapshot.length === 0 && attachmentSnapshot.length === 0) return false;
  const combined = textSnapshot.length === 1
    ? textSnapshot[0].text
    : textSnapshot.map((entry) => entry.text).join('\n\n');
  const acceptedIds = new Set(textSnapshot.map((entry) => entry.id));
  const receipt: QueueDeliveryReceipt = {
    textEntryIds: [...acceptedIds],
    attachmentIds: attachmentSnapshot
      .map(attachmentQueueId)
      .filter((id): id is string => !!id),
  };
  busy.add(sessionId);
  let accepted = false;
  let acceptanceBarrier: Promise<boolean> | null = null;
  const commitAccepted = () => {
    if (accepted) return;
                                                                            
                                                                                
                                                                               
                                                                       
    const state = useSessions.getState();
    const session = state.sessions.find((item) => item.id === sessionId);
    if (!session) return;
    const currentText = Array.isArray(session.queued) ? session.queued : [];
    const remainingEntries = removeAcceptedSessionQueueEntries(
      getSessionQueueEntries(
        sessionId,
        currentText,
        (session as any)[SESSION_QUEUE_ENTRIES_FIELD],
      ),
      acceptedIds,
    );
    const remainingText = remainingEntries.map((entry) => entry.text);
    const remainingAttachments = removeAcceptedAttachments(sessionId, attachmentSnapshot);
    const acceptedAttachmentIds = receipt.attachmentIds;
                                                                                
                                                           
    useSessions.setState((currentState) => ({
      sessions: currentState.sessions.map((currentSession) => {
        if (currentSession.id !== sessionId) return currentSession;
        const next = { ...currentSession, queued: remainingText } as any;
        if (remainingEntries.length) next[SESSION_QUEUE_ENTRIES_FIELD] = remainingEntries;
        else delete next[SESSION_QUEUE_ENTRIES_FIELD];
        const tombstones = mergeSessionQueueTombstones(
          (currentSession as any)[SESSION_QUEUE_TOMBSTONES_FIELD],
          acceptedIds,
        );
        if (tombstones.length) next[SESSION_QUEUE_TOMBSTONES_FIELD] = tombstones;
        else delete next[SESSION_QUEUE_TOMBSTONES_FIELD];
        if (remainingAttachments.length) next[SESSION_QUEUED_ATTACHMENTS_FIELD] = remainingAttachments;
        else delete next[SESSION_QUEUED_ATTACHMENTS_FIELD];
        const attachmentTombstones = mergeSessionQueueTombstones(
          (currentSession as any)[SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD],
          acceptedAttachmentIds,
        );
        if (attachmentTombstones.length) {
          next[SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD] = attachmentTombstones;
        } else {
          delete next[SESSION_QUEUED_ATTACHMENT_TOMBSTONES_FIELD];
        }
        return next;
      }),
    }));
    getSessionQueueEntries(sessionId, remainingText, remainingEntries);
    if (remainingAttachments.length) queuedAttachments.set(sessionId, remainingAttachments);
    else queuedAttachments.delete(sessionId);
    accepted = true;
    acceptanceBarrier = trackDurabilityBarrier(sessionId, persistAcceptedTurn(sessionId));
  };
  try {
    const reported = await Promise.resolve(fn(
      combined,
      attachmentSnapshot.map(attachmentForDelivery),
      commitAccepted,
      receipt,
    ));
                                                                           
                                                                             
    if (reported === true) commitAccepted();
  } catch {
                                                                             
                                                                               
  } finally {
    busy.delete(sessionId);
  }
  if (!accepted) return false;
  return acceptanceBarrier ? await acceptanceBarrier : false;
}

export async function drainSession(sessionId: string | null | undefined): Promise<void> {
  if (!sessionId) return;
  if (busy.has(sessionId)) return;
  if (!isIdle(sessionId)) return;
  const q = queueFor(sessionId);
                                                                              
                                                        
  if (!q.length && !hasQueuedAttachments(sessionId)) return;
  if (!senders.has(sessionId)) return;                                                            
                                                                                   
                                                                                     
  const all = queueEntriesFor(sessionId);
  await deliverSnapshot(sessionId, all);
}

                                                                            
                                                                    
export async function drainQueuedItem(sessionId: string | null | undefined, index: number): Promise<boolean> {
  if (!sessionId || busy.has(sessionId) || !isIdle(sessionId)) return false;
  const item = queueEntriesFor(sessionId)[index];
  if (!item) return false;
  return deliverSnapshot(sessionId, [item]);
}

                                                                   
export function notifyTurnEnded(sessionId: string | null | undefined): void {
  if (!sessionId) return;
                                                                   
  scheduleDrain(sessionId);
                                                                             
                                             
  for (const fn of turnEndedObservers) {
    try {
      fn(sessionId);
    } catch {
                                           
    }
  }
}

function ensureLoop(): void {
  if (loop) return;
  loop = setInterval(() => {
    const state = useSessions.getState();
    const live = new Set(state.sessions.map((s) => s.id));
                                                       
    for (const id of Array.from(senders.keys())) {
      if (!live.has(id)) dropSender(id);
    }
    if (senders.size === 0) {
      stopDrainTimers();
      return;
    }
    for (const s of state.sessions) {
                                                                            
                                                                               
                                                                               
                                                                             
                                                 
      if (state.streamingSessions[s.id] && !streamManager.isActive(s.id)) {
        state.setStreaming(s.id, false);
      }
      if ((Array.isArray(s.queued) && s.queued.length) || hasQueuedAttachments(s.id)) void drainSession(s.id);
    }
  }, 1000);
}

                                                                    
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', stopDrainTimers);
}
