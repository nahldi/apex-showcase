import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessagesSquare, Send, X, Loader2 } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { SafeMarkdownImage, safeMarkdownUrl } from './SafeMarkdownImage';
import { CHAT_REMARK_PLUGINS, CHAT_REHYPE_PLUGINS } from '../../lib/markdownPlugins';
import { LazyCodeBlock } from '../LazyCodeBlock';
import { focusRing } from '../ui/cn';

type Turn = { role: 'user' | 'assistant'; content: string };

function handleSideChatEscape(
  event: Pick<KeyboardEvent, 'key' | 'preventDefault' | 'stopImmediatePropagation'>,
  onClose: () => void,
): boolean {
  if (event.key !== 'Escape') return false;
  event.preventDefault();
  event.stopImmediatePropagation();
  onClose();
  return true;
}

                                                                        
                                                                            
const SIDECHAT_MD = {
                                                                            
  img: SafeMarkdownImage,
  code({ inline, className, children, ...props }: any) {
    if (inline) return <code className={className} {...props}>{children}</code>;
    const match = /language-(\w+)/.exec(className || '');
    return (
      <div className="my-2">
        <LazyCodeBlock
          code={String(children).replace(/\n$/, '')}
          language={match?.[1] || 'text'}
          customStyle={{ margin: 0, background: '#13110d', borderRadius: 8, fontSize: 12 }}
          preClassName="overflow-x-auto bg-[#13110d] rounded-lg p-2.5 text-[12px]"
        />
      </div>
    );
  },
};

                                                                                
                                                                              
                                                                                
                                                                                 
                                                                                 
                                                       
export function SideChat({
  referenceText,
  userText,
  initialAsk,
  model,
  effort,
  onClose,
}: {
  referenceText: string;
  userText?: string;
                                                                        
  initialAsk?: string;
  model: string;
  effort?: string;
  onClose: () => void;
}) {
  const [history, setHistory] = useState<Turn[]>([]);
  const [input, setInput] = useState('');
  const [live, setLive] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const offRef = useRef<null | (() => void)>(null);
  const reqRef = useRef<string | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [history, live]);

                                                                             
                                                     
  useEffect(() => {
    return () => {
      const requestId = reqRef.current;
      reqRef.current = null;
      offRef.current?.();
      offRef.current = null;
      if (requestId) { try { window.api.claude.cancel(requestId); } catch {} }
    };
  }, []);

                                                                             
                                                                        
  useEffect(() => {
    function onSideChatKeyDown(event: KeyboardEvent) {
      handleSideChatEscape(event, onClose);
    }
    window.addEventListener('keydown', onSideChatKeyDown, true);
    return () => window.removeEventListener('keydown', onSideChatKeyDown, true);
  }, [onClose]);

                                                                                 
                                                                   
  const autoAsked = useRef(false);
  useEffect(() => {
    if (autoAsked.current) return;
    const q = (initialAsk || '').trim();
    if (q) { autoAsked.current = true; ask(q); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialAsk]);

  function ask(override?: string) {
    const q = (override ?? input).trim();
    if (!q || streaming || reqRef.current) return;
    setError('');
    const nextHistory: Turn[] = [...history, { role: 'user', content: q }];
    setHistory(nextHistory);
    setInput('');
    setLive('');
    setStreaming(true);
    const requestId = `sidechat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    reqRef.current = requestId;
    let acc = '';
    let settled = false;
    let off = () => {};
    function finishRequest(): boolean {
      if (settled || reqRef.current !== requestId) return false;
      settled = true;
      reqRef.current = null;
      setStreaming(false);
      off();
      if (offRef.current === off) offRef.current = null;
      return true;
    }
    off = window.api.claude.onSideChat(requestId, {
      chunk: (t) => { acc += t; setLive(acc); },
      reset: () => { acc = ''; setLive(''); },
      done: () => {
        if (!finishRequest()) return;
        setHistory((h) => (acc ? [...h, { role: 'assistant', content: acc }] : h));
        setLive('');
      },
      error: (msg) => {
        if (!finishRequest()) return;
        setError(msg || 'Side chat failed');
        setLive('');
      },
    });
    offRef.current = off;
    window.api.claude
      .sideChat({ requestId, model, effort, referenceText, userText, history: nextHistory })
      .then((rawReceipt) => {
        const receipt = rawReceipt as { ok: boolean; error?: string };
        if (!receipt.ok) {
          if (!finishRequest()) return;
          setError(receipt.error || 'Side chat did not start.');
          setLive('');
        }
      })
      .catch((e) => {
        if (!finishRequest()) return;
        setError(String(e?.message || e));
        setLive('');
      });
  }

  return createPortal(
    <div
      className="glass fixed bottom-4 right-4 z-[130] w-[min(420px,calc(100vw-2rem))] max-h-[70vh] flex flex-col rounded-xl overflow-hidden animate-scale-in"
      style={{ boxShadow: 'var(--shadow-e4), inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.06), inset 0 0 0 1px var(--cd-hairline)' }}
      role="dialog"
      aria-modal="false"
      aria-label="Side chat about this reply"
    >
      <div className="flex items-center justify-between pl-3.5 pr-2 py-2.5 border-b border-border-subtle">
        <div className="flex items-center gap-2 min-w-0">
          <MessagesSquare size={13} className="text-accent shrink-0" aria-hidden="true" />
          <span className="truncate text-[10px] uppercase tracking-[0.16em] font-semibold text-text-tertiary">Side chat · this reply</span>
        </div>
        <button
          onClick={onClose}
          title="Close (discards this side chat)"
          aria-label="Close side chat"
          className={`h-6 w-6 rounded-full flex items-center justify-center hover:bg-bg-hover text-text-muted hover:text-text-primary transition ${focusRing}`}
        >
          <X size={13} aria-hidden="true" />
        </button>
      </div>

      <div className="px-3.5 py-1.5 border-b border-border-subtle text-[10px] text-text-muted">
        Isolated. Questions here don't touch the main thread's context.
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto scrollbar-thin px-3 py-2 space-y-2 min-h-[80px]">
        {history.length === 0 && !streaming && (
          <div className="text-[12px] text-text-muted py-3 text-center">
            Ask anything about that reply: clarify it, expand it, or pressure-test it.
          </div>
        )}
        {history.map((t, i) => (
          <div key={i} className={t.role === 'user' ? 'flex justify-end' : ''}>
            <div
              className={`text-[12.5px] leading-relaxed break-words ${
                t.role === 'user'
                  ? 'bg-bg-elevated border border-border-subtle rounded-2xl rounded-tr-md px-3 py-1.5 max-w-[85%] whitespace-pre-wrap'
                  : 'markdown-body w-full text-text-primary'
              }`}
            >
              {t.role === 'user' ? t.content : <ReactMarkdown remarkPlugins={CHAT_REMARK_PLUGINS} rehypePlugins={CHAT_REHYPE_PLUGINS} urlTransform={safeMarkdownUrl} components={SIDECHAT_MD}>{t.content}</ReactMarkdown>}
            </div>
          </div>
        ))}
        {streaming && (
          <div className="markdown-body w-full text-text-primary text-[12.5px] leading-relaxed">
            {live ? <ReactMarkdown remarkPlugins={CHAT_REMARK_PLUGINS} rehypePlugins={CHAT_REHYPE_PLUGINS} urlTransform={safeMarkdownUrl} components={SIDECHAT_MD}>{live}</ReactMarkdown> : <span className="inline-flex items-center gap-1 text-text-muted"><Loader2 size={12} className="animate-spin" /> thinking…</span>}
          </div>
        )}
        {error && <div className="text-[11px] text-danger">{error}</div>}
      </div>

      <div className="p-2 border-t border-border-subtle">
        <div className="flex items-end gap-1.5 rounded-xl border border-border-subtle bg-bg-input px-2 py-1 focus-within:border-accent/50 transition">
          <textarea
            autoFocus
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(); }
            }}
            rows={1}
            placeholder="Ask about this reply…"
            className="flex-1 bg-transparent outline-none resize-none text-[12.5px] text-text-primary placeholder:text-text-muted max-h-[120px] py-1"
          />
          <button
            onClick={() => ask()}
            disabled={!input.trim() || streaming}
            aria-label="Send question"
            className={`h-6 w-6 shrink-0 rounded-md flex items-center justify-center bg-accent hover:bg-accent-hover text-accent-foreground disabled:opacity-50 disabled:cursor-not-allowed transition ${focusRing}`}
          >
            {streaming ? <Loader2 size={12} className="animate-spin" /> : <Send size={11} />}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
