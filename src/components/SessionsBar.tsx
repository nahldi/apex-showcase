import {
  Plus,
  X,
  Edit3,
  Pin,
  Archive,
  GitBranch,
  Copy,
  FileDown,
  Trash2,
  Activity,
  Save,
  Columns2,
  Volume2,
  VolumeX,
  ChevronRight,
  ChevronLeft,
  CalendarClock,
  Sliders,
  Sparkles,
  Puzzle,
  AppWindow,
  Star,
  History,
  Terminal,
  Brain,
  Library,
  Cable,
  Plug,
  Webhook,
  NotebookPen,
  MessageSquarePlus,
  Smartphone,
  Notebook,
  Bell,
  FolderTree,
  Layout as LayoutIcon,
  Gauge,
  ShieldCheck,
  Cookie,
  Mail,
  Palette,
  Info,
  Keyboard,
  AppWindowMac,
  MoreHorizontal,
  GitCompare,
  ExternalLink,
  Wrench,
  Share2,
  MessagesSquare,
  ArrowUpDown,
  Check,
  LayoutDashboard,
  Satellite,
  Route,
  type LucideIcon,
} from 'lucide-react';
import { useSessions, sessionsListEqual, stateSessionsChurnEqual } from '../stores/sessions';
import { BUILTIN_LAUNCHERS, BUILTIN_ACTION_LAUNCHERS } from '../lib/projectLaunchers';
import { useToast } from './ToastProvider';
import type { ManagedBrowserRouteState, ManagedBrowserRouteStatus, Dashboard, Session } from '../types';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Tooltip } from './Tooltip';
import { focusRing, focusRingInset } from './ui/cn';
import { Button, StateOrb } from './ui';
import { ContextMenu } from './ContextMenu';
import { ANTHROPIC_WORKBENCH_URL, sessionToExportContent, safeFilename, type ExportFormat } from '../lib/export';
import { PaneTogglePopover } from './PaneTogglePopover';
import { usePrompt } from '../lib/useNativePrompt';
import { summarizeBrowserRouteProfiles } from '../lib/browserStatusPresentation';
import { UsageMeter } from './UsageMeter';
import { contextWindowFor, providerForModel } from '../lib/models';
import { providerMark } from './logos';
import { entryContextFromUsage } from '../lib/cost';
import GlobalAgentRoster from './GlobalAgentRoster';

interface ToolbarProps {
  onNewSession: () => void;
  onOpenRoutines: () => void;
  onOpenCustomize: () => void;
  onOpenApps: () => void;
  onOpenLayout: () => void;
  onOpenProfile: () => void;
  onOpenSkills: () => void;
  onOpenPlugins: () => void;
  onOpenLibrary: () => void;
  onOpenMCP: () => void;
  onOpenHooks: () => void;
  onOpenMemory: () => void;
  onOpenHistory: () => void;
  onOpenGit: () => void;
  onOpenDiff: () => void;
  onOpenTerminal: () => void;
  onOpenTrust: () => void;
  onOpenTheme: () => void;
  onOpenCheckpoints: () => void;
  onOpenAbout: () => void;
  onOpenSpaces: () => void;
  onOpenUsage: () => void;
  onToggleSideChat: () => void;
  onToggleScratchpad: () => void;
  onOpenBookmarks: () => void;
  onOpenKeybindings: () => void;
  onNewWindow: () => void;
  onOpenMobile: () => void;
  onOpenNotes: () => void;
  onOpenNotifications: () => void;
  onOpenBrowserExts: () => void;
  onOpenBrowserRoute: () => void;
  onOpenElxr: () => void;
  onOpenCookieSync: () => void;
  onOpenEmailConfig: () => void;
  onOpenPlatforms: () => void;
  onOpenPairPhone: () => void;
  onOpenCollab?: (sessionId: string) => void;
                                                                        
  onOpenVantageApp?: () => void;
                                                                
  onOpenElxrApp?: () => void;
                                                                              
  onOpenGrokCreate?: () => void;
                                                                            
  onOpenDashboard?: (id: string, name?: string) => void;
}

                                                                               
                                                                                
                                                                                     
const PRIMARY: Array<{ key: keyof ToolbarProps; label: string; icon: LucideIcon }> = [
  { key: 'onOpenElxr', label: 'ELXR control panel', icon: ShieldCheck },
  { key: 'onOpenRoutines', label: 'Routines', icon: CalendarClock },
  { key: 'onOpenMCP', label: 'Connected apps', icon: Cable },
  { key: 'onOpenSkills', label: 'Skills', icon: Sparkles },
  { key: 'onOpenMemory', label: 'Memory', icon: Brain },
  { key: 'onOpenTerminal', label: 'Terminal', icon: Terminal },
  { key: 'onOpenMobile', label: 'Use Apex on your phone', icon: Smartphone },
];

                                                                         
                                                      
type SecItem = { key: keyof ToolbarProps; label: string; icon: LucideIcon };
const SECONDARY_GROUPS: Array<{ title: string; items: SecItem[] }> = [
  {
    title: 'Extend',
    items: [
      { key: 'onOpenPlugins', label: 'Plugins', icon: Puzzle },
      { key: 'onOpenBrowserExts', label: 'Browser extensions', icon: Puzzle },
      { key: 'onOpenCookieSync', label: 'Import Chrome logins', icon: Cookie },
      { key: 'onOpenEmailConfig', label: 'Email connector', icon: Mail },
      { key: 'onOpenPlatforms', label: 'Bounty platforms', icon: Plug },
      { key: 'onOpenApps', label: 'Apps', icon: AppWindow },
      { key: 'onOpenLibrary', label: 'Library', icon: Library },
      { key: 'onOpenHooks', label: 'Hooks', icon: Webhook },
    ],
  },
  {
    title: 'Sessions',
    items: [
      { key: 'onOpenBookmarks', label: 'Bookmarks', icon: Star },
      { key: 'onOpenHistory', label: 'Session history', icon: History },
      { key: 'onOpenNotes', label: 'Notes (per-session)', icon: Notebook },
      { key: 'onOpenPairPhone', label: 'Pair your phone', icon: Smartphone },
      { key: 'onOpenCheckpoints', label: 'Checkpoints', icon: Save },
      { key: 'onOpenSpaces', label: 'Spaces', icon: FolderTree },
    ],
  },
  {
    title: 'Develop',
    items: [
      { key: 'onOpenGit', label: 'Git', icon: GitBranch },
      { key: 'onOpenDiff', label: 'Diff viewer', icon: GitCompare },
      { key: 'onToggleScratchpad', label: 'Scratchpad', icon: NotebookPen },
      { key: 'onToggleSideChat', label: 'Side chat', icon: MessageSquarePlus },
    ],
  },
  {
    title: 'Account & usage',
    items: [
      { key: 'onOpenNotifications', label: 'Notifications', icon: Bell },
      { key: 'onOpenUsage', label: 'Usage', icon: Gauge },
      { key: 'onOpenProfile', label: 'Profile', icon: Activity },
    ],
  },
  {
    title: 'App',
    items: [
      { key: 'onOpenCustomize', label: 'Customize', icon: Sliders },
      { key: 'onOpenLayout', label: 'Layout', icon: LayoutIcon },
      { key: 'onOpenTheme', label: 'Theme', icon: Palette },
      { key: 'onOpenKeybindings', label: 'Keybindings', icon: Keyboard },
      { key: 'onOpenTrust', label: 'Trusted folders', icon: ShieldCheck },
      { key: 'onNewWindow', label: 'New window', icon: AppWindowMac },
      { key: 'onOpenAbout', label: 'About', icon: Info },
    ],
  },
];

                                                                                 
                                                                              
                                                                                  
type SessionSort = 'recent' | 'name' | 'created' | 'manual';
const SESSION_SORT_KEY = 'apex.sessions.sort';
const SESSION_SORT_OPTIONS: Array<{ key: SessionSort; label: string }> = [
  { key: 'recent', label: 'Recently active' },
  { key: 'name', label: 'Name (A→Z)' },
  { key: 'created', label: 'Created (newest)' },
  { key: 'manual', label: 'Manual (drag order)' },
];
function loadSessionSort(): SessionSort {
  try {
    const v = localStorage.getItem(SESSION_SORT_KEY);
    if (v === 'recent' || v === 'name' || v === 'created' || v === 'manual') return v;
  } catch {
                                                           
  }
  return 'recent';
}

interface SessionContextMetrics {
  ctxCap: number;
  ctxTokens: number;
  ctxPct: number;
}

interface SessionContextCacheEntry {
  messageCount: number;
  lastMessageId?: string;
  lastMessageStreaming: boolean;
  lastMessageUsage?: Session['messages'][number]['usage'];
  model: string;
  metrics: SessionContextMetrics;
}

                                                                                
                                                                                
                                                                                 
                                                                                
                                                                                
const sessionContextCache = new Map<string, SessionContextCacheEntry>();

function contextMetricsForSession(s: Session): SessionContextMetrics {
  const messages = s.messages || [];
  const last = messages[messages.length - 1];
  const cached = sessionContextCache.get(s.id);
  if (
    cached &&
    cached.messageCount === messages.length &&
    cached.lastMessageId === last?.id &&
    cached.lastMessageStreaming === !!last?.streaming &&
    cached.lastMessageUsage === last?.usage &&
    cached.model === s.model
  ) {
    return cached.metrics;
  }

  let reportedContextWindow: number | undefined;
  let ctxTokens = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== 'assistant' || !m.usage) continue;
    if (reportedContextWindow == null && m.usage.context_window) {
      reportedContextWindow = m.usage.context_window;
    }
    if (!ctxTokens) {
      const tokens = entryContextFromUsage(m.usage, s.model);
      if (tokens) ctxTokens = tokens;
    }
    if (reportedContextWindow != null && ctxTokens) break;
  }
  const ctxCap = reportedContextWindow || contextWindowFor(s.model);
  const metrics = {
    ctxCap,
    ctxTokens,
    ctxPct: ctxCap > 0 ? Math.min(1, ctxTokens / ctxCap) : 0,
  };
  sessionContextCache.set(s.id, {
    messageCount: messages.length,
    lastMessageId: last?.id,
    lastMessageStreaming: !!last?.streaming,
    lastMessageUsage: last?.usage,
    model: s.model,
    metrics,
  });
  return metrics;
}

   
                                                                      
                                                                              
                                                                                
                                                         
   



export function shareTargetsFor(sessions: Session[], fromId: string): Session[] {
  return sessions
    .filter(
      (s) =>
        !s.isArchived && s.id !== fromId && (s.msgTotal ?? (s.messages || []).length) > 0,
    )
    .sort((a, b) => (b.lastActivityAt || b.updatedAt || 0) - (a.lastActivityAt || a.updatedAt || 0))
    .slice(0, 12);
}

export function SessionsBar(props: ToolbarProps) {
  const ask = usePrompt();
  const { toast } = useToast();
  const {
    sessions,
    activeId,
    splitSessionId,
    streamingSessions,
    newSession,
    setActive,
    deleteSession,
    renameSession,
    pinSession,
    archiveSession,
    forkSession,
    reorderSessions,
    setSessionsDisplayOrder,
    saveCheckpoint,
    setSplitSession,
    setSessionMuted,
    shareSessionInto,
    stopSharingSessionInto,
    layout,
    setLayout,
    sessionGroups,
    createSessionGroup,
    assignSessionToGroup,
  } = useSessions((s) => s, stateSessionsChurnEqual);
                                                                         
                                                                            
  const [shareFrom, setShareFrom] = useState<{ id: string; title: string } | null>(null);
  const shareTargets = useMemo(
    () => (shareFrom ? shareTargetsFor(sessions, shareFrom.id) : []),
    [shareFrom, sessions],
  );
  const contextMetricsBySession = useMemo(() => {
    const metrics = new Map<string, SessionContextMetrics>();
    for (const session of sessions) metrics.set(session.id, contextMetricsForSession(session));
                                                                               
                                                                      
    if (sessionContextCache.size > sessions.length) {
      const live = new Set(sessions.map((session) => session.id));
      for (const id of sessionContextCache.keys()) {
        if (!live.has(id)) sessionContextCache.delete(id);
      }
    }
    return metrics;
  }, [sessions]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
                                                                             
                                                                              
                                                                             
                                            
  const [stripHovered, setStripHovered] = useState(false);
  const frozenTabOrderRef = useRef<string[] | null>(null);
                                                                             
                                                                           
  const [projectsById, setProjectsById] = useState<Record<string, { name: string; color?: string }>>({});
  useEffect(() => {
    let cancel = false;
    async function refresh() {
      const d = await window.api.projects.list();
      if (cancel) return;
      const m: Record<string, { name: string; color?: string }> = {};
      for (const p of d.projects) m[p.id] = { name: p.name, color: p.color };
      setProjectsById(m);
    }
    refresh();
    const off = window.api.projects.onChanged(refresh);
    return () => {
      cancel = true;
      off();
    };
  }, []);

                                                                             
                                                                       
                                                    
  const [spaceBySessionId, setSpaceBySessionId] = useState<
    Record<string, { id: string; name: string; color?: string }>
  >({});
  useEffect(() => {
    let cancel = false;
    async function load() {
      const s = await window.api.settings.get();
      if (cancel) return;
      const spaces = (s.spaces as Array<{ id: string; name: string; color?: string; sessionIds?: string[] }>) || [];
      const m: Record<string, { id: string; name: string; color?: string }> = {};
      for (const sp of spaces) {
        for (const sid of sp.sessionIds || []) {
          m[sid] = { id: sp.id, name: sp.name, color: sp.color };
        }
      }
      setSpaceBySessionId(m);
    }
    load();
    function onChange() { load(); }
    window.addEventListener('cab:spaces-changed', onChange);
    return () => {
      cancel = true;
      window.removeEventListener('cab:spaces-changed', onChange);
    };
  }, []);
  const [dragOver, setDragOver] = useState<string | null>(null);
                                                                             
                                                                              
                                                                         
                                                                          
                                                                            
  useEffect(() => {
    if (dragId === null) return;
    const clear = () => {
      setDragId(null);
      setDragOver(null);
    };
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, [dragId]);
  const expanded = !!layout.toolbarExpanded;
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
                                                                                  
                                                                               
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsRef = useRef<HTMLDivElement>(null);
                                                                         
  const [sessionSort, setSessionSort] = useState<SessionSort>(loadSessionSort);
  const [sortOpen, setSortOpen] = useState(false);
                                                                                
                                                                   
  const groupByWorkspace = useSessions((s) => s.groupSessionsByWorkspace);
  const sortRef = useRef<HTMLDivElement>(null);
  function chooseSort(s: SessionSort) {
    setSessionSort(s);
                                                                        
                                                                         
    frozenTabOrderRef.current = null;
    try {
      localStorage.setItem(SESSION_SORT_KEY, s);
    } catch {
                                                                         
    }
    setSortOpen(false);
  }

  useEffect(() => {
    if (!moreOpen) return;
    function onDown(e: MouseEvent) {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) setMoreOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMoreOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [moreOpen]);

  useEffect(() => {
    if (!toolsOpen) return;
    function onDown(e: MouseEvent) {
      if (toolsRef.current && !toolsRef.current.contains(e.target as Node)) setToolsOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setToolsOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [toolsOpen]);

  useEffect(() => {
    if (!sortOpen) return;
    function onDown(e: MouseEvent) {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) setSortOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setSortOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [sortOpen]);

  function startEdit(id: string, current: string) {
    setEditingId(id);
    setEditValue(current);
  }

  function commitEdit() {
    if (editingId && editValue.trim()) renameSession(editingId, editValue.trim(), 'manual');
    setEditingId(null);
  }

  async function exportSession(id: string, format: ExportFormat = 'md') {
    const fallback = useSessions.getState().sessions.find((x) => x.id === id);
    if (!fallback) return;
    try { await useSessions.getState().ensureFullHistory(id); } catch {}
    const hydrated = useSessions.getState().sessions.find((x) => x.id === id) || fallback;
    const content = sessionToExportContent(hydrated, format);
    const filename = safeFilename(hydrated.title, format === 'md' ? 'md' : 'json');
                                                                            
                                                                                
    try {
      const path = await window.api.exporter.saveSession({ format, filename, content });
      if (path) toast({ body: `Exported to ${path}`, tone: 'success' });
    } catch {
      toast({ body: 'Export failed', tone: 'error' });
    }
  }

  async function exportWorkbenchSession(id: string) {
    const fallback = useSessions.getState().sessions.find((x) => x.id === id);
    if (!fallback) return;
    try { await useSessions.getState().ensureFullHistory(id); } catch {}
    const hydrated = useSessions.getState().sessions.find((x) => x.id === id) || fallback;
    const content = sessionToExportContent(hydrated, 'workbench');
    const filename = safeFilename(hydrated.title, 'json');
    try {
      await window.api.exporter.saveSession({ format: 'workbench', filename, content });
      await window.api.clipboard.writeText(content);
    } catch {
      toast({ body: 'Export failed', tone: 'error' });
      return;
    }
    window.dispatchEvent(
      new CustomEvent('cab:navigate-browser', {
        detail: { url: ANTHROPIC_WORKBENCH_URL, sessionId: hydrated.id },
      }),
    );
  }

  const visible = sessions.filter((s) => !s.isArchived);
                                                                                  
                                                                                 
                                                                             
  const sortForDisplay = (list: typeof visible) => {
    if (sessionSort === 'manual') {
                                                                              
                                                                         
      return [...list];
    }
    if (sessionSort === 'recent') {
                                                                                  
      return [...list].sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
    }
    if (sessionSort === 'name') {
      return [...list].sort((a, b) =>
        (a.title || '').localeCompare(b.title || '', undefined, { sensitivity: 'base' }),
      );
    }
                                         
    return [...list].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  };
                                                                                
  let ordered = [
    ...sortForDisplay(visible.filter((s) => s.pinned)),
    ...sortForDisplay(visible.filter((s) => !s.pinned)),
  ];
                                                                               
                                                                               
                                                                             
                                                                            
  const freezeStrip = stripHovered || dragId !== null;
  if (freezeStrip && frozenTabOrderRef.current) {
    const pos = new Map(frozenTabOrderRef.current.map((id, i) => [id, i]));
    ordered = ordered.sort(
      (a, b) => (pos.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (pos.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }
  frozenTabOrderRef.current = ordered.map((s) => s.id);
                                                                             
                                                                              
  const groupedIds = new Set<string>(sessionGroups.flatMap((g) => g.sessionIds));
  const groupOf = (sid: string) => sessionGroups.find((g) => g.sessionIds.includes(sid)) || null;
  const ungrouped = ordered.filter((s) => !groupedIds.has(s.id));

  return (
    <div className="h-11 flex items-center gap-1 px-2 bg-transparent">
      {                                                           }
      <div className="flex items-center gap-0.5 shrink-0">
        <Tooltip label={expanded ? 'Collapse toolbar' : 'Expand toolbar'} side="bottom">
          <button
            onClick={() => setLayout({ toolbarExpanded: !expanded })}
            aria-label={expanded ? 'Collapse toolbar' : 'Expand toolbar'}
            aria-expanded={expanded}
            className={`h-7 w-7 rounded-full flex items-center justify-center transition ${focusRing} ${
              expanded
                ? 'bg-bg-elevated text-accent'
                : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
            }`}
          >
            {expanded ? <ChevronLeft size={13} /> : <ChevronRight size={13} />}
          </button>
        </Tooltip>
        {expanded && (
          <div className="flex items-center gap-0.5 pl-1 pr-1 mr-1 border-r border-border-subtle">
            {                                                                     
                                                                                   
                                                                                 
                                                                            }
            <div ref={toolsRef} className="relative">
              <Tooltip label="Tools" side="bottom">
                <button
                  onClick={() => setToolsOpen((v) => !v)}
                  aria-label="Tools"
                  aria-expanded={toolsOpen}
                  aria-haspopup="menu"
                  className={`h-7 px-2 rounded-full flex items-center gap-1 text-[11px] transition shrink-0 ${focusRing} ${
                    toolsOpen
                      ? 'bg-bg-elevated text-text-primary'
                      : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
                  }`}
                >
                  <Wrench size={13} />
                  <span className="hidden xl:inline">Tools</span>
                </button>
              </Tooltip>
              {toolsOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-1.5 z-30 w-56 max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-y-auto rounded-xl bg-bg-overlay shadow-e3 py-1.5 animate-fade-in"
                >
                  {PRIMARY.map(({ key, label, icon: Icon }) => {
                    const handler = (props as any)[key] as (() => void) | undefined;
                    if (!handler) return null;
                    const isElxr = key === 'onOpenElxr';
                    return (
                      <button
                        key={key}
                        onClick={() => {
                          handler();
                          setToolsOpen(false);
                        }}
                        role="menuitem"
                        className={`w-full flex items-center gap-2 px-3 py-1.5 hover:bg-bg-hover transition text-xs ${focusRing} ${
                          isElxr ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        <Icon size={12} />
                        <span className="flex-1 text-left">{label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div ref={moreRef} className="relative">
              <Tooltip label="More tools" side="bottom">
                <button
                  onClick={() => setMoreOpen((v) => !v)}
                  aria-label="More tools"
                  aria-expanded={moreOpen}
                  aria-haspopup="menu"
                  className={`h-7 px-2 rounded-full flex items-center gap-1 text-[11px] transition shrink-0 ${focusRing} ${
                    moreOpen
                      ? 'bg-bg-elevated text-text-primary'
                      : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
                  }`}
                >
                  <MoreHorizontal size={13} />
                  <span className="hidden xl:inline">More</span>
                </button>
              </Tooltip>
              {moreOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-1.5 z-30 w-60 max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-y-auto rounded-xl bg-bg-overlay shadow-e3 py-1.5 animate-fade-in"
                >
                  {SECONDARY_GROUPS.map((g, gi) => (
                    <div key={g.title}>
                      {gi > 0 && <div className="h-px bg-border-subtle my-1 mx-2" />}
                      <div className="eyebrow px-3 pt-1.5 pb-0.5">
                        {g.title}
                      </div>
                      {g.items.map(({ key, label, icon: Icon }) => {
                        const handler = (props as any)[key] as (() => void) | undefined;
                        if (!handler) return null;
                        return (
                          <button
                            key={key}
                            onClick={() => {
                              handler();
                              setMoreOpen(false);
                            }}
                            role="menuitem"
                            className={`w-full flex items-center gap-2 px-3 py-1.5 hover:bg-bg-hover text-text-secondary hover:text-text-primary transition text-xs ${focusRing}`}
                          >
                            <Icon size={12} />
                            <span className="flex-1 text-left">{label}</span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {                                                                   
                                                                              
                                                                                 
                                                                               
                               }
      {expanded && (
      <div ref={sortRef} className="relative shrink-0">
        <Tooltip
          label={`Sort sessions: ${SESSION_SORT_OPTIONS.find((o) => o.key === sessionSort)?.label || ''}`}
          side="bottom"
        >
          <button
            onClick={() => setSortOpen((v) => !v)}
            aria-label="Sort sessions"
            aria-expanded={sortOpen}
            aria-haspopup="menu"
            className={`h-7 w-7 rounded-full flex items-center justify-center transition shrink-0 ${focusRing} ${
              sortOpen
                ? 'bg-bg-elevated text-text-primary'
                : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
            }`}
          >
            <ArrowUpDown size={13} />
          </button>
        </Tooltip>
        {sortOpen && (
          <div
            role="menu"
            className="absolute left-0 top-full mt-1.5 z-30 w-44 rounded-xl bg-bg-overlay shadow-e3 py-1.5 animate-fade-in"
          >
            <div className="eyebrow px-3 pt-1 pb-0.5">
              Sort sessions
            </div>
            {SESSION_SORT_OPTIONS.map(({ key, label }) => {
              const selected = key === sessionSort;
              return (
                <button
                  key={key}
                  onClick={() => chooseSort(key)}
                  role="menuitemradio"
                  aria-checked={selected}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 hover:bg-bg-hover transition text-xs ${focusRing} ${
                    selected ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  <span className="w-3 flex items-center justify-center">
                    {selected && <Check size={12} />}
                  </span>
                  <span className="flex-1 text-left">{label}</span>
                </button>
              );
            })}
            <div className="my-1 border-t border-border-subtle" />
            <button
              onClick={() => useSessions.getState().setGroupSessionsByWorkspace(!groupByWorkspace)}
              role="menuitemcheckbox"
              aria-checked={groupByWorkspace}
              className={`w-full flex items-center gap-2 px-3 py-1.5 hover:bg-bg-hover transition text-xs ${focusRing} ${
                groupByWorkspace ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              <span className="w-3 flex items-center justify-center">
                {groupByWorkspace && <Check size={12} />}
              </span>
              <span className="flex-1 text-left">Group by workspace</span>
            </button>
          </div>
        )}
      </div>
      )}

      {                                                                         
                                                                                       }
      <div
        className="flex items-center gap-1 flex-1 overflow-x-auto scrollbar-thin"
        onPointerEnter={() => setStripHovered(true)}
        onPointerLeave={() => setStripHovered(false)}
      >
        {ungrouped.length === 0 && (
          <div className="text-[11px] text-text-muted italic px-2">No sessions</div>
        )}
        {ungrouped.map((s) => {
          const active = s.id === activeId;
          const provider = s.provider || providerForModel(s.model);
          const inSplit = s.id === splitSessionId;
          const streaming = !!streamingSessions[s.id];
          const sharingTargetsCount = sessions.filter((target) => target.sharedSessionIds?.includes(s.id)).length;
          const isDragOver = dragOver === s.id && dragId !== s.id;
                                                                            
                                                                                
                                                                               
                                                                               
                                                
          const { ctxCap, ctxTokens, ctxPct } = contextMetricsBySession.get(s.id) ?? contextMetricsForSession(s);
          const items = [
            { label: s.pinned ? 'Unpin' : 'Pin', icon: <Pin size={11} className={s.pinned ? 'rotate-45' : ''} />, onClick: () => pinSession(s.id, !s.pinned) },
            {
              label: inSplit ? 'Close split view' : 'Open in split view',
              icon: <Columns2 size={11} />,
              onClick: () => setSplitSession(inSplit ? null : s.id),
            },
            {
              label: 'Open as side window',
              icon: <ExternalLink size={11} />,
              onClick: () => window.api.window.openSessionWindow(s.id),
            },
            {
                                                                                 
                                                                                 
              label: s.muted ? 'Unmute browser audio' : 'Mute browser audio',
              icon: s.muted ? <VolumeX size={11} /> : <Volume2 size={11} />,
              onClick: () => setSessionMuted(s.id, !s.muted),
            },
            { label: 'Share live session', icon: <Share2 size={11} />, onClick: () => props.onOpenCollab?.(s.id) },
            {
                                                                               
                                                                                
              label: sharingTargetsCount > 0 ? `Manage shared context (${sharingTargetsCount}) →` : 'Share with session →',
              icon: <MessagesSquare size={11} />,
              onClick: () => setShareFrom({ id: s.id, title: s.title }),
            },
            { label: 'Rename', icon: <Edit3 size={11} />, onClick: () => startEdit(s.id, s.title) },
            { label: 'Fork', icon: <GitBranch size={11} />, onClick: () => forkSession(s.id) },
            { label: 'Save checkpoint', icon: <Save size={11} />, onClick: () => saveCheckpoint(s.id) },
            { label: 'Copy title', icon: <Copy size={11} />, onClick: () => window.api.clipboard.writeText(s.title) },
            { label: 'Export as Markdown', icon: <FileDown size={11} />, onClick: () => exportSession(s.id) },
                                                                                
            ...(providerForModel(s.provider || s.model) === 'claude'
              ? [{ label: 'Export to Workbench', icon: <FileDown size={11} />, onClick: () => exportWorkbenchSession(s.id) }]
              : []),
            { separator: true, label: '' },
            ...(groupOf(s.id)
              ? [{ label: 'Remove from group', icon: <FolderTree size={11} />, onClick: () => assignSessionToGroup(s.id, null) }]
              : []),
            ...sessionGroups
              .filter((g) => !g.sessionIds.includes(s.id))
              .map((g) => ({
                label: `Move to: ${g.name}`,
                icon: <FolderTree size={11} />,
                onClick: () => assignSessionToGroup(s.id, g.id),
              })),
            {
              label: 'Move to new group...',
              icon: <Plus size={11} />,
              onClick: async () => {
                const name = await ask.prompt('Name the new group', { title: 'New group', placeholder: 'Group name' });
                if (name && name.trim()) {
                  const gid = createSessionGroup(name.trim());
                  assignSessionToGroup(s.id, gid);
                }
              },
            },
            { separator: true, label: '' },
            { label: 'Archive', icon: <Archive size={11} />, onClick: () => archiveSession(s.id, true) },
            {
              label: 'Delete',
              icon: <Trash2 size={11} />,
              destructive: true,
              onClick: async () => {
                if (await ask.confirm(`Delete "${s.title}"?`, { okLabel: 'Delete', danger: true })) deleteSession(s.id);
              },
            },
          ];
          return (
            <ContextMenu key={s.id} items={items}>
              {(open) => (
                <div
                  draggable
                  onDragStart={(e) => {
                    setDragId(s.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('application/x-cab-session', s.id);
                    e.dataTransfer.setData('text/plain', s.title);
                  }}
                  onDragEnd={() => {
                    setDragId(null);
                    setDragOver(null);
                  }}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragId !== s.id && dragOver !== s.id) setDragOver(s.id);
                  }}
                  onDragLeave={(e) => {
                                                                                
                                                                                 
                                                           
                    const cur = e.currentTarget as HTMLElement;
                    const to = e.relatedTarget as Node | null;
                    if (!to || !cur.contains(to)) setDragOver(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragId && dragId !== s.id) {
                                                                                 
                                                                                  
                                                                                   
                                                                                   
                                                                              
                                                                             
                      if (sessionSort !== 'manual') {
                        setSessionsDisplayOrder(ordered.map((x) => x.id));
                        chooseSort('manual');
                      }
                      reorderSessions(dragId, s.id);
                      frozenTabOrderRef.current = null;
                    }
                    setDragId(null);
                    setDragOver(null);
                  }}
                  onClick={() => setActive(s.id)}
                  onContextMenu={open}
                  onDoubleClick={() => startEdit(s.id, s.title)}
                                                                                
                                                                               
                                                                              
                                                                                
                                                   
                  role="button"
                  tabIndex={0}
                  aria-label={`Session: ${s.title}`}
                  aria-current={active ? 'page' : undefined}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActive(s.id);
                    }
                  }}
                  title={`${s.title}${ctxTokens > 0 ? `\nContext: ${ctxTokens.toLocaleString()} / ${ctxCap.toLocaleString()} tokens (${Math.round(ctxPct * 100)}%)` : ''}\nDrag onto a chat or browser pane edge to split.`}
                  className={`group lift relative overflow-hidden h-7 pl-3 pr-1.5 rounded-full flex items-center gap-1.5 text-[12px] whitespace-nowrap shrink-0 max-w-[200px] cursor-pointer ${focusRingInset} ${
                    active
                      ? 'tab-raised text-text-primary font-medium'
                      : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
                  } ${streaming ? 'is-working' : ''} ${isDragOver ? 'ring-1 ring-accent ring-inset' : ''} ${dragId === s.id ? 'opacity-50' : ''}`}
                >
                  {                                                              
                                                                               }
                  <span
                    aria-hidden
                    className="absolute left-1.5 top-1/2 -translate-y-1/2 h-3.5 w-[3px] rounded-full"
                    style={{ background: `rgb(var(--provider-${provider}-rgb))`, opacity: active ? 0.95 : 0.6 }}
                  />
                  {streaming ? (
                                                                            
                                                                             
                                                                  
                    <StateOrb state="working" size="xs" className="shrink-0" />
                  ) : s.pinned ? (
                    <Pin size={10} className="rotate-45 text-accent shrink-0" />
                  ) : (
                    <div
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        s.messages?.[s.messages.length - 1]?.error
                          ? 'bg-danger'
                          : !active && (s.unreadCount || 0) > 0
                            ? 'bg-success'
                            : active
                              ? 'bg-accent'
                              : 'bg-text-muted'
                      }`}
                      title={
                        s.messages?.[s.messages.length - 1]?.error
                          ? 'Error in last turn'
                          : !active && (s.unreadCount || 0) > 0
                            ? 'Ready · new reply to review'
                            : active
                              ? 'Active'
                              : 'Idle'
                      }
                    />
                  )}
                  {editingId === s.id ? (
                    <input
                      autoFocus
                      value={editValue}
                      maxLength={120}
                      onChange={(e) => setEditValue(e.target.value)}
                      onBlur={commitEdit}
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') commitEdit();
                        if (e.key === 'Escape') setEditingId(null);
                      }}
                      className="bg-transparent outline-none border-b border-accent text-[12px] min-w-32"
                    />
                  ) : (
                    <>
                      {s.projectId && projectsById[s.projectId] && (
                        <span
                                                                                 
                                                                                   
                                                                                 
                                                                       
                          className={`px-1 py-0.5 rounded text-[10px] uppercase tracking-wider bg-accent/15 text-accent border border-accent/30 max-w-20 truncate ${
                            active ? '' : 'hidden group-hover:inline-block'
                          }`}
                          title={`Project: ${projectsById[s.projectId].name}`}
                        >
                          {projectsById[s.projectId].name}
                        </span>
                      )}
                      {spaceBySessionId[s.id] && (
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: spaceBySessionId[s.id].color || 'rgb(var(--accent-rgb))',
                          }}
                          title={`Space: ${spaceBySessionId[s.id].name}`}
                        />
                      )}
                      {(() => {
                                                                                     
                                                                                    
                        const Mark = providerMark(s.provider || s.model);
                        return Mark ? (
                          <span
                            className="shrink-0 inline-flex"
                            style={{ color: `rgb(var(--provider-${provider}-rgb))` }}
                          >
                            <Mark size={11} />
                          </span>
                        ) : null;
                      })()}
                      <span className="max-w-52 truncate">{s.title}</span>
                    </>
                  )}
                  {inSplit && (
                    <span className="px-1 py-0.5 rounded text-[10px] uppercase tracking-wider bg-accent/15 text-accent border border-accent/30 hidden lg:inline">
                      Split
                    </span>
                  )}
                  {!active && (s.unreadCount || 0) > 0 && (
                    <span
                      className="min-w-[16px] h-[16px] px-1 rounded-full bg-accent text-accent-foreground text-[10px] font-bold flex items-center justify-center"
                      title={`${s.unreadCount} new message${s.unreadCount === 1 ? '' : 's'}`}
                    >
                      {(s.unreadCount || 0) > 9 ? '9+' : s.unreadCount}
                    </span>
                  )}
                  {ctxTokens > 0 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setActive(s.id);
                        window.dispatchEvent(new CustomEvent('cab:show-context-usage', { detail: { sessionId: s.id } }));
                      }}
                      title={`Context: ${ctxTokens.toLocaleString()} / ${ctxCap.toLocaleString()} tokens (${Math.round(ctxPct * 100)}%)`}
                      aria-label={`Show context usage for ${s.title}`}
                                                                                 
                                                                                   
                                                                               
                      className={`h-4 w-4 rounded-full p-[2px] shrink-0 opacity-80 hover:opacity-100 transition ${focusRingInset} ${
                                                                                     
                                                                                      
                                                                                
                        active ? 'flex' : 'hidden group-hover:flex group-focus-within:flex'
                      }`}
                      style={{
                        background: `conic-gradient(${
                          ctxPct > 0.9
                            ? 'rgb(var(--danger-rgb))'
                            : ctxPct > 0.7
                              ? 'rgb(var(--warn-rgb))'
                              : 'rgb(var(--accent-rgb))'
                        } ${ctxPct * 360}deg, rgb(var(--bg-elevated-rgb)) 0deg)`,
                      }}
                    >
                      <span className="block h-full w-full rounded-full bg-bg-panel border border-border-subtle" />
                    </button>
                  )}
                  <button
                    onClick={async (e) => {
                      e.stopPropagation();
                      if (await ask.confirm(`Delete "${s.title}"?`, { okLabel: 'Delete', danger: true })) deleteSession(s.id);
                    }}
                    title="Delete session"
                    aria-label={`Delete ${s.title}`}
                                                                                      
                                                                                      
                                                                   
                    className={`hover-reveal opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-0.5 rounded text-text-tertiary hover:bg-bg-hover hover:text-danger transition ${focusRingInset}`}
                  >
                    <X size={11} />
                  </button>
                </div>
              )}
            </ContextMenu>
          );
        })}

        <Tooltip label="New session · Ctrl+N" side="bottom">
          <button
            onClick={() => newSession()}
            className={`h-7 w-7 ml-1 rounded-full flex items-center justify-center text-text-tertiary hover:bg-bg-hover hover:text-accent transition shrink-0 ${focusRing}`}
                                                                                 
                                                                                 
                                                              
            aria-label="New session"
          >
            <Plus size={13} />
          </button>
        </Tooltip>
      </div>

      {                                                                 
                                                                         
                                                                            
                                                                         
                                                                            
                                             }
      <BrowserRoutePill onOpen={props.onOpenBrowserRoute} />
      <ToolbarActions
        onOpenUsage={props.onOpenUsage}
        onOpenVantageApp={props.onOpenVantageApp}
        onOpenElxrApp={props.onOpenElxrApp}
        onOpenGrokCreate={props.onOpenGrokCreate}
        onOpenDashboard={props.onOpenDashboard}
      />
      {shareFrom && (
                                                                             
                                                                          
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/40"
          onMouseDown={() => setShareFrom(null)}
        >
          <div
            role="dialog"
            aria-label={`Share "${shareFrom.title}" with another session`}
            className="w-72 max-h-96 overflow-y-auto rounded-xl bg-bg-overlay shadow-e4 p-1.5"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div className="px-2 py-1.5 border-b border-border-subtle mb-1">
              <div className="eyebrow">Share or stop live context…</div>
              <div className="mt-1 flex items-center gap-1.5 text-xs text-text-primary">
                <MessagesSquare size={11} className="shrink-0 text-text-tertiary" />
                <span className="truncate font-medium">{shareFrom.title}</span>
                {shareFolderName(sessions.find((x) => x.id === shareFrom.id)?.workspaceDir) && (
                  <span className="shrink-0 text-[10px] text-text-tertiary">· {shareFolderName(sessions.find((x) => x.id === shareFrom.id)?.workspaceDir)}</span>
                )}
              </div>
            </div>
            {shareTargets.length === 0 ? (
              <div className="px-2 py-2 text-xs text-text-tertiary">No other sessions.</div>
            ) : (
              shareTargets.map((t) => {
                const tf = shareFolderName(t.workspaceDir);
                const sharingLive = t.sharedSessionIds?.includes(shareFrom.id) === true;
                return (
                <button
                  key={t.id}
                  className={`w-full text-left px-2 py-1.5 rounded-md border transition-colors ${sharingLive ? 'bg-accent/10 border-accent/20 hover:bg-accent/15' : 'border-transparent hover:bg-bg-hover'} ${focusRing}`}
                  onClick={() => {
                    const r = sharingLive
                      ? stopSharingSessionInto(shareFrom.id, t.id)
                      : shareSessionInto(shareFrom.id, t.id);
                    toast(r.ok
                      ? {
                          body: sharingLive
                            ? `Stopped sharing “${shareFrom.title}” with “${t.title}”`
                            : `Sharing “${shareFrom.title}” live with “${t.title}”`,
                          tone: 'success',
                        }
                      : { body: r.error || (sharingLive ? 'Stop sharing failed' : 'Share failed'), tone: 'error' });
                    setShareFrom(null);
                  }}
                >
                  <div className="flex items-center gap-1.5 text-xs text-text-primary">
                    {sharingLive && <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" aria-hidden="true" />}
                    <span className="truncate">{t.title}</span>
                    {t.id === activeId && <span className="shrink-0 text-[9px] uppercase tracking-wide text-text-tertiary border border-border-subtle rounded px-1 py-px">active</span>}
                    <span className={`ml-auto shrink-0 text-[9px] uppercase tracking-wide ${sharingLive ? 'text-accent' : 'text-text-muted'}`}>
                      {sharingLive ? 'Stop sharing' : 'Share'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] text-text-tertiary">
                    {tf ? <span className="truncate">{tf}</span> : <span />}
                    {sharingLive && <span className="shrink-0">Sharing live</span>}
                  </div>
                </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

                                                                                     
                                                                           
                                                                                  
const BROWSER_ROUTE_DOT: Record<ManagedBrowserRouteStatus, string> = {
  direct: 'bg-text-muted',
  blocked: 'bg-danger',
  connecting: 'bg-accent animate-pulse-soft motion-reduce:animate-none',
  verifying: 'bg-warn animate-pulse-soft motion-reduce:animate-none',
  active: 'bg-success',
  provider_unavailable: 'bg-danger',
};

function BrowserRoutePill({ onOpen }: { onOpen: () => void }) {
  const [route, setRoute] = useState<ManagedBrowserRouteState | null>(null);

  useEffect(() => {
    let alive = true;
    const off = window.api.browser.route.onChanged((next) => {
      if (alive) setRoute(next);
    });
    void window.api.browser.route.getState()
      .then((next) => {
        if (alive) setRoute(next);
      })
      .catch(() => {
        if (alive) setRoute(null);
      });
    return () => {
      alive = false;
      off();
    };
  }, []);

  const summary = route
    ? summarizeBrowserRouteProfiles(route.profiles.length
      ? route.profiles
      : [{ profileId: 'default-shared', status: route.providerState === 'provider_unavailable' ? 'provider_unavailable' : 'direct' }])
    : null;
  const profileStatus = summary?.defaultStatus ?? 'provider_unavailable';
  const status = summary?.label ?? 'Unavailable';
  return (
    <Tooltip label={`Browser VPN: ${status}`} side="bottom">
      <Button
        variant="ghost"
        size="sm"
        onClick={onOpen}
        aria-label={`Browser VPN: ${status}`}
        leftIcon={<Route size={13} />}
        className="shrink-0 !px-2"
      >
        <span className="hidden xl:inline">Browser VPN</span>
        <span
          className={`h-1.5 w-1.5 rounded-full ${route ? BROWSER_ROUTE_DOT[profileStatus] : 'bg-text-muted'}`}
          aria-hidden="true"
        />
        <span className="hidden 2xl:inline font-mono text-[10px] uppercase tracking-wider text-text-tertiary">
          {status}
        </span>
      </Button>
    </Tooltip>
  );
}

function shareFolderName(dir?: string | null): string {
  if (!dir) return '';
  const parts = dir.replace(/[\\/]+$/, '').split(/[\\/]/);
  return parts[parts.length - 1] || '';
}

                                                                             
                                                                              
                                                                             
                                   
function WorkspacePill({ vertical = false }: { vertical?: boolean }) {
                                                                                 
                                                                              
  const sessions = useSessions((s) => s.sessions, sessionsListEqual);
  const activeId = useSessions((s) => s.activeId);
  const updateSession = useSessions((s) => s.updateSession);
  const activeSession = sessions.find((x) => x.id === activeId);
  if (!activeSession) return null;
  const ws = activeSession.workspaceDir;
  const folderSvg = (
    <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
      <path d="M1.5 4.5A1.5 1.5 0 0 1 3 3h3.59a1.5 1.5 0 0 1 1.06.44l.91.92a1.5 1.5 0 0 0 1.06.44H13a1.5 1.5 0 0 1 1.5 1.5v5A1.5 1.5 0 0 1 13 12.8H3A1.5 1.5 0 0 1 1.5 11.3v-6.8Z" stroke="currentColor" strokeWidth="1.3" />
    </svg>
  );
  const pickFolder = async () => {
    const dir = await window.api.workspace.pick();
    if (dir) updateSession(activeSession.id, { workspaceDir: dir });
  };
  const name = ws ? ws.split(/[/\\]/).filter(Boolean).pop() || ws : '';

  if (vertical) {
    return (
      <Tooltip label={ws ? `Workspace: ${name}` : 'Set workspace folder'} side="right">
        <button
          onClick={ws ? () => window.api.workspace.openInExplorer(ws) : pickFolder}
          aria-label={ws ? `Open workspace folder ${ws}` : 'Pick a workspace folder for this session'}
          className={`h-7 w-8 rounded-full flex items-center justify-center transition shrink-0 ${focusRing} ${
            ws
              ? 'bg-bg-input border border-border-subtle text-text-secondary hover:text-text-primary hover:border-accent/30'
              : 'bg-bg-input border border-dashed border-border-subtle text-text-tertiary hover:text-text-primary hover:border-accent/30'
          }`}
        >
          {folderSvg}
        </button>
      </Tooltip>
    );
  }

  return (
    <div className="shrink-0 pl-1.5 ml-1 border-l border-border-subtle flex items-center">
      {ws ? (
        <button
          onClick={() => window.api.workspace.openInExplorer(ws)}
          title={`Workspace: ${ws}`}
          aria-label={`Open workspace folder ${ws}`}
          className={`h-7 px-2.5 rounded-full flex items-center gap-1.5 bg-bg-input border border-border-subtle text-text-secondary hover:text-text-primary hover:border-accent/30 transition shrink-0 max-w-[180px] ${focusRing}`}
        >
          {folderSvg}
          <span className="font-mono text-[11px] truncate">{name}</span>
        </button>
      ) : (
        <button
          onClick={pickFolder}
          title="Pick a workspace folder for this session"
          aria-label="Pick a workspace folder for this session"
          className={`h-7 px-2.5 rounded-full flex items-center gap-1.5 bg-bg-input border border-dashed border-border-subtle text-text-tertiary hover:text-text-primary hover:border-accent/30 transition shrink-0 ${focusRing}`}
        >
          {folderSvg}
          <span className="text-[11px]">Set folder</span>
        </button>
      )}
    </div>
  );
}

export interface ToolbarActionsProps {
                                                                                  
  vertical?: boolean;
                                                                               
                                                                              
  railExpanded?: boolean;
  onOpenUsage: () => void;
  onOpenVantageApp?: () => void;
  onOpenElxrApp?: () => void;
  onOpenGrokCreate?: () => void;
  onOpenDashboard?: (id: string, name?: string) => void;
}

                                                                        
                                                                             
                                                                          
                                                                              
                                                                           
export function ToolbarActions({
  vertical = false,
  railExpanded = true,
  onOpenUsage,
  onOpenVantageApp,
  onOpenElxrApp,
  onOpenGrokCreate,
  onOpenDashboard,
}: ToolbarActionsProps) {
  const apps = (
    <AppsLauncher
      vertical={vertical}
      onOpenGrokCreate={onOpenGrokCreate}
      onOpenVantageApp={onOpenVantageApp}
      onOpenElxrApp={onOpenElxrApp}
      onOpenDashboard={onOpenDashboard}
    />
  );

  if (vertical) {
    return (
      <div className="flex flex-col items-center gap-1">
        <WorkspacePill vertical />
        {apps}
        <GlobalAgentRoster vertical />
        <ActivityPill vertical />
        {railExpanded && <UsageMeter onOpenUsage={onOpenUsage} />}
        <PaneTogglePopover />
      </div>
    );
  }

  return (
    <>
      <WorkspacePill />
      {apps}
      {                                                                           }
      <div className="shrink-0 pl-1.5 ml-1 border-l border-border-subtle flex items-center gap-0.5">
        <GlobalAgentRoster />
        <ActivityPill />
        <UsageMeter onOpenUsage={onOpenUsage} />
        <PaneTogglePopover />
      </div>
    </>
  );
}

                                                                                
                                                                          
                                                                           
                                                                                 
                                                                              
                                                                              
                                                                               
function ActivityPill({ vertical = false }: { vertical?: boolean }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const list = await window.api.procs.list();
        if (!alive) return;
        setCount(Array.isArray(list) ? list.filter((p) => p.kind !== 'mcp' && p.status !== 'exited').length : 0);
      } catch {              }
    };
    tick();
    const id = setInterval(tick, 6000);
    return () => { alive = false; clearInterval(id); };
  }, []);

  return (
    <Tooltip label={count > 0 ? `${count} background process${count === 1 ? '' : 'es'} running · open Activity` : 'Activity'} side={vertical ? 'right' : 'bottom'}>
      <button
        onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'activity' }))}
        aria-label="Open activity panel"
                                                                             
                                                                              
                                                                               
        className={`relative h-7 px-2 rounded-full flex items-center gap-1.5 transition shrink-0 ${focusRing} ${
          count > 0
            ? 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
            : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
        }`}
      >
        <Activity size={13} />
        {count > 0 && (
          <>
            <span className="text-[10px] font-semibold tabular-nums">{count}</span>
            <span
              className="absolute -right-0 -top-0 h-1.5 w-1.5 rounded-full bg-success animate-pulse-soft"
              style={{ boxShadow: '0 0 8px var(--cd-okglow)' }}
            />
          </>
        )}
      </button>
    </Tooltip>
  );
}

                                                                              
                                                                                
                                                                                 
                                                                              
                                                                             
                                                                
                                                                                  
                                                                               
function AppsLauncher({
  onOpenGrokCreate,
  onOpenVantageApp,
  onOpenElxrApp,
  onOpenDashboard,
  vertical = false,
}: {
  onOpenGrokCreate?: () => void;
  onOpenVantageApp?: () => void;
  onOpenElxrApp?: () => void;
  onOpenDashboard?: (id: string, name?: string) => void;
                                                                             
                                                                                
  vertical?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { prompt, confirm } = usePrompt();
  const { toast: appsToast } = useToast();
  const activeWorkspace = useSessions((state) => {
    const active = state.sessions.find((session) => session.id === state.activeId);
    return String(active?.workspaceDir || active?.cwd || '').trim();
  });
                                                                   
                                                                                 
  const [dashboards, setDashboards] = useState<Dashboard[]>([]);
  useEffect(() => {
    let cancel = false;
    const refresh = async () => {
      try {
        const d = await window.api.dashboards?.list?.();
        if (!cancel && d) setDashboards(d.dashboards || []);
      } catch {              }
    };
    void refresh();
    const off = window.api.dashboards?.onChanged?.(refresh);
    return () => { cancel = true; off?.(); };
  }, []);

                                                                                   
                                                                                     
                                                                         
                                                                          
  const renameDashboard = async (d: Dashboard) => {
    const next = await prompt('Rename dashboard', { title: 'Rename dashboard', defaultValue: d.name, placeholder: d.name, okLabel: 'Rename' });
    const nm = (next || '').trim();
    if (!nm || nm === d.name) return;
    const r = await window.api.dashboards?.rename?.(d.id, nm);
    if (!r?.ok) appsToast({ tone: 'error', title: 'Rename failed', body: r?.error || 'Could not rename dashboard.' });
  };
  const duplicateDashboard = async (d: Dashboard) => {
    const r = await window.api.dashboards?.duplicate?.(d.id);
    if (!r?.ok) appsToast({ tone: 'error', title: 'Duplicate failed', body: r?.error || 'Could not duplicate dashboard.' });
  };
  const removeDashboard = async (d: Dashboard) => {
    const ok = await confirm(`Remove the "${d.name}" dashboard? Its files stay in the workspace; only the menu entry is removed.`, { okLabel: 'Remove', danger: true });
    if (!ok) return;
    const r = await window.api.dashboards?.remove?.(d.id);
    if (!r?.ok) appsToast({ tone: 'error', title: 'Remove failed', body: r?.error || 'Could not remove dashboard.' });
  };
                                                                                    
                                                                           
  const newDashboard = async () => {
    setOpen(false);
    const r = await window.api.dashboards?.create?.({});
    if (!r?.ok) appsToast({ tone: 'error', title: 'Create failed', body: r?.error || 'Could not create dashboard.' });
  };
  const uploadHtml = async () => {
    setOpen(false);
    const r = await window.api.dashboards?.importFile?.({});
    if (r && !r.ok && !r.canceled) appsToast({ tone: 'error', title: 'Upload failed', body: r?.error || 'Could not upload dashboard.' });
  };
  const openBrainInObsidian = async () => {
    setOpen(false);
    if (!activeWorkspace) {
      appsToast({ tone: 'error', title: 'Second Brain', body: 'Set a workspace folder for this session first.' });
      return;
    }
    try {
      const result = await window.api.brain.open(activeWorkspace);
      if (!result?.ok) {
        appsToast({ tone: 'error', title: 'Could not open Second Brain', body: result?.error || 'Obsidian did not open.' });
        return;
      }
      if (result.obsidianInstalled === false) {
        const downloadUrl = result.downloadUrl || 'https://obsidian.md/download';
        appsToast({
          tone: 'info',
          title: 'Obsidian not installed',
          body: `${result.hint || 'Opened your brain folder instead.'} - get it at ${downloadUrl}`,
        });
        return;
      }
      if (result.opened) {
        appsToast({ tone: 'success', title: 'Opening in Obsidian', body: 'Your brain vault is opening.' });
        return;
      }
      appsToast({
        tone: 'warn',
        title: 'Could not launch Obsidian',
        body: result.hint || "Opened the brain folder; use Obsidian's 'Open folder as vault' on it.",
      });
    } catch (error) {
      appsToast({
        tone: 'error',
        title: 'Could not open Second Brain',
        body: error instanceof Error ? error.message : 'Obsidian did not open.',
      });
    }
  };
  const dashBasename = (dir: string) => (dir || '').replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() || dir;

  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [open]);

                                                                                 
                                           
  const builtinHandler = (id: 'elxr' | 'vantage') =>
    id === 'elxr' ? onOpenElxrApp : onOpenVantageApp;
  const builtins = BUILTIN_LAUNCHERS.filter((b) => builtinHandler(b.id));

                                                                               
                                                                                
                                                                               
  const { toast } = useToast();
  const isWindows = /Windows/i.test(navigator.userAgent);
  const actionLaunchers = BUILTIN_ACTION_LAUNCHERS.filter((a) => !a.windowsOnly || isWindows);
  const runActionLauncher = async (action: 'embed-roblox-studio') => {
    setOpen(false);
    if (action === 'embed-roblox-studio') {
      try {
        const r = await window.api.embed.openRobloxStudio(useSessions.getState().activeId ?? undefined);
        if (!r?.ok) {
          toast({ tone: 'error', title: 'Roblox Studio', body: r?.error || 'Could not open Roblox Studio (is it installed?).' });
        }
      } catch (e) {
        toast({ tone: 'error', title: 'Roblox Studio', body: e instanceof Error ? e.message : 'Could not open Roblox Studio.' });
      }
    }
  };

  return (
    <div ref={ref} className="relative shrink-0">
      <Tooltip label="Projects, dashboards, Grok" side={vertical ? 'right' : 'bottom'}>
        <button
          onClick={() => setOpen((v) => !v)}
          aria-label="Projects and dashboards"
          aria-expanded={open}
          aria-haspopup="menu"
          className={`h-7 rounded-full flex items-center gap-1.5 transition shrink-0 ${focusRing} ${
            vertical ? 'w-8 justify-center' : 'px-2'
          } ${
            open
              ? 'bg-bg-elevated text-accent'
              : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
          }`}
        >
          <LayoutIcon size={13} />
          {!vertical && (
            <span className="hidden lg:inline text-[10px] font-semibold uppercase tracking-wider">Apps</span>
          )}
        </button>
      </Tooltip>
      {open && (
        <div
          role="menu"
                                                                            
                                                                                  
                                                                                
          className={`absolute z-30 w-64 rounded-xl bg-bg-overlay shadow-e3 py-1.5 animate-fade-in max-h-[70vh] overflow-y-auto ${
            vertical ? 'left-full top-0 ml-1.5 origin-top-left' : 'right-0 top-full mt-1.5'
          }`}
        >
          {                                                                     
                                                                               
                                                                                
                                                                                
                                                                               }
          {(
            <>
              <div className="eyebrow px-3 py-1">
                Dashboards
              </div>
              {                                                                   
                                                                                 
                                                                                 
                                                                      }
              <button
                onClick={() => {
                  void window.api.window.openMissionControlWindow();
                  setOpen(false);
                }}
                role="menuitem"
                aria-label="Open Mission Control"
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left hover:bg-bg-hover transition ${focusRing}`}
              >
                <Satellite size={14} className="text-accent shrink-0" />
                <span className="flex flex-col min-w-0">
                  <span className="text-xs text-text-secondary truncate">Mission Control</span>
                  <span className="text-[10px] text-text-muted truncate">Live workers, headroom, failures, progress</span>
                </span>
              </button>
              <button
                onClick={() => void openBrainInObsidian()}
                role="menuitem"
                aria-label="Open Brain in Obsidian"
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left hover:bg-bg-hover transition ${focusRing}`}
              >
                <Brain size={14} className="text-accent shrink-0" />
                <span className="flex flex-col min-w-0">
                  <span className="text-xs text-text-secondary truncate">Open Brain in Obsidian</span>
                  <span className="text-[10px] text-text-muted truncate">This workspace's graph, links, and notes</span>
                </span>
              </button>
              {builtins.map((b) => {
                const Icon = b.icon;
                return (
                  <button
                    key={b.id}
                    onClick={() => {
                      builtinHandler(b.id)?.();
                      setOpen(false);
                    }}
                    role="menuitem"
                    aria-label={`Open ${b.label}`}
                    className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left hover:bg-bg-hover transition ${focusRing}`}
                  >
                    <Icon size={14} className="text-accent shrink-0" />
                    <span className="flex flex-col min-w-0">
                      <span className="text-xs text-text-secondary truncate">{b.label}</span>
                      <span className="text-[10px] text-text-muted truncate">{b.desc}</span>
                    </span>
                  </button>
                );
              })}
              {dashboards.map((d) => (
                <ContextMenu
                  key={d.id}
                  items={[
                    { label: 'Open', icon: <ExternalLink size={11} />, onClick: () => { onOpenDashboard?.(d.id, d.name); setOpen(false); } },
                    { label: 'Rename', icon: <Edit3 size={11} />, onClick: () => void renameDashboard(d) },
                    { label: 'Duplicate', icon: <Copy size={11} />, onClick: () => void duplicateDashboard(d) },
                    { separator: true, label: '' },
                    { label: 'Remove', icon: <Trash2 size={11} />, destructive: true, onClick: () => void removeDashboard(d) },
                  ]}
                >
                  {(openCtx) => (
                    <button
                      onClick={() => { onOpenDashboard?.(d.id, d.name); setOpen(false); }}
                      onContextMenu={openCtx}
                      role="menuitem"
                      aria-label={`Open dashboard ${d.name}`}
                      title={`${d.name} - right-click to open / rename / duplicate / remove`}
                      className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left hover:bg-bg-hover transition ${focusRing}`}
                    >
                      {d.icon ? (
                        <span className="text-[13px] leading-none shrink-0 w-3.5 text-center" style={d.color ? { color: d.color } : undefined}>{d.icon}</span>
                      ) : (
                        <LayoutDashboard size={14} className="shrink-0" style={{ color: d.color || 'rgb(var(--accent-rgb))' }} />
                      )}
                      <span className="flex flex-col min-w-0">
                        <span className="text-xs text-text-secondary truncate">{d.name}</span>
                        <span className="text-[10px] text-text-muted truncate">{d.desc || dashBasename(d.workspaceDir)}</span>
                      </span>
                    </button>
                  )}
                </ContextMenu>
              ))}
              {                                                                      }
              <button
                onClick={() => void newDashboard()}
                role="menuitem"
                aria-label="New dashboard"
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left hover:bg-bg-hover transition ${focusRing}`}
              >
                <Plus size={14} className="text-text-muted shrink-0" />
                <span className="text-xs text-text-secondary truncate">New dashboard</span>
              </button>
              <button
                onClick={() => void uploadHtml()}
                role="menuitem"
                aria-label="Upload HTML dashboard"
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left hover:bg-bg-hover transition ${focusRing}`}
              >
                <FileDown size={14} className="text-text-muted shrink-0" />
                <span className="text-xs text-text-secondary truncate">Upload HTML…</span>
              </button>
            </>
          )}

          {                                                                            }
          {actionLaunchers.length > 0 && (
            <>
              <div className="my-1 border-t border-border-subtle" />
              <div className="eyebrow px-3 py-1">
                Apps
              </div>
              {actionLaunchers.map((a) => {
                const Icon = a.icon;
                return (
                  <button
                    key={a.id}
                    onClick={() => void runActionLauncher(a.action)}
                    role="menuitem"
                    aria-label={`Open ${a.label}`}
                    className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left hover:bg-bg-hover transition ${focusRing}`}
                  >
                    <Icon size={14} className="text-accent shrink-0" />
                    <span className="flex flex-col min-w-0">
                      <span className="text-xs text-text-secondary truncate">{a.label}</span>
                      <span className="text-[10px] text-text-muted truncate">{a.desc}</span>
                    </span>
                  </button>
                );
              })}
            </>
          )}

          {                                                                            }
          {onOpenGrokCreate && (
            <>
              <div className="my-1 border-t border-border-subtle" />
              <div className="eyebrow px-3 py-1">
                Create
              </div>
              <button
                onClick={() => {
                  onOpenGrokCreate?.();
                  setOpen(false);
                }}
                role="menuitem"
                                                                                         
                aria-label="Open Grok"
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-left hover:bg-bg-hover transition ${focusRing}`}
              >
                <Sparkles size={14} className="text-accent shrink-0" />
                <span className="flex flex-col min-w-0">
                  <span className="text-xs text-text-secondary truncate">Grok</span>
                  <span className="text-[10px] text-text-muted truncate">Chat, image, video, voice</span>
                </span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
