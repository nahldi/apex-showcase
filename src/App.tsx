import { useEffect, useState, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { TitleBar } from './components/TitleBar';
import { SessionsBar } from './components/SessionsBar';
import { LeftRailSessions } from './components/LeftRailSessions';
import { BrowserPane } from './components/BrowserPane';
import { BrowserSlot } from './components/BrowserSlot';
import { BrowserPermissionPrompt } from './components/BrowserPermissionPrompt';
import { CodeEditorPane } from './components/CodeEditorPane';
import { ChatPane, portalAttachmentsToAttachments } from './components/ChatPane';
import * as queueDrain from './lib/queueDrain';
import * as streamManager from './lib/streamManager';
import { createPortalSession } from './lib/portalSessionCreate';
import { copyText } from './lib/clipboard';
import { DEFAULT_BINDS } from './lib/keybindings';
import { SplitContainer } from './components/SplitContainer';
import { LeftSidebar } from './components/LeftSidebar';
                                                                                
                                                      
import { type TabId as SettingsTab } from './components/SettingsPage';
import { applyStoredTheme } from './components/ThemeModal';
                                                                            
                                                                           
import { isAetherPoolActive } from './themes/aetherPool';
import './themes/aetherPool/tokens.css';
                                                 
import { CommandPalette, useDefaultCommands } from './components/CommandPalette';
import { PermissionPrompt } from './components/PermissionPrompt';
import { AgentWidgets } from './components/AgentWidgets';
import { ToastProvider, useToast } from './components/ToastProvider';
import { PromptProvider } from './components/PromptProvider';
import { CollabHostBridge } from './components/collab/CollabHostBridge';
import { ConnectedCrashRecoveryModal } from './components/CrashRecoveryModal';
import { CompanionWindow } from './components/CompanionWindow';
import { SessionWindow } from './components/SessionWindow';
import { BackgroundSenders } from './components/BackgroundSenders';
import { ScratchpadPane } from './components/ScratchpadPane';
import { CompactionOverlay } from './components/CompactionOverlay';
import { WorkflowPanel } from './components/WorkflowPanel';
import { MissionControlPanel } from './components/MissionControlPanel';
import { ActivityPanel } from './components/ActivityPanel';
import { AgentControlBanner } from './components/AgentControlBanner';
import { PersonaModal } from './components/PersonaModal';
                                                                               
                                                                         
                                                                         
const SettingsPage = lazy(() => import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const RoutinesModal = lazy(() => import('./components/RoutinesModal').then((m) => ({ default: m.RoutinesModal })));
const CustomizeModal = lazy(() => import('./components/CustomizeModal').then((m) => ({ default: m.CustomizeModal })));
const SkillMarketplaceModal = lazy(() => import('./components/SkillMarketplaceModal').then((m) => ({ default: m.SkillMarketplaceModal })));
const PluginsModal = lazy(() => import('./components/PluginsModal').then((m) => ({ default: m.PluginsModal })));
const GitModal = lazy(() => import('./components/GitModal').then((m) => ({ default: m.GitModal })));
const CheckpointsModal = lazy(() => import('./components/CheckpointsModal').then((m) => ({ default: m.CheckpointsModal })));
const AccountModal = lazy(() => import('./components/AccountModal').then((m) => ({ default: m.AccountModal })));
const AppLauncherModal = lazy(() => import('./components/AppLauncherModal').then((m) => ({ default: m.AppLauncherModal })));
const ProfileDashboardModal = lazy(() => import('./components/ProfileDashboardModal').then((m) => ({ default: m.ProfileDashboardModal })));
const BrowserHistoryModal = lazy(() => import('./components/BrowserHistoryModal').then((m) => ({ default: m.BrowserHistoryModal })));
const BookmarksModal = lazy(() => import('./components/BookmarksModal').then((m) => ({ default: m.BookmarksModal })));
const ElxrControlPanel = lazy(() => import('./components/ElxrControlPanel').then((m) => ({ default: m.ElxrControlPanel })));
const CookieSyncModal = lazy(() => import('./components/CookieSyncModal').then((m) => ({ default: m.CookieSyncModal })));
const EmailConfigModal = lazy(() => import('./components/EmailConfigModal').then((m) => ({ default: m.EmailConfigModal })));
const PlatformsModal = lazy(() => import('./components/PlatformsModal').then((m) => ({ default: m.PlatformsModal })));
const PairPhoneModal = lazy(() => import('./components/PairPhoneModal').then((m) => ({ default: m.PairPhoneModal })));
const KeybindingsModal = lazy(() => import('./components/KeybindingsModal').then((m) => ({ default: m.KeybindingsModal })));
const BackgroundTasksModal = lazy(() => import('./components/BackgroundTasksModal').then((m) => ({ default: m.BackgroundTasksModal })));
const ArtifactsModal = lazy(() => import('./components/ArtifactsModal').then((m) => ({ default: m.ArtifactsModal })));
const MobileServerModal = lazy(() => import('./components/MobileServerModal').then((m) => ({ default: m.MobileServerModal })));
const SessionTemplatesModal = lazy(() => import('./components/SessionTemplatesModal').then((m) => ({ default: m.SessionTemplatesModal })));
const CollabSessionModal = lazy(() => import('./components/CollabSessionModal').then((m) => ({ default: m.CollabSessionModal })));
const HistoryModal = lazy(() => import('./components/HistoryModal').then((m) => ({ default: m.HistoryModal })));
const HelpModal = lazy(() => import('./components/HelpModal').then((m) => ({ default: m.HelpModal })));
const LibraryModal = lazy(() => import('./components/LibraryModal').then((m) => ({ default: m.LibraryModal })));
const MCPModal = lazy(() => import('./components/MCPModal').then((m) => ({ default: m.MCPModal })));
const GrokStudioModal = lazy(() => import('./components/grok/GrokStudioModal').then((m) => ({ default: m.GrokStudioModal })));
const VoiceCallModal = lazy(() => import('./components/grok/VoiceCallModal').then((m) => ({ default: m.VoiceCallModal })));
const AboutModal = lazy(() => import('./components/AboutModal').then((m) => ({ default: m.AboutModal })));
const UsageModal = lazy(() => import('./components/UsageModal').then((m) => ({ default: m.UsageModal })));
const AgentOrientationModal = lazy(() => import('./components/AgentOrientationModal').then((m) => ({ default: m.AgentOrientationModal })));
const ToolReliabilityModal = lazy(() => import('./components/ToolReliabilityModal').then((m) => ({ default: m.ToolReliabilityModal })));
const TaskGraphModal = lazy(() => import('./components/TaskGraphModal').then((m) => ({ default: m.TaskGraphModal })));
const AgentEvalHarnessModal = lazy(() => import('./components/AgentEvalHarnessModal').then((m) => ({ default: m.AgentEvalHarnessModal })));
const ProviderRouterModal = lazy(() => import('./components/ProviderRouterModal').then((m) => ({ default: m.ProviderRouterModal })));
const DiffModal = lazy(() => import('./components/DiffModal').then((m) => ({ default: m.DiffModal })));
const AgentEditDiffModal = lazy(() => import('./components/AgentEditDiffModal').then((m) => ({ default: m.AgentEditDiffModal })));
const MemoryModal = lazy(() => import('./components/MemoryModal').then((m) => ({ default: m.MemoryModal })));
const NotesModal = lazy(() => import('./components/NotesModal').then((m) => ({ default: m.NotesModal })));
const NotificationsModal = lazy(() => import('./components/NotificationsModal').then((m) => ({ default: m.NotificationsModal })));
const ProjectsModal = lazy(() => import('./components/ProjectsModal').then((m) => ({ default: m.ProjectsModal })));
const BrowserExtensionsModal = lazy(() => import('./components/BrowserExtensionsModal').then((m) => ({ default: m.BrowserExtensionsModal })));
const BrowserRouteModal = lazy(() => import('./components/BrowserRouteModal').then((m) => ({ default: m.BrowserRouteModal })));
const TrustedFoldersModal = lazy(() => import('./components/TrustedFoldersModal').then((m) => ({ default: m.TrustedFoldersModal })));
const GitHubModal = lazy(() => import('./components/GitHubModal').then((m) => ({ default: m.GitHubModal })));
const TerminalModal = lazy(() => import('./components/TerminalModal').then((m) => ({ default: m.TerminalModal })));
const SpacesModal = lazy(() => import('./components/SpacesModal').then((m) => ({ default: m.SpacesModal })));
const HooksModal = lazy(() => import('./components/HooksModal').then((m) => ({ default: m.HooksModal })));
const ThemeModal = lazy(() => import('./components/ThemeModal').then((m) => ({ default: m.ThemeModal })));
                                                                               
                                                                           
                                                                    
const PoolShell = lazy(() => import('./themes/aetherPool/PoolShell'));
const SideChatDrawer = lazy(() => import('./components/SideChatDrawer').then((m) => ({ default: m.SideChatDrawer })));
const SessionPickerModal = lazy(() => import('./components/SessionPickerModal').then((m) => ({ default: m.SessionPickerModal })));
const OnboardingTour = lazy(() => import('./components/OnboardingTour').then((m) => ({ default: m.OnboardingTour })));
                                                                               
                                                                                
const VantageView = lazy(() => import('./components/vantage/VantageView').then((m) => ({ default: m.VantageView })));
const ElxrView = lazy(() => import('./components/elxr/ElxrView').then((m) => ({ default: m.ElxrView })));
                                                                                 
const DashboardView = lazy(() => import('./components/dashboard/DashboardView').then((m) => ({ default: m.DashboardView })));
                                                                               
                                                                              
                                                                               
                                                                        
import { VANTAGE_AGENT_SYSTEM_PROMPT } from './components/vantage/prompts';
import { GROK_AGENT_SYSTEM_PROMPT, GROK_AGENT_MARKER } from './components/grok/agentPrompt';
import { ELXR_AGENT_SYSTEM_PROMPT } from './components/elxr/prompts';
import {
  useSessions,
  sessionsListEqual,
  forcePersistNow,
  forcePersistUntilQuiet,
  applyThemeVariant,
  getSessionQueueEntries,
  mergePeerSessionState,
  MESSAGE_QUEUE_RECEIPT_FIELD,
  QUEUED_ATTACHMENT_ID_FIELD,
  SESSION_QUEUE_ENTRIES_FIELD,
  SESSION_QUEUED_ATTACHMENTS_FIELD,
  type QueueDeliveryReceipt,
} from './stores/sessions';
import { MODEL_CATALOG, providerForModel, providerLabel, contextWindowFor } from './lib/models';
import { entryContextFromUsage, usageBreakdownFromUsage } from './lib/cost';
import { parseGrokMedia, isGrokMediaToolName, type GrokMediaItem } from './lib/grokMedia';
import { effortLevelsForProvider } from './lib/effort';
import { DEVELOP_APEX_CWD, DEVELOP_APEX_CHARTER } from './lib/slashCommands';
import { ANTHROPIC_WORKBENCH_URL, sessionToExportContent, safeFilename, type ExportFormat } from './lib/export';
import { startPaneDrag } from './lib/paneDrag';
import { trimMobileHistoryToByteBudget } from './lib/mobileHistoryBudget';
import { formatResumedTurnFailure } from './lib/resumedTurnFailure';
import { resolveSessionWorkspace, type SessionWorkspaceSource } from './lib/sessionWorkspaceGroups';
import type { AgentEditDiffRequest, Attachment, Effort, ElxrApprovalRow } from './types';

const ONBOARDING_TOUR_STORAGE_KEY = 'cab_onboardingTourDismissed.v1';
const ELXR_DEFAULT_MODEL = 'claude-opus-5';

function joinWorkspacePath(base: string, child: string): string {
  const separator = base.includes('/') && !base.includes('\\') ? '/' : '\\';
  return `${base.replace(/[\\/]+$/, '')}${separator}${child}`;
}

function parentWorkspacePath(base: string): string {
  return base.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]+$/, '');
}

type SessionWorkspaceRelaySource = SessionWorkspaceSource;

                                                                            
                                                                         
function resolveSessionWorkspaceForRelay(session: SessionWorkspaceRelaySource): string {
  return resolveSessionWorkspace(session);
}

function resolveAppViewWorkspace(
  appView: 'vantage' | 'elxr',
  sessions: Array<{ appView?: string; workspaceDir?: string | null; cwd?: string; originCwd?: string; system?: string; title?: string }>,
  existing?: { workspaceDir?: string | null; cwd?: string; originCwd?: string },
): string {
  const persisted = existing ? resolveSessionWorkspace(existing) : '';
  if (persisted) return persisted;
  const develop = sessions.find((session) =>
    !session.appView && !!resolveSessionWorkspace(session) &&
    (session.system === DEVELOP_APEX_CHARTER || session.title === 'Develop Apex'));
  const apexWorkspace = (develop ? resolveSessionWorkspace(develop) : '') || DEVELOP_APEX_CWD;
  return appView === 'vantage'
    ? joinWorkspacePath(parentWorkspacePath(apexWorkspace), 'tradingterm')
    : joinWorkspacePath(parentWorkspacePath(apexWorkspace), 'ElxrSolutions');
}

type PortalHistoryAttachment = {
  name: string;
  mime: string;
  dataUrl?: string;
  type?: Attachment['type'];
  previewUnavailable?: boolean;
  previewReason?: string;
};
type RemoteDeliveryResult = { ok: boolean; error?: string; warning?: string };
type RemoteDeliveryRecord = {
  ts: number;
  result: Promise<RemoteDeliveryResult>;
  receipt?: QueueDeliveryReceipt;
  sideEffectsApplied: boolean;
  status: 'pending' | 'success' | 'retryable';
};

const PORTAL_PATH_IMAGE_PREVIEW_BUDGET = 384_000;

function attachmentToPortalHistory(a: Attachment): Promise<PortalHistoryAttachment | null>;
function attachmentToPortalHistory(
  a: Attachment,
  resolvePathPreview: boolean,
): Promise<PortalHistoryAttachment | null>;
async function attachmentToPortalHistory(
  a: Attachment,
  resolvePathPreview = true,
): Promise<PortalHistoryAttachment | null> {
  if (!a || !a.name) return null;
  const mime =
    a.mediaType ||
    (a.type === 'image'
      ? /\.jpe?g$/i.test(a.name) ? 'image/jpeg'
        : /\.gif$/i.test(a.name) ? 'image/gif'
          : /\.webp$/i.test(a.name) ? 'image/webp'
            : /\.bmp$/i.test(a.name) ? 'image/bmp'
              : 'image/png'
      : a.type === 'pdf' ? 'application/pdf'
      : a.type === 'text' ? 'text/plain'
        : a.type === 'note' ? 'text/plain'
          : a.type === 'video' ? 'video/*'
            : 'application/octet-stream');
  if (a.type === 'image') {
    if (a.data) {
      return { name: a.name, mime, type: a.type, dataUrl: `data:${mime};base64,${a.data}` };
    }
    if (a.path && resolvePathPreview) {
      try {
        const dataUrl = await window.api.attachment.dataUrl(a.path);
        if (dataUrl) {
          return { name: a.name, mime, type: a.type, dataUrl };
        }
      } catch {                                          }
    }
    return {
      name: a.name,
      mime,
      type: a.type,
      previewUnavailable: true,
      previewReason: resolvePathPreview
        ? 'Preview bytes are not available on this desktop.'
        : 'Preview omitted to keep phone history within its transfer limit.',
    };
  }
  const frame = a.type === 'video' && a.videoFrames?.[0] ? a.videoFrames[0] : null;
  if (frame?.data) {
    return { name: a.name, mime: frame.media_type || 'image/jpeg', type: a.type, dataUrl: `data:${frame.media_type || 'image/jpeg'};base64,${frame.data}` };
  }
  return { name: a.name, mime, type: a.type };
}

                                                                                
                                                                                
                                                                              
                                                                            
                                                                   
const grokDataUrlCache = new Map<string, string>();
async function resolveGrokMediaForPortal(it: GrokMediaItem): Promise<PortalHistoryAttachment | null> {
  const type: Attachment['type'] = it.kind === 'image' ? 'image' : it.kind === 'video' ? 'video' : it.kind === 'audio' ? 'audio' : 'note';
  if (type === 'note') return null;
  const mime = it.mime || (type === 'image' ? 'image/jpeg' : type === 'video' ? 'video/mp4' : 'audio/mpeg');
  const name = it.name || `${it.kind}`;
  if (it.path) {
    const cached = grokDataUrlCache.get(it.path);
    if (cached) return { name, mime, type, dataUrl: cached };
    try {
      const url = await window.api.attachment.dataUrl(it.path);
      if (url) {
        if (grokDataUrlCache.size > 60) grokDataUrlCache.clear();
        grokDataUrlCache.set(it.path, url);
        return { name, mime, type, dataUrl: url };
      }
    } catch {                           }
  }
                                                                                  
                                                              
  if (it.url) return { name, mime, type, dataUrl: it.url };
  return null;
}

function hasDismissedOnboardingTour(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_TOUR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function markOnboardingTourDismissed(): boolean {
  try {
    localStorage.setItem(ONBOARDING_TOUR_STORAGE_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

const AUTO_WAKE_MARKER_TEXT = 'Background work finished — continue with the next step.';
const continuationWakeMarkerId = (requestId: string): string => `${requestId}:wake`;

function sessionHasLiveTurn(sessionId: string): boolean {
  const state = useSessions.getState();
  const target = state.sessions.find((session) => session.id === sessionId);
  return !!state.streamingSessions?.[sessionId]
    || streamManager.isActive(sessionId)
    || !!target?.messages.some((message) => message.streaming);
}

                                                                         
                                                                        
                                                                       
                                           
const reconcileContinuationReceiptMessage = (
  sessionId: string,
  messageId: string,
  finalContent: string,
): boolean => {
  const state = useSessions.getState();
  const session = state.sessions.find((candidate) => candidate.id === sessionId);
  const current = session?.messages.find((message) => message.id === messageId);
  if (!session) return false;

  if (!finalContent) {
    useSessions.setState((snapshot) => ({
      sessions: snapshot.sessions.map((candidate) => (
        candidate.id === sessionId
          ? {
              ...candidate,
              messages: candidate.messages.filter((message) => (
                message.id !== messageId && message.id !== continuationWakeMarkerId(messageId)
              )),
              lastActivityAt: Math.max(Date.now(), Number(candidate.lastActivityAt || 0) + 1),
            }
          : candidate
      )),
    }));
    const live = useSessions.getState();
    live.setStreaming(sessionId, false);
    streamManager.unregister(sessionId, messageId);
    void live.persist(sessionId);
    return true;
  }

  if (!current) return false;
  if (current.streaming || current.content !== finalContent || current.error || !current.autoContinued) {
    state.finalizeMessage(sessionId, messageId, {
      content: finalContent,
      error: undefined,
      autoContinued: true,
    });
  }
  state.setStreaming(sessionId, false);
  streamManager.unregister(sessionId, messageId);
  return true;
};

                                                                          
                                                                            
                                                                              
const clearSupersededContinuationFailures = (
  sessionId: string,
  keepMessageId?: string,
): void => {
  const state = useSessions.getState();
  const session = state.sessions.find((candidate) => candidate.id === sessionId);
  if (!session) return;
  const removeIds = new Set<string>();
  for (const message of session.messages) {
    if (message.id !== keepMessageId && message.autoContinued && message.error) {
      removeIds.add(message.id);
      removeIds.add(continuationWakeMarkerId(message.id));
    }
  }
  if (!removeIds.size) return;
  useSessions.setState((snapshot) => ({
    sessions: snapshot.sessions.map((candidate) => (
      candidate.id === sessionId
        ? {
            ...candidate,
            messages: candidate.messages.filter((message) => !removeIds.has(message.id)),
            lastActivityAt: Math.max(Date.now(), Number(candidate.lastActivityAt || 0) + 1),
          }
        : candidate
    )),
  }));
};

                                                                                 
                                                                                   
const reconcileContinuationAttemptError = (
  sessionId: string,
  messageId: string,
  error: string,
): void => {
  clearSupersededContinuationFailures(sessionId, messageId);
  useSessions.setState((snapshot) => ({
    sessions: snapshot.sessions.map((candidate) => (
      candidate.id === sessionId
        ? {
            ...candidate,
            messages: candidate.messages.filter(
              (message) => message.id !== continuationWakeMarkerId(messageId),
            ),
            lastActivityAt: Math.max(Date.now(), Number(candidate.lastActivityAt || 0) + 1),
          }
        : candidate
    )),
  }));
  const live = useSessions.getState();
  const current = live.sessions
    .find((candidate) => candidate.id === sessionId)?.messages
    .find((message) => message.id === messageId);
  if (current) {
    live.finalizeMessage(sessionId, messageId, {
      error,
      autoContinued: true,
    });
  } else {
    live.addMessageIdempotent(sessionId, {
      id: messageId,
      role: 'assistant',
      content: '',
      ts: Date.now(),
      error,
      autoContinued: true,
    });
  }
  live.setStreaming(sessionId, false);
  streamManager.unregister(sessionId, messageId);
  void live.persist(sessionId);
};

                                                                      
                                                                                   
                                                                                
                                                                               
                                                                 
export const PANE_DECK_NARROW_PX = 768;
export const PANE_DECK_COMPACT_PX = 1024;
export type PaneDeckSize = 'narrow' | 'compact' | 'wide';
export type PaneDeckSlotKind = 'browser' | 'code' | 'chat' | 'scratchpad' | 'none';
export type PaneDeckSlots = { left: PaneDeckSlotKind; topRight: PaneDeckSlotKind; bottomRight: PaneDeckSlotKind };

   
                                                                               
                                             
  
                                                                                
                                                                             
                                                                                  
                                                                                  
                                                                                
                                                        
   
export function collapsePaneDeckSlots(
  slots: PaneDeckSlots,
  size: PaneDeckSize,
  focusKind: 'browser' | 'code' | 'chat',
): PaneDeckSlots {
  if (size !== 'narrow') return slots;
  const occupied = (['left', 'topRight', 'bottomRight'] as const).filter((s) => slots[s] !== 'none');
  if (occupied.length <= 1) return slots;
  const keep = occupied.find((s) => slots[s] === focusKind) ?? occupied[0];
  return {
    left: keep === 'left' ? slots.left : 'none',
    topRight: keep === 'topRight' ? slots.topRight : 'none',
    bottomRight: keep === 'bottomRight' ? slots.bottomRight : 'none',
  };
}

export default function App() {
  useEffect(() => {
    let cancelled = false;
                                                                         
                                                                              
                                                                 
    try {
      window.api?.app?.channelInfo?.()
        .then((info: { displayName?: string }) => {
          if (!cancelled && info?.displayName) document.title = info.displayName;
        })
        .catch(() => {});
    } catch {}
                                                                                   
                                                                                 
                                            
    try {
      if ((window.api as any)?.app?.__testMode) (window as any).__APEX_TEST = { useSessions };
    } catch {}
    return () => {
      cancelled = true;
    };
  }, []);

                                                                                 
                                                                                 
                                                                  
  useEffect(() => {
    const el = document.documentElement;
    let t: number | null = null;
    const onResize = () => {
      el.classList.add('resizing');
      if (t) window.clearTimeout(t);
      t = window.setTimeout(() => el.classList.remove('resizing'), 160);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      if (t) window.clearTimeout(t);
      el.classList.remove('resizing');
    };
  }, []);

if (typeof window !== 'undefined' && (window.location.hash === '#/companion' || window.location.hash === '#/quick')) {
  return <CompanionWindow />;
}
  if (typeof window !== 'undefined' && window.location.hash.startsWith('#/session')) {
    return <SessionWindow />;
  }
  if (typeof window !== 'undefined' && window.location.hash === '#/mission') {
                                                                      
                                                                        
                                                                           
    return (
      <div className="h-screen w-screen overflow-hidden bg-bg-base">
        <MissionControlPanel onClose={() => window.close()} />
      </div>
    );
  }
  return (
    <ToastProvider>
      <PromptProvider>
        <MainAppShell />
      </PromptProvider>
    </ToastProvider>
  );
}

export function reconcileAudioToastState(
  toasted: Set<string>,
  targets: ReadonlyArray<{ targetId?: string; kind?: string; audible?: boolean; muted?: boolean }>,
): Set<string> {
  const presentIds = new Set(
    targets
      .map((target) => target?.targetId)
      .filter((targetId): targetId is string => typeof targetId === 'string' && targetId.length > 0),
  );
                                                                              
                                                                               
  for (const targetId of toasted) {
    if (!presentIds.has(targetId)) toasted.delete(targetId);
  }

  const newlyAudible = new Set<string>();
  for (const target of targets) {
    if (!target?.targetId || target.kind === 'visible') continue;
    if (target.audible && !target.muted && !toasted.has(target.targetId)) {
      toasted.add(target.targetId);
      newlyAudible.add(target.targetId);
    }
                                                                        
    if ((!target.audible || target.muted) && toasted.has(target.targetId)) {
      toasted.delete(target.targetId);
    }
  }
  return newlyAudible;
}

function MainAppShell() {
                                                                              
                                                                             
                                                                              
                                                                 
                                                                              
                                                                               
                                                              
  const sessions = useSessions((s) => s.sessions, sessionsListEqual);
  const activeId = useSessions((s) => s.activeId);
  const loaded = useSessions((s) => s.loaded);
  const apiKey = useSessions((s) => s.apiKey);
  const auth = useSessions((s) => s.auth);
  const theme = useSessions((s) => s.theme);
  const themeVariant = useSessions((s) => s.themeVariant);
  const layout = useSessions((s) => s.layout);
  const anySessionStreaming = useSessions((s) => Object.values(s.streamingSessions).some(Boolean));
  const [runningWorkers, setRunningWorkers] = useState<number | null>(null);
  useEffect(() => {
    let pushSeen = false;
    const apply = (workers: unknown[]) => setRunningWorkers(workers.length);
    const off = window.api.agents.onGlobalRoster((workers) => { pushSeen = true; apply(workers); });
    void window.api.agents.globalRoster().then((workers) => { if (!pushSeen) apply(workers); }).catch(() => {});
    return off;
  }, []);
  useEffect(() => {
    // Perf: pause the always-mounted trigger glow                                                     
    document.documentElement.dataset.appIdle = !anySessionStreaming && runningWorkers === 0 ? 'true' : 'false';
    return () => { delete document.documentElement.dataset.appIdle; };
  }, [anySessionStreaming, runningWorkers]);
                                                                                
                                                   
  const load = useSessions.getState().load;
                                                                            
                                                                           
                                                                             
  const storeLoadBarrierRef = useRef<Promise<void>>(Promise.resolve());
  const newSession = useSessions.getState().newSession;
  const setLayout = useSessions.getState().setLayout;
                                                                              
                                                                            
                                  
  const setSettingsOpen = (v: boolean) => {
    if (v) {
      setSettingsPageTab('general');
      setSettingsPageOpen(true);
    } else {
      setSettingsPageOpen(false);
    }
  };
  const [routinesOpen, setRoutinesOpen] = useState(false);
  const [workflowOpen, setWorkflowOpen] = useState(false);
                                                                          

                                                                                  
                                                                                    
                                                 
  const wfAutoDismissedRef = useRef(false);
  const [personaOpen, setPersonaOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [skillsOpen, setSkillsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [grokStudioOpen, setGrokStudioOpen] = useState(false);
  const [grokVoiceOpen, setGrokVoiceOpen] = useState(false);
                                                                             
                                                                                 
                                                                      
  useEffect(() => {
    const onSend = (e: Event) => {
      const item = (e as CustomEvent).detail?.item as { path?: string; url?: string } | undefined;
                                                                                 
                                                                                      
      const p = item?.path || item?.url;
      if (!p) return;
      setGrokStudioOpen(false);
      window.dispatchEvent(new CustomEvent('cab:attach-file-to-chat', { detail: p }));
    };
    window.addEventListener('cab:grok-send-to-chat', onSend as EventListener);
    return () => window.removeEventListener('cab:grok-send-to-chat', onSend as EventListener);
  }, []);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [usageOpen, setUsageOpen] = useState(false);
  const [orientationOpen, setOrientationOpen] = useState(false);
  const [toolReliabilityOpen, setToolReliabilityOpen] = useState(false);
  const [taskGraphOpen, setTaskGraphOpen] = useState(false);
  const [evalHarnessOpen, setEvalHarnessOpen] = useState(false);
  const [providerRouterOpen, setProviderRouterOpen] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [agentEditDiff, setAgentEditDiff] = useState<AgentEditDiffRequest | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [browserExtsOpen, setBrowserExtsOpen] = useState(false);
  const [browserRouteOpen, setBrowserRouteOpen] = useState(false);
  const [trustOpen, setTrustOpen] = useState(false);
  const [terminalOpen, setTerminalOpen] = useState(false);
  const [terminalRequestedId, setTerminalRequestedId] = useState<string | null>(null);
  const [spacesOpen, setSpacesOpen] = useState(false);
  const [hooksOpen, setHooksOpen] = useState(false);
  const [themeOpen, setThemeOpen] = useState(false);
  const [pluginsOpen, setPluginsOpen] = useState(false);
  const [gitOpen, setGitOpen] = useState(false);
  const [checkpointsOpen, setCheckpointsOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [appsOpen, setAppsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [browserHistoryOpen, setBrowserHistoryOpen] = useState(false);
  const [settingsPageOpen, setSettingsPageOpen] = useState(false);
  const [settingsPageTab, setSettingsPageTab] = useState<SettingsTab>('general');
  const [bookmarksOpen, setBookmarksOpen] = useState(false);
  const [elxrOpen, setElxrOpen] = useState(false);
                                                                        
                                                                                
                                                                              
                                                                           
                                                                       
  const [pendingApprovals, setPendingApprovals] = useState<ElxrApprovalRow[]>([]);
  const [netCaptureOn, setNetCaptureOn] = useState(false);
  const [cookieSyncOpen, setCookieSyncOpen] = useState(false);
  const [emailConfigOpen, setEmailConfigOpen] = useState(false);
  const [platformsOpen, setPlatformsOpen] = useState(false);
  const [pairPhoneOpen, setPairPhoneOpen] = useState(false);
  const [keybindingsOpen, setKeybindingsOpen] = useState(false);
  const [backgroundTasksOpen, setBackgroundTasksOpen] = useState(false);
  const [artifactsOpen, setArtifactsOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [mobileServerOpen, setMobileServerOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [collabSessionId, setCollabSessionId] = useState<string | null>(null);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [sideChatOpen, setSideChatOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
                                                                                 
                                                                                   
                                                                              
  const [bgSenderIds, setBgSenderIds] = useState<string[]>([]);
                                                                               
                                                                              
                                                                                
  useEffect(() => {
    const missing = sessions
      .filter((session) => {
        const hasText = Array.isArray(session.queued) && session.queued.length > 0;
        const hasAttachments = Array.isArray((session as any).queuedAttachments)
          && (session as any).queuedAttachments.length > 0;
        return (hasText || hasAttachments) && !queueDrain.hasSender(session.id);
      })
      .map((session) => session.id);
    if (!missing.length) return;
    setBgSenderIds((previous) => {
      const next = new Set(previous);
      for (const id of missing) next.add(id);
      return next.size === previous.length ? previous : [...next];
    });
  }, [sessions]);
                                                                            
                                                                                  
  const pendingIdleWakeJobsRef = useRef<Map<string, Set<string>>>(new Map());
  const waitForRemoteSession = useCallback(async (sessionId: string, timeoutMs = 1_000): Promise<boolean> => {
    const sid = String(sessionId || '').trim();
    if (!sid) return false;
    const deadline = Date.now() + timeoutMs;
    do {
      const found = useSessions.getState().sessions.some((s) => s.id === sid && !s.isArchived);
      if (found) return true;
      if (Date.now() >= deadline) break;
      await new Promise<void>((resolve) => setTimeout(resolve, 100));
    } while (true);
    return false;
  }, []);

                                                                             
                                                                                  
                                                                                  
                                                                                  
                                                                             
                                                                                  
                                                                                     
                                                                  
  const remoteDeliverSeenRef = useRef<Map<string, RemoteDeliveryRecord>>(new Map());
  const deliverRemotePrompt = useCallback(async (info: {
    sessionId?: string;
    prompt?: string;
    mode?: 'send' | 'steer';
    liveRequestId?: string | null;
    attachments?: Array<{ name: string; mime: string; dataUrl: string }>;
    clientMsgId?: string;
  }): Promise<RemoteDeliveryResult> => {
    const sid = String(info.sessionId || '').trim();
    const dedupKey = info.clientMsgId ? `${sid}\u0000${String(info.clientMsgId)}` : '';

    const inspectReceipt = (receipt: QueueDeliveryReceipt) => {
      const session = useSessions.getState().sessions.find((item) => item.id === sid);
      if (!session) return { exists: false, missing: true, pending: false };
      const pendingText = new Set(getSessionQueueEntries(
        sid,
        Array.isArray(session.queued) ? session.queued : [],
        (session as any)[SESSION_QUEUE_ENTRIES_FIELD],
      ).map((entry) => entry.id));
      const pendingAttachments = new Set(
        (Array.isArray((session as any)[SESSION_QUEUED_ATTACHMENTS_FIELD])
          ? (session as any)[SESSION_QUEUED_ATTACHMENTS_FIELD]
          : [])
          .map((attachment: any) => String(attachment?.[QUEUED_ATTACHMENT_ID_FIELD] || ''))
          .filter(Boolean),
      );
      const residentText = new Set<string>();
      const residentAttachments = new Set<string>();
      for (const message of session.messages || []) {
        const accepted = (message as any)?.[MESSAGE_QUEUE_RECEIPT_FIELD] as QueueDeliveryReceipt | undefined;
        if (!accepted) continue;
        for (const id of accepted.textEntryIds || []) residentText.add(id);
        for (const id of accepted.attachmentIds || []) residentAttachments.add(id);
      }
      const missingText = receipt.textEntryIds.some((id) => !pendingText.has(id) && !residentText.has(id));
      const missingAttachments = receipt.attachmentIds.some((id) => (
        !pendingAttachments.has(id) && !residentAttachments.has(id)
      ));
      const pending = receipt.textEntryIds.some((id) => pendingText.has(id))
        || receipt.attachmentIds.some((id) => pendingAttachments.has(id));
      return { exists: true, missing: missingText || missingAttachments, pending };
    };

    const confirmExactReceipt = async (receipt: QueueDeliveryReceipt): Promise<RemoteDeliveryResult> => {
                                                                              
                                                                                
                                                                           
      await queueDrain.confirmDelivery(sid);
      let evidence = inspectReceipt(receipt);
      if (!evidence.exists) {
        return { ok: false, error: 'That session was deleted before the phone message could be confirmed.' };
      }
      if (evidence.missing) {
        return { ok: false, error: 'The exact phone message is no longer present on the desktop. Retry it.' };
      }
      if (!await forcePersistNow(sid)) {
        return { ok: false, error: 'The desktop could not persist this message. Retry from the phone.' };
      }
      evidence = inspectReceipt(receipt);
      if (!evidence.exists || evidence.missing) {
        return { ok: false, error: 'The session changed before the exact delivery receipt became durable. Retry it.' };
      }
      if (evidence.pending) {
        return {
          ok: true,
          warning: 'The message is durably queued on the desktop but could not start yet. Open that session in Apex to unblock it.',
        };
      }
      return { ok: true };
    };

    const settleRecord = (record: RemoteDeliveryRecord, promise: Promise<RemoteDeliveryResult>) => {
      record.result = promise;
      void promise.then(
        (result) => {
          record.status = result.ok ? 'success' : 'retryable';
          if (!result.ok && !record.sideEffectsApplied && dedupKey) remoteDeliverSeenRef.current.delete(dedupKey);
        },
        () => {
          record.status = 'retryable';
          if (!record.sideEffectsApplied && dedupKey) remoteDeliverSeenRef.current.delete(dedupKey);
        },
      );
      return promise;
    };

    if (dedupKey) {
      const seen = remoteDeliverSeenRef.current;
      const now = Date.now();
      for (const [key, value] of seen) {
        const ttl = value.status === 'success' ? 60_000 : 10 * 60_000;
        if (value.status !== 'pending' && now - value.ts > ttl) seen.delete(key);
      }
      const prior = seen.get(dedupKey);
      if (prior) {
        prior.ts = now;
                                                                            
                                                                           
        if (prior.status === 'retryable' && prior.receipt) {
          prior.status = 'pending';
          return settleRecord(prior, confirmExactReceipt(prior.receipt));
        }
        return prior.result;
      }
    }
    const run = async (record: RemoteDeliveryRecord): Promise<RemoteDeliveryResult> => {
      if (!await waitForRemoteSession(sid)) {
        return { ok: false, error: 'That session is not available on the desktop. Refresh the phone session list and retry.' };
      }
      const state = useSessions.getState();
      const session = state.sessions.find((s) => s.id === sid && !s.isArchived);
      if (!session) return { ok: false, error: 'That session is no longer available on the desktop.' };

      const atts = portalAttachmentsToAttachments(info.attachments);
      const text = typeof info.prompt === 'string' ? info.prompt.trim() : '';
      if (!text && !atts.length) return { ok: false, error: 'The phone message had no text or attachment.' };

                                                                                    
                                                                                    
      if (info.mode === 'steer' && text && !atts.length && info.liveRequestId) {
        try {
          const result = await window.api.claude.steer(info.liveRequestId, text);
          if (result?.accepted) {
            record.sideEffectsApplied = true;
            return { ok: true };
          }
        } catch {                                                 }
      }

      const beforeSession = useSessions.getState().sessions.find((item) => item.id === sid) as any;
      const beforeTextIds = new Set(getSessionQueueEntries(
        sid,
        Array.isArray(beforeSession?.queued) ? beforeSession.queued : [],
        beforeSession?.[SESSION_QUEUE_ENTRIES_FIELD],
      ).map((entry) => entry.id));
      const beforeAttachmentIds = new Set(
        (Array.isArray(beforeSession?.[SESSION_QUEUED_ATTACHMENTS_FIELD])
          ? beforeSession[SESSION_QUEUED_ATTACHMENTS_FIELD]
          : [])
          .map((attachment: any) => String(attachment?.[QUEUED_ATTACHMENT_ID_FIELD] || ''))
          .filter(Boolean),
      );
      if (atts.length) queueDrain.addQueuedAttachments(sid, atts);
      if (text) useSessions.getState().setSessionQueue(sid, (queue) => [...queue, text]);
      record.sideEffectsApplied = true;
      const queuedSession = useSessions.getState().sessions.find((item) => item.id === sid) as any;
      const textEntryIds = getSessionQueueEntries(
        sid,
        Array.isArray(queuedSession?.queued) ? queuedSession.queued : [],
        queuedSession?.[SESSION_QUEUE_ENTRIES_FIELD],
      ).map((entry) => entry.id).filter((id) => !beforeTextIds.has(id));
      const attachmentIds = (Array.isArray(queuedSession?.[SESSION_QUEUED_ATTACHMENTS_FIELD])
        ? queuedSession[SESSION_QUEUED_ATTACHMENTS_FIELD]
        : [])
        .map((attachment: any) => String(attachment?.[QUEUED_ATTACHMENT_ID_FIELD] || ''))
        .filter((id: string) => !!id && !beforeAttachmentIds.has(id));
      if ((text && textEntryIds.length !== 1) || (atts.length && attachmentIds.length !== atts.length)) {
        return { ok: false, error: 'The desktop could not establish an exact queue identity for this phone message.' };
      }
      record.receipt = { textEntryIds, attachmentIds };
      if (!queueDrain.hasSender(sid)) {
        setBgSenderIds((previous) => previous.includes(sid) ? previous : [...previous, sid]);
      }
      queueDrain.notifyTurnEnded(sid);
      return confirmExactReceipt(record.receipt);
    };
    let resolveDelivery!: (result: RemoteDeliveryResult) => void;
    let rejectDelivery!: (cause?: unknown) => void;
    const promise = new Promise<RemoteDeliveryResult>((resolve, reject) => {
      resolveDelivery = resolve;
      rejectDelivery = reject;
    });
    const record: RemoteDeliveryRecord = {
      ts: Date.now(),
      result: promise,
      sideEffectsApplied: false,
      status: 'pending',
    };
                                                                           
                                                                              
                                                                      
    if (dedupKey) {
      const seen = remoteDeliverSeenRef.current;
      seen.set(dedupKey, record);
                                                                                
                                                                                
                                                  
      while (seen.size > 512) {
        const evictable = [...seen.entries()].find(([key, value]) => (
          key !== dedupKey && value.status !== 'pending'
        ));
        if (!evictable) break;
        seen.delete(evictable[0]);
      }
    }
    const settled = settleRecord(record, promise);
    void run(record).then(resolveDelivery, rejectDelivery);
    return settled;
  }, [waitForRemoteSession]);

  const openCollabSession = useCallback((sessionId?: string | null) => {
    setCollabSessionId(sessionId || useSessions.getState().activeId || null);
    setCollabOpen(true);
  }, []);
  const onboardingCheckedRef = useRef(false);
  const onboardingAutoOpenRef = useRef(false);
                                                                             
  const paneFocusIdxRef = useRef(0);
                                                                                       
                                                               
  const [appViewBrowser, setAppViewBrowser] = useState(false);
                                                                            
                                                                           
  const [pickerState, setPickerState] = useState<{
    open: boolean;
    title?: string;
    body?: string;
    onPick?: (id: string) => void;
  }>({ open: false });
  function pickSessionThen(opts: { title?: string; body?: string; onPick: (id: string) => void }) {
                                                                                  
                                                                             
                                                                         
                                                                        
    const store = useSessions.getState();
    const visible = store.sessions.filter((s) => !s.isArchived);
                                                                              
    if (visible.length <= 1) {
      const only = visible[0]?.id ?? store.activeId;
      if (only) opts.onPick(only);
      return;
    }
    setPickerState({ open: true, title: opts.title, body: opts.body, onPick: opts.onPick });
  }

                                                                                  
                                                                                
                                                                     
                                                                         
                                        
  const restoreDesktopSessionFocus = useCallback((sessionId?: string | null) => {
    if (!sessionId) return;
    const store = useSessions.getState();
    if (store.activeId === sessionId) return;
    if (store.sessions.some((session) => session.id === sessionId && !session.isArchived)) {
      store.setActive(sessionId);
    }
  }, []);

  const ensureAppViewSession = useCallback((appView: 'vantage' | 'elxr', activate = true) => {
    const store = useSessions.getState();
    const desktopActiveId = store.activeId;
    const existing = [...store.sessions]
      .filter((s) => s.appView === appView && !s.isArchived)
      .sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0))[0];
    const workspaceDir = resolveAppViewWorkspace(appView, store.sessions, existing);
    const title = appView === 'vantage' ? 'VANTAGE' : 'ELXR';
    const system = appView === 'vantage' ? VANTAGE_AGENT_SYSTEM_PROMPT : ELXR_AGENT_SYSTEM_PROMPT;
    if (existing) {
      const patch: any = {};
      if (!existing.workspaceDir) patch.workspaceDir = workspaceDir;
      if (!existing.cwd) patch.cwd = workspaceDir;
      if (!existing.originCwd) patch.originCwd = workspaceDir;
      if (existing.system !== system) patch.system = system;
      if (existing.title !== title) { patch.title = title; patch.titleSource = 'manual'; }
      if (Object.keys(patch).length) store.updateSession(existing.id, patch);
      if (activate) store.setActive(existing.id);
      return existing.id;
    }
    const created = appView === 'vantage'
      ? store.newSession(undefined, {
        appView: 'vantage',
        title,
        titleSource: 'manual',
        cwd: workspaceDir,
        originCwd: workspaceDir,
        workspaceDir,
        system,
      })
                                                                                           
      : store.newSession(ELXR_DEFAULT_MODEL, {
        appView: 'elxr',
        title,
        titleSource: 'manual',
        cwd: workspaceDir,
        originCwd: workspaceDir,
        workspaceDir,
        system,
        model: ELXR_DEFAULT_MODEL,
        provider: 'claude',
      });
    if (!activate) restoreDesktopSessionFocus(desktopActiveId);
    return created.id;
  }, [restoreDesktopSessionFocus]);

  const openAppView = useCallback(
    (appView: 'vantage' | 'elxr') => {
      ensureAppViewSession(appView);
    },
    [ensureAppViewSession],
  );

                                                                              
                                                                                
                                                                                  
                                                                                 
                                                          


                                                                            
                                                                                   
                                                                                    
                                                                                  
                                                                                
                                                                           
                                                                                  
  const openDashboard = useCallback(async (id: string, name?: string) => {
    if (!id) return;
                                                                                  
    let workspaceDir = '';
    let resolvedName = name || '';
    try {
      const res = await window.api.dashboards.list();
      const d = (res?.dashboards || []).find((x) => x.id === id);
      if (d) { workspaceDir = d.workspaceDir; resolvedName = resolvedName || d.name; }
    } catch {                    }
    if (!workspaceDir) return;
    const store = useSessions.getState();
    const norm = (p?: string | null) => (p || '').replace(/[\\/]+$/, '').toLowerCase();
                                                                              
                                                                                 
    const existing = [...store.sessions]
      .filter((s) => s.appView === 'dashboard' && !s.isArchived && ((s as any).dashboardId === id || (!(s as any).dashboardId && norm(s.workspaceDir) === norm(workspaceDir))))
      .sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0))[0];
    const title = (resolvedName || workspaceDir.split(/[\\/]/).filter(Boolean).pop() || 'Dashboard').slice(0, 60);
    if (existing) {
      const patch: any = {};
      if (existing.title !== title) { patch.title = title; patch.titleSource = 'manual'; }
      if ((existing as any).dashboardId !== id) patch.dashboardId = id;
      if (Object.keys(patch).length) store.updateSession(existing.id, patch);
      store.setActive(existing.id);
      return existing.id;
    }
    const created = store.newSession(undefined, {
      appView: 'dashboard',
      dashboardId: id,
      title, titleSource: 'manual',
      cwd: workspaceDir, originCwd: workspaceDir, workspaceDir,
    } as any);
    return created.id;
  }, []);

                                                                               
                                                                                   
                                                                                   
                                                                             
  const ensureGrokSession = useCallback(() => {
    const store = useSessions.getState();
    const existing = [...store.sessions]
      .filter((s) => !s.isArchived && !s.appView && typeof s.system === 'string' && s.system.startsWith(GROK_AGENT_MARKER))
      .sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0))[0];
    if (existing) {
      if (existing.system !== GROK_AGENT_SYSTEM_PROMPT) store.updateSession(existing.id, { system: GROK_AGENT_SYSTEM_PROMPT });
      store.setActive(existing.id);
      return existing.id;
    }
                                                                                     
    const cur = store.sessions.find((s) => s.id === store.activeId);
    const reuse = !!cur && !cur.appView && (cur.messages?.length ?? 0) === 0 && !cur.system?.startsWith(GROK_AGENT_MARKER);
    if (reuse && cur) {
      store.updateSession(cur.id, { title: 'Grok', titleSource: 'manual', system: GROK_AGENT_SYSTEM_PROMPT });
      store.setActive(cur.id);
      return cur.id;
    }
    const created = store.newSession(undefined, {
      title: 'Grok',
      titleSource: 'manual',
      system: GROK_AGENT_SYSTEM_PROMPT,
    });
    return created.id;
  }, []);

  const [userBinds, setUserBinds] = useState<Record<string, string>>({});
                                                                              
                                                                                 
                                                                                    
  const activeAppView = useMemo(
    () => sessions.find((s) => s.id === activeId)?.appView,
    [sessions, activeId],
  );
                                                                                
                                                                           
  const activeAppViewWorkspace = useMemo(
    () => sessions.find((s) => s.id === activeId)?.workspaceDir,
    [sessions, activeId],
  );
                                                                          
  const activeAppViewDashboardId = useMemo(
    () => sessions.find((s) => s.id === activeId)?.dashboardId,
    [sessions, activeId],
  );
  const appViewLabel = useMemo(() => {
    if (activeAppView === 'vantage') return 'VANTAGE';
    if (activeAppView === 'elxr') return 'ELXR';
    return sessions.find((s) => s.id === activeId)?.title || 'Dashboard';
  }, [activeAppView, sessions, activeId]);
  const hSplit = layout.hSplit;
  const vSplit = layout.vSplit;
  const setHSplit = (v: number) => setLayout({ hSplit: v });
  const setVSplit = (v: number) => setLayout({ vSplit: v });
  const containerRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);
  const focusChatRef = useRef<(() => void) | null>(null);

                                                                          
                                                                        
                                                                         
                                                                           
                                                             
    
                                                                          
                                                                            
                                                                            
                                                                             
                                                                           
                                                       
    
                                                             
                                                
                                                                            
                                                                          
  const [deckWidth, setDeckWidth] = useState<number | null>(null);
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
                                                                            
                                                                       
      if (w > 0) setDeckWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'function') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  const paneDeckSize: PaneDeckSize =
    deckWidth == null ? 'wide' : deckWidth < PANE_DECK_NARROW_PX ? 'narrow' : deckWidth < PANE_DECK_COMPACT_PX ? 'compact' : 'wide';
  const paneDeckNarrow = paneDeckSize === 'narrow';

                                                                             
                                                                       
                                                                         
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.paneDeck = paneDeckSize;
    return () => { delete root.dataset.paneDeck; };
  }, [paneDeckSize]);

                                                                              
                                                                              
                                                                         
  const [narrowFocusKind, setNarrowFocusKind] = useState<'browser' | 'code' | 'chat'>('chat');
  useEffect(() => {
    const onBrowser = () => setNarrowFocusKind('browser');
    const onCode = () => setNarrowFocusKind('code');
    const onChat = () => setNarrowFocusKind('chat');
    window.addEventListener('cab:focus-url-bar', onBrowser);
    window.addEventListener('cab:focus-editor', onCode);
    window.addEventListener('cab:focus-chat-input', onChat);
    return () => {
      window.removeEventListener('cab:focus-url-bar', onBrowser);
      window.removeEventListener('cab:focus-editor', onCode);
      window.removeEventListener('cab:focus-chat-input', onChat);
    };
  }, []);
  const { toast } = useToast();
  const closeOnboardingTour = useCallback(() => {
    const wasAutoOpen = onboardingAutoOpenRef.current;
    onboardingAutoOpenRef.current = false;
    const persisted = markOnboardingTourDismissed();
    setOnboardingOpen(false);
    if (!persisted) {
      toast({
        title: 'Tour dismissed for this window',
        body: 'localStorage is unavailable, so the tour may appear again next launch.',
        tone: 'warn',
      });
    }
    if (wasAutoOpen && !apiKey && !auth.signedIn) {
      setSettingsPageTab('account');
      setSettingsPageOpen(true);
    }
  }, [apiKey, auth.signedIn, toast]);

  useEffect(() => {
    const loadBarrier = Promise.resolve(load()).then(() => undefined);
    storeLoadBarrierRef.current = loadBarrier;
    void loadBarrier.catch(() => {});
    applyStoredTheme();
    window.api.keybindings.get().then((r) => setUserBinds(r.binds || {}));
  }, [load]);

  // Durable parent-continuation delivery.                                       
                                                                                   
                                                                                    
                                                                                      
                                                                      
                                                           
  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    let draining = false;
    let pullAll = false;
    let retryTimer: number | null = null;
    let wakeDebounceTimer: number | null = null;
    const pendingSessionIds = new Set<string>();
                                                                               
                                                                        
    const awaitingIdleWakeJobs = pendingIdleWakeJobsRef.current;
                                                                          
                                                                               
                                                                              
                                                                              
                                                            
    const IDLE_WAKE_JOB_TTL_MS = 5 * 60_000;
    const idleWakeJobFirstSeen = new Map<string, number>();
    const idleWakeKey = (sessionId: string, jobId: string) => `${sessionId}\u0000${jobId}`;
    const pruneExpiredIdleWakeJobs = () => {
      const now = Date.now();
      for (const [sessionId, jobs] of awaitingIdleWakeJobs) {
        for (const jobId of jobs) {
          const key = idleWakeKey(sessionId, jobId);
          const firstSeen = idleWakeJobFirstSeen.get(key);
          if (firstSeen == null) idleWakeJobFirstSeen.set(key, now);
          else if (now - firstSeen > IDLE_WAKE_JOB_TTL_MS) {
            jobs.delete(jobId);
            idleWakeJobFirstSeen.delete(key);
          }
        }
        if (jobs.size === 0) awaitingIdleWakeJobs.delete(sessionId);
      }
                                                                          
      for (const key of idleWakeJobFirstSeen.keys()) {
        const sep = key.indexOf('\u0000');
        const sessionId = key.slice(0, sep);
        const jobId = key.slice(sep + 1);
        if (!awaitingIdleWakeJobs.get(sessionId)?.has(jobId)) idleWakeJobFirstSeen.delete(key);
      }
    };

    const enqueueDrain = (sessionId?: string) => {
      if (sessionId) pendingSessionIds.add(sessionId);
      else pullAll = true;
    };

    const scheduleRetry = () => {
      if (cancelled || retryTimer != null) return;
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        void drainContinuationReceipts();
      }, 5_000);
    };

    const drainContinuationReceipts = async () => {
      if (cancelled || draining) return;
      const requestedAll = pullAll;
      pullAll = false;
      const sessionIds = requestedAll
        ? useSessions.getState().sessions.map((session) => session.id)
        : Array.from(pendingSessionIds);
      pendingSessionIds.clear();
      if (!sessionIds.length) return;

      draining = true;
      let failed = false;
      try {
        const receipts = await window.api.claude.pullContinuationReceipts(sessionIds);
        const appendReceipts: typeof receipts = [];
        for (const receipt of receipts) {
          if (cancelled || !receipt?.receiptId) break;
          if (receipt.disposition === 'no-bubble') {
            if (receipt.parent?.kind === 'session' && receipt.parent.sessionId && receipt.messageId) {
              const reconciled = reconcileContinuationReceiptMessage(receipt.parent.sessionId, receipt.messageId, '');
              if (reconciled) {
                const persisted = await forcePersistNow();
                if (!persisted) {
                  failed = true;
                  continue;
                }
              }
            }
            const ack = await window.api.claude.ackContinuationReceipt(receipt.receiptId);
            if (!ack?.ok) failed = true;
            else markIdleWakeReceiptAcked(receipt);
            continue;
          }
          if (receipt.parent?.kind !== 'session' || !receipt.parent.sessionId || !receipt.text) continue;
          const finalContent = receipt.text.trim();
          useSessions.getState().addMessageIdempotent(receipt.parent.sessionId, {
            id: continuationWakeMarkerId(receipt.messageId),
            role: 'user',
            content: AUTO_WAKE_MARKER_TEXT,
            ts: Math.max(0, (receipt.createdAt || Date.now()) - 1),
            wakeMarker: true,
          });
          useSessions.getState().addMessageIdempotent(receipt.parent.sessionId, {
            id: receipt.messageId,
            role: 'assistant',
            content: finalContent,
            ts: receipt.createdAt || Date.now(),
            autoContinued: true,
          });
          reconcileContinuationReceiptMessage(receipt.parent.sessionId, receipt.messageId, finalContent);
                                                                          
                                                                            
                                                                              
          appendReceipts.push(receipt);
        }
        if (appendReceipts.length) {
          const persisted = await forcePersistNow();
          if (persisted) {
            for (const receipt of appendReceipts) {
              if (cancelled) break;
              const ack = await window.api.claude.ackContinuationReceipt(receipt.receiptId);
              if (!ack?.ok) failed = true;
              else markIdleWakeReceiptAcked(receipt);
            }
          } else {
            failed = true;
          }
        }
      } catch {
                                                                              
        failed = true;
      } finally {
        draining = false;
        if (cancelled) return;
        pruneExpiredIdleWakeJobs();
        if (failed) {
          if (requestedAll) pullAll = true;
          else for (const sessionId of sessionIds) pendingSessionIds.add(sessionId);
          scheduleRetry();
        } else if (pullAll || pendingSessionIds.size > 0) {
                                                                          
          void drainContinuationReceipts();
        } else if (awaitingIdleWakeJobs.size > 0) {
          // A worker-finished event can beat main                            
                                                                                
                                                                   
          for (const sessionId of awaitingIdleWakeJobs.keys()) pendingSessionIds.add(sessionId);
          scheduleRetry();
        }
      }
    };

    const markIdleWakeReceiptAcked = (receipt: {
      parent?: { kind?: string; sessionId?: string };
      sourceEventIds?: string[];
    }) => {
      const sessionId = receipt.parent?.kind === 'session' ? receipt.parent.sessionId : undefined;
      if (!sessionId) return;
      const awaitingJobs = awaitingIdleWakeJobs.get(sessionId);
      if (!awaitingJobs) return;
      const sourceEventIds = Array.isArray(receipt.sourceEventIds) ? receipt.sourceEventIds : [];
      if (!sourceEventIds.length) {
                                                                                  
                                                                            
        awaitingIdleWakeJobs.delete(sessionId);
        return;
      }
      for (const jobId of awaitingJobs) {
        if (sourceEventIds.some((eventId) => eventId === jobId || eventId.startsWith(`${jobId}:`))) {
          awaitingJobs.delete(jobId);
        }
      }
      if (awaitingJobs.size === 0) awaitingIdleWakeJobs.delete(sessionId);
    };

    const onNudge = (event: Event) => {
      const sessionId = (event as CustomEvent<{ sessionId?: string }>).detail?.sessionId;
      enqueueDrain(sessionId);
      void drainContinuationReceipts();
    };
    const onWorkerFinished = (event: Event) => {
      const detail = (event as CustomEvent<{
        sessionId?: string | null;
        jobId?: string;
        status?: 'done' | 'error';
        delivered?: boolean;
      }>).detail;
      const sessionId = typeof detail?.sessionId === 'string' ? detail.sessionId.trim() : '';
      const jobId = typeof detail?.jobId === 'string' ? detail.jobId.trim() : '';
      if (!sessionId || !jobId) return;
      if (sessionHasLiveTurn(sessionId)) return;
                                                                              
                                                                                 
                                                                                    
      if (detail?.status !== 'done' || detail.delivered === true) return;
      const awaitingJobs = awaitingIdleWakeJobs.get(sessionId) || new Set<string>();
      awaitingJobs.add(jobId);
      awaitingIdleWakeJobs.set(sessionId, awaitingJobs);
      const wakeKey = idleWakeKey(sessionId, jobId);
      if (!idleWakeJobFirstSeen.has(wakeKey)) idleWakeJobFirstSeen.set(wakeKey, Date.now());
      enqueueDrain(sessionId);
      if (wakeDebounceTimer == null) {
                                                                         
        wakeDebounceTimer = window.setTimeout(() => {
          wakeDebounceTimer = null;
          void drainContinuationReceipts();
        }, 180);
      }
    };
    window.addEventListener('cab:continuation-receipt-nudge', onNudge);
    window.addEventListener('cab:continuation-worker-finished', onWorkerFinished);
    enqueueDrain();
    void drainContinuationReceipts();
    return () => {
      cancelled = true;
      if (retryTimer != null) window.clearTimeout(retryTimer);
      if (wakeDebounceTimer != null) window.clearTimeout(wakeDebounceTimer);
      window.removeEventListener('cab:continuation-receipt-nudge', onNudge);
      window.removeEventListener('cab:continuation-worker-finished', onWorkerFinished);
    };
  }, [loaded]);

                                                                            
                                                           
  useEffect(() => {
    const seenLive = new Set<string>();
    const offUpdate = window.api.remoteControl.onUpdate((info: any) => {
      const m = info?.payload;
      if (!m) return;
      if (m.status === 'live' && m.sessionUrl && !seenLive.has(m.id)) {
        seenLive.add(m.id);
        void copyText(m.sessionUrl).then((copied) => {
          toast({
            title: copied ? 'Remote-control live (URL copied)' : 'Remote-control live (copy failed)',
            body: m.sessionUrl,
            tone: copied ? 'success' : 'error',
            ttl: 12000,
          });
        });
      } else if (m.status === 'error') {
        toast({ body: `Remote-control error: ${m.error || 'unknown'}`, tone: 'error' });
      }
    });
    const offExit = window.api.remoteControl.onExit((info: any) => {
      const code = info?.payload?.code;
      toast({
        body: `Remote-control ${info?.sessionId} exited${code != null ? ` (code ${code})` : ''}`,
        tone: 'info',
      });
    });
    return () => {
      offUpdate();
      offExit();
    };
  }, [toast]);

                                                                               
                                                                           
                                                              
  useEffect(() => {
    const off = window.api.workflow?.onSubagentDone?.((info: any) => {
      if (!info) return;
                                                                                   
                                                                                 
                                                                                
      if (info.status === 'done' && info.delivered !== true && info.sessionId && info.jobId) {
        const sessionId = String(info.sessionId).trim();
        const jobId = String(info.jobId).trim();
        if (sessionId && jobId && !sessionHasLiveTurn(sessionId)) {
          const awaitingJobs = pendingIdleWakeJobsRef.current.get(sessionId) || new Set<string>();
          awaitingJobs.add(jobId);
          pendingIdleWakeJobsRef.current.set(sessionId, awaitingJobs);
          window.dispatchEvent(new CustomEvent('cab:continuation-worker-finished', {
            detail: {
              sessionId: info.sessionId,
              jobId: info.jobId,
              status: info.status,
              delivered: info.delivered,
            },
          }));
        }
      }
      const title = info.title || 'sub-agent';
      if (info.status === 'error') {
        toast({ title: `Agent failed: ${title}`, body: info.resultPreview || '', tone: 'error', ttl: 8000 });
      } else {
        toast({
          title: `Agent finished: ${title}`,
          body: (info.delivered ? 'Result delivered to the session. ' : '') + (info.resultPreview || ''),
          tone: 'success',
          ttl: 7000,
        });
      }
    });
    return () => { try { off && off(); } catch {} };
  }, [toast]);

                                                                            
                                                                               
                                
  useEffect(() => {
    const onOpenWorkflow = () => {
      wfAutoDismissedRef.current = false;
      setWorkflowOpen(true);
    };
    window.addEventListener('cab:open-workflow', onOpenWorkflow as EventListener);
    return () => window.removeEventListener('cab:open-workflow', onOpenWorkflow as EventListener);
  }, []);

                                                                               
                                                                             
  useEffect(() => {
    const onOpenTerminal = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string } | string>).detail;
      const id = typeof detail === 'string' ? detail : detail?.id;
      setTerminalRequestedId(typeof id === 'string' && id ? id : null);
      setTerminalOpen(true);
    };
    window.addEventListener('cab:open-terminal', onOpenTerminal as EventListener);
    return () => window.removeEventListener('cab:open-terminal', onOpenTerminal as EventListener);
  }, []);

                                                                             
                                                                              
                                                                             
                                                                        
                                                                              
                                                                 
  const audioToastedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const offs: Array<() => void> = [];
    try {
      const off = window.api.activity?.onUnmanagedWarning?.((w) => {
        if (!w) return;
        toast({
          title: 'Unmanaged provider worker',
          body: `${w.provider ? providerLabel(providerForModel(w.provider)) + ': ' : ''}${w.label || 'unattributed activity'}${w.detail ? ' - ' + w.detail : ''} (see Activity)`,
          tone: 'warn',
          ttl: 9000,
        });
      });
      if (off) offs.push(off);
    } catch {                     }
    try {
      const off = window.api.activity?.onBrowserTargets?.((targets) => {
        const snapshot = Array.isArray(targets) ? targets : [];
        const newlyAudible = reconcileAudioToastState(audioToastedRef.current, snapshot);
        for (const t of snapshot) {
          if (!t?.targetId || t.kind === 'visible' || !newlyAudible.has(t.targetId)) continue;
          let host = t.url || '';
          try { host = new URL(t.url).host || t.url; } catch {                }
          toast({
            title: 'Hidden agent page is playing audio',
            body: `${host}${t.ownerLabel ? ' (' + t.ownerLabel + ')' : ''} - open Activity to mute or close it.`,
            tone: 'warn',
            ttl: 9000,
          });
        }
      });
      if (off) offs.push(off);
    } catch {                     }
    return () => { for (const off of offs) { try { off(); } catch {} } };
  }, [toast]);

  useEffect(() => {
    function onChange() {
      window.api.keybindings.get().then((r) => setUserBinds(r.binds || {}));
    }
    window.addEventListener('cab:keybindings-changed', onChange);
    return () => window.removeEventListener('cab:keybindings-changed', onChange);
  }, []);

                                                                   
                                                                       
                                                                          
                                                                        
                                                                              
                                                                            
  useEffect(() => {
    let alive = true;
    const upsert = (row: ElxrApprovalRow | null | undefined) => {
      if (!row?.id || row.status === 'approved' || row.status === 'rejected') return;
      setPendingApprovals((cur) => {
        const next = cur.filter((r) => r.id !== row.id);
        next.push(row);
        next.sort((a, b) => (b.created || 0) - (a.created || 0));
        return next;
      });
    };
    const drop = (id: string | undefined) => {
      if (!id) return;
      setPendingApprovals((cur) => (cur.some((r) => r.id === id) ? cur.filter((r) => r.id !== id) : cur));
    };
    window.api.elxr
      ?.panel?.()
      .then((data: { approvals?: ElxrApprovalRow[] } | null) => {
        if (!alive) return;
        const rows = (data?.approvals || []).filter((r) => r && r.status === 'pending');
        setPendingApprovals(rows.slice().sort((a, b) => (b.created || 0) - (a.created || 0)));
      })
      .catch(() => {});
    const onNew = (e: Event) => upsert((e as CustomEvent).detail as ElxrApprovalRow);
    const onResolved = (e: Event) => drop(((e as CustomEvent).detail as { id?: string } | null)?.id);
    window.addEventListener('elxr:approval-new', onNew);
    window.addEventListener('elxr:approval-resolved', onResolved);
    return () => {
      alive = false;
      window.removeEventListener('elxr:approval-new', onNew);
      window.removeEventListener('elxr:approval-resolved', onResolved);
    };
  }, []);

                                                                                 
                                  
  useEffect(() => {
                                                                             
                                                         
    const onCapture = (e: Event) => setNetCaptureOn(!!(e as CustomEvent).detail);

                                                                              
                                                                               
                                                       
    const onGithub = (e: Event) => {
      const login = ((e as CustomEvent).detail as { login?: string } | null)?.login;
      window.api.github
        .status()
        .then((s) => {
          toast({
            title: 'GitHub connected',
            body: `Signed in as ${s?.active?.login || login || 'your account'}${
              s?.count && s.count > 1 ? ` (${s.count} accounts linked)` : ''
            }.`,
            tone: 'success',
          });
        })
        .catch(() => {
          toast({ title: 'GitHub connected', body: `Signed in as ${login || 'your account'}.`, tone: 'success' });
        });
    };

    window.addEventListener('browser:net-capture-changed', onCapture);
    window.addEventListener('github:signedIn', onGithub);
    return () => {
      window.removeEventListener('browser:net-capture-changed', onCapture);
      window.removeEventListener('github:signedIn', onGithub);
    };
  }, [toast]);

                                                                                     
  useEffect(() => {
    const offOpen = window.api.agent.onOpenFile((info) => {
                                                                             
                                                                          
                                                                            
                                                                              
                                               
      window.dispatchEvent(
        new CustomEvent('cab:agent-open-file', {
          detail: { path: info?.path, sessionId: info?.sessionId },
        }),
      );
    });
    const offWs = window.api.agent.onSetWorkspace((info) => {
      if (!info.sessionId) return;
      useSessions.getState().updateSession(info.sessionId, { workspaceDir: info.path });
    });
                                                                           
                                                                             
                                                                              
    const offResumed = window.api.claude.onResumedTurn(async ({
      sessionId,
      requestId,
      phase,
      receiptId,
      text,
      error,
      data,
      ts: eventTs,
    }) => {
      const ts = Number.isFinite(eventTs) ? eventTs : Date.now();
      if (!sessionId || !requestId || !phase) return;
      const state = useSessions.getState();
      const target = state.sessions.find((session) => session.id === sessionId);
      if (!target) return;

      if (phase === 'start') {
                                                                               
                                                                                
        clearSupersededContinuationFailures(sessionId, requestId);
        state.addMessageIdempotent(sessionId, {
          id: continuationWakeMarkerId(requestId),
          role: 'user',
          content: AUTO_WAKE_MARKER_TEXT,
          ts: Math.max(0, ts - 1),
          wakeMarker: true,
        });
        state.addMessageIdempotent(sessionId, {
          id: requestId,
          role: 'assistant',
          content: '',
          ts,
          streaming: true,
          autoContinued: true,
          model: target.model,
          provider: target.provider || providerForModel(target.model),
          effort: target.effort,
          streamRoundBase: {
            v: 2,
            epoch: 0,
            contentLength: 0,
            thinkingLength: 0,
            toolCallCount: 0,
          },
        });
        const current = useSessions.getState().sessions
          .find((session) => session.id === sessionId)?.messages
          .find((message) => message.id === requestId);
                                                                          
        if (current && !current.streaming && (current.content || current.error)) return;
        streamManager.register(sessionId, requestId, () => {
          const live = useSessions.getState();
          const message = live.sessions
            .find((session) => session.id === sessionId)?.messages
            .find((candidate) => candidate.id === requestId);
          if (message?.streaming) live.finalizeMessage(sessionId, requestId);
          live.setStreaming(sessionId, false);
          streamManager.unregister(sessionId, requestId);
        });
        state.setStreaming(sessionId, true);
      } else if (phase === 'thinking') {
        const thinkingText = typeof text === 'string' ? text : '';
        state.appendThinking(sessionId, requestId, thinkingText);
      } else if (phase === 'tool_use') {
        const id = typeof data?.id === 'string' ? data.id : '';
        const name = typeof data?.name === 'string' && data.name ? data.name : 'tool';
        if (id) {
          state.upsertToolCall(sessionId, requestId, {
            id,
            name,
            input: data?.input,
            inProgress: true,
          });
        }
      } else if (phase === 'tool_result') {
        const id = typeof data?.id === 'string' ? data.id : '';
        const name = typeof data?.name === 'string' && data.name ? data.name : 'tool';
        let result = '';
        try {
          result = typeof data?.result === 'string'
            ? data.result
            : JSON.stringify(data?.result ?? '');
        } catch {
          result = String(data?.result ?? '');
        }
        if (id) {
          await state.checkpointToolResult(sessionId, requestId, requestId, {
            id,
            name,
            result,
            inProgress: false,
          });
        }
      } else if (phase === 'reset') {
        const resetBaseline = {
          content: String((data as any)?.baseline ?? ''),
          thinking: String((data as any)?.thinkingBaseline ?? ''),
          hadThinking: (data as any)?.hadThinkingBaseline === true,
          thinkingStartedAt: typeof (data as any)?.thinkingStartedAtBaseline === 'number'
            ? (data as any).thinkingStartedAtBaseline
            : undefined,
          thinkingMs: typeof (data as any)?.thinkingMsBaseline === 'number'
            ? (data as any).thinkingMsBaseline
            : undefined,
        };
        await state.resetMessageStream(sessionId, requestId, resetBaseline);
      } else if (phase === 'done') {
        const receiptText = typeof text === 'string' ? text.trim() : '';
        const finalContent = receiptText;
        if (!finalContent) {
          reconcileContinuationReceiptMessage(sessionId, requestId, '');
        } else {
          const current = state.sessions
            .find((session) => session.id === sessionId)?.messages
            .find((message) => message.id === requestId);
          if (!current || current.streaming || current.content !== finalContent || current.error) {
            state.finalizeMessage(sessionId, requestId, {
              content: finalContent,
              error: undefined,
              autoContinued: true,
            });
          }
        }
        state.setStreaming(sessionId, false);
        streamManager.unregister(sessionId, requestId);
        window.dispatchEvent(new CustomEvent('cab:continuation-receipt-nudge', {
          detail: { sessionId, receiptId },
        }));
      } else if (phase === 'error') {
        const message = formatResumedTurnFailure(error).trim();
        reconcileContinuationAttemptError(sessionId, requestId, message);
      }
    });
    const offBehaviorEpoch = window.api.claude.onBehaviorEpoch(({ sessionId, epoch }) => {
      if (!sessionId || !Number.isFinite(epoch)) return;
      const state = useSessions.getState();
      const target = state.sessions.find((s) => s.id === sessionId);
      if (!target || target.behaviorEpoch === epoch) return;
      state.updateSession(sessionId, { behaviorEpoch: epoch });
    });
    return () => {
      offOpen();
      offWs();
      offResumed();
      offBehaviorEpoch();
    };
  }, []);

  useEffect(() => {
    function onShowAgentEditDiff(e: Event) {
      setAgentEditDiff((e as CustomEvent<AgentEditDiffRequest>).detail);
    }
    window.addEventListener('cab:show-agent-edit-diff', onShowAgentEditDiff as any);
    return () => window.removeEventListener('cab:show-agent-edit-diff', onShowAgentEditDiff as any);
  }, []);

                                                                                  
                                                                              
                                                                                 
                                                                                    
                                                                                      
                                                                               
                                                                           
  useEffect(() => {
    let highestQueuedRev = 0;
    let processedRev = 0;
    let disposed = false;
    let syncChain: Promise<void> = storeLoadBarrierRef.current.catch(() => {});
    const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const fetchChanged = async (
      ids: string[],
      forceFull: boolean,
    ): Promise<{ sessions: any[]; full: boolean } | null> => {
      let attempt = 0;
      while (!disposed) {
        if (!forceFull && ids.length) {
          try {
            const result = await window.api.store.getSessions(ids);
            return { sessions: (result && result.sessions) || [], full: false };
          } catch {                                                             }
        }
        try {
          const result = await window.api.store.get();
          return { sessions: (result && result.sessions) || [], full: true };
        } catch { /* retry below without advancing the accepted revision */ }
        attempt += 1;
        await pause(Math.min(2_000, 50 * (2 ** Math.min(attempt, 5))));
      }
      return null;
    };
    const off = window.api.store.onSessionsChanged((info: any) => {
      if (
        !info
        || typeof info.rev !== 'number'
        || info.rev <= highestQueuedRev
        || info.rev <= processedRev
      ) return;
      highestQueuedRev = info.rev;
                                                                            
                                                                                  
      syncChain = syncChain.then(async () => {
        if (disposed) return;
        const ids: string[] = Array.isArray(info.ids) ? info.ids : [];
        const removedIds: string[] = Array.isArray(info.removedIds) ? info.removedIds : [];
        let allDirty = info.allDirty === true;
        if (!ids.length && !removedIds.length && !allDirty) {
          processedRev = Math.max(processedRev, info.rev);
          return;
        }
        let changed: any[] = [];
        if (ids.length || allDirty) {
          const fetched = await fetchChanged(ids, allDirty && !ids.length);
          if (!fetched || disposed) return;
          changed = fetched.sessions;
          allDirty = allDirty || fetched.full;
        }
        if (disposed) return;
        const reconciliationIds = new Set<string>();
        const supersededLocalStreams = new Set<string>();
        useSessions.setState((s) => {
          const changedById = new Map<string, any>(changed.map((x: any) => [x.id, x]));
          const removedSet = new Set(removedIds);
          const next: any[] = [];
          const kept = new Set<string>();
          const localById = new Map(s.sessions.map((session) => [session.id, session]));
          const mergeOne = (cur: any, inc: any) => {
            const localStreaming = !!(s.streamingSessions && s.streamingSessions[cur.id])
              || streamManager.isActive(cur.id);
            if (
              localStreaming
              && Number(inc.lastActivityAt || 0) > Number(cur.lastActivityAt || 0)
            ) supersededLocalStreams.add(cur.id);
            const merged = mergePeerSessionState(cur, inc, localStreaming);
            if (merged.writebackNeeded) reconciliationIds.add(cur.id);
            return merged.session;
          };
          for (const removedId of removedSet) {
            if (s.streamingSessions?.[removedId] || streamManager.isActive(removedId)) {
              supersededLocalStreams.add(removedId);
            }
          }
                                                                             
                                                                                   
                                                                               
          if (allDirty) {
            for (const inc of changed) {
              if (removedSet.has(inc.id) || kept.has(inc.id)) continue;
              kept.add(inc.id);
              const cur = localById.get(inc.id);
              next.push(cur ? mergeOne(cur, inc) : inc);
            }
            for (const cur of s.sessions) {
              if (removedSet.has(cur.id) || kept.has(cur.id)) continue;
              kept.add(cur.id);
              next.push(cur);
              reconciliationIds.add(cur.id);
            }
          } else for (const cur of s.sessions) {
            if (removedSet.has(cur.id)) continue;                     
            const inc = changedById.get(cur.id);
            if (inc) {
              kept.add(cur.id);
                                                                                    
                                                                                    
                                                                                        
                                                                                      
                                                                                        
                                                                                         
                                                                                    
                                                                                         
              next.push(mergeOne(cur, inc));
                                                                                
                                                                                  
                                                                               
            } else {
              next.push(cur);                                                         
            }
          }
          for (const inc of changed) if (!kept.has(inc.id) && !removedSet.has(inc.id)) next.push(inc);                   
          const stillExists = next.some((x) => x.id === s.activeId);
          return {
            sessions: next,
            activeId: stillExists ? s.activeId : next.find((x) => !x.isArchived)?.id || next[0]?.id || null,
          };
        });
                                                                                 
                                                                                       
                                                                                    
        for (const id of supersededLocalStreams) void queueDrain.supersedeLocalStream(id);
        if (reconciliationIds.size) {
          const state = useSessions.getState();
          for (const id of reconciliationIds) void state.persist(id);
                                                                                 
                                                                        
          void forcePersistNow(reconciliationIds.values().next().value as string);
        }
        processedRev = Math.max(processedRev, info.rev);
      }).catch(() => {});
    });
    return () => {
      disposed = true;
      off();
    };
  }, []);

  useEffect(() => {
                                                                           
                                                                            
                                                                          
                                                                       
                                                                   
    if (!loaded) return;
    if (sessions.length !== 0) return;
    try {
      const hadSessions = localStorage.getItem('cab_hadSessions') === '1';
      if (hadSessions) return;                                  
    } catch {}
    newSession();
    try { localStorage.setItem('cab_hadSessions', '1'); } catch (e) {
                                                                               
                                                                           
      if (e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22)) {
        toast({ title: 'Storage full', body: 'Browser localStorage quota exceeded. Some preferences may not persist.', tone: 'warn' });
      }
    }
  }, [loaded, sessions.length]);

                                                     
  useEffect(() => {
    if (sessions.length > 0) {
      try { localStorage.setItem('cab_hadSessions', '1'); } catch (e) {
        if (e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22)) {
          toast({ title: 'Storage full', body: 'localStorage quota exceeded.', tone: 'warn' });
        }
      }
    }
  }, [sessions.length]);

                                                                             
                                       
  useEffect(() => {
    if (!loaded) return;
    let cancelled = false;
    (async () => {
      const settings = await window.api.settings.get();
      const days = Number((settings as any).autoArchiveDays ?? 30);
      if (cancelled || days <= 0) return;
      const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
      const state = useSessions.getState();
      const stale = state.sessions.filter(
        (s) => !s.isArchived && !s.pinned && (s.lastActivityAt || 0) < cutoff,
      );
      for (const s of stale) state.archiveSession(s.id, true);
                                                                                         
                                                                                
      const s2 = useSessions.getState();
      const now = Date.now();
      const EMPTY_PRUNE_GRACE_MS = 10 * 60 * 1000;
      const emptyUnused = s2.sessions.filter(
        (x) => !x.isArchived && !x.pinned && x.id !== s2.activeId
          && (x.messages?.length ?? 0) === 0
          && x.titleSource === 'auto'
          && (now - (x.lastActivityAt || x.createdAt || 0)) > EMPTY_PRUNE_GRACE_MS,
      );
      const liveCount = s2.sessions.filter((x) => !x.isArchived).length;
      for (const x of emptyUnused.slice(0, Math.max(0, liveCount - 1))) s2.deleteSession(x.id);
    })();
    return () => {
      cancelled = true;
    };
  }, [loaded]);

  useEffect(() => {
    if (!loaded || onboardingCheckedRef.current) return;
    onboardingCheckedRef.current = true;
    if (!hasDismissedOnboardingTour()) {
      onboardingAutoOpenRef.current = true;
      setOnboardingOpen(true);
      return;
    }
    if (!apiKey && !auth.signedIn) {
      setSettingsPageTab('account');
      setSettingsPageOpen(true);
    }
  }, [loaded, apiKey, auth.signedIn]);

  useEffect(() => {
    const openMap: Record<string, () => void> = {
      apps: () => setAppsOpen(true),
      layout: () => {
        setSettingsPageTab('layout');
        setSettingsPageOpen(true);
      },
      profile: () => setProfileOpen(true),
      routines: () => setRoutinesOpen(true),
      workflow: () => { wfAutoDismissedRef.current = false; setWorkflowOpen(true); },
                                                                          
                                                                      
      missionControl: () => { void window.api.window.openMissionControlWindow(); },
      'mission-control': () => { void window.api.window.openMissionControlWindow(); },
      persona: () => setPersonaOpen(true),
      skills: () => setSkillsOpen(true),
      plugins: () => setPluginsOpen(true),
      git: () => setGitOpen(true),
      terminal: () => { setTerminalRequestedId(null); setTerminalOpen(true); },
      memory: () => setMemoryOpen(true),
      theme: () => setThemeOpen(true),
      mcp: () => setMcpOpen(true),
      grok: () => ensureGrokSession(),
      create: () => setGrokStudioOpen(true),
      'grok-create': () => setGrokStudioOpen(true),
      'grok-voice': () => setGrokVoiceOpen(true),
      hooks: () => setHooksOpen(true),
      spaces: () => setSpacesOpen(true),
      history: () => setHistoryOpen(true),
      usage: () => setUsageOpen(true),
      orientation: () => setOrientationOpen(true),
      orient: () => setOrientationOpen(true),
      'tool-reliability': () => setToolReliabilityOpen(true),
      'tools-health': () => setToolReliabilityOpen(true),
      'task-graph': () => setTaskGraphOpen(true),
      graph: () => setTaskGraphOpen(true),
      'eval-harness': () => setEvalHarnessOpen(true),
      eval: () => setEvalHarnessOpen(true),
      'provider-router': () => setProviderRouterOpen(true),
      router: () => setProviderRouterOpen(true),
      settings: () => {
        setSettingsPageTab('general');
        setSettingsPageOpen(true);
      },
      about: () => setAboutOpen(true),
      help: () => setHelpOpen(true),
      checkpoints: () => setCheckpointsOpen(true),
      account: () => setAccountOpen(true),
      diff: () => setDiffOpen(true),
      trust: () => setTrustOpen(true),
      library: () => setLibraryOpen(true),
      customize: () => setCustomizeOpen(true),
      remote: () => setMobileServerOpen(true),
      'browser-history': () => setBrowserHistoryOpen(true),
      'browser-extensions': () => setBrowserExtsOpen(true),
      projects: () => setProjectsOpen(true),
      notifications: () => setNotificationsOpen(true),
      notes: () => setNotesOpen(true),
      bookmarks: () => setBookmarksOpen(true),
      elxr: () => setElxrOpen(true),
      'cookie-sync': () => setCookieSyncOpen(true),
      'email-config': () => setEmailConfigOpen(true),
      'bounty-platforms': () => setPlatformsOpen(true),
      'pair-phone': () => setPairPhoneOpen(true),
      keybindings: () => setKeybindingsOpen(true),
      'background-tasks': () => setBackgroundTasksOpen(true),
      'artifacts': () => setArtifactsOpen(true),
      'github': () => setGithubOpen(true),
      mobile: () => setMobileServerOpen(true),
      templates: () => setTemplatesOpen(true),
      collab: () => openCollabSession(),
      share: () => openCollabSession(),
      onboarding: () => {
        onboardingAutoOpenRef.current = false;
        setOnboardingOpen(true);
      },
    };
    function onOpenSettingsPage(e: Event) {
      const tab = (e as CustomEvent<SettingsTab>).detail;
      setSettingsPageTab(tab || 'general');
      setSettingsPageOpen(true);
    }
    window.addEventListener('cab:open-settings-page', onOpenSettingsPage as any);
    function onOpenCollab(e: Event) {
      const detail = (e as CustomEvent<{ sessionId?: string } | string>).detail;
      openCollabSession(typeof detail === 'string' ? detail : detail?.sessionId);
    }
    window.addEventListener('cab:open-collab-session', onOpenCollab as any);
                                                                                        
                                                                                           
                                                                                    
                                                                                   
    function onAppviewOpenBrowser(e: Event) {
      const detail = (e as CustomEvent<{ url?: string }>).detail;
      setAppViewBrowser(true);
      const url = detail?.url;
      if (url) {
        setTimeout(() => {
          try { window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: { url } })); } catch {}
        }, 140);
      }
    }
    window.addEventListener('cab:appview-open-browser', onAppviewOpenBrowser as any);

                                                                            
                                                                              
    const offDeepLink = window.api.deepLink.onUrl((rawUrl) => {
      try {
        const u = new URL(rawUrl);
        const path = u.host + u.pathname;
        const seg = path.split('/').filter(Boolean);
        const route = seg[0] || '';
        const arg = seg[1] || '';
                                       
        if (route === 'new' || route === 'new-conversation') {
          useSessions.getState().newSession();
          return;
        }
                                                       
        if (route === 'chat' || route === 'session') {
          if (arg) {
            const exists = useSessions.getState().sessions.find((s) => s.id === arg);
            if (exists) useSessions.getState().setActive(arg);
          }
          return;
        }
                                                                               
        if (route === 'settings' || route === 'admin-settings') {
          const tab = (u.searchParams.get('tab') || 'general') as any;
          setSettingsPageTab(tab);
          setSettingsPageOpen(true);
          return;
        }
                                                      
        if (route === 'customize') {
          window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'customize' }));
          return;
        }
                                                    
        if (route === 'code' || route === 'claude-code-desktop') {
          useSessions.getState().newSession();
          return;
        }
                                                               
        if (route === 'remote-control' || route === 'rc') {
          window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'mobile' }));
          return;
        }
                                                                             
                                                           
      } catch {
                                                                             
      }
    });

                                                                             
                                                                         
    const offNotes = window.api.sessionNotes.onUpdated(({ id, notes }) => {
      try {
        useSessions.getState().setSessionNotes(id, notes);
      } catch {}
    });
                                                                               
                                                                                
                                                                              
                                                                              
                              
    const offBgTabs = window.api.browserTabs.onBgTabs(({ sessionId, tabs: bgTabs }) => {
      try {
        const st = useSessions.getState();
        const session = st.sessions.find((s) => s.id === sessionId);
        if (!session) return;
                                                                       
                                                                             
                                                                            
        const snapshot = (bgTabs || []).filter((t) => /^https?:\/\//i.test(t.url));
        const existing = (session.previewTabs || []).slice();
        const existingOwners = (session.previewTabOwners || []).slice();
        while (existingOwners.length < existing.length) existingOwners.push(null);
                                                                           
                                                                           
                                                                             
                                      
        const nextTabs: string[] = [];
        const nextOwners: (string | null)[] = [];
        existing.forEach((u, i) => {
          if (!existingOwners[i]) {
            nextTabs.push(u);
            nextOwners.push(null);
          }
                                                                               
                                                                             
        });
        snapshot.forEach((t) => {
          if (nextTabs.indexOf(t.url) === -1) {
            nextTabs.push(t.url);
            nextOwners.push(t.openedByLabel || null);
          }
        });
                                                                             
                                                          
        const newPreviewUrl =
          session.previewUrl && nextTabs.indexOf(session.previewUrl) !== -1
            ? session.previewUrl
            : nextTabs[0] || '';
                                     
        const prevOwnersPadded = existingOwners.slice(0, existing.length);
        const sameTabs =
          nextTabs.length === existing.length && nextTabs.every((u, i) => u === existing[i]);
        const sameOwners =
          nextOwners.length === prevOwnersPadded.length &&
          nextOwners.every((o, i) => (o || null) === (prevOwnersPadded[i] || null));
        if (!sameTabs || !sameOwners || newPreviewUrl !== (session.previewUrl || '')) {
          st.updateSession(sessionId, {
            previewTabs: nextTabs,
            previewTabOwners: nextOwners,
            previewUrl: newPreviewUrl,
          });
        }
      } catch {}
    });
                                                                             
                                                                         
                                                                             
                                                                             
                                            
    const abortedTabRequests = new Set<string>();
    const offTabsAbort = window.api.browserTabs.onAbort(({ id }) => {
      if (!id) return;
      abortedTabRequests.add(id);
      while (abortedTabRequests.size > 64) {
        const oldest = abortedTabRequests.values().next().value;
        if (oldest === undefined) break;
        abortedTabRequests.delete(oldest);
      }
    });
    const offTabsRequest = window.api.browserTabs.onRequest((info) => {
                                                                                   
      if (info?.id && abortedTabRequests.delete(info.id)) return;
                                                                              
                                                                           
                                                 
      const targetId = (info as any).sessionId || useSessions.getState().activeId;
      const session = useSessions.getState().sessions.find((s) => s.id === targetId);
      if (!session) {
        window.api.browserTabs.sendResult(info.id, 'error: no matching session');
        return;
      }
      const tabs = (session.previewTabs || []).slice();
      if (info.op === 'browser_list_tabs') {
        window.api.browserTabs.sendResult(
          info.id,
          tabs.length === 0 ? '(no tabs open)' : tabs.map((t, i) => `${i}: ${t}`).join('\n'),
        );
      } else if (info.op === 'browser_new_tab') {
        const url = String(info.input?.url || '');
        if (!url) {
          window.api.browserTabs.sendResult(info.id, 'error: missing url');
          return;
        }
        tabs.push(url);
        useSessions.getState().updateSession(session.id, { previewTabs: tabs, previewUrl: url });
        window.api.browserTabs.sendResult(info.id, `opened tab ${tabs.length - 1}: ${url}`);
      } else if (info.op === 'browser_switch_tab') {
        const idx = Number(info.input?.index || 0);
        if (idx < 0 || idx >= tabs.length) {
          window.api.browserTabs.sendResult(info.id, `error: index ${idx} out of range (0..${tabs.length - 1})`);
          return;
        }
        useSessions.getState().updateSession(session.id, { previewUrl: tabs[idx] });
                                                                              
                                                                            
                                                                             
        window.dispatchEvent(
          new CustomEvent('cab:switch-tab', { detail: { index: idx, sessionId: session.id } }),
        );
        window.api.browserTabs.sendResult(info.id, `switched to tab ${idx}: ${tabs[idx]}`);
      } else if (info.op === 'browser_close_tab') {
        const idx = Number(info.input?.index || 0);
        if (!Number.isInteger(idx) || idx < 0 || idx >= tabs.length) {
          window.api.browserTabs.sendResult(info.id, `error: index ${idx} out of range`);
          return;
        }
                                                                              
                                                                              
                                                                            
        const closeReceipt: {
          handled: boolean;
          index: number;
          sessionId: string;
          error?: string;
        } = { handled: false, index: idx, sessionId: session.id };
        window.dispatchEvent(new CustomEvent('cab:browser-close-tab', { detail: closeReceipt }));
        if (closeReceipt.error) {
          window.api.browserTabs.sendResult(info.id, `error: ${closeReceipt.error}`);
          return;
        }
        if (!closeReceipt.handled) {
                                                                                
                                                                                 
                                                                  
          const activeIndex = Math.max(0, tabs.indexOf(session.previewUrl || ''));
          const nextTabs = tabs.filter((_, index) => index !== idx);
          const nextActiveIndex = nextTabs.length === 0
            ? 0
            : idx < activeIndex
              ? activeIndex - 1
              : idx === activeIndex
                ? Math.min(idx, nextTabs.length - 1)
                : activeIndex;
          const patch: Partial<typeof session> = {
            previewTabs: nextTabs,
            previewTabGroups: (session.previewTabGroups || []).filter((_, index) => index !== idx),
            previewUrl: nextTabs[nextActiveIndex] || '',
          };
          if (session.previewTabOwners?.length) {
            patch.previewTabOwners = session.previewTabOwners.filter((_, index) => index !== idx);
          }
          if (session.previewTabPinned?.length) {
            patch.previewTabPinned = session.previewTabPinned.filter((_, index) => index !== idx);
          }
          useSessions.getState().updateSession(session.id, patch);
        }
        window.api.browserTabs.sendResult(info.id, `closed tab ${idx}`);
      } else if (info.op === 'browser_navigate') {
        const url = String(info.input?.url || '');
        if (!url) {
          window.api.browserTabs.sendResult(info.id, 'error: missing url');
          return;
        }
                                                                           
                                                                              
                                                                           
                                                                           
                                                                             
                                                                      
                                                                             
                                                                
        window.dispatchEvent(
          new CustomEvent('cab:navigate-browser', { detail: { url, sessionId: session.id } }),
        );
                                                                                
                                                                               
                                           
        if (tabs.length === 0) {
          useSessions.getState().updateSession(session.id, {
            previewTabs: [url],
            previewUrl: url,
          });
        } else {
          useSessions.getState().updateSession(session.id, { previewUrl: url });
        }
        window.api.browserTabs.sendResult(info.id, `navigated to ${url}`);
      }
    });
    function onOpenModal(e: Event) {
      const name = (e as CustomEvent<string>).detail;
      openMap[name]?.();
    }
    function onToggleScratchpad() {
      setLayout({ scratchpadVisible: !layout.scratchpadVisible });
    }
    function onNewSession() {
      newSession();
    }
    function onForkSession(e: Event) {
      const id = (e as CustomEvent<string>).detail || useSessions.getState().activeId;
      if (!id) return;
                                                                            
                                         
      void useSessions.getState().forkSession(id);
    }
    function onResumeLast() {
      const state = useSessions.getState();
      const others = state.sessions
        .filter((s) => s.id !== state.activeId && !s.isArchived)
        .sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
      if (others.length > 0) {
        state.setActive(others[0].id);
      } else {
                                                                     
        window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'history' }));
      }
    }
                                                                              
                                                                                    
    function onModelFellBack(e: Event) {
      const detail = (e as CustomEvent<{
        sessionId?: string;
        model?: string;
        from?: string;
        to?: string;
        reason?: string;
        fromModel?: string;
        toModel?: string;
        why?: string;
      }>).detail || {};
      const sessionId = detail.sessionId;
      if (!sessionId) return;
      const state = useSessions.getState();
      const s = state.sessions.find((x) => x.id === sessionId);
      if (!s) return;
      const fromModel = detail.from || detail.fromModel || s.model;
      const toModel = detail.to || detail.toModel || detail.model;
      if (!toModel) return;
      const reason = detail.reason || detail.why || '';

                                                                                
      const lastAssistant = [...s.messages].reverse().find((m) => m.role === 'assistant');
      if (lastAssistant && lastAssistant.model !== toModel) {
        try { state.setMessageModel(sessionId, lastAssistant.id, toModel); } catch {                 }
      }
      if (s.model === toModel) return;
      state.setModel(sessionId, toModel);

      const modelName = (id: string) => MODEL_CATALOG.find((m) => m.id === id)?.name || id;
      const fromLabel = modelName(fromModel);
      const toLabel = modelName(toModel);
      const reasonSuffix = reason ? ` Reason: ${reason}` : '';
      let body = `${fromLabel} could not continue this step, so the session moved to ${toLabel}.${reasonSuffix}`;
      if (fromModel === 'claude-fable-5' && toModel === 'claude-opus-5') {
        body = `Fable 5 declined this step, so the session moved to Opus 5.${reasonSuffix}`;
      } else if (fromModel === 'claude-opus-5' && toModel === 'claude-opus-4-8') {
        body = `Opus 5 hit the provider's cyber safeguard, so this step moved to Opus 4.8.${reasonSuffix}`;
      }
      toast({ title: `Switched from ${fromLabel} to ${toLabel}`, body, tone: 'info' });
    }
                                                                               
                                                                             
                                                                             
                             
    function onAuthChanged(e: Event) {
      const detail =
        (e as CustomEvent<{
          provider?: 'openai';
          reason?: 'switch' | 'add' | 'remove' | 'signOut';
          activeId?: string | null;
        }>).detail || {};
      const state = useSessions.getState();
      if (detail.provider === 'openai') {
        void state.refreshOpenAIAccounts();
        if (detail.reason === 'switch') toast({ body: 'Switched ChatGPT account', tone: 'info' });
        else if (detail.reason === 'add') toast({ body: 'ChatGPT account added', tone: 'info' });
        return;
      }
      void state.refreshAccounts();
      void state.refreshAuth();
      state.invalidateProfile();
      if (detail.reason === 'switch') toast({ body: 'Switched Claude account', tone: 'info' });
      else if (detail.reason === 'add') toast({ body: 'Claude account added', tone: 'info' });
    }
    function onFocusSession(e: Event) {
      const detail = (e as CustomEvent<unknown>).detail;
      const id = typeof detail === 'string' ? detail : '';
      if (id && useSessions.getState().sessions.some((session) => session.id === id)) {
        useSessions.getState().setActive(id);
      }
    }
    window.addEventListener('cab:open-modal', onOpenModal as any);
    window.addEventListener('cab:focus-session', onFocusSession as EventListener);
    window.addEventListener('cab:toggle-scratchpad', onToggleScratchpad as any);
    window.addEventListener('cab:new-session', onNewSession as any);
    window.addEventListener('cab:fork-session', onForkSession as any);
    window.addEventListener('cab:resume-last', onResumeLast as any);
    window.addEventListener('cab:model-fell-back', onModelFellBack as any);
    window.addEventListener('cab:auth-changed', onAuthChanged as any);
                                                                                  
                                                                                 
                                                                                  
    const onForcePersist = () => { void forcePersistNow(); try { toast({ body: 'Optimizing memory, reloading...', tone: 'info' }); } catch {} };
    window.addEventListener('cab:force-persist-now', onForcePersist as any);

    document.documentElement.classList.toggle('light', theme === 'light');
    document.documentElement.classList.toggle(
      'dark',
      theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches),
    );
                                                                               
                                                                                
                                                                        
    applyThemeVariant(themeVariant, theme === 'light');

    const routineSendTimers = new Set<number>();
    const offSpawn = window.api.routine.onSpawnSession((info) => {
      const s = useSessions.getState().newSession();
      useSessions.getState().setActive(s.id);
      useSessions.getState().renameSession(s.id, info.name || 'Routine session');
                                                                              
                                                                               
                                                  
                                                                             
                                                                                
                                                                           
      const prompt = typeof info.prompt === 'string' ? info.prompt.trim() : '';
      if (prompt) {
        useSessions.getState().setSessionQueue(s.id, (queue) => [...queue, prompt]);
        if (!queueDrain.hasSender(s.id)) {
          setBgSenderIds((previous) => previous.includes(s.id) ? previous : [...previous, s.id]);
        }
        queueDrain.notifyTurnEnded(s.id);
      }
                                                                                
                                                                                
      const timer = window.setTimeout(() => {
        routineSendTimers.delete(timer);
        window.dispatchEvent(new CustomEvent('cab:routine-auto-send', {
          detail: { prompt, sessionId: s.id, queued: true },
        }));
      }, 0);
      routineSendTimers.add(timer);
    });
                                                                              
                                                                            
                                                                             
                                                                           
                                                                             
                                                                                
    const offOriginSend = window.api.routine.onOriginSend((info) => {
      const state = useSessions.getState();
      const sid = info.sessionId;
      if (!sid || !state.sessions.some((s) => s.id === sid)) return;
      const text = typeof info.prompt === 'string' ? info.prompt.trim() : '';
      if (!text) return;
      if (state.activeId === sid) {
                                                                          
        window.dispatchEvent(new CustomEvent('cab:remote-send', { detail: { sessionId: sid, prompt: text } }));
        return;
      }
                                                                               
                                                                                 
      useSessions.getState().setSessionQueue(sid, (q) => [...q, text]);
      if (!queueDrain.hasSender(sid)) {
        setBgSenderIds((prev) => (prev.includes(sid) ? prev : [...prev, sid]));
      }
      queueDrain.notifyTurnEnded(sid);
    });
                                                                             
                                                                              
                                                                             
    const offRemote = window.api.mobile.onRemotePrompt(async ({ sessionId, prompt, mode, liveRequestId, attachments }) => {
      await waitForRemoteSession(sessionId);
      const state = useSessions.getState();
                                                                                   
                                                                               
      if (!sessionId || !state.sessions.some((s) => s.id === sessionId)) return;

                                                                              
                                                                                
                                                                                
      if (state.activeId === sessionId) {
        setTimeout(() => {
          if (mode === 'steer') {
            window.dispatchEvent(new CustomEvent('cab:remote-steer', { detail: { sessionId, prompt, liveRequestId, attachments } }));
          } else {
            window.dispatchEvent(new CustomEvent('cab:remote-send', { detail: { sessionId, prompt, liveRequestId, attachments } }));
          }
        }, 0);
        return;
      }

                                                                               
                                                                             
                                                                          
      const atts = portalAttachmentsToAttachments(attachments);
      const text = typeof prompt === 'string' ? prompt.trim() : '';
      if (!text && !atts.length) return;

                                                                                 
                                                                               
                                                                                 
                                                                                   
                                                          
      if (mode === 'steer' && text && !atts.length && liveRequestId) {
        try {
          const res = await window.api.claude.steer(liveRequestId, text);
          if (res?.accepted) return;                                             
        } catch {                               }
      }

                                                                            
                                                                                 
                                                                                
                                                                            
                                                                               
                                                               
      if (atts.length) queueDrain.addQueuedAttachments(sessionId, atts);
      if (text) useSessions.getState().setSessionQueue(sessionId, (q) => [...q, text]);
      if (!queueDrain.hasSender(sessionId)) {
        setBgSenderIds((prev) => (prev.includes(sessionId) ? prev : [...prev, sessionId]));
      }
      queueDrain.notifyTurnEnded(sessionId);
    });

    return () => {
      window.removeEventListener('cab:open-modal', onOpenModal as any);
      window.removeEventListener('cab:focus-session', onFocusSession as EventListener);
      window.removeEventListener('cab:toggle-scratchpad', onToggleScratchpad as any);
      window.removeEventListener('cab:new-session', onNewSession as any);
      window.removeEventListener('cab:fork-session', onForkSession as any);
      window.removeEventListener('cab:resume-last', onResumeLast as any);
      window.removeEventListener('cab:model-fell-back', onModelFellBack as any);
      window.removeEventListener('cab:auth-changed', onAuthChanged as any);
      window.removeEventListener('cab:force-persist-now', onForcePersist as any);
      window.removeEventListener('cab:open-settings-page', onOpenSettingsPage as any);
      window.removeEventListener('cab:open-collab-session', onOpenCollab as any);
      window.removeEventListener('cab:appview-open-browser', onAppviewOpenBrowser as any);
      offDeepLink();
      offTabsRequest();
      offTabsAbort();
      offBgTabs();
      offNotes();
      for (const timer of routineSendTimers) window.clearTimeout(timer);
      routineSendTimers.clear();
      offSpawn();
      offOriginSend();
      offRemote();

    };
  }, [theme, themeVariant, layout.scratchpadVisible, setLayout, newSession, openCollabSession, waitForRemoteSession]);

                                                                                  
                                                                                 
                                                                                   
                                                                
  useEffect(() => {
    if (!window.api?.mobile?.onPortalRequest) return;
    const plain = (c: unknown): string => {
      if (typeof c === 'string') return c;
      if (Array.isArray(c)) return c.map((b: any) => (b && typeof b === 'object' && 'text' in b ? String(b.text || '') : '')).filter(Boolean).join(' ');
      return '';
    };
    const usageWindow = (usage: any, model?: string): number => Number(usage?.context_window) || contextWindowFor(model);
    const latestContextMeta = (msgs: any[], model?: string): { contextUsed: number; contextWindow: number } => {
      let contextUsed = 0;
      let contextWindow = contextWindowFor(model);
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        if (m.role === 'assistant' && m.usage) {
                                                                                  
                                                                                
                                                                                
          const t = entryContextFromUsage(m.usage, model);
          if (t) contextUsed = t;
          contextWindow = usageWindow(m.usage, model);
          break;
        }
      }
      return { contextUsed, contextWindow };
    };
    const offReq = window.api.mobile.onPortalRequest(async ({ reqId, kind, payload }) => {
      let data: any = null;
      try {
        const st = useSessions.getState();
        const streamingOf = (id: string) => !!(st.streamingSessions && st.streamingSessions[id]);
        if (kind === 'deliverPrompt') {
          data = await deliverRemotePrompt({
            sessionId: typeof payload?.sessionId === 'string' ? payload.sessionId : undefined,
            prompt: typeof payload?.prompt === 'string' ? payload.prompt : undefined,
            mode: payload?.mode === 'steer' ? 'steer' : 'send',
            liveRequestId: typeof payload?.liveRequestId === 'string' ? payload.liveRequestId : null,
            attachments: Array.isArray(payload?.attachments) ? payload.attachments : undefined,
            clientMsgId: typeof payload?.clientMsgId === 'string' ? payload.clientMsgId : undefined,
          });
        } else if (kind === 'stopSession') {
          const sid = String(payload?.sessionId || '').trim();
          if (!await waitForRemoteSession(sid)) {
            data = { ok: false, error: 'That session is not available on the desktop.' };
          } else {
            const rendererReqId = streamManager.activeReqId(sid);
            const mainReqId = typeof payload?.requestId === 'string' ? payload.requestId : null;
            const reqId = rendererReqId || mainReqId;
            let unconsumed = Array.isArray(payload?.unconsumed)
              ? payload.unconsumed.filter((text: unknown): text is string => typeof text === 'string' && text.trim().length > 0)
              : [];
                                                                                  
                                                                                  
                                                                         
            let rendererCancelError = '';
            if (rendererReqId && (!payload?.mainCancelled || rendererReqId !== mainReqId)) {
              try {
                const receipt = await window.api.claude.cancel(rendererReqId);
                if (receipt?.unconsumed?.length) unconsumed = [...unconsumed, ...receipt.unconsumed];
              } catch (cause) {
                rendererCancelError = cause instanceof Error ? cause.message : String(cause);
              }
            }
            if (reqId) queueDrain.queueUnconsumedSteers(sid, reqId, unconsumed);
            if (rendererCancelError) {
              data = { ok: false, stopped: false, error: `The desktop stream could not be stopped: ${rendererCancelError}` };
            } else {
              if (rendererReqId && streamManager.activeReqId(sid) === rendererReqId) streamManager.stop(sid);
              useSessions.getState().setStreaming(sid, false);
              queueDrain.notifyTurnEnded(sid);
              data = { ok: true, stopped: !!reqId };
            }
          }
        } else if (kind === 'flushBeforeQuit') {
          data = { ok: await forcePersistUntilQuiet() };
        } else if (kind === 'newSession') {
                                                                               
                                                                                
                                                                                   
          data = await createPortalSession({
            getSessions: () => useSessions.getState().sessions,
            newSession: (model, opts) => useSessions.getState().newSession(model, opts),
            persistNow: forcePersistNow,
          }, {
            createId: String(payload?.createId || ''),
            principalHash: String(payload?.principalHash || ''),
            model: typeof payload?.model === 'string' ? payload.model : undefined,
            effort: typeof payload?.effort === 'string' ? payload.effort : undefined,
            workspaceDir: typeof payload?.workspaceDir === 'string' ? payload.workspaceDir : undefined,
          });
        } else if (kind === 'setSessionField') {
          const sid = String(payload?.sessionId || '').trim();
          const field = String(payload?.kind || '');
          const store = useSessions.getState();
          const before = store.sessions.find((session) => session.id === sid && !session.isArchived);
          if (!before) {
            data = { ok: false, error: 'That session is not available on the desktop.' };
          } else {
            const value = payload?.value;
            let validationError = '';
            if (field === 'model') {
              const model = typeof value === 'string' ? value.trim() : '';
              if (!model || !MODEL_CATALOG.some((entry) => entry.id === model)) validationError = 'That model is not available.';
              else store.setModel(sid, model);
            } else if (field === 'effort') {
              const effort = typeof value === 'string' ? value.trim() : '';
              if (!effort) validationError = 'Thinking effort is missing.';
              else store.setEffort(sid, effort as Effort);
            } else if (field === 'fast') {
              if (typeof value !== 'boolean') validationError = 'Fast must be true or false.';
              else store.setFast(sid, value);
            } else if (field === 'fastMode') {
              if (typeof value !== 'boolean') validationError = 'Fast mode must be true or false.';
              else store.setFastMode(sid, value);
            } else if (field === 'rename') {
              const title = typeof value === 'string' ? value.trim() : '';
              if (!title || title.length > 500) validationError = 'Session name is empty or too long.';
              else store.renameSession(sid, title, 'manual');
            } else if (field === 'archive') {
              store.archiveSession(sid, true);
            } else if (field === 'delete') {
              store.deleteSession(sid);
            } else {
              validationError = 'Unsupported session control.';
            }

            if (validationError) {
              data = { ok: false, error: validationError };
            } else {
              const persisted = await forcePersistNow(field === 'delete' ? undefined : sid);
              if (!persisted) {
                data = { ok: false, error: 'The session changed in memory but could not be written to disk.' };
              } else {
                const updated = useSessions.getState().sessions.find((session) => session.id === sid);
                data = {
                  ok: true,
                  session: field === 'delete'
                    ? { deleted: true }
                    : {
                        model: updated?.model,
                        effort: updated?.effort,
                        fast: !!updated?.fast,
                        fastMode: !!updated?.fastMode,
                        title: updated?.title,
                        archived: !!updated?.isArchived,
                      },
                };
              }
            }
          }
        } else if (kind === 'sessions') {
          data = {
            sessions: st.sessions.filter((s) => !s.isArchived).slice(0, 80).map((s) => {
              const msgs = s.messages || [];
              const last = msgs[msgs.length - 1];
                                                                              
                                                                                   
                                                                              
              const { contextUsed, contextWindow } = latestContextMeta(msgs, s.model);
              return {
                id: s.id, title: s.title || 'Untitled', model: s.model, effort: s.effort, fast: !!s.fast, fastMode: !!s.fastMode,
                appView: s.appView || undefined,
                workspaceDir: resolveSessionWorkspaceForRelay(s), updatedAt: s.lastActivityAt || s.updatedAt, streaming: streamingOf(s.id),
                messageCount: msgs.length, lastMessagePreview: last ? plain(last.content).slice(0, 140) : '',
                contextUsed, contextWindow,
              };
            }),
          };
        } else if (kind === 'prepareHistory') {
          await useSessions.getState().ensureFullHistory(payload?.sessionId);
          data = { ok: true };
        } else if (kind === 'history') {
          const replayFence = Number.isSafeInteger(payload?.replayFence) && payload.replayFence >= 0
            ? payload.replayFence
            : undefined;
          const prepared = payload?.prepared === true;
                                                                             
                                                                               
                                                                               
                                                                                   
          const wantFull = !!payload?.full;
          if (wantFull && !prepared) {
            try {
              await useSessions.getState().ensureFullHistory(payload?.sessionId);
            } catch (cause) {
              throw new Error(`Could not load the complete desktop transcript: ${cause instanceof Error ? cause.message : String(cause)}`);
            }
          }
          const s = useSessions.getState().sessions.find((x) => x.id === payload?.sessionId);
          if (!s) {
                                                                                  
                                                                                  
                                                                         
            data = { found: false, archived: false, messages: [], complete: true, replayFence };
          } else {
                                                                                         
                                                                                       
                                                                                      
                                                                                          
                                            








            const full = !!payload?.full;
            const THINK_CAP = full ? 24000 : 1500;                                        
            const CONTENT_CAP = full ? 4_000_000 : 40000;                                                              
            const FRAME_BUDGET = full ? 6 * 1024 * 1024 : 700 * 1024;                     
            let truncatedAny = false, droppedAny = false;
                                                                                   
                                                                                            
                                                                                         
                                                                                    
            const capMid = (v: string, n: number) => {
              if (v.length <= n) return v;
              truncatedAny = true;
              const head = Math.floor(n * 0.3), tail = n - head - 24;
              return v.slice(0, head) + '\n\n…[middle elided]…\n\n' + v.slice(-tail);
            };
            const capTail = (v: string, n: number) => (v.length > n ? (truncatedAny = true, '…' + v.slice(-n)) : v);
            const allMsgs = s.messages || [];
                                                                              
                                                                                
                                                                                
                                                                                 
            const historyMessages = full ? allMsgs : allMsgs.slice(-200);
            if (!full && historyMessages.length < allMsgs.length) droppedAny = true;
                                                                                    
                                                                                     
                                                                                   
                                                                                
                                                  
            const grokMediaByMsg = new Map<string, PortalHistoryAttachment[]>();
            try {
              const MAX_MEDIA = 14;
              let mediaCount = 0;
              const recentMsgs = allMsgs.slice(-200);
              for (let i = recentMsgs.length - 1; i >= 0 && mediaCount < MAX_MEDIA; i--) {
                const m = recentMsgs[i];
                if (m.role !== 'assistant' || !Array.isArray(m.toolCalls)) continue;
                for (const tc of m.toolCalls) {
                  if (mediaCount >= MAX_MEDIA) break;
                  if (!isGrokMediaToolName(tc.name) || typeof tc.result !== 'string') continue;
                  for (const it of parseGrokMedia(tc.result)) {
                    if (mediaCount >= MAX_MEDIA) break;
                    if (it.kind !== 'image' && it.kind !== 'video' && it.kind !== 'audio') continue;
                    if (it.kind === 'video' && !full) continue;
                    const att = await resolveGrokMediaForPortal(it);
                    if (!att) continue;
                    const arr = grokMediaByMsg.get(m.id) || [];
                    arr.push(att);
                    grokMediaByMsg.set(m.id, arr);
                    mediaCount++;
                  }
                }
              }
            } catch {                                                       }
                                                                            
                                                                                
                                                                               
            const pathPreviewAttachments = new Set<Attachment>();
            let pathPreviewBytes = 0;
            for (let i = historyMessages.length - 1; i >= 0; i--) {
              const messageAttachments = historyMessages[i].attachments || [];
              for (let j = messageAttachments.length - 1; j >= 0; j--) {
                const attachment = messageAttachments[j];
                if (attachment.type !== 'image' || attachment.data || !attachment.path) continue;
                const bytes = Math.max(0, Number(attachment.size) || 0);
                if (!bytes || pathPreviewBytes + bytes > PORTAL_PATH_IMAGE_PREVIEW_BUDGET) continue;
                pathPreviewAttachments.add(attachment);
                pathPreviewBytes += bytes;
              }
            }
            const built = await Promise.all(historyMessages.map(async (m) => ({
              id: m.id, role: m.role === 'assistant' ? 'assistant' : 'user',
              content: capMid(plain(m.content), CONTENT_CAP),
              thinking: capTail((m as any).thinking || '', THINK_CAP),
                                                                           
                                                                                        
              thinkingMs: typeof (m as any).thinkingMs === 'number' ? (m as any).thinkingMs : undefined,
                                                                                    
                                                                                   
                                                                                   
              thinkingStartedAt: typeof (m as any).thinkingStartedAt === 'number' ? (m as any).thinkingStartedAt : undefined,
              toolCalls: (m.toolCalls || []).map((t) => ({
                callId: t.id,
                name: t.name,
                                                                             
                                                                                    
                summary: typeof t.result === 'string'
                  ? t.result.replace(/<\/?UNTRUSTED_(?:TOOL|PAGE)_OUTPUT>/gi, '').trim().slice(0, 200)
                  : (t.input ? JSON.stringify(t.input).slice(0, 160) : ''),
                done: !t.inProgress,
                                                                            
                                                                                  
                seq: typeof t.seq === 'number' ? t.seq : undefined,
              })),
              roundBase: (() => {
                const base = (m as any).streamRoundBase;
                if (!base) return undefined;
                const content = plain(m.content).slice(0, Math.max(0, Number(base.contentLength) || 0));
                const thinking = String((m as any).thinking || '').slice(0, Math.max(0, Number(base.thinkingLength) || 0));
                const toolCallCount = Math.max(0, Math.min(
                  (m.toolCalls || []).length,
                  Number(base.toolCallCount ?? base.toolCallIds?.length ?? 0) || 0,
                ));
                return {
                  ...base,
                  v: 2,
                  contentProjected: capMid(content, 40_000),
                  thinkingProjected: capTail(thinking, 1_500),
                  projectedToolCount: toolCallCount,
                };
              })(),
              attachments: [
                ...((await Promise.all((m.attachments || []).map((attachment) => (
                  attachmentToPortalHistory(attachment, pathPreviewAttachments.has(attachment))
                )))).filter(Boolean) as PortalHistoryAttachment[]),
                ...(grokMediaByMsg.get(m.id) || []),
              ],
                                                                          
                                                                             
                                                                                
              usage: m.role === 'assistant' && m.usage ? (() => {
                const b = usageBreakdownFromUsage(m.usage, s.model);
                return {
                  in: b.input,
                  out: b.output,
                  cached: b.cacheRead,
                  cacheWrite: b.cacheCreate,
                  context: b.contextUsed,
                  contextWindow: b.contextWindow || usageWindow(m.usage, s.model),
                };
              })() : undefined,
              ts: m.ts || 0,
            })));
                                                                        
                                                                             
                                                                          
                                                                               
                                                                                   
            const budgeted = trimMobileHistoryToByteBudget(built, FRAME_BUDGET);
            if (budgeted.dropped) droppedAny = true;
                                                                                
                                                                                     
                                                                                 
                                                                                     
                                                                       
            const windowed = Number.isFinite(s.msgWindowStart as number) && (s.msgWindowStart as number) > 0;
            data = { found: true, archived: !!s.isArchived, model: s.model, effort: s.effort, fast: !!s.fast, fastMode: !!s.fastMode, messages: built, complete: !truncatedAny && !droppedAny && !windowed, replayFence };
          }
        } else if (kind === 'capabilities') {
                                                                             
                                                                                 
                                                      
          const MOBILE_MODELS = ['claude-opus-5', 'claude-fable-5', 'claude-opus-4-8', 'claude-sonnet-5', 'claude-haiku-4-5', 'gpt-5.6-sol', 'gpt-5.6-terra', 'gpt-5.6-luna', 'gpt-5.5', 'gpt-5.4', 'gpt-5.3-codex-spark', 'grok-4.5', 'kimi-k3', 'kimi-k2.7-code'];
          const picked = MOBILE_MODELS.map((id) => MODEL_CATALOG.find((m) => m.id === id)).filter(Boolean) as typeof MODEL_CATALOG;
          data = {
            defaultModel: 'claude-opus-5',
            models: picked.map((m) => {
              const provider = m.provider || providerForModel(m.id);
              const phoneProvider = provider === 'openai' ? 'codex' : provider === 'moonshot' ? 'kimi' : provider;
              return { id: m.id, label: m.name || m.id, provider: phoneProvider, contextWindow: m.contextWindow || contextWindowFor(m.id) };
            }),
            efforts: {
              claude: effortLevelsForProvider('claude').map((e) => ({ id: e.id, name: e.name, short: e.short || e.name })),
              codex: effortLevelsForProvider('openai').map((e) => ({ id: e.id, name: e.name, short: e.short || e.name })),
              xai: effortLevelsForProvider('xai').map((e) => ({ id: e.id, name: e.name, short: e.short || e.name })),
              kimi: effortLevelsForProvider('moonshot').map((e) => ({ id: e.id, name: e.name, short: e.short || e.name })),
            },
          };
        } else if (kind === 'openApp') {
                                                                                     
                                                                                
                                                                            
          const st2 = useSessions.getState();
          const which = payload?.kind;
          const newest = (pred: (s: typeof st2.sessions[number]) => boolean) =>
            [...st2.sessions].filter((s) => !s.isArchived && pred(s)).sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0))[0];
          const desktopActiveId = st2.activeId;
          let sid: string | undefined;
          if (which === 'vantage' || which === 'elxr') {
            sid = ensureAppViewSession(which, false);
          } else if (which === 'develop') {
            const ex = newest((s) => s.workspaceDir === DEVELOP_APEX_CWD && !s.appView);
            if (ex) sid = ex.id;
            else {
              const c = st2.newSession();
              try {
                st2.updateSession(c.id, { workspaceDir: DEVELOP_APEX_CWD, cwd: DEVELOP_APEX_CWD, originCwd: DEVELOP_APEX_CWD, title: 'Develop Apex', titleSource: 'manual', system: DEVELOP_APEX_CHARTER } as any);
              } finally {
                restoreDesktopSessionFocus(desktopActiveId);
              }
              sid = c.id;
            }
          }
          data = { sessionId: sid };
        }
      } catch (e) {
        data = { ok: false, error: e instanceof Error ? e.message : String(e) };
        try { console.warn('[portal] request failed', kind, e instanceof Error ? e.message : e); } catch {}
      }
      try {
        window.api.mobile.portalRespond(reqId, data);
      } catch (cause) {
        try { console.error('[portal] response delivery failed', kind, cause instanceof Error ? cause.message : cause); } catch {}
      }
    });
                                                                               
                                                                                  
    try { window.api.mobile.notifyReady?.(); } catch {}
    const flush = () => { try { useSessions.getState().persist(); } catch {} };
    const onVis = () => { if (document.hidden) flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      try { offReq && offReq(); } catch {}
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [ensureAppViewSession, deliverRemotePrompt, restoreDesktopSessionFocus, waitForRemoteSession]);

                                                                                    
                                                                                   
                                                                                    
                                                                                  
                                                                                     
                                                                                       
                                                
  useEffect(() => {
    const announce = () => { try { window.api.mobile.notifyReady?.(); } catch {} };
    announce();
    const t = setTimeout(announce, 800);
    const onVisible = () => { if (!document.hidden) announce(); };
    document.addEventListener('visibilitychange', onVisible);
    const offPing = window.api.mobile.onPortalPing?.(() => announce());
    return () => {
      clearTimeout(t);
      document.removeEventListener('visibilitychange', onVisible);
      try { offPing && offPing(); } catch {}
    };
  }, []);

  async function exportCurrent(format: ExportFormat) {
                                                                                
                                                                               
                                                          
    const st = useSessions.getState();
    const activeId = st.activeId;
    if (!activeId) return;
                                                                            
                                                                                 
                                                                               
    try {
      await st.ensureFullHistory(activeId);
    } catch (cause) {
      toast({ body: `Export stopped because the complete transcript could not be loaded: ${cause instanceof Error ? cause.message : String(cause)}`, tone: 'error' });
      return;
    }
    const session = useSessions.getState().sessions.find((s) => s.id === activeId);
    if (!session) return;
    const content = sessionToExportContent(session, format);
    const filename = safeFilename(session.title, format === 'md' ? 'md' : 'json');
                                                                                
                                                                                
                                                                               
                                                  
    try {
      const path = await window.api.exporter.saveSession({ format, filename, content });
      if (!path) return;
      if (format === 'workbench') {
        await window.api.clipboard.writeText(content);
        window.dispatchEvent(
          new CustomEvent('cab:navigate-browser', {
            detail: { url: ANTHROPIC_WORKBENCH_URL, sessionId: session.id },
          }),
        );
        toast({ body: `Saved to ${path}. Workbench JSON copied to clipboard`, tone: 'success' });
      } else {
        toast({ body: `Exported to ${path}`, tone: 'success' });
      }
    } catch {
      toast({ body: 'Export failed', tone: 'error' });
    }
  }

                                                                             
                                                                           
                                                                     
  const handlers = useMemo(
    () => ({
      newSession: () => newSession(),
      openRoutines: () => setRoutinesOpen(true),
      openCustomize: () => setCustomizeOpen(true),
      openSkills: () => setSkillsOpen(true),
      openHistory: () => setHistoryOpen(true),
      openLibrary: () => setLibraryOpen(true),
      openHelp: () => setHelpOpen(true),
      openSettings: () => {
        setSettingsPageTab('general');
        setSettingsPageOpen(true);
      },
      openMCP: () => setMcpOpen(true),
      openAbout: () => setAboutOpen(true),
      openUsage: () => setUsageOpen(true),
      openOrientation: () => setOrientationOpen(true),
      openToolReliability: () => setToolReliabilityOpen(true),
      openTaskGraph: () => setTaskGraphOpen(true),
      openEvalHarness: () => setEvalHarnessOpen(true),
      openProviderRouter: () => setProviderRouterOpen(true),
      openDiff: () => setDiffOpen(true),
      openMemory: () => setMemoryOpen(true),
      openTrust: () => setTrustOpen(true),
      openTerminal: () => setTerminalOpen(true),
      openSpaces: () => setSpacesOpen(true),
      openHooks: () => setHooksOpen(true),
      openTheme: () => setThemeOpen(true),
      openPlugins: () => setPluginsOpen(true),
      openGit: () => setGitOpen(true),
      openCheckpoints: () => setCheckpointsOpen(true),
      openAccount: () => setAccountOpen(true),
      openApps: () => setAppsOpen(true),
      openBrowserHistory: () => setBrowserHistoryOpen(true),
      openBookmarks: () => setBookmarksOpen(true),
      openMobile: () => setMobileServerOpen(true),
      openTemplates: () => setTemplatesOpen(true),
      openLayout: () => {
        setSettingsPageTab('layout');
        setSettingsPageOpen(true);
      },
      openProfile: () => setProfileOpen(true),
                                                                           
                                                                                    
                                                                                   
                                                                              
      toggleSideChat: () =>
        pickSessionThen({
          title: 'Open as side window',
          body: 'Pick a session — its chat will open in a standalone window.',
          onPick: (id) => window.api.window.openSessionWindow(id),
        }),
                                                                             
                                                                          
                                                                            
      toggleSideChatDrawer: () => setSideChatOpen((v) => !v),
                                                                            
                                                           
      toggleScratchpad: () => setLayout({ scratchpadVisible: !layout.scratchpadVisible }),
      exportMD: () => exportCurrent('md'),
      exportJSON: () => exportCurrent('json'),
      exportWorkbench: () => exportCurrent('workbench'),
    }),
                                                                                       
                                         
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layout.scratchpadVisible],
  );

  const commands = useDefaultCommands(handlers);

  useEffect(() => {
                                                                            
                                                                       
                                                                           
    const PANE_ORDER = ['browser', 'code', 'chat'] as const;
    const focusPane = (dir: 1 | -1) => {
      paneFocusIdxRef.current = (paneFocusIdxRef.current + dir + PANE_ORDER.length) % PANE_ORDER.length;
      const target = PANE_ORDER[paneFocusIdxRef.current];
      const ev =
        target === 'browser' ? 'cab:focus-url-bar' : target === 'chat' ? 'cab:focus-chat-input' : 'cab:focus-editor';
      window.dispatchEvent(new CustomEvent(ev));
    };
    function chordOf(e: KeyboardEvent): string {
      const parts: string[] = [];
      if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
      if (e.shiftKey) parts.push('Shift');
      if (e.altKey) parts.push('Alt');
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return '';
      parts.push(e.key.length === 1 ? e.key.toUpperCase() : e.key);
      return parts.join('+');
    }
                                                                              
                                                                                 
                                                             
    const dispatchBrowser = (name: string, extra?: Record<string, unknown>) => {
      let activeId: string | undefined;
      try { activeId = useSessions.getState().activeId || undefined; } catch {}
      window.dispatchEvent(new CustomEvent(name, { detail: { sessionId: activeId, ...(extra || {}) } }));
    };
    const handlers: Record<string, () => void> = {
      newSession: () => newSession(),
      browserNewTab: () => dispatchBrowser('cab:browser-new-tab'),
      browserCloseTab: () => dispatchBrowser('cab:browser-close-tab'),
      browserNextTab: () => dispatchBrowser('cab:browser-cycle-tab', { dir: 1 }),
      browserPrevTab: () => dispatchBrowser('cab:browser-cycle-tab', { dir: -1 }),
      browserBack: () => dispatchBrowser('cab:browser-back'),
      browserForward: () => dispatchBrowser('cab:browser-forward'),
      browserReload: () => dispatchBrowser('cab:browser-reload'),
      settings: () => {
        setSettingsPageTab('general');
        setSettingsPageOpen(true);
      },
      palette: () => setPaletteOpen((v) => !v),
      palette2: () => setPaletteOpen(true),
      palette3: () => setPaletteOpen(true),
      sideChat: () => setSideChatOpen((v) => !v),
      terminal: () => { setTerminalRequestedId(null); setTerminalOpen(true); },
      newWindow: () => window.api.window.newWindow(),
      bookmarks: () => setBookmarksOpen(true),
      bookmarkPage: () => dispatchBrowser('cab:bookmark-current'),
      focusUrlBar: () => dispatchBrowser('cab:focus-url-bar'),
      modelPicker: () => window.dispatchEvent(new CustomEvent('cab:open-model-picker')),
      permissionPicker: () => window.dispatchEvent(new CustomEvent('cab:open-permission-picker')),
      effortPicker: () => window.dispatchEvent(new CustomEvent('cab:open-effort-picker')),
      cycleView: () => window.dispatchEvent(new CustomEvent('cab:cycle-view-mode')),
      nextSession: () => {
        const s = useSessions.getState();
        const list = s.sessions.filter((x) => !x.isArchived);
        const idx = list.findIndex((x) => x.id === s.activeId);
        if (idx === -1 || list.length === 0) return;
        const next = list[(idx + 1) % list.length];
        s.setActive(next.id);
      },
      prevSession: () => {
        const s = useSessions.getState();
        const list = s.sessions.filter((x) => !x.isArchived);
        const idx = list.findIndex((x) => x.id === s.activeId);
        if (idx === -1 || list.length === 0) return;
        const prev = list[(idx - 1 + list.length) % list.length];
        s.setActive(prev.id);
      },
      showShortcuts: () => setHelpOpen(true),
      diffPane: () => setDiffOpen(true),
      focusNextPane: () => focusPane(1),
      focusPrevPane: () => focusPane(-1),
    };
    function onKey(e: KeyboardEvent) {
      const tgt = e.target as HTMLElement | null;
      const tag = tgt?.tagName || '';
                                                                               
                                                                    
      if ((e.key === ']' || e.key === '[') && (e.ctrlKey || e.metaKey) && !e.shiftKey && tgt?.closest?.('.monaco-editor')) {
        return;
      }
      const editable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        (tgt && (tgt as any).isContentEditable);
      const isWebview = tag === 'WEBVIEW';
                                                                      
                                                                    
                                                                      
                                                                         
      const anyModalOpen = !!document.querySelector('[role="dialog"][aria-modal="true"]');
      if (anyModalOpen) {
                                                                                   
                                                                                        
                                                                                       
                                                                                
        if (paletteOpen) {
          const c = chordOf(e);
          const paletteBind = userBinds['palette'] || DEFAULT_BINDS['palette'];
          if (c && c === paletteBind && !isWebview) { e.preventDefault(); handlers.palette(); }
        }
        return;
      }
                                                                                     
                                                                                 
                                                                                
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key) && !isWebview) {
        e.preventDefault();
        dispatchBrowser('cab:switch-tab', { index: e.key === '9' ? -1 : parseInt(e.key, 10) - 1 });
        return;
      }
      const chord = chordOf(e);
                                                                            
                                                                                           
                                                             
      if (chord && !isWebview) {
        const isModified = e.ctrlKey || e.metaKey || e.altKey;
        const skipForEditable = editable && !isModified;
        if (!skipForEditable) {
          for (const action of Object.keys(handlers)) {
            const bound = userBinds[action] || DEFAULT_BINDS[action];
            if (bound && bound === chord) {
              e.preventDefault();
              handlers[action]();
              return;
            }
          }
        }
      }
      if (e.key === 'Escape') {
                                                                                
                                                                            
                                                                               
        const anyDialogOpen = !!document.querySelector('[role="dialog"][aria-modal="true"]');
        if (anyDialogOpen) return;
        setSettingsOpen(false);
        setRoutinesOpen(false);
        setCustomizeOpen(false);
        setSkillsOpen(false);
        setHistoryOpen(false);
        setHelpOpen(false);
        setLibraryOpen(false);
        setMcpOpen(false);
        setAboutOpen(false);
        setUsageOpen(false);
        setDiffOpen(false);
        setAgentEditDiff(null);
        setMemoryOpen(false);
        setTrustOpen(false);
        setTerminalOpen(false);
        setSpacesOpen(false);
        setHooksOpen(false);
        setThemeOpen(false);
        setSideChatOpen(false);
        setPluginsOpen(false);
        setGitOpen(false);
        setCheckpointsOpen(false);
        setAccountOpen(false);
        setPaletteOpen(false);
                                                                          
                                                                   
        setBookmarksOpen(false);
        setKeybindingsOpen(false);
        setMobileServerOpen(false);
        setTemplatesOpen(false);
        setOnboardingOpen(false);
        setSettingsPageOpen(false);
        setNotificationsOpen(false);
        setProjectsOpen(false);
        setBrowserExtsOpen(false);
        setBrowserHistoryOpen(false);
        setProfileOpen(false);
        setAppsOpen(false);
        setNotesOpen(false);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [newSession, paletteOpen, userBinds]);

                                                                              
                                                                               
                                                                               
                                                                               
                                                                                
  const startHDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    startPaneDrag({
      axis: 'x',
      onMove: (ev) => {
        const rect = containerRef.current?.getBoundingClientRect();
        if (!rect || rect.width === 0) return;
        const x = (ev.clientX - rect.left) / rect.width;
        if (!Number.isFinite(x)) return;
        setHSplit(Math.max(0.25, Math.min(0.85, x)));
      },
    });
  }, []);

  const startVDrag = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    startPaneDrag({
      axis: 'y',
      onMove: (ev) => {
        const rect = rightRef.current?.getBoundingClientRect();
        if (!rect || rect.height === 0) return;
        const y = (ev.clientY - rect.top) / rect.height;
        if (!Number.isFinite(y)) return;
        setVSplit(Math.max(0.2, Math.min(0.85, y)));
      },
    });
  }, []);

                                                                                 
                                                                  
  useEffect(() => {
    if (!layout.immersive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setLayout({ immersive: false });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [layout.immersive, setLayout]);

                                                                                  
                                                                                  
                                                        
  useEffect(() => {
    const onSet = (e: Event) => {
      const d = (e as CustomEvent).detail;
      setLayout({ immersive: typeof d === 'boolean' ? d : !useSessions.getState().layout.immersive });
    };
    window.addEventListener('cab:set-immersive', onSet as EventListener);
    return () => window.removeEventListener('cab:set-immersive', onSet as EventListener);
  }, [setLayout]);

  return (
    <div className="app-shell-glow h-screen w-screen flex flex-col bg-bg-base text-text-primary overflow-x-auto overflow-y-hidden">
      <CollabHostBridge />
      {                                                                          
                                                                                  
                                                                              
                                                                              
                                                                               
                                                                              
                                    }
      <ConnectedCrashRecoveryModal />
      {                                                                           
                                                                                   
                                                                            }
      {layout.immersive && (
        <div className="titlebar-drag h-8 shrink-0 flex items-center gap-3 px-3 bg-bg-base border-b border-border-subtle">
          <button
            onClick={() => setLayout({ immersive: false })}
            title="Exit fullscreen (Esc)"
            className="no-drag h-6 px-2.5 rounded-md bg-bg-elevated hover:bg-bg-hover text-text-secondary hover:text-text-primary text-[11px] font-medium flex items-center gap-1.5 transition"
          >
            Exit fullscreen
            <span className="text-text-muted font-mono text-[10px]">Esc</span>
          </button>
          <span className="no-drag text-[10px] text-text-muted uppercase tracking-wider">Fullscreen view</span>
        </div>
      )}
      {!layout.immersive && (
        <TitleBar
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenCmdPalette={() => setPaletteOpen(true)}
          onOpenHelp={() => setHelpOpen(true)}
          onOpenAbout={() => setAboutOpen(true)}
        />
      )}
      {(layout.toolbarPosition || 'top') !== 'left' && layout.topToolbarVisible === false && !layout.immersive && (
        <div className="h-5 flex items-center justify-center border-b border-border-subtle bg-bg-panel shrink-0">
          <button
            onClick={() => setLayout({ topToolbarVisible: true })}
            title="Restore the top toolbar (you hid it via Edit panels)"
            className="text-[9px] text-text-muted hover:text-text-primary px-3 h-full transition tracking-wide"
          >
            ▾ show toolbar
          </button>
        </div>
      )}
      {(layout.toolbarPosition || 'top') !== 'left' && layout.topToolbarVisible !== false && !layout.immersive && (
        <SessionsBar
          onNewSession={() => newSession()}
          onOpenRoutines={() => setRoutinesOpen(true)}
          onOpenCustomize={() => setCustomizeOpen(true)}
          onOpenApps={() => setAppsOpen(true)}
          onOpenLayout={() => {
                                                                        
                                                                           
            setSettingsPageTab('layout');
            setSettingsPageOpen(true);
          }}
          onOpenProfile={() => setProfileOpen(true)}
          onOpenSkills={() => setSkillsOpen(true)}
          onOpenPlugins={() => setPluginsOpen(true)}
          onOpenLibrary={() => setLibraryOpen(true)}
          onOpenMCP={() => setMcpOpen(true)}
          onOpenHooks={() => setHooksOpen(true)}
          onOpenMemory={() => setMemoryOpen(true)}
          onOpenHistory={() => setHistoryOpen(true)}
          onOpenGit={() => setGitOpen(true)}
          onOpenDiff={() => setDiffOpen(true)}
          onOpenTerminal={() => setTerminalOpen(true)}
          onOpenTrust={() => setTrustOpen(true)}
          onOpenTheme={() => setThemeOpen(true)}
          onOpenCheckpoints={() =>
            pickSessionThen({
              title: 'Checkpoints for which session?',
              body: 'Checkpoints are per-session snapshots — pick the target.',
              onPick: (id) => {
                if (id !== activeId) useSessions.getState().setActive(id);
                setCheckpointsOpen(true);
              },
            })
          }
          onOpenAbout={() => setAboutOpen(true)}
          onOpenSpaces={() => setSpacesOpen(true)}
          onOpenUsage={() => setUsageOpen(true)}
          onToggleSideChat={() =>
            pickSessionThen({
              title: 'Open in a pop-out window',
              body: 'Pick a session — its chat will open in a standalone window.',
              onPick: (id) => window.api.window.openSessionWindow(id),
            })
          }
          onToggleScratchpad={() =>
            pickSessionThen({
              title: 'Open scratchpad for which session?',
              body: 'Scratchpad lives next to the chat. Pick which session it belongs to.',
              onPick: (id) => {
                if (id !== activeId) useSessions.getState().setActive(id);
                setLayout({ scratchpadVisible: !layout.scratchpadVisible });
              },
            })
          }
          onOpenBookmarks={() => setBookmarksOpen(true)}
          onOpenKeybindings={() => setKeybindingsOpen(true)}
          onNewWindow={() => window.api.window.newWindow()}
          onOpenMobile={() => setMobileServerOpen(true)}
          onOpenNotes={() =>
            pickSessionThen({
              title: 'Notes for which session?',
              body: 'Notes are scoped to a session — pick the target.',
              onPick: (id) => {
                if (id !== activeId) useSessions.getState().setActive(id);
                setNotesOpen(true);
              },
            })
          }
          onOpenNotifications={() => setNotificationsOpen(true)}
          onOpenBrowserExts={() => setBrowserExtsOpen(true)}
          onOpenBrowserRoute={() => setBrowserRouteOpen(true)}
          onOpenElxr={() => setElxrOpen(true)}
          onOpenCookieSync={() => setCookieSyncOpen(true)}
          onOpenEmailConfig={() => setEmailConfigOpen(true)}
          onOpenPlatforms={() => setPlatformsOpen(true)}
          onOpenPairPhone={() => setPairPhoneOpen(true)}
          onOpenCollab={(id) => openCollabSession(id)}
          onOpenVantageApp={() => openAppView('vantage')}
          onOpenElxrApp={() => openAppView('elxr')}
          onOpenGrokCreate={() => setGrokStudioOpen(true)}
          onOpenDashboard={openDashboard}
        />
      )}
      <div className="flex-1 flex min-h-0">
        {layout.toolbarPosition === 'left' && !layout.immersive && (
          <LeftRailSessions
            onNewSession={() => newSession()}
            onOpenVantageApp={() => openAppView('vantage')}
            onOpenElxrApp={() => openAppView('elxr')}
            onOpenGrokCreate={() => setGrokStudioOpen(true)}
            onOpenDashboard={openDashboard}
            onOpenRoutines={() => setRoutinesOpen(true)}
            onOpenCustomize={() => setCustomizeOpen(true)}
            onOpenApps={() => setAppsOpen(true)}
            onOpenLayout={() => {
                                                                        
                                                                           
            setSettingsPageTab('layout');
            setSettingsPageOpen(true);
          }}
            onOpenProfile={() => setProfileOpen(true)}
            onOpenSkills={() => setSkillsOpen(true)}
            onOpenPlugins={() => setPluginsOpen(true)}
            onOpenLibrary={() => setLibraryOpen(true)}
            onOpenMCP={() => setMcpOpen(true)}
            onOpenHooks={() => setHooksOpen(true)}
            onOpenMemory={() => setMemoryOpen(true)}
            onOpenHistory={() => setHistoryOpen(true)}
            onOpenGit={() => setGitOpen(true)}
            onOpenDiff={() => setDiffOpen(true)}
            onOpenTerminal={() => setTerminalOpen(true)}
            onOpenTrust={() => setTrustOpen(true)}
            onOpenTheme={() => setThemeOpen(true)}
            onOpenCheckpoints={() =>
            pickSessionThen({
              title: 'Checkpoints for which session?',
              body: 'Checkpoints are per-session snapshots — pick the target.',
              onPick: (id) => {
                if (id !== activeId) useSessions.getState().setActive(id);
                setCheckpointsOpen(true);
              },
            })
          }
            onOpenAbout={() => setAboutOpen(true)}
            onOpenSpaces={() => setSpacesOpen(true)}
            onOpenUsage={() => setUsageOpen(true)}
            onToggleSideChat={() =>
              pickSessionThen({
                title: 'Open in a pop-out window',
                body: 'Pick a session — its chat will open in a standalone window.',
                onPick: (id) => window.api.window.openSessionWindow(id),
              })
            }
            onToggleScratchpad={() =>
              pickSessionThen({
                title: 'Open scratchpad for which session?',
                body: 'Scratchpad lives next to the chat. Pick which session it belongs to.',
                onPick: (id) => {
                  if (id !== activeId) useSessions.getState().setActive(id);
                  setLayout({ scratchpadVisible: !layout.scratchpadVisible });
                },
              })
            }
            onOpenBookmarks={() => setBookmarksOpen(true)}
            onOpenKeybindings={() => setKeybindingsOpen(true)}
            onNewWindow={() => window.api.window.newWindow()}
            onOpenMobile={() => setMobileServerOpen(true)}
            onOpenNotes={() =>
              pickSessionThen({
                title: 'Notes for which session?',
                body: 'Notes are scoped to a session — pick the target.',
                onPick: (id) => {
                  if (id !== activeId) useSessions.getState().setActive(id);
                  setNotesOpen(true);
                },
              })
            }
            onOpenNotifications={() => setNotificationsOpen(true)}
            onOpenProjects={() => setProjectsOpen(true)}
            onOpenBrowserExts={() => setBrowserExtsOpen(true)}
            onOpenElxr={() => setElxrOpen(true)}
            onOpenCookieSync={() => setCookieSyncOpen(true)}
            onOpenEmailConfig={() => setEmailConfigOpen(true)}
          onOpenPlatforms={() => setPlatformsOpen(true)}
            onOpenPairPhone={() => setPairPhoneOpen(true)}
            onOpenCollab={(id) => openCollabSession(id)}
          />
        )}
        {layout.leftSidebarVisible !== false && layout.toolbarPosition !== 'left' && (
        <LeftSidebar />
        )}
        <div
          ref={containerRef}
          data-pane-deck={paneDeckSize}
          className={`pane-deck pane-deck--${paneDeckSize} flex-1 flex min-h-0 min-w-0 bg-bg-base`}
          style={{ padding: 'var(--pane-edge)' }}
        >
          {activeAppView ? (
                                                                          
                                                                               
                                                                         
                                                                           
            <>
              <div
                style={{ width: `${hSplit * 100}%` }}
                className="pane-float min-w-[320px] min-h-0 flex flex-col relative"
              >
                {                                                             
                                                                          }
                <button
                  onClick={() => setAppViewBrowser((v) => !v)}
                  title={appViewBrowser ? `Back to ${appViewLabel}` : 'Open browser'}
                  className="absolute top-2 right-2 z-30 h-7 px-2.5 rounded-md bg-bg-elevated border border-border-subtle text-xs font-medium text-text-secondary hover:text-text-primary hover:border-accent/50 transition flex items-center gap-1.5 no-drag focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/70 shadow-e1"
                >
                  {appViewBrowser ? appViewLabel : 'Browser'}
                </button>
                {appViewBrowser ? (
                  <BrowserPane />
                ) : (
                  <Suspense fallback={<div className="flex-1 min-h-0 bg-bg-base" />}>
                    {activeAppView === 'vantage' ? (
                      <VantageView embedded />
                    ) : activeAppView === 'elxr' ? (
                      <ElxrView />
                    ) : (
                      <DashboardView workspaceDir={activeAppViewWorkspace} dashboardId={activeAppViewDashboardId} />
                    )}
                  </Suspense>
                )}
              </div>
              <div
                onMouseDown={startHDrag}
                onDoubleClick={() => setHSplit(0.62)}
                title="Drag to resize · double-click to reset"
                style={{ width: 'var(--pane-gap)' }}
                className="pane-seam-x cursor-col-resize shrink-0 z-10 select-none"
              />
              <div
                style={{ width: `${(1 - hSplit) * 100}%` }}
                className="pane-float min-w-[300px] min-h-0 flex flex-col"
              >
                {                                                           
                                                                            
                                                                                
                                                                                         }
                <ChatPane registerCommandFocus={(fn) => (focusChatRef.current = fn)} onOpenDashboard={openDashboard} />
              </div>
            </>
          ) : (() => {
                                                                         
                                                                           
                                                                         
                                                                             
            type Kind = 'browser' | 'code' | 'chat' | 'scratchpad' | 'none';
            const slots: { left: Kind; topRight: Kind; bottomRight: Kind } = (layout.paneSlots as any) || {
              left: layout.browserVisible ? 'browser' : 'none',
              topRight: layout.codeVisible ? 'code' : 'none',
              bottomRight: layout.chatVisible ? 'chat' : 'none',
            };
                                                                          
                                                         
            const visibleByKind: Record<Kind, boolean> = {
              browser: layout.browserVisible,
              code: layout.codeVisible,
              chat: layout.chatVisible,
              scratchpad: layout.scratchpadVisible,
              none: false,
            };
            const mask = (k: Kind): Kind => (visibleByKind[k] ? k : 'none');
                                                                                 
                                                                            
            const immersive = !!layout.immersive;
                                                                                 
                                                                          
                                 
            const collapsedSlots = collapsePaneDeckSlots(
              {
                left: immersive ? 'browser' : mask(slots.left),
                topRight: immersive ? 'none' : mask(slots.topRight),
                bottomRight: immersive ? 'none' : mask(slots.bottomRight),
              },
              paneDeckSize,
              narrowFocusKind,
            );
            const leftK: Kind = collapsedSlots.left;
            const trK: Kind = collapsedSlots.topRight;
            const brK: Kind = collapsedSlots.bottomRight;

            function renderPane(kind: Kind): React.ReactNode {
              if (kind === 'browser') {
                                                                            
                                                                           
                                                                               
                                                                                
                return (
                  <BrowserSlot
                    activeId={activeId}
                    tree={layout.browserTree}
                    onTreeChange={(t) => setLayout({ browserTree: t })}
                  />
                );
              }
              if (kind === 'code') return <CodeEditorPane />;
              if (kind === 'chat') {
                return (
                  <SplitContainer
                    tree={layout.chatTree}
                    fallbackSessionId={activeId}
                    onTreeChange={(t) => setLayout({ chatTree: t })}
                    renderLeaf={(sessionId, ownerLabel, onClose, isPrimary, isFocused) => (
                      <ChatPane
                        registerCommandFocus={isFocused ? (fn) => (focusChatRef.current = fn) : undefined}
                        sessionIdOverride={sessionId}
                        splitLabel={ownerLabel || undefined}
                        onCloseSplit={ownerLabel && !isPrimary ? onClose : undefined}
                        onOpenDashboard={openDashboard}
                      />
                    )}
                  />
                );
              }
              if (kind === 'scratchpad') return <ScratchpadPane />;
              return null;
            }

                                                                                    
                                                                                
                                                                       
                                                                               
                                                                           
                                             
            if (!immersive && isAetherPoolActive(themeVariant, theme)) {
              return (
                <Suspense fallback={<div className="flex-1 min-h-0 bg-bg-base" />}>
                  <PoolShell
                    browser={renderPane('browser')}
                    editor={renderPane('code')}
                    chat={renderPane('chat')}
                  />
                </Suspense>
              );
            }

            const hasLeft = leftK !== 'none';
            const hasRightCol = trK !== 'none' || brK !== 'none';
            return (
              <>
                {hasLeft && (
                  <div
                    style={{ width: hasRightCol ? `${hSplit * 100}%` : '100%' }}
                    className="pane-float min-w-[180px] min-h-0 flex flex-col"
                  >
                    {renderPane(leftK)}
                  </div>
                )}
                {hasLeft && hasRightCol && (
                  <div
                    onMouseDown={startHDrag}
                    onDoubleClick={() => setHSplit(0.5)}
                    title="Drag to resize · double-click to reset to 50/50"
                                                                          
                                                                       
                                                                               
                                                                                  
                    style={{ width: 'var(--pane-gap)' }}
                    className="pane-seam-x cursor-col-resize shrink-0 z-10 select-none"
                  />
                )}
                {hasRightCol && (
                  <div
                    ref={rightRef}
                    style={{ width: hasLeft ? `${(1 - hSplit) * 100}%` : '100%' }}
                    className="min-w-[180px] min-h-0 flex flex-col"
                  >
                    {trK !== 'none' && (
                      <div
                        style={{ height: brK !== 'none' ? `${vSplit * 100}%` : '100%' }}
                        className="pane-float min-h-[150px]"
                      >
                        {renderPane(trK)}
                      </div>
                    )}
                    {trK !== 'none' && brK !== 'none' && (
                      <div
                        onMouseDown={startVDrag}
                        onDoubleClick={() => setVSplit(0.5)}
                        title="Drag to resize · double-click to reset to 50/50"
                                                                                 
                                                                                   
                        style={{ height: 'var(--pane-gap)' }}
                        className="pane-seam-y cursor-row-resize shrink-0 z-10 select-none"
                      />
                    )}
                    {brK !== 'none' && (
                      <div
                        style={{ height: trK !== 'none' ? `${(1 - vSplit) * 100}%` : '100%' }}
                        className="pane-float min-h-[200px]"
                      >
                        {renderPane(brK)}
                      </div>
                    )}
                  </div>
                )}
                {                                                                
                                                                             
                                                                                  
                                                                               
                                                                             
                                       }
                {layout.scratchpadVisible &&
                  !paneDeckNarrow &&
                  ![leftK, trK, brK].includes('scratchpad') &&
                  (hasLeft || hasRightCol) && (
                    <>
                      <div className="w-1 bg-border-subtle hover:bg-accent transition shrink-0 hidden md:block" />
                      <div className="w-72 shrink min-w-[160px] max-w-[320px] hidden md:block">
                        <ScratchpadPane />
                      </div>
                    </>
                  )}
                {layout.scratchpadVisible &&
                  ![leftK, trK, brK].includes('scratchpad') &&
                  !hasLeft &&
                  !hasRightCol && (
                    <div className="flex-1">
                      <ScratchpadPane />
                    </div>
                  )}
              </>
            );
          })()}
        </div>
      </div>
      {                                                                          
                                                                              
                                                                              
                                                                         
                                                                           
                                                                            }
      {(pendingApprovals.length > 0 || netCaptureOn) && (
        <div className="fixed bottom-3 left-3 z-40 flex flex-col items-start gap-1.5">
          {pendingApprovals.length > 0 && (
            <button
              type="button"
              onClick={() => setElxrOpen(true)}
              title={pendingApprovals
                .slice(0, 4)
                .map((r) => r.summary || r.kind || r.id)
                .join('\n')}
              aria-label={`${pendingApprovals.length} approval${pendingApprovals.length === 1 ? '' : 's'} waiting on you — open the approvals panel`}
              className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full border border-warn/40 bg-warn/15 text-warn text-[11px] font-semibold shadow-lg backdrop-blur hover:bg-warn/25 transition"
            >
              <span className="relative flex h-2 w-2">
                <span className="absolute inline-flex h-full w-full rounded-full bg-warn opacity-60 animate-ping" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-warn" />
              </span>
              {pendingApprovals.length} waiting on you
            </button>
          )}
          {netCaptureOn && (
            <span
              title="Browser network capture is armed — requests are being recorded."
              className="flex items-center gap-1.5 pl-2 pr-2.5 py-1 rounded-full border border-danger/40 bg-danger/10 text-danger text-[10px] font-mono shadow-lg backdrop-blur"
            >
              <span className="inline-flex h-1.5 w-1.5 rounded-full bg-danger animate-pulse" />
              capture
            </span>
          )}
        </div>
      )}
      {                                                                  
                                                                               
                                                           }
      <Suspense fallback={null}>
      <RoutinesModal open={routinesOpen} onClose={() => setRoutinesOpen(false)} />
      <CustomizeModal open={customizeOpen} onClose={() => setCustomizeOpen(false)} />
      <SkillMarketplaceModal open={skillsOpen} onClose={() => setSkillsOpen(false)} />
      <PluginsModal open={pluginsOpen} onClose={() => setPluginsOpen(false)} />
      <GitModal open={gitOpen} onClose={() => setGitOpen(false)} />
      <CheckpointsModal open={checkpointsOpen} onClose={() => setCheckpointsOpen(false)} />
      <AccountModal open={accountOpen} onClose={() => setAccountOpen(false)} />
      <AppLauncherModal open={appsOpen} onClose={() => setAppsOpen(false)} />
      <ProfileDashboardModal open={profileOpen} onClose={() => setProfileOpen(false)} />
      <BrowserHistoryModal open={browserHistoryOpen} onClose={() => setBrowserHistoryOpen(false)} />
      <BookmarksModal open={bookmarksOpen} onClose={() => setBookmarksOpen(false)} />
      <ElxrControlPanel open={elxrOpen} onClose={() => setElxrOpen(false)} />
      <CookieSyncModal open={cookieSyncOpen} onClose={() => setCookieSyncOpen(false)} />
      <EmailConfigModal open={emailConfigOpen} onClose={() => setEmailConfigOpen(false)} />
      <PlatformsModal open={platformsOpen} onClose={() => setPlatformsOpen(false)} />
      <PairPhoneModal open={pairPhoneOpen} onClose={() => setPairPhoneOpen(false)} />
      <KeybindingsModal open={keybindingsOpen} onClose={() => setKeybindingsOpen(false)} />
      <BackgroundTasksModal open={backgroundTasksOpen} onClose={() => setBackgroundTasksOpen(false)} />
      <ArtifactsModal open={artifactsOpen} onClose={() => setArtifactsOpen(false)} onOpenDashboard={openDashboard} />
      <GitHubModal open={githubOpen} onClose={() => setGithubOpen(false)} />
      <ActivityPanel />
      <AgentControlBanner />
      <MobileServerModal open={mobileServerOpen} onClose={() => setMobileServerOpen(false)} />
      <SessionTemplatesModal open={templatesOpen} onClose={() => setTemplatesOpen(false)} />
      <CollabSessionModal open={collabOpen} onClose={() => setCollabOpen(false)} sessionId={collabSessionId} />
      <OnboardingTour open={onboardingOpen} onClose={closeOnboardingTour} />
      <SettingsPage
        open={settingsPageOpen}
        initialTab={settingsPageTab}
        onClose={() => setSettingsPageOpen(false)}
      />
      <HistoryModal open={historyOpen} onClose={() => setHistoryOpen(false)} />
      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <LibraryModal open={libraryOpen} onClose={() => setLibraryOpen(false)} />
      <MCPModal open={mcpOpen} onClose={() => setMcpOpen(false)} />
      <GrokStudioModal
        open={grokStudioOpen}
        onClose={() => setGrokStudioOpen(false)}
        onStartLiveCall={() => { setGrokStudioOpen(false); setGrokVoiceOpen(true); }}
      />
      <VoiceCallModal open={grokVoiceOpen} onClose={() => setGrokVoiceOpen(false)} />
      <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
      <UsageModal open={usageOpen} onClose={() => setUsageOpen(false)} />
      <AgentOrientationModal open={orientationOpen} onClose={() => setOrientationOpen(false)} />
      <ToolReliabilityModal open={toolReliabilityOpen} onClose={() => setToolReliabilityOpen(false)} />
      <TaskGraphModal open={taskGraphOpen} onClose={() => setTaskGraphOpen(false)} />
      <AgentEvalHarnessModal open={evalHarnessOpen} onClose={() => setEvalHarnessOpen(false)} />
      <ProviderRouterModal open={providerRouterOpen} onClose={() => setProviderRouterOpen(false)} />
      <DiffModal open={diffOpen} onClose={() => setDiffOpen(false)} />
      <AgentEditDiffModal edit={agentEditDiff} onClose={() => setAgentEditDiff(null)} />
      <MemoryModal open={memoryOpen} onClose={() => setMemoryOpen(false)} />
      <NotesModal open={notesOpen} onClose={() => setNotesOpen(false)} />
      <NotificationsModal open={notificationsOpen} onClose={() => setNotificationsOpen(false)} />
      <ProjectsModal open={projectsOpen} onClose={() => setProjectsOpen(false)} />
      <BrowserExtensionsModal open={browserExtsOpen} onClose={() => setBrowserExtsOpen(false)} />
      <BrowserRouteModal
        open={browserRouteOpen}
        onClose={() => setBrowserRouteOpen(false)}
        client={window.api.browser.route}
      />
      <TrustedFoldersModal open={trustOpen} onClose={() => setTrustOpen(false)} />
      <TerminalModal
        open={terminalOpen}
        requestedId={terminalRequestedId}
        onClose={() => { setTerminalOpen(false); setTerminalRequestedId(null); }}
      />
      <SpacesModal open={spacesOpen} onClose={() => setSpacesOpen(false)} />
      <HooksModal open={hooksOpen} onClose={() => setHooksOpen(false)} />
      <ThemeModal open={themeOpen} onClose={() => setThemeOpen(false)} />
      <SideChatDrawer open={sideChatOpen} onClose={() => setSideChatOpen(false)} />
      <SessionPickerModal
        open={pickerState.open}
        title={pickerState.title}
        body={pickerState.body}
        onClose={() => setPickerState((s) => ({ ...s, open: false }))}
        onPick={(id) => pickerState.onPick?.(id)}
      />
      </Suspense>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
      <PermissionPrompt />
      <BrowserPermissionPrompt />
      <AgentWidgets activeSessionId={activeId ?? undefined} />
      <BackgroundSenders ids={bgSenderIds} onReady={(id) => setBgSenderIds((prev) => prev.filter((x) => x !== id))} />
      <CompactionOverlay activeSessionId={activeId ?? undefined} />
      <PersonaModal open={personaOpen} onClose={() => setPersonaOpen(false)} sessionId={activeId ?? undefined} />
      {workflowOpen && (
        <div
          className="fixed inset-0 z-[150] flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Workflow"
          tabIndex={-1}
          ref={(el) => { if (el && document.activeElement === document.body) el.focus(); }}
          onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); wfAutoDismissedRef.current = true; setWorkflowOpen(false); } }}
        >
          <div
            className="absolute inset-0 bg-black/30"
            onClick={() => { wfAutoDismissedRef.current = true; setWorkflowOpen(false); }}
            aria-hidden="true"
          />
          <div className="relative h-full w-[440px] max-w-[92vw] border-l border-border-subtle shadow-e4 animate-[apexWfDrawerIn_0.2s_ease-out]">
            <style>{`@keyframes apexWfDrawerIn { from { transform: translateX(16px); opacity: 0.6; } to { transform: translateX(0); opacity: 1; } }`}</style>
            <WorkflowPanel
              sessionId={activeId ?? undefined}
              onClose={() => { wfAutoDismissedRef.current = true; setWorkflowOpen(false); }}
              onJumpToUrl={(url, sessId) => {
                                                                                 
                try {
                  const target = sessId || activeId;
                  if (target) {
                    useSessions.getState().setActive(target);
                    window.dispatchEvent(
                      new CustomEvent('cab:navigate-browser', { detail: { url, sessionId: target } }),
                    );
                  }
                } catch {}
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
