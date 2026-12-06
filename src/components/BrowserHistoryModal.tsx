                                                                               
                                                                               
                                                                               
                                                                         
                                                                     
import { useEffect, useMemo, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  History as HistoryIcon,
  Globe,
  AppWindow,
  FolderTree,
  Search,
  Trash2,
  ExternalLink,
  Eraser,
  Loader2,
  AlertCircle,
  FilterX,
  X,
} from 'lucide-react';
import { Modal } from './Modal';
import { Select } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { useSessions } from '../stores/sessions';
import { formatDateShort, formatTimeShort } from '../lib/formatDate';

interface Props {
  open: boolean;
  onClose: () => void;
}

type Kind = 'all' | 'web' | 'app' | 'project';
type Range = 'all' | 'today' | '7d' | '30d';

const KIND_META: Record<Exclude<Kind, 'all'>, { label: string; icon: LucideIcon; tone: string }> = {
  web: { label: 'Web', icon: Globe, tone: 'text-accent' },
  app: { label: 'App / localhost', icon: AppWindow, tone: 'text-warn' },
  project: { label: 'Project', icon: FolderTree, tone: 'text-success' },
};

                                                                             
                                                         
const RANGE_LABELS: Record<Range, string> = {
  all: 'All time',
  today: 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};

function timeBucket(ts: number): string {
  const now = new Date();
  const d = new Date(ts);
  const sameDay =
    now.getFullYear() === d.getFullYear() &&
    now.getMonth() === d.getMonth() &&
    now.getDate() === d.getDate();
  if (sameDay) return 'Today';
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (
    d.getFullYear() === yest.getFullYear() &&
    d.getMonth() === yest.getMonth() &&
    d.getDate() === yest.getDate()
  )
    return 'Yesterday';
  const diffDays = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (diffDays < 7) return 'Last 7 days';
  if (diffDays < 30) return 'Last 30 days';
  if (diffDays < 365) return 'This year';
  return 'Older';
}

                                                                          
                                                      
function rowStamp(ts: number): string {
  const b = timeBucket(ts);
  return b === 'Today' || b === 'Yesterday' ? formatTimeShort(ts) : formatDateShort(ts);
}

export function BrowserHistoryModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const { sessions, activeId } = useSessions();
  const session = sessions.find((s) => s.id === activeId);
  const [entries, setEntries] = useState<Awaited<ReturnType<typeof window.api.history.get>>['entries']>([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>('all');
  const [range, setRange] = useState<Range>('all');
  const [q, setQ] = useState('');

  async function refresh(initial = false) {
    if (initial) setLoading(true);
    try {
      const r = await window.api.history.get();
      setEntries(r.entries);
      setErr(null);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      if (initial) setLoading(false);
    }
  }
  useEffect(() => {
    if (open) {
      setErr(null);
      refresh(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const filtered = useMemo(() => {
    const now = Date.now();
    const cutoff =
      range === 'today' ? now - 86_400_000 : range === '7d' ? now - 7 * 86_400_000 : range === '30d' ? now - 30 * 86_400_000 : 0;
    const needle = q.trim().toLowerCase();
    return entries
      .filter(
        (e) =>
          (kind === 'all' || e.kind === kind) &&
          (!cutoff || e.ts >= cutoff) &&
          (!needle ||
            e.url.toLowerCase().includes(needle) ||
            (e.title || '').toLowerCase().includes(needle)),
      )
                                                                            
                                        
      .sort((a, b) => b.ts - a.ts);
  }, [entries, kind, range, q]);

  const grouped = useMemo(() => {
    const acc: Record<string, typeof entries> = {};
    for (const e of filtered) {
      const k = timeBucket(e.ts);
      (acc[k] = acc[k] || []).push(e);
    }
    return acc;
  }, [filtered]);

  function openUrl(url: string) {
                                                                                 
                                                                                  
                                                                  
                                                                                      
                                                                               
    if (session) {
      window.dispatchEvent(
        new CustomEvent('cab:browser-open-tab', { detail: { url, sessionId: session.id } }),
      );
    } else {
                                                                                 
                                                                        
      window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: url }));
    }
    onClose();
  }

  function openInCurrentTab(url: string) {
                                                                                
    window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: url }));
    onClose();
  }

  async function remove(id: string) {
                                                                           
    setEntries((prev) => prev.filter((e) => e.id !== id));
    let failure: string | null = null;
    try {
      await window.api.history.delete(id);
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
                                                                             
                                                                 
    await refresh();
    if (failure) setErr(`Delete failed: ${failure}`);
  }

  async function clearAll() {
    if (!(await ask.confirm('Clear all browser history?', { okLabel: 'Clear', danger: true }))) return;
    let failure: string | null = null;
    try {
      await window.api.history.clear();
    } catch (e) {
      failure = e instanceof Error ? e.message : String(e);
    }
    await refresh();
    if (failure) setErr(`Clear failed: ${failure}`);
  }

  function resetFilters() {
    setQ('');
    setKind('all');
    setRange('all');
  }

  const counts = useMemo(() => {
    const c: Record<Kind, number> = { all: entries.length, web: 0, app: 0, project: 0 };
    for (const e of entries) {
      if (e.kind === 'web' || e.kind === 'app' || e.kind === 'project') c[e.kind]++;
    }
    return c;
  }, [entries]);

  const plural = (n: number) => `${n} ${n === 1 ? 'entry' : 'entries'}`;
  const summary = loading
    ? 'Loading…'
    : filtered.length === entries.length
      ? plural(entries.length)
      : `${filtered.length} of ${plural(entries.length)}`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Browser history"
      icon={<HistoryIcon size={15} className="text-accent" />}
      size="lg"
      footer={
        <>
          <span className="mr-auto text-[11px] text-text-tertiary tabular-nums">{summary}</span>
          <button
            onClick={clearAll}
            disabled={entries.length === 0}
            className="h-8 px-3 rounded-md flex items-center gap-1.5 text-xs text-danger hover:bg-danger/10 border border-danger/20 transition-colors disabled:opacity-40 disabled:pointer-events-none"
          >
            <Eraser size={12} />
            Clear all
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {err && (
          <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words flex items-start gap-2 animate-fade-in">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            <span className="flex-1 min-w-0">{err}</span>
            <button
              onClick={() => refresh(true)}
              className="shrink-0 underline underline-offset-2 hover:opacity-80 transition-opacity"
            >
              Retry
            </button>
          </div>
        )}

        {                                                               }
        {entries.length > 0 && (
          <>
            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Search
                  size={13}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted pointer-events-none"
                />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Search titles and URLs"
                  aria-label="Search history by title or URL"
                  className="w-full h-9 pl-8 pr-8 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm text-text-primary transition-colors"
                />
                {q && (
                  <button
                    onClick={() => setQ('')}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 h-6 w-6 rounded flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors"
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
              <div className="shrink-0 w-36">
                <Select
                  size="md"
                  value={range}
                  onChange={(e) => setRange(e.target.value as Range)}
                  aria-label="Filter by time range"
                >
                  {(Object.keys(RANGE_LABELS) as Range[]).map((r) => (
                    <option key={r} value={r}>
                      {RANGE_LABELS[r]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter by kind">
              {(['all', 'web', 'app', 'project'] as Kind[]).map((k) => {
                const Icon = k === 'all' ? HistoryIcon : KIND_META[k as Exclude<Kind, 'all'>].icon;
                const label = k === 'all' ? 'All' : KIND_META[k as Exclude<Kind, 'all'>].label;
                const on = kind === k;
                return (
                  <button
                    key={k}
                    onClick={() => setKind(k)}
                    aria-pressed={on}
                    className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 transition-colors ${
                      on
                        ? 'border-accent/60 bg-accent/10 text-text-primary'
                        : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
                    }`}
                  >
                    <Icon size={11} className={on ? 'text-accent' : ''} />
                    {label}
                    <span className={`text-[10px] tabular-nums ${on ? 'text-accent' : 'text-text-muted'}`}>
                      {counts[k]}
                    </span>
                  </button>
                );
              })}
            </div>
          </>
        )}

        <div className="max-h-[55vh] overflow-y-auto -mx-1 px-1 scrollbar-thin">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-text-tertiary text-xs">
              <Loader2 size={14} className="animate-spin" />
              Loading history…
            </div>
          ) : entries.length === 0 ? (
                                                                                
            <div className="flex flex-col items-center gap-2 py-10 text-center animate-fade-in">
              <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                <HistoryIcon size={20} className="text-accent" />
              </div>
              <p className="text-sm font-medium text-text-primary">No browsing history yet</p>
              <p className="text-xs text-text-tertiary max-w-sm leading-relaxed">
                Pages you visit in the browser pane are recorded here so you can reopen them later.
              </p>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center gap-2.5 py-10 text-center animate-fade-in">
              <div className="h-12 w-12 rounded-2xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                <FilterX size={20} className="text-text-tertiary" />
              </div>
              <p className="text-sm font-medium text-text-primary">No entries match</p>
              <p className="text-xs text-text-tertiary">Try a different search, or reset the filters.</p>
              <button
                onClick={resetFilters}
                className="mt-0.5 h-8 px-3 rounded-lg bg-bg-elevated border border-border-subtle text-xs text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors flex items-center gap-1.5"
              >
                <FilterX size={12} />
                Reset filters
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {Object.entries(grouped).map(([bucket, list]) => (
                <div key={bucket}>
                  <div className="sticky top-0 z-10 bg-bg-overlay flex items-center gap-2 px-1 py-1.5">
                    <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">
                      {bucket}
                    </span>
                    <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                      {list.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {list.map((e) => {
                      const meta = KIND_META[e.kind as Exclude<Kind, 'all'>] || KIND_META.web;
                      const name = e.title || e.url;
                      return (
                        <div
                          key={e.id}
                          className="group relative flex items-center rounded-lg hover:bg-bg-hover focus-within:bg-bg-hover transition-colors"
                        >
                          {                                                       }
                          <button
                            onClick={() => openUrl(e.url)}
                            title="Open in a new browser tab"
                            aria-label={`Open ${name} in a new browser tab`}
                            className="flex-1 min-w-0 flex items-center gap-2.5 px-2 py-1.5 text-left outline-none"
                          >
                            <span
                              className="h-7 w-7 rounded-lg bg-bg-elevated border border-border-subtle flex items-center justify-center shrink-0"
                              aria-hidden="true"
                            >
                              <meta.icon size={13} className={meta.tone} />
                            </span>
                            <span className="flex-1 min-w-0">
                              <span className="block text-xs text-text-primary truncate">{name}</span>
                              <span className="block text-[10px] text-text-muted truncate font-mono">{e.url}</span>
                            </span>
                            <span className="text-[10px] text-text-muted shrink-0 tabular-nums">
                              {rowStamp(e.ts)}
                            </span>
                          </button>
                          {                                                  
                                                                                  }
                          <div className="flex items-center gap-0.5 pr-1.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                            <button
                              onClick={() => openInCurrentTab(e.url)}
                              title="Open in the current browser tab"
                              aria-label={`Open ${name} in the current browser tab`}
                              className="h-6 w-6 rounded flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-elevated transition-colors"
                            >
                              <ExternalLink size={12} />
                            </button>
                            <button
                              onClick={() => remove(e.id)}
                              title="Delete entry"
                              aria-label={`Delete history entry ${name}`}
                              className="h-6 w-6 rounded flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
