import { useEffect, useMemo, useRef, useState } from 'react';
import { copyText as copyToClipboard } from '../lib/clipboard';
import {
  Check,
  Download,
  Filter,
  Globe,
  Loader2,
  MousePointerClick,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import { formatTimeWithSeconds } from '../lib/formatDate';

interface NetEvent {
  id: string;
  webContentsId: number;
  ts: number;
  method: string;
  url: string;
  resourceType: string;
  status?: number;
  statusLine?: string;
  fromCache?: boolean;
  bytes?: number;
  durationMs?: number;
  error?: string;
}

                                                                             
                                 
type TrafficFilter = 'all' | 'xhr' | 'doc' | 'script' | 'image' | 'stylesheet' | 'media' | 'other';

const FILTERS = ['all', 'xhr', 'doc', 'script', 'image', 'stylesheet', 'media', 'other'] as const;

const FILTER_MAP: Record<TrafficFilter, (rt: string) => boolean> = {
  all: () => true,
  xhr: (r) => r === 'xhr' || r === 'fetch',
  doc: (r) => r === 'mainFrame' || r === 'subFrame',
  script: (r) => r === 'script',
  image: (r) => r === 'image',
  stylesheet: (r) => r === 'stylesheet',
  media: (r) => r === 'media',
  other: (r) =>
    !['xhr', 'fetch', 'mainFrame', 'subFrame', 'script', 'image', 'stylesheet', 'media'].includes(r),
};

                                                                                    
function statusToneText(e: NetEvent): string {
  if (e.error) return 'text-danger';
  if (e.status == null) return 'text-text-muted';
  if (e.status >= 400) return 'text-danger';
  if (e.status >= 300) return 'text-warn';
  return 'text-success';
}

function statusToneDot(e: NetEvent): string {
  if (e.error) return 'bg-danger';
  if (e.status == null) return 'bg-text-muted';
  if (e.status >= 400) return 'bg-danger';
  if (e.status >= 300) return 'bg-warn';
  return 'bg-success';
}

function statusText(e: NetEvent): string {
  if (e.error) return 'ERR';
  return e.status != null ? String(e.status) : '…';
}

function fmtBytes(n?: number): string {
  if (n == null || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1048576).toFixed(1)} MB`;
}

function fmtMs(n?: number): string {
  if (n == null) return '';
  if (n < 1000) return `${n}ms`;
  return `${(n / 1000).toFixed(2)}s`;
}

                                                        
                                             
const GRID = 'grid grid-cols-[52px_52px_minmax(0,1fr)_64px_60px_60px] gap-2 px-2.5';

const iconBtnCls =
  'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors disabled:opacity-30 disabled:pointer-events-none';
const iconBtnDangerCls =
  'h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors disabled:opacity-30 disabled:pointer-events-none';
const copyBtnCls =
  'w-full h-7 rounded-md bg-bg-input hover:bg-bg-hover border border-border-subtle text-text-secondary hover:text-text-primary text-[11px] transition-colors flex items-center justify-center gap-1.5';

interface Props {
  open: boolean;
  onClose: () => void;
}

export function NetworkPanel({ open, onClose }: Props) {
  const [events, setEvents] = useState<NetEvent[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [filter, setFilter] = useState<TrafficFilter>('all');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copied, setCopied] = useState<'url' | 'curl' | null>(null);
  const [copyErr, setCopyErr] = useState<'url' | 'curl' | null>(null);                          
  const listRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);
                                                                              
                                                             
  const pendingRef = useRef<NetEvent[]>([]);
  const flushScheduledRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    let cancel = false;
    let rafId: number | null = null;
    setLoaded(false);
    window.api.network
      .list()
      .then((list) => {
        if (!cancel) {
          setEvents(list);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (!cancel) setLoaded(true);
      });
    const off = window.api.network.onEvent((ev) => {
      if (cancel) return;
      pendingRef.current.push(ev);
      if (!flushScheduledRef.current) {
        flushScheduledRef.current = true;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          flushScheduledRef.current = false;
                                                                              
                                                                  
          if (cancel) {
            pendingRef.current = [];
            return;
          }
          if (pendingRef.current.length === 0) return;
          const batch = pendingRef.current.slice();
          pendingRef.current = [];
          setEvents((prev) => {
                                                                             
                                              
            const map = new Map<string, NetEvent>();
            for (const e of prev) map.set(e.id, e);
            for (const e of batch) {
              const cur = map.get(e.id);
              map.set(e.id, cur ? { ...cur, ...e } : e);
            }
            const arr = Array.from(map.values()).sort((a, b) => a.ts - b.ts);
            return arr.length > 500 ? arr.slice(-500) : arr;
          });
        });
      }
    });
    return () => {
      cancel = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      pendingRef.current = [];
      flushScheduledRef.current = false;
      off();
    };
  }, [open]);

  useEffect(
    () => () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    },
    [],
  );

                                                                   
  useEffect(() => {
    setCopied(null);
    setCopyErr(null);       
  }, [selectedId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return events.filter((e) => {
      if (!FILTER_MAP[filter](e.resourceType)) return false;
      if (q && !e.url.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [events, filter, search]);

                                                                             
                                                                            
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distance < 50) el.scrollTop = el.scrollHeight;
  }, [filtered.length]);

  const selected = selectedId ? events.find((e) => e.id === selectedId) : null;

  function clear() {
    window.api.network.clear();
    setEvents([]);
    setSelectedId(null);
  }

                                                                               
                                                                       
  async function copyText(kind: 'url' | 'curl', text: string) {
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    if (await copyToClipboard(text)) {
      setCopied(kind);
      setCopyErr(null);
    } else {
      setCopyErr(kind);
      setCopied(null);
    }
    copyTimerRef.current = window.setTimeout(() => {
      setCopied(null);
      setCopyErr(null);
    }, 1400);
  }

  function exportHar() {
    const har = {
      log: {
        version: '1.2',
        creator: { name: 'Apex', version: '1.0' },
        entries: events.map((e) => ({
          startedDateTime: new Date(e.ts).toISOString(),
          time: e.durationMs || 0,
          request: { method: e.method, url: e.url, headers: [] },
          response: {
            status: e.status || 0,
            statusText: e.statusLine || '',
            content: { size: e.bytes || 0, mimeType: '' },
          },
          cache: e.fromCache ? { afterRequest: {} } : {},
          timings: { send: 0, wait: e.durationMs || 0, receive: 0 },
        })),
      },
    };
    const blob = new Blob([JSON.stringify(har, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `network-${Date.now()}.har`;
    a.click();
    URL.revokeObjectURL(url);
  }

  if (!open) return null;

  return (
    <div className="absolute inset-x-2 bottom-2 top-14 z-30 flex flex-col bg-bg-panel border border-border rounded-xl shadow-e4 overflow-hidden animate-scale-in">
      {                                                    }
      <div className="h-10 shrink-0 flex items-center gap-2 pl-2.5 pr-2 border-b border-border-subtle bg-bg-elevated/60">
        <span className="h-6 w-6 rounded-md bg-accent/15 border border-accent/30 flex items-center justify-center shrink-0">
          <Wifi size={12} className="text-accent" />
        </span>
        <span className="text-xs font-semibold text-text-primary">Network</span>
        <span className="h-4 px-1.5 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center tabular-nums">
          {filtered.length}/{events.length}
        </span>
        <div className="flex-1" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter by URL…"
          aria-label="Filter requests by URL"
          className="h-6 w-44 min-w-0 px-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary placeholder:text-text-muted transition-colors"
        />
        <button
          onClick={exportHar}
          disabled={events.length === 0}
          className={iconBtnCls}
          title="Export as HAR"
          aria-label="Export capture as HAR file"
        >
          <Download size={12} />
        </button>
        <button
          onClick={clear}
          disabled={events.length === 0}
          className={iconBtnDangerCls}
          title="Clear capture"
          aria-label="Clear captured requests"
        >
          <Trash2 size={12} />
        </button>
        <button
          onClick={onClose}
          className={iconBtnCls}
          title="Close (F12 again)"
          aria-label="Close network panel"
        >
          <X size={12} />
        </button>
      </div>

      {                                          }
      <div className="shrink-0 flex items-center gap-1 px-2.5 py-1.5 border-b border-border-subtle overflow-x-auto scrollbar-thin">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`h-5 px-2 rounded-full text-[10px] uppercase tracking-wider whitespace-nowrap transition-colors ${
              filter === f
                ? 'bg-accent text-accent-foreground font-semibold'
                : 'bg-bg-input text-text-tertiary hover:text-text-primary hover:bg-bg-hover'
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      <div className="flex-1 grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_300px] overflow-hidden">
        {                            }
        <div ref={listRef} className="overflow-y-auto font-mono text-[11px] scrollbar-thin">
          <div
            className={`${GRID} sticky top-0 z-[1] py-1 bg-bg-elevated border-b border-border-subtle text-[10px] uppercase tracking-wider text-text-muted font-sans`}
          >
            <span>Method</span>
            <span>Status</span>
            <span>URL</span>
            <span>Type</span>
            <span className="text-right">Size</span>
            <span className="text-right">Time</span>
          </div>

          {!loaded ? (
            <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs font-sans">
              <Loader2 size={14} className="animate-spin" /> Loading capture…
            </div>
          ) : filtered.length === 0 ? (
            events.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 py-12 px-4 text-center font-sans animate-fade-in">
                <div className="h-11 w-11 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                  <Globe size={18} className="text-accent" />
                </div>
                <p className="text-[13px] font-medium text-text-primary">No requests captured yet</p>
                <p className="text-[11px] text-text-tertiary max-w-60 leading-relaxed">
                  Browse in the pane behind this panel. Live traffic shows up here as it happens.
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2.5 py-12 px-4 text-center font-sans animate-fade-in">
                <div className="h-11 w-11 rounded-2xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                  <Filter size={18} className="text-text-tertiary" />
                </div>
                <p className="text-[13px] font-medium text-text-primary">Nothing matches</p>
                <p className="text-[11px] text-text-tertiary tabular-nums">
                  {events.length} captured request{events.length === 1 ? '' : 's'} hidden by the current filter.
                </p>
                <button
                  onClick={() => {
                    setFilter('all');
                    setSearch('');
                  }}
                  className="h-7 px-3 rounded-md bg-bg-elevated border border-border-subtle text-[11px] text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
                >
                  Reset filters
                </button>
              </div>
            )
          ) : (
            filtered.map((e) => (
              <button
                key={e.id}
                type="button"
                onClick={() => setSelectedId(e.id)}
                aria-pressed={selectedId === e.id}
                className={`${GRID} w-full items-center text-left py-1 border-b border-border-subtle/30 transition-colors ${
                  selectedId === e.id ? 'bg-accent/15' : 'hover:bg-bg-hover'
                }`}
              >
                <span className="text-text-secondary font-semibold truncate">{e.method}</span>
                <span className={`flex items-center gap-1.5 tabular-nums ${statusToneText(e)}`}>
                  <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${statusToneDot(e)}`} />
                  {statusText(e)}
                </span>
                <span className="truncate text-text-secondary" title={e.url}>
                  {e.url}
                </span>
                <span className="text-text-muted truncate">{e.resourceType}</span>
                <span className="text-right text-text-muted tabular-nums">
                  {e.fromCache ? 'cache' : fmtBytes(e.bytes)}
                </span>
                <span className="text-right text-text-muted tabular-nums">{fmtMs(e.durationMs)}</span>
              </button>
            ))
          )}
        </div>

        {                           }
        <div className="border-l border-border-subtle overflow-y-auto bg-bg-base p-3 scrollbar-thin">
          {selected ? (
            <div className="space-y-2.5 text-[11px] animate-fade-in">
              <div>
                <DetailLabel>URL</DetailLabel>
                <div className="font-mono break-all text-text-primary leading-relaxed">{selected.url}</div>
              </div>
              <div>
                <DetailLabel>Status</DetailLabel>
                <div className={`font-mono break-all flex items-center gap-1.5 ${statusToneText(selected)}`}>
                  <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${statusToneDot(selected)}`} />
                  {selected.statusLine || (selected.status != null ? String(selected.status) : 'pending')}
                </div>
              </div>
              <Row label="Method" value={selected.method} />
              <Row label="Type" value={selected.resourceType} />
              <Row label="Size" value={selected.bytes != null ? fmtBytes(selected.bytes) || '0 B' : '-'} />
              <Row label="Duration" value={selected.durationMs != null ? fmtMs(selected.durationMs) : '-'} />
              <Row label="From cache" value={selected.fromCache ? 'yes' : 'no'} />
              {selected.error && <Row label="Error" value={selected.error} danger />}
              <Row label="Started" value={formatTimeWithSeconds(selected.ts)} />
              <div className="pt-1.5 space-y-1.5">
                <button
                  onClick={() => copyText('url', selected.url)}
                  className={copyBtnCls}
                  aria-label="Copy request URL"
                >
                  {copied === 'url' ? (
                    <>
                      <Check size={11} className="text-success" /> Copied
                    </>
                  ) : copyErr === 'url' ? (
                    <span className="text-danger">Copy failed</span>
                  ) : (
                    'Copy URL'
                  )}
                </button>
                <button
                  onClick={() =>
                    copyText('curl', `curl -X ${selected.method} '${selected.url.replace(/'/g, `'\\''`)}'`)
                  }
                  className={copyBtnCls}
                  aria-label="Copy request as cURL command"
                >
                  {copied === 'curl' ? (
                    <>
                      <Check size={11} className="text-success" /> Copied
                    </>
                  ) : copyErr === 'curl' ? (
                    <span className="text-danger">Copy failed</span>
                  ) : (
                    'Copy as cURL'
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="h-full flex flex-col items-center justify-center gap-2.5 text-center py-10 animate-fade-in">
              <div className="h-10 w-10 rounded-2xl bg-bg-elevated border border-border-subtle flex items-center justify-center">
                <MousePointerClick size={16} className="text-text-tertiary" />
              </div>
              <p className="text-xs font-medium text-text-secondary">No request selected</p>
              <p className="text-[10px] text-text-muted max-w-44 leading-relaxed">
                Click a row to inspect status, timing, and size.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function DetailLabel({ children }: { children: React.ReactNode }) {
  return (
    <div className="text-[9px] uppercase tracking-[0.14em] text-text-muted font-semibold mb-0.5">{children}</div>
  );
}

function Row({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div>
      <DetailLabel>{label}</DetailLabel>
      <div className={`font-mono break-all ${danger ? 'text-danger' : 'text-text-secondary'}`}>{value}</div>
    </div>
  );
}
