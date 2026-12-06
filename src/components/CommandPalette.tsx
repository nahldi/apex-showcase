import { useEffect, useRef, useState } from 'react';
import {
  Search,
  Plus,
  CalendarClock,
  Sliders,
  Sparkles,
  History,
  Library,
  HelpCircle,
  Settings,
  Cable,
  Info,
  FileDown,
  Sun,
  Moon,
  Monitor,
  MessageSquare,
  Activity,
  Compass,
  GitCompare,
  Brain,
  ShieldCheck,
  Terminal,
  FolderTree,
  Webhook,
  Palette,
  MessageSquarePlus,
  Puzzle,
  GitBranch,
  Save,
  User,
  AppWindow,
  Layout as LayoutIcon,
  NotebookPen,
  Star,
  BookOpenText,
  Smartphone,
  LayoutTemplate,
  FileText,
  Wrench,
  Network,
  Route,
} from 'lucide-react';
import { useSessions } from '../stores/sessions';
import { resolveSessionWorkspace } from '../lib/sessionWorkspaceGroups';
import { useToast } from './ToastProvider';
import { useOverlayGuard } from '../stores/embeds';
import { providerForModel } from '../lib/models';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { useBinding } from '../lib/keybindings';
import type { DirEntry } from '../types';

export interface CommandItem {
  id: string;
  label: string;
  hint?: string;
  icon: any;
  group: string;
  run: () => void;
}

interface Props {
  open: boolean;
  onClose: () => void;
  commands: CommandItem[];
}

                        
const CONTIGUOUS_BONUS = 18;
const WORD_BOUNDARY_BONUS = 12;
const START_BONUS = 24;
const MATCH_SCORE = 10;
const DISTANCE_PENALTY = 2;

   
                                                                                  
                                                                              
                                            
   
export function scoreSubsequence(query: string, target: string): number | null {
  const needle = query.trim().toLowerCase();
  const haystack = target.toLowerCase();
  if (!needle) return 0;
  if (!haystack || needle.length > haystack.length) return null;

  const bonusAt = (index: number) => {
    if (index === 0) return START_BONUS + WORD_BOUNDARY_BONUS;
    const previous = target[index - 1];
    const current = target[index];
    const wordBoundary = !/[a-z0-9]/i.test(previous);
    const camelBoundary = /[a-z]/.test(previous) && /[A-Z]/.test(current);
    return wordBoundary || camelBoundary ? WORD_BOUNDARY_BONUS : 0;
  };

  let previous = new Array<number>(haystack.length).fill(Number.NEGATIVE_INFINITY);
  for (let j = 0; j < haystack.length; j += 1) {
    if (haystack[j] === needle[0]) {
      previous[j] = MATCH_SCORE + bonusAt(j) - j * DISTANCE_PENALTY;
    }
  }

  for (let i = 1; i < needle.length; i += 1) {
    const current = new Array<number>(haystack.length).fill(Number.NEGATIVE_INFINITY);
    let bestSeparated = Number.NEGATIVE_INFINITY;
    for (let j = 0; j < haystack.length; j += 1) {
      const separatedIndex = j - 2;
      if (separatedIndex >= 0 && Number.isFinite(previous[separatedIndex])) {
        bestSeparated = Math.max(
          bestSeparated,
          previous[separatedIndex] + separatedIndex * DISTANCE_PENALTY,
        );
      }
      if (haystack[j] !== needle[i]) continue;
      const bonus = MATCH_SCORE + bonusAt(j);
      const contiguous = j > 0 && Number.isFinite(previous[j - 1])
        ? previous[j - 1] + bonus + CONTIGUOUS_BONUS
        : Number.NEGATIVE_INFINITY;
      const separated = Number.isFinite(bestSeparated)
        ? bestSeparated - j * DISTANCE_PENALTY + bonus
        : Number.NEGATIVE_INFINITY;
      current[j] = Math.max(contiguous, separated);
    }
    previous = current;
  }

  const best = Math.max(...previous);
  return Number.isFinite(best) ? best : null;
}
                      

type CommandUsage = { lastUsed: number; count: number };
type CommandUsageMap = Record<string, CommandUsage>;

const COMMAND_USAGE_KEY = 'apex.command-palette.usage.v1';
const COMMAND_USAGE_VERSION = 1;
const MAX_USAGE_ENTRIES = 100;
const MAX_USAGE_BOOST = 28;
const RECENCY_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

function boundedUsage(entries: CommandUsageMap): CommandUsageMap {
  return Object.fromEntries(
    Object.entries(entries)
      .filter(([, value]) =>
        Number.isFinite(value?.lastUsed) &&
        Number.isFinite(value?.count) &&
        value.count > 0,
      )
      .sort((a, b) => b[1].lastUsed - a[1].lastUsed)
      .slice(0, MAX_USAGE_ENTRIES),
  );
}

function readCommandUsage(): CommandUsageMap {
  try {
    const parsed = JSON.parse(localStorage.getItem(COMMAND_USAGE_KEY) || '{}');
    if (parsed?.version !== COMMAND_USAGE_VERSION || !parsed.entries || typeof parsed.entries !== 'object') {
      return {};
    }
    return boundedUsage(parsed.entries as CommandUsageMap);
  } catch {
    return {};
  }
}

function writeCommandUsage(entries: CommandUsageMap) {
  const bounded = boundedUsage(entries);
  try {
    localStorage.setItem(COMMAND_USAGE_KEY, JSON.stringify({
      version: COMMAND_USAGE_VERSION,
      entries: bounded,
    }));
  } catch {
                                                                             
  }
  return bounded;
}

function usageBoost(usage: CommandUsage | undefined, now = Date.now()) {
  if (!usage) return 0;
  const age = Math.max(0, now - usage.lastUsed);
  const recency = 20 * Math.exp(-age / RECENCY_WINDOW_MS);
  const frequency = Math.min(8, Math.log2(usage.count + 1) * 2);
  return Math.min(MAX_USAGE_BOOST, recency + frequency);
}

function commandTextScore(query: string, command: CommandItem): number | null {
  const candidates = [
    scoreSubsequence(query, command.label),
    command.hint ? scoreSubsequence(query, command.hint) : null,
    scoreSubsequence(query, command.group),
  ];
  const scored = candidates
    .map((score, index) => score === null ? null : score - index * 8)
    .filter((score): score is number => score !== null);
  return scored.length ? Math.max(...scored) : null;
}

function hostHint(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url.slice(0, 40);
  }
}

function relativePath(root: string, full: string) {
  const base = root.replace(/[\\/]+$/, '');
  if (full.toLowerCase().startsWith(base.toLowerCase())) {
    return full.slice(base.length).replace(/^[\\/]/, '');
  }
  return full;
}

async function collectWorkspaceFiles(root: string, max = 80, maxDepth = 2): Promise<DirEntry[]> {
  const out: DirEntry[] = [];
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }];
  while (queue.length && out.length < max) {
    const cur = queue.shift()!;
    let entries: DirEntry[] = [];
    try {
      entries = await window.api.workspace.listDir(cur.dir);
    } catch {
      entries = [];
    }
    for (const entry of entries) {
      if (entry.isDir) {
        if (cur.depth < maxDepth) queue.push({ dir: entry.path, depth: cur.depth + 1 });
      } else {
        out.push(entry);
        if (out.length >= max) break;
      }
    }
  }
  return out;
}

export function CommandPalette({ open, onClose, commands }: Props) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const [providerItems, setProviderItems] = useState<CommandItem[]>([]);
  const [usage, setUsage] = useState<CommandUsageMap>(() => readCommandUsage());
  const inputRef = useRef<HTMLInputElement>(null);
  const safeTimeout = useSafeTimeout();
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeId);
  const activeWorkspace = resolveSessionWorkspace(sessions.find((s) => s.id === activeId));

                                                                                
                                              
  useOverlayGuard(open);

  useEffect(() => {
    if (open) {
      setQ('');
      setIdx(0);
      setUsage(readCommandUsage());
      safeTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  useEffect(() => {
    if (!open) {
      setProviderItems([]);
      return;
    }
    let cancelled = false;
    (async () => {
      const next: CommandItem[] = [];
      try {
        const bookmarks = await window.api.bookmarks.get();
        for (const b of (bookmarks.items || []).slice(0, 50)) {
          const title = b.title || b.url;
          next.push({
            id: `bookmark-${b.id}`,
            label: title,
            hint: hostHint(b.url),
            icon: Star,
            group: 'Bookmarks',
            run: () => window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: b.url })),
          });
        }
      } catch {}
      try {
        const history = await window.api.history.get();
        for (const h of (history.entries || []).slice(0, 50)) {
          const title = h.title || h.url;
          next.push({
            id: `history-${h.id}`,
            label: title,
            hint: hostHint(h.url),
            icon: BookOpenText,
            group: 'Browser history',
            run: () => window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: h.url })),
          });
        }
      } catch {}
      if (activeWorkspace) {
        try {
          const files = await collectWorkspaceFiles(activeWorkspace);
          for (const f of files) {
            next.push({
              id: `file-${f.path}`,
              label: relativePath(activeWorkspace, f.path),
              hint: `${Math.max(1, Math.round(f.size / 1024)).toLocaleString()} KB`,
              icon: FileText,
              group: 'Files',
              run: () => window.dispatchEvent(new CustomEvent('cab:agent-open-file', { detail: f.path })),
            });
          }
        } catch {}
      }
      if (!cancelled) setProviderItems(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [open, activeWorkspace]);

  const allCommands = [...commands, ...providerItems];
  const normalizedQuery = q.trim();
  const filtered = allCommands
    .map((command, order) => {
      const textScore = normalizedQuery ? commandTextScore(normalizedQuery, command) : 0;
      if (textScore === null) return null;
      return {
        command,
        order,
                                                                                
                                                                 
        score: textScore + usageBoost(usage[command.id]),
      };
    })
    .filter((entry): entry is { command: CommandItem; order: number; score: number } => entry !== null)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .map((entry) => entry.command);

  function executeCommand(command: CommandItem) {
    const now = Date.now();
    const previous = usage[command.id];
    const next = writeCommandUsage({
      ...usage,
      [command.id]: {
        lastUsed: now,
        count: Math.min(1_000, (previous?.count || 0) + 1),
      },
    });
    setUsage(next);
    command.run();
  }

                                                                              
                                                                              
                                                                       
  const clampedIdx = filtered.length === 0 ? 0 : Math.min(idx, filtered.length - 1);
  if (clampedIdx !== idx && filtered.length > 0) {
                                              
    queueMicrotask(() => setIdx(clampedIdx));
  }

                                                                                  
                                                                             
  const rankedGroups = filtered.reduce<Array<{ group: string; items: CommandItem[] }>>((groups, command) => {
    const last = groups[groups.length - 1];
    if (last?.group === command.group) last.items.push(command);
    else groups.push({ group: command.group, items: [command] });
    return groups;
  }, []);

  // Keyboard nav scroll-follow:                                                
                                                                        
                                                                              
                                                                
  useEffect(() => {
    if (!open || filtered.length === 0) return;
    document.getElementById(`cmd-opt-${clampedIdx}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, clampedIdx, filtered.length]);

                                                                            
                                                                            
                                                                    
  if (!open) return null;

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIdx((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
                                                                        
                                                                         
      if (filtered.length === 0) return;
      const safeIdx = Math.min(idx, filtered.length - 1);
      const command = filtered[safeIdx];
      if (command) executeCommand(command);
      onClose();
    } else if (e.key === 'Escape') {
      onClose();
    }
  }

  let runningIdx = -1;

  const listboxId = 'cmd-palette-listbox';
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Command palette"
      className="fixed inset-0 z-[60] bg-black/45 backdrop-blur-[10px] flex items-start justify-center pt-[14vh] animate-fade-in"
      onClick={onClose}
    >
      {                                                                           
                                          }
      <div
        className="w-[min(560px,calc(100vw-2rem))] max-h-[70vh] flex flex-col rounded-lg bg-bg-elevated shadow-e3 overflow-hidden animate-slide-up"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-3.5 h-11 border-b border-[var(--hairline)]">
          <Search size={14} className="text-text-tertiary" aria-hidden="true" />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setIdx(0);
            }}
            onKeyDown={onKey}
            placeholder="Search commands, sessions, files, bookmarks…"
            role="combobox"
            aria-expanded={filtered.length > 0}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-activedescendant={filtered.length > 0 ? `cmd-opt-${clampedIdx}` : undefined}
            aria-label="Search commands"
            className="flex-1 bg-transparent outline-none text-sm text-text-primary placeholder:text-text-muted"
          />
          <kbd className="px-1.5 py-0.5 rounded-md bg-bg-input text-[10px] font-mono text-text-tertiary shadow-[var(--cd-wellin)]">
            Esc
          </kbd>
        </div>
        <div className="overflow-y-auto p-[7px]" role="listbox" id={listboxId} aria-label="Command results">
          {filtered.length === 0 && (
            <div className="text-center py-8 text-xs text-text-muted" role="status" aria-live="polite">No matches</div>
          )}
          {rankedGroups.map(({ group, items }, segmentIndex) => (
            <div key={`${group}-${segmentIndex}`} role="group" aria-label={group}>
              <div className="px-2.5 pt-2 pb-1 text-[10px] uppercase tracking-[0.09em] text-text-muted font-bold">
                {group}
              </div>
              {items.map((c) => {
                runningIdx++;
                const active = runningIdx === clampedIdx;
                const optIdx = runningIdx;
                return (
                  <button
                    key={c.id}
                    id={`cmd-opt-${optIdx}`}
                    role="option"
                    aria-selected={active}
                    aria-posinset={optIdx + 1}
                    aria-setsize={filtered.length}
                    onMouseEnter={() => setIdx(optIdx)}
                    onClick={() => {
                      executeCommand(c);
                      onClose();
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-[7px] rounded-[9px] text-left text-[12.5px] transition ${
                      active
                        ? 'bg-[var(--cd-acsoft)] text-text-primary shadow-[inset_0_0_0_1px_var(--cd-acring)]'
                        : 'text-text-secondary hover:bg-bg-overlay hover:text-text-primary'
                    }`}
                  >
                    <c.icon size={13} className={active ? 'text-accent' : 'text-text-tertiary'} aria-hidden="true" />
                    <span className="flex-1">{c.label}</span>
                    {c.hint && (
                      <span className="text-[10px] text-text-muted font-mono">{c.hint}</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between px-3.5 py-2 border-t border-[var(--hairline)] text-[10px] text-text-muted">
          <div className="flex items-center gap-3">
            <span>↑↓ Navigate</span>
            <span>↵ Select</span>
          </div>
          <span>{filtered.length} results</span>
        </div>
      </div>
    </div>
  );
}

export function useDefaultCommands(handlers: {
  newSession: () => void;
  openRoutines: () => void;
  openCustomize: () => void;
  openSkills: () => void;
  openHistory: () => void;
  openLibrary: () => void;
  openHelp: () => void;
  openSettings: () => void;
  openMCP: () => void;
  openAbout: () => void;
  openUsage: () => void;
  openOrientation: () => void;
  openToolReliability: () => void;
  openTaskGraph: () => void;
  openEvalHarness: () => void;
  openProviderRouter: () => void;
  openDiff: () => void;
  openMemory: () => void;
  openTrust: () => void;
  openTerminal: () => void;
  openSpaces: () => void;
  openHooks: () => void;
  openTheme: () => void;
  toggleSideChat: () => void;
  toggleSideChatDrawer: () => void;
  openPlugins: () => void;
  openGit: () => void;
  openCheckpoints: () => void;
  openAccount: () => void;
  openApps: () => void;
  openLayout: () => void;
  openProfile: () => void;
  openBrowserHistory: () => void;
  openBookmarks: () => void;
  openMobile: () => void;
  openTemplates: () => void;
  toggleScratchpad: () => void;
  exportMD: () => void;
  exportJSON: () => void;
  exportWorkbench: () => void;
}): CommandItem[] {
  const { setTheme, sessions, setActive, activeId } = useSessions();
  const { toast } = useToast();
                                                                                
                                                                              
                                                                            
  const activeSession = sessions.find((s) => s.id === activeId);
  const activeIsClaude = providerForModel(activeSession?.provider || activeSession?.model) === 'claude';
  const rawBrowserTabs = Array.isArray(activeSession?.previewTabs)
    ? activeSession.previewTabs as unknown[]
    : [];
  const browserTabs: CommandItem[] = rawBrowserTabs.flatMap((tab, index) => {
    const objectTab = tab && typeof tab === 'object'
      ? tab as { url?: unknown; title?: unknown }
      : null;
    const url = typeof tab === 'string'
      ? tab
      : typeof objectTab?.url === 'string'
        ? objectTab.url
        : '';
    if (!url.trim() || !activeSession) return [];
    const title = typeof objectTab?.title === 'string' ? objectTab.title.trim() : '';
    return [{
      id: `browser-tab-${activeSession.id}-${index}`,
      label: `Switch to tab: ${title || hostHint(url)}`,
      hint: url.length > 72 ? `${url.slice(0, 69)}…` : url,
      icon: BookOpenText,
      group: 'Browser tabs',
      run: () => window.dispatchEvent(new CustomEvent('cab:switch-tab', {
        detail: { index, sessionId: activeSession.id },
      })),
    }];
  });
                                                                               
                                                                                
                                                                           
  const visible = sessions
    .filter((s) => !s.isArchived)
    .sort((a, b) => (b.lastActivityAt || 0) - (a.lastActivityAt || 0));
                                                                              
  const isWin = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
                                                                     
  const bindNewSession = useBinding('newSession');
  const bindSettings = useBinding('settings');
  const bindTerminal = useBinding('terminal');
  const bindSideChat = useBinding('sideChat');
  const bindBookmarks = useBinding('bookmarks');
  return [
    {
      id: 'new-session',
      label: 'New session',
      hint: bindNewSession,
      icon: Plus,
      group: 'Actions',
      run: handlers.newSession,
    },
    {
      id: 'export-md',
      label: 'Export current session as Markdown',
      icon: FileDown,
      group: 'Actions',
      run: handlers.exportMD,
    },
    {
      id: 'export-json',
      label: 'Export current session as JSON',
      icon: FileDown,
      group: 'Actions',
      run: handlers.exportJSON,
    },
    ...(activeIsClaude
      ? [{
          id: 'export-workbench',
          label: 'Export current session to Anthropic Workbench',
          hint: 'Copies Messages API JSON',
          icon: FileDown,
          group: 'Actions',
          run: handlers.exportWorkbench,
        }]
      : []),
    { id: 'history', label: 'Session history', icon: History, group: 'Navigation', run: handlers.openHistory },
    { id: 'browser-history', label: 'Browser history', icon: BookOpenText, group: 'Navigation', run: handlers.openBrowserHistory },
    { id: 'bookmarks', label: 'Bookmarks', hint: bindBookmarks, icon: Star, group: 'Navigation', run: handlers.openBookmarks },
    { id: 'templates', label: 'Session templates', icon: LayoutTemplate, group: 'Navigation', run: handlers.openTemplates },
    { id: 'mobile', label: 'Mobile remote', icon: Smartphone, group: 'Navigation', run: handlers.openMobile },
    { id: 'routines', label: 'Routines', icon: CalendarClock, group: 'Navigation', run: handlers.openRoutines },
    { id: 'customize', label: 'Customize', icon: Sliders, group: 'Navigation', run: handlers.openCustomize },
    { id: 'skills', label: 'Skills', icon: Sparkles, group: 'Navigation', run: handlers.openSkills },
    { id: 'memory', label: 'Memory', icon: Brain, group: 'Navigation', run: handlers.openMemory },
    { id: 'library', label: 'Library', icon: Library, group: 'Navigation', run: handlers.openLibrary },
    { id: 'mcp', label: 'MCP servers', icon: Cable, group: 'Navigation', run: handlers.openMCP },
    { id: 'usage', label: 'Usage', icon: Activity, group: 'Navigation', run: handlers.openUsage },
    { id: 'orientation', label: 'Agent orientation', icon: Compass, group: 'Navigation', run: handlers.openOrientation },
    { id: 'tool-reliability', label: 'Tool reliability', icon: Wrench, group: 'Navigation', run: handlers.openToolReliability },
    { id: 'task-graph', label: 'Task graph', icon: Network, group: 'Navigation', run: handlers.openTaskGraph },
    { id: 'eval-harness', label: 'Agent eval harness', icon: Activity, group: 'Navigation', run: handlers.openEvalHarness },
    { id: 'provider-router', label: 'Provider router', icon: Route, group: 'Navigation', run: handlers.openProviderRouter },
    { id: 'diff', label: 'Diff viewer', icon: GitCompare, group: 'Navigation', run: handlers.openDiff },
    { id: 'trust', label: 'Trusted folders', icon: ShieldCheck, group: 'Navigation', run: handlers.openTrust },
    { id: 'help', label: 'Help', icon: HelpCircle, group: 'Navigation', run: handlers.openHelp },
    { id: 'settings', label: 'Settings', hint: bindSettings, icon: Settings, group: 'Navigation', run: handlers.openSettings },
    { id: 'about', label: 'About Apex', icon: Info, group: 'Navigation', run: handlers.openAbout },
    { id: 'terminal', label: 'Terminal', hint: bindTerminal, icon: Terminal, group: 'Navigation', run: handlers.openTerminal },
    { id: 'spaces', label: 'Spaces', icon: FolderTree, group: 'Navigation', run: handlers.openSpaces },
    { id: 'hooks', label: 'Hooks', icon: Webhook, group: 'Navigation', run: handlers.openHooks },
    { id: 'theme-custom', label: 'Custom theme', icon: Palette, group: 'Theme', run: handlers.openTheme },
                                                                                 
                                                                               
                                                                            
    { id: 'side-chat', label: 'Open session as side window…', icon: AppWindow, group: 'Actions', run: handlers.toggleSideChat },
    { id: 'side-chat-drawer', label: 'Toggle side chat', hint: bindSideChat, icon: MessageSquarePlus, group: 'Actions', run: handlers.toggleSideChatDrawer },
    { id: 'plugins', label: 'Plugins', icon: Puzzle, group: 'Navigation', run: handlers.openPlugins },
    { id: 'git', label: 'Git', icon: GitBranch, group: 'Navigation', run: handlers.openGit },
    { id: 'checkpoints', label: 'Session checkpoints', icon: Save, group: 'Navigation', run: handlers.openCheckpoints },
    { id: 'account', label: 'Account & usage', icon: User, group: 'Account', run: handlers.openAccount },
    { id: 'apps', label: 'App launcher (preview live apps)', icon: AppWindow, group: 'Actions', run: handlers.openApps },
                                                                                 
                                                                                
                                                                                   
                                                                                 
                                                        
    ...(isWin ? [{ id: 'embed-app', label: 'Embed an app inside Apex…', icon: AppWindow, group: 'Actions', run: () => {
      const pick = (window as any).api?.embed?.pickAndOpen;
      if (typeof pick !== 'function') {
        toast({ body: 'App embedding is unavailable in this build.', tone: 'error' });
        return;
      }
      try {
        Promise.resolve(pick()).catch((e: unknown) => {
          toast({ body: `Could not embed the app: ${e instanceof Error ? e.message : String(e)}`, tone: 'error' });
        });
      } catch (e) {
        toast({ body: `Could not embed the app: ${e instanceof Error ? e.message : String(e)}`, tone: 'error' });
      }
    } }] : []),
    { id: 'layout', label: 'Customize layout', icon: LayoutIcon, group: 'View', run: handlers.openLayout },
    { id: 'profile', label: 'Profile dashboard (usage stats)', icon: Activity, group: 'Account', run: handlers.openProfile },
    { id: 'scratchpad', label: 'Toggle scratchpad', icon: NotebookPen, group: 'View', run: handlers.toggleScratchpad },
    { id: 'theme-light', label: 'Theme: Light', icon: Sun, group: 'Theme', run: () => setTheme('light') },
    { id: 'theme-dark', label: 'Theme: Dark', icon: Moon, group: 'Theme', run: () => setTheme('dark') },
    { id: 'theme-system', label: 'Theme: System', icon: Monitor, group: 'Theme', run: () => setTheme('system') },
    ...browserTabs,
    ...visible.map((s) => ({
      id: `goto-${s.id}`,
      label: `Switch to: ${s.title}`,
      hint: s.model.split('-').slice(1, 3).join(' '),
      icon: MessageSquare,
      group: 'Sessions',
      run: () => setActive(s.id),
    })),
  ];
}
