                                                                             
                                                                            
                                                                          
                                                                              
                                                                     
  
                                                     
                                                                            
                                                                      
                                                                          
                                                                             
                                                                            
                                       
import { useEffect, useRef, useState } from 'react';
import {
  Webhook,
  Plus,
  Trash2,
  Pencil,
  X,
  Loader2,
  AlertCircle,
  AlertTriangle,
  ShieldCheck,
} from 'lucide-react';
import { nanoid } from 'nanoid';
import { Modal, Button, Switch } from './ui';
import { usePrompt } from '../lib/useNativePrompt';
import type { Hook } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

const EVENTS: Array<{ id: Hook['event']; label: string; desc: string; toolSubject: boolean; dead?: boolean }> = [
  { id: 'pre-tool-use', label: 'PreToolUse', desc: 'Before every agent tool call', toolSubject: true },
  { id: 'post-tool-use', label: 'PostToolUse', desc: 'After a tool finishes or is denied', toolSubject: true },
  { id: 'pre-message-send', label: 'UserPromptSubmit', desc: 'When a message is sent to the model', toolSubject: false },
  { id: 'post-message-receive', label: 'Stop', desc: 'After the assistant finishes a reply', toolSubject: false },
  { id: 'session-start', label: 'SessionStart', desc: 'First message in a session after app launch', toolSubject: false },
  { id: 'session-end', label: 'SessionEnd', desc: 'Saved, but the app never fires this event yet', toolSubject: false, dead: true },
];

const ENV_VARS = ['CAB_EVENT', 'CAB_TOOL', 'CAB_RESULT', 'CAB_ERROR'];

function eventMeta(id: Hook['event']) {
  return EVENTS.find((e) => e.id === id) || EVENTS[0];
}

                                                                            
                                                                            
function matcherIssue(raw: string): string | null {
  const m = raw.trim();
  if (!m) return null;
  if (m.length > 256) return 'Over 256 characters: the runner ignores matchers this long.';
  if (/\([^)]*[*+][^)]*\)[*+]/.test(m)) return 'Nested unbounded quantifiers like (a+)+ are rejected by the runner.';
  try {
    new RegExp(m);
  } catch {
    return 'Not a valid regular expression, so this hook would never fire.';
  }
  return null;
}

                                                                        
function MicroLabel({ children }: { children: React.ReactNode }) {
  return <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">{children}</span>;
}

                                                                               
                                                                              
                                                    
function MiniToggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <span className="shrink-0">
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </span>
  );
}

const rowActionCls =
  'h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors';

export function HooksModal({ open, onClose }: Props) {
  const ask = usePrompt();
  const [hooks, setHooks] = useState<Hook[]>([]);
  const [editing, setEditing] = useState<Hook | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  const cmdRef = useRef<HTMLTextAreaElement | null>(null);

  async function refresh() {
    try {
      const s = await window.api.settings.get();
      setHooks(((s.hooks as Hook[]) || []).slice());
    } catch (e) {
      setSaveErr(e instanceof Error ? e.message : String(e));
    } finally {
      setLoaded(true);
    }
  }

  useEffect(() => {
    if (open) {
      setLoaded(false);
      setSaveErr(null);
      setEditing(null);
      refresh();
    }
  }, [open]);

                                                                             
                                                                                 
  useEffect(() => {
    if (editing) requestAnimationFrame(() => cmdRef.current?.focus());
  }, [editing?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function persist(next: Hook[]) {
    setHooks(next);
    try {
      const ok = await window.api.settings.set({ hooks: next });
      if (!ok) throw new Error('the settings store rejected the write');
      setSaveErr(null);
    } catch (e) {
      setSaveErr(`Could not save hooks (${e instanceof Error ? e.message : String(e)}). Showing what is on disk.`);
      await refresh();
    }
  }

  function newHook() {
    setEditing({ id: nanoid(), event: 'post-tool-use', command: '', enabled: true, matcher: '' });
  }

  async function save(h: Hook) {
    if (!h.command.trim() || matcherIssue(h.matcher || '')) return;                                       
                                                                              
                                                                    
    const cleaned: Hook = { ...h, matcher: (h.matcher || '').trim() };
    const next = hooks.find((x) => x.id === cleaned.id)
      ? hooks.map((x) => (x.id === cleaned.id ? cleaned : x))
      : [...hooks, cleaned];
    await persist(next);
    setEditing(null);
  }

  async function toggle(id: string, enabled: boolean) {
    await persist(hooks.map((h) => (h.id === id ? { ...h, enabled } : h)));
  }

  async function remove(h: Hook) {
    const label = eventMeta(h.event).label;
    if (!(await ask.confirm(`Delete this ${label} hook?`, { okLabel: 'Delete', danger: true }))) return;
    if (editing?.id === h.id) setEditing(null);
    await persist(hooks.filter((x) => x.id !== h.id));
  }

  const isNew = !!editing && !hooks.some((x) => x.id === editing.id);
  const draftMatcherIssue = editing ? matcherIssue(editing.matcher || '') : null;
  const canSave = !!editing && !!editing.command.trim() && !draftMatcherIssue;
  const draftEvent = editing ? eventMeta(editing.event) : null;

  const groups = EVENTS.map((ev) => ({ ev, items: hooks.filter((h) => h.event === ev.id) })).filter(
    (g) => g.items.length > 0,
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Hooks"
      icon={<Webhook size={15} className="text-accent" />}
      size="lg"
      footer={
        editing ? null : (
          <Button variant="primary" size="sm" onClick={newHook} leftIcon={<Plus size={12} />}>
            New hook
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {saveErr && (
          <div className="rounded-lg border border-danger/40 bg-danger/10 text-danger text-xs px-3 py-2 break-words flex items-start gap-2 animate-fade-in">
            <AlertCircle size={13} className="mt-0.5 shrink-0" />
            {saveErr}
          </div>
        )}

        {                                        }
        <div className="flex flex-col gap-2.5">
          <p className="text-sm text-text-secondary leading-relaxed">
            Run your own shell commands when the agent hits lifecycle events: log every tool call, ping a webhook when a
            reply lands, sync transcripts.
          </p>
          <div className="flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-[11px] text-text-tertiary">
            <ShieldCheck size={14} className="text-success shrink-0" />
            Event data reaches your command as CAB_* environment variables, never spliced into the command text. Each
            run is capped at 10 seconds.
          </div>
        </div>

        {!loaded ? (
          <div className="flex items-center justify-center gap-2 py-10 text-text-tertiary text-xs">
            <Loader2 size={14} className="animate-spin" /> Loading hooks…
          </div>
        ) : (
          <>
            {                                      }
            {hooks.length > 0 ? (
              <div className="flex flex-col gap-4">
                {groups.map(({ ev, items }) => (
                  <div key={ev.id} className="flex flex-col gap-2">
                    <div className="flex items-center gap-2 px-0.5">
                      <MicroLabel>{ev.label}</MicroLabel>
                      <span className="h-4 min-w-4 px-1 rounded-full bg-bg-elevated border border-border-subtle text-[10px] text-text-tertiary flex items-center justify-center tabular-nums">
                        {items.length}
                      </span>
                      {ev.dead && (
                        <span className="inline-flex items-center gap-1 h-[18px] px-1.5 rounded-full bg-warn/10 border border-warn/30 text-warn text-[10px] font-medium">
                          <AlertTriangle size={9} /> never fires yet
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      {items.map((h) => {
                        const isEditingRow = editing?.id === h.id;
                        return (
                          <div
                            key={h.id}
                            className={`group rounded-xl border bg-bg-panel px-3.5 py-2.5 flex items-center gap-3 transition-all animate-fade-in ${
                              isEditingRow ? 'border-accent/50 shadow-e1' : 'border-border-subtle hover:border-border hover:shadow-e2'
                            }`}
                          >
                            <span
                              className={`h-1.5 w-1.5 rounded-full shrink-0 ${h.enabled ? 'bg-success' : 'bg-text-muted'}`}
                              aria-hidden="true"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 min-w-0">
                                <code
                                  className={`text-[12px] font-mono truncate ${h.enabled ? 'text-text-primary' : 'text-text-tertiary'}`}
                                >
                                  {h.command}
                                </code>
                                {isEditingRow && (
                                  <span className="shrink-0 inline-flex items-center h-[18px] px-1.5 rounded-full bg-bg-elevated border border-border-subtle text-text-tertiary text-[10px] font-medium">
                                    Editing
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-text-tertiary min-w-0">
                                {h.matcher ? (
                                  <>
                                    <span className="shrink-0">matches</span>
                                    <code className="text-[10px] font-mono text-accent bg-accent/10 px-1 rounded truncate">
                                      /{h.matcher}/
                                    </code>
                                  </>
                                ) : (
                                  <span className="text-text-muted">always fires</span>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0 opacity-70 group-hover:opacity-100 transition-opacity">
                              <MiniToggle
                                checked={h.enabled}
                                onChange={(v) => toggle(h.id, v)}
                                label={`${h.enabled ? 'Disable' : 'Enable'} this ${ev.label} hook`}
                              />
                              <button
                                onClick={() => setEditing({ ...h })}
                                className={rowActionCls}
                                title="Edit"
                                aria-label={`Edit this ${ev.label} hook`}
                              >
                                <Pencil size={13} />
                              </button>
                              <button
                                onClick={() => remove(h)}
                                className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-danger hover:bg-danger/10 transition-colors"
                                title="Delete"
                                aria-label={`Delete this ${ev.label} hook`}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              !editing && (
                                           
                <div className="flex flex-col items-center gap-2 py-4 text-center">
                  <div className="h-12 w-12 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
                    <Webhook size={20} className="text-accent" />
                  </div>
                  <p className="text-sm font-medium text-text-primary">No hooks yet</p>
                  <p className="text-[12px] text-text-tertiary max-w-sm leading-relaxed">
                    A hook is one shell command tied to one event. Start simple, like appending every tool call to a log
                    file.
                  </p>
                  <Button variant="primary" size="md" onClick={newHook} leftIcon={<Plus size={14} />} className="mt-1">
                    Create a hook
                  </Button>
                </div>
              )
            )}

            {                               }
            {editing && (
              <div className="rounded-2xl border border-border-subtle bg-bg-panel shadow-e1 p-4 flex flex-col gap-4 animate-fade-in">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="h-7 w-7 rounded-lg bg-accent/15 border border-accent/30 text-accent flex items-center justify-center shrink-0">
                      {isNew ? <Plus size={14} /> : <Pencil size={13} />}
                    </span>
                    <div className="text-[13px] font-semibold text-text-primary leading-tight">
                      {isNew ? 'New hook' : 'Edit hook'}
                    </div>
                  </div>
                  <button
                    onClick={() => setEditing(null)}
                    className="h-7 w-7 rounded-md flex items-center justify-center text-text-tertiary hover:text-text-primary hover:bg-bg-hover transition-colors shrink-0"
                    title="Cancel"
                    aria-label="Cancel and close the hook form"
                  >
                    <X size={13} />
                  </button>
                </div>

                {                                                           }
                <div className="flex flex-col gap-1.5">
                  <MicroLabel>Event</MicroLabel>
                  <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Hook event">
                    {EVENTS.map((ev) => {
                      const on = editing.event === ev.id;
                      return (
                        <button
                          key={ev.id}
                          role="radio"
                          aria-checked={on}
                          onClick={() => setEditing({ ...editing, event: ev.id })}
                          className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                            on
                              ? 'border-accent/60 bg-accent/10'
                              : 'border-border-subtle bg-bg-elevated hover:border-border'
                          }`}
                        >
                          <span className="flex items-center gap-1.5">
                            <span className={`text-[12px] font-semibold ${on ? 'text-text-primary' : 'text-text-secondary'}`}>
                              {ev.label}
                            </span>
                            {ev.dead && <AlertTriangle size={10} className="text-warn shrink-0" />}
                          </span>
                          <span className={`block text-[11px] leading-snug mt-0.5 ${ev.dead ? 'text-warn' : 'text-text-tertiary'}`}>
                            {ev.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {                                                                }
                <div className="flex flex-col gap-1.5">
                  <MicroLabel>Matcher (optional regex)</MicroLabel>
                  <input
                    value={editing.matcher || ''}
                    onChange={(e) => setEditing({ ...editing, matcher: e.target.value })}
                    placeholder={draftEvent?.toolSubject ? '^bash$' : 'usually left empty'}
                    aria-invalid={!!draftMatcherIssue}
                    className={`w-full h-9 px-2.5 rounded-md bg-bg-input border outline-none text-xs font-mono text-text-primary transition-colors ${
                      draftMatcherIssue ? 'border-danger/60 focus:border-danger' : 'border-border-subtle focus:border-accent'
                    }`}
                  />
                  {draftMatcherIssue ? (
                    <p className="flex items-start gap-1.5 text-[11px] text-danger leading-relaxed animate-fade-in">
                      <AlertCircle size={12} className="mt-0.5 shrink-0" />
                      {draftMatcherIssue}
                    </p>
                  ) : (
                    <p className="text-[11px] text-text-muted leading-relaxed">
                      {draftEvent?.toolSubject ? (
                        <>
                          Tested against the tool name, e.g.{' '}
                          <code className="font-mono text-text-tertiary">^bash$</code> or{' '}
                          <code className="font-mono text-text-tertiary">^(read_file|write_file)$</code>. Empty fires
                          for every tool.
                        </>
                      ) : (
                        <>For this event the matcher is tested against the session id. Usually leave it empty.</>
                      )}
                    </p>
                  )}
                </div>

                {             }
                <div className="flex flex-col gap-1.5">
                  <MicroLabel>Command{editing.command.trim() ? '' : ' (required)'}</MicroLabel>
                  <textarea
                    ref={cmdRef}
                    value={editing.command}
                    onChange={(e) => setEditing({ ...editing, command: e.target.value })}
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canSave) save(editing);
                    }}
                    rows={4}
                    placeholder={'echo "$CAB_EVENT $CAB_TOOL" >> ~/.cab-hooks.log'}
                    className="w-full px-2.5 py-2 rounded-md bg-bg-input border border-border-subtle focus:border-accent outline-none text-xs font-mono text-text-primary resize-none transition-colors"
                  />
                  <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted leading-relaxed">
                    Your script can read
                    {ENV_VARS.map((v) => (
                      <code key={v} className="font-mono text-[10px] text-text-tertiary bg-bg-elevated border border-border-subtle px-1 py-px rounded">
                        {v}
                      </code>
                    ))}
                  </p>
                </div>

                {                 }
                <div className="flex items-center gap-3 pt-0.5">
                  <Button variant="primary" size="md" onClick={() => save(editing)} disabled={!canSave}>
                    {isNew ? 'Add hook' : 'Save changes'}
                  </Button>
                  <Button variant="secondary" size="md" onClick={() => setEditing(null)}>
                    Cancel
                  </Button>
                  <span className="ml-auto text-[10px] text-text-muted hidden sm:block">Ctrl+Enter saves</span>
                </div>
              </div>
            )}
          </>
        )}

        <p className="text-[10px] text-text-tertiary leading-snug border-t border-border-subtle pt-3">
          Hooks are stored locally in app settings and run fire-and-forget: same shell as the Bash tool, 10-second
          timeout, output discarded. A failing hook never blocks the agent.
        </p>
      </div>
    </Modal>
  );
}
