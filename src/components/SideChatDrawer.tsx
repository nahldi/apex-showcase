import { useEffect, useRef, useState } from 'react';
import { AlertCircle, MessageSquare, Send, Sparkles, Square, X } from 'lucide-react';
import { nanoid } from 'nanoid';
import ReactMarkdown from 'react-markdown';
import { SafeMarkdownImage, safeMarkdownUrl } from './chat/SafeMarkdownImage';
import remarkGfm from 'remark-gfm';
import { useSessions } from '../stores/sessions';
import { providerForModel, providerLabel } from '../lib/models';
import { focusRing } from './ui/cn';

interface Props {
  open: boolean;
  onClose: () => void;
}

interface Msg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  streaming?: boolean;
  error?: string;
}

export function SideChatDrawer({ open, onClose }: Props) {
                                                                           
                                                                            
  const activeId = useSessions((s) => s.activeId);
  const session = useSessions((s) => s.sessions.find((x) => x.id === activeId));
  const apiKey = useSessions((s) => s.apiKey);
  const auth = useSessions((s) => s.auth);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const reqRef = useRef<{ id: string; cleanup: () => void } | null>(null);

                                                                            
                                                                   
  const provider = providerForModel(session?.provider || session?.model);
  const canChat = !!session && (provider !== 'claude' || !!apiKey || auth.signedIn);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs]);

  useEffect(() => {
    return () => reqRef.current?.cleanup();
  }, []);

                                              
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => taRef.current?.focus(), 60);
    return () => window.clearTimeout(t);
  }, [open]);

  async function send() {
    const text = input.trim();
    if (!text || streaming || !session) return;
    if (!canChat) return;

    const ctxFromMain = session.messages
      .slice(-10)
      .map((m) => `**${m.role}:** ${m.content.slice(0, 500)}`)
      .join('\n\n');
    const sideSystem = `You are a side-chat assistant that branches from a main conversation. Recent main-thread context:\n\n${ctxFromMain}\n\nAnswer the user's side question without modifying the main thread.`;

    const userMsg: Msg = { id: nanoid(), role: 'user', content: text };
    const assistantId = nanoid();
    setMsgs((c) => [...c, userMsg, { id: assistantId, role: 'assistant', content: '', streaming: true }]);
    setInput('');

    const reqId = nanoid();
    setStreaming(true);

    const offChunk = window.api.claude.onChunk(reqId, (t) => {
      setMsgs((cur) => cur.map((m) => (m.id === assistantId ? { ...m, content: m.content + t } : m)));
    });
    const offDone = window.api.claude.onDone(reqId, () => {
      setMsgs((cur) => cur.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)));
      setStreaming(false);
      cleanup();
    });
    const offError = window.api.claude.onError(reqId, (err) => {
      setMsgs((cur) => cur.map((m) => (m.id === assistantId ? { ...m, error: err, streaming: false } : m)));
      setStreaming(false);
      cleanup();
    });
    let cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      offChunk();
      offDone();
      offError();
    }
    reqRef.current = { id: reqId, cleanup };

    const apiMessages = [...msgs, userMsg]
      .filter((m) => m.id !== assistantId && !m.error && m.content)
      .map((m) => ({ role: m.role, content: m.content }));

                                                                                
                                                                      
    function fail(err: string) {
      setMsgs((cur) =>
        cur.map((m) => (m.id === assistantId && m.streaming ? { ...m, streaming: false, error: err } : m)),
      );
      setStreaming(false);
      cleanup();
    }
    try {
      const res = await window.api.claude.chat({
        model: session.model,
        messages: apiMessages,
        system: sideSystem,
        maxTokens: 2048,
        apiKey: provider === 'claude' && !auth.signedIn ? apiKey : undefined,
        requestId: reqId,
      });
      if (res && !res.ok) fail(res.error || 'Request failed.');
    } catch (e) {
      fail(e instanceof Error ? e.message : String(e));
    }
  }

  function stop() {
    const cur = reqRef.current;
    if (!cur) return;
    window.api.claude.cancel(cur.id);
    cur.cleanup();
    reqRef.current = null;
    setStreaming(false);
                                                                              
                                              
    setMsgs((list) => list.map((m) => (m.streaming ? { ...m, streaming: false } : m)));
  }

  function clear() {
                                                                       
                                                      
    if (streaming) stop();
    setMsgs([]);
  }

  if (!open) return null;

  return (
    <div
      className="fixed top-9 bottom-0 right-0 z-[55] w-[min(440px,90vw)] bg-bg-panel border-l border-border-subtle shadow-e4 animate-fade-in flex flex-col"
      role="complementary"
      aria-label="Side chat"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
                                                                            
          e.stopPropagation();
          if (streaming) stop();
          else onClose();
        }
      }}
    >
      {                      }
      <div className="h-12 shrink-0 flex items-center justify-between pl-3 pr-2 border-b border-border-subtle bg-bg-elevated/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="h-7 w-7 rounded-lg bg-accent/15 border border-accent/30 flex items-center justify-center shrink-0">
            <MessageSquare size={13} className="text-accent" />
          </span>
          <div className="min-w-0 leading-tight">
            <div className="text-[12px] font-semibold text-text-primary">Side chat</div>
            <div className="text-[10px] text-text-tertiary truncate">
              branched from {session?.title || 'main'}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            onClick={clear}
            disabled={msgs.length === 0}
            className="h-6 px-2 rounded-md text-[10px] font-medium text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition-colors disabled:opacity-40 disabled:pointer-events-none"
            title="Clear conversation"
            aria-label="Clear side conversation"
          >
            Clear
          </button>
          <button
            onClick={onClose}
            className="h-6 w-6 rounded-md flex items-center justify-center text-text-tertiary hover:bg-bg-hover hover:text-text-primary transition-colors"
            title="Close side chat (Esc)"
            aria-label="Close side chat"
          >
            <X size={13} />
          </button>
        </div>
      </div>

      {                          }
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-4 scrollbar-thin">
        {msgs.length === 0 && (
          <div className="h-full flex flex-col items-center justify-center text-center gap-2.5 py-8 animate-fade-in">
            <div className="h-11 w-11 rounded-2xl bg-accent/10 border border-accent/20 flex items-center justify-center">
              <Sparkles size={18} className="text-accent" />
            </div>
            <p className="text-[13px] font-medium text-text-primary">Ask on the side</p>
            <p className="text-[11px] text-text-tertiary max-w-56 leading-relaxed">
              Branch off without touching the main thread. The last 10 main messages ride along as context.
            </p>
          </div>
        )}
        {msgs.map((m) =>
          m.role === 'user' ? (
            <div key={m.id} className="flex justify-end animate-fade-in">
              <div className="max-w-[85%] rounded-xl bg-bg-elevated border border-border-subtle px-3 py-2 text-[12.5px] leading-relaxed text-text-primary whitespace-pre-wrap break-words">
                {m.content}
              </div>
            </div>
          ) : (
            <div key={m.id} className="animate-fade-in">
              <div className="flex items-center gap-1.5 mb-1.5">
                <span className="h-4 w-4 rounded-full bg-accent/15 border border-accent/30 flex items-center justify-center shrink-0">
                  <Sparkles size={9} className="text-accent" />
                </span>
                <span className="text-[10px] uppercase tracking-[0.14em] text-text-tertiary font-semibold">
                  {providerLabel(provider)}
                </span>
              </div>
              {m.content ? (
                <div className="markdown-body text-xs">
                  <ReactMarkdown remarkPlugins={[remarkGfm]} urlTransform={safeMarkdownUrl} components={{ img: SafeMarkdownImage }}>{m.content}</ReactMarkdown>
                  {m.streaming && <span className="cursor-blink" />}
                </div>
              ) : m.streaming ? (
                <div className="text-[11px] shimmer-text">Thinking…</div>
              ) : null}
              {m.error && (
                <div className="mt-1.5 flex items-start gap-2 rounded-lg border border-danger/40 bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger break-words animate-fade-in">
                  <AlertCircle size={12} className="mt-0.5 shrink-0" />
                  <span className="flex-1 min-w-0">{m.error}</span>
                </div>
              )}
            </div>
          ),
        )}
      </div>

      {                        }
      <div className="border-t border-border-subtle p-2.5 shrink-0">
        {!canChat && (
          <div className="mb-2 flex items-start gap-2 rounded-lg border border-warn/30 bg-warn/10 px-2.5 py-2 text-[11px] text-warn animate-fade-in">
            <AlertCircle size={12} className="mt-0.5 shrink-0" />
            {session
              ? 'Sign in or add an API key to use side chat.'
              : 'Open a session first; side chat branches from the active one.'}
          </div>
        )}
        <div
          className={`rounded-xl bg-bg-input border transition-colors ${
            canChat ? 'border-border-subtle focus-within:border-accent' : 'border-border-subtle opacity-60'
          }`}
        >
          <textarea
            ref={taRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
            placeholder={canChat ? 'Side question…' : 'Side chat unavailable'}
            rows={2}
            disabled={!canChat}
            aria-label="Side chat message"
            className="w-full bg-transparent outline-none px-3 pt-2.5 pb-1 text-sm text-text-primary placeholder:text-text-muted resize-none disabled:cursor-not-allowed"
          />
          <div className="flex items-center justify-between pl-3 pr-2 pb-2">
            <span className="text-[10px] text-text-muted select-none">
              Enter to send · Shift+Enter for a new line
            </span>
            <button
              onClick={streaming ? stop : send}
              disabled={!streaming && (!input.trim() || !canChat)}
              aria-label={streaming ? 'Stop response' : 'Send message'}
              title={streaming ? 'Stop response (Esc)' : 'Send'}
              className={`h-7 w-7 rounded-md flex items-center justify-center transition-colors ${focusRing} ${
                streaming
                  ? 'bg-danger hover:bg-danger/80 text-accent-foreground'
                  : 'bg-accent hover:bg-accent-hover text-accent-foreground disabled:opacity-50'
              }`}
            >
              {streaming ? <Square size={11} fill="currentColor" /> : <Send size={12} />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
