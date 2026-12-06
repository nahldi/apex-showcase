                                                                             
                                                                              
                                                                   
                                                                              
                                     
import { useEffect, useMemo, useState } from 'react';
import {
  Sliders,
  Save,
  Check,
  Plus,
  Trash2,
  Bot,
  Code2,
  FileJson,
  Loader2,
  AlertCircle,
  ChevronRight,
  X,
} from 'lucide-react';
import { Modal } from './Modal';
import { Select } from './ui';
import { useSafeTimeout } from '../lib/useSafeTimeout';
import { usePrompt } from '../lib/useNativePrompt';
import { MODEL_CATALOG, PROVIDER_ORDER, providerLabel } from '../lib/models';
import { effortLevelsForModel, normalizeEffortAlias } from '../lib/effort';
import { PERMISSION_MODES, permissionModeDescription } from '../lib/permissionModes';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface Custom {
  systemPromptDefault: string;
  alwaysAllowedTools: string;
  customAgents: string;
  defaultModel: string;
  defaultEffort: string;
  defaultPermissionMode: string;
}

const DEFAULTS: Custom = {
  systemPromptDefault: '',
  alwaysAllowedTools: '',
  customAgents: '{}',
  defaultModel: 'claude-opus-5',
  defaultEffort: 'ultracode',
  defaultPermissionMode: 'bypassPermissions',
};


interface PickerOption {
  id: string;
  description?: string;
}

export function CustomizeModal({ open, onClose }: Props) {
  const [c, setC] = useState<Custom>(DEFAULTS);
  const [snapshot, setSnapshot] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);                                 
  const safeTimeout = useSafeTimeout();

  useEffect(() => {
    if (!open) return;
    setSaveErr(null);
    setLoaded(false);
    window.api.settings.get().then((s) => {
      const merged = { ...DEFAULTS, ...((s.customize as Partial<Custom>) || {}) };
      setC(merged);
      setSnapshot(JSON.stringify(merged));
      setSaved(false);
      setLoaded(true);
    }).catch((e) => {
                                                                                   
                                                                                 
                                                                               
      setSaveErr(`Couldn't load your saved settings (${e instanceof Error ? e.message : String(e)}). Saving is disabled so it can't be overwritten with defaults. Reopen to retry.`);
    });
  }, [open]);

  const dirty = useMemo(() => JSON.stringify(c) !== snapshot, [c, snapshot]);

  async function save() {
                                                                                  
    if (!loaded) {
      setSaveErr('Not saving: your existing customization never loaded. Reopen this dialog to retry.');
      return;
    }
    setSaving(true);
    setSaveErr(null);
    try {
      await window.api.settings.set({ customize: c });
                                                                                
                                                
      try {
        (window as any).__cab_customize = c;
      } catch {}
      setSnapshot(JSON.stringify(c));
      setSaved(true);
      safeTimeout(() => setSaved(false), 1500);
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Customize"
      icon={<Sliders size={15} className="text-accent" />}
      size="lg"
      disableBackdropClose
      footer={
        <div className="flex items-center gap-3">
          {dirty && !saved && (
            <span className="flex items-center gap-1.5 text-[11px] text-warn animate-fade-in">
              <span className="h-1.5 w-1.5 rounded-full bg-warn" />
              Unsaved changes
            </span>
          )}
          <button
            onClick={save}
            disabled={saving || !loaded                                                  }
            className={`h-8 px-4 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
              saved ? 'bg-success text-bg-base' : 'bg-accent hover:bg-accent-hover text-accent-foreground'
            }`}
          >
            {saving ? <Loader2 size={12} className="animate-spin" /> : saved ? <Check size={12} /> : <Save size={12} />}
            {saved ? 'Saved' : 'Save'}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {saveErr && (
          <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words flex items-start gap-2 animate-fade-in">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            {saveErr}
          </div>
        )}

        {                                }
        <section className="flex flex-col gap-2">
          <MicroLabel>New-session defaults</MicroLabel>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Model">
              <Select
                value={c.defaultModel}
                onChange={(e) => setC({ ...c, defaultModel: e.target.value })}
              >
                {PROVIDER_ORDER.map((provider) => (
                  <optgroup key={provider} label={providerLabel(provider)}>
                    {MODEL_CATALOG.filter((m) => m.provider === provider).map((m) => (
                      <option key={m.id} value={m.id}>{m.name}</option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <Field label="Effort">
              <Select
                value={normalizeEffortAlias(c.defaultEffort) || c.defaultEffort}
                onChange={(e) => setC({ ...c, defaultEffort: e.target.value })}
              >
                {                                                           
                                                                              
                                                                               
                                                                                
                                                                        }
                {(() => {
                  const levels = effortLevelsForModel(c.defaultModel);
                  const cur = normalizeEffortAlias(c.defaultEffort);
                  const opts = levels.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ));
                  if (cur && !levels.some((l) => l.id === cur)) {
                    opts.unshift(<option key={cur} value={cur}>{cur}</option>);
                  }
                  return opts;
                })()}
              </Select>
            </Field>
            <Field
              label="What Apex may do without asking"
              caption={permissionModeDescription(c.defaultPermissionMode)}
            >
              <Select
                value={c.defaultPermissionMode}
                aria-label="What Apex may do without asking"
                onChange={(e) => setC({ ...c, defaultPermissionMode: e.target.value })}
              >
                {                                                                 
                                                                              }
                {PERMISSION_MODES.map((mode) => (
                  <option key={mode.id} value={mode.id}>{mode.label}</option>
                ))}
              </Select>
            </Field>
          </div>
        </section>

        {                              }
        <section className="flex flex-col gap-3">
          <Field label="Default system prompt">
            <textarea
              value={c.systemPromptDefault}
              onChange={(e) => setC({ ...c, systemPromptDefault: e.target.value })}
              rows={5}
              placeholder="You are a helpful coding assistant…"
              className="w-full px-2.5 py-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm text-text-primary resize-none leading-relaxed transition-colors"
            />
          </Field>
          <Field label="Always-allowed tools" caption="Comma-separated; supports patterns like Bash(git *)">
            <input
              value={c.alwaysAllowedTools}
              onChange={(e) => setC({ ...c, alwaysAllowedTools: e.target.value })}
              placeholder="Bash(git *), Edit, Read"
              className="w-full h-9 px-2.5 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-sm text-text-primary font-mono transition-colors"
            />
          </Field>
        </section>

        <CustomAgentsEditor
          json={c.customAgents}
          onChange={(json) => setC({ ...c, customAgents: json })}
        />
      </div>
    </Modal>
  );
}

                                                                             
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

function Field({ label, caption, children }: { label: string; caption?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <MicroLabel>{label}</MicroLabel>
      {children}
      {caption && <span className="text-[10px] text-text-muted leading-snug">{caption}</span>}
    </div>
  );
}

interface CustomAgent {
  description: string;
  prompt: string;
  model?: string;
  effort?: string;
  tools?: string[];
                                                                                  
  mcpServers?: string[];
                                                                       
  skills?: string[];
}

function CustomAgentsEditor({ json, onChange }: { json: string; onChange: (next: string) => void }) {
  const ask = usePrompt();
                                                                            
                                                                       
  const [rawMode, setRawMode] = useState(false);
  const [toolOptions, setToolOptions] = useState<PickerOption[]>([]);
  const [mcpOptions, setMcpOptions] = useState<PickerOption[]>([]);
  const [skillOptions, setSkillOptions] = useState<PickerOption[]>([]);
  const parsed = useMemo<{ ok: true; agents: Record<string, CustomAgent> } | { ok: false; error: string }>(() => {
    if (!json || !json.trim()) return { ok: true, agents: {} };
    try {
      const o = JSON.parse(json);
      if (!o || typeof o !== 'object' || Array.isArray(o)) {
        return { ok: false, error: 'Expected object (e.g. {"reviewer": {…}})' };
      }
      return { ok: true, agents: o as Record<string, CustomAgent> };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Invalid JSON' };
    }
  }, [json]);

                                                                               
                                                                           
                                                                    
  const effectiveRaw = rawMode || !parsed.ok;

  useEffect(() => {
    let cancelled = false;
    async function loadPickerCatalogs() {
      const [tools, mcpCfg, mcpStatus, skills] = await Promise.all([
        window.api.agentTools.list().catch(() => []),
        window.api.mcp.listConfig().catch(() => ({ servers: [] })),
        window.api.mcp.status().catch(() => []),
        window.api.skills.list().catch(() => []),
      ]);
      if (cancelled) return;
      setToolOptions(
        [...tools]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((t) => ({ id: t.name, description: t.description })),
      );
      const mcpNames = new Set<string>();
      for (const srv of mcpCfg.servers || []) if (srv?.name) mcpNames.add(String(srv.name));
      for (const srv of mcpStatus || []) if (srv?.name) mcpNames.add(String(srv.name));
      setMcpOptions([...mcpNames].sort((a, b) => a.localeCompare(b)).map((id) => ({ id })));
      setSkillOptions(
        [...skills]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((s) => ({ id: s.name, description: s.enabled ? 'Enabled' : 'Installed, disabled' })),
      );
    }
    loadPickerCatalogs();
    return () => {
      cancelled = true;
    };
  }, []);

  function update(next: Record<string, CustomAgent>) {
    onChange(JSON.stringify(next, null, 2));
  }

  async function addAgent() {
    const name = await ask.prompt('Agent name (lowercase, no spaces, used as ID)', {
      title: 'New custom agent',
      placeholder: 'reviewer',
      okLabel: 'Create',
    });
    if (!name) return;
    const slug = name.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    if (!slug) return;
    if (parsed.ok && parsed.agents[slug]) {
      await ask.confirm(`Agent "${slug}" already exists.`, { okLabel: 'OK' });
      return;
    }
    update({
      ...(parsed.ok ? parsed.agents : {}),
      [slug]: {
        description: 'Short description of when to use this agent',
        prompt: 'You are a specialist agent. Your task is to…',
      },
    });
  }

  async function rename(oldName: string) {
    const next = await ask.prompt(`Rename agent "${oldName}"`, {
      title: 'Rename agent',
      defaultValue: oldName,
      okLabel: 'Rename',
    });
    if (!next || !parsed.ok) return;
    const slug = next.toLowerCase().replace(/[^a-z0-9_-]/g, '-');
    if (slug === oldName) return;
    if (parsed.agents[slug]) {
      await ask.confirm(`"${slug}" already exists.`, { okLabel: 'OK' });
      return;
    }
    const map = { ...parsed.agents };
    map[slug] = map[oldName];
    delete map[oldName];
    update(map);
  }

  async function remove(name: string) {
    const ok = await ask.confirm(`Delete agent "${name}"?`, { okLabel: 'Delete', danger: true });
    if (!ok || !parsed.ok) return;
    const map = { ...parsed.agents };
    delete map[name];
    update(map);
  }

  function patch(name: string, patchData: Partial<CustomAgent>) {
    if (!parsed.ok) return;
    const map = { ...parsed.agents, [name]: { ...parsed.agents[name], ...patchData } };
    update(map);
  }

  const agentCount = parsed.ok ? Object.keys(parsed.agents).length : 0;

  return (
    <section className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot size={12} className="text-text-tertiary" aria-hidden="true" />
          <MicroLabel>Custom agents</MicroLabel>
          {parsed.ok && agentCount > 0 && (
            <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
              {agentCount}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 p-0.5 rounded-md bg-bg-elevated border border-border-subtle" role="tablist" aria-label="Agent editor mode">
          <button
            onClick={() => setRawMode(false)}
            disabled={!parsed.ok}
            role="tab"
            aria-selected={!effectiveRaw}
            className={`h-5 px-2 rounded text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed ${
              !effectiveRaw ? 'bg-accent text-accent-foreground font-semibold' : 'text-text-tertiary hover:text-text-primary'
            }`}
            title={parsed.ok ? 'Visual editor' : 'Fix the JSON first'}
          >
            <Code2 size={9} /> Editor
          </button>
          <button
            onClick={() => setRawMode(true)}
            role="tab"
            aria-selected={effectiveRaw}
            className={`h-5 px-2 rounded text-[10px] uppercase tracking-wider transition-colors flex items-center gap-1 ${
              effectiveRaw ? 'bg-accent text-accent-foreground font-semibold' : 'text-text-tertiary hover:text-text-primary'
            }`}
            title="Raw JSON"
          >
            <FileJson size={9} /> JSON
          </button>
        </div>
      </div>
      {!parsed.ok && (
        <div className="flex items-start gap-2 px-2.5 py-1.5 rounded-lg bg-danger/10 border border-danger/40 text-[11px] text-danger animate-fade-in">
          <AlertCircle size={12} className="mt-0.5 shrink-0" />
          Parse error: {parsed.error}
        </div>
      )}
      {effectiveRaw ? (
        <textarea
          value={json}
          onChange={(e) => onChange(e.target.value)}
          rows={6}
          placeholder='{"reviewer": {"description": "Reviews code for issues", "prompt": "You are a code reviewer…"}}'
          className="w-full px-2.5 py-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary font-mono resize-none leading-relaxed transition-colors"
        />
      ) : (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-1 scrollbar-thin">
          {agentCount === 0 && (
            <div className="flex flex-col items-center gap-1.5 py-6 text-center border border-dashed border-border rounded-xl">
              <Bot size={16} className="text-text-muted" aria-hidden="true" />
              <span className="text-[11px] text-text-muted">
                No custom agents yet. Use <span className="text-text-secondary font-medium">New agent</span> below.
              </span>
            </div>
          )}
          {parsed.ok &&
            Object.entries(parsed.agents).map(([name, agent]) => (
              <details
                key={name}
                className="group rounded-xl bg-bg-panel border border-border-subtle hover:border-border transition-colors [&[open]>summary]:border-b [&[open]>summary]:border-border-subtle"
              >
                <summary className="px-3 py-2 flex items-center gap-2.5 cursor-pointer list-none select-none">
                  <ChevronRight
                    size={11}
                    className="text-text-muted shrink-0 transition-transform group-open:rotate-90"
                    aria-hidden="true"
                  />
                  <span className="h-6 w-6 rounded-md bg-accent/15 border border-accent/30 text-accent flex items-center justify-center shrink-0">
                    <Bot size={11} />
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-mono text-text-primary truncate">{name}</div>
                    <div className="text-[10px] text-text-muted truncate">{agent.description || '(no description)'}</div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      rename(name);
                    }}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 px-1.5 h-6 rounded-md text-[10px] text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors"
                    title="Rename"
                    aria-label={`Rename agent ${name}`}
                  >
                    Rename
                  </button>
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      remove(name);
                    }}
                    className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100 h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors"
                    title="Delete"
                    aria-label={`Delete agent ${name}`}
                  >
                    <Trash2 size={11} />
                  </button>
                </summary>
                <div className="p-3 space-y-2.5">
                  <div>
                    <div className="text-[9px] uppercase tracking-[0.12em] text-text-muted font-semibold mb-1">Description</div>
                    <input
                      value={agent.description || ''}
                      onChange={(e) => patch(name, { description: e.target.value })}
                      placeholder="When to use this agent"
                      className="w-full h-7 px-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs text-text-primary transition-colors"
                    />
                  </div>
                  <div>
                    <div className="text-[9px] uppercase tracking-[0.12em] text-text-muted font-semibold mb-1">System prompt</div>
                    <textarea
                      value={agent.prompt || ''}
                      onChange={(e) => patch(name, { prompt: e.target.value })}
                      rows={4}
                      placeholder="You are a specialist agent. Your task is to…"
                      className="w-full px-2 py-1.5 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-[11px] font-mono text-text-primary resize-none leading-relaxed transition-colors"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <div className="text-[9px] uppercase tracking-[0.12em] text-text-muted font-semibold mb-1">Model</div>
                      <Select
                        size="sm"
                        value={agent.model || ''}
                        onChange={(e) => patch(name, { model: e.target.value || undefined })}
                      >
                        <option value="">Inherit</option>
                        {PROVIDER_ORDER.map((provider) => (
                          <optgroup key={provider} label={providerLabel(provider)}>
                            {MODEL_CATALOG.filter((m) => m.provider === provider).map((m) => (
                              <option key={m.id} value={m.id}>{m.name}</option>
                            ))}
                          </optgroup>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <div className="text-[9px] uppercase tracking-[0.12em] text-text-muted font-semibold mb-1">Effort</div>
                      <Select
                        size="sm"
                        value={agent.effort || ''}
                        onChange={(e) => patch(name, { effort: e.target.value || undefined })}
                      >
                        <option value="">Inherit</option>
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                        <option value="xhigh">X-High</option>
                        <option value="ascend">Ascend</option>
                        <option value="max">Max</option>
                        <option value="ultracode">Ultracode</option>
                      </Select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="col-span-2">
                      <AgentPicker
                        label="Allowed tools"
                        emptyLabel="All tools"
                        placeholder="Search tool names"
                        options={toolOptions}
                        selected={agent.tools || []}
                        onChange={(tools) => patch(name, { tools })}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <AgentPicker
                        label="Attached MCP servers"
                        emptyLabel="All configured MCP"
                        placeholder="Search server names"
                        options={mcpOptions}
                        selected={agent.mcpServers || []}
                        onChange={(mcpServers) => patch(name, { mcpServers })}
                      />
                    </div>
                    <div>
                      <AgentPicker
                        label="Attached skills"
                        emptyLabel="No skills"
                        placeholder="Search skill names"
                        options={skillOptions}
                        selected={agent.skills || []}
                        onChange={(skills) => patch(name, { skills })}
                      />
                    </div>
                  </div>
                </div>
              </details>
            ))}
        </div>
      )}
      <button
        onClick={addAgent}
        className="self-start inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-dashed border-border text-xs text-text-tertiary hover:text-accent hover:border-accent/40 hover:bg-accent/5 transition-colors font-medium"
      >
        <Plus size={12} />
        New agent
      </button>
    </section>
  );
}

function AgentPicker({
  label,
  emptyLabel,
  placeholder,
  options,
  selected,
  onChange,
}: {
  label: string;
  emptyLabel: string;
  placeholder: string;
  options: PickerOption[];
  selected: string[];
  onChange: (next: string[]) => void;
}) {
  const [query, setQuery] = useState('');
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options
      .filter((opt) => !selectedSet.has(opt.id))
      .filter((opt) => !q || opt.id.toLowerCase().includes(q) || (opt.description || '').toLowerCase().includes(q))
      .slice(0, 8);
  }, [options, query, selectedSet]);
  const canAddQuery = query.trim() && !selectedSet.has(query.trim()) && !options.some((opt) => opt.id === query.trim());

  function setNext(next: string[]) {
    onChange([...new Set(next.map((x) => x.trim()).filter(Boolean))]);
  }

  function add(id: string) {
    setNext([...selected, id]);
    setQuery('');
  }

  function remove(id: string) {
    setNext(selected.filter((x) => x !== id));
  }

  return (
    <div className="rounded-md border border-border-subtle bg-bg-input/70 p-2">
      <div className="text-[9px] uppercase tracking-[0.12em] text-text-muted font-semibold mb-1">{label}</div>
      <div className="min-h-7 flex flex-wrap gap-1.5">
        {selected.length === 0 ? (
          <span className="h-6 inline-flex items-center rounded-md border border-dashed border-border-subtle px-2 text-[10px] text-text-muted">
            {emptyLabel}
          </span>
        ) : (
          selected.map((id) => (
            <span
              key={id}
              className="h-6 max-w-full inline-flex items-center gap-1 rounded-md border border-accent/30 bg-accent/10 px-1.5 text-[10px] font-mono text-accent"
              title={id}
            >
              <span className="truncate">{id}</span>
              <button
                onClick={() => remove(id)}
                className="rounded text-accent/80 hover:text-accent hover:bg-accent/15"
                aria-label={`Remove ${id}`}
              >
                <X size={10} />
              </button>
            </span>
          ))
        )}
      </div>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={placeholder}
        className="mt-2 w-full h-7 px-2 rounded-md bg-bg-base/70 border border-border-subtle focus:border-accent outline-none text-xs font-mono text-text-primary transition-colors"
      />
      {(visible.length > 0 || canAddQuery) && (
        <div className="mt-1.5 max-h-28 overflow-y-auto rounded-md border border-border-subtle bg-bg-panel/80">
          {visible.map((opt) => (
            <button
              key={opt.id}
              onClick={() => add(opt.id)}
              className="w-full px-2 py-1.5 text-left hover:bg-bg-hover transition-colors"
              title={opt.description || opt.id}
            >
              <div className="text-[11px] font-mono text-text-secondary truncate">{opt.id}</div>
              {opt.description && <div className="text-[10px] text-text-muted truncate">{opt.description}</div>}
            </button>
          ))}
          {canAddQuery && (
            <button
              onClick={() => add(query.trim())}
              className="w-full px-2 py-1.5 text-left text-[11px] font-mono text-accent hover:bg-accent/10 transition-colors"
            >
              Add "{query.trim()}"
            </button>
          )}
        </div>
      )}
    </div>
  );
}
