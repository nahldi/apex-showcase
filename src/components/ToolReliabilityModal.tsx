import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock3,
  Copy,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { Modal } from './Modal';
import { usePrompt } from '../lib/useNativePrompt';
import type { ToolHealthEntry, ToolHealthSnapshot, ToolRunEntry } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

type FilterMode = 'all' | 'issues' | 'recent' | 'high';

const EMPTY: ToolHealthSnapshot = { generatedAt: 0, tools: [], recent: [] };

export function ToolReliabilityModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const [snapshot, setSnapshot] = useState<ToolHealthSnapshot>(EMPTY);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterMode>('issues');
  const [selectedName, setSelectedName] = useState<string>('');
  const [copied, setCopied] = useState<string>('');
  const [err, setErr] = useState('');

  const refresh = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const next = await window.api.agentTools.health();
      setSnapshot(next);
      setSelectedName((current) => current || next.tools[0]?.name || '');
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void refresh();
  }, [open, refresh]);

  const totals = useMemo(() => {
    const calls = snapshot.tools.reduce((sum, tool) => sum + tool.calls, 0);
    const failures = snapshot.tools.reduce((sum, tool) => sum + tool.failures, 0);
    const activeTools = snapshot.tools.filter((tool) => tool.calls > 0).length;
    const highRiskCalls = snapshot.tools.filter((tool) => tool.risk === 'high').reduce((sum, tool) => sum + tool.calls, 0);
    const avgLatency =
      snapshot.tools.reduce((sum, tool) => sum + (tool.avgLatencyMs || 0) * tool.calls, 0) / Math.max(1, calls);
    return { calls, failures, activeTools, highRiskCalls, avgLatency: calls > 0 ? Math.round(avgLatency) : 0 };
  }, [snapshot.tools]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return snapshot.tools.filter((tool) => {
      if (q && !`${tool.name} ${tool.description}`.toLowerCase().includes(q)) return false;
      if (filter === 'issues') return tool.status === 'warning' || tool.status === 'failing';
      if (filter === 'recent') return tool.calls > 0;
      if (filter === 'high') return tool.risk === 'high';
      return true;
    });
  }, [snapshot.tools, query, filter]);

  const selected = snapshot.tools.find((tool) => tool.name === selectedName) || filtered[0] || snapshot.tools[0] || null;
  const recentForSelected = selected ? snapshot.recent.filter((run) => run.name === selected.name).slice(0, 8) : [];

  async function copy(label: string, text: string) {
    await window.api.clipboard.writeText(text || '');
    setCopied(label);
    window.setTimeout(() => setCopied((cur) => (cur === label ? '' : cur)), 1200);
  }

  async function clear() {
    if (!(await ask.confirm('Clear in-memory tool telemetry for this app run?', { okLabel: 'Clear' }))) return;
    try {
      await window.api.agentTools.clearHealth();
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      return;                                                                   
    }
    setSnapshot(EMPTY);
    setSelectedName('');
  }

  return (
    <Modal open={open} onClose={onClose} title="Tool Reliability" icon={<Wrench size={15} className="text-accent" />} size="xl">
      <div className="flex flex-col gap-5">
        {err && (
          <div className="text-[11px] text-danger border border-danger/25 bg-danger/10 rounded-lg px-3 py-2">{err}</div>
        )}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          <Stat label="Calls" value={totals.calls.toLocaleString()} icon={<Activity size={12} />} />
          <Stat label="Failures" value={totals.failures.toLocaleString()} icon={<AlertTriangle size={12} />} tone={totals.failures > 0 ? 'warn' : 'ok'} />
          <Stat label="Avg latency" value={totals.calls > 0 ? formatMs(totals.avgLatency) : '--'} icon={<Clock3 size={12} />} />
          <Stat label="High-risk calls" value={totals.highRiskCalls.toLocaleString()} icon={<Shield size={12} />} tone={totals.highRiskCalls > 0 ? 'warn' : 'neutral'} />
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="relative min-w-0 sm:w-[320px]">
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tools"
              className="w-full h-8 pl-8 pr-2 rounded-lg bg-bg-input border border-border-subtle text-xs text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent"
            />
          </div>
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(['issues', 'recent', 'high', 'all'] as FilterMode[]).map((mode) => (
              <button
                key={mode}
                onClick={() => setFilter(mode)}
                className={`h-8 px-2.5 rounded-lg text-[11px] border transition capitalize ${
                  filter === mode
                    ? 'bg-accent/15 border-accent/40 text-accent'
                    : 'bg-bg-panel border-border-subtle text-text-tertiary hover:text-text-primary hover:border-border'
                }`}
              >
                {mode}
              </button>
            ))}
            <button
              onClick={refresh}
              className="h-8 w-8 rounded-lg border border-border-subtle bg-bg-panel hover:bg-bg-hover text-text-secondary hover:text-text-primary flex items-center justify-center transition"
              aria-label="Refresh tool reliability"
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              onClick={clear}
              className="h-8 w-8 rounded-lg border border-border-subtle bg-bg-panel hover:bg-danger/10 text-text-tertiary hover:text-danger flex items-center justify-center transition"
              aria-label="Clear tool telemetry"
            >
              <Trash2 size={13} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(340px,0.9fr)] gap-4">
          <section className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">
              Tools ({filtered.length.toLocaleString()})
            </div>
            <div className="rounded-xl border border-border-subtle bg-bg-panel/80 overflow-hidden max-h-[430px] overflow-y-auto">
              {filtered.length === 0 ? (
                <div className="p-4 text-[12px] text-text-tertiary">No tools match this filter.</div>
              ) : (
                filtered.map((tool) => (
                  <button
                    key={tool.name}
                    onClick={() => setSelectedName(tool.name)}
                    className={`w-full min-h-[46px] px-3 py-2 border-b border-border-subtle last:border-b-0 text-left transition ${
                      selected?.name === tool.name ? 'bg-accent/10' : 'hover:bg-bg-hover'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <StatusIcon status={tool.status} />
                        <span className="font-mono text-[12px] text-text-primary truncate">{tool.name}</span>
                        {tool.risk === 'high' && (
                          <span className="shrink-0 h-5 px-1.5 rounded border border-warn/30 bg-warn/10 text-[10px] text-warn">
                            high
                          </span>
                        )}
                      </div>
                      <span className="text-[11px] text-text-muted tabular-nums shrink-0">
                        {tool.calls ? `${tool.calls} calls` : 'idle'}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[10px] text-text-muted">
                      <span>{tool.failures} fail</span>
                      <span>{tool.avgLatencyMs != null ? formatMs(tool.avgLatencyMs) : '--'}</span>
                      <span>{tool.lastPermissionMode || 'no permission mode yet'}</span>
                    </div>
                  </button>
                ))
              )}
            </div>
          </section>

          <section className="min-w-0">
            <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">
              Detail
            </div>
            {selected ? (
              <div className="rounded-xl border border-border-subtle bg-bg-panel/80 overflow-hidden">
                <div className="p-3 border-b border-border-subtle">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <StatusIcon status={selected.status} />
                        <div className="font-mono text-sm font-semibold text-text-primary truncate">{selected.name}</div>
                      </div>
                      <div className="text-[11px] text-text-tertiary mt-1 line-clamp-2">{selected.description || 'No description'}</div>
                    </div>
                    <span className={`shrink-0 h-6 px-2 rounded-md border text-[10px] uppercase tracking-[0.12em] ${riskClass(selected.risk)}`}>
                      {selected.risk}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-px bg-border-subtle">
                  <MiniFact label="Calls" value={selected.calls.toLocaleString()} />
                  <MiniFact label="Failure rate" value={`${Math.round(selected.failureRate * 100)}%`} />
                  <MiniFact label="Last latency" value={selected.lastLatencyMs != null ? formatMs(selected.lastLatencyMs) : '--'} />
                  <MiniFact label="Last run" value={selected.lastRunAt ? age(selected.lastRunAt) : 'never'} />
                </div>

                {selected.lastFailure && (
                  <div className="p-3 border-t border-border-subtle bg-danger/5">
                    <div className="text-[10px] uppercase tracking-[0.14em] text-danger font-semibold mb-1.5">Last failure</div>
                    <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-text-secondary font-mono">
                      {selected.lastFailure}
                    </pre>
                  </div>
                )}

                <PayloadBlock
                  title="Last input"
                  value={selected.lastInputPreview || '(no recorded input)'}
                  onCopy={() => copy(`input:${selected.name}`, selected.lastInputPreview || '')}
                  copied={copied === `input:${selected.name}`}
                />
                <PayloadBlock
                  title="Last result"
                  value={selected.lastResultPreview || '(no recorded result)'}
                  onCopy={() => copy(`result:${selected.name}`, selected.lastResultPreview || '')}
                  copied={copied === `result:${selected.name}`}
                />

                {recentForSelected.length > 0 && (
                  <div className="p-3 border-t border-border-subtle">
                    <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">
                      Recent runs
                    </div>
                    <div className="space-y-1.5">
                      {recentForSelected.map((run) => (
                        <RecentRun key={run.id} run={run} onCopyInput={() => copy(`run:${run.id}`, run.inputPreview)} copied={copied === `run:${run.id}`} />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 text-[12px] text-text-tertiary">
                Run a tool and refresh to populate reliability data.
              </div>
            )}
          </section>
        </div>
      </div>
    </Modal>
  );
}

function Stat({ label, value, icon, tone = 'neutral' }: { label: string; value: string; icon: React.ReactNode; tone?: 'neutral' | 'ok' | 'warn' }) {
  const toneClass = tone === 'ok' ? 'text-success' : tone === 'warn' ? 'text-warn' : 'text-text-muted';
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-panel p-3">
      <div className={`flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] font-semibold ${toneClass}`}>
        {icon}
        {label}
      </div>
      <div className="text-sm font-mono font-semibold text-text-primary mt-1 tabular-nums">{value}</div>
    </div>
  );
}

function MiniFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-bg-panel px-3 py-2">
      <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-semibold">{label}</div>
      <div className="text-[12px] text-text-secondary font-mono mt-0.5 tabular-nums">{value}</div>
    </div>
  );
}

function PayloadBlock({ title, value, onCopy, copied }: { title: string; value: string; onCopy: () => void; copied: boolean }) {
  return (
    <div className="p-3 border-t border-border-subtle">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{title}</div>
        <button
          onClick={onCopy}
          className="h-6 px-2 rounded-md text-[10px] text-text-tertiary hover:text-text-primary hover:bg-bg-hover flex items-center gap-1 transition"
        >
          <Copy size={10} />
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="max-h-28 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-text-secondary font-mono bg-bg-input border border-border-subtle rounded-lg p-2">
        {value}
      </pre>
    </div>
  );
}

function RecentRun({ run, onCopyInput, copied }: { run: ToolRunEntry; onCopyInput: () => void; copied: boolean }) {
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] text-text-secondary">
          {run.ok ? <CheckCircle2 size={12} className="text-success" /> : <XCircle size={12} className="text-danger" />}
          <span>{age(run.ts)}</span>
          <span className="font-mono">{formatMs(run.latencyMs)}</span>
          <span>{run.permissionMode}</span>
        </div>
        <button onClick={onCopyInput} className="text-[10px] text-text-muted hover:text-text-primary transition">
          {copied ? 'copied' : 'copy input'}
        </button>
      </div>
      {run.error && <div className="mt-1 text-[10px] text-danger font-mono truncate">{run.error}</div>}
    </div>
  );
}

function StatusIcon({ status }: { status: ToolHealthEntry['status'] }) {
  if (status === 'healthy') return <CheckCircle2 size={13} className="text-success shrink-0" />;
  if (status === 'warning') return <AlertTriangle size={13} className="text-warn shrink-0" />;
  if (status === 'failing') return <XCircle size={13} className="text-danger shrink-0" />;
  return <Clock3 size={13} className="text-text-muted shrink-0" />;
}

function riskClass(risk: 'low' | 'high') {
  return risk === 'high' ? 'border-warn/30 bg-warn/10 text-warn' : 'border-border-subtle bg-bg-input text-text-tertiary';
}

function formatMs(ms: number) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}

function age(ts: number) {
  const sec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (sec < 60) return `${sec}s ago`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min}m ago`;
  const hrs = Math.round(min / 60);
  if (hrs < 48) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}
