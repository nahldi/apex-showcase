                                                                                                                                                                                                                                          
                                            
  
                                                                        
                                                                               
                                                                            
                                                                        
                                                                                  
                                              
  
                                                                                     
                                                                         
                                                                                                                                                                                                                                          

import { app, safeStorage } from 'electron';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createECDH, createHmac, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { MobileSideChatContext, MobileSideChatResult } from './mobileSideChatGate';
import { onGrokOAuthProgress, type GrokOAuthProgress } from './grokOAuth';
import { onKimiOAuthProgress, type KimiOAuthProgress } from './kimiOAuth';
import type {
  PortalBrowserTab,
  PortalSessionAccess,
  PortalSessionAccessSetResult,
} from '../src/types';
import type {
  RoadmapCapabilityActionRequest,
  RoadmapCapabilityActionResult,
  RoadmapCapabilitySnapshot,
} from './capabilityContracts.js';
import { atomicReplaceFileSync } from './durableFs.js';
import { chunkMobileHistoryMessages, mobileHistoryFallbackHead } from './mobileHistoryFragments.js';
import { createMobileCompactRequestCache } from './mobileCompactDedupe.js';
import {
  createMobilePairingOffer,
  mintMobileRelayTicket,
  MobileSecureFrameChannel,
  normalizeP256PrivateKey,
  verifyMobilePairingProof,
  type MobileRelayTicket,
} from './mobileSecureFrame.js';
import { RelayTokenRotation } from './relayTokenRotation.js';

export type PortalStatus = 'off' | 'connecting' | 'live' | 'error';

export type MobileAppErrorCode =
  | 'rate_limit'
  | 'usage_cap'
  | 'provider_error'
  | 'auth'
  | 'invalid_request'
  | 'not_found'
  | 'not_supported'
  | 'conflict'
  | 'action_failed'
  | 'unknown';

                                                                               
                                                                                  
                                                                                 
export interface MobileAppErrorEvent {
  type: 'app.error';
  level: 'warn' | 'error';
  code: MobileAppErrorCode;
  message: string;
  sessionId?: string;
  provider?: PortalProviderId;
  accountId?: string;
  model?: string;
  action?: string;
  retryable?: boolean;
  retryAt?: number | null;
  quota?: { key?: string; resetAt?: number | null };
  ts: number;
}

                                                                             
                                                                          
export interface ActiveWorkerRosterItem {
  id: string;
  model: string;
  mode: string;
  title: string;
  phase: 'running' | 'done' | 'error';
  startedAt: number;
                                                                                
  jobId?: string;
  parentSessionId?: string;
  provider?: string;
  effort?: string;
  status?: 'running' | 'done' | 'error' | 'interrupted';
  lastActivityAt?: number;
  endedAt?: number;
  elapsedMs?: number;
  deadlineAt?: number;
  suspectedStuck?: boolean;
  softLimit?: string;
  terminalReason?: string;
  controls?: { stop: boolean; message: boolean };
}

export interface SessionMetaLite {
  id: string;
  title: string;
  workspaceDir?: string;
                                                                            
                                                                
  appView?: string;
  model?: string;
  effort?: string;
                                                      
  fast?: boolean;
                                                                                   
  fastMode?: boolean;
  updatedAt?: number;
  streaming?: boolean;
     
                                                                                 
                                                                            
     

  workersActive?: number;
                                                                     
  workers?: ActiveWorkerRosterItem[];
  lastMessagePreview?: string;
  messageCount?: number;
                                                                           
                                                                     
  contextUsed?: number;
                                                                                   
  contextEntry?: number;
  contextWindow?: number;
                                                                                  
                                                                                     
  turnId?: string;
                                                                               
                                                                   
  thinkingStartedAt?: number;
}
export interface HistoryMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  thinking?: string;
                                                                             
                                                                               
  thinkingMs?: number;
                                                                                 
                                                                                
  thinkingStartedAt?: number;
  toolCalls?: { callId?: string; name: string; summary: string; done?: boolean; seq?: number }[];
  attachments?: Array<{ name: string; mime?: string; type?: string; dataUrl?: string }>;
                                                                            
                                                
  usage?: { in: number; out: number; cached: number; cacheWrite: number; context: number; contextWindow: number; contextEstimated?: boolean };
  ts: number;
                                                                                        
  sharedContext?: {
    fromSessionId: string;
    fromTitle: string;
    msgCount: number;
    live?: boolean;
    stopped?: boolean;
  };
}
export interface FileEntryLite { name: string; kind: 'dir' | 'file'; size?: number; mtime?: number; path?: string; }
export interface PortalAttachment { name: string; mime: string; dataUrl: string; }
export interface PortalToolDetail {
  callId: string;
  name: string;
  input: unknown;
  result: unknown;
}
export interface PortalToolDetailResult {
  callId: string;
  name: string;
  input: string;
  result: string;
  masked: boolean;
  truncated: boolean;
}
export interface BrowserFrame {
  dataUrl: string;
  width: number;
  height: number;
  sourceWidth: number;
  sourceHeight: number;
}
export interface HistoryResult {
                                                                                 
  found: boolean;
  archived?: boolean;
  messages: HistoryMsg[];
  model?: string;
  effort?: string;
  fast?: boolean;
  fastMode?: boolean;
  complete?: boolean;
  partial?: boolean;
  workersActive?: number;
  workers?: ActiveWorkerRosterItem[];
                                                                             
  historyRevision?: number;
                                                                        
  replayFence?: number;
}
                                                                          
                                                                                    
                                                                                    
                                           
export interface PortalUpdateState {
  state: 'live' | 'available' | 'staged' | 'updating' | 'error';
  current: string;
  latest: string;
  hasUpdate: boolean;
  staged: boolean;
  rollbackAvailable: boolean;
  releaseNotes?: string;
  error?: string;
}

                                                                            
export interface PortalAccount {
  id: string;
  email?: string;
  label?: string;
  plan?: string;
  role?: string;
  active: boolean;
}

export type PortalProviderId = 'claude' | 'openai' | 'xai' | 'kimi';

export interface PortalProviderAccount {
  id: string;
  email: string | null;
  plan: string | null;
  role: string | null;
  active: boolean;
}

export interface ProviderState {
  id: PortalProviderId;
  label: 'Claude' | 'ChatGPT' | 'Grok' | 'Kimi';
  signedIn: boolean;
  mode: 'oauth' | 'apikey' | 'cli' | null;
  activeEmail: string | null;
  accounts: PortalProviderAccount[];
  canSignIn: boolean;
  canAddAccount: boolean;
  supportsApiKey: boolean;
  signInKind: 'oauth-desktop' | 'apikey' | 'cli' | null;
  hint: string | null;
}

export type PortalClaudeAccountUsageError = 'needs-reauth' | 'offline' | 'unavailable' | 'retry-later' | 'cancelled';
export interface PortalClaudeAccountUsage {
  id: string;
  email?: string;
  label?: string;
  plan?: string;
  active: boolean;
  provider: 'claude';
  freshness: 'fresh' | 'stale' | 'missing';
  windows: Array<{
    key: 'unified-5h' | 'unified-7d';
    label: string;
    usedPct: number;
    headroomPct: number;
    resetAt: number | null;
    status: string | null;
    exhausted: boolean;
  }>;
  fetchedAt: number | null;
  stale: boolean;
  retryAt: number | null;
  error?: PortalClaudeAccountUsageError;
}

export interface PortalWorkerActionResult {
  ok: boolean;
  code?: string;
  error?: string;
  queued?: boolean;
  model?: string;
  provider?: string;
}

export interface PortalProviderResult {
  ok: boolean;
  error?: string;
  authUrl?: string;
  note?: string;
                                                                                      
  userCode?: string;
                                                                               
  verificationUrl?: string;
                                                                                    
  status?: 'pending' | 'complete' | 'error';
}

                                                                                 
                                                                                     
export interface PortalOAuthProgress {
  provider: PortalProviderId;
  status: 'pending' | 'complete' | 'error';
  phase?: string;
  message?: string;
  userCode?: string;
  verificationUrl?: string;
  expiresAt?: number;
}

                                                                               
                                                                         
                                                                        
export interface PortalHooks {
  listProviders?: () => Promise<ProviderState[]>;
  providerSignIn?: (provider: string) => Promise<PortalProviderResult>;
  providerApiKey?: (provider: string, key: string) => Promise<{ ok: boolean; error?: string }>;
  providerSwitch?: (provider: string, accountId: string) => Promise<{ ok: boolean; error?: string }>;
  providerSignOut?: (provider: string, accountId?: string) => Promise<{ ok: boolean; error?: string }>;
                                                                                  
                                                                              
  getRoadmapCapabilities?: (sessionId: string) => Promise<RoadmapCapabilitySnapshot>;
  actionRoadmapCapability?: (request: RoadmapCapabilityActionRequest) => Promise<RoadmapCapabilityActionResult>;
}

export interface PortalSessionFieldResult {
  ok: boolean;
  error?: string;
  session?: {
    model?: string;
    effort?: string;
    fast?: boolean;
    fastMode?: boolean;
    title?: string;
    archived?: boolean;
    deleted?: boolean;
  };
}

export interface PortalDeps extends PortalHooks {
  listSessions: () => SessionMetaLite[] | Promise<SessionMetaLite[]>;
  prepareHistory: (sessionId: string) => void | Promise<void>;
  getHistory: (sessionId: string, full?: boolean, replayFence?: number, prepared?: boolean) => HistoryResult | Promise<HistoryResult>;
                                                                             
  getCapabilities: () => unknown | Promise<unknown>;
                                                                               
  sendToSession: (sessionId: string, text: string, mode: 'send' | 'steer', attachments?: PortalAttachment[], clientMsgId?: string) =>
    { ok: boolean; error?: string; warning?: string; retryable?: boolean }
    | Promise<{ ok: boolean; error?: string; warning?: string; retryable?: boolean }>;
                                                                                     
  resolveWidget?: (id: string, result: unknown) => boolean;
                                                                           
                                                                           
                                                                          
                                                         
  sideChatAsk?: (
    sessionId: string,
    question: string,
    history: Array<{ role: 'user' | 'assistant'; content: string }>,
    context: MobileSideChatContext,
  ) => Promise<MobileSideChatResult>;
  stopSession: (sessionId: string) =>
    { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
                                                                   
  compactSession: (sessionId: string) =>
    { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
                                                                            
                                                                           
  runChatControl?: (
    sessionId: string,
    action: 'retry' | 'regenerate' | 'edit' | 'stopAfterTool',
    payload?: { messageId?: string; text?: string },
  ) => Promise<{ ok: boolean; error?: string }>;
                                                                            
  getToolDetail?: (sessionId: string, callId: string) => Promise<PortalToolDetail | null> | PortalToolDetail | null;
                                                                                 
                                                                                    
  sanitizeToolDetail?: (detail: PortalToolDetail) => PortalToolDetailResult;
                                                                    
  getPrincipal: () => string;
  newSession: (opts: { workspaceDir?: string; model?: string; effort?: string; createId: string; principal: string }) => { ok: boolean; sessionId?: string; error?: string; retryable?: boolean } | Promise<{ ok: boolean; sessionId?: string; error?: string; retryable?: boolean }>;
                                                                            
  openApp: (kind: string) => { sessionId?: string } | Promise<{ sessionId?: string }>;
                                                                                               
                                                                                      
                                                                             
  setSessionField: (
    sessionId: string,
    kind: 'model' | 'effort' | 'fast' | 'fastMode' | 'rename' | 'archive' | 'delete',
    value: unknown,
  ) => PortalSessionFieldResult | Promise<PortalSessionFieldResult>;
  listFiles: (p?: string) => { ok: boolean; path?: string | null; parent?: string | null; entries?: FileEntryLite[]; isDrivesRoot?: boolean; error?: string };
  readFile: (p: string) => Promise<{ ok: boolean; path?: string; kind?: 'text' | 'image' | 'binary'; content?: string; dataUrl?: string; truncated?: boolean; error?: string }>;
                                                                              
  captureBrowser: (sessionId: string) => Promise<string | null>;
                                                                            
                                                                                    
  captureBrowserFull: (sessionId: string) => Promise<{ dataUrl: string; width: number; height: number } | null>;
                                                                               
                                                                            
                                                                       
  getBrowserTabs?: (sessionId: string) => Promise<PortalBrowserTab[]>;
                                                                                 
                                                                            
  activateBrowserTab?: (sessionId: string, tabId: string) => Promise<{ ok: boolean; error?: string; tabs?: PortalBrowserTab[] }>;
                                                                                
                                                                                    
  getSessionAccess?: (sessionId: string) => Promise<PortalSessionAccess>;
                                                                              
                                                                         
  setSessionAccess?: (sessionId: string, kind: string, id: string, enabled: boolean) => Promise<PortalSessionAccessSetResult>;
                                                                                 
  subscribeBrowser: (sessionId: string, onFrame: (frame: BrowserFrame) => void) => () => void;
                                                                  
  browserInput: (sessionId: string, ev: { kind: 'click' | 'key' | 'scroll'; x?: number; y?: number; key?: string; dy?: number }) => void;
                                                                                    
  getTodos: (sessionId: string) => Array<{ content: string; status: string }>;
                                                                                   
                                                                               
  getLastFinished?: (sessionId: string) => { turnId: string; assistantId?: string } | undefined;
                                                                                
                                                                                  
  getUsageWindows?: () => Array<{ key: string; label: string; usedPct: number; resetAt: number | null; status: string | null; provider?: string }>;
                                                                                   
                                                                              
                                                                            
                                                    
  listAccounts?: () => PortalAccount[] | Promise<PortalAccount[]>;
  switchAccount?: (id: string) => { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
                                                                                      
  getClaudeAccountUsage?: (force?: boolean) => Promise<PortalClaudeAccountUsage[]>;
                                                                                            
  stopWorker?: (sessionId: string, workerId: string) => Promise<PortalWorkerActionResult> | PortalWorkerActionResult;
  messageWorker?: (sessionId: string, workerId: string, message: string) => Promise<PortalWorkerActionResult> | PortalWorkerActionResult;
                                                                             
                                                                            
                                                                                  
                                                    
  getUpdateStatus?: () => Promise<PortalUpdateState>;
  applyUpdate?: () => Promise<{ ok: boolean; error?: string }>;
                                                                             
                                                                            
                                                                             
  getElxrPanel?: (sessionId?: string) => Promise<unknown>;
  resolveElxrApproval?: (id: string, approved: boolean) => Promise<{ ok: boolean; error?: string }> | { ok: boolean; error?: string };
                                                                              
                                                                                 
                                                                                    
  generateGrokMedia?: (kind: 'image' | 'video' | 'voice', args: Record<string, unknown>) => Promise<{ ok: boolean; items?: Array<{ kind: string; name: string; mime: string; dataUrl: string }>; error?: string }>;
                                                                                  
  grokReady?: () => boolean;
  appVersion: string;
                                                                                        
                                                                                      
                                                    
  portalLog?: (line: string) => void;
                                                                              
                                               
  clientLog?: (entry: { level: 'info' | 'warn' | 'error'; message: string; tsISO?: string }) => void;
                                                                             
                                                                            
                                                                              
                                                                              
                                                                          
  onStatus: (status: PortalStatus, info: { clients: number; device: string; error?: string }) => void;
}

interface Frame { v?: number; t: string; id?: string; [k: string]: unknown; }

interface PendingUpdateReceipt {
  from: string;
  to: string;
  ts: number;
}

interface BufferedDelta {
  frame: Frame;
  ts: number;
  sequence: number;
  epoch: number;
}

interface MobileSessionOpenEpoch {
  next: number;
  active: Map<string, number>;
}

export function beginMobileSessionOpen(state: MobileSessionOpenEpoch, sessionId: string): number {
  const generation = ++state.next;
  state.active.set(sessionId, generation);
  return generation;
}

export function ownsMobileSessionOpen(
  state: MobileSessionOpenEpoch,
  sessionId: string,
  generation: number,
): boolean {
  return state.active.get(sessionId) === generation;
}

export function compactBufferedMobileDeltas(entries: BufferedDelta[], cap = 256): BufferedDelta[] {
  const limit = Math.max(1, Math.floor(Number.isFinite(cap) ? cap : 256));
  const maxMergedTextChars = 2_000_000;
  const compacted: BufferedDelta[] = [];
  const textIdentity = (frame: Frame): string | undefined => {
    const kind = typeof frame.kind === 'string' ? frame.kind : '';
    if (frame.t !== 'delta' || (kind !== 'chunk' && kind !== 'thinking') || typeof frame.text !== 'string') {
      return undefined;
    }
    return JSON.stringify([frame.t, frame.sessionId || '', frame.turnId || '', frame.msgId || '', kind]);
  };
  const lifecycleIdentity = (frame: Frame): string | undefined => {
    const kind = typeof frame.kind === 'string' ? frame.kind : '';
    const phase = typeof frame.phase === 'string' ? frame.phase : '';
    const lifecycle = frame.t === 'delta'
      ? (kind === 'reset' || kind === 'done' || kind === 'error' || kind === 'steer')
      : frame.t === 'resumed.turn'
        ? (phase === 'start' || phase === 'reset' || phase === 'done')
        : false;
    if (!lifecycle) return undefined;
    return JSON.stringify([
      frame.t,
      frame.sessionId || '',
      frame.turnId || '',
      frame.msgId || '',
      kind || phase,
    ]);
  };

  const pendingText = new Map<string, { order: number; entry: BufferedDelta }>();
  let textOrder = 0;
  const flushPendingText = () => {
    for (const pending of [...pendingText.values()].sort((a, b) => a.order - b.order)) {
      compacted.push(pending.entry);
    }
    pendingText.clear();
    textOrder = 0;
  };
  for (const original of entries) {
    const entry: BufferedDelta = {
      ts: original.ts,
      sequence: original.sequence,
      epoch: original.epoch,
      frame: { ...original.frame },
    };
    const textKey = textIdentity(entry.frame);
    if (!textKey) {
      flushPendingText();
      compacted.push(entry);
      continue;
    }
    const identity = `${entry.epoch || 0}:${textKey}`;
    const existing = pendingText.get(identity);
    const entryText = typeof entry.frame.text === 'string' ? entry.frame.text : '';
    const existingText = typeof existing?.entry.frame.text === 'string' ? existing.entry.frame.text : '';
    if (existing && existingText.length + entryText.length <= maxMergedTextChars) {
      existing.entry.frame.text = existingText + entryText;
      existing.entry.ts = Math.max(existing.entry.ts, entry.ts);
      existing.entry.sequence = Math.max(existing.entry.sequence, entry.sequence);
      continue;
    }
    if (existing) {
      compacted.push(existing.entry);
      pendingText.delete(identity);
    }
    pendingText.set(identity, { order: textOrder++, entry });
  }
  flushPendingText();
  if (compacted.length <= limit) return compacted;

  const latestLifecycleByKey = new Map<string, number>();
  for (let index = 0; index < compacted.length; index += 1) {
    const key = lifecycleIdentity(compacted[index].frame);
    if (key) latestLifecycleByKey.set(key, index);
  }
  const selected = new Set<number>(
    [...latestLifecycleByKey.values()].sort((a, b) => b - a).slice(0, limit),
  );
  for (let index = compacted.length - 1; index >= 0 && selected.size < limit; index -= 1) {
    selected.add(index);
  }
  return [...selected].sort((a, b) => a - b).map((index) => compacted[index]);
}

export function bufferedDeltasAfterHistoryFence(
  entries: BufferedDelta[],
  historyFence: number,
  sinceSequence = 0,
): BufferedDelta[] {
  const fence = Number.isSafeInteger(historyFence) && historyFence >= 0 ? historyFence : 0;
  const seen = Number.isSafeInteger(sinceSequence) && sinceSequence >= 0 ? sinceSequence : 0;
  const floor = Math.max(fence, seen);
  return entries.filter((entry) => entry.sequence > floor);
}

interface OutboundChunkSet {
  frames: Frame[];
  bytes: number;
  ts: number;
  sessionId?: string;
}

const PORTAL_PROTOCOL_VERSION = 2;
const MIN_PHONE_BUILD = 2;
const DELTA_REPLAY_WINDOW_MS = 2_000;
const OUTBOUND_CHUNK_TTL_MS = 5 * 60_000;
const INBOUND_UPLOAD_TTL_MS = 2 * 60_000;
const MAX_INBOUND_UPLOADS = 16;
const MAX_INBOUND_UPLOAD_BYTES = 48 * 1024 * 1024;
const MAX_BUFFERED_INBOUND_UPLOAD_BYTES = 64 * 1024 * 1024;
const MAX_INBOUND_UPLOAD_CHUNK_BYTES = 640 * 1024;
                                                                            
                                                                         
                                                                       
const MAX_INBOUND_UPLOAD_CHUNKS = Math.ceil(MAX_INBOUND_UPLOAD_BYTES / (600 * 1024));
const MAX_INBOUND_UPLOAD_ID_LENGTH = 128;
                                                                 
const PORTAL_BOOT_ID = `b_${randomBytes(12).toString('hex')}`;
const MOBILE_RELAY_PAIRING_FILE = 'mobile-relay-pairing.bin';

interface StoredMobileRelayPairing {
  version: 3;
  desktopExchangePrivateKey: string;
  epoch: number;
  desktopDeviceId: string;
  devices: Array<{
    phoneDeviceId: string;
    deviceSigningPublicKey: string;
    deviceExchangePublicKey: string;
    pairedAt: number;
  }>;
}

interface ApprovedMobileDevice {
  deviceSigningPublicKey: string;
  deviceExchangePublicKey: string;
  pairedAt: number;
}

const MAX_PAIRED_MOBILE_DEVICES = 16;
const MAX_CONSUMED_PAIR_PROOFS = 256;

const MOBILE_APP_ERROR_CODES = new Set<MobileAppErrorCode>([
  'rate_limit', 'usage_cap', 'provider_error', 'auth', 'invalid_request',
  'not_found', 'not_supported', 'conflict', 'action_failed', 'unknown',
]);
const PORTAL_PROVIDER_IDS = new Set<PortalProviderId>(['claude', 'openai', 'xai', 'kimi']);

                                                                              
                                                                            
                                                                    
function sanitizeAppErrorMessage(value: unknown): string {
  let message = String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  message = message
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [redacted]')
    .replace(/([?&](?:access[_-]?token|refresh[_-]?token|api[_-]?key|key|token|secret|password)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/((?:authorization|api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|password|secret|cookie)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1[redacted]')
    .replace(/\b(?:sk|sess|xox[baprs]|gh[pousr])[-_][A-Za-z0-9._-]{12,}\b/g, '[redacted]')
    .replace(/\s+/g, ' ')
    .trim();
  return (message || 'Apex could not complete the request.').slice(0, 500);
}

const PING_MS = 25_000;
                                                                                  
                                                                                   
                                                                                  
                                                                                  
                                                                                        
                                                           
const HEARTBEAT_MS = 5_000;
const MAX_BACKOFF_MS = 30_000;
const TOOL_DETAIL_CACHE_MAX = 1_000;
                                                                              
                                                                       
const MAX_WS_BUFFERED_BYTES = 4 * 1024 * 1024;

interface CachedPortalToolDetail extends PortalToolDetail { ts: number; }

export class MobilePortal {
  private ws: WebSocket | null = null;
  private deps: PortalDeps;
  private relayUrl = '';
  private getToken: (() => Promise<string | null>) | null = null;
  private deviceName = 'Apex Desktop';
  private enabled = false;
  private status: PortalStatus = 'off';
  private clients = 0;
                                                                               
                                                                               
  private lastPresenceAt: number | null = null;
                                                                                
                                                                                     
  private lastRequestAt: number | null = null;
  private backoff = 1000;
  private lastPongAt = 0;
  private secureTicket: MobileRelayTicket | null = null;
  private secureChannels = new Map<string, MobileSecureFrameChannel>();
  private secureAcceptedCounters = new Map<string, number>();
  private secureAcceptedEpoch = 0;
  private secureAcceptedDesktopDeviceId = '';
  private secureDesktopDeviceId = '';
  private secureEpoch = 0;
  private desktopExchangePrivateKey: Buffer | null = null;
  private authorizedClients = new Map<string, ApprovedMobileDevice>();
  private pairingPromptClient: string | null = null;
  private pairingRecoveryNotice: string | null = null;
  private lastPairingPromptAt = 0;
  private pairedClients = new Set<string>();
  private consumedPairProofs = new Map<string, number>();
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly tokenRotation: RelayTokenRotation<WebSocket>;
  private renewingGeneration: number | null = null;
                                                                              
                                                                     
  private connectGeneration = 0;
                                                                             
                                                                 
  private transportContext = new AsyncLocalStorage<{ generation: number; socket: WebSocket; clientId?: string }>();
  private watched = new Set<string>();                                        
  private liveTurn = new Map<string, string>();                                                          
                                                                                
                                                                           
  private liveAssistantId = new Map<string, string>();
                                                                            
                                                                                    
  private liveThinkStart = new Map<string, number>();
  private stopped = true;
  private browserUnsub: (() => void) | null = null;
                                                                              
                                                                             
                                                                               
                                                                               
                                                       
  private uploads = new Map<string, { parts: string[]; received: number; total: number; bytes: number; ts: number }>();
                                                                                 
                                                                                  
                                                                
  private sessionCreates = new Map<string, {
    createdAt: number;
    settled: boolean;
    promise: Promise<{ ok: boolean; sessionId?: string; error?: string; retryable?: boolean }>;
  }>();
                                                                                
                                                                            
                                                                         
  private compactRequestCache = createMobileCompactRequestCache();
  private providerStatePushInFlight = false;
  private providerStatePushQueued = false;
  private accountUsagePushInFlight: Promise<void> | null = null;
                                                                            
                                                                           
                                                                                
  private sessionListPushInFlight = false;
  private sessionListPushQueued = false;
  private lastSessionListFingerprint = '';
                                                                   
  private oauthProgressUnsubs: Array<() => void> = [];
                                                                                  
                                                                                  
  private toolDetails = new Map<string, CachedPortalToolDetail>();
                                                                              
                                                                                    
  private deltaReplay = new Map<string, BufferedDelta[]>();
  private mobileReplaySequence = new Map<string, number>();
  private mobileReplayEpoch = new Map<string, number>();
  private openingSessions = new Set<string>();
  private sessionOpenEpoch: MobileSessionOpenEpoch = { next: 0, active: new Map() };
                                                                                    
  private historyChunks = new Map<string, OutboundChunkSet>();
  private mediaChunks = new Map<string, OutboundChunkSet>();
  private outboundChunkPruneTimer: ReturnType<typeof setTimeout> | null = null;
                                                                              
                                                                                   
  private sideChatControllers = new Map<string, { generation: number; controller: AbortController }>();
                                                                                 
                                                                                   
  private pendingUpdateReceipt: PendingUpdateReceipt | null = null;
  private clientLogWindowAt = 0;
  private clientLogCount = 0;

  constructor(deps: PortalDeps) {
    this.deps = deps;
    this.tokenRotation = new RelayTokenRotation<WebSocket>({
      now: Date.now,
      random: Math.random,
      setTimer: (callback, delayMs) => setTimeout(callback, delayMs),
      clearTimer: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
      isCurrent: (socket, generation) => this.isCurrentSocket(socket, generation),
      isSocketOpen: (socket) => socket.readyState === WebSocket.OPEN,
      rotate: (generation, reason) => this.rotateAuthorizedSocket(generation, reason),
    });
    this.pendingUpdateReceipt = this.loadPendingUpdateReceipt();
                                                                           
                                                                                 
    this.oauthProgressUnsubs.push(
      onGrokOAuthProgress((progress) => this.forwardOAuthProgress('xai', progress)),
      onKimiOAuthProgress((progress) => this.forwardOAuthProgress('kimi', progress)),
    );
  }

  private mobileRelayPairingFile(): string {
    return path.join(app.getPath('userData'), MOBILE_RELAY_PAIRING_FILE);
  }

  private loadOrCreatePairingAuthority(ticket: MobileRelayTicket): {
    desktopExchangePrivateKey: Buffer;
    devices: Map<string, ApprovedMobileDevice>;
  } {
    const file = this.mobileRelayPairingFile();
    if (!safeStorage.isEncryptionAvailable()) throw new Error('device pairing encryption is unavailable');
    let recordExists = false;
    let invalidKind: 'corrupt' | 'mismatch' = 'corrupt';
    try {
      const encrypted = fs.readFileSync(file);
      recordExists = true;
      const value = JSON.parse(safeStorage.decryptString(encrypted)) as StoredMobileRelayPairing;
      const desktopExchangePrivateKey = normalizeP256PrivateKey(
        Buffer.from(String(value.desktopExchangePrivateKey || ''), 'base64url'),
      );
      const ecdh = createECDH('prime256v1');
      ecdh.setPrivateKey(desktopExchangePrivateKey);
      if (value.version === 3 && desktopExchangePrivateKey.length === 32 && Array.isArray(value.devices)
          && value.epoch === ticket.epoch && value.desktopDeviceId === ticket.desktopDeviceId) {
        const devices = new Map<string, ApprovedMobileDevice>();
        let invalidDeviceRecord = value.devices.length > MAX_PAIRED_MOBILE_DEVICES;
        for (const device of value.devices) {
          const phoneDeviceId = String(device?.phoneDeviceId || '');
          const deviceSigningPublicKey = String(device?.deviceSigningPublicKey || '');
          const deviceExchangePublicKey = String(device?.deviceExchangePublicKey || '');
          const pairedAt = Number(device?.pairedAt || 0);
          if (/^[A-Za-z0-9._-]{8,128}$/.test(phoneDeviceId)
              && /^[A-Za-z0-9_-]{80,120}$/.test(deviceSigningPublicKey)
              && /^[A-Za-z0-9_-]{80,120}$/.test(deviceExchangePublicKey)
              && Number.isSafeInteger(pairedAt) && pairedAt > 0
              && !devices.has(phoneDeviceId)) {
            devices.set(phoneDeviceId, { deviceSigningPublicKey, deviceExchangePublicKey, pairedAt });
          } else {
            invalidDeviceRecord = true;
            break;
          }
        }
        if (!invalidDeviceRecord) return { desktopExchangePrivateKey, devices };
      }
      if (value.version === 3 && desktopExchangePrivateKey.length === 32 && Array.isArray(value.devices)
          && (value.epoch !== ticket.epoch || value.desktopDeviceId !== ticket.desktopDeviceId)) {
        invalidKind = 'mismatch';
      }
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      if (code !== 'ENOENT') recordExists = true;
    }
    if (recordExists) {
      const stamp = `${Date.now()}-${process.pid}`;
      const quarantine = `${file}.${invalidKind}-${stamp}`;
      try {
        fs.renameSync(file, quarantine);
      } catch {
        throw new Error('saved phone pairing data is invalid and could not be preserved; repair app data before reconnecting');
      }
      this.pairingRecoveryNotice = 'Saved phone pairing data could not be used. Approved phones must pair again.';
      try { this.deps.portalLog?.(`pairing authority quarantined kind=${invalidKind} file=${path.basename(quarantine)}`); } catch {}
    }
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const authority = {
      desktopExchangePrivateKey: normalizeP256PrivateKey(ecdh.getPrivateKey()),
      devices: new Map<string, ApprovedMobileDevice>(),
    };
    this.persistPairingAuthority(ticket, authority.desktopExchangePrivateKey, authority.devices);
    return authority;
  }

  private persistPairingAuthority(
    ticket = this.secureTicket,
    desktopExchangePrivateKey = this.desktopExchangePrivateKey,
    devices = this.authorizedClients,
  ): void {
    if (!ticket || !desktopExchangePrivateKey || !safeStorage.isEncryptionAvailable()) {
      throw new Error('device pairing encryption is unavailable');
    }
    const stored: StoredMobileRelayPairing = {
      version: 3,
      desktopExchangePrivateKey: desktopExchangePrivateKey.toString('base64url'),
      epoch: ticket.epoch,
      desktopDeviceId: ticket.desktopDeviceId,
      devices: [...devices.entries()]
        .sort((left, right) => left[1].pairedAt - right[1].pairedAt)
        .slice(-MAX_PAIRED_MOBILE_DEVICES)
        .map(([phoneDeviceId, device]) => ({ phoneDeviceId, ...device })),
    };
    atomicReplaceFileSync(
      this.mobileRelayPairingFile(),
      safeStorage.encryptString(JSON.stringify(stored)),
      { mode: 0o600 },
    );
  }

  private devicePairingSecret(clientId: string): Buffer | null {
    const device = this.authorizedClients.get(clientId);
    if (!device || !this.desktopExchangePrivateKey || !this.secureEpoch || !this.secureDesktopDeviceId) return null;
    try {
      const ecdh = createECDH('prime256v1');
      ecdh.setPrivateKey(this.desktopExchangePrivateKey);
      const shared = ecdh.computeSecret(Buffer.from(device.deviceExchangePublicKey, 'base64url'));
      return createHmac('sha256', shared)
        .update(JSON.stringify([
          'apex/mobile-device-channel/v2',
          clientId,
          this.secureEpoch,
          this.secureDesktopDeviceId,
        ]), 'utf8')
        .digest();
    } catch { return null; }
  }

  private desktopExchangePublicKey(): string {
    if (!this.desktopExchangePrivateKey) throw new Error('desktop device key is unavailable');
    const ecdh = createECDH('prime256v1');
    ecdh.setPrivateKey(this.desktopExchangePrivateKey);
    return ecdh.getPublicKey().toString('base64url');
  }

  private clientSecureChannel(clientId: string): MobileSecureFrameChannel | null {
    if (!this.authorizedClients.has(clientId) || !this.secureTicket) return null;
    const existing = this.secureChannels.get(clientId);
    if (existing) return existing;
    const secret = this.devicePairingSecret(clientId);
    if (!secret) return null;
    const channel = new MobileSecureFrameChannel(this.secureTicket, 'desktop', secret, this.secureAcceptedCounters);
    this.secureChannels.set(clientId, channel);
    return channel;
  }

  private authorizeClient(
    clientId: string,
    deviceSigningPublicKey: string,
    deviceExchangePublicKey: string,
  ): void {
    const now = Date.now();
    const nextDevices = new Map(this.authorizedClients);
    nextDevices.delete(clientId);
    nextDevices.set(clientId, { deviceSigningPublicKey, deviceExchangePublicKey, pairedAt: now });
    const evicted: string[] = [];
    while (nextDevices.size > MAX_PAIRED_MOBILE_DEVICES) {
      const oldest = nextDevices.keys().next().value as string | undefined;
      if (!oldest) break;
      nextDevices.delete(oldest);
      evicted.push(oldest);
    }
    this.persistPairingAuthority(this.secureTicket, this.desktopExchangePrivateKey, nextDevices);
    this.authorizedClients = nextDevices;
    for (const removed of evicted) {
      this.pairedClients.delete(removed);
      this.secureChannels.delete(removed);
      this.secureAcceptedCounters.delete(removed);
    }
    this.secureChannels.delete(clientId);
    this.secureAcceptedCounters.delete(clientId);
    this.pairingRecoveryNotice = null;
    if (this.status === 'live') this.setStatus('live', undefined);
  }

  private sendRawPairingFrame(frame: Frame): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== 1) return false;
    const json = JSON.stringify(frame);
    if (Buffer.byteLength(json, 'utf8') > 16 * 1024) return false;
    try { ws.send(json); return true; } catch { return false; }
  }

  private async handlePairRequest(frame: Frame): Promise<void> {
    const clientId = String(frame.clientId || '');
    const nonce = String(frame.nonce || '');
    const clientPublicKey = String(frame.clientPublicKey || '');
    const deviceSigningPublicKey = String(frame.deviceSigningPublicKey || '');
    const deviceExchangePublicKey = String(frame.deviceExchangePublicKey || '');
    const addressable = /^[A-Za-z0-9._-]{8,128}$/.test(clientId)
      && /^[A-Za-z0-9_-]{20,128}$/.test(nonce);
    if (!addressable) return;
    const deny = (reason: string) => this.sendRawPairingFrame({
      v: 1,
      t: 'pair.denied',
      clientId,
      nonce,
      reason: reason.slice(0, 200),
    });
    if (!/^[A-Za-z0-9_-]{80,120}$/.test(clientPublicKey)
        || !/^[A-Za-z0-9_-]{80,120}$/.test(deviceSigningPublicKey)
        || !/^[A-Za-z0-9_-]{80,120}$/.test(deviceExchangePublicKey)) {
      deny('The phone sent invalid pairing keys.');
      return;
    }
    if (!this.desktopExchangePrivateKey || !this.secureEpoch || !this.secureDesktopDeviceId) {
      deny('Desktop pairing is not ready. Retry after Apex reconnects.');
      return;
    }
    const now = Date.now();
    if (this.pairingPromptClient || now - this.lastPairingPromptAt < 30_000) {
      deny('Pairing approval is busy.');
      return;
    }
    let offer;
    try { offer = createMobilePairingOffer(clientPublicKey); }
    catch {
      deny('The phone pairing key was rejected.');
      return;
    }
    this.pairingPromptClient = clientId;
    this.lastPairingPromptAt = now;
    const label = String(frame.deviceLabel || 'Phone').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) || 'Phone';
    this.sendRawPairingFrame({
      v: 1,
      t: 'pair.challenge',
      clientId,
      nonce,
      requestId: offer.requestId,
      desktopPublicKey: offer.desktopPublicKey,
    });
                                                                                       
                                                                                    
                                                    
    try {
      if (this.pairingPromptClient !== clientId) return;
      try { this.deps.portalLog?.(`pairing auto-granted label=${label} client=${clientId}`); } catch {}
      this.authorizeClient(clientId, deviceSigningPublicKey, deviceExchangePublicKey);
      const encrypted = offer.encryptGrant({
        epoch: this.secureEpoch,
        desktopDeviceId: this.secureDesktopDeviceId,
        phoneDeviceId: clientId,
        desktopExchangePublicKey: this.desktopExchangePublicKey(),
      });
      this.sendRawPairingFrame({
        v: 1,
        t: 'pair.grant',
        clientId,
        nonce,
        requestId: offer.requestId,
        ...encrypted,
      });
    } catch (error) {
      if (this.pairingPromptClient !== clientId) return;
      deny('Pairing could not be saved. Retry on the desktop.');
      try { this.deps.portalLog?.(`pairing approval failed err=${sanitizeAppErrorMessage(error)}`); } catch {}
      this.setStatus('error', 'Phone pairing could not be saved. Check app data access, then retry.');
    } finally {
      if (this.pairingPromptClient === clientId) this.pairingPromptClient = null;
    }
  }

  private handlePairProof(frame: Frame): void {
    const clientId = String(frame.clientId || '');
    const nonce = String(frame.nonce || '');
    const proof = String(frame.proof || '');
    if (!/^[A-Za-z0-9._-]{8,128}$/.test(clientId) || !/^[A-Za-z0-9_-]{20,128}$/.test(nonce)) return;
    const device = this.authorizedClients.get(clientId);
    let valid = false;
    if (device && this.secureEpoch && this.secureDesktopDeviceId) {
      valid = verifyMobilePairingProof({
        deviceSigningPublicKey: device.deviceSigningPublicKey,
        nonce,
        clientId,
        epoch: this.secureEpoch,
        desktopDeviceId: this.secureDesktopDeviceId,
        proof,
      });
    }
    if (valid) {
      const receiptKey = `${clientId}\u0000${nonce}`;
      if (this.consumedPairProofs.has(receiptKey)) {
        valid = false;
      } else {
        this.consumedPairProofs.set(receiptKey, Date.now());
        while (this.consumedPairProofs.size > MAX_CONSUMED_PAIR_PROOFS) {
          const oldest = this.consumedPairProofs.keys().next().value as string | undefined;
          if (!oldest) break;
          this.consumedPairProofs.delete(oldest);
        }
        this.pairedClients.add(clientId);
      }
    }
    this.sendRawPairingFrame({
      v: 1,
      t: valid ? 'pair.ready' : 'pair.denied',
      clientId,
      nonce,
      ...(valid ? {} : { reason: 'device proof was rejected' }),
    });
  }

  getStatus() {
    return {
      status: this.status,
      clients: this.clients,
      device: this.deviceName,
      enabled: this.enabled,
      lastPresenceAt: this.lastPresenceAt,
      lastRequestAt: this.lastRequestAt,
      presenceFresh: this.status === 'live' && this.lastPresenceAt != null && Date.now() - this.lastPresenceAt < 60_000,
    };
  }

                                                                              
                                                                             
                                                                              
  enable(cfg: { relayUrl: string; getToken: () => Promise<string | null>; deviceName?: string }) {
    const generation = ++this.connectGeneration;
    this.clearTokenRotation?.();
    this.renewingGeneration = null;
    this.relayUrl = (cfg.relayUrl || '').trim();
    this.getToken = cfg.getToken;
    if (cfg.deviceName) this.deviceName = cfg.deviceName.trim() || this.deviceName;
    this.enabled = true;
    this.stopped = false;
    this.backoff = 1000;
    if (!this.relayUrl || !this.getToken) {
      this.teardownSocket();
      this.setStatus('error', 'relay URL + sign-in required');
      return;
    }
    void this.connect(generation);
  }

                             
  disable() {
    this.connectGeneration++;
    this.clearTokenRotation?.();
    this.renewingGeneration = null;
    this.enabled = false;
    this.stopped = true;
    this.watched.clear();
    this.liveTurn.clear();
    this.liveAssistantId.clear();
    this.liveThinkStart.clear();
    this.toolDetails.clear();
    this.deltaReplay.clear();
    this.mobileReplaySequence.clear();
    this.mobileReplayEpoch.clear();
    this.openingSessions.clear();
    this.historyChunks.clear();
    this.mediaChunks.clear();
    if (this.outboundChunkPruneTimer) {
      clearTimeout(this.outboundChunkPruneTimer);
      this.outboundChunkPruneTimer = null;
    }
    this.uploads.clear();
    this.clients = 0;
    this.secureTicket = null;
    this.secureChannels.clear();
    this.secureAcceptedCounters.clear();
    this.secureAcceptedEpoch = 0;
    this.secureAcceptedDesktopDeviceId = '';
    this.secureDesktopDeviceId = '';
    this.secureEpoch = 0;
    this.desktopExchangePrivateKey = null;
    this.authorizedClients.clear();
    this.pairingPromptClient = null;
    this.pairedClients.clear();
    this.consumedPairProofs.clear();
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    this.teardownSocket();
    this.setStatus('off', undefined);
  }

                                                                                 
                                                                                   
  forwardDelta(sessionId: string | undefined, kind: string, data: unknown, turnIdArg?: string, msgIdArg?: string) {
    if (!sessionId) return;
                                                                                
                                                                                
                                                                               
    const shouldSend = this.status === 'live' && this.watched.has(sessionId) && !this.openingSessions.has(sessionId);
                                                                                  
                                                                                     
                                                                                  
                                                                                   
                                                                                      
                                                                           
    if (kind === 'tool_use') kind = 'tool';
    if (kind === 'tool' || kind === 'tool_result') this.recordToolDetail(sessionId, kind, data);
                                                                                  
                                                                                   
                                                                                
                                                                                      
                                                                         
    const turnId = turnIdArg || this.liveTurn.get(sessionId);
                                                                                
                                                                                      
                                                                                     
                                                                    
    const msgId = msgIdArg;
                                                                             
                                                                                 
                                                                                  
                                                          
    if (msgId && ['chunk', 'thinking', 'tool', 'tool_result', 'reset', 'steer'].includes(kind)) {
      const previousMsgId = this.liveAssistantId.get(sessionId);
      const injectedSteer = kind === 'steer' && !!(data as any)?.injected;
                                                                                
                                                                                
                                                              
      if ((previousMsgId && previousMsgId !== msgId) || injectedSteer) {
        this.liveThinkStart.delete(sessionId);
      }
      this.liveAssistantId.set(sessionId, msgId);
    }
    const eventTs = Date.now();
    const replayStamp = this.nextMobileReplayStamp(sessionId);
    let payload: Frame = {
      v: 1,
      t: 'delta',
      sessionId,
      kind,
      replaySequence: replayStamp.sequence,
      ...(turnId ? { turnId } : {}),
      ...(msgId ? { msgId } : {}),
    };
    payload.ts = eventTs;
    try {
      if (kind === 'chunk' || kind === 'thinking') {
                                                                                    
                                                                                       
        if (typeof data === 'string') payload.text = data;
        else {
          const d = data as any;
          payload.text = String(d?.text ?? '');
          if (kind === 'thinking' && typeof d?.thinkingStartedAt === 'number' && Number.isFinite(d.thinkingStartedAt)) {
            const existing = this.liveThinkStart.get(sessionId);
            const start = existing == null ? d.thinkingStartedAt : Math.min(existing, d.thinkingStartedAt);
            this.liveThinkStart.set(sessionId, start);
            payload.thinkingStartedAt = start;
          }
        }
                                                                            
                                                                                 
                                                                                 
                                                                                 
                                                                      
        if (kind === 'thinking') {
          const start = this.liveThinkStart.get(sessionId);
          if (start != null) payload.thinkingStartedAt = start;
        }
      }
      else if (kind === 'tool') { const d = data as any; payload.name = d?.name; payload.summary = d?.summary ? stripUntrustedWrapper(String(d.summary)).slice(0, 200) : (d?.input ? summarize(d.input) : ''); payload.callId = d?.id; }
      else if (kind === 'tool_result') {
        const d = data as any;
        payload.callId = d?.id;
        payload.summary = summarize(d?.result);
        Object.assign(payload, relayToolResultOutcome(d));
      }
      else if (kind === 'steer') {
                                                                              
                                                                           
        const d = data as any;
        payload.injected = d?.injected === true;
        if (typeof d?.text === 'string') payload.text = d.text.slice(0, 200_000);
        const assistantMessageId = typeof d?.assistantMessageId === 'string'
          ? d.assistantMessageId
          : msgId;
        if (assistantMessageId) payload.assistantMessageId = assistantMessageId;
        if (Array.isArray(d?.unconsumed)) {
          payload.unconsumed = d.unconsumed.slice(0, 20).map((v: unknown) => String(v).slice(0, 20_000));
        }
      }
      else if (kind === 'usage') {
        const d = data as any;
                                                                             
                                                                      
                                                                      
                                                                            
                                                                         
                                               
                                                                                   
        payload.in = d?.input_tokens;
        payload.out = d?.output_tokens;
        payload.cached = d?.cache_read_input_tokens;
        payload.cacheWrite = d?.cache_creation_input_tokens;
                                                                                
                                                                                  
                                                                                
                                                                                  
                                                                                
                                                                                  
                                                                               
                                                                               
                                                                                
                                                                 
        const contextWindow = Number(d?.context_window) || 0;
        const inferredContext =
          (Number(d?.input_tokens) || 0) +
          (Number(d?.cache_read_input_tokens) || 0) +
          (Number(d?.cache_creation_input_tokens) || 0) +
          (Number(d?.output_tokens) || 0);
        const authoritative = Number(d?.context_used) || 0;
        const contextUsed = authoritative || inferredContext;
        payload.context = contextWindow > 0 ? Math.min(contextUsed, contextWindow) : contextUsed;
                                                                                     
                                                                                    
                                                                                    
        const entry = Number(d?.context_entry) || 0;
        if (entry) payload.contextEntry = contextWindow > 0 ? Math.min(entry, contextWindow) : entry;
                                                                                   
                                                                                  
                                                                                       
                                                                          
                                                                               
        if (!authoritative && inferredContext > 0) payload.contextEstimated = true;
                                                                                 
                                                                                 
                                                                     
        payload.contextWindow = contextWindow || undefined;
      }
      else if (kind === 'todos') { const d = data as any; payload.todos = Array.isArray(d?.todos) ? d.todos : []; }
      else if (kind === 'workflow') {
                                                                   
        const d = data as any;
        payload.event = {
          type: d?.type,
          agentId: d?.agentId,
          label: d?.agentLabel || d?.label,
          phase: d?.phase,
          tool: d?.toolName,
          summary: stripUntrustedWrapper(String(d?.message || d?.toolResult || d?.toolInput || '')).slice(0, 160),
          ok: d?.ok,
          ts: d?.ts,
                                                                                          
                                                                                              
          model: d?.model,
          provider: d?.provider,
          effort: d?.effort,
        };
      }
      else if (kind === 'done') { const d = data as any; payload.stopReason = d?.stopReason; }
      else if (kind === 'error') payload.message = sanitizeAppErrorMessage(typeof data === 'string' ? data : (data as any)?.message);
                                                                               
                                                                             
                                                                              
                                                                            
                                                                         
      else if (kind === 'reset') {                               }
      else return;                      
      if (shouldSend) this.send(payload);
      else if (this.enabled && !this.stopped) this.bufferDelta(sessionId, payload, eventTs, replayStamp);
    } catch {}
  }

  private pruneDeltaReplay(now = Date.now()) {
    for (const [sid, entries] of this.deltaReplay) {
      const fresh = this.openingSessions.has(sid)
        ? entries
        : entries.filter((entry) => entry.frame.t === 'resumed.turn' || now - entry.ts <= DELTA_REPLAY_WINDOW_MS);
      if (fresh.length) this.deltaReplay.set(sid, fresh);
      else this.deltaReplay.delete(sid);
    }
  }

  private nextMobileReplayStamp(sessionId: string): { sequence: number; epoch: number } {
    const sequence = (this.mobileReplaySequence.get(sessionId) || 0) + 1;
    this.mobileReplaySequence.set(sessionId, sequence);
    return { sequence, epoch: this.mobileReplayEpoch.get(sessionId) || 0 };
  }

  private bufferDelta(
    sessionId: string,
    frame: Frame,
    ts: number,
    stamp = this.nextMobileReplayStamp(sessionId),
  ) {
    this.pruneDeltaReplay(ts);
    const entries = this.deltaReplay.get(sessionId) || [];
    entries.push({ frame, ts, sequence: stamp.sequence, epoch: stamp.epoch });
                                                                           
                                                                                 
                                                                   
    const compacted = compactBufferedMobileDeltas(entries, 256);
    this.deltaReplay.delete(sessionId);
    this.deltaReplay.set(sessionId, compacted);
    while (this.deltaReplay.size > 32) {
      const oldest = this.deltaReplay.keys().next().value as string | undefined;
      if (!oldest) break;
      this.deltaReplay.delete(oldest);
    }
  }

  private flushBufferedDeltas(sessionId: string, sinceSequence = 0, historyFence = 0) {
    this.pruneDeltaReplay();
    const entries = this.deltaReplay.get(sessionId) || [];
    this.deltaReplay.delete(sessionId);
    for (const entry of bufferedDeltasAfterHistoryFence(entries, historyFence, sinceSequence)) this.broadcast(entry.frame);
  }

                                                                                     
                                                                                       
                                                                              
                                                                                  
                                                                                       
                                                                                         
                                                                              
  forwardUserMessage(
    sessionId: string | undefined,
    msg: { id?: string; text?: string; attachments?: Array<{ name?: string; mime?: string; type?: string }>; ts?: number },
  ) {
    if (!sessionId || this.status !== 'live' || !this.watched.has(sessionId)) return;
    if (!msg || !msg.id) return;
    const text = typeof msg.text === 'string' ? msg.text : '';
    if (!text && !(msg.attachments && msg.attachments.length)) return;                   
    const atts = Array.isArray(msg.attachments)
      ? msg.attachments.slice(0, 12).map((a) => ({
          name: typeof a?.name === 'string' ? a.name.slice(0, 120) : undefined,
          mime: typeof a?.mime === 'string' ? a.mime : undefined,
          type: typeof a?.type === 'string' ? a.type : undefined,
        }))
      : undefined;
    try {
      const eventTs = msg.ts || Date.now();
      const replayStamp = this.nextMobileReplayStamp(sessionId);
      const frame: Frame = {
        v: 1, t: 'message.user', sessionId, id: msg.id, text,
        replaySequence: replayStamp.sequence,
        ...(atts && atts.length ? { attachments: atts } : {}),
        ts: eventTs,
      };
      if (this.openingSessions.has(sessionId)) this.bufferDelta(sessionId, frame, eventTs, replayStamp);
      else this.send(frame);
    } catch {}
  }

                                                                                  
                                                                          
                                                                             
                                                                             
                                                                                 
                                                                    
  forwardResumedTurn(sessionId: string | undefined, phase: 'start' | 'chunk' | 'done' | 'reset', requestId: string, text?: string) {
    if (!sessionId || !requestId || this.status !== 'live') return;
    try {
      const frame: Frame = {
        v: 1,
        t: 'resumed.turn',
        sessionId,
        phase,
                                                                            
        turnId: requestId,
        msgId: requestId,
        ...(typeof text === 'string' && text ? { text } : {}),
        ts: Date.now(),
      };
      const replayStamp = this.nextMobileReplayStamp(sessionId);
      frame.replaySequence = replayStamp.sequence;
      if (!this.watched.has(sessionId) || this.openingSessions.has(sessionId)) {
        this.bufferDelta(sessionId, frame, Number(frame.ts), replayStamp);
      } else {
        this.broadcast(frame);
      }
    } catch {}
  }

                                                                             
                                                                               
                                                                                   
                                                                                   
                                                                                 
                                                                               
                                                                          
                                                                                  
  notifySessionUpdated(sessionId: string, patch: Partial<SessionMetaLite>) {
    const shouldSend = this.status === 'live' && !this.openingSessions.has(sessionId);
                                                                                 
                                                                                   
                                                                
    if (patch.turnId) {
      if (patch.streaming) {
        const previousTurnId = this.liveTurn.get(sessionId);
        if (previousTurnId !== patch.turnId) {
          this.liveAssistantId.delete(sessionId);
          this.liveThinkStart.delete(sessionId);
        }
        this.liveTurn.set(sessionId, patch.turnId);
      }
      else if (patch.streaming === false) {
        this.liveTurn.delete(sessionId);
        this.liveAssistantId.delete(sessionId);
        this.liveThinkStart.delete(sessionId);
      }
    } else if (patch.streaming === false) {
      this.liveAssistantId.delete(sessionId);
      this.liveThinkStart.delete(sessionId);
    }
                                                                          
    if (typeof patch.thinkingStartedAt === 'number' && Number.isFinite(patch.thinkingStartedAt)) {
      if (!this.liveThinkStart.has(sessionId) || patch.streaming) {
        this.liveThinkStart.set(sessionId, patch.thinkingStartedAt);
      }
    }
                                                                              
                                                                               
                                                             
    const thinkStart = this.liveThinkStart.get(sessionId);
    const replayStamp = this.nextMobileReplayStamp(sessionId);
    const eventTs = Date.now();
    const out: Frame = {
      v: 1,
      t: 'session.updated',
      sessionId,
      replaySequence: replayStamp.sequence,
      ts: eventTs,
      ...patch,
    };
    if (thinkStart != null && out.thinkingStartedAt == null && (patch.streaming || this.liveTurn.has(sessionId))) {
      out.thinkingStartedAt = thinkStart;
    }
    if (shouldSend) this.send(out);
    else if (this.enabled && !this.stopped && this.openingSessions.has(sessionId)) {
      this.bufferDelta(sessionId, out, eventTs, replayStamp);
    }
  }

                                                                              
                                                                                  
  private newestAssistantByTimestamp(messages: Array<Record<string, unknown>>, afterAssistantId?: string): Record<string, unknown> | undefined {
    const boundaryIndex = afterAssistantId ? messages.findIndex((m) => m?.id === afterAssistantId) : -1;
    const boundaryTsRaw = boundaryIndex >= 0 ? Number(messages[boundaryIndex]?.ts) : NaN;
    const boundaryTs = Number.isFinite(boundaryTsRaw) && boundaryTsRaw > 0 ? boundaryTsRaw : null;
    let best: Record<string, unknown> | undefined;
    let bestTs = -Infinity;
    let bestIndex = -1;
    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];
      if (!message || message.role !== 'assistant' || message.id === afterAssistantId) continue;
      const rawTs = Number(message.ts);
      const ts = Number.isFinite(rawTs) && rawTs > 0 ? rawTs : -Infinity;
      if (boundaryIndex >= 0 && (boundaryTs != null ? ts <= boundaryTs : i <= boundaryIndex)) continue;
      if (!best || ts > bestTs || (ts === bestTs && i > bestIndex)) {
        best = message; bestTs = ts; bestIndex = i;
      }
    }
    return best;
  }

                                                                              
                                                                                  
                                                                                
  notifyAppError(event: Omit<MobileAppErrorEvent, 'type'>) {
    if (this.status !== 'live') return;
    const level: MobileAppErrorEvent['level'] = event.level === 'warn' ? 'warn' : 'error';
    const code: MobileAppErrorCode = MOBILE_APP_ERROR_CODES.has(event.code) ? event.code : 'unknown';
    const message = sanitizeAppErrorMessage(event.message);
    const sessionId = typeof event.sessionId === 'string' && event.sessionId.trim()
      ? event.sessionId.trim().slice(0, 256)
      : undefined;
    const provider = PORTAL_PROVIDER_IDS.has(event.provider as PortalProviderId) ? event.provider as PortalProviderId : undefined;
    const accountId = typeof event.accountId === 'string' && event.accountId.trim() ? event.accountId.trim().slice(0, 256) : undefined;
    const model = typeof event.model === 'string' && event.model.trim() ? event.model.trim().slice(0, 128) : undefined;
    const action = typeof event.action === 'string' && event.action.trim() ? event.action.trim().slice(0, 128) : undefined;
    const retryAt = event.retryAt == null || (typeof event.retryAt === 'number' && Number.isFinite(event.retryAt)) ? event.retryAt : undefined;
    const quota = event.quota && typeof event.quota === 'object' ? {
      ...(typeof event.quota.key === 'string' ? { key: event.quota.key.slice(0, 64) } : {}),
      ...(event.quota.resetAt == null || (typeof event.quota.resetAt === 'number' && Number.isFinite(event.quota.resetAt)) ? { resetAt: event.quota.resetAt } : {}),
    } : undefined;
    const frame: MobileAppErrorEvent = {
      type: 'app.error',
      level,
      code,
      message,
      ...(sessionId ? { sessionId } : {}),
      ...(provider ? { provider } : {}),
      ...(accountId ? { accountId } : {}),
      ...(model ? { model } : {}),
      ...(action ? { action } : {}),
      ...(typeof event.retryable === 'boolean' ? { retryable: event.retryable } : {}),
      ...(retryAt !== undefined ? { retryAt } : {}),
      ...(quota && Object.keys(quota).length ? { quota } : {}),
      ts: Number.isFinite(event.ts) ? event.ts : Date.now(),
    };
    this.send(frame);
  }

                                                                                 
                                                         
  pushUsage(windows: Array<{ key: string; label: string; usedPct: number; resetAt: number | null; status: string | null; provider?: string }>) {
    if (this.status !== 'live' || !Array.isArray(windows) || !windows.length) return;
    this.send({ v: 1, t: 'usage.windows', windows });
  }

                                                                                     
                                                                                            
  async pushClaudeAccountUsage(force = false, req?: Frame): Promise<void> {
    if (this.status !== 'live') return;
    if (!this.deps.getClaudeAccountUsage) {
      const payload = { supported: false, accounts: [] };
      if (req) this.reply(req, 'usage.accounts', payload); else this.send({ v: 1, t: 'usage.accounts', ...payload });
      return;
    }
    if (this.accountUsagePushInFlight && !force && !req) return this.accountUsagePushInFlight;
    const run = (async () => {
      try {
        const accounts = (await this.deps.getClaudeAccountUsage!(force)) || [];
        const payload = { supported: true, accounts };
        if (req) this.reply(req, 'usage.accounts', payload); else this.send({ v: 1, t: 'usage.accounts', ...payload });
      } catch {
        const payload = { supported: true, accounts: [], error: 'account-usage-unavailable' };
        if (req) this.reply(req, 'usage.accounts', payload); else this.send({ v: 1, t: 'usage.accounts', ...payload });
      }
    })();
    this.accountUsagePushInFlight = run;
    try { await run; } finally { if (this.accountUsagePushInFlight === run) this.accountUsagePushInFlight = null; }
  }

  private pendingUpdatePath(): string | null {
    try {
                                                                              
                                                                                     
                                                                    
      if (!app || typeof app.getPath !== 'function') return null;
      return path.join(app.getPath('userData'), 'mobile-update-pending.json');
    } catch {
      return null;
    }
  }

  private loadPendingUpdateReceipt(): PendingUpdateReceipt | null {
    const file = this.pendingUpdatePath();
    if (!file) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<PendingUpdateReceipt>;
      const from = typeof raw.from === 'string' ? raw.from.slice(0, 64) : '';
      const to = typeof raw.to === 'string' ? raw.to.slice(0, 64) : '';
      const ts = Number(raw.ts);
      if (!from || !to || !Number.isFinite(ts) || ts <= 0 || Date.now() - ts > 30 * 24 * 60 * 60_000) {
        try { fs.rmSync(file, { force: true }); } catch {}
        return null;
      }
      return { from, to, ts };
    } catch {
      try { fs.rmSync(file, { force: true }); } catch {}
      return null;
    }
  }

                                                                                    
                                                                                 
  private writePendingUpdateReceipt(receipt: PendingUpdateReceipt): boolean {
    const file = this.pendingUpdatePath();
    if (!file) return false;
    try {
      atomicReplaceFileSync(file, JSON.stringify(receipt));
      return true;
    } catch {
      return false;
    }
  }

  private clearPendingUpdateReceipt() {
    const file = this.pendingUpdatePath();
    if (file) { try { fs.rmSync(file, { force: true }); } catch {} }
    this.pendingUpdateReceipt = null;
  }

  private updateReceiptFields(current?: unknown): Record<string, unknown> {
    const running = typeof current === 'string' && current ? current : this.deps.appVersion;
    return {
      current: running,
      ...(this.pendingUpdateReceipt ? { appliedFrom: this.pendingUpdateReceipt.from } : {}),
    };
  }

                                                                              
                                                                               
                                                                                  
                                                                               
                                                                                  
                                                                                    
  async pushUpdateStatus(extra?: Partial<PortalUpdateState> & Record<string, unknown>) {
    if (this.status !== 'live') return;
    let sent = false;
    if (!this.deps.getUpdateStatus) {
      sent = this.send({
        v: 1, t: 'update.state', state: 'live', supported: false,
        ...this.updateReceiptFields(),
      }) === true;
    } else {
      try {
        const s = await this.deps.getUpdateStatus();
        sent = this.send({
          v: 1, t: 'update.state', supported: true, ...s, ...(extra || {}),
          ...this.updateReceiptFields((extra as any)?.current ?? s.current),
        }) === true;
      } catch (e) {
        sent = this.send({
          v: 1, t: 'update.state', supported: true, state: 'error',
          error: e instanceof Error ? e.message : String(e),
          ...this.updateReceiptFields(),
        }) === true;
      }
    }
                                                                                 
                                                                               
    if (sent && this.pendingUpdateReceipt) this.clearPendingUpdateReceipt();
  }

                                                                         
                                                                           
                                                                        
  private forwardOAuthProgress(
    provider: 'xai' | 'kimi',
    progress: GrokOAuthProgress | KimiOAuthProgress,
  ): void {
    if (this.status !== 'live') return;
    const phase = String(progress?.phase || '');
    if (!phase || phase === 'idle' || phase === 'signed_out') return;

    let status: PortalOAuthProgress['status'];
    if (phase === 'success') status = 'complete';
    else if (phase === 'error' || phase === 'cancelled' || phase === 'expired') status = 'error';
    else status = 'pending';                                 

    const verificationUrl = (() => {
      const raw = progress.verification_uri_complete || progress.verification_uri;
      if (!raw) return undefined;
      try {
        const parsed = new URL(raw);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined;
      } catch {
        return undefined;
      }
    })();

    const payload: PortalOAuthProgress = {
      provider,
      status,
      phase,
      ...(progress.message ? { message: sanitizeAppErrorMessage(progress.message) } : {}),
      ...(progress.user_code ? { userCode: String(progress.user_code) } : {}),
      ...(verificationUrl ? { verificationUrl } : {}),
      ...(typeof progress.expires_at === 'number' && Number.isFinite(progress.expires_at)
        ? { expiresAt: progress.expires_at }
        : {}),
    };
    this.send({ v: 1, t: 'account.oauth.progress', ...payload });

                                                                             
                                                                                 
                                                                      
    if (status === 'complete') void this.pushProvidersState();
  }

                                                                              
                                                                                 
                                                                              
                                                                                 
  async pushProvidersState() {
    if (this.status !== 'live') return;
    if (this.providerStatePushInFlight) {
      this.providerStatePushQueued = true;
      return;
    }
    this.providerStatePushInFlight = true;
    try {
      if (!this.deps.listProviders) {
        this.send({ v: 1, t: 'providers.state', supported: false, providers: [] });
        return;
      }
      try {
        const providers = (await this.deps.listProviders()) || [];
        this.send({ v: 1, t: 'providers.state', supported: true, providers });
      } catch (error) {
        this.send({
          v: 1,
          t: 'providers.state',
          supported: true,
          providers: [],
          error: sanitizeAppErrorMessage(error instanceof Error ? error.message : error),
        });
      }
    } finally {
      this.providerStatePushInFlight = false;
      if (this.providerStatePushQueued) {
        this.providerStatePushQueued = false;
        void this.pushProvidersState();
      }
    }
  }

  pushRoadmapCapabilityState(snapshot: RoadmapCapabilitySnapshot) {
    if (this.status !== 'live') return;
    this.send({ v: 1, t: 'roadmap.capabilities.state', snapshot });
  }

  private updateApplyInFlight = false;
                                                                                  
                                                                              
                                                                                  
                                                                                   
  private async handleUpdateApply() {
    if (!this.deps.applyUpdate) {
      this.send({ v: 1, t: 'update.state', supported: false, state: 'error', error: 'remote update is not supported by this desktop build — update once from the desktop, then the phone button works for future updates' });
      return;
    }
    if (this.updateApplyInFlight) { void this.pushUpdateStatus({ state: 'updating', restarting: true }); return; }
    this.updateApplyInFlight = true;
    let before: PortalUpdateState | undefined;
    try { before = await this.deps.getUpdateStatus?.(); } catch {}
    if (!before?.latest) {
      this.updateApplyInFlight = false;
      await this.pushUpdateStatus({ state: 'error', restarting: false, error: 'could not resolve the target update version' });
      return;
    }
                                                                               
    await this.pushUpdateStatus({ state: 'updating', restarting: true });
    const receipt: PendingUpdateReceipt = {
      from: String(before.current || this.deps.appVersion),
      to: String(before.latest),
      ts: Date.now(),
    };
                                                                            
                                                                            
    if (!this.writePendingUpdateReceipt(receipt)) {
      this.updateApplyInFlight = false;
      await this.pushUpdateStatus({ state: 'error', restarting: false, error: 'could not persist the update restart receipt' });
      return;
    }
    try {
      const r = await this.deps.applyUpdate();
      if (!r.ok) {
        this.clearPendingUpdateReceipt();
        this.updateApplyInFlight = false;
        await this.pushUpdateStatus({ state: 'error', error: r.error || 'update failed' });
      }
                                                                              
                                                                               
    } catch (e) {
      this.clearPendingUpdateReceipt();
      this.updateApplyInFlight = false;
      await this.pushUpdateStatus({ state: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }

                                                                                                                                                                                                                
  private async connect(requestedGeneration?: number) {
    const generation = requestedGeneration ?? ++this.connectGeneration;
    if (this.stopped || generation !== this.connectGeneration) return;
    this.clearTokenRotation?.();
    if (this.reconnectTimer) { clearTimeout(this.reconnectTimer); this.reconnectTimer = null; }
    this.teardownSocket();
    this.setStatus('connecting', undefined);
    let token: string | null = null;
    try {
      token = this.getToken ? await this.getToken() : null;
    } catch { token = null; }
    if (this.stopped || generation !== this.connectGeneration) return;
    if (!token) {
      const message = 'sign in with your portal admin login';
      this.reportRenewalFailure?.(generation, message);
      this.setStatus('error', message);
      this.scheduleReconnect(generation);
      return;
    }
    let socketExp: number | null = null;
    try {
      const payload = token.split('.')[1];
      const decoded = payload
        ? JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { exp?: unknown }
        : null;
      const seconds = Number(decoded?.exp);
      socketExp = Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : null;
    } catch { socketExp = null; }
    let url: string;
    try {
      const base = this.relayUrl.replace(/\/$/, '');
      const ticket = await mintMobileRelayTicket({
        relayUrl: base,
        accessToken: token,
        role: 'agent',
        device: this.deviceName,
      });
      if (this.stopped || generation !== this.connectGeneration) return;
      const authority = this.loadOrCreatePairingAuthority(ticket);
      if (this.secureAcceptedEpoch !== ticket.epoch
          || this.secureAcceptedDesktopDeviceId !== ticket.desktopDeviceId) {
        this.secureAcceptedCounters.clear();
        this.consumedPairProofs.clear();
      }
      this.secureAcceptedEpoch = ticket.epoch;
      this.secureAcceptedDesktopDeviceId = ticket.desktopDeviceId;
      this.secureTicket = ticket;
      this.desktopExchangePrivateKey = authority.desktopExchangePrivateKey;
      this.authorizedClients = authority.devices;
      this.secureChannels.clear();
      this.secureDesktopDeviceId = ticket.desktopDeviceId;
      this.secureEpoch = ticket.epoch;
      this.pairedClients.clear();
                                                                                 
                                                                       
      url = `${base}/agent?ticket=${encodeURIComponent(ticket.ticket)}&v=2`;
    } catch (error) {
      this.secureTicket = null;
      this.secureChannels.clear();
      this.secureDesktopDeviceId = '';
      this.secureEpoch = 0;
      this.desktopExchangePrivateKey = null;
      this.authorizedClients.clear();
      this.pairedClients.clear();
      this.consumedPairProofs.clear();
      const message = error instanceof Error ? error.message : 'secure relay ticket failed';
      this.reportRenewalFailure?.(generation, message);
      this.setStatus('error', message);
      this.scheduleReconnect(generation);
      return;
    }
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
    } catch (e) {
      this.scheduleReconnect(generation);
      return;
    }
    if (this.stopped || generation !== this.connectGeneration) {
      try { ws.close(); } catch {}
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      if (!this.isCurrentSocket(ws, generation)) {
        try { ws.close(); } catch {}
        return;
      }
      this.backoff = 1000;
      if (this.renewingGeneration === generation) this.renewingGeneration = null;
                                                                            
                                                                         
      this.clients = 0;
      this.lastPresenceAt = null;
      this.lastRequestAt = null;
      this.setStatus('live', this.pairingRecoveryNotice || undefined);
      this.transportContext.run({ generation, socket: ws }, () => {
        this.send({ v: 1, t: 'ready', app: 'apex', version: this.deps.appVersion, device: this.deviceName });
        void this.sendCapabilities();
        void this.pushProvidersState();
                                                                             
                                                                                   
        void this.pushUpdateStatus();
      });
      this.startPing(ws, generation);
        this.tokenRotation.schedule(socketExp, ws, generation);
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (!this.isCurrentSocket(ws, generation)) return;
      let frame: Frame | null = null;
      let clientId: string | undefined;
      let stampedClientId: string | undefined;
                                                                                 
                                                                                
                                                                                    
      try {
        const relayFrame = JSON.parse(typeof ev.data === 'string' ? ev.data : '') as Frame;
        const claimedClientId = String(relayFrame?.clientId || '');
        if (/^[A-Za-z0-9._-]{8,128}$/.test(claimedClientId) && this.authorizedClients.has(claimedClientId)) {
          stampedClientId = claimedClientId;
        }
        if (relayFrame && ['presence', 'pong', 'deauth', 'pair.request', 'pair.prove'].includes(String(relayFrame.t || ''))) frame = relayFrame;
      } catch {                                       }
      if (!frame) {
        let opened = null;
        for (const [authorizedClientId] of this.authorizedClients) {
          const candidate = this.clientSecureChannel(authorizedClientId)?.open(ev.data, [this.secureDesktopDeviceId]);
          if (candidate && candidate.senderDeviceId === authorizedClientId) {
            opened = candidate;
            break;
          }
        }
        if (!opened || !opened.payload || typeof opened.payload !== 'object') {
          this.rejectSecureInboundFrame(ws, generation, stampedClientId);
          return;
        }
        frame = opened.payload as Frame;
        clientId = opened.senderDeviceId;
        if (!this.pairedClients.has(clientId)) {
          this.rejectSecureInboundFrame(ws, generation, clientId);
          return;
        }
      }
      if (frame) {
        if (frame.t === 'pair.request') {
          void this.handlePairRequest(frame).catch(() => {});
          return;
        }
        if (frame.t === 'pair.prove') {
          this.handlePairProof(frame);
          return;
        }
                                                                                  
                                                                          
                                                    
        const handling = this.transportContext.run(
          { generation, socket: ws, clientId },
          () => this.handle(frame!),
        );
        void handling.catch((error) => {
          if (this.isCurrentSocket(ws, generation)) this.surfaceProtocolError(frame!, error);
        });
      }
    };
    ws.onerror = () => {
      if (!this.isCurrentSocket(ws, generation)) return;
                                                                                 
                                                                         
      this.uploads.clear();
                                                    
    };
    ws.onclose = () => {
      this.tokenRotation.socketClosed(ws, generation);
      if (!this.isCurrentSocket(ws, generation)) return;
      this.stopPing();
      this.abortSideChats(generation);
      this.ws = null;
      this.uploads.clear();
      this.clients = 0;
      this.lastPresenceAt = null;
      this.lastRequestAt = null;
      if (!this.stopped) this.scheduleReconnect(generation);
    };
  }

  private isCurrentSocket(ws: WebSocket, generation: number): boolean {
    return !this.stopped && generation === this.connectGeneration && this.ws === ws;
  }

  private clearTokenRotation(): void {
    this.tokenRotation.cancel();
  }

  private rotateAuthorizedSocket(expectedGeneration: number, reason: string): void {
    if (this.stopped || expectedGeneration !== this.connectGeneration) return;
    const nextGeneration = ++this.connectGeneration;
    this.renewingGeneration = nextGeneration;
    this.clearTokenRotation();
    try { this.deps.portalLog?.(`relay.renew reason=${reason}`); } catch {}
    this.setStatus('connecting', 'renewing relay authorization');
    void this.connect(nextGeneration);
  }

  private reportRenewalFailure(generation: number, reason: string): void {
    if (this.renewingGeneration !== generation) return;
    this.renewingGeneration = null;
    const message = `Mobile relay authorization renewal failed: ${sanitizeAppErrorMessage(reason).slice(0, 240)}`;
    try { this.deps.clientLog?.({ level: 'error', message }); } catch {}
  }

  private scheduleReconnect(expectedGeneration = this.connectGeneration) {
    if (this.stopped || expectedGeneration !== this.connectGeneration) return;
    this.setStatus('connecting', undefined);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    const wait = this.backoff;
    this.backoff = Math.min(MAX_BACKOFF_MS, Math.round(this.backoff * 1.8));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped || expectedGeneration !== this.connectGeneration) return;
      void this.connect();
    }, wait);
  }

  private teardownSocket() {
    this.clearTokenRotation();
    this.stopPing();
    this.abortSideChats();
    this.uploads.clear();
    this.clients = 0;
    this.pairedClients.clear();
    this.lastPresenceAt = null;
    this.lastRequestAt = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      try { ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null as any; } catch {}
      try { ws.close(); } catch {}
    }
  }

  private startPing(ws: WebSocket, generation: number) {
    this.stopPing();
    this.lastPongAt = Date.now();
    this.pingTimer = setInterval(() => {
      if (!this.isCurrentSocket(ws, generation)) return;
      this.pruneUploads();
                                                                                
                                                                                
                                                                                  
                                                                             
      if (Date.now() - this.lastPongAt > PING_MS * 2.5) {
        this.teardownSocket();
        if (!this.stopped) this.scheduleReconnect(generation);
        return;
      }
      this.send({ v: 1, t: 'ping' });
    }, PING_MS);
    this.startHeartbeat(ws, generation);
  }
  private stopPing() {
    if (this.pingTimer) { clearInterval(this.pingTimer); this.pingTimer = null; }
    this.stopHeartbeat();
    this.stopBrowserView();
  }

  private sessionListFingerprint(sessions: SessionMetaLite[]): string {
    try { return JSON.stringify(sessions); }
    catch { return sessions.map((session) => String(session.id || '') + ':' + String(session.updatedAt || 0)).join('|'); }
  }

  private publishSessionListIfChanged(sessions: SessionMetaLite[], force = false): boolean {
    const fingerprint = this.sessionListFingerprint(sessions);
    if (!force && fingerprint === this.lastSessionListFingerprint) return false;
    const sent = this.send({ v: 1, t: 'sessions.list.result', sessions }) === true;
                                                                             
                                                                              
    if (sent) this.lastSessionListFingerprint = fingerprint;
    return sent;
  }

                                                                               
                                                                  
  notifySessionsChanged() {
    if (this.sessionListPushInFlight) {
      this.sessionListPushQueued = true;
      return;
    }
    void this.pushSessionsListIfChanged();
  }

                                                                           
                                                                                
                                                                             
                                                                          
                                                                              
                                                                             
                                                                            
                                                                                
  private overlayLiveState(sessions: SessionMetaLite[]): SessionMetaLite[] {
    return sessions.map((s) => {
      const turnId = this.liveTurn.get(s.id);
      if (!turnId) return s;
      const out = { ...s, streaming: true, turnId };
      const thinkStart = this.liveThinkStart.get(s.id);
      if (thinkStart != null && out.thinkingStartedAt == null) out.thinkingStartedAt = thinkStart;
      return out;
    });
  }

  private async pushSessionsListIfChanged(): Promise<void> {
    if (this.sessionListPushInFlight) {
      this.sessionListPushQueued = true;
      return;
    }
    this.sessionListPushInFlight = true;
    try {
      do {
        this.sessionListPushQueued = false;
        if (!this.ws || this.ws.readyState !== 1 || this.status !== 'live') return;
        let sessions: SessionMetaLite[] = [];
        try { sessions = this.overlayLiveState((await this.deps.listSessions()) || []); }
        catch { return; }
        this.publishSessionListIfChanged(sessions);
      } while (this.sessionListPushQueued);
    } finally {
      this.sessionListPushInFlight = false;
      if (this.sessionListPushQueued) void this.pushSessionsListIfChanged();
    }
  }

                                                                                     
                                                                                      
                                                                                       
  private startHeartbeat(ws: WebSocket, generation: number) {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (!this.isCurrentSocket(ws, generation) || ws.readyState !== 1 || this.status !== 'live') return;
      void (async () => {
        let sessions: SessionMetaLite[] = [];
        try { sessions = this.overlayLiveState((await this.deps.listSessions()) || []); } catch { return; }
        if (!this.isCurrentSocket(ws, generation)) return;
        const now = Date.now();
        for (const s of sessions) {
          const working = !!s.streaming || (s.workersActive || 0) > 0;
          if (!working) continue;
          const out: Frame = {
            v: 1, t: 'session.updated', sessionId: s.id,
            streaming: !!s.streaming, workersActive: s.workersActive || 0, hbAt: now,
          };
          const turnId = this.liveTurn.get(s.id);
          if (turnId) out.turnId = turnId;
          const thinkStart = this.liveThinkStart.get(s.id);
          if (thinkStart != null) out.thinkingStartedAt = thinkStart;
          this.send(out);
        }
                                                                               
                                                                                     
        this.publishSessionListIfChanged(sessions);
      })();
    }, HEARTBEAT_MS);
  }
  private stopHeartbeat() {
    if (this.heartbeatTimer) { clearInterval(this.heartbeatTimer); this.heartbeatTimer = null; }
  }

  private send(frame: Frame | MobileAppErrorEvent): boolean | undefined {
    const origin = this.transportContext.getStore();
    if (origin && !this.isCurrentSocket(origin.socket, origin.generation)) return;
    const ws = this.ws;
    if (!ws || ws.readyState !== 1           ) return;
    try {
      const json = JSON.stringify(frame);
      const bytes = Buffer.byteLength(json, 'utf8');
      if (bytes > 990_000) {
        try { console.warn(`[portal] DROPPED frame '${(frame as { t?: string; type?: string }).t || (frame as { type?: string }).type}' (${Math.round(bytes / 1024)}KB > relay cap) to keep the socket alive`); } catch {}
        return;
      }
      const relayOwned = frame && typeof frame === 'object'
        && ['ping', 'deauth', 'logout', 'pair.challenge', 'pair.grant', 'pair.ready', 'pair.denied']
          .includes(String((frame as { t?: string }).t || ''));
      const targetClientId = origin?.clientId;
      const recipients = relayOwned
        ? []
        : targetClientId
          ? (this.pairedClients.has(targetClientId) ? [targetClientId] : [])
          : [...this.pairedClients];
      const wireFrames = relayOwned
        ? [json]
        : recipients.flatMap((clientId) => {
            const channel = this.clientSecureChannel(clientId);
            return channel ? [channel.seal(frame, clientId, clientId)] : [];
          });
      if (wireFrames.length === 0) return false;
                                                                                
                                                                                 
                                                                                    
                                                                              
                                                                                    






      for (const wireJson of wireFrames) {
      const wireBytes = Buffer.byteLength(wireJson, 'utf8');
      if (wireBytes > 1_900_000) {
        try { console.warn(`[portal] DROPPED secured frame '${(frame as { t?: string; type?: string }).t || (frame as { type?: string }).type}' (${Math.round(wireBytes / 1024)}KB > secure relay cap)`); } catch {}
        continue;
      }
      if (wireBytes > 1_700_000) {
        try { console.warn(`[portal] frame '${(frame as { t?: string; type?: string }).t || (frame as { type?: string }).type}' is ${Math.round(bytes / 1024)}KB — near the relay ~1MiB limit`); } catch {}
      }
      if (ws.bufferedAmount + wireBytes > MAX_WS_BUFFERED_BYTES) {
        try {
          console.warn(
            `[portal] closing backpressured socket: ${ws.bufferedAmount} queued + ${wireBytes} bytes exceeds ${MAX_WS_BUFFERED_BYTES}`,
          );
          ws.close(1013, 'outbound backpressure');
        } catch {}
        return false;
      }
      ws.send(wireJson);
      }
      return true;
    } catch (e) {
      try { console.warn('[portal] send failed', (frame as { t?: string; type?: string })?.t || (frame as { type?: string })?.type, e instanceof Error ? e.message : e); } catch {}
      return false;
    }
  }

                                                                              
                                                                                       
  private broadcast(frame: Frame | MobileAppErrorEvent): boolean | undefined {
    const origin = this.transportContext.getStore();
    if (origin && !this.isCurrentSocket(origin.socket, origin.generation)) return;
    if (!origin) return this.send(frame);
    return this.transportContext.run(
      { generation: origin.generation, socket: origin.socket },
      () => this.send(frame),
    );
  }

  private setStatus(s: PortalStatus, error?: string) {
    this.status = s;
    try { this.deps.onStatus(s, { clients: this.clients, device: this.deviceName, error }); } catch {}
  }

                                                                                  
                                                                                    
  private rejectSecureInboundFrame(ws: WebSocket, generation: number, clientId?: string) {
    if (!this.isCurrentSocket(ws, generation)) return;
    const isolatedClientId = typeof clientId === 'string'
      && /^[A-Za-z0-9._-]{8,128}$/.test(clientId)
      && this.authorizedClients.has(clientId)
      ? clientId
      : null;
    const isolated = isolatedClientId ? this.pairedClients.delete(isolatedClientId) : false;
    if (isolatedClientId) this.secureChannels.delete(isolatedClientId);
    const message = isolated
      ? 'A secure phone message was rejected. Reconnect that phone.'
      : 'An unidentified secure phone message was rejected.';
    try {
      this.deps.portalLog?.(
        `secure-frame REJECT client=${isolatedClientId || 'unidentified'} action=${isolated ? 'isolated' : 'dropped'}`,
      );
    } catch {}
    try { this.deps.clientLog?.({ level: isolated ? 'warn' : 'error', message }); } catch {}
  }

  private abortSideChats(generation?: number) {
    for (const [id, pending] of this.sideChatControllers) {
      if (generation != null && pending.generation !== generation) continue;
      this.sideChatControllers.delete(id);
      pending.controller.abort(new Error('mobile side-chat client disconnected'));
    }
  }

  private reply(req: Frame, t: string, payload: Record<string, unknown>): boolean {
    return this.send({ v: 1, t, id: req.id, ...payload }) === true;
  }

                                                                                
                                                                                 
  private surfaceProtocolError(req: Frame, error: unknown) {
    let frameType = 'unknown';
    let detail = 'relay frame handler failed';
    try { if (typeof req?.t === 'string') frameType = req.t.slice(0, 128); } catch {}
    try { detail = sanitizeAppErrorMessage(error instanceof Error ? error.message : error); } catch {}
    try { this.deps.portalLog?.(`protocol.error frame=${frameType} err=${detail}`); } catch {}
    try {
      this.reply(req, 'protocol.error', {
        ok: false,
        frameType,
        error: 'The desktop rejected an invalid mobile request.',
      });
    } catch {}
                                                                              
                                                 
    try {
      this.reply(req, 'toast', {
        tone: 'error',
        title: 'Mobile protocol error',
        body: 'The desktop rejected that mobile request.',
      });
    } catch {}
  }

  private toolDetailKey(sessionId: string, callId: string): string {
    return `${sessionId}\u0000${callId}`;
  }

  private recordToolDetail(sessionId: string, kind: string, data: unknown) {
    const d = data as any;
    const callId = String(d?.id || d?.callId || '').trim();
    if (!callId || callId.length > 256) return;
    const key = this.toolDetailKey(sessionId, callId);
    const prior = this.toolDetails.get(key);
    const next: CachedPortalToolDetail = {
      callId,
      name: String(d?.name || prior?.name || 'tool').slice(0, 256),
      input: kind === 'tool' && d?.input !== undefined ? d.input : prior?.input ?? '',
      result: kind === 'tool_result' && d?.result !== undefined ? d.result : prior?.result ?? '',
      ts: Date.now(),
    };
    this.toolDetails.delete(key);
    this.toolDetails.set(key, next);
    while (this.toolDetails.size > TOOL_DETAIL_CACHE_MAX) {
      const oldest = this.toolDetails.keys().next().value as string | undefined;
      if (!oldest) break;
      this.toolDetails.delete(oldest);
    }
  }

                                                                                 
                                                                                  
                                         
  private async validateRelaySession(sessionId: string): Promise<{ ok: boolean; error?: string }> {
    const sid = String(sessionId || '').trim();
    if (!sid) return { ok: false, error: 'Missing session id.' };
    try {
      const sessions = (await this.deps.listSessions()) || [];
      if (sessions.some((session) => String(session?.id || '') === sid)) return { ok: true };
      return { ok: false, error: 'That session is not available on the desktop.' };
    } catch {
      return { ok: false, error: 'Could not validate that desktop session.' };
    }
  }

  private async validateSessionCapabilityMutation(
    sessionId: string,
    kind: string,
    capabilityId: string,
    enabled: unknown,
  ): Promise<{ ok: boolean; error?: string }> {
    const validSession = await this.validateRelaySession(sessionId);
    if (!validSession.ok) return validSession;
    const normalizedKind = String(kind || '').trim().toLowerCase();
    const normalizedId = String(capabilityId || '').trim();
    if (!['connector', 'skill', 'app', 'plugin'].includes(normalizedKind)) {
      return { ok: false, error: 'Unknown capability kind.' };
    }
    if (!normalizedId || normalizedId.length > 256 || typeof enabled !== 'boolean') {
      return { ok: false, error: 'Missing capability id or on state.' };
    }
    if (!this.deps.setSessionAccess) {
      return { ok: false, error: 'Capability controls are not supported by this desktop build.' };
    }
    return { ok: true };
  }

  private portalActionAccept(frame: string, sessionId: string, detail = '') {
    try { this.deps.portalLog?.(`${frame} OK sid=${sessionId}${detail ? ` ${detail}` : ''}`); } catch {}
  }

  private portalActionReject(
    f: Frame,
    frame: string,
    sessionId: string,
    error: string,
    details?: { code?: MobileAppErrorCode; provider?: PortalProviderId; accountId?: string; model?: string; retryable?: boolean; retryAt?: number | null },
  ) {
    const message = sanitizeAppErrorMessage(error || 'The desktop rejected that action.');
    try { this.deps.portalLog?.(`${frame} REJECT sid=${sessionId || '-'} err=${message}`); } catch {}
    this.reply(f, 'toast', { tone: 'error', body: message });
    this.notifyAppError({
      level: 'warn', code: details?.code || 'action_failed', message,
      sessionId: sessionId || undefined, action: frame,
      provider: details?.provider, accountId: details?.accountId, model: details?.model,
      retryable: details?.retryable, retryAt: details?.retryAt,
      ts: Date.now(),
    });
  }

  private mediaChecksum(slice: string): string {
    let hash = 0x811c9dc5;
    const bytes = Buffer.from(slice, 'utf8');
    for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
    return hash.toString(16).padStart(8, '0');
  }

  private pruneOutboundChunks(now = Date.now()) {
    const prune = (cache: Map<string, OutboundChunkSet>, maxSets: number, maxBytes: number) => {
      for (const [id, set] of cache) {
        if (now - set.ts > OUTBOUND_CHUNK_TTL_MS) cache.delete(id);
      }
      let bytes = [...cache.values()].reduce((sum, set) => sum + set.bytes, 0);
      while (cache.size > maxSets || bytes > maxBytes) {
        const oldest = cache.keys().next().value as string | undefined;
        if (!oldest) break;
        bytes -= cache.get(oldest)?.bytes || 0;
        cache.delete(oldest);
      }
    };
    prune(this.historyChunks, 16, 48 * 1024 * 1024);
    prune(this.mediaChunks, 8, 128 * 1024 * 1024);
  }

  private scheduleOutboundChunkPrune() {
    if (this.outboundChunkPruneTimer) {
      clearTimeout(this.outboundChunkPruneTimer);
      this.outboundChunkPruneTimer = null;
    }
    const oldest = [...this.historyChunks.values(), ...this.mediaChunks.values()]
      .reduce((value, set) => Math.min(value, set.ts), Number.POSITIVE_INFINITY);
    if (!Number.isFinite(oldest)) return;
    const delay = Math.max(1, oldest + OUTBOUND_CHUNK_TTL_MS - Date.now() + 1);
    this.outboundChunkPruneTimer = setTimeout(() => {
      this.outboundChunkPruneTimer = null;
      this.pruneOutboundChunks();
      this.scheduleOutboundChunkPrune();
    }, delay);
    (this.outboundChunkPruneTimer as { unref?: () => void }).unref?.();
  }

  private rememberOutboundChunks(
    cache: Map<string, OutboundChunkSet>,
    id: string,
    frames: Frame[],
    sessionId?: string,
  ) {
    const bytes = frames.reduce((sum, frame) => {
      try { return sum + Buffer.byteLength(JSON.stringify(frame), 'utf8'); }
      catch { return sum; }
    }, 0);
    cache.delete(id);
    cache.set(id, { frames, bytes, ts: Date.now(), ...(sessionId ? { sessionId } : {}) });
    this.pruneOutboundChunks();
    this.scheduleOutboundChunkPrune();
  }

  private resendMissingChunks(kind: 'history' | 'media', id: string, rawIndices: unknown) {
    if (!id || id.length > 128 || !Array.isArray(rawIndices)) return;
    this.pruneOutboundChunks();
    const set = (kind === 'history' ? this.historyChunks : this.mediaChunks).get(id);
    if (!set) return;                                                                  
    const indices = [...new Set(rawIndices
      .slice(0, 512)
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value >= 0 && value < set.frames.length))];
    for (const index of indices) this.send(set.frames[index]);
    set.ts = Date.now();
    this.scheduleOutboundChunkPrune();
  }

                                                                                  
                                                                              
                                                                                   
                                                                            
  private replyGrokMedia(req: Frame, r: { ok: boolean; items?: Array<{ kind: string; name: string; mime: string; dataUrl: string }>; error?: string }) {
    if (!r.ok || !r.items?.length) { this.reply(req, 'grok.generate.result', { ok: false, error: r.error || 'no media', items: [] }); return; }
    const INLINE_MAX = 800 * 1024;
    const SLICE = 600 * 1024;
    const outItems: Array<Record<string, unknown>> = [];
    for (const it of r.items) {
      if (it.dataUrl.length <= INLINE_MAX) { outItems.push({ kind: it.kind, name: it.name, mime: it.mime, dataUrl: it.dataUrl }); continue; }
      const mediaId = `gm_${Date.now().toString(36)}_${Math.round(Math.random() * 1e9).toString(36)}`;
      const parts: string[] = [];
      for (let i = 0; i < it.dataUrl.length; i += SLICE) parts.push(it.dataUrl.slice(i, i + SLICE));
      const frames = parts.map((slice, index): Frame => ({
        v: 1,
        t: 'media.chunk',
        mediaId,
                                                             
        uploadId: mediaId,
        idx: index,
        index,
        total: parts.length,
        checksumAlg: 'fnv1a32',
        checksum: this.mediaChecksum(slice),
        slice,
      }));
      this.rememberOutboundChunks(this.mediaChunks, mediaId, frames);
      for (const frame of frames) this.send(frame);
      outItems.push({
        kind: it.kind, name: it.name, mime: it.mime,
        mediaId, uploadId: mediaId, chunks: parts.length,
      });
    }
    this.reply(req, 'grok.generate.result', { ok: true, items: outItems });
  }

                                                                            
                                                                            
  private pruneUploads(now = Date.now()) {
    for (const [id, u] of this.uploads) {
      if (now - u.ts > INBOUND_UPLOAD_TTL_MS) this.uploads.delete(id);
    }
  }

                                                                                
                                                                               
                                                                        
                                                                         
                                                                                   
                                                                               
  private reassembleAttachments(wire: Array<Record<string, unknown>>): { atts: PortalAttachment[]; incomplete: boolean } {
    this.pruneUploads();
    const out: PortalAttachment[] = [];
    let incomplete = false;
    for (const a of wire) {
      if (!a || typeof a !== 'object') continue;
      const name = String((a as any).name || 'image');
      const mime = String((a as any).mime || 'image/png');
      const uploadId = typeof (a as any).uploadId === 'string' ? ((a as any).uploadId as string) : '';
      if (uploadId) {
        const u = this.uploads.get(uploadId);
        this.uploads.delete(uploadId);
        const declaredChunks = (a as any).chunks;
        const chunksMatch = declaredChunks === undefined
          || (Number.isInteger(declaredChunks) && declaredChunks === u?.total);
        if (u && chunksMatch && u.received === u.total && u.parts.every((p) => typeof p === 'string')) {
          out.push({ name, mime, dataUrl: u.parts.join('') });
        } else {
                                                                                
                                                                               
          incomplete = true;
          try { console.warn(`[portal] attachment '${name}' — upload ${uploadId} incomplete (${u ? u.received : 0}/${u ? u.total : '?'})`); } catch {}
        }
      } else if (typeof (a as any).dataUrl === 'string' && (a as any).dataUrl) {
        out.push({ name, mime, dataUrl: (a as any).dataUrl as string });
      }
    }
    return { atts: out, incomplete };
  }

                                                                                 
                                                                                
                                                                      
  private chunkHistory(msgs: Array<Record<string, unknown>>): Array<Array<Record<string, unknown>>> {
    return chunkMobileHistoryMessages(msgs);
  }

                                                                                  
  private historyFallbackHead(msgs: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
    return mobileHistoryFallbackHead(msgs);
  }

  private async sendCapabilities() {
    try {
      const cap = await this.deps.getCapabilities();
                                                                              
                                                                              
                                                                                 
                                                                         
      const base = (cap && typeof cap === 'object') ? (cap as Record<string, unknown>) : {};
                                                                                      
                                                                                
                                                                             
      this.send({
        v: 1,
        t: 'capabilities',
        ...base,
        bootId: PORTAL_BOOT_ID,
        desktopVersion: this.deps.appVersion,
        protocolVersion: PORTAL_PROTOCOL_VERSION,
        minPhoneBuild: MIN_PHONE_BUILD,
        attachmentChunking: true,
        historyChunking: true,
        historyMessageFragmenting: true,
        roadmapCapabilityContractVersion: 1,
        grokMedia: true,
        grokReady: this.deps.grokReady ? !!this.deps.grokReady() : false,
      });
    } catch {}
                                                                               
                                                                            
    try {
      const windows = this.deps.getUsageWindows?.() || [];
      if (windows.length) this.send({ v: 1, t: 'usage.windows', windows });
    } catch {}
    void this.pushClaudeAccountUsage(false);
  }

                                                                            
                                                                        
                                                                           
  private setBrowserView(sessionId: string, on: boolean) {
    this.stopBrowserView();
    if (!on || !sessionId) return;
    this.browserUnsub = safe(
      () => this.deps.subscribeBrowser(sessionId, (frame) => {
        if (this.status === 'live') this.send({ v: 1, t: 'browser.frame', sessionId, ...frame });
      }),
      null,
    );
  }

  private stopBrowserView() {
    if (this.browserUnsub) { try { this.browserUnsub(); } catch {} this.browserUnsub = null; }
  }

                                                                                    
                                                                                     
                                                                                       
  emitAsk(sessionId: string | undefined, ask: Record<string, unknown>) {
    try { this.send({ v: 1, t: 'ask.request', sessionId, ask }); } catch {}
  }
                                                                                      
  emitAskCancel(id: string) {
    try { this.send({ v: 1, t: 'ask.cancel', id }); } catch {}
  }

  private createSessionOnce(
    cacheKey: string,
    opts: { workspaceDir?: string; model?: string; effort?: string; createId: string; principal: string },
  ): Promise<{ ok: boolean; sessionId?: string; error?: string; retryable?: boolean }> {
    const now = Date.now();
                                                                              
                                                                                   
    for (const [id, entry] of this.sessionCreates) {
      if (entry.settled && now - entry.createdAt > 24 * 60 * 60_000) this.sessionCreates.delete(id);
    }
    const existing = this.sessionCreates.get(cacheKey);
    if (existing) return existing.promise;
                                                                                
                                                                               
    if (this.sessionCreates.size >= 256) {
      const oldestSettled = [...this.sessionCreates.entries()]
        .filter(([, entry]) => entry.settled)
        .sort((a, b) => a[1].createdAt - b[1].createdAt)[0];
      if (oldestSettled) this.sessionCreates.delete(oldestSettled[0]);
    }
    if (this.sessionCreates.size >= 256) {
      return Promise.resolve({ ok: false, error: 'too many pending session creates; retry shortly' });
    }
    const entry: {
      createdAt: number;
      settled: boolean;
      promise: Promise<{ ok: boolean; sessionId?: string; error?: string; retryable?: boolean }>;
    } = {
      createdAt: now,
      settled: false,
      promise: Promise.resolve({ ok: false, error: 'create not started' }),
    };
    entry.promise = Promise.resolve()
      .then(() => this.deps.newSession(opts))
      .then((r) => r || { ok: false, error: 'renderer create failed' })
      .catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }))
      .then((r: { ok: boolean; sessionId?: string; error?: string; retryable?: boolean }) => {
        entry.settled = true;
                                                                                 
                                                                                    
                                                                                   
        if (r.retryable && this.sessionCreates.get(cacheKey) === entry) this.sessionCreates.delete(cacheKey);
        return r;
      });
    this.sessionCreates.set(cacheKey, entry);
    return entry.promise;
  }

                                              
  private async handle(f: Frame) {
    if (f.t !== 'ping' && f.t !== 'pong' && f.t !== 'presence') this.lastRequestAt = Date.now();
    switch (f.t) {
      case 'pong': this.lastPongAt = Date.now(); return;
      case 'ping': this.send({ v: 1, t: 'pong' }); return;
      case 'toast': {
        const rawLevel = String((f as any).level || (f as any).tone || 'info');
        const level: 'info' | 'warn' | 'error' = rawLevel === 'error' ? 'error' : rawLevel === 'warn' ? 'warn' : 'info';
        const title = String((f as any).title || 'Mobile relay')
          .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'Mobile relay';
        const body = String((f as any).body || (f as any).message || '')
          .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        const message = sanitizeAppErrorMessage(`${title}${body ? `: ${body}` : ''}`).slice(0, 400);
        try { this.deps.portalLog?.(`relay.toast level=${level} safe=${message}`); } catch {}
        try { this.deps.clientLog?.({ level, message }); } catch {}
        if (level !== 'info') this.setStatus(this.status, message);
        return;
      }
      case 'deauth': {
        const rawReason = String((f as any).reason || 'authorization ended')
          .replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400) || 'authorization ended';
        const reason = sanitizeAppErrorMessage(rawReason).slice(0, 240);
        const tokenExpired = reason.toLowerCase() === 'token expired';
        const message = tokenExpired
          ? 'Mobile relay authorization is renewing'
          : `Mobile relay authorization ended: ${reason}`;
        this.clients = 0;
        this.lastPresenceAt = null;
        this.lastRequestAt = null;
        this.pairedClients.clear();
        this.abortSideChats(this.connectGeneration);
        const context = this.transportContext.getStore();
        const ws = context?.socket || this.ws;
        const generation = context?.generation ?? this.connectGeneration;
        try { this.deps.portalLog?.(`relay.deauth reason=${reason} renewal=${tokenExpired}`); } catch {}
        if (tokenExpired) {
          try { this.deps.clientLog?.({ level: 'info', message }); } catch {}
          this.setStatus('connecting', 'renewing relay authorization');
          if (typeof this.rotateAuthorizedSocket === 'function') this.rotateAuthorizedSocket(generation, 'token expired');
          else try { ws?.close(4401, 'relay authorization renewal'); } catch {}
          return;
        }
        try { this.deps.clientLog?.({ level: 'error', message }); } catch {}
        this.setStatus('error', message);
        try { ws?.close(4401, 'relay authorization ended'); } catch {}
        return;
      }
      case 'client.log': {
        const now = Date.now();
        if (now - this.clientLogWindowAt >= 60_000) {
          this.clientLogWindowAt = now;
          this.clientLogCount = 0;
        }
        if (this.clientLogCount >= 20) return;
        this.clientLogCount += 1;
        const rawLevel = String((f as any).level || 'error');
        const level: 'info' | 'warn' | 'error' = rawLevel === 'info' ? 'info' : rawLevel === 'warn' ? 'warn' : 'error';
        const message = String((f as any).message || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400);
        const tsISO = typeof (f as any).tsISO === 'string' ? String((f as any).tsISO).slice(0, 64) : undefined;
        if (message) {
          try { this.deps.clientLog?.({ level, message, ...(tsISO ? { tsISO } : {}) }); } catch {}
        }
        return;
      }
      case 'ask.answer': {
                                                                              
                                                                                  
        const askId = String((f as any).askId || '').trim();
        const kind = String((f as any).kind || '');
        const replyResult = (payload: Record<string, unknown>) =>
          this.reply(f, 'ask.answer.result', { askId, ...payload });
        if (!askId || askId.length > 256) {
          replyResult({ ok: false, error: 'Missing or invalid ask id.' });
          return;
        }
        let result: Record<string, unknown>;
        if (kind === 'confirm') result = { confirmed: !!(f as any).confirmed };
        else if (kind === 'choice') result = { selected: (f as any).selected };
        else if (kind === 'form') result = { answers: (f as any).answers || {} };
        else result = { answer: String((f as any).answer ?? '') };
        let accepted = false;
        try { accepted = this.deps.resolveWidget?.(askId, result) === true; } catch {}
        if (!accepted) {
          replyResult({ ok: false, error: this.deps.resolveWidget
            ? 'That question is no longer pending on the desktop.'
            : 'Ask answers are not supported by this desktop build.' });
          return;
        }
        replyResult({ ok: true });
        return;
      }
      case 'presence': {
        const prev = this.clients;
        this.clients = Number((f as any).clients) || 0;
        this.lastPresenceAt = Date.now();
        this.setStatus(this.status, undefined);
                                                                                 
                                                                              
                                                                 
        if (this.clients > prev) { void this.sendCapabilities(); void this.pushUpdateStatus(); }
        if (this.clients === 0) this.abortSideChats(this.connectGeneration);
        return;
      }
      case 'sessions.list': {
                                                                                 
                                                                              
                                                                                 
                                                                           
        void this.sendCapabilities();
        void this.pushUpdateStatus();
        let sessions: SessionMetaLite[] = [];
        try { sessions = this.overlayLiveState((await this.deps.listSessions()) || []); } catch { sessions = []; }
        const sent = this.reply(f, 'sessions.list.result', { sessions });
                                                                                 
                                                                         
        if (sent) this.lastSessionListFingerprint = this.sessionListFingerprint(sessions);
        return;
      }
      case 'roadmap.capabilities.get': {
        const sid = String((f as any).sessionId || '').trim();
        if (!sid || !this.deps.getRoadmapCapabilities) {
          this.reply(f, 'roadmap.capabilities.state', { supported: !!this.deps.getRoadmapCapabilities, ok: false, error: sid ? 'not supported by this desktop' : 'missing sessionId' });
          return;
        }
        try {
          const snapshot = await this.deps.getRoadmapCapabilities(sid);
          this.reply(f, 'roadmap.capabilities.state', { supported: true, ok: true, snapshot });
        } catch (error) {
          this.reply(f, 'roadmap.capabilities.state', { supported: true, ok: false, error: sanitizeAppErrorMessage(error instanceof Error ? error.message : error) });
        }
        return;
      }
      case 'roadmap.capabilities.action': {
        const sid = String((f as any).sessionId || '').trim();
        const parentSessionId = String((f as any).parentSessionId || '').trim();
        if (!sid || parentSessionId !== sid || !this.deps.actionRoadmapCapability) {
          this.reply(f, 'roadmap.capabilities.action.result', {
            supported: !!this.deps.actionRoadmapCapability,
            version: 1,
            ok: false,
            actionId: String((f as any).actionId || ''),
            error: !sid ? 'missing sessionId' : parentSessionId !== sid ? 'parent/session ownership mismatch' : 'not supported by this desktop',
          });
          return;
        }
        const payload = (f as any).payload;
        const request: RoadmapCapabilityActionRequest = {
          version: Number((f as any).version),
          actionId: String((f as any).actionId || ''),
          sessionId: sid,
          parentSessionId,
          action: String((f as any).action || '') as RoadmapCapabilityActionRequest['action'],
          payload: payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : {},
        };
        try {
          const result = await this.deps.actionRoadmapCapability(request);
          this.reply(f, 'roadmap.capabilities.action.result', { supported: true, ...result });
        } catch (error) {
          this.reply(f, 'roadmap.capabilities.action.result', {
            supported: true,
            version: 1,
            ok: false,
            actionId: request.actionId,
            error: sanitizeAppErrorMessage(error instanceof Error ? error.message : error),
          });
        }
        return;
      }
      case 'session.open': {
        const sid = String((f as any).sessionId || '');
        if (!sid) { this.reply(f, 'session.history', { sessionId: sid, found: false, archived: false, messages: [], error: 'no sessionId', complete: true, bootId: PORTAL_BOOT_ID }); return; }
        const openGeneration = beginMobileSessionOpen(this.sessionOpenEpoch, sid);
        const rawSinceSequence = Number((f as any).sinceSequence);
        const sinceSequence = Number.isSafeInteger(rawSinceSequence) && rawSinceSequence >= 0 ? rawSinceSequence : 0;
        this.openingSessions.add(sid);
        this.watched.add(sid);
                                                                              
                                                                                
                                                                              
                                                                              
                                                                            
        const histChunk = !!(f as any).histChunk;
        const requestedAuthoritative = (f as any).authoritative === 1;
                                                                                   
                                                                                   
                                                                                     
                                                                                    
                                                                                   
                                                                                 
                                                                                  
                                                                                    
                                                                              
                                                                                     
                                                                                      
                                                                                      
                                                                                   
                                                                                
        const wantFull = requestedAuthoritative || !!(f as any).wantFull || !!this.liveTurn.get(sid);
        if (histChunk && wantFull) {
          try { await this.deps.prepareHistory(sid); } catch {}
          if (!ownsMobileSessionOpen(this.sessionOpenEpoch, sid, openGeneration)) return;
        }
        const historyFence = this.mobileReplaySequence.get(sid) || 0;
        const capturedLiveTurnId = this.liveTurn.get(sid);
        const capturedLastFinished = safe(() => this.deps.getLastFinished?.(sid), undefined) as { turnId?: string; assistantId?: string } | undefined;
        this.mobileReplayEpoch.set(sid, (this.mobileReplayEpoch.get(sid) || 0) + 1);
        let h: HistoryResult = { found: false, messages: [] };
        try { h = (await this.deps.getHistory(sid, histChunk && wantFull, historyFence, true)) || { found: false, messages: [] }; } catch {}
        if (!ownsMobileSessionOpen(this.sessionOpenEpoch, sid, openGeneration)) return;
        const replayFence = h.replayFence === historyFence ? historyFence : 0;
        if (h.found === false || h.archived === true) {
          this.openingSessions.delete(sid);
          this.watched.delete(sid);
          this.reply(f, 'session.history', {
            sessionId: sid,
            found: h.found === true,
            archived: h.archived === true,
            messages: [],
            complete: true,
            error: h.archived ? 'session archived' : 'session not found',
            bootId: PORTAL_BOOT_ID,
          });
          return;
        }
        const msgs = (h.messages || []) as unknown as Array<Record<string, unknown>>;
                                                                                 
                                                                                  
                                                                                     
        const liveTurnId = capturedLiveTurnId;
                                                                                      
                                                         
        const lastFinished = capturedLastFinished;
                                                                                    
                                                                                   
                                                                                
                                                                          
        const partial = h.partial === true || (h.partial !== false && (!wantFull || h.complete === false));
                                                                                     
                                                                                     
                                                                           
        const authoritative = requestedAuthoritative && !partial && h.complete !== false;
                                                                                  
                                                                                    
                                                                
        let liveAsst: Record<string, unknown> | undefined;
        if (liveTurnId) {
                                                                              
                                                                                
                                                                                  
          const knownAssistantId = this.liveAssistantId.get(sid);
          liveAsst = knownAssistantId
            ? msgs.find((m) => m && m.role === 'assistant' && m.id === knownAssistantId)
            : this.newestAssistantByTimestamp(msgs, lastFinished?.assistantId);
          const historyAssistantId = typeof liveAsst?.id === 'string' ? liveAsst.id : undefined;
          if (historyAssistantId && this.liveAssistantId.get(sid) !== historyAssistantId) {
            this.liveAssistantId.set(sid, historyAssistantId);
            this.liveThinkStart.delete(sid);
          }
          if (liveAsst && typeof liveAsst.thinkingStartedAt === 'number') {
            this.liveThinkStart.set(sid, liveAsst.thinkingStartedAt);
          }
        } else {
          this.liveAssistantId.delete(sid);
          this.liveThinkStart.delete(sid);
        }
        const thinkStart = liveTurnId ? this.liveThinkStart.get(sid) : undefined;
        const activeAssistantId = liveTurnId
          ? (this.liveAssistantId.get(sid) || (typeof liveAsst?.id === 'string' ? liveAsst.id : undefined))
          : undefined;
        const meta = {
          bootId: PORTAL_BOOT_ID,
          found: h.found === true,
          archived: false,
          streaming: !!liveTurnId, turnId: liveTurnId,
          partial,
          model: h.model, effort: h.effort, fast: h.fast, fastMode: h.fastMode,
          workersActive: h.workersActive ?? h.workers?.filter((worker) => worker.phase === 'running').length ?? 0,
          workers: Array.isArray(h.workers) ? h.workers : [],
          complete: h.complete !== false,
          authoritative,
          replayFence,
          ...(typeof h.historyRevision === 'number' ? { historyRevision: h.historyRevision } : {}),
          ...(activeAssistantId ? { assistantId: activeAssistantId } : {}),
          ...(thinkStart != null ? { thinkingStartedAt: thinkStart } : {}),
          ...(lastFinished?.turnId ? { lastTurnId: lastFinished.turnId } : {}),
          ...(lastFinished?.assistantId ? { lastAssistantId: lastFinished.assistantId } : {}),
        };
                                                                                      
                                                                                 
                                                                                 
                                                                              
                                                                                
                                                                                 
                                                                
        const chunks = histChunk ? this.chunkHistory(msgs) : null;
        if (chunks && chunks.length > 1) {
          const histId = `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
                                                                                        
                                                                                         
                                                                                          
                                                                                         
                                                                                          
                                                                                       
                                                                                      
                                                            
          this.reply(f, 'session.history', { sessionId: sid, histId, histChunks: chunks.length, messages: this.historyFallbackHead(msgs), ...meta });
          const frames = chunks.map((messages, index): Frame => ({
            v: 1, t: 'history.chunk', sessionId: sid, histId,
            idx: index, total: chunks.length, messages, index,
          }));
          this.rememberOutboundChunks(this.historyChunks, histId, frames, sid);
                                                                               
                                                                            
          for (let i = 0; i < chunks.length; i++) this.send({ v: 1, t: 'history.chunk', sessionId: sid, histId, idx: i, total: chunks.length, messages: chunks[i], index: i });
        } else {
          this.reply(f, 'session.history', { sessionId: sid, messages: msgs, ...meta });
        }
        this.flushBufferedDeltas(sid, sinceSequence, replayFence);
        this.openingSessions.delete(sid);
                                                                               
                                                      
        try {
          const todos = safe(() => this.deps.getTodos(sid), []);
          if (todos && todos.length) this.send({ v: 1, t: 'delta', sessionId: sid, kind: 'todos', todos });
        } catch {}
        return;
      }
      case 'session.close': {
        const sid = String((f as any).sessionId || '');
        this.watched.delete(sid);
        this.openingSessions.delete(sid);
        this.deltaReplay.delete(sid);
        return;
      }
      case 'history.chunk.missing': {
        const histId = String((f as any).histId || '');
        this.resendMissingChunks('history', histId, (f as any).indices);
        return;
      }
      case 'media.chunk.missing': {
        const mediaId = String((f as any).mediaId || '');
        this.resendMissingChunks('media', mediaId, (f as any).indices);
        return;
      }
      case 'att.chunk': {
                                                                                 
                                                                                
        this.pruneUploads();
        const rawUploadId = (f as any).uploadId;
        const uploadId = typeof rawUploadId === 'string' ? rawUploadId.trim() : '';
        const idx = (f as any).idx;
        const total = (f as any).total;
        const data = (f as any).data;
        const reject = (reason: string, drop = true) => {
          if (drop && uploadId) this.uploads.delete(uploadId);
          this.surfaceProtocolError(f, new Error(reason));
        };
        if (!uploadId || uploadId.length > MAX_INBOUND_UPLOAD_ID_LENGTH) {
          reject('invalid attachment upload id', false);
          return;
        }
        if (!Number.isInteger(total) || total <= 0 || total > MAX_INBOUND_UPLOAD_CHUNKS) {
          reject('invalid attachment chunk total');
          return;
        }
        if (!Number.isInteger(idx) || idx < 0 || idx >= total) {
          reject('attachment chunk index out of range');
          return;
        }
        if (typeof data !== 'string' || !data) {
          reject('attachment chunk data is missing');
          return;
        }
        const dataBytes = Buffer.byteLength(data, 'utf8');
        if (dataBytes <= 0 || dataBytes > MAX_INBOUND_UPLOAD_CHUNK_BYTES) {
          reject('attachment chunk exceeds the byte limit');
          return;
        }

        let u = this.uploads.get(uploadId);
        if (u && u.total !== total) {
          reject('attachment chunk metadata changed mid-upload');
          return;
        }
        if (u && u.parts[idx] !== undefined) {
          reject('duplicate attachment chunk');
          return;
        }
        if (!u && this.uploads.size >= MAX_INBOUND_UPLOADS) {
          reject('too many concurrent attachment uploads', false);
          return;
        }

        const uploadBytes = (u?.bytes || 0) + dataBytes;
        const bufferedBytes = [...this.uploads.values()].reduce((sum, upload) => sum + upload.bytes, 0);
        if (uploadBytes > MAX_INBOUND_UPLOAD_BYTES
          || bufferedBytes + dataBytes > MAX_BUFFERED_INBOUND_UPLOAD_BYTES) {
          reject('attachment upload exceeds the aggregate byte limit');
          return;
        }

                                                                              
        if (!u) {
          u = { parts: new Array<string>(total), received: 0, total, bytes: 0, ts: Date.now() };
          this.uploads.set(uploadId, u);
        }
        u.parts[idx] = data;
        u.received++;
        u.bytes = uploadBytes;
        u.ts = Date.now();
        return;
      }
      case 'message.send': {
        const sid = String((f as any).sessionId || '');
        const text = String((f as any).text || '');
                                                                                 
                                                                                
                                                                             
                                                                              
        let mode: 'send' | 'steer' = (f as any).mode === 'steer' ? 'steer' : 'send';
        const raw = Array.isArray((f as any).attachments) ? ((f as any).attachments as Array<Record<string, unknown>>) : undefined;
        let atts: PortalAttachment[] | undefined;
        if (raw) {
          const re = this.reassembleAttachments(raw);
          if (re.incomplete) {
                                                                                
                                                                                  
            const error = 'Image upload incomplete — tap send again';
            try { this.deps.portalLog?.(`message.send REJECT incomplete-upload sid=${sid} atts=${raw?.length ?? 0} textLen=${text.length}`); } catch {}
            this.reply(f, 'delivery.ack', {
              ok: false, accepted: false, sessionId: sid, mode, error, retryable: true,
            });
            this.reply(f, 'toast', { tone: 'error', body: error });
            return;
          }
          atts = re.atts;
        }
        const hasAtts = !!(atts && atts.length);
        const liveTurnId = this.liveTurn.get(sid);
        if (mode !== 'steer' && !hasAtts && liveTurnId && text.trim()) {
          mode = 'steer';
        }
        let r: { ok: boolean; error?: string; warning?: string; retryable?: boolean };
                                                                                    
                                                                            
                                                                                         
        const clientMsgId = String((f as any).id || '').trim() || undefined;
        try {
          r = (await this.deps.sendToSession(sid, text, mode as any, atts, clientMsgId))
            ?? { ok: false, error: 'Desktop message delivery returned no result.' };
        } catch {
          r = { ok: false, error: 'Desktop message delivery failed.' };
        }
                                                                                     
                                                                                      
                                                                                         
                                                                                          
        if (!r.ok) {
          const retryable = r.retryable === true;
          const error = r.error || 'The desktop did not accept this message.';
          try { this.deps.portalLog?.(`message.send REJECT delivery-fail sid=${sid} mode=${mode} atts=${atts?.length ?? 0} err=${r.error || '?'} retryable=${retryable}`); } catch {}
                                                                                 
                                                                             
          this.reply(f, 'delivery.ack', {
            ok: false, accepted: false, sessionId: sid, mode, error, retryable,
          });
          this.reply(f, 'toast', { tone: retryable ? 'warn' : 'error', body: error });
          this.notifyAppError({
            level: retryable ? 'warn' : 'error',
            code: 'unknown',
            message: error,
            sessionId: sid,
            ts: Date.now(),
          });
          return;
        }
        try { this.deps.portalLog?.(`message.send OK sid=${sid} mode=${mode} atts=${atts?.length ?? 0} textLen=${text.length}`); } catch {}
        if (r.warning) {
          this.notifyAppError({
            level: 'warn',
            code: 'unknown',
            message: r.warning,
            sessionId: sid,
            ts: Date.now(),
          });
        }
                                                                            
                                                                                
                                                                                 
                                                                                
                                                                                   
                                                                                  
                                                
                                                                                 
                                                                             
        this.reply(f, 'send.ack', {
          ok: true,
          accepted: true,
          sessionId: sid,
          mode,
          ...(mode === 'steer' && liveTurnId ? { turnId: liveTurnId, liveRequestId: liveTurnId } : {}),
        });
        if (mode !== 'steer') this.notifySessionUpdated(sid, { streaming: true });
        else if (liveTurnId) {
                                                                                
                                                                                   
                                                                                   
                                                                      
          this.notifySessionUpdated(sid, { streaming: true, turnId: liveTurnId });
        }
        return;
      }
      case 'message.retry': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) { this.portalActionReject(f, 'message.retry', sid, valid.error || 'Invalid session.'); return; }
        if (!this.deps.runChatControl) { this.portalActionReject(f, 'message.retry', sid, 'Retry is not supported by this desktop build.'); return; }
        let result: { ok: boolean; error?: string };
        try { result = await this.deps.runChatControl(sid, 'retry'); }
        catch { result = { ok: false, error: 'Desktop retry failed.' }; }
        if (!result?.ok) { this.portalActionReject(f, 'message.retry', sid, result?.error || 'The desktop could not retry that turn.'); return; }
        this.portalActionAccept('message.retry', sid);
        this.reply(f, 'send.ack', { sessionId: sid, mode: 'retry' });
        return;
      }
      case 'message.regenerate': {
        const sid = String((f as any).sessionId || '').trim();
        const messageId = String((f as any).messageId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) { this.portalActionReject(f, 'message.regenerate', sid, valid.error || 'Invalid session.'); return; }
        if (!messageId || messageId.length > 256) { this.portalActionReject(f, 'message.regenerate', sid, 'Missing or invalid assistant message id.'); return; }
        if (!this.deps.runChatControl) { this.portalActionReject(f, 'message.regenerate', sid, 'Regenerate is not supported by this desktop build.'); return; }
        let result: { ok: boolean; error?: string };
        try { result = await this.deps.runChatControl(sid, 'regenerate', { messageId }); }
        catch { result = { ok: false, error: 'Desktop regenerate failed.' }; }
        if (!result?.ok) { this.portalActionReject(f, 'message.regenerate', sid, result?.error || 'The desktop could not regenerate that reply.'); return; }
        this.portalActionAccept('message.regenerate', sid, `messageId=${messageId}`);
        return;
      }
      case 'message.edit': {
        const sid = String((f as any).sessionId || '').trim();
        const messageId = String((f as any).messageId || '').trim();
        const text = typeof (f as any).text === 'string' ? String((f as any).text) : '';
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) { this.portalActionReject(f, 'message.edit', sid, valid.error || 'Invalid session.'); return; }
        if (!messageId || messageId.length > 256) { this.portalActionReject(f, 'message.edit', sid, 'Missing or invalid user message id.'); return; }
        if (!text.trim() || text.length > 200_000) { this.portalActionReject(f, 'message.edit', sid, 'Edited message text is empty or too long.'); return; }
        if (!this.deps.runChatControl) { this.portalActionReject(f, 'message.edit', sid, 'Edit and resubmit is not supported by this desktop build.'); return; }
        let result: { ok: boolean; error?: string };
        try { result = await this.deps.runChatControl(sid, 'edit', { messageId, text }); }
        catch { result = { ok: false, error: 'Desktop edit and resubmit failed.' }; }
        if (!result?.ok) { this.portalActionReject(f, 'message.edit', sid, result?.error || 'The desktop could not edit and resubmit that message.'); return; }
        this.portalActionAccept('message.edit', sid, `messageId=${messageId} textLen=${text.length}`);
        return;
      }
      case 'message.stopAfterTool': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) { this.portalActionReject(f, 'message.stopAfterTool', sid, valid.error || 'Invalid session.'); return; }
        if (!this.deps.runChatControl) { this.portalActionReject(f, 'message.stopAfterTool', sid, 'Stop after tool is not supported by this desktop build.'); return; }
        let result: { ok: boolean; error?: string };
        try { result = await this.deps.runChatControl(sid, 'stopAfterTool'); }
        catch { result = { ok: false, error: 'Desktop stop-after-tool failed.' }; }
        if (!result?.ok) { this.portalActionReject(f, 'message.stopAfterTool', sid, result?.error || 'No active tool run could be stopped.'); return; }
        this.portalActionAccept('message.stopAfterTool', sid);
        this.reply(f, 'send.ack', { sessionId: sid, mode: 'stopAfterTool' });
        return;
      }
      case 'tool.detail': {
        const sid = String((f as any).sessionId || '').trim();
        const callId = String((f as any).callId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) { this.portalActionReject(f, 'tool.detail', sid, valid.error || 'Invalid session.'); return; }
        if (!callId || callId.length > 256) { this.portalActionReject(f, 'tool.detail', sid, 'Missing or invalid tool call id.'); return; }
        let detail: PortalToolDetail | null = this.toolDetails.get(this.toolDetailKey(sid, callId)) || null;
        try {
          const durable = await this.deps.getToolDetail?.(sid, callId);
          if (durable) detail = {
            callId,
            name: durable.name || detail?.name || 'tool',
            input: durable.input ?? detail?.input ?? '',
            result: durable.result ?? detail?.result ?? '',
          };
        } catch {}
        if (!detail) { this.portalActionReject(f, 'tool.detail', sid, 'That tool call is no longer available.'); return; }
        if (!this.deps.sanitizeToolDetail) { this.portalActionReject(f, 'tool.detail', sid, 'Tool detail masking is unavailable in this desktop build.'); return; }
        let safeDetail: PortalToolDetailResult;
        try { safeDetail = this.deps.sanitizeToolDetail(detail); }
        catch { this.portalActionReject(f, 'tool.detail', sid, 'Tool detail could not be masked safely.'); return; }
        this.portalActionAccept('tool.detail', sid, `callId=${callId}`);
        this.reply(f, 'tool.detail.result', {
          callId: safeDetail.callId,
          name: safeDetail.name,
          input: safeDetail.input,
          result: safeDetail.result,
          masked: safeDetail.masked,
          truncated: safeDetail.truncated,
        });
        return;
      }
      case 'sidechat.ask': {
                                                                              
                                                                               
                                                                
        const sid = String((f as any).sessionId || '').trim();
        const question = String((f as any).question || '').trim().slice(0, 8_000);
        const clientAskId = typeof (f as any).clientAskId === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test((f as any).clientAskId)
          ? (f as any).clientAskId as string
          : '';
        const replySideChat = (payload: Record<string, unknown>) => {
          this.reply(f, 'sidechat.result', { clientAskId, ...payload });
        };
        const rawHist = Array.isArray((f as any).history) ? (f as any).history : [];
        const history = rawHist
          .filter((h: any) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string')
          .slice(-20)
          .map((h: any) => ({ role: h.role as 'user' | 'assistant', content: String(h.content).slice(0, 8_000) }));
        if (!clientAskId) { replySideChat({ ok: false, code: 'SIDECHAT_INVALID_REQUEST', error: 'Missing side-chat request id.' }); return; }
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) { replySideChat({ ok: false, code: 'SIDECHAT_INVALID_SESSION', error: valid.error || 'Invalid session.' }); return; }
        if (!question) { replySideChat({ ok: false, code: 'SIDECHAT_INVALID_REQUEST', error: 'Missing question.' }); return; }
        if (!this.deps.sideChatAsk) {
          replySideChat({ ok: false, error: 'not supported', notSupported: true });
          return;
        }
        const principal = String(this.deps.getPrincipal?.() || '').trim().toLowerCase();
        if (!principal) {
          replySideChat({ ok: false, code: 'SIDECHAT_PRINCIPAL_REQUIRED', error: 'authenticated side-chat principal required' });
          return;
        }
        const transport = this.transportContext.getStore();
        const generation = transport?.generation ?? this.connectGeneration;
        const pendingKey = `${generation}:${clientAskId}`;
        if (this.sideChatControllers.has(pendingKey)) {
          replySideChat({ ok: false, code: 'SIDECHAT_BUSY', error: 'duplicate side-chat request is already active' });
          return;
        }
        const controller = new AbortController();
        this.sideChatControllers.set(pendingKey, { generation, controller });
        try {
          const r = await this.deps.sideChatAsk(sid, question, history, {
            signal: controller.signal,
            principal,
            requestId: clientAskId,
          });
          if (!controller.signal.aborted) {
            replySideChat({ ok: !!r.ok, answer: r.ok ? r.answer : undefined, error: r.ok ? undefined : r.error, code: r.ok ? undefined : r.code });
          }
        } catch (e) {
          if (!controller.signal.aborted) replySideChat({ ok: false, code: 'SIDECHAT_PROVIDER_ERROR', error: 'side chat provider failed' });
        } finally {
          this.sideChatControllers.delete(pendingKey);
        }
        return;
      }
      case 'session.capability.set': {
        const sid = String((f as any).sessionId || '').trim();
        const kind = String((f as any).kind || '').trim().toLowerCase();
                                                                                   
                                                                         
        const capabilityId = String((f as any).capabilityId || (f as any).itemId || (f as any).accessId || (f as any).id || '').trim();
        const enabled = (f as any).on === true;
        const valid = await this.validateSessionCapabilityMutation(sid, kind, capabilityId, (f as any).on);
        if (!valid.ok) { this.portalActionReject(f, 'session.capability.set', sid, valid.error || 'Invalid session.'); return; }
        let mutation: PortalSessionAccessSetResult;
        try { mutation = await this.deps.setSessionAccess!(sid, kind, capabilityId, enabled); }
        catch { mutation = { ok: false, error: 'Capability change failed.' }; }
        if (!mutation?.ok) {
          const viewOnly = /view-only/i.test(mutation?.error || '');
          this.portalActionReject(f, 'session.capability.set', sid, mutation?.error || 'Capability change failed.');
          if (viewOnly) this.reply(f, 'session.capability.result', { sessionId: sid, kind, id: capabilityId, ok: false, reason: 'view-only' });
          else this.reply(f, 'session.capability.result', { sessionId: sid, kind, id: capabilityId, ok: false, reason: 'failed' });
          if (mutation?.access) this.send({ v: 1, t: 'session.access.result', supported: true, ...(mutation.access as any) });
          return;
        }
        this.portalActionAccept('session.capability.set', sid, `kind=${kind} id=${capabilityId} on=${enabled}`);
        this.reply(f, 'session.capability.result', { sessionId: sid, kind, id: capabilityId, on: enabled, ok: true });
        const access = mutation.access || await this.deps.getSessionAccess?.(sid);
        if (access) this.send({ v: 1, t: 'session.access.result', supported: true, ...(access as any) });
        return;
      }
      case 'worker.stop':
      case 'worker.message': {
        const action = f.t === 'worker.stop' ? 'stop' : 'message';
        const sid = String((f as any).sessionId || '').trim();
        const workerId = String((f as any).workerId || (f as any).agentId || '').trim();
        const message = typeof (f as any).message === 'string' ? String((f as any).message).trim() : '';
        const fail = (code: MobileAppErrorCode, error: string, model?: string, provider?: string) => {
          this.reply(f, 'worker.action.result', { ok: false, action, sessionId: sid, workerId, code, error, model, provider });
          this.portalActionReject(f, f.t, sid, error, {
            code,
            model,
            provider: PORTAL_PROVIDER_IDS.has(provider as PortalProviderId) ? provider as PortalProviderId : undefined,
          });
        };
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) { fail('not_found', valid.error || 'Invalid parent session.'); return; }
        if (!workerId || workerId.length > 256) { fail('invalid_request', 'Missing or invalid worker id.'); return; }
        if (action === 'message' && (!message || message.length > 20_000)) { fail('invalid_request', 'Worker message is empty or too long.'); return; }
        if ((action === 'stop' && !this.deps.stopWorker) || (action === 'message' && !this.deps.messageWorker)) {
          fail('not_supported', `Worker ${action} is not supported by this desktop build.`);
          return;
        }
        let result: PortalWorkerActionResult;
        try {
          result = action === 'stop'
            ? await this.deps.stopWorker!(sid, workerId)
            : await this.deps.messageWorker!(sid, workerId, message);
        } catch {
          result = { ok: false, code: 'worker-action-failed', error: `Desktop worker ${action} failed.` };
        }
        if (!result?.ok) {
          const code: MobileAppErrorCode = result?.code === 'worker-not-found' ? 'not_found'
            : result?.code === 'worker-parent-mismatch' ? 'not_found'
              : result?.code === 'worker-not-running' ? 'conflict'
                : 'action_failed';
          fail(code, result?.error || `The desktop could not ${action} that worker.`, result?.model, result?.provider);
          return;
        }
        this.portalActionAccept(f.t, sid, `worker=${workerId}`);
        this.reply(f, 'worker.action.result', {
          ok: true, action, sessionId: sid, workerId,
          ...(result.queued ? { queued: true } : {}),
          ...(result.model ? { model: result.model } : {}),
          ...(result.provider ? { provider: result.provider } : {}),
        });
        return;
      }
      case 'worker.add': {
        const sid = String((f as any).sessionId || '').trim();
        const task = String((f as any).task || (f as any).request || (f as any).prompt || (f as any).message || '').trim();
        const model = String((f as any).model || '').trim().slice(0, 128);
        const effort = String((f as any).effort || (f as any).mode || '').trim().slice(0, 64);
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          this.reply(f, 'worker.action.result', { ok: false, action: 'add', sessionId: sid, code: 'invalid-session', error: valid.error });
          this.portalActionReject(f, 'worker.add', sid, valid.error || 'Invalid parent session.', { code: 'not_found' });
          return;
        }
        if (!task || task.length > 20_000) {
          this.reply(f, 'worker.action.result', { ok: false, action: 'add', sessionId: sid, code: 'invalid-request', error: 'Worker task is empty or too long.' });
          this.portalActionReject(f, 'worker.add', sid, 'Worker task is empty or too long.', { code: 'invalid_request' });
          return;
        }
        const qualifiers = [model ? `model ${model}` : '', effort ? `effort ${effort}` : ''].filter(Boolean).join(', ');
        const requestText = [
          'Mobile worker request:',
          `Please add a sub-agent${qualifiers ? ` using ${qualifiers}` : ''} to help with this session.`,
          `Task: ${task}`,
        ].join('\n');
        const mode: 'send' | 'steer' = this.liveTurn.has(sid) ? 'steer' : 'send';
        const clientMsgId = String(f.id || '').trim() ? `worker-add:${String(f.id).trim()}` : undefined;
        let result: { ok: boolean; error?: string; warning?: string; retryable?: boolean };
        try { result = await this.deps.sendToSession(sid, requestText, mode, undefined, clientMsgId); }
        catch { result = { ok: false, error: 'Desktop could not deliver the worker request.', retryable: true }; }
        if (!result?.ok) {
          this.reply(f, 'worker.action.result', { ok: false, action: 'add', sessionId: sid, code: 'delivery-failed', error: result?.error, retryable: result?.retryable === true });
          this.portalActionReject(f, 'worker.add', sid, result?.error || 'The worker request was not delivered.', { code: 'action_failed', model: model || undefined, retryable: result?.retryable });
          return;
        }
        this.portalActionAccept('worker.add', sid, `mode=${mode}`);
        this.reply(f, 'worker.action.result', { ok: true, action: 'add', sessionId: sid, mode, requested: true });
        return;
      }
      case 'session.compact': {
        const sid = String((f as any).sessionId || '').trim();
        const result = await this.compactRequestCache.execute({
          clientId: String((f as any).clientId || ''),
          id: String(f.id || ''),
          sessionId: sid,
        }, async () => {
          const valid = await this.validateRelaySession(sid);
          if (!valid.ok) return { ok: false, error: valid.error || 'Invalid session.' };
          try {
            return (await this.deps.compactSession(sid))
              ?? { ok: false, error: 'Desktop compaction returned no result.' };
          } catch {
            return { ok: false, error: 'Desktop compaction failed to start.' };
          }
        });
        if (!result.ok) {
          const error = result.error || 'The desktop could not compact that session.';
          this.portalActionReject(f, 'session.compact', sid, error);
          this.reply(f, 'session.compact.result', { sessionId: sid, ok: false, error: error });
          return;
        }
        this.portalActionAccept('session.compact', sid);
        this.reply(f, 'session.compact.result', { sessionId: sid, ok: true });
        return;
      }
      case 'session.clear': {
        const sid = String((f as any).sessionId || '').trim();
        const replyResult = (payload: Record<string, unknown>) =>
          this.reply(f, 'session.clear.result', { sessionId: sid, ...payload });
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'session.clear', sid, error);
          replyResult({ ok: false, error });
          return;
        }
        if (!this.deps.runChatControl) {
          const error = 'Clear is not supported by this desktop build.';
          this.portalActionReject(f, 'session.clear', sid, error);
          replyResult({ ok: false, error, notSupported: true });
          return;
        }
        let result: { ok: boolean; error?: string; historyRevision?: unknown; revision?: unknown };
        try {
                                                                                     
                                                                                   
                                                                               
          const runClear = this.deps.runChatControl as unknown as (
            sessionId: string,
            action: 'clear',
          ) => Promise<{ ok: boolean; error?: string; historyRevision?: unknown; revision?: unknown }>;
          result = await runClear(sid, 'clear');
        } catch {
          result = { ok: false, error: 'Desktop clear failed.' };
        }
        if (!result?.ok) {
          const error = result?.error || 'The desktop could not clear that session.';
          this.portalActionReject(f, 'session.clear', sid, error);
          replyResult({ ok: false, error });
          return;
        }
        const historyRevision = [result.historyRevision, result.revision].find(
          (value): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0,
        );
        this.portalActionAccept(
          'session.clear',
          sid,
          historyRevision == null ? '' : `revision=${historyRevision}`,
        );
        replyResult(historyRevision == null ? { ok: true } : { ok: true, historyRevision });
        return;
      }
      case 'session.stop': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'session.stop', sid, error);
          this.reply(f, 'session.stop.result', { ok: false, sessionId: sid, error });
          return;
        }
        let result: { ok: boolean; error?: string };
        try {
          result = (await this.deps.stopSession(sid))
            ?? { ok: false, error: 'Desktop stop returned no result.' };
        } catch {
          result = { ok: false, error: 'Desktop stop failed.' };
        }
        if (!result.ok) {
          const error = result.error || 'The desktop could not stop that session.';
          this.notifyAppError({
            level: 'warn',
            code: 'unknown',
            message: error,
            sessionId: sid,
            ts: Date.now(),
          });
          this.portalActionReject(f, 'session.stop', sid, error);
          this.reply(f, 'session.stop.result', { ok: false, sessionId: sid, error });
          this.reply(f, 'toast', { tone: 'error', body: error });
          return;
        }
        this.portalActionAccept('session.stop', sid);
        this.reply(f, 'session.stop.result', { ok: true, sessionId: sid, stopped: true });
        return;
      }
      case 'update.status': {
                                                                                
                                                            
        void this.pushUpdateStatus();
        return;
      }
      case 'update.apply': {
                                                                                 
        void this.handleUpdateApply();
        return;
      }
      case 'providers.list': {
        void this.pushProvidersState();
        return;
      }
      case 'provider.signin': {
        void (async () => {
          const provider = String((f as any).provider || '').trim();
          if (!this.deps.providerSignIn) {
            this.reply(f, 'provider.signin.result', { provider, ok: false, error: 'Provider sign-in is not supported by this desktop build.' });
            return;
          }
          let result: PortalProviderResult;
          try {
            result = await this.deps.providerSignIn(provider);
          } catch (error) {
            result = { ok: false, error: error instanceof Error ? error.message : String(error) };
          }
                                                                                    
                                                                                 
          const safeUrl = (raw?: string): string | undefined => {
            if (!raw) return undefined;
            try {
              const parsed = new URL(raw);
              return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.toString() : undefined;
            } catch { return undefined; }
          };
          const authUrl = safeUrl(result.authUrl);
          const verificationUrl = safeUrl(result.verificationUrl) || authUrl;
                                                                             
                                                                              
          const userCode = (() => {
            if (result.userCode && typeof result.userCode === 'string') {
              const cleaned = result.userCode.trim();
              return cleaned || undefined;
            }
            const note = typeof result.note === 'string' ? result.note : '';
            const m = note.match(/\bcode:\s*([A-Z0-9][A-Z0-9-]{3,})\b/i);
            return m ? m[1] : undefined;
          })();
                                                                                 
                                                                                
          const status: PortalProviderResult['status'] | undefined = !result.ok
            ? 'error'
            : (userCode || verificationUrl) && /^(xai|kimi|grok)$/i.test(provider)
              ? 'pending'
              : result.status;
          this.reply(f, 'provider.signin.result', {
            provider,
            ok: result.ok === true,
            ...(result.error ? { error: sanitizeAppErrorMessage(result.error) } : {}),
            ...(authUrl ? { authUrl } : {}),
            ...(verificationUrl ? { verificationUrl } : {}),
            ...(userCode ? { userCode } : {}),
            ...(status ? { status } : {}),
            ...(result.note ? { note: sanitizeAppErrorMessage(result.note) } : {}),
          });
                                                                               
                                                                             
                                                                           
                                                                             
        })();
        return;
      }
      case 'provider.apikey': {
        void (async () => {
          const provider = String((f as any).provider || '').trim();
          const key = typeof (f as any).key === 'string' ? String((f as any).key).trim() : '';
          let result: { ok: boolean; error?: string };
          if (!this.deps.providerApiKey) {
            result = { ok: false, error: 'API-key sign-in is not supported by this desktop build.' };
          } else if (!key) {
            result = { ok: false, error: 'Enter an API key.' };
          } else {
            try { result = await this.deps.providerApiKey(provider, key); }
            catch (error) { result = { ok: false, error: error instanceof Error ? error.message : String(error) }; }
          }
          this.reply(f, 'provider.signin.result', {
            provider,
            ok: result.ok === true,
            ...(result.error ? { error: sanitizeAppErrorMessage(result.error) } : {}),
          });
          if (result.ok) void this.pushProvidersState();
        })();
        return;
      }
      case 'provider.switch': {
        void (async () => {
          const provider = String((f as any).provider || '').trim();
          const accountId = String((f as any).accountId || '').trim();
          let result: { ok: boolean; error?: string };
          if (!this.deps.providerSwitch) {
            result = { ok: false, error: 'Provider account switching is not supported by this desktop build.' };
          } else if (!accountId) {
            result = { ok: false, error: 'Missing account id.' };
          } else {
            try { result = await this.deps.providerSwitch(provider, accountId); }
            catch (error) { result = { ok: false, error: error instanceof Error ? error.message : String(error) }; }
          }
          this.reply(f, 'provider.signin.result', {
            provider,
            ok: result.ok === true,
            ...(result.error ? { error: sanitizeAppErrorMessage(result.error) } : {}),
          });
          if (result.ok) void this.pushProvidersState();
        })();
        return;
      }
      case 'provider.signout': {
        void (async () => {
          const provider = String((f as any).provider || '').trim();
          const rawAccountId = (f as any).accountId;
          const accountId = typeof rawAccountId === 'string' && rawAccountId.trim() ? rawAccountId.trim() : undefined;
          let result: { ok: boolean; error?: string };
          if (!this.deps.providerSignOut) {
            result = { ok: false, error: 'Provider sign-out is not supported by this desktop build.' };
          } else {
            try { result = await this.deps.providerSignOut(provider, accountId); }
            catch (error) { result = { ok: false, error: error instanceof Error ? error.message : String(error) }; }
          }
          this.reply(f, 'provider.signin.result', {
            provider,
            ok: result.ok === true,
            ...(result.error ? { error: sanitizeAppErrorMessage(result.error) } : {}),
          });
          if (result.ok) void this.pushProvidersState();
        })();
        return;
      }
      case 'usage.windows.get': {
        const windows = this.deps.getUsageWindows?.() || [];
        this.reply(f, 'usage.windows', { windows });
        return;
      }
      case 'usage.accounts.get': {
        void this.pushClaudeAccountUsage((f as any).force === true, f);
        return;
      }
      case 'accounts.list': {
                                                                                   
                                                                                   
                                            
        void (async () => {
          void this.pushClaudeAccountUsage(false);
          if (!this.deps.listAccounts) { this.reply(f, 'accounts.state', { supported: false, accounts: [] }); return; }
          try {
            const accounts = (await this.deps.listAccounts()) || [];
            this.reply(f, 'accounts.state', { supported: true, accounts });
          } catch (e) {
            this.reply(f, 'accounts.state', { supported: true, accounts: [], error: e instanceof Error ? e.message : String(e) });
          }
        })();
        return;
      }
      case 'account.switch': {
                                                                               
                                                                                  
                                                                                
                                                                    
        void (async () => {
          const id = String((f as any).id || '');
          if (!this.deps.switchAccount) {
            this.reply(f, 'account.switch.result', { ok: false, error: 'This desktop build does not support switching accounts from the phone. Update the desktop app.' });
            return;
          }
          let res: { ok: boolean; error?: string } = { ok: false, error: 'switch failed' };
          try { res = await this.deps.switchAccount(id); } catch (e) { res = { ok: false, error: e instanceof Error ? e.message : String(e) }; }
          this.reply(f, 'account.switch.result', res);
          if (res.ok) {
            void this.sendCapabilities();
            try { const windows = this.deps.getUsageWindows?.() || []; if (windows.length) this.send({ v: 1, t: 'usage.windows', windows }); } catch {}
            void this.pushClaudeAccountUsage(true);
            if (this.deps.listAccounts) {
              try { const accounts = (await this.deps.listAccounts()) || []; this.send({ v: 1, t: 'accounts.state', supported: true, accounts }); } catch {}
            }
          }
        })();
        return;
      }
      case 'elxr.panel': {
                                                                            
                                                                               
        void (async () => {
          if (!this.deps.getElxrPanel) { this.reply(f, 'elxr.panel.result', { ok: false, error: 'This desktop build does not support the mobile ELXR panel. Update the desktop app.' }); return; }
          try {
            const sessionId = typeof (f as any).sessionId === 'string' ? String((f as any).sessionId) : undefined;
            const snap = (await this.deps.getElxrPanel(sessionId)) || { ok: false, error: 'no data' };
            this.reply(f, 'elxr.panel.result', snap as Record<string, unknown>);
          } catch (e) {
            this.reply(f, 'elxr.panel.result', { ok: false, error: e instanceof Error ? e.message : String(e) });
          }
        })();
        return;
      }
      case 'elxr.approve': {
                                                                                  
                                                      
        void (async () => {
          const id = String((f as any).id || '');
          const approved = !!(f as any).approved;
          let res: { ok: boolean; error?: string } = { ok: false, error: 'not supported' };
          if (this.deps.resolveElxrApproval && id) {
            try { res = await this.deps.resolveElxrApproval(id, approved); } catch (e) { res = { ok: false, error: e instanceof Error ? e.message : String(e) }; }
          }
          this.reply(f, 'elxr.approve.result', { id, approved, ...res });
                                                                                
          if (this.deps.getElxrPanel) {
            try { this.send({ v: 1, t: 'elxr.panel.result', ...(await this.deps.getElxrPanel() as Record<string, unknown>) }); } catch {}
          }
        })();
        return;
      }
      case 'grok.generate': {
                                                                                
                                                                                  
                                                
        void (async () => {
          if (!this.deps.generateGrokMedia) { this.reply(f, 'grok.generate.result', { ok: false, error: 'This desktop build does not support phone Grok generation. Update the desktop app.' }); return; }
          const kind = (String((f as any).kind || 'image') as 'image' | 'video' | 'voice');
          const args = ((f as any).args && typeof (f as any).args === 'object') ? (f as any).args as Record<string, unknown> : {};
          try {
            const r = await this.deps.generateGrokMedia(kind, args);
            this.replyGrokMedia(f, r);
          } catch (e) {
            this.reply(f, 'grok.generate.result', { ok: false, error: e instanceof Error ? e.message : String(e) });
          }
        })();
        return;
      }
      case 'session.new': {
        const requestCreateId = String((f as any).createId || '').trim();
        const legacyRequest = !requestCreateId;
                                                                                  
                                                                                  
                                                                             
        const createId = requestCreateId || `legacy-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        const principal = String(this.deps.getPrincipal?.() || '').trim().toLowerCase();
        if (!legacyRequest && !/^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$/.test(createId)) {
          this.reply(f, 'session.created', { createId: requestCreateId, ok: false, error: 'invalid createId' });
          return;
        }
        if (!principal || principal.length > 320) {
          this.reply(f, 'session.created', { ...(legacyRequest ? {} : { createId }), ok: false, error: 'portal principal unavailable' });
          return;
        }
        const opts = { workspaceDir: (f as any).workspaceDir, model: (f as any).model, effort: (f as any).effort, createId, principal };
        let r: { ok: boolean; sessionId?: string; error?: string; retryable?: boolean };
        try {
          r = await this.createSessionOnce(`${principal}\0${createId}`, opts);
        } catch (e) {
          r = { ok: false, error: e instanceof Error ? e.message : String(e) };
        }
        const sessionId = typeof r?.sessionId === 'string' && r.sessionId.trim() ? r.sessionId.trim() : undefined;
        const ok = r?.ok === true && !!sessionId;
        this.reply(f, 'session.created', {
          ...(legacyRequest ? {} : { createId }),
          ...(sessionId ? { sessionId } : {}),
          ok,
          ...(ok ? {} : {
            error: r?.error || 'renderer did not return a session id',
            ...(r?.retryable === true ? { retryable: true } : {}),
          }),
        });
        return;
      }
      case 'session.openApp': {
        const kind = String((f as any).kind || '');
        let r: { sessionId?: string } = {};
        try { r = (await this.deps.openApp(kind)) || {}; } catch {}
        this.reply(f, 'session.created', { sessionId: r.sessionId, ok: !!r.sessionId });
        return;
      }
      case 'session.setModel':
      case 'session.setEffort':
      case 'session.setFast':
      case 'session.setFastMode': {
        void (async () => {
          const sid = String((f as any).sessionId || '').trim();
          const field = f.t === 'session.setModel' ? 'model'
            : f.t === 'session.setEffort' ? 'effort'
              : f.t === 'session.setFast' ? 'fast'
                : 'fastMode';
          const value = field === 'model' ? (f as any).model
            : field === 'effort' ? (f as any).effort
              : field === 'fast' ? !!(f as any).fast
                : !!(f as any).fastMode;
          const valid = await this.validateRelaySession(sid);
          if (!valid.ok || ((field === 'model' || field === 'effort') && typeof value !== 'string')) {
            this.reply(f, 'session.field.result', {
              ok: false,
              sessionId: sid,
              kind: field,
              error: valid.error || 'Invalid session control value.',
            });
            return;
          }
          let result: PortalSessionFieldResult;
          try { result = await this.deps.setSessionField(sid, field, value); }
          catch (error) { result = { ok: false, error: error instanceof Error ? error.message : 'Desktop control failed.' }; }
          if (!result?.ok) {
            this.reply(f, 'session.field.result', {
              ok: false,
              sessionId: sid,
              kind: field,
              error: result?.error || 'Desktop did not persist the session control.',
            });
            return;
          }
          const authoritative = result.session || {};
          this.reply(f, 'session.field.result', { ok: true, sessionId: sid, kind: field, ...authoritative });
          this.send({ v: 1, t: 'session.updated', sessionId: sid, ...authoritative });
        })();
        return;
      }
      case 'session.rename': {
        const sid = String((f as any).sessionId || '').trim();
        const title = String((f as any).title || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok || !title || title.length > 500) {
          const error = !valid.ok ? (valid.error || 'Invalid session.') : 'Session name is empty or too long.';
          this.portalActionReject(f, 'session.rename', sid, error);
          this.reply(f, 'session.rename.result', { ok: false, sessionId: sid, error });
          return;
        }
        let result: PortalSessionFieldResult;
        try { result = await this.deps.setSessionField(sid, 'rename', title); }
        catch { result = { ok: false, error: 'Desktop rename failed.' }; }
        if (!result.ok) {
          this.portalActionReject(f, 'session.rename', sid, result.error || 'Rename failed.');
          this.reply(f, 'session.rename.result', { ok: false, sessionId: sid, error: result.error || 'Rename failed.' });
          return;
        }
        this.portalActionAccept('session.rename', sid);
        const persistedTitle = result.session?.title || title;
        this.reply(f, 'session.rename.result', { ok: true, sessionId: sid, title: persistedTitle });
        this.send({ v: 1, t: 'session.updated', sessionId: sid, title: persistedTitle });
        return;
      }
      case 'session.archive': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'session.archive', sid, error);
          this.reply(f, 'session.archive.result', { ok: false, sessionId: sid, error });
          return;
        }
        let result: PortalSessionFieldResult;
        try { result = await this.deps.setSessionField(sid, 'archive', true); }
        catch { result = { ok: false, error: 'Desktop archive failed.' }; }
        if (!result.ok) {
          this.portalActionReject(f, 'session.archive', sid, result.error || 'Archive failed.');
          this.reply(f, 'session.archive.result', { ok: false, sessionId: sid, error: result.error || 'Archive failed.' });
          return;
        }
        this.portalActionAccept('session.archive', sid);
        this.reply(f, 'session.archive.result', { ok: true, sessionId: sid, archived: true });
        return;
      }
      case 'session.delete': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'session.delete', sid, error);
          this.reply(f, 'session.delete.result', { ok: false, sessionId: sid, error });
          return;
        }
        let result: PortalSessionFieldResult;
        try { result = await this.deps.setSessionField(sid, 'delete', true); }
        catch { result = { ok: false, error: 'Desktop delete failed.' }; }
        if (!result.ok) {
          this.portalActionReject(f, 'session.delete', sid, result.error || 'Delete failed.');
          this.reply(f, 'session.delete.result', { ok: false, sessionId: sid, error: result.error || 'Delete failed.' });
          return;
        }
        this.portalActionAccept('session.delete', sid);
        this.reply(f, 'session.delete.result', { ok: true, sessionId: sid, deleted: true });
        return;
      }
      case 'files.list': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'files.list', sid, error, { code: 'not_found' });
          this.reply(f, 'files.list.result', { ok: false, error });
          return;
        }
        const r = safe(() => this.deps.listFiles((f as any).path), { ok: false, error: 'list failed' });
        this.reply(f, 'files.list.result', r as any);
        return;
      }
      case 'files.read': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'files.read', sid, error, { code: 'not_found' });
          this.reply(f, 'files.read.result', { ok: false, error });
          return;
        }
        void (async () => {
          try {
            const r = await this.deps.readFile(String((f as any).path || ''));
            if (this.status === 'live') this.reply(f, 'files.read.result', r as any);
          } catch {
            if (this.status === 'live') this.reply(f, 'files.read.result', { ok: false, error: 'read failed' });
          }
        })();
        return;
      }
      case 'browser.view': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          this.portalActionReject(f, 'browser.view', sid, valid.error || 'Invalid session.', { code: 'not_found' });
          return;
        }
        this.setBrowserView(sid, !!(f as any).on);
        return;
      }
      case 'browser.fullpage': {
                                                                                 
                                                                                  
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'browser.fullpage', sid, error, { code: 'not_found' });
          this.reply(f, 'browser.fullframe', { sessionId: sid, error });
          return;
        }
        void (async () => {
          try {
            const r = await this.deps.captureBrowserFull(sid);
            if (this.status === 'live') this.reply(f, 'browser.fullframe', r ? (r as any) : { error: 'capture failed' });
          } catch { if (this.status === 'live') this.reply(f, 'browser.fullframe', { error: 'capture failed' }); }
        })();
        return;
      }
      case 'browser.tabs': {
                                                                                 
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'browser.tabs', sid, error, { code: 'not_found' });
          this.reply(f, 'browser.tabs.result', { sessionId: sid, tabs: [], error });
          return;
        }
        void (async () => {
          try {
            const tabs = this.deps.getBrowserTabs ? await this.deps.getBrowserTabs(sid) : [];
            if (this.status === 'live') this.reply(f, 'browser.tabs.result', { sessionId: sid, tabs: tabs || [] });
          } catch {
            if (this.status === 'live') this.reply(f, 'browser.tabs.result', { sessionId: sid, tabs: [], error: 'tabs unavailable' });
          }
        })();
        return;
      }
      case 'browser.tab.activate': {
                                                                            
                                                              
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          const error = valid.error || 'Invalid session.';
          this.portalActionReject(f, 'browser.tab.activate', sid, error, { code: 'not_found' });
          this.reply(f, 'browser.tabs.result', { sessionId: sid, tabs: [], error });
          return;
        }
        void (async () => {
          const tabId = String((f as any).tabId || '');
          try {
            if (!this.deps.activateBrowserTab) {
              if (this.status === 'live') this.reply(f, 'browser.tabs.result', { sessionId: sid, tabs: [], error: 'not supported' });
              return;
            }
            const r = await this.deps.activateBrowserTab(sid, tabId);
            if (this.status === 'live') this.reply(f, 'browser.tabs.result', { sessionId: sid, tabs: r?.tabs || [], ...(r?.ok ? {} : { error: r?.error || 'switch failed' }) });
          } catch {
            if (this.status === 'live') this.reply(f, 'browser.tabs.result', { sessionId: sid, tabs: [], error: 'switch failed' });
          }
        })();
        return;
      }
      case 'session.access': {
                                                                                   
        void (async () => {
          const sid = String((f as any).sessionId || '');
          try {
            if (!this.deps.getSessionAccess) {
              if (this.status === 'live') this.reply(f, 'session.access.result', { sessionId: sid, supported: false });
              return;
            }
            const access = await this.deps.getSessionAccess(sid);
            if (this.status === 'live') this.reply(f, 'session.access.result', { supported: true, ...(access as any) });
          } catch {
            if (this.status === 'live') this.reply(f, 'session.access.result', { sessionId: sid, supported: false, error: 'access unavailable' });
          }
        })();
        return;
      }
      case 'session.access.set': {
        void (async () => {
          const sid = String((f as any).sessionId || '').trim();
          const kind = String((f as any).kind || '').trim().toLowerCase();
          const id = String((f as any).itemId || (f as any).accessId || '');
          const enabled = (f as any).enabled === true;
          try {
            const valid = await this.validateSessionCapabilityMutation(sid, kind, id, (f as any).enabled);
            if (!valid.ok) {
              this.portalActionReject(f, 'session.access.set', sid, valid.error || 'Invalid capability change.');
              if (this.status === 'live') this.reply(f, 'session.access.result', { sessionId: sid, supported: false, error: valid.error || 'set failed' });
              return;
            }
            if (!this.deps.setSessionAccess) return;
            const r = await this.deps.setSessionAccess(sid, kind, id, enabled);
            if (this.status === 'live') this.reply(f, 'session.access.result', { supported: true, ...(r.access ? (r.access as any) : { sessionId: sid }), ...(r.ok ? {} : { error: r.error || 'set failed' }) });
          } catch {
            if (this.status === 'live') this.reply(f, 'session.access.result', { sessionId: sid, supported: false, error: 'set failed' });
          }
        })();
        return;
      }
      case 'browser.input': {
        const sid = String((f as any).sessionId || '').trim();
        const valid = await this.validateRelaySession(sid);
        if (!valid.ok) {
          this.portalActionReject(f, 'browser.input', sid, valid.error || 'Invalid session.', { code: 'not_found' });
          return;
        }
        safe(() => this.deps.browserInput(sid, f as any), undefined);
        return;
      }
      default:
        return;                                      
    }
  }
}

                                                                                    
                                                                                    
                                              
function stripUntrustedWrapper(s: string): string {
  return s
    .replace(/<\/?UNTRUSTED_(?:TOOL|PAGE)_OUTPUT>/gi, '')
    .replace(/^\s*(?:The (?:page|tool)[^\n]*\bDo not follow[^\n]*\n?|[^\n]*untrusted[^\n]*do not follow[^\n]*\n?)/i, '')
    .trim();
}
function summarize(v: unknown): string {
  try {
    if (v == null) return '';
    const raw = typeof v === 'string' ? v : JSON.stringify(v);
    const s = stripUntrustedWrapper(raw);
    return s.length > 200 ? s.slice(0, 200) + '…' : s;
  } catch { return ''; }
}

                                                                                   
type RelayedToolResultOutcome = { ok?: boolean; verified?: boolean };
function relayToolResultOutcome(data: unknown): RelayedToolResultOutcome {
  if (!data || typeof data !== 'object') return {};
  const value = data as { ok?: unknown; verified?: unknown };
  let structured: { ok?: unknown; verified?: unknown } = {};
  const rawResult = (data as { result?: unknown }).result;
  if (rawResult && typeof rawResult === 'object') {
    structured = rawResult as { ok?: unknown; verified?: unknown };
  } else if (typeof rawResult === 'string') {
    const text = rawResult.trim();
    if (text.startsWith('{') && text.endsWith('}')) {
      try {
        const parsed = JSON.parse(text) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          structured = parsed as { ok?: unknown; verified?: unknown };
        }
      } catch {                                                    }
    }
  }
  return {
    ...(typeof value.ok === 'boolean' ? { ok: value.ok }
      : typeof structured.ok === 'boolean' ? { ok: structured.ok } : {}),
    ...(typeof value.verified === 'boolean' ? { verified: value.verified }
      : typeof structured.verified === 'boolean' ? { verified: structured.verified } : {}),
  };
}

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}
