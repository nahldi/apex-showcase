import {
  lazy,
  Suspense,
  useCallback,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { ContextMenu, type CtxItem } from './ContextMenu';
import { copyText } from '../lib/clipboard';

interface LazyCodeBlockProps {
  code: string;
  language?: string;
  className?: string;
  customStyle?: CSSProperties;
  preClassName?: string;
}

const HighlightedCode = lazy(() => import('./HighlightedCodeBlock'));

                                                                                
                                                                               
                                                                                  
                                                                                   
                                                                                      
const CD_SYNTAX_STYLE_ID = 'cd-code-syntax';
function ensureSyntaxStyle() {
  if (typeof document === 'undefined') return;
  if (document.getElementById(CD_SYNTAX_STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = CD_SYNTAX_STYLE_ID;
  el.textContent = `
.cd-code .token.keyword,
.cd-code .token.builtin,
.cd-code .token.selector,
.cd-code .token.tag,
.cd-code .token.important,
.cd-code .token.atrule { color: var(--cd-ckw) !important; }
.cd-code .token.string,
.cd-code .token.char,
.cd-code .token.attr-value,
.cd-code .token.regex,
.cd-code .token.url { color: var(--cd-cstr) !important; }
.cd-code .token.number,
.cd-code .token.boolean,
.cd-code .token.constant,
.cd-code .token.symbol { color: var(--cd-cnum) !important; }
.cd-code .token.punctuation,
.cd-code .token.operator,
.cd-code .token.entity { color: var(--cd-cpn) !important; }
.cd-code .token.comment,
.cd-code .token.prolog,
.cd-code .token.doctype,
.cd-code .token.cdata { color: var(--cd-t4) !important; font-style: italic; }
.cd-code .token.function,
.cd-code .token.class-name { color: #e6c07b !important; }
.cd-code .token.property,
.cd-code .token.attr-name,
.cd-code .token.variable { color: var(--cd-t1) !important; }
`;
  document.head.appendChild(el);
}

function PlainCodeFallback({ code, className, customStyle, preClassName }: LazyCodeBlockProps) {
  return (
    <pre className={preClassName || 'overflow-x-auto'} style={customStyle}>
      <code className={className}>{code}</code>
    </pre>
  );
}

                                                                      
                                                              
function selectNodeText(node: Node | null) {
  if (!node) return;
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(node);
  sel.removeAllRanges();
  sel.addRange(range);
}

export function LazyCodeBlock(props: LazyCodeBlockProps) {
  const { code } = props;
  ensureSyntaxStyle();
  const containerRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<'ok' | 'err' | false>(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

                                                                           
                                                                            
  const copyCode = useCallback(async () => {
    if (copyTimer.current) clearTimeout(copyTimer.current);
    const ok = await copyText(code);
    setCopied(ok ? 'ok' : 'err');
    copyTimer.current = setTimeout(() => setCopied(false), 1200);
  }, [code]);

                                                                           
                                                               
  const onClick = useCallback((e: ReactMouseEvent) => {
    if (e.detail !== 3) return;
    const target = containerRef.current?.querySelector('pre, code') ?? containerRef.current;
    selectNodeText(target);
    e.preventDefault();
  }, []);

  const items: CtxItem[] = [{ label: 'Copy code block', onClick: copyCode }];

  return (
    <ContextMenu items={items}>
      {(open) => (
        <div
          ref={containerRef}
          className="cd-code group relative"
          onClick={onClick}
          onContextMenu={open}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              copyCode();
            }}
            title="Copy code block"
            aria-label="Copy code block"
            className="absolute right-1.5 top-1.5 z-10 flex items-center gap-1 rounded-md bg-bg-elevated/85 px-2 py-0.5 text-[10px] font-mono text-text-muted opacity-0 shadow-[inset_0_0_0_1px_var(--cd-hairline)] backdrop-blur-sm transition hover:bg-bg-elevated hover:text-text-primary group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 hover-reveal"
          >
            {copied === 'ok' ? (
              <>
                <svg
                  width="11"
                  height="11"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                Copied
              </>
            ) : copied === 'err' ? (
                                                                          
              <span className="text-danger">Failed</span>
            ) : (
              'Copy'
            )}
          </button>
          <Suspense fallback={<PlainCodeFallback {...props} />}>
            <HighlightedCode {...props} />
          </Suspense>
        </div>
      )}
    </ContextMenu>
  );
}
