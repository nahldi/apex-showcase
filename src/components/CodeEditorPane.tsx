import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode, KeyboardEvent as ReactKeyboardEvent } from 'react';
import type { OnMount } from '@monaco-editor/react';
import {
  FileCode,
  FilePlus,
  FolderOpen,
  Save,
  Check,
  Folder,
  ChevronRight,
  ChevronDown,
  RefreshCw,
  Wand2,
  X as XIcon,
  Activity,
  SlidersHorizontal,
  Eye,
  EyeOff,
  GitCompare,
  Loader2,
  AlertTriangle,
  Copy,
  Pencil,
  Trash2,
  ExternalLink,
  FileText,
  Code2,
  Search,
  FileSearch,
  Paperclip,
} from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useSessions, stateSessionsChurnEqual } from '../stores/sessions';
import { resolveSessionWorkspace } from '../lib/sessionWorkspaceGroups';
import type { DirEntry, FileEditInfo, AgentEdit } from '../types';
import { usePrompt } from '../lib/useNativePrompt';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { ContextMenu, type CtxItem } from './ContextMenu';
import { Button } from './ui';
import { focusRing } from './ui/cn';
import type { EditorSelectionCandidateV1 } from '../lib/editorContextAttachment';

import { langForPath as langFor } from '../lib/lang';

function publishEditorContextCandidate(candidate: EditorSelectionCandidateV1 | null): void {
  try {
    window.dispatchEvent(new CustomEvent('cab:editor-context-selection', { detail: candidate }));
  } catch {}
}

function isMarkdownPath(p: string | null | undefined): boolean {
  if (!p) return false;
  return /\.(md|markdown|mdx)$/i.test(p);
}

                                                                                  
                                                                           
function mediaKindFor(p: string | null | undefined): 'image' | 'video' | 'audio' | null {
  if (!p) return null;
  if (/\.(png|jpe?g|gif|webp|bmp|ico|avif)$/i.test(p)) return 'image';
  if (/\.(mp4|webm|mov|mkv|m4v)$/i.test(p)) return 'video';
  if (/\.(mp3|wav|m4a|flac|aac|opus|ogg)$/i.test(p)) return 'audio';
  return null;
}
function isMediaPath(p: string | null | undefined): boolean {
  return mediaKindFor(p) !== null;
}

function isPathInsideWorkspace(filePath: string, workspace: string | null): boolean {
  if (!filePath || !workspace) return false;
  const parentSegment = /(^|[\\/])\.\.([\\/]|$)/;
  if (parentSegment.test(filePath) || parentSegment.test(workspace)) return false;
  const normalize = (value: string) => value.replace(/[\\/]+/g, '/').replace(/\/$/, '');
  const root = normalize(workspace);
  const path = normalize(filePath);
  const caseInsensitive = /^[a-z]:[\\/]/i.test(workspace) || /^[\\/]{2}/.test(workspace);
  const rootCmp = caseInsensitive ? root.toLowerCase() : root;
  const pathCmp = caseInsensitive ? path.toLowerCase() : path;
  return pathCmp === rootCmp || pathCmp.startsWith(`${rootCmp}/`);
}

                                                                                          
                                                                                        
                                                                                          
function MediaFileView({ path, kind, version, onReload }: { path: string; kind: 'image' | 'video' | 'audio'; version: number; onReload: () => void }) {
  const [src, setSrc] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let alive = true;
    setSrc(null); setErr(false);
    window.api.attachment
      .dataUrl(path)
      .then((u) => { if (alive) { if (u) setSrc(u); else setErr(true); } })
      .catch(() => { if (alive) setErr(true); });
    return () => { alive = false; };
  }, [path, version]);
  const name = path.split(/[\\/]/).pop() || path;
  return (
    <div className="h-full flex flex-col">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-border-subtle shrink-0">
        <span className="text-[11px] text-text-tertiary font-mono truncate" title={path}>{name}</span>
        <button
          onClick={onReload}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-text-secondary hover:bg-bg-hover hover:text-text-primary transition"
          title="Reload from disk"
        >
          <RefreshCw size={11} /> Reload
        </button>
      </div>
      <div className="flex-1 min-h-0 overflow-auto flex items-center justify-center p-4 bg-bg-base">
        {err ? (
          <span className="text-xs text-text-muted">Could not load this file.</span>
        ) : !src ? (
          <span className="text-xs text-text-muted">Loading preview...</span>
        ) : kind === 'image' ? (
          <img src={src} alt={name} className="max-w-full max-h-full object-contain rounded" />
        ) : kind === 'video' ? (
          <video src={src} controls className="max-w-full max-h-full rounded" />
        ) : (
          <audio src={src} controls className="w-full max-w-lg" />
        )}
      </div>
    </div>
  );
}

                                                                                    
                                                                                  
                                                                                     
                                                                              
const MonacoEditor = lazy(async () => {
  await import('../lib/monacoEnv');
  return import('@monaco-editor/react');
});

function basename(p: string): string {
  return p.split(/[/\\]/).pop() || p;
}

interface WalkFile {
  path: string;
  rel: string;
  name: string;
}

interface SearchMatch {
  path: string;
  rel: string;
  line: number;
  preview: string;
}

                                                                                
                                                                          
                                                                                 
function fuzzyScore(query: string, rel: string): number | null {
  const q = query.toLowerCase();
  const t = rel.toLowerCase();
  if (!q) return rel.length;                                                  
  let qi = 0;
  let firstIdx = -1;
  let bestRun = 0;
  let run = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) {
      if (firstIdx < 0) firstIdx = ti;
      run += 1;
      if (run > bestRun) bestRun = run;
      qi += 1;
    } else {
      run = 0;
    }
  }
  if (qi < q.length) return null;                     
                                                                             
                    
  return rel.length + firstIdx * 2 - bestRun * 8;
}

interface OpenTab {
  path: string;
  content: string;
  dirty: boolean;
  lastEdited?: number;
  loading?: boolean;
  error?: string | null;
}

export function CodeEditorPane() {
                                                                               
                                                                  
  const { sessions, activeId, updateSession } = useSessions((s) => s, stateSessionsChurnEqual);
  const session = sessions.find((s) => s.id === activeId);
  const workspace = resolveSessionWorkspace(session);

  const [tree, setTree] = useState<DirEntry[]>([]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [children, setChildren] = useState<Record<string, DirEntry[]>>({});
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [recentEdits, setRecentEdits] = useState<AgentEdit[]>([]);
  const [liveEditPath, setLiveEditPath] = useState<string | null>(null);
  const [savedFlash, setSavedFlash] = useState(false);
  const { prompt: askPrompt, confirm: askConfirm } = usePrompt();
  const [claudeMdPath, setClaudeMdPath] = useState<string | null>(null);
  const [showTree, setShowTree] = useState(true);
  const [showTabs, setShowTabs] = useState(true);
  const [showActivity, setShowActivity] = useState(true);
  const [showMinimap, setShowMinimap] = useState(true);
  const [showWordWrap, setShowWordWrap] = useState(true);
  const [showHidden, setShowHidden] = useState(() => {
    try {
      return localStorage.getItem('apex.files.showHidden') === '1';
    } catch {
      return false;
    }
  });
                                                                                 
                                                                  
  const showHiddenRef = useRef(showHidden);
  showHiddenRef.current = showHidden;
                                                                               
  const [mdPreview, setMdPreview] = useState<Record<string, boolean>>({});
                                                                                            
                                                                    
  const [mediaVersions, setMediaVersions] = useState<Record<string, number>>({});
  const bumpMedia = useCallback((p: string) => setMediaVersions((m) => ({ ...m, [p]: (m[p] || 0) + 1 })), []);
  const [panelMenuOpen, setPanelMenuOpen] = useState(false);
  const panelMenuRef = useRef<HTMLDivElement>(null);
  const safeTimeout = useSafeTimeout();

                                                                                                               
  const [finderOpen, setFinderOpen] = useState(false);
  const [finderMode, setFinderMode] = useState<'files' | 'search'>('files');
  const [finderQuery, setFinderQuery] = useState('');
  const [finderSel, setFinderSel] = useState(0);
  const [allFiles, setAllFiles] = useState<WalkFile[]>([]);
  const [filesLoading, setFilesLoading] = useState(false);
  const [searchResults, setSearchResults] = useState<SearchMatch[]>([]);
  const [searchTruncated, setSearchTruncated] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [searchBusy, setSearchBusy] = useState(false);
  const [searchCase, setSearchCase] = useState(false);
  const [searchRegex, setSearchRegex] = useState(false);
  const [searchWhole, setSearchWhole] = useState(false);
  const finderRef = useRef<HTMLDivElement>(null);
  const finderInputRef = useRef<HTMLInputElement>(null);
  const paneRootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!panelMenuOpen) return;
    function onDown(e: MouseEvent) {
      if (panelMenuRef.current && !panelMenuRef.current.contains(e.target as Node)) {
        setPanelMenuOpen(false);
      }
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') setPanelMenuOpen(false);
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [panelMenuOpen]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem('cab.codeEditor.panels');
      if (raw) {
        const p = JSON.parse(raw);
        if (typeof p.showTree === 'boolean') setShowTree(p.showTree);
        if (typeof p.showTabs === 'boolean') setShowTabs(p.showTabs);
        if (typeof p.showActivity === 'boolean') setShowActivity(p.showActivity);
        if (typeof p.showMinimap === 'boolean') setShowMinimap(p.showMinimap);
        if (typeof p.showWordWrap === 'boolean') setShowWordWrap(p.showWordWrap);
      }
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(
        'cab.codeEditor.panels',
        JSON.stringify({ showTree, showTabs, showActivity, showMinimap, showWordWrap }),
      );
    } catch {}
  }, [showTree, showTabs, showActivity, showMinimap, showWordWrap]);

  const editorRef = useRef<Parameters<OnMount>[0] | null>(null);
  const activeTabRef = useRef<string | null>(activeTab);
  activeTabRef.current = activeTab;
                                                                                 
                                                                                     
                                                                            
  const saveRef = useRef<() => void>(() => {});
  const monacoRef = useRef<Parameters<OnMount>[1] | null>(null);
  const decorationCollectionRef = useRef<any>(null);
  const decorationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const editFollowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
                                                                             
  const openPathsRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Set<string>>(new Set());
                                                                               
                                                                                 
                                                
  const openTabsRef = useRef<OpenTab[]>([]);
  const activeSessionIdRef = useRef<string | null>(activeId);
  activeSessionIdRef.current = activeId;
  const workspaceRef = useRef<string | null>(workspace);
  workspaceRef.current = workspace;
  const editorScopeKey = `${activeId || ''}\u0000${workspace || ''}`;
  const editorScopeRef = useRef(editorScopeKey);
                                                                              
                                                                         
                                                                        
  const editorScopeGenerationRef = useRef(0);
  const rootRefreshGenerationRef = useRef(0);
  const dirRefreshGenerationRef = useRef(new Map<string, number>());
  const finderWalkGenerationRef = useRef(0);
  const finderSearchGenerationRef = useRef(0);
                                                                             
                                                                            
                                                                               
                                                                          
  const dirtyBuffersByScopeRef = useRef(new Map<string, { tabs: OpenTab[]; activeTab: string | null }>());

                                                                                 
                                                                              
                                                            
  useLayoutEffect(() => {
    if (editorScopeRef.current === editorScopeKey) return;
    const outgoingScope = editorScopeRef.current;
    const dirtyTabs = openTabsRef.current.filter((tab) => tab.dirty);
    if (dirtyTabs.length) {
      const activeDirty = dirtyTabs.some((tab) => tab.path === activeTabRef.current)
        ? activeTabRef.current
        : dirtyTabs[0].path;
      dirtyBuffersByScopeRef.current.set(outgoingScope, {
        tabs: dirtyTabs.map((tab) => ({ ...tab })),
        activeTab: activeDirty,
      });
    } else {
      dirtyBuffersByScopeRef.current.delete(outgoingScope);
    }
    const saved = dirtyBuffersByScopeRef.current.get(editorScopeKey);
    const restoredTabs = saved?.tabs.map((tab) => ({ ...tab })) || [];
    const restoredActive = saved?.activeTab
      && restoredTabs.some((tab) => tab.path === saved.activeTab)
      ? saved.activeTab
      : restoredTabs[0]?.path || null;
    editorScopeRef.current = editorScopeKey;
    editorScopeGenerationRef.current += 1;
    rootRefreshGenerationRef.current += 1;
    dirRefreshGenerationRef.current.clear();
    finderWalkGenerationRef.current += 1;
    finderSearchGenerationRef.current += 1;
    if (decorationTimerRef.current) clearTimeout(decorationTimerRef.current);
    if (editFollowTimerRef.current) clearTimeout(editFollowTimerRef.current);
    if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
    decorationTimerRef.current = null;
    editFollowTimerRef.current = null;
    liveTimerRef.current = null;
    try { decorationCollectionRef.current?.clear(); } catch {}
    decorationCollectionRef.current = null;
    publishEditorContextCandidate(null);
    openPathsRef.current.clear();
    openTabsRef.current = [];
    inFlightRef.current.clear();
    setTree([]);
    setExpanded({});
    setChildren({});
    setClaudeMdPath(null);
    setTabs([]);
    setActiveTab(null);
    setMdPreview({});
    setMediaVersions({});
    setRecentEdits([]);
    setLiveEditPath(null);
    setFinderOpen(false);
    setAllFiles([]);
    setFilesLoading(false);
    setSearchResults([]);
    setSearchTruncated(false);
    setSearchError(null);
    setSearchBusy(false);
                                                                            
                                                                            
                                                                                 
    if (restoredTabs.length) {
      openPathsRef.current = new Set(restoredTabs.map((tab) => tab.path));
      openTabsRef.current = restoredTabs;
      setTabs(restoredTabs);
      setActiveTab(restoredActive);
    }
  }, [editorScopeKey]);

  useEffect(() => {
    openPathsRef.current = new Set(tabs.map((t) => t.path));
    openTabsRef.current = tabs;
  }, [tabs]);

                                                                           
                                                                               
                                      
  useEffect(() => {
    publishEditorContextCandidate(null);
  }, [activeTab, editorScopeKey]);

  useEffect(() => {
    return () => {
      if (decorationTimerRef.current) clearTimeout(decorationTimerRef.current);
      if (editFollowTimerRef.current) clearTimeout(editFollowTimerRef.current);
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
      try { decorationCollectionRef.current?.clear(); } catch {}
      decorationCollectionRef.current = null;
      editorRef.current = null;
      monacoRef.current = null;
      publishEditorContextCandidate(null);
    };
  }, []);

  const refreshRoot = useCallback(async () => {
    const refreshScope = editorScopeRef.current;
    const refreshWorkspace = workspace;
    if (workspaceRef.current !== refreshWorkspace) return;
    const generation = ++rootRefreshGenerationRef.current;
    if (!workspace) {
      if (editorScopeRef.current === refreshScope && generation === rootRefreshGenerationRef.current) {
        setTree([]);
        setClaudeMdPath(null);
      }
      return;
    }
    const entries = await window.api.workspace.listDir(workspace, { showHidden: showHiddenRef.current });
    if (
      editorScopeRef.current !== refreshScope
      || workspaceRef.current !== refreshWorkspace
      || generation !== rootRefreshGenerationRef.current
    ) return;
    setTree(entries);
    const claudeMd = entries.find(
      (e) => !e.isDir && /^claude\.md$/i.test(e.name),
    );
    setClaudeMdPath(claudeMd ? claudeMd.path : null);
  }, [workspace]);

                                                                               
                                                                                
  const reloadDir = useCallback(async (dir: string) => {
    const reloadScope = editorScopeRef.current;
    const reloadScopeGeneration = editorScopeGenerationRef.current;
    const reloadWorkspace = workspaceRef.current;
    if (!isPathInsideWorkspace(dir, reloadWorkspace)) return;
    const generation = (dirRefreshGenerationRef.current.get(dir) || 0) + 1;
    dirRefreshGenerationRef.current.set(dir, generation);
    const list = await window.api.workspace.listDir(dir, { showHidden: showHiddenRef.current });
    if (
      editorScopeRef.current !== reloadScope
      || editorScopeGenerationRef.current !== reloadScopeGeneration
      || workspaceRef.current !== reloadWorkspace
      || !isPathInsideWorkspace(dir, workspaceRef.current)
      || dirRefreshGenerationRef.current.get(dir) !== generation
    ) return;
    setChildren((c) => ({ ...c, [dir]: list }));
  }, []);

  useEffect(() => {
    refreshRoot();
    setExpanded({});
    setChildren({});
  }, [workspace, refreshRoot]);

  useEffect(() => {
    let disposed = false;
    const off = window.api.workspace.onFileEdit((info: FileEditInfo) => {
      const eventScope = editorScopeRef.current;
      const eventScopeGeneration = editorScopeGenerationRef.current;
      const eventWorkspace = workspaceRef.current;
      if (!isPathInsideWorkspace(info.path, eventWorkspace)) return;
                                                                                        
                                                                               
      if (isMediaPath(info.path)) { setMediaVersions((m) => ({ ...m, [info.path]: (m[info.path] || 0) + 1 })); return; }
      void (async () => {
        const fullAfter = info.afterTruncated
          ? (await window.api.workspace.readFile(info.path)) ?? info.after
          : info.after;
        if (
          disposed
          || editorScopeRef.current !== eventScope
          || editorScopeGenerationRef.current !== eventScopeGeneration
          || workspaceRef.current !== eventWorkspace
          || !isPathInsideWorkspace(info.path, workspaceRef.current)
        ) return;
        const afterTruncated = fullAfter === info.after ? info.afterTruncated : false;
        const id = `${info.path}-${info.ts}`;
        const ranges = info.ranges;
        const firstLine = ranges[0]?.start || 1;
        const preview = info.newString
          ? info.newString.split('\n')[0].slice(0, 80)
          : fullAfter.split('\n').slice(firstLine - 1, firstLine + 2).join(' ').slice(0, 80);
        setRecentEdits((cur) =>
          [{
            id,
            path: info.path,
            kind: info.kind,
            ranges,
            before: info.before ?? '',
            after: fullAfter,
            beforeTruncated: info.beforeTruncated,
            afterTruncated,
            beforeFullSize: info.beforeFullSize,
            afterFullSize: info.afterFullSize,
            preview,
            ts: info.ts,
          }, ...cur].slice(0, 30),
        );
        setTabs((cur) => {
          const idx = cur.findIndex((t) => t.path === info.path);
          if (idx === -1) {
            const next: OpenTab = { path: info.path, content: fullAfter, dirty: false, lastEdited: info.ts };
            return [...cur, next];
          }
          return cur.map((t, i) => {
            if (i !== idx) return t;
                                                                                   
                                                                                    
                                                                                    
                                                                                 
                                                                                      
                                                                                      
            if (t.dirty) return t;
            return { ...t, content: fullAfter, dirty: false, lastEdited: info.ts };
          });
        });
                                                                                
                                                                                     
                                                                                    
                                                                                    
        const keptOperatorEdits = openTabsRef.current.some((t) => t.path === info.path && t.dirty);
        if (!keptOperatorEdits) {
          setActiveTab(info.path);
                                                                                
          setLiveEditPath(info.path);
          if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
          liveTimerRef.current = setTimeout(() => {
            if (
              editorScopeRef.current === eventScope
              && editorScopeGenerationRef.current === eventScopeGeneration
            ) setLiveEditPath(null);
          }, 2000);
          if (editFollowTimerRef.current) clearTimeout(editFollowTimerRef.current);
          editFollowTimerRef.current = setTimeout(() => {
            if (
              editorScopeRef.current === eventScope
              && editorScopeGenerationRef.current === eventScopeGeneration
              && workspaceRef.current === eventWorkspace
              && activeTabRef.current === info.path
            ) applyEditDecorations(ranges);
          }, 80);
        }
      })();
    });
    return () => {
      disposed = true;
      off();
    };
  }, []);

  function applyEditDecorations(ranges: Array<{ start: number; end: number }>) {
    const ed = editorRef.current;
    const monaco = monacoRef.current;
    if (!ed || !monaco) return;
    const decos = ranges.map((r) => ({
      range: new monaco.Range(r.start, 1, r.end, 1),
      options: {
        isWholeLine: true,
        className: 'agent-edit-line',
        glyphMarginClassName: 'agent-edit-glyph',
        glyphMarginHoverMessage: { value: 'Edited by agent' },
        overviewRuler: { color: '#cc785c', position: monaco.editor.OverviewRulerLane.Left },
      },
    }));
    if (!decorationCollectionRef.current) {
      decorationCollectionRef.current = ed.createDecorationsCollection(decos);
    } else {
      decorationCollectionRef.current.set(decos);
    }
    if (ranges[0]) ed.revealLineInCenter(ranges[0].start);
    if (decorationTimerRef.current) clearTimeout(decorationTimerRef.current);
    decorationTimerRef.current = setTimeout(() => {
      if (decorationCollectionRef.current) {
        decorationCollectionRef.current.clear();
      }
    }, 4000);
  }

  async function pickWorkspace() {
    const pickScope = editorScopeRef.current;
    const pickScopeGeneration = editorScopeGenerationRef.current;
    const pickSessionId = session?.id;
    const dir = await window.api.workspace.pick();
    if (
      !dir
      || !pickSessionId
      || editorScopeRef.current !== pickScope
      || editorScopeGenerationRef.current !== pickScopeGeneration
    ) return;
    if (useSessions.getState().activeId !== pickSessionId) return;
    updateSession(pickSessionId, { workspaceDir: dir });
  }

  async function clearWorkspace() {
    if (!session) return;
    updateSession(session.id, { workspaceDir: null });
    setTabs([]);
    setActiveTab(null);
  }

  async function toggleDir(entry: DirEntry) {
    const toggleScope = editorScopeRef.current;
    const toggleScopeGeneration = editorScopeGenerationRef.current;
    const toggleWorkspace = workspaceRef.current;
    if (!isPathInsideWorkspace(entry.path, toggleWorkspace)) return;
    const isOpen = expanded[entry.path];
    if (isOpen) {
      setExpanded((c) => ({ ...c, [entry.path]: false }));
      return;
    }
    if (!children[entry.path]) {
      const list = await window.api.workspace.listDir(entry.path, { showHidden: showHiddenRef.current });
      if (
        editorScopeRef.current !== toggleScope
        || editorScopeGenerationRef.current !== toggleScopeGeneration
        || workspaceRef.current !== toggleWorkspace
        || !isPathInsideWorkspace(entry.path, workspaceRef.current)
      ) return;
      setChildren((c) => ({ ...c, [entry.path]: list }));
    }
    if (
      editorScopeRef.current !== toggleScope
      || editorScopeGenerationRef.current !== toggleScopeGeneration
      || workspaceRef.current !== toggleWorkspace
    ) return;
    setExpanded((c) => ({ ...c, [entry.path]: true }));
  }

                                                                        
                                                                       
  const toggleShowHidden = useCallback(() => {
    setShowHidden((prev) => {
      const next = !prev;
      showHiddenRef.current = next;
      try {
        localStorage.setItem('apex.files.showHidden', next ? '1' : '0');
      } catch {}
                                                                               
      refreshRoot();
      Object.keys(expanded).forEach((dir) => {
        if (expanded[dir]) void reloadDir(dir);
      });
      return next;
    });
  }, [expanded, refreshRoot, reloadDir]);

                                                                          
                                                                     
                                                                            
                                                                             
                                                                              
                                                                      
                                                                       
                                                                               
                                                                         
                               
  useEffect(() => {
    function onOpenFile(e: Event) {
      const detail = (e as CustomEvent<unknown>).detail;
      let p: string | undefined;
      let sessionId: string | undefined;
      if (typeof detail === 'string') {
        p = detail;
      } else if (detail && typeof detail === 'object') {
        p = (detail as { path?: string }).path;
        sessionId = (detail as { sessionId?: string }).sessionId;
      }
      if (!p) return;
      if (sessionId && sessionId !== activeSessionIdRef.current) return;
      openFile(p);
    }
    window.addEventListener('cab:agent-open-file', onOpenFile as any);
    return () => window.removeEventListener('cab:agent-open-file', onOpenFile as any);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

                                                                             
  useEffect(() => {
    function onFocusEditor() {
      try { editorRef.current?.focus(); } catch {}
    }
    window.addEventListener('cab:focus-editor', onFocusEditor);
    return () => window.removeEventListener('cab:focus-editor', onFocusEditor);
  }, []);

  const openFile = useCallback(async (p: string) => {
    if (!p) return;
    const openScope = editorScopeRef.current;
    const openScopeGeneration = editorScopeGenerationRef.current;
    if (!isPathInsideWorkspace(p, workspaceRef.current)) return;
                                                                                
                                                                          
    if (openPathsRef.current.has(p)) {
      setActiveTab(p);
      return;
    }
                                                                                     
    if (inFlightRef.current.has(p)) {
      setActiveTab(p);
      return;
    }
    inFlightRef.current.add(p);
    openPathsRef.current.add(p);
                                                                             
                                                                   
    const media = isMediaPath(p);
    setTabs((cur) =>
      cur.some((t) => t.path === p) ? cur : [...cur, { path: p, content: '', dirty: false, loading: !media, error: null }],
    );
    setActiveTab(p);
                                                                                            
                                                                                             
    if (media) { inFlightRef.current.delete(p); return; }
    try {
      const content = (await window.api.workspace.readFile(p)) ?? '';
      if (
        editorScopeRef.current !== openScope
        || editorScopeGenerationRef.current !== openScopeGeneration
        || !isPathInsideWorkspace(p, workspaceRef.current)
      ) return;
      setTabs((cur) =>
        cur.map((t) => (t.path === p ? { ...t, content, loading: false, error: null } : t)),
      );
    } catch (err) {
      if (
        editorScopeRef.current !== openScope
        || editorScopeGenerationRef.current !== openScopeGeneration
        || !isPathInsideWorkspace(p, workspaceRef.current)
      ) return;
      const raw = err instanceof Error ? err.message : String(err);
                                                                    
      const msg = raw.replace(/^Error:\s*/i, '').trim() || 'Failed to read file';
      setTabs((cur) =>
        cur.map((t) => (t.path === p ? { ...t, loading: false, error: msg } : t)),
      );
    } finally {
      if (editorScopeGenerationRef.current === openScopeGeneration) inFlightRef.current.delete(p);
    }
  }, []);

                                                                                
  const jumpToLine = useCallback((line: number) => {
    try {
      const ed = editorRef.current;
      if (!ed || !line) return;
      ed.revealLineInCenter(line);
      ed.setPosition({ lineNumber: line, column: 1 });
      ed.focus();
    } catch {}
  }, []);

                                                                              
  const openFinder = useCallback(
    (mode: 'files' | 'search') => {
      if (!workspace) return;
      const finderScope = editorScopeRef.current;
      const finderWorkspace = workspace;
      setFinderMode(mode);
      setFinderOpen(true);
      setFinderSel(0);
      setFinderQuery('');
      setSearchResults([]);
      setSearchTruncated(false);
      setSearchError(null);
                                                                    
      if (allFiles.length === 0 && !filesLoading) {
        const generation = ++finderWalkGenerationRef.current;
        setFilesLoading(true);
        void (async () => {
          try {
            const files = await window.api.workspace.walkFiles(finderWorkspace, { max: 8000 });
            if (
              editorScopeRef.current !== finderScope
              || workspaceRef.current !== finderWorkspace
              || finderWalkGenerationRef.current !== generation
            ) return;
            setAllFiles(files);
          } catch {
            if (editorScopeRef.current === finderScope && finderWalkGenerationRef.current === generation) {
              setAllFiles([]);
            }
          } finally {
            if (editorScopeRef.current === finderScope && finderWalkGenerationRef.current === generation) {
              setFilesLoading(false);
            }
          }
        })();
      }
    },
    [workspace, allFiles.length, filesLoading],
  );

  const closeFinder = useCallback(() => {
    finderWalkGenerationRef.current += 1;
    finderSearchGenerationRef.current += 1;
    setFinderOpen(false);
    setFinderQuery('');
    setSearchResults([]);
    setSearchTruncated(false);
    setSearchError(null);
    setAllFiles([]);
    setFinderSel(0);
  }, []);

  const runSearch = useCallback(async () => {
    if (!workspace) return;
    const searchScope = editorScopeRef.current;
    const searchWorkspace = workspace;
    const generation = ++finderSearchGenerationRef.current;
    const q = finderQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearchTruncated(false);
      setSearchError(null);
      return;
    }
    setSearchBusy(true);
    setSearchError(null);
    try {
      const res = await window.api.workspace.searchInFiles(searchWorkspace, q, {
        regex: searchRegex,
        caseSensitive: searchCase,
        wholeWord: searchWhole,
        maxResults: 400,
      });
      if (
        editorScopeRef.current !== searchScope
        || workspaceRef.current !== searchWorkspace
        || finderSearchGenerationRef.current !== generation
      ) return;
      setSearchResults(res.matches || []);
      setSearchTruncated(!!res.truncated);
      setSearchError(res.error || null);
      setFinderSel(0);
    } catch (err) {
      if (
        editorScopeRef.current !== searchScope
        || workspaceRef.current !== searchWorkspace
        || finderSearchGenerationRef.current !== generation
      ) return;
      const msg = err instanceof Error ? err.message.replace(/^Error:\s*/i, '') : String(err);
      setSearchResults([]);
      setSearchTruncated(false);
      setSearchError(msg || 'Search failed');
    } finally {
      if (editorScopeRef.current === searchScope && finderSearchGenerationRef.current === generation) {
        setSearchBusy(false);
      }
    }
  }, [workspace, finderQuery, searchRegex, searchCase, searchWhole]);

                                                                             
                                                                           
  useEffect(() => {
    if (!finderOpen || finderMode !== 'search') return;
    if (!finderQuery.trim()) return;
    void runSearch();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchCase, searchRegex, searchWhole]);

                                           
  useEffect(() => {
    if (finderOpen) {
      const id = setTimeout(() => finderInputRef.current?.focus(), 0);
      return () => clearTimeout(id);
    }
  }, [finderOpen]);

                                                                
  useEffect(() => {
    if (!finderOpen) return;
    function onDown(e: MouseEvent) {
      if (finderRef.current && !finderRef.current.contains(e.target as Node)) {
        closeFinder();
      }
    }
    function onEsc(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeFinder();
      }
    }
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onEsc, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, [finderOpen, closeFinder]);

                                                                                  
                                                                  
  const fileResults: WalkFile[] = (() => {
    if (finderMode !== 'files') return [];
    const q = finderQuery.trim();
    const scored: Array<{ f: WalkFile; s: number }> = [];
    for (const f of allFiles) {
      const s = fuzzyScore(q, f.rel);
      if (s !== null) scored.push({ f, s });
    }
    scored.sort((a, b) => a.s - b.s || a.f.rel.length - b.f.rel.length);
    return scored.slice(0, 50).map((x) => x.f);
  })();

                                                                         
  const groupedSearch: Array<{ rel: string; path: string; matches: SearchMatch[] }> = (() => {
    if (finderMode !== 'search') return [];
    const order: string[] = [];
    const byPath = new Map<string, { rel: string; path: string; matches: SearchMatch[] }>();
    for (const m of searchResults) {
      let g = byPath.get(m.path);
      if (!g) {
        g = { rel: m.rel, path: m.path, matches: [] };
        byPath.set(m.path, g);
        order.push(m.path);
      }
      g.matches.push(m);
    }
    return order.map((p) => byPath.get(p)!);
  })();

  function openSearchMatch(m: SearchMatch) {
    const matchScope = editorScopeRef.current;
    const matchScopeGeneration = editorScopeGenerationRef.current;
    const matchWorkspace = workspaceRef.current;
    void openFile(m.path).then(() => {
                                                                        
      safeTimeout(() => {
        if (
          editorScopeRef.current === matchScope
          && editorScopeGenerationRef.current === matchScopeGeneration
          && workspaceRef.current === matchWorkspace
          && activeTabRef.current === m.path
        ) jumpToLine(m.line);
      }, 220);
    });
  }

                                          
  function onFinderKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') {
      e.preventDefault();
      closeFinder();
      return;
    }
    if (finderMode === 'files') {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setFinderSel((s) => Math.min(s + 1, Math.max(0, fileResults.length - 1)));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setFinderSel((s) => Math.max(0, s - 1));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const f = fileResults[finderSel];
        if (f) {
          void openFile(f.path);
          closeFinder();
        }
      }
    } else {
      if (e.key === 'Enter') {
        e.preventDefault();
        void runSearch();
      }
    }
  }

  async function newFile() {
    const createScope = editorScopeRef.current;
    const createScopeGeneration = editorScopeGenerationRef.current;
    const createWorkspace = workspace;
    if (!createWorkspace || workspaceRef.current !== createWorkspace) return;
    const name = await askPrompt('File name (relative to workspace root)', {
      title: 'New file',
      placeholder: 'src/new.ts',
      okLabel: 'Create',
    });
    if (!name || !name.trim()) return;
    if (
      editorScopeRef.current !== createScope
      || editorScopeGenerationRef.current !== createScopeGeneration
      || workspaceRef.current !== createWorkspace
    ) return;
    const created = await window.api.workspace.newFile(createWorkspace, name.trim());
    if (
      editorScopeRef.current !== createScope
      || editorScopeGenerationRef.current !== createScopeGeneration
      || workspaceRef.current !== createWorkspace
      || !isPathInsideWorkspace(created, createWorkspace)
    ) return;
    await refreshRoot();
    if (
      editorScopeRef.current !== createScope
      || editorScopeGenerationRef.current !== createScopeGeneration
      || workspaceRef.current !== createWorkspace
    ) return;
    void openFile(created);
  }

  async function save() {
    if (!activeTab) return;
    if (editorScopeRef.current !== editorScopeKey || !isPathInsideWorkspace(activeTab, workspace)) return;
    const tab = tabs.find((t) => t.path === activeTab);
    if (!tab) return;
    const saveScope = editorScopeRef.current;
    const saveScopeGeneration = editorScopeGenerationRef.current;
    const savePath = tab.path;
    const savedContent = tab.content;
    setMutationError(null);
    const writeConfirmed = await window.api.workspace.writeFile(savePath, savedContent).catch((error) => {
      if (
        editorScopeRef.current === saveScope
        && editorScopeGenerationRef.current === saveScopeGeneration
      ) {
        setMutationError(`Could not save ${basename(savePath)}: ${error instanceof Error ? error.message : String(error)}`);
      }
      return null;
    });
    if (writeConfirmed === null) return;
    if (!writeConfirmed) {
      if (
        editorScopeRef.current === saveScope
        && editorScopeGenerationRef.current === saveScopeGeneration
      ) {
        setMutationError(`Could not save ${basename(savePath)}: Apex did not confirm the write.`);
      }
      return;
    }
    if (
      editorScopeRef.current !== saveScope
      || editorScopeGenerationRef.current !== saveScopeGeneration
    ) return;
                                                                           
                                                                          
    setTabs((cur) => cur.map((t) => (
      t.path === savePath && t.content === savedContent ? { ...t, dirty: false } : t
    )));
    setSavedFlash(true);
    safeTimeout(() => setSavedFlash(false), 1200);
  }
  saveRef.current = save;

  async function deleteFile(p: string) {
    const deleteScope = editorScopeRef.current;
    const deleteScopeGeneration = editorScopeGenerationRef.current;
    const deleteWorkspace = workspaceRef.current;
    if (!isPathInsideWorkspace(p, deleteWorkspace)) return;
    const ok = await askConfirm(`Delete ${basename(p)}? This can't be undone.`, {
      okLabel: 'Delete',
      cancelLabel: 'Keep',
      danger: true,
    });
    if (!ok) return;
    if (
      editorScopeRef.current !== deleteScope
      || editorScopeGenerationRef.current !== deleteScopeGeneration
      || workspaceRef.current !== deleteWorkspace
      || !isPathInsideWorkspace(p, workspaceRef.current)
    ) return;
    setMutationError(null);
    const deleteConfirmed = await window.api.workspace.delete(p).catch((error) => {
      if (
        editorScopeRef.current === deleteScope
        && editorScopeGenerationRef.current === deleteScopeGeneration
        && workspaceRef.current === deleteWorkspace
      ) {
        setMutationError(`Could not delete ${basename(p)}: ${error instanceof Error ? error.message : String(error)}`);
      }
      return null;
    });
    if (deleteConfirmed === null) return;
    if (!deleteConfirmed) {
      if (
        editorScopeRef.current === deleteScope
        && editorScopeGenerationRef.current === deleteScopeGeneration
        && workspaceRef.current === deleteWorkspace
      ) {
        setMutationError(`Could not delete ${basename(p)}: Apex did not confirm the deletion.`);
      }
      return;
    }
    if (
      editorScopeRef.current !== deleteScope
      || editorScopeGenerationRef.current !== deleteScopeGeneration
      || workspaceRef.current !== deleteWorkspace
    ) return;
    setTabs((c) => c.filter((t) => t.path !== p));
    if (activeTabRef.current === p) setActiveTab(null);
    try {
      await refreshRoot();
    } catch (error) {
      if (
        editorScopeRef.current === deleteScope
        && editorScopeGenerationRef.current === deleteScopeGeneration
        && workspaceRef.current === deleteWorkspace
      ) {
        setMutationError(`Deleted ${basename(p)}, but could not refresh the file tree: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
  }

  // Parent dir of a path                                                      
  function parentDir(p: string): string {
    const idx = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return idx > 0 ? p.slice(0, idx) : workspace || p;
  }

  async function refreshAfterMutation(
    dir: string,
    mutationScope: string,
    mutationScopeGeneration: number,
    mutationWorkspace: string,
  ) {
    if (
      editorScopeRef.current !== mutationScope
      || editorScopeGenerationRef.current !== mutationScopeGeneration
      || workspaceRef.current !== mutationWorkspace
      || !isPathInsideWorkspace(dir, mutationWorkspace)
    ) return;
    if (dir === mutationWorkspace) {
      await refreshRoot();
    } else if (expanded[dir] || children[dir]) {
      await reloadDir(dir);
    } else {
      await refreshRoot();
    }
  }

  async function renameEntry(p: string) {
    const renameScope = editorScopeRef.current;
    const renameScopeGeneration = editorScopeGenerationRef.current;
    const renameWorkspace = workspaceRef.current;
    if (!renameWorkspace || !isPathInsideWorkspace(p, renameWorkspace)) return;
    const name = await askPrompt(`Rename ${basename(p)}`, {
      title: 'Rename',
      defaultValue: basename(p),
      okLabel: 'Rename',
    });
    if (!name || !name.trim() || name.trim() === basename(p)) return;
    if (
      editorScopeRef.current !== renameScope
      || editorScopeGenerationRef.current !== renameScopeGeneration
      || workspaceRef.current !== renameWorkspace
      || !isPathInsideWorkspace(p, workspaceRef.current)
    ) return;
    try {
      const newPath = await window.api.workspace.rename(p, name.trim());
      if (
        editorScopeRef.current !== renameScope
        || editorScopeGenerationRef.current !== renameScopeGeneration
        || workspaceRef.current !== renameWorkspace
        || !isPathInsideWorkspace(newPath, renameWorkspace)
      ) return;
                                               
      setTabs((cur) => cur.map((t) => (t.path === p ? { ...t, path: newPath } : t)));
      if (activeTabRef.current === p) setActiveTab(newPath);
      openPathsRef.current.delete(p);
      openPathsRef.current.add(newPath);
      await refreshAfterMutation(parentDir(p), renameScope, renameScopeGeneration, renameWorkspace);
    } catch (err) {
      const msg = err instanceof Error ? err.message.replace(/^Error:\s*/i, '') : String(err);
      await askConfirm(`Couldn't rename: ${msg}`, { okLabel: 'OK', cancelLabel: 'OK' });
    }
  }

  async function newFileInDir(dir: string) {
    const createScope = editorScopeRef.current;
    const createScopeGeneration = editorScopeGenerationRef.current;
    const createWorkspace = workspaceRef.current;
    if (!createWorkspace || !isPathInsideWorkspace(dir, createWorkspace)) return;
    const name = await askPrompt('New file name', {
      title: 'New file',
      placeholder: 'new.ts',
      okLabel: 'Create',
    });
    if (!name || !name.trim()) return;
    if (
      editorScopeRef.current !== createScope
      || editorScopeGenerationRef.current !== createScopeGeneration
      || workspaceRef.current !== createWorkspace
      || !isPathInsideWorkspace(dir, workspaceRef.current)
    ) return;
    try {
      const created = await window.api.workspace.newFile(dir, name.trim());
      if (
        editorScopeRef.current !== createScope
        || editorScopeGenerationRef.current !== createScopeGeneration
        || workspaceRef.current !== createWorkspace
        || !isPathInsideWorkspace(created, createWorkspace)
      ) return;
      setExpanded((c) => ({ ...c, [dir]: true }));
      await refreshAfterMutation(dir, createScope, createScopeGeneration, createWorkspace);
      if (
        editorScopeRef.current !== createScope
        || editorScopeGenerationRef.current !== createScopeGeneration
        || workspaceRef.current !== createWorkspace
      ) return;
      void openFile(created);
    } catch (err) {
      const msg = err instanceof Error ? err.message.replace(/^Error:\s*/i, '') : String(err);
      await askConfirm(`Couldn't create file: ${msg}`, { okLabel: 'OK', cancelLabel: 'OK' });
    }
  }

  async function copyToClipboard(text: string) {
    try {
      await window.api.clipboard.writeText(text);
    } catch {}
  }

  async function revealInExplorer(p: string) {
    if (!isPathInsideWorkspace(p, workspaceRef.current)) return;
    try {
      await window.api.workspace.revealItem(p);
    } catch {}
  }

  async function openDirInExplorer(p: string) {
    if (!isPathInsideWorkspace(p, workspaceRef.current)) return;
    try {
      await window.api.workspace.openInExplorer(p);
    } catch {}
  }

  async function closeTab(p: string) {
    const closeScope = editorScopeRef.current;
    const closeScopeGeneration = editorScopeGenerationRef.current;
                                                                                
                                                                                  
                                                                                 
                                                                                 
                                                       
    const t = tabs.find((x) => x.path === p);
    if (t?.dirty) {
      const name = p.split(/[\\/]/).pop() || p;
      const ok = await askConfirm(`Discard unsaved changes to "${name}"?`, { okLabel: 'Discard', danger: true });
      if (!ok) return;
    }
    if (
      editorScopeRef.current !== closeScope
      || editorScopeGenerationRef.current !== closeScopeGeneration
      || !isPathInsideWorkspace(p, workspaceRef.current)
    ) return;
    setTabs((c) => c.filter((t) => t.path !== p));
    if (activeTabRef.current === p) {
      const remaining = openTabsRef.current.filter((t) => t.path !== p);
      setActiveTab(remaining[remaining.length - 1]?.path || null);
    }
  }

  const activeTabObj = tabs.find((t) => t.path === activeTab);
  const activeContent = activeTabObj?.content || '';
  const activeDirty = activeTabObj?.dirty || false;
  const activeLoading = activeTabObj?.loading || false;
  const activeError = activeTabObj?.error || null;

                                                                              
                                                                              
                                                  
  function onPaneKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'p' || e.key === 'P')) {
      if (!workspace) return;
      e.preventDefault();
      e.stopPropagation();
      openFinder('files');
    }
  }

  return (
    <div
      ref={paneRootRef}
      onKeyDown={onPaneKeyDown}
      className="flex flex-col h-full bg-bg-panel shadow-e2 rounded-lg overflow-hidden relative"
    >
      <div className="chrome-bar h-10 flex items-center gap-1 px-3 border-b border-border-subtle">
        <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.11em] text-text-muted font-bold px-1">
          <FileCode size={12} />
          Code
        </div>
        <div className="w-px h-[18px] bg-border-subtle mx-1" />
        {workspace ? (
          <>
            <div className="flex-1 flex items-center gap-1.5 overflow-x-auto">
              <span className="text-[10.5px] font-mono text-text-tertiary truncate max-w-64" title={workspace}>
                {workspace}
              </span>
              {claudeMdPath && (
                <button
                  onClick={() => openFile(claudeMdPath)}
                  title="Open CLAUDE.md (workspace memory)"
                  className="text-[10px] px-2 py-0.5 rounded-md bg-accent-soft shadow-[inset_0_0_0_1px_var(--cd-acring)] text-accent hover:brightness-110 transition font-mono"
                >
                  📌 CLAUDE.md
                </button>
              )}
            </div>
            <div ref={panelMenuRef} className="relative">
              <button
                onClick={() => setPanelMenuOpen((v) => !v)}
                className={`p-1 rounded transition ${
                  panelMenuOpen ? 'bg-bg-elevated text-accent' : 'hover:bg-bg-hover text-text-secondary'
                }`}
                title="View options"
              >
                <SlidersHorizontal size={11} />
              </button>
              {panelMenuOpen && (
                <div className="absolute right-0 top-full mt-1 z-30 w-52 rounded-lg bg-bg-overlay border border-border shadow-e3 py-1 animate-fade-in">
                  <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-text-muted font-semibold">
                    Panels
                  </div>
                  <PanelToggle label="File tree" on={showTree} onClick={() => setShowTree((v) => !v)} />
                  <PanelToggle label="Tabs bar" on={showTabs} onClick={() => setShowTabs((v) => !v)} />
                  <PanelToggle
                    label="Activity ribbon"
                    on={showActivity}
                    onClick={() => setShowActivity((v) => !v)}
                  />
                  <div className="my-1 h-px bg-border-subtle mx-2" />
                  <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-text-muted font-semibold">
                    Editor
                  </div>
                  <PanelToggle label="Minimap" on={showMinimap} onClick={() => setShowMinimap((v) => !v)} />
                  <PanelToggle
                    label="Word wrap"
                    on={showWordWrap}
                    onClick={() => setShowWordWrap((v) => !v)}
                  />
                  <div className="my-1 h-px bg-border-subtle mx-2" />
                  <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-text-muted font-semibold">
                    Workspace
                  </div>
                  <MenuAction
                    icon={<RefreshCw size={11} className="text-text-muted" />}
                    label="Refresh tree"
                    onClick={() => {
                      refreshRoot();
                      setPanelMenuOpen(false);
                    }}
                  />
                  <MenuAction
                    icon={<XIcon size={11} className="text-text-muted" />}
                    label="Close workspace"
                    onClick={() => {
                      clearWorkspace();
                      setPanelMenuOpen(false);
                    }}
                  />
                </div>
              )}
            </div>
            <button
              onClick={() => openFinder('files')}
              className={`p-1 rounded transition ${
                finderOpen && finderMode === 'files'
                  ? 'bg-bg-elevated text-accent'
                  : 'hover:bg-bg-hover text-text-secondary'
              }`}
              title="Find file (Ctrl+P)"
            >
              <Search size={12} />
            </button>
            <button
              onClick={() => openFinder('search')}
              className={`p-1 rounded transition ${
                finderOpen && finderMode === 'search'
                  ? 'bg-bg-elevated text-accent'
                  : 'hover:bg-bg-hover text-text-secondary'
              }`}
              title="Search in files"
            >
              <FileSearch size={12} />
            </button>
            <button
              onClick={toggleShowHidden}
              className={`p-1 rounded transition ${
                showHidden ? 'bg-bg-elevated text-accent' : 'hover:bg-bg-hover text-text-secondary'
              }`}
              title={showHidden ? 'Hide hidden files' : 'Show hidden files'}
              aria-pressed={showHidden}
            >
              {showHidden ? <Eye size={12} /> : <EyeOff size={12} />}
            </button>
            {isMarkdownPath(activeTab) && activeTab && (
              <button
                onClick={() => setMdPreview((m) => ({ ...m, [activeTab]: !m[activeTab] }))}
                className={`p-1 rounded transition ${
                  mdPreview[activeTab] ? 'bg-bg-elevated text-accent' : 'hover:bg-bg-hover text-text-secondary'
                }`}
                title={mdPreview[activeTab] ? 'Show source' : 'Preview markdown'}
                aria-pressed={!!mdPreview[activeTab]}
              >
                {mdPreview[activeTab] ? <Code2 size={12} /> : <FileText size={12} />}
              </button>
            )}
            <button
              onClick={newFile}
              className="p-1 rounded hover:bg-bg-hover text-text-secondary"
              title="New file"
            >
              <FilePlus size={12} />
            </button>
            <button
              onClick={save}
              disabled={!activeTab || (!activeDirty && !savedFlash)}
              className={`p-1 rounded transition ${
                savedFlash ? 'text-success' : activeDirty ? 'text-accent hover:bg-bg-hover' : 'text-text-muted opacity-40'
              }`}
              title="Save (Ctrl+S)"
            >
              {savedFlash ? <Check size={12} /> : <Save size={12} />}
            </button>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-end gap-1">
            <button
              onClick={pickWorkspace}
              className="h-7 px-3 rounded-lg text-[12px] flex items-center gap-1.5 bg-accent hover:bg-accent-hover text-accent-foreground font-bold shadow-[var(--cd-acsh)] hover:shadow-[var(--cd-acshh)] hover:-translate-y-px transition"
            >
              <FolderOpen size={11} />
              Open folder
            </button>
          </div>
        )}
      </div>

      {finderOpen && workspace && (
        <div
          ref={finderRef}
          className="absolute z-40 top-9 left-1/2 -translate-x-1/2 w-[min(560px,92%)] rounded-lg bg-bg-overlay border border-border shadow-e3 overflow-hidden animate-fade-in"
        >
          {               }
          <div className="flex items-center gap-0.5 px-1.5 pt-1.5">
            <button
              onClick={() => {
                setFinderMode('files');
                setFinderSel(0);
                finderInputRef.current?.focus();
              }}
              className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 transition ${
                finderMode === 'files'
                  ? 'bg-accent-soft text-accent'
                  : 'text-text-secondary hover:bg-bg-hover'
              }`}
            >
              <Search size={11} />
              Files
            </button>
            <button
              onClick={() => {
                setFinderMode('search');
                setFinderSel(0);
                finderInputRef.current?.focus();
              }}
              className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 transition ${
                finderMode === 'search'
                  ? 'bg-accent-soft text-accent'
                  : 'text-text-secondary hover:bg-bg-hover'
              }`}
            >
              <FileSearch size={11} />
              Search
            </button>
            <div className="flex-1" />
            <button
              onClick={closeFinder}
              className="p-1 rounded hover:bg-bg-hover text-text-muted"
              title="Close (Esc)"
              aria-label="Close finder"
            >
              <XIcon size={12} />
            </button>
          </div>

          {               }
          <div className="flex items-center gap-2 px-2.5 py-2 border-b border-border-subtle">
            {finderMode === 'files' ? (
              <Search size={13} className="text-text-muted shrink-0" />
            ) : (
              <FileSearch size={13} className="text-text-muted shrink-0" />
            )}
            <input
              ref={finderInputRef}
              value={finderQuery}
              onChange={(e) => {
                setFinderQuery(e.target.value);
                setFinderSel(0);
              }}
              onKeyDown={onFinderKeyDown}
              placeholder={finderMode === 'files' ? 'Find file by name…' : 'Search in files… (Enter)'}
              className="flex-1 bg-transparent outline-none text-sm text-text-primary placeholder:text-text-muted"
              spellCheck={false}
            />
            {finderMode === 'search' && (
              <div className="flex items-center gap-0.5 shrink-0">
                <FinderFlag
                  label="Aa"
                  title="Match case"
                  on={searchCase}
                  onClick={() => setSearchCase((v) => !v)}
                />
                <FinderFlag
                  label=".*"
                  title="Use regular expression"
                  on={searchRegex}
                  onClick={() => setSearchRegex((v) => !v)}
                />
                <FinderFlag
                  label="W"
                  title="Whole word"
                  on={searchWhole}
                  onClick={() => setSearchWhole((v) => !v)}
                />
              </div>
            )}
          </div>

          {             }
          <div className="max-h-[50vh] overflow-y-auto py-1 text-xs">
            {finderMode === 'files' ? (
              filesLoading ? (
                <div className="px-3 py-3 flex items-center gap-2 text-text-muted">
                  <Loader2 size={13} className="animate-spin text-accent" />
                  Indexing files…
                </div>
              ) : fileResults.length === 0 ? (
                <div className="px-3 py-3 text-text-muted">
                  {finderQuery.trim() ? 'No matching files' : 'No files in workspace'}
                </div>
              ) : (
                fileResults.map((f, i) => {
                  const dir = f.rel.slice(0, Math.max(0, f.rel.length - f.name.length)).replace(/[/\\]$/, '');
                  const sel = i === finderSel;
                  return (
                    <button
                      key={f.path}
                      onMouseEnter={() => setFinderSel(i)}
                      onClick={() => {
                        void openFile(f.path);
                        closeFinder();
                      }}
                      className={`w-full flex items-center gap-2 px-3 py-1 text-left transition ${
                        sel ? 'bg-accent-soft text-accent' : 'text-text-secondary hover:bg-bg-hover'
                      }`}
                      title={f.path}
                    >
                      <FileCode size={11} className="shrink-0 text-text-tertiary" />
                      <span className="font-medium truncate">{f.name}</span>
                      {dir && <span className="text-text-muted truncate text-[10px] font-mono">{dir}</span>}
                    </button>
                  );
                })
              )
            ) : (
              <>
                {searchBusy && (
                  <div className="px-3 py-3 flex items-center gap-2 text-text-muted">
                    <Loader2 size={13} className="animate-spin text-accent" />
                    Searching…
                  </div>
                )}
                {searchError && (
                  <div className="mx-2 my-1 px-2 py-1.5 rounded bg-danger/10 border border-danger/30 text-danger text-[11px] flex items-start gap-1.5">
                    <AlertTriangle size={12} className="shrink-0 mt-0.5" />
                    <span className="break-words">{searchError}</span>
                  </div>
                )}
                {!searchBusy && !searchError && searchResults.length === 0 && (
                  <div className="px-3 py-3 text-text-muted">
                    {finderQuery.trim() ? 'No matches' : 'Type a query, then Enter'}
                  </div>
                )}
                {!searchBusy && searchResults.length > 0 && (
                  <>
                    <div className="px-3 py-1 text-[10px] text-text-muted">
                      {searchResults.length} result{searchResults.length === 1 ? '' : 's'}
                      {searchTruncated && <span className="text-accent"> · truncated (refine query)</span>}
                    </div>
                    {groupedSearch.map((g) => (
                      <div key={g.path} className="mb-0.5">
                        <div
                          className="px-3 py-0.5 text-[10px] font-mono text-text-tertiary truncate"
                          title={g.path}
                        >
                          {g.rel}
                        </div>
                        {g.matches.map((m, mi) => (
                          <button
                            key={`${g.path}:${m.line}:${mi}`}
                            onClick={() => {
                              openSearchMatch(m);
                              closeFinder();
                            }}
                            className="w-full flex items-baseline gap-2 px-3 py-0.5 text-left hover:bg-bg-hover transition"
                          >
                            <span className="shrink-0 text-text-muted font-mono text-[10px] tabular-nums w-10 text-right">
                              {m.line}
                            </span>
                            <span className="font-mono text-[11px] text-text-secondary truncate">
                              {m.preview}
                            </span>
                          </button>
                        ))}
                      </div>
                    ))}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {showActivity && recentEdits.length > 0 && (
        <ActivityRibbon
          edits={recentEdits}
          livePath={liveEditPath}
          onClickEdit={(e) => {
            const activityScope = editorScopeRef.current;
            const activityScopeGeneration = editorScopeGenerationRef.current;
            void openFile(e.path).then(() => safeTimeout(() => {
              if (
                editorScopeRef.current === activityScope
                && editorScopeGenerationRef.current === activityScopeGeneration
                && activeTabRef.current === e.path
              ) {
                applyEditDecorations(e.ranges);
              }
            }, 200));
          }}
          onShowDiff={(e) => {
            window.dispatchEvent(new CustomEvent('cab:show-agent-edit-diff', {
              detail: {
                path: e.path,
                kind: e.kind,
                before: e.before ?? '',
                after: e.after ?? '',
                beforeTruncated: e.beforeTruncated,
                afterTruncated: e.afterTruncated,
                beforeFullSize: e.beforeFullSize,
                afterFullSize: e.afterFullSize,
                ts: e.ts,
              },
            }));
          }}
          onDismiss={(id) => setRecentEdits((c) => c.filter((e) => e.id !== id))}
        />
      )}

      {mutationError && (
        <div role="alert" className="flex items-center justify-between gap-3 border-b border-danger/30 bg-danger/10 px-3 py-2 text-[11px] text-danger">
          <span className="min-w-0 break-words">{mutationError}</span>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setMutationError(null)}
            className="shrink-0 text-danger hover:bg-danger/15 hover:text-danger"
          >
            Dismiss
          </Button>
        </div>
      )}

      {workspace ? (
        <div className="flex-1 flex min-h-0">
          {showTree && (
            <FileTree
              tree={tree}
              expanded={expanded}
              childrenByPath={children}
              onToggle={toggleDir}
              onOpen={openFile}
              onDelete={deleteFile}
              onRename={renameEntry}
              onNewFileInDir={newFileInDir}
              onReveal={revealInExplorer}
              onOpenInExplorer={openDirInExplorer}
              onCopyPath={(p) => copyToClipboard(p)}
              onCopyName={(p) => copyToClipboard(basename(p))}
              onAttachToChat={(p) =>
                window.dispatchEvent(new CustomEvent('cab:attach-file-to-chat', { detail: p }))
              }
              activePath={activeTab}
            />
          )}
          <div className="flex-1 min-w-0 flex flex-col border-l border-border-subtle">
            {showTabs && <TabsRow tabs={tabs} activePath={activeTab} onSelect={setActiveTab} onClose={closeTab} />}
            <div className="flex-1 min-h-0">
              {activeTab && activeLoading ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-text-muted">
                  <Loader2 size={22} className="animate-spin text-accent" />
                  <span className="font-mono truncate max-w-[80%]">Opening {basename(activeTab)}…</span>
                </div>
              ) : activeTab && activeError ? (
                <div className="h-full flex flex-col items-center justify-center gap-3 px-6 text-center">
                  <AlertTriangle size={26} className="text-danger" />
                  <div className="text-sm text-text-primary">Couldn't open {basename(activeTab)}</div>
                  <div className="text-[11px] text-text-tertiary font-mono max-w-md break-words">{activeError}</div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => {
                                                        
                        setTabs((cur) => cur.filter((t) => t.path !== activeTab));
                        openPathsRef.current.delete(activeTab);
                        openFile(activeTab);
                      }}
                      className="h-7 px-3 rounded-lg flex items-center gap-1.5 bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-bold shadow-[var(--cd-acsh)] hover:shadow-[var(--cd-acshh)] hover:-translate-y-px transition"
                    >
                      <RefreshCw size={11} />
                      Retry
                    </button>
                    <button
                      onClick={() => closeTab(activeTab)}
                      className="h-7 px-3 rounded-md text-xs text-text-secondary hover:bg-bg-hover transition"
                    >
                      Close tab
                    </button>
                  </div>
                </div>
              ) : activeTab && isMarkdownPath(activeTab) && mdPreview[activeTab] ? (
                <div className="h-full overflow-y-auto px-6 py-4">
                  <div className="markdown-body max-w-3xl mx-auto">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {activeContent || '*(empty)*'}
                    </ReactMarkdown>
                  </div>
                </div>
              ) : activeTab && isMediaPath(activeTab) ? (
                <MediaFileView
                  path={activeTab}
                  kind={mediaKindFor(activeTab)!}
                  version={mediaVersions[activeTab] || 0}
                  onReload={() => bumpMedia(activeTab)}
                />
              ) : activeTab ? (
                <Suspense
                  fallback={
                    <div className="h-full flex items-center justify-center text-xs text-text-muted">
                      Loading editor...
                    </div>
                  }
                >
                <MonacoEditor
                  value={activeContent}
                  path={activeTab}
                  language={langFor(activeTab)}
                  theme="cab-dark"
                  beforeMount={(monaco) => {
                                                                                 
                                                                              
                                                                          
                                                                                
                                                                             
                    monaco.editor.defineTheme('cab-dark', {
                      base: 'vs-dark',
                      inherit: true,
                      rules: [
                        { token: '', foreground: 'e8e2d6', background: '171310' },
                        { token: 'comment', foreground: '736c60', fontStyle: 'italic' },
                        { token: 'keyword', foreground: 'c98bb1' },                 
                        { token: 'string', foreground: '97b585' },                   
                        { token: 'number', foreground: 'd9a05c' },                   
                        { token: 'delimiter', foreground: 'b8b0a5' },               
                        { token: 'operator', foreground: 'b8b0a5' },                
                        { token: 'type', foreground: 'd0a98f' },
                        { token: 'function', foreground: 'e6c07b' },
                        { token: 'variable', foreground: 'e8e2d6' },
                      ],
                      colors: {
                        'editor.background': '#171310',
                        'editor.foreground': '#e8e2d6',
                        'editorLineNumber.foreground': '#504e49',                     
                        'editorLineNumber.activeForeground': '#cc785c',                
                        'editorCursor.foreground': '#cc785c',
                        'editor.selectionBackground': '#cc785c40',
                        'editor.inactiveSelectionBackground': '#cc785c22',
                        'editor.lineHighlightBackground': '#cc785c14',                     
                        'editorIndentGuide.background1': '#2a2520',
                        'editorIndentGuide.activeBackground1': '#3a332c',
                        'editorWhitespace.foreground': '#2e2822',
                        'editorGutter.background': '#171310',
                        'editorWidget.background': '#221d18',
                        'editorWidget.border': '#2e2822',
                        'editorSuggestWidget.background': '#221d18',
                        'editorSuggestWidget.selectedBackground': '#cc785c33',
                        'minimap.background': '#141110',
                        'scrollbarSlider.background': '#2e282280',
                        'scrollbarSlider.hoverBackground': '#3a332c',
                      },
                    });
                  }}
                  onChange={(v) => {
                    if (!activeTab) return;
                    const next = v ?? '';
                    setTabs((cur) => cur.map((t) => (t.path === activeTab ? { ...t, content: next, dirty: true } : t)));
                  }}
                  onMount={(editor, monaco) => {
                    editorRef.current = editor;
                    monacoRef.current = monaco;
                    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveRef.current());
                                                                                
                                                                          
                    editor.onDidChangeCursorSelection(() => {
                      try {
                        const sel = editor.getSelection();
                        const text = sel ? editor.getModel()?.getValueInRange(sel) || '' : '';
                        const file = activeTabRef.current;
                        const sessionId = activeSessionIdRef.current;
                        if (!text.trim() || text.length >= 6000 || !file || !sessionId || !sel) {
                          publishEditorContextCandidate(null);
                          return;
                        }
                        publishEditorContextCandidate({
                          schemaVersion: 'editor_selection_candidate_v1',
                          sessionId,
                          scope: editorScopeRef.current,
                          fileIdentity: { workspace: workspaceRef.current, path: file },
                          selectedText: text,
                          lineRange: { start: sel.startLineNumber, end: sel.endLineNumber },
                          sourceTrustLabel: 'untrusted-local-editor-selection',
                        });
                      } catch {}
                    });
                  }}
                  options={{
                    fontFamily: "'JetBrains Mono', ui-monospace, Consolas, monospace",
                    fontSize: 12.5,
                    lineHeight: 1.95,
                    fontLigatures: false,
                    minimap: { enabled: showMinimap, scale: 1 },
                    scrollBeyondLastLine: false,
                    padding: { top: 12 },
                    renderWhitespace: 'selection',
                    renderLineHighlight: 'all',
                    cursorBlinking: 'smooth',
                    wordWrap: showWordWrap ? 'on' : 'off',
                    tabSize: 2,
                    automaticLayout: true,
                    glyphMargin: true,
                    smoothScrolling: true,
                  }}
                />
                </Suspense>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-text-muted gap-2 text-xs">
                  <FileCode size={28} />
                  No file open · pick from tree on left
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center text-text-muted gap-3 p-6">
          <Wand2 size={28} className="text-accent" />
          <div className="text-sm">Open a project folder to enable live editing</div>
          <div className="text-[11px] max-w-md text-center text-text-tertiary leading-relaxed">
            When the agent uses <code className="bg-bg-elevated px-1 rounded">edit_file</code> or{' '}
            <code className="bg-bg-elevated px-1 rounded">write_file</code>, you'll see the file open
            here automatically with the changed lines highlighted, plus a feed of recent edits w/{' '}
            <span className="font-mono text-accent">file:line</span> refs.
          </div>
          <button
            onClick={pickWorkspace}
            className="h-9 px-4 rounded-lg flex items-center gap-1.5 bg-accent hover:bg-accent-hover text-accent-foreground text-[13px] font-bold shadow-[var(--cd-acsh)] hover:shadow-[var(--cd-acshh)] hover:-translate-y-px transition"
          >
            <FolderOpen size={11} />
            Open folder
          </button>
        </div>
      )}
    </div>
  );
}

function ActivityRibbon({
  edits,
  livePath,
  onClickEdit,
  onShowDiff,
  onDismiss,
}: {
  edits: AgentEdit[];
  livePath: string | null;
  onClickEdit: (e: AgentEdit) => void;
  onShowDiff: (e: AgentEdit) => void;
  onDismiss: (id: string) => void;
}) {
  const last = edits[0];
  const lastLive = livePath === last.path;
  return (
    <div className={`border-b border-border-subtle transition-colors ${lastLive ? 'bg-accent-soft' : 'bg-accent/[0.06]'}`}>
      <div className="flex items-center gap-2 px-3 py-1.5 text-[11px]">
        {lastLive ? (
          <span
            className="w-2 h-2 rounded-full bg-accent shrink-0 animate-pulse"
            title="Editing now"
            aria-label="Editing now"
          />
        ) : (
          <Activity size={10} className="text-accent shrink-0" />
        )}
        <span className="text-text-secondary shrink-0">{lastLive ? 'Agent editing:' : 'Agent edited:'}</span>
        <button
          onClick={() => onClickEdit(last)}
          className="font-mono text-accent hover:underline truncate"
          title={last.path}
        >
          {basename(last.path)}:{last.ranges[0]?.start ?? 1}
        </button>
        <EditDelta edit={last} />
        {last.preview && (
          <span className="text-text-tertiary truncate flex-1 italic">{last.preview}</span>
        )}
        <span className="text-text-muted shrink-0">{relTime(last.ts)}</span>
        <button
          onClick={() => onShowDiff(last)}
          className="p-0.5 rounded hover:bg-bg-hover text-text-muted hover:text-accent"
          title="Show before/after diff"
          aria-label="Show before/after diff"
        >
          <GitCompare size={10} />
        </button>
        <button
          onClick={() => onDismiss(last.id)}
          className="p-0.5 rounded hover:bg-bg-hover text-text-muted"
          title="Dismiss edit notice"
          aria-label="Dismiss edit notice"
        >
          <XIcon size={10} />
        </button>
      </div>
      {edits.length > 1 && (
        <details className="px-2 pb-1.5 text-[10px]">
          <summary className="cursor-pointer text-text-muted hover:text-text-secondary">
            {edits.length - 1} more edit{edits.length - 1 === 1 ? '' : 's'}
          </summary>
          <div className="mt-1 max-h-32 overflow-y-auto space-y-0.5">
            {edits.slice(1).map((e) => (
              <div
                key={e.id}
                className="w-full flex items-center gap-2 px-1 py-0.5 rounded hover:bg-bg-hover text-text-secondary"
              >
                <button
                  onClick={() => onClickEdit(e)}
                  className="font-mono text-accent hover:underline"
                  title={e.path}
                >
                  {basename(e.path)}:{e.ranges[0]?.start ?? 1}
                </button>
                <EditDelta edit={e} />
                {e.preview && <span className="text-text-tertiary truncate flex-1 italic">{e.preview}</span>}
                <span className="text-text-muted shrink-0">{relTime(e.ts)}</span>
                <button
                  onClick={() => onShowDiff(e)}
                  className="p-0.5 rounded hover:bg-bg-hover text-text-muted hover:text-accent"
                  title="Show before/after diff"
                  aria-label="Show before/after diff"
                >
                  <GitCompare size={10} />
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function relTime(ts: number): string {
  const sec = Math.floor((Date.now() - ts) / 1000);
  if (sec < 5) return 'now';
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  return `${Math.floor(sec / 3600)}h ago`;
}

                                                                                 
                                                                                 
                                                                             
                                    
function lineDelta(e: AgentEdit): { added: number; removed: number } {
  const before = e.before ?? '';
  const after = e.after ?? '';
  if (e.beforeTruncated || e.afterTruncated) {
    const added = e.ranges.reduce((n, r) => n + Math.max(0, r.end - r.start + 1), 0);
    return { added, removed: 0 };
  }
  const a = before.length ? before.split('\n') : [];
  const b = after.length ? after.split('\n') : [];
  if (a.length === 0 && b.length === 0) return { added: 0, removed: 0 };
  if (a.length * b.length > 1_000_000) {
    return { added: Math.max(0, b.length - a.length), removed: Math.max(0, a.length - b.length) };
  }
                                   
  const m = a.length;
  const n = b.length;
  let prev = new Array<number>(n + 1).fill(0);
  let curr = new Array<number>(n + 1).fill(0);
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], curr[j - 1]);
    }
    [prev, curr] = [curr, prev];
  }
  const lcs = prev[n];
  return { added: n - lcs, removed: m - lcs };
}

function EditDelta({ edit }: { edit: AgentEdit }) {
  const { added, removed } = lineDelta(edit);
  if (added === 0 && removed === 0) return null;
  return (
    <span className="shrink-0 font-mono text-[10px] tabular-nums" title={`+${added} / -${removed} lines`}>
      {added > 0 && <span className="text-success">+{added}</span>}
      {added > 0 && removed > 0 && <span className="text-text-muted">/</span>}
      {removed > 0 && <span className="text-danger">-{removed}</span>}
    </span>
  );
}

function MenuAction({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary transition text-left"
    >
      {icon}
      <span className="flex-1">{label}</span>
    </button>
  );
}

interface TreeRowHandlers {
  onToggle: (e: DirEntry) => void;
  onOpen: (p: string) => void;
  onDelete: (p: string) => void;
  onRename: (p: string) => void;
  onNewFileInDir: (dir: string) => void;
  onReveal: (p: string) => void;
  onOpenInExplorer: (p: string) => void;
  onCopyPath: (p: string) => void;
  onCopyName: (p: string) => void;
  onAttachToChat: (p: string) => void;
}

function FileTree({
  tree,
  expanded,
  childrenByPath,
  activePath,
  ...handlers
}: {
  tree: DirEntry[];
  expanded: Record<string, boolean>;
  childrenByPath: Record<string, DirEntry[]>;
  activePath: string | null;
} & TreeRowHandlers) {
  return (
    <div
      role="tree"
      aria-label="Workspace files"
      className="w-56 shrink-0 overflow-y-auto bg-bg-base text-xs py-1 min-w-[120px] max-w-[40vw] resize-x"
    >
      {tree.map((e) => (
        <TreeNode
          key={e.path}
          entry={e}
          depth={0}
          expanded={expanded}
          childrenByPath={childrenByPath}
          activePath={activePath}
          {...handlers}
        />
      ))}
      {tree.length === 0 && <div className="px-2 py-2 text-text-muted">Empty folder</div>}
    </div>
  );
}

function TreeNode({
  entry,
  depth,
  expanded,
  childrenByPath,
  activePath,
  onToggle,
  onOpen,
  onDelete,
  onRename,
  onNewFileInDir,
  onReveal,
  onOpenInExplorer,
  onCopyPath,
  onCopyName,
  onAttachToChat,
}: {
  entry: DirEntry;
  depth: number;
  expanded: Record<string, boolean>;
  childrenByPath: Record<string, DirEntry[]>;
  activePath: string | null;
} & TreeRowHandlers) {
  const open = expanded[entry.path];
  const kids = childrenByPath[entry.path] || [];
  const active = activePath === entry.path;

  const menuItems: CtxItem[] = entry.isDir
    ? [
        {
          label: 'Open in file explorer',
          icon: <FolderOpen size={12} />,
          onClick: () => onOpenInExplorer(entry.path),
        },
        {
          label: 'Reveal in file explorer',
          icon: <ExternalLink size={12} />,
          onClick: () => onReveal(entry.path),
        },
        {
          label: 'New file…',
          icon: <FilePlus size={12} />,
          onClick: () => onNewFileInDir(entry.path),
        },
        {
          label: 'Copy path',
          icon: <Copy size={12} />,
          onClick: () => onCopyPath(entry.path),
        },
        {
          label: 'Rename',
          icon: <Pencil size={12} />,
          onClick: () => onRename(entry.path),
        },
        { label: '', separator: true },
        {
          label: 'Delete',
          icon: <Trash2 size={12} />,
          destructive: true,
          onClick: () => onDelete(entry.path),
        },
      ]
    : [
        {
          label: 'Open',
          icon: <FileCode size={12} />,
          onClick: () => onOpen(entry.path),
        },
        {
          label: 'Reveal in file explorer',
          icon: <ExternalLink size={12} />,
          onClick: () => onReveal(entry.path),
        },
        {
          label: 'Copy path',
          icon: <Copy size={12} />,
          onClick: () => onCopyPath(entry.path),
        },
        {
          label: 'Copy filename',
          icon: <Copy size={12} />,
          onClick: () => onCopyName(entry.path),
        },
        {
          label: 'Attach to chat',
          icon: <Paperclip size={12} />,
          onClick: () => onAttachToChat(entry.path),
        },
        {
          label: 'Rename',
          icon: <Pencil size={12} />,
          onClick: () => onRename(entry.path),
        },
        { label: '', separator: true },
        {
          label: 'Delete',
          icon: <Trash2 size={12} />,
          destructive: true,
          onClick: () => onDelete(entry.path),
        },
      ];

  return (
    <>
      <ContextMenu items={menuItems}>
        {(openMenu) => (
                                                                                 
                                                                             
                                                                             
                                                                                    
          <div
            role="treeitem"
            tabIndex={0}
            aria-selected={active}
            aria-expanded={entry.isDir ? open : undefined}
            aria-level={depth + 1}
            onClick={() => (entry.isDir ? onToggle(entry) : onOpen(entry.path))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                entry.isDir ? onToggle(entry) : onOpen(entry.path);
              } else if (entry.isDir && e.key === 'ArrowRight' && !open) {
                e.preventDefault();
                onToggle(entry);
              } else if (entry.isDir && e.key === 'ArrowLeft' && open) {
                e.preventDefault();
                onToggle(entry);
              } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                                                                                  
                                                                                      
                const rows = Array.from(
                  (e.currentTarget.closest('[role="tree"]') ?? document).querySelectorAll<HTMLElement>('[role="treeitem"]'),
                );
                const idx = rows.indexOf(e.currentTarget);
                const next = rows[idx + (e.key === 'ArrowDown' ? 1 : -1)];
                if (next) {
                  e.preventDefault();
                  next.focus();
                }
              }
            }}
            onContextMenu={openMenu}
            className={`group flex items-center gap-1 px-1.5 py-0.5 cursor-pointer transition outline-none focus-visible:ring-1 focus-visible:ring-accent/60 focus-visible:ring-inset ${
              active ? 'bg-accent-soft text-accent' : 'text-text-secondary hover:bg-bg-hover hover:text-text-primary'
            }`}
            style={{ paddingLeft: 6 + depth * 12 }}
          >
            {entry.isDir ? (
              open ? (
                <ChevronDown size={10} className="shrink-0" />
              ) : (
                <ChevronRight size={10} className="shrink-0" />
              )
            ) : (
              <span className="w-2.5" />
            )}
            {entry.isDir ? <Folder size={11} className="shrink-0 text-accent/70" /> : <FileCode size={11} className="shrink-0 text-text-tertiary" />}
            <span className="truncate">{entry.name}</span>
          </div>
        )}
      </ContextMenu>
      {entry.isDir && open && kids.map((c) => (
        <TreeNode
          key={c.path}
          entry={c}
          depth={depth + 1}
          expanded={expanded}
          childrenByPath={childrenByPath}
          activePath={activePath}
          onToggle={onToggle}
          onOpen={onOpen}
          onDelete={onDelete}
          onRename={onRename}
          onNewFileInDir={onNewFileInDir}
          onReveal={onReveal}
          onOpenInExplorer={onOpenInExplorer}
          onCopyPath={onCopyPath}
          onCopyName={onCopyName}
          onAttachToChat={onAttachToChat}
        />
      ))}
    </>
  );
}

function FinderFlag({
  label,
  title,
  on,
  onClick,
}: {
  label: string;
  title: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      aria-pressed={on}
      className={`px-1.5 h-5 rounded-md text-[10px] font-mono leading-none transition ${
        on
          ? 'bg-accent-soft text-accent shadow-[inset_0_0_0_1px_var(--cd-acring)]'
          : 'text-text-muted hover:bg-bg-hover'
      }`}
    >
      {label}
    </button>
  );
}

function PanelToggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs text-text-secondary hover:bg-bg-hover hover:text-text-primary transition text-left"
    >
      {on ? <Eye size={11} className="text-accent" /> : <EyeOff size={11} className="text-text-muted" />}
      <span className="flex-1">{label}</span>
      <span className={`text-[9px] uppercase tracking-wider ${on ? 'text-accent' : 'text-text-muted'}`}>
        {on ? 'on' : 'off'}
      </span>
    </button>
  );
}

function TabsRow({
  tabs,
  activePath,
  onSelect,
  onClose,
}: {
  tabs: OpenTab[];
  activePath: string | null;
  onSelect: (p: string) => void;
  onClose: (p: string) => void;
}) {
  if (tabs.length === 0) return null;
  function onTabKeyDown(e: ReactKeyboardEvent<HTMLDivElement>, index: number) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(tabs[index].path); return; }
    if (e.key === 'Delete') { e.preventDefault(); onClose(tabs[index].path); return; }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const next = e.key === 'Home'
      ? 0
      : e.key === 'End'
        ? tabs.length - 1
        : (index + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    onSelect(tabs[next].path);
    const row = e.currentTarget.parentElement;
    window.requestAnimationFrame(() => row?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus());
  }
  return (
    <div role="tablist" aria-label="Open editor files" className="flex items-center gap-1 border-b border-border-subtle bg-bg-base px-1.5 pt-1.5 overflow-x-auto">
      {tabs.map((t, index) => {
        const active = t.path === activePath;
        return (
          <div
            key={t.path}
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onSelect(t.path)}
            onKeyDown={(e) => onTabKeyDown(e, index)}
            className={`group h-8 px-3 rounded-t-[10px] flex items-center gap-2 cursor-pointer font-mono text-[11.5px] whitespace-nowrap transition ${focusRing} ${
              active
                ? 'bg-bg-elevated text-text-primary shadow-[inset_0_1px_0_var(--cd-edge2)]'
                : 'text-text-muted hover:text-text-secondary hover:bg-bg-hover'
            }`}
          >
            {active ? (
              <span className="w-[7px] h-[7px] rounded-full bg-accent shrink-0" />
            ) : (
              <FileCode size={10} className="shrink-0 text-text-tertiary" />
            )}
            <span>{basename(t.path)}</span>
            {t.dirty && <span className="w-1.5 h-1.5 rounded-full bg-accent shrink-0" title="Unsaved changes" />}
            <button
              onClick={(e) => {
                e.stopPropagation();
                onClose(t.path);
              }}
              className="opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-0.5 rounded hover:bg-bg-hover text-text-muted hover:text-danger transition"
              title={`Close ${basename(t.path)}`}
              aria-label={`Close ${basename(t.path)}`}
            >
              <XIcon size={9} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
