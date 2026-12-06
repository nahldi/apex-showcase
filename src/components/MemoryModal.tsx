                                                                        
                                                                         
                                                                             
                                                                            
                                                                             
import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Brain,
  Check,
  Download,
  FileText,
  FolderOpen,
  Info,
  Loader2,
  Plus,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Modal, Button } from './ui';
import type { AppFile } from '../types';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { usePrompt } from '../lib/useNativePrompt';
import { MemoryCenterBody, type MemoryCenterTab } from './MemoryCenter';

                                                                              
                                                                           
                                                                       
const CENTER_TABS: Array<{ id: MemoryCenterTab | 'files'; label: string }> = [
  { id: 'brain', label: 'Brain' },
  { id: 'files', label: 'Files' },
  { id: 'core', label: 'Core' },
  { id: 'kv', label: 'Key-Value' },
  { id: 'episodes', label: 'Episodes' },
  { id: 'search', label: 'Search' },
];

type MemoryTier = 'user' | 'project' | 'local' | 'other';

function inferTier(name: string): MemoryTier {
  const low = name.toLowerCase();
  if (low.startsWith('user') || low === 'user.md') return 'user';
  if (low.startsWith('project') || low.startsWith('proj')) return 'project';
  if (low.startsWith('local')) return 'local';
  return 'other';
}

                                                                       
                                                                       
const TIER_META: Record<MemoryTier, { chip: string; dot: string }> = {
  user: { chip: 'bg-accent/15 text-accent border-accent/30', dot: 'bg-accent' },
  project: { chip: 'bg-success/15 text-success border-success/30', dot: 'bg-success' },
  local: { chip: 'bg-warn/15 text-warn border-warn/30', dot: 'bg-warn' },
  other: { chip: 'bg-bg-input text-text-tertiary border-border-subtle', dot: 'bg-bg-hover border border-border' },
};

function relTime(mtime: number): string {
  const diff = Date.now() - mtime;
  if (diff < 60_000) return 'just now';
  const m = Math.floor(diff / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(mtime).toLocaleDateString();
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

interface Props {
  open: boolean;
  onClose: () => void;
}

export function MemoryModal({ open, onClose }: Props) {
  const [files, setFiles] = useState<AppFile[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const [content, setContent] = useState('');
                                                                              
                                                                          
  const [baseline, setBaseline] = useState('');
  const [reading, setReading] = useState(false);
                                                                            
                                                                              
  const [readNonce, setReadNonce] = useState(0);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tierFilter, setTierFilter] = useState<MemoryTier | 'all'>('all');
                                                                               
                                                                            
                                                     
  const [tab, setTab] = useState<MemoryCenterTab | 'files'>('brain');
                                                                     
  const [centerNonce, setCenterNonce] = useState(0);
  const [porting, setPorting] = useState(false);
  const discardPending = useRef(false);
  const safeTimeout = useSafeTimeout();
  const ask = usePrompt();

  const dirty = active !== null && content !== baseline;

  async function refresh() {
    try {
      const list = await window.api.memory.list();
      setFiles([...list].sort((a, b) => b.mtime - a.mtime));
    } catch (e) {
      setErr(errText(e));
    }
  }

                                                                             
                                                                              
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setErr(null);
    setNotice(null);
    setSaveErr(null);
    setLoaded(false);
                                                                              
                                                                              
                                                           
    setTab('brain');
                                                                                 
    setCenterNonce((n) => n + 1);
    (async () => {
      try {
        const list = await window.api.memory.list();
        if (!alive) return;
        const sorted = [...list].sort((a, b) => b.mtime - a.mtime);
        setFiles(sorted);
        setActive((prev) => (prev && sorted.some((f) => f.name === prev) ? prev : sorted[0]?.name ?? null));
        setReadNonce((n) => n + 1);
      } catch (e) {
        if (alive) setErr(errText(e));
      } finally {
        if (alive) setLoaded(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open]);

                                                                               
                                                                      
  useEffect(() => {
    if (!active) {
      setContent('');
      setBaseline('');
      setReading(false);
      return;
    }
    let alive = true;
    setReading(true);
    setContent('');
    setBaseline('');
    window.api.memory
      .read(active)
      .then((c) => {
        if (!alive) return;
        const v = c || '';
        setContent(v);
        setBaseline(v);
      })
      .catch((e) => {
        if (alive) setErr(errText(e));
      })
      .finally(() => {
        if (alive) setReading(false);
      });
    return () => {
      alive = false;
    };
  }, [active, readNonce]);

                                                                                 
  async function confirmDiscard(): Promise<boolean> {
    if (!dirty) return true;
    if (discardPending.current) return false;
    discardPending.current = true;
    try {
      return await ask.confirm(`Discard unsaved changes to "${active}"?`, {
        okLabel: 'Discard',
        danger: true,
      });
    } finally {
      discardPending.current = false;
    }
  }

                                                                                  
  function requestClose() {
    if (!dirty) {
      onClose();
      return;
    }
    void confirmDiscard().then((ok) => {
      if (ok) onClose();
    });
  }

  async function selectFile(name: string) {
    if (name === active) return;
    if (!(await confirmDiscard())) return;
    setSaveErr(null);
    setActive(name);
  }

  async function newMemory(tier?: MemoryTier) {
    if (!(await confirmDiscard())) return;
    const seed = tier === 'user' ? 'user.md' : tier === 'project' ? 'project.md' : tier === 'local' ? 'local.md' : '';
    const name = await ask.prompt('Memory name (e.g. user.md, project-x.md, local-notes.md)', {
      title: 'New memory',
      placeholder: 'user.md',
      defaultValue: seed,
      okLabel: 'Create',
    });
    if (!name) return;
    let finalName = name.trim().replace(/[\\/:*?"<>|]/g, '-');
    if (!finalName || finalName === '.md') return;
    if (!finalName.toLowerCase().endsWith('.md')) finalName += '.md';
                                                                 
    const existing = files.find((f) => f.name.toLowerCase() === finalName.toLowerCase());
    if (existing) {
      setActive(existing.name);
      setNotice(`"${existing.name}" already exists, opened it instead.`);
      safeTimeout(() => setNotice(null), 4000);
      return;
    }
    try {
      const ok = await window.api.memory.write(finalName, '');
      if (!ok) {
        setErr(`Could not create "${finalName}".`);
        return;
      }
      await refresh();
      setActive(finalName);
    } catch (e) {
      setErr(errText(e));
    }
  }

  async function save() {
    if (!active || !dirty || saving || reading) return;
    setSaving(true);
    setSaveErr(null);
    try {
      const ok = await window.api.memory.write(active, content);
      if (!ok) {
        setSaveErr('Save failed. Use Open folder to check the file is writable.');
        return;
      }
      setBaseline(content);
      setSavedFlash(true);
      safeTimeout(() => setSavedFlash(false), 1600);
      await refresh();
    } catch (e) {
      setSaveErr(errText(e));
    } finally {
      setSaving(false);
    }
  }

  async function remove(name: string) {
    const ok = await ask.confirm(`Delete memory "${name}"? This cannot be undone.`, {
      okLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      const done = await window.api.memory.delete(name);
      if (!done) {
        setErr(`Could not delete "${name}".`);
        return;
      }
      if (active === name) setActive(null);
      await refresh();
    } catch (e) {
      setErr(errText(e));
    }
  }

                                                                                          
  async function exportAll() {
    if (porting) return;
    setPorting(true);
    setErr(null);
    try {
      const r = await window.api.memory.exportAll();
      if (r.canceled) return;
      if (!r.ok) {
        setErr(r.error || 'Export failed.');
        return;
      }
      setNotice(
        `Exported ${r.kvCount ?? 0} keys + ${r.episodeCount ?? 0} episodes${r.coreIncluded ? ' + core memory' : ''} to ${r.path}`,
      );
      safeTimeout(() => setNotice(null), 8000);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setPorting(false);
    }
  }

                                                                                                   
  async function importAll() {
    if (porting) return;
    setPorting(true);
    setErr(null);
    try {
      const r = await window.api.memory.importAll();
      if (r.canceled) return;
      if (!r.ok) {
        setErr(r.error || 'Import failed.');
        return;
      }
      setNotice(
        `Imported: ${r.kvAdded ?? 0} new keys, ${r.kvUpdated ?? 0} updated, ${r.episodesAdded ?? 0} episodes, ${r.coreAdded ?? 0} core entries` +
          (r.coreSkipped ? ' (core skipped: no active workspace)' : '') +
          '.',
      );
      safeTimeout(() => setNotice(null), 8000);
      setCenterNonce((n) => n + 1);
    } catch (e) {
      setErr(errText(e));
    } finally {
      setPorting(false);
    }
  }

  const tierCounts: Record<MemoryTier, number> = { user: 0, project: 0, local: 0, other: 0 };
  for (const f of files) tierCounts[inferTier(f.name)]++;
  const visibleFiles = tierFilter === 'all' ? files : files.filter((f) => inferTier(f.name) === tierFilter);
  const activeMeta = active ? files.find((f) => f.name === active) : undefined;
  const lineCount = content.length === 0 ? 0 : content.split('\n').length;
  const showSpinner = !loaded && files.length === 0;
  const showHero = loaded && files.length === 0;

  return (
    <Modal
      open={open}
      onClose={requestClose}
      title="Memory"
      icon={<Brain size={15} className="text-accent" />}
      size="lg"
      disableBackdropClose
      footer={
        <div className="flex w-full items-center gap-3">
          {tab === 'files' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void window.api.memory.open()}
              leftIcon={<FolderOpen size={12} />}
            >
              Open folder
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void exportAll()}
            disabled={porting}
            leftIcon={<Download size={12} />}
            title="Export all scoped key-value memory + episodes + core memory as one JSON file"
          >
            Export
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void importAll()}
            disabled={porting}
            leftIcon={<Upload size={12} />}
            title="Import a previous export; merges without wiping (newer keys win, new episodes and core entries append)"
          >
            Import
          </Button>
          {tab === 'files' && loaded && files.length > 0 && (
            <span className="text-[10px] text-text-muted tabular-nums">
              {files.length} {files.length === 1 ? 'file' : 'files'}
            </span>
          )}
          {tab === 'files' ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => void newMemory(tierFilter !== 'all' && tierFilter !== 'other' ? tierFilter : undefined)}
              leftIcon={<Plus size={12} />}
              className="ml-auto"
            >
              New {tierFilter !== 'all' && tierFilter !== 'other' ? `${tierFilter} ` : ''}memory
            </Button>
          ) : (
            <span className="ml-auto text-[10px] text-text-muted">
              Local plain files under app data; agents read and write these same stores
            </span>
          )}
        </div>
      }
    >
      {err && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-xs text-danger break-words animate-fade-in">
          <AlertCircle size={13} className="mt-0.5 shrink-0" />
          <span className="flex-1 min-w-0">{err}</span>
          <button
            onClick={() => setErr(null)}
            aria-label="Dismiss error"
            className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
          >
            <X size={11} />
          </button>
        </div>
      )}
      {notice && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-[11px] text-text-tertiary animate-fade-in">
          <Info size={13} className="text-success shrink-0" />
          {notice}
        </div>
      )}

      {                                                                       }
      <div className="mb-3 flex items-center gap-1" role="tablist" aria-label="Memory surfaces">
        {CENTER_TABS.map((t) => {
          const on = tab === t.id;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => {
                if (t.id === tab) return;
                                                                         
                if (tab === 'files' && dirty) {
                  void confirmDiscard().then((ok) => {
                    if (!ok) return;
                    setContent(baseline);
                    setTab(t.id);
                  });
                  return;
                }
                setTab(t.id);
              }}
              className={`px-2.5 h-6 rounded-md text-[11px] transition-colors ${
                on
                  ? 'bg-accent text-accent-foreground font-semibold'
                  : 'bg-bg-input text-text-tertiary hover:text-text-primary'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {tab !== 'files' ? (
        <MemoryCenterBody
          tab={tab}
          nonce={centerNonce}
          onErr={setErr}
          onNotice={(m) => {
            setNotice(m);
            safeTimeout(() => setNotice(null), 6000);
          }}
        />
      ) : showSpinner ? (
        <div className="h-[55vh] min-h-[320px] flex items-center justify-center gap-2 text-xs text-text-tertiary">
          <Loader2 size={14} className="animate-spin" />
          Loading memories…
        </div>
      ) : showHero ? (
                                             
        <div className="h-[55vh] min-h-[320px] flex flex-col items-center justify-center gap-4 text-center">
          <div className="h-14 w-14 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
            <Brain size={24} className="text-accent" />
          </div>
          <div>
            <p className="text-sm font-medium text-text-primary">No memories yet</p>
            <p className="mt-1 text-[12px] text-text-tertiary max-w-sm leading-relaxed">
              Memories are plain markdown notes that persist across sessions. Create one, then reference it from
              Customize → default system prompt or paste it into chat.
            </p>
          </div>
          <Button variant="primary" size="md" onClick={() => void newMemory()} leftIcon={<Plus size={15} />}>
            New memory
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-[220px_minmax(0,1fr)] gap-4 h-[55vh] min-h-[320px]">
          {                                                  }
          <div className="flex flex-col gap-2 min-h-0">
            <div className="flex items-center gap-1 flex-wrap" role="group" aria-label="Filter memories by tier">
              {(['all', 'user', 'project', 'local', 'other'] as const).map((t) => {
                const count = t === 'all' ? files.length : tierCounts[t];
                                                                                
                                                                            
                                                       
                if (t !== 'all' && count === 0 && tierFilter !== t) return null;
                const on = tierFilter === t;
                return (
                  <button
                    key={t}
                    onClick={() => setTierFilter(t)}
                    aria-pressed={on}
                    className={`px-1.5 h-5 rounded text-[10px] uppercase tracking-wider transition-colors ${
                      on
                        ? 'bg-accent text-accent-foreground font-semibold'
                        : 'bg-bg-input text-text-tertiary hover:text-text-primary'
                    }`}
                    title={`${count} ${t === 'all' ? 'total' : t}`}
                  >
                    {t}
                    {count > 0 && <span className="opacity-70 ml-1 tabular-nums">{count}</span>}
                  </button>
                );
              })}
            </div>
            <div
              className="flex-1 min-h-0 rounded-lg border border-border-subtle bg-bg-panel overflow-y-auto"
              aria-label="Memory files"
            >
              {visibleFiles.length === 0 && (
                <div className="flex flex-col items-center gap-2 py-8 px-3 text-center">
                  <span className="text-[11px] text-text-muted">No {tierFilter} memories</span>
                  <button
                    onClick={() => setTierFilter('all')}
                    className="text-[11px] text-accent hover:text-accent-hover transition-colors"
                  >
                    Show all
                  </button>
                </div>
              )}
              {visibleFiles.map((f) => {
                const tier = inferTier(f.name);
                const selected = active === f.name;
                return (
                  <div
                    key={f.name}
                    className={`group relative flex items-center border-l-2 transition-colors ${
                      selected ? 'border-accent bg-accent/10' : 'border-transparent hover:bg-bg-hover'
                    }`}
                  >
                    <button
                      onClick={() => void selectFile(f.name)}
                      aria-current={selected ? 'true' : undefined}
                      title={f.name}
                      className="flex-1 min-w-0 text-left pl-2.5 pr-1 py-2"
                    >
                      <div
                        className={`text-xs truncate ${
                          selected ? 'text-text-primary font-medium' : 'text-text-secondary'
                        }`}
                      >
                        {f.name}
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[10px] text-text-muted">
                        <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${TIER_META[tier].dot}`} />
                        <span className="capitalize">{tier}</span>
                        <span aria-hidden="true">·</span>
                        <span>{relTime(f.mtime)}</span>
                      </div>
                    </button>
                    <button
                      onClick={() => void remove(f.name)}
                      aria-label={`Delete ${f.name}`}
                      title={`Delete ${f.name}`}
                      className="mr-1.5 h-6 w-6 shrink-0 rounded-md flex items-center justify-center text-text-muted opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:text-danger hover:bg-danger/10 transition-all"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {                                  }
          <div className="flex flex-col min-w-0 min-h-0">
            {active ? (
              <div
                className={`flex-1 min-h-0 flex flex-col rounded-lg border bg-bg-panel overflow-hidden transition-colors focus-within:border-accent/50 ${
                  dirty ? 'border-border' : 'border-border-subtle'
                }`}
              >
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 border-b border-border-subtle shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`shrink-0 px-1.5 py-0.5 rounded text-[9px] uppercase tracking-wider border ${
                        TIER_META[inferTier(active)].chip
                      }`}
                    >
                      {inferTier(active)}
                    </span>
                    <span className="text-xs font-mono text-text-primary truncate" title={active}>
                      {active}
                    </span>
                    {activeMeta && (
                      <span className="text-[10px] text-text-muted shrink-0 tabular-nums">
                        {fmtSize(activeMeta.size)} · {relTime(activeMeta.mtime)}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => void save()}
                    disabled={!dirty || saving || reading}
                    aria-label={`Save ${active}`}
                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium flex items-center gap-1.5 transition-colors shrink-0 ${
                      saving
                        ? 'bg-accent/60 text-accent-foreground'
                        : savedFlash && !dirty
                        ? 'bg-success text-bg-base'
                        : dirty
                        ? 'bg-accent hover:bg-accent-hover text-accent-foreground'
                        : 'bg-bg-input text-text-muted'
                    }`}
                  >
                    {saving ? (
                      <Loader2 size={10} className="animate-spin" />
                    ) : savedFlash && !dirty ? (
                      <Check size={10} />
                    ) : (
                      <Save size={10} />
                    )}
                    {saving ? 'Saving' : savedFlash && !dirty ? 'Saved' : 'Save'}
                  </button>
                </div>
                {saveErr && (
                  <div className="flex items-start gap-2 px-3.5 py-1.5 border-b border-danger/30 bg-danger/10 text-danger text-[11px] break-words animate-fade-in shrink-0">
                    <AlertCircle size={12} className="mt-0.5 shrink-0" />
                    <span className="flex-1 min-w-0">{saveErr}</span>
                  </div>
                )}
                <textarea
                  value={content}
                  disabled={reading}
                  spellCheck={false}
                  aria-label={`Content of ${active}`}
                  onChange={(e) => setContent(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                      e.preventDefault();
                      void save();
                    }
                  }}
                  className="flex-1 min-h-0 w-full px-3.5 py-2.5 bg-transparent outline-none text-xs font-mono leading-relaxed text-text-primary placeholder:text-text-muted resize-none disabled:opacity-50"
                  placeholder={reading ? 'Loading…' : 'Write notes that persist across sessions…'}
                />
                <div className="flex items-center justify-between gap-3 px-3.5 py-1.5 border-t border-border-subtle text-[10px] text-text-muted shrink-0">
                  <span className="tabular-nums">
                    {content.length.toLocaleString()} chars · {lineCount} {lineCount === 1 ? 'line' : 'lines'}
                  </span>
                  <span className="flex items-center gap-1.5">
                    {reading ? (
                      <>
                        <Loader2 size={10} className="animate-spin" />
                        Loading
                      </>
                    ) : dirty ? (
                      <>
                        <span className="h-1.5 w-1.5 rounded-full bg-warn" />
                        Unsaved · Ctrl+S saves
                      </>
                    ) : (
                      'All changes saved'
                    )}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex-1 rounded-lg border border-border-subtle bg-bg-panel flex flex-col items-center justify-center gap-2.5 text-center px-6">
                <div className="h-10 w-10 rounded-xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                  <FileText size={16} className="text-text-tertiary" />
                </div>
                <p className="text-xs font-medium text-text-secondary">No memory selected</p>
                <p className="text-[11px] text-text-muted leading-relaxed max-w-[240px]">
                  Pick a file on the left, or create a new one below.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'files' && !showHero && (
        <p className="mt-3 text-[11px] text-text-muted leading-relaxed">
          Memory files live in app data as plain markdown. Reference them from Customize → default system prompt or
          paste into chat.
        </p>
      )}
    </Modal>
  );
}
