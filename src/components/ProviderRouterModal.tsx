import { useCallback, useEffect, useMemo, useState } from 'react';
import { Bot, CheckCircle2, Compass, RefreshCw, Route, Shield, SlidersHorizontal, Wrench } from 'lucide-react';
import { Modal } from './Modal';
import { Badge, Button, Select } from './ui';
import { useSessions } from '../stores/sessions';
import { MODEL_CATALOG, providerForModel, providerLabel } from '../lib/models';
import { routeProviderModel, type RouteTaskType } from '../lib/providerRouter';
import { contextTokensFromUsage } from '../lib/cost';
import { usePrompt } from '../lib/useNativePrompt';
import type {
  AIProvider,
  AgentToolCapability,
  CloudProviderAuthId,
  Model,
  OpenAIUsageSnapshot,
  ProviderAuthConfig,
  ProviderAuthStatus,
  ToolHealthSnapshot,
} from '../types';
import type { UsageSnapshot } from '../lib/usageWindows';

interface Props {
  open: boolean;
  onClose: () => void;
}

const ROUTER_PROVIDER_ORDER: AIProvider[] = ['claude', 'openai', 'xai', 'moonshot', 'bedrock', 'vertex'];

type ProviderAvailabilityEvidence = Partial<Record<AIProvider, boolean | null>>;

   
                                                                               
                                                                           
                                                                             
                                                             
   
export function deriveRouterRuntimeInputs(input: {
  models: Model[];
  catalogReady: boolean;
  providerEvidence: ProviderAvailabilityEvidence;
  toolCapabilities: AgentToolCapability[] | null;
  toolHealth: ToolHealthSnapshot | null;
  sessionProviders: Readonly<Record<string, AIProvider>>;
}): {
  availableProviders: Partial<Record<AIProvider, boolean>>;
  availableModels: Record<string, boolean>;
  toolCapableProviders?: Partial<Record<AIProvider, boolean>>;
  providerToolFailureRates?: Partial<Record<AIProvider, number>>;
} {
  const providers: AIProvider[] = ['claude', 'openai', 'xai', 'moonshot', 'bedrock', 'vertex'];
  const catalogProviders = new Set<AIProvider>();
  if (input.catalogReady) {
    for (const model of input.models) {
      if (!model.hidden) catalogProviders.add(model.provider || providerForModel(model.id));
    }
  }

  const availableProviders: Partial<Record<AIProvider, boolean>> = {};
  for (const provider of providers) {
    availableProviders[provider] = catalogProviders.has(provider) && input.providerEvidence[provider] === true;
  }

  const availableModels: Record<string, boolean> = {};
  for (const model of input.models) {
    const provider = model.provider || providerForModel(model.id);
    availableModels[model.id] = !model.hidden && availableProviders[provider] === true;
  }

  let toolCapableProviders: Partial<Record<AIProvider, boolean>> | undefined;
  if (input.toolCapabilities !== null) {
    const hasAvailableHostTool = input.toolCapabilities.some((tool) => tool.status !== 'blocked');
    toolCapableProviders = {};
    for (const provider of providers) {
      if (availableProviders[provider] === true) toolCapableProviders[provider] = hasAvailableHostTool;
    }
  }

  const providerRuns = new Map<AIProvider, { calls: number; failures: number }>();
  if (input.toolHealth) {
    for (const run of input.toolHealth.recent || []) {
      if (!run.sessionId) continue;
      const provider = input.sessionProviders[run.sessionId];
      if (!provider || availableProviders[provider] !== true) continue;
      const current = providerRuns.get(provider) || { calls: 0, failures: 0 };
                                                                               
                                                                
      if (current.calls >= 30) continue;
      current.calls += 1;
      if (!run.ok) current.failures += 1;
      providerRuns.set(provider, current);
    }
  }
  const measuredFailureRates: Partial<Record<AIProvider, number>> = {};
  for (const [provider, sample] of providerRuns) {
    if (sample.calls > 0) measuredFailureRates[provider] = sample.failures / sample.calls;
  }
  const providerToolFailureRates = Object.keys(measuredFailureRates).length ? measuredFailureRates : undefined;

  return { availableProviders, availableModels, toolCapableProviders, providerToolFailureRates };
}

export function ProviderRouterModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const sessions = useSessions((s) => s.sessions);
  const activeId = useSessions((s) => s.activeId);
  const active = sessions.find((s) => s.id === activeId) || sessions[0] || null;
  const setModel = useSessions.getState().setModel;
  const [models, setModels] = useState<Model[]>(MODEL_CATALOG);
  const [prompt, setPrompt] = useState('');
  const [taskType, setTaskType] = useState<RouteTaskType>('auto');
  const [toolsNeeded, setToolsNeeded] = useState(true);
  const [contextTokens, setContextTokens] = useState(0);
  const [claudeUsage, setClaudeUsage] = useState<UsageSnapshot>(null);
  const [openaiUsage, setOpenaiUsage] = useState<OpenAIUsageSnapshot | null>(null);
  const [toolHealth, setToolHealth] = useState<ToolHealthSnapshot | null>(null);
  const [toolCapabilities, setToolCapabilities] = useState<AgentToolCapability[] | null>(null);
  const [providerAuth, setProviderAuth] = useState<Record<CloudProviderAuthId, ProviderAuthStatus> | null>(null);
  const [providerEvidence, setProviderEvidence] = useState<ProviderAvailabilityEvidence>({});
  const [catalogReady, setCatalogReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applied, setApplied] = useState('');
  const [authErr, setAuthErr] = useState('');

  const refreshProviderAuth = useCallback(async () => {
    const r = await window.api.providerAuth.status().catch(() => null);
    setProviderAuth(r?.ok ? r.providers : null);
  }, []);

  const refresh = useCallback(async () => {
    if (!open) return;
    setLoading(true);
                                                                               
                                                                            
    setCatalogReady(false);
    setProviderEvidence({});
    setProviderAuth(null);
    setToolCapabilities(null);
    setToolHealth(null);
    try {
      const [catalog, usage, openai, health, capabilities, cloudAuth, claudeAuth, openaiAuth, xaiAuth, kimiAuth] = await Promise.all([
        window.api.claude.listModels()
          .then((listed) => ({ ok: listed.length > 0, listed }))
          .catch(() => ({ ok: false, listed: MODEL_CATALOG })),
        window.api.usage.get().catch(() => null),
        window.api.usage.openai.get().catch(() => null),
        window.api.agentTools.health().catch(() => null),
        window.api.agentTools.list().catch(() => null),
        window.api.providerAuth.status().catch(() => null),
        window.api.auth.status().catch(() => null),
        window.api.openai.status().catch(() => null),
        window.api.grok.status().catch(() => null),
        window.api.claude.kimiStatus().catch(() => null),
      ]);
      setModels(catalog.listed.length ? catalog.listed : MODEL_CATALOG);
      setCatalogReady(catalog.ok);
      setClaudeUsage(usage);
      setOpenaiUsage(openai);
      setToolHealth(health);
      setToolCapabilities(capabilities);
      setProviderAuth(cloudAuth?.ok ? cloudAuth.providers : null);
      setProviderEvidence({
        claude: claudeAuth ? claudeAuth.signedIn === true : null,
        openai: openaiAuth && !openaiAuth.error ? openaiAuth.signedIn === true : null,
        xai: xaiAuth ? xaiAuth.signedIn === true : null,
        moonshot: kimiAuth ? kimiAuth.signedIn === true : null,
      });
      const inferredPrompt = latestUserPrompt(active);
      setPrompt((cur) => cur || inferredPrompt || '');
      setToolsNeeded(active?.toolsEnabled !== false);
      setContextTokens(latestContextTokens(active));
    } finally {
      setLoading(false);
    }
  }, [open, active]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const completeProviderEvidence = useMemo<ProviderAvailabilityEvidence>(() => ({
    ...providerEvidence,
                                                                              
                                                                               
                                                          
    bedrock: providerAuth ? false : null,
    vertex: providerAuth ? false : null,
  }), [providerEvidence, providerAuth]);

  const sessionProviders = useMemo<Record<string, AIProvider>>(() => {
    const out: Record<string, AIProvider> = {};
    for (const session of sessions) {
      out[session.id] = session.provider || providerForModel(session.model);
    }
    return out;
  }, [sessions]);

  const runtimeInputs = useMemo(() => deriveRouterRuntimeInputs({
    models,
    catalogReady,
    providerEvidence: completeProviderEvidence,
    toolCapabilities,
    toolHealth,
    sessionProviders,
  }), [models, catalogReady, completeProviderEvidence, toolCapabilities, toolHealth, sessionProviders]);

  const result = useMemo(
    () =>
      routeProviderModel({
        prompt,
        taskType,
        toolsNeeded,
        contextTokens,
        models,
        claudeUsage,
        openaiUsage,
        toolHealth,
        availableProviders: runtimeInputs.availableProviders,
        availableModels: runtimeInputs.availableModels,
        toolCapableProviders: runtimeInputs.toolCapableProviders,
        providerToolFailureRates: runtimeInputs.providerToolFailureRates,
      }),
    [prompt, taskType, toolsNeeded, contextTokens, models, claudeUsage, openaiUsage, toolHealth, runtimeInputs],
  );

  const best = result.candidates[0] || null;

  function apply(modelId: string) {
    if (loading || !active || runtimeInputs.availableModels[modelId] !== true) return;
    const model = models.find((m) => m.id === modelId);
    if (!model || runtimeInputs.availableProviders[model.provider || providerForModel(model.id)] !== true) return;
    setModel(active.id, modelId, model?.provider);
    setApplied(modelId);
    window.setTimeout(() => setApplied((cur) => (cur === modelId ? '' : cur)), 1400);
  }

  async function configureProviderAuth(provider: CloudProviderAuthId) {
    const template =
      provider === 'bedrock'
        ? 'region=us-east-1\nprofile=default'
        : 'projectId=my-gcp-project\nlocation=us-central1\ncredentialsPath=C:\\path\\to\\service-account.json';
    const label = provider === 'bedrock' ? 'Bedrock' : 'Vertex AI';
    const text = await ask.prompt(
      `Configure ${label}. Enter one key=value pair per line.`,
      { title: `${label} auth`, defaultValue: template, okLabel: 'Save' },
    );
    if (!text) return;
    const config = parseProviderAuthConfig(text);
    setAuthErr('');
    try {
      const r = await window.api.providerAuth.save(provider, config);
      if (!r.ok) {
        setAuthErr(r.error || `${label} auth save failed.`);
        return;
      }
      await refreshProviderAuth();
    } catch (e) {
      setAuthErr(e instanceof Error ? e.message : String(e));
    }
  }

  async function clearProviderAuth(provider: CloudProviderAuthId) {
    const label = provider === 'bedrock' ? 'Bedrock' : 'Vertex AI';
    if (!(await ask.confirm(`Clear saved ${label} provider auth?`, { okLabel: 'Clear', danger: true }))) return;
    setAuthErr('');
    try {
      const r = await window.api.providerAuth.clear(provider);
      if (!r.ok) {
        setAuthErr(r.error || `Could not clear ${label} auth.`);
        return;
      }
      await refreshProviderAuth();
    } catch (e) {
      setAuthErr(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Provider Router" icon={<Route size={15} className="text-accent" />} size="xl">
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] gap-5">
        <section className="flex flex-col gap-4 min-w-0">
          <div className="rounded-xl border border-border-subtle bg-bg-panel p-3">
            <div className="flex items-center justify-between gap-3 mb-2">
              <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">Route input</div>
              <button
                onClick={refresh}
                className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition"
                aria-label="Refresh router data"
              >
                <RefreshCw size={12} className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Paste or type the turn you want to route"
              className="w-full min-h-[130px] rounded-lg bg-bg-input border border-border-subtle focus:border-accent focus:outline-none p-3 text-xs text-text-primary resize-y"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="rounded-xl border border-border-subtle bg-bg-panel p-3">
              <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">Task type</span>
              <div className="mt-2">
                <Select
                  size="sm"
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value as RouteTaskType)}
                >
                  {(['auto', 'code', 'research', 'ui', 'security', 'light'] as RouteTaskType[]).map((x) => (
                    <option key={x} value={x}>{x}</option>
                  ))}
                </Select>
              </div>
            </label>
            <label className="rounded-xl border border-border-subtle bg-bg-panel p-3 flex items-center justify-between gap-3">
              <div>
                <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">Tools needed</div>
                <div className="text-[11px] text-text-muted mt-1">Routes tool-heavy tasks to a tool-capable model</div>
              </div>
              <input type="checkbox" checked={toolsNeeded} onChange={(e) => setToolsNeeded(e.target.checked)} />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Stat icon={<Compass size={12} />} label="Detected task" value={result.taskType} />
            <Stat icon={<SlidersHorizontal size={12} />} label="Context tokens" value={contextTokens.toLocaleString()} />
            <Stat icon={<Wrench size={12} />} label="Tools" value={toolsNeeded ? 'needed' : 'not needed'} />
            <Stat icon={<Shield size={12} />} label="Models scored" value={result.candidates.length.toLocaleString()} />
          </div>

          <ProviderReadinessRows
            models={models}
            catalogReady={catalogReady}
            loading={loading}
            providerEvidence={completeProviderEvidence}
            availableProviders={runtimeInputs.availableProviders}
            cloudStatuses={providerAuth}
          />

          <CloudProviderAuthRows
            statuses={providerAuth}
            loading={loading}
            error={authErr}
            onConfigure={configureProviderAuth}
            onClear={clearProviderAuth}
          />
        </section>

        <section className="min-w-0">
          <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">Recommendation</div>
          {best ? (
            <div className="flex flex-col gap-3">
              <CandidateCard
                candidate={best}
                rank={1}
                active={active?.model === best.model.id}
                applied={applied === best.model.id}
                disabled={loading || !active || runtimeInputs.availableModels[best.model.id] !== true}
                disabledReason={loading ? 'Checking availability' : !active ? 'No active session' : 'Provider unavailable'}
                onApply={() => apply(best.model.id)}
                featured
              />
              <div className="rounded-xl border border-border-subtle bg-bg-panel/80 overflow-hidden">
                {result.candidates.slice(1, 7).map((candidate, index) => (
                  <CandidateCard
                    key={candidate.model.id}
                    candidate={candidate}
                    rank={index + 2}
                    active={active?.model === candidate.model.id}
                    applied={applied === candidate.model.id}
                    disabled={loading || !active || runtimeInputs.availableModels[candidate.model.id] !== true}
                    disabledReason={loading ? 'Checking availability' : !active ? 'No active session' : 'Provider unavailable'}
                    onApply={() => apply(candidate.model.id)}
                  />
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border-subtle bg-bg-panel p-4 text-[12px] text-text-tertiary">
              {loading
                ? 'Checking provider and model availability.'
                : !catalogReady
                  ? 'The model catalog is unavailable. Refresh to try again.'
                  : 'No signed-in provider with a discovered model is ready.'}
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
}

function CandidateCard({
  candidate,
  rank,
  active,
  applied,
  disabled,
  disabledReason,
  onApply,
  featured,
}: {
  candidate: ReturnType<typeof routeProviderModel>['candidates'][number];
  rank: number;
  active: boolean;
  applied: boolean;
  disabled: boolean;
  disabledReason: string;
  onApply: () => void;
  featured?: boolean;
}) {
  return (
    <div className={`${featured ? 'rounded-xl border border-accent/30 bg-accent/10 p-3' : 'p-3 border-b border-border-subtle last:border-b-0 bg-bg-panel/80'}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-[10px] text-text-muted font-mono">#{rank}</span>
            <Bot size={13} className="text-text-tertiary shrink-0" />
            <span className="text-sm font-semibold text-text-primary truncate">{candidate.model.name || candidate.model.id}</span>
            {active && <span className="text-[10px] rounded border border-success/30 bg-success/10 text-success px-1.5">active</span>}
          </div>
          <div className="text-[11px] text-text-tertiary mt-1 font-mono truncate">{candidate.model.id}</div>
        </div>
        <div className="text-right shrink-0">
          <div className="text-lg font-mono font-semibold text-accent tabular-nums">{candidate.score}</div>
          <div className="text-[10px] text-text-muted">{providerLabel(candidate.provider)}</div>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-2">
        <ReasonList title="Reasons" items={candidate.reasons} tone="ok" />
        <ReasonList title="Penalties" items={candidate.penalties} tone="warn" />
      </div>
      <Button
        variant="secondary"
        size="sm"
        onClick={onApply}
        disabled={disabled}
        title={disabled ? disabledReason : undefined}
        leftIcon={applied ? <CheckCircle2 size={12} className="text-success" /> : <Route size={12} />}
        className="mt-3"
      >
        {applied ? 'Applied' : disabled ? disabledReason : 'Apply to active session'}
      </Button>
    </div>
  );
}

function ReasonList({ title, items, tone }: { title: string; items: string[]; tone: 'ok' | 'warn' }) {
  const color = tone === 'ok' ? 'text-success' : 'text-warn';
  return (
    <div className="rounded-lg border border-border-subtle bg-bg-input px-2.5 py-2 min-h-[58px]">
      <div className={`text-[10px] uppercase tracking-[0.12em] font-semibold ${color}`}>{title}</div>
      <div className="mt-1 space-y-0.5">
        {items.length ? (
          items.slice(0, 3).map((item) => (
            <div key={item} className="text-[11px] text-text-tertiary">
              {item}
            </div>
          ))
        ) : (
          <div className="text-[11px] text-text-muted">none</div>
        )}
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-panel p-3">
      <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.12em] text-text-muted font-semibold">
        {icon}
        {label}
      </div>
      <div className="text-sm font-mono font-semibold text-text-primary mt-1 tabular-nums">{value}</div>
    </div>
  );
}

function ProviderReadinessRows({
  models,
  catalogReady,
  loading,
  providerEvidence,
  availableProviders,
  cloudStatuses,
}: {
  models: Model[];
  catalogReady: boolean;
  loading: boolean;
  providerEvidence: ProviderAvailabilityEvidence;
  availableProviders: Partial<Record<AIProvider, boolean>>;
  cloudStatuses: Record<CloudProviderAuthId, ProviderAuthStatus> | null;
}) {
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-panel p-3">
      <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">Provider readiness</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {ROUTER_PROVIDER_ORDER.map((provider) => {
          const modelCount = models.filter((model) => (
            !model.hidden && (model.provider || providerForModel(model.id)) === provider
          )).length;
          const evidence = providerEvidence[provider];
          const ready = availableProviders[provider] === true;
          const cloud = provider === 'bedrock' || provider === 'vertex';
          const cloudConfigured = cloud && cloudStatuses?.[provider]?.configured === true;
          let status: string;
          if (ready) status = `${modelCount} ${modelCount === 1 ? 'model' : 'models'}`;
          else if (loading && (!catalogReady || evidence == null)) status = 'checking';
          else if (!catalogReady) status = 'catalog unavailable';
          else if (evidence == null) status = 'status unavailable';
          else if (cloud) status = cloudConfigured ? 'execution unavailable' : 'not configured';
          else if (evidence === false) status = 'sign in required';
          else status = 'no discovered models';
          return (
            <div key={provider} className="rounded-lg bg-bg-input border border-border-subtle px-2.5 py-2 flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-primary truncate">{providerLabel(provider)}</span>
              <Badge variant={ready ? 'success' : evidence === false ? 'warn' : 'neutral'}>{status}</Badge>
            </div>
          );
        })}
      </div>
      <div className="mt-2 text-[10px] text-text-muted">
        Only providers with a live sign-in and a discovered model can be recommended.
      </div>
    </div>
  );
}

function CloudProviderAuthRows({
  statuses,
  loading,
  error,
  onConfigure,
  onClear,
}: {
  statuses: Record<CloudProviderAuthId, ProviderAuthStatus> | null;
  loading: boolean;
  error?: string;
  onConfigure: (provider: CloudProviderAuthId) => void;
  onClear: (provider: CloudProviderAuthId) => void;
}) {
  const rows: Array<{ provider: CloudProviderAuthId; label: string }> = [
    { provider: 'bedrock', label: 'Bedrock' },
    { provider: 'vertex', label: 'Vertex AI' },
  ];
  return (
    <div className="rounded-xl border border-border-subtle bg-bg-panel p-3">
      <div className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold mb-2">Cloud provider auth</div>
      <div className="space-y-2">
        {rows.map((row) => {
          const status = statuses?.[row.provider];
          const configured = !!status?.configured;
          const checking = loading && !status;
          return (
            <div key={row.provider} className="rounded-lg bg-bg-input border border-border-subtle px-2.5 py-2 flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-text-primary">{row.label}</span>
                  <span className={`text-[10px] rounded px-1.5 border ${configured ? 'text-success border-success/30 bg-success/10' : 'text-text-tertiary border-border-subtle bg-bg-panel'}`}>
                    {checking ? 'checking' : configured ? 'configured' : 'not set'}
                  </span>
                </div>
                <div className="text-[10px] text-text-muted truncate">
                  {checking ? 'Checking saved configuration.' : status?.summary || 'Credentials are stored encrypted in userData.'}
                </div>
              </div>
              <button
                onClick={() => onConfigure(row.provider)}
                className="h-7 px-2 rounded-md text-[11px] bg-bg-panel hover:bg-bg-hover border border-border-subtle text-text-secondary hover:text-text-primary transition"
              >
                Configure
              </button>
              {configured && (
                <button
                  onClick={() => onClear(row.provider)}
                  className="h-7 px-2 rounded-md text-[11px] bg-bg-panel hover:bg-danger/10 border border-border-subtle text-text-secondary hover:text-danger transition"
                >
                  Clear
                </button>
              )}
            </div>
          );
        })}
      </div>
      {error && <div className="mt-2 text-[11px] text-danger">{error}</div>}
      <div className="mt-2 text-[10px] text-text-muted">
        Live Bedrock/Vertex AI routing stays blocked until AWS/GCP runtime credentials are present on this machine.
      </div>
    </div>
  );
}

function parseProviderAuthConfig(text: string): ProviderAuthConfig {
  const out: ProviderAuthConfig = {};
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim() as keyof ProviderAuthConfig;
    const value = trimmed.slice(idx + 1).trim();
    if (['label', 'region', 'profile', 'projectId', 'location', 'credentialsPath'].includes(key)) {
      (out as Record<string, string>)[key] = value;
    }
  }
  return out;
}

function latestUserPrompt(session: ReturnType<typeof useSessions.getState>['sessions'][number] | null) {
  if (!session) return '';
  return [...session.messages].reverse().find((m) => m.role === 'user')?.content || '';
}

function latestContextTokens(session: ReturnType<typeof useSessions.getState>['sessions'][number] | null) {
  if (!session) return 0;
  for (let i = session.messages.length - 1; i >= 0; i--) {
    const m = session.messages[i];
    if (m.role === 'assistant' && m.usage) {
	      const t = contextTokensFromUsage(m.usage, session.model);
      if (t) return t;
    }
  }
  return 0;
}
