import { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Check,
  HelpCircle,
  ListChecks,
  FileDiff,
  BarChart3,
  Square,
  CheckSquare,
  MessageCircleQuestion,
  ClipboardList,
  CornerDownLeft,
  Minimize2,
  PanelRight,
} from 'lucide-react';
import { focusRing } from './ui/cn';
import { speakForSession, stopPassiveSpeech } from '../lib/voiceCall';
import { useSessions } from '../stores/sessions';
import { useArtifacts } from '../stores/artifacts';
import { LocalChart, type ChartConfigLike } from './chat/LocalChart';

   
                                                                       
                                                     
  
                                                                               
                                                                                        
                                                                                  
                                                                
  
                                                                            
                                                                                 
                                           
  
                                                             
   

                                                                             
type WidgetKind = 'confirm' | 'choice' | 'diff' | 'progress' | 'ask' | 'form' | 'cancel';

interface ConfirmSpec {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
}
interface ChoiceSpec {
  title: string;
  message?: string;
  options: string[];
  multi?: boolean;
                                                                              
                                                                       
  recommended?: string;
}
interface AskSpec {
  title: string;
  message?: string;
  placeholder?: string;
}
interface FormQuestion {
  id: string;
  label: string;
  type: 'text' | 'confirm' | 'choice';
  options?: string[];
  placeholder?: string;
  required?: boolean;
}
interface FormSpec {
  title: string;
  message?: string;
  questions: FormQuestion[];
}
interface DiffSpec {
  title: string;
  path?: string;
  before: string;
  after: string;
}
interface ProgressSpec {
  id: string;
  label: string;
  value: number;        
  done?: boolean;
}

interface ModalWidget {
  id: string;
  kind: 'confirm' | 'choice' | 'diff' | 'ask' | 'form';
  spec: ConfirmSpec | ChoiceSpec | DiffSpec | AskSpec | FormSpec;
}

interface RenderPanel {
  id: string;
  title?: string;
  html?: string;
  chartConfig?: unknown;
                                                                               
                                                                           
                                                                   
  sessionId?: string;
}

                                                                             

export function AgentWidgets({ activeSessionId }: { activeSessionId?: string }) {
                                                                                 
                                                                           
  const [modals, setModals] = useState<ModalWidget[]>([]);
                                                                            
                                                                       
  const [minimized, setMinimized] = useState<Set<string>>(new Set());
                                                                               
  const [progress, setProgress] = useState<Map<string, ProgressSpec>>(new Map());
                                                                     
  const [panels, setPanels] = useState<RenderPanel[]>([]);
                                                                               
                                                              
  const [dismissedPanels, setDismissedPanels] = useState<Set<string>>(new Set());
                                                          
  const progressTimers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const offWidget = window.api.agentWidget.onWidget((p: { id: string; kind: WidgetKind; spec: any }) => {
      if (p.kind === 'cancel') {
                                                                                      
                                                    
        setModals((prev) => prev.filter((m) => m.id !== p.id));
        setMinimized((prev) => {
          if (!prev.has(p.id)) return prev;
          const next = new Set(prev);
          next.delete(p.id);
          return next;
        });
        return;
      }
      if (p.kind === 'progress') {
        const spec = (p.spec || {}) as ProgressSpec;
                                                                                   
        const key = spec.id || p.id;
        setProgress((prev) => {
          const next = new Map(prev);
          next.set(key, {
            id: key,
            label: spec.label ?? '',
            value: clamp01(spec.value),
            done: !!spec.done,
          });
          return next;
        });
                                                                              
                                              
        const existing = progressTimers.current.get(key);
        if (existing) {
          clearTimeout(existing);
          progressTimers.current.delete(key);
        }
        if (spec.done || clamp01(spec.value) >= 1) {
          const t = setTimeout(() => {
            setProgress((prev) => {
              const next = new Map(prev);
              next.delete(key);
              return next;
            });
            progressTimers.current.delete(key);
          }, 1400);
          progressTimers.current.set(key, t);
        }
        return;
      }
                                                                                  
                                                                                
      const entry: ModalWidget = {
        id: p.id,
        kind: p.kind as 'confirm' | 'choice' | 'diff' | 'ask' | 'form',
        spec: p.spec,
      };
      setModals((prev) => {
        const without = prev.filter((m) => m.id !== p.id);
        return [...without, entry];
      });
    });

    const showPanel = (p: RenderPanel) => {
      setPanels((prev) => {
        const without = prev.filter((x) => x.id !== p.id);
        const next = [...without, { id: p.id, title: p.title, html: p.html, chartConfig: p.chartConfig, sessionId: p.sessionId }];
                                                                             
                                                                                
        const PANEL_CAP = 24;
        return next.length > PANEL_CAP ? next.slice(next.length - PANEL_CAP) : next;
      });
                                                                              
      setDismissedPanels((prev) => {
        if (!prev.has(p.id)) return prev;
        const next = new Set(prev);
        next.delete(p.id);
        return next;
      });
    };
    const offPanel = window.api.agentWidget.onRenderPanel((p: RenderPanel) => {
      showPanel(p);
                                                                                     
      try { useArtifacts.getState().addPanel(p); } catch {}
    });
                                                                                          
                                                                            
    function onReshowPanel(e: Event) {
      const p = (e as CustomEvent).detail as RenderPanel | undefined;
      if (p && p.id) showPanel({ ...p, sessionId: useSessions.getState().activeId || undefined });
    }
    window.addEventListener('cab:reshow-panel', onReshowPanel as EventListener);

    const offTts = window.api.agentWidget.onTts((p) => {
      try {
        if (p.stop) {
          stopPassiveSpeech();
          return;
        }
        if (!p.text) return;
                                                                                  
                                                                                 
                                                                                 
        const session = p.sessionId
          ? useSessions.getState().sessions.find((s) => s.id === p.sessionId)
          : undefined;
        void speakForSession({
          text: p.text,
          model: session?.model,
          voiceId: p.voiceId || session?.voiceId,
          engine: p.engine,
        });
      } catch {
                                                                            
      }
    });

    return () => {
      offWidget();
      offPanel();
      offTts();
      window.removeEventListener('cab:reshow-panel', onReshowPanel as EventListener);
                                                               
      try {
        window.speechSynthesis?.cancel();
      } catch {}
      for (const t of progressTimers.current.values()) clearTimeout(t);
      progressTimers.current.clear();
    };
  }, []);

  function respondAndDismiss(id: string, result: unknown) {
                                                                                   
                                                                                
                                  
    void (async () => {
      try {
        await window.api.agentWidget.respond(id, result);
      } catch {
        return;                                
      }
      setModals((prev) => prev.filter((m) => m.id !== id));
                                                                      
      setMinimized((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    })();
  }

                                                                                
                                                                                
                                         
  function minimizeModal(id: string) {
    setMinimized((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }
  function restoreModal(id: string) {
    setMinimized((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
                                                                                 
                                                                                 
                                                                                 
                                                                                   
                                          
    setModals((prev) => {
      const idx = prev.findIndex((m) => m.id === id);
      if (idx < 0) return prev;
      return [...prev.slice(0, idx), ...prev.slice(idx + 1), prev[idx]];
    });
  }

                                                                             
  function closePanel(id: string) {
    setDismissedPanels((prev) => (prev.has(id) ? prev : new Set(prev).add(id)));
  }
  function restorePanel(id: string) {
    setDismissedPanels((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }
                                                                       
  function destroyPanel(id: string) {
    setPanels((prev) => prev.filter((p) => p.id !== id));
    restorePanel(id);
  }

  const progressList = useMemo(() => Array.from(progress.values()), [progress]);
                                                                                 
  const panelForActive = (p: RenderPanel) => !p.sessionId || p.sessionId === activeSessionId;
  const activePanels = panels.filter(panelForActive);
                                                                            
  const topPanel = [...activePanels].reverse().find((p) => !dismissedPanels.has(p.id));
                                                                               
  const restorablePanels = activePanels.filter((p) => dismissedPanels.has(p.id));
                                                                            
                                                        
  const visibleModal = [...modals].reverse().find((m) => !minimized.has(m.id));
  const minimizedModals = modals.filter((m) => minimized.has(m.id));

  const modalHandlers = (id: string) => ({
    onConfirm: (confirmed: boolean) => respondAndDismiss(id, { confirmed }),
    onChoice: (selected: string[]) => respondAndDismiss(id, { selected }),
    onDiff: (approved: boolean) => respondAndDismiss(id, { approved }),
    onAsk: (answer: string) => respondAndDismiss(id, { answer }),
    onForm: (answers: Record<string, string>) => respondAndDismiss(id, { answers }),
    onMinimize: () => minimizeModal(id),
  });

  return (
    <>
      {visibleModal && <WidgetModal key={visibleModal.id} widget={visibleModal} {...modalHandlers(visibleModal.id)} />}

      {                                                                      }
      {minimizedModals.map((m) => (
        <WidgetModal key={m.id} widget={m} hidden {...modalHandlers(m.id)} />
      ))}

      {topPanel && <RenderPanelOverlay key={topPanel.id} panel={topPanel} onClose={() => closePanel(topPanel.id)} />}

      {                                                                        }
      {(restorablePanels.length > 0 || minimizedModals.length > 0) && (
        <div className="fixed bottom-4 left-4 z-[70] flex flex-col items-start gap-2">
          {restorablePanels.map((p) => (
            <div
              key={p.id}
              className="flex items-center gap-1.5 rounded-full border border-border-subtle bg-bg-panel shadow-e3 pl-3 pr-1.5 py-1.5"
            >
              <button
                type="button"
                onClick={() => restorePanel(p.id)}
                aria-label={`Show panel: ${p.title || 'Panel'}`}
                className="flex items-center gap-1.5 text-xs font-medium text-text-primary hover:text-accent"
              >
                <PanelRight size={13} className="text-text-muted" />
                <span className="max-w-[160px] truncate">{p.title || 'Show panel'}</span>
              </button>
              <button
                type="button"
                onClick={() => destroyPanel(p.id)}
                aria-label="Dismiss panel permanently"
                className="rounded-full p-0.5 text-text-muted hover:text-text-primary hover:bg-bg-hover"
              >
                <X size={13} />
              </button>
            </div>
          ))}
          {minimizedModals.map((m) => {
            const title = (m.spec as { title?: string }).title || 'Question';
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => restoreModal(m.id)}
                aria-label={`Restore question: ${title}`}
                className="flex items-center gap-1.5 rounded-full border border-accent/40 bg-bg-panel shadow-e3 px-3 py-1.5 text-xs font-medium text-text-primary hover:border-accent hover:text-accent"
              >
                <MessageCircleQuestion size={13} className="text-accent" />
                <span className="max-w-[180px] truncate">{title}</span>
              </button>
            );
          })}
        </div>
      )}

      {progressList.length > 0 && (
        <div className="fixed top-12 right-4 z-[60] flex flex-col gap-2 w-72 max-w-[calc(100vw-2rem)] pointer-events-none">
          {progressList.map((p) => (
            <ProgressBar key={p.id} spec={p} />
          ))}
        </div>
      )}
    </>
  );
}

                                                                             
function WidgetModal({
  widget,
  onConfirm,
  onChoice,
  onDiff,
  onAsk,
  onForm,
  onMinimize,
  hidden,
}: {
  widget: ModalWidget;
  onConfirm: (confirmed: boolean) => void;
  onChoice: (selected: string[]) => void;
  onDiff: (approved: boolean) => void;
  onAsk: (answer: string) => void;
  onForm: (answers: Record<string, string>) => void;
                                                                             
  onMinimize?: () => void;
                                                                            
  hidden?: boolean;
}) {
                                                                              
                                                             
  const choiceSpec = widget.kind === 'choice' ? (widget.spec as ChoiceSpec) : null;
  const [selected, setSelected] = useState<string[]>([]);
                                                                           
  const [showOther, setShowOther] = useState(false);
  const [otherValue, setOtherValue] = useState('');
  const otherRef = useRef<HTMLInputElement | null>(null);
                                                            
  const [askValue, setAskValue] = useState('');
  const formSpec = widget.kind === 'form' ? (widget.spec as FormSpec) : null;
  const [formValues, setFormValues] = useState<Record<string, string>>({});
  const askRef = useRef<HTMLTextAreaElement | null>(null);

                                                                              
                                                                            
                                                                              
                                                                          
  const orderedOptions = useMemo(() => {
    if (!choiceSpec) return [] as string[];
    const opts = choiceSpec.options;
    const rec = choiceSpec.recommended && opts.includes(choiceSpec.recommended) ? choiceSpec.recommended : opts[0];
    if (rec == null) return opts;
    return [rec, ...opts.filter((o) => o !== rec)];
  }, [choiceSpec]);

                                                                          
                                                                     
  useEffect(() => {
    if (!hidden && widget.kind === 'ask') askRef.current?.focus();
  }, [widget.kind, hidden]);

                                                         
  useEffect(() => {
    if (showOther) otherRef.current?.focus();
  }, [showOther]);

                                                                               
                                             
  const cancel = () => {
    if (widget.kind === 'confirm') onConfirm(false);
    else if (widget.kind === 'diff') onDiff(false);
    else if (widget.kind === 'ask') onAsk('');
    else if (widget.kind === 'form') onForm({});
    else onChoice([]);
  };

                                                          
  const formMissing = !formSpec
    ? false
    : formSpec.questions.some((q) => q.required && !String(formValues[q.id] || '').trim());

                                                                          
  useEffect(() => {
    if (hidden) return;                                                 
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        cancel();
        return;
      }
                                                                        
                                                                            
                                      
      if (widget.kind === 'choice' && choiceSpec) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        const n = parseInt(e.key, 10);
                                                                         
        if (!Number.isNaN(n) && n >= 1 && n <= orderedOptions.length) {
          e.preventDefault();
          toggleOption(orderedOptions[n - 1]);
        }
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widget.kind, choiceSpec, orderedOptions, onConfirm, onChoice, onDiff, onAsk, onForm, hidden]);

                                                                             
                                                                            
                                                                         
  function submitOther() {
    const v = otherValue.trim();
    if (!v) return;
    if (choiceSpec?.multi) {
      setSelected((cur) => (cur.includes(v) ? cur : [...cur, v]));
      setShowOther(false);
      setOtherValue('');
    } else {
      onChoice([v]);
    }
  }

  function toggleOption(opt: string) {
    if (!choiceSpec) return;
    if (choiceSpec.multi) {
      setSelected((cur) => (cur.includes(opt) ? cur.filter((x) => x !== opt) : [...cur, opt]));
    } else {
                                                     
      onChoice([opt]);
    }
  }

                                
  const title = (widget.spec as { title: string }).title;

  const Icon =
    widget.kind === 'confirm'
      ? HelpCircle
      : widget.kind === 'diff'
        ? FileDiff
        : widget.kind === 'ask'
          ? MessageCircleQuestion
          : widget.kind === 'form'
            ? ClipboardList
            : ListChecks;

                                                                                   
  const widthClass =
    widget.kind === 'diff'
      ? 'w-[min(820px,calc(100vw-2rem))]'
      : widget.kind === 'form'
        ? 'w-[min(560px,calc(100vw-2rem))]'
        : 'w-[min(480px,calc(100vw-2rem))]';

  return (
    <div
      className={`fixed inset-0 z-[58] bg-black/60 backdrop-blur-md flex items-center justify-center animate-fade-in${hidden ? ' hidden' : ''}`}
      role="presentation"
      aria-hidden={hidden || undefined}
      onClick={cancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className={`${widthClass} max-h-[85vh] flex flex-col rounded-2xl bg-bg-overlay border border-border shadow-e4 overflow-hidden animate-scale-in`}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-border-subtle shrink-0">
          <div className="flex items-center gap-2">
            <Icon size={14} className="text-accent" aria-hidden="true" />
            <h2 className="text-[15px] font-semibold text-text-primary tracking-tight">{title}</h2>
          </div>
          <div className="flex items-center gap-0.5">
            {onMinimize && (
              <button
                onClick={onMinimize}
                aria-label="Minimize — keep waiting, tuck away"
                title="Minimize (keeps the question open)"
                className="p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition"
              >
                <Minimize2 size={14} aria-hidden="true" />
              </button>
            )}
            <button
              onClick={cancel}
              aria-label="Dismiss"
              className="p-1 rounded hover:bg-bg-hover text-text-tertiary hover:text-text-primary transition"
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="overflow-y-auto p-5 flex-1">
          {widget.kind === 'confirm' && (
            <p className="text-sm text-text-secondary leading-relaxed whitespace-pre-wrap">
              {(widget.spec as ConfirmSpec).message}
            </p>
          )}

          {widget.kind === 'choice' && choiceSpec && (
            <div className="space-y-3">
              {choiceSpec.message && (
                <p className="text-sm text-text-secondary leading-relaxed whitespace-pre-wrap">
                  {choiceSpec.message}
                </p>
              )}
              <div className="space-y-1.5">
                {orderedOptions.map((opt, i) => {
                  const isSel = selected.includes(opt);
                  const isRecommended = i === 0;
                  return (
                    <button
                      key={`${opt}-${i}`}
                      onClick={() => toggleOption(opt)}
                      className={`w-full flex items-center gap-2 text-left px-3 py-2 rounded-lg border text-sm transition ${
                        isSel
                          ? 'border-accent bg-accent/10 text-text-primary'
                          : isRecommended
                            ? 'border-accent/40 bg-accent/[0.04] hover:bg-bg-hover text-text-secondary'
                            : 'border-border-subtle bg-bg-input hover:bg-bg-hover text-text-secondary'
                      }`}
                    >
                      {choiceSpec.multi &&
                        (isSel ? (
                          <CheckSquare size={14} className="text-accent shrink-0" />
                        ) : (
                          <Square size={14} className="text-text-muted shrink-0" />
                        ))}
                      {i < 9 && (
                        <kbd className="shrink-0 h-4 min-w-4 px-1 rounded bg-bg-elevated border border-border-subtle text-[10px] font-mono text-text-muted flex items-center justify-center">
                          {i + 1}
                        </kbd>
                      )}
                      <span className="flex-1 break-words">{opt}</span>
                      {isRecommended && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded bg-accent/15 text-accent text-[10px] font-semibold uppercase tracking-wide">
                          Recommended
                        </span>
                      )}
                    </button>
                  );
                })}

                {                                                                    
                                                                              
                                                                  }
                {!showOther ? (
                  <button
                    onClick={() => setShowOther(true)}
                    className="w-full flex items-center gap-2 text-left px-3 py-2 rounded-lg border border-dashed border-border-subtle bg-bg-input hover:bg-bg-hover text-text-tertiary text-sm transition"
                  >
                    <MessageCircleQuestion size={14} className="text-text-muted shrink-0" />
                    <span className="flex-1">Other…</span>
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={otherRef}
                      type="text"
                      value={otherValue}
                      onChange={(e) => setOtherValue(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          submitOther();
                        }
                      }}
                      placeholder="Type your own answer…"
                      spellCheck
                      className="flex-1 rounded-lg border border-border-subtle bg-bg-input px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent/60"
                    />
                    <button
                      onClick={submitOther}
                      disabled={!otherValue.trim()}
                      className={`h-8 px-3 rounded-md text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-foreground transition flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${focusRing}`}
                    >
                      <CornerDownLeft size={12} />
                      Send
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {widget.kind === 'diff' && <DiffView spec={widget.spec as DiffSpec} />}

          {widget.kind === 'ask' && (
            <div className="space-y-3">
              {(widget.spec as AskSpec).message && (
                <p className="text-sm text-text-secondary leading-relaxed whitespace-pre-wrap">
                  {(widget.spec as AskSpec).message}
                </p>
              )}
              <textarea
                ref={askRef}
                value={askValue}
                onChange={(e) => setAskValue(e.target.value)}
                onKeyDown={(e) => {
                                                                                 
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (askValue.trim()) onAsk(askValue.trim());
                  }
                }}
                placeholder={(widget.spec as AskSpec).placeholder || 'Type your answer…'}
                rows={3}
                spellCheck
                className="w-full resize-y rounded-lg border border-border-subtle bg-bg-input px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent/60"
              />
              <p className="text-[11px] text-text-muted flex items-center gap-1">
                <CornerDownLeft size={11} /> Enter to send · Shift+Enter for a new line
              </p>
            </div>
          )}

          {widget.kind === 'form' && formSpec && (
            <div className="space-y-4">
              {formSpec.message && (
                <p className="text-sm text-text-secondary leading-relaxed whitespace-pre-wrap">
                  {formSpec.message}
                </p>
              )}
              {formSpec.questions.map((q) => (
                <FormField
                  key={q.id}
                  q={q}
                  value={formValues[q.id] || ''}
                  onChange={(v) => setFormValues((cur) => ({ ...cur, [q.id]: v }))}
                />
              ))}
            </div>
          )}
        </div>

        {                                                                       
                                                                                }
        {widget.kind === 'confirm' && (
          <div className="border-t border-border-subtle px-5 py-3 flex items-center justify-end gap-2 shrink-0">
            <button
              onClick={() => onConfirm(false)}
              className="h-8 px-3 rounded-md text-xs font-semibold text-text-secondary bg-bg-input hover:bg-bg-hover transition"
            >
              {(widget.spec as ConfirmSpec).cancelLabel || 'Cancel'}
            </button>
            <button
              onClick={() => onConfirm(true)}
              className={`h-8 px-3 rounded-md text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-foreground transition flex items-center gap-1.5 ${focusRing}`}
            >
              <Check size={12} />
              {(widget.spec as ConfirmSpec).confirmLabel || 'Confirm'}
            </button>
          </div>
        )}

        {widget.kind === 'diff' && (
          <div className="border-t border-border-subtle px-5 py-3 flex items-center justify-end gap-2 shrink-0">
            <button
              onClick={() => onDiff(false)}
              className="h-8 px-3 rounded-md text-xs font-semibold text-text-secondary bg-bg-input hover:bg-bg-hover transition"
            >
              Reject
            </button>
            <button
              onClick={() => onDiff(true)}
              className={`h-8 px-3 rounded-md text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-foreground transition flex items-center gap-1.5 ${focusRing}`}
            >
              <Check size={12} />
              Approve
            </button>
          </div>
        )}

        {widget.kind === 'choice' && choiceSpec?.multi && (
          <div className="border-t border-border-subtle px-5 py-3 flex items-center justify-between gap-2 shrink-0">
            <span className="text-[11px] text-text-muted">
              {selected.length} selected
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={() => onChoice([])}
                className="h-8 px-3 rounded-md text-xs font-semibold text-text-secondary bg-bg-input hover:bg-bg-hover transition"
              >
                Cancel
              </button>
              <button
                onClick={() => onChoice(selected)}
                disabled={selected.length === 0}
                className={`h-8 px-3 rounded-md text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-foreground transition flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed ${focusRing}`}
              >
                <Check size={12} />
                Confirm
              </button>
            </div>
          </div>
        )}

        {widget.kind === 'ask' && (
          <div className="border-t border-border-subtle px-5 py-3 flex items-center justify-end gap-2 shrink-0">
            <button
              onClick={() => onAsk('')}
              className="h-8 px-3 rounded-md text-xs font-semibold text-text-secondary bg-bg-input hover:bg-bg-hover transition"
            >
              Skip
            </button>
            <button
              onClick={() => askValue.trim() && onAsk(askValue.trim())}
              disabled={!askValue.trim()}
              className={`h-8 px-3 rounded-md text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-foreground transition flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed ${focusRing}`}
            >
              <Check size={12} />
              Send
            </button>
          </div>
        )}

        {widget.kind === 'form' && formSpec && (
          <div className="border-t border-border-subtle px-5 py-3 flex items-center justify-end gap-2 shrink-0">
            <button
              onClick={() => onForm({})}
              className="h-8 px-3 rounded-md text-xs font-semibold text-text-secondary bg-bg-input hover:bg-bg-hover transition"
            >
              Cancel
            </button>
            <button
              onClick={() => onForm(formValues)}
              disabled={formMissing}
              className={`h-8 px-3 rounded-md text-xs font-semibold bg-accent hover:bg-accent-hover text-accent-foreground transition flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed ${focusRing}`}
            >
              <Check size={12} />
              Submit
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

                                                                             
function FormField({
  q,
  value,
  onChange,
}: {
  q: FormQuestion;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label className="text-[13px] font-medium text-text-secondary flex items-center gap-1">
        {q.label}
        {q.required && <span className="text-danger">*</span>}
      </label>
      {q.type === 'choice' && q.options ? (
        <div className="flex flex-wrap gap-1.5">
          {q.options.map((opt, i) => {
            const sel = value === opt;
            return (
              <button
                key={`${opt}-${i}`}
                onClick={() => onChange(opt)}
                className={`px-3 py-1.5 rounded-lg border text-xs transition ${
                  sel
                    ? 'border-accent bg-accent/10 text-text-primary'
                    : 'border-border-subtle bg-bg-input hover:bg-bg-hover text-text-secondary'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      ) : q.type === 'confirm' ? (
        <div className="flex gap-1.5">
          {['Yes', 'No'].map((opt) => {
            const sel = value === opt;
            return (
              <button
                key={opt}
                onClick={() => onChange(opt)}
                className={`px-4 py-1.5 rounded-lg border text-xs transition ${
                  sel
                    ? 'border-accent bg-accent/10 text-text-primary'
                    : 'border-border-subtle bg-bg-input hover:bg-bg-hover text-text-secondary'
                }`}
              >
                {opt}
              </button>
            );
          })}
        </div>
      ) : (
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={q.placeholder || ''}
          spellCheck
          className="w-full rounded-lg border border-border-subtle bg-bg-input px-3 py-2 text-sm text-text-primary placeholder:text-text-muted focus:outline-none focus:border-accent/60"
        />
      )}
    </div>
  );
}

                                                                             
function DiffView({ spec }: { spec: DiffSpec }) {
  const beforeLines = (spec.before ?? '').split('\n');
  const afterLines = (spec.after ?? '').split('\n');
  return (
    <div className="space-y-2">
      {spec.path && (
        <div className="text-[11px] font-mono text-text-tertiary">{spec.path}</div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-lg border border-border-subtle overflow-hidden">
          <div className="px-2 py-1 text-[10px] uppercase tracking-wider font-semibold text-danger bg-danger/10 border-b border-border-subtle">
            Before
          </div>
          <pre className="text-[11px] font-mono text-text-secondary p-2 overflow-x-auto whitespace-pre">
            {beforeLines.map((l, i) => (
              <div key={i} className="px-1 -mx-1 bg-danger/5">
                {l || ' '}
              </div>
            ))}
          </pre>
        </div>
        <div className="rounded-lg border border-border-subtle overflow-hidden">
          <div className="px-2 py-1 text-[10px] uppercase tracking-wider font-semibold text-success bg-success/10 border-b border-border-subtle">
            After
          </div>
          <pre className="text-[11px] font-mono text-text-secondary p-2 overflow-x-auto whitespace-pre">
            {afterLines.map((l, i) => (
              <div key={i} className="px-1 -mx-1 bg-success/5">
                {l || ' '}
              </div>
            ))}
          </pre>
        </div>
      </div>
    </div>
  );
}

                                                                             
function ProgressBar({ spec }: { spec: ProgressSpec }) {
  const pct = Math.round(clamp01(spec.value) * 100);
  return (
    <div className="pointer-events-auto rounded-lg bg-bg-overlay border border-border-subtle shadow-e3 px-3 py-2 animate-slide-up">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[11px] font-medium text-text-secondary truncate">{spec.label || 'Working…'}</span>
        <span className="text-[10px] font-mono text-text-muted shrink-0">{pct}%</span>
      </div>
      <div className="h-1.5 rounded-full bg-bg-input overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${spec.done ? 'bg-success' : 'bg-accent'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

                                                                             
function RenderPanelOverlay({ panel, onClose }: { panel: RenderPanel; onClose: () => void }) {
                                                                           
                                                                               
                                                                               
                                                                               
                                                                                
                                                                            
                                                                                 
                                                                                 
                                                                     
  const hasChart = !!panel.chartConfig;

                          
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="fixed top-9 bottom-0 right-0 z-[56] w-[min(560px,92vw)] bg-bg-panel border-l border-border-subtle shadow-e4 animate-slide-up flex flex-col">
      <div className="h-9 flex items-center justify-between px-3 border-b border-border-subtle shrink-0">
        <div className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-text-muted font-semibold">
          {hasChart ? (
            <BarChart3 size={12} className="text-accent" />
          ) : (
            <FileDiff size={12} className="text-accent" />
          )}
          {panel.title || 'Render panel'}
        </div>
        <button
          onClick={onClose}
          aria-label="Close panel"
          className="p-1 rounded text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition"
        >
          <X size={12} />
        </button>
      </div>

      <div className="flex-1 overflow-auto min-h-0 bg-bg-base">
        {                                   }
        {hasChart && (
          <div className="p-3 flex items-start justify-center">
            <div className="max-w-full w-full rounded-lg border border-border-subtle bg-bg-elevated p-2">
              <LocalChart config={panel.chartConfig as ChartConfigLike} />
            </div>
          </div>
        )}

        {                                                                        
                                                                              
                                                                            }
        {panel.html != null && (
          <iframe
            title={panel.title || 'agent-render'}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={panel.html}
            className="w-full h-full min-h-[200px] border-0 bg-bg-base"
          />
        )}

        {                                                                         
                                                                       }
        {panel.html == null && !hasChart && (
          <pre className="text-[11px] font-mono text-text-secondary p-3 whitespace-pre-wrap break-words">
            {panel.chartConfig != null
              ? safeStringify(panel.chartConfig)
              : '(empty render panel)'}
          </pre>
        )}
      </div>
    </div>
  );
}

                                                                             
function clamp01(n: unknown): number {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  return Math.max(0, Math.min(1, v));
}

function safeStringify(v: unknown): string {
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}
