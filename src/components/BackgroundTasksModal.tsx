                                                                         
                                                                             
                                                                        
                                                      
  
                                                                             
                                                                           
                                                                           
                                                                            
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Square, Terminal as TerminalIcon, RefreshCw, ExternalLink, History } from 'lucide-react';
import { Modal } from './Modal';
import { ErrorState } from './ui';
import { useSessions } from '../stores/sessions';
import type { BoundedJobText, DurableSubagentJobRecord, ProcessSnapshot } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

function fmtUptime(ms: number): string {
  if (!ms || ms < 0) return '0s';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

function fmtBytes(n: number): string {
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

function truncate(s: string, max: number): string {
  if (!s) return '';
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

export function BackgroundTasksModal({ open, onClose }: Props) {
                                                                          
                                                                         
                                                              
  const [view, setView] = useState<'live' | 'history'>('live');
  const [procs, setProcs] = useState<ProcessSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [output, setOutput] = useState<string>('');
  const [logMeta, setLogMeta] = useState<{ status?: string; exitCode?: number | null } | null>(null);
  const [stopping, setStopping] = useState<Record<string, boolean>>({});
  const [loadingList, setLoadingList] = useState(false);
  const [listErr, setListErr] = useState<string | null>(null);

  const logRef = useRef<HTMLPreElement>(null);
                                                                               
                                                                           
                                   
  const stickToBottomRef = useRef(true);

  const refreshList = useCallback(async () => {
    try {
      const list = await window.api.processes.list();
      setProcs(Array.isArray(list) ? list : []);
                                                              
      setSelectedId((cur) => {
        if (cur && Array.isArray(list) && !list.some((p) => p.id === cur)) return null;
        return cur;
      });
      setListErr(null);
    } catch (e) {
                                                                               
                                                                                  
                                                                                  
      setProcs([]);
      setListErr(e instanceof Error ? e.message : String(e ?? 'process list failed'));
    }
  }, []);

  const fetchLogs = useCallback(async (id: string) => {
    try {
      const r = await window.api.processes.logs(id, 800);
      if (r && r.ok) {
        setOutput(r.output || '');
        setLogMeta({ status: r.status, exitCode: r.exitCode });
      } else {
        setOutput((prev) => (r && r.error ? `[log unavailable: ${r.error}]` : prev));
      }
    } catch {
                                                                             
    }
  }, []);

                                                                             
                                          
  useEffect(() => {
    if (!open || view !== 'live') return;
    setLoadingList(true);
    void refreshList().finally(() => setLoadingList(false));
    const t = window.setInterval(() => {
      void refreshList();
    }, 2000);
    return () => window.clearInterval(t);
  }, [open, view, refreshList]);

                                                                             
  useEffect(() => {
    if (!open || !selectedId) {
      setOutput('');
      setLogMeta(null);
      return;
    }
    stickToBottomRef.current = true;
    void fetchLogs(selectedId);
    const t = window.setInterval(() => {
      void fetchLogs(selectedId);
    }, 1500);
    return () => window.clearInterval(t);
  }, [open, selectedId, fetchLogs]);

                                                                               
                                        
  useEffect(() => {
    const el = logRef.current;
    if (!el) return;
    if (stickToBottomRef.current) el.scrollTop = el.scrollHeight;
  }, [output]);

                                                                           
                                                            
  useEffect(() => {
    if (open) return;
    setView('live');
    setSelectedId(null);
    setOutput('');
    setLogMeta(null);
    setProcs([]);
  }, [open]);

  function onLogScroll() {
    const el = logRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = dist < 40;
  }

  async function stopProc(id: string) {
    setStopping((s) => ({ ...s, [id]: true }));
    try {
      await window.api.processes.stop(id);
    } catch {
                                                                  
    } finally {
      setStopping((s) => {
        const next = { ...s };
        delete next[id];
        return next;
      });
      void refreshList();
      if (selectedId === id) void fetchLogs(id);
    }
  }

  const selected = procs.find((p) => p.id === selectedId) || null;

                                                                                      
                                                  
  function openInBrowser(url: string) {
    try { useSessions.getState().setLayout({ browserVisible: true }); } catch {}
    onClose();
    setTimeout(() => { try { window.dispatchEvent(new CustomEvent('cab:navigate-browser', { detail: url })); } catch {} }, 80);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Background tasks"
      size="xl"
      icon={<Activity size={16} className="text-accent" aria-hidden="true" />}
    >
      {                                                                       }
      <div className="flex items-center gap-1.5 mb-3" role="group" aria-label="Background tasks view">
        <button
          onClick={() => setView('live')}
          aria-pressed={view === 'live'}
          className={`h-7 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
            view === 'live'
              ? 'border-accent/60 bg-accent/10 text-text-primary'
              : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
          }`}
        >
          <TerminalIcon size={12} aria-hidden="true" /> Live processes
        </button>
        <button
          onClick={() => setView('history')}
          aria-pressed={view === 'history'}
          className={`h-7 px-2.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 transition-colors ${
            view === 'history'
              ? 'border-accent/60 bg-accent/10 text-text-primary'
              : 'border-border-subtle bg-bg-elevated text-text-secondary hover:text-text-primary hover:border-border'
          }`}
        >
          <History size={12} aria-hidden="true" /> Job history
        </button>
      </div>

      {view === 'history' ? (
        <JobHistoryView active={open && view === 'history'} />
      ) : (
      <div className="flex gap-4 h-[60vh] min-h-[360px]">
        {                        }
        <div className="w-[300px] shrink-0 flex flex-col rounded-xl border border-border-subtle bg-bg-elevated overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle shrink-0">
            <span className="text-xs font-medium text-text-secondary">
              {procs.length} {procs.length === 1 ? 'process' : 'processes'}
            </span>
            <button
              onClick={() => {
                setLoadingList(true);
                void refreshList().finally(() => setLoadingList(false));
              }}
              className="p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition"
              aria-label="Refresh process list"
              title="Refresh"
            >
              <RefreshCw size={13} className={loadingList ? 'animate-spin' : ''} aria-hidden="true" />
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {listErr ? (
              <ErrorState
                title="Couldn't read background processes"
                description={`This list is not the truth — something may still be running. ${listErr}`}
                onRetry={() => {
                  setLoadingList(true);
                  void refreshList().finally(() => setLoadingList(false));
                }}
              />
            ) : procs.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center gap-2 px-4 text-center">
                <TerminalIcon size={22} className="text-text-tertiary opacity-50" aria-hidden="true" />
                <p className="text-sm text-text-secondary">No background processes</p>
                <p className="text-xs text-text-tertiary">
                  Dev servers and watchers the agent starts will show up here.
                </p>
              </div>
            ) : (
              <ul className="p-1.5 space-y-1">
                {procs.map((p) => {
                  const isSel = p.id === selectedId;
                  const running = p.status === 'running';
                  return (
                    <li key={p.id}>
                      {                                                         
                                                                                 
                                               }
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedId(p.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedId(p.id);
                          }
                        }}
                        className={`w-full text-left px-2.5 py-2 rounded-lg border transition cursor-pointer ${
                          isSel
                            ? 'border-accent/40 bg-accent/10'
                            : 'border-transparent hover:bg-bg-hover'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              running ? 'bg-success animate-pulse' : 'bg-text-tertiary'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="text-sm font-medium text-text-primary truncate flex-1">
                            {p.name || 'process'}
                          </span>
                          {running && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!stopping[p.id]) void stopProc(p.id);
                              }}
                              className="shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-danger hover:bg-danger/15 transition cursor-pointer"
                              title="Stop this process"
                            >
                              <Square size={9} aria-hidden="true" />
                              {stopping[p.id] ? '…' : 'Stop'}
                            </button>
                          )}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-text-tertiary">
                          <span>{running ? fmtUptime(p.uptimeMs) : `exited${p.exitCode != null ? ` (${p.exitCode})` : ''}`}</span>
                          {p.pid != null && <span>pid {p.pid}</span>}
                        </div>
                        <div className="mt-0.5 text-[11px] font-mono text-text-tertiary truncate">
                          {truncate(p.command || '', 48)}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {                        }
        <div className="flex-1 min-w-0 flex flex-col rounded-xl border border-border-subtle bg-bg-base overflow-hidden">
          {selected ? (
            <>
              <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-border-subtle bg-bg-elevated shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        selected.status === 'running' ? 'bg-success animate-pulse' : 'bg-text-tertiary'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="text-sm font-medium text-text-primary truncate">{selected.name || 'process'}</span>
                  </div>
                  <div className="mt-0.5 text-[11px] font-mono text-text-tertiary truncate" title={selected.command}>
                    {truncate(selected.command || '', 90)}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {selected.url && (
                    <button
                      onClick={() => openInBrowser(selected.url!)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-accent border border-accent/30 hover:bg-accent/15 transition"
                      title={`Open ${selected.url} in the browser pane`}
                    >
                      <ExternalLink size={11} aria-hidden="true" />
                      Open
                    </button>
                  )}
                  {selected.status === 'running' && (
                    <button
                      onClick={() => {
                        if (!stopping[selected.id]) void stopProc(selected.id);
                      }}
                      disabled={!!stopping[selected.id]}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-danger border border-danger/30 hover:bg-danger/15 transition disabled:opacity-50"
                    >
                      <Square size={11} aria-hidden="true" />
                      {stopping[selected.id] ? 'Stopping' : 'Stop'}
                    </button>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3 px-3 py-1.5 border-b border-border-subtle text-[11px] text-text-tertiary shrink-0">
                {selected.cwd && <span className="font-mono truncate" title={selected.cwd}>{truncate(selected.cwd, 50)}</span>}
                <span className="ml-auto">{fmtBytes(selected.outputBytes || 0)} output</span>
                {logMeta?.status === 'exited' && (
                  <span className="text-text-secondary">exit {logMeta.exitCode != null ? logMeta.exitCode : '?'}</span>
                )}
              </div>
              <pre
                ref={logRef}
                onScroll={onLogScroll}
                className="flex-1 overflow-auto m-0 p-3 text-[12px] leading-relaxed font-mono text-text-secondary whitespace-pre-wrap break-words"
              >
                {output || (selected.status === 'running' ? 'Waiting for output…' : 'No output captured.')}
              </pre>
            </>
          ) : (
            <div className="h-full flex flex-col items-center justify-center gap-2 px-6 text-center">
              <TerminalIcon size={26} className="text-text-tertiary opacity-40" aria-hidden="true" />
              <p className="text-sm text-text-secondary">Select a process to view its live output</p>
            </div>
          )}
        </div>
      </div>
      )}
    </Modal>
  );
}

                                                                        
                                                                         
                                                                        

const JOB_STATUS_STYLE: Record<DurableSubagentJobRecord['status'], { dot: string; text: string; label: string }> = {
  running: { dot: 'bg-success animate-pulse', text: 'text-success', label: 'running' },
  done: { dot: 'bg-success', text: 'text-success', label: 'done' },
  error: { dot: 'bg-danger', text: 'text-danger', label: 'error' },
  interrupted: { dot: 'bg-warn', text: 'text-warn', label: 'interrupted' },
};

function fmtJobDuration(job: DurableSubagentJobRecord): string {
  const end = job.endedAt ?? Date.now();
  const s = Math.max(0, Math.round((end - job.createdAt) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

                                                                            
                                                                             
                                                         
function BoundedTextBlock({ label, bounded }: { label: string; bounded: BoundedJobText }) {
  return (
    <div>
      <div className="text-[11px] font-medium text-text-tertiary uppercase tracking-wide mb-1">{label}</div>
      {bounded.truncated && (
        <div role="note" className="mb-1.5 px-2 py-1 rounded-md border border-warn/30 bg-warn/10 text-[11px] text-warn">
          Truncated — showing {bounded.text.length.toLocaleString()} of {bounded.originalChars.toLocaleString()} characters
          from the original.
        </div>
      )}
      <pre className="max-h-56 overflow-y-auto m-0 p-2.5 rounded-lg border border-border-subtle bg-bg-base text-[12px] leading-relaxed font-mono text-text-secondary whitespace-pre-wrap break-words">
        {bounded.text || '(empty)'}
      </pre>
    </div>
  );
}

function JobHistoryView({ active }: { active: boolean }) {
  const [jobs, setJobs] = useState<DurableSubagentJobRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [detail, setDetail] = useState<DurableSubagentJobRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await window.api.subagentJobs.history(200);
                                                  
      setJobs((Array.isArray(list) ? list : []).slice().sort((a, b) => b.createdAt - a.createdAt));
    } catch (e: any) {
      setError(e?.message || 'Failed to load job history');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadJobs();
  }, [active, loadJobs]);

                                                                              
                                               
  useEffect(() => {
    if (!selectedJobId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    window.api.subagentJobs
      .get(selectedJobId)
      .then((rec) => {
        if (!cancelled) setDetail(rec);
      })
      .catch(() => {
        if (!cancelled) setDetail(null);
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedJobId]);

  return (
    <div className="flex gap-4 h-[60vh] min-h-[360px]">
      {                                          }
      <div className="w-[300px] shrink-0 flex flex-col rounded-xl border border-border-subtle bg-bg-elevated overflow-hidden">
        <div className="flex items-center justify-between px-3 py-2 border-b border-border-subtle shrink-0">
          <span className="text-xs font-medium text-text-secondary">
            {jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}
          </span>
          <button
            onClick={() => void loadJobs()}
            className="p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition"
            aria-label="Refresh job history"
            title="Refresh"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {error ? (
                                                                     
            <ErrorState title="Couldn't load job history" description={error} onRetry={loadJobs} />
          ) : jobs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 px-4 text-center">
              <History size={22} className="text-text-tertiary opacity-50" aria-hidden="true" />
              <p className="text-sm text-text-secondary">No recorded jobs yet</p>
              <p className="text-xs text-text-tertiary">
                Sub-agent jobs are recorded durably and survive restarts.
              </p>
            </div>
          ) : (
            <ul className="p-1.5 space-y-1">
              {jobs.map((j) => {
                const isSel = j.id === selectedJobId;
                const st = JOB_STATUS_STYLE[j.status] || JOB_STATUS_STYLE.done;
                return (
                  <li key={j.id}>
                    <button
                      onClick={() => setSelectedJobId(j.id)}
                      aria-label={`View job ${j.title || j.id}`}
                      className={`w-full text-left px-2.5 py-2 rounded-lg border transition cursor-pointer ${
                        isSel ? 'border-accent/40 bg-accent/10' : 'border-transparent hover:bg-bg-hover'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full shrink-0 ${st.dot}`} aria-hidden="true" />
                        <span className="text-sm font-medium text-text-primary truncate flex-1">
                          {j.title || j.id}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 pl-4 text-[11px] text-text-tertiary">
                        <span className="truncate">{j.model}</span>
                        <span aria-hidden="true">·</span>
                        <span>{j.provider}</span>
                        <span aria-hidden="true">·</span>
                        <span className={st.text}>{st.label}</span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{fmtJobDuration(j)}</span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {                       }
      <div className="flex-1 min-w-0 flex flex-col rounded-xl border border-border-subtle bg-bg-elevated overflow-hidden">
        {detailLoading ? (
          <div className="h-full flex items-center justify-center">
            <RefreshCw size={16} className="animate-spin text-text-tertiary" aria-hidden="true" />
            <span className="sr-only">Loading job detail</span>
          </div>
        ) : detail ? (
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-text-primary break-words">{detail.title || detail.id}</h3>
              <div className="flex items-center gap-1.5 mt-1 text-[11px] text-text-tertiary flex-wrap">
                <span>{detail.model}</span>
                <span aria-hidden="true">·</span>
                <span>{detail.provider}</span>
                <span aria-hidden="true">·</span>
                <span className={(JOB_STATUS_STYLE[detail.status] || JOB_STATUS_STYLE.done).text}>
                  {detail.status}
                </span>
                <span aria-hidden="true">·</span>
                <span>{new Date(detail.createdAt).toLocaleString()}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{fmtJobDuration(detail)}</span>
              </div>
            </div>
            <BoundedTextBlock label="Brief" bounded={detail.brief} />
            <div>
              <div className="text-[11px] font-medium text-text-tertiary uppercase tracking-wide mb-1">
                Tool calls ({detail.toolCallSummary.length})
              </div>
              {detail.toolCallSummary.length === 0 ? (
                <p className="text-xs text-text-tertiary">No tool calls recorded.</p>
              ) : (
                <ul className="max-h-40 overflow-y-auto rounded-lg border border-border-subtle bg-bg-base p-2 space-y-0.5">
                  {detail.toolCallSummary.map((line, i) => (
                    <li key={i} className="text-[12px] font-mono text-text-secondary break-words">
                      {line}
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <BoundedTextBlock label="Final output" bounded={detail.finalOutput} />
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center gap-2 text-center px-6">
            <History size={22} className="text-text-tertiary opacity-50" aria-hidden="true" />
            <p className="text-sm text-text-secondary">Select a job to view its brief, tool calls and final output</p>
          </div>
        )}
      </div>
    </div>
  );
}
