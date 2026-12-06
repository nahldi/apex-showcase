                                                                         
                                                                             
                                                                               
                                                                               
                                                                  
                                                                               
                                                                               
                                                                   
import { useEffect, useState } from 'react';
import {
  Sparkles,
  Search,
  Bug,
  FileCode,
  Library,
  Wand2,
  ShieldCheck,
  BookOpen,
  Bookmark,
  Plus,
  Pencil,
  Trash2,
  Copy,
  Loader2,
  AlertCircle,
  ArrowRight,
  Zap,
  Shield,
  Wrench,
  Cpu,
  TerminalSquare,
  Check,
  X,
  type LucideIcon,
} from 'lucide-react';
import { nanoid } from 'nanoid';
import { Modal, Button, Input, Textarea, Select } from './ui';
import { useSessions } from '../stores/sessions';
import { usePrompt } from '../lib/useNativePrompt';
import type { AIProvider, Effort, PermissionMode } from '../types';
import { MODEL_CATALOG, PROVIDER_ORDER, providerLabel } from '../lib/models';

interface Props {
  open: boolean;
  onClose: () => void;
}

                                                                          
                                                       
interface TemplateBase {
  id: string;
  name: string;
  desc: string;
  system: string;
  permissionMode: PermissionMode;
  toolsEnabled: boolean;
  model?: string;
  effort?: Effort;
  starterPrompt?: string;
}

interface BuiltinTemplate extends TemplateBase {
  icon: LucideIcon;
}

type CustomTemplate = TemplateBase;

const TEMPLATES: BuiltinTemplate[] = [
  {
    id: 'code-review',
    name: 'Code review',
    desc: 'Reviews a diff or PR for bugs, style, security issues. Outputs severity-tagged findings.',
    icon: Search,
    system:
      'You are a senior code reviewer. Read the user-provided diff or files. Output one finding per line: `path:line: <emoji> <severity>: <problem>. <fix>.`. Severities: 🔴 critical, 🟠 high, 🟡 medium, 🟢 low. Skip stylistic nits. No praise. No grouping headers.',
    permissionMode: 'default',
    toolsEnabled: true,
    effort: 'high',
    starterPrompt: 'Review the diff at HEAD vs main in the current workspace.',
  },
  {
    id: 'bug-hunt',
    name: 'Bug hunt',
    desc: 'Hunts for bugs, race conditions, broken wires across the codebase.',
    icon: Bug,
    system:
      'You are a careful debugger. Use grep/read_file to investigate the codebase before claiming bugs. Cite file:line for every finding. Distinguish real bugs from theoretical concerns. Fix when explicitly asked.',
    permissionMode: 'acceptEdits',
    toolsEnabled: true,
    effort: 'high',
    starterPrompt: 'Find the most likely cause of bug: <describe>',
  },
  {
    id: 'refactor',
    name: 'Refactor / cleanup',
    desc: 'Mechanical refactors, renames, extractions, dead-code removal.',
    icon: FileCode,
    system:
      'You are a careful refactorer. Make small atomic changes. Never alter behavior unless explicitly asked. Run `tsc -b` (or equivalent) after each meaningful change and report results.',
    permissionMode: 'acceptEdits',
    toolsEnabled: true,
    effort: 'medium',
    starterPrompt: 'Refactor: <describe>',
  },
  {
    id: 'research',
    name: 'Research',
    desc: 'Web research using web_search + browser tools. Returns sourced findings.',
    icon: BookOpen,
    system:
      'You are a research assistant. Use web_search for fresh info and browser_navigate/browser_get_text to read sources. Cite every claim w/ a URL. Distinguish primary sources from blog opinion. Output structured: claim → source → confidence.',
    permissionMode: 'default',
    toolsEnabled: true,
    effort: 'medium',
    starterPrompt: 'Research: <topic>',
  },
  {
    id: 'docs',
    name: 'Docs writer',
    desc: 'Drafts README/API/inline docs. No code changes unless asked.',
    icon: Library,
    system:
      'You are a technical writer. Be concise and accurate. Show, don\'t tell — use code blocks. Avoid marketing voice. Keep paragraphs short. Update only what was asked; don\'t volunteer rewrites of unrelated sections.',
    permissionMode: 'default',
    toolsEnabled: true,
    effort: 'medium',
    starterPrompt: 'Write docs for: <module/feature>',
  },
  {
    id: 'security',
    name: 'Security audit',
    desc: 'Hunts injection, auth bugs, secret leaks, unsafe defaults.',
    icon: ShieldCheck,
    system:
      'You are an offensive security reviewer. Look for: SQL injection, command injection, XSS, SSRF, auth bypasses, hardcoded secrets, weak crypto, race conditions, unsafe deserialization, missing rate limits, CSRF, prototype pollution. Output one finding per line w/ severity + reproduction sketch.',
    permissionMode: 'default',
    toolsEnabled: true,
    effort: 'high',
    starterPrompt: 'Security audit of the current workspace.',
  },
  {
    id: 'general',
    name: 'General chat',
    desc: 'Your default model w/ no system prompt + tools off.',
    icon: Sparkles,
    system: '',
    permissionMode: 'default',
    toolsEnabled: false,
    effort: 'medium',
  },
  {
    id: 'planning',
    name: 'Implementation planner',
    desc: 'Produces step-by-step implementation plans w/ files + risks. No edits.',
    icon: Wand2,
    system:
      'You are an architect. Produce a step-by-step plan: ordered steps w/ files touched, risks, fallback strategies. Do NOT make edits. Suggest tests + verification commands per step.',
    permissionMode: 'plan',
    toolsEnabled: true,
    effort: 'xhigh',
    starterPrompt: 'Plan: <feature>',
  },
];

                                                                                

const EFFORT_LABEL: Record<Effort, string> = {
  fast: 'Fast',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'X-High',
  ascend: 'Ascend',
  ascended: 'Ascend',
  max: 'Max',
  ultracode: 'Ultracode',
};

const PERM_LABEL: Partial<Record<PermissionMode, string>> = {
  default: 'Default',
  plan: 'Plan only',
  acceptEdits: 'Accept edits',
  bypassPermissions: 'Bypass perms',
  dontAsk: "Don't ask",
  auto: 'Auto',
  delegate: 'Delegate',
};

const MODEL_OPTIONS: Array<{ id: string; label: string; provider?: AIProvider }> =
  MODEL_CATALOG.map((m) => ({ id: m.id, label: m.name, provider: m.provider }));

function modelLabel(id: string) {
  return MODEL_OPTIONS.find((m) => m.id === id)?.label || id;
}

                                                                                

                                                         
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <MicroLabel>{label}</MicroLabel>
      {children}
      {hint && <p className="text-[11px] text-text-muted leading-relaxed">{hint}</p>}
    </div>
  );
}

                                                                     
function CheckRow({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-2 text-[12px] text-text-secondary hover:text-text-primary transition-colors"
    >
      <span
        className={`h-4 w-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
          checked ? 'bg-accent border-accent' : 'border-border bg-bg-input'
        }`}
      >
        {checked && <Check size={11} className="text-bg-base" />}
      </span>
      {label}
    </button>
  );
}

                                                                          
function MetaChip({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 text-[9px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-bg-input text-text-tertiary border border-border-subtle whitespace-nowrap">
      <Icon size={9} aria-hidden="true" />
      {children}
    </span>
  );
}

const cardIconBtnCls =
  'h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors';

function emptyDraft(): CustomTemplate {
  return {
    id: nanoid(),
    name: '',
    desc: '',
    system: '',
    permissionMode: 'default',
    toolsEnabled: true,
    effort: 'medium',
  };
}

                                                                              
                                                                              
                                                                            
                                                               
function TemplateCard({
  t,
  icon: Icon,
  custom,
  onPick,
  onEdit,
  onRemove,
  onDuplicate,
}: {
  t: TemplateBase;
  icon: LucideIcon;
  custom?: boolean;
  onPick: (t: TemplateBase) => void;
  onEdit?: (t: TemplateBase) => void;
  onRemove?: (t: TemplateBase) => void;
  onDuplicate?: (t: TemplateBase) => void;
}) {
  return (
                                                                                     
                                                                                  
                                                                                   
                                                                                  
                                                                                    
                                                                                    
                                                                                   
                                                                                    
                                                                       
    <div
      role="group"
      aria-label={`Template ${t.name || 'Untitled'}`}
      onClick={() => onPick(t)}
      className="group text-left p-3.5 rounded-xl bg-bg-panel border border-border-subtle hover:border-accent/40 focus-within:border-accent/40 hover:shadow-e2 focus-within:shadow-e2 transition-all cursor-pointer flex flex-col gap-2 animate-fade-in"
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <span
          className="h-8 w-8 rounded-lg bg-accent/10 border border-accent/20 text-accent flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <Icon size={14} />
        </span>
        <span className="text-[13px] font-semibold text-text-primary truncate flex-1 min-w-0 group-hover:text-accent transition-colors">
          {t.name || 'Untitled'}
        </span>
        <span className="flex items-center gap-0.5 shrink-0">
          {custom && onEdit && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onEdit(t);
              }}
              className={`${cardIconBtnCls} opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
              title="Edit template"
              aria-label={`Edit template ${t.name || 'Untitled'}`}
            >
              <Pencil size={12} />
            </button>
          )}
          {custom && onRemove && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onRemove(t);
              }}
              className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
              title="Delete template"
              aria-label={`Delete template ${t.name || 'Untitled'}`}
            >
              <Trash2 size={12} />
            </button>
          )}
          {!custom && onDuplicate && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onDuplicate(t);
              }}
              className={`${cardIconBtnCls} opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
              title="Duplicate as a custom template"
              aria-label={`Duplicate template ${t.name} as a custom template`}
            >
              <Copy size={12} />
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onPick(t);
            }}
            className="h-7 px-2 rounded-md flex items-center gap-1 text-[11px] font-semibold text-accent bg-accent/10 hover:bg-accent/20 border border-accent/20 transition-colors"
            aria-label={`Start a session from template ${t.name || 'Untitled'}`}
          >
            Use
            <ArrowRight size={11} aria-hidden="true" />
          </button>
        </span>
      </div>

      {t.desc && <p className="text-[11px] text-text-tertiary leading-snug line-clamp-2">{t.desc}</p>}

      <div className="flex items-center gap-1 flex-wrap mt-auto pt-0.5">
        {t.model && <MetaChip icon={Cpu}>{modelLabel(t.model)}</MetaChip>}
        <MetaChip icon={Zap}>{EFFORT_LABEL[t.effort || 'medium']}</MetaChip>
        <MetaChip icon={Shield}>{PERM_LABEL[t.permissionMode] || t.permissionMode}</MetaChip>
        <MetaChip icon={Wrench}>{t.toolsEnabled ? 'Tools' : 'No tools'}</MetaChip>
        {t.starterPrompt && <MetaChip icon={TerminalSquare}>Starter</MetaChip>}
      </div>
    </div>
  );
}

export function SessionTemplatesModal({ open, onClose }: Props) {
  const { newSession, setActive } = useSessions();
  const ask = usePrompt();

                                                                              
  const [customs, setCustoms] = useState<CustomTemplate[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [storeErr, setStoreErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<CustomTemplate | null>(null);

                                                                         
                                                                           
  useEffect(() => {
    if (!open) return;
    setLoaded(false);
    setStoreErr(null);
    setEditing(null);
    window.api.settings
      .get()
      .then((s) => {
        const list = Array.isArray(s.sessionTemplates) ? (s.sessionTemplates as CustomTemplate[]) : [];
        setCustoms(list.filter((t) => t && typeof t.id === 'string'));
      })
      .catch((e) => {
        setCustoms([]);
        setStoreErr(e instanceof Error ? e.message : String(e));
      })
      .finally(() => setLoaded(true));
  }, [open]);

                                                                                
                                                                              
                                                                            
                                                                                 
  async function persist(next: CustomTemplate[]): Promise<boolean> {
    const prev = customs;
    setCustoms(next);
    try {
      await window.api.settings.set({ sessionTemplates: next });
      setStoreErr(null);
      return true;
    } catch (e) {
      setCustoms(prev);
      setStoreErr(e instanceof Error ? e.message : String(e));
      return false;
    }
  }

                                                                               
  function pick(t: TemplateBase) {
                                                                              
                                                                             
                                                                      
    const model = t.model || 'claude-opus-5';
    const s = newSession(model, {
      model,
      title: t.name,
      titleSource: 'manual',
      system: t.system,
      permissionMode: t.permissionMode,
      toolsEnabled: t.toolsEnabled,
      effort: t.effort,
    });
    if (t.starterPrompt) {
                                                                         
                                                                             
      window.dispatchEvent(new CustomEvent('cab:prefill-input', { detail: t.starterPrompt }));
    }
    setActive(s.id);
    onClose();
  }

                                                                              
  function startNew() {
    setEditing(emptyDraft());
  }

                                                                                
  function duplicate(t: TemplateBase) {
    setEditing({
      id: nanoid(),
      name: `${t.name} copy`,
      desc: t.desc,
      system: t.system,
      permissionMode: t.permissionMode,
      toolsEnabled: t.toolsEnabled,
      model: t.model,
      effort: t.effort,
      starterPrompt: t.starterPrompt,
    });
  }

  async function saveDraft(d: CustomTemplate) {
    const clean: CustomTemplate = {
      ...d,
      name: d.name.trim(),
      desc: d.desc.trim(),
      system: d.system,
      starterPrompt: d.starterPrompt?.trim() || undefined,
      model: d.model || undefined,
    };
    const next = customs.some((c) => c.id === clean.id)
      ? customs.map((c) => (c.id === clean.id ? clean : c))
      : [...customs, clean];
                                                                                
                                                                                
    if (await persist(next)) setEditing(null);
  }

  async function remove(t: CustomTemplate) {
    if (!(await ask.confirm(`Delete template "${t.name || 'Untitled'}"?`, { okLabel: 'Delete', danger: true }))) return;
    await persist(customs.filter((c) => c.id !== t.id));
  }

                                                                               
  const isNew = editing ? !customs.some((c) => c.id === editing.id) : false;
  const saveDisabled = !editing || !editing.name.trim();

  return (
    <Modal
      open={open}
      onClose={onClose}
                                                                                
                                                            
      onRequestClose={
        editing
          ? () => {
              void (async () => {
                if (await ask.confirm('Discard this unsaved template?', { okLabel: 'Discard', danger: true })) onClose();
              })();
            }
          : undefined
      }
      title={editing ? (isNew ? 'New template' : 'Edit template') : 'Start from a template'}
      icon={<Wand2 size={15} className="text-accent" />}
      size="lg"
      disableBackdropClose={!!editing}
      footer={
        editing ? (
          <>
            <Button variant="ghost" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={() => editing && saveDraft(editing)}
              disabled={saveDisabled}
            >
              {isNew ? 'Create template' : 'Save changes'}
            </Button>
          </>
        ) : (
          <>
            <span className="mr-auto text-[11px] text-text-muted">
              Picking a template opens a new session with its presets applied.
            </span>
            <Button variant="primary" size="sm" onClick={startNew} leftIcon={<Plus size={12} />}>
              New template
            </Button>
          </>
        )
      }
    >
      {editing ? (
        <div className="flex flex-col gap-4 animate-fade-in">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Name">
              <Input
                value={editing.name}
                onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                placeholder="Release-notes drafter"
              />
            </Field>
            <Field label="Description (optional)">
              <Input
                value={editing.desc}
                onChange={(e) => setEditing({ ...editing, desc: e.target.value })}
                placeholder="What this template is for"
              />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <Field label="Model">
              <Select
                value={editing.model || ''}
                onChange={(e) => setEditing({ ...editing, model: e.target.value || undefined })}
                aria-label="Template model"
              >
                <option value="">App default</option>
                {PROVIDER_ORDER.map((provider) => (
                  <optgroup key={provider} label={providerLabel(provider)}>
                    {MODEL_OPTIONS.filter((m) => m.provider === provider).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <Field label="Effort">
              <Select
                value={editing.effort || 'medium'}
                onChange={(e) => setEditing({ ...editing, effort: e.target.value as Effort })}
                aria-label="Template effort"
              >
                {(Object.keys(EFFORT_LABEL) as Effort[]).map((id) => (
                  <option key={id} value={id}>
                    {EFFORT_LABEL[id]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Permission mode">
              <Select
                value={editing.permissionMode}
                onChange={(e) => setEditing({ ...editing, permissionMode: e.target.value as PermissionMode })}
                aria-label="Template permission mode"
              >
                <option value="default">Default</option>
                <option value="plan">Plan only</option>
                <option value="acceptEdits">Accept edits</option>
                <option value="bypassPermissions">Bypass perms</option>
                <option value="dontAsk">Don't ask</option>
              </Select>
            </Field>
          </div>

          <CheckRow
            checked={editing.toolsEnabled}
            onChange={(v) => setEditing({ ...editing, toolsEnabled: v })}
            label={
              <span>
                Enable tools <span className="text-text-muted">(bash, file edit, browser…)</span>
              </span>
            }
          />

          <Field label="System prompt (optional)">
            <Textarea
              value={editing.system}
              onChange={(e) => setEditing({ ...editing, system: e.target.value })}
              rows={5}
              className="leading-relaxed !resize-none"
              placeholder="You are a senior reviewer. Be terse, cite file:line…"
            />
          </Field>

          <Field
            label="Starter prompt (optional)"
            hint="Pre-fills the composer when the session opens. You review and send it yourself."
          >
            <Input
              value={editing.starterPrompt || ''}
              onChange={(e) => setEditing({ ...editing, starterPrompt: e.target.value })}
              placeholder="Review the diff at HEAD vs main"
            />
          </Field>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {storeErr && (
            <div className="flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-[11px] text-danger animate-fade-in">
              <AlertCircle size={13} className="mt-0.5 shrink-0" />
              <span className="flex-1 min-w-0 break-words">Couldn't reach the template store: {storeErr}</span>
              <button
                onClick={() => setStoreErr(null)}
                className="shrink-0 opacity-60 hover:opacity-100 transition-opacity"
                aria-label="Dismiss error"
              >
                <X size={11} />
              </button>
            </div>
          )}

          {                              }
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 px-0.5">
              <MicroLabel>Your templates</MicroLabel>
              {loaded && customs.length > 0 && (
                <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                  {customs.length}
                </span>
              )}
            </div>
            {!loaded ? (
              <div className="flex items-center justify-center gap-2 py-6 text-text-tertiary text-xs">
                <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Loading templates…
              </div>
            ) : customs.length === 0 ? (
              <button
                onClick={startNew}
                className="rounded-xl border border-dashed border-border hover:border-accent/40 hover:bg-accent/5 transition-colors p-4 flex items-center gap-3 text-left group animate-fade-in"
              >
                <span className="h-9 w-9 rounded-xl bg-accent/10 border border-accent/20 flex items-center justify-center shrink-0">
                  <Bookmark size={15} className="text-accent" />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] font-medium text-text-primary group-hover:text-accent transition-colors">
                    Save your own template
                  </span>
                  <span className="block text-[11px] text-text-tertiary leading-snug">
                    Preset a model, effort, system prompt and tools, or duplicate a built-in below and tweak it.
                  </span>
                </span>
                <Plus size={14} className="text-text-tertiary group-hover:text-accent transition-colors shrink-0" />
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                {customs.map((t) => (
                  <TemplateCard
                    key={t.id}
                    t={t}
                    icon={Bookmark}
                    custom
                    onPick={pick}
                    onEdit={(x) => setEditing({ ...x })}
                    onRemove={remove}
                  />
                ))}
              </div>
            )}
          </div>

          {                        }
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 px-0.5">
              <MicroLabel>Built-in</MicroLabel>
              <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                {TEMPLATES.length}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {TEMPLATES.map((t) => (
                <TemplateCard key={t.id} t={t} icon={t.icon} onPick={pick} onDuplicate={duplicate} />
              ))}
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
