                                                                            
                      
import { useEffect, useState } from 'react';
import { Info, ExternalLink, FolderOpen, RefreshCw, Check, AlertCircle, Copy, Download, RotateCcw, History, ChevronDown, ChevronRight } from 'lucide-react';
import { Modal, Button, Input, Skeleton, cn, focusRing } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { Logo } from './Logo';
import type { ReleaseEntry, ReleaseHistory, ReleaseHistoryResult } from '../types';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const RELEASE_DETAIL_FALLBACK = 'Details weren’t recorded for this release.';

interface Props {
  open: boolean;
  onClose: () => void;
}

type CheckState =
  | { status: 'checking' }
  | ({ status: 'ready' } & UpdateStatus)
  | { status: 'error'; message: string };

type ChannelInfo = Awaited<ReturnType<typeof window.api.app.channelInfo>>;
type UpdateStatus = Awaited<ReturnType<typeof window.api.app.updateStatus>>;
type UpdateProgress = {
  phase: 'scan' | 'copy' | 'hash' | 'complete';
  bytesDone: number;
  bytesTotal: number;
  filesDone: number;
  filesTotal: number;
};

function formatUpdateBytes(value: number): string {
  const bytes = Number.isFinite(value) && value > 0 ? value : 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function AboutModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const safeTimeout = useSafeTimeout();
  const [version, setVersion] = useState('');
  const [channel, setChannel] = useState<ChannelInfo | null>(null);
  const [check, setCheck] = useState<CheckState | null>(null);
  const [history, setHistory] = useState<ReleaseHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(12);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [search, setSearch] = useState('');
                                    
  const onSearch = (v: string) => { setSearch(v); setVisibleCount(12); };
  const [copied, setCopied] = useState<false | 'copied' | 'failed'>(false);
  const [restarting, setRestarting] = useState(false);
  const [showChangelog, setShowChangelog] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);

  useEffect(() => {
    if (!open) return;
    window.api.app.version().then(setVersion).catch(() => setVersion('?'));
    window.api.app.channelInfo().then(setChannel).catch(() => setChannel(null));
    setCheck(null);
    setCopied(false);
    setShowChangelog(false);
                                                                                 
                                                                               
                                                                           
    window.api.app.updateStatus()
      .then((r) => { if (!r.error) setCheck({ status: 'ready', ...r }); })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    return window.api.app.onUpdaterState((state) => {
      if (
        state.state === 'staging'
        && state.phase
        && Number.isFinite(state.bytesDone)
        && Number.isFinite(state.bytesTotal)
        && Number.isFinite(state.filesDone)
        && Number.isFinite(state.filesTotal)
      ) {
        setUpdateProgress({
          phase: state.phase,
          bytesDone: Number(state.bytesDone),
          bytesTotal: Number(state.bytesTotal),
          filesDone: Number(state.filesDone),
          filesTotal: Number(state.filesTotal),
        });
      } else if (state.state === 'staged' || state.state === 'error') {
        setUpdateProgress(null);
                                                                                
                                                                            
        void refreshUpdateState();
      }
    });
  }, [open]);

  async function doCheck() {
    setCheck({ status: 'checking' });
    try {
      const r = await window.api.app.updateStatus();
      if (r.error) setCheck({ status: 'error', message: r.error });
      else setCheck({ status: 'ready', ...r });
    } catch (e) {
      setCheck({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  async function refreshUpdateState() {
    const r = await window.api.app.updateStatus();
    if (r.error) setCheck({ status: 'error', message: r.error });
    else setCheck({ status: 'ready', ...r });
  }

  async function doStage() {
    setCheck({ status: 'checking' });
    setUpdateProgress(null);
    try {
      const r = await window.api.app.stageUpdate();
      if (r.error) setCheck({ status: 'error', message: r.error });
      else await refreshUpdateState();
    } catch (e) {
      setCheck({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  }

  async function doApply() {
    if (
      !(await ask.confirm(`Restart ${channel?.displayName || 'Apex'} and apply the staged update?`, {
        okLabel: 'Restart to update',
      }))
    ) return;
    setRestarting(true);
    try {
      const r = await window.api.app.applyUpdate();
      if (!r.ok) setCheck({ status: 'error', message: r.error || 'Update apply failed.' });
    } catch (e) {
      setCheck({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      setRestarting(false);
    }
  }

  async function doRollback() {
    if (
      !(await ask.confirm(`Restart ${channel?.displayName || 'Apex'} and roll back to the previous build?`, {
        okLabel: 'Restart and roll back',
      }))
    ) return;
    setRestarting(true);
    try {
      const r = await window.api.app.rollbackUpdate();
      if (!r.ok) setCheck({ status: 'error', message: r.error || 'Rollback failed.' });
    } catch (e) {
      setCheck({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    } finally {
      setRestarting(false);
    }
  }

  async function copyVersion() {
    try {
      await window.api.clipboard.writeText(`${channel?.displayName || 'Apex'} v${version}`);
      setCopied('copied');
    } catch {
      setCopied('failed');
    }
    safeTimeout(() => setCopied(false), 1500);
  }

  async function loadHistory() {
    if (history || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res: ReleaseHistoryResult = await window.api.app.releaseHistory();
      if ('schemaVersion' in res) {
        setHistory(res);
      } else {
        setHistoryError(res.error || 'Invalid release history');
      }
    } catch (e) {
      setHistoryError(e instanceof Error ? e.message : String(e));
    } finally {
      setHistoryLoading(false);
    }
  }

  function toggle(versionKey: string) {
    setExpanded((prev) => ({ ...prev, [versionKey]: !prev[versionKey] }));
  }

  const filteredReleases: ReleaseEntry[] = (history?.releases || []).filter((r) => {
    if (!search) return true;
    const q = search.toLowerCase();
    const hay = `v${r.version} ${r.date} ${r.title} ${r.summary} ${r.categories.map((c) => c.name + ' ' + c.items.join(' ')).join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
  const visibleReleases = filteredReleases.slice(0, visibleCount);

  return (
    <Modal open={open} onClose={onClose} title="About" icon={<Info size={15} className="text-accent" />}>
      <div className="flex flex-col gap-4">
        {                          }
        <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 flex items-center gap-3.5">
          <Logo size={48} />
          <div className="flex-1 min-w-0">
            <div className="text-base font-semibold text-text-primary leading-tight">
              {channel?.displayName || 'Apex'}
            </div>
            <div className="mt-1 flex items-center gap-1.5">
              <span className="inline-flex items-center h-[20px] px-2 rounded-full bg-bg-elevated border border-border-subtle text-[10px] font-mono text-text-secondary">
                v{version || '…'}
              </span>
              {channel && (
                <span
                  className={`inline-flex items-center h-[20px] px-2 rounded-full border text-[10px] font-semibold uppercase tracking-wider ${
                    channel.channel === 'dev'
                      ? 'bg-warn/10 border-warn/30 text-warn'
                      : 'bg-success/10 border-success/30 text-success'
                  }`}
                  title={`Package: ${channel.packageName}; userData: ${channel.userDataName}`}
                >
                  {channel.channel === 'dev' ? 'Dev' : 'Production'}
                </span>
              )}
              <button
                onClick={copyVersion}
                className="h-5 w-5 rounded flex items-center justify-center text-text-muted hover:text-text-primary hover:bg-bg-hover transition-colors"
                title={copied === 'failed' ? 'Copy failed' : 'Copy version'}
                aria-label={copied === 'copied' ? 'Version copied' : copied === 'failed' ? 'Copy failed' : 'Copy version to clipboard'}
              >
                {copied === 'copied' ? (
                  <Check size={10} className="text-success" />
                ) : copied === 'failed' ? (
                  <AlertCircle size={10} className="text-danger" />
                ) : (
                  <Copy size={10} />
                )}
              </button>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  const next = !showChangelog;
                  setShowChangelog(next);
                  if (next) loadHistory();
                }}
                className="ml-1"
                aria-label="View full changelog and release history"
                aria-expanded={showChangelog}
                aria-controls="release-history-panel"
              >
                <History size={10} /> What's new
              </Button>
            </div>
          </div>
        </div>

        {showChangelog && (
          <div id="release-history-panel" className="rounded-xl border border-border-subtle bg-bg-panel p-3 flex flex-col gap-2 max-h-96 overflow-hidden" role="region" aria-label="Release history">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-text-primary">Release history</div>
              <Input
                type="text"
                value={search}
                onChange={(e) => onSearch(e.target.value)}
                placeholder="Search releases…"
                className="w-full sm:w-48"
                aria-label="Search release history"
              />
            </div>
            {historyLoading && (
              <div className="space-y-2 py-2" role="status" aria-live="polite" aria-label="Loading release history">
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-5/6" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            )}
            {historyError && <div className="text-[11px] text-danger py-2">Error: {historyError}</div>}
            {!historyLoading && !historyError && (!history || history.releases.length === 0) && (
              <div className="text-[11px] text-text-muted py-4 text-center">No release history available.</div>
            )}
            {!historyLoading && !historyError && history && history.releases.length > 0 && (
              filteredReleases.length === 0 && (
                <div className="text-[11px] text-text-muted py-4 text-center">No results.</div>
              )
            )}
            {!historyLoading && !historyError && history && history.releases.length > 0 && (
              <div className="max-h-80 overflow-y-auto text-[11px] text-text-secondary space-y-3 pr-1 custom-scrollbar" aria-live="polite">
                {visibleReleases.map((r) => {
                  const isCurrent = r.version === history.currentVersion;
                  const isExpanded = !!expanded[r.version];
                  const populatedCategories = r.categories.filter((category) => category.items.length > 0);
                  const isFallbackOnly = populatedCategories.length === 1
                    && populatedCategories[0].items.length === 1
                    && populatedCategories[0].items[0] === RELEASE_DETAIL_FALLBACK;
                  const detailCategories = populatedCategories
                    .map((category, categoryIndex) => ({
                      ...category,
                      items: categoryIndex === 0 && category.items[0] === r.summary
                        ? category.items.slice(1)
                        : category.items,
                    }))
                    .filter((category) => category.items.length > 0);
                  const hasDisclosure = !isFallbackOnly && detailCategories.length > 0;
                  return (
                    <div key={r.version} className="border-l-2 border-accent/40 pl-3">
                      {hasDisclosure ? (
                        <button
                          type="button"
                          onClick={() => toggle(r.version)}
                          aria-expanded={isExpanded}
                          aria-controls={`release-${r.version}`}
                          aria-current={isCurrent ? 'page' : undefined}
                          className={cn(focusRing, 'flex w-full items-center gap-2 rounded text-left')}
                        >
                          <span className="font-mono text-accent text-xs font-semibold">v{r.version}</span>
                          <span className="text-[10px] text-text-muted">{r.date}</span>
                          {isCurrent && <span className="text-[9px] px-1 py-px rounded bg-success/10 border border-success/30 text-success">current</span>}
                          {isExpanded ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
                        </button>
                      ) : (
                        <div className="flex w-full items-center gap-2 text-left" aria-current={isCurrent ? 'page' : undefined}>
                          <span className="font-mono text-accent text-xs font-semibold">v{r.version}</span>
                          <span className="text-[10px] text-text-muted">{r.date}</span>
                          {isCurrent && <span className="text-[9px] px-1 py-px rounded bg-success/10 border border-success/30 text-success">current</span>}
                        </div>
                      )}
                      <div className="text-[11px] font-medium text-text-primary mt-0.5">{r.title}</div>
                      {r.summary && r.summary !== r.title && <div className="text-[10px] text-text-muted mt-0.5">{r.summary}</div>}
                      {hasDisclosure && isExpanded && (
                        <div id={`release-${r.version}`} className="mt-2 space-y-2">
                          {detailCategories.map((cat, ci) => (
                            <div key={ci}>
                              <div className="text-[10px] font-semibold text-text-primary mb-0.5">{cat.name}</div>
                              <ul className="list-disc pl-4 space-y-0.5 text-[10px]">
                                {cat.items.map((item, ii) => <li key={ii}>{item}</li>)}
                              </ul>
                            </div>
                          ))}
                        </div>
                      )}
                      {isFallbackOnly && <div className="text-[10px] text-text-muted mt-2">{RELEASE_DETAIL_FALLBACK}</div>}
                    </div>
                  );
                })}
                {(filteredReleases.length > visibleCount) && (
                  <Button variant="ghost" size="sm" type="button" onClick={() => setVisibleCount((c) => c + 12)} aria-label="Load 12 more releases" className="self-start">Load 12 more</Button>
                )}
              </div>
            )}
          </div>
        )}

        <p className="text-xs text-text-secondary leading-relaxed">
          Apex puts a browser, a code editor and an AI assistant in one window, so you can research,
          build and ask questions without switching apps. Nothing is tracked, and your conversations
          stay on this computer.
        </p>

        {                            }
        <div className="rounded-xl bg-bg-panel border border-border-subtle p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Download size={13} className="text-text-tertiary" aria-hidden="true" />
              <span className="text-xs font-medium text-text-primary">Updates</span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={doCheck}
              disabled={check?.status === 'checking'}
              aria-busy={check?.status === 'checking'}
              leftIcon={<RefreshCw size={10} className={check?.status === 'checking' ? 'animate-spin' : ''} />}
            >
              {check?.status === 'checking' ? 'Checking…' : 'Check now'}
            </Button>
          </div>
          {updateProgress && (() => {
            const percent = updateProgress.bytesTotal > 0
              ? Math.min(100, Math.round((updateProgress.bytesDone / updateProgress.bytesTotal) * 100))
              : 0;
            return (
              <div
                className="rounded-lg border border-border-subtle bg-bg-elevated px-3 py-2.5"
                role="progressbar"
                aria-label={`Update ${updateProgress.phase}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-live="polite"
              >
                <div className="flex items-center justify-between gap-3">
                  <span className="t-micro text-text-muted">{updateProgress.phase}</span>
                  <span className="font-mono text-[11px] tabular-nums text-text-primary">{percent}%</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-bg-input ring-1 ring-border-subtle">
                  <div
                    className="h-full rounded-full bg-accent transition-[width] duration-[var(--dur-quick)] motion-reduce:transition-none"
                    style={{ width: `${percent}%` }}
                  />
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-3 font-mono text-[10px] tabular-nums text-text-muted">
                  <span>{formatUpdateBytes(updateProgress.bytesDone)} / {formatUpdateBytes(updateProgress.bytesTotal)}</span>
                  <span>{updateProgress.filesDone} / {updateProgress.filesTotal} files</span>
                </div>
              </div>
            );
          })()}
          {check?.status === 'ready' && !check.hasUpdate && !check.staged && (
            <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-2.5 py-1.5 text-[11px] text-success animate-fade-in">
              <Check size={12} className="shrink-0" />
              You're on the latest version{check.latest ? ` (v${check.latest})` : ''}.
            </div>
          )}
          {check?.status === 'ready' && (check.hasUpdate || check.staged) && (
            <div className="flex flex-col gap-2 animate-fade-in">
              <div className="flex items-center gap-2 rounded-lg border border-warn/30 bg-warn/10 px-2.5 py-1.5 text-[11px] text-warn">
                <AlertCircle size={12} className="shrink-0" />
                {check.staged
                  ? `Update staged${check.latest ? `: v${check.latest}` : ''}`
                  : `Update available${check.latest ? `: v${check.latest}` : ''}`}
              </div>
              {check.releaseNotes && (
                <div className="markdown-body max-h-52 overflow-y-auto text-[11px] text-text-secondary leading-relaxed">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      a: ({ node: _node, ...props }) => (
                        <a {...props} target="_blank" rel="noopener noreferrer" />
                      ),
                    }}
                  >
                    {check.releaseNotes}
                  </ReactMarkdown>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {!check.staged && (
                  <Button variant="secondary" size="sm" onClick={doStage} leftIcon={<Download size={12} />}>
                    Stage update
                  </Button>
                )}
                {check.staged && (
                  <Button variant="primary" size="sm" onClick={doApply} disabled={restarting} leftIcon={<Download size={12} />}>
                    {restarting ? 'Restarting…' : 'Restart to update'}
                  </Button>
                )}
              </div>
            </div>
          )}
          {check?.status === 'error' && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger break-words animate-fade-in">
              <AlertCircle size={12} className="mt-0.5 shrink-0" />
              <span className="flex-1 min-w-0">Update check failed: {check.message}</span>
            </div>
          )}
          {check?.status === 'ready' && check.rollbackAvailable && (
            <Button
              variant="secondary"
              size="sm"
              onClick={doRollback}
              disabled={restarting}
              leftIcon={<RotateCcw size={12} />}
              className="self-start"
            >
              Roll back previous build
            </Button>
          )}
        </div>

        {                             }
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={() => window.api.app.openUserData()}
            className="flex items-center gap-2 h-9 px-3 rounded-lg bg-bg-panel border border-border-subtle text-xs text-text-secondary hover:text-text-primary hover:bg-bg-hover hover:border-border transition-colors"
          >
            <FolderOpen size={12} className="text-text-tertiary" />
            App data folder
          </button>
          <button
            onClick={() => window.api.exporter.openExports()}
            className="flex items-center gap-2 h-9 px-3 rounded-lg bg-bg-panel border border-border-subtle text-xs text-text-secondary hover:text-text-primary hover:bg-bg-hover hover:border-border transition-colors"
          >
            <FolderOpen size={12} className="text-text-tertiary" />
            Exports folder
          </button>
        </div>

        {                                  }
        <div className="text-[11px] text-text-muted leading-relaxed border-t border-border-subtle pt-3 flex flex-col gap-1.5">
          <div className="flex items-center gap-2">
            <a
              href="https://github.com"
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:text-accent-hover inline-flex items-center gap-0.5 transition-colors"
            >
              GitHub <ExternalLink size={9} />
            </a>
            <span aria-hidden="true">·</span>
            <a
              href="https://x.ai"
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent hover:text-accent-hover inline-flex items-center gap-0.5 transition-colors"
            >
              xAI <ExternalLink size={9} />
            </a>
          </div>
          {                                                                   
                                                            }
          <div>Your sign-ins are stored encrypted in this computer's keychain. Conversations stay on this computer. Nothing is tracked.</div>
        </div>
      </div>
    </Modal>
  );
}
