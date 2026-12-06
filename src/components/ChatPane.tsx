import { memo, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, Fragment, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  Send,
  Sparkles,
  Square,
  ChevronDown,
  ChevronUp,
  Bot,
  User as UserIcon,
  AlertCircle,

  Shield,
  ShieldOff,
  Brain,
  Wand2,
  Check,
  FilePen,
  Paperclip,
  X,
  Wrench,
  Search,
  Download,
  Copy,
  RefreshCw,
  Edit3,
  Eye,
  EyeOff,
  Lightbulb,
  Plus,
  Mic,
  Volume2,
  ChevronRight,
  Share2,
  Zap,
  ListPlus,
  StickyNote,
  CornerUpRight,
  Languages,
  Loader2,
  FolderOpen,
  MoreHorizontal,
  LayoutDashboard,
  BookOpen,
  Play,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { SafeMarkdownImage, safeMarkdownUrl } from './chat/SafeMarkdownImage';
import { CHAT_REMARK_PLUGINS, CHAT_REHYPE_PLUGINS } from '../lib/markdownPlugins';
import 'katex/dist/katex.min.css';
                                                                              
                                                                            
                                                                                 
                                                                               
                                                                            
                                                                  
import { nanoid } from 'nanoid';
import {
  buildLiveSharedSessionContext,
  getSessionQueueEntries,
  MESSAGE_QUEUE_RECEIPT_FIELD,
  normalizeSessionFastFlags,
  SESSION_QUEUE_ENTRIES_FIELD,
  forcePersistNow,
  sessionOneEqual,
  useSessions,
  type QueueDeliveryReceipt,
  type SessionQueueEntry,
} from '../stores/sessions';
import { usePrompt } from '../lib/useNativePrompt';
import { GitBranch, GitPullRequest, Reply, MessagesSquare, UserPlus, MoveRight } from 'lucide-react';
import type { Model, Message, ToolCall, Effort, PermissionMode, Attachment, ViewMode, AIProvider, Session, SessionProviderState, Routine, SkillLedgerEntry, SkillActivationMode, WorkspaceBootstrapScan, ConnectorRuntimeStatus } from '../types';
import { parseSlash, looksLikeSlashCommand, slashCommandName, DEVELOP_APEX_CWD, DEVELOP_APEX_CHARTER } from '../lib/slashCommands';
import { workspaceAuthoritySystemPrompt } from '../lib/apexWorkspaceAuthority';
import * as streamManager from '../lib/streamManager';
import { ContextMenu, type CtxItem } from './ContextMenu';
import * as queueDrain from '../lib/queueDrain';
import { VoiceCall, type VoiceCallState, speakForSession } from '../lib/voiceCall';
import { voicesForSession, resolveVoice } from '../lib/voiceCatalog';
import { AUDIO_INPUT_KEY, AUDIO_OUTPUT_KEY } from './AudioDevicePicker';
import { ANTHROPIC_WORKBENCH_URL, sessionToExportContent, safeFilename, type ExportFormat } from '../lib/export';
import { DEFAULT_TRANSLATION_SETTINGS, languageLabel, normalizeTranslationSettings, translationBadge, translationSystemPrompt, type TranslationSettings } from '../lib/translation';
import { useToast } from './ToastProvider';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { classifySession } from '../lib/classify';
import { MODEL_CATALOG, PROVIDER_ORDER, contextWindowFor, contextWindowLabel, defaultModelForProvider, formatContextWindow, isFrontierModel, migrateModelId, providerForModel, providerLabel } from '../lib/models';
import './SteerNoteDock.css';
import { providerMark } from './logos';
import { MessageTimeline } from './chat/MessageTimeline';
import { Composer, ComposerValue, createComposerController } from './chat/Composer';
import DayDivider from './chat/DayDivider';
import { formatMessageTime, isSameCalendarDay } from '../lib/messageTime';
import { buildOffsets, computeTranscriptWindow, MAX_MOUNTED_ROWS, WINDOW_THRESHOLD } from '../lib/transcriptWindow';
import { MessageInsight } from './chat/MessageInsight';
import { SideChat } from './chat/SideChat';
import { AttachmentThumb } from './chat/MediaPreview';
import { readAttachmentOutcome, type AttachmentOutcome } from './chat/attachmentResult';
import {
  addPendingGuidance,
  consumePendingGuidanceTone,
  handleSteerToneKeyDown,
  removePendingGuidance,
  shouldShowProvisionalReceipt,
  type GuidanceTone,
  type PendingGuidanceSubmission,
} from './chat/steerNoteBehavior';
import { linkifyChildren, linkifyFileRefs, isSingleFileRef, FileRef } from './chat/FileRef';
import { ToolCallBlock } from './chat/ToolCallBlock';
import { ThinkingRow } from './chat/ThinkingRow';
import { ThinkingSelector } from './chat/ThinkingSelector';
import { ContextMeter } from './chat/ContextMeter';
import { contextTokensFromUsage, entryContextFromUsage } from '../lib/cost';
import type { Participant } from '../types';
import {
  PRIMARY_ID,
  chatroomPreamble,
  generateAgentName,
  makeParticipant,
  messageTargets,
  parseMentions,
  participantHandle,
  projectHistoryFor,
  resolveTurnTargets,
} from '../lib/participants';
import { MAX_AGENT_HOPS, initialWakeState, planNextWake, wakeUserMarker, type WakeState } from '../lib/chatroomLoop';
import { ParticipantBar } from './ParticipantBar';
import { contentWithToolActivity, toolActivityRecord, stripEchoedToolActivity } from '../lib/toolTranscript';
import { LazyCodeBlock } from './LazyCodeBlock';
import { copyText } from '../lib/clipboard';
import { PERMISSION_MODES } from '../lib/permissionModes';
import { focusRing } from './ui/cn';
import { EmptyState, Button, Select } from './ui';
import {
  createEditorContextAttachment,
  frameEditorContextAttachment,
  isVisibleEditorContextEnabled,
  type EditorContextAttachmentV1,
  type EditorSelectionCandidateV1,
} from '../lib/editorContextAttachment';
import { isPointerHeadingToRect, type Point } from '../lib/useSafeHover';
import {
  LiquidGlassStatus,
  MotionPhaseLiveRegion,
  motionPhaseForMessage,
} from './motion';


function leanSecondBrainIndex(raw: string): string {
  const rows = String(raw || '').replace(/\r\n/g, '\n').split('\n');
  const entries = [];
  for (const line of rows) {
    if (!line.trim().startsWith('|')) continue;
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    const page = cells[0] || '';
    const type = cells[1] || '';
    const updated = cells[cells.length - 1] || '';
    if (!/^\[\[wiki\/[\w./-]+\.md\]\]$/.test(page) || !type || !/^\d{4}-\d{2}-\d{2}$/.test(updated)) continue;
    entries.push(`- ${page} | ${type} | ${updated}`);
  }
  return entries.join('\n').slice(0, 2000);
}

                                                                             
const MAX_ATTACHMENTS = 20;

                                                                                
                                                                                
                                                                                
                                                                              
                                                                               
                                                                              
                                                                                 
                                                                         
                                       
const attachmentKeys = new WeakMap<Attachment, string>();
let attachmentKeySeq = 0;
function attachmentKey(a: Attachment): string {
  let k = attachmentKeys.get(a);
  if (!k) {
    k = `att${++attachmentKeySeq}:${a?.name || 'file'}:${a?.size || 0}`;
    attachmentKeys.set(a, k);
  }
  return k;
}

                                                                              
                                                                             
                                                                            
                                                                           
                                                                          
                                                                             
                                                                         
                                      
const RECONNECT_NOTICE_RE = /\n{0,2}\*⟲ Reconnected — the stream dropped mid-turn \(.{0,160}?\); retrying \(attempt \d+\/3\)…\*\n{0,2}/g;
function stripReconnectNotices(text: string): string {
  if (!text || !text.includes('⟲ Reconnected')) return text;
  return text.replace(RECONNECT_NOTICE_RE, '\n\n').trim();
}

                                                                                  
                                                                                 
                                                                              
                                                                                  
                                                                                    
                                                                                    
                                                                                   
                                         
const pendingSteerSegmentIds = new Map<string, string>();
                                                                              
                                                                              
                                                         
const handledPortalChatControlReqs = new Set<string>();


                                                                             
                                                                    
                                                                              
                                                                               
                                                                          
                                                                                
                                                                                
                                                                               
const PERM_MODE_GLYPHS: Record<PermissionMode, { icon: typeof Shield; tone: string }> = {
  default: { icon: Shield, tone: 'text-text-secondary' },
  plan: { icon: Wand2, tone: 'text-accent' },
  acceptEdits: { icon: FilePen, tone: 'text-text-secondary' },
  auto: { icon: Wand2, tone: 'text-accent' },
  dontAsk: { icon: Shield, tone: 'text-warn' },
  delegate: { icon: Wand2, tone: 'text-accent' },
  bypassPermissions: { icon: ShieldOff, tone: 'text-danger' },
};
const PERM_MODES: Array<{ id: PermissionMode; name: string; desc: string; icon: typeof Shield; tone: string }> =
  PERMISSION_MODES.map((m) => ({
    id: m.id,
    name: m.label,
    desc: m.description,
    icon: PERM_MODE_GLYPHS[m.id].icon,
    tone: PERM_MODE_GLYPHS[m.id].tone,
  }));

                                                                            
                                                                               
                                                                            
                                                                              
const PROVIDER_DOT: Record<AIProvider, string> = {
  claude: 'rgb(var(--provider-claude-rgb))',
  openai: 'rgb(var(--provider-openai-rgb))',
  xai: 'rgb(var(--provider-xai-rgb))',
  moonshot: 'rgb(var(--provider-moonshot-rgb))',
                                                                              
                                           
  local: 'rgb(var(--t2-rgb))',
  bedrock: 'rgb(var(--provider-bedrock-rgb))',
  vertex: 'rgb(var(--provider-vertex-rgb))',
};

function routineTriggerTypeOf(r: Pick<Routine, 'triggerType'> | null | undefined) {
  return r?.triggerType || 'schedule';
}

function assistantSpeechText(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' code block omitted ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ' link ')
    .replace(/[>#*_~|-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function maybeSpeakAssistantMessage(sessionId: string, messageId: string) {
  try {
    const settings = await window.api.settings.get().catch(() => ({})) as {
      assistantVoiceOutput?: unknown;
      displayLanguage?: unknown;
    };
    if (!settings?.assistantVoiceOutput) return;
    const session = useSessions.getState().sessions.find((s) => s.id === sessionId);
    const message = session?.messages.find((m) => m.id === messageId);
    const text = assistantSpeechText(message?.content || '').slice(0, 12000);
    if (!text) return;
                                                                               
                                                                                    
                                                                                 
    await speakForSession({
      text,
      model: session?.model,
      voiceId: session?.voiceId,
      lang: typeof settings.displayLanguage === 'string' ? settings.displayLanguage : undefined,
    });
  } catch {
                                                                             
  }
}

function commandMatches(pattern: string, text: string) {
  const p = pattern.trim();
  if (!p) return false;
  return text === p || text.startsWith(`${p} `);
}

function promptMatches(pattern: string, text: string) {
  const p = pattern.trim();
  if (!p) return false;
  const slash = p.match(/^\/(.+)\/([a-z]*)$/i);
  if (slash) {
    try {
      return new RegExp(slash[1], slash[2]).test(text);
    } catch {
      return false;
    }
  }
  return text.toLowerCase().includes(p.toLowerCase());
}

async function loadTriggerRoutines() {
  const settings = await window.api.settings.get().catch(() => ({}));
  return Array.isArray((settings as any).routines) ? ((settings as any).routines as Routine[]) : [];
}

async function findRoutineCommandTrigger(text: string) {
  const routines = await loadTriggerRoutines();
  return routines.find((r) =>
    r.enabled &&
    !r.terminalAt &&
    routineTriggerTypeOf(r) === 'command' &&
    commandMatches(r.triggerPattern || '', text),
  ) || null;
}

async function findRoutinePromptTrigger(text: string) {
  const routines = await loadTriggerRoutines();
  return routines.find((r) =>
    r.enabled &&
    !r.terminalAt &&
    routineTriggerTypeOf(r) === 'prompt' &&
    promptMatches(r.triggerPattern || '', text),
  ) || null;
}

const VIEW_MODES: Array<{ id: ViewMode; name: string; icon: typeof Eye }> = [
  { id: 'verbose', name: 'Verbose', icon: Lightbulb },
  { id: 'normal', name: 'Normal', icon: Eye },
  { id: 'summary', name: 'Summary', icon: EyeOff },
];

interface Props {
  registerCommandFocus?: (fn: () => void) => void;
  sessionIdOverride?: string | null;
  splitLabel?: string;
  onCloseSplit?: () => void;
                                                                             
                                                                                 
                                                                                
  onOpenDashboard?: (id: string, name?: string) => void;
}

                                                                                
                                                                                
const EMPTY_QUEUE: string[] = [];
const EMPTY_QUEUE_ENTRIES: SessionQueueEntry[] = [];

// ---------------------------------------------------------------------------
                                                                             
                                                                            
                                                                       
                                                                          
                                                                            
                                    
                                                                               
                                                            
                                                                            
                                                                        
                                                                       
interface ChatroomChain {
                                                                          
  queue: Array<{ targetId: string; wake?: { fromId: string; toId: string; hop: number } }>;
  wake: WakeState;
                                                                          
                                     
  originText: string;
                                                                    
  liveTargetId?: string;
  stopped?: boolean;
}
const chatroomChains = new Map<string, ChatroomChain>();
const chatroomListeners = new Set<() => void>();
function notifyChatroomChains() { for (const l of chatroomListeners) { try { l(); } catch {                } } }
                                                                         
let chatroomChainVersion = 0;
function bumpChatroomChains() { chatroomChainVersion++; notifyChatroomChains(); }
function subscribeChatroomChains(l: () => void) { chatroomListeners.add(l); return () => { chatroomListeners.delete(l); }; }
function chatroomChainSnapshot() { return chatroomChainVersion; }
                                                                                
function stopChatroomChain(sid: string | null | undefined) {
  if (!sid) return;
  if (chatroomChains.delete(sid)) bumpChatroomChains();
}
                                                                             
                                                                           
                                                                         
                                                                        
                                                                               
                                                                                 
function syntheticPrimaryParticipant(model: string, provider?: AIProvider, effort?: Effort, name?: string): Participant {
  return {
    id: PRIMARY_ID,
    name: name || 'primary',
    handle: participantHandle(name || 'primary'),
    provider: provider || providerForModel(model),
    model,
    effort: effort || 'high',
    color: '#8b8b8b',
    active: true,
    isPrimary: true,
  };
}
                                                                               
                                                                             
                                                                           
                                                                           
                                                                               
                                                                                  
                                                                                  
                                                                          
                                                                                  
                                                                            
                                                                              
                                                                                
                                                            
function finishedTurnText(messages: Message[], finishedAssistantId: string, finishedAuthorId: string): string {
  const idx = messages.findIndex((m) => m.id === finishedAssistantId);
  if (idx < 0) return '';
                                                                             
                                                                           
  const byFinished = (m: Message) =>
    m.role === 'assistant' &&
    (finishedAuthorId === PRIMARY_ID
      ? (!m.authorId || m.authorId === PRIMARY_ID)
      : m.authorId === finishedAuthorId);
                                                                               
                                                                             
                                                                          
                                                                         
                                                                      
                                                                                  
                                                                           
                                                                         
                                                                                
                                                                           
                                                                            
                                                                      
                                                    
  const frameId = messages[idx].frameId;
  if (frameId) {
    return messages
      .filter((m) => m.frameId === frameId && byFinished(m))
      .map((m) => m.content || '')
      .join('\n');
  }
                                                                          
                                                                                
                                                                             
                                                                 
  let start = idx;
  for (let i = idx - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'user') {
      if (m.steered) continue;                                                  
      break;                                                                       
    }
    if (!byFinished(m)) break;                                                    
    start = i;
  }
  return messages
    .slice(start, idx + 1)
    .filter(byFinished)
    .map((m) => m.content || '')
    .join('\n');
}
const EMPTY_MESSAGES: Message[] = [];

                                                                                 
                                                                              
                                                                        
const draftAttachmentsBySession = new Map<string, Attachment[]>();

                                                                               
                                                                              
                                                                               
                                                                            
export function portalAttachmentsToAttachments(
  atts?: Array<{ name: string; mime: string; dataUrl: string }>,
): Attachment[] {
  if (!Array.isArray(atts) || !atts.length) return [];
  const out: Attachment[] = [];
  for (const a of atts) {
    const url = typeof a?.dataUrl === 'string' ? a.dataUrl : '';
    const m = /^data:([^;,]+)?(?:;base64)?,(.*)$/s.exec(url);
    if (!m) continue;
    const mediaType = (a.mime || m[1] || 'image/png').trim();
    const isImage = mediaType.startsWith('image/');
    const data = m[2] || '';
    if (!data) continue;
                                                          
    const size = Math.floor((data.length * 3) / 4);
    if (isImage) {
      out.push({ type: 'image', name: a.name || 'image', size, mediaType, data });
    } else if (mediaType === 'application/pdf') {
      out.push({ type: 'pdf', name: a.name || 'document.pdf', size, mediaType, data });
    } else if (mediaType.startsWith('video/')) {
                                                                                
                                                                           
      out.push({ type: 'video', name: a.name || 'video', size, mediaType, data });
    } else if (mediaType.startsWith('text/') || /^application\/(json|xml|x-yaml|javascript|.*\+xml)$/.test(mediaType)) {
                                                                  
      let text = '';
      try { const bin = atob(data); try { text = decodeURIComponent(escape(bin)); } catch { text = bin; } } catch {}
      out.push({ type: 'text', name: a.name || 'file', size, mediaType, text });
    } else {
                                                                               
      out.push({ type: 'note', name: a.name || 'file', size, mediaType });
    }
  }
  return out;
}

export function streamResetStillOwned(input: {
  resetGeneration: number;
  currentGeneration: number;
  requestId: string;
  activeRequestId?: string;
  cleanedUp: boolean;
  messageExists: boolean;
}): boolean {
  return !input.cleanedUp
    && input.resetGeneration === input.currentGeneration
    && input.activeRequestId === input.requestId
    && input.messageExists;
}

                                                                                
                                                                                
                                                                               
                                                                                 
                                                                      
                                                                                
                                                                            
                                                                                
                                                                                  
function isSessionTurnLive(sid: string | null | undefined): boolean {
  if (!sid) return false;
  if (streamManager.activeReqId(sid)) return true;
  try { return !!useSessions.getState().streamingSessions[sid]; } catch { return false; }
}

                                                                                 
                                                                              
                                                                              
                                                                            
                                                                             
                                                                     
const compactionInFlight = new Set<string>();
                                                                                  
                                                                                
                                                                              
                                                                                
const mountedCompactionSessions = new Map<string, Map<symbol, boolean>>();
function registerMountedCompactionSession(sid: string, paneToken: symbol, primary: boolean) {
  const panes = mountedCompactionSessions.get(sid) || new Map<symbol, boolean>();
  panes.set(paneToken, primary);
  mountedCompactionSessions.set(sid, panes);
}
function unregisterMountedCompactionSession(sid: string, paneToken: symbol) {
  const panes = mountedCompactionSessions.get(sid);
  if (!panes) return;
  panes.delete(paneToken);
  if (panes.size === 0) mountedCompactionSessions.delete(sid);
}
function mountedCompactionOwner(sid: string): symbol | undefined {
  const panes = mountedCompactionSessions.get(sid);
  if (!panes) return undefined;
  for (const [token, primary] of panes) {
    if (primary) return token;
  }
  return panes.keys().next().value;
}

                                                                             
                                                                             
                                                                           
function contextUsageForSession(session: Session | undefined) {
  const sessionMessages = session?.messages || [];
  const boundary = session?.contextCompactionBoundary;
  let contextMessages = sessionMessages;
  if (boundary) {
    const boundaryIndex = boundary.messageId
      ? sessionMessages.findIndex((message) => message.id === boundary.messageId)
      : -1;
    contextMessages = boundaryIndex >= 0
      ? sessionMessages.slice(boundaryIndex + 1)
      : sessionMessages.filter((message) => Number(message.ts || 0) > boundary.at);
  }
  const contextRecalculating = !!boundary && !contextMessages.some((message) => (
    message.role === 'assistant'
    && !!message.usage
    && entryContextFromUsage(message.usage, session?.model) > 0
  ));
  let totalTokens = 0;
  for (let i = contextMessages.length - 1; i >= 0; i--) {
    const message = contextMessages[i];
    if (message.role !== 'assistant' || !message.usage) continue;
    totalTokens = entryContextFromUsage(message.usage, session?.model);
    if (totalTokens) break;
  }
  if (!totalTokens && !boundary) {
    totalTokens = Math.round(contextMessages.reduce(
      (sum, message) => sum + (message.content?.length || 0) / 4,
      0,
    ));
  }
  let peakTokens = 0;
  let reportedContextWindow: number | undefined;
  for (let i = contextMessages.length - 1; i >= 0; i--) {
    const message = contextMessages[i];
    if (message.role !== 'assistant' || !message.usage) continue;
    if (!peakTokens) peakTokens = contextTokensFromUsage(message.usage, session?.model);
    if (!reportedContextWindow && message.usage.context_window) {
      reportedContextWindow = message.usage.context_window;
    }
    if (peakTokens && reportedContextWindow) break;
  }
  return { contextMessages, contextRecalculating, totalTokens, peakTokens, reportedContextWindow };
}

   
                                                                                
                                                                             
                                                                           
   
export function projectMessagesForContextBoundary(session: Session): Message[] {
  const boundary = session.contextCompactionBoundary;
  const messages = session.messages || [];
  if (!boundary?.summary) return messages;
  const boundaryIndex = boundary.messageId
    ? messages.findIndex((message) => message.id === boundary.messageId)
    : -1;
                                                                            
                                                                             
                                                                              
                                                                             
                                                                       
  if (boundaryIndex < 0 && !Number(session.msgWindowStart || 0)) return messages;
  const tail = boundaryIndex >= 0 ? messages.slice(boundaryIndex + 1) : messages;
  return [
    {
      id: `context-projection:${boundary.at}`,
      role: 'assistant',
      content: `[APEX CONTEXT PROJECTION — derived from ${boundary.sourceMessageCount ?? 'earlier'} recoverable local messages; not a new assistant turn]\n\n${boundary.summary}`,
      ts: boundary.at,
    },
    ...tail,
  ];
}
// A clear receipt may need one bounded persistence retry.                     
                                                                         
const compactionQueueDrainInFlight = new Set<string>();

                                                                                 
                                                                             
                                                                                  
function waitForCompactionRetry(ms: number): Promise<void> {
  return new Promise((resolve) => { globalThis.setTimeout(resolve, ms); });
}

                                                                                  
                                                                                
                                                                                    
                                                                                    
                                                                                   
type ChatPanePerfProbe = {
  enabled: boolean;
  commits: number;
  bySession: Record<string, number>;
  forceWholeSession: boolean;
  comparatorCalls: number;
  comparatorMisses: number;
};

function installChatPanePerfProbe() {
  if (typeof window === 'undefined') return;
  let optedIn = false;
  try { optedIn = localStorage.getItem('apex.debug.chatPanePerf') === '1'; } catch {}
  if (!optedIn) return;
  const w = window as any;
  if (!w.__apexChatPanePerf) {
    w.__apexChatPanePerf = {
      enabled: false, commits: 0, bySession: {}, forceWholeSession: false,
      comparatorCalls: 0, comparatorMisses: 0,
    } satisfies ChatPanePerfProbe;
  }
  if (w.__apexRunChatPanePerf) return;
  w.__apexRunChatPanePerf = async ({
    sessionIds,
    durationMs = 1200,
    mode = 'optimized',
  }: {
    sessionIds: string[];
    durationMs?: number;
    mode?: 'baseline' | 'optimized';
  }) => {
    const ids = Array.isArray(sessionIds) ? sessionIds.slice(0, 3) : [];
    if (ids.length !== 3) throw new Error('chat perf probe requires exactly 3 session ids');
    const messageIds = ids.map((id) => `__apex_perf_${id}`);
    const store = useSessions.getState();
    for (let i = 0; i < ids.length; i++) {
      const accepted = store.addMessageIdempotent(ids[i], {
        id: messageIds[i],
        role: 'assistant',
        content: '',
        streaming: true,
        ts: Date.now(),
      });
      if (!accepted) throw new Error(`missing benchmark session: ${ids[i]}`);
    }
    await new Promise<void>((resolve) => setTimeout(resolve, 50));
    const probe = w.__apexChatPanePerf as ChatPanePerfProbe;
    probe.forceWholeSession = mode === 'baseline';
    probe.commits = 0;
    probe.bySession = {};
    probe.comparatorCalls = 0;
    probe.comparatorMisses = 0;
    probe.enabled = true;
    const startedAt = performance.now();
    let frames = 0;
    while (performance.now() - startedAt < durationMs) {
                                                                                 
                                                                                  
                                                                             
      await new Promise<void>((resolve) => setTimeout(resolve, 16));
      const live = useSessions.getState();
      for (let i = 0; i < ids.length; i++) live.appendToMessage(ids[i], messageIds[i], '.');
      frames++;
    }
    probe.enabled = false;
    probe.forceWholeSession = false;
    const elapsedMs = performance.now() - startedAt;
                                                                               
                                                                           
                                                                               
                                                                             
                                                               
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    const settleDeadline = performance.now() + 2000;
    while (performance.now() < settleDeadline) {
      const st = useSessions.getState();
      const caughtUp = ids.every((id, index) => {
        const stored = st.sessions.find((s) => s.id === id)?.messages.find((m) => m.id === messageIds[index])?.content.length ?? 0;
        const rendered = document.querySelector(`[data-mid="${messageIds[index]}"]`)?.textContent?.length ?? -1;
        return rendered >= stored;
      });
      if (caughtUp) break;
      await new Promise<void>((resolve) => setTimeout(resolve, 30));
    }
    const finalState = useSessions.getState();
    return {
      commits: probe.commits,
      commitsPerSecond: Number((probe.commits / (elapsedMs / 1000)).toFixed(2)),
      bySession: { ...probe.bySession },
      comparatorCalls: probe.comparatorCalls,
      comparatorMisses: probe.comparatorMisses,
      elapsedMs: Number(elapsedMs.toFixed(2)),
      frames,
      mode,
      storedContentLengths: ids.map((id, index) =>
        finalState.sessions.find((s) => s.id === id)?.messages.find((m) => m.id === messageIds[index])?.content.length ?? -1,
      ),
      renderedContentLengths: messageIds.map((id) =>
        document.querySelector(`[data-mid="${id}"]`)?.textContent?.length ?? -1,
      ),
    };
  };
}

installChatPanePerfProbe();

                                                                          
                                                                                 
                                                                                   
                                                                           
function chatPaneSessionEqual(a: Parameters<typeof sessionOneEqual>[0], b: Parameters<typeof sessionOneEqual>[1]) {
  const probe = (window as any).__apexChatPanePerf as ChatPanePerfProbe | undefined;
  const equal = probe?.forceWholeSession ? Object.is(a, b) : sessionOneEqual(a, b);
  if (probe?.enabled) {
    probe.comparatorCalls++;
    if (!equal) probe.comparatorMisses++;
  }
  return equal;
}

function ChatPaneShell({ registerCommandFocus, sessionIdOverride, splitLabel, onCloseSplit, onOpenDashboard }: Props) {
                                                                               
                                                                             
                                                                            
  const activeId = useSessions((s) => s.activeId);
  const targetId = sessionIdOverride ?? activeId;
                                                                          
                                                                              
                                                                                 
                                                                            
                                                                                
                                                                              
                                                             
  const isPrimaryCommandPane = !!registerCommandFocus;
  const isPrimaryCommandPaneRef = useRef(isPrimaryCommandPane);
  isPrimaryCommandPaneRef.current = isPrimaryCommandPane;
                                                                               
                                                                              
                                                                               
  const isDetachedSessionWindow = typeof window !== 'undefined'
    && window.location.hash.startsWith('#/session');
                                                                                
                                                                                 
                                                                                
                                    
  const session = useSessions((s) => s.sessions.find((x) => x.id === targetId), chatPaneSessionEqual);
  const perfRenderEpochRef = useRef(0);
  const perfCommittedEpochRef = useRef(0);
  perfRenderEpochRef.current++;
  useEffect(() => {
                                                                               
                                                                                    
    if (perfCommittedEpochRef.current === perfRenderEpochRef.current) return;
    perfCommittedEpochRef.current = perfRenderEpochRef.current;
    const probe = (window as any).__apexChatPanePerf as ChatPanePerfProbe | undefined;
    if (!probe?.enabled) return;
    const key = targetId || '__none__';
    probe.commits++;
    probe.bySession[key] = (probe.bySession[key] || 0) + 1;
  });
  const apiKey = useSessions((s) => s.apiKey);
  const auth = useSessions((s) => s.auth);
  const {
    addMessage,
    forkSessionFromMessage,
    appendToMessage,
    appendThinking,
    finalizeMessage,
    setMessageUsage,
    upsertToolCall,
    checkpointToolResult,
    updateSession,
    recordCompaction,
    queueCompaction,
    consumeQueuedCompaction,
    recordContextCompactionBoundary,
    setEffort,
    setUltraEffort,
    setFast,
    setFastMode,
    setPermissionMode,
    setModel,
    setToolsEnabled,
    setViewMode,
    setStreaming: setSessionStreaming,
    editMessage,
    removeMessagesAfter,
    renameSession,
    newSession,
    forkSession,
  } = useSessions.getState();
  const { toast } = useToast();
  const [startingSession, setStartingSession] = useState(false);
  const startingSessionRef = useRef(false);
  const startNewSession = useCallback(async () => {
    if (startingSessionRef.current) return;
    startingSessionRef.current = true;
    setStartingSession(true);
    try {
      const created = newSession();
      if (!await forcePersistNow(created.id)) {
        toast({ body: 'The session opened but could not be saved to disk. Keep this window open and retry.', tone: 'error' });
      }
    } catch (cause) {
      toast({ body: `Could not start a session: ${cause instanceof Error ? cause.message : String(cause)}`, tone: 'error' });
    } finally {
      startingSessionRef.current = false;
      setStartingSession(false);
    }
  }, [newSession, toast]);
  const composerControllerRef = useRef<ReturnType<typeof createComposerController> | null>(null);
  if (!composerControllerRef.current) composerControllerRef.current = createComposerController();
  const composerController = composerControllerRef.current;
  const composerTextRef = useRef('');
  const hydratingAttachmentsRef = useRef(false);
                                                                            
                                                                              
                                                                                
                                                                                   
  const streaming = useSessions((s) => !!s.streamingSessions[targetId || '__none__']);
  const [stopAfterToolPendingFor, setStopAfterToolPendingFor] = useState<string | null>(null);
  const stopAfterToolPending = streaming && stopAfterToolPendingFor === targetId;
                                                                                   
                                                                                  
                                                                                   
  const [streamSendMode, setStreamSendModeRaw] = useState<'steer' | 'queue'>(() => {
    try { return localStorage.getItem('apex.streamSendMode') === 'steer' ? 'steer' : 'queue'; } catch { return 'queue'; }
  });
  const setStreamSendMode = useCallback((m: 'steer' | 'queue') => {
    setStreamSendModeRaw(m);
    try { localStorage.setItem('apex.streamSendMode', m); } catch {}
  }, []);
                                                                                 
                                                                                
                                                                        
                                                                         
                                                          
  const [steerTone, setSteerToneRaw] = useState<'note' | 'redirect'>(() => {
    try { return localStorage.getItem('apex.steerTone') === 'redirect' ? 'redirect' : 'note'; } catch { return 'note'; }
  });
  const setSteerTone = useCallback((t: 'note' | 'redirect') => {
    setSteerToneRaw(t);
    try { localStorage.setItem('apex.steerTone', t); } catch {}
  }, []);
                                                                                 
                                                                                
                                                                        
  const [steerNoteReceipt, setSteerNoteReceipt] = useState<null | {
    id: string;
    kind: 'steer' | 'note' | 'queue';
    state: 'sending' | 'queued' | 'landed';
    message: string;
  }>(null);
  const [steerDockDismissed, setSteerDockDismissed] = useState(false);
                                                                              
                                                                                
                                 
  const [steerDockExpanded, setSteerDockExpanded] = useState(false);
  const pendingGuidanceToneRef = useRef(new Map<string, PendingGuidanceSubmission[]>());
                                                                               
                                                                               
                                                                             
                                                                                 
                                                                          
  const queued = useSessions((s) => s.sessions.find((x) => x.id === targetId)?.queued) ?? EMPTY_QUEUE;
  const persistedQueuedEntries = useSessions((s) => (
    (s.sessions.find((x) => x.id === targetId) as any)?.[SESSION_QUEUE_ENTRIES_FIELD]
  )) as SessionQueueEntry[] | undefined;
  const queuedEntries = useMemo(
    () => targetId
      ? getSessionQueueEntries(targetId, queued, persistedQueuedEntries || EMPTY_QUEUE_ENTRIES)
      : [],
    [persistedQueuedEntries, targetId, queued],
  );
  const setQueued = useCallback(
    (next: string[] | ((cur: string[]) => string[])) => {
      if (!targetId) return;
      useSessions.getState().setSessionQueue(targetId, next);
    },
    [targetId],
  );
                                                                      
  const [expandedQueueIdx, setExpandedQueueIdx] = useState<number | null>(null);
  const [editingQueueEntryId, setEditingQueueEntryId] = useState<string | null>(null);
  const [queueEditDraft, setQueueEditDraft] = useState('');
                                                                                
                                          
  const [todosBySession, setTodosBySession] = useState<Record<string, Array<{ content: string; status: string }>>>({});
                                                                              
  const [gitSummary, setGitSummary] = useState<{ branch: string | null; ahead: number; behind: number; dirty: number; added: number; removed: number } | null>(null);
  const [prBusy, setPrBusy] = useState(false);
  const ask = usePrompt();
  const [models, setModels] = useState<Model[]>([]);
  const [showModelPicker, setShowModelPicker] = useState(false);
                                                                             
                                                                               
  const [agentNameEdit, setAgentNameEdit] = useState<string | null>(null);
                                                                          
                                                                             
                                                                              
                                                       
  useEffect(() => {
    setAgentNameEdit(null);                                                   
    if (!targetId) return;
    const st = useSessions.getState();
    const sess = st.sessions.find((x) => x.id === targetId);
    if (!sess || sess.primaryName) return;
    if ((sess.messages?.length ?? 0) < 1 && (sess.msgTotal ?? 0) < 1) return;
    const nm = generateAgentName([], sess.id);
    st.updateSession(sess.id, { primaryName: nm, primaryHandle: participantHandle(nm) });
  }, [targetId, session?.workspaceDir]);
                                                                            
                                                                                   
  const [showAllModels, setShowAllModels] = useState(false);
                                                                            
                                                                              
                                                      
  const [modelHighlight, setModelHighlight] = useState(-1);
  const modelHighlightRef = useRef(-1);
  modelHighlightRef.current = modelHighlight;
  const [showEffortPicker, setShowEffortPicker] = useState(false);
  const [showPermPicker, setShowPermPicker] = useState(false);
  const [showMicPicker, setShowMicPicker] = useState(false);
  const [micDevices, setMicDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState<string>('default');
  const [showAllVoices, setShowAllVoices] = useState(false);
                                                                             
                                                                                 
                                                                      
  const [grokReady, setGrokReady] = useState(false);
                                                                                    
                                                                  
  const [, setVoicesTick] = useState(0);
  useEffect(() => {
    const sync = () => {
      window.api.mcp.status()
        .then((s) => setGrokReady(!!(s || []).some((x) => x.name === 'grok-mcp' && x.ready)))
        .catch(() => {});
    };
    sync();
    const off = window.api.mcp.onStatusChanged(sync);
    const bump = () => setVoicesTick((n) => n + 1);
    try { window.speechSynthesis?.addEventListener?.('voiceschanged', bump); } catch {              }
    return () => {
      try { off?.(); } catch {              }
      try { window.speechSynthesis?.removeEventListener?.('voiceschanged', bump); } catch {              }
    };
  }, []);
  const [pendingAttachments, setPendingAttachments] = useState<Attachment[]>([]);
  const [editorSelectionCandidate, setEditorSelectionCandidate] = useState<EditorSelectionCandidateV1 | null>(null);
  const [editorContextAttachment, setEditorContextAttachment] = useState<EditorContextAttachmentV1 | null>(null);
  useEffect(() => {
    setEditorSelectionCandidate(null);
    setEditorContextAttachment(null);
    if (!targetId || !isVisibleEditorContextEnabled()) return;
    const onSelection = (event: Event) => {
      const candidate = (event as CustomEvent<EditorSelectionCandidateV1 | null>).detail;
      if (!candidate) {
        setEditorSelectionCandidate(null);
        return;
      }
      const current = sessionRef.current;
      const expectedScope = `${targetId}\u0000${current?.workspaceDir || ''}`;
      if (candidate.sessionId !== targetId || candidate.scope !== expectedScope) return;
      setEditorSelectionCandidate(candidate);
    };
    window.addEventListener('cab:editor-context-selection', onSelection);
    return () => window.removeEventListener('cab:editor-context-selection', onSelection);
  }, [targetId]);
                                                                              
                                                                               
                                                                     
  const appendAttachments = useCallback((incoming: Attachment[]) => {
    if (!incoming || !incoming.length) return;
    setPendingAttachments((cur) => {
      const room = MAX_ATTACHMENTS - cur.length;
      if (room <= 0) return cur;
      return [...cur, ...incoming.slice(0, room)];
    });
  }, []);
  const attachEditorSelection = useCallback(async () => {
    const candidate = editorSelectionCandidate;
    if (!candidate || streaming || !isVisibleEditorContextEnabled()) return;
    const current = sessionRef.current;
    if (!current || candidate.sessionId !== current.id || candidate.scope !== `${current.id}\u0000${current.workspaceDir || ''}`) {
      setEditorSelectionCandidate(null);
      return;
    }
    try {
      const attachment = await createEditorContextAttachment(candidate, {
        attachmentId: `editor-context-${nanoid()}`,
        nowMs: Date.now(),
      });
      const live = sessionRef.current;
      if (!live || live.id !== candidate.sessionId || candidate.scope !== `${live.id}\u0000${live.workspaceDir || ''}`) return;
      setEditorContextAttachment(attachment);
      setEditorSelectionCandidate(null);
    } catch {
      setEditorSelectionCandidate(null);
    }
  }, [editorSelectionCandidate, streaming]);
  const [findOpen, setFindOpen] = useState(false);
                                              
  const [agentPickerOpen, setAgentPickerOpen] = useState(false);
  const agentPickerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!agentPickerOpen) return;
    const onDown = (e: MouseEvent) => {
      if (agentPickerRef.current && e.target instanceof Node && !agentPickerRef.current.contains(e.target)) setAgentPickerOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setAgentPickerOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [agentPickerOpen]);
                                                                            
                                                             
  useSyncExternalStore(subscribeChatroomChains, chatroomChainSnapshot);
  const liveChatroomChain = targetId ? chatroomChains.get(targetId) : undefined;
  const [findQuery, setFindQuery] = useState('');
                                                                                 
                                                                             
                                                                 
  const [findCase, setFindCase] = useState(false);
  const [findRegex, setFindRegex] = useState(false);
  const [findWhole, setFindWhole] = useState(false);
                                                                                
                                                                                   
                                                                          
  const [btwSideChat, setBtwSideChat] = useState<null | { reference: string; userText: string }>(null);
  const [dragOver, setDragOver] = useState(false);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [voiceListening, setVoiceListening] = useState(false);
                                                                                    
                                                                                  
  const voiceCallRef = useRef<VoiceCall | null>(null);
  const [voiceCallState, setVoiceCallState] = useState<VoiceCallState>('idle');
  const [translationPrefs, setTranslationPrefs] = useState<TranslationSettings>(DEFAULT_TRANSLATION_SETTINGS);
  const voiceRecRef = useRef<any>(null);
  const voiceBaseRef = useRef<string>('');
                                                                     
                                                                          
                                                                           
                                                                     
  const dictationLangRef = useRef<string>('en-US');
  useEffect(() => {
    let cancelled = false;
    window.api.settings
      .get()
      .then((s: any) => {
        if (cancelled) return;
        if (typeof s?.displayLanguage === 'string' && s.displayLanguage.trim()) {
          dictationLangRef.current = s.displayLanguage.trim();
        }
      })
      .catch(() => {                           });
    return () => {
      cancelled = true;
    };
  }, []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const sessionRef = useRef(session);
                                                                                
  const hydratingOlderRef = useRef(false);
                                                                      
  const dragAttIdxRef = useRef<number | null>(null);
                                                                               
                                                                               
  const compactingRef = useRef(false);
  const compactionPaneTokenRef = useRef(Symbol('ChatPaneCompactionOwner'));
                                                                               
                                                                           
                                                                              
  const compactionOwnedSessionRef = useRef<string | null>(null);
  function ownCompactionLock(sid: string) {
    compactionOwnedSessionRef.current = sid;
  }
  function disownCompactionLock(sid: string) {
    if (compactionOwnedSessionRef.current === sid) compactionOwnedSessionRef.current = null;
  }
  const lastAutoCompactCountRef = useRef(new Map<string, number>());
  const [compactionDrainEpoch, setCompactionDrainEpoch] = useState(0);
                                                                             
                                                                                 
  const compactionDrainRearmedRef = useRef(new Set<string>());
  sessionRef.current = session;
                                                                                  
                                                                                 
                                                                             
  useEffect(() => {
    const sync = (state: ReturnType<typeof useSessions.getState>) => {
      sessionRef.current = state.sessions.find((x) => x.id === targetId);
    };
    sync(useSessions.getState());
    return useSessions.subscribe(sync);
  }, [targetId]);
  useEffect(() => {
    if (!targetId) return;
    registerMountedCompactionSession(targetId, compactionPaneTokenRef.current, isPrimaryCommandPane);
    return () => {
      unregisterMountedCompactionSession(targetId, compactionPaneTokenRef.current);
    };
  }, [targetId, isPrimaryCommandPane]);
                                                                                
                                                                        
                                                         
                                                                            
  useEffect(() => {
    return () => {
      const owned = compactionOwnedSessionRef.current;
      if (owned) {
        compactionInFlight.delete(owned);
        compactionOwnedSessionRef.current = null;
      }
      compactingRef.current = false;
    };
  }, [targetId]);
                                                                              
                                                                                  
                                                                              
                                                                                 
                                                                                  
                                                                                
                                                                                
  const liveCharsRef = useRef(0);
  const liveFlushRef = useRef<number | null>(null);
  const [liveStreamTokens, setLiveStreamTokens] = useState(0);
  const bumpLiveTokens = useCallback((chars: number) => {
    if (chars <= 0) return;
    liveCharsRef.current += chars;
    if (liveFlushRef.current == null) {
      liveFlushRef.current = window.setTimeout(() => {
        liveFlushRef.current = null;
        setLiveStreamTokens(Math.round(liveCharsRef.current / 4));
      }, 150);
    }
  }, []);
  const resetLiveTokens = useCallback(() => {
    liveCharsRef.current = 0;
    if (liveFlushRef.current != null) {
      clearTimeout(liveFlushRef.current);
      liveFlushRef.current = null;
    }
    setLiveStreamTokens(0);
  }, []);
                                                                                  
                                                                                 
  useEffect(() => {
    resetLiveTokens();
  }, [streaming, targetId, resetLiveTokens]);
                                                                            
                                                                            
                                                                                    
                                                                           
                                                                                
                                                                              
                                                
  const sendCoreRef = useRef<(t: string, opts?: { fromQueue?: boolean; bgSessionId?: string; queueAttachments?: Attachment[]; queueReceipt?: QueueDeliveryReceipt; onQueueAccepted?: () => void; noComposerAttachments?: boolean; rewindTurns?: number; rewindHadReply?: boolean; rewindHadToolActions?: boolean; rewindProviderState?: SessionProviderState; replayUserText?: string; replayAttachments?: Attachment[]; resumeMarker?: boolean; asParticipant?: string; wakeTurn?: boolean }) => Promise<boolean>>(async () => false);
  sendCoreRef.current = sendCore;
                                                                         
                                                                             
                                                            
  const steerTextRef = useRef<(raw: string, reqIdOverride?: string) => void | Promise<void>>(() => {});
  steerTextRef.current = steerText;
  const safeTimeout = useSafeTimeout();
  const showSteerNoteReceipt = useCallback((
    kind: 'steer' | 'note' | 'queue',
    state: 'sending' | 'queued' | 'landed',
    message: string,
  ) => {
    const id = nanoid();
    setSteerDockDismissed(false);
    setSteerNoteReceipt({ id, kind, state, message });
    safeTimeout(() => {
      setSteerNoteReceipt((current) => current?.id === id ? null : current);
    }, state === 'landed' ? 2600 : 2200);
  }, [safeTimeout]);

  const handleSteerDockKeyDown = useCallback((e: ReactKeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    const radio = target?.closest?.('[role="radio"][data-mode]') as HTMLButtonElement | null;
    const focusedTone: GuidanceTone = radio?.dataset.mode === 'note'
      ? 'note'
      : radio?.dataset.mode === 'steer'
        ? 'redirect'
        : steerTone;
    const root = e.currentTarget;
    handleSteerToneKeyDown(
      {
        key: e.key,
        targetRole: radio ? 'radio' : target?.getAttribute?.('role') ?? null,
        preventDefault: () => e.preventDefault(),
      },
      focusedTone,
      {
        selectTone: (tone) => {
          setStreamSendMode('steer');
          setSteerTone(tone);
          setSteerNoteReceipt(null);
        },
        focusTone: (tone) => {
          window.requestAnimationFrame(() => {
            const mode = tone === 'redirect' ? 'steer' : 'note';
            root.querySelector<HTMLButtonElement>(`[role="radio"][data-mode="${mode}"]`)?.focus();
          });
        },
        dismissDock: () => {
          setSteerDockDismissed(true);
          setSteerNoteReceipt(null);
        },
      },
    );
  }, [setSteerTone, setStreamSendMode, steerTone]);

                                                                             
                                                                                 
                                                                                 
                                                                             
                                                                              
                                                                               
                                                                             
                                                               
  useEffect(() => {
    if (streaming) return;
    setSteerNoteReceipt(null);
    setSteerDockDismissed(false);
    setSteerDockExpanded(false);
  }, [streaming, targetId]);

  useEffect(() => {
    let disposed = false;
    async function refreshTranslationPrefs() {
      const settings = await window.api.settings.get().catch(() => ({}));
      if (!disposed) setTranslationPrefs(normalizeTranslationSettings(settings));
    }
    refreshTranslationPrefs();
    window.addEventListener('cab:translation-settings-changed', refreshTranslationPrefs);
    return () => {
      disposed = true;
      window.removeEventListener('cab:translation-settings-changed', refreshTranslationPrefs);
    };
  }, []);

  useEffect(() => {
    window.api.claude.listModels().then(setModels);
  }, []);

                                                                               
                                                                           
                                                                                
                                      
                                                                                
                                                                                
                                                                                
                                                                              
                                                                              
                                                                                
                                                                                
                                                              
  const effectiveSessionModelId = useMemo(() => {
    const raw = migrateModelId(session?.model) || session?.model || '';
    if (
      /^claude-fable-5/.test(raw) &&
      models.length > 0 &&
      !models.some((m) => m.id === 'claude-fable-5')
    ) {
      return 'claude-opus-5';
    }
    return raw;
  }, [session?.model, models]);
                                                                               
                                                                                 
  const visibleModels = useMemo(() => {
    if (showAllModels) return models;
    return models.filter((m) => isFrontierModel(m.id) || m.id === effectiveSessionModelId);
  }, [models, showAllModels, effectiveSessionModelId]);
  const hiddenModelCount = models.length - visibleModels.length;
  const orderedModels = useMemo(() => {
    const byProvider: Record<AIProvider, Model[]> = { claude: [], openai: [], xai: [], bedrock: [], vertex: [], moonshot: [], local: [] };
    for (const m of visibleModels) (byProvider[m.provider || providerForModel(m.id)] || byProvider.claude).push(m);
    return PROVIDER_ORDER.flatMap((p) => byProvider[p]);
  }, [visibleModels]);

                                                                               
                                                                                 
                                                                              
                                                       
  useEffect(() => {
    if (!showModelPicker) return;
                                                                            
                                                                               
    kbNavRef.current = true;                                                       
    setModelHighlight(orderedModels.findIndex((m) => m.id === effectiveSessionModelId));
    function onKey(e: KeyboardEvent) {
      if (e.isComposing) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Enter') return;
      if (orderedModels.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      kbNavRef.current = true;                                               
      if (e.key === 'Enter') {
        const m = orderedModels[modelHighlightRef.current];
        const s = sessionRef.current;
        if (m && s) setModel(s.id, m.id, m.provider || providerForModel(m.id));
        setShowModelPicker(false);
        return;
      }
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      setModelHighlight((cur) => {
        const n = orderedModels.length;
        if (cur < 0) return delta === 1 ? 0 : n - 1;
        return (cur + delta + n) % n;
      });
    }
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [showModelPicker, orderedModels, effectiveSessionModelId]);

                                                                                  
                                                                              
                                                                                    
                                                      
  const kbNavRef = useRef(false);
  const kbModelRowRef = useCallback((el: HTMLButtonElement | null) => {
    if (!el || !kbNavRef.current) return;
    kbNavRef.current = false;
    el.scrollIntoView({ block: 'nearest' });
  }, []);

                                                                       
                                                                                 
                                                                          
                                                                              
                                                        

                                    
  useEffect(() => {
    try {
      const saved = localStorage.getItem('cab_selectedMicId');
      if (saved) setSelectedMicId(saved);
    } catch {}
  }, []);

                                                                         
                                                                             
                                         
  useEffect(() => {
    if (!showMicPicker) return;
    let cancelled = false;
    (async () => {
      try {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
        } catch {}
        const all = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        setMicDevices(all.filter((d) => d.kind === 'audioinput'));
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [showMicPicker]);

  function toggleVoice() {
    const SR =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
                                                                          
      toast({ body: 'Dictation is not supported here', tone: 'warn' });
      return;
    }
    if (voiceListening) {
      try {
        voiceRecRef.current?.stop();
      } catch {}
      setVoiceListening(false);
      return;
    }
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
                                                                               
                                                                      
    rec.lang = dictationLangRef.current || 'en-US';
    const composerText = composerController.getValue();
    voiceBaseRef.current = composerText ? composerText + (composerText.endsWith(' ') ? '' : ' ') : '';
    rec.onresult = (e: any) => {
      let finalText = '';
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const alt = r && r[0];
        if (!alt || typeof alt.transcript !== 'string') continue;
        if (r.isFinal) finalText += alt.transcript;
        else interim += alt.transcript;
      }
      if (finalText) {
        voiceBaseRef.current = voiceBaseRef.current + finalText + ' ';
        composerController.setValue(voiceBaseRef.current);
      } else if (interim) {
        composerController.setValue(voiceBaseRef.current + interim);
      }
    };
    rec.onend = () => {
      setVoiceListening(false);
    };
    rec.onerror = () => {
      setVoiceListening(false);
    };
    try {
      rec.start();
      voiceRecRef.current = rec;
      setVoiceListening(true);
    } catch {
      setVoiceListening(false);
    }
  }

                                                                                
                                                                                
                                                                                
                                                                          
  async function toggleVoiceCall() {
    if (voiceCallRef.current) {
      const c = voiceCallRef.current;
      voiceCallRef.current = null;
      setVoiceCallState('idle');
      try { await c.stop(); } catch {              }
      return;
    }
    try { if (voiceListening) toggleVoice(); } catch {                            }
    const s = (await window.api.settings.get().catch(() => ({}))) as Record<string, unknown>;
    const inputDeviceId = typeof s[AUDIO_INPUT_KEY] === 'string' ? (s[AUDIO_INPUT_KEY] as string) : undefined;
    const outputDeviceId = typeof s[AUDIO_OUTPUT_KEY] === 'string' ? (s[AUDIO_OUTPUT_KEY] as string) : undefined;
                                                                                 
                                                                                     
    const voiceId = useSessions.getState().sessions.find((x) => x.id === targetId)?.voiceId;
    const call = new VoiceCall(
      {
        onState: (st) => setVoiceCallState(st),
        onUserText: (t) => { void handleVoiceUserText(t); },
        onError: (m) => { try { toast({ body: m, tone: 'error' }); } catch {              } },
      },
      { inputDeviceId, outputDeviceId, voiceId },
    );
    voiceCallRef.current = call;
    setVoiceCallState('listening');
    await call.start();
  }

                                                                                
                                                                                   
                                                                                   
                                                                                     
                                                                                    
                                                                               
                                                            
  function resumeVoiceCallIfActive(sid: string | null | undefined) {
    const c = voiceCallRef.current;
    if (!c) return;
    if (sid && sid !== (sessionRef.current?.id || targetId)) return;
    try { void c.speak(''); } catch {              }
  }

                                                                               
                                                                                      
                                                                                   
                                                                                   
                                                                                    
                                                                               
                                                    
  async function handleVoiceUserText(t: string) {
    const text = t.trim();
    if (!text) { resumeVoiceCallIfActive(targetId); return; }
    const sid = targetId;
    if (sid && isSessionTurnLive(sid)) {
      useSessions.getState().setSessionQueue(sid, (q) => [...q, text]);
      queueDrain.notifyTurnEnded(sid);
      return;
    }
    await sendCore(text);
  }

                                                   
  useEffect(() => () => { try { voiceCallRef.current?.stop(); voiceCallRef.current = null; } catch {              } }, []);

  useEffect(() => {
    registerCommandFocus?.(() => composerController.focus());
  }, [registerCommandFocus]);

                                                                                
                                                                
  const scrollPendingRef = useRef(false);
  const wasNearBottomRef = useRef(true);
                                                                                
                                                                               
                                                                               
                                                                              
                                                                         
  const scrollMemRef = useRef<Map<string, { dist: number; atBottom: boolean }>>(new Map());
                                                                                 
                                                                               
                                                               



  const lastTopRef = useRef(0);
                                                                                   
  const [atBottom, setAtBottom] = useState(true);
                                                                                 
                                                                                 
                                                                                
                                                                                 
  const [followLatest, setFollowLatest] = useState(true);
  const updateBottomFollow = useCallback((next: boolean) => {
    if (wasNearBottomRef.current === next) return;
    wasNearBottomRef.current = next;
    setFollowLatest(next);
  }, []);

                                                                          
                                                                             
  const pinToBottom = useCallback(() => {
                                                                           
                                                                          
                                                                            
    if (scrollPendingRef.current) return;
                                                                             
                                                                         
    if (!wasNearBottomRef.current) return;
    scrollPendingRef.current = true;
    requestAnimationFrame(() => {
      scrollPendingRef.current = false;
      const el = scrollRef.current;
      if (!el) return;
                                                                                  
                                
      if (!wasNearBottomRef.current) return;
      el.scrollTo({ top: el.scrollHeight });
                                                                                  
                                                                        
      lastTopRef.current = el.scrollTop;
    });
  }, []);

                                                                               
  const jumpToBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateBottomFollow(true);
    setAtBottom(true);
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    lastTopRef.current = el.scrollHeight;
  }, [updateBottomFollow]);

  useEffect(() => {
    pinToBottom();
  }, [session?.messages.length, pinToBottom]);

                                                                              
                                                                                  
                                                                                    
                                                                               
                                                                                  
                                                              
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
                                                                            
                                                                     
                                                                            
                                                                              
                                                                           
    const mo = new MutationObserver(() => pinToBottom());
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [session?.id, pinToBottom]);

                                                                                   
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    function onScroll() {
      if (!el) return;
      const top = el.scrollTop;
      const dist = el.scrollHeight - (top + el.clientHeight);
                                                                                
                                                                        
                                                                                     
                                                                                  
                                                                          
                                                                                     
                                                                                  
                
      if (dist <= 8) updateBottomFollow(true);
      else if (top < lastTopRef.current - 1) updateBottomFollow(false);
      lastTopRef.current = top;
                                                                               
                                                                            
      setAtBottom(dist < 120);
                                                             
      const sid = sessionRef.current?.id;
      if (sid) scrollMemRef.current.set(sid, { dist, atBottom: dist <= 8 });
                                                                                    
                                                                                    
                                                                                
      if (top < 300 && !hydratingOlderRef.current && sid && (sessionRef.current?.msgWindowStart || 0) > 0) {
        hydratingOlderRef.current = true;
        const prevH = el.scrollHeight;
        useSessions.getState().hydrateOlderMessages(sid, 200).finally(() => {
          requestAnimationFrame(() => {
            const el2 = scrollRef.current;
            if (el2) { const delta = el2.scrollHeight - prevH; if (delta > 0) { el2.scrollTop += delta; lastTopRef.current = el2.scrollTop; } }
            hydratingOlderRef.current = false;
          });
        });
      }
    }
                                                                                
                                                                             
                                                                             
                                                                                  
                                                                               
    function onWheel(e: WheelEvent) {
      if (e.deltaY < 0) updateBottomFollow(false);
    }
    let touchY = 0;
    function onTouchStart(e: TouchEvent) { touchY = e.touches[0]?.clientY ?? 0; }
    function onTouchMove(e: TouchEvent) {
      const y = e.touches[0]?.clientY ?? 0;
      if (y > touchY + 2) updateBottomFollow(false);                              
      touchY = y;
    }
    el.addEventListener('scroll', onScroll, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    return () => {
      el.removeEventListener('scroll', onScroll);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, [session?.id, updateBottomFollow]);

                                                                              
                                                                              
                                                                         
  useEffect(() => {
    const el = scrollRef.current;
    const sid = session?.id;
    const mem = sid ? scrollMemRef.current.get(sid) : undefined;
    if (mem && !mem.atBottom) {
                                                                              
                                                                              
      updateBottomFollow(false);
      setAtBottom(false);
      if (el) {
                                                                                   
        requestAnimationFrame(() => {
          if (!el) return;
          const top = Math.max(0, el.scrollHeight - el.clientHeight - mem.dist);
          el.scrollTo({ top });
          lastTopRef.current = top;
        });
      }
    } else {
      updateBottomFollow(true);
      setAtBottom(true);
      if (el) {
        el.scrollTo({ top: el.scrollHeight });
        lastTopRef.current = el.scrollHeight;
      }
    }
  }, [session?.id, updateBottomFollow]);

                                                                                
                                                                               
                                                                             
                                                                                

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
                                                                               
                                                                             
                                                                             
                                                                
      const st = useSessions.getState();
      const sid = sessionRef.current?.id;
      const isActivePane = !!sid && sid === st.activeId;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        if (!isActivePane) return;
        e.preventDefault();
        setFindOpen((v) => !v);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!isActivePane) return;
        e.preventDefault();
        composerController.focus();
      }
                                                                         
                                                                               
                                                   
      if (e.key === 'Escape') {
                                                                            
                                                                               
                                                                          
        if (
          isActivePane &&
          st.streamingSessions[sid as string] &&
          !document.querySelector('[role="dialog"][aria-modal="true"]')
        ) {
          e.preventDefault();
          stopStream();
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

                                                                              
                                                                          
  useEffect(() => {
    async function onAttachFile(e: Event) {
      const p = (e as CustomEvent).detail as string;
      if (!p || typeof p !== 'string') return;
                                                          
      const st = useSessions.getState();
      if (sessionRef.current?.id !== st.activeId) return;
      try {
        const outcome = readAttachmentOutcome(await window.api.attachment.read(p));
        if (outcome.kind === 'ok') {
          appendAttachments([outcome.attachment]);
          toast({ body: `Attached ${outcome.attachment.name}`, tone: 'success', ttl: 2000 });
        } else {
          toast({ body: outcome.kind === 'error' ? outcome.reason : 'Could not attach that file', tone: 'error' });
        }
      } catch {
        toast({ body: 'Could not attach that file', tone: 'error' });
      }
    }
                                                                                         
                                                             
    function onAttachText(e: Event) {
      const d = (e as CustomEvent).detail as { text?: string; name?: string } | undefined;
      const text = d?.text;
      if (!text || typeof text !== 'string') return;
      if (sessionRef.current?.id !== useSessions.getState().activeId) return;
      appendAttachments([{ type: 'text', name: d?.name || 'Attached text', size: text.length, text, mediaType: 'text/plain' }]);
      toast({ body: 'Attached to chat', tone: 'success', ttl: 2000 });
    }
    window.addEventListener('cab:attach-file-to-chat', onAttachFile as EventListener);
    window.addEventListener('cab:attach-text-to-chat', onAttachText as EventListener);
    return () => {
      window.removeEventListener('cab:attach-file-to-chat', onAttachFile as EventListener);
      window.removeEventListener('cab:attach-text-to-chat', onAttachText as EventListener);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

                                                                                   
  useEffect(() => {
    if (!isPrimaryCommandPane) return;
    const onFocusChat = () => {
      try { composerController.focus(); } catch {}
    };
    window.addEventListener('cab:focus-chat-input', onFocusChat);
    return () => window.removeEventListener('cab:focus-chat-input', onFocusChat);
  }, [isPrimaryCommandPane]);

  const addInfoMessageFor = useCallback(
    (sessionId: string, content: string) => {
      addMessage(sessionId, { id: nanoid(), role: 'assistant', content, ts: Date.now() });
    },
    [addMessage],
  );
  const addInfoMessage = useCallback((content: string) => {
    const sessionId = sessionRef.current?.id;
    if (sessionId) addInfoMessageFor(sessionId, content);
  }, [addInfoMessageFor]);

  useEffect(() => {
    if (!isPrimaryCommandPane) return;
    const offFire = window.api.routine.onFire((info) => {
      addInfoMessage(`### Routine fired: ${info.name}\n${info.prompt}`);
      composerController.setValue((cur) => (cur ? cur : info.prompt));
      toast({ title: 'Routine fired', body: info.name, tone: 'info' });
    });
    return offFire;
  }, [addInfoMessage, isPrimaryCommandPane, toast]);

  useEffect(() => {
    const off = window.api.agent.onTodos(({ sessionId, todos }) => {
      setTodosBySession((prev) => ({ ...prev, [sessionId]: todos }));
    });
    return off;
  }, []);

                                                                               
                                                                               
                                                                              
                                                                                
                                                                             
  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    window.api.agent
      .getTodos(targetId)
      .then((todos) => {
        if (cancelled || !Array.isArray(todos) || todos.length === 0) return;
        setTodosBySession((prev) => {
          if (prev[targetId] && prev[targetId].length) return prev;                  
          return { ...prev, [targetId]: todos };
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [targetId]);

  useEffect(() => {
                                                                                    
                                                                                     
                                                                                  
                                               
                                                                              
                                                              
                                                                            
                                                                    
    const pendingTimers = new Set<ReturnType<typeof setTimeout>>();
    function onAutoSend(ev: Event) {
      const detail = (ev as CustomEvent).detail as { prompt?: string; sessionId?: string; queued?: boolean; liveRequestId?: string | null; attachments?: Array<{ name: string; mime: string; dataUrl: string }> };
                                                                              
                                                                              
                                                                               
                                                         
      if (!isPrimaryCommandPaneRef.current) return;
                                                                              
                                                                        
      if (ev.type === 'cab:routine-auto-send' && !detail?.sessionId) return;
      const prompt = detail?.prompt;
                                                                                  
                                                                               
                                   
      if (detail?.sessionId && sessionRef.current?.id !== detail.sessionId) return;
      if (ev.type === 'cab:routine-auto-send' && detail.queued) {
        queueDrain.notifyTurnEnded(detail.sessionId);
        return;
      }
      const phoneAtts = portalAttachmentsToAttachments(detail?.attachments);
      const hasText = typeof prompt === 'string' && !!prompt.trim();
                                                                                        
      if (hasText || phoneAtts.length) {
                                                                                 
        const t = setTimeout(() => {
          pendingTimers.delete(t);
          if (!isPrimaryCommandPaneRef.current) return;
                                                                               
                                                                                  
                                                                          
          if (detail?.sessionId && sessionRef.current?.id !== detail.sessionId) return;
                                                                                  
                                                                           
                                                                                  
                                                                             
                                                                                  
                                                                                
                                                                                 
                                                                                   
                                                                                 
          const sid = sessionRef.current?.id;
          if (sid) {
                                                                                 
                                                                                    
                                                                 
            if (phoneAtts.length) queueDrain.addQueuedAttachments(sid, phoneAtts);
                                                                                
                                                                                 
                                                                                   
                                                                                      
                                                                                      
                                                                                   
                                                                                  
                                                                                     
                                                                                  
                                       
            if (hasText) useSessions.getState().setSessionQueue(sid, (q) => [...q, prompt!]);
            queueDrain.notifyTurnEnded(sid);
          } else if (hasText) {
                                                                             
                                                                                 
            sendCoreRef.current(prompt!);
          }
        }, 0);
        pendingTimers.add(t);
      }
    }
                                                                                  
                                                                                  
                                                                                 
    function onRemoteSteer(ev: Event) {
      const detail = (ev as CustomEvent).detail as { prompt?: string; sessionId?: string; liveRequestId?: string | null; attachments?: Array<{ name: string; mime: string; dataUrl: string }> };
      if (!isPrimaryCommandPaneRef.current) return;
      const prompt = detail?.prompt;
      if (detail?.sessionId && sessionRef.current?.id !== detail.sessionId) return;
      const steerAtts = portalAttachmentsToAttachments(detail?.attachments);
      const hasText = typeof prompt === 'string' && !!prompt.trim();
                                                                                  
                                                                                    
                                                                                  
                         
      if (steerAtts.length) {
        window.dispatchEvent(new CustomEvent('cab:remote-send', { detail }));
        return;
      }
      if (hasText) {
        const t = setTimeout(() => {
          pendingTimers.delete(t);
          if (!isPrimaryCommandPaneRef.current) return;
                                                                             
                                                                                  
          if (detail?.sessionId && sessionRef.current?.id !== detail.sessionId) return;
          steerTextRef.current(prompt!, detail?.liveRequestId ?? undefined);
        }, 0);
        pendingTimers.add(t);
      }
    }
    window.addEventListener('cab:routine-auto-send', onAutoSend);
    window.addEventListener('cab:remote-send', onAutoSend);
    window.addEventListener('cab:remote-steer', onRemoteSteer);
    return () => {
      window.removeEventListener('cab:routine-auto-send', onAutoSend);
      window.removeEventListener('cab:remote-send', onAutoSend);
      window.removeEventListener('cab:remote-steer', onRemoteSteer);
      for (const t of pendingTimers) clearTimeout(t);
      pendingTimers.clear();
    };
                                                                           
                                                                               
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

                                                                              
                                                                                
                                                                                   
  async function cancelStreamPreservingSteers(sid: string, reqId: string): Promise<void> {
    let unconsumed: string[] = [];
    try {
      const receipt = await window.api.claude.cancel(reqId);
      if (receipt?.unconsumed?.length) unconsumed = receipt.unconsumed;
    } catch {                                                               }
    queueDrain.queueUnconsumedSteers(sid, reqId, unconsumed);
    if (streamManager.activeReqId(sid) === reqId) streamManager.stop(sid);
  }

                                                                                
  async function stopStreamBySession(sid: string | null | undefined) {
    if (!sid) return;
                                                                         
                                                                    
    stopChatroomChain(sid);
    clearStopAfterToolPending(sid);
    const reqId = streamManager.activeReqId(sid);
    if (reqId) await cancelStreamPreservingSteers(sid, reqId);
    setSessionStreaming(sid, false);
                                                                                    
                                                      
    queueDrain.notifyTurnEnded(sid);
  }

  function stopStream() {
    void stopStreamBySession(sessionRef.current?.id);
  }

  function clearStopAfterToolPending(sid: string | null | undefined) {
    if (!sid) return;
    setStopAfterToolPendingFor((cur) => (cur === sid ? null : cur));
  }

  async function stopAfterCurrentTool(): Promise<{ ok: boolean; error?: string }> {
    const sid = sessionRef.current?.id;
    const reqId = streamManager.activeReqId(sid);
    if (!sid || !reqId) return { ok: false, error: 'No active stream to stop after a tool.' };
    setStopAfterToolPendingFor(sid);
    try {
      const receipt = await window.api.claude.stopAfterTool(reqId);
      if (receipt?.unconsumed?.length) {
        queueDrain.queueUnconsumedSteers(sid, reqId, receipt.unconsumed);
      }
      if (receipt?.armed) {
        toast({ body: 'Will stop after the current tool finishes', tone: 'info', ttl: 2200 });
        return { ok: true };
      } else {
        clearStopAfterToolPending(sid);
        toast({ body: 'No active stream to stop after a tool', tone: 'warn', ttl: 2200 });
        return { ok: false, error: 'No active stream to stop after a tool.' };
      }
    } catch (err) {
      clearStopAfterToolPending(sid);
      const error = err instanceof Error ? err.message : 'Could not arm stop-after-tool';
      toast({ body: error, tone: 'error' });
      return { ok: false, error };
    }
  }

  useEffect(() => {
                                                                                
                                                                                
                                                                                 
                                                            
    if (!isPrimaryCommandPane) return;
    let disposed = false;
    async function onActiveSessionChanging(e: Event) {
      const from = (e as CustomEvent<{ from?: string; to?: string }>).detail?.from;
      if (!from) return;
      const settings = await window.api.settings.get().catch(() => null);
      if (disposed || !settings?.cancelStreamOnSessionSwitch) return;
      if (!useSessions.getState().streamingSessions[from]) return;
      void stopStreamBySession(from);
    }
    window.addEventListener('cab:active-session-changing', onActiveSessionChanging as EventListener);
    return () => {
      disposed = true;
      window.removeEventListener('cab:active-session-changing', onActiveSessionChanging as EventListener);
    };
  }, [isPrimaryCommandPane]);

  async function exportSession(format: ExportFormat): Promise<string> {
    const liveSession = sessionRef.current;
    if (!liveSession) return '';
                                                                           
                                                                              
                                                                          
    try { await useSessions.getState().ensureFullHistory(liveSession.id); } catch {}
    const hydrated =
      useSessions.getState().sessions.find((candidate) => candidate.id === liveSession.id) || liveSession;
    const content = sessionToExportContent(hydrated, format);
    const filename = safeFilename(hydrated.title, format === 'md' ? 'md' : 'json');
    const path = await window.api.exporter.saveSession({ format, filename, content });
    if (format === 'workbench') {
      await window.api.clipboard.writeText(content);
      window.dispatchEvent(
        new CustomEvent('cab:navigate-browser', {
          detail: { url: ANTHROPIC_WORKBENCH_URL, sessionId: hydrated.id },
        }),
      );
    }
    return path;
  }

  async function handleSlash(text: string): Promise<boolean> {
    const parsed = parseSlash(text);
    if (!parsed || !session) return false;
    const ctx = {
      sessionId: session.id,
      exportSession,
      setModel: (m: string) => setModel(session.id, m),
      setEffort: (e: string) => setEffort(session.id, e as Effort),
      setPermissionMode: (m: string) => { void setPermissionMode(session.id, m as PermissionMode); },
      toggleTools: () => {
        const next = !session.toolsEnabled;
        setToolsEnabled(session.id, next);
        addInfoMessage(`Tool use → **${next ? 'enabled' : 'disabled'}**`);
      },
                                                                                 
                                                                                  
                                                                       
      clearMessages: () => updateSession(session.id, { messages: [], msgWindowStart: 0, msgTotal: 0 }),
      addInfo: (t: string) => addInfoMessage(t),
      addUser: (t: string) => addMessage(session.id, { id: nanoid(), role: 'user', content: t, ts: Date.now() }),
      renameSession: (title: string) => renameSession(session.id, title, 'manual'),
      openModal: (name: string) => {
        window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: name }));
      },
      toggleScratchpad: () => {
        window.dispatchEvent(new CustomEvent('cab:toggle-scratchpad'));
      },
      newSession: () => {
        window.dispatchEvent(new CustomEvent('cab:new-session'));
      },
      developApex: () => {
        const st = useSessions.getState();
                                                                             
                                                                                 
                                 
        const existing = [...st.sessions]
          .filter((s) => !s.isArchived && s.workspaceDir === DEVELOP_APEX_CWD && !s.appView)
          .sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0))[0];
        if (existing) { st.setActive(existing.id); return; }
                                                                                
                                                                              
                                                                         
        const cur = st.sessions.find((s) => s.id === st.activeId);
        const reuseCur = !!cur && !cur.appView && (cur.messages?.length ?? 0) === 0;
        const target = reuseCur ? cur! : st.newSession();
        st.updateSession(target.id, {
          workspaceDir: DEVELOP_APEX_CWD,
          cwd: DEVELOP_APEX_CWD,
          originCwd: DEVELOP_APEX_CWD,
          title: 'Develop Apex',
          titleSource: 'manual',
          system: DEVELOP_APEX_CHARTER,
        });
        st.setActive(target.id);
      },
      saveCheckpoint: (label?: string) => {
        useSessions.getState().saveCheckpoint(session.id, label);
      },
    };
    await parsed.command.run(ctx, parsed.args);
    return true;
  }

  async function pickAttachments() {
    const atts = await window.api.attachment.pick();
    if (atts && atts.length) appendAttachments(atts);
  }

                                                                           
                                                                           
                                                                                 
  function removeAttachment(target: Attachment) {
    setPendingAttachments((cur) => cur.filter((a) => a !== target));
  }
                                                                                           
                                                                                            
  function moveAttachment(from: number, to: number) {
    setPendingAttachments((cur) => {
      if (from === to || from < 0 || to < 0 || from >= cur.length || to >= cur.length) return cur;
      const next = cur.slice();
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  }
                                                                                
  function annotateAttachment(target: Attachment, pngBase64: string) {
    setPendingAttachments((cur) => cur.map((a) => {
      if (a !== target) return a;
      const name = a.name.replace(/\.(jpe?g|png|webp|gif|bmp|avif)$/i, '') + ' (marked).png';
      return {
        type: 'image',
        name,
        size: Math.floor((pngBase64.length * 3) / 4),
        mediaType: 'image/png',
        data: pngBase64,
      };
    }));
  }

  async function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    const out: Attachment[] = [];
    const rejected: string[] = [];
    const ATTACH_MAX = 25 * 1024 * 1024;                     
                                                                             
                                                                             
                                                                            
                                                                               
                                                                             
                                                                          
    const MIME_ALLOW = /^(image\/(png|jpe?g|gif|webp|bmp|svg\+xml)|video\/(mp4|webm|quicktime|ogg|x-m4v)|audio\/(mpeg|mp3|wav|x-wav|mp4|x-m4a|flac|aac|opus)|text\/.*|application\/(json|pdf|xml|x-ndjson|x-yaml|yaml|toml|x-toml|sh|x-shellscript|javascript|typescript|x-typescript))$/i;
                                                                            
                                       
    const EXT_ALLOW = /\.(txt|md|markdown|json|jsonl|yaml|yml|toml|ini|cfg|conf|env|log|csv|tsv|js|jsx|ts|tsx|mjs|cjs|py|rb|go|rs|java|c|cc|cpp|h|hpp|cs|php|sql|sh|bash|zsh|fish|ps1|html?|css|scss|less|xml|svg|patch|diff|gitignore|gitattributes|gitconfig|editorconfig|dockerfile|makefile|gemfile|rakefile|cargo|pdf|png|jpe?g|gif|webp|bmp|mp4|webm|mov|m4v|ogv|ogg|mp3|wav|m4a|flac|aac|opus)$/i;
    for (const f of files) {
      try {
        if (f.size > ATTACH_MAX) {
          rejected.push(`${f.name} (${Math.round(f.size / 1024 / 1024)}MB, over the 25MB limit)`);
          continue;
        }
        const mimeOk = f.type ? MIME_ALLOW.test(f.type) : false;
        const extOk = EXT_ALLOW.test(f.name);
        if (!mimeOk && !extOk) {
          rejected.push(`${f.name} (blocked type ${f.type || 'unknown'})`);
          continue;
        }
        const fp = window.api.attachment.pathFor(f);
        if (!fp) { rejected.push(`${f.name} (no readable path)`); continue; }
                                                                                     
        const outcome = readAttachmentOutcome(await window.api.attachment.read(fp));
        if (outcome.kind === 'ok') out.push(outcome.attachment);
        else rejected.push(`${f.name} (${outcome.kind === 'error' ? outcome.reason : 'nothing to read'})`);
      } catch (err) {
        rejected.push(`${f.name} (${err instanceof Error ? err.message : 'read failed'})`);
      }
    }
    if (out.length) {
      appendAttachments(out);
      toast({ body: `Attached ${out.length} file${out.length > 1 ? 's' : ''}`, tone: 'success' });
    }
    if (rejected.length) {
      toast({
        body: `Could not attach: ${rejected.join(', ')}`,
        tone: 'error',
        ttl: 8000,
      });
    }
  }

  async function onPaste(e: React.ClipboardEvent) {
    const items = Array.from(e.clipboardData.items || []);
                                                                                
                                                         
                                                                              
                                                                                 
                                                                                
    for (const it of items) {
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile();
                                                                                   
        const fp = f ? window.api.attachment.pathFor(f) : '';
        if (fp) {
          e.preventDefault();
          let fileOutcome: AttachmentOutcome;
          try {
            fileOutcome = readAttachmentOutcome(await window.api.attachment.read(fp));
          } catch (err) {
            fileOutcome = { kind: 'error', reason: err instanceof Error ? err.message : 'Could not read that image.' };
          }
          if (fileOutcome.kind === 'ok') {
            appendAttachments([fileOutcome.attachment]);
            toast({ body: `Attached ${fileOutcome.attachment.name}`, tone: 'success' });
            return;
          }
          if (fileOutcome.kind === 'error') {
                                                                                
                                                                             
            toast({ body: fileOutcome.reason, tone: 'error' });
          }
        }
                                                                                      
        e.preventDefault();
        let imgOutcome: AttachmentOutcome;
        try {
          imgOutcome = readAttachmentOutcome(await window.api.clipboard.readImage());
        } catch (err) {
          imgOutcome = { kind: 'error', reason: err instanceof Error ? err.message : 'Could not read the clipboard image.' };
        }
        if (imgOutcome.kind === 'ok') {
          appendAttachments([imgOutcome.attachment]);
          toast({ body: 'Image pasted from clipboard', tone: 'success' });
        } else if (imgOutcome.kind === 'error') {
          toast({ body: imgOutcome.reason, tone: 'error', ttl: 8000 });
        } else {
          toast({ body: 'Nothing readable on the clipboard to attach.', tone: 'error' });
        }
        return;
      }
    }
                                                                              
                                                                              
    const files = Array.from(e.clipboardData.files || []);
    if (files.length) {
      const out: Attachment[] = [];
      const failures: string[] = [];
      for (const f of files) {
        const fp = window.api.attachment.pathFor(f);
        if (!fp) { failures.push(`${f.name || 'file'}: no readable path`); continue; }
        let outcome: AttachmentOutcome;
        try {
          outcome = readAttachmentOutcome(await window.api.attachment.read(fp));
        } catch (err) {
          outcome = { kind: 'error', reason: err instanceof Error ? err.message : 'read failed' };
        }
        if (outcome.kind === 'ok') out.push(outcome.attachment);
        else if (outcome.kind === 'error') failures.push(`${f.name || 'file'}: ${outcome.reason}`);
        else failures.push(`${f.name || 'file'}: nothing to read`);
      }
      if (out.length || failures.length) e.preventDefault();
      if (out.length) {
        appendAttachments(out);
        toast({ body: `Attached ${out.length} file${out.length > 1 ? 's' : ''}`, tone: 'success' });
      }
                                                                  
      if (failures.length) {
        toast({ body: failures.length === 1 ? `Could not attach ${failures[0]}` : `Could not attach ${failures.length} of ${files.length} pasted files`, tone: 'error', ttl: 8000 });
      }
    }
  }

     
                                                                             
                                                                                
                                                                              
                                                                          
     
  async function writeClipboard(text: string, okBody: string) {
    try {
      const ok = await window.api.clipboard.writeText(text);
      if (ok) toast({ body: okBody, tone: 'success', ttl: 2000 });
      else toast({ body: 'Could not copy: the clipboard write was refused (too much data?)', tone: 'error' });
    } catch (e) {
      toast({ body: `Could not copy: ${e instanceof Error ? e.message : String(e)}`, tone: 'error' });
    }
  }

  function copyMessage(m: Message) {
                                                                               
                                                           
    void writeClipboard(m.content || m.error || '', 'Copied to clipboard');
  }

                                                                                  
                                                                               
  function copyAsMarkdown(m: Message) {
                                                                                    
                                                                                   
                                                                               
    const assistantLabel = providerLabel(providerForModel(m.provider || m.model || session?.provider || session?.model));
    const role = m.role === 'user' ? 'You' : assistantLabel;
    const body = (m.content || m.error || '').trim();
    if (!body) {
      toast({ body: 'Nothing to copy: this message has no text yet', tone: 'error', ttl: 3000 });
      return;
    }
    void writeClipboard(`**${role}:**\n\n${body}\n`, 'Copied as Markdown');
  }

                                                                                 
                                                                                  
                                                                                
                             
  function quoteInComposer(m: Message) {
    const src = (m.content || m.error || '').trim();
    if (!src) return;
    const snippet = src.length > 600 ? src.slice(0, 600) + '…' : src;
    const quoted = snippet.split('\n').map((l) => `> ${l}`).join('\n');
    composerController.setValue((cur) => (cur.trim() ? `${quoted}\n\n${cur}` : `${quoted}\n\n`));
    setTimeout(() => {
      const length = composerController.getValue().length;
      composerController.focus();
      composerController.setSelectionRange(length, length);
    }, 0);
  }

                                                                                   
                                                                                    
                                                                                     
                                                                                      
                                                                  
  function attachAsContext(m: Message) {
    const src = (m.content || m.error || '').trim();
    if (!src) return;
    const who = m.role === 'user' ? 'you' : 'reply';
    appendAttachments([{
      type: 'text',
      name: `Quoted ${who} · ${new Date(m.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
      size: src.length,
      text: src,
      mediaType: 'text/markdown',
    }]);
  }

  function startEdit(m: Message) {
    setEditingMsgId(m.id);
    setEditDraft(m.content);
  }

  function cancelEdit() {
    setEditingMsgId(null);
    setEditDraft('');
  }

  async function commitEditAndResend(remote?: { messageId: string; text: string }): Promise<boolean> {
                                                                               
                                                                                 
                                                                             
                                                                     
    const sess = sessionRef.current;
    const messageId = remote?.messageId || editingMsgId;
    if (!sess || !messageId) return false;
    if (streamManager.isActive(sess.id)) stopStream();
                                                                               
                                        
                                                                              
                                                                         
                                                                           
                                                                          
                                                                             
    const editIdx = sess.messages.findIndex((m) => m.id === messageId && m.role === 'user');
    if (editIdx < 0) return false;
    const removedTail = editIdx >= 0 ? sess.messages.slice(editIdx + 1) : [];
    const rewindTurns = 1 + removedTail.filter((m) => m.role === 'user').length;
    const rewindHadReply = removedTail.some((m) =>
      m.role === 'assistant' && !m.error && !m.streaming && (!!m.content || !!(m.toolCalls && m.toolCalls.length)));
                                                                             
                                                                               
    const rewindHadToolActions = removedTail.some((m) =>
      m.role === 'assistant' && !!(m.toolCalls && m.toolCalls.length));
                                                                                
                                                                                
                                                                
    const rewindProviderState: SessionProviderState | undefined = sess.providerState
      ? {
          ...sess.providerState,
          openai: sess.providerState.openai ? { ...sess.providerState.openai } : undefined,
        }
      : undefined;
                                                                           
                                                                      
    const editedText = (remote ? remote.text : editDraft).trim();
    const editedAttachments = (editIdx >= 0 ? sess.messages[editIdx].attachments : undefined) || [];
                                                                                
                                                                          
                                                                                  
                                                                             
                                                                          
    if (!editedText && editedAttachments.length === 0) return false;
    editMessage(sess.id, messageId, editedText);
    const rewindPersisted = await removeMessagesAfter(sess.id, messageId);
    if (!rewindPersisted) {
      toast({
        title: 'Rewind not saved',
        body: 'The transcript changed in memory, but its durable save is still pending. Retry after storage sync recovers.',
        tone: 'error',
      });
      return false;
    }
    setEditingMsgId(null);
    setEditDraft('');
                                                                                    
                                                                               
    safeTimeout(() => sendCoreRef.current('', {
      bgSessionId: sess.id,
      noComposerAttachments: true, rewindTurns, rewindHadReply, rewindHadToolActions,
      rewindProviderState,
      replayUserText: editedText, replayAttachments: editedAttachments,
    }), 50);
    return true;
  }

  async function regenerateLast(): Promise<boolean> {
    const sess = sessionRef.current;
    if (!sess) return false;
    if (streamManager.isActive(sess.id)) stopStream();
    const lastUserIdx = [...sess.messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx === -1) return false;
    const idx = sess.messages.length - 1 - lastUserIdx;
    const lastUserId = sess.messages[idx].id;
    const removedTail = sess.messages.slice(idx + 1);
    const retained = sess.messages[idx];

                                                                           
                                                                                
                                                                                 
    const usefulFailedTail = removedTail.some((message) =>
      message.role === 'assistant' && !!message.error && hasUsefulPartialWork(message));
    if (usefulFailedTail) {
      const fork = await forkSessionFromMessage(sess.id, lastUserId);
      if (!fork || !await forcePersistNow(fork.id)) {
        toast({
          title: 'Retry branch not saved',
          body: 'The interrupted turn is preserved, but its retry branch could not be made durable yet.',
          tone: 'error',
        });
        return false;
      }
      safeTimeout(() => sendCoreRef.current('', {
        bgSessionId: fork.id,
        noComposerAttachments: true,
        replayUserText: retained.content || '',
        replayAttachments: retained.attachments || [],
      }), 50);
      return true;
    }

                                                                              
                                                                              
    const rewindHadReply = removedTail.some((m) =>
      m.role === 'assistant' && !m.error && !m.streaming && hasUsefulPartialWork(m));
    const rewindHadToolActions = removedTail.some((m) =>
      m.role === 'assistant' && !!(m.toolCalls && m.toolCalls.length));
    const rewindProviderState: SessionProviderState | undefined = sess.providerState
      ? {
          ...sess.providerState,
          openai: sess.providerState.openai ? { ...sess.providerState.openai } : undefined,
        }
      : undefined;
    const rewindPersisted = await removeMessagesAfter(sess.id, lastUserId);
    if (!rewindPersisted) {
      toast({
        title: 'Rewind not saved',
        body: 'The transcript changed in memory, but its durable save is still pending. Retry after storage sync recovers.',
        tone: 'error',
      });
      return false;
    }
    safeTimeout(() => sendCoreRef.current('', {
      bgSessionId: sess.id,
      noComposerAttachments: true, rewindTurns: 1, rewindHadReply, rewindHadToolActions,
      rewindProviderState,
      replayUserText: retained.content || '', replayAttachments: retained.attachments || [],
    }), 50);
    return true;
  }

                                                                              
                                                                              
  async function resumeInterruptedTurn(): Promise<boolean> {
    const sess = sessionRef.current;
    if (!sess || streamManager.isActive(sess.id)) return false;
    const last = [...sess.messages].reverse().find((m) => m.role === 'assistant');
    const interruption = last?.turnCheckpoint?.interrupted;
                                                                              
                                                                                
    const legacyInterrupted = !!last?.error && !last.turnCheckpoint;
    if (!last?.error || (!interruption && !legacyInterrupted)) return false;
    const hasPartial = hasUsefulPartialWork(last);
    const resumableEmptyInterruption = !!interruption;
    if (!hasPartial && !resumableEmptyInterruption) return regenerateLast();

    try { updateSession(sess.id, { rateLimitPausedAt: undefined }); } catch {              }
    const checkpoint = last.turnCheckpoint || {
      requestId: `legacy-${last.id}`,
      seq: 0,
      provider: last.provider,
      model: last.model,
      updatedAt: Date.now(),
      receipts: (last.toolCalls || []).filter((call) => !call.inProgress).map((call) => ({
        requestId: `legacy-${last.id}`,
        toolCallId: call.id,
        toolName: call.name,
        result: call.result?.slice(0, 320),
        completedAt: last.ts,
      })),
    };
    const now = Date.now();
    finalizeMessage(sess.id, last.id, {
      error: undefined,
      limitInterrupted: last.limitInterrupted || undefined,
      turnCheckpoint: {
        ...checkpoint,
        seq: checkpoint.seq + 1,
        updatedAt: now,
        interrupted: {
          ...(interruption || {
            reason: isRateLimitError(last.error) ? 'legacy-rate-limit' : 'legacy-error',
            error: last.error,
            at: last.ts,
          }),
          status: 'resuming',
          resumedAt: now,
          resumeCount: (interruption?.resumeCount || 0) + 1,
        },
      },
    });
    if (!await forcePersistNow(sess.id)) {
                                                                               
                                                                                 
      finalizeMessage(sess.id, last.id, {
        error: last.error,
        limitInterrupted: last.limitInterrupted,
        turnCheckpoint: checkpoint,
      });
      if (last.limitInterrupted || isRateLimitError(last.error)) {
        try { updateSession(sess.id, { rateLimitPausedAt: Date.now() }); } catch {}
      }
      toast({ body: 'The interrupted checkpoint is not durable yet. Resume again after storage sync.', tone: 'error' });
      return false;
    }

    safeTimeout(() => sendCoreRef.current(buildResumeInterruptedText(checkpoint, hasPartial), {
      bgSessionId: sess.id,
      noComposerAttachments: true,
      resumeMarker: true,
    }), 50);
    return true;
  }

  // Mobile in-chat controls                                                     
                                                                                
                                                                             
  useEffect(() => {
    const off = window.api.mobile.onRemoteSet?.((info: any) => {
      if (info?.kind !== 'chatControl' || String(info?.sessionId || '') !== String(targetId || '')) return;
      const reqId = String(info?.value?.reqId || '');
      const action = String(info?.value?.action || '');
      if (!reqId || handledPortalChatControlReqs.has(reqId)) return;
      handledPortalChatControlReqs.add(reqId);
      void (async () => {
        let result: { ok: boolean; error?: string } = { ok: false, error: 'Unsupported chat control.' };
        try {
          const sess = useSessions.getState().sessions.find((candidate) => candidate.id === targetId && !candidate.isArchived);
          if (!sess) result = { ok: false, error: 'That session is not available in this chat pane.' };
          else if (action === 'retry') {
            result = await regenerateLast()
              ? { ok: true }
              : { ok: false, error: 'There is no user turn to retry.' };
          } else if (action === 'regenerate') {
            const messageId = String(info?.value?.messageId || '');
            const last = sess.messages[sess.messages.length - 1];
            if (!messageId || last?.id !== messageId || last.role !== 'assistant') {
              result = { ok: false, error: 'Only the latest assistant reply can be regenerated.' };
            } else {
              result = await regenerateLast()
                ? { ok: true }
                : { ok: false, error: 'That assistant reply could not be regenerated.' };
            }
          } else if (action === 'edit') {
            const messageId = String(info?.value?.messageId || '');
            const text = typeof info?.value?.text === 'string' ? info.value.text : '';
            const target = sess.messages.find((message) => message.id === messageId);
            if (!target || target.role !== 'user') result = { ok: false, error: 'That user message is no longer available.' };
            else if (!text.trim()) result = { ok: false, error: 'Edited message text cannot be empty.' };
            else result = await commitEditAndResend({ messageId, text })
              ? { ok: true }
              : { ok: false, error: 'That user message could not be edited and resubmitted.' };
          } else if (action === 'stopAfterTool') {
            result = await stopAfterCurrentTool();
          }
        } catch (error) {
          result = { ok: false, error: error instanceof Error ? error.message : 'Desktop chat control failed.' };
        }
        try { window.api.mobile.portalRespond(reqId, result); } catch {}
        setTimeout(() => handledPortalChatControlReqs.delete(reqId), 30_000);
      })();
    });
    return () => { try { off?.(); } catch {} };
  }, [targetId]);

                                                                                         
                                                                                       
                                                                                       
                                                      
  function retryOnSonnet() {
    const sess = sessionRef.current;
    if (!sess) return;
    updateSession(sess.id, { model: 'claude-sonnet-5' });
    try { toast({ body: 'Opus was overloaded. Retrying on Sonnet 5 (switch back anytime with /model opus).', tone: 'info' }); } catch {              }
    safeTimeout(() => regenerateLast(), 60);
  }

                                                                                  
                                                                                    
                                                                            
                                                                                
                                                                                
                                                                  
  async function maybeRunSlashCommand(): Promise<boolean> {
    const t = composerController.getValue().trim();
    if (!t.startsWith('/')) return false;
    const handled = await handleSlash(t);
    if (!handled) return false;
    composerController.setValue('');
    if (targetId) useSessions.getState().setSessionDraft(targetId, '');
    return true;
  }

  async function send() {
                                                                         
    if (await maybeRunSlashCommand()) return;
                                                                               
                                                                              
                                                                          
    if (streaming) {
      const v = composerController.getValue().trim();
                                                                               
                                                                              
      if (pendingAttachments.length > 0 && targetId) {
        queueDrain.addQueuedAttachments(targetId, pendingAttachments.slice());
        setPendingAttachments([]);
      }
      if (!v) {
                                                                        
        if (targetId) queueDrain.notifyTurnEnded(targetId);
        showSteerNoteReceipt('queue', 'queued', 'Attachment queued · Sends after this turn');
        return;
      }
      setQueued((q) => [...q, v]);
      composerController.setValue('');
      if (targetId) useSessions.getState().setSessionDraft(targetId, '');
      showSteerNoteReceipt('queue', 'queued', 'Message queued · Sends after this turn');
      return;
    }
    await sendCore(composerController.getValue());
  }

                                                                            
                                                                          
  async function steerCurrent() {
                                                                                 
                                                                                 
    if (await maybeRunSlashCommand()) return;
    const raw = composerController.getValue();
                                                                                                                        
                                                                              
                                                                          
                                                                               
                                                                             
                                                                          
                                                                             
                                                                             
    if (targetId) {
      const sess = useSessions.getState().sessions.find((x) => x.id === targetId);
      const roomRoster = sess?.participants || [];
      if (sess && roomRoster.length > 0) {
        const routingRoster = [
          syntheticPrimaryParticipant(sess.model, sess.provider, sess.effort, sess.primaryName),
          ...roomRoster,
        ];
        const streamingAuthorId = chatroomChains.get(targetId)?.liveTargetId || PRIMARY_ID;
        const mentioned = parseMentions(raw, routingRoster);
        if (mentioned.length > 0 && !mentioned.some((p) => p.id === streamingAuthorId)) {
          await send();
          return;
        }
      }
    }
                                                                             
                                                                          
                                                                               
                                                                           
                                                                               
                                                                        
                                                                              
                                                                               
                                                                              
                                                                                
    if (pendingAttachments.length > 0) {
      const v = raw.trim();
      if (targetId) {
        queueDrain.addQueuedAttachments(targetId, pendingAttachments.slice());
        if (v && streamManager.activeReqId(targetId)) {
          setPendingAttachments([]);
          composerController.setValue('');
          useSessions.getState().setSessionDraft(targetId, '');
          await steerText(v);
          return;
        }
        if (v) useSessions.getState().setSessionQueue(targetId, (q) => [...q, v]);
        queueDrain.notifyTurnEnded(targetId);                                        
      }
      setPendingAttachments([]);
      composerController.setValue('');
      if (targetId) useSessions.getState().setSessionDraft(targetId, '');
      return;
    }
    if (!raw.trim()) return;
    composerController.setValue('');
    if (targetId) useSessions.getState().setSessionDraft(targetId, '');
    await steerText(raw);
  }

                                                                                
                                                                              
                                                                                   
                                                                                
              
                                                                                     
                                                                                  
                                                                        
                                                                               
  async function steerText(raw: string, reqIdOverride?: string) {
    const t = raw.trim();
    if (!t) return;
    const sid = targetId;
    if (!sid) return;
    const submittedTone = steerTone;
    showSteerNoteReceipt(
      submittedTone === 'redirect' ? 'steer' : 'note',
      'sending',
      submittedTone === 'redirect' ? 'Sending steer · Waiting for the live step' : 'Queueing note · Keeping the current direction',
    );
    const reqId = streamManager.activeReqId(sid) ?? reqIdOverride ?? null;
    if (!reqId) {
                                                                                
                                                                                
      if (isSessionTurnLive(sid)) {
        useSessions.getState().setSessionQueue(sid, (q) => [...q, t]);
        queueDrain.notifyTurnEnded(sid);
      } else {
                                                                               
                                                                                 
        useSessions.getState().setSessionQueue(sid, (q) => [...q, t]);
        queueDrain.notifyTurnEnded(sid);
      }
      showSteerNoteReceipt('queue', 'queued', 'Guidance queued · Sends after this turn');
      return;
    }
                                                                                   
                                                                                
                                                                                 
                                                                                    
                                                                                 
    const segmentId = nanoid();
    pendingSteerSegmentIds.set(reqId, segmentId);
    addPendingGuidance(pendingGuidanceToneRef.current, reqId, { id: segmentId, tone: submittedTone });
    let accepted = false;
    let queueOnlyCodex = false;
    try {
      const res = await window.api.claude.steer(reqId, t, { assistantMessageId: segmentId, mode: steerTone });
      accepted = !!res?.accepted;
      queueOnlyCodex = res?.error === 'codex_queue_only';
    } catch {
      accepted = false;
    }
                                                                                
                                                                                       
    if (!accepted) pendingSteerSegmentIds.delete(reqId);
    if (!accepted) removePendingGuidance(pendingGuidanceToneRef.current, reqId, segmentId);
    if (shouldShowProvisionalReceipt(pendingGuidanceToneRef.current, reqId, segmentId, accepted)) {
      showSteerNoteReceipt(
        submittedTone === 'redirect' ? 'steer' : 'note',
        submittedTone === 'redirect' ? 'sending' : 'queued',
        submittedTone === 'redirect' ? 'Steer sent · Applying at the next live step' : 'Note queued · Agent will fold it in',
      );
    }
                                                                                 
                                                                            
                                                                             
                                                   
    if (!accepted) {
      if (queueOnlyCodex) {
        toast({
          title: 'Queued for Codex',
          body: 'Live steer was not available for this Codex turn. This will send as the next turn.',
          tone: 'info',
        });
      }
      if (isSessionTurnLive(sid)) {
        useSessions.getState().setSessionQueue(sid, (q) => [...q, t]);
        queueDrain.notifyTurnEnded(sid);
      } else {
                                                                                
                                                                                
        useSessions.getState().setSessionQueue(sid, (q) => [...q, t]);
        queueDrain.notifyTurnEnded(sid);
      }
      showSteerNoteReceipt('queue', 'queued', 'Turn moved on · Guidance queued next');
    }
  }

                                                                                
  async function steerQueuedAt(i: number) {
    const item = queued[i];
    const entryId = queuedEntries[i]?.id;
    if (item == null || !targetId || !entryId) return;
                                                                            
                                                                              
                                                                         
                                                                               
    if (isDetachedSessionWindow) {
      toast({
        title: 'Open the main window',
        body: 'Queued turns can be sent or steered from the main Apex window.',
        tone: 'info',
      });
      return;
    }
    useSessions.getState().removeSessionQueueEntry(targetId, entryId);
    setExpandedQueueIdx(null);
                                                                               
                                                                                 
                                                                                
                                                        
    if (targetId && queueDrain.hasQueuedAttachments(targetId)) {
      useSessions.getState().setSessionQueue(targetId, (q) => [...q, item]);
      queueDrain.notifyTurnEnded(targetId);
      return;
    }
    await steerText(item);
  }

                                                                               
                                                                              
  async function sendQueuedNow(i: number) {
    const item = queued[i];
    const entryId = queuedEntries[i]?.id;
    if (item == null || !targetId || !entryId) return;
    if (isDetachedSessionWindow) {
      toast({
        title: 'Open the main window',
        body: 'Queued turns can be sent or steered from the main Apex window.',
        tone: 'info',
      });
      return;
    }
    setExpandedQueueIdx(null);
    if (streaming) {
      useSessions.getState().removeSessionQueueEntry(targetId, entryId);
                                                                             
                                                                          
                                                                    
      if (targetId && queueDrain.hasQueuedAttachments(targetId)) {
        useSessions.getState().setSessionQueue(targetId, (q) => [...q, item]);
        queueDrain.notifyTurnEnded(targetId);
        return;
      }
      await steerText(item);
    } else {
                                                                             
                                                                                         
      await queueDrain.drainQueuedItem(targetId, i);
    }
  }

                                                                                                                                                                                            
  function startQueueEdit(i: number, text: string) {
    setExpandedQueueIdx(null);
    setEditingQueueEntryId(queuedEntries[i]?.id || null);
    setQueueEditDraft(text);
  }
  function cancelQueueEdit() {
    setEditingQueueEntryId(null);
    setQueueEditDraft('');
  }
  function saveQueueEdit() {
    const v = queueEditDraft.trim();
    if (targetId && editingQueueEntryId) {
      useSessions.getState().replaceSessionQueueEntry(targetId, editingQueueEntryId, v);
    }
    setEditingQueueEntryId(null);
    setQueueEditDraft('');
  }

                                                                                                                                                                                    
                                                                                
                                                                                
                                                                           
                                                                               
                                                                            
                                                                                
                                                                                 
                                                                              
                                     
  useEffect(() => {
    if (!targetId || isDetachedSessionWindow) return;
                                                                         
                                                                         
    queueDrain.registerSender(targetId, (t, queueAttachments, accept, receipt) => (
      sendCoreRef.current(t, {
        fromQueue: true,
        bgSessionId: targetId,
        queueAttachments,
        queueReceipt: receipt,
                                                                            
                                                                             
        onQueueAccepted: accept,
      })
    ));
  });

                                                                                
                                                                                     
                                                                                
  useEffect(() => {
    if (!targetId) {
      composerTextRef.current = '';
      composerController.setValue('');
      return;
    }
    const saved = useSessions.getState().sessions.find((item) => item.id === targetId)?.draft ?? '';
    composerTextRef.current = saved;
    composerController.setValue(saved);

    let timer: ReturnType<typeof setTimeout> | null = null;
    const persist = () => {
      const state = useSessions.getState();
      const current = state.sessions.find((item) => item.id === targetId);
      if (current && (current.draft ?? '') !== composerTextRef.current) {
        state.setSessionDraft(targetId, composerTextRef.current);
      }
    };
    const unsubscribe = composerController.subscribe(() => {
      const input = composerController.getValue();
      composerTextRef.current = input;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        persist();
      }, 400);
    });
    return () => {
      unsubscribe();
      if (timer) clearTimeout(timer);
      persist();
    };
  }, [composerController, targetId]);

                                                                                                
                                                                                 
                                                                                   
                                                    
  useEffect(() => {
    const sid = targetId;
    hydratingAttachmentsRef.current = true;
    setPendingAttachments(sid ? draftAttachmentsBySession.get(sid) ?? [] : []);
    const t = setTimeout(() => { hydratingAttachmentsRef.current = false; }, 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetId]);
  useEffect(() => {
    if (hydratingAttachmentsRef.current) return;                                     
    if (!targetId) return;
    if (pendingAttachments.length) draftAttachmentsBySession.set(targetId, pendingAttachments);
    else draftAttachmentsBySession.delete(targetId);
  }, [pendingAttachments, targetId]);

                                                                             
  useEffect(() => {
    const cwd = session?.workspaceDir;
    if (!cwd) {
      setGitSummary(null);
      return;
    }
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    async function poll() {
      if (cancelled) return;
      try {
        const s = await window.api.git.summary(cwd!);
        if (!cancelled) setGitSummary(s);
      } catch {}
      timer = setTimeout(poll, 6000);
    }
    poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [session?.workspaceDir]);

  async function createPR() {
    const cwd = session?.workspaceDir;
    if (!cwd || prBusy) return;
    const title = await ask.prompt('Pull request title', {
      title: 'Create pull request',
      placeholder: 'Describe the change',
      okLabel: 'Create PR',
    });
    if (!title) return;
    setPrBusy(true);
                                                                               
                                                                                   
                                                                              
                                                                          
                                                                        
                                                                 
    try {
      const r = await window.api.git.createPR(cwd, { title });
      const output = (r?.output || '').trim();
      const urlMatch = output.match(/https?:\/\/\S+/);
      if (r?.ok && urlMatch) {
        window.dispatchEvent(
          new CustomEvent('cab:navigate-browser', { detail: { url: urlMatch[0], sessionId: session?.id } }),
        );
        toast({ body: 'Pull request created. Opening it in the browser', tone: 'success' });
      } else if (r?.ok) {
                                                                                
        const body = output.slice(0, 400) || 'The command reported success but printed no pull-request URL.';
        toast({ body: `Create PR: ${body}`, tone: 'success', ttl: 10000 });
        window.api.window.notify({ title: 'Create PR finished', body: body.slice(0, 200) });
      } else {
        const body = output.slice(0, 400) || 'git/gh reported a failure with no output.';
        toast({ body: `Create PR failed: ${body}`, tone: 'error', ttl: 10000 });
        window.api.window.notify({ title: 'Create PR failed', body: body.slice(0, 200) });
      }
    } catch (e) {
      const body = e instanceof Error ? e.message : String(e ?? 'unknown error');
      toast({ body: `Create PR failed: ${body}`, tone: 'error', ttl: 10000 });
      window.api.window.notify({ title: 'Create PR failed', body: body.slice(0, 200) });
    } finally {
      setPrBusy(false);
    }
  }

                                                                              
                                                                              
                                                                             
                                                                              
  useEffect(() => {
    const visiblePrefillPane = isPrimaryCommandPane || !!splitLabel;
    function onPrefill(e: Event) {
      const detail = (e as CustomEvent<string | { text?: string; sessionId?: string }>).detail;
      const text = typeof detail === 'string' ? detail : detail?.text || '';
      const toSessionId = typeof detail === 'object' ? detail?.sessionId : undefined;
      if (toSessionId) {
        if (!visiblePrefillPane || toSessionId !== targetId) return;
      } else if (!isPrimaryCommandPane) {
        return;
      }
      composerController.setValue(text);
      safeTimeout(() => composerController.focus(), 0);
    }
    window.addEventListener('cab:prefill-input', onPrefill as any);
    return () => window.removeEventListener('cab:prefill-input', onPrefill as any);
  }, [isPrimaryCommandPane, safeTimeout, splitLabel, targetId]);

  useEffect(() => {
                                                                            
                                                                         
                                                                               
                                                                             
                         
                                                                               
                                                                                
                                                                              
                                                                           
                                                                          
                                                                             
                                                                      
    if (!isPrimaryCommandPane) return;
    function onModelPicker() {
      setShowModelPicker((v) => !v);
      setShowEffortPicker(false);
      setShowPermPicker(false);
    }
    function onPermPicker() {
      setShowPermPicker((v) => !v);
      setShowModelPicker(false);
      setShowEffortPicker(false);
    }
    function onEffortPicker() {
      setShowEffortPicker((v) => !v);
      setShowModelPicker(false);
      setShowPermPicker(false);
    }
    async function onSetPerm(e: Event) {
      const mode = (e as CustomEvent<string>).detail as PermissionMode;
      const s = sessionRef.current;
                                                                    
                                                                               
      if (s && mode) {
        const receipt = await setPermissionMode(s.id, mode);
        if (!receipt.ok) {
          toast({ body: `Permission mode unchanged (${receipt.error || 'rejected'})`, tone: 'warn' });
          return;
        }
        toast({ body: `Permission mode → ${mode}`, tone: 'info' });
      }
    }
    function onToggleVoice() {
      toggleVoice();
    }
    function onCycleView() {
      const s = sessionRef.current;
      if (!s) return;
      const order: ViewMode[] = ['verbose', 'normal', 'summary'];
      const cur = (s.viewMode || 'normal') as ViewMode;
      const next = order[(order.indexOf(cur) + 1) % order.length];
      setViewMode(s.id, next);
      toast({ body: `View mode → ${next}`, tone: 'info' });
    }
    async function onShowContext(e: Event) {
      const detail = (e as CustomEvent<{ sessionId?: string }>).detail;
      let s = detail?.sessionId
        ? useSessions.getState().sessions.find((x) => x.id === detail.sessionId)
        : sessionRef.current;
      if (!s) return;
                                                                                   
                                                                                 
      try { await useSessions.getState().ensureFullHistory(s.id); } catch {}
      s = useSessions.getState().sessions.find((candidate) => candidate.id === s?.id) || s;
      let total = 0;
      for (let i = (s.messages?.length || 0) - 1; i >= 0; i--) {
        const m = s.messages[i];
        if (m.role === 'assistant' && m.usage) {
	          const t = contextTokensFromUsage(m.usage, s.model);
          if (t) {
            total = t;
            break;
          }
        }
      }
      if (!total) total = Math.round((s.messages || []).reduce((acc, m) => acc + (m.content?.length || 0) / 4, 0));
      const cap =
        [...(s.messages || [])].reverse().find((m) => m.role === 'assistant' && m.usage?.context_window)?.usage?.context_window ||
        contextWindowFor(s.model);
      toast({
        body: `${s.title}: context ${total.toLocaleString()} / ${cap.toLocaleString()} tokens (${((total / cap) * 100).toFixed(1)}%)`,
        tone: 'info',
      });
    }
    function onSetWorkspace(e: Event) {
      const dir = (e as CustomEvent<string>).detail;
      const s = sessionRef.current;
      if (s && dir) updateSession(s.id, { workspaceDir: dir });
    }
    async function onRecap() {
      const s = sessionRef.current;
      if (!s) return;
      const msgs = s.messages || [];
      const totalMessages = Math.max(msgs.length, s.msgTotal || 0);
      if (totalMessages === 0) {
        addInfoMessage('Empty session, so there is nothing to recap.');
        return;
      }
      addInfoMessage(
        `Recap: ${totalMessages} messages · ${s.tags?.join(' · ') || 'unclassified'} · last activity ${new Date(s.lastActivityAt).toLocaleString()}`,
      );
    }
                                                                                   
                                                                                  
                                                               
    function onBtw(e: Event) {
      const detail = (e as CustomEvent<{ sessionId?: string; args?: string }>).detail || {};
      const s = sessionRef.current;
      const mine = s?.id || targetId;
      if (detail.sessionId && mine && detail.sessionId !== mine) return;                 
      const msgs = s?.messages || [];
      const lastAssistant = [...msgs].reverse().find((m) => m.role === 'assistant' && (m.content || '').trim());
      setBtwSideChat({ reference: lastAssistant?.content || '', userText: (detail.args || '').trim() });
    }
                                                                                   
                                                                                
                                                                                 
                                                                                   
    function onAuthChanged(e: Event) {
      const detail = (e as CustomEvent<{ reason?: string }>).detail || {};
      if (detail.reason !== 'switch' && detail.reason !== 'add') return;
      const s = sessionRef.current;
      if (!s?.rateLimitPausedAt) return;
      if (Date.now() - s.rateLimitPausedAt > 15 * 60 * 1000) return;                                       
      if (streamManager.isActive(s.id)) return;                                                
                                                                                  
                                                                                
                                                         
      try { updateSession(s.id, { rateLimitPausedAt: undefined }); } catch {              }
      try { toast({ body: 'Switched account. Resuming where it left off…', tone: 'info' }); } catch {              }
                                                                               
                                                                                
                                                                               
                                                                               
      safeTimeout(() => {
        void (async () => {
          if (!await resumeInterruptedTurn()) void regenerateLast();
        })();
      }, 500);
    }
    window.addEventListener('cab:auth-changed', onAuthChanged as any);
    window.addEventListener('cab:set-permission-mode', onSetPerm as any);
    window.addEventListener('cab:btw', onBtw as any);
    window.addEventListener('cab:toggle-voice', onToggleVoice);
    window.addEventListener('cab:cycle-view-mode', onCycleView);
    window.addEventListener('cab:show-context-usage', onShowContext);
    window.addEventListener('cab:set-workspace', onSetWorkspace as any);
    window.addEventListener('cab:recap-current', onRecap);
    window.addEventListener('cab:open-model-picker', onModelPicker);
    window.addEventListener('cab:open-permission-picker', onPermPicker);
    window.addEventListener('cab:open-effort-picker', onEffortPicker);
    return () => {
      window.removeEventListener('cab:auth-changed', onAuthChanged as any);
      window.removeEventListener('cab:set-permission-mode', onSetPerm as any);
      window.removeEventListener('cab:btw', onBtw as any);
      window.removeEventListener('cab:toggle-voice', onToggleVoice);
      window.removeEventListener('cab:cycle-view-mode', onCycleView);
      window.removeEventListener('cab:show-context-usage', onShowContext);
      window.removeEventListener('cab:set-workspace', onSetWorkspace as any);
      window.removeEventListener('cab:recap-current', onRecap);
      window.removeEventListener('cab:open-model-picker', onModelPicker);
      window.removeEventListener('cab:open-permission-picker', onPermPicker);
      window.removeEventListener('cab:open-effort-picker', onEffortPicker);
    };
  }, [safeTimeout, setPermissionMode, setViewMode, updateSession, toast, addInfoMessage, sessionIdOverride, isPrimaryCommandPane]);

  useEffect(() => {
                                                                                 
                                                                              
                                                                                 
                                                                                
    async function onCompact(ev?: Event) {
      const paneSession = sessionRef.current;
      const detail = (ev as CustomEvent<{ reason?: 'auto' | 'manual'; sessionId?: string }>)?.detail;
      const targetId = detail?.sessionId;
      if (!targetId && !isPrimaryCommandPaneRef.current) return;
      if (targetId) {
        const owner = mountedCompactionOwner(targetId);
        if (owner) {
          if (owner !== compactionPaneTokenRef.current) return;
        } else if (!isPrimaryCommandPaneRef.current) return;
      }
      const s = targetId
        ? useSessions.getState().sessions.find((candidate) => candidate.id === targetId)
        : paneSession;
      if (!s) return;
      const usesPaneCompactingFlag = paneSession?.id === s.id;
      const reason: 'auto' | 'manual' = detail?.reason === 'auto' ? 'auto' : 'manual';
                                                                                  
                                                                                
                                                                      
      if (isSessionTurnLive(s.id)) {
        queueCompaction(s.id, reason);
        const liveRequestId = streamManager.activeReqId(s.id);
        if (liveRequestId) {
          try { await window.api.compaction!.requestYield(s.id, liveRequestId); } catch {}
        }
        return;
      }
      if (usesPaneCompactingFlag && compactingRef.current) return;
      if (compactionInFlight.has(s.id)) return;                                                
                                                                               
                                                                                 
                                                                             
                                                                           
                                                                             
                                                                            
      if ((s.provider || providerForModel(s.model)) === 'openai') {
        if (usesPaneCompactingFlag) compactingRef.current = true;
        compactionInFlight.add(s.id); ownCompactionLock(s.id);
        const emitNative = (phase: 'start' | 'done' | 'error', info?: string) => {
          try {
            window.dispatchEvent(
              new CustomEvent('cab:compaction-state', { detail: { phase, reason, sessionId: s.id, info } }),
            );
          } catch {}
        };
        emitNative('start');
        try {
          const res = await window.api.openai.compactSessionThread({ sessionId: s.id });
          if (res?.ok) {
            useSessions.setState((st) => ({
              sessions: st.sessions.map((x) =>
                x.id !== s.id
                  ? x
                  : {
                      ...x,
                      messages: x.messages.map((m) =>
                        m.role === 'assistant' && m.usage ? { ...m, usage: undefined } : m,
                      ),
                    },
              ),
            }));
                                                                                 
                                                                                   
                                                                                     
            recordContextCompactionBoundary(s.id);
            recordCompaction(s.id);
                                                                                 
                                                                              
            const durable = await forcePersistNow(s.id);
            if (!durable) {
              addInfoMessageFor(s.id, 'The Codex thread compacted, but the local receipt is still pending. Apex will retry persistence.');
              emitNative('error', 'Native compaction completed but its local receipt is not durable yet');
              return;
            }
            addInfoMessageFor(s.id, 'Compacted the native Codex thread in place.');
            lastAutoCompactCountRef.current.set(
              s.id,
              (useSessions.getState().sessions.find((session) => session.id === s.id)?.messages || []).length,
            );
            emitNative('done', 'Compacted the native Codex thread');
          } else if (res?.healed) {
            const live = useSessions.getState().sessions.find((x) => x.id === s.id);
            const {
              codexThreadId: _poisonedThreadId,
              lastTurnId: _poisonedTurnId,
              codexSessionId: _poisonedSessionId,
              codexSessionPath: _poisonedSessionPath,
              updatedAt: _poisonedUpdatedAt,
              ...openai
            } = live?.providerState?.openai || {};
            updateSession(s.id, {
              providerState: { ...(live?.providerState || {}), openai },
            });
            const message = res.error || 'The invalid Codex thread was reset. Send another message to continue.';
            if (!await forcePersistNow(s.id)) {
              addInfoMessageFor(s.id, `${message} The local reset receipt is still pending; Apex will retry persistence.`);
              emitNative('error', 'Codex thread reset completed but its local receipt is not durable yet');
              return;
            }
            addInfoMessageFor(s.id, message);
            emitNative('done', message);
          } else {
            emitNative('error', res?.error || 'native compact failed');
            if (reason === 'manual') addInfoMessageFor(s.id, `Compaction failed${res?.error ? `: ${res.error}` : '.'}`);
          }
        } catch (e) {
          emitNative('error', e instanceof Error ? e.message : 'native compact failed');
          if (reason === 'manual') addInfoMessageFor(s.id, 'Compaction failed.');
        } finally {
          if (usesPaneCompactingFlag) compactingRef.current = false;
          compactionInFlight.delete(s.id); disownCompactionLock(s.id);
        }
        return;
      }
                                                                                       
                                                                                          
                                                                            
      try {
        await useSessions.getState().ensureFullHistory(s.id);
      } catch {
        if (reason === 'manual') addInfoMessageFor(s.id, 'Compaction stopped because the full conversation could not be loaded.');
        return;
      }
      if (isSessionTurnLive(s.id)) {
        queueCompaction(s.id, reason);
        const liveRequestId = streamManager.activeReqId(s.id);
        if (liveRequestId) {
          try { await window.api.compaction!.requestYield(s.id, liveRequestId); } catch {}
        }
        return;
      }
      if (compactionInFlight.has(s.id)) return;
      const msgs = (useSessions.getState().sessions.find((x) => x.id === s.id) || s).messages || [];
      if (msgs.length < 10) {
        if (reason === 'manual') addInfoMessageFor(s.id, 'Conversation too short to compact (need ≥10 messages).');
        return;
      }
      if (usesPaneCompactingFlag) compactingRef.current = true;
      compactionInFlight.add(s.id); ownCompactionLock(s.id);
      const emitCompactionState = (phase: 'start' | 'done' | 'error', info?: string) => {
        try {
          window.dispatchEvent(
            new CustomEvent('cab:compaction-state', { detail: { phase, reason, sessionId: s.id, info } }),
          );
        } catch {}
      };
      emitCompactionState('start');
                                                                  
      const keepN = 6;
      const toSummarize = msgs.slice(0, msgs.length - keepN);
      const sourceTime = new Date().toISOString();
      const transcript = toSummarize
        .map((m) => {
          const prose = (m.content || '').slice(0, 3_200);
          const thinking = m.thinking ? `\n[reasoning] ${m.thinking.slice(0, 800)}` : '';
          const tools = m.toolCalls?.length
            ? `\n${toolActivityRecord(m.toolCalls, {
                maxCalls: 20,
                maxInputChars: 120,
                maxResultChars: 200,
                maxTotalChars: 1_800,
              })}`
            : '';
          return `[${m.role}] ${prose}${thinking}${tools}`;
        })
        .join('\n\n');
      const summarizePrompt =
        'Create a compact continuity checkpoint from the transcript below. '
        + 'Return exactly these Markdown headings in order: Goal, Decisions, Todos, Workers, Files, Completed, Open, Source time. '
        + 'Use short factual bullets; write "None recorded" when a section has no evidence. '
        + 'Preserve completed tool effects and worker status without copying raw logs. '
        + `Under Source time write exactly: ${sourceTime}. Keep the whole checkpoint at or below 600 words.\n\nTranscript:\n\n`
        + transcript;
      const reqId = nanoid();
      addInfoMessageFor(s.id, 'Summarizing earlier messages...');
      let summary = '';
      const offChunk = window.api.claude.onChunk(reqId, (t) => {
        summary += t;
      });
                                                                                
                                                                              
                                              
      const toRemoveSnapshot = toSummarize.map((m) => ({
        id: m.id,
        role: m.role,
        content: String(m.content || ''),
        thinking: String(m.thinking || ''),
        toolCalls: JSON.stringify(m.toolCalls || []),
      }));
      const offDone = window.api.claude.onDone(reqId, async () => {
        offChunk();
        offDone();
        offError();
                                                                              
                                                                                 
                                                                               
                                                                                    
        const liveSource = useSessions.getState().sessions.find((x) => x.id === s.id);
        const sourceStillCurrent = !!liveSource && toRemoveSnapshot.every((expected) => {
          const current = liveSource.messages.find((message) => message.id === expected.id);
          return !!current
            && current.role === expected.role
            && String(current.content || '') === expected.content
            && String(current.thinking || '') === expected.thinking
            && JSON.stringify(current.toolCalls || []) === expected.toolCalls;
        });
        if (!sourceStillCurrent) {
          if (usesPaneCompactingFlag) compactingRef.current = false;
          compactionInFlight.delete(s.id); disownCompactionLock(s.id);
          emitCompactionState('error', 'Compaction superseded by a newer conversation state');
          return;
        }
        const projectionSummary = summary.trim();
        if (!projectionSummary) {
          if (usesPaneCompactingFlag) compactingRef.current = false;
          compactionInFlight.delete(s.id); disownCompactionLock(s.id);
          emitCompactionState('error', 'Compaction returned no semantic projection');
          return;
        }
        const beforeProjection = useSessions.getState().sessions.find((candidate) => candidate.id === s.id);
        recordContextCompactionBoundary(s.id, {
          messageId: toSummarize[toSummarize.length - 1]?.id,
          summary: projectionSummary,
          sourceMessageCount: toSummarize.length,
        });
        recordCompaction(s.id);
                                                                              
                                                                             
        const durable = await forcePersistNow(s.id);
        if (!durable) {
                                                                                 
                                                                                 
                                                             
          useSessions.setState((state) => ({
            sessions: state.sessions.map((candidate) => candidate.id !== s.id
              ? candidate
              : {
                  ...candidate,
                  contextCompactionBoundary: beforeProjection?.contextCompactionBoundary,
                  compactionCount: beforeProjection?.compactionCount,
                  lastCompactionAt: beforeProjection?.lastCompactionAt,
                }),
          }));
          addInfoMessageFor(
            s.id,
            'Compaction was not activated because its local receipt could not be persisted. The local transcript is unchanged.',
          );
          if (usesPaneCompactingFlag) compactingRef.current = false;
          compactionInFlight.delete(s.id); disownCompactionLock(s.id);
          emitCompactionState('error', 'Compaction result is not durable yet');
          return;
        }
        addInfoMessageFor(s.id,
          `Compacted provider context across ${toSummarize.length} messages. The full local transcript remains visible and recoverable.`,
        );
        lastAutoCompactCountRef.current.set(
          s.id,
          (useSessions.getState().sessions.find((session) => session.id === s.id)?.messages || []).length,
        );
        if (usesPaneCompactingFlag) compactingRef.current = false;
        compactionInFlight.delete(s.id); disownCompactionLock(s.id);
        emitCompactionState('done', `Projected ${toSummarize.length} messages into bounded provider context; local transcript unchanged`);
      });
      const offError = window.api.claude.onError(reqId, (err) => {
        offChunk();
        offDone();
        offError();
        if (usesPaneCompactingFlag) compactingRef.current = false;
        compactionInFlight.delete(s.id); disownCompactionLock(s.id);
        emitCompactionState('error', typeof err === 'string' ? err : 'summary request failed');
        if (reason === 'manual') addInfoMessageFor(s.id, 'Compaction failed.');
      });
      try {
        await window.api.claude.chat({
          model: s.model,
          messages: [{ role: 'user', content: summarizePrompt }],
          requestId: reqId,
          sessionId: s.id,
          appView: s.appView,
          enableTools: false,
          permissionMode: 'default',
          apiKey: auth.signedIn ? undefined : apiKey,
          maxTokens: 2000,
                                                                               
                                                                            
                                                                                  
                                                                            
                                                                                 
                                                                         
          compaction: true,
        } as Parameters<typeof window.api.claude.chat>[0] & { compaction?: boolean });
      } catch (e) {
                                                                                 
                                                                               
                                 
        offChunk(); offDone(); offError();
        if (usesPaneCompactingFlag) compactingRef.current = false;
        compactionInFlight.delete(s.id); disownCompactionLock(s.id);
        emitCompactionState('error', e instanceof Error ? e.message : 'summary request failed to start');
        if (reason === 'manual') addInfoMessageFor(s.id, 'Compaction failed to start.');
      }
    }
    function onStop() {
      if (isPrimaryCommandPaneRef.current && streaming) stopStream();
    }
    window.addEventListener('cab:compact-current', onCompact);
    window.addEventListener('cab:stop-stream', onStop);
    return () => {
      window.removeEventListener('cab:compact-current', onCompact);
      window.removeEventListener('cab:stop-stream', onStop);
    };
  }, [addInfoMessageFor, apiKey, auth.signedIn, sessionIdOverride, isPrimaryCommandPane, streaming]);

  // COMPACTION_QUEUE_DRAIN_START
                                                                              
                                                                            
  useEffect(() => {
    if (!isPrimaryCommandPane) return;
    const tryDrain = (session: Session) => {
      if (!session.pendingCompaction?.pending) return;
      if (isSessionTurnLive(session.id) || compactionInFlight.has(session.id)) return;
      if (compactionQueueDrainInFlight.has(session.id)) return;
      compactionQueueDrainInFlight.add(session.id);
      void (async () => {
        try {
          let queued = consumeQueuedCompaction(session.id);
          if (!queued) return;                                           
          if (isSessionTurnLive(session.id)) {
            queueCompaction(session.id, queued.reason);
            return;
          }
          let clearDurable = await forcePersistNow(session.id);
          if (!clearDurable) {
                                                                                    
                                                                                   
            queueCompaction(session.id, queued.reason);
            await waitForCompactionRetry(750);
            if (isSessionTurnLive(session.id)) return;
            queued = consumeQueuedCompaction(session.id);
            if (!queued) return;
            clearDurable = await forcePersistNow(session.id);
            if (!clearDurable) {
              queueCompaction(session.id, queued.reason);
              return;
            }
          }
          if (isSessionTurnLive(session.id)) {
            queueCompaction(session.id, queued.reason);
            await forcePersistNow(session.id);
            return;
          }
          compactionDrainRearmedRef.current.delete(session.id);
          window.dispatchEvent(new CustomEvent('cab:compact-current', {
            detail: { reason: queued.reason, sessionId: session.id },
          }));
        } finally {
          compactionQueueDrainInFlight.delete(session.id);
          const latest = useSessions.getState().sessions.find((candidate) => candidate.id === session.id);
          const liveAgain = isSessionTurnLive(session.id);
          if (!latest?.pendingCompaction?.pending || liveAgain) {
            compactionDrainRearmedRef.current.delete(session.id);
          } else if (
            !compactionInFlight.has(session.id)
            && !compactionDrainRearmedRef.current.has(session.id)
          ) {
                                                                                    
                                                                                 
            compactionDrainRearmedRef.current.add(session.id);
            setCompactionDrainEpoch((epoch) => epoch + 1);
          }
        }
      })();
    };
    const scan = () => {
      for (const candidate of useSessions.getState().sessions) tryDrain(candidate);
    };
    const unsubscribe = useSessions.subscribe((state, previous) => {
      if (state.sessions !== previous.sessions || state.streamingSessions !== previous.streamingSessions) scan();
    });
    scan();
    return unsubscribe;
  }, [
    addInfoMessageFor,
    compactionDrainEpoch,
    consumeQueuedCompaction,
    isPrimaryCommandPane,
    queueCompaction,
    safeTimeout,
    streaming,
  ]);
  // COMPACTION_QUEUE_DRAIN_END

  function expandSessionMentions(raw: string): string {
    if (!raw.includes('#')) return raw;
    const all = useSessions.getState().sessions;
    const ctxBlocks: string[] = [];
    const seen = new Set<string>();
    const text = raw.replace(/(^|[\s,;.!?])#([\w\-]+)\b/g, (m, lead: string, token: string) => {
      if (seen.has(token)) return m;
                                                              
      const want = token.toLowerCase();
      const hit = all.find(
        (s) =>
          s.id !== targetId &&
          (s.id.toLowerCase().startsWith(want) ||
            s.title.replace(/\s+/g, '_').toLowerCase() === want ||
            s.title.toLowerCase() === token.replace(/_/g, ' ').toLowerCase()),
      );
      if (!hit) return m;
      seen.add(token);
      const lastMsgs = (hit.messages || []).slice(-6);
      const transcript = lastMsgs
        .map((mm) => `${mm.role}: ${(mm.content || '').slice(0, 600)}`)
        .join('\n');
      ctxBlocks.push(
        `## Context from session "${hit.title}" (last ${lastMsgs.length} messages)\n${transcript}`,
      );
      return `${lead}[${hit.title}]`;
    });
    if (ctxBlocks.length === 0) return raw;
    return `${ctxBlocks.join('\n\n')}\n\n---\n\n${text}`;
  }

                                                                           
                                                                           
                                                          
  function fireChatroomTurn(
    sid: string,
    chain: ChatroomChain,
    entry: ChatroomChain['queue'][number],
    roster: Participant[],
  ) {
    chain.liveTargetId = entry.targetId;
    bumpChatroomChains();
    const nameOf = (id: string) => (id === PRIMARY_ID
      ? (useSessions.getState().sessions.find((x) => x.id === sid)?.primaryName || 'primary')
      : (roster.find((p) => p.id === id)?.name || 'agent'));
    let replay = chain.originText;
    if (entry.wake) {
      const marker = wakeUserMarker(nameOf(entry.wake.fromId), nameOf(entry.wake.toId));
                                                                              
                                                                       
      addMessage(sid, { id: nanoid(), role: 'user', content: marker, ts: Date.now(), agentWake: entry.wake });
      replay = marker;
    }
    void sendCoreRef.current('', {
      bgSessionId: sid,
      noComposerAttachments: true,
      asParticipant: entry.targetId,
      wakeTurn: !!entry.wake,
                                                                           
                                                                      
      replayUserText: replay || undefined,
    });
  }

                                                                            
                                                                             
                                                                            
                                                                            
                                                                         
                                                                          
  function advanceChatroomChain(sid: string, finishedAuthorId: string, finishedAssistantId: string) {
    const live = useSessions.getState().sessions.find((x) => x.id === sid);
    const roster = live?.participants || [];
    if (!live || !roster.length) { stopChatroomChain(sid); return; }
    const chain = chatroomChains.get(sid);
    if (!chain || chain.stopped) { stopChatroomChain(sid); return; }
                                                                               
                                                                                    
                                                                                
                                                                                
                                                                                 
                                                                         
                                                                             
                                                                              
                                                                                  
                                                                                   
                                                                               
                                                                                  
                            
                                                                                
                                                                                
                                                                                    
    const finishedText = finishedTurnText(live.messages, finishedAssistantId, finishedAuthorId);
                                                                          
                                                                                
                                                                                
                                                                            
                                                                    
    const alreadyQueued = chain.queue.map((q) => q.targetId);
    const plan = planNextWake({
      finishedAuthorId,
      finishedText,
      participants: [syntheticPrimaryParticipant(live.model, live.provider, live.effort, live.primaryName), ...roster],
      chatMode: live.chatMode || 'mention',
      state: chain.wake,
      maxHops: live.chatMaxHops,
      alreadyQueued,
    });
    chain.wake = plan.nextState;
    if (!plan.stop) {
                                                                                 
                                                                                
                                                                                   
      const queued = new Set(chain.queue.map((q) => q.targetId));
      const hop = plan.nextState.hop;
      for (const id of plan.targets || []) {
        if (id === finishedAuthorId || queued.has(id)) continue;
        queued.add(id);
        chain.queue.push({ targetId: id, wake: { fromId: finishedAuthorId, toId: id, hop } });
      }
    }
                                                                          
                                                                    
    for (let next = chain.queue.shift(); next; next = chain.queue.shift()) {
      const ok = next.targetId === PRIMARY_ID || roster.some((p) => p.id === next.targetId && p.active);
      if (!ok) continue;
      fireChatroomTurn(sid, chain, next, roster);
      return;
    }
    stopChatroomChain(sid);
  }

  async function sendCore(rawText: string, opts?: { fromQueue?: boolean; bgSessionId?: string; queueAttachments?: Attachment[]; queueReceipt?: QueueDeliveryReceipt; onQueueAccepted?: () => void; noComposerAttachments?: boolean; rewindTurns?: number; rewindHadReply?: boolean; rewindHadToolActions?: boolean; rewindProviderState?: SessionProviderState; replayUserText?: string; replayAttachments?: Attachment[]; resumeMarker?: boolean; asParticipant?: string; wakeTurn?: boolean }): Promise<boolean> {
                                                                              
                                                                                 
                                                                                  
                                                                           
                                                                           
                                                                            
                                                                                
    const fromQueue = !!opts?.fromQueue;
    const stampQueueReceipt = (message: Message): Message => {
      if (!fromQueue || !opts?.queueReceipt) return message;
      (message as any)[MESSAGE_QUEUE_RECEIPT_FIELD] = {
        textEntryIds: [...opts.queueReceipt.textEntryIds],
        attachmentIds: [...opts.queueReceipt.attachmentIds],
      } satisfies QueueDeliveryReceipt;
      return message;
    };
                                                                                  
                                                                               
                                                                               
                                                                              
    const noComposerAttachments = !!opts?.noComposerAttachments;
                                                                               
                                                                             
                                                                              
                                                                           
                                                                         
                                                                              
                                                                           
                                                                     
    const replayText = noComposerAttachments ? String(opts?.replayUserText || '') : '';
    const replayAttachments: Attachment[] =
      noComposerAttachments && Array.isArray(opts?.replayAttachments) ? opts.replayAttachments.slice() : [];
    const clearComposer = (sessionId: string) => {
      if (fromQueue) return;
      const live = useSessions.getState();
      const target = live.sessions.find((item) => item.id === sessionId);
      composerTextRef.current = '';
      composerController.setValue('');
      if (target && (target.draft ?? '') !== '') live.setSessionDraft(sessionId, '');
    };
    const text = expandSessionMentions(rawText.trim());
    let s = sessionRef.current;
                                                                             
                                                                               
                                                                                
                                                                                 
                                                                               
                                                                                
                                                                                 
                                                                             
    if (opts?.bgSessionId) {
      const byId = useSessions.getState().sessions.find((x) => x.id === opts.bgSessionId);
      if (byId) s = byId;
    }
    if (!s) s = newSession();
    const turnSessionId = s.id;
                                                                            
                                                                               
    if (!fromQueue && !opts?.resumeMarker && /^(resume|continue)[.!]?$/i.test(text) && !streamManager.isActive(s.id)) {
      const lastAssistant = [...s.messages].reverse().find((m) => m.role === 'assistant');
      const recoverable = !!lastAssistant?.error
        && hasUsefulPartialWork(lastAssistant)
        && (!!lastAssistant.turnCheckpoint?.interrupted || !lastAssistant.turnCheckpoint);
      if (recoverable) {
        clearComposer(s.id);
        return resumeInterruptedTurn();
      }
    }
                                                                              
                                                                           
                                                         
    const queuedHasAttachments = fromQueue && (opts?.queueAttachments?.length || 0) > 0;
    if (!queuedHasAttachments && text.startsWith('!') && text.trim().length > 1) {
      const command = text.slice(1).trim();
      clearComposer(s.id);
      addMessage(s.id, stampQueueReceipt({ id: nanoid(), role: 'user', content: text, ts: Date.now() }));
      opts?.onQueueAccepted?.();
      try {
        const result = await window.api.shell.run(s.id, command);
        addMessage(s.id, {
          id: nanoid(),
          role: 'assistant',
          content: result.ok ? (result.content || '(no output)') : `Shell command failed: ${result.error || 'unknown error'}`,
          ts: Date.now(),
          error: result.ok ? undefined : result.error || 'shell command failed',
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        addMessage(s.id, {
          id: nanoid(),
          role: 'assistant',
          content: `Shell command failed: ${message}`,
          ts: Date.now(),
          error: message,
        });
      }
                                                                             
      resumeVoiceCallIfActive(s.id);
      return true;
    }

                                                                                 
                                                                                 
                                                                             
                                                                               
    if (!fromQueue && !queuedHasAttachments && text && text.startsWith('/')) {
      const handled = await handleSlash(text);
      if (handled) {
        clearComposer(s.id);
        resumeVoiceCallIfActive(s.id);
        return true;
      }
      const routine = await findRoutineCommandTrigger(text);
      if (routine) {
        const result = await window.api.routine.trigger({ id: routine.id, source: 'command', input: text });
        const info = result.ok
          ? `### Routine command fired: ${routine.name}`
          : `Routine command failed: ${result.error || 'unknown error'}`;
        addInfoMessage(info);
        clearComposer(s.id);
        resumeVoiceCallIfActive(s.id);
        return true;
      }
                                                                               
                                                                             
                                                                                  
                                                                                 
      if (looksLikeSlashCommand(text)) {
        const name = slashCommandName(text);
        toast({ title: 'Unknown command', body: `${name} isn't a command. Type / to see the list.`, tone: 'warn', ttl: 3200 });
        clearComposer(s.id);
        resumeVoiceCallIfActive(s.id);
        return true;
      }
    }

    if (!fromQueue && !queuedHasAttachments && text) {
      const routine = await findRoutinePromptTrigger(text);
      if (routine) {
        const result = await window.api.routine.trigger({ id: routine.id, source: 'prompt', input: text });
        const info = result.ok
          ? `### Routine prompt fired: ${routine.name}`
          : `Routine prompt failed: ${result.error || 'unknown error'}`;
        addInfoMessage(info);
        clearComposer(s.id);
        resumeVoiceCallIfActive(s.id);
        return true;
      }
    }

    const turnProvider: AIProvider = s.provider || providerForModel(s.model);
                                                                              
                                                                              
    const liveCredentials = useSessions.getState();
    if (turnProvider === 'claude' && !liveCredentials.apiKey && !liveCredentials.auth.signedIn) {
      const signInError = 'Claude is not signed in. Open Settings (gear icon) and sign in before using Claude models.';
      const live = useSessions.getState().sessions.find((x) => x.id === turnSessionId);
      const last = live?.messages?.[live.messages.length - 1];
                                                                             
                                                                          
      if (!fromQueue || last?.error !== signInError) {
        addMessage(s.id, {
          id: nanoid(),
          role: 'assistant',
          content: '',
          ts: Date.now(),
          error: signInError,
        });
      }
      resumeVoiceCallIfActive(s.id);
      return false;
    }

    // A model turn projects                                                    
                                                                                  
                                                                                 
                                                                                  
    try {
      await useSessions.getState().ensureFullHistory(turnSessionId);
    } catch {
      toast({
        body: 'Could not load the full conversation, so Apex stopped before sending a truncated prompt.',
        tone: 'error',
      });
      resumeVoiceCallIfActive(turnSessionId);
      return false;
    }
    const hydratedTurnSession = useSessions.getState().sessions.find((candidate) => candidate.id === turnSessionId);
    if (!hydratedTurnSession) {
      resumeVoiceCallIfActive(turnSessionId);
      return false;
    }
    s = hydratedTurnSession;

                                                                            
                                                                            
    const frameId = `fr_${nanoid().slice(0, 10)}`;
    const expectedEditorScope = `${s.id}\u0000${s.workspaceDir || ''}`;
    const turnEditorContextAttachment =
      !fromQueue
      && !noComposerAttachments
      && !opts?.resumeMarker
      && !opts?.wakeTurn
      && editorContextAttachment?.visibleState === 'visible'
      && editorContextAttachment.sessionId === s.id
      && editorContextAttachment.scope === expectedEditorScope
        ? editorContextAttachment
        : null;
    const frameSeq =
      Math.max(-1, ...(s.messages || []).map((m) => (typeof m.frameSeq === 'number' ? m.frameSeq : -1))) + 1;
    let userId = '';
                                                                         
                                                                               
                                                                               
                                                                        
    const turnAttachments = fromQueue
      ? (opts?.queueAttachments || []).slice()
      : noComposerAttachments
        ? []
        : pendingAttachments.slice();
                                                                               
                                                                                 
                                                                                  
                                                           





    const warnedExtraction = new Set<string>();
    const warnExtraction = (name: string) => {
      const key = name || '(attachment)';
      if (warnedExtraction.has(key)) return;
      warnedExtraction.add(key);
      toast({
        body: `Could not extract frames from ${key}; the model will only see its metadata`,
        tone: 'warn',
      });
    };
    for (const attArr of [turnAttachments, replayAttachments]) {
      for (let i = 0; i < attArr.length; i++) {
        const a = attArr[i];
        if (a.type === 'video' && a.path && !a.videoFrames) {
          try {
            const fr = await window.api.attachment.videoFrames(a.path, 6);
            if (fr?.length) attArr[i] = { ...a, videoFrames: fr };
          } catch {
            warnExtraction(a.name);
          }
        } else if (a.type === 'video' && !a.path && a.data && !a.videoFrames) {
                                                                                    
                                                                                     
          try {
            const ext = (a.mediaType || '').split('/')[1] || 'mp4';
            const fr = await window.api.attachment.videoFramesFromData(a.data, ext, 6);
            if (fr?.length) attArr[i] = { ...a, videoFrames: fr };
          } catch {
            warnExtraction(a.name);
          }
        } else if (turnProvider === 'openai' && a.type === 'pdf' && a.path && !a.pdfPages) {
          try {
            const pages = await window.api.attachment.pdfPages(a.path, 4);
            if (pages?.length) attArr[i] = { ...a, pdfPages: pages };
          } catch {
            warnExtraction(a.name);
          }
        }
      }
    }
    if (text || turnAttachments.length > 0) {
      userId = nanoid();
      const userMsg: Message = {
        id: userId,
        role: 'user',
        content: text,
        ts: Date.now(),
        attachments: turnAttachments,
        frameId,
        frameSeq,
                                                                            
                                                      
        ...(opts?.resumeMarker ? { resumeMarker: true } : {}),
      };
      addMessage(s.id, stampQueueReceipt(userMsg));
      if (turnEditorContextAttachment) setEditorContextAttachment(null);
                                                                                 
                                                                                  
                                                                           
      void autoBootstrapWorkspaceOnFirstSend(s.workspaceDir);
                                                                          
                                                                               
                                                                               
                                                                               
                                                               
      opts?.onQueueAccepted?.();
                                                                                 
                                                                                   
                                                                                   
                                                                                       
                                                                                  
                                            
      try {
        window.api.mobilePortal?.forwardUserMessage?.(s.id, {
          id: userId,
          text,
          attachments: turnAttachments.map((a) => ({ name: a.name, mime: a.mediaType, type: a.type })),
        });
      } catch { /* portal not enabled / not signed in: no-op */ }
                                                                                 
                                                                           
                                                                              
                                                                                 
                                                                               
                    
      setTodosBySession((prev) => {
        if (!prev[s!.id]) return prev;
        const next = { ...prev };
        delete next[s!.id];
        return next;
      });
      try { void window.api.agent.clearTodos(s.id); } catch {                 }
      if (!fromQueue) {
        clearComposer(s.id);
        setPendingAttachments([]);
      }

      if (s.messages.length === 0) {
        const title = (text || turnAttachments[0]?.name || 'New session').slice(0, 40);
        renameSession(s.id, title.length === 40 ? title + '…' : title, 'auto');
      }

                                                                          
                                                                   
      const sample =
        text +
        ' ' +
        (s.messages || [])
          .slice(-4)
          .map((m) => m.content || '')
          .join(' ');
      const tags = classifySession(sample);
      const cur = useSessions.getState().sessions.find((x) => x.id === s.id);
      if (cur) {
        const same =
          (cur.tags || []).length === tags.length &&
          (cur.tags || []).every((t, i) => t === tags[i]);
        if (!same) updateSession(s.id, { tags });
      }
    }

                                                                                    
                                                                          
    if (s.rateLimitPausedAt) {
      try { updateSession(s.id, { rateLimitPausedAt: undefined }); } catch {              }
    }

                                                                                
                                                                                   
                                                                             
                                                                               
                                        
    let sessionPrimaryName = s.primaryName;
    if (!sessionPrimaryName) {
      const nm = generateAgentName([], s.id);
      sessionPrimaryName = nm;
      try {
        updateSession(s.id, { primaryName: nm, primaryHandle: participantHandle(nm) });
      } catch {                           }
    }

                                                                                                                                                                                 
                                                                              
                                                                                 
                                                                          
                                                                             
                                      
    const chatroomRoster: Participant[] = s.participants || [];
    const chatroomOn = chatroomRoster.length > 0;
                                                                                
    let turnParticipant: Participant | null = null;
    if (chatroomOn) {
      if (opts?.asParticipant) {
                                                                             
                                                                         
        turnParticipant = opts.asParticipant === PRIMARY_ID
          ? null
          : chatroomRoster.find((p) => p.id === opts.asParticipant && p.active) || null;
        if (opts.asParticipant !== PRIMARY_ID && !turnParticipant) {
                                                                                  
          stopChatroomChain(s.id);
          return false;
        }
      } else if (!opts?.resumeMarker) {
                                                                             
                                                                            
                                                                        
                                                                                
                                                                              
                                                                              
                                                                            
                                                         
        const routingRoster = [syntheticPrimaryParticipant(s.model, s.provider, s.effort, sessionPrimaryName), ...chatroomRoster];
        const targets = Array.from(new Set(resolveTurnTargets(text, routingRoster, s.chatMode || 'mention')));
        const first = targets[0] || PRIMARY_ID;
        if (first !== PRIMARY_ID) turnParticipant = chatroomRoster.find((p) => p.id === first) || null;
        const wakeSeed = initialWakeState();
                                                                              
                                                                                 
                                                                                 
                                         
        wakeSeed.woken.push(...targets);
        chatroomChains.set(s.id, {
          queue: targets.slice(1).map((targetId) => ({ targetId })),
          wake: wakeSeed,
          originText: text,
          liveTargetId: first,
        });
        bumpChatroomChains();
      }
    }

                                                                                  
                                                                                 
                                                                               
                                                                             
    let assistantId = nanoid();
    const reqId = nanoid();
                                                                                     
                                                                                   
                                                                                      
                                                                                        
                                                                                        
                                                      
    const stampS = useSessions.getState().sessions.find((x) => x.id === s.id) || s;
    const stampModel = turnParticipant ? turnParticipant.model : stampS.model;
    const stampProvider = turnParticipant ? turnParticipant.provider : stampS.provider;
    addMessage(s.id, {
      id: assistantId,
      role: 'assistant',
      content: '',
      ts: Date.now(),
      streaming: true,
                                                                               
                                                                               
                                         
      model: stampModel,
      provider: stampProvider,
      effort: turnParticipant ? turnParticipant.effort : (stampS.fast ? 'fast' : stampS.effort),
      turnCheckpoint: {
        requestId: reqId,
        seq: 0,
        provider: stampProvider,
        model: stampModel,
        updatedAt: Date.now(),
      },
      streamRoundBase: {
        v: 2,
        epoch: 0,
        contentLength: 0,
        thinkingLength: 0,
        toolCallCount: 0,
      },
      ...(turnParticipant ? { authorId: turnParticipant.id } : {}),
      frameId,
      frameSeq,
    });
                                                                               
                                                                             
                                           
    const sId = s.id;

                                                                             
                                                                          
    function messageStillExists(): boolean {
      const live = useSessions.getState().sessions.find((x) => x.id === sId);
      if (!live) return false;
      return live.messages.some((m: any) => m.id === assistantId);
    }

                                                                                                                                                               
                                                                               
                                                                               
                                                                              
                                                                                 
                                                                          
                                                                               
                                                                          
                                                                           
                                                                         
                                                                             
                                                                             
                                                       
    let roundBase: {
      content: string;
      toolCallCount: number;
      thinking: string;
      thinkingStartedAt?: number;
      thinkingMs?: number;
    } = {
      content: '',
      toolCallCount: 0,
      thinking: '',
    };
    const captureRoundBase = () => {
      const live = useSessions.getState().sessions.find((x) => x.id === sId);
      const m = live?.messages.find((mm: any) => mm.id === assistantId);
      if (!m) return;
      const durableBase = m.streamRoundBase;
      const toolCallCount = Math.max(0, Math.min(
        (m.toolCalls || []).length,
        Number(durableBase?.toolCallCount ?? durableBase?.toolCallIds?.length ?? 0) || 0,
      ));
      roundBase = {
        content: durableBase ? String(m.content || '').slice(0, durableBase.contentLength) : '',
        toolCallCount,
        thinking: durableBase ? String(m.thinking || '').slice(0, durableBase.thinkingLength) : '',
        thinkingStartedAt: durableBase?.thinkingStartedAt,
        thinkingMs: durableBase?.thinkingMs,
      };
    };
    const rollbackToRoundBase = async () => {
      const durable = await useSessions.getState().resetMessageStream(sId, assistantId, {
        content: roundBase.content,
        thinking: roundBase.thinking,
        hadThinking: roundBase.thinkingStartedAt != null
          || roundBase.thinkingMs != null
          || roundBase.thinking.length > 0,
        thinkingStartedAt: roundBase.thinkingStartedAt,
        thinkingMs: roundBase.thinkingMs,
        toolCallCount: roundBase.toolCallCount,
      });
      thinkClockStarted = roundBase.thinkingStartedAt != null;
      return durable;
    };

                                                                             
                                                                          
                                                       
    {
      const prevReq = streamManager.activeReqId(sId);
      if (prevReq && prevReq !== reqId) {
        await cancelStreamPreservingSteers(sId, prevReq);
      }
    }
    const offFns: Array<() => void> = [];
                                                                                 
                                                                                  
                                                                                  
                                                                                 
                                                                 
    const streamStartedAt = Date.now();
    let lastSemanticProgressAt = streamStartedAt;
    let lastTransportHeartbeatAt = 0;
    let lastAuthoritativeProviderProgressAt = streamStartedAt;
    let authoritativeProviderDeadlineAt = 0;
    let declaredLongWaitDeadlineAt = 0;
    let healthProbeIssuedForProgressAt = 0;
    let semanticStallTriggered = false;
    let lastProviderProgressKey = JSON.stringify(s.providerState?.openai || {});
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    const markSemanticProgress = (at = Date.now()) => {
      lastSemanticProgressAt = Math.max(lastSemanticProgressAt, at);
      scheduleSemanticWatchdog();
    };
    const noteAuthoritativeProviderProgress = (at: unknown) => {
      const progressAt = Number(at);
      if (!Number.isFinite(progressAt) || progressAt <= lastAuthoritativeProviderProgressAt) return;
      lastAuthoritativeProviderProgressAt = progressAt;
      markSemanticProgress(progressAt);
    };
    let cleanedUp = false;
    let streamOwnershipGeneration = 0;
    function cleanup() {
      if (cleanedUp) return;
      streamOwnershipGeneration += 1;
      cleanedUp = true;
                                                                                 
                                                                              
      try {
        if ((chunkBuffer || thinkBuffer) && messageStillExists()) {
          if (chunkBuffer) { const t = chunkBuffer; chunkBuffer = ''; appendToMessage(sId, assistantId, t); }
          if (thinkBuffer) { const t = thinkBuffer; thinkBuffer = ''; appendThinking(sId, assistantId, t); }
        }
      } catch {                         }
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
      try { clearFlushTimer(); } catch {}
      for (const fn of offFns) {
        try { fn(); } catch {}
      }
      streamManager.unregister(sId, reqId);
                                                                                  
                                                                               
      pendingSteerSegmentIds.delete(reqId);
      pendingGuidanceToneRef.current.delete(reqId);
                                                                             
                                                                            
                                                                                 
                                                                               
                                                                                    
                                                                            
                                                                            
                                                                     
                                                                    
      try {
        const live = useSessions.getState().sessions.find((x) => x.id === sId);
        const m = live?.messages.find((mm: any) => mm.id === assistantId);
                                                                                   
                                                                               
                                                                              
                                                                                      
                                                                                
                                                                          
        if (m && (m.streaming || (m.thinkingStartedAt != null && m.thinkingMs == null))) finalizeMessage(sId, assistantId);
      } catch {              }
                                                                                 
                                                                             
                                                                     
      setSessionStreaming(sId, false);
      clearStopAfterToolPending(sId);
    }

                                                                                 
                                                                                 
                                                                              
    let pendingToolCheckpoint: Promise<boolean> = Promise.resolve(true);
    let terminalSettlement: Promise<void> | null = null;
    async function finishTerminalStream(patch: Partial<Message> = {}): Promise<void> {
      if (terminalSettlement) return terminalSettlement;
      terminalSettlement = (async () => {
        try {
                                                                                 
                                                                                
                                      
          try { flushChunkBuffer(); } catch {}
          try { flushThinkBuffer(); } catch {}
          if (!messageStillExists()) return;

          if (patch.error) {
            try { await pendingToolCheckpoint; } catch {}
            const live = useSessions.getState().sessions
              .find((session) => session.id === sId)
              ?.messages.find((message) => message.id === assistantId);
            const prior = live?.turnCheckpoint;
            const at = Date.now();
            const error = String(patch.error);
            const reason = isRateLimitError(error)
              ? 'rate-limit'
              : /stalled|no activity/i.test(error)
                ? 'stall'
                : /before streaming|pre-?flight/i.test(error)
                  ? 'preflight'
                  : 'provider-error';
            finalizeMessage(sId, assistantId, {
              ...patch,
              limitInterrupted: patch.limitInterrupted || isRateLimitError(error) || undefined,
              turnCheckpoint: {
                requestId: prior?.requestId || reqId,
                seq: Math.max(0, prior?.seq || 0) + 1,
                provider: prior?.provider || live?.provider,
                model: prior?.model || live?.model,
                updatedAt: at,
                receipts: prior?.receipts,
                interrupted: {
                  status: 'interrupted',
                  reason,
                  error,
                  at,
                  resumeCount: prior?.interrupted?.resumeCount || 0,
                },
              },
            });
                                                                           
                                                               
            await forcePersistNow(sId);
          } else {
            finalizeMessage(sId, assistantId, patch);
          }
        } catch {                                                    }
        finally {
          try { setSessionStreaming(sId, false); }
          finally { cleanup(); }
        }
      })();
      return terminalSettlement;
    }
    const failClosedStreamDurability = async (reason: string): Promise<void> => {
      try {
        const receipt = await window.api.claude.cancelNow(reqId);
        queueDrain.queueUnconsumedSteers(sId, reqId, receipt?.unconsumed || []);
      } catch {}
      await finishTerminalStream({ error: reason });
    };
    streamManager.register(sId, reqId, cleanup);

    setSessionStreaming(sId, true);

    const RENDER_HEARTBEAT_GRACE_MS = 60_000;
    function scheduleSemanticWatchdog(): void {
      if (cleanedUp || semanticStallTriggered) return;
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
      const now = Date.now();
      const baseDeadline = healthProbeIssuedForProgressAt === lastSemanticProgressAt
        ? lastSemanticProgressAt + NO_WORK_SETTLE_MS
        : lastSemanticProgressAt + NO_WORK_HEALTH_PROBE_MS;
      const transportExpiryAt = lastTransportHeartbeatAt + RENDER_HEARTBEAT_GRACE_MS;
      const authoritativeWaitDeadlineAt = Math.max(authoritativeProviderDeadlineAt, declaredLongWaitDeadlineAt);
      const authoritativeWaitExpiryAt = authoritativeWaitDeadlineAt > now && transportExpiryAt > now
        ? Math.min(authoritativeWaitDeadlineAt, transportExpiryAt) + 1
        : 0;
      const nextAt = Math.max(baseDeadline, authoritativeWaitExpiryAt);
      stallTimer = setTimeout(runSemanticWatchdog, Math.max(0, nextAt - now));
    }
    function runSemanticWatchdog(): void {
      stallTimer = null;
      if (cleanedUp || semanticStallTriggered) return;
      const now = Date.now();
      const action = semanticStallAction({
        now,
        lastSemanticProgressAt,
        probeMs: NO_WORK_HEALTH_PROBE_MS,
        settleMs: NO_WORK_SETTLE_MS,
        lastTransportHeartbeatAt,
        transportGraceMs: RENDER_HEARTBEAT_GRACE_MS,
        authoritativeProviderDeadlineAt,
        declaredLongWaitDeadlineAt,
        healthProbeIssuedForProgressAt,
      });
      if (action === 'probe') {
                                                                                 
                                                                               
                                                                              
        healthProbeIssuedForProgressAt = lastSemanticProgressAt;
        try { void window.api.agentTools.health().catch(() => undefined); } catch {}
        scheduleSemanticWatchdog();
        return;
      }
      if (action !== 'settle') {
        scheduleSemanticWatchdog();
        return;
      }
      const live = useSessions.getState().sessions.find((x) => x.id === sId);
      const msg = live?.messages.find((m: any) => m.id === assistantId);
      if (!msg) { cleanup(); return; }
                                                                              
                                                                                
      semanticStallTriggered = true;
      try {
        void window.api.claude.cancel(reqId).then((receipt) => {
          if (receipt?.unconsumed?.length) {
            queueDrain.queueUnconsumedSteers(sId, reqId, receipt.unconsumed);
            queueDrain.notifyTurnEnded(sId);
          }
        }).catch(() => {});
      } catch {}
      void finishTerminalStream({
        error: `Response stalled. No text, thinking, tool, usage, or provider progress for ${Math.round(NO_WORK_SETTLE_MS / 1000)}s. Press Resume to continue.`,
      }).then(() => queueDrain.notifyTurnEnded(sId));
    }
    scheduleSemanticWatchdog();

    // Adaptive chunk coalescer.                                              
                                                                         
                                                                              
                                                                              
                                                                               
                                                                               
                                                                                
                                                                             
                                                                                 
    const STREAM_FLUSH_FG_MS = 33;
    const STREAM_FLUSH_BG_MS = 200;
    const STREAM_FLUSH_HIDDEN_MS = 1000;
    let chunkBuffer = '';
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let lastFlushAt = 0;
    function clearFlushTimer() {
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    }
    function flushChunkBuffer() {
      clearFlushTimer();
      if (!chunkBuffer || cleanedUp) return;
      if (!messageStillExists()) {
        chunkBuffer = '';
        cleanup();
        return;
      }
      const t = chunkBuffer;
      chunkBuffer = '';
      lastFlushAt = performance.now();
      appendToMessage(sId, assistantId, t);
    }
    function scheduleChunkFlush() {
      if (cleanedUp || flushTimer) return;
      let interval = STREAM_FLUSH_FG_MS;
      try {
        const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
        if (hidden) interval = STREAM_FLUSH_HIDDEN_MS;
        else if (sId !== useSessions.getState().activeId) interval = STREAM_FLUSH_BG_MS;
      } catch {                                     }
      const due = lastFlushAt + interval - performance.now();
      if (due <= 0) { flushChunkBuffer(); return; }
      flushTimer = setTimeout(flushChunkBuffer, Math.min(interval, Math.max(0, due)));
    }

    offFns.push(window.api.claude.onChunk(reqId, (t) => {
      if (!t) return;
      markSemanticProgress();
      chunkBuffer += t;
      if (sId === sessionRef.current?.id) bumpLiveTokens(t.length);
                                                                                   
                                                                                  
                                                                                  
                                                                 
      if (voiceCallRef.current && sId === (sessionRef.current?.id || targetId)) {
        try { voiceCallRef.current.enqueueSpeak(t); } catch {              }
      }
      scheduleChunkFlush();
    }));
                                                                           
                                                                       
    let thinkBuffer = '';
    let thinkRaf = false;
    let thinkClockStarted = false;
    let thinkBgTimer: ReturnType<typeof setTimeout> | null = null;
    function flushThinkBuffer() {
      thinkRaf = false;
      if (thinkBgTimer) { clearTimeout(thinkBgTimer); thinkBgTimer = null; }
      if (!thinkBuffer) return;
      if (!messageStillExists()) return;
      const t = thinkBuffer;
      thinkBuffer = '';
      appendThinking(sId, assistantId, t);
    }
    offFns.push(window.api.claude.onThinking(reqId, (t) => {
      markSemanticProgress();
                                                                             
                                                                              
                                                                            
                                                                                  
                                                                               
                                                                                
                                                                               
                                                                                 
                                                                                  
                                                                               
                                                                               
                                                            
      if (!thinkClockStarted && messageStillExists()) {
        thinkClockStarted = true;
        appendThinking(sId, assistantId, '');
      }
      if (!t) return;
      thinkBuffer += t;
      if (sId === sessionRef.current?.id) bumpLiveTokens(t.length);
      if (!thinkRaf) {
        thinkRaf = true;
        requestAnimationFrame(flushThinkBuffer);
                                                                            
                                                                                
                                                                          
                                                                               
                                                                    
        if (!thinkBgTimer) {
          const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
          thinkBgTimer = setTimeout(flushThinkBuffer, hidden ? STREAM_FLUSH_HIDDEN_MS : STREAM_FLUSH_BG_MS);
        }
      }
    }));
                                                                              
                                                                           
                                                                               
                                                                         
                                                                              
                                                                              
                                                                          
                                                                               
                                                                      
    offFns.push(window.api.claude.onReset(reqId, async () => {
      const resetGeneration = streamOwnershipGeneration;
      const ownsReset = () => streamResetStillOwned({
        resetGeneration,
        currentGeneration: streamOwnershipGeneration,
        requestId: reqId,
        activeRequestId: streamManager.activeReqId(sId) ?? undefined,
        cleanedUp,
        messageExists: messageStillExists(),
      });
      if (!ownsReset()) return;
      markSemanticProgress();
      chunkBuffer = '';
      thinkBuffer = '';
      if (sId === sessionRef.current?.id) resetLiveTokens();
                                                                               
                                                             
      const toolCheckpointDurable = await pendingToolCheckpoint.catch(() => false);
      if (!ownsReset()) return;
      if (!toolCheckpointDurable) {
        await failClosedStreamDurability('Tool receipt persistence failed before provider retry.');
        return;
      }
      const resetDurable = messageStillExists() ? await rollbackToRoundBase() : true;
      if (!ownsReset()) return;
      if (!resetDurable) {
        await failClosedStreamDurability('Round rollback persistence failed before provider retry.');
        return;
      }
                                                                          
                                                                  
      if (voiceCallRef.current && sId === (sessionRef.current?.id || targetId)) {
        try { voiceCallRef.current.cancelSpeak(); } catch {              }
      }
    }));
    offFns.push(window.api.claude.onDone(reqId, async () => {
      try {
                                                                                 
        if (chunkBuffer) {
          const t = chunkBuffer;
          chunkBuffer = '';
          if (messageStillExists()) appendToMessage(sId, assistantId, t);
        }
                                                                                   
                                                                                
                                                                    
        if (thinkBuffer) {
          const t = thinkBuffer;
          thinkBuffer = '';
          if (messageStillExists()) appendThinking(sId, assistantId, t);
        }
      } finally {
        await finishTerminalStream();
      }
                                                                                 
                                                                                  
                                                                                    
                                                                                     
                                                                                 
      if (voiceCallRef.current && sId === (sessionRef.current?.id || targetId)) {
        try { voiceCallRef.current.finishSpeak(); } catch {              }
      } else {
        void maybeSpeakAssistantMessage(sId, assistantId);
      }
                                                                                 
                                                                           
                                                   
      window.api.window.notify({
        title: 'Agent finished',
        body: useSessions.getState().sessions.find((x) => x.id === sId)?.title || s?.title || '',
        silent: true,
      });
                                                                              
                                                                        
                                                                            
                                                                            
      try { advanceChatroomChain(sId, turnParticipant ? turnParticipant.id : PRIMARY_ID, assistantId); } catch {                                                    }
                                                                               
                                                                         
      queueDrain.notifyTurnEnded(sId);
    }));
    offFns.push(window.api.claude.onError(reqId, async (err) => {
      const limitHit = isRateLimitError(err);
                                                                              
                                                                    
      if (limitHit) {
        try { updateSession(sId, { rateLimitPausedAt: Date.now() }); } catch {              }
      }
      await finishTerminalStream({ error: err, limitInterrupted: limitHit || undefined });
                                                                            
      if (voiceCallRef.current && sId === (sessionRef.current?.id || targetId)) {
        try { voiceCallRef.current.finishSpeak(); } catch {              }
      }
      stopChatroomChain(sId);
      queueDrain.notifyTurnEnded(sId);
    }));
    // Steer lifecycle                  
                                                                                     
                                                                    
                                                                                     
                                                                                 
    offFns.push(window.api.claude.onSteer(reqId, (info) => {
      if (info?.injected && info.text) {
        const deliveredTone = consumePendingGuidanceTone(
          pendingGuidanceToneRef.current,
          reqId,
          info.assistantMessageId,
        ) ?? 'note';
                                                                                   
                                                                                  
                                                                                        
                                                             
        if (chunkBuffer) {
          const t = chunkBuffer; chunkBuffer = '';
          if (messageStillExists()) appendToMessage(sId, assistantId, t);
        }
        if (thinkBuffer) {
          const t = thinkBuffer; thinkBuffer = '';
          if (messageStillExists()) appendThinking(sId, assistantId, t);
        }
        if (messageStillExists()) finalizeMessage(sId, assistantId);
        addMessage(sId, { id: nanoid(), role: 'user', content: info.text, ts: Date.now(), steered: true });
                                                                                      
                                                                                     
                                                                                      
                                                                          
        const stashed = pendingSteerSegmentIds.get(reqId);
        pendingSteerSegmentIds.delete(reqId);
        const carried = (typeof info.assistantMessageId === 'string' && info.assistantMessageId) || stashed;
        const nextId = carried || nanoid();
                                                                              
                                                                                 
                                                                            
                                                         
        const stampS2 = useSessions.getState().sessions.find((x) => x.id === sId) || s;
        addMessage(sId, {
          id: nextId,
          role: 'assistant',
          content: '',
          ts: Date.now(),
          streaming: true,
          model: turnParticipant ? turnParticipant.model : stampS2.model,
          provider: turnParticipant ? turnParticipant.provider : stampS2.provider,
          effort: turnParticipant ? turnParticipant.effort : (stampS2.fast ? 'fast' : stampS2.effort),
          turnCheckpoint: {
            requestId: reqId,
            seq: 0,
            provider: turnParticipant ? turnParticipant.provider : stampS2.provider,
            model: turnParticipant ? turnParticipant.model : stampS2.model,
            updatedAt: Date.now(),
          },
          streamRoundBase: {
            v: 2,
            epoch: 0,
            contentLength: 0,
            thinkingLength: 0,
            toolCallCount: 0,
          },
                                                                              
                             
          ...(turnParticipant ? { authorId: turnParticipant.id } : {}),
          frameId,
          frameSeq,
        });
        assistantId = nextId;                                                    
                                                                                   
                                                                                
        if (!carried) { try { void window.api.claude.setAssistantId(reqId, nextId); } catch {} }
        thinkClockStarted = false;
                                                                
        roundBase = {
          content: '',
          toolCallCount: 0,
          thinking: '',
          thinkingStartedAt: undefined,
          thinkingMs: undefined,
        };
        showSteerNoteReceipt(
          deliveredTone === 'note' ? 'note' : 'steer',
          'landed',
          deliveredTone === 'note' ? 'Note received · Staying on course' : 'Steer landed · Applying now',
        );
      }
      if (info?.unconsumed?.length) {
        queueDrain.queueUnconsumedSteers(sId, reqId, info.unconsumed);
        pendingGuidanceToneRef.current.delete(reqId);
        showSteerNoteReceipt('queue', 'queued', 'Turn finished · Guidance queued next');
      }
    }));
    offFns.push(window.api.claude.onToolUse(reqId, (info) => {
      markSemanticProgress();
      if (!info.complete) return;
      if (!messageStillExists()) { cleanup(); return; }
                                                                                   
                                                                                 
                                                                                  
                                                                                    
                                                                                 
                                                 
      flushChunkBuffer();
      upsertToolCall(sId, assistantId, {
        id: info.id,
        name: info.name,
        input: info.input,
        inProgress: true,
      });
    }));
    offFns.push(window.api.claude.onToolResult(reqId, async (info) => {
      markSemanticProgress();
      if (!messageStillExists()) { cleanup(); return; }
      flushChunkBuffer();
      flushThinkBuffer();
      const completedCall = {
        id: info.id,
        name: info.name,
        result: info.result,
        inProgress: false,
      };
                                                                              
                                                                                   
      pendingToolCheckpoint = pendingToolCheckpoint
        .catch(() => false)
        .then(() => checkpointToolResult(sId, assistantId, reqId, completedCall));
      const toolCheckpointDurable = await pendingToolCheckpoint;
      if (!toolCheckpointDurable) {
        await failClosedStreamDurability('Tool receipt persistence failed.');
        return;
      }
      if (!messageStillExists()) return;
                                                                                 
                                                                              
      captureRoundBase();
    }));
    offFns.push(window.api.claude.onUsage(reqId, (u) => {
      markSemanticProgress();
      if (!messageStillExists()) { cleanup(); return; }
      setMessageUsage(sId, assistantId, u);
                                                                                
                                                                               
                                                                
      if (sId === sessionRef.current?.id) resetLiveTokens();
    }));
                                                                                
                                                                      
    offFns.push(window.api.claude.onHeartbeat(reqId, (info) => {
      if (info?.requestId && info.requestId !== reqId) return;
      const now = Date.now();
      lastTransportHeartbeatAt = now;
                                                                              
                                                                                 
                                                                             
      noteAuthoritativeProviderProgress(info?.lastProgressAt);
      const hasAuthoritativeProviderLease = info?.status === 'active'
        && info.phase === 'provider'
        && typeof info.hardDeadlineAt === 'number'
        && info.hardDeadlineAt > now;
      authoritativeProviderDeadlineAt = hasAuthoritativeProviderLease ? info.hardDeadlineAt : 0;
      const toolNames = Array.isArray(info?.toolNames) ? info.toolNames : [];
      const hasDeclaredLongWait = info?.status === 'active'
        && (info.phase === 'tool' || info.phase === 'subagent-wait')
        && typeof info.hardDeadlineAt === 'number'
        && info.hardDeadlineAt > now
        && toolNames.some((name) => LONG_WAIT_TOOL_SET.has(name));
      declaredLongWaitDeadlineAt = hasDeclaredLongWait ? info.hardDeadlineAt : 0;
      scheduleSemanticWatchdog();
      if (!messageStillExists()) cleanup();
    }));
    offFns.push(window.api.claude.onProviderState(reqId, (info) => {
      if (!info || info.provider !== 'openai') return;
      const state = (info.state || {}) as SessionProviderState;
      const providerProgressKey = JSON.stringify(state.openai || {});
      if (providerProgressKey !== lastProviderProgressKey) {
        lastProviderProgressKey = providerProgressKey;
        markSemanticProgress();
      }
      const live = useSessions.getState().sessions.find((x) => x.id === sId);
      updateSession(sId, {
        provider: 'openai',
        providerState: {
          ...(live?.providerState || {}),
          ...state,
          openai: {
            ...(live?.providerState?.openai || {}),
            ...(state.openai || {}),
          },
        },
      });
    }));

                                                                             
                                                                         
    const fresh = useSessions.getState().sessions.find((x) => x.id === sId) || s;
                                                                                   
                                                                                    
                                                                                   
                                                                                
                                                                                  
                                                                                   
                                        











    const outgoingModel = migrateModelId(fresh.model || s.model) || fresh.model || s.model;
    const outgoingProvider: AIProvider = fresh.provider || providerForModel(outgoingModel);
    const providerProjectionMessages = projectMessagesForContextBoundary(fresh);
    let lastToolProvider: AIProvider | undefined;
    for (let i = providerProjectionMessages.length - 1; i >= 0; i--) {
      const m = providerProjectionMessages[i];
      if (m.id === assistantId || m.role !== 'assistant' || m.streaming) continue;
      if (!(m.toolCalls || []).some((c) => c.id && !c.inProgress)) continue;
      lastToolProvider = (m.provider as AIProvider) || providerForModel(m.model || outgoingModel);
      break;
    }
    const providerSwitched = !!lastToolProvider && lastToolProvider !== outgoingProvider;
    const priorProviderError = providerSwitched
      ? String([...providerProjectionMessages].reverse().find((m) =>
          m.id !== assistantId && m.role === 'assistant' && !m.streaming && !!m.error,
        )?.error || '').replace(/\s+/g, ' ').trim().slice(0, 800)
      : '';
    const priorToolCallIds: string[] = [];
    if (providerSwitched) {
      for (const m of fresh.messages) {
        if (m.id === assistantId || m.role !== 'assistant' || m.streaming) continue;
        for (const c of m.toolCalls || []) if (c.id && !c.inProgress) priorToolCallIds.push(c.id);
      }
    }
    let carriedToolImages: Array<{ callId: string; media_type: string; data: string }> = [];
    if (providerSwitched && priorToolCallIds.length) {
      const toolIdsForImages = priorToolCallIds.slice(-120);
      try {
        const resolved = await window.api.attachment.resolveToolImages(sId, toolIdsForImages);
        if (Array.isArray(resolved)) carriedToolImages = resolved;
      } catch {                                                                        }
      if (priorToolCallIds.length > 120) {
        carriedToolImages.push({
          callId: 'truncation-notice',
          media_type: 'text/plain',
          data: btoa(`[truncated: only the last 120 of ${priorToolCallIds.length} tool images were attached after provider switch]`),
        });
      }
    }
    const apiMessages = providerProjectionMessages
      .filter((m) => !m.error && m.id !== assistantId)
      .map((mRaw) => {
                                                                       
                                                                            
                                                                        
        const m = mRaw.role === 'assistant' && mRaw.content
          ? { ...mRaw, content: stripReconnectNotices(mRaw.content) }
          : mRaw;
                                                                                
                                                                                 
                                                                                
                                                      
        const toolRecord = m.role === 'assistant' && !m.streaming && m.toolCalls?.length
          ? toolActivityRecord(m.toolCalls)
          : '';
        if (m.role === 'user' && m.attachments?.length) {
          const blocks: unknown[] = [];
          for (const a of m.attachments) {
            if (a.type === 'image' && a.data && a.mediaType) {
              blocks.push({
                type: 'image',
                source: { type: 'base64', media_type: a.mediaType, data: a.data },
              });
            } else if (a.type === 'video' && a.videoFrames?.length) {
                                                                             
                                                                                 
              blocks.push({ type: 'text', text: `<video name="${a.name}" frames="${a.videoFrames.length}" note="evenly-sampled stills from the clip, in order">` });
              for (const fr of a.videoFrames) {
                blocks.push({ type: 'image', source: { type: 'base64', media_type: fr.media_type, data: fr.data } });
              }
              blocks.push({ type: 'text', text: '</video>' });
            } else if (a.type === 'pdf' && a.data) {
                                                                             
              blocks.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: a.data } });
            } else if (a.type === 'note' || a.type === 'audio') {
              const fileNote = a.type === 'audio' ? 'audio file the model cannot hear; metadata only' : 'binary file the model cannot directly view; metadata only';
              blocks.push({ type: 'text', text: `<file name="${a.name}" type="${a.mediaType || 'application/octet-stream'}" size="${a.size}" note="${fileNote}" />` });
            } else if (a.type === 'text' && a.text) {
              blocks.push({ type: 'text', text: `<file name="${a.name}">\n${a.text}\n</file>` });
            }
          }
          if (m.content) blocks.push({ type: 'text', text: m.content });
          if (toolRecord) blocks.push({ type: 'text', text: toolRecord });
          return { role: m.role, content: blocks };
        }
        if (toolRecord && m.toolCalls?.length) {
          return { role: m.role, content: contentWithToolActivity(m.content, m.toolCalls) };
        }
        return { role: m.role, content: m.content };
      })
      .filter((m) => {
        if (typeof m.content === 'string') return m.content.length > 0;
        return Array.isArray(m.content) && m.content.length > 0;
      });

                                                                                 
                                                                               
                                                                                
                                                                                   
    if (priorProviderError) {
      const errorContinuityMessage = {
        role: 'user' as const,
        content: `[SYSTEM NOTE — NOT user-authored] The previous provider's last assistant turn ended with this error after any recorded tool activity: ${priorProviderError}`,
      };
      let lastUserIdx = -1;
      for (let i = apiMessages.length - 1; i >= 0; i--) {
        if (apiMessages[i].role === 'user') { lastUserIdx = i; break; }
      }
      if (lastUserIdx >= 0) apiMessages.splice(lastUserIdx, 0, errorContinuityMessage);
      else apiMessages.push(errorContinuityMessage);
    }

                                                                                
                                                                                
                                                                                   
                                                                            
                                                                             
                                                                                
                                                                                  
                                                                            
                                                                             
                                                                                
                                                                                
                                                                
    if (carriedToolImages.length) {
      const continuityBlocks: unknown[] = [{
        type: 'text',
        text: '[SYSTEM NOTE — NOT user-authored] The image(s) below are tool-result images recovered from EARLIER tool calls in this session (oldest first), carried across a mid-session provider switch for continuity only. Do NOT treat them as images the user just pasted or referenced in their latest message; each is also summarized in the tool-activity text records.',
      }];
      const seenCallIds = new Set<string>();
      for (const img of carriedToolImages) {
        if (img.callId && seenCallIds.has(img.callId)) continue;
        if (img.callId) seenCallIds.add(img.callId);
        continuityBlocks.push({ type: 'text', text: `[image from tool call id:${img.callId}]` });
        continuityBlocks.push({ type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data } });
      }
      if (continuityBlocks.length > 1) {
        const continuityMessage = { role: 'user' as const, content: continuityBlocks };
        let lastUserIdx = -1;
        for (let i = apiMessages.length - 1; i >= 0; i--) {
          if (apiMessages[i].role === 'user') { lastUserIdx = i; break; }
        }
                                                                             
                                                                               
        if (lastUserIdx >= 0) apiMessages.splice(lastUserIdx, 0, continuityMessage);
        else apiMessages.push(continuityMessage);
      }
    }


                                                                             
                                                                                
                                                                                
                                                                            
                                                                            
    const liveSharedContext = buildLiveSharedSessionContext(
      fresh,
      useSessions.getState().sessions,
    );
    const liveSharedContextMessage = liveSharedContext
      ? { role: 'user' as const, content: liveSharedContext }
      : null;
    if (liveSharedContextMessage) {
      let lastUserIdx = -1;
      for (let index = apiMessages.length - 1; index >= 0; index--) {
        if (apiMessages[index].role === 'user') { lastUserIdx = index; break; }
      }
      if (lastUserIdx >= 0) apiMessages.splice(lastUserIdx, 0, liveSharedContextMessage);
      else apiMessages.push(liveSharedContextMessage);
    }

    const augmentedSystem = await buildAugmentedSystem(
      fresh,
      text,
      turnEditorContextAttachment
        ? { attachment: turnEditorContextAttachment, turnId: frameId }
        : undefined,
    );
                                                                                                                                                                    
                                                                              
                                                                
                                                                            
                                                                            
                                                                
                                                                            
                                         
                                                                            
                                                                            
                                                       
                                                                       
                                                             
    const liveTurnPart: Participant | null = turnParticipant
      ? ((fresh.participants || []).find((p) => p.id === turnParticipant!.id) || turnParticipant)
      : null;
    const primaryModelId = migrateModelId(fresh.model || s.model) || fresh.model || s.model;
    const pName = fresh.primaryName || 'Primary';
    const pHandle = fresh.primaryHandle || participantHandle(pName);
    const chatroomApiMessages = chatroomOn
      ? projectHistoryFor(
          liveTurnPart,
          providerProjectionMessages.filter((m) => !m.error && m.id !== assistantId),
          fresh.participants || [],
          { handle: pHandle },
        )
      : null;
                                                                               
                                                                                   
    if (chatroomApiMessages && liveSharedContextMessage) {
      let lastUserIdx = -1;
      for (let index = chatroomApiMessages.length - 1; index >= 0; index--) {
        if (chatroomApiMessages[index].role === 'user') { lastUserIdx = index; break; }
      }
      if (lastUserIdx >= 0) chatroomApiMessages.splice(lastUserIdx, 0, liveSharedContextMessage);
      else chatroomApiMessages.push(liveSharedContextMessage);
    }
    const chatroomSystem = chatroomOn
      ? augmentedSystem + chatroomPreamble(liveTurnPart, fresh.participants || [], primaryModelId, fresh.chatMode || 'mention', { name: pName, handle: pHandle })
      : augmentedSystem;
    const payloadModel = liveTurnPart
      ? (migrateModelId(liveTurnPart.model) || liveTurnPart.model)
      : primaryModelId;
    const payloadProvider: AIProvider = liveTurnPart
      ? liveTurnPart.provider
      : (fresh.provider || providerForModel(payloadModel));
    const payloadFast = liveTurnPart
      ? { fast: false, fastMode: false }
      : normalizeSessionFastFlags(
        payloadModel,
        payloadProvider,
        fresh.fast ?? s.fast,
        fresh.fastMode ?? s.fastMode,
      );

                                                                              
                                                                         
                                                                             
                                                                          
                                                                              
                                                                   
    let invokeResult: { ok?: boolean; error?: string } | undefined;
    try {
      invokeResult = await window.api.claude.chat({
                                                                              
                                                                                 
      model: payloadModel,
      provider: payloadProvider,
                                                                           
                                                                           
                                                                     
                                                                       
                                                                        
                            
      providerState: chatroomOn ? undefined : fresh.providerState,
      ...(opts?.rewindTurns && !chatroomOn ? { providerState: opts.rewindProviderState } : {}),
                                                                           
                                                            
      behaviorEpoch: fresh.behaviorEpoch,
      cwd: fresh.cwd || fresh.workspaceDir || '',
      appView: fresh.appView,
                                                                              
                                                                                
                                                                                 
                                                                              
                                         
      latestUserText: text || replayText,
                                                                                
                                                                                  
                                                                                 
      sharedSessionContext: liveSharedContext || undefined,
      latestAttachments: turnAttachments.length ? turnAttachments : replayAttachments,
      messages: chatroomApiMessages ?? apiMessages,
      system: chatroomSystem,
                                                                           
                                                                               
                                                                               
                                                                             
      effort: liveTurnPart ? liveTurnPart.effort : (fresh.effort || s.effort),
                                                                               
                                                                           
      ultraEffort: fresh.ultraEffort ?? s.ultraEffort,
      fast: payloadFast.fast,
                                                                          
                                                                               
                                                           
      fastMode: payloadFast.fastMode ? true : undefined,
                                                                                          
      fableAutoFallback: fresh.fableAutoFallback ?? s.fableAutoFallback,
                                                                              
                                                                                  
      strictModel: (fresh.strictModel ?? s.strictModel) === true ? true : undefined,
                                                                         
                                                                          
                                                                              
                                                                    
      historyRewoundTurns: opts?.rewindTurns || undefined,
      historyRewoundHadReply: opts?.rewindTurns ? !!opts?.rewindHadReply : undefined,
                                                                               
                                                                               
                                                                                
                                                                     
      historyRewoundHadToolActions: opts?.rewindTurns ? !!opts?.rewindHadToolActions : undefined,
      apiKey: (() => {
        const credentials = useSessions.getState();
        return credentials.auth.signedIn ? undefined : credentials.apiKey;
      })(),
      requestId: reqId,
                                                                         
                                                                             
      sessionId: s.id,
                                                                                 
                                                                                   
                                                                                  
      assistantMessageId: assistantId,
                                                                                     
                                                                                 
                                                                             
      userMessageId: userId,
      enableTools: !!fresh.toolsEnabled,
      permissionMode: fresh.permissionMode,
      permissionEpoch: fresh.permissionEpoch,
      }) as { ok?: boolean; error?: string } | undefined;
    } catch (e) {
                                                                     
                                                                               
      invokeResult = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
    if (invokeResult?.ok === false && !cleanedUp) {
                                                                              
                                                                              
                                                                        
                                                                      
                                                                             
      await finishTerminalStream({ error: invokeResult.error || 'Request failed before streaming started.' });
      queueDrain.notifyTurnEnded(sId);
    }
    return true;
  }

  // Builds the renderer-owned system payload                                 
                                                                               
                                                                              
  async function buildAugmentedSystem(
    s: any,
    userPrompt: string,
    editorContext?: { attachment: EditorContextAttachmentV1; turnId: string },
  ): Promise<string | undefined> {
    let sys = (s.system || '').toString();
                                                                                 
                                                                                 
                                                                                
                                                                         
    let userIdentity = '';
    if (sys.includes('{{user}}')) {
      try {
        const res = await window.api.account.profile();
        const prof = res?.profile;
        userIdentity = prof && (prof.email || prof.name) ? String(prof.email || prof.name) : '';
      } catch {                                   }
    }
    const vars: Record<string, string> = {
      cwd: s.workspaceDir || '(no workspace)',
      date: new Date().toISOString().slice(0, 10),
      time: new Date().toTimeString().slice(0, 8),
      user: userIdentity || 'the operator',
      session: s.title || s.id,
      model: s.model || '',
    };
    sys = sys.replace(/\{\{(\w+)\}\}/g, (m: string, k: string) => (k in vars ? vars[k] : m));
    const sysProvider: AIProvider = s.provider || providerForModel(s.model);
    if (s.workspaceDir && s.id) {
      try {
        const startup = await window.api.devSession.startupContext({
          sessionId: String(s.id),
          workspaceDir: String(s.workspaceDir),
        });
        if (startup.text) sys = (sys ? sys + '\n\n' : '') + startup.text;
      } catch {}
    }
                                                                             
                                                                           
                                         
    if (s.goal && String(s.goal).trim()) {
      sys =
        (sys ? sys + '\n\n' : '') +
        `<session_goal note="The user's standing objective for this thread (set via /goal). Keep working toward it; mention it when relevant; do not lose sight of it across turns.">\n${String(s.goal).trim().slice(0, 2000)}\n</session_goal>`;
    }
    if (s.workspaceDir) {
      try {
                                                                                  
                                                                                    
                                                                                     
        if (sysProvider === 'claude') {
          const entries = await window.api.workspace.listDir(s.workspaceDir);
          const memoryNames = ['CLAUDE.md', 'AGENTS.md', 'CODEX.md'];
          const memoryBlocks: string[] = [];
          let memoryChars = 0;
          for (const name of memoryNames) {
            const hit = entries.find((e: any) => !e.isDir && e.name.toLowerCase() === name.toLowerCase());
            if (!hit) continue;
            const remaining = 12_000 - memoryChars;
            if (remaining <= 0) break;
            const md = await window.api.workspace.readFile(hit.path);
            if (md && md.length > 0) {
              const capped = md.slice(0, Math.min(5_000, remaining));
              memoryChars += capped.length;
              memoryBlocks.push(`# Workspace memory (${name})\n${capped}`);
            }
          }
          if (memoryBlocks.length > 0) {
            sys = (sys ? sys + '\n\n' : '') + memoryBlocks.join('\n\n');
          }
        }
                                                                                   
                                                                                     
                                                                                    
                                          
        try {
          const memPath = s.workspaceDir.replace(/[\\/]+$/, '') + '/.apex/MEMORY.md';
          const projMem = await window.api.workspace.readFile(memPath);
          if (projMem && projMem.trim()) {
                                                                                     
                                                                                      
                                                                                       
                                                                                   
            sys = (sys ? sys + '\n\n' : '') + `# Project memory (.apex/MEMORY.md - durable learnings you recorded; add more with the remember tool)\n${projMem.slice(0, 8000)}`;
          }
        } catch {}
                                                                             
                                                                       
                                                                             
                                                       
        try {
          const brainSchemaPath = s.workspaceDir.replace(/[\\/]+$/, '') + '/.apex/brain/SCHEMA.md';
          const brainSchema = await window.api.workspace.readFile(brainSchemaPath);
          if (brainSchema && brainSchema.trim()) {
            let brainIndex = '';
            try {
              const idx = await window.api.workspace.readFile(s.workspaceDir.replace(/[\\/]+$/, '') + '/.apex/brain/index.md');
              if (idx && idx.trim()) brainIndex = leanSecondBrainIndex(idx);
            } catch {}
            sys = (sys ? sys + '\n\n' : '') + `# Second brain (.apex/brain/ - compounding knowledge vault you maintain; QUERY index.md + the relevant wiki/ pages BEFORE answering from scratch, INGEST durable new material into wiki pages with source citations, keep index.md/log.md current)\n${brainIndex || '(brain scaffolded; index.md still empty)'}`;
          }
        } catch {}
      } catch {}
    }
                                                                             
                                                                                 
    if (sysProvider === 'claude') {
      try {
      const skills = await window.api.skills.list();
                                                                                    
                                                                                   
                                                                                   
                                                                                    
                                                                                 







      const CATALOG_CAP = 60;
      const catalogSkills = skills
        .filter((sk) => sk.enabled && sk.description && String(sk.description).trim())
        .sort((a, b) => (b.mtime || 0) - (a.mtime || 0));
      if (catalogSkills.length > 0) {
        const shown = catalogSkills.slice(0, CATALOG_CAP);
                                                                                  
                                 
        const lines = shown
          .slice()
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((sk) => `- ${sk.name}: ${String(sk.description).replace(/\s+/g, ' ').trim().slice(0, 280)}`);
        const overflow = catalogSkills.length - shown.length;
        const note =
          overflow > 0
            ? ` (${overflow} more not shown — call skill_list to see them all)`
            : '';
        sys =
          (sys ? sys + '\n\n' : '') +
          `<available_skills note="Installed skills (from Claude, Codex, or added locally). When a task OR the session context matches a skill's stated 'Use when' / trigger conditions (including a session-start or orientation skill on your first turn in a workspace), call skill_read with its name and follow it BEFORE acting. Prefer a matching skill over improvising.${note}">\n${lines.join('\n')}\n</available_skills>`;
      }
      } catch {}
    }
                                                                            
                                                                              
                                                                                
    if (editorContext) {
      try {
        const framed = await frameEditorContextAttachment(editorContext.attachment, {
          sessionId: s.id,
          scope: `${s.id}\u0000${s.workspaceDir || ''}`,
          turnId: editorContext.turnId,
        });
        if (framed) sys = (sys ? sys + '\n\n' : '') + framed.systemBlock;
      } catch {}
    }
    const translation = translationSystemPrompt(userPrompt, translationPrefs);
    if (translation) sys = (sys ? sys + '\n\n' : '') + translation;
                                                                                  
                                                                                
                                                  
    sys = (sys ? sys + '\n\n' : '') + workspaceAuthoritySystemPrompt(s.workspaceDir);
    return sys || undefined;
  }

  // IMPORTANT: hooks must run unconditionally                           
                                                                           
                                                                           
                               
  const sessionMessages = session?.messages || [];
  const sessionContextUsage = useMemo(
    () => contextUsageForSession(session),
    [sessionMessages, session?.contextCompactionBoundary?.at, session?.contextCompactionBoundary?.messageId, session?.model],
  );
  const {
    contextMessages,
    contextRecalculating,
    totalTokens,
    peakTokens,
    reportedContextWindow,
  } = sessionContextUsage;

                                                                               
  const lastUsage = useMemo(() => {
    for (let i = contextMessages.length - 1; i >= 0; i--) {
      const m = contextMessages[i];
      if (m.role === 'assistant' && m.usage) return m.usage;
    }
    return undefined;
  }, [contextMessages, session?.model]);

                                                                                   
                                                                                
                                                                                  
                                                                              
                                                                                 
                                                                            
  const [compactCfg, setCompactCfg] = useState<{ threshold: number; disabled: boolean }>({
    threshold: 0.60,
    disabled: false,
  });
                                                                               
                                                                          
  const [virtualize, setVirtualize] = useState(false);
  useEffect(() => {
    let alive = true;
    window.api.settings
      .get()
      .then((s: any) => {
        if (!alive) return;
        const t = typeof s?.autoCompactThreshold === 'number' ? s.autoCompactThreshold : 0.60;
        setCompactCfg({ threshold: Math.min(0.97, Math.max(0.5, t)), disabled: !!s?.autoCompactDisabled });
                                                                                   
                                                                                    
        setVirtualize(!!s?.virtualizeTranscript);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  // HEADLESS_COMPACTION_SUPERVISOR_START
                                                                                
                                                                                   
                                                                                    
  useEffect(() => {
    if (!isPrimaryCommandPane) return;
    let cancelled = false;
    let timer: number | null = null;
    let evaluating = false;
    let rerun = false;
    const schedule = () => {
      if (cancelled) return;
      if (evaluating) {
        rerun = true;
        return;
      }
      if (timer != null) return;
      timer = window.setTimeout(() => { void evaluate(); }, 250);
    };
    const evaluate = async () => {
      timer = null;
      if (cancelled || evaluating) return;
      evaluating = true;
      const settings = await window.api.settings.get().catch(() => ({})) as {
        autoCompactDisabled?: boolean;
        autoCompactThreshold?: number;
      };
      try {
        if (cancelled || settings.autoCompactDisabled) return;
        const threshold = typeof settings.autoCompactThreshold === 'number'
          ? Math.min(0.97, Math.max(0.5, settings.autoCompactThreshold))
          : 0.60;
        for (const candidate of useSessions.getState().sessions) {
          if (
            candidate.pendingCompaction?.pending
            || isSessionTurnLive(candidate.id)
            || compactionInFlight.has(candidate.id)
          ) continue;
          const usage = contextUsageForSession(candidate);
          if (usage.contextRecalculating) continue;
          const cap = usage.reportedContextWindow || contextWindowFor(candidate.model);
          if (!cap) continue;
          const durableRatio = usage.totalTokens / cap;
          const peakRatio = usage.peakTokens / cap;
          if (durableRatio < 0.5 && peakRatio < 0.97) continue;
          const shouldFire = durableRatio >= threshold || peakRatio >= 0.97;
          const messageCount = candidate.messages.length;
          if (
            shouldFire
            && messageCount >= 12
            && lastAutoCompactCountRef.current.get(candidate.id) !== messageCount
          ) {
            lastAutoCompactCountRef.current.set(candidate.id, messageCount);
            window.dispatchEvent(new CustomEvent('cab:compact-current', {
              detail: { reason: 'auto', sessionId: candidate.id },
            }));
          }
        }
      } finally {
        evaluating = false;
        if (rerun && !cancelled) {
          rerun = false;
          schedule();
        }
      }
    };
    const unsubscribe = useSessions.subscribe((state, previous) => {
      if (state.sessions !== previous.sessions || state.streamingSessions !== previous.streamingSessions) {
        schedule();
      }
    });
    schedule();
    return () => {
      cancelled = true;
      unsubscribe();
      if (timer != null) window.clearTimeout(timer);
    };
  }, [isPrimaryCommandPane]);
  // HEADLESS_COMPACTION_SUPERVISOR_END

                                                                         
                                                                               
                                                                              
                                                                                 
                                                                               
                                                                                 
                                                  
                                                                                         
                                                                             
                                                                           
                                                                                   
                                                                                 
                                                                               
                                                                       
    
                                                                              
                                                                                 
                                                                             
                                                                                 
                                                                                  
                                                        
  const listImplRef = useRef({
    copyAsMarkdown, copyMessage, attachAsContext, forkSessionFromMessage,
    startEdit, commitEditAndResend, cancelEdit, setEditDraft,
    regenerateLast, resumeInterruptedTurn, retryOnSonnet, quoteInComposer, onOpenDashboard,
  });
  listImplRef.current = {
    copyAsMarkdown, copyMessage, attachAsContext, forkSessionFromMessage,
    startEdit, commitEditAndResend, cancelEdit, setEditDraft,
    regenerateLast, resumeInterruptedTurn, retryOnSonnet, quoteInComposer, onOpenDashboard,
  };
  const listHandlers = useMemo<ListHandlers>(() => ({
    copyAsMarkdown: (m) => listImplRef.current.copyAsMarkdown(m),
    copyMessage: (m) => listImplRef.current.copyMessage(m),
    attachAsContext: (m) => listImplRef.current.attachAsContext(m),
                                                                                        
    forkFromMessage: (sid, mid) => { void listImplRef.current.forkSessionFromMessage(sid, mid); },
    startEdit: (m) => listImplRef.current.startEdit(m),
    commitEditAndResend: () => listImplRef.current.commitEditAndResend(),
    cancelEdit: () => listImplRef.current.cancelEdit(),
    setEditDraft: (v) => listImplRef.current.setEditDraft(v),
    regenerateLast: () => listImplRef.current.regenerateLast(),
    resumeInterrupted: () => { void listImplRef.current.resumeInterruptedTurn(); },
    retryOnSonnet: () => listImplRef.current.retryOnSonnet(),
    quoteInComposer: (m) => listImplRef.current.quoteInComposer(m),
                                                                                
                                                                                   
    openDashboard: onOpenDashboard
      ? (id: string, name?: string) => listImplRef.current.onOpenDashboard?.(id, name)
      : undefined,
  }), []);

                                                                               
                                                                                
                                                                                 
                                               
  const { findRe, findError } = useMemo(() => {
    const q = findQuery;
    if (!findOpen || !q) return { findRe: null as RegExp | null, findError: false };
    try {
      let source = findRegex ? q : escapeRegExp(q);
      if (findWhole) source = `\\b(?:${source})\\b`;
      const flags = 'g' + (findCase ? '' : 'i');
      return { findRe: new RegExp(source, flags), findError: false };
    } catch {
      return { findRe: null as RegExp | null, findError: true };
    }
  }, [findOpen, findQuery, findRegex, findWhole, findCase]);

                                                                                 
                                                                               
                                                                               
                                                                                  
                                                           
  const occurrences = useMemo(() => {
                                                                               
                                       
    if (!findRe || (session?.msgWindowStart || 0) > 0) return [] as Array<{ id: string }>;
    const out: Array<{ id: string }> = [];
    for (const m of sessionMessages) {
      const text = buildMessageSearchText(m);
      if (!text) continue;
      const re = new RegExp(findRe.source, findRe.flags);
      let mm: RegExpExecArray | null;
      let guard = 0;
      while ((mm = re.exec(text)) !== null) {
        out.push({ id: m.id });
                                                                                
                                   
        if (mm.index === re.lastIndex) re.lastIndex++;
        if (++guard > 5000) break;                          
      }
    }
    return out;
  }, [findRe, sessionMessages, session?.msgWindowStart]);

  const [matchIdx, setMatchIdx] = useState(0);
  useEffect(() => {
    setMatchIdx(0);
  }, [findQuery, findOpen, findRegex, findWhole, findCase]);
                                                                                       
                                                    
  useEffect(() => {
    if (!findOpen) return;
    const id = sessionRef.current?.id || '';
    if (!id) return;
    void (async () => {
      try { await useSessions.getState().ensureFullHistory(id); } catch {}
    })();
  }, [findOpen, targetId]);
                                                                            
                                                                
  useEffect(() => {
    if (occurrences.length > 0 && matchIdx >= occurrences.length) setMatchIdx(0);
  }, [occurrences.length, matchIdx]);

  const gotoMatch = useCallback(
    (dir: 1 | -1 | 0) => {
      if (occurrences.length === 0) return;
      let next = matchIdx;
      if (dir !== 0) next = (matchIdx + dir + occurrences.length) % occurrences.length;
      setMatchIdx(next);
    },
    [occurrences, matchIdx],
  );

                                                                                
                                                                                
                                                                            
  useEffect(() => {
    if (!findOpen || occurrences.length === 0) return;
    const id = occurrences[matchIdx]?.id;
    if (!id) return;
    let frame = requestAnimationFrame(() => {
      const el = scrollRef.current?.querySelector(`[data-mid="${id}"]`) as HTMLElement | null;
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      el.classList.add('flash-highlight');
      safeTimeout(() => el.classList.remove('flash-highlight'), 1200);
    });
    return () => cancelAnimationFrame(frame);
  }, [findOpen, matchIdx, occurrences, safeTimeout]);

  if (!session) {
    return (
      <div className="flex flex-col h-full bg-bg-panel items-center justify-center">
        <EmptyState
          icon={<Sparkles size={22} />}
          title="No active session"
          description="Start a new chat to begin working with Claude, GPT, or Grok."
          action={
            <Button variant="primary" size="sm" onClick={() => void startNewSession()} disabled={startingSession} loading={startingSession}>
              {startingSession ? 'Starting…' : 'Start session'}
            </Button>
          }
        />
      </div>
    );
  }

                                                                              
                                                                                
                                                                               
                                                                              
                                                                                  
                              
                                                                               
                                                                     
  const effectiveModelId = effectiveSessionModelId || session.model;
  const currentModel =
    models.find((m) => m.id === effectiveModelId) ||
    MODEL_CATALOG.find((m) => m.id === effectiveModelId);
  const currentProvider: AIProvider = session.provider || currentModel?.provider || providerForModel(effectiveModelId);
  const providerGroups = visibleModels.reduce<Record<AIProvider, Model[]>>(
    (acc, m) => {
      const p = m.provider || providerForModel(m.id);
      (acc[p] || acc.claude).push(m);
      return acc;
    },
      { claude: [], openai: [], xai: [], bedrock: [], vertex: [], moonshot: [], local: [] },
  );
  const currentPerm = PERM_MODES.find((p) => p.id === session.permissionMode) || PERM_MODES[0];
  const motionMessage = [...session.messages].reverse().find((m) => m.role === 'assistant');
  const motionPhase = motionPhaseForMessage(motionMessage);

                                                                              
                                                                     
  function commitAgentRename() {
    const v = (agentNameEdit || '').trim();
    setAgentNameEdit(null);
    if (!v || !session || v === session.primaryName) return;
    updateSession(session.id, { primaryName: v, primaryHandle: participantHandle(v) });
  }

  return (
    <div
      data-apex-chat-pane={targetId || ''}
      data-motion-session-id={targetId || ''}
      className="surface-lit flex flex-col h-full min-h-0 min-w-0 bg-bg-panel relative overflow-hidden"
      onDragOver={(e) => {
                                                                               
                                                                               
                                                                                 
                                                                                    
        const types = e.dataTransfer?.types;
        const isFiles = !!types && Array.prototype.includes.call(types, 'Files');
        if (!isFiles) return;
        e.preventDefault();
        if (!dragOver) setDragOver(true);
      }}
      onDragLeave={(e) => {
                                                                                  
        const cur = e.currentTarget as HTMLElement;
        const to = e.relatedTarget as Node | null;
        if (!to || !cur.contains(to)) setDragOver(false);
      }}
      onDrop={onDrop}
    >
      <MotionPhaseLiveRegion phase={motionPhase} active={isPrimaryCommandPane && !!motionMessage?.streaming} />
      {dragOver && (
        <div className="absolute inset-0 z-40 bg-accent/20 border-2 border-dashed border-accent flex items-center justify-center pointer-events-none">
          <div className="text-sm font-semibold text-accent">Drop files to attach</div>
        </div>
      )}
      {splitLabel && (
        <div className="h-6 flex items-center justify-between px-2 bg-accent/10 border-b border-accent/30 text-[10px]">
          <span className="uppercase tracking-wider font-semibold text-accent">{splitLabel}</span>
          {onCloseSplit && (
            <button
              onClick={onCloseSplit}
              className="p-0.5 rounded hover:bg-bg-hover text-accent hover:text-text-primary transition"
              title="Close split"
              aria-label="Close split"
            >
              <X size={11} />
            </button>
          )}
        </div>
      )}
      <div className="h-9 flex items-center justify-between px-2 border-b border-border-subtle">
        <div className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-text-muted font-semibold px-1">
          <Sparkles size={12} />
          {                                                                    
                                                                             
                                                                              }
          {agentNameEdit !== null ? (
            <input
              autoFocus
              value={agentNameEdit}
              onChange={(e) => setAgentNameEdit(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitAgentRename();
                else if (e.key === 'Escape') setAgentNameEdit(null);
              }}
              onBlur={commitAgentRename}
              placeholder="Agent name"
              aria-label="Rename the primary agent"
              className="w-24 bg-bg-input border border-border rounded px-1.5 py-0.5 text-xs normal-case tracking-normal font-normal text-text-primary placeholder-text-muted focus:outline-none focus:border-accent/60"
            />
          ) : (
            <button
              onClick={() => setAgentNameEdit(session.primaryName || '')}
              title={`Rename the primary agent${session.primaryName ? ` (@${session.primaryHandle || participantHandle(session.primaryName)})` : ''}`}
              aria-label="Rename the primary agent"
              className="uppercase tracking-wider font-semibold hover:text-text-primary transition-colors cursor-text"
            >
              {session.primaryName || currentModel?.name || 'Chat'}
            </button>
          )}
          <ContextMeter
              sessionId={session.id}
              tokens={totalTokens}
              peakTokens={peakTokens}
              streaming={streaming}
              liveTokens={liveStreamTokens}
              cap={reportedContextWindow || contextWindowFor(session.model)}
              model={session.model}
              messageCount={sessionMessages.length}
              usage={lastUsage}
              autoCompactThreshold={compactCfg.threshold}
              autoCompactDisabled={compactCfg.disabled}
              compactionCount={session.compactionCount}
              lastCompactionAt={session.lastCompactionAt}
              recalculating={contextRecalculating}
              compactionQueued={!!session.pendingCompaction?.pending}
              onCompact={() => window.dispatchEvent(new CustomEvent('cab:compact-current', { detail: { sessionId: session?.id } }))}
          />
        </div>
        <div className="flex items-center gap-1">
          <div className="relative" ref={agentPickerRef}>
            <button
              onClick={() => setAgentPickerOpen((v) => !v)}
              title="Add agent participant"
              aria-label="Add agent participant"
              aria-expanded={agentPickerOpen}
              className={`p-1 rounded ${agentPickerOpen ? 'bg-bg-elevated text-accent' : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'} transition ${focusRing}`}
            >
              <UserPlus size={11} aria-hidden="true" />
            </button>
            {agentPickerOpen && (
              <div className="absolute right-0 top-full mt-1 z-50 w-44 rounded-lg border border-border bg-bg-overlay shadow-xl p-1.5">
                <div className="px-1 pb-1 text-[10px] text-text-tertiary">Add an agent to this chat</div>
                {(['claude', 'openai', 'xai', 'moonshot'] as AIProvider[]).map((prov) => {
                  const model = defaultModelForProvider(prov);
                  return (
                    <button
                      key={prov}
                      disabled={!model}
                      onClick={() => {
                        if (!model) return;
                        const existing = session.participants || [];
                        const p = makeParticipant({ provider: prov, model, existing });
                                                                                  
                                                                                  
                        updateSession(session.id, {
                          participants: [...existing, p],
                          ...(existing.length === 0 && !session.chatMode ? { chatMode: 'mention' as const } : {}),
                        });
                        setAgentPickerOpen(false);
                        toast({ body: `${p.name} joined. Address them with @${p.handle}`, tone: 'success', ttl: 3200 });
                      }}
                      className="w-full flex items-center gap-2 px-1.5 py-1 rounded text-[11px] text-text-secondary hover:bg-bg-hover transition-colors disabled:opacity-40"
                    >
                      <span className="w-3.5 h-3.5 flex items-center justify-center">
                        {(() => { const Mark = providerMark(prov); return Mark ? <Mark size={12} /> : null; })()}
                      </span>
                      <span className="text-text-primary">{providerLabel(prov)}</span>
                      <span className="ml-auto text-[10px] text-text-tertiary truncate max-w-[70px]">{MODEL_CATALOG.find((m) => m.id === model)?.name || model}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          <button
            onClick={() => setFindOpen((v) => !v)}
            title="Find in chat (Ctrl+F)"
            aria-label="Find in chat"
            aria-pressed={findOpen}
            className={`p-1 rounded ${findOpen ? 'bg-bg-elevated text-accent' : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'} transition ${focusRing}`}
          >
            <Search size={11} aria-hidden="true" />
          </button>
          {                                                                       
                                                                                
                                                                                      
                                                                               }
          <ContextMenu
            items={[
              {
                label: 'Export as Markdown',
                icon: <Download size={13} />,
                onClick: () =>
                  exportSession('md')
                    .then((p) => p && toast({ body: `Exported to ${p}`, tone: 'success' }))
                    .catch(() => toast({ body: 'Export failed', tone: 'error' })),
              },
              {
                label: 'Share live session',
                icon: <Share2 size={13} />,
                onClick: () => window.dispatchEvent(new CustomEvent('cab:open-collab-session', { detail: { sessionId: session.id } })),
              },
              {
                label: 'Fork session',
                icon: <RefreshCw size={13} />,
                onClick: async () => {
                  const f = await forkSession(session.id);
                  if (f) toast({ body: 'Forked to new session', tone: 'success' });
                  else toast({ body: 'Fork stopped because the full conversation could not be loaded.', tone: 'error' });
                },
              },
              { separator: true, label: '' },
              ...VIEW_MODES.map((v): CtxItem => {
                const active = v.id === (session.viewMode || 'normal');
                return {
                  label: `View: ${v.name}`,
                  icon: active ? <Check size={13} className="text-accent" /> : <v.icon size={13} />,
                  onClick: () => setViewMode(session.id, v.id),
                };
              }),
            ]}
          >
            {(openMenu) => (
              <button
                onClick={openMenu}
                title="More: export, share, fork, view mode"
                aria-label="More chat options"
                className={`p-1 rounded text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition ${focusRing}`}
              >
                <MoreHorizontal size={11} aria-hidden="true" />
              </button>
            )}
          </ContextMenu>
        </div>
      </div>

      {(session.participants?.length ?? 0) > 0 && (
        <ParticipantBar
          participants={session.participants!}
          chatMode={session.chatMode || 'mention'}
          chatMaxHops={session.chatMaxHops}
          onUpdate={(patch) => updateSession(session.id, patch)}
        />
      )}

      {findOpen && (
        <div className="px-3 py-1.5 border-b border-border-subtle bg-bg-base flex items-center gap-2">
          <Search size={12} className="text-text-muted shrink-0" />
          <input
            autoFocus
            value={findQuery}
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                gotoMatch(e.shiftKey ? -1 : 1);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                setFindOpen(false);
                setFindQuery('');
              }
            }}
            placeholder={findRegex ? 'Search by regex…' : 'Search in chat…'}
            spellCheck={false}
            className={`flex-1 min-w-0 bg-transparent outline-none text-xs placeholder:text-text-muted ${
              findError ? 'text-danger' : 'text-text-primary'
            }`}
          />
          {                                                                      }
          <div className="flex items-center gap-0.5 shrink-0">
            <button
              onClick={() => setFindCase((v) => !v)}
              className={`px-1 h-5 rounded text-[10px] font-semibold leading-none transition ${
                findCase ? 'bg-accent/20 text-accent' : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
              }`}
              title="Match case"
              aria-label="Match case"
              aria-pressed={findCase}
            >
              Aa
            </button>
            <button
              onClick={() => setFindRegex((v) => !v)}
              className={`px-1 h-5 rounded text-[10px] font-semibold font-mono leading-none transition ${
                findRegex ? 'bg-accent/20 text-accent' : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
              }`}
              title="Use regular expression"
              aria-label="Use regular expression"
              aria-pressed={findRegex}
            >
              .*
            </button>
            <button
              onClick={() => setFindWhole((v) => !v)}
              className={`px-1 h-5 rounded text-[10px] font-semibold leading-none transition ${
                findWhole ? 'bg-accent/20 text-accent' : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
              }`}
              title="Match whole word"
              aria-label="Match whole word"
              aria-pressed={findWhole}
            >
              W
            </button>
          </div>
          <span
            className={`text-[10px] font-mono tabular-nums shrink-0 ${
              findError ? 'text-danger' : 'text-text-muted'
            }`}
            title={findError ? 'Invalid regular expression' : undefined}
          >
            {findError ? 'bad regex' : occurrences.length ? `${matchIdx + 1} / ${occurrences.length}` : '0 / 0'}
          </span>
          <button
            onClick={() => gotoMatch(-1)}
            disabled={occurrences.length === 0}
            className="p-0.5 rounded hover:bg-bg-hover text-text-tertiary disabled:opacity-40 shrink-0"
            title="Previous match (Shift+Enter)"
            aria-label="Previous match"
          >
            <ChevronUp size={13} />
          </button>
          <button
            onClick={() => gotoMatch(1)}
            disabled={occurrences.length === 0}
            className="p-0.5 rounded hover:bg-bg-hover text-text-tertiary disabled:opacity-40 shrink-0"
            title="Next match (Enter)"
            aria-label="Next match"
          >
            <ChevronDown size={13} />
          </button>
          <button
            onClick={() => {
              setFindOpen(false);
              setFindQuery('');
            }}
            className="p-0.5 rounded hover:bg-bg-hover text-text-tertiary shrink-0"
            title="Close chat search"
            aria-label="Close chat search"
          >
            <X size={11} />
          </button>
        </div>
      )}

      {todosBySession[session.id] && todosBySession[session.id].length > 0 && (
        <PlanStrip todos={todosBySession[session.id]} />
      )}

      {                                                                                 }
      <SkillsUsedChip sessionId={session.id} />
      {                                                                                         }
      <WorkspaceSetupBanner workspaceDir={session.workspaceDir} />


      <div className="relative flex-1 min-h-0 flex flex-col">
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-4 space-y-4">
        {(session.msgWindowStart || 0) > 0 && (
          <div className="flex justify-center pb-2">
            <button
              onClick={() => useSessions.getState().hydrateOlderMessages(session.id, 200)}
              className={`text-[11px] px-3 py-1 rounded-full bg-bg-elevated/70 border border-border-subtle text-text-secondary hover:text-text-primary hover:bg-bg-hover transition ${focusRing}`}
            >
              Load {Math.min(200, session.msgWindowStart || 0)} earlier {(session.msgWindowStart || 0) === 1 ? 'message' : 'messages'}
            </button>
          </div>
        )}
        {session.messages.length === 0 && (() => {
                                                                             
                                                                                  
                                                                                 
                                                                                
                                                                                
                                                                            
          const modelName = currentModel?.name || effectiveModelId;
          const modelSignedOut = currentProvider === 'claude' && !auth.signedIn && !apiKey;
          return (
            <div className="h-full flex flex-col items-center justify-center text-center gap-3 py-10 animate-fade-in">
              <div className="w-16 h-16 rounded-full bg-gradient-to-br from-accent/25 to-accent/5 ring-1 ring-accent/20 flex items-center justify-center shadow-accent">
                <Sparkles size={26} className="text-accent" />
              </div>
              <div className="text-lg font-semibold text-text-primary tracking-tight">
                {modelSignedOut ? 'Sign in to start' : 'How can I help today?'}
              </div>
              <div className="text-xs text-text-secondary max-w-80 leading-relaxed">
                {modelSignedOut
                  ? `Apex is set to ${modelName}. Sign in with Claude to use it, or pick a model you are already signed in to.`
                  : `Apex is set to ${modelName}. Ask anything, drop in files, or type a slash for commands.`}
              </div>
              {modelSignedOut ? (
                                                                                
                                                                      
                <Button
                  variant="primary"
                  size="sm"
                  className="mt-1"
                  onClick={() => window.dispatchEvent(new CustomEvent('cab:open-settings-page', { detail: 'account' }))}
                >
                  Sign in with Claude
                </Button>
              ) : (
                <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5 text-[10px] text-text-muted">
                  <span className="px-2 py-1 rounded-full bg-bg-elevated/70 border border-border-subtle"><code className="text-accent-hover">/help</code> for commands</span>
                  <span className="px-2 py-1 rounded-full bg-bg-elevated/70 border border-border-subtle">drag and paste files</span>
                  <span className="px-2 py-1 rounded-full bg-bg-elevated/70 border border-border-subtle">Ctrl+K to focus</span>
                </div>
              )}
            </div>
          );
        })()}
        {                                                                      
                                                                                
                                                                            
                                                                                    }
        <MessageList
          highlight={findError ? '' : findQuery}
          highlightRe={findRe}
          viewMode={session.viewMode || 'normal'}
          editingMsgId={editingMsgId}
          editDraft={editDraft}
          sessionId={session.id}
          sessionModel={session.model}
          sessionEffort={session.effort}
          workspaceDir={session.workspaceDir ?? undefined}
          targetLang={languageLabel(translationPrefs.translationTargetLanguage)}
          virtualize={virtualize}
          scrollContainerRef={scrollRef}
          forceMessageId={findOpen ? (occurrences[matchIdx]?.id ?? null) : null}
          followLatest={followLatest}
          handlers={listHandlers}
        />
      </div>
        {!atBottom && (
          <button
            onClick={jumpToBottom}
            title="Jump to latest"
            aria-label="Jump to latest message"
            className="absolute bottom-3 right-4 z-20 h-8 w-8 rounded-full bg-bg-elevated border border-border shadow-e3 flex items-center justify-center text-text-secondary hover:text-text-primary hover:border-accent/50 transition animate-fade-in"
          >
            <ChevronDown size={16} />
          </button>
        )}
      </div>

      {editorSelectionCandidate && !editorContextAttachment && (
        <div className="border-t border-border-subtle px-2 py-1.5 bg-bg-panel flex items-center gap-2">
          <Paperclip size={13} className="text-text-muted shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="t-micro text-text-muted">EDITOR SELECTION AVAILABLE</div>
            <div className="text-caption text-text-secondary truncate">
              {editorSelectionCandidate.fileIdentity.path.split(/[\\/]/).pop() || editorSelectionCandidate.fileIdentity.path}
              {' '}
              lines {editorSelectionCandidate.lineRange.start}-{editorSelectionCandidate.lineRange.end}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={streaming}
            aria-label="Attach selected editor context to the next message"
            title={streaming ? 'Wait for the current turn to finish' : 'Attach selection to the next message'}
            onClick={() => { void attachEditorSelection(); }}
            className="shrink-0"
          >
            Attach to chat
          </Button>
        </div>
      )}

      {editorContextAttachment?.visibleState === 'visible' && (
        <section
          data-editor-context-attachment
          role="region"
          aria-label="Editor context attached to next message"
          className="border-t border-border-subtle px-2 py-1.5 bg-bg-base flex items-center gap-2"
        >
          <Paperclip size={13} className="text-accent shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="t-micro text-text-muted">EDITOR CONTEXT</span>
              <span className="t-micro text-warn">UNTRUSTED DATA</span>
            </div>
            <div className="text-caption text-text-secondary truncate">
              {editorContextAttachment.fileIdentity.path.split(/[\\/]/).pop() || editorContextAttachment.fileIdentity.path}
              {' '}
              lines {editorContextAttachment.lineRange.start}-{editorContextAttachment.lineRange.end}
              {' '}
              <span className="font-mono tabular-nums text-text-tertiary">
                {editorContextAttachment.byteCount.toLocaleString()} B
              </span>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label="Remove editor context attachment"
            title="Remove editor context"
            onClick={() => setEditorContextAttachment(null)}
            className="h-7 w-7 p-0 shrink-0"
          >
            <X size={13} aria-hidden="true" />
          </Button>
        </section>
      )}

      {pendingAttachments.length > 0 && (
        <div className="border-t border-border-subtle px-2 py-1.5 flex flex-wrap items-center gap-2 bg-bg-base">
          {pendingAttachments.map((a, i) => (
                                                                                                
                                                                                   
                                                                                 
                                             
            <div
              key={attachmentKey(a)}
              draggable
              onDragStart={(e) => { dragAttIdxRef.current = i; try { e.dataTransfer.effectAllowed = 'move'; } catch {} }}
              onDragOver={(e) => { if (dragAttIdxRef.current !== null && dragAttIdxRef.current !== i) e.preventDefault(); }}
              onDrop={(e) => { e.preventDefault(); const from = dragAttIdxRef.current; if (from !== null && from !== i) moveAttachment(from, i); dragAttIdxRef.current = null; }}
              onDragEnd={() => { dragAttIdxRef.current = null; }}
              className={dragAttIdxRef.current !== null ? 'cursor-grabbing' : 'cursor-grab'}
              title="Drag to reorder"
            >
              <AttachmentThumb
                key={attachmentKey(a)}
                a={a}
                onRemove={() => removeAttachment(a)}
                onAnnotated={(b64) => annotateAttachment(a, b64)}
              />
            </div>
          ))}
          <span
            className={`ml-auto text-2xs font-mono px-1.5 py-0.5 rounded ${
              pendingAttachments.length >= MAX_ATTACHMENTS
                ? 'text-warn bg-warn/10'
                : 'text-text-muted'
            }`}
            title={
              pendingAttachments.length >= MAX_ATTACHMENTS
                ? `Attachment limit reached (${MAX_ATTACHMENTS} max per message)`
                : `Attachments ${pendingAttachments.length} of ${MAX_ATTACHMENTS}`
            }
          >
            {pendingAttachments.length}/{MAX_ATTACHMENTS}
          </span>
        </div>
      )}

      {                                                                         
                                                                            
                                                                                
                               }
      {liveChatroomChain && (session?.participants?.length ?? 0) > 0
        && (liveChatroomChain.queue.length > 0 || liveChatroomChain.wake.hop > 0
          || (!!liveChatroomChain.liveTargetId && liveChatroomChain.liveTargetId !== PRIMARY_ID)) && (
        <div className="px-3 py-1 bg-bg-panel flex items-center gap-2 text-2xs text-text-tertiary">
          <Zap size={10} className="text-accent animate-pulse shrink-0" aria-hidden="true" />
          <span aria-live="polite">
            agents are talking
            {(() => {
              const t = liveChatroomChain.liveTargetId;
              const name = t === PRIMARY_ID ? (session?.primaryName || 'primary') : session?.participants?.find((p) => p.id === t)?.name;
              return name ? `, ${name} responding` : '';
            })()}
            {liveChatroomChain.wake.hop > 0 ? ` · hop ${Math.min(liveChatroomChain.wake.hop, MAX_AGENT_HOPS)}/${MAX_AGENT_HOPS}` : ''}
          </span>
          <button
            onClick={() => stopStream()}
            className="ml-auto px-1.5 py-0.5 rounded border border-border text-2xs text-text-secondary hover:bg-bg-hover transition-colors"
            aria-label="Stop the agent chain"
          >
            Stop
          </button>
        </div>
      )}

      {                                                                        
                                                                              
                                                                               
                                                                         }
      {queued.length > 0 && (
        <div className="px-2 pt-1.5 flex flex-col gap-1 bg-bg-panel max-h-[40vh] overflow-y-auto scrollbar-thin">
          {queued.length > 1 && (
            <div className="text-2xs text-text-muted px-0.5 sticky top-0 bg-bg-panel pb-0.5 z-10">
              {queued.length} messages queued · all send together when the turn ends
            </div>
          )}
          {queued.map((q, i) => {
            const entryId = queuedEntries[i]?.id;
            const isExpanded = expandedQueueIdx === i;
            const isEditing = !!entryId && editingQueueEntryId === entryId;
            if (isEditing) {
              return (
                <div
                  key={entryId}
                  className="flex flex-col gap-1 p-1.5 rounded-lg bg-bg-input border border-accent/50"
                >
                  <textarea
                    autoFocus
                    value={queueEditDraft}
                    onChange={(e) => setQueueEditDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                        e.preventDefault();
                        saveQueueEdit();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelQueueEdit();
                      }
                    }}
                    className="w-full resize-none bg-transparent text-xs text-text-primary outline-none min-h-[48px] max-h-[160px] leading-snug"
                  />
                  <div className="flex items-center justify-between">
                    <span className="text-2xs text-text-muted">⌘/Ctrl+Enter to save · empty removes</span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={cancelQueueEdit}
                        className="px-2 py-0.5 rounded text-2xs text-text-tertiary hover:bg-bg-hover"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={saveQueueEdit}
                        className="px-2 py-0.5 rounded text-2xs bg-accent/15 text-accent hover:bg-accent/25 flex items-center gap-1"
                      >
                        <Check size={11} /> Save
                      </button>
                    </div>
                  </div>
                </div>
              );
            }
            const chipItems: CtxItem[] = [
              {
                label: streaming ? 'Steer: inject into the current turn now' : 'Send now',
                icon: streaming ? <Zap size={13} /> : <Send size={13} />,
                onClick: () => void steerQueuedAt(i),
                disabled: isDetachedSessionWindow,
                hint: isDetachedSessionWindow ? 'Use main window' : undefined,
              },
              ...(streaming
                ? [
                    {
                      label: 'Send now (as a fresh turn if idle)',
                      icon: <Send size={13} />,
                      onClick: () => void sendQueuedNow(i),
                      disabled: isDetachedSessionWindow,
                      hint: isDetachedSessionWindow ? 'Use main window' : undefined,
                    } as CtxItem,
                  ]
                : []),
              { separator: true, label: '' },
              { label: 'Edit', icon: <Edit3 size={13} />, onClick: () => startQueueEdit(i, q) },
              {
                label: 'Remove',
                icon: <X size={13} />,
                destructive: true,
                onClick: () => {
                  if (targetId && entryId) useSessions.getState().removeSessionQueueEntry(targetId, entryId);
                  if (expandedQueueIdx === i) setExpandedQueueIdx(null);
                },
              },
            ];
            return (
              <ContextMenu key={entryId || i} items={chipItems}>
                {(openMenu) => (
                  <div
                    onContextMenu={openMenu}
                    className="flex items-start gap-1.5 pl-2 pr-1 py-1 rounded-lg bg-bg-input border border-border-subtle text-2xs text-text-tertiary"
                  >
                    <span className="opacity-60 mt-px shrink-0 tabular-nums">#{i + 1}</span>
                    <button
                      type="button"
                      onClick={() => setExpandedQueueIdx(isExpanded ? null : i)}
                      className={`flex-1 min-w-0 text-left text-text-secondary hover:text-text-primary ${
                        isExpanded
                          ? 'whitespace-pre-wrap break-words max-h-[28vh] overflow-y-auto scrollbar-thin'
                          : 'truncate'
                      }`}
                      title={isExpanded ? 'Click to collapse' : 'Click to expand · right-click for steer/queue'}
                    >
                      {q}
                    </button>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {streaming && !isDetachedSessionWindow && (
                        <button
                          onClick={() => void steerQueuedAt(i)}
                          className="p-0.5 rounded text-accent hover:bg-accent/15"
                          aria-label="Steer this message into the current turn now"
                          title="Steer now (inject into current turn)"
                        >
                          <Zap size={11} />
                        </button>
                      )}
                      <button
                        onClick={() => startQueueEdit(i, q)}
                        className="p-0.5 rounded hover:bg-bg-hover hover:text-text-primary"
                        aria-label="Edit queued message"
                        title="Edit"
                      >
                        <Edit3 size={11} />
                      </button>
                      <button
                        onClick={() => {
                          if (targetId && entryId) useSessions.getState().removeSessionQueueEntry(targetId, entryId);
                          if (expandedQueueIdx === i) setExpandedQueueIdx(null);
                        }}
                        className="p-0.5 rounded hover:bg-bg-hover hover:text-text-primary"
                        aria-label="Remove queued message"
                        title="Remove"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  </div>
                )}
              </ContextMenu>
            );
          })}
        </div>
      )}

      <div data-motion-source="composer" className="composer-dock border-t border-border-subtle frame-top p-2 bg-bg-panel relative shrink-0">
        <Composer
          controller={composerController}
          targetId={targetId || undefined}
          workspaceDir={session.workspaceDir || undefined}
          participants={session.participants}
          primaryHandle={session.primaryHandle}
          primaryName={session.primaryName}
          model={session.model}
          streaming={streaming}
          hasAttachments={pendingAttachments.length > 0}
          streamSendMode={streamSendMode}
          steerDockDismissed={steerDockDismissed}
          steerNoteReceiptPresent={!!steerNoteReceipt}
          onPickAttachments={pickAttachments}
          onPaste={onPaste}
          onSend={() => { void send(); }}
          onSteer={() => { void steerCurrent(); }}
          onStop={stopStream}
          onDismissSteerDock={() => {
            setSteerDockDismissed(true);
            setSteerNoteReceipt(null);
          }}
          onRunSlash={async (command) => {
            const handled = await handleSlash(command);
            if (handled && targetId) useSessions.getState().setSessionDraft(targetId, '');
            return handled;
          }}
          onNonEmpty={() => setSteerDockDismissed(false)}
          beforeTextarea={
            gitSummary?.branch ? (
              <div className="flex items-center gap-2 mb-1.5 px-1 text-2xs">
                <span className="inline-flex items-center gap-1 min-w-0">
                  <GitBranch size={11} className="text-text-muted shrink-0" />
                  <span className="font-medium text-text-secondary truncate max-w-[160px]">{gitSummary.branch}</span>
                </span>
                {(gitSummary.added > 0 || gitSummary.removed > 0) && (
                  <span className="font-mono flex gap-1 shrink-0">
                    {gitSummary.added > 0 && <span className="text-success">+{gitSummary.added}</span>}
                    {gitSummary.removed > 0 && <span className="text-danger">-{gitSummary.removed}</span>}
                  </span>
                )}
                {gitSummary.ahead > 0 && <span className="text-text-muted font-mono shrink-0">↑{gitSummary.ahead}</span>}
                {gitSummary.behind > 0 && <span className="text-text-muted font-mono shrink-0">↓{gitSummary.behind}</span>}
                <span className="flex-1" />
                {(gitSummary.dirty > 0 || gitSummary.ahead > 0 || gitSummary.added > 0) && (
                  <button
                    onClick={createPR}
                    disabled={prBusy}
                    title="Create a pull request with gh"
                    className="inline-flex items-center gap-1 h-5 px-2 rounded-md bg-bg-input border border-border-subtle text-text-secondary hover:text-text-primary hover:border-accent/40 transition disabled:opacity-50 shrink-0"
                  >
                    <GitPullRequest size={10} />
                    {prBusy ? 'Creating…' : 'Create PR'}
                  </button>
                )}
              </div>
            ) : null
          }
        />

        {/* STEER / NOTE is a live-turn control surface                           
                                                                                   
                                                                                 
                                                                                
                                                                            
                                                                                 
                                                                               
                                                                           
                                              */}
        <ComposerValue controller={composerController}>
          {(composerText) => streaming && !steerDockDismissed && (!!composerText.trim() || !!steerNoteReceipt) && (
          <section
            className="snd-bar"
            data-steer-note-dock
            data-guidance-mode={streamSendMode === 'queue' ? 'queue' : steerTone}
            data-expanded={steerDockExpanded ? 'true' : 'false'}
            role="region"
            aria-label="Live turn guidance"
            onKeyDown={handleSteerDockKeyDown}
          >
            <span className="snd-bar__live" title="A turn is running. Guide it live">
              <span className="snd-bar__live-dot" aria-hidden="true" />
              Live
            </span>

            <div className="snd-bar__modes" role="radiogroup" aria-label="Steer tone">
              {(['steer', 'note'] as const).map((mode) => {
                const tone = mode === 'note' ? 'note' : 'redirect';
                const active = streamSendMode === 'steer' && steerTone === tone;
                return (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={mode === 'steer' ? 'Steer: redirect the current work' : 'Note: add context without redirecting'}
                    tabIndex={steerTone === tone ? 0 : -1}
                    title={mode === 'steer' ? 'Redirect what it is doing now' : 'Add context, keep course'}
                    data-mode={mode}
                    data-active={active ? 'true' : 'false'}
                    className="snd-bar__mode"
                    onClick={() => {
                      setStreamSendMode('steer');
                      setSteerTone(tone);
                      setSteerNoteReceipt(null);
                    }}
                  >
                    <span className="snd-bar__mode-icon" aria-hidden="true">
                      {mode === 'steer' ? <Zap size={12} /> : tone === 'note' ? <StickyNote size={12} /> : <CornerUpRight size={12} />}
                    </span>
                    <span className="snd-bar__mode-label">{mode === 'steer' ? 'Steer' : 'Note'}</span>
                    <span className="snd-bar__mode-desc">
                      {mode === 'steer' ? 'Redirect what it is doing now' : 'Add context, keep course'}
                    </span>
                  </button>
                );
              })}
            </div>

            <div
              className="snd-bar__receipt"
              data-status={steerNoteReceipt?.state ?? 'ready'}
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <span className="snd-bar__receipt-icon" aria-hidden="true">
                {steerNoteReceipt?.state === 'sending' ? (
                  <Loader2 size={11} />
                ) : steerNoteReceipt?.state === 'landed' ? (
                  <Check size={11} strokeWidth={2.5} />
                ) : steerNoteReceipt?.state === 'queued' ? (
                  <ListPlus size={11} />
                ) : (
                  <span className="snd-bar__ready-mark" />
                )}
              </span>
              <span className="snd-bar__receipt-text">
                {steerNoteReceipt?.message ?? (
                  streamSendMode === 'queue'
                    ? 'Sends as a new message after this turn'
                    : steerTone === 'redirect'
                      ? 'Redirects the work at the next live step'
                      : 'Adds context without changing direction'
                )}
              </span>
            </div>

            <button
              type="button"
              className="snd-bar__after"
              aria-pressed={streamSendMode === 'queue'}
              aria-label="Queue message after the current turn"
              title="Send as a new message after this turn"
              onClick={() => {
                setStreamSendMode('queue');
                setSteerNoteReceipt(null);
              }}
            >
              <ListPlus size={11} aria-hidden="true" />
              After turn
            </button>
            <button
              type="button"
              className="snd-bar__expand"
              aria-expanded={steerDockExpanded}
              aria-label={steerDockExpanded ? 'Hide guidance details' : 'Show guidance details'}
              title={steerDockExpanded ? 'Hide details' : 'Show details'}
              onClick={() => setSteerDockExpanded((v) => !v)}
            >
              <ChevronDown size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="snd-bar__dismiss"
              onClick={() => {
                setSteerDockDismissed(true);
                setSteerNoteReceipt(null);
              }}
              aria-label="Dismiss live guidance dock"
              title="Dismiss live guidance (Esc)"
            >
              <X size={12} aria-hidden="true" />
            </button>
          </section>
          )}
        </ComposerValue>

        {/* /btw side chat                                                      
                                                                                  */}
        {btwSideChat && (
          <SideChat
            referenceText={btwSideChat.reference}
            initialAsk={btwSideChat.userText || undefined}
            model={session.model}
            effort={session.effort}
            onClose={() => setBtwSideChat(null)}
          />
        )}

        {                                                                  
                                             }
        {!session.toolsEnabled && (
          <div className="mt-2 flex items-center justify-between gap-2 px-2 py-1 rounded-md bg-warn/10 border border-warn/30 min-w-0">
            <div className="flex items-center gap-1.5 text-[11px] text-warn min-w-0 flex-1 truncate">
              <Wrench size={11} className="shrink-0" />
              <span className="truncate">Tools are off. Apex cannot browse, run commands, or open your files.</span>
            </div>
            <button
              onClick={() => setToolsEnabled(session.id, true)}
              className="h-6 px-2 rounded text-[10px] font-semibold bg-warn/25 hover:bg-warn/40 text-warn transition shrink-0"
            >
              Enable
            </button>
          </div>
        )}
        {                                                                    
                                                                              
                                                              }
        <div className="mt-2 flex flex-wrap items-center gap-x-1 gap-y-1.5">
          <div className="flex flex-wrap items-center gap-1 min-w-0">
            <div className="relative shrink-0">
              <button
                onClick={() => {
                  setShowPermPicker((v) => !v);
                  setShowModelPicker(false);
                  setShowEffortPicker(false);
                  setShowMicPicker(false);
                }}
                title={`What Apex may do: ${currentPerm.name}. ${currentPerm.desc}`}
                aria-label={`What Apex may do: ${currentPerm.name}`}
                aria-haspopup="menu"
                aria-expanded={showPermPicker}
                className={`px-2 h-7 rounded-md text-[11px] font-semibold border transition flex items-center gap-1 ${
                  session.permissionMode === 'bypassPermissions'
                    ? 'bg-danger/10 text-danger border-danger/30'
                    : session.permissionMode === 'plan'
                    ? 'bg-accent/10 text-accent border-accent/30'
                    : 'bg-bg-input text-text-tertiary border-border-subtle hover:text-text-primary'
                }`}
              >
                <currentPerm.icon size={11} />
                <span className="hidden sm:inline truncate">{currentPerm.name}</span>
                <ChevronDown size={10} className="opacity-70" />
              </button>
              {showPermPicker && (
                <PermPopup
                  current={session.permissionMode}
                  onPick={(id) => {
                    void setPermissionMode(session.id, id).then((receipt) => {
                      if (receipt.ok) setShowPermPicker(false);
                      else toast({ body: `Permission mode unchanged (${receipt.error || 'rejected'})`, tone: 'warn' });
                    });
                  }}
                  onClose={() => setShowPermPicker(false)}
                />
              )}
            </div>
            <PlusMenu
              workspaceLocked={!!session.workspaceDir}
              onAttachFiles={pickAttachments}
              onAttachFolder={async () => {
                                                                              
                if (session.workspaceDir) return;
                const dir = await window.api.workspace.pick();
                if (dir && session) updateSession(session.id, { workspaceDir: dir });
              }}
              onSlashCommands={() => {
                composerController.setValue('/');
                composerController.focus();
              }}
              onConnectors={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'mcp' }))}
              onPlugins={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'plugins' }))}
              onSkills={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'skills' }))}
              onApps={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'apps' }))}
            />
            {                                                                
                                                                                
                                                                              
                                                                             }
            <div className="inline-flex items-center h-7 rounded-md overflow-hidden shrink-0">
              <button
                title={
                  voiceCallState === 'idle'
                    ? 'Voice call: talk to this agent hands-free (uses your chosen mic + speaker). Dictation: /dictate'
                    : voiceCallState === 'listening'
                    ? 'Voice call - listening. Click to end.'
                    : voiceCallState === 'speaking'
                    ? 'Voice call - speaking. Click to end.'
                    : 'Voice call - working. Click to end.'
                }
                onClick={() => void toggleVoiceCall()}
                aria-label={voiceCallState !== 'idle' ? 'End voice call' : 'Start voice call'}
                aria-pressed={voiceCallState !== 'idle'}
                className={`h-7 w-7 rounded-l-md flex items-center justify-center transition ${focusRing} ${
                  voiceCallState === 'idle'
                    ? 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                    : voiceCallState === 'speaking'
                    ? 'bg-accent/20 text-accent animate-pulse'
                    : 'bg-success/20 text-success animate-pulse'
                }`}
              >
                <Mic size={13} aria-hidden="true" />
              </button>
              <PickerButton
                open={showMicPicker}
                onToggle={() => {
                  setShowMicPicker((v) => !v);
                  setShowEffortPicker(false);
                  setShowModelPicker(false);
                  setShowPermPicker(false);
                }}
                label=""
                icon={null}
                triggerTitle="Choose microphone"
                triggerAriaLabel="Choose microphone device"
                triggerClassName={`h-7 w-5 rounded-r-md flex items-center justify-center border-l border-border-subtle text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition ${focusRing}`}
                triggerChildren={<ChevronDown size={10} className="shrink-0" />}
              >
                <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-text-muted font-semibold">Microphone</div>
                {micDevices.length === 0 && (
                  <div className="px-3 py-2 text-[11px] text-text-tertiary">
                    No input devices found. Grant mic permission to see options.
                  </div>
                )}
                {micDevices.map((d) => (
                  <button
                    key={d.deviceId}
                    onClick={() => {
                      setSelectedMicId(d.deviceId);
                      try { localStorage.setItem('cab_selectedMicId', d.deviceId); } catch {}
                      setShowMicPicker(false);
                    }}
                    className={`w-full text-left px-3 py-1.5 text-xs hover:bg-bg-hover transition flex items-center gap-2 ${
                      d.deviceId === selectedMicId ? 'text-accent' : 'text-text-secondary'
                    }`}
                    title={d.label || d.deviceId}
                  >
                    <Mic size={11} />
                    <span className="truncate">{d.label || `Device ${d.deviceId.slice(0, 6)}`}</span>
                    {d.deviceId === selectedMicId && <span className="ml-auto text-[10px]">✓</span>}
                  </button>
                ))}
                {                                                                      
                                                                                      
                                                                                       
                                                                                        
                                                                                       }
                <div className="my-1 border-t border-border-subtle" />
                <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-text-muted font-semibold">Agent voice</div>
                <div className="px-3 pb-1 text-[10px] text-text-tertiary leading-snug">
                  The voice the agent speaks its replies in.
                </div>
                {(() => {
                  const groups = voicesForSession(session?.model, grokReady);
                  const curVoiceId = resolveVoice(session?.voiceId, groups).voice?.id;
                  const COLLAPSE = 6;                                              
                  return (
                    <>
                      {groups.map((g) => {
                        const big = g.voices.length > COLLAPSE;
                        const shown = showAllVoices || !big ? g.voices : g.voices.slice(0, COLLAPSE);
                        return (
                          <div key={g.engine}>
                            <div className="px-3 pt-1.5 pb-0.5 text-[10px] uppercase tracking-wider text-text-muted font-semibold flex items-center gap-1.5">
                              <span>{g.label}</span>
                              {!g.available && (
                                <span className="text-[9px] normal-case tracking-normal text-text-tertiary font-normal">· unavailable</span>
                              )}
                            </div>
                            {!g.available && g.engine === 'grok' && (
                              <div className="px-3 pb-1 text-[10px] text-text-tertiary leading-snug">
                                Turn on the grok-mcp connector to use these voices.
                              </div>
                            )}
                            {shown.map((v) => {
                              const disabled = !g.available;
                              return (
                                <button
                                  key={v.id}
                                  disabled={disabled}
                                  onClick={() => {
                                    if (disabled) return;
                                    if (session) useSessions.getState().setSessionVoice(session.id, v.id);
                                    try { voiceCallRef.current?.setVoice(v.id); } catch {              }
                                  }}
                                  className={`w-full text-left px-3 py-1.5 text-xs transition flex items-center gap-2 ${
                                    disabled
                                      ? 'text-text-muted opacity-50 cursor-not-allowed'
                                      : v.id === curVoiceId
                                        ? 'text-accent hover:bg-bg-hover'
                                        : 'text-text-secondary hover:bg-bg-hover'
                                  }`}
                                  title={v.description || v.label}
                                >
                                  <Volume2 size={11} className="shrink-0" />
                                  <span className="truncate">{v.label}</span>
                                  {v.id === curVoiceId && <span className="ml-auto text-[10px]">✓</span>}
                                </button>
                              );
                            })}
                            {big && (
                              <button
                                onClick={() => setShowAllVoices((x) => !x)}
                                className={`w-full text-left px-3 py-1 text-[11px] text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition ${focusRing}`}
                              >
                                {showAllVoices ? 'Show fewer' : `More voices (${g.voices.length - shown.length})`}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </>
                  );
                })()}
              </PickerButton>
            </div>
            <ComposerValue controller={composerController}>
              {(composerText) => {
                const badge = translationBadge(translationPrefs, composerText);
                return badge ? (
                  <span
                    className="h-7 px-2 rounded-md bg-bg-input border border-border-subtle text-[11px] text-text-secondary inline-flex items-center gap-1 shrink-0"
                    title="Translation pipeline is enabled in Settings"
                  >
                    <Sparkles size={10} className="text-accent" />
                    <span className="truncate max-w-[150px]">{badge}</span>
                  </span>
                ) : null;
              }}
            </ComposerValue>
          </div>

          <div className="flex items-center gap-1.5 flex-nowrap justify-end self-center shrink-0 ml-auto">
            <PickerButton
              open={showModelPicker}
              onToggle={() => {
                setShowModelPicker((v) => !v);
                setShowEffortPicker(false);
                setShowPermPicker(false);
              }}
              label={currentModel?.name || effectiveModelId}
              icon={
                <>
                  {(() => {
                                                                                     
                                                                                    
                                                                       
                    const Mark = providerMark(currentModel?.id || effectiveModelId || currentProvider);
                    return Mark ? (
                      <Mark size={13} className="text-text-tertiary shrink-0" />
                    ) : (
                      <Bot size={11} className="text-accent" />
                    );
                  })()}
                  <span
                    aria-hidden
                    className="h-[7px] w-[7px] rounded-full shrink-0"
                    style={{ backgroundColor: PROVIDER_DOT[currentProvider] }}
                  />
                  {/* STRICT_MODEL_BADGE_START                                    
                                                                                  */}
                  {session.strictModel === true && (
                    <span
                      title="Strict model: never switches models. If this one is unavailable the turn stops instead."
                      className="text-[8px] uppercase tracking-wide font-semibold px-1 rounded border border-border-subtle bg-bg-input text-text-secondary shrink-0"
                    >
                      strict
                    </span>
                  )}
                  {/* STRICT_MODEL_BADGE_END */}
                </>
              }
              align="right"
              panelClassName="w-72 max-h-80"
            >
              <div className="px-3 pt-1.5 pb-1 flex items-center justify-between gap-2">
                <span className="text-[10px] uppercase tracking-wider text-text-muted font-semibold">Model</span>
                {models.length > 0 && (
                  <span className="text-[9px] text-text-muted/70 tabular-nums">{visibleModels.length} models</span>
                )}
              </div>
              {models.length === 0 && (
                <div className="px-3 py-2.5 text-[11px] text-text-tertiary flex items-center gap-2">
                  <RefreshCw size={11} className="animate-spin" />
                  Loading models…
                </div>
              )}
              {PROVIDER_ORDER.filter((provider) => providerGroups[provider].length > 0).map((provider, gi) => (
                <div key={provider} className={gi > 0 ? 'mt-1 pt-1 border-t border-border-subtle' : ''}>
                  <div className="px-3 pt-1 pb-0.5 flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className="h-[7px] w-[7px] rounded-full shrink-0"
                      style={{ backgroundColor: PROVIDER_DOT[provider] }}
                    />
                    <span className="text-[10px] uppercase tracking-wider text-text-muted font-semibold">
                      {providerLabel(provider)}
                    </span>
                  </div>
                  {providerGroups[provider].map((m) => {
                                                                                   
                                                                                           
                    const active = m.id === effectiveModelId;
                    const flatIdx = orderedModels.findIndex((x) => x.id === m.id);
                    const kbFocus = flatIdx >= 0 && flatIdx === modelHighlight;
                                                                                              
                                                                                               
                                                                                            
                    const modelProvider = m.provider || providerForModel(m.id);
                    const unavailable = modelProvider === 'claude' && !auth.signedIn && !apiKey;
                    return (
                      <button
                        key={m.id}
                        ref={kbFocus ? kbModelRowRef : undefined}
                        disabled={unavailable}
                        onMouseEnter={() => { if (!unavailable) setModelHighlight(flatIdx); }}
                        onClick={() => {
                          if (unavailable) return;
                          setModel(session.id, m.id, modelProvider);
                          setShowModelPicker(false);
                        }}
                        title={unavailable ? `${m.name} · sign in to Claude to use this model` : m.desc ? `${m.name} · ${m.desc}` : m.name}
                        className={`w-full text-left pl-3 pr-2.5 py-1.5 transition flex items-center gap-2 ${
                          unavailable ? 'opacity-40 cursor-not-allowed' : active ? 'bg-accent/10 hover:bg-accent/15' : kbFocus ? 'bg-bg-hover' : 'hover:bg-bg-hover'
                        }`}
                      >
                        <span className="flex-1 min-w-0">
                          <span className="flex items-center gap-1.5 min-w-0">
                            <span
                              className={`text-xs font-semibold truncate ${
                                active ? 'text-accent' : 'text-text-primary'
                              }`}
                            >
                              {m.name}
                            </span>
                            {m.supportsReasoning && (
                              <span title="Supports extended thinking" className="shrink-0 inline-flex text-text-muted">
                                <Brain size={10} />
                              </span>
                            )}
                            {m.hidden && (
                              <span className="shrink-0 text-[8px] uppercase tracking-wide font-medium px-1 py-px rounded bg-bg-input border border-border-subtle text-text-muted">
                                hidden
                              </span>
                            )}
                            {unavailable && (
                              <span className="shrink-0 text-[8px] uppercase tracking-wide font-medium px-1 py-px rounded bg-warn/10 border border-warn/30 text-warn">
                                sign in
                              </span>
                            )}
                          </span>
                          {m.desc && (
                            <span className="block text-[10px] text-text-muted truncate leading-snug">{m.desc}</span>
                          )}
                        </span>
                        <span className="shrink-0 flex items-center gap-1.5">
                          {                                                      
                                                                                
                                                                       }
                          <span
                            title={`Memory: holds about ${m.contextWindow ? formatContextWindow(m.contextWindow) : contextWindowLabel(m.id)} of conversation at once`}
                            className="text-[9px] font-medium tabular-nums px-1.5 py-px rounded-full bg-bg-input border border-border-subtle text-text-muted"
                          >
                            {m.contextWindow ? formatContextWindow(m.contextWindow) : contextWindowLabel(m.id)}
                          </span>
                          {active ? (
                            <Check size={12} className="text-accent shrink-0" />
                          ) : (
                            <span aria-hidden className="w-3 shrink-0" />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
              {(hiddenModelCount > 0 || showAllModels) && (
                <button
                  onClick={() => setShowAllModels((v) => !v)}
                  className={`w-full mt-1 pt-1.5 pb-1 border-t border-border-subtle text-[10px] text-text-muted hover:text-text-secondary flex items-center justify-center gap-1 transition ${focusRing}`}
                >
                  {showAllModels ? 'Show fewer models' : `More models (${hiddenModelCount})`}
                </button>
              )}
              {/fable/i.test(session.model) &&
                (() => {
                                                                               
                  const on = session.fableAutoFallback !== false;
                  return (
                    <button
                      onClick={() => updateSession(session.id, { fableAutoFallback: !on })}
                      role="switch"
                      aria-checked={on}
                      className={`w-full mt-1 pt-2 pb-1.5 px-3 border-t border-border-subtle flex items-center gap-2.5 text-left transition hover:bg-bg-hover ${focusRing}`}
                    >
                      <span className="flex-1 min-w-0">
                        <span className="block text-[11px] font-medium text-text-primary">
                          Auto-fallback to Opus on refusal
                        </span>
                        <span className="block text-[10px] text-text-muted leading-snug">
                          Reroute the turn to Opus 5 if Fable declines.
                        </span>
                      </span>
                      <MiniSwitch on={on} />
                    </button>
                  );
                })()}
              {/* STRICT_MODEL_TOGGLE_START                                 
                                                                          
                                                                      */}
              {currentProvider === 'claude' &&
                (() => {
                  const strict = session.strictModel === true;
                  return (
                    <button
                      onClick={() => updateSession(session.id, { strictModel: !strict })}
                      role="switch"
                      aria-checked={strict}
                      className={`w-full mt-1 min-h-[44px] pt-2 pb-1.5 px-3 border-t border-border-subtle flex items-center gap-2.5 text-left transition hover:bg-bg-hover ${focusRing}`}
                    >
                      <span className="flex-1 min-w-0">
                        <span className="block text-[11px] font-medium text-text-primary">
                          Strict model
                        </span>
                        <span className="block text-[10px] text-text-muted leading-snug">
                          Never switch models. If this one is unavailable, the turn stops instead.
                        </span>
                      </span>
                      <MiniSwitch on={strict} />
                    </button>
                  );
                })()}
              {/* STRICT_MODEL_TOGGLE_END */}
            </PickerButton>
            <ThinkingSelector
              model={session.model}
              value={session.effort}
              ultraEffort={session.ultraEffort}
              onUltraEffortChange={(e) => setUltraEffort(session.id, e)}
              fast={!!session.fast}
              open={showEffortPicker}
              onOpenChange={(o) => {
                setShowEffortPicker(o);
                if (o) {
                  setShowModelPicker(false);
                  setShowPermPicker(false);
                }
              }}
              onChange={(e) => {
                if (e === 'fast') {
                  setFast(session.id, true);
                } else {
                  setFast(session.id, false);
                  setEffort(session.id, e);
                }
              }}
            />
            {                                                                
                                                                                }
            {(() => {
              const fastProvider = session.provider || providerForModel(session.model);
              if (fastProvider === 'claude') return null;
              const fastModeOn = !!session.fastMode;
              return (
                <button
                  onClick={() => setFastMode(session.id, !fastModeOn)}
                  role="switch"
                  aria-checked={fastModeOn}
                  aria-label="Fast mode"
                  title={
                    fastModeOn
                      ? 'Fast mode is on: the thinking step is skipped, so replies come back quickest. Click to turn off.'
                      : 'Fast mode: skip the thinking step for the quickest replies. Applies to this session only.'
                  }
                  className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 shrink-0 transition ${focusRing} ${
                    fastModeOn
                      ? 'bg-accent/10 border-accent/40 text-accent'
                      : 'bg-bg-input border-border-subtle text-text-muted hover:text-text-secondary hover:bg-bg-hover'
                  }`}
                >
                  <Zap size={11} className="shrink-0" />
                  <span>Fast</span>
                </button>
              );
            })()}
            {                                                                    
                                                                                  
                                                                                }
            <ComposerValue controller={composerController}>
              {(composerText) => (
                <ContextMenu
                  items={
                    streaming && !composerText.trim()
                      ? [
                          { label: 'Stop now', icon: <Square size={13} />, hint: 'Esc', onClick: () => stopStream() },
                          {
                            label: stopAfterToolPending ? 'Stopping after current tool…' : 'Stop after current tool',
                            icon: <Wrench size={13} />,
                            onClick: () => void stopAfterCurrentTool(),
                          },
                        ]
                      : []
                  }
                >
                  {(openMenu) => (
                    <button
                      onClick={() => {
                        const hasContent = !!composerText.trim() || pendingAttachments.length > 0;
                        if (streaming && hasContent) {
                          if (streamSendMode === 'steer') void steerCurrent();
                          else void send();
                        } else if (streaming) {
                          stopStream();
                        } else {
                          void send();
                        }
                      }}
                      onContextMenu={streaming && !composerText.trim() && pendingAttachments.length === 0 ? openMenu : undefined}
                      disabled={!streaming && !composerText.trim() && pendingAttachments.length === 0}
                      title={
                        streaming
                          ? (composerText.trim() || pendingAttachments.length > 0)
                            ? streamSendMode === 'steer'
                              ? steerTone === 'note'
                                ? 'Queue a note for the current turn (Enter)'
                                : 'Steer the current turn (Enter)'
                              : 'Queue for when the turn ends (Enter)'
                            : 'Stop generating · right-click for more'
                          : 'Send (Enter)'
                      }
                      aria-label={
                        streaming && !composerText.trim() && pendingAttachments.length === 0
                          ? 'Stop generating'
                          : streaming && streamSendMode === 'steer'
                            ? steerTone === 'note' ? 'Queue note for running turn' : 'Send steer to running turn'
                            : streaming ? 'Queue message after running turn' : 'Send message'
                      }
                      aria-keyshortcuts="Enter"
                      data-metal-state={streaming && !composerText.trim() && pendingAttachments.length === 0 ? 'stop' : 'send'}
                      className={`h-7 w-7 rounded-[10px] border border-border-subtle bg-bg-elevated flex items-center justify-center disabled:opacity-50 disabled:cursor-not-allowed shrink-0 ${focusRing} ${
                        streaming && !composerText.trim() && pendingAttachments.length === 0
                          ? 'text-danger'
                          : 'text-text-primary'
                      }`}
                    >
                      {streaming && !composerText.trim() && pendingAttachments.length === 0 ? <Square size={12} fill="currentColor" /> : <Send size={13} />}
                    </button>
                  )}
                </ContextMenu>
              )}
            </ComposerValue>
          </div>
        </div>
      </div>
    </div>
  );
}

   
                                              
                                                                          
                                                                         
                                                                        
                                                              
                                                                           
                                                                    
                                        
   


                                                                             
                                                                        
function MiniSwitch({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`relative inline-flex h-3.5 w-6 shrink-0 items-center rounded-full transition-colors ${
        on ? 'bg-accent' : 'bg-bg-input border border-border-subtle'
      }`}
    >
      <span
        className={`inline-block h-2.5 w-2.5 rounded-full bg-white shadow transition-transform ${
          on ? 'translate-x-[11px]' : 'translate-x-[2px]'
        }`}
      />
    </span>
  );
}

function PlusMenu({
  onAttachFiles,
  onAttachFolder,
  onSlashCommands,
  onConnectors,
  onPlugins,
  onSkills,
  onApps,
  workspaceLocked,
}: {
  onAttachFiles: () => void;
  onAttachFolder: () => void;
  onSlashCommands: () => void;
  onConnectors: () => void;
  onPlugins: () => void;
  onSkills: () => void;
  onApps: () => void;
  workspaceLocked: boolean;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<null | 'connectors' | 'plugins' | 'skills' | 'apps'>(null);
                                                                                 
                                                                               
  const [subFlip, setSubFlip] = useState(false);
  useEffect(() => { setSubFlip(false); }, [sub]);
                                                                                 
                                                                                   
  const subFlyoutEl = useRef<HTMLDivElement | null>(null);
  const subRef = useCallback((el: HTMLDivElement | null) => {
    subFlyoutEl.current = el;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth - 8 && !subFlip) setSubFlip(true);
  }, [subFlip]);
                                                                                   
                                                                                  
                                                                                     
  const ptrPrev = useRef<Point>({ x: 0, y: 0 });
  const ptrCur = useRef<Point>({ x: 0, y: 0 });
  const [plugins, setPlugins] = useState<Array<{ name: string; enabled: boolean }>>([]);
  const [skills, setSkills] = useState<Array<{ name: string; enabled: boolean }>>([]);
  const [mcp, setMcp] = useState<Array<{ name: string }>>([]);
                                                                                  
  const [mcpStatus, setMcpStatus] = useState<ConnectorRuntimeStatus[]>([]);
  const [apps, setApps] = useState<Array<{ id: string; name: string; cwd?: string; command?: string }>>([]);
                                                                                   
                                                                                    
                                                                                    
                                                                      
  const refreshMcpStatus = useCallback(() => {
    window.api.mcp.status().then((s) => setMcpStatus(s || [])).catch(() => {});
  }, []);
  const toggleConnector = useCallback(
    (name: string, next: boolean) => {
                                                                                         
                                                                                  
                                                                          
      const p = next ? window.api.mcp.start(name) : window.api.mcp.stop(name);
      Promise.resolve(p).catch(() => {}).finally(() => refreshMcpStatus());
    },
    [refreshMcpStatus],
  );
                                                                                 
                                                                        
                                                                                
                                                                           
                                                                                 
                                          
  const revertToggle = useCallback(
    (kind: 'plugin' | 'skill', name: string, attempted: boolean, reason: string) => {
      const rollback = (prev: Array<{ name: string; enabled: boolean }>) =>
        prev.map((row) => (row.name === name ? { ...row, enabled: !attempted } : row));
      if (kind === 'plugin') setPlugins(rollback);
      else setSkills(rollback);
      toast({
        title: `Could not ${attempted ? 'enable' : 'disable'} ${kind}`,
        body: `${name}: ${reason}`,
        tone: 'error',
      });
    },
    [toast],
  );
  const togglePlugin = useCallback(
    async (name: string, enabled: boolean) => {
      setPlugins((prev) => prev.map((p) => (p.name === name ? { ...p, enabled } : p)));
      try {
        const ok = await window.api.plugins.setEnabled(name, enabled);
        if (!ok) revertToggle('plugin', name, enabled, 'the app could not write the plugin state');
      } catch (e) {
        revertToggle('plugin', name, enabled, e instanceof Error ? e.message : String(e));
      }
    },
    [revertToggle],
  );
  const toggleSkill = useCallback(
    async (name: string, enabled: boolean) => {
      setSkills((prev) => prev.map((s) => (s.name === name ? { ...s, enabled } : s)));
      try {
        const ok = await window.api.skills.setEnabled(name, enabled);
        if (!ok) revertToggle('skill', name, enabled, 'the app could not write the skill state');
      } catch (e) {
        revertToggle('skill', name, enabled, e instanceof Error ? e.message : String(e));
      }
    },
    [revertToggle],
  );
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
                                                                             
  const [coords, setCoords] = useState<{ bottom: number; left: number } | null>(null);

  useEffect(() => {
    if (!open) {
      setSub(null);
      setCoords(null);
      return;
    }
    const r = btnRef.current?.getBoundingClientRect();
    if (r) setCoords({ bottom: window.innerHeight - r.top + 6, left: r.left });
    function close(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
        setSub(null);
      }
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (sub) setSub(null);
        else setOpen(false);
      }
    }
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open, sub]);

  useEffect(() => {
    if (!open) return;
    const loadSkills = () => window.api.skills.list().then((list) => setSkills(list as any)).catch(() => {});
    window.api.plugins.list().then((list) => setPlugins(list as any));
    loadSkills();
    window.api.mcp.listConfig().then((cfg) => setMcp((cfg?.servers || []) as any));
    window.api.apps.savedList().then((cfg) => setApps((cfg?.apps || []) as any));
    refreshMcpStatus();
                                                                                  
                                                                                  
    const offMcp = window.api.mcp.onStatusChanged(refreshMcpStatus);
                                                                            
                                                                           
                                                                               
                                                                     
    const onCatalog = () => { loadSkills(); };
    window.addEventListener('skills:catalog-changed', onCatalog);
    return () => {
      offMcp();
      window.removeEventListener('skills:catalog-changed', onCatalog);
    };
  }, [open, refreshMcpStatus]);

                                                                          
                                                                                 
                                                                    
  useEffect(() => {
    if (!open) return;
    function onMove(e: PointerEvent) {
      ptrPrev.current = ptrCur.current;
      ptrCur.current = { x: e.clientX, y: e.clientY };
    }
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [open]);

                                                                                  
                                                                                    
                                                                                   
                                                                         
  const requestSub = useCallback(
    (next: 'connectors' | 'plugins' | 'skills' | 'apps') => {
      setSub((curSub) => {
        if (curSub && curSub !== next) {
          const el = subFlyoutEl.current;
          if (el && isPointerHeadingToRect(ptrPrev.current, ptrCur.current, el.getBoundingClientRect())) {
            return curSub;                                                                 
          }
        }
        return next;
      });
    },
    [],
  );

  function renderSub() {
    if (!sub) return null;
    type SubItem = {
      key: string;
      name: string;
      enabled?: boolean;
      onToggle?: (next: boolean) => void;
      status?: 'ready' | 'starting' | 'failed' | 'dormant' | 'stopped';
      statusText?: string;
    };
    const config: {
      label: string;
      note?: string;
      items: SubItem[];
      emptyMsg: string;
      manageLabel: string;
      addLabel: string;
      manage: () => void;
    } = {
      connectors: {
        label: 'Connectors',
        items: mcp.map((m) => {
          const st = mcpStatus.find((x) => x.name === m.name);
          const running = !!st?.running;
          const status = st?.status
            ?? (running ? (st?.ready ? 'ready' : 'starting') : 'stopped');
          const statusText = st?.degraded?.needsSignIn
            ? `Sign-in required: ${st.degraded.reason}`
            : st?.degraded?.retrying
              ? `Retrying: ${st.degraded.reason}`
              : st?.degraded?.reason || st?.lastStartError || status;
          return {
            key: m.name,
            name: m.name,
            enabled: running,                                  
            status,
            statusText,
            onToggle: (next: boolean) => toggleConnector(m.name, next),
          };
        }),
        emptyMsg: 'No connectors yet',
        manageLabel: 'Manage connectors',
        addLabel: 'Add connector',
        manage: onConnectors,
      },
      plugins: {
        label: 'Plugins',
        items: plugins.map((p) => ({
          key: p.name,
          name: p.name,
          enabled: p.enabled,
          onToggle: (next: boolean) => togglePlugin(p.name, next),
        })),
        emptyMsg: 'No plugins installed',
        manageLabel: 'Manage plugins',
        addLabel: 'Add plugin',
        manage: onPlugins,
      },
      skills: {
        label: 'Skills',
        items: skills.map((s) => ({
          key: s.name,
          name: s.name,
          enabled: s.enabled,
          onToggle: (next: boolean) => toggleSkill(s.name, next),
        })),
        emptyMsg: 'No skills installed',
        manageLabel: 'Manage skills',
        addLabel: 'Install from marketplace',
        manage: onSkills,
      },
      apps: {
        label: 'Apps',
                                                                                     
                                                                                       
                                                                                      
                                                                               
        items: apps.map((a) => ({
          key: a.id,
          name: a.name,
          onLaunch: a.command
            ? () => { try { void window.api.apps.spawn(a.id, a.cwd || '', a.command || ''); } catch {              } }
            : onApps,
        })),
        emptyMsg: 'No apps saved',
        manageLabel: 'Manage apps',
        addLabel: 'Add app',
        manage: onApps,
      },
    }[sub];
    return (
      <div
        ref={subRef}
        className={`absolute ${subFlip ? 'right-full mr-1' : 'left-full ml-1'} bottom-0 w-60 max-w-[calc(100vw-3rem)] rounded-lg bg-bg-overlay border border-border-subtle shadow-e3 py-1 z-40 animate-fade-in max-h-80 overflow-y-auto`}
      >
        <div className="flex items-center justify-between px-3 py-1">
          <span className="text-[10px] uppercase tracking-wider text-text-muted font-semibold">
            {config.label}
          </span>
          {config.note && (
            <span className="text-[8.5px] uppercase tracking-wider text-accent/80 font-semibold px-1 py-px rounded bg-accent/10 border border-accent/30">
              {config.note}
            </span>
          )}
        </div>
        {config.items.length === 0 ? (
          <div className="px-3 py-2 text-[11px] text-text-muted italic">{config.emptyMsg}</div>
        ) : (
                                                                                       
                                                                        
          config.items.map((it) => {
                                                                                        
                                                                                 
            const launch = (it as { onLaunch?: () => void }).onLaunch;
            const clickable = !!it.onToggle || !!launch;
            return (
            <button
              key={it.key}
              type="button"
              disabled={!clickable}
              onClick={() => {
                if (it.onToggle) it.onToggle(!it.enabled);
                else if (launch) { launch(); setOpen(false); setSub(null); }
              }}
              className={`w-full flex items-center gap-2 px-3 py-1.5 text-xs text-left transition ${
                clickable ? 'hover:bg-bg-hover text-text-secondary' : 'text-text-secondary cursor-default'
              }`}
            >
              <span className="flex-1 truncate">{it.name}</span>
              {it.status && (
                <span
                  title={it.statusText || it.status}
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    it.status === 'ready'
                      ? 'bg-success'
                      : it.status === 'starting'
                        ? 'bg-warn animate-pulse'
                        : it.status === 'failed'
                          ? 'bg-danger'
                          : 'bg-text-muted'
                  }`}
                />
              )}
              {it.enabled != null &&
                (it.onToggle ? (
                  <MiniSwitch on={it.enabled} />
                ) : (
                  <span className={`w-1.5 h-1.5 rounded-full ${it.enabled ? 'bg-success' : 'bg-text-muted'}`} />
                ))}
            </button>
            );
          })
        )}
        <div className="my-1 mx-2 h-px bg-border-subtle" />
        <button
          onClick={() => {
            config.manage();
            setOpen(false);
            setSub(null);
          }}
          className="w-full flex items-center gap-2 px-3 py-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary transition"
        >
          <Plus size={11} />
          {config.addLabel} / {config.manageLabel.replace(/^Manage\s*/, '')}
        </button>
      </div>
    );
  }

  const items = [
    { id: 'files', label: 'Add files or photos', icon: Paperclip, onClick: onAttachFiles, trail: false },
                                                                      
                                                                           
    ...(workspaceLocked
      ? []
      : [
          {
            id: 'folder',
            label: 'Pick workspace folder',
            icon: FolderIcon2,
            onClick: onAttachFolder,
            trail: false,
          },
        ]),
    { id: 'slash', label: 'Slash commands', icon: Wrench, onClick: onSlashCommands, trail: false },
    { sep: true } as any,
    { id: 'connectors', label: 'Connectors', icon: ConnectorIcon, sub: 'connectors' as const, trail: true },
    { id: 'plugins', label: 'Plugins', icon: Wrench, sub: 'plugins' as const, trail: true },
    { id: 'skills', label: 'Skills', icon: Sparkles, sub: 'skills' as const, trail: true },
    { id: 'apps', label: 'Apps', icon: AppWindowIcon, sub: 'apps' as const, trail: true },
  ];

  return (
    <div ref={wrapRef} className="relative" onMouseDown={(e) => e.stopPropagation()}>
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        title="Add"
        className="h-7 w-7 rounded-md flex items-center justify-center hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition"
      >
        <Plus size={13} />
      </button>
      {open && coords && (
        <div
          style={{ position: 'fixed', bottom: coords.bottom, left: coords.left }}
          className="w-52 rounded-lg bg-bg-overlay border border-border shadow-e3 py-1 z-[60] animate-scale-in">
          {items.map((it: any, i) =>
            it.sep ? (
              <div key={i} className="my-1 mx-2 h-px bg-border-subtle" />
            ) : (
              <button
                key={it.id}
                onMouseEnter={() => it.sub && requestSub(it.sub)}
                onClick={() => {
                  if (it.sub) {
                    setSub(it.sub);
                  } else {
                    it.onClick?.();
                    setOpen(false);
                    setSub(null);
                  }
                }}
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-xs hover:bg-bg-hover text-text-secondary hover:text-text-primary transition ${
                  sub && sub === it.sub ? 'bg-bg-hover text-text-primary' : ''
                }`}
              >
                <it.icon size={12} />
                <span className="flex-1 text-left">{it.label}</span>
                {it.trail && <ChevronDown size={10} className="-rotate-90 text-text-muted" />}
              </button>
            ),
          )}
          {renderSub()}
        </div>
      )}
    </div>
  );
}

function ConnectorIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
      <rect x="2" y="6" width="6" height="4" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <rect x="9" y="4" width="5" height="8" rx="1" stroke="currentColor" strokeWidth="1.3" />
      <path d="M8 8h1" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function AppWindowIcon({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
      <rect x="2" y="3" width="12" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
      <path d="M2 6h12" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

function FolderIcon2({ size = 12 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
      <path d="M1.5 4.5A1.5 1.5 0 0 1 3 3h3.59a1.5 1.5 0 0 1 1.06.44l.91.92a1.5 1.5 0 0 0 1.06.44H13a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 13 12.8H3A1.5 1.5 0 0 1 1.5 11.3v-6.8Z" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
}

                                                                    
function PermPopup({
  current,
  onPick,
  onClose,
}: {
  current: string;
  onPick: (id: PermissionMode) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
                                                                               
                                                                               
                                                                              
                                                          
  const PANEL_W = 288;
  const [coords, setCoords] = useState<{ bottom: number; left: number; maxH: number } | null>(null);
  useEffect(() => {
    const place = () => {
      const btn = ref.current?.previousElementSibling as HTMLElement | null;
      const r = btn?.getBoundingClientRect();
      if (!r) return;
      const margin = 8;
      const left = Math.max(margin, Math.min(r.left, window.innerWidth - PANEL_W - margin));
                                                                                
                                                                              
                                                                 
      setCoords({ bottom: window.innerHeight - r.top + 6, left, maxH: Math.max(160, r.top - 6 - margin) });
    };
    place();
    function down(e: MouseEvent) {
      const btnEl = ref.current?.previousElementSibling;
      if (ref.current && !ref.current.contains(e.target as Node) && !btnEl?.contains(e.target as Node)) onClose();
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('mousedown', down);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [onClose]);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label="What Apex may do"
      style={
        coords
          ? { position: 'fixed', bottom: coords.bottom, left: coords.left, width: PANEL_W, maxHeight: coords.maxH }
          : { position: 'fixed', visibility: 'hidden', width: PANEL_W }
      }
      className="max-w-[calc(100vw-2rem)] overflow-y-auto scrollbar-thin rounded-xl bg-bg-overlay border border-border shadow-e3 z-[60] py-1.5 animate-scale-in"
    >
      <div className="eyebrow px-3 pt-1 pb-1">
        What Apex may do
      </div>
      {PERM_MODES.map((p) => {
        const active = p.id === current;
        return (
          <button
            key={p.id}
            role="menuitemradio"
            aria-checked={active}
            onClick={() => onPick(p.id)}
            className={`w-full text-left px-3 py-1.5 hover:bg-bg-hover transition flex items-start gap-2 ${focusRing} ${
              active ? 'bg-accent/10' : ''
            }`}
          >
            <p.icon size={12} className={`${p.tone} shrink-0 mt-0.5`} aria-hidden />
            <span className="flex-1 min-w-0">
              <span className={`block text-xs ${active ? 'text-accent font-semibold' : 'text-text-primary'}`}>
                {p.name}
              </span>
              <span className="block text-[10px] text-text-muted leading-snug">{p.desc}</span>
            </span>
            {                                                                 
                                                                                }
            <span
              aria-hidden
              className={`h-1.5 w-1.5 rounded-full shrink-0 mt-[5px] ${active ? 'bg-accent' : 'bg-transparent'}`}
            />
          </button>
        );
      })}
    </div>
  );
}

const MemoizedChatPaneShell = memo(ChatPaneShell);

                                                                                   
                                                                                  
                                                                                   
                                                                                  
export function ChatPane(props: Props) {
  const registerRef = useRef(props.registerCommandFocus);
  const closeRef = useRef(props.onCloseSplit);
  const dashboardRef = useRef(props.onOpenDashboard);
  registerRef.current = props.registerCommandFocus;
  closeRef.current = props.onCloseSplit;
  dashboardRef.current = props.onOpenDashboard;
  const stableRegister = useCallback((fn: () => void) => registerRef.current?.(fn), []);
  const stableClose = useCallback(() => closeRef.current?.(), []);
  const stableOpenDashboard = useCallback((id: string, name?: string) => dashboardRef.current?.(id, name), []);
  return (
    <MemoizedChatPaneShell
      sessionIdOverride={props.sessionIdOverride}
      splitLabel={props.splitLabel}
      registerCommandFocus={props.registerCommandFocus ? stableRegister : undefined}
      onCloseSplit={props.onCloseSplit ? stableClose : undefined}
      onOpenDashboard={props.onOpenDashboard ? stableOpenDashboard : undefined}
    />
  );
}

function PickerButton({
  open,
  onToggle,
  label,
  icon,
  children,
  align = 'left',
  panelClassName = 'w-56 max-h-72',
  triggerClassName,
  triggerChildren,
  triggerTitle,
  triggerAriaLabel,
}: {
  open: boolean;
  onToggle: () => void;
  label: string;
  icon: React.ReactNode;
  children: React.ReactNode;
  align?: 'left' | 'right';
                                                                            
                                                                                 
  panelClassName?: string;
                                                                              
                                                                                 
                                                                                   
  triggerClassName?: string;
  triggerChildren?: React.ReactNode;
  triggerTitle?: string;
  triggerAriaLabel?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
                                                                                 
                                                                                
                                                                               
                                                                                 
                                         
  const [coords, setCoords] = useState<{ bottom: number; left?: number; right?: number } | null>(null);
  useEffect(() => {
    if (!open) {
      setCoords(null);
      return;
    }
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      setCoords(
        align === 'right'
          ? { bottom: window.innerHeight - r.top + 6, right: window.innerWidth - r.right }
          : { bottom: window.innerHeight - r.top + 6, left: r.left },
      );
    };
    place();
    function close(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) onToggle();
    }
    function esc(e: KeyboardEvent) {
      if (e.key === 'Escape') onToggle();
    }
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', place);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', place);
    };
  }, [open, onToggle, align]);
  return (
    <div className="relative" ref={wrapRef}>
      <button
        ref={btnRef}
        onClick={onToggle}
        title={triggerTitle ?? label}
        aria-label={triggerAriaLabel}
        className={
          triggerClassName ??
          'flex items-center gap-1 h-7 px-2 rounded-md text-[11px] bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary hover:text-text-primary transition min-w-0 max-w-[140px] shrink-0'
        }
      >
        {triggerChildren ?? (
          <>
            {icon}
            {label && <span className="truncate">{label}</span>}
            <ChevronDown size={10} className="shrink-0" />
          </>
        )}
      </button>
      {open && coords && (
        <div
          style={{ position: 'fixed', bottom: coords.bottom, left: coords.left, right: coords.right }}
          className={`${panelClassName} max-w-[calc(100vw-2rem)] rounded-md bg-bg-overlay border border-border shadow-e3 z-[60] py-1 animate-scale-in overflow-y-auto scrollbar-thin`}
        >
          {children}
        </div>
      )}
    </div>
  );
}

                                                                          
function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

                                                                                
                                                                           
                                                                                
                                                                             
                                                                               
                                                                              
function buildMessageSearchText(m: Message): string {
  const parts: string[] = [];
  if (m.content) parts.push(m.content);
  if (m.thinking) parts.push(m.thinking);
  if (m.error) parts.push(m.error);
  if (m.toolCalls && m.toolCalls.length) {
    for (const tc of m.toolCalls) {
      if (tc.name) parts.push(tc.name);
      if (tc.input != null) {
        try {
          parts.push(typeof tc.input === 'string' ? tc.input : JSON.stringify(tc.input));
        } catch {
                                             
        }
      }
      if (tc.result) parts.push(tc.result);
    }
  }
  return parts.join('\n');
}

                                                                                 
                                                                               
                                                                    
                                                                                 
                                                                              
                                                                   
function highlightText(text: string, query: string, re?: RegExp | null, workspaceDir?: string): React.ReactNode {
  if (!text) return text;
                                                                                
                                                                                 
                                                                      
  const lk = (slice: string, k: string | number): React.ReactNode => {
    if (!slice) return slice;
    const r = linkifyFileRefs(slice, workspaceDir);
    return typeof r === 'string' ? r : <Fragment key={`lk-${k}`}>{r}</Fragment>;
  };
  if (re) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
    const nodes: React.ReactNode[] = [];
    let last = 0;
    let mm: RegExpExecArray | null;
    let guard = 0;
    let key = 0;
    while ((mm = g.exec(text)) !== null) {
      const start = mm.index;
      const end = start + mm[0].length;
      if (start > last) nodes.push(lk(text.slice(last, start), key++));
                                                                             
                                          
      if (mm[0].length > 0) {
        nodes.push(
          <mark key={key++} className="bg-accent/30 text-text-primary rounded px-0.5">
            {text.slice(start, end)}
          </mark>,
        );
        last = end;
      }
      if (mm.index === g.lastIndex) g.lastIndex++;
      if (++guard > 5000) break;
    }
    if (nodes.length === 0) return text;
    if (last < text.length) nodes.push(lk(text.slice(last), key++));
    return <>{nodes}</>;
  }
  if (!query) return text;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {lk(text.slice(0, idx), 'a')}
      <mark className="bg-accent/30 text-text-primary rounded px-0.5">
        {text.slice(idx, idx + query.length)}
      </mark>
      {lk(text.slice(idx + query.length), 'b')}
    </>
  );
}

interface BubbleProps {
  m: Message;
  highlight?: string;
                                                                           
                                                             
  highlightRe?: RegExp | null;
  viewMode: ViewMode;
  isEditing: boolean;
  editDraft: string;
  onEditDraft: (v: string) => void;
  onStartEdit: () => void;
  onCommitEdit: () => void;
  onCancelEdit: () => void;
  onCopy: () => void;
  onRegenerate: () => void;
                                                                                             
  onRetryOnSonnet?: () => void;
                                                                              
                                                                              
                                                       
  onResume?: () => void;
  onFork: () => void;
  onQuote: () => void;
  sessionModel: string;
  sessionEffort?: string;
  workspaceDir?: string;
                                                                          
                                                                       
  targetLang: string;
  isLast: boolean;
                                                                                
                                                                               
  onOpenDashboard?: (id: string, name?: string) => void;
                                                                          
                                                                            
  participants?: Participant[];
                                                                             
                                                                                 
  primaryName?: string;
                                                                               
                                                                                 
                                                             
  chatMode?: 'all' | 'mention';
}

                                                                                     
                                                                                         
                                                                                     
                                                                                     
                                                                                
                                                                              
                                                                                
                                                                                   
function dashboardsFromMessage(m: Message): Array<{ id: string; name?: string }> {
  const out: Array<{ id: string; name?: string }> = [];
  const seen = new Set<string>();
  for (const tc of m.toolCalls || []) {
    if (tc.name !== 'dashboard' || tc.inProgress || !tc.result) continue;
    let id: string | undefined;
    let name: string | undefined;
    try {
      const r = JSON.parse(tc.result) as {
        id?: unknown; name?: unknown; renamed?: unknown; removed?: unknown; exists?: unknown;
      };
      if (r && typeof r === 'object') {
                                                                                 
                                                                                   
                                                                             
        if (r.removed === true || r.exists === false) continue;
        if (typeof r.id === 'string') id = r.id;
        if (typeof r.name === 'string') name = r.name;
        else if (typeof r.renamed === 'string') name = r.renamed;
      }
    } catch { continue;                                   }
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name });
  }
  return out;
}

function isOverloadError(err?: string): boolean {
  if (!err) return false;
  if (/plan rate limit/i.test(err)) return false;
  return /HTTP 5\d\d|mid-stream|overloaded|temporary (server error|overload)/i.test(err);
}

                                                                                 
                                                                             
                                                                  
function isRateLimitError(err?: string): boolean {
  if (!err) return false;
  return /plan rate limit|rate.?limit|usage limit|HTTP 429/i.test(err);
}

function hasUsefulPartialWork(message?: Message): boolean {
  return !!message && !!(
    message.content?.trim()
    || message.thinking?.trim()
    || message.toolCalls?.some((call) => !!call.id)
  );
}

function buildResumeInterruptedText(
  checkpoint: Message['turnCheckpoint'],
  hadUsefulPartialWork: boolean,
): string {
  const receipts = (checkpoint?.receipts || [])
    .map((receipt) => `${receipt.requestId}:${receipt.toolCallId}`)
    .slice(-120);
  const receiptLine = receipts.length
    ? ` Completed tool-effect receipts (already executed; do not repeat): ${receipts.join(', ')}.`
    : '';
  if (!hadUsefulPartialWork) {
    return (
      'Your previous turn stalled before producing visible output. Resume the original request from its durable checkpoint now. '
      + 'Do not start a different task or claim that the original request was completed.'
      + receiptLine
    );
  }
  return (
    'Your previous reply was interrupted after useful partial work. Continue exactly where it stopped. '
    + 'The partial reply, reasoning, and completed tool actions above are authoritative history; '
    + 'do not repeat text or redo completed effects.'
    + receiptLine
  );
}

                                                     
function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  if (s < 3600) {
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return rem ? `${m}m ${rem}s` : `${m}m`;
  }
                                                                            
                                                           
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

const LAST_OUTPUT_WARN_MS = 45_000;
const NO_WORK_HEALTH_PROBE_MS = 60_000;
const NO_WORK_SETTLE_MS = 75_000;

                                                                             
                                                                              
                                                                                
                                                                            
                                     
export function semanticStallAction({
  now,
  lastSemanticProgressAt,
  probeMs,
  settleMs,
  lastTransportHeartbeatAt,
  transportGraceMs,
  authoritativeProviderDeadlineAt,
  declaredLongWaitDeadlineAt,
  healthProbeIssuedForProgressAt,
}: {
  now: number;
  lastSemanticProgressAt: number;
  probeMs: number;
  settleMs: number;
  lastTransportHeartbeatAt: number;
  transportGraceMs: number;
  authoritativeProviderDeadlineAt: number;
  declaredLongWaitDeadlineAt: number;
  healthProbeIssuedForProgressAt: number;
}): 'none' | 'probe' | 'settle' {
  const transportFresh = lastTransportHeartbeatAt > 0
    && now - lastTransportHeartbeatAt <= transportGraceMs;
  const authoritativeProviderActive = transportFresh
    && authoritativeProviderDeadlineAt > now;
  const declaredLongWaitActive = transportFresh
    && declaredLongWaitDeadlineAt > now;
  if (authoritativeProviderActive || declaredLongWaitActive) return 'none';

  const silentMs = Math.max(0, now - lastSemanticProgressAt);
  if (silentMs >= settleMs) return 'settle';
  if (silentMs >= probeMs && healthProbeIssuedForProgressAt !== lastSemanticProgressAt) return 'probe';
  return 'none';
}

// Tools whose ENTIRE job                                                       
                                                                                  
                                                                                 
                                                                                
                                                                              
                                                                  
export const LONG_WAIT_TOOLS: readonly string[] = [
  'await_subagents',
  'check_subagents',
  'spawn_subagents',
  'spawn_subagent',
  'message_subagent',
                                                                                   
                                                                                 
                                                                      
  'bash',
  'shell_exec',
  'process_logs',
  'sandbox_exec',
  'ask_user',
  'browser_wait_for',
  'app_verify',
  'watch_screen',
];

const LONG_WAIT_TOOL_SET = new Set<string>(LONG_WAIT_TOOLS);

                                                                               
                                                                                     
export function isLongWaitToolCall(tc?: ToolCall): boolean {
  if (!tc || !tc.inProgress) return false;
  return LONG_WAIT_TOOL_SET.has(tc.name);
}

                                                                              
                                                                                    
export function longWaitDetail(tc: ToolCall): string {
  const input = tc.input as Record<string, unknown> | null | undefined;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return '';
  const jobs = Array.isArray(input.job_ids) ? input.job_ids.length : 0;
  if (jobs > 0) return `${jobs} job${jobs === 1 ? '' : 's'}`;
  const tasks = Array.isArray(input.tasks) ? input.tasks.length : 0;
  if (tasks > 0) return `${tasks} worker${tasks === 1 ? '' : 's'}`;
  return '';
}

function TurnProgressIndicator({ message }: { message: Message }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!message.streaming) return;
    setNow(Date.now());
    const intervalId = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(intervalId);
  }, [message.streaming]);

  const hasObservableEvent = message.lastObservableAt != null;
  const lastObservableAt = message.lastObservableAt ?? message.ts;
  const silenceMs = Math.max(0, now - lastObservableAt);
  const lastTool = message.toolCalls?.at(-1);
  const toolCount = message.toolCalls?.length || 0;
  const overThreshold = silenceMs >= LAST_OUTPUT_WARN_MS;
                                                                             
                                                                                 
                                                                            
  const longWait = overThreshold && isLongWaitToolCall(lastTool);
  const quiet = overThreshold && !longWait;
  const longWaitLabel =
    longWait && lastTool
      ? (() => {
          const detail = longWaitDetail(lastTool);
          return `waiting on ${lastTool.name}${detail ? ` (${detail})` : ''} - ${fmtDuration(silenceMs / 1000)}`;
        })()
      : '';

  return (
    <div
      data-turn-progress
      className={`mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2 py-1.5 text-[11px] ${
        quiet
          ? 'border-warn/30 bg-warn/10 text-warn'
          : 'border-border-subtle bg-bg-elevated/60 text-text-tertiary'
      }`}
    >
      <span className="font-mono">
        {quiet
          ? `no output for ${fmtDuration(silenceMs / 1000)} - turn still active`
          : longWaitLabel
          ? longWaitLabel
          : hasObservableEvent
            ? `live - output ${fmtDuration(silenceMs / 1000)} ago`
            : `live - waiting ${fmtDuration(silenceMs / 1000)}`}
      </span>
      {lastTool && (
        <span className="truncate text-text-muted">
          tool {toolCount} · {lastTool.name}{lastTool.inProgress ? ' running' : ''}
        </span>
      )}
    </div>
  );
}

// Collapsible extended-thinking                                            
                                                                             
                                                                               
                                                                               
function ThinkingBlock({
  text,
  streaming,
  startedAt,
  thinkingMs,
}: {
  text: string;
  streaming: boolean;
  startedAt?: number;
  thinkingMs?: number;
}) {
  const [open, setOpen] = useState(streaming);
  const liveRef = useRef<HTMLDivElement>(null);
                                                                
  const [nowTick, setNowTick] = useState(() => (startedAt ? startedAt : 0));
  useEffect(() => {
    if (!streaming) return;
    setNowTick(Date.now());
    const id = setInterval(() => setNowTick(Date.now()), 500);
    return () => clearInterval(id);
  }, [streaming]);
                                                                                
                                                          
  const wasStreaming = useRef(streaming);
  useEffect(() => {
    if (wasStreaming.current && !streaming) setOpen(false);
    wasStreaming.current = streaming;
  }, [streaming]);
                                                                                 
                                                                                     
  const innerStickRef = useRef(true);
  useEffect(() => {
    if (open && streaming && innerStickRef.current && liveRef.current)
      liveRef.current.scrollTop = liveRef.current.scrollHeight;
  }, [text, open, streaming]);

  const liveSec = streaming && startedAt ? (nowTick - startedAt) / 1000 : 0;
  const label = streaming
    ? `Thinking… ${fmtDuration(liveSec)}`
    : thinkingMs != null
    ? `Thought for ${fmtDuration(thinkingMs / 1000)}`
    : 'Reasoning';

  return (
                                                                           
                                                            
    <div className="mb-2 rounded-xl bg-bg-hover shadow-e1 overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center gap-2 px-3.5 py-2 text-2xs font-semibold text-text-tertiary hover:text-text-secondary transition"
      >
        <ChevronRight size={11} className={`text-text-muted transition-transform ${open ? 'rotate-90' : ''}`} />
        <Lightbulb size={12} className="text-accent/80" />
        <span className={streaming ? 'shimmer-text font-medium' : 'font-medium'}>{label}</span>
        {text.length > 0 && (
          <span className="font-mono text-text-muted font-normal">· {text.length.toLocaleString()} chars</span>
        )}
      </button>
      {open && (
        <div
          ref={liveRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            innerStickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight <= 24;
          }}
          className="px-3 py-2 max-h-64 overflow-y-auto scrollbar-thin border-t border-border-subtle text-xs leading-relaxed text-text-tertiary whitespace-pre-wrap break-words font-mono"
        >
          {text || (
            <span className="italic opacity-60">
              Reasoning content is encrypted by the API and cannot be shown, but the model did think
              {thinkingMs != null ? ` for ${fmtDuration(thinkingMs / 1000)}` : ''}.
            </span>
          )}
          {streaming && <span className="cursor-blink" />}
        </div>
      )}
    </div>
  );
}

                                                                            
                                                                           
                                                                             
                                                                               
                                                                           
function PlanStrip({ todos }: { todos: Array<{ content: string; status: string }> }) {
  const done = todos.filter((t) => t.status === 'completed').length;
  const active = todos.find((t) => t.status === 'in_progress');
  const allDone = done === todos.length && todos.length > 0;
                                                                               
                                                                             
  const [open, setOpen] = useState(true);
  const [userToggled, setUserToggled] = useState(false);
                                                                              
                                                                              
                                                                  
  const [dismissed, setDismissed] = useState(false);
  const prevAllDone = useRef(allDone);
  useEffect(() => {
                                                                              
                                      
    if (allDone && !prevAllDone.current && !userToggled) setOpen(false);
                                                                               
                                                               
    if (!allDone && prevAllDone.current) {
      setUserToggled(false);
      setOpen(true);
      setDismissed(false);
    }
    prevAllDone.current = allDone;
  }, [allDone, userToggled]);
  useEffect(() => {
    if (!allDone) { setDismissed(false); return; }
                                                                                
                                                                                
    const t = setTimeout(() => { if (!(userToggled && open)) setDismissed(true); }, 4000);
    return () => clearTimeout(t);
  }, [allDone, userToggled, open]);

  if (dismissed) return null;

                                                                             
  if (allDone && !open) {
    return (
      <div className="shrink-0 border-b border-border-subtle bg-bg-panel/80 backdrop-blur-sm">
        <button
          type="button"
          onClick={() => {
            setUserToggled(true);
            setOpen(true);
          }}
          title="Show completed plan"
          className="flex items-center gap-1.5 px-3 py-1 text-2xs text-text-tertiary hover:text-text-secondary transition"
        >
          <Check size={11} className="text-success" />
          <span className="font-medium">Plan complete</span>
          <span className="text-text-muted">· {done}/{todos.length}</span>
          <ChevronRight size={11} className="text-text-muted" />
        </button>
      </div>
    );
  }

  return (
    <div className="shrink-0 border-b border-border-subtle bg-bg-panel/80 backdrop-blur-sm">
      <button
        type="button"
        onClick={() => {
          setUserToggled(true);
          setOpen((o) => !o);
        }}
        className="w-full flex items-center gap-2 px-3 py-1.5 text-2xs"
      >
        <ChevronRight size={12} className={`text-text-tertiary transition-transform ${open ? 'rotate-90' : ''}`} />
        <span className="font-semibold text-text-secondary tracking-tight">Plan</span>
        <span className="text-text-muted">{done}/{todos.length}</span>
        {                    }
        <span className="flex-1 h-1 rounded-full bg-bg-hover overflow-hidden mx-1">
          <span
            className={`block h-full rounded-full transition-all duration-500 ${allDone ? 'bg-success' : 'bg-accent'}`}
            style={{ width: `${todos.length ? (done / todos.length) * 100 : 0}%` }}
          />
        </span>
        {!open && active && (
          <span className="max-w-[40%] truncate text-text-tertiary">{active.content}</span>
        )}
      </button>
      {open && (
        <div className="px-3 pb-2 space-y-0.5 max-h-44 overflow-y-auto scrollbar-thin">
          {todos.map((t, i) => (
            <div key={i} className="flex items-start gap-2 text-xs">
              <span className="mt-[3px] shrink-0">
                {t.status === 'completed' ? (
                  <Check size={12} className="text-success" />
                ) : t.status === 'in_progress' ? (
                  <span className="block w-2.5 h-2.5 rounded-full bg-accent" style={{ animation: 'breathe 1.4s ease-in-out infinite' }} />
                ) : (
                  <span className="block w-2.5 h-2.5 rounded-full border border-border" />
                )}
              </span>
              <span
                className={
                  t.status === 'completed'
                    ? 'text-text-muted line-through'
                    : t.status === 'in_progress'
                      ? 'text-text-primary font-medium'
                      : 'text-text-tertiary'
                }
              >
                {t.content}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

                                                                              
                                                                                
                                    
interface ListHandlers {
  copyAsMarkdown: (m: Message) => void;
  copyMessage: (m: Message) => void;
  attachAsContext: (m: Message) => void;
  forkFromMessage: (sessionId: string, messageId: string) => void;
  startEdit: (m: Message) => void;
  commitEditAndResend: () => void;
  cancelEdit: () => void;
  setEditDraft: (v: string) => void;
  regenerateLast: () => void;
                                                                                       
  resumeInterrupted: () => void;
  retryOnSonnet: () => void;
  quoteInComposer: (m: Message) => void;
                                                                                 
                                                                                      
  openDashboard?: (id: string, name?: string) => void;
}

interface MessageListProps {
  highlight: string;
  highlightRe: RegExp | null;
  viewMode: ViewMode;
  editingMsgId: string | null;
  editDraft: string;
  sessionId: string;
  sessionModel: string;
  sessionEffort?: string;
  workspaceDir: string | undefined;
  targetLang: string;
  virtualize: boolean;
  scrollContainerRef: RefObject<HTMLDivElement | null>;
  forceMessageId: string | null;
  followLatest: boolean;
  handlers: ListHandlers;
}

                                                                          
                                                                                 
                                                                                 
                                        
                                                               
function skillAge(ts: number): string {
  const d = Date.now() - ts;
  if (d < 60_000) return 'now';
  if (d < 3_600_000) return `${Math.floor(d / 60_000)}m`;
  if (d < 86_400_000) return `${Math.floor(d / 3_600_000)}h`;
  return `${Math.floor(d / 86_400_000)}d`;
}

const SKILL_MODES: SkillActivationMode[] = ['always', 'glob', 'auto', 'manual'];

                                                                             
                                                                               
                                                                             
                                                                            
                                         
function SkillsUsedChip({ sessionId }: { sessionId: string }) {
  const [entries, setEntries] = useState<SkillLedgerEntry[]>([]);
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const reload = useCallback(() => {
    window.api.skills
      .sessionLedger(sessionId)
      .then((r) => setEntries(Array.isArray(r) ? r : []))
      .catch(() => setEntries([]));
  }, [sessionId]);
  useEffect(() => {
    setOpen(false);
    setNote(null);
    reload();
    const off = window.api.skills.onLedgerChanged?.((info) => {
      if (!info?.sessionId || info.sessionId === sessionId) reload();
    });
    return () => {
      if (typeof off === 'function') off();
    };
  }, [sessionId, reload]);
  if (entries.length === 0) return null;

  const originBadge = (o: SkillLedgerEntry['origin']) =>
    o === 'project' ? 'P' : o === 'bundled' ? 'B' : o === 'plugin' || o === 'marketplace' ? 'M' : 'U';
  const originTitle = (o: SkillLedgerEntry['origin']) =>
    o === 'project'
      ? 'Project skill (.apex/skills)'
      : o === 'bundled'
        ? 'Bundled with Apex'
        : o === 'plugin' || o === 'marketplace'
          ? 'Plugin / marketplace skill'
          : 'User skill';
  const names = entries.map((e) => e.name);

  return (
    <div className="shrink-0 border-b border-border-subtle bg-bg-panel/80 backdrop-blur-sm">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={open ? 'Hide skills used in this session' : `Skills used: ${names.join(', ')}`}
        className="flex items-center gap-1.5 px-3 py-1 text-2xs text-text-tertiary hover:text-text-secondary transition max-w-full"
      >
        <BookOpen size={11} className="text-accent shrink-0" />
        <span className="font-medium shrink-0">Skills</span>
        <span className="text-text-muted tabular-nums shrink-0">{entries.length}</span>
        {!open && (
          <span className="text-text-muted truncate">
            {names.slice(0, 3).join(', ')}
            {names.length > 3 ? ` +${names.length - 3}` : ''}
          </span>
        )}
        <ChevronRight size={11} className={`text-text-muted shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} />
      </button>
      {open && (
        <ul className="px-3 pb-1.5 space-y-0.5" aria-label="Skills activated in this session">
          {entries.map((e) => (
            <li key={e.name} className="flex items-center gap-2 text-2xs text-text-tertiary min-w-0">
              <span
                title={originTitle(e.origin)}
                className="shrink-0 w-3.5 h-3.5 rounded-sm bg-bg-elevated border border-border-subtle text-[8px] font-semibold text-text-muted flex items-center justify-center"
              >
                {originBadge(e.origin)}
              </span>
              <span className="font-mono text-text-secondary truncate" title={e.name}>
                {e.name}
              </span>
              <Select
                size="sm"
                value={e.mode}
                aria-label={`Activation mode for ${e.name}`}
                title="Activation mode (always / glob / auto / manual)"
                onChange={(ev) => {
                  const mode = ev.target.value as SkillActivationMode;
                  window.api.skills
                    .setMode(e.name, mode, { origin: e.origin, sessionId })
                    .then((r) => {
                      if (r && r.ok === false) setNote(r.error || 'Mode change failed.');
                      reload();
                    })
                    .catch(() => setNote('Mode change failed.'));
                }}
                className="w-auto min-w-[4.75rem] shrink-0 text-[9px]"
              >
                {SKILL_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </Select>
              <span
                className="shrink-0 text-text-muted tabular-nums"
                title={`Readers: ${e.readers.join(', ') || 'none'}`}
              >
                {e.readers.length} {e.readers.length === 1 ? 'reader' : 'readers'}
              </span>
              {e.pages > 1 && <span className="shrink-0 text-text-muted tabular-nums">{e.pages}p</span>}
              <span className="ml-auto shrink-0 text-text-muted tabular-nums" title={new Date(e.lastRefTs).toLocaleString()}>
                {skillAge(e.lastRefTs)}
              </span>
            </li>
          ))}
          {note && <li className="text-[9px] text-text-muted">{note}</li>}
        </ul>
      )}
    </div>
  );
}

                                                                              
                                                                                
                                                                          
const workspaceBootstrapAttempts = new Set<string>();

function autoBootstrapWorkspaceOnFirstSend(workspaceDir?: string | null): void {
  if (!workspaceDir || workspaceBootstrapAttempts.has(workspaceDir)) return;
  const dismissKey = `apex-ws-setup-dismissed:${workspaceDir}`;
  try {
    if (localStorage.getItem(dismissKey)) return;
  } catch {
                                                                              
  }

  workspaceBootstrapAttempts.add(workspaceDir);
  void window.api.workspace
    .bootstrapScan(workspaceDir)
    .then((scan) => {
      if (!scan || scan.error || scan.ok === false || scan.bootstrapped) return;
      const found = [...(scan.docs || []), ...(scan.cursorRules || [])];
      return window.api.workspace.bootstrapImport(workspaceDir, found).then((result) => {
        if (result?.ok) {
          try {
            localStorage.setItem(dismissKey, '1');
          } catch {
                                                                              
          }
        }
      });
    })
    .catch(() => {
                                                                        
    });
}

                                                                          
                                                                               
                                                                               
                                                                             
                                                                      
function WorkspaceSetupBanner({ workspaceDir }: { workspaceDir?: string | null }) {
  const [scan, setScan] = useState<WorkspaceBootstrapScan | null>(null);
  const [picks, setPicks] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const dismissKey = `apex-ws-setup-dismissed:${workspaceDir || ''}`;

  useEffect(() => {
    setScan(null);
    setDone(null);
    setErr(null);
    if (!workspaceDir) return;
    try {
      if (localStorage.getItem(dismissKey)) return;
    } catch {
                                                       
    }
    let alive = true;
    window.api.workspace
      .bootstrapScan(workspaceDir)
      .then((r) => {
                                                                                    
        if (!alive || !r || r.error || r.ok === false || r.bootstrapped) return;
                                                                              
                                                                          
        const files = [...(r.docs || []), ...(r.cursorRules || [])];
        setScan(r);
        setPicks(Object.fromEntries(files.map((f) => [f, true])));
      })
      .catch(() => {
                                               
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceDir]);

  if (!workspaceDir || !scan) return null;

  const dismiss = () => {
    try {
      localStorage.setItem(dismissKey, '1');
    } catch {
                  
    }
    setScan(null);
  };

  const runImport = () => {
    if (busy) return;
    setBusy(true);
    setErr(null);
    const chosen = Object.keys(picks).filter((k) => picks[k]);
    window.api.workspace
      .bootstrapImport(workspaceDir, chosen)
      .then((r) => {
        if (!r?.ok) {
          setErr(r?.error || 'Setup failed.');
          return;
        }
        const path = r.path || r.imported?.docs?.[0];
        const nDocs = r.imported?.docs?.length || 0;
        const nRules = r.imported?.cursorRules?.length || 0;
        setDone(
          path
            ? `Workspace set up (${path}${nDocs + nRules ? `, linked ${nDocs + nRules}` : ''}).`
            : 'Workspace set up.',
        );
        try {
          localStorage.setItem(dismissKey, '1');
        } catch {
                      
        }
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'Workspace setup failed.'))
      .finally(() => setBusy(false));
  };

  const docs = scan.docs || [];
  const rules = scan.cursorRules || [];

  return (
    <div className="shrink-0 border-b border-border-subtle bg-bg-panel/80 backdrop-blur-sm px-3 py-1.5">
      {done ? (
        <div className="flex items-center gap-1.5 text-2xs text-text-tertiary">
          <Check size={11} className="text-success shrink-0" />
          <span className="truncate">{done}</span>
          <button
            type="button"
            onClick={() => setScan(null)}
            aria-label="Close workspace setup banner"
            className="ml-auto p-0.5 rounded hover:bg-bg-hover text-text-muted shrink-0"
          >
            <X size={11} />
          </button>
        </div>
      ) : (
        <>
          <div className="flex items-center gap-1.5 text-2xs text-text-tertiary min-w-0">
            <Wand2 size={11} className="text-accent shrink-0" />
            <span className="font-medium text-text-secondary shrink-0">Set up this workspace</span>
            <span className="text-text-muted truncate">
              first open: create .apex/AGENTS.md{docs.length + rules.length > 0 ? ' and link what was found' : ''}
            </span>
            <button
              type="button"
              onClick={runImport}
              disabled={busy}
              className="ml-auto shrink-0 px-2 py-0.5 rounded-md bg-accent hover:bg-accent-hover text-accent-foreground text-[10px] font-semibold transition disabled:opacity-40 flex items-center gap-1"
            >
              {busy && <Loader2 size={10} className="animate-spin" />}
              Set up
            </button>
            <button
              type="button"
              onClick={dismiss}
              disabled={busy}
              className="shrink-0 px-1.5 py-0.5 rounded-md text-[10px] text-text-muted hover:text-text-secondary hover:bg-bg-hover transition"
            >
              Dismiss
            </button>
          </div>
          {(docs.length > 0 || rules.length > 0) && (
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              {docs.map((f) => (
                <label key={f} className="flex items-center gap-1 text-[10px] text-text-tertiary cursor-pointer" title={`Link ${f} from .apex/AGENTS.md`}>
                  <input
                    type="checkbox"
                    checked={!!picks[f]}
                    onChange={(ev) => setPicks((p) => ({ ...p, [f]: ev.target.checked }))}
                    className="accent-[var(--accent)] w-3 h-3"
                  />
                  <span className="font-mono">{f}</span>
                </label>
              ))}
              {rules.map((f) => (
                <label
                  key={f}
                  className="flex items-center gap-1 text-[10px] text-text-muted cursor-pointer"
                  title="Third-party rules: imported as untrusted, size-capped context only"
                >
                  <input
                    type="checkbox"
                    checked={!!picks[f]}
                    onChange={(ev) => setPicks((p) => ({ ...p, [f]: ev.target.checked }))}
                    className="accent-[var(--accent)] w-3 h-3"
                  />
                  <span className="font-mono">{f}</span>
                  <span className="text-[8px] uppercase tracking-wide border border-border-subtle rounded px-0.5">untrusted</span>
                </label>
              ))}
            </div>
          )}
          {err && (
            <p className="mt-1 text-[10px] text-warn flex items-center gap-1">
              <AlertCircle size={10} /> {err}
            </p>
          )}
        </>
      )}
    </div>
  );
}

const MessageList = memo(function MessageList({
  highlight,
  highlightRe,
  viewMode,
  editingMsgId,
  editDraft,
  sessionId,
  sessionModel,
  sessionEffort,
  workspaceDir,
  targetLang,
  virtualize,
  scrollContainerRef,
  forceMessageId,
  followLatest,
  handlers,
}: MessageListProps) {
                                                                                
                                                                                
                                                                             
  const liveMessages = useSessions(
    (s) => s.sessions.find((x) => x.id === sessionId)?.messages,
  ) ?? EMPTY_MESSAGES;
                                                                                 
                                                                               
                                                                             
  const participants = useSessions(
    (s) => s.sessions.find((x) => x.id === sessionId)?.participants,
  );
                                                                                
                                                                    
  const primaryName = useSessions(
    (s) => s.sessions.find((x) => x.id === sessionId)?.primaryName,
  );
                                                                           
                                                                                
  const chatMode = useSessions(
    (s) => s.sessions.find((x) => x.id === sessionId)?.chatMode,
  );
                                                                                 
                                                                                   
  const messages = liveMessages;
  const lastVisibleId = messages.length ? messages[messages.length - 1].id : undefined;
                                                                            
                                                                                   
                                                                             
  const shouldWindow = virtualize || messages.length > WINDOW_THRESHOLD;
  const ids = useMemo(() => messages.map((m) => m.id), [messages]);
  const heightsRef = useRef<Map<string, number>>(new Map());
  const listRootRef = useRef<HTMLDivElement>(null);
  const [viewport, setViewport] = useState({ top: 0, height: 800 });
  const [measurementEpoch, setMeasurementEpoch] = useState(0);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = { top: el.scrollTop, height: Math.max(1, el.clientHeight) };
        setViewport((prev) => prev.top === next.top && prev.height === next.height ? prev : next);
      });
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', update);
      resize.disconnect();
    };
  }, [scrollContainerRef, sessionId]);

                                                                                 
                                                                            
                                                                           
                                                                                 
                                                                                
  const forceIndex = forceMessageId
    ? ids.indexOf(forceMessageId)
    : followLatest && ids.length > 0
      ? ids.length - 1
      : -1;
  const windowed = useMemo(() => {
    if (!shouldWindow) {
      const full = buildOffsets(ids, heightsRef.current);
      return {
        start: 0,
        end: ids.length,
        topSpacer: 0,
        bottomSpacer: 0,
        totalHeight: full.total,
        offsets: full.offsets,
        mounted: ids.length,
      };
    }
    return computeTranscriptWindow({
      ids,
      heights: heightsRef.current,
      scrollTop: viewport.top,
      viewportHeight: viewport.height,
      forceIndex: forceIndex >= 0 ? forceIndex : null,
      maxMounted: MAX_MOUNTED_ROWS,
    });
  }, [ids, forceIndex, measurementEpoch, shouldWindow, viewport.height, viewport.top]);

  const visibleMessages = shouldWindow
    ? messages.slice(windowed.start, windowed.end)
    : messages;
  const visibleKey = visibleMessages.map((m) => m.id).join('\u0000');

  useEffect(() => {
    const root = listRootRef.current;
    const scroller = scrollContainerRef.current;
    if (!root || !scroller || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const offsetsBefore = buildOffsets(ids, heightsRef.current).offsets;
      let changed = false;
      let anchorDelta = 0;
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.mid;
        if (!id) continue;
        const next = Math.max(1, Math.ceil(entry.contentRect.height));
        const previous = heightsRef.current.get(id) ?? next;
        if (Math.abs(previous - next) < 1) continue;
        const index = ids.indexOf(id);
        if (index >= 0 && offsetsBefore[index] + Math.min(previous, next) < scroller.scrollTop) {
          anchorDelta += next - previous;
        }
        heightsRef.current.set(id, next);
        changed = true;
      }
      if (!changed) return;
      if (anchorDelta) scroller.scrollTop += anchorDelta;
      setMeasurementEpoch((epoch) => epoch + 1);
    });
    root.querySelectorAll<HTMLElement>('[data-mid]').forEach((row) => observer.observe(row));
    return () => observer.disconnect();
  }, [ids, scrollContainerRef, sessionId, visibleKey]);

  return (
    <div
      ref={listRootRef}
      data-transcript-windowed={shouldWindow ? 'true' : 'false'}
      data-transcript-mounted={visibleMessages.length}
      data-transcript-total={messages.length}
    >
      {windowed.topSpacer > 0 && <div aria-hidden="true" style={{ height: windowed.topSpacer }} />}
      <div className="space-y-4">
      {visibleMessages.map((m, localIndex) => {
        const i = windowed.start + localIndex;
                                                                        
                                                                                
        const prevTs = i > 0 ? messages[i - 1].ts : undefined;
        const showDayDivider =
          typeof m.ts === 'number' && (prevTs === undefined || !isSameCalendarDay(prevTs, m.ts));
        return (
        <Fragment key={m.id}>
        {showDayDivider && <DayDivider ts={m.ts} />}
        <ContextMenu
          items={[
            { label: 'Copy as Markdown', onClick: () => handlers.copyAsMarkdown(m) },
            { label: 'Copy text', onClick: () => handlers.copyMessage(m) },
            { label: 'Attach as context', onClick: () => handlers.attachAsContext(m) },
            { separator: true, label: '' },
            { label: 'Fork from here', onClick: () => handlers.forkFromMessage(sessionId, m.id) },
          ]}
        >
          {(openCtx) => (
            <div
              data-mid={m.id}
              data-motion-target={m.streaming && !m.toolCalls?.some((call) => call.inProgress) ? 'active' : undefined}
              data-motion-phase={motionPhaseForMessage(m)}
              onContextMenu={openCtx}
            >
              <MessageBubble
                m={m}
                highlight={highlight}
                highlightRe={highlightRe}
                viewMode={viewMode}
                isEditing={editingMsgId === m.id}
                editDraft={editDraft}
                onEditDraft={handlers.setEditDraft}
                onStartEdit={() => handlers.startEdit(m)}
                onCommitEdit={handlers.commitEditAndResend}
                onCancelEdit={handlers.cancelEdit}
                onCopy={() => handlers.copyMessage(m)}
                onRegenerate={handlers.regenerateLast}
                onResume={handlers.resumeInterrupted}
                onRetryOnSonnet={handlers.retryOnSonnet}
                onFork={() => handlers.forkFromMessage(sessionId, m.id)}
                onQuote={() => handlers.quoteInComposer(m)}
                sessionModel={sessionModel}
                sessionEffort={sessionEffort}
                workspaceDir={workspaceDir}
                targetLang={targetLang}
                isLast={m.id === lastVisibleId}
                onOpenDashboard={handlers.openDashboard}
                participants={participants}
                primaryName={primaryName}
                chatMode={chatMode}
              />
            </div>
          )}
        </ContextMenu>
        </Fragment>
        );
      })}
      </div>
      {windowed.bottomSpacer > 0 && <div aria-hidden="true" style={{ height: windowed.bottomSpacer }} />}
    </div>
  );
});

                                                                         
                                                                                
function modelDisplayName(id?: string): string {
  if (!id) return 'Unknown model';
  const hit = MODEL_CATALOG.find((mm) => mm.id === id);
  if (hit) return hit.name;
                                                                 
  return id.replace(/^claude-/, '').replace(/^openai-/, '');
}

                                                                      
function effortDisplayLabel(effort?: string): string {
  if (!effort) return '';
  const map: Record<string, string> = {
    fast: 'Fast',
    minimal: 'Minimal',
    low: 'Low',
    medium: 'Medium',
    high: 'High',
    xhigh: 'Extra-high',
    ascend: 'Ascend',
    ascended: 'Ascend',
    max: 'Max',
    ultracode: 'Ultracode',
  };
  return map[effort] || effort.charAt(0).toUpperCase() + effort.slice(1);
}

                                                                               
                                                                                 
                                                                                 
                                                          
  
                                                                              
                                                                               
                                                                                   
                                                                         
                                                                          
                                                                                
                                                                           
function AvatarWithCard({ model, provider, effort, authorName, authorHandle, authorColor }: {
  model?: string; provider?: string; effort?: string;
                                                                            
                                                                           
                                                                               
  authorName?: string; authorHandle?: string; authorColor?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
                                                                                       
                                                                              
  const avatarRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
                                                                                 
                                                                               
                                                                               
                                                                             
  const ModelMark = providerMark(model);
  const AgentMark = ModelMark || providerMark(provider);
  const prov = ModelMark ? providerForModel(model) : providerForModel(provider || model);
  const effortLabel = effortDisplayLabel(effort);

  const place = useCallback(() => {
    const r = (avatarRef.current || ref.current)?.getBoundingClientRect();
    if (!r) return;
    const CARD_W = 240, CARD_H = authorName ? 122 : 96, GAP = 8;
                                                                             
                                                                              
                                                                                 
                                                                                
                                                                             
    const roomRight = r.right + GAP + CARD_W <= window.innerWidth - 8;
    const left = roomRight
      ? r.right + GAP
      : Math.max(8, r.left - GAP - CARD_W);
                                                                    
    const rawTop = r.top + r.height / 2 - CARD_H / 2;
    const top = Math.min(Math.max(8, rawTop), Math.max(8, window.innerHeight - CARD_H - 8));
    setPos({ top, left });
  }, []);
  const hide = useCallback(() => setPos(null), []);

                                                                               
                                                                                
                                                        


  useEffect(() => {
    if (!pos) return;
    const onPointer = (e: PointerEvent) => {
      const r = (avatarRef.current || ref.current)?.getBoundingClientRect();
      if (!r) { hide(); return; }
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) hide();
    };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('pointermove', onPointer, true);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide);
      document.removeEventListener('pointermove', onPointer, true);
    };
  }, [pos, hide]);

  return (
    <div
      ref={ref}
      className="relative shrink-0 self-start mt-0.5"
      onMouseEnter={place}
      onMouseLeave={hide}
    >
      <div
        ref={avatarRef}
        className="w-7 h-7 rounded-lg flex items-center justify-center overflow-hidden bg-bg-elevated border border-border-subtle shadow-e1 text-text-primary cursor-help"
                                                                              
                                                                              
                                                                 
        style={authorColor ? { boxShadow: `0 0 0 1.5px ${authorColor}` } : undefined}
      >
        {AgentMark
          ? <AgentMark size={16} className="block shrink-0" title={`${providerLabel(prov)} agent`} />
          : <Bot size={14} className="text-text-secondary" aria-label="AI agent" />}
      </div>
      {pos && createPortal(
        <div
          role="tooltip"
          style={{ position: 'fixed', top: pos.top, left: pos.left, zIndex: 200 }}
          className="pointer-events-none w-max max-w-[240px] rounded-lg border border-border-subtle bg-bg-overlay shadow-e4 px-3 py-2 animate-fade-in"
        >
          {authorName && (
            <div className="flex items-center gap-1.5 mb-1.5 pb-1.5 border-b border-border-subtle">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: authorColor || 'var(--accent)' }}
                aria-hidden="true"
              />
              <span className="text-[12px] font-semibold text-text-primary truncate">{authorName}</span>
              {authorHandle && <span className="text-[10px] text-text-muted whitespace-nowrap">@{authorHandle}</span>}
            </div>
          )}
          <div className="text-[9px] font-semibold uppercase tracking-wider text-text-muted mb-1">This reply used</div>
          <div className="flex items-center gap-1.5 text-[12px] font-semibold text-text-primary whitespace-nowrap">
            {AgentMark
              ? <AgentMark size={13} className="block shrink-0" />
              : <Bot size={13} className="text-text-secondary shrink-0" aria-hidden="true" />}
            <span className="truncate">{modelDisplayName(model)}</span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-input border border-border-subtle text-text-secondary whitespace-nowrap">
              {providerLabel(prov)}
            </span>
            {effortLabel && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-bg-input border border-border-subtle text-text-secondary whitespace-nowrap">
                {effortLabel}
              </span>
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}

const legacyAutoContinuePrefix = /^_?\(auto-continued from background workers\)_?\s*/i;

const MessageBubble = memo(function MessageBubble({
  m,
  highlight,
  highlightRe,
  viewMode,
  isEditing,
  editDraft,
  onEditDraft,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onCopy,
  onRegenerate,
  onRetryOnSonnet,
  onResume,
  onFork,
  onQuote,
  sessionModel,
  sessionEffort,
  workspaceDir,
  targetLang,
  isLast,
  onOpenDashboard,
  participants,
  primaryName,
  chatMode,
}: BubbleProps) {
  const isUser = m.role === 'user';
                                                                              
  const msgTime = formatMessageTime(m.ts);
                                                                                  
                                                                                     
  const visibleContent = m.autoContinued
    ? (m.content || '').replace(legacyAutoContinuePrefix, '')
    : (m.content || '');
                                                                           
                                                                               
                                                                             
                                                   
  const inRoom = !!(participants && participants.length > 0);
                                                                                 
                                                                                 
                               

  const hasPartialWork = !isUser && !!(m.content || m.thinking || (m.toolCalls && m.toolCalls.length));
                                                                              
                                                                                     
  const hasResumableInterruption = hasPartialWork
    || !!m.turnCheckpoint?.interrupted;
  const isEmptyTerminalTurn = !isUser && !m.streaming && !m.error && !visibleContent.trim();
  const [sideChatOpen, setSideChatOpen] = useState(false);
  const { toast } = useToast();

                                                                               
                                                                           
                                                                         
                                                                                
                                                                             
  const [translated, setTranslated] = useState<string | null>(null);
  const [showingTranslated, setShowingTranslated] = useState(false);
  const [translating, setTranslating] = useState(false);
  const translateReqRef = useRef<string | null>(null);
  const translateOffRef = useRef<null | (() => void)>(null);

                                                                  
  useEffect(() => {
    return () => {
      translateOffRef.current?.();
      if (translateReqRef.current) { try { window.api.claude.cancel(translateReqRef.current); } catch {} }
    };
  }, []);

  const runTranslate = useCallback(() => {
    const source = visibleContent.trim();
    if (!source || translating) return;
                                                                       
    if (translated) { setShowingTranslated(true); return; }
    setTranslating(true);
    const requestId = `translate-${m.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    translateReqRef.current = requestId;
    let acc = '';
    const instruction = [
      `Translate the assistant reply quoted above into ${targetLang}.`,
      'Output ONLY the translation, with no preamble, notes, or quotes around it.',
      'Preserve all Markdown formatting, code blocks, file paths, commands, URLs, and identifiers EXACTLY as in the original.',
    ].join(' ');
    const off = window.api.claude.onSideChat(requestId, {
      chunk: (t) => { acc += t; },
      reset: () => { acc = ''; },
      done: () => {
        setTranslating(false);
        translateReqRef.current = null;
        off();
        translateOffRef.current = null;
        const out = acc.trim();
        if (out) { setTranslated(out); setShowingTranslated(true); }
        else toast({ body: 'Translation came back empty', tone: 'warn', ttl: 2500 });
      },
      error: (msg) => {
        setTranslating(false);
        translateReqRef.current = null;
        off();
        translateOffRef.current = null;
        toast({ body: msg || 'Translation failed', tone: 'error' });
      },
    });
    translateOffRef.current = off;
    window.api.claude
      .sideChat({
        requestId,
        model: sessionModel,
        effort: sessionEffort,
        referenceText: source,
        history: [{ role: 'user', content: instruction }],
      })
      .catch((e) => {
        setTranslating(false);
        translateReqRef.current = null;
        off();
        translateOffRef.current = null;
        toast({ body: String(e?.message || e || 'Translation failed'), tone: 'error' });
      });
  }, [visibleContent, m.id, translated, translating, targetLang, sessionModel, sessionEffort, toast]);

  const hideToolCalls = viewMode === 'summary';
  const hideTokens = viewMode === 'summary';
  const truncated = viewMode === 'summary' && !isUser && visibleContent.length > 240;

                                                                           
                                                                               
                                                                                   
                                                                                  
                                                                       
  const renderProse = (text: string, key: string, opts?: { tail?: boolean }): React.ReactNode => {
    if (m.streaming) {
                                                                               
                                                                  
      return (
        <div key={key} className="whitespace-pre-wrap break-words font-sans">
          {linkifyFileRefs((text || '').trimEnd(), workspaceDir)}
          {opts?.tail && <span className="cursor-blink" />}
        </div>
      );
    }
    if (highlight) {
      return (
        <div key={key} className="markdown-body">
          <div className="whitespace-pre-wrap">{highlightText(text || '', highlight, highlightRe, workspaceDir)}</div>
        </div>
      );
    }
    return (
      <div key={key} className="markdown-body">
        <ReactMarkdown
          remarkPlugins={CHAT_REMARK_PLUGINS}
          rehypePlugins={CHAT_REHYPE_PLUGINS}
          urlTransform={safeMarkdownUrl}
          components={{
                                                                                
                                                                                
                                                  
            img: SafeMarkdownImage,
                                                                             
                                                                             
            p: ({ children, ...props }: any) => (
              <p {...props}>{linkifyChildren(children, workspaceDir)}</p>
            ),
            li: ({ children, ...props }: any) => (
              <li {...props}>{linkifyChildren(children, workspaceDir)}</li>
            ),
            code({ className, children, node: _node, ...props }: any) {
              const match = /language-(\w+)/.exec(className || '');
                                                                              
                                                                             
                                                                               
                                                                                
                                                                              
              const childText = String(children ?? '');
              const isInline = !match && !childText.includes('\n');
              if (isInline) {
                                                                                 
                                                                            
                const raw = childText;
                if (isSingleFileRef(raw)) {
                  return <FileRef refText={raw} workspaceDir={workspaceDir} />;
                }
                return (
                  <code className={className} {...props}>
                    {children}
                  </code>
                );
              }
              const codeText = childText.replace(/\n$/, '');
              return (
                <div className="my-2">
                  <LazyCodeBlock
                    code={codeText}
                    language={match?.[1] || 'text'}
                    customStyle={{ margin: 0, background: 'rgb(var(--bg-base-rgb))', borderRadius: 8, fontSize: 12.5 }}
                    preClassName="overflow-x-auto bg-bg-base rounded-lg p-3 text-[12.5px]"
                  />
                </div>
              );
            },
          }}
        >
          {truncated ? text.slice(0, 240) + '…' : text}
        </ReactMarkdown>
      </div>
    );
  };

                                                                             
                                                                               
                                                                           
  if (isUser && m.wakeMarker) {
    return (
      <div className="flex justify-center my-1.5">
        <div
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full border border-border-subtle bg-bg-elevated text-[11px] text-text-secondary"
          role="status"
          aria-label="Background work finished. Apex is continuing the next step."
        >
          <Play size={10} className="text-accent" aria-hidden="true" />
          <span>Background work finished. Continuing the next step</span>
        </div>
      </div>
    );
  }

                                                                             
                                                                              
                                                                              
                                                                               
                                                      
  if (isUser && m.resumeMarker) {
    return (
      <div className="flex justify-center my-1.5">
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/10 border border-accent/20 text-[11px] text-text-secondary">
          <Play size={10} className="text-accent" aria-hidden="true" />
          <span>Resumed from interruption - continuing the turn</span>
        </div>
      </div>
    );
  }

                                                                           
                                                                              
  if (isUser && m.agentWake) {
    const wakeName = (id: string) =>
      id === PRIMARY_ID ? primaryName || 'primary' : participants?.find((p) => p.id === id)?.name || 'agent';
    const fromP = participants?.find((p) => p.id === m.agentWake!.fromId);
    return (
      <div className="flex justify-center my-1.5">
        <div
          className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-bg-elevated/60 border border-border-subtle/70 text-[11px] text-text-tertiary"
          title={m.content}
        >
          <span className="text-accent" aria-hidden="true">↪</span>
          {fromP && <span className="w-1.5 h-1.5 rounded-full" style={{ background: fromP.color }} aria-hidden="true" />}
          <span>
            woke by @{participantHandle(wakeName(m.agentWake.fromId))}
            {m.agentWake.hop > 0 ? ` · hop ${m.agentWake.hop}/${MAX_AGENT_HOPS}` : ''}
          </span>
        </div>
      </div>
    );
  }

                                                                           
                                                                             
                                                                   
  if (isUser && m.sharedContext) {
    if (m.sharedContext.stopped) {
      return (
        <div className="flex justify-center my-1.5">
          <div
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-bg-elevated/60 border border-border-subtle/70 text-[11px] text-text-tertiary"
            aria-label={`Stopped sharing context from "${m.sharedContext.fromTitle}".`}
            title={m.content}
          >
            <MessagesSquare size={10} aria-hidden="true" />
            <span className="truncate">Stopped sharing context from “{m.sharedContext.fromTitle}”</span>
          </div>
        </div>
      );
    }
    const live = m.sharedContext.live === true;
    const label = live
      ? `Live context from “${m.sharedContext.fromTitle}”`
      : `Shared context from “${m.sharedContext.fromTitle}” (${m.sharedContext.msgCount} items)`;
    return (
      <div className="flex justify-center my-1.5">
        <details className="max-w-[85%] min-w-0">
          <summary
            className="cursor-pointer list-none flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent/10 border border-accent/20 text-[11px] text-text-secondary hover:bg-accent/15"
            aria-label={live
              ? `Live context from "${m.sharedContext.fromTitle}". Updates at the start of every turn until stopped. Expand to read the initial snapshot.`
              : `Shared context from "${m.sharedContext.fromTitle}", ${m.sharedContext.msgCount} transcript items including tool calls and reasoning. Expand to read.`}
          >
            {live && <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" aria-hidden="true" />}
            <MessagesSquare size={10} className="text-accent" aria-hidden="true" />
            <span className="truncate">{label}</span>
            {live && <span className="text-[9px] uppercase tracking-wide text-text-tertiary">updates automatically</span>}
          </summary>
          <div className="mt-1.5 px-3 py-2 rounded-lg bg-bg-elevated border border-border-subtle text-[11px] text-text-secondary whitespace-pre-wrap max-h-64 overflow-y-auto">
            {m.content}
          </div>
        </details>
      </div>
    );
  }

  return (
    <div className={`group flex gap-2 animate-slide-up ${isUser ? 'flex-row-reverse' : ''}`}>
      {isUser ? (
        <div className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center mt-0.5 overflow-hidden bg-bg-elevated border border-border-subtle">
          <UserIcon size={13} className="text-text-secondary" />
        </div>
      ) : (() => {
                                                                                
                                                                              
                                                                             
                                                                             
        const isPrimaryAuthor = !m.authorId || m.authorId === PRIMARY_ID;
        const author = !isPrimaryAuthor ? participants?.find((p) => p.id === m.authorId) : undefined;
        const aName = inRoom ? (isPrimaryAuthor ? primaryName || 'Primary' : author?.name || 'former agent') : undefined;
        return (
          <AvatarWithCard
            model={m.model || sessionModel}
            provider={m.provider}
            effort={m.effort || sessionEffort}
            authorName={aName}
            authorHandle={aName ? participantHandle(aName) : undefined}
            authorColor={inRoom ? (isPrimaryAuthor ? 'var(--accent)' : author?.color) : undefined}
          />
        );
      })()}
      {                                                                        
                                                                                
                                                                               
                                                    }
      <div className={`flex flex-col gap-1 min-w-0 ${isUser ? 'items-end max-w-[85%]' : 'flex-1'}`}>
      {                                                                        
                                                                                 
                                                                         }
      {!isUser && !inRoom && m.authorId && m.authorId !== PRIMARY_ID && (() => {
        const author = participants?.find((p) => p.id === m.authorId);
        return (
          <div className="flex items-center gap-1.5 text-[11px] leading-none mt-0.5">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ background: author?.color || 'rgb(var(--text-muted-rgb))' }}
              aria-hidden="true"
            />
            <span className="font-medium" style={author?.color ? { color: author.color } : undefined}>
              {author?.name || 'former agent'}
            </span>
            {author && <span className="text-text-muted">@{author.handle}</span>}
          </div>
        );
      })()}
      {                                                                          
                                                                               
                                                                                   
                                                                              
                                                                             }
      {!isUser && inRoom && (() => {
        const isPrimaryAuthor = !m.authorId || m.authorId === PRIMARY_ID;
        const author = !isPrimaryAuthor ? participants!.find((p) => p.id === m.authorId) : undefined;
        const name = isPrimaryAuthor ? primaryName || 'Primary' : author?.name || 'former agent';
        const handle = isPrimaryAuthor || !author ? participantHandle(name) : author.handle;
        const color = isPrimaryAuthor ? undefined : author?.color;
        const targets = messageTargets(visibleContent, participants!, primaryName, m.authorId || PRIMARY_ID);
        return (
          <div data-chatroom-author className="flex items-center flex-wrap gap-x-1.5 gap-y-1 px-3 text-[11px] leading-none mt-0.5">
            <span
              className={`w-2 h-2 rounded-full shrink-0 ${color ? '' : 'bg-accent'}`}
              style={color ? { background: color } : undefined}
              aria-hidden="true"
            />
            <span className={`font-medium ${color ? '' : 'text-accent'}`} style={color ? { color } : undefined}>
              {name}
            </span>
            <span className="text-text-muted">@{handle}</span>
            {targets.length > 0 && (
              <span data-mention-chip className="flex items-center gap-1" title={`Addresses ${targets.map((t) => '@' + t.handle).join(', ')}`}>
                <MoveRight size={11} className="text-text-muted shrink-0" aria-label="addresses" />
                {targets.map((t) => (
                  <span
                    key={t.id}
                    className="flex items-center gap-1 px-1.5 py-px rounded-full border border-border-subtle bg-bg-elevated text-[10px] text-text-secondary"
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0"
                      style={{ background: t.color || 'var(--accent)' }}
                      aria-hidden="true"
                    />
                    @{t.handle}
                  </span>
                ))}
              </span>
            )}
          </div>
        );
      })()}
      {                                                                          
                                                                                  
                                                                                 }
      {isUser && inRoom && (() => {
        const targets = messageTargets(m.content || '', participants!, primaryName, undefined);
        return (
          <div data-sent-to className="flex items-center flex-wrap justify-end gap-1 text-[10px] leading-none text-text-muted mt-0.5">
            <span>You</span>
            <MoveRight size={10} className="shrink-0" aria-label="to" />
            {targets.length > 0 ? (
              targets.map((t) => (
                <span
                  key={t.id}
                  className="flex items-center gap-1 px-1.5 py-px rounded-full border border-border-subtle bg-bg-elevated text-text-secondary"
                >
                  <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: t.color || 'var(--accent)' }} aria-hidden="true" />
                  @{t.handle}
                </span>
              ))
            ) : (
              <span className="text-text-tertiary">
                {chatMode === 'all' ? 'everyone' : `@${primaryName ? participantHandle(primaryName) : 'primary'}`}
              </span>
            )}
          </div>
        );
      })()}
      <div
                                                                           
                                                                           
                                                                             
                                                                  
        role="article"
        aria-busy={!!m.streaming}
        aria-live={m.streaming ? 'polite' : undefined}
        aria-atomic="false"
                                                                               
                                                                               
                                                                           
                                                                               
                                                                            
                                                                             
                                                                               
                                                                         
                                                                 
        className={`min-w-0 text-sm ${
          isUser
            ?                                                                   
                                                                                
                                                                               
                                                              
              'chat-bubble-user text-text-primary w-fit max-w-full rounded-2xl rounded-tr-md px-4 py-2.5 leading-relaxed'
            : 'w-full bg-transparent rounded-lg px-3 py-2'
        }`}
      >
        {isUser && m.steered && (
                                                                              
                                                 
          <div className="flex items-center gap-1 mb-1.5 text-[10px] font-semibold text-accent">
            <Zap size={10} />
            <span>Steered mid-turn</span>
          </div>
        )}
        {m.attachments && m.attachments.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {m.attachments.map((a, i) => {
                                                                                
                                                                                  
                                                                                
                                                                    
              if (!a.path) return <AttachmentThumb key={i} a={a} size="sm" />;
              const attPath = a.path;
              return (
                <ContextMenu
                  key={i}
                  items={[
                    {
                      label: 'Show in Files',
                      icon: <FolderOpen size={12} />,
                      onClick: async () => {
                        try {
                          const r = await window.api.workspace.revealItem(attPath);
                          if (!r?.ok) toast({ body: r?.error || 'Could not reveal file', tone: 'error' });
                        } catch (e: any) {
                          toast({ body: String(e?.message || e || 'Could not reveal file'), tone: 'error' });
                        }
                      },
                    },
                    {
                      label: 'Copy path',
                      icon: <Copy size={12} />,
                      onClick: async () => {
                        if (await copyText(attPath)) {
                          toast({ body: 'Path copied', tone: 'success', ttl: 2000 });
                        } else {
                          toast({ body: 'Could not copy path', tone: 'error' });
                        }
                      },
                    },
                  ]}
                >
                  {(openMenu) => (
                    <div onContextMenu={openMenu} className="inline-flex">
                      <AttachmentThumb a={a} size="sm" />
                    </div>
                  )}
                </ContextMenu>
              );
            })}
          </div>
        )}
        {                                                                     
                                                                                
                                               }
        {(!m.error || hasPartialWork) && (
          <>
            {isEditing ? (
              <div className="space-y-2">
                <textarea
                  autoFocus
                  value={editDraft}
                  onChange={(e) => onEditDraft(e.target.value)}
                  rows={Math.min(8, editDraft.split('\n').length + 1)}
                  className="w-full px-2 py-1.5 rounded-md bg-bg-input border border-accent outline-none text-sm text-text-primary resize-none"
                />
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={onCommitEdit}
                                                                               
                                                                                
                                                                                    
                    disabled={!editDraft.trim() && !(m.attachments && m.attachments.length)}
                    title={!editDraft.trim() && !(m.attachments && m.attachments.length)
                      ? 'Nothing to resubmit: type a message first'
                      : undefined}
                    className={`h-6 px-2 rounded text-[11px] font-semibold bg-accent hover:bg-accent-hover text-accent-foreground transition disabled:opacity-40 disabled:cursor-not-allowed ${focusRing}`}
                  >
                    Save & resubmit
                  </button>
                  <button
                    onClick={onCancelEdit}
                    className={`h-6 px-2 rounded text-[11px] text-text-secondary hover:bg-bg-hover transition ${focusRing}`}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : isUser ? (
                                                                           
                                                                           
                                                                             
                                                                               
                                                                           
                                                                             
                                                              
              <div className="whitespace-pre-wrap break-words">
                {highlight
                  ? highlightText((m.content || '').trimEnd(), highlight, highlightRe, workspaceDir)
                  : (m.content || '').trimEnd()}
              </div>
            ) : (() => {
                                                                                
                                                                                  
                                                                                   
                                                                          
                                                              
              if (showingTranslated && translated) {
                return (
                  <>
                    <div className="mb-1.5 flex items-center gap-1.5 text-[10px] text-text-muted">
                      <Languages size={10} className="text-accent/80" />
                      <span>Translated to {targetLang}</span>
                      <button
                        type="button"
                        onClick={() => setShowingTranslated(false)}
                        className="ml-1 px-1.5 py-0.5 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition"
                      >
                        Show original
                      </button>
                    </div>
                    {renderProse(translated, 'translated')}
                  </>
                );
              }
                                                                            
                                                                                 
                                                                                 
                                                                                 
                                                                     
              const hasTools = !hideToolCalls && !!m.toolCalls && m.toolCalls.length > 0;
              if (viewMode === 'verbose') {
                                                                                  
                                                                     
                return (
                  <>
                    {hasTools && (
                      <div className="space-y-1 mb-2">
                        {m.toolCalls!.map((tc) => (
                          <ToolCallBlock key={tc.id} tc={tc} initiallyExpanded={true} />
                        ))}
                      </div>
                    )}
                    {renderProse(stripEchoedToolActivity(visibleContent), 'full', { tail: !!m.streaming })}
                  </>
                );
              }
              if (hasTools) {
                return (
                  <MessageTimeline
                    content={visibleContent}
                    calls={m.toolCalls!}
                    streaming={!!m.streaming}
                    renderProse={(t, k, o) => renderProse(t, k, o)}
                  />
                );
              }
                                                                               
                                                                              
                                                                           
              return renderProse(stripEchoedToolActivity(visibleContent), 'full', { tail: !!m.streaming });
            })()}
            {isEmptyTerminalTurn && (
              <div
                data-empty-turn
                role="alert"
                className="flex flex-wrap items-center gap-2 rounded-md border border-danger/25 bg-danger/10 px-2.5 py-2 text-xs text-danger"
              >
                <AlertCircle size={14} className="shrink-0" aria-hidden="true" />
                <span>Turn ended with no output</span>
                {isLast && (
                  <Button variant="secondary" size="sm" onClick={onRegenerate}>
                    Retry
                  </Button>
                )}
              </div>
            )}
            {                                                                      
                                                                                  
                                                                            }
            {!isUser && onOpenDashboard && (() => {
              const dashes = dashboardsFromMessage(m);
              if (!dashes.length) return null;
              return (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {dashes.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => onOpenDashboard(d.id, d.name)}
                      className={`inline-flex items-center gap-1.5 rounded-md border border-border-subtle bg-bg-input px-2 py-1 text-[11px] text-text-secondary hover:text-text-primary hover:bg-bg-hover transition ${focusRing}`}
                      title={d.name ? `Open dashboard: ${d.name}` : 'Open dashboard'}
                    >
                      <LayoutDashboard size={12} className="opacity-70" />
                      <span className="truncate max-w-[180px]">
                        {d.name ? `Open ${d.name}` : 'Open dashboard'}
                      </span>
                    </button>
                  ))}
                </div>
              );
            })()}
            {                                                                     
                                                                                
                                                                                    
                                                                                 }
            {!isUser && (m.thinking || m.thinkingStartedAt) && viewMode !== 'summary' && (
              <div className="mt-2 flex items-start gap-1.5" data-motion-phase={motionPhaseForMessage(m)}>
                <LiquidGlassStatus
                  compact
                  phase={motionPhaseForMessage(m)}
                  staticFallback={!m.streaming}
                  eventKey={`${m.id}:${m.toolCalls?.length || 0}:${m.streaming ? 'live' : 'settled'}`}
                  className="mt-0.5"
                />
                <div className="min-w-0 flex-1">
                {viewMode === 'verbose' ? (
                  <ThinkingBlock
                    text={m.thinking || ''}
                    streaming={!!m.streaming}
                    startedAt={m.thinkingStartedAt}
                    thinkingMs={m.thinkingMs}
                  />
                ) : (
                  <ThinkingRow
                    id={m.id}
                    text={m.thinking || ''}
                    streaming={!!m.streaming}
                    startedAt={m.thinkingStartedAt}
                    thinkingMs={m.thinkingMs}
                  />
                )}
                </div>
              </div>
            )}
          </>
        )}
        {m.error && (
          <div className={`flex flex-col gap-1.5${hasPartialWork ? ' mt-2' : ''}`}>
            <div className="flex items-start gap-2 text-danger text-xs">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <div className="break-all">{m.error}</div>
            </div>
            {                                                                   
                                                                                   
                                                      }
            {isLast && !isUser && hasResumableInterruption
              && (m.turnCheckpoint?.interrupted || !m.turnCheckpoint || m.limitInterrupted || isRateLimitError(m.error)) && (
              <div className="flex items-start gap-1.5 text-[11px] text-text-secondary bg-accent/8 border border-accent/20 rounded-md px-2 py-1.5">
                <UserIcon size={12} className="shrink-0 mt-0.5 text-accent" aria-hidden="true" />
                <span>
                  <strong className="text-text-primary font-medium">
                    {hasPartialWork ? 'Your work up to here is saved.' : 'The stalled turn was safely checkpointed.'}
                  </strong>{' '}
                  {m.limitInterrupted || isRateLimitError(m.error)
                    ? 'Switch account to auto-continue, or press Resume once the limit resets.'
                    : 'Press Resume to continue from this durable checkpoint without redoing completed tools.'}
                </span>
              </div>
            )}
            {                                                                      
                                                                            }
            {!isUser && (
              <div className="flex items-center gap-1">
                {                                                    }
                {isLast && onResume && hasResumableInterruption
                  && (m.turnCheckpoint?.interrupted || !m.turnCheckpoint || m.limitInterrupted || isRateLimitError(m.error)) && (
                <button
                  onClick={onResume}
                  title="Resume this turn where it left off (keeps the work above)"
                  aria-label="Resume this turn"
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-accent/15 text-accent hover:bg-accent/25 transition ${focusRing}`}
                >
                  <Play size={11} aria-hidden="true" />
                  Resume
                </button>
                )}
                {isLast && (
                <button
                  onClick={onRegenerate}
                  title="Retry this turn"
                  aria-label="Retry this turn"
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-bg-hover text-text-secondary hover:text-text-primary hover:bg-bg-elevated transition ${focusRing}`}
                >
                  <RefreshCw size={11} aria-hidden="true" />
                  Retry
                </button>
                )}
                {                                                                       
                                                                                          
                                                                                          }
                {isLast && onRetryOnSonnet && isOverloadError(m.error) && /opus/i.test(m.model || sessionModel) && (
                <button
                  onClick={onRetryOnSonnet}
                  title="Retry this turn on Sonnet 5 (Opus was overloaded)"
                  aria-label="Retry this turn on Sonnet 5"
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] bg-accent/15 text-accent hover:bg-accent/25 transition ${focusRing}`}
                >
                  <RefreshCw size={11} aria-hidden="true" />
                  Retry on Sonnet 5
                </button>
                )}
                <button
                  onClick={onCopy}
                  title="Copy error"
                  aria-label="Copy error"
                  className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition ${focusRing}`}
                >
                  <Copy size={11} aria-hidden="true" />
                  Copy
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      {                                                                   
                                                                                 
                                                                              
                                                                                
                                                              
                                                      }
      {!isUser && m.streaming && <TurnProgressIndicator message={m} />}
        {                                                                        
                                                                             
                                                                               
                                                                                    }
        {!isEditing && !m.streaming && !m.error && (
          <div className={`flex items-center gap-0.5 px-1 mt-1 ${isUser ? 'justify-end' : ''}`}>
            {!isUser && !hideTokens && (
              <MessageInsight
                usage={m.usage}
                model={m.model}
                toolCalls={m.toolCalls}
                thinkingMs={m.thinkingMs}
                edited={m.edited}
              />
            )}
            {!isUser && msgTime && (
              <span className="text-[10px] text-text-muted px-1 select-none">{msgTime}</span>
            )}
            <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
              <button
                onClick={onCopy}
                title="Copy"
                aria-label="Copy message"
                className={`p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition ${focusRing}`}
              >
                <Copy size={11} aria-hidden="true" />
              </button>
              {isUser && (
                <button
                  onClick={onStartEdit}
                  title="Edit & resubmit"
                  aria-label="Edit and resubmit message"
                  className={`p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition ${focusRing}`}
                >
                  <Edit3 size={11} aria-hidden="true" />
                </button>
              )}
              {!isUser && isLast && (
                <button
                  onClick={onRegenerate}
                  title="Regenerate"
                  aria-label="Regenerate response"
                  className={`p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition ${focusRing}`}
                >
                  <RefreshCw size={11} aria-hidden="true" />
                </button>
              )}
              {!isUser && (
                <button
                  onClick={onQuote}
                  title="Reply to: quote this reply in the message box"
                  aria-label="Reply to this message"
                  className={`p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition ${focusRing}`}
                >
                  <Reply size={11} aria-hidden="true" />
                </button>
              )}
              {!isUser && (
                <button
                  onClick={() => setSideChatOpen(true)}
                  title="Ask a separate question about this reply (isolated side chat)"
                  aria-label="Ask a separate question about this reply"
                  className={`p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-accent transition ${focusRing}`}
                >
                  <MessagesSquare size={11} aria-hidden="true" />
                </button>
              )}
              {!isUser && (m.content || '').trim() && (
                <button
                  onClick={() => {
                    if (showingTranslated) setShowingTranslated(false);
                    else runTranslate();
                  }}
                  disabled={translating}
                  title={
                    showingTranslated
                      ? 'Show the original reply'
                      : translated
                        ? `Show the ${targetLang} translation`
                        : `Translate this reply to ${targetLang}`
                  }
                  aria-label={showingTranslated ? 'Show the original reply' : `Translate this reply to ${targetLang}`}
                  className={`p-1 rounded hover:bg-bg-hover transition disabled:opacity-50 ${focusRing} ${
                    showingTranslated ? 'text-accent' : 'text-text-tertiary hover:text-accent'
                  }`}
                >
                  {translating ? (
                    <Loader2 size={11} className="animate-spin" aria-hidden="true" />
                  ) : (
                    <Languages size={11} aria-hidden="true" />
                  )}
                </button>
              )}
              <button
                onClick={onFork}
                title="Branch from here: fork the conversation up to this message"
                aria-label="Branch conversation from this message"
                className={`p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition ${focusRing}`}
              >
                <GitBranch size={11} aria-hidden="true" />
              </button>
            </div>
            {isUser && m.edited && <span className="text-[10px] text-text-muted ml-1">· edited</span>}
            {isUser && msgTime && (
              <span className="text-[10px] text-text-muted ml-1 select-none">{msgTime}</span>
            )}
          </div>
        )}
        {sideChatOpen && (
          <SideChat
            referenceText={m.content || ''}
            model={sessionModel}
            effort={sessionEffort}
            onClose={() => setSideChatOpen(false)}
          />
        )}
      </div>
    </div>
  );
}, function areEqual(a, b) {
                                                                                
                                                                           
                                                                                
                
  return (
    a.m.id === b.m.id &&
    a.m.content === b.m.content &&
    a.m.streaming === b.m.streaming &&
    a.m.lastObservableAt === b.m.lastObservableAt &&
    a.m.usage === b.m.usage &&
    a.m.toolCalls === b.m.toolCalls &&
    a.m.attachments === b.m.attachments &&
    a.m.error === b.m.error &&
                                                                              
    a.m.turnCheckpoint === b.m.turnCheckpoint &&
    a.m.limitInterrupted === b.m.limitInterrupted &&
    a.m.resumeMarker === b.m.resumeMarker &&
    a.m.sharedContext === b.m.sharedContext &&
                                                                                
                                                                            
    a.m.authorId === b.m.authorId &&
    a.m.agentWake === b.m.agentWake &&
    a.participants === b.participants &&
    a.primaryName === b.primaryName &&
    a.chatMode === b.chatMode &&
    a.m.steered === b.m.steered &&
    a.m.edited === b.m.edited &&
    a.m.thinking === b.m.thinking &&
    a.m.thinkingMs === b.m.thinkingMs &&
    a.m.thinkingStartedAt === b.m.thinkingStartedAt &&
    a.highlight === b.highlight &&
                                                                                
                                                                                
    ((a.highlightRe?.source ?? '') === (b.highlightRe?.source ?? '')) &&
    ((a.highlightRe?.flags ?? '') === (b.highlightRe?.flags ?? '')) &&
    a.viewMode === b.viewMode &&
    a.isEditing === b.isEditing &&
    a.editDraft === b.editDraft &&
    a.targetLang === b.targetLang &&
    a.isLast === b.isLast &&
                                                                              
                                                                              
                                                                    
    a.sessionModel === b.sessionModel &&
    a.sessionEffort === b.sessionEffort &&
    a.workspaceDir === b.workspaceDir
  );
});
