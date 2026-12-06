import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, RotateCw, Home, Globe, X, Plus, MessageSquare, Pin, Star, Wrench, FolderClosed, Wifi, Clock, Puzzle, FolderOpen, MoreVertical, ZoomIn, ZoomOut, BookOpen, Moon, FileDown, Volume2, VolumeX, Undo2, Search, TextSelect, Bot, Smartphone, Download, CheckCircle2, XCircle, AlertTriangle, BookMarked, Bookmark, Trash2, ExternalLink, PictureInPicture, AppWindow, Maximize2 } from 'lucide-react';
import type { BrowserDownload, BrowserPhoneViewReceipt, Session } from '../types';
import { useSessions, sessionsListEqual, sessionOneEqual } from '../stores/sessions';
import { PhoneFrame } from './browser/PhoneFrame';
import { Tooltip } from './Tooltip';
import { AgentCursorOverlay } from './AgentCursorOverlay';
import { EmbedHost } from './EmbedHost';
import { wireEmbedEvents } from '../stores/embeds';
import { NetworkPanel } from './NetworkPanel';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { usePrompt } from '../lib/useNativePrompt';
import { ContextMenu, type CtxItem } from './ContextMenu';
import { focusRing } from './ui/cn';
import { useToast } from './ToastProvider';
import { BROWSER_GUESTS_PER_PANE, retainBrowserGuestUids } from '../lib/browserGuestRetention';
import { browserActionAccessibleName } from '../lib/browserStatusPresentation';

                                                                             
                                                                                
                                                                               
const GROUP_COLORS = [
  { bg: 'bg-tabgroup-1', text: 'text-tabgroup-1', stripe: 'border-t-tabgroup-1' },
  { bg: 'bg-tabgroup-2', text: 'text-tabgroup-2', stripe: 'border-t-tabgroup-2' },
  { bg: 'bg-tabgroup-3', text: 'text-tabgroup-3', stripe: 'border-t-tabgroup-3' },
  { bg: 'bg-tabgroup-4', text: 'text-tabgroup-4', stripe: 'border-t-tabgroup-4' },
  { bg: 'bg-tabgroup-5', text: 'text-tabgroup-5', stripe: 'border-t-tabgroup-5' },
  { bg: 'bg-tabgroup-6', text: 'text-tabgroup-6', stripe: 'border-t-tabgroup-6' },
  { bg: 'bg-tabgroup-7', text: 'text-tabgroup-7', stripe: 'border-t-tabgroup-7' },
  { bg: 'bg-tabgroup-8', text: 'text-tabgroup-8', stripe: 'border-t-tabgroup-8' },
];
                                                                                
                                                                                
                                                                              
                                                                            
                                                                                   
const START_GREETINGS: Readonly<Record<'night' | 'morning' | 'afternoon' | 'evening', readonly string[]>> = {
  night: ['The quiet hours.', 'Still running.', 'Late shift.'],
  morning: ['The workshop is warm.', 'Fresh page.', 'Early light.'],
  afternoon: ['Mid build.', 'Steady on.', 'The long stretch.'],
  evening: ['Golden hour thinking.', 'Winding the day in.', 'Last good hours.'],
};
function startPageGreeting(now: Date = new Date()): string {
  const hour = now.getHours();
  const band = hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
  const lines = START_GREETINGS[band];
  const dayIndex = Math.floor(now.getTime() / 86_400_000);
  return lines[((dayIndex % lines.length) + lines.length) % lines.length];
}

function groupColor(name: string) {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return GROUP_COLORS[h % GROUP_COLORS.length];
}

                                                                                  
                                                                                 
const isWindows = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);

// MOBILE_LAYOUT_PREVIEW_RECEIPT_START
interface MobileLayoutPreviewTransitionResult {
  applied: boolean;
  receipts: BrowserPhoneViewReceipt[];
  failure?: BrowserPhoneViewReceipt;
}

function phoneViewTransportFailureReceipt(
  webContentsId: number,
  on: boolean,
  error: unknown,
): BrowserPhoneViewReceipt {
  return {
    ok: false,
    applied: false,
    mode: 'mobile-layout-preview',
    on,
    target: 'visible-renderer',
    webContentsId,
    width: 402,
    height: 874,
    userAgent: 'mobile Chromium',
    input: 'mouse',
    hostDeviceScaleFactor: true,
    touchEmulation: false,
    deviceScaleFactorEmulation: false,
    layoutState: on ? 'apply-failed' : 'restore-failed',
    degraded: 'transport-unavailable',
    error: error instanceof Error ? error.message : String(error),
  };
}

async function settleMobileLayoutPreviewTransition(
  ids: readonly number[],
  on: boolean,
  trackedIds: Set<number>,
  request: (webContentsId: number, on: boolean) => Promise<BrowserPhoneViewReceipt>,
  commit?: (on: boolean) => void,
): Promise<MobileLayoutPreviewTransitionResult> {
  const receipts: BrowserPhoneViewReceipt[] = [];
  for (const id of ids) {
    try {
      const receipt = await request(id, on);
      receipts.push(receipt);
      if (receipt.applied) {
        if (on) trackedIds.add(id);
        else trackedIds.delete(id);
      }
    } catch (error) {
      receipts.push(phoneViewTransportFailureReceipt(id, on, error));
    }
  }
  const failure = receipts.find((receipt) => !receipt.applied);
  const applied = !failure;
  if (applied) commit?.(on);
  return { applied, receipts, failure };
}
// MOBILE_LAYOUT_PREVIEW_RECEIPT_END

                                                                           
                                                                       
const START_SHORTCUTS = [
  { name: 'Google', url: 'https://www.google.com' },
  { name: 'YouTube', url: 'https://www.youtube.com' },
  { name: 'GitHub', url: 'https://github.com' },
  { name: 'Gmail', url: 'https://mail.google.com' },
  { name: 'Claude', url: 'https://claude.ai' },
  { name: 'ChatGPT', url: 'https://chatgpt.com' },
  { name: 'Grok', url: 'https://grok.com' },
  { name: 'Localhost', url: 'http://localhost:3000' },
];

const BROWSER_POLICY_BLOCK_RE =
  /(browser|app).{0,40}(not secure|not safe|unsupported|not supported|blocked)|this browser or app may not be secure|couldn.t sign you in|use a different browser|open this page in your browser/i;

                                                                         
                                                                
                                                                             
                                 
function friendlyLoadError(code: number, description: string): { title: string; hint: string } {
  switch (code) {
    case -105:                         
    case -137:                              
      return { title: "Can't reach this site", hint: 'Check the address or your connection.' };
    case -106:                             
      return { title: "You're offline", hint: 'Check your network connection and try again.' };
    case -102:                          
      return { title: 'Connection refused', hint: "The server isn't accepting connections on that port." };
    case -101:                        
      return { title: 'Connection reset', hint: 'The connection was closed unexpectedly. Try again.' };
    case -104:                         
    case -109:                           
    case -15:                            
      return { title: "Can't reach this site", hint: 'The server is unreachable right now.' };
    case -7:                 
    case -118:                            
      return { title: 'This site took too long to respond', hint: 'The connection timed out. Try again.' };
    case -200:                                
    case -201:                         
    case -202:                              
    case -203:                            
    case -204:                                    
    case -206:                    
    case -207:                    
    case -210:                                     
    case -213:                     
    case -501:                         
      return { title: "Your connection isn't private", hint: "This site's security certificate is not valid." };
    case -27:                           
    case -30:                         
      return { title: 'This page was blocked', hint: 'The site refused to be displayed here.' };
    default:
      return {
        title: "Can't load this page",
        hint: description || 'Something went wrong loading this page.',
      };
  }
}

                                                                             
                                                                              
                                                                        
                                                                     
                                                                               
const SITE_ZOOM_KEY = 'apex.browser.siteZoom';
function originOf(url: string): string | null {
  try {
    const o = new URL(url).origin;
                                                                              
                                 
    if (!o || o === 'null') return null;
    return o;
  } catch {
    return null;
  }
}
function loadSiteZoom(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SITE_ZOOM_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, number>) : {};
  } catch {
    return {};
  }
}
function getSiteZoom(url: string): number | null {
  const origin = originOf(url);
  if (!origin) return null;
  const map = loadSiteZoom();
  const z = map[origin];
  return typeof z === 'number' ? z : null;
}
function setSiteZoom(url: string, level: number) {
  const origin = originOf(url);
  if (!origin) return;
  try {
    const map = loadSiteZoom();
    if (level === 0) {
                                                                               
      delete map[origin];
    } else {
      map[origin] = level;
    }
    localStorage.setItem(SITE_ZOOM_KEY, JSON.stringify(map));
  } catch {}
}

                                                                             
                                                                            
                                                                               
                                                             
const HOMEPAGE_KEY = 'apex.browser.homepage';
const DEFAULT_HOMEPAGE = 'https://www.google.com';
function getHomepage(): string {
  try {
    const raw = localStorage.getItem(HOMEPAGE_KEY);
    if (raw && raw.trim()) return raw.trim();
  } catch {}
  return DEFAULT_HOMEPAGE;
}
function setHomepage(url: string) {
  try {
    const v = (url || '').trim();
    if (v) localStorage.setItem(HOMEPAGE_KEY, v);
  } catch {}
}

type BrowserHistoryEntry = {
  id: string;
  url: string;
  title?: string;
  kind: 'web' | 'app' | 'project';
  ts: number;
  sessionId?: string;
};

type UrlBarSuggestion = {
  id: string;
  kind: 'history' | 'bookmark' | 'search';
  target: string;
  title: string;
  detail: string;
};

                                                                               
                                                                               
                                                                              
                                                                                
                                                            
function rankUrlBarSuggestions(
  entries: BrowserHistoryEntry[],
  rawQuery: string,
  bookmarks: Array<{ id: string; url: string; title?: string }> = [],
): UrlBarSuggestion[] {
  const query = rawQuery.trim();
  if (!query) return [];
  const needle = query.toLocaleLowerCase();
  const deduped = new Map<
    string,
    { id: string; url: string; title: string; ts: number; visits: number; bookmarked: boolean }
  >();

  for (const entry of entries) {
    if (!entry.url) continue;
    const key = entry.url.toLocaleLowerCase();
    const prior = deduped.get(key);
    if (!prior) {
      deduped.set(key, {
        id: entry.id,
        url: entry.url,
        title: entry.title || '',
        ts: entry.ts,
        visits: 1,
        bookmarked: false,
      });
    } else {
      prior.visits += 1;
      if (entry.ts > prior.ts) {
        prior.ts = entry.ts;
        prior.url = entry.url;
        if (entry.title) prior.title = entry.title;
      }
    }
  }

                                                                              
                                                                                 
                       
  for (const bm of bookmarks) {
    if (!bm?.url) continue;
    const key = bm.url.toLocaleLowerCase();
    const prior = deduped.get(key);
    if (prior) {
      prior.bookmarked = true;
      if (bm.title && !prior.title) prior.title = bm.title;
    } else {
      deduped.set(key, {
        id: `bm-${bm.id}`,
        url: bm.url,
        title: bm.title || '',
        ts: 0,
        visits: 0,
        bookmarked: true,
      });
    }
  }

  const now = Date.now();
  const ranked: UrlBarSuggestion[] = Array.from(deduped.values())
    .map((item) => {
      const urlText = item.url.toLocaleLowerCase();
      const titleText = item.title.toLocaleLowerCase();
      let host = '';
      try {
        host = new URL(item.url).hostname.toLocaleLowerCase().replace(/^www\./, '');
      } catch {}

      let matchScore = 0;
      if (urlText === needle) matchScore = 1_400;
      else if (host === needle) matchScore = 1_300;
      else if (host.startsWith(needle)) matchScore = 1_150;
      else if (titleText.startsWith(needle)) matchScore = 1_050;
      else if (urlText.startsWith(needle)) matchScore = 1_000;
      else if (host.includes(needle)) matchScore = 850;
      else if (titleText.includes(needle)) matchScore = 750;
      else if (urlText.includes(needle)) matchScore = 650;
      if (!matchScore) return null;

      const ageDays = item.ts > 0 ? Math.max(0, now - item.ts) / 86_400_000 : Infinity;
      const recencyScore = item.ts > 0 ? Math.max(0, 180 - Math.log2(ageDays + 1) * 36) : 0;
      const visitScore = Math.min(140, Math.log2(item.visits + 1) * 45);
      const bookmarkScore = item.bookmarked ? 220 : 0;
      return { item, score: matchScore + recencyScore + visitScore + bookmarkScore };
    })
    .filter((x): x is { item: { id: string; url: string; title: string; ts: number; visits: number; bookmarked: boolean }; score: number } => x !== null)
    .sort((a, b) => b.score - a.score || b.item.ts - a.item.ts)
    .slice(0, 6)
    .map(({ item }, index) => ({
      id: `${item.bookmarked ? 'bookmark' : 'history'}-${item.id}-${index}`,
      kind: item.bookmarked ? ('bookmark' as const) : ('history' as const),
      target: item.url,
      title: item.title || item.url,
      detail: item.url,
    }));

  ranked.push({
    id: 'search-query',
    kind: 'search',
    target: query,
    title: `Search for "${query}"`,
    detail: 'Google Search',
  });
  return ranked;
}

function PageMenuItem({
  icon: Icon,
  label,
  hint,
  active,
  onClick,
}: {
  icon: typeof Globe;
  label: string;
  hint?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-bg-hover transition ${
        active ? 'text-accent' : 'text-text-secondary hover:text-text-primary'
      }`}
    >
      <Icon size={13} className="shrink-0" />
      <span className="flex-1 text-left">{label}</span>
      {hint && <span className="text-[9px] text-text-muted font-mono">{hint}</span>}
    </button>
  );
}

interface BrowserPaneProps {
                                                                               
  sessionIdOverride?: string | null;
                                                                        
  ownerLabel?: string;
                                                           
  onCloseSplit?: () => void;
                                                                                          
  routeBindingClient?: BrowserRouteBindingClient;
}

interface BrowserRouteBinding {
  profileId: string;
  partition: string;
}

interface BrowserRouteBindingClient {
  bindVisibleTab(input: { sessionId: string; tabId: string }): Promise<BrowserRouteBinding>;
  releaseVisibleTab?(input: { sessionId: string; tabId: string }): Promise<void> | void;
}

export function BrowserPane({ sessionIdOverride, ownerLabel, onCloseSplit, routeBindingClient }: BrowserPaneProps = {}) {
                                                                             
                                                                         
                                                         
  const activeId = useSessions((s) => s.activeId);
  const targetId = sessionIdOverride ?? activeId;
                                                                                
                                                                          
  const session = useSessions((s) => s.sessions.find((x) => x.id === targetId), sessionOneEqual);
  const sessions = useSessions((s) => s.sessions, sessionsListEqual);
                                                                             
                                  
  const { updateSession, newSession, setActive, pinSession } = useSessions.getState();
  const ask = usePrompt();
  const { toast: notify } = useToast();
  const managedRouteClient = useMemo(() => routeBindingClient ?? (
    (window.api.browser as unknown as { route?: BrowserRouteBindingClient }).route
  ), [routeBindingClient]);
  const [workspacePickerPending, setWorkspacePickerPending] = useState(false);
  const workspacePickerPendingRef = useRef(false);
  const pickWorkspaceItem = useCallback(async () => {
    if (workspacePickerPendingRef.current) return null;
    workspacePickerPendingRef.current = true;
    setWorkspacePickerPending(true);
    try {
      return await window.api.workspace.pickFileOrFolder();
    } catch (cause) {
      notify({ body: `Could not open the workspace picker: ${cause instanceof Error ? cause.message : String(cause)}`, tone: 'error' });
      return null;
    } finally {
      workspacePickerPendingRef.current = false;
      setWorkspacePickerPending(false);
    }
  }, [notify]);

  const tabs = useMemo<string[]>(() => {
    if (!session) return [];
    if (session.previewTabs?.length) return session.previewTabs;
    return session.previewUrl ? [session.previewUrl] : [];
  }, [session?.id, session?.previewTabs, session?.previewUrl]);
  const tabGroups = useMemo<(string | null)[]>(() => {
    if (!session) return [];
    const g = session.previewTabGroups || [];
                                                      
    const out: (string | null)[] = [];
    for (let i = 0; i < tabs.length; i++) out.push(g[i] ?? null);
    return out;
  }, [session?.id, session?.previewTabGroups, tabs.length]);
                                                                              
                                                                            
                                                                      
  const tabOwners = useMemo<(string | null)[]>(() => {
    if (!session) return [];
    const o = session.previewTabOwners || [];
    const out: (string | null)[] = [];
    for (let i = 0; i < tabs.length; i++) out.push(o[i] ?? null);
    return out;
  }, [session?.id, session?.previewTabOwners, tabs.length]);
                                                                            
                                                                               
  const tabPinned = useMemo<boolean[]>(() => {
    if (!session) return [];
    const p = session.previewTabPinned || [];
    const out: boolean[] = [];
    for (let i = 0; i < tabs.length; i++) out.push(!!p[i]);
    return out;
  }, [session?.id, session?.previewTabPinned, tabs.length]);
                                                                                
                                                                              
                                                                               
                                                                           
                                                                                 
                                                                           
  const otherSessions = useMemo(
    () => sessions.filter((s) => !s.isArchived && s.id !== session?.id),
    [sessions, session?.id],
  );
                                                                           
                                                                         
                                                         
  const uniqueGroups = useMemo(() => {
    const seen = new Set<string>();
    for (const g of tabGroups) if (g && !seen.has(g)) seen.add(g);
    return Array.from(seen);
  }, [tabGroups]);

  const [activeTab, setActiveTab] = useState(0);
                                                                            
                                                                              
                                                                               
                                                                                 
                                                                         
  const lastActiveTabBySessionRef = useRef<Map<string, number>>(new Map());
                                                                                
                                                                             
                                                                               
                                           
  const prevSessionIdRef = useRef<string | undefined>(session?.id);
                                                                                
                                                                            
                                                            
  const [dragTabIndex, setDragTabIndex] = useState<number | null>(null);
  const [dropTabIndex, setDropTabIndex] = useState<number | null>(null);
  const dragTabRef = useRef<number | null>(null);
                                                                               
                                                                       
                                                                             
                                                              
  const [tabTitles, setTabTitles] = useState<Record<number, string>>({});
  const [tabFavicons, setTabFavicons] = useState<Record<number, string>>({});
  const [input, setInput] = useState('');
  const [historyEntries, setHistoryEntries] = useState<BrowserHistoryEntry[]>([]);
  const [autocompleteOpen, setAutocompleteOpen] = useState(false);
  const [autocompleteIndex, setAutocompleteIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [canBack, setCanBack] = useState(false);
  const [canForward, setCanForward] = useState(false);
  const [showWelcome, setShowWelcome] = useState(true);
  const [bookmarkSet, setBookmarkSet] = useState<Set<string>>(new Set());
                                                                              
                                                                              
                                                                     
  const [bookmarks, setBookmarks] = useState<Array<{ id: string; url: string; title?: string }>>([]);
                                                                           
  const [bookmarksBarOpen, setBookmarksBarOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('apex.browser.bookmarksBar') === '1';
    } catch {
      return false;
    }
  });
  const [starFlash, setStarFlash] = useState(false);
                                                                                
                                                               
                                                                               
  const [audibleTabs, setAudibleTabs] = useState<Record<number, boolean>>({});
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const [findCount, setFindCount] = useState<{ active: number; matches: number } | null>(null);
  const [networkOpen, setNetworkOpen] = useState(false);
  const [showPageMenu, setShowPageMenu] = useState(false);
  const [zoom, setZoom] = useState(0);                                 
  const [muted, setMuted] = useState(false);
  const [forceDark, setForceDark] = useState(false);
  const [pdfSaving, setPdfSaving] = useState(false);
  const [devtoolsOpen, setDevtoolsOpen] = useState(false);
  const [downloads, setDownloads] = useState<BrowserDownload[]>([]);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
                                                                               
                                                    
  const [toast, setToast] = useState<string | null>(null);
                                                                            
                                                                          
                                                                                  
  const [phoneView, setPhoneView] = useState(false);
                                                                                    
                                                                            
                                                                           
  const [uaMode, setUaMode] = useState<'default' | 'desktop' | 'mobile'>('default');
  const uaModeByUidRef = useRef<Map<string, 'default' | 'desktop' | 'mobile'>>(new Map());
                                                                                 
                                   
  const [heroQuery, setHeroQuery] = useState('');
  const [policyFallback, setPolicyFallback] = useState<{ url: string; title?: string; reason: string } | null>(null);
                                                                            
                                                                           
                                                                           
  const [loadError, setLoadError] = useState<{ code: number; description: string; url: string } | null>(null);
                                                               
  const closedTabsRef = useRef<string[]>([]);
  const webviewRef = useRef<Electron.WebviewTag | null>(null);
  const webviewWrapRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
                                                                             
                                                                            
                                                                       
  const inputFocusedRef = useRef(false);
  const isEditingUrlBar = () =>
    inputFocusedRef.current && document.activeElement === urlInputRef.current;
  const url = tabs[activeTab] || '';
  const safeTimeout = useSafeTimeout();

                                                                             
                                                                               
                                                                             
                                                                           
  const sessionIdRef = useRef(session?.id);
  sessionIdRef.current = session?.id;
                                                                                      
                                                                                     
                                                                                       
                                                                                      
                                                                                     
                                   
  const lastActivityPingRef = useRef(0);
  function signalOperatorBrowserActivity() {
    const sid = sessionIdRef.current;
    if (!sid) return;
    const now = Date.now();
    if (now - lastActivityPingRef.current < 2000) return;
    lastActivityPingRef.current = now;
    try { (window.api?.browser as { signalActivity?: (s: string) => void } | undefined)?.signalActivity?.(sid); } catch {              }
  }
                                                                              
                                                                  
  const navigateRef = useRef<(t: string) => void>(() => {});
                                                                            
                                                                                 
  navigateRef.current = (t: string) => navigate(t);
                                                                            
                                                                            
  const newTabRef = useRef<(t?: string, group?: string | null, background?: boolean) => void>(() => {});
  newTabRef.current = (t?: string, group?: string | null, background?: boolean) =>
    newTab(t, group, background);
                                                                    
                                                                           
                                          
  const tabsRef = useRef<string[]>(tabs);
  tabsRef.current = tabs;
                                                                             
                                                                           
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;

                                                                                
                                                                                
                                                                                   
                                                               
                                                                                  
                                                                                        
                                                                                    
                                                                          
  function shouldHandleBrowserEvent(toSessionId?: string | null): boolean {
    const mine = sessionIdRef.current;
    if (toSessionId) {
                                                                             
                                                                                    
      return !!mine && toSessionId === mine;
    }
                                                                             
                                                                                
                                                           
    return !!mine && mine === activeIdRef.current;
  }

                                                                               
                                                              
  const poolRef = useRef<Map<string, Electron.WebviewTag>>(new Map());
  const tabUidsRef = useRef<string[]>([]);
  const uidSeqRef = useRef(0);
                                                                          
                                                                                  
                                                                               
                                                                                
                                                                                 
                                                                                  
                                                                               
  const renderOrderRef = useRef<string[]>([]);
  const prevReconcileSessionRef = useRef<string | undefined>(undefined);
  const mkUid = () => `wv${uidSeqRef.current++}`;
                                                                                 
                                                                           
                                                                            
                                                                                
                                                                   
  const mountedUidsRef = useRef<Set<string>>(new Set());
  const mountedLruRef = useRef<string[]>([]);
  const [, setGuestPoolRevision] = useState(0);
                                                                               
                                                                               
                                                                              
                                                              
  const srcMapRef = useRef<Map<string, string>>(new Map());
                                                                                 
                                                                                
                                                                               
                                                                             
                                                                                   
                                                                         
                                                                              
                                                                                 
                                                                                 
                                                                             
                                                                           
                  
  const mountedSrcByUidRef = useRef<Map<string, string>>(new Map());
                                                                                
                                                                         
                                                                            
                                                                          
  const forceDarkByUidRef = useRef<Map<string, boolean>>(new Map());
  const darkCssKeyByUidRef = useRef<Map<string, string | null>>(new Map());
  const loadErrorByUidRef = useRef<
    Map<string, { code: number; description: string; url: string } | null>
  >(new Map());
                                                                               
                                                       
  if (prevReconcileSessionRef.current !== session?.id) {
                                                                                 
                                                                               
                                                                              
                                                                  
    mountedUidsRef.current.clear();
    mountedLruRef.current = [];
    forceDarkByUidRef.current.clear();
    darkCssKeyByUidRef.current.clear();
    loadErrorByUidRef.current.clear();
    srcMapRef.current.clear();
    mountedSrcByUidRef.current.clear();
                                          
    tabUidsRef.current = tabs.map(mkUid);
    prevReconcileSessionRef.current = session?.id;
  } else if (tabUidsRef.current.length !== tabs.length) {
                                                                              
                                                                                
                                                          
    tabUidsRef.current = tabs.map((_, i) => tabUidsRef.current[i] || mkUid());
  }
                                                                               
                                                                   
                                                                        
  const tabUids = tabUidsRef.current;
  const [routeBindings, setRouteBindings] = useState<Record<string, BrowserRouteBinding>>({});
  const [routeBindingRevision, setRouteBindingRevision] = useState(0);
  const boundRouteTargetsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    const sessionId = session?.id;
    const uids = [...tabUidsRef.current];
    if (!sessionId || !managedRouteClient) {
      setRouteBindings(Object.fromEntries(uids.map((uid) => [uid, {
        profileId: 'default-shared',
        partition: 'persist:cab-browser',
      }])));
      return;
    }
    const present = new Set(uids);
    for (const uid of boundRouteTargetsRef.current) {
      if (present.has(uid)) continue;
      boundRouteTargetsRef.current.delete(uid);
      void managedRouteClient.releaseVisibleTab?.({ sessionId, tabId: uid });
    }
    setRouteBindings((current) => Object.fromEntries(
      Object.entries(current).filter(([uid]) => present.has(uid)),
    ));
    const missing = uids.filter((uid) => !boundRouteTargetsRef.current.has(uid));
    for (const uid of missing) boundRouteTargetsRef.current.add(uid);
    void Promise.all(missing.map(async (uid) => {
      const binding = await managedRouteClient.bindVisibleTab({ sessionId, tabId: uid });
      if (boundRouteTargetsRef.current.has(uid)) setRouteBindings((current) => ({ ...current, [uid]: binding }));
    })).catch((cause) => {
      for (const uid of missing) boundRouteTargetsRef.current.delete(uid);
      notify({
        body: `Browser route could not be prepared: ${cause instanceof Error ? cause.message : String(cause)}`,
        tone: 'error',
      });
    });
  }, [managedRouteClient, notify, routeBindingRevision, session?.id, tabUids.join('\0')]);
  useEffect(() => {
    const sessionId = session?.id;
    if (!sessionId || !managedRouteClient) return;
    return () => {
      for (const uid of boundRouteTargetsRef.current) {
        void managedRouteClient.releaseVisibleTab?.({ sessionId, tabId: uid });
      }
      boundRouteTargetsRef.current.clear();
      setRouteBindings({});
    };
  }, [managedRouteClient, session?.id]);
  const activeUid = tabUids[activeTab] || '';
  const activeUidRef = useRef(activeUid);
  activeUidRef.current = activeUid;
  function touchRetainedBrowserGuest(uid: string) {
    if (!uid) return;
    const active = activeUidRef.current || uid;
    const result = retainBrowserGuestUids(
      mountedLruRef.current,
      active,
      tabUidsRef.current,
      uid,
      BROWSER_GUESTS_PER_PANE,
    );
    mountedLruRef.current = result.retained;
    mountedUidsRef.current = new Set(result.retained);
    if (!result.evicted.length) return;
    for (const uid of result.evicted) mountedSrcByUidRef.current.delete(uid);
    setGuestPoolRevision((revision) => revision + 1);
  }
                                                                               
                                                                                 
                                                                               
                                                                              
                                                    
  const urlSyncCleanupByUidRef = useRef<Map<string, () => void>>(new Map());
  function commitPooledWebviewUrl(uid: string, newUrl: string) {
    const sid = sessionIdRef.current;
    if (!sid || !newUrl || newUrl === 'about:blank') return;
    const index = tabUidsRef.current.indexOf(uid);
    if (index < 0 || index >= tabsRef.current.length) return;

    srcMapRef.current.set(uid, newUrl);
    loadErrorByUidRef.current.set(uid, null);
    if (uid === activeUidRef.current) {
      setLoadError(null);
      if (!isEditingUrlBar()) setInput(newUrl);
    }

    if (tabsRef.current[index] === newUrl) return;
    const next = tabsRef.current.slice();
    next[index] = newUrl;
                                                                                 
                                                                   
    tabsRef.current = next;
    const activeIndex = tabUidsRef.current.indexOf(activeUidRef.current);
    updateSession(sid, {
      previewTabs: next,
      previewUrl: next[activeIndex] || newUrl,
    });
  }
  const srcForUid = (uid: string, fallback: string) => {
                                                                                   
                                                                               
                                                                          



    if (!srcMapRef.current.has(uid)) srcMapRef.current.set(uid, fallback || session?.previewUrl || getHomepage());
                                                                               
                                                                         
                                                                                
                                                                            
                                                                              
                                                                              
                                             
    if (!mountedSrcByUidRef.current.has(uid))
      mountedSrcByUidRef.current.set(uid, srcMapRef.current.get(uid) || getHomepage());
    return mountedSrcByUidRef.current.get(uid) || getHomepage();
  };
                                                                                 
                                                                            
                                                                              
                                                                             
  useLayoutEffect(() => {
    webviewRef.current = poolRef.current.get(activeUid) || null;
    const activeWebview = webviewRef.current;
    if (activeUid) touchRetainedBrowserGuest(activeUid);
                                                                                 
                                                                               
    if (activeUid && activeWebview) {
      try {
        commitPooledWebviewUrl(activeUid, activeWebview.getURL());
      } catch {}
    }
  }, [activeUid]);
                                                                            
                                                                
  const setPoolRef = (uid: string) => (el: Electron.WebviewTag | null) => {
    if (el) {
      const previous = poolRef.current.get(uid);
      poolRef.current.set(uid, el);
      if (previous !== el || !urlSyncCleanupByUidRef.current.has(uid)) {
        urlSyncCleanupByUidRef.current.get(uid)?.();
        const syncUrl = (event?: Event) => {
          try {
            const detail = event as Event & { url?: string; isMainFrame?: boolean };
            if (detail?.isMainFrame === false) return;
            commitPooledWebviewUrl(uid, detail?.url || el.getURL());
            if (uid === activeUidRef.current) {
              setCanBack(el.canGoBack());
              setCanForward(el.canGoForward());
            }
          } catch {}
        };
        const urlEvents = [
          'did-navigate',
          'did-navigate-in-page',
          'did-redirect-navigation',
          'did-frame-navigate',
          'page-title-updated',
        ] as const;
        urlEvents.forEach((name) => el.addEventListener(name as any, syncUrl));
        urlSyncCleanupByUidRef.current.set(uid, () => {
          urlEvents.forEach((name) => el.removeEventListener(name as any, syncUrl));
        });
                                                                            
        queueMicrotask(syncUrl);
      }
    } else {
                                                                                 
                                                                                
                                                                             
      const previous = poolRef.current.get(uid);
      queueMicrotask(() => {
        if (!previous || previous.isConnected || poolRef.current.get(uid) !== previous) return;
        urlSyncCleanupByUidRef.current.get(uid)?.();
        urlSyncCleanupByUidRef.current.delete(uid);
        poolRef.current.delete(uid);
        if (uid === activeUidRef.current && webviewRef.current === previous) webviewRef.current = null;
      });
    }
    if (el && uid === activeUidRef.current) webviewRef.current = el;
  };

  const toggleDevTools = useCallback(() => {
    const wv = webviewRef.current as any;
    if (!wv) return;
    try {
      if (wv.isDevToolsOpened()) {
        wv.closeDevTools();
        setDevtoolsOpen(false);
      } else {
        wv.openDevTools({ mode: 'right', activate: true } as any);
        setDevtoolsOpen(true);
      }
    } catch {}
  }, []);

                                                                             
                                                                               
  const previewPhoneIdsRef = useRef<Set<number>>(new Set());
  const showMobileLayoutPreviewFailure = useCallback((receipt: BrowserPhoneViewReceipt) => {
    const detail = receipt.degraded || receipt.error || receipt.layoutState;
    setToast(receipt.on
      ? `Mobile layout preview unavailable: ${detail}`
      : `Mobile layout preview remains on: ${detail}`);
    safeTimeout(() => setToast(null), 2400);
  }, [safeTimeout]);
  const requestMobileLayoutPreview = useCallback((id: number, on: boolean) => (
    window.api.browser.setPhoneView(id, on)
  ), []);
  const restoreMobileLayoutPreview = useCallback(async (exceptId?: number, commit = false) => {
    const ids = Array.from(previewPhoneIdsRef.current).filter((id) => id !== exceptId);
    const result = await settleMobileLayoutPreviewTransition(
      ids,
      false,
      previewPhoneIdsRef.current,
      requestMobileLayoutPreview,
      commit ? setPhoneView : undefined,
    );
    if (result.failure) showMobileLayoutPreviewFailure(result.failure);
    return result.applied;
  }, [requestMobileLayoutPreview, showMobileLayoutPreviewFailure]);

                                                                              
  const applyMobileLayoutPreview = useCallback(async (on: boolean, commit = false) => {
    const wv = webviewRef.current as any;
    if (!on) {
      return restoreMobileLayoutPreview(undefined, commit);
    }
    if (!wv) return false;
    try {
      const id = wv.getWebContentsId?.();
      if (typeof id === 'number') {
                                                                             
        await restoreMobileLayoutPreview(id);
        const result = await settleMobileLayoutPreviewTransition(
          [id],
          true,
          previewPhoneIdsRef.current,
          requestMobileLayoutPreview,
          commit ? setPhoneView : undefined,
        );
        if (result.failure) showMobileLayoutPreviewFailure(result.failure);
        return result.applied;
      }
    } catch (error) {
      showMobileLayoutPreviewFailure(phoneViewTransportFailureReceipt(-1, true, error));
    }
    return false;
  }, [requestMobileLayoutPreview, restoreMobileLayoutPreview, showMobileLayoutPreviewFailure]);

  const togglePhoneView = useCallback(async () => {
    await applyMobileLayoutPreview(!phoneView, true);
  }, [applyMobileLayoutPreview, phoneView]);

                                                                               
                                                                            
  useEffect(() => { wireEmbedEvents(); }, []);

  useEffect(() => {
    const pending = phoneView
      ? applyMobileLayoutPreview(true)
      : restoreMobileLayoutPreview();
    pending.catch((error) => showMobileLayoutPreviewFailure(
      phoneViewTransportFailureReceipt(-1, phoneView, error),
    ));
  }, [phoneView, activeTab, activeUid, applyMobileLayoutPreview, restoreMobileLayoutPreview, showMobileLayoutPreviewFailure]);

  useEffect(() => {
    return () => {
      restoreMobileLayoutPreview().catch(() => {});
    };
  }, [restoreMobileLayoutPreview]);

                                                                          
                                                                                
                                                   
                                                                
  useEffect(() => {
    function onAgentPhoneView(e: Event) {
      const detail = (e as CustomEvent).detail || {};
      if (!shouldHandleBrowserEvent(detail.sessionId)) return;
      const on = detail.on === undefined ? true : !!detail.on;
      setPhoneView(on);
      applyMobileLayoutPreview(on).catch((error) => showMobileLayoutPreviewFailure(
        phoneViewTransportFailureReceipt(-1, on, error),
      ));
      if (on && typeof detail.url === 'string' && detail.url.trim()) {
        navigateRef.current(detail.url.trim());
      }
    }
    window.addEventListener('cab:browser-phone-view', onAgentPhoneView);
    return () => window.removeEventListener('cab:browser-phone-view', onAgentPhoneView);
  }, [applyMobileLayoutPreview, showMobileLayoutPreviewFailure]);

  useEffect(() => {
    function onFocus(e: Event) {
      const detail = (e as CustomEvent<{ sessionId?: string }>).detail;
      if (!shouldHandleBrowserEvent(detail?.sessionId)) return;
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
    }
    function onOpenFind(e: Event) {
      const detail = (e as CustomEvent<{ sessionId?: string }>).detail;
      if (!shouldHandleBrowserEvent(detail?.sessionId)) return;
      setFindOpen(true);
    }
    async function onReaderMode(e: Event) {
      const detail = (e as CustomEvent<{ sessionId?: string }>).detail;
      if (!shouldHandleBrowserEvent(detail?.sessionId)) return;
      const wv = webviewRef.current as any;
      if (!wv) return;
                                                                                 
                                                                                    
                                                                                  
                                                                                  
                                                                                
      const js = `(function(){
        try {
          if (window.__cabReaderMode) {
            if (window.__cabReaderOriginal) { document.documentElement.replaceChild(window.__cabReaderOriginal, document.body); }
            window.__cabReaderMode = false; return 'off';
          }
          var KEEP = 'P,H1,H2,H3,H4,H5,H6,UL,OL,LI,BLOCKQUOTE,PRE,CODE,IMG,FIGURE,FIGCAPTION,A,STRONG,EM,B,I,BR,HR,TABLE,THEAD,TBODY,TR,TD,TH,SPAN'.split(',');
          var STRIP = 'script,style,noscript,nav,header,footer,aside,form,iframe,svg,button,input,select,textarea,[role=banner],[role=navigation],[role=complementary],[role=search],[aria-hidden=true],.ad,.ads,.advert,.sidebar,.comment,.comments,.social,.share,.related,.newsletter,.promo,.popup,.modal,.cookie,.subscribe,.paywall';
          function linkDensity(el){ var t=(el.textContent||'').length||1; var l=0; var as=el.querySelectorAll('a'); for(var i=0;i<as.length;i++) l+=(as[i].textContent||'').length; return l/t; }
          var clone = document.body.cloneNode(true);
          clone.querySelectorAll(STRIP).forEach(function(n){ try{ n.remove(); }catch(e){} });
          // Score candidate paragraphs, propagate to ancestors (Readability heuristic).
          var scores = new Map();
          function add(el,s){ if(!el||el.nodeType!==1) return; scores.set(el,(scores.get(el)||0)+s); }
          clone.querySelectorAll('p,pre,td,blockquote,article,section,div').forEach(function(p){
            var txt=(p.textContent||'').trim(); if(txt.length<25) return;
            var s=1 + Math.min(Math.floor(txt.length/100),3) + (txt.match(/,/g)||[]).length;
            add(p,s); add(p.parentElement,s); add(p.parentElement&&p.parentElement.parentElement,s/2);
          });
          var best=null, bestScore=0;
          scores.forEach(function(s,el){ var ld=linkDensity(el); var adj=s*(1-Math.min(ld,0.9)); if(adj>bestScore){ bestScore=adj; best=el; } });
          var root = best || clone.querySelector('article,main,[role=main]') || clone;
          // Keep only article-ish elements; flatten attributes (defang).
          root.querySelectorAll('*').forEach(function(n){
            if(KEEP.indexOf(n.tagName)<0){ if(!(n.textContent||'').trim() && !n.querySelector('img')){ n.remove(); return; } }
            for(var i=n.attributes.length-1;i>=0;i--){ var a=n.attributes[i].name; if(a!=='href'&&a!=='src'&&a!=='alt'){ n.removeAttribute(a); } }
          });
          var title=(document.querySelector('meta[property="og:title"]')||{}).content || (document.querySelector('h1')||{}).textContent || document.title || '';
          var by=(document.querySelector('[rel=author],.byline,.author,[itemprop=author]')||{}).textContent || '';
          var words=(root.textContent||'').trim().split(/\\s+/).length; var mins=Math.max(1,Math.round(words/200));
          var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
          var fg=dark?'#e6e6e6':'#1a1a1a', bg=dark?'#16161a':'#fafafa', mut=dark?'#9a9aa2':'#666', acc=dark?'#7ab7ff':'#0b66c3';
          window.__cabReaderOriginal = document.body;
          var nb=document.createElement('body');
          nb.innerHTML='<div style="max-width:720px;margin:0 auto;padding:56px 24px 96px;font-family:Charter,Georgia,Cambria,serif;font-size:19px;line-height:1.75;color:'+fg+'">'
            +'<h1 style="font-size:30px;line-height:1.25;margin:0 0 6px;font-weight:700">'+(title||'Reader')+'</h1>'
            +'<div style="font-size:13px;color:'+mut+';margin:0 0 28px;border-bottom:1px solid '+(dark?'#2a2a30':'#e5e5e5')+';padding-bottom:14px">'+(by?by.trim()+' · ':'')+mins+' min read</div>'
            +'<div class="cab-reader-body">'+root.innerHTML+'</div></div>';
          document.documentElement.replaceChild(nb,document.body);
          document.body.style.background=bg;
          document.querySelectorAll('.cab-reader-body img').forEach(function(im){ im.style.maxWidth='100%'; im.style.height='auto'; im.style.borderRadius='6px'; im.style.margin='18px 0'; });
          document.querySelectorAll('.cab-reader-body a').forEach(function(a){ a.style.color=acc; });
          document.querySelectorAll('.cab-reader-body pre').forEach(function(p){ p.style.cssText='background:'+(dark?'#0e0e12':'#f0f0f0')+';padding:14px;border-radius:8px;overflow:auto;font-size:14px'; });
          window.__cabReaderMode = true; return 'on';
        } catch(e){ return 'err:'+e; }
      })()`;
      try {
        const r = await wv.executeJavaScript(js, true);
        if (typeof r === 'string' && r.startsWith('err:')) showToast('Reader mode unavailable on this page');
      } catch {}
    }
    async function onSendSelection(e: Event) {
      const detail = (e as CustomEvent<{ sessionId?: string }>).detail;
      if (!shouldHandleBrowserEvent(detail?.sessionId)) return;
      const wv = webviewRef.current as any;
      if (!wv) return;
      const sourceSessionId = sessionIdRef.current;
      try {
        const sel = await wv.executeJavaScript('String(window.getSelection())', true);
        if (sessionIdRef.current !== sourceSessionId || webviewRef.current !== wv) return;
        if (sel && typeof sel === 'string' && sel.trim()) {
          const ctx = `Context from ${urlRef.current}:\n\n${sel.slice(0, 8000).trim()}\n\n---\n\n`;
          if (sourceSessionId) useSessions.getState().setSessionDraft(sourceSessionId, ctx);
          window.dispatchEvent(new CustomEvent('cab:prefill-input', {
            detail: { text: ctx, sessionId: sourceSessionId },
          }));
        }
      } catch {}
    }
    function onNavigateBrowser(e: Event) {
      const detail = (e as CustomEvent<any>).detail;
                                                                          
                                                                               
                                                                               
                                                                                
                                                                
      let target: string | undefined;
      let toSessionId: string | undefined;
      if (typeof detail === 'string') {
        target = detail;
      } else if (detail && typeof detail === 'object') {
        target = detail.url;
        toSessionId = detail.sessionId;
      }
      if (!target) return;
      if (!shouldHandleBrowserEvent(toSessionId)) return;
      navigateRef.current(target);
    }
    function onSwitchTab(e: Event) {
                                                                              
                                                                                 
      const detail = (e as CustomEvent<any>).detail;
      if (!detail || typeof detail !== 'object') return;
      const { index, sessionId: toSessionId } = detail as { index: number; sessionId?: string };
      if (!shouldHandleBrowserEvent(toSessionId)) return;
                                                                                    
                                                                      
      const n = tabsRef.current.length;
      if (typeof index === 'number' && n > 0) {
        const idx = index === -1 ? n - 1 : Math.max(0, Math.min(index, n - 1));
        setActiveTab(idx);
      }
    }
    function onOpenTab(e: Event) {
                                                                         
                                                                             
                                                                               
                                                     
      const detail = (e as CustomEvent<any>).detail;
      let target: string | undefined;
      let toSessionId: string | undefined;
      let background = false;
      if (typeof detail === 'string') {
        target = detail;
      } else if (detail && typeof detail === 'object') {
        target = detail.url;
        toSessionId = detail.sessionId;
        background = !!detail.background;
      }
      if (!target) return;
                                                                                
                                                              
                                                                                        
                                                                                 
                                                                                  
                                                                                 
                                                                            
                                                   
      if (!shouldHandleBrowserEvent(toSessionId)) return;
      newTabRef.current(target, null, background);
    }
    window.addEventListener('cab:focus-url-bar', onFocus);
    window.addEventListener('cab:browser-find', onOpenFind);
    window.addEventListener('cab:browser-send-selection', onSendSelection);
    window.addEventListener('cab:browser-reader-mode', onReaderMode);
    window.addEventListener('cab:navigate-browser', onNavigateBrowser as any);
    window.addEventListener('cab:switch-tab', onSwitchTab as any);
    window.addEventListener('cab:browser-open-tab', onOpenTab as any);
    return () => {
      window.removeEventListener('cab:focus-url-bar', onFocus);
      window.removeEventListener('cab:browser-find', onOpenFind);
      window.removeEventListener('cab:browser-send-selection', onSendSelection);
      window.removeEventListener('cab:browser-reader-mode', onReaderMode);
      window.removeEventListener('cab:navigate-browser', onNavigateBrowser as any);
      window.removeEventListener('cab:switch-tab', onSwitchTab as any);
      window.removeEventListener('cab:browser-open-tab', onOpenTab as any);
    };
                                                                           
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const wv = webviewRef.current as any;
    if (!wv) return;
    function onFoundInPage(e: any) {
      if (e?.result) {
        setFindCount({ active: e.result.activeMatchOrdinal, matches: e.result.matches });
      }
    }
    try {
      wv.addEventListener('found-in-page', onFoundInPage);
    } catch {}
    return () => {
      try {
        wv.removeEventListener('found-in-page', onFoundInPage);
      } catch {}
    };
                                                                              
                                                                                 
                                                                               
  }, [activeUid]);

                                                                            
                                                                              
                                                                              
  useEffect(() => {
    try { window.api.network.setCapture(networkOpen); } catch {}
    return () => {
                                                                       
      if (networkOpen) {
        try { window.api.network.setCapture(false); } catch {}
      }
    };
  }, [networkOpen]);

                                                                                
                                                                                 
  useEffect(() => {
    let mounted = true;
    try {
      window.api.browser.downloads.list().then((l) => {
        if (mounted) setDownloads(l || []);
      });
    } catch {}
    let unsub = () => {};
    try {
      unsub = window.api.browser.downloads.onUpdate((list) => {
        setDownloads((prev) => {
                                                                              
          const wasActive = prev.filter((d) => d.state === 'progressing' || d.state === 'paused').length;
          const nowActive = list.filter((d) => d.state === 'progressing' || d.state === 'paused').length;
          if (nowActive > wasActive) setDownloadsOpen(true);
          return list;
        });
      });
    } catch {}
    return () => {
      mounted = false;
      try { unsub(); } catch {}
    };
  }, []);

                                                                                 
                                                                                
                                                              
  const mutedRef = useRef(false);
  mutedRef.current = muted;
  const forceDarkRef = useRef(false);
  forceDarkRef.current = forceDark;
                                                                                                                               
                                                                                 
                                                                                
                                                                              
                                                                                 
                                                                                
                                                                             
                                                                            
  const sessionMutedRef = useRef(false);
  sessionMutedRef.current = !!session?.muted;
  const tabMutedByUidRef = useRef<Map<string, boolean>>(new Map());
                                                                             
  const effectiveMute = (uid: string) =>
    sessionMutedRef.current || !!tabMutedByUidRef.current.get(uid);
                                                                                
                                                                        
                                                                      
  const pendingMuteRef = useRef(false);
                                                                              
                                                                              
                                                                              
                                                                  
  useEffect(() => {
    const wv = webviewRef.current as any;
    let z = 0;
    try { if (typeof wv?.getZoomLevel === 'function') z = wv.getZoomLevel() || 0; } catch {}
    setZoom(z);
    let isMuted = false;
    try { isMuted = !!wv?.isAudioMuted?.(); } catch {}
    if (pendingMuteRef.current) {
      try { wv?.setAudioMuted?.(true); } catch {}
      isMuted = true;
                                                                                  
      if (activeUid) tabMutedByUidRef.current.set(activeUid, true);
      pendingMuteRef.current = false;
    }
                                                                                  
                                                                              
    if (sessionMutedRef.current && activeUid) {
      try { wv?.setAudioMuted?.(true); } catch {}
      isMuted = true;
    }
    setMuted(isMuted);
    setForceDark(!!forceDarkByUidRef.current.get(activeUid));
    darkCssKeyRef.current = darkCssKeyByUidRef.current.get(activeUid) ?? null;
    setLoadError(loadErrorByUidRef.current.get(activeUid) ?? null);
  }, [activeUid]);
                                                                               
                                                                             
  useEffect(() => {
    const wv = webviewRef.current as any;
    if (!wv) return;
    async function reapply() {
      try {
        if (zoomRef.current) wv.setZoomLevel?.(zoomRef.current);
                                                                               
                                                                            
                                                                               
                                                          
        if (effectiveMute(activeUidRef.current)) wv.setAudioMuted?.(true);
        if (forceDarkRef.current) {
          darkCssKeyRef.current = await wv.insertCSS(
            'html{filter:invert(0.92) hue-rotate(180deg)!important;background:#0e0e0e!important}' +
              'img,video,picture,canvas,svg,iframe,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)!important}',
          );
          darkCssKeyByUidRef.current.set(activeUidRef.current, darkCssKeyRef.current);
        }
      } catch {}
    }
    wv.addEventListener('dom-ready', reapply);
    return () => {
      try {
        wv.removeEventListener('dom-ready', reapply);
      } catch {}
    };
  }, [activeUid]);

                                                                                                            
                                                                               
                                                                                 
                                                                                
                                                                                  
                                                                                
                                                                                
                                                                              
                                                                             
                                                                              
                                                                              
                                                                                
                                                       
  const wvMuteEnforcedRef = useRef<WeakSet<object>>(new WeakSet());
  useEffect(() => {
    const apply = () => {
      for (const [uid, wv] of poolRef.current.entries()) {
        try { (wv as any)?.setAudioMuted?.(effectiveMute(uid)); } catch {}
      }
    };
    apply();
                                                                                  
                                                                             
    const attached: Array<{ wv: any; handler: () => void }> = [];
    for (const [uid, wv] of poolRef.current.entries()) {
      const el = wv as any;
      if (!el || wvMuteEnforcedRef.current.has(el)) continue;
      const handler = () => {
                                                                            
        try { el.setAudioMuted?.(effectiveMute(uid)); } catch {}
      };
      try {
        el.addEventListener('dom-ready', handler);
        wvMuteEnforcedRef.current.add(el);
        attached.push({ wv: el, handler });
      } catch {}
    }
                                                                               
    if (activeUid) setMuted(effectiveMute(activeUid));
    return () => {
      for (const { wv, handler } of attached) {
        try { wv.removeEventListener('dom-ready', handler); wvMuteEnforcedRef.current.delete(wv); } catch {}
      }
    };
                                                                                 
                                                                                
                                                                   
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.muted, tabUids, activeUid]);

  function findInPage(direction: 'forward' | 'backward' = 'forward') {
    const wv = webviewRef.current as any;
    if (!wv || !findQuery) return;
    try {
      wv.findInPage(findQuery, { forward: direction === 'forward', findNext: true });
    } catch {}
  }

  function stopFind() {
    const wv = webviewRef.current as any;
    try {
      wv?.stopFindInPage?.('clearSelection');
    } catch {}
    setFindOpen(false);
    setFindQuery('');
    setFindCount(null);
  }

                                                                                
  const darkCssKeyRef = useRef<string | null>(null);
  function applyZoom(level: number) {
    const z = Math.max(-4, Math.min(5, level));
    setZoom(z);
    const wv = webviewRef.current as any;
    try { wv?.setZoomLevel?.(z); } catch {}
                                                                          
                                                                           
                                                                            
                                                          
    let pageUrl = '';
    try { pageUrl = wv?.getURL?.() || ''; } catch {}
    if (!pageUrl || pageUrl === 'about:blank') pageUrl = urlRef.current || '';
    setSiteZoom(pageUrl, z);
  }
  function toggleMute() {
    const wv = webviewRef.current as any;
                                                                              
                                                                                
                                                                                
                                                                                 
                                                                   
    const nextManual = !tabMutedByUidRef.current.get(activeUidRef.current);
    if (activeUidRef.current) tabMutedByUidRef.current.set(activeUidRef.current, nextManual);
    const eff = sessionMutedRef.current || nextManual;
    setMuted(eff);
    try { wv?.setAudioMuted?.(eff); } catch {}
  }
                                                                                 
                                                                              
                                                                                 
                                                               
  function toggleTabMute(i: number) {
    if (i === activeTab) {
      toggleMute();
      return;
    }
    pendingMuteRef.current = true;
    setTab(i);
  }
  async function toggleForceDark() {
    const wv = webviewRef.current as any;
    if (!wv) return;
    const next = !forceDark;
    setForceDark(next);
    forceDarkByUidRef.current.set(activeUidRef.current, next);
    try {
      if (next) {
        const css =
          'html{filter:invert(0.92) hue-rotate(180deg)!important;background:#0e0e0e!important}' +
          'img,video,picture,canvas,svg,iframe,[style*="background-image"]{filter:invert(1) hue-rotate(180deg)!important}';
        darkCssKeyRef.current = await wv.insertCSS(css);
        darkCssKeyByUidRef.current.set(activeUidRef.current, darkCssKeyRef.current);
      } else if (darkCssKeyRef.current) {
        await wv.removeInsertedCSS(darkCssKeyRef.current);
        darkCssKeyRef.current = null;
        darkCssKeyByUidRef.current.set(activeUidRef.current, null);
      }
    } catch {}
  }
  async function savePagePdf() {
    const wv = webviewRef.current as any;
    if (!wv || pdfSaving) return;
    setPdfSaving(true);
    try {
      const wcid = wv.getWebContentsId();
      const r = await window.api.browser.savePdf(wcid, urlRef.current || '');
      if (r?.ok && r.path) {
                                                                     
                                                                
        newTab(encodeURI('file:///' + r.path.replace(/\\/g, '/')));
      }
    } catch {}
    setPdfSaving(false);
  }
  function reopenClosedTab() {
    const u = closedTabsRef.current.pop();
    if (u) newTab(u);
  }
                                                                               
  function showToast(msg: string) {
    setToast(msg);
    safeTimeout(() => setToast(null), 1800);
  }
                                                                               
                                                                               
                                                                                               
  async function embedAppFromPicker() {
    if (!window.api?.embed?.pickAndOpen) { showToast('App embedding needs the latest update'); return; }
    showToast('Choose an app to embed…');
    try {
      const r = await window.api.embed.pickAndOpen(session?.id ?? targetId ?? null);
      if (r?.canceled) { setToast(null); return; }
      if (r?.ok) showToast(`Embedded ${r.title || 'app'}`);
      else showToast(`Couldn't embed: ${r?.error || 'failed'}`);
    } catch (err) {
      showToast(`Embed failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
                                                                                    
                                                                                   
                                                                                    
  const cwsExtId = useMemo(() => {
                                                                             
                                                                                   
                                                       
    const m = (url || '').match(/(?:chromewebstore\.google\.com|chrome\.google\.com\/webstore)\/detail\/(?:[^/]+\/)?([a-p]{32})/);
    return m ? m[1] : null;
  }, [url]);
  const addCwsExtension = useCallback(async () => {
    if (!cwsExtId) return;
    showToast('Installing extension…');
    try {
      const r = await window.api.browser.installFromWebStore(cwsExtId);
      if (r?.ok) {
        const runtimeStatus = String(r.state || 'failed').replace(/_/g, ' ');
        showToast(`${r.name || 'Extension'} installed. Runtime status: ${runtimeStatus}.`);
      }
      else showToast(`Couldn't install: ${r?.error || 'failed'}`);
    } catch (err) {
      showToast(`Install failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cwsExtId]);

                                                                                  
                                                                                   
                                                                                     
                                                                         
  const [extActions, setExtActions] = useState<Array<{ id: string; title: string; iconDataUrl: string | null; hasPopup: boolean }>>([]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const listed = await window.api.browser.listExtensions();
        if (!alive) return;
        setExtActions(
          (listed || [])
            .filter((e) => e.action && (e.state === 'ready' || e.state === 'partial'))
            .map((e) => ({ id: e.id, title: e.action!.title || e.name, iconDataUrl: e.action!.iconDataUrl, hasPopup: !!e.action!.popup })),
        );
      } catch {              }
    };
    void load();
    const off = window.api.browser.onExtensionsChanged?.(load);
    return () => { alive = false; off?.(); };
  }, []);
  const openExtAction = useCallback((extId: string, e: React.MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    void window.api.browser
      .openExtensionPopup(extId, { x: Math.round(r.right - 380), y: Math.round(r.bottom + 2) })
      .then((res) => { if (res && !res.ok && res.error) showToast(res.error); })
      .catch(() => {});
  }, []);

                                                                                 
                                                                            
                                                                                    
  const TB_ICON = 15;
  const tbBtn = `h-7 w-7 flex items-center justify-center rounded-md transition ${focusRing}`;
  const tbIdle = 'text-text-secondary hover:text-text-primary hover:bg-bg-hover';
  const tbOn = 'text-accent bg-accent/10';
                                                                                
                                                                                   
                                                                                    
  const navBtn = `h-[26px] w-[26px] flex items-center justify-center rounded-md bg-bg-elevated shadow-e1 text-text-secondary transition hover:bg-bg-overlay hover:text-text-primary hover:-translate-y-px disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:hover:bg-bg-elevated ${focusRing}`;

                                                                                
                                                                                    
                                                                                
                                                                                 
                                                                              
                                                                                  
  async function openPickedExecutable(p: string) {
    const ext = (p.split('.').pop() || '').toLowerCase();
    const embeddable = isWindows && ['exe', 'bat', 'cmd', 'com'].includes(ext);
    if (!embeddable || !window.api?.embed?.open) {
      window.api.workspace.openPath(p);
      return;
    }
    const name = p.split(/[\\/]/).pop() || 'app';
    showToast(`Embedding ${name}…`);
    try {
      const r = await window.api.embed.open({ target: p, userConsent: true, sessionId: session?.id ?? targetId ?? null });
      if (r?.ok) { showToast(`Embedded ${r.title || name}`); return; }
                                                                                                 
      showToast(`Couldn't embed — opening externally`);
      window.api.workspace.openPath(p);
    } catch (err) {
      showToast(`Embed failed: ${err instanceof Error ? err.message : String(err)} — opening externally`);
      window.api.workspace.openPath(p);
    }
  }
                                                                                 
  function goHome() {
    navigate(getHomepage());
  }
                                                                               
  function setCurrentAsHomepage() {
    const u = urlRef.current;
    if (!u) return;
    setHomepage(u);
    showToast('Homepage set');
  }
                                                                              
                                                                                 
                                   
  function onTabStripDragOver(e: React.DragEvent) {
    if (dragTabRef.current !== null) return;
    const dt = e.dataTransfer;
    if (dt && (dt.types.includes('Files') || dt.types.includes('text/uri-list') || dt.types.includes('text/plain'))) {
      e.preventDefault();
      try { dt.dropEffect = 'copy'; } catch {}
    }
  }
  function onTabStripDrop(e: React.DragEvent) {
    if (dragTabRef.current !== null) return;
    const dt = e.dataTransfer;
    if (!dt) return;
    if (dt.files && dt.files.length) {
      e.preventDefault();
      let opened = 0;
      for (const f of Array.from(dt.files)) {
        const p = (f as unknown as { path?: string }).path;
        if (p) { newTab('file:///' + p.replace(/\\/g, '/').replace(/^\/+/, ''), null, true); opened++; }
      }
      if (opened) showToast(`Opened ${opened} file${opened > 1 ? 's' : ''} in new tab${opened > 1 ? 's' : ''}`);
      return;
    }
    const uri = dt.getData('text/uri-list') || dt.getData('text/plain');
    if (uri && uri.trim()) {
      e.preventDefault();
      const first = uri.split(/[\r\n]+/).find((l) => l && !l.startsWith('#'));
      if (first) { newTab(first.trim(), null, true); showToast('Opened link in new tab'); }
    }
  }
                                                                                   
                                                                          
  function setTabUAMode(mode: 'default' | 'desktop' | 'mobile') {
    setShowPageMenu(false);
    const wv = webviewRef.current as any;
    const id = wv?.getWebContentsId?.();
    if (typeof id !== 'number') return;
    setUaMode(mode);
    if (activeUid) uaModeByUidRef.current.set(activeUid, mode);
    void (window.api?.browser as any)?.setTabUA?.(id, mode);
                                                                            
    setTimeout(() => { try { wv.reload(); } catch {} }, 60);
    showToast(mode === 'default' ? 'User agent: default' : `Viewing as ${mode === 'mobile' ? 'Mobile' : 'Desktop'}`);
  }
                                                                                    
                                                                                 
                                                                                   
                                                                               
  async function clearSiteDataAndReload() {
    setShowPageMenu(false);
    const wv = webviewRef.current as any;
    const cur = String(wv?.getURL?.() || urlRef.current || '');
    let label = cur;
    try { label = new URL(cur).hostname || cur; } catch {                }
    try {
      const r = await (window.api?.browser as any)?.clearSiteData?.(cur);
      if (r?.ok) {
        showToast(`Cleared data for ${r.base || label} — reloading`);
        try { wv?.reload?.(); } catch {              }
      } else {
        showToast(`Couldn't clear site data${r?.error ? ': ' + r.error : ''}`);
      }
    } catch { showToast("Couldn't clear site data"); }
  }
                                                                                 
                                                                             
                                                                              
  async function togglePiP() {
    const wv = webviewRef.current as any;
    if (!wv) return;
    try {
      const inPip = await wv.executeJavaScript(
        "(async()=>{const v=[...document.querySelectorAll('video')].find(x=>!x.paused)||document.querySelector('video'); if(v&&document.pictureInPictureElement!==v){await v.requestPictureInPicture().catch(()=>{});return !!document.pictureInPictureElement} if(document.pictureInPictureElement){await document.exitPictureInPicture().catch(()=>{});} return false})()",
        true,
      );
      const hasVideo = await wv.executeJavaScript('!!document.querySelector("video")', true).catch(() => true);
      if (!hasVideo) showToast('No video found');
      else showToast(inPip ? 'Picture-in-Picture on' : 'Picture-in-Picture off');
    } catch {
      showToast('Picture-in-Picture unavailable');
    }
  }
                                                                                 
                                                                           
                                                                                 
                        
  function retryLoad() {
    const failed = loadError?.url;
    setLoadError(null);
    loadErrorByUidRef.current.set(activeUidRef.current, null);
    const wv = webviewRef.current as any;
    if (failed) {
      navigate(failed);
      return;
    }
    try {
      wv?.reload?.();
    } catch {}
  }
  async function openSystemBrowser(target = urlRef.current) {
    if (!target) return;
    await window.api.browser.openExternal(target);
  }
  async function inspectPolicyFallback(pageUrl: string, title?: string) {
    const wv = webviewRef.current as any;
    if (!wv || !pageUrl || pageUrl === 'about:blank') {
      setPolicyFallback(null);
      return;
    }
    try {
      const text = await wv.executeJavaScript('document.body ? document.body.innerText.slice(0, 6000) : ""', true);
      const haystack = `${title || ''}\n${pageUrl}\n${typeof text === 'string' ? text : ''}`;
      if (BROWSER_POLICY_BLOCK_RE.test(haystack)) {
        setPolicyFallback({ url: pageUrl, title, reason: 'embedded browser blocked by site policy' });
      } else {
        setPolicyFallback(null);
      }
    } catch {
      setPolicyFallback(null);
    }
  }
  const zoomRef = useRef(0);
  zoomRef.current = zoom;
                                                                               
                                                                              
                                    
  const reopenClosedTabRef = useRef<() => void>(() => {});
  reopenClosedTabRef.current = reopenClosedTab;
                                                                            
                                                             
  const savePagePdfRef = useRef<() => void>(() => {});
  savePagePdfRef.current = () => { void savePagePdf(); };
                                                                              
                                                                   
  const goHomeRef = useRef<() => void>(() => {});
  goHomeRef.current = goHome;
                                                                                
                                                                                    
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  const closeTabRef = useRef<(i: number) => void>(() => {});
  closeTabRef.current = closeTab;
                                                                              
                                                        
  const findInputRef = useRef<HTMLInputElement>(null);
                                                                            
                                                                              
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
                                                                               
                                                                               
                                                                             
      if (!shouldHandleBrowserEvent()) return;
      const claim = () => {
        e.preventDefault();
                                                                             
                                                                               
                                                                               
        e.stopImmediatePropagation();
      };
                                                                          
      if (e.key === 'F12') {
        const t0 = e.target as HTMLElement | null;
        if (!(t0 && (t0.tagName === 'INPUT' || t0.tagName === 'TEXTAREA' || t0.isContentEditable))) {
          claim();
          toggleDevTools();
        }
        return;
      }
                                                                          
                                                                           
                                                                  
      if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '/') {
        const tf = e.target as HTMLElement | null;
        if (tf && (tf.tagName === 'INPUT' || tf.tagName === 'TEXTAREA' || tf.isContentEditable)) return;
        claim();
        setFindOpen(true);
                                                                                
                                                    
        requestAnimationFrame(() => {
          try { findInputRef.current?.focus(); findInputRef.current?.select(); } catch {}
        });
        return;
      }
                                                                                 
                                                                          
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'Home') {
        const th = e.target as HTMLElement | null;
        if (th && (th.tagName === 'INPUT' || th.tagName === 'TEXTAREA' || th.isContentEditable)) return;
        claim();
        goHomeRef.current();
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.key === '=' || e.key === '+') { claim(); applyZoom(zoomRef.current + 1); }
      else if (e.key === '-' || e.key === '_') { claim(); applyZoom(zoomRef.current - 1); }
      else if (e.key === '0') { claim(); applyZoom(0); }
                                                                               
                                                                              
      else if (e.key.toLowerCase() === 'p' && !e.shiftKey) { claim(); savePagePdfRef.current(); }
      else if (e.shiftKey && e.key.toLowerCase() === 'i') { claim(); toggleDevTools(); }
                                                                          
      else if (e.shiftKey && e.key.toLowerCase() === 't') { claim(); reopenClosedTabRef.current(); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleDevTools]);

                                                                                    
                                                                                      
                                                                                     
                                                                                  
                                                                                     
                                                                        
  useLayoutEffect(() => {
    const scoped = (e: Event) => shouldHandleBrowserEvent((e as CustomEvent<any>)?.detail?.sessionId);
    const onNewTab = (e: Event) => { if (scoped(e)) newTabRef.current(undefined, null, false); };
    const onCloseTab = (e: Event) => {
      if (!scoped(e)) return;
      const detail = (e as CustomEvent<{
        index?: number;
        handled?: boolean;
        error?: string;
      }>).detail;
                                                                            
                                                                               
                                                                        
      if (detail?.handled) return;
      const requestedIndex = Number.isInteger(detail?.index)
        ? Number(detail.index)
        : activeTabRef.current;
      const tabCount = tabsRef.current.length;
      if (requestedIndex < 0 || requestedIndex >= tabCount) {
        if (detail) {
          detail.handled = true;
          detail.error = `tab index ${requestedIndex} is no longer available`;
        }
        return;
      }
      if (detail) detail.handled = true;
      closeTabRef.current(requestedIndex);
    };
    const onCycleTab = (e: Event) => {
      if (!scoped(e)) return;
      const dir = (e as CustomEvent<any>)?.detail?.dir === -1 ? -1 : 1;
      const n = tabsRef.current.length;
      if (n <= 1) return;
      setActiveTab((i) => (dir === -1 ? (i - 1 + n) % n : (i + 1) % n));
    };
    const onBack = (e: Event) => { if (scoped(e)) { try { (webviewRef.current as any)?.goBack?.(); } catch {} } };
    const onForward = (e: Event) => { if (scoped(e)) { try { (webviewRef.current as any)?.goForward?.(); } catch {} } };
    const onReload = (e: Event) => {
      if (!scoped(e)) return;
      const hard = !!(e as CustomEvent<any>)?.detail?.hard;
      try { const wv = webviewRef.current as any; if (hard) (wv?.reloadIgnoringCache?.() ?? wv?.reload?.()); else wv?.reload?.(); } catch {}
    };
    window.addEventListener('cab:browser-new-tab', onNewTab as any);
    window.addEventListener('cab:browser-close-tab', onCloseTab as any);
    window.addEventListener('cab:browser-cycle-tab', onCycleTab as any);
    window.addEventListener('cab:browser-back', onBack as any);
    window.addEventListener('cab:browser-forward', onForward as any);
    window.addEventListener('cab:browser-reload', onReload as any);
    return () => {
      window.removeEventListener('cab:browser-new-tab', onNewTab as any);
      window.removeEventListener('cab:browser-close-tab', onCloseTab as any);
      window.removeEventListener('cab:browser-cycle-tab', onCycleTab as any);
      window.removeEventListener('cab:browser-back', onBack as any);
      window.removeEventListener('cab:browser-forward', onForward as any);
      window.removeEventListener('cab:browser-reload', onReload as any);
    };
  }, []);

  const urlRef = useRef(url);
  urlRef.current = url;
  const bookmarkSetRef = useRef(bookmarkSet);
  bookmarkSetRef.current = bookmarkSet;

  const toggleBookmark = useCallback(async () => {
    const u = urlRef.current;
    if (!u) return;
    const wv = webviewRef.current;
    let title = '';
    try {
      title = wv?.getTitle() || '';
    } catch {}
    if (bookmarkSetRef.current.has(u)) {
      const r = await window.api.bookmarks.get();
      const hit = (r.items || []).find((b) => b.url === u);
      if (hit) await window.api.bookmarks.delete(hit.id);
    } else {
      await window.api.bookmarks.add({ url: u, title });
    }
    window.dispatchEvent(new CustomEvent('cab:bookmarks-changed'));
    setStarFlash(true);
    safeTimeout(() => setStarFlash(false), 600);
  }, [safeTimeout]);

                                                                                 
                                                                             
  const removeBookmark = useCallback(async (id: string) => {
    try {
      await window.api.bookmarks.delete(id);
      window.dispatchEvent(new CustomEvent('cab:bookmarks-changed'));
    } catch (cause) {
      notify({ body: `Bookmark was not removed: ${cause instanceof Error ? cause.message : String(cause)}`, tone: 'error' });
    }
  }, [notify]);

                                                              
  const toggleBookmarksBar = useCallback(() => {
    setBookmarksBarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('apex.browser.bookmarksBar', next ? '1' : '0');
      } catch {}
      return next;
    });
  }, []);

  useEffect(() => {
    let cancel = false;
    async function loadBookmarks() {
      const r = await window.api.bookmarks.get();
      if (!cancel) {
        const items = r.items || [];
        setBookmarkSet(new Set(items.map((b) => b.url)));
                                                                                   
        setBookmarks(items.map((b) => ({ id: b.id, url: b.url, title: b.title })));
      }
    }
    loadBookmarks();
    function onChange() {
      loadBookmarks();
    }
    function onBookmarkCurrent(e: Event) {
      const detail = (e as CustomEvent<{ sessionId?: string }>).detail;
      if (!shouldHandleBrowserEvent(detail?.sessionId)) return;
      toggleBookmark();
    }
    window.addEventListener('cab:bookmarks-changed', onChange);
    window.addEventListener('cab:bookmark-current', onBookmarkCurrent);
    return () => {
      cancel = true;
      window.removeEventListener('cab:bookmarks-changed', onChange);
      window.removeEventListener('cab:bookmark-current', onBookmarkCurrent);
    };
  }, [toggleBookmark]);

  useEffect(() => {
    const prevId = prevSessionIdRef.current;
    const curId = session?.id;
                                                                                  
                                                                               
    if (prevId && prevId !== curId) lastActiveTabBySessionRef.current.set(prevId, activeTabRef.current);
    prevSessionIdRef.current = curId;

    setShowWelcome(tabs.length === 0);
                                                                             
                                                                                
                                                                               
    const remembered = curId ? lastActiveTabBySessionRef.current.get(curId) : undefined;
    const maxIdx = Math.max(0, tabs.length - 1);
    const restored =
      remembered !== undefined ? Math.min(remembered, maxIdx) : undefined;
    setActiveTab((i) => (restored !== undefined ? restored : Math.min(i, maxIdx)));
                                                                             
                                             
    setInput((restored !== undefined ? tabs[restored] : tabs[0]) || '');
                                                                              
                                                                                  
    setTabTitles({});
    setTabFavicons({});
                                                                               
    setAudibleTabs({});
                                                                            
                                                                                     
                                                                               
                                   
  }, [session?.id]);

                                                                           
                                                                             
                                                                             
                                                                        
                                                                      
                                                                                  
  useEffect(() => {
    if (tabs.length > 0) setShowWelcome(false);
  }, [tabs.length]);

  useEffect(() => {
                                                                               
                                                         
    if (!isEditingUrlBar()) setInput(url);
  }, [url, activeTab]);

                                                                               
                                                                                
                                                                                
  useEffect(() => {
    if (!autocompleteOpen || !input.trim()) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void window.api.history
        .get()
        .then((result) => {
          if (!cancelled) setHistoryEntries(result.entries || []);
        })
        .catch(() => {
          if (!cancelled) setHistoryEntries([]);
        });
    }, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [autocompleteOpen, input]);

  const urlBarSuggestions = useMemo(
    () => (autocompleteOpen ? rankUrlBarSuggestions(historyEntries, input, bookmarks) : []),
    [autocompleteOpen, historyEntries, input, bookmarks],
  );

  useEffect(() => {
    const wv = webviewRef.current;
    if (!wv) return;
                                                                               
                                                                            
                                                                             
                                                                              
                                                                          
                                                                             
    const boundUid = activeUid;
    const boundIndex = activeTab;

    const onStartLoading = () => {
      setLoading(true);
      setPolicyFallback(null);
                                                                             
      setLoadError(null);
      loadErrorByUidRef.current.set(boundUid, null);
    };
                                                                       
                                                                              
                                                                               
    const onFailLoad = (e: any) => {
      try {
        if (e?.isMainFrame === false) return;
        const code = typeof e?.errorCode === 'number' ? e.errorCode : 0;
        if (code === -3) return;                              
        const failedUrl = (typeof e?.validatedURL === 'string' && e.validatedURL) || urlRef.current || '';
        if (failedUrl === 'about:blank') return;
        const err = {
          code,
          description: typeof e?.errorDescription === 'string' ? e.errorDescription : '',
          url: failedUrl,
        };
        setLoadError(err);
        loadErrorByUidRef.current.set(boundUid, err);
        setLoading(false);
      } catch {}
    };
                                                                            
                                                                               
                                                                            
                                                                            
    const commitUrl = (newUrl: string) => {
      if (!newUrl || newUrl === 'about:blank' || !session) return;
                                                                         
                                                                             
      setLoadError(null);
      loadErrorByUidRef.current.set(boundUid, null);
      commitPooledWebviewUrl(boundUid, newUrl);
    };
                                                                          
    const onDidNavigate = (e: any) => {
      try {
        if (e?.url) commitUrl(e.url);
        setCanBack(wv.canGoBack());
        setCanForward(wv.canGoForward());
      } catch {}
    };
                                                                                
                                                                                
                                                                            
    const onDidNavigateInPage = (e: any) => {
      try {
        if (e?.isMainFrame === false) return;
        if (e?.url) commitUrl(e.url);
        setCanBack(wv.canGoBack());
        setCanForward(wv.canGoForward());
      } catch {}
    };
                                                                                
                                                                                
                                                                        
    const onDidRedirectNavigation = (e: any) => {
      try {
        if (e?.isMainFrame === false) return;
        if (e?.url) commitUrl(e.url);
        setCanBack(wv.canGoBack());
        setCanForward(wv.canGoForward());
      } catch {}
    };
                                                                                 
                                                                   
    const onDidFrameNavigate = (e: any) => {
      try {
        if (e?.isMainFrame === false) return;
        if (e?.url) commitUrl(e.url);
        setCanBack(wv.canGoBack());
        setCanForward(wv.canGoForward());
      } catch {}
    };
                                            
    const onTitleUpdated = (e: any) => {
      const t = typeof e?.title === 'string' ? e.title : '';
      if (t) setTabTitles((m) => (m[boundIndex] === t ? m : { ...m, [boundIndex]: t }));
                                                                               
                                                                                 
                                   
      try {
        const liveUrl = wv.getURL();
        if (liveUrl) commitUrl(liveUrl);
      } catch {}
    };
                                                                 
    const onFaviconUpdated = (e: any) => {
      const f = Array.isArray(e?.favicons) && e.favicons.length ? e.favicons[0] : '';
      if (f) setTabFavicons((m) => (m[boundIndex] === f ? m : { ...m, [boundIndex]: f }));
    };
                                                                               
                                                
    const onMediaPlaying = () => {
      setAudibleTabs((m) => (m[boundIndex] ? m : { ...m, [boundIndex]: true }));
    };
    const onMediaPaused = () => {
      setAudibleTabs((m) => {
        if (!m[boundIndex]) return m;
        const next = { ...m };
        delete next[boundIndex];
        return next;
      });
    };
    const onStopLoading = () => {
      setLoading(false);
      try {
        setCanBack(wv.canGoBack());
        setCanForward(wv.canGoForward());
        const newUrl = wv.getURL();
        if (newUrl && newUrl !== 'about:blank' && session) {
          commitUrl(newUrl);
                                                                               
                                                                              
                                                                             
                                                                             
          try {
            const savedZoom = getSiteZoom(newUrl);
            if (savedZoom !== null && savedZoom !== zoomRef.current) {
              setZoom(savedZoom);
              wv.setZoomLevel?.(savedZoom);
            }
          } catch {}
          let title = '';
          try {
            title = wv.getTitle();
          } catch {}
          if (title) setTabTitles((m) => (m[boundIndex] === title ? m : { ...m, [boundIndex]: title }));
          const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)/i.test(newUrl);
          const kind: 'web' | 'app' | 'project' = isLocalhost ? 'app' : 'web';
          window.api.history.add({ url: newUrl, title, kind, sessionId: session.id });
          void inspectPolicyFallback(newUrl, title);
        }
      } catch {}
    };

                                                                         
                                                                              
    let boundWcId: number | null = null;
    const onAttach = () => {
      try {
        const id = (wv as any).getWebContentsId?.();
        if (typeof id === 'number' && session) {
          boundWcId = id;
          window.api.browser.bindPaneToSession(session.id, id);
        }
      } catch {}
    };
                                                                           
                                                        
    onAttach();

                                                                                  
                                                                    
                                                                                
                                                                                   
                                                                                 
                                                                              
    try {
      const li = tabUidsRef.current.indexOf(boundUid);
      if (li >= 0) {
        const t0 = wv.getTitle();
        if (t0 && !/^https?:\/\//i.test(t0)) setTabTitles((m) => (m[li] === t0 ? m : { ...m, [li]: t0 }));
      }
    } catch {}
                                                                               
                                                                                
                                                                          
    try {
      const liveUrl = wv.getURL();
      if (liveUrl) commitUrl(liveUrl);
    } catch {}

                                                                                      
                                                                                     
                                                                                     
                                                                                     
    const onWvFocus = () => signalOperatorBrowserActivity();
    wv.addEventListener('focus' as any, onWvFocus);
    wv.addEventListener('did-start-loading', onStartLoading);
    wv.addEventListener('did-stop-loading', onStopLoading);
    wv.addEventListener('did-fail-load' as any, onFailLoad);
    wv.addEventListener('did-navigate' as any, onDidNavigate);
    wv.addEventListener('did-navigate-in-page' as any, onDidNavigateInPage);
    wv.addEventListener('did-redirect-navigation' as any, onDidRedirectNavigation);
    wv.addEventListener('did-frame-navigate' as any, onDidFrameNavigate);
    wv.addEventListener('page-title-updated' as any, onTitleUpdated);
    wv.addEventListener('page-favicon-updated' as any, onFaviconUpdated);
    wv.addEventListener('media-started-playing' as any, onMediaPlaying);
    wv.addEventListener('media-paused' as any, onMediaPaused);
    wv.addEventListener('did-attach' as any, onAttach);

                                                                                   
                                                                         
    const URL_POLL_ACTIVE_MS = 600;
    const URL_POLL_HIDDEN_MS = 4000;
    let urlPollTimer: ReturnType<typeof setTimeout> | null = null;
    const isPaneVisible = () => {
                                                                               
                                                                               
                                                                                
      try {
        return wv.offsetParent !== null || wv.offsetWidth > 0 || wv.offsetHeight > 0;
      } catch {
        return true;
      }
    };
    const pollUrlOnce = () => {
      try {
        const live = wv.getURL();
        if (live && live !== 'about:blank' && live !== tabsRef.current[boundIndex]) {
          commitUrl(live);
          setCanBack(wv.canGoBack());
          setCanForward(wv.canGoForward());
        }
      } catch {}
    };
    const scheduleUrlPoll = () => {
      const delay = isPaneVisible() ? URL_POLL_ACTIVE_MS : URL_POLL_HIDDEN_MS;
      urlPollTimer = setTimeout(() => {
        pollUrlOnce();
        scheduleUrlPoll();
      }, delay);
    };
    scheduleUrlPoll();

    return () => {
      if (urlPollTimer) clearTimeout(urlPollTimer);
      wv.removeEventListener('did-start-loading', onStartLoading);
      wv.removeEventListener('did-stop-loading', onStopLoading);
      wv.removeEventListener('did-fail-load' as any, onFailLoad);
      wv.removeEventListener('did-navigate' as any, onDidNavigate);
      wv.removeEventListener('did-navigate-in-page' as any, onDidNavigateInPage);
      wv.removeEventListener('did-redirect-navigation' as any, onDidRedirectNavigation);
      wv.removeEventListener('did-frame-navigate' as any, onDidFrameNavigate);
      wv.removeEventListener('page-title-updated' as any, onTitleUpdated);
      wv.removeEventListener('page-favicon-updated' as any, onFaviconUpdated);
      wv.removeEventListener('media-started-playing' as any, onMediaPlaying);
      wv.removeEventListener('media-paused' as any, onMediaPaused);
      wv.removeEventListener('did-attach' as any, onAttach);
      wv.removeEventListener('focus' as any, onWvFocus);
      if (boundWcId !== null) {
        try { window.api.browser.unbindPane(boundWcId); } catch {}
      }
    };
                                                                                
                                                                            
                                                                                
                                                                               
                                                                                 
                                                                                
                                                                                
                                                                              
                                                                             
  }, [session?.id, activeUid, activeTab]);

                                                                          
  useEffect(() => {
    setUaMode((activeUid && uaModeByUidRef.current.get(activeUid)) || 'default');
  }, [activeUid]);

  function setTab(i: number) {
    const uid = tabUidsRef.current[i];
    if (uid) touchRetainedBrowserGuest(uid);
    setActiveTab(i);
    setShowWelcome(false);
  }

  function newTab(target?: string, group?: string | null, background = false) {
    if (!session) return;
    const newUrl = target || getHomepage();
    const next = [...tabs, newUrl];
    const nextGroups = [...tabGroups, group ?? null];
                                                                            
                                                                             
                                       
    const uid = mkUid();
    tabUidsRef.current = [...tabUidsRef.current, uid];
    srcMapRef.current.set(uid, newUrl);
                                                                               
                                                                                   
                                                                         
    if (background) touchRetainedBrowserGuest(uid);
                                                                                 
                                                                                  
                        
    const nextPreviewUrl = background ? tabs[activeTab] || newUrl : newUrl;
    updateSession(session.id, {
      previewTabs: next,
      previewTabGroups: nextGroups,
      previewUrl: nextPreviewUrl,
    });
                                                                        
                                                                        
    if (!background) {
                                                                                
                                                                                 
                                                      
      touchRetainedBrowserGuest(uid);
      setActiveTab(next.length - 1);
    }
    setShowWelcome(false);
  }

  function closeTab(i: number) {
    if (!session) return;
    if (phoneView && i === activeTab) applyMobileLayoutPreview(false).catch(() => {});
                                                                             
    const closedUrl = tabs[i];
    if (closedUrl) {
      closedTabsRef.current.push(closedUrl);
      if (closedTabsRef.current.length > 25) closedTabsRef.current.shift();
    }
    const next = tabs.filter((_, idx) => idx !== i);
    const nextGroups = tabGroups.filter((_, idx) => idx !== i);
                                                                              
                                                                             
    const closedUid = tabUidsRef.current[i];
    tabUidsRef.current = tabUidsRef.current.filter((_, idx) => idx !== i);
    if (closedUid) {
      srcMapRef.current.delete(closedUid);
      mountedSrcByUidRef.current.delete(closedUid);
      forceDarkByUidRef.current.delete(closedUid);
      darkCssKeyByUidRef.current.delete(closedUid);
      loadErrorByUidRef.current.delete(closedUid);
      mountedUidsRef.current.delete(closedUid);
    }
                                                                               
                                                                                
                                                                                
                                                                                
                                                 
    let nextActiveTab: number;
    if (next.length === 0) nextActiveTab = 0;
    else if (i < activeTab) nextActiveTab = activeTab - 1;
    else if (i === activeTab) nextActiveTab = Math.min(i, next.length - 1);
    else nextActiveTab = activeTab;
    const patch: Partial<Session> = {
      previewTabs: next,
      previewTabGroups: nextGroups,
      previewUrl: next[nextActiveTab] || '',
    };
                                                                     
    if (session.previewTabOwners?.length) {
      patch.previewTabOwners = session.previewTabOwners.filter((_, idx) => idx !== i);
    }
                                                             
    if (session.previewTabPinned?.length) {
      patch.previewTabPinned = session.previewTabPinned.filter((_, idx) => idx !== i);
    }
    updateSession(session.id, patch);
                                                                            
                                                                               
    const reindex = <T,>(m: Record<number, T>) => {
      const out: Record<number, T> = {};
      for (const k of Object.keys(m)) {
        const idx = Number(k);
        if (idx === i) continue;
        out[idx > i ? idx - 1 : idx] = m[idx];
      }
      return out;
    };
    setTabTitles(reindex);
    setTabFavicons(reindex);
    setAudibleTabs(reindex);
    if (next.length === 0) {
      setShowWelcome(true);
      setActiveTab(0);
    } else if (nextActiveTab !== activeTab) {
      setActiveTab(nextActiveTab);
    }
  }

                                                                            
                                                                                 
                                                                                   
                                                             
  function closeTabsToRight(i: number) {
    if (!session) return;
    if (i >= tabs.length - 1) return;                        
    if (phoneView && activeTab > i) applyMobileLayoutPreview(false).catch(() => {});
    for (let j = i + 1; j < tabs.length; j++) {
      const u = tabs[j];
      if (u) closedTabsRef.current.push(u);
    }
    while (closedTabsRef.current.length > 25) closedTabsRef.current.shift();
    const next = tabs.slice(0, i + 1);
    const nextGroups = tabGroups.slice(0, i + 1);
    for (let j = i + 1; j < tabUidsRef.current.length; j++) {
      const uid = tabUidsRef.current[j];
      if (uid) {
        srcMapRef.current.delete(uid);
        mountedSrcByUidRef.current.delete(uid);
        forceDarkByUidRef.current.delete(uid);
        darkCssKeyByUidRef.current.delete(uid);
        loadErrorByUidRef.current.delete(uid);
        mountedUidsRef.current.delete(uid);
      }
    }
    tabUidsRef.current = tabUidsRef.current.slice(0, i + 1);
    const nextActiveTab = Math.min(activeTab, next.length - 1);
    const patch: Partial<Session> = {
      previewTabs: next,
      previewTabGroups: nextGroups,
      previewUrl: next[nextActiveTab] || '',
    };
    if (session.previewTabOwners?.length) patch.previewTabOwners = session.previewTabOwners.slice(0, i + 1);
    if (session.previewTabPinned?.length) patch.previewTabPinned = session.previewTabPinned.slice(0, i + 1);
    updateSession(session.id, patch);
    const trunc = <T,>(m: Record<number, T>) => {
      const out: Record<number, T> = {};
      for (const k of Object.keys(m)) { const idx = Number(k); if (idx <= i) out[idx] = m[idx]; }
      return out;
    };
    setTabTitles(trunc);
    setTabFavicons(trunc);
    setAudibleTabs(trunc);
    if (nextActiveTab !== activeTab) setActiveTab(nextActiveTab);
  }

                                                                          
                                                                                 
                    
  function closeOtherTabs(i: number) {
    if (!session) return;
    if (tabs.length <= 1) return;
    if (phoneView && activeTab !== i) applyMobileLayoutPreview(false).catch(() => {});
    for (let j = 0; j < tabs.length; j++) { if (j !== i && tabs[j]) closedTabsRef.current.push(tabs[j]); }
    while (closedTabsRef.current.length > 25) closedTabsRef.current.shift();
    const keptUid = tabUidsRef.current[i];
    for (let j = 0; j < tabUidsRef.current.length; j++) {
      if (j === i) continue;
      const uid = tabUidsRef.current[j];
      if (uid) {
        srcMapRef.current.delete(uid);
        mountedSrcByUidRef.current.delete(uid);
        forceDarkByUidRef.current.delete(uid);
        darkCssKeyByUidRef.current.delete(uid);
        loadErrorByUidRef.current.delete(uid);
        mountedUidsRef.current.delete(uid);
      }
    }
    const next = [tabs[i]];
    const nextGroups = [tabGroups[i] ?? null];
    tabUidsRef.current = keptUid ? [keptUid] : tabUidsRef.current.slice(i, i + 1);
    const patch: Partial<Session> = { previewTabs: next, previewTabGroups: nextGroups, previewUrl: tabs[i] || '' };
    if (session.previewTabOwners?.length) patch.previewTabOwners = [session.previewTabOwners[i] ?? null];
    if (session.previewTabPinned?.length) patch.previewTabPinned = session.previewTabPinned[i] ? [true] : [];
    updateSession(session.id, patch);
    const keepOnly = <T,>(m: Record<number, T>) => { const out: Record<number, T> = {}; if (m[i] !== undefined) out[0] = m[i]; return out; };
    setTabTitles(keepOnly);
    setTabFavicons(keepOnly);
    setAudibleTabs(keepOnly);
    if (activeTab !== 0) setActiveTab(0);
  }

                                                                               
                                                                            
                                                                               
                                                                         
                                                                                 
                                                                                        
                                                                                  
                                                                                  
                                                                                   
                                                                                     
  function applyTabPermutation(order: number[], pinnedOverride?: boolean[]) {
    if (!session) return;
    const nextTabs = order.map((i) => tabs[i]);
    const nextGroups = order.map((i) => tabGroups[i]);
    tabUidsRef.current = order.map((i) => tabUidsRef.current[i]);
    const patch: Partial<Session> = {
      previewTabs: nextTabs,
      previewTabGroups: nextGroups,
    };
    if (session.previewTabOwners?.length) patch.previewTabOwners = order.map((i) => tabOwners[i]);
    const basePinned = pinnedOverride || tabPinned;
                                                                                  
    patch.previewTabPinned = basePinned.some(Boolean) ? order.map((i) => basePinned[i] ?? false) : [];
    updateSession(session.id, patch);
                                                                                   
    const remap = <T,>(m: Record<number, T>) => {
      const out: Record<number, T> = {};
      order.forEach((oldIdx, newIdx) => {
        if (m[oldIdx] !== undefined) out[newIdx] = m[oldIdx];
      });
      return out;
    };
    setTabTitles(remap);
    setTabFavicons(remap);
    setAudibleTabs(remap);
                                                                             
    setActiveTab((cur) => {
      const dest = order.indexOf(cur);
      return dest >= 0 ? dest : cur;
    });
  }

  function moveTab(from: number, to: number) {
    if (!session) return;
    if (from === to || from < 0 || to < 0 || from >= tabs.length || to >= tabs.length) return;
                                                                             
                                                                                  
                                                                                 
    const pinnedCount = tabPinned.filter(Boolean).length;
    let dest = to;
    if (tabPinned[from]) dest = Math.min(dest, Math.max(0, pinnedCount - 1));
    else dest = Math.max(dest, pinnedCount);
    if (dest === from) return;
                                                                            
    const order = tabs.map((_, i) => i);
    const [moved] = order.splice(from, 1);
    order.splice(dest, 0, moved);
    applyTabPermutation(order);
  }

                                                                             
                                                                                 
                                                                                 
  function setTabPinned(i: number, pinned: boolean) {
    if (!session || i < 0 || i >= tabs.length) return;
    const nextPinned = tabPinned.slice();
    nextPinned[i] = pinned;
    const idx = tabs.map((_, k) => k);
                                                                                 
    const order = [...idx.filter((k) => nextPinned[k]), ...idx.filter((k) => !nextPinned[k])];
    applyTabPermutation(order, nextPinned);
  }

  async function setTabGroup(i: number) {
    if (!session) return;
    const current = tabGroups[i] || '';
    const name = await ask.prompt('Tab group name (leave empty to ungroup)', {
      title: current ? 'Edit tab group' : 'Group tab',
      placeholder: 'e.g. research, docs, debug',
      defaultValue: current,
      okLabel: current ? 'Update' : 'Group',
    });
    if (name === null) return;
    const trimmed = name.trim();
    const next = [...tabGroups];
    next[i] = trimmed ? trimmed : null;
    updateSession(session.id, { previewTabGroups: next });
  }

  function closeGroup(group: string) {
    if (!session) return;
    if (phoneView && tabGroups[activeTab] === group) applyMobileLayoutPreview(false).catch(() => {});
    const keepIdx: number[] = [];
    for (let i = 0; i < tabs.length; i++) if (tabGroups[i] !== group) keepIdx.push(i);
    const nextTabs = keepIdx.map((i) => tabs[i]);
    const nextGroups = keepIdx.map((i) => tabGroups[i]);
                                                                                 
                                                                                  
                                                                                 
                                                               
    const survivorPos = keepIdx.indexOf(activeTab);
    const nextActive = survivorPos >= 0 ? survivorPos : 0;
                                                                               
    const keepSet = new Set(keepIdx);
    tabUidsRef.current.forEach((uid, idx) => {
      if (!keepSet.has(idx) && uid) {
        srcMapRef.current.delete(uid);
        mountedSrcByUidRef.current.delete(uid);
        forceDarkByUidRef.current.delete(uid);
        darkCssKeyByUidRef.current.delete(uid);
        loadErrorByUidRef.current.delete(uid);
        mountedUidsRef.current.delete(uid);
      }
    });
                                                                                 
    tabUidsRef.current = keepIdx.map((i) => tabUidsRef.current[i]);
    const patch: Partial<Session> = {
      previewTabs: nextTabs,
      previewTabGroups: nextGroups,
      previewUrl: nextTabs[nextActive] || '',
    };
    if (session.previewTabOwners?.length) {
      patch.previewTabOwners = keepIdx.map((i) => session.previewTabOwners![i] ?? null);
    }
    if (session.previewTabPinned?.length) {
      const kept = keepIdx.map((i) => !!session.previewTabPinned![i]);
      patch.previewTabPinned = kept.some(Boolean) ? kept : [];
    }
    updateSession(session.id, patch);
                                                                          
                                                                           
    const remapByKeep = <T,>(m: Record<number, T>) => {
      const out: Record<number, T> = {};
      keepIdx.forEach((oldIdx, newIdx) => {
        if (m[oldIdx] !== undefined) out[newIdx] = m[oldIdx];
      });
      return out;
    };
    setTabTitles(remapByKeep);
    setTabFavicons(remapByKeep);
    setAudibleTabs(remapByKeep);
    if (nextTabs.length === 0) {
      setShowWelcome(true);
      setActiveTab(0);
    } else {
      setActiveTab(nextActive);
    }
  }

  function navigate(target: string) {
    let final = target.trim();
    if (!final) return;
                                                                        
                                                                                
                                                                            
                                                                              
                                                                            
                                                                              
                                                                
    const asSearch = () => 'https://www.google.com/search?q=' + encodeURIComponent(final);
    const hasSchemeSlashes = /^[a-z][a-z0-9+.-]*:\/\//i.test(final);
    if (/^(javascript|data|vbscript):/i.test(final)) {
                                                                               
      final = asSearch();
    } else if (hasSchemeSlashes && !/^(https?|file):\/\//i.test(final)) {
                                                                               
      final = asSearch();
    } else if (!/^https?:\/\//i.test(final) && !hasSchemeSlashes && !/^about:/i.test(final)) {
                                                                                
                                                   
      if (final.includes('.') && !final.includes(' ')) final = 'https://' + final;
      else final = 'https://www.google.com/search?q=' + encodeURIComponent(final);
    }
    setInput(final);
    setShowWelcome(false);
    if (!session) return;
    if (tabs.length === 0) {
      newTab(final);
    } else {
      const next = tabs.slice();
      next[activeTab] = final;
      updateSession(session.id, { previewTabs: next, previewUrl: final });
                                                                                 
                                                                          
                                                                            
                                                                            
      srcMapRef.current.set(activeUidRef.current, final);
      try {
        (webviewRef.current as any)?.loadURL?.(final);
      } catch {}
    }
  }

  function acceptUrlBarSuggestion(suggestion: UrlBarSuggestion) {
    setAutocompleteOpen(false);
    setAutocompleteIndex(0);
    inputFocusedRef.current = false;
    signalOperatorBrowserActivity();
    navigate(suggestion.target);
  }

  const visible = sessions.filter((s) => !s.isArchived);
  const recent = [...visible].sort((a, b) => b.lastActivityAt - a.lastActivityAt).slice(0, 6);
  const pinned = visible.filter((s) => s.pinned);

  if (!session || showWelcome) {
    return (
      <div className="surface-lit flex flex-col h-full bg-bg-panel rounded-lg shadow-e2 overflow-hidden">
        <div className="chrome-bar h-10 flex items-center gap-1 px-2 bg-bg-panel">
          <Tooltip label="Open file, folder, project, or .exe" side="bottom">
            <button
              disabled={workspacePickerPending}
              aria-busy={workspacePickerPending}
              onClick={async () => {
                const r = await pickWorkspaceItem();
                if (!r) return;
                if (r.kind === 'folder') {
                  if (session && !session.workspaceDir) {
                    updateSession(session.id, { workspaceDir: r.path });
                    setShowWelcome(false);
                  } else {
                    window.api.workspace.openInExplorer(r.path);
                  }
                  return;
                }
                if (r.kind === 'exe' || r.kind === 'file') {
                  void openPickedExecutable(r.path);
                  return;
                }
                const fileUrl = 'file:///' + r.path.replace(/\\/g, '/');
                setShowWelcome(false);
                navigate(fileUrl);
              }}
              aria-label="Open file or project"
              className={navBtn}
            >
              <FolderOpen size={14} />
            </button>
          </Tooltip>
          <div className="flex-1 relative">
            <Globe size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setShowWelcome(false);
                  navigate(input);
                }
              }}
              style={{ boxShadow: 'var(--cd-wellin)' }}
              className="w-full h-8 pl-7 pr-8 rounded-[10px] bg-bg-input outline-none font-mono text-xs text-text-secondary placeholder:text-text-muted transition-shadow focus:shadow-[var(--cd-wellin),0_0_0_1.5px_var(--cd-acfocus)]"
              placeholder="Type a URL or search…"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 md:p-8">
          <div className="max-w-xl mx-auto">
            {                                                                       
                                                 }
            <div className="flex flex-col items-center pt-2 sm:pt-8 mb-9">
              <div className="mb-4" aria-hidden>
                <svg viewBox="0 0 64 64" width="60" height="60" className="drop-shadow-[0_12px_34px_rgba(0,0,0,0.45)]">
                  <defs>
                    {                                                                 
                                                                  }
                    <linearGradient id="apexStartG" x1="6" y1="58" x2="58" y2="6" gradientUnits="userSpaceOnUse">
                      <stop offset="0" stopColor="#cc785c" />
                      <stop offset="1" stopColor="#e08d6d" />
                    </linearGradient>
                  </defs>
                  <rect width="64" height="64" rx="16" fill="url(#apexStartG)" />
                  <path fill="#0a0a0c" fillRule="evenodd" d="M32 10 54 54H43.8l-4.2-9H24.4l-4.2 9H10L32 10Zm-4.1 27.3h8.2L32 27.5l-4.1 9.8Z" />
                </svg>
              </div>
              {                                                                       
                                                                                    
                                                                                    }
              <h1 className="mb-6">{startPageGreeting()}</h1>
              <div className="w-full relative group mb-7">
                <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted group-focus-within:text-accent transition" />
                <input
                  value={heroQuery}
                  onChange={(e) => setHeroQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && heroQuery.trim()) {
                      navigate(heroQuery);
                      setHeroQuery('');
                    }
                  }}
                  autoFocus
                  className="w-full h-12 pl-12 pr-4 rounded-2xl bg-bg-elevated shadow-e2 outline-none text-sm text-text-primary placeholder:text-text-muted transition-shadow focus:shadow-[var(--shadow-e2),0_0_0_1.5px_var(--cd-acfocus)]"
                  placeholder="Search Google or type a URL"
                  aria-label="Search the web or enter a URL"
                />
              </div>
              <div className="flex flex-wrap justify-center gap-x-4 gap-y-3">
                {START_SHORTCUTS.map((t) => {
                  let host = t.url;
                  try {
                    host = new URL(t.url).host.replace(/^www\./, '');
                  } catch {}
                  const local = /localhost|127\.0\.0\.1/i.test(host);
                  return (
                    <button
                      key={t.url}
                      onClick={() => navigate(t.url)}
                      title={t.url}
                      className="group flex flex-col items-center gap-1.5 w-[58px]"
                    >
                      <span className="w-12 h-12 rounded-2xl bg-bg-elevated shadow-e1 group-hover:shadow-e2 group-hover:-translate-y-0.5 flex items-center justify-center overflow-hidden transition">
                        {local ? (
                          <Globe size={18} className="text-text-tertiary" />
                        ) : (
                          <img
                            src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`}
                            alt=""
                            width={22}
                            height={22}
                            onError={(e) => {
                              const img = e.currentTarget;
                              img.style.display = 'none';
                              const p = img.parentElement;
                              if (p && !p.querySelector('.fbk')) {
                                const sp = document.createElement('span');
                                sp.className = 'fbk';
                                sp.textContent = (t.name[0] || '?').toUpperCase();
                                sp.style.cssText = 'color:var(--text-secondary,#bbb);font-weight:600;font-size:16px';
                                p.appendChild(sp);
                              }
                            }}
                          />
                        )}
                      </span>
                      <span className="text-[11px] text-text-tertiary group-hover:text-text-secondary truncate max-w-full transition">
                        {t.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {pinned.length > 0 && (
              <section className="mb-8">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-text-muted font-semibold mb-2">
                  <Pin size={11} className="rotate-45" />
                  Pinned
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {pinned.map((s) => (
                    <button
                      key={s.id}
                      onClick={() => setActive(s.id)}
                      className="text-left px-3 py-2 rounded-lg bg-bg-elevated shadow-e1 hover:shadow-e2 hover:-translate-y-px transition group"
                    >
                      <div className="text-sm text-text-primary truncate group-hover:text-accent transition">
                        {s.title}
                      </div>
                      <div className="text-[10px] text-text-muted mt-0.5">
                        {s.messages.length} msgs · {new Date(s.lastActivityAt).toLocaleDateString()}
                      </div>
                    </button>
                  ))}
                </div>
              </section>
            )}

            <section className="mb-8">
              <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-text-muted font-semibold mb-2">
                <MessageSquare size={11} />
                Recent sessions
              </div>
              <div className="space-y-1">
                {recent.length === 0 && (
                  <div className="text-xs text-text-muted italic px-3 py-2">No sessions yet.</div>
                )}
                {                                                                      
                                                                                 
                                                                                    
                                                                                    
                                                                                    
                                                                                       }
                {recent.map((s) => (
                  <div
                    key={s.id}
                    className="w-full flex items-center gap-2 px-3 py-2 rounded-md hover:bg-bg-hover focus-within:bg-bg-hover group transition"
                  >
                    <button
                      onClick={() => setActive(s.id)}
                      className="text-left flex items-center gap-2 flex-1 min-w-0 outline-none focus-visible:ring-1 focus-visible:ring-accent/60 rounded"
                    >
                      <div className="w-1.5 h-1.5 rounded-full bg-text-muted group-hover:bg-accent transition shrink-0" />
                      <span className="text-sm text-text-secondary group-hover:text-text-primary truncate flex-1">
                        {s.title}
                      </span>
                      <span className="text-[10px] text-text-muted shrink-0">
                        {s.model.split('-').slice(1, 3).join(' ')}
                      </span>
                    </button>
                    <Tooltip label={s.pinned ? 'Unpin' : 'Pin'} side="left">
                      <button
                        type="button"
                        aria-label={s.pinned ? `Unpin ${s.title}` : `Pin ${s.title}`}
                        aria-pressed={!!s.pinned}
                        onClick={(e) => {
                          e.stopPropagation();
                          pinSession(s.id, !s.pinned);
                        }}
                        className={`hover-reveal shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-1 rounded hover:bg-bg-elevated transition ${
                          s.pinned ? 'text-accent !opacity-100' : 'text-text-tertiary hover:text-text-primary'
                        }`}
                      >
                        <Pin size={11} className={s.pinned ? 'rotate-45' : ''} />
                      </button>
                    </Tooltip>
                  </div>
                ))}
              </div>
              <button
                onClick={() => newSession()}
                className="mt-2 inline-flex items-center gap-1.5 h-7 px-2.5 rounded-md bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold transition"
              >
                <Plus size={12} />
                New session
              </button>
            </section>

            {bookmarkSet.size > 0 && (
              <section className="mb-8">
                <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-text-muted font-semibold mb-2">
                  <Star size={11} />
                  Bookmarks
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {Array.from(bookmarkSet)
                    .slice(0, 8)
                    .map((u) => (
                      <button
                        key={u}
                        onClick={() => navigate(u)}
                        className="text-left px-3 py-2 rounded-lg bg-bg-elevated shadow-e1 hover:shadow-e2 hover:-translate-y-px transition group"
                      >
                        <div className="text-sm text-text-primary group-hover:text-accent transition truncate">
                          {(() => {
                            try {
                              return new URL(u).host;
                            } catch {
                              return u.slice(0, 32);
                            }
                          })()}
                        </div>
                        <div className="text-[10px] text-text-muted truncate">{u}</div>
                      </button>
                    ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="surface-lit flex flex-col h-full bg-bg-panel rounded-lg shadow-e2 overflow-hidden" onPointerDownCapture={signalOperatorBrowserActivity}>
      {ownerLabel && (
        <div className="h-6 flex items-center justify-between pl-2 pr-1 gap-2 bg-bg-base/70 border-b border-border-subtle text-[10px] uppercase tracking-wider">
          <span className="text-text-tertiary truncate min-w-0">
            <span className="text-text-muted">Owned by:</span> <span className="text-accent">{ownerLabel}</span>
          </span>
          {onCloseSplit && (
                                                                                      
                                                                                          
            <button
              onClick={() => {
                if (phoneView) applyMobileLayoutPreview(false).catch(() => {});
                onCloseSplit();
              }}
              className={`shrink-0 flex items-center gap-1 px-1.5 h-5 rounded text-text-secondary hover:text-danger hover:bg-danger/10 transition ${focusRing}`}
              title="Close this split pane (return to a single browser)"
              aria-label="Close this split pane"
            >
              <X size={13} />
              <span className="text-[10px] normal-case font-medium">Close</span>
            </button>
          )}
        </div>
      )}
      <div
        role="tablist"
        aria-label="Open browser tabs"
        className="chrome-bar flex items-end gap-0.5 px-2 pt-1 bg-bg-panel border-b border-border-subtle overflow-x-auto"
        onDragOver={onTabStripDragOver}
        onDrop={onTabStripDrop}
      >
        {tabs.map((t, i) => {
          const host = (() => {
                                                                            
                                                                                 
                                                                                    
                                                                                    
                        
            const s = String(t || '');
            try {
              return new URL(s).host;
            } catch {
              return s.slice(0, 24);
            }
          })();
          const active = i === activeTab;
          const pinned = tabPinned[i];
                                                                                   
          const isLastPinned = pinned && !tabPinned[i + 1];
          const group = tabGroups[i];
          const prevGroup = i > 0 ? tabGroups[i - 1] : null;
          const showGroupHeader = group && group !== prevGroup;
          const color = group ? groupColor(group) : null;
          return (
            <div key={i} className="flex items-end gap-0.5">
              {showGroupHeader && color && (
                <Tooltip label="Right-click to close group" side="bottom">
                  <button
                    onContextMenu={(e) => {
                      e.preventDefault();
                      closeGroup(group!);
                    }}
                    onClick={() => setTab(i)}
                    className={`h-7 px-2 rounded-t-md flex items-center gap-1 text-[10px] uppercase tracking-wider text-accent-foreground font-semibold whitespace-nowrap ${color.bg}`}
                  >
                    <FolderClosed size={9} />
                    {group}
                  </button>
                </Tooltip>
              )}
              {(() => {
                                                                                  
                                                                           
                                                        
                const others = otherSessions;
                const ctxItems: CtxItem[] = [
                  {
                    label: pinned ? 'Unpin tab' : 'Pin tab',
                    onClick: () => setTabPinned(i, !pinned),
                  },
                  {
                    label: 'Duplicate tab',
                    onClick: () => newTab(t),
                  },
                  {
                    label: 'Open in new session',
                    onClick: () => {
                      const store = useSessions.getState();
                      const fresh = store.newSession();
                      store.updateSession(fresh.id, { previewTabs: [t], previewUrl: t });
                      store.setActive(fresh.id);
                    },
                  },
                  {
                    label: 'Copy URL',
                    onClick: () => {
                      try { window.api.clipboard.writeText(t); } catch {}
                    },
                  },
                  { separator: true, label: '' },
                  {
                    label: group ? `Edit group "${group}"` : 'Add to group…',
                    onClick: () => setTabGroup(i),
                  },
                  { separator: true, label: '' },
                                                                                   
                  ...(others.length > 0
                    ? others.slice(0, 8).map((s) => ({
                        label: `Attach to "${s.title || 'Untitled'}"`,
                        onClick: () => {
                          const target = useSessions.getState().sessions.find((x) => x.id === s.id);
                          if (!target) return;
                          const existing = target.previewTabs || [];
                          if (!existing.includes(t)) {
                            useSessions
                              .getState()
                              .updateSession(s.id, {
                                previewTabs: [...existing, t],
                                previewUrl: t,
                              });
                          }
                        },
                      }))
                    : [
                        {
                          label: '(only this session — use "Open in new session" above)',
                          disabled: true,
                          onClick: () => {},
                        },
                      ]),
                  ...(others.length > 0
                    ? [
                        { separator: true, label: '' },
                                                                     
                        ...others.slice(0, 8).map((s) => ({
                          label: `Move to "${s.title || 'Untitled'}"`,
                          onClick: () => {
                            const target = useSessions
                              .getState()
                              .sessions.find((x) => x.id === s.id);
                            if (!target) return;
                                                
                            const targetTabs = [...(target.previewTabs || []), t];
                            useSessions
                              .getState()
                              .updateSession(s.id, { previewTabs: targetTabs, previewUrl: t });
                                                   
                            closeTab(i);
                          },
                        })),
                      ]
                    : []),
                  { separator: true, label: '' },
                  {
                    label: 'Send URL to chat input',
                    onClick: () => {
                      const sourceSessionId = sessionIdRef.current;
                      if (sourceSessionId) useSessions.getState().setSessionDraft(sourceSessionId, t);
                      window.dispatchEvent(
                        new CustomEvent('cab:prefill-input', {
                          detail: { text: t, sessionId: sourceSessionId },
                        }),
                      );
                    },
                  },
                  { separator: true, label: '' },
                  {
                    label: 'Close tab',
                    destructive: true,
                    onClick: () => closeTab(i),
                  },
                  ...(i < tabs.length - 1
                    ? [{ label: 'Close tabs to the right', destructive: true, onClick: () => closeTabsToRight(i) }]
                    : []),
                  ...(tabs.length > 1
                    ? [{ label: 'Close other tabs', destructive: true, onClick: () => closeOtherTabs(i) }]
                    : []),
                  ...(closedTabsRef.current.length > 0
                    ? [{ label: 'Reopen closed tab', onClick: () => reopenClosedTab() }]
                    : []),
                ];
                const isDragging = dragTabIndex === i;
                const isDropTarget = dropTabIndex === i && dragTabIndex !== null && dragTabIndex !== i;
                return (
                  <ContextMenu items={ctxItems}>
                    {(openMenu) => (
                      <div
                        role="tab"
                        aria-selected={active}
                        tabIndex={active ? 0 : -1}
                        draggable
                        onDragStart={(e) => {
                          dragTabRef.current = i;
                          setDragTabIndex(i);
                          try {
                            e.dataTransfer.effectAllowed = 'move';
                                                                                     
                            e.dataTransfer.setData('text/plain', String(i));
                          } catch {}
                        }}
                        onDragOver={(e) => {
                                                                                      
                          if (dragTabRef.current === null) return;
                          e.preventDefault();
                          try { e.dataTransfer.dropEffect = 'move'; } catch {}
                          if (dropTabIndex !== i) setDropTabIndex(i);
                        }}
                        onDragLeave={() => {
                          setDropTabIndex((cur) => (cur === i ? null : cur));
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const from = dragTabRef.current;
                          if (from !== null && from !== i) moveTab(from, i);
                          dragTabRef.current = null;
                          setDragTabIndex(null);
                          setDropTabIndex(null);
                        }}
                        onDragEnd={() => {
                          dragTabRef.current = null;
                          setDragTabIndex(null);
                          setDropTabIndex(null);
                        }}
                        onClick={() => setTab(i)}
                        onKeyDown={(e) => {
                          if (e.target !== e.currentTarget) return;
                          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setTab(i); return; }
                          if (e.key === 'Delete') { e.preventDefault(); closeTab(i); return; }
                          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
                          e.preventDefault();
                          const next = e.key === 'Home'
                            ? 0
                            : e.key === 'End'
                              ? tabs.length - 1
                              : (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
                          setTab(next);
                          const strip = e.currentTarget.closest('[role="tablist"]');
                          window.requestAnimationFrame(() => strip?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus());
                        }}
                        onContextMenu={openMenu}
                        onAuxClick={(e) => {
                                                                           
                          if (e.button === 1) {
                            e.preventDefault();
                            closeTab(i);
                          }
                        }}
                        title={pinned
                          ? `${tabTitles[i]?.trim() || host}\n${t}\nPinned tab · right-click to unpin`
                          : `${t}\nRight-click for tab actions (pin, attach to session, group, close) · drag to reorder`}
                        className={`group/tab flex items-center gap-1.5 h-7 ${pinned ? 'px-2 justify-center' : 'px-2.5'} rounded-t-lg cursor-pointer text-[11px] whitespace-nowrap transition border-t-2 border-x border-x-transparent ${focusRing} ${
                          active
                            ? `bg-bg-elevated text-text-primary shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] ${color ? color.stripe : 'border-t-transparent'} border-x-border-subtle`
                            : `text-text-tertiary hover:bg-bg-hover hover:text-text-primary ${color ? color.stripe : 'border-t-transparent'}`
                        } ${isDragging ? 'opacity-40' : ''} ${isDropTarget ? 'border-l-2 border-l-accent' : ''} ${isLastPinned ? 'mr-1.5 border-r border-border-subtle pr-2.5' : ''}`}
                      >
                        {tabFavicons[i] ? (
                          <img
                            src={tabFavicons[i]}
                            alt=""
                            className="w-3.5 h-3.5 shrink-0 rounded-sm"
                            onError={(e) => {
                                                                                
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                          />
                        ) : (
                          <Globe size={10} />
                        )}
                        {!pinned && <span className="max-w-32 truncate">{tabTitles[i]?.trim() || host}</span>}
                        {(audibleTabs[i] || (active && muted)) && (
                          <Tooltip
                            label={active && muted ? 'Muted (click to unmute)' : 'Playing audio (click to mute)'}
                            side="bottom"
                          >
                            <span
                              role="button"
                              tabIndex={0}
                              draggable={false}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleTabMute(i);
                              }}
                              onKeyDown={(e) => {
                                                                                      
                                                                                    
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  toggleTabMute(i);
                                }
                              }}
                              aria-label={active && muted ? 'Unmute tab' : 'Mute tab'}
                              className={`shrink-0 p-0.5 rounded hover:bg-bg-hover transition ${focusRing} ${
                                active && muted ? 'text-text-muted' : 'text-accent'
                              }`}
                            >
                              {active && muted ? <VolumeX size={10} /> : <Volume2 size={10} />}
                            </span>
                          </Tooltip>
                        )}
                        {tabOwners[i] && (
                          <Tooltip label={`Opened by agent: ${tabOwners[i]}`} side="bottom">
                            <span className="inline-flex items-center gap-0.5 rounded bg-accent/15 px-1 py-px text-[9px] font-medium text-accent max-w-20 truncate">
                              <Bot size={8} className="shrink-0" />
                              <span className="truncate">{tabOwners[i]}</span>
                            </span>
                          </Tooltip>
                        )}
                        {!pinned && (
                          <button
                            draggable={false}
                            onClick={(e) => {
                              e.stopPropagation();
                              closeTab(i);
                            }}
                            className="opacity-0 group-hover/tab:opacity-100 group-focus-within/tab:opacity-100 focus-visible:opacity-100 p-0.5 rounded hover:bg-bg-hover text-text-muted hover:text-danger transition"
                            title={`Close ${host}`}
                            aria-label={`Close tab ${host}`}
                          >
                            <X size={9} />
                          </button>
                        )}
                      </div>
                    )}
                  </ContextMenu>
                );
              })()}
            </div>
          );
        })}
        <button
          onClick={() => newTab()}
          title="New tab (Ctrl+T)"
          aria-label={browserActionAccessibleName('new-tab')}
          className="h-6 w-6 shrink-0 sticky right-0 rounded-md flex items-center justify-center text-text-tertiary bg-bg-panel hover:bg-bg-elevated hover:text-text-primary transition"
        >
          <Plus size={11} />
        </button>
        {uniqueGroups.length > 0 && (
          <Tooltip label="Groups in this session" side="bottom">
            <div className="flex items-center gap-1 ml-1 pl-2 border-l border-border-subtle">
              {uniqueGroups.map((g) => (
                <button
                  key={g}
                  onClick={() => {
                    const i = tabGroups.indexOf(g);
                    if (i >= 0) setTab(i);
                  }}
                  className={`h-5 w-5 rounded ${groupColor(g).bg} opacity-70 hover:opacity-100 transition`}
                  title={`${g} · click to focus, right-click to close all`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    closeGroup(g);
                  }}
                />
              ))}
            </div>
          </Tooltip>
        )}
      </div>

      {                                                                   
                                                                         
                                                                      }
      <div className="chrome-bar h-10 flex items-center gap-0.5 px-1.5 bg-bg-panel [&>button]:shrink-0 [&>div]:shrink-0">
        <Tooltip label="Back (Alt+←)" side="bottom">
          <button
            onClick={() => canBack && webviewRef.current?.goBack()}
            disabled={!canBack}
            aria-label={browserActionAccessibleName('back')}
            className={navBtn}
          >
            <ArrowLeft size={14} />
          </button>
        </Tooltip>
        <Tooltip label="Forward (Alt+→)" side="bottom">
          <button
            onClick={() => canForward && webviewRef.current?.goForward()}
            disabled={!canForward}
            aria-label={browserActionAccessibleName('forward')}
            className={navBtn}
          >
            <ArrowRight size={14} />
          </button>
        </Tooltip>
        <Tooltip label={loading ? 'Stop' : 'Reload (F5)'} side="bottom">
          <button
            onClick={() => {
              const wv = webviewRef.current as any;
              if (!wv) return;
              if (loading) wv.stop?.();
              else wv.reload();
            }}
            aria-label={browserActionAccessibleName(loading ? 'stop' : 'reload')}
            className={navBtn}
          >
            <RotateCw size={14} className={loading ? 'animate-spin' : ''} />
          </button>
        </Tooltip>
        <Tooltip label="Home (Alt+Home)" side="bottom">
          <button
            onClick={goHome}
            aria-label={browserActionAccessibleName('home')}
            className={navBtn}
          >
            <Home size={14} />
          </button>
        </Tooltip>
        <Tooltip label="Open project folder, file, or app — apps (.exe) embed inside Apex" side="bottom">
          <button
            disabled={workspacePickerPending}
            aria-busy={workspacePickerPending}
            onClick={async () => {
              const r = await pickWorkspaceItem();
              if (!r || !session) return;
              if (r.kind === 'folder') {
                                                                               
                                                                            
                                                      
                if (!session.workspaceDir) {
                  updateSession(session.id, { workspaceDir: r.path });
                } else {
                  window.api.workspace.openInExplorer(r.path);
                }
                return;
              }
              if (r.kind === 'exe' || r.kind === 'file') {
                                                                                    
                                                                                   
                                                                     
                void openPickedExecutable(r.path);
                return;
              }
                                                                           
                                              
              const fileUrl = 'file:///' + r.path.replace(/\\/g, '/');
              navigate(fileUrl);
            }}
            aria-label="Open file or project"
            className={navBtn}
          >
            <FolderOpen size={14} />
          </button>
        </Tooltip>

        <div className="flex-1 min-w-0 relative">
          <Globe size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            ref={urlInputRef}
            value={input}
            role="combobox"
            aria-label="Address and search bar"
            aria-autocomplete="list"
            aria-expanded={autocompleteOpen && urlBarSuggestions.length > 0}
            aria-controls="url-bar-suggestions"
            aria-activedescendant={
              autocompleteOpen && urlBarSuggestions[autocompleteIndex]
                ? `url-bar-option-${urlBarSuggestions[autocompleteIndex].id}`
                : undefined
            }
            onChange={(e) => {
                                                                                
                                                                             
                                                                              
                                       
              inputFocusedRef.current = true;
              setInput(e.target.value);
              setAutocompleteOpen(!!e.target.value.trim());
                                                                               
                                                                                   
                                                                                
                                                                                 
                                                                          
              setAutocompleteIndex(-1);
            }}
            onFocus={(e) => {
              inputFocusedRef.current = true;
              signalOperatorBrowserActivity();
              e.currentTarget.select();
            }}
            onBlur={() => {
              inputFocusedRef.current = false;
              setAutocompleteOpen(false);
              setAutocompleteIndex(0);
                                                                                
                                                                             
              setInput(tabsRef.current[activeTab] || '');
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' && urlBarSuggestions.length > 0) {
                e.preventDefault();
                setAutocompleteOpen(true);
                setAutocompleteIndex((i) => (i + 1) % urlBarSuggestions.length);
                return;
              }
              if (e.key === 'ArrowUp' && urlBarSuggestions.length > 0) {
                e.preventDefault();
                setAutocompleteOpen(true);
                                                                                 
                setAutocompleteIndex((i) => (i <= 0 ? urlBarSuggestions.length - 1 : i - 1));
                return;
              }
              if (e.key === 'Escape' && autocompleteOpen) {
                e.preventDefault();
                setAutocompleteOpen(false);
                setAutocompleteIndex(0);
                return;
              }
              if (e.key === 'Enter') {
                const highlighted = autocompleteOpen ? urlBarSuggestions[autocompleteIndex] : undefined;
                if (highlighted) {
                  e.preventDefault();
                  acceptUrlBarSuggestion(highlighted);
                  return;
                }
                signalOperatorBrowserActivity();
                navigate(input);
                setAutocompleteOpen(false);
                setAutocompleteIndex(0);
                                                                              
                                                                               
                                                                                  
                                                                                   
                                                                                  
                                                                             
                                                                                  
                                                                       
                inputFocusedRef.current = false;
              }
            }}
                                                                                
                                                                                  
                                                                   
            style={{ boxShadow: 'var(--cd-wellin)' }}
            className="w-full h-8 pl-7 pr-8 rounded-[10px] bg-bg-input outline-none font-mono text-xs text-text-secondary placeholder:text-text-muted transition-shadow focus:shadow-[var(--cd-wellin),0_0_0_1.5px_var(--cd-acfocus)]"
            placeholder="https://… or search · Ctrl+L to focus"
          />
          {input && (
            <button
              onClick={() => setInput('')}
              aria-label="Clear URL"
              className={`absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded hover:bg-bg-hover text-text-muted hover:text-text-primary ${focusRing}`}
            >
              <X size={11} />
            </button>
          )}
          {autocompleteOpen && urlBarSuggestions.length > 0 && (
            <div
              id="url-bar-suggestions"
              role="listbox"
              aria-label="Address bar suggestions"
              className="absolute left-0 right-0 top-full z-50 mt-1 py-1 rounded-lg border border-border bg-bg-overlay shadow-e3 overflow-hidden"
            >
              {urlBarSuggestions.map((suggestion, index) => {
                const selected = index === autocompleteIndex;
                const Icon = suggestion.kind === 'search' ? Search : suggestion.kind === 'bookmark' ? Star : Clock;
                return (
                  <button
                    key={suggestion.id}
                    id={`url-bar-option-${suggestion.id}`}
                    role="option"
                    aria-selected={selected}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setAutocompleteIndex(index)}
                    onClick={() => acceptUrlBarSuggestion(suggestion)}
                    className={`w-full min-w-0 h-11 px-3 flex items-center gap-3 text-left transition-colors ${
                      selected ? 'bg-accent/10 text-text-primary' : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                    }`}
                  >
                    <span
                      className={`h-7 w-7 shrink-0 rounded-md flex items-center justify-center border ${
                        selected
                          ? 'border-accent/30 bg-accent/10 text-accent'
                          : 'border-border-subtle bg-bg-elevated text-text-tertiary'
                      }`}
                      aria-hidden="true"
                    >
                      <Icon size={13} />
                    </span>
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-medium truncate">{suggestion.title}</span>
                      <span className="block mt-0.5 text-[10px] text-text-tertiary font-mono truncate">
                        {suggestion.detail}
                      </span>
                    </span>
                    {suggestion.kind === 'history' && (
                      <span className="shrink-0 text-[10px] text-text-muted">History</span>
                    )}
                    {suggestion.kind === 'bookmark' && (
                      <span className="shrink-0 text-[10px] text-text-muted">Bookmark</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {                                }
        <Tooltip label={bookmarkSet.has(url) ? 'Remove bookmark' : 'Bookmark (Ctrl+D)'} side="bottom-left">
          <button
            onClick={toggleBookmark}
            disabled={!url}
            aria-label={browserActionAccessibleName('bookmark')}
            className={`${tbBtn} ${bookmarkSet.has(url) ? 'text-accent' : tbIdle} ${starFlash ? 'animate-pulse' : ''} disabled:opacity-50`}
          >
            <Star size={TB_ICON} fill={bookmarkSet.has(url) ? 'currentColor' : 'none'} />
          </button>
        </Tooltip>
        {                                                                     
                                                                                 
                                                                              
                                                                                 
                                                                          }
        {downloads.length > 0 && (
          <Tooltip label="Downloads" side="bottom-left">
            <button
              onClick={() => setDownloadsOpen((v) => !v)}
              aria-label={browserActionAccessibleName('downloads')}
              className={`relative ${tbBtn} ${downloadsOpen ? tbOn : tbIdle}`}
            >
              <Download size={TB_ICON} />
              {downloads.some((d) => d.state === 'progressing' || d.state === 'paused') && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-accent animate-pulse" />
              )}
            </button>
          </Tooltip>
        )}

        {                              }
        {extActions.map((a) => (
          <Tooltip key={a.id} label={a.hasPopup ? a.title : `${a.title} (no popup)`} side="bottom-left">
            <button onClick={(e) => openExtAction(a.id, e)} aria-label={a.title} className={`${tbBtn} ${tbIdle}`}>
              {a.iconDataUrl ? (
                <img src={a.iconDataUrl} alt="" className="w-4 h-4 rounded-sm" draggable={false} />
              ) : (
                <Puzzle size={TB_ICON} />
              )}
            </button>
          </Tooltip>
        ))}
        {cwsExtId && (
          <Tooltip label="Install this Chrome Web Store extension into Apex" side="bottom-left">
            <button
              onClick={() => void addCwsExtension()}
              aria-label="Add this extension to Apex"
              className={`h-7 px-2 rounded-md flex items-center gap-1 bg-accent/15 text-accent hover:bg-accent/25 text-[11px] font-semibold transition ${focusRing}`}
            >
              <Puzzle size={12} /> Add to Apex
            </button>
          </Tooltip>
        )}
        <Tooltip label="Extensions" side="bottom-left">
          <button
            onClick={() => window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'browser-extensions' }))}
            aria-label={browserActionAccessibleName('extensions')}
            className={`${tbBtn} ${tbIdle}`}
          >
            <Puzzle size={TB_ICON} />
          </button>
        </Tooltip>

        <span className="w-px h-4 bg-border-subtle mx-0.5 shrink-0" aria-hidden="true" />

        {                                           }
        {                                                                 
                                                                                
                                                                             }
        {(audibleTabs[activeTab] || muted) && (
          <Tooltip label={muted ? 'Unmute tab' : 'Mute tab'} side="bottom-left">
            <button onClick={toggleMute} aria-label={muted ? 'Unmute tab' : 'Mute tab'} aria-pressed={muted} className={`${tbBtn} ${muted ? tbOn : tbIdle}`}>
              {muted ? <VolumeX size={TB_ICON} /> : <Volume2 size={TB_ICON} />}
            </button>
          </Tooltip>
        )}
        <div className="relative shrink-0">
          {                                                                     
                                                                                  
                                                                              }
          {downloadsOpen && (
            <DownloadsShelf
              downloads={downloads}
              onClose={() => setDownloadsOpen(false)}
                                                                                  
                                                                              
                                                                               
                                                              
              onClear={async () => {
                const receipt = await window.api.browser.downloads.clear();
                if (!receipt.ok) throw new Error('Apex did not confirm that finished downloads were cleared.');
              }}
            />
          )}
          <Tooltip label="Page actions" side="bottom-left">
            <button
              onClick={() => setShowPageMenu((v) => !v)}
              aria-label="Page actions"
              className={`${tbBtn} ${showPageMenu ? tbOn : tbIdle}`}
            >
              <MoreVertical size={TB_ICON} />
            </button>
          </Tooltip>
          {showPageMenu && (
            <>
              <div className="fixed inset-0 z-40" onClick={() => setShowPageMenu(false)} />
              <div className="absolute right-0 top-full mt-1 z-50 w-56 rounded-lg bg-bg-overlay border border-border shadow-e3 py-1 animate-scale-in text-xs">
                <PageMenuItem icon={Search} label="Find on page" hint="Ctrl+F" onClick={() => { setShowPageMenu(false); setFindOpen(true); }} />
                <PageMenuItem icon={Clock} label="History" onClick={() => { setShowPageMenu(false); window.dispatchEvent(new CustomEvent('cab:open-modal', { detail: 'browser-history' })); }} />
                <PageMenuItem icon={Download} label="Downloads" onClick={() => { setShowPageMenu(false); setDownloadsOpen(true); }} />
                <PageMenuItem icon={bookmarksBarOpen ? BookMarked : Bookmark} label={bookmarksBarOpen ? 'Hide bookmarks bar' : 'Show bookmarks bar'} active={bookmarksBarOpen} onClick={() => { setShowPageMenu(false); toggleBookmarksBar(); }} />
                <PageMenuItem icon={BookOpen} label="Reader mode" onClick={() => { setShowPageMenu(false); window.dispatchEvent(new CustomEvent('cab:browser-reader-mode', { detail: { sessionId: sessionIdRef.current } })); }} />
                <PageMenuItem icon={TextSelect} label="Send selection to chat" onClick={() => { setShowPageMenu(false); window.dispatchEvent(new CustomEvent('cab:browser-send-selection', { detail: { sessionId: sessionIdRef.current } })); }} />
                <PageMenuItem icon={Smartphone} label={phoneView ? 'Exit mobile layout preview' : 'Mobile layout preview'} active={phoneView} onClick={async () => { setShowPageMenu(false); await togglePhoneView(); }} />
                <PageMenuItem icon={Globe} label="Open in system browser" onClick={() => { setShowPageMenu(false); openSystemBrowser(); }} />
                {isWindows && <PageMenuItem icon={AppWindow} label="Embed an app inside Apex…" onClick={() => { setShowPageMenu(false); void embedAppFromPicker(); }} />}
                <PageMenuItem icon={PictureInPicture} label="Picture-in-Picture" onClick={() => { setShowPageMenu(false); void togglePiP(); }} />
                <PageMenuItem icon={Home} label="Set as homepage" onClick={() => { setShowPageMenu(false); setCurrentAsHomepage(); }} />
                <PageMenuItem icon={Maximize2} label="Enter fullscreen" hint="Esc to exit" onClick={() => { setShowPageMenu(false); useSessions.getState().setLayout({ immersive: true }); }} />
                <div className="my-1 mx-2 h-px bg-border-subtle" />
                <div className="flex items-center gap-1 px-3 py-1">
                  <span className="text-text-tertiary flex-1" title="Server-visible User-Agent for this tab">View as</span>
                  {(['default', 'desktop', 'mobile'] as const).map((m) => (
                    <button
                      key={m}
                      onClick={() => setTabUAMode(m)}
                      className={`px-1.5 py-0.5 rounded text-[10px] capitalize transition ${uaMode === m ? 'bg-accent/15 text-accent' : 'text-text-secondary hover:bg-bg-hover'}`}
                      title={m === 'default' ? 'Default (auto)' : m === 'mobile' ? 'Mobile User-Agent' : 'Desktop User-Agent'}
                    >
                      {m === 'default' ? 'Auto' : m}
                    </button>
                  ))}
                </div>
                <div className="my-1 mx-2 h-px bg-border-subtle" />
                <div className="flex items-center gap-1 px-3 py-1">
                  <span className="text-text-tertiary flex-1">Zoom</span>
                  <button onClick={() => applyZoom(zoom - 1)} className="p-1 rounded hover:bg-bg-hover text-text-secondary" title="Zoom out" aria-label="Zoom out"><ZoomOut size={13} /></button>
                  <span className="w-10 text-center font-mono text-[10px] text-text-muted">{Math.round(Math.pow(1.2, zoom) * 100)}%</span>
                  <button onClick={() => applyZoom(zoom + 1)} className="p-1 rounded hover:bg-bg-hover text-text-secondary" title="Zoom in" aria-label="Zoom in"><ZoomIn size={13} /></button>
                  <button onClick={() => applyZoom(0)} title="Reset (Ctrl+0)" className="p-1 rounded hover:bg-bg-hover text-text-muted text-[10px]">100%</button>
                </div>
                <div className="my-1 mx-2 h-px bg-border-subtle" />
                <PageMenuItem icon={Moon} label="Force dark mode" active={forceDark} onClick={() => { toggleForceDark(); }} />
                <PageMenuItem icon={muted ? VolumeX : Volume2} label={muted ? 'Unmute tab' : 'Mute tab'} active={muted} onClick={() => { toggleMute(); }} />
                <PageMenuItem icon={FileDown} label={pdfSaving ? 'Saving PDF…' : 'Save page as PDF'} onClick={() => { setShowPageMenu(false); savePagePdf(); }} />
                <div className="my-1 mx-2 h-px bg-border-subtle" />
                <PageMenuItem icon={Wifi} label="Network conditions" active={networkOpen} onClick={() => { setShowPageMenu(false); setNetworkOpen((v) => !v); }} />
                <PageMenuItem icon={Wrench} label="DevTools" hint="Ctrl+Shift+I" active={devtoolsOpen} onClick={() => { setShowPageMenu(false); toggleDevTools(); }} />
                <div className="my-1 mx-2 h-px bg-border-subtle" />
                <PageMenuItem icon={Trash2} label="Clear data for this site" onClick={() => { void clearSiteDataAndReload(); }} />
                {                                                                 
                                                                                 }
                {closedTabsRef.current.length > 0 && (
                  <PageMenuItem icon={Undo2} label="Reopen closed tab" hint="Ctrl+Shift+T" onClick={() => { setShowPageMenu(false); reopenClosedTab(); }} />
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {                                                                          
                                                                             
                                                                               }
      {bookmarksBarOpen && (
        <div className="chrome-bar flex items-center gap-1 px-2 py-1 bg-bg-panel overflow-x-auto">
          {bookmarks.length === 0 ? (
            <span className="text-[11px] text-text-muted px-1.5 py-0.5">
              No bookmarks yet. Click the star to add this page.
            </span>
          ) : (
            bookmarks.map((b) => {
              const host = (() => {
                                                                                  
                                                                             
                const s = String(b?.url || '');
                try {
                  return new URL(s).host;
                } catch {
                  return s.slice(0, 24);
                }
              })();
              const label = b.title?.trim() || host;
              const ctxItems: CtxItem[] = [
                {
                  label: 'Open in new tab',
                  icon: <ExternalLink size={12} />,
                  onClick: () => newTab(b.url),
                },
                { separator: true, label: '' },
                {
                  label: 'Remove bookmark',
                  icon: <Trash2 size={12} />,
                  destructive: true,
                  onClick: () => removeBookmark(b.id),
                },
              ];
              return (
                <ContextMenu key={b.id} items={ctxItems}>
                  {(openMenu) => (
                    <button
                      onClick={() => navigate(b.url)}
                      onContextMenu={openMenu}
                      onAuxClick={(e) => {
                                                                                        
                        if (e.button === 1) {
                          e.preventDefault();
                          newTab(b.url, null, true);
                        }
                      }}
                      title={`${label}\n${b.url}`}
                      className="group/bm flex items-center gap-1.5 h-6 px-2 shrink-0 rounded text-[11px] text-text-secondary hover:bg-bg-hover hover:text-text-primary transition max-w-44"
                    >
                      <img
                        src={`https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=32`}
                        alt=""
                        className="w-3.5 h-3.5 shrink-0 rounded-sm"
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                      />
                      <span className="truncate">{label}</span>
                    </button>
                  )}
                </ContextMenu>
              );
            })
          )}
        </div>
      )}
      <div
        ref={webviewWrapRef}
                                                                                  
                                                                                 
                                                                                   
                                                                                    
        className="flex-1 relative mx-3 mb-3 rounded-xl bg-bg-base overflow-hidden shadow-[inset_0_1px_0_rgba(255,255,255,0.02),inset_0_0_30px_rgba(0,0,0,0.12)]"
        onMouseDown={() => {
          try {
            (webviewRef.current as any)?.focus?.();
          } catch {}
        }}
      >
        {activeUid && !routeBindings[activeUid] && managedRouteClient && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-bg-base text-xs text-text-secondary">
            <button
              type="button"
              onClick={() => setRouteBindingRevision((revision) => revision + 1)}
              className={`inline-flex items-center gap-2 rounded-full border border-border-subtle bg-bg-panel px-3 py-1.5 hover:bg-bg-hover ${focusRing}`}
            >
              <Wifi size={12} className="text-accent" />
              Preparing secure browser route. Click to retry
            </button>
          </div>
        )}
        {                                                                   
                                                                            
                                                                              
                                                                              
                                                                                
                                                                               
                                                                              
                                                                                
                                                                             
                                                       }
        {(() => {
          const webprefs = {
            webpreferences:
              'contextIsolation=yes,sandbox=yes,javascript=yes,plugins=yes,webSecurity=yes',
          } as any;
          const renderWv = (uid: string, i: number) => (
            // @ts-ignore — Electron webview. allowpopups is REQUIRED: without it
                                                                                
                                                                                   
                                                                                 
                                                                                     
                                                
            <webview
              key={uid}
              ref={setPoolRef(uid) as any}
              src={srcForUid(uid, tabs[i])}
              data-uid={uid}
              data-active={i === activeTab ? 'true' : 'false'}
              className="w-full h-full"
              partition={routeBindings[uid]?.partition}
              allowpopups="true"
              style={{
                position: 'absolute',
                inset: 0,
                display: i === activeTab ? 'flex' : 'none',
                zIndex: i === activeTab ? 1 : 0,
                pointerEvents: i === activeTab ? 'auto' : 'none',
              } as React.CSSProperties}
              {...webprefs}
            />
          );
                                                                                 
                                                              
          const shouldRender = (uid: string, i: number) =>
            Boolean(routeBindings[uid]) && (i === activeTab || mountedUidsRef.current.has(uid));
                                                                                
                                                                                 
                                                                          
          {
            const present = new Set(tabUids);
            if (renderOrderRef.current.some((u) => !present.has(u)))
              renderOrderRef.current = renderOrderRef.current.filter((u) => present.has(u));
            for (const u of tabUids) if (!renderOrderRef.current.includes(u)) renderOrderRef.current.push(u);
          }
                                                                                    
          const renderUid = (uid: string) => {
            const ci = tabUids.indexOf(uid);
            if (ci < 0) return null;
            return shouldRender(uid, ci) ? renderWv(uid, ci) : null;
          };
          return (
                                                                                   
                                                                                   
                                                                               
                                                                                  
                                                                                     
                                                                                
                                                                                   
                           
            <PhoneFrame active={phoneView}>
              {renderOrderRef.current.map((uid) => renderUid(uid))}
            </PhoneFrame>
          );
        })()}
        <AgentCursorOverlay containerRef={webviewWrapRef} sessionId={session?.id} />
        <EmbedHost sessionId={session?.id ?? targetId ?? null} />
        {policyFallback && (
          <div className="browser-policy-fallback absolute left-4 right-4 bottom-4 z-30 rounded-lg border border-warn/30 bg-bg-overlay/95 shadow-e3 px-3 py-2.5 flex items-center gap-3">
            <Globe size={15} className="text-warn shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="text-[12px] font-medium text-text-primary truncate">
                {policyFallback.title || 'Embedded browser blocked'}
              </div>
              <div className="text-[11px] text-text-tertiary truncate">{policyFallback.reason}</div>
            </div>
            <button
              onClick={() => openSystemBrowser(policyFallback.url)}
              className="h-7 px-2.5 rounded-md bg-accent text-accent-foreground text-[11px] font-semibold hover:bg-accent-hover transition-colors shrink-0"
            >
              Open in system browser
            </button>
            <button
              onClick={() => setPolicyFallback(null)}
              className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors shrink-0"
              aria-label="Dismiss browser policy fallback"
            >
              <X size={13} />
            </button>
          </div>
        )}
        {loadError && (() => {
          const fe = friendlyLoadError(loadError.code, loadError.description);
          const shownUrl =
            loadError.url.length > 72 ? loadError.url.slice(0, 69) + '…' : loadError.url;
          return (
            <div className="browser-load-error absolute inset-0 z-30 flex items-center justify-center bg-bg-base/95 p-6">
              <div className="w-full max-w-md rounded-xl border border-border-subtle bg-bg-elevated shadow-e3 px-6 py-7 text-center">
                <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-warn/15">
                  <AlertTriangle size={22} className="text-warn" />
                </div>
                <h2 className="text-base font-semibold text-text-primary">{fe.title}</h2>
                <p className="mt-1.5 text-[13px] text-text-tertiary">{fe.hint}</p>
                <p className="mt-3 text-[11px] font-mono text-text-muted break-all" title={loadError.url}>
                  {shownUrl}
                </p>
                <p className="mt-1 text-[10px] text-text-muted">
                  Error {loadError.code}
                  {loadError.description ? ` · ${loadError.description}` : ''}
                </p>
                <div className="mt-5 flex items-center justify-center gap-2">
                  <button
                    onClick={retryLoad}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-accent px-3.5 text-[12px] font-semibold text-accent-foreground transition-colors hover:bg-accent-hover"
                  >
                    <RotateCw size={13} />
                    Retry
                  </button>
                  <button
                    onClick={() => openSystemBrowser(loadError.url)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border-subtle px-3.5 text-[12px] font-medium text-text-secondary transition-colors hover:bg-bg-hover hover:text-text-primary"
                  >
                    <Globe size={13} />
                    Open in system browser
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
        <NetworkPanel open={networkOpen} onClose={() => setNetworkOpen(false)} />
        {findOpen && (
          <div className="absolute top-2 right-2 z-30 flex items-center gap-1 bg-bg-overlay border border-border-subtle shadow-e3 rounded-md px-2 py-1.5 max-w-[calc(100%-1rem)]">
            <input
              ref={findInputRef}
              autoFocus
              value={findQuery}
              onChange={(e) => {
                setFindQuery(e.target.value);
                if (e.target.value) {
                  const wv = webviewRef.current as any;
                  try {
                    wv?.findInPage(e.target.value);
                  } catch {}
                } else {
                  const wv = webviewRef.current as any;
                  try {
                    wv?.stopFindInPage?.('clearSelection');
                  } catch {}
                  setFindCount(null);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') stopFind();
                if (e.key === 'Enter') findInPage(e.shiftKey ? 'backward' : 'forward');
              }}
              placeholder="Find on page…"
              style={{ boxShadow: 'var(--cd-wellin)' }}
              className="h-6 w-48 max-w-[calc(100%-3rem)] min-w-0 px-2 rounded-md bg-bg-input outline-none text-xs text-text-primary placeholder:text-text-muted transition-shadow focus:shadow-[var(--cd-wellin),0_0_0_1.5px_var(--cd-acfocus)]"
            />
            {findCount && (
              findCount.matches === 0 ? (
                <span className="text-[10px] text-text-tertiary/70 italic whitespace-nowrap">No matches</span>
              ) : (
                <span className="text-[10px] text-text-muted font-mono whitespace-nowrap">
                  {findCount.active}/{findCount.matches}
                </span>
              )
            )}
            <button
              onClick={() => findInPage('backward')}
              className="p-1 rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover transition"
              title="Previous (Shift+Enter)"
            >
              <ArrowLeft size={11} />
            </button>
            <button
              onClick={() => findInPage('forward')}
              className="p-1 rounded text-text-secondary hover:text-text-primary hover:bg-bg-hover transition"
              title="Next (Enter)"
            >
              <ArrowRight size={11} />
            </button>
            <button
              onClick={stopFind}
              className="p-1 rounded text-text-secondary hover:text-danger hover:bg-bg-hover transition"
              title="Close (Esc)"
            >
              <X size={11} />
            </button>
          </div>
        )}
        {toast && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-40 rounded-md bg-bg-overlay/95 border border-border-subtle shadow-e3 px-3 py-1.5 text-[12px] text-text-primary animate-fade-in">
            {toast}
          </div>
        )}
      </div>
    </div>
  );
}

                            
function fmtBytes(n: number): string {
  if (!n || n < 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

                                                                             
                                                    
function DownloadsShelf({
  downloads,
  onClose,
  onClear,
}: {
  downloads: BrowserDownload[];
  onClose: () => void;
  onClear: () => Promise<void>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [clearErr, setClearErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const actionRef = useRef<string | null>(null);
  const [clearing, setClearing] = useState(false);
  async function runDownloadAction(
    label: string,
    id: string,
    action: () => Promise<{ ok: boolean; error?: string }>,
  ) {
    if (actionRef.current) return;
    const actionId = `${label}:${id}`;
    actionRef.current = actionId;
    setActionBusy(actionId);
    setActionErr(null);
    try {
      const receipt = await action();
      if (!receipt.ok) throw new Error(receipt.error || 'Apex did not confirm the operation.');
    } catch (error) {
      if (actionRef.current === actionId) {
        setActionErr(`${label} failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    } finally {
      if (actionRef.current === actionId) {
        actionRef.current = null;
        setActionBusy(null);
      }
    }
  }
  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="absolute right-0 top-full mt-1 z-40 w-80 max-h-[60vh] overflow-y-auto rounded-lg bg-bg-overlay border border-border-subtle shadow-e3 animate-fade-in"
    >
      <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle sticky top-0 bg-bg-elevated">
        <span className="text-xs font-semibold text-text-primary">Downloads</span>
        {downloads.length > 0 && (
          <button
            onClick={async () => {
              setClearing(true);
              setClearErr(null);
              try {
                await onClear();
              } catch (e) {
                setClearErr(e instanceof Error ? e.message : String(e ?? 'clear failed'));
              } finally {
                setClearing(false);
              }
            }}
            disabled={clearing}
            className="text-[10px] text-text-muted hover:text-text-primary transition disabled:opacity-50"
          >
            {clearing ? 'Clearing…' : 'Clear finished'}
          </button>
        )}
      </div>
      {clearErr && (
        <div role="alert" className="px-3 py-2 border-b border-danger/30 bg-danger/10 text-[10px] text-danger">
          Couldn't clear downloads: {clearErr}
        </div>
      )}
      {actionErr && (
        <div role="alert" className="px-3 py-2 border-b border-danger/30 bg-danger/10 text-[10px] text-danger">
          {actionErr}
        </div>
      )}
      {downloads.length === 0 ? (
        <div className="px-3 py-6 text-center text-[11px] text-text-muted">No downloads yet</div>
      ) : (
        <div className="py-1">
          {downloads.map((d) => {
            const pct = d.total > 0 ? Math.min(100, Math.round((d.received / d.total) * 100)) : 0;
            const active = d.state === 'progressing' || d.state === 'paused';
            return (
              <div key={d.id} className="px-3 py-2 hover:bg-bg-hover transition group">
                <div className="flex items-center gap-2">
                  {d.state === 'completed' ? (
                    <CheckCircle2 size={14} className="text-success shrink-0" />
                  ) : d.state === 'progressing' || d.state === 'paused' ? (
                    <Download size={14} className="text-accent shrink-0" />
                  ) : (
                    <XCircle size={14} className="text-danger shrink-0" />
                  )}
                  <span className="flex-1 min-w-0 truncate text-[12px] text-text-primary" title={d.filename}>
                    {d.filename}
                  </span>
                </div>
                {active && (
                  <div className="mt-1.5 h-1 rounded-full bg-bg-input overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                )}
                <div className="mt-1 flex items-center justify-between text-[10px] text-text-muted">
                  <span>
                    {active
                      ? `${fmtBytes(d.received)}${d.total > 0 ? ` / ${fmtBytes(d.total)}` : ''}`
                      : d.state === 'completed'
                      ? fmtBytes(d.received)
                      : d.state}
                  </span>
                  {                                                               
                                                                                 }
                  <span className="flex items-center gap-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-within:opacity-100 transition">
                    {d.state === 'completed' && (
                      <>
                        <button
                          onClick={() => void runDownloadAction('Open download', d.id, () => window.api.browser.downloads.open(d.id))}
                          disabled={actionBusy !== null}
                          className="hover:text-text-primary transition disabled:opacity-50"
                        >
                          Open
                        </button>
                        <button
                          onClick={() => void runDownloadAction('Show download', d.id, () => window.api.browser.downloads.reveal(d.id))}
                          disabled={actionBusy !== null}
                          className="hover:text-text-primary transition disabled:opacity-50"
                        >
                          Show
                        </button>
                      </>
                    )}
                    {active && (
                      <button
                        onClick={() => void runDownloadAction('Cancel download', d.id, () => window.api.browser.downloads.cancel(d.id))}
                        disabled={actionBusy !== null}
                        className="hover:text-danger transition disabled:opacity-50"
                      >
                        Cancel
                      </button>
                    )}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
