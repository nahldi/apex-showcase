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
  PanelLeftClose,
  PanelLeftOpen,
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
  Layout as LayoutIcon,
  FolderTree,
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
  Share2,
  MessagesSquare,
  type LucideIcon,
} from 'lucide-react';
import { useSessions, stateSessionsChurnEqual } from '../stores/sessions';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from './Tooltip';
import { useToast } from './ToastProvider';
import { focusRing } from './ui/cn';
import { StateOrb } from './ui';
import { ContextMenu } from './ContextMenu';
import { ANTHROPIC_WORKBENCH_URL, sessionToExportContent, safeFilename, type ExportFormat } from '../lib/export';
import { usePrompt } from '../lib/useNativePrompt';
import { copyText } from '../lib/clipboard';
import { useBinding } from '../lib/keybindings';
import { providerForModel } from '../lib/models';
import { ToolbarActions, shareTargetsFor } from './SessionsBar';

interface RailProps {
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
  onOpenProjects: () => void;
  onOpenBrowserExts: () => void;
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

type NavItem = { key: keyof RailProps; label: string; icon: LucideIcon; accent?: boolean };

                                                                             
                                                                              
                                                                           
const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Workspace',
    items: [
      { key: 'onOpenElxr', label: 'ELXR control panel', icon: ShieldCheck, accent: true },
      { key: 'onOpenProjects', label: 'Projects', icon: FolderTree },
      { key: 'onOpenRoutines', label: 'Routines', icon: CalendarClock },
      { key: 'onOpenMCP', label: 'Connected apps', icon: Cable },
      { key: 'onOpenSkills', label: 'Skills', icon: Sparkles },
      { key: 'onOpenMemory', label: 'Memory', icon: Brain },
      { key: 'onOpenTerminal', label: 'Terminal', icon: Terminal },
      { key: 'onOpenMobile', label: 'Use Apex on your phone', icon: Smartphone },
    ],
  },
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
    title: 'Code',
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

   
                                                                               
                                                                             
                                                                               
                                                                               
                                            
   
export function LeftRailSessions(props: RailProps) {
  const ask = usePrompt();
  const { toast } = useToast();
                                                                          
  const newSessionBind = useBinding('newSession');
  const {
    sessions,
    activeId,
    splitSessionId,
    streamingSessions,
    setActive,
    deleteSession,
    renameSession,
    pinSession,
    archiveSession,
    forkSession,
    saveCheckpoint,
    setSplitSession,
    setSessionMuted,
    shareSessionInto,
    stopSharingSessionInto,
    layout,
    setLayout,
  } = useSessions((s) => s, stateSessionsChurnEqual);
                                                                               
                                                                  
  const [shareFrom, setShareFrom] = useState<{ id: string; title: string } | null>(null);
  useEffect(() => {
    if (!shareFrom) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setShareFrom(null);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shareFrom]);
                                                                             
                                                                             
  const shareTargets = useMemo(
    () => (shareFrom ? shareTargetsFor(sessions, shareFrom.id) : []),
    [shareFrom, sessions],
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const expanded = !!layout.toolbarExpanded;
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const morePanelRef = useRef<HTMLDivElement>(null);
                                                                             
                                                                          
                                                                             
                                                                                
                                                                              
                                                
  const [morePos, setMorePos] = useState<{ left: number; top: number; maxH: number } | null>(null);
  useLayoutEffect(() => {
    if (!moreOpen) {
      setMorePos(null);
      return;
    }
    const place = () => {
      const b = moreBtnRef.current?.getBoundingClientRect();
      if (!b) return;
      const margin = 8;
      const gap = 6;
      const panelW = morePanelRef.current?.offsetWidth || 240;
      const maxH = Math.max(160, window.innerHeight - margin * 2);
      const panelH = Math.min(morePanelRef.current?.offsetHeight || 320, maxH);
                                                                            
      let left = b.right + gap;
      if (left + panelW > window.innerWidth - margin) left = Math.max(margin, b.left - gap - panelW);
      const top = Math.max(margin, Math.min(b.top, window.innerHeight - panelH - margin));
      setMorePos({ left, top, maxH });
    };
    place();
                                                                         
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [moreOpen, expanded]);

  useEffect(() => {
    if (!moreOpen) return;
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
                                                                               
                                                                               
      if (morePanelRef.current?.contains(target)) return;
      if (moreRef.current && !moreRef.current.contains(target)) setMoreOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMoreOpen(false);
    }
                                                                             
                                                                                
                                                                              
    function onBlur() {
      setMoreOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onBlur);
    };
  }, [moreOpen]);

  function startEdit(id: string, current: string) {
                                                                                 
                                                                             
                                                                                  
    if (!expanded) setLayout({ toolbarExpanded: true });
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
                                                                           
                                                                               
      const path = await window.api.exporter.saveSession({ format: 'workbench', filename, content });
      if (!path) return;
      await window.api.clipboard.writeText(content);
      toast({ body: `Saved to ${path}. Workbench JSON copied to clipboard`, tone: 'success' });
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

                                                                            
                                                                             
                                                                         
                                                                              
                            
  const ordered = useMemo(() => {
    const visible = sessions.filter((s) => !s.isArchived);
    const recent = (list: typeof visible) =>
      [...list].sort((a, b) => (b.lastActivityAt || b.createdAt || 0) - (a.lastActivityAt || a.createdAt || 0));
    return [...recent(visible.filter((s) => s.pinned)), ...recent(visible.filter((s) => !s.pinned))];
  }, [sessions]);
                                                                             
                                                                              
                                                                              
                                                                   
  const [listHovered, setListHovered] = useState(false);
  const frozenOrderRef = useRef<string[] | null>(null);
  const renderedSessions = useMemo(() => {
    if (!listHovered || !frozenOrderRef.current) return ordered;
    const pos = new Map(frozenOrderRef.current.map((id, i) => [id, i]));
    return [...ordered].sort(
      (a, b) => (pos.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (pos.get(b.id) ?? Number.MAX_SAFE_INTEGER),
    );
  }, [ordered, listHovered]);
  frozenOrderRef.current = renderedSessions.map((s) => s.id);

                                                                            
                                                                            
                                                                          
  const ctrl = (active: boolean, tone: 'accent' | 'primary' | 'ghost') => {
    const base =
      tone === 'primary'
        ? 'bg-accent text-accent-foreground hover:bg-accent-hover'
        : tone === 'accent'
          ? `text-accent ${active ? 'bg-accent-soft' : 'hover:bg-accent-soft'}`
          : active
            ? 'bg-bg-elevated text-text-primary'
            : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary';
    return `h-8 rounded-full flex items-center shrink-0 transition-colors ${focusRing} ${base} ${
      expanded ? 'w-full justify-start gap-2 px-3' : 'w-8 justify-center self-center'
    }`;
  };

  return (
    <div
      className={`shrink-0 bg-transparent flex flex-col overflow-hidden transition-[width] duration-[var(--dur)] ease-[var(--ease-out)] ${
        expanded ? 'w-52' : 'w-12'
      }`}
    >
      {                                                                        
                                                                      }
      <div className="flex flex-col gap-1 p-2">
        <Tooltip label={expanded ? 'Collapse rail' : 'Expand rail'} side="right">
          <button
            onClick={() => setLayout({ toolbarExpanded: !expanded })}
            aria-label={expanded ? 'Collapse rail' : 'Expand rail'}
            className={ctrl(false, 'ghost')}
          >
            {expanded ? <PanelLeftClose size={15} aria-hidden /> : <PanelLeftOpen size={15} aria-hidden />}
            {expanded && <span className="text-[11px]">Collapse</span>}
          </button>
        </Tooltip>
        <Tooltip label={newSessionBind ? `New session · ${newSessionBind}` : 'New session'} side="right">
          <button onClick={() => props.onNewSession()} className={ctrl(false, 'primary')} aria-label="New session">
            <Plus size={15} aria-hidden />
            {expanded && <span className="text-[12px] font-semibold">New session</span>}
          </button>
        </Tooltip>
        <div ref={moreRef} className="relative">
          <Tooltip label="More tools" side="right">
            <button
              ref={moreBtnRef}
              onClick={() => setMoreOpen((v) => !v)}
              className={ctrl(moreOpen, 'ghost')}
              aria-haspopup="menu"
              aria-expanded={moreOpen}
              aria-label="More tools"
            >
              <MoreHorizontal size={15} aria-hidden />
              {expanded && <span className="text-[11px]">More tools</span>}
            </button>
          </Tooltip>
          {moreOpen && createPortal(
            <div
              ref={morePanelRef}
              role="menu"
              aria-label="More tools"
              style={
                morePos
                  ? { position: 'fixed', left: morePos.left, top: morePos.top, maxHeight: morePos.maxH }
                  : { position: 'fixed', visibility: 'hidden', left: 0, top: 0 }
              }
                                                                              
                                                                            
              onKeyDown={(e) => {
                if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) return;
                e.preventDefault();
                const items = Array.from(
                  e.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
                );
                if (!items.length) return;
                const cur = items.indexOf(document.activeElement as HTMLElement);
                let next = 0;
                if (e.key === 'Home') next = 0;
                else if (e.key === 'End') next = items.length - 1;
                else if (e.key === 'ArrowDown') next = cur < 0 ? 0 : (cur + 1) % items.length;
                else next = cur < 0 ? items.length - 1 : (cur - 1 + items.length) % items.length;
                items[next]?.focus();
              }}
              className="z-[60] w-60 max-w-[calc(100vw-2rem)] overflow-y-auto scrollbar-thin rounded-xl bg-bg-overlay shadow-e3 py-1.5 animate-scale-in origin-top-left"
            >
              {NAV_GROUPS.map((g, gi) => (
                <div key={g.title}>
                  {gi > 0 && <div className="h-px bg-border-subtle my-1 mx-2.5" />}
                  <div className="eyebrow px-3 pt-1 pb-1">
                    {g.title}
                  </div>
                  {g.items.map(({ key, label, icon: Icon, accent }) => {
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
                        className={`w-full flex items-center gap-2.5 px-3 py-1.5 transition-colors text-xs ${focusRing} ${
                          accent
                            ? 'text-accent hover:bg-accent-soft'
                            : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                        }`}
                      >
                        <Icon size={13} aria-hidden />
                        <span className="flex-1 text-left">{label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>,
            document.body,
          )}
        </div>
      </div>

      <div className="h-px bg-border-subtle mx-2" />

      {                                                                  
                                                                                
                                                                             
                                                                              
                                                                            
                                                                           }
      <div className="px-2 py-2 flex justify-center">
        <ToolbarActions
          vertical
          railExpanded={expanded}
          onOpenUsage={props.onOpenUsage}
          onOpenVantageApp={props.onOpenVantageApp}
          onOpenElxrApp={props.onOpenElxrApp}
          onOpenGrokCreate={props.onOpenGrokCreate}
          onOpenDashboard={props.onOpenDashboard}
        />
      </div>

      <div className="h-px bg-border-subtle mx-2" />

      {                                           }
      <div
        className="flex-1 min-h-0 overflow-y-auto scrollbar-thin px-2 pt-2 pb-2 space-y-0.5"
        onMouseEnter={() => setListHovered(true)}
        onMouseLeave={() => setListHovered(false)}
      >
        {expanded ? (
          <div className="eyebrow px-1.5 pb-1.5 flex items-center justify-between">
            <span>Sessions</span>
            {ordered.length > 0 && <span className="text-text-muted/70 normal-case tracking-normal">{ordered.length}</span>}
          </div>
        ) : (
          <div className="flex justify-center pb-1.5 text-text-muted" aria-hidden>
            <MessagesSquare size={13} />
          </div>
        )}
        {ordered.length === 0 ? (
          expanded ? (
            <div className="px-1 py-6 text-center">
              <p className="text-[11px] text-text-muted leading-relaxed">No sessions yet.</p>
              <button
                onClick={() => props.onNewSession()}
                className={`mt-2 text-[11px] text-accent hover:text-accent-hover transition-colors ${focusRing} rounded`}
              >
                Start a session
              </button>
            </div>
          ) : null
        ) : (
          renderedSessions.map((s) => {
            const active = s.id === activeId;
            const inSplit = s.id === splitSessionId;
            const streaming = !!streamingSessions[s.id];
            const sharingTargetsCount = sessions.filter((target) => target.sharedSessionIds?.includes(s.id)).length;
            const items = [
              { label: s.pinned ? 'Unpin' : 'Pin', icon: <Pin size={11} className={s.pinned ? 'rotate-45' : ''} />, onClick: () => pinSession(s.id, !s.pinned) },
              {
                label: inSplit ? 'Close split view' : 'Open in split view',
                icon: <Columns2 size={11} />,
                onClick: () => setSplitSession(inSplit ? null : s.id),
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
              {
                label: 'Fork',
                icon: <GitBranch size={11} />,
                                                                                
                                                                                
                                                                                   
                onClick: async () => {
                  const fork = await forkSession(s.id);
                  if (!fork) toast({ body: 'Could not fork. Stop the active turn first.', tone: 'error' });
                },
              },
              {
                label: 'Save checkpoint',
                icon: <Save size={11} />,
                                                                                 
                                                                               
                                                                      
                onClick: async () => {
                  const r = await saveCheckpoint(s.id);
                  toast(r.ok ? { body: 'Checkpoint saved', tone: 'success' } : { body: r.error || 'Checkpoint failed', tone: 'error' });
                },
              },
              {
                label: 'Copy title',
                icon: <Copy size={11} />,
                onClick: async () => {
                  const ok = await copyText(s.title);
                  toast(ok ? { body: 'Title copied', tone: 'success' } : { body: 'Copy failed', tone: 'error' });
                },
              },
              { label: 'Export as Markdown', icon: <FileDown size={11} />, onClick: () => exportSession(s.id) },
                                                                                  
              ...(providerForModel(s.provider || s.model) === 'claude'
                ? [{ label: 'Export to Workbench', icon: <FileDown size={11} />, onClick: () => exportWorkbenchSession(s.id) }]
                : []),
              { separator: true, label: '' },
              {
                label: 'Archive',
                icon: <Archive size={11} />,
                                                                              
                                                                                  
                onClick: () => {
                  archiveSession(s.id, true);
                  toast({ body: `Archived "${s.title}". Restore it from Session history`, tone: 'info' });
                },
              },
              { label: 'Delete', icon: <Trash2 size={11} />, destructive: true, onClick: async () => { if (await ask.confirm(`Delete "${s.title}"?`, { okLabel: 'Delete', danger: true })) deleteSession(s.id); } },
            ];
            return (
              <ContextMenu key={s.id} items={items}>
                {(open) => (
                  <div
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('application/x-cab-session', s.id);
                      e.dataTransfer.setData('text/plain', s.title);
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
                      } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                                                                                   
                                                                        
                                                                               
                                                         
                        e.preventDefault();
                        const r = e.currentTarget.getBoundingClientRect();
                        open({
                          preventDefault: () => {},
                          clientX: Math.round(r.left + r.width - 8),
                          clientY: Math.round(r.top + r.height / 2),
                        } as unknown as ReactMouseEvent);
                      }
                    }}
                    title={`${s.title}\nDrag onto a chat/browser pane edge to split.`}
                    className={`group relative h-8 rounded-full flex items-center gap-2 cursor-pointer transition-colors text-[12px] ${
                      expanded ? 'pl-3 pr-1.5' : 'px-1 justify-center'
                    } ${
                      active
                        ? 'tab-raised text-text-primary'
                        : 'text-text-tertiary hover:bg-bg-hover hover:text-text-primary'
                    } ${streaming ? 'is-working overflow-hidden' : ''}`}
                  >
                    {                                                                }
                    {active && expanded && (
                      <span className="absolute left-1.5 top-1/2 -translate-y-1/2 h-3.5 w-[3px] rounded-full bg-accent" aria-hidden />
                    )}
                    {streaming ? (
                                                                               
                                                                         
                      <StateOrb state="working" size="xs" className="shrink-0" />
                    ) : s.pinned ? (
                      <Pin size={11} className="rotate-45 text-accent shrink-0" aria-hidden />
                    ) : (
                                                                                   
                                                                                  
                      <div className={`w-1.5 h-1.5 rounded-full shrink-0 ${active ? 'bg-accent' : (s.unreadCount || 0) > 0 ? 'bg-accent' : 'bg-text-muted'}`} aria-hidden />
                    )}
                    {expanded && (
                      editingId === s.id ? (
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
                          className="bg-transparent outline-none border-b border-accent text-[12px] flex-1 min-w-0"
                        />
                      ) : (
                        <span className="flex-1 truncate">{s.title}</span>
                      )
                    )}
                    {expanded && !active && (s.unreadCount || 0) > 0 && (
                      <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-accent text-accent-foreground text-[9px] font-bold flex items-center justify-center shrink-0">
                        {(s.unreadCount || 0) > 9 ? '9+' : s.unreadCount}
                      </span>
                    )}
                    {expanded && (
                      <button
                        onClick={async (e) => {
                          e.stopPropagation();
                          if (await ask.confirm(`Delete "${s.title}"?`, { okLabel: 'Delete', danger: true })) deleteSession(s.id);
                        }}
                        title="Delete session"
                        aria-label={`Delete ${s.title}`}
                        className={`opacity-0 group-hover:opacity-100 focus-visible:opacity-100 p-0.5 rounded-full text-text-tertiary hover:bg-bg-hover hover:text-danger transition-colors ${focusRing}`}
                      >
                        <X size={11} aria-hidden />
                      </button>
                    )}
                  </div>
                )}
              </ContextMenu>
            );
          })
        )}
      </div>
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
            <div className="px-2 py-1.5 text-[11px] font-medium text-text-tertiary truncate">
              Share or stop “{shareFrom.title}”…
            </div>
            {shareTargets.length === 0 ? (
              <div className="px-2 py-2 text-xs text-text-tertiary">No other sessions.</div>
            ) : (
              shareTargets.map((t) => {
                const sharingLive = t.sharedSessionIds?.includes(shareFrom.id) === true;
                return (
                  <button
                    key={t.id}
                    className={`w-full flex items-center gap-2 text-left px-2 py-1.5 rounded-md border text-xs text-text-primary transition-colors ${sharingLive ? 'bg-accent/10 border-accent/20 hover:bg-accent/15' : 'border-transparent hover:bg-bg-hover'} ${focusRing}`}
                    onClick={() => {
                      const r = sharingLive
                        ? stopSharingSessionInto(shareFrom.id, t.id)
                        : shareSessionInto(shareFrom.id, t.id);
                      toast(r.ok
                        ? {
                            body: sharingLive
                              ? `Stopped sharing with "${t.title}"`
                              : `Sharing live with "${t.title}"`,
                            tone: 'success',
                          }
                        : { body: r.error || (sharingLive ? 'Stop sharing failed' : 'Share failed'), tone: 'error' });
                      setShareFrom(null);
                    }}
                  >
                    {sharingLive && <span className="w-1.5 h-1.5 rounded-full bg-success shrink-0" aria-hidden="true" />}
                    <span className="truncate flex-1">{t.title}</span>
                    <span className={`shrink-0 text-[9px] uppercase tracking-wide ${sharingLive ? 'text-accent' : 'text-text-muted'}`}>
                      {sharingLive ? 'Stop sharing' : 'Share'}
                    </span>
                    {sharingLive && <span className="sr-only">Sharing live</span>}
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
