import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, Bot, CheckCircle2, Copy, Loader2, Play, Save, Square, Trash2, XCircle } from 'lucide-react';
import { Modal } from './Modal';
import { Select, Switch } from './ui';
import { useSessions } from '../stores/sessions';
import { usePrompt } from '../lib/useNativePrompt';
import { MODEL_CATALOG, providerForModel, providerLabel } from '../lib/models';
import type { Effort, Model } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface EvalRow {
  id: string;
  model: string;
  provider: string;
  variantLabel?: string;
  promptText?: string;
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled';
  output: string;
  error?: string;
  latencyMs?: number;
  inputTokens?: number;
  outputTokens?: number;
  toolUses: number;
  toolErrors: number;
}

interface SavedEvalRun {
  id: string;
  createdAt: number;
  prompt: string;
  promptVariants?: string[];
  effort: Effort;
  toolsEnabled: boolean;
  rows: EvalRow[];
}

const SETTINGS_KEY = 'agentEvalRuns';

export function AgentEvalHarnessModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeId);
  const active = sessions.find((s) => s.id === activeId) || sessions[0] || null;
  const [models, setModels] = useState<Model[]>(MODEL_CATALOG);
  const [selected, setSelected] = useState<string[]>([]);
  const [prompt, setPrompt] = useState('Summarize the current task, identify one risk, and propose the next concrete step.');
  const [promptVariantsText, setPromptVariantsText] = useState('');
  const [effort, setEffort] = useState<Effort>('low');
  const [toolsEnabled, setToolsEnabled] = useState(false);
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState<EvalRow[]>([]);
  const [savedRuns, setSavedRuns] = useState<SavedEvalRun[]>([]);
  const [copied, setCopied] = useState('');
  const [capHit, setCapHit] = useState(false);
                                                                               
                                                                           
  const activeRequestsRef = useRef<Array<{ requestId: string; runId: string }>>([]);
  const cancelledRef = useRef(false);
                                                                                
                                                                            
                                                                    
  const currentRunIdRef = useRef<string>('');

  const load = useCallback(async () => {
    if (!open) return;
    const [listed, settings] = await Promise.all([
      window.api.claude.listModels().catch(() => MODEL_CATALOG),
      window.api.settings.get().catch(() => ({})),
    ]);
    const list = listed.length ? listed : MODEL_CATALOG;
    setModels(list);
    setSelected((cur) => (cur.length ? cur : defaultSelection(list, active?.model)));
    const settingsMap = settings as Record<string, unknown>;
    const saved = Array.isArray(settingsMap[SETTINGS_KEY]) ? (settingsMap[SETTINGS_KEY] as SavedEvalRun[]) : [];
    setSavedRuns(saved.slice(0, 20));
  }, [open, active?.model]);

  useEffect(() => {
    void load();
  }, [load]);

  const modelGroups = useMemo(() => {
    const groups = new Map<string, Model[]>();
    for (const model of models) {
      const provider = model.provider || providerForModel(model.id);
      const key = providerLabel(provider);
      groups.set(key, [...(groups.get(key) || []), model]);
    }
    return Array.from(groups.entries());
  }, [models]);

  const baseline = rows.find((row) => row.status === 'done' && row.output.trim());
  const variantCount = parsePromptVariants(prompt, promptVariantsText).length;

  function toggleModel(id: string) {
    if (!selected.includes(id) && selected.length >= 6) {
                                                                         
                                                                     
      setCapHit(true);
      window.setTimeout(() => setCapHit(false), 1500);
      return;
    }
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]).slice(0, 6));
  }

  async function runEval() {
    const variants = parsePromptVariants(prompt, promptVariantsText);
    if (variants.length === 0 || selected.length === 0 || running) return;
    const runId = `eval_${Date.now().toString(36)}`;
    const initial = selected.flatMap((model) =>
      variants.map((variant) => ({
        id: `${runId}_${model.replace(/[^a-z0-9]+/gi, '_')}_${variant.label}`,
        model,
        provider: providerLabel(providerForModel(model)),
        variantLabel: variant.label,
        promptText: variant.text,
        status: 'queued' as const,
        output: '',
        toolUses: 0,
        toolErrors: 0,
      })),
    );
                                                                             
                                                                          
                                                 
    currentRunIdRef.current = runId;
    setRows(initial);
    setRunning(true);
                                                                                
                                                                               
    activeRequestsRef.current = activeRequestsRef.current.filter((r) => r.runId !== runId);
    cancelledRef.current = false;
    const completed: EvalRow[] = [];
    const isCurrent = () => currentRunIdRef.current === runId;
    try {
      let cursor = 0;
      async function worker() {
        while (cursor < initial.length && isCurrent() && !cancelledRef.current) {
          const row = initial[cursor++];
          const next = await runOne(row, row.promptText || variants[0]?.text || '', runId);
                                                                           
          if (!isCurrent()) return;
          const finalRow: EvalRow = cancelledRef.current ? { ...next, status: 'cancelled' } : next;
          completed.push(finalRow);
          setRows((cur) => cur.map((r) => (r.id === row.id ? finalRow : r)));
        }
      }
      const workers = Array.from({ length: Math.min(2, initial.length) }, () => worker());
      await Promise.all(workers);
      if (!isCurrent() || cancelledRef.current) return;
      const saved: SavedEvalRun = {
        id: runId,
        createdAt: Date.now(),
        prompt: variants[0]?.text || '',
        promptVariants: variants.slice(1).map((v) => v.text),
        effort,
        toolsEnabled,
        rows: completed,
      };
      const nextSaved = [saved, ...savedRuns].slice(0, 20);
      setSavedRuns(nextSaved);
      await window.api.settings.set({ [SETTINGS_KEY]: nextSaved });
    } finally {
                                                                            
                                                                            
      activeRequestsRef.current = activeRequestsRef.current.filter((r) => r.runId !== runId);
      if (isCurrent()) {
        cancelledRef.current = false;
        setRunning(false);
      }
    }
  }

  async function runOne(row: EvalRow, text: string, runId: string): Promise<EvalRow> {
    const requestId = `${row.id}_${Date.now().toString(36)}`;
    activeRequestsRef.current.push({ requestId, runId });
    const started = performance.now();
    let output = '';
    let inputTokens = 0;
    let outputTokens = 0;
    let toolUses = 0;
    let toolErrors = 0;
    let error = '';
    setRows((cur) => cur.map((r) => (r.id === row.id ? { ...r, status: 'running' } : r)));
    const off = [
      window.api.claude.onChunk(requestId, (chunk) => {
        output += chunk;
        setRows((cur) => cur.map((r) => (r.id === row.id ? { ...r, output } : r)));
      }),
      window.api.claude.onReset(requestId, () => {
        output = '';
      }),
      window.api.claude.onUsage(requestId, (usage) => {
        inputTokens = usage.input_tokens || inputTokens;
        outputTokens = usage.output_tokens || outputTokens;
      }),
      window.api.claude.onToolUse(requestId, () => {
        toolUses += 1;
        setRows((cur) => cur.map((r) => (r.id === row.id ? { ...r, toolUses } : r)));
      }),
      window.api.claude.onToolResult(requestId, (info) => {
        if (/^(error|tool error|permission denied)/i.test(String(info.result || ''))) toolErrors += 1;
        setRows((cur) => cur.map((r) => (r.id === row.id ? { ...r, toolErrors } : r)));
      }),
      window.api.claude.onError(requestId, (err) => {
        error = err;
      }),
    ];
    try {
      const result = await window.api.claude.chat({
        requestId,
        model: row.model,
        provider: providerForModel(row.model),
        cwd: active?.workspaceDir || active?.cwd,
        latestUserText: text,
        messages: [{ role: 'user', content: text }],
        maxTokens: 1800,
        effort,
        sessionId: active?.id,
        enableTools: toolsEnabled,
        permissionMode: toolsEnabled ? 'plan' : 'default',
      });
      const latencyMs = Math.round(performance.now() - started);
      if (!result.ok || error) {
        return { ...row, status: 'error', output, error: result.error || error || 'model returned an error', latencyMs, inputTokens, outputTokens, toolUses, toolErrors };
      }
      return { ...row, status: 'done', output, latencyMs, inputTokens, outputTokens, toolUses, toolErrors };
    } catch (err) {
      return {
        ...row,
        status: 'error',
        output,
        error: err instanceof Error ? err.message : String(err),
        latencyMs: Math.round(performance.now() - started),
        inputTokens,
        outputTokens,
        toolUses,
        toolErrors,
      };
    } finally {
      off.forEach((fn) => fn());
      activeRequestsRef.current = activeRequestsRef.current.filter((r) => r.requestId !== requestId);
    }
  }

  async function stop() {
                                                                               
                                                                         
    const runId = currentRunIdRef.current;
    cancelledRef.current = true;
    const ids = activeRequestsRef.current.filter((r) => r.runId === runId).map((r) => r.requestId);
    await Promise.all(ids.map((id) => window.api.claude.cancel(id).catch(() => false)));
    activeRequestsRef.current = activeRequestsRef.current.filter((r) => r.runId !== runId);
    setRows((cur) => cur.map((row) => (row.status === 'running' || row.status === 'queued' ? { ...row, status: 'cancelled' } : row)));
    setRunning(false);
  }

  async function copy(id: string, text: string) {
    await window.api.clipboard.writeText(text);
    setCopied(id);
    window.setTimeout(() => setCopied((cur) => (cur === id ? '' : cur)), 1200);
  }

  async function deleteSaved(id: string) {
    if (!(await ask.confirm('Delete this saved eval run?', { okLabel: 'Delete', danger: true }))) return;
    const prev = savedRuns;
    const next = prev.filter((run) => run.id !== id);
    setSavedRuns(next);
    try {
      await window.api.settings.set({ [SETTINGS_KEY]: next });
    } catch {
      setSavedRuns(prev);                                                      
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Agent Eval Harness" icon={<Activity size={15} className="text-accent" />} size="xl">
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] gap-5">
        <section className="flex flex-col gap-4 min-w-0">
          <div>
            <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">Prompt</div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="w-full min-h-[120px] rounded-xl bg-bg-input border border-border-subtle focus:border-accent focus:outline-none p-3 text-xs text-text-primary resize-y"
            />
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">A/B variants</div>
              <span className="text-[10px] text-text-muted">{variantCount} prompt{variantCount === 1 ? '' : 's'} x {selected.length} model{selected.length === 1 ? '' : 's'}</span>
            </div>
            <textarea
              value={promptVariantsText}
              onChange={(e) => setPromptVariantsText(e.target.value)}
              placeholder={'Optional variants. Separate each prompt with a line containing ---'}
              className="w-full min-h-[92px] rounded-xl bg-bg-input border border-border-subtle focus:border-accent focus:outline-none p-3 text-xs text-text-primary placeholder:text-text-muted resize-y"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="rounded-xl border border-border-subtle bg-bg-panel p-3">
              <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">Effort</span>
              <div className="mt-2">
                <Select
                  size="sm"
                  value={effort}
                  onChange={(e) => setEffort(e.target.value as Effort)}
                  aria-label="Effort"
                >
                  {(['low', 'medium', 'high', 'xhigh', 'ascend', 'max'] as Effort[]).map((x) => (
                    <option key={x} value={x}>{x}</option>
                  ))}
                </Select>
              </div>
            </label>
            <label className="rounded-xl border border-border-subtle bg-bg-panel p-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">Tools</div>
                <div className="text-[11px] text-text-muted mt-1">Plan-mode only when enabled</div>
              </div>
              <Switch checked={toolsEnabled} onCheckedChange={setToolsEnabled} aria-label="Enable tools" />
            </label>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2 flex items-center gap-2">
              Models ({selected.length}/6)
              {capHit && <span className="text-warn normal-case tracking-normal animate-fade-in">max 6; deselect one first</span>}
            </div>
            <div className="rounded-xl border border-border-subtle bg-bg-panel/80 max-h-[300px] overflow-y-auto p-2 space-y-3">
              {modelGroups.map(([provider, list]) => (
                <div key={provider}>
                  <div className="text-[10px] uppercase tracking-[0.12em] text-text-muted font-semibold px-1 mb-1">{provider}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {list.slice(0, 16).map((model) => (
                      <button
                        key={model.id}
                        onClick={() => toggleModel(model.id)}
                        className={`min-h-[38px] rounded-lg border px-2.5 py-2 text-left transition ${
                          selected.includes(model.id)
                            ? 'bg-accent/15 border-accent/40 text-text-primary'
                            : 'bg-bg-input border-border-subtle text-text-secondary hover:border-border'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Bot size={12} className="text-text-tertiary shrink-0" />
                          <span className="text-[11px] font-mono truncate">{model.name || model.id}</span>
                        </div>
                        <div className="text-[10px] text-text-muted truncate mt-0.5">{model.id}</div>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={runEval}
              disabled={running || variantCount === 0 || selected.length === 0}
              className="h-9 px-3 rounded-lg bg-accent hover:bg-accent-hover text-accent-foreground text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 disabled:pointer-events-none transition"
            >
              {running ? <Loader2 size={13} className="animate-spin" /> : <Play size={13} />}
              Run eval ({Math.max(0, variantCount * selected.length)})
            </button>
            <button
              onClick={stop}
              disabled={!running}
              className="h-9 px-3 rounded-lg border border-border-subtle bg-bg-panel hover:bg-bg-hover text-xs text-text-secondary hover:text-text-primary flex items-center gap-1.5 disabled:opacity-50 disabled:pointer-events-none transition"
            >
              <Square size={12} />
              Stop
            </button>
          </div>
        </section>

        <section className="flex flex-col gap-4 min-w-0">
          <div>
            <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">Results</div>
            <div className="rounded-xl border border-border-subtle bg-bg-panel/80 overflow-hidden">
              {rows.length === 0 ? (
                <div className="p-4 text-[12px] text-text-tertiary">Run an eval to compare outputs, latency, usage, and errors.</div>
              ) : (
                rows.map((row) => (
                  <ResultRow
                    key={row.id}
                    row={row}
                    baseline={baseline}
                    copied={copied === row.id}
                    onCopy={() => copy(row.id, row.output || row.error || '')}
                  />
                ))
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">Saved runs</div>
              <span className="text-[10px] text-text-muted">{savedRuns.length}/20</span>
            </div>
            <div className="rounded-xl border border-border-subtle bg-bg-panel/80 max-h-[260px] overflow-y-auto">
              {savedRuns.length === 0 ? (
                <div className="p-4 text-[12px] text-text-tertiary">Completed evals are saved locally here.</div>
              ) : (
                savedRuns.map((run) => (
                  <div key={run.id} className="p-3 border-b border-border-subtle last:border-b-0">
                    <div className="flex items-start justify-between gap-3">
                      <button
                        onClick={() => {
                          setPrompt(run.prompt);
                          setPromptVariantsText((run.promptVariants || []).join('\n---\n'));
                          setEffort(run.effort);
                          setToolsEnabled(run.toolsEnabled);
                          setRows(run.rows);
                        }}
                        className="min-w-0 text-left"
                      >
                        <div className="text-[12px] text-text-primary truncate">{run.prompt}</div>
                        <div className="text-[10px] text-text-muted mt-1">
                          {new Date(run.createdAt).toLocaleString()} - {run.rows.length} rows - {run.effort}
                        </div>
                      </button>
                      <button
                        onClick={() => deleteSaved(run.id)}
                        className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition"
                        aria-label="Delete saved eval"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </Modal>
  );
}

function ResultRow({ row, baseline, copied, onCopy }: { row: EvalRow; baseline?: EvalRow; copied: boolean; onCopy: () => void }) {
  const tokens = (row.inputTokens || 0) + (row.outputTokens || 0);
  const delta = baseline && baseline.id !== row.id ? row.output.length - baseline.output.length : 0;
  const regression = row.status === 'error' || (row.status === 'done' && row.output.trim().length === 0);
  return (
    <div className="p-3 border-b border-border-subtle last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <StatusIcon status={row.status} />
            <span className="font-mono text-[12px] font-semibold text-text-primary truncate">{row.model}</span>
            {row.variantLabel && <span className="text-[10px] text-accent bg-accent/10 border border-accent/25 rounded px-1.5">{row.variantLabel}</span>}
            {regression && <span className="text-[10px] text-danger bg-danger/10 border border-danger/30 rounded px-1.5">regression</span>}
          </div>
          <div className="text-[10px] text-text-muted mt-1">
            {row.provider} - {row.latencyMs ? formatMs(row.latencyMs) : '--'} - {tokens ? `${tokens.toLocaleString()} tokens` : 'no usage'} - {row.toolUses} tools
            {baseline && baseline.id !== row.id ? ` - ${delta >= 0 ? '+' : ''}${delta} chars vs baseline` : ''}
          </div>
        </div>
        <button onClick={onCopy} className="h-7 px-2 rounded-md text-[10px] text-text-tertiary hover:text-text-primary hover:bg-bg-hover flex items-center gap-1 transition">
          <Copy size={10} />
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words text-[11px] leading-relaxed text-text-secondary font-mono bg-bg-input border border-border-subtle rounded-lg p-2">
        {row.error || row.output || (row.status === 'running' ? 'streaming...' : '(no output)')}
      </pre>
    </div>
  );
}

function StatusIcon({ status }: { status: EvalRow['status'] }) {
  if (status === 'done') return <CheckCircle2 size={13} className="text-success shrink-0" />;
  if (status === 'error' || status === 'cancelled') return <XCircle size={13} className="text-danger shrink-0" />;
  if (status === 'running') return <Loader2 size={13} className="text-accent animate-spin shrink-0" />;
  return <Save size={13} className="text-text-muted shrink-0" />;
}

function defaultSelection(models: Model[], activeModel?: string) {
  const ids: string[] = [];
  if (activeModel && models.some((m) => m.id === activeModel)) ids.push(activeModel);
  const openai = models.find((m) => providerForModel(m.id) === 'openai')?.id;
  const claude = models.find((m) => providerForModel(m.id) === 'claude')?.id;
  for (const id of [claude, openai]) {
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids.slice(0, 2);
}

function parsePromptVariants(prompt: string, variantsText: string): Array<{ label: string; text: string }> {
  const base = prompt.trim();
  const extras = variantsText
    .split(/\n\s*---+\s*\n/g)
    .map((part) => part.trim())
    .filter(Boolean);
  return [base, ...extras]
    .filter(Boolean)
    .slice(0, 8)
    .map((text, index) => ({ label: String.fromCharCode(65 + index), text }));
}

function formatMs(ms: number) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)}s`;
}
