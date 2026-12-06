import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  CircleStop,
  ExternalLink,
  Image,
  MessageCircleQuestion,
  Paperclip,
  Pin,
  PinOff,
  Send,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from 'lucide-react';
import type { CompanionPhase, CompanionSessionSummary, CompanionState } from '../types';
import { Button, Textarea, Tooltip } from './ui';

const EMPTY_STATE: CompanionState = {
  revision: 0,
  visible: true,
  expanded: false,
  pinned: false,
  selectedSessionId: null,
  streaming: false,
  phase: 'idle',
  sessions: [],
  messages: [],
  contextUsed: 0,
  contextLimit: 0,
  pendingQuestion: null,
  approval: null,
  error: null,
};

const PHASE_LABEL: Record<CompanionPhase, string> = {
  idle: 'Ready',
  running: 'Running',
  thinking: 'Thinking',
  question: 'Needs your reply',
  reply: 'Replying',
  approval: 'Approval needed',
  error: 'Needs attention',
};

function phaseDot(phase: CompanionPhase) {
  if (phase === 'error') return 'bg-danger';
  if (phase === 'question' || phase === 'approval') return 'bg-accent';
  if (phase === 'running' || phase === 'thinking' || phase === 'reply') return 'bg-accent animate-pulse';
  return 'bg-text-muted/50';
}

function sessionPhase(session: CompanionSessionSummary, state: CompanionState): CompanionPhase {
  return session.id === state.selectedSessionId ? state.phase : session.phase;
}

function FleetStrip({
  state,
  onSelect,
}: {
  state: CompanionState;
  onSelect: (sessionId: string) => void;
}) {
  return (
    <div className="min-w-0 flex-1 flex items-center gap-1" role="toolbar" aria-label="Companion sessions">
      {state.sessions.length === 0 ? (
        <span className="px-2 text-[11px] text-text-muted">No recent sessions</span>
      ) : (
        state.sessions.slice(0, state.expanded ? 5 : 4).map((session) => {
          const active = session.id === state.selectedSessionId;
          const phase = sessionPhase(session, state);
          return (
            <Button
              key={session.id}
              type="button"
              variant={active ? 'secondary' : 'ghost'}
              size="sm"
              aria-current={active ? 'true' : undefined}
              aria-label={`${session.title}, ${PHASE_LABEL[phase]}`}
              onClick={() => onSelect(session.id)}
              className="titlebar-no-drag min-w-0"
            >
              <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${phaseDot(phase)}`} aria-hidden="true" />
              {state.expanded ? <span className="truncate max-w-20">{session.title}</span> : null}
              {session.unread ? (
                <span className="h-1 w-1 shrink-0 rounded-full bg-accent" aria-label="Unread update" />
              ) : null}
            </Button>
          );
        })
      )}
    </div>
  );
}

function ContextMeter({ used, limit }: { used: number; limit: number }) {
  const safeUsed = Number.isFinite(used) && used > 0 ? used : 0;
  const safeLimit = Number.isFinite(limit) && limit > 0 ? limit : 0;
  const percent = safeLimit > 0 ? Math.min(100, Math.max(0, Math.round((safeUsed / safeLimit) * 100))) : 0;
  const tokensLeft = Math.max(0, safeLimit - Math.min(safeUsed, safeLimit));
  const compactTokens = tokensLeft >= 1000 ? `${Math.round(tokensLeft / 1000)}k` : tokensLeft.toLocaleString();
  const nearCompaction = safeLimit > 0 && percent >= 85;
  return (
    <div className="flex items-center gap-1.5" title={`${safeUsed.toLocaleString()} of ${safeLimit.toLocaleString()} context tokens`}>
      <span className={`text-[10px] tabular-nums whitespace-nowrap ${nearCompaction ? 'text-warn' : 'text-text-muted'}`} aria-label={`Context ${percent} percent full, ${compactTokens} tokens left${nearCompaction ? ', compaction soon' : ''}`}>
        {percent}% full · {compactTokens} left{nearCompaction ? ' · compact soon' : ''}
      </span>
      <span className="h-1 w-10 overflow-hidden rounded-full bg-bg-input" aria-hidden="true">
        <span className="block h-full rounded-full bg-accent/70" style={{ width: `${percent}%` }} />
      </span>
    </div>
  );
}

export function CompanionWindow() {
  const [state, setState] = useState<CompanionState>(EMPTY_STATE);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [resolvingApprovalId, setResolvingApprovalId] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const transcriptEndRef = useRef<HTMLDivElement>(null);
  const revisionRef = useRef(EMPTY_STATE.revision);
  const selectionEpochRef = useRef(0);
  const pendingSendRef = useRef<{ sessionId: string; text: string; clientMsgId: string } | null>(null);

  const acceptState = useCallback((next: CompanionState) => {
    if (!Number.isFinite(next.revision) || next.revision < revisionRef.current) return;
    revisionRef.current = next.revision;
    setState(next);
  }, []);

  useEffect(() => {
    let alive = true;
    const unsubscribe = window.api.companion.onState((next) => {
      if (!alive) return;
      acceptState(next);
      setLoading(false);
    });
    void window.api.companion.getState()
      .then((next) => {
        if (!alive) return;
        acceptState(next);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setActionError(error instanceof Error ? error.message : 'Companion could not connect.');
        setLoading(false);
      });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [acceptState]);

  useEffect(() => {
    if (state.expanded) inputRef.current?.focus();
  }, [state.expanded, state.selectedSessionId]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ block: 'end' });
  }, [state.messages.length, state.phase]);

  useEffect(() => {
    if (resolvingApprovalId && state.approval?.requestId !== resolvingApprovalId) setResolvingApprovalId(null);
  }, [resolvingApprovalId, state.approval?.requestId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (state.expanded) void window.api.companion.setExpanded(false).then(acceptState);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [acceptState, state.expanded]);

  const selected = useMemo(
    () => state.sessions.find((session) => session.id === state.selectedSessionId) ?? null,
    [state.selectedSessionId, state.sessions],
  );

  const runStateAction = useCallback(async (action: () => Promise<CompanionState>) => {
    setActionError(null);
    try {
      acceptState(await action());
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Companion action failed.');
    }
  }, [acceptState]);

  const selectSession = useCallback(async (sessionId: string) => {
    const epoch = ++selectionEpochRef.current;
    setActionError(null);
    try {
      const next = await window.api.companion.selectSession(sessionId);
      if (epoch === selectionEpochRef.current) acceptState(next);
    } catch (error) {
      if (epoch === selectionEpochRef.current) {
        setActionError(error instanceof Error ? error.message : 'Session could not be selected.');
      }
    }
  }, [acceptState]);

  const replyApproval = useCallback(async (decision: 'allow' | 'deny') => {
    const approval = state.approval;
    if (!approval || resolvingApprovalId) return;
    setResolvingApprovalId(approval.requestId);
    setActionError(null);
    try {
      const result = await window.api.companion.replyApproval({ requestId: approval.requestId, decision });
      if (!result.accepted) throw new Error('This approval is no longer active.');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Approval response failed.');
      setResolvingApprovalId(null);
    }
  }, [resolvingApprovalId, state.approval]);

  const stopResponse = useCallback(async () => {
    if (!state.selectedSessionId) return;
    setActionError(null);
    try {
      const result = await window.api.companion.stop(state.selectedSessionId);
      if (!result.stopped) throw new Error('The response has already stopped.');
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Response could not be stopped.');
    }
  }, [state.selectedSessionId]);

  const openMain = useCallback(async () => {
    setActionError(null);
    try {
      await window.api.companion.openMain(state.selectedSessionId ?? undefined);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Apex could not be opened.');
    }
  }, [state.selectedSessionId]);

  const submit = useCallback(async () => {
    const value = text.trim();
    if (!value || !state.selectedSessionId) return;
    const previous = pendingSendRef.current;
    const payload = previous && previous.sessionId === state.selectedSessionId && previous.text === value
      ? previous
      : {
          sessionId: state.selectedSessionId,
          text: value,
          clientMsgId: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        };
    pendingSendRef.current = payload;
    setActionError(null);
    try {
      const result = await window.api.companion.send(payload);
      if (!result.accepted) throw new Error(result.error || 'This session is not ready for a reply.');
      if (pendingSendRef.current?.clientMsgId === payload.clientMsgId) pendingSendRef.current = null;
      setText((current) => current.trim() === value ? '' : current);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : 'Message was not sent.');
    }
  }, [state.selectedSessionId, text]);

  const contextUsed = selected?.contextUsed ?? state.contextUsed;
  const contextLimit = selected?.contextLimit ?? state.contextLimit;
  const phaseLabel = loading ? 'Connecting' : PHASE_LABEL[state.phase];

  return (
    <main
      className="h-screen w-screen overflow-hidden bg-bg-base text-text-primary flex flex-col border border-border-subtle"
      data-companion-mode={state.expanded ? 'expanded' : 'collapsed'}
      data-companion-visible={state.visible ? 'true' : 'false'}
      aria-label="Apex Companion"
    >
      <header className="titlebar-drag relative h-10 shrink-0 border-b border-border-subtle flex items-center gap-2 px-2">
        <div className="shrink-0 flex items-center gap-1.5 px-1" aria-live="polite">
          <span className={`h-2 w-2 rounded-full ${phaseDot(state.phase)}`} aria-hidden="true" />
          <span className="text-[11px] font-medium whitespace-nowrap">{phaseLabel}</span>
        </div>
        <div className="pointer-events-none absolute left-1/2 top-1/2 max-w-32 -translate-x-1/2 -translate-y-1/2 text-center">
          <p className="truncate text-[11px] font-medium">{selected?.title ?? 'Apex Companion'}</p>
          {selected?.model ? <p className="truncate text-[9px] text-text-muted">{selected.model}</p> : null}
        </div>
        <span className="flex-1" />
        <Tooltip label={state.pinned ? 'Unpin Companion' : 'Keep Companion on top'} side="bottom">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="titlebar-no-drag shrink-0"
            aria-label={state.pinned ? 'Unpin Companion' : 'Keep Companion on top'}
            aria-pressed={state.pinned}
            onClick={() => void runStateAction(() => window.api.companion.setPinned(!state.pinned))}
          >
            {state.pinned ? <PinOff size={13} aria-hidden="true" /> : <Pin size={13} aria-hidden="true" />}
          </Button>
        </Tooltip>
        <Tooltip label={state.expanded ? 'Collapse Companion' : 'Expand Companion'} side="bottom">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="titlebar-no-drag shrink-0"
            aria-label={state.expanded ? 'Collapse Companion' : 'Expand Companion'}
            aria-expanded={state.expanded}
            onClick={() => void runStateAction(() => window.api.companion.setExpanded(!state.expanded))}
          >
            {state.expanded ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
          </Button>
        </Tooltip>
      </header>
      <nav className="h-11 shrink-0 border-b border-border-subtle flex items-center gap-2 px-2" aria-label="Companion fleet">
        <FleetStrip state={state} onSelect={(sessionId) => void selectSession(sessionId)} />
        <ContextMeter used={contextUsed} limit={contextLimit} />
      </nav>

      {state.expanded ? (
        <>
          <section
            className="min-h-0 flex-1 overflow-y-auto px-3 py-3 space-y-2"
            role="log"
            aria-live="polite"
            aria-label={selected ? `${selected.title} transcript` : 'Companion transcript'}
          >
            {state.messages.length === 0 ? (
              <div className="h-full min-h-28 grid place-items-center text-center">
                <div>
                  <Sparkles size={16} className="mx-auto mb-2 text-accent" aria-hidden="true" />
                  <p className="text-xs text-text-primary">{selected ? selected.title : 'Choose a session'}</p>
                  <p className="mt-1 text-[11px] text-text-muted">
                    {selected ? 'The latest replies will stay within reach.' : 'Pick a session from the fleet strip.'}
                  </p>
                </div>
              </div>
            ) : (
              state.messages.slice(-16).map((message) => (
                <article
                  key={message.id}
                  className={`max-w-[92%] rounded-lg border px-2.5 py-2 text-xs leading-relaxed ${
                    message.role === 'user'
                      ? 'ml-auto border-accent/30 bg-accent/10'
                      : 'mr-auto border-border-subtle bg-bg-input'
                  }`}
                  aria-label={`${message.role === 'user' ? 'You' : 'Apex'}${message.pending ? ', sending' : ''}`}
                >
                  <p className="whitespace-pre-wrap break-words">{message.text}</p>
                </article>
              ))
            )}
            <div ref={transcriptEndRef} aria-hidden="true" />
          </section>

          {state.pendingQuestion ? (
            <div className="mx-3 mb-2 rounded-lg border border-accent/40 bg-accent/10 px-2.5 py-2 flex gap-2">
              <MessageCircleQuestion size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-[10px] uppercase tracking-wide text-text-muted">Apex needs your reply</p>
                <p className="mt-0.5 text-xs break-words">{state.pendingQuestion}</p>
              </div>
            </div>
          ) : null}

          {state.approval ? (
            <div className="mx-3 mb-2 rounded-lg border border-accent/40 bg-bg-input px-2.5 py-2" role="alert">
              <div className="flex gap-2">
                <ShieldCheck size={14} className="mt-0.5 shrink-0 text-accent" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-medium">{state.approval.title}</p>
                    <span className={`rounded px-1 py-0.5 text-[9px] uppercase tracking-wide ${state.approval.risk === 'high' ? 'bg-danger/10 text-danger' : 'bg-bg-hover text-text-muted'}`}>
                      {state.approval.risk} risk
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-text-muted">{state.approval.action}</p>
                  <p className="mt-1 font-mono text-[10px] text-text-muted break-words whitespace-pre-wrap">{state.approval.details}</p>
                  <p className="mt-1 text-[9px] text-text-muted">Tool: {state.approval.toolName}</p>
                </div>
              </div>
              <div className="mt-2 flex justify-end gap-1.5">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={resolvingApprovalId === state.approval.requestId}
                  loading={resolvingApprovalId === state.approval.requestId}
                  onClick={() => void replyApproval('deny')}
                >
                  Deny
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={resolvingApprovalId === state.approval.requestId}
                  loading={resolvingApprovalId === state.approval.requestId}
                  onClick={() => void replyApproval('allow')}
                >
                  Allow once
                </Button>
              </div>
            </div>
          ) : null}

          {(state.error || actionError) ? (
            <div className="mx-3 mb-2 flex items-start gap-2 rounded-md border border-danger/30 bg-danger/10 px-2.5 py-2 text-[11px]" role="alert">
              <TriangleAlert size={13} className="mt-0.5 shrink-0 text-danger" aria-hidden="true" />
              <span>{actionError ?? state.error}</span>
            </div>
          ) : null}

          <footer className="shrink-0 border-t border-border-subtle p-2">
            <div className="rounded-lg border border-border-subtle bg-bg-input focus-within:border-accent transition">
              <Textarea
                ref={inputRef}
                value={text}
                rows={2}
                disabled={!state.selectedSessionId}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    void submit();
                  }
                }}
                placeholder={state.pendingQuestion ? 'Reply to Apex…' : selected ? `Message ${selected.title}…` : 'Choose a session first'}
                className="w-full resize-none border-0 bg-transparent"
                aria-label="Message Apex"
              />
              <div className="flex items-center gap-1 px-1.5 pb-1.5">
                <Tooltip label="Open Apex to attach files. Companion keeps capture controls in the main app." side="top">
                  <Button type="button" variant="ghost" size="sm" disabled aria-label="Attachments unavailable here. Open Apex to attach files.">
                    <Paperclip size={13} aria-hidden="true" />
                  </Button>
                </Tooltip>
                <Tooltip label="Open Apex to select a screen or take a screenshot safely." side="top">
                  <Button type="button" variant="ghost" size="sm" disabled aria-label="Screen capture unavailable here. Open Apex to capture a screen.">
                    <Image size={13} aria-hidden="true" />
                  </Button>
                </Tooltip>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  leftIcon={<ExternalLink size={12} aria-hidden="true" />}
                  onClick={() => void openMain()}
                >
                  Open Apex
                </Button>
                <span className="flex-1" />
                {state.streaming ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label="Stop response"
                    onClick={() => void stopResponse()}
                  >
                    <CircleStop size={14} aria-hidden="true" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    aria-label="Send message"
                    disabled={!text.trim() || !state.selectedSessionId}
                    onClick={() => void submit()}
                  >
                    <Send size={13} aria-hidden="true" />
                  </Button>
                )}
              </div>
            </div>
          </footer>
        </>
      ) : (
        <div className="sr-only" aria-live="polite">
          {state.streaming ? `${phaseLabel} in ${selected?.title ?? 'selected session'}` : phaseLabel}
        </div>
      )}
    </main>
  );
}
