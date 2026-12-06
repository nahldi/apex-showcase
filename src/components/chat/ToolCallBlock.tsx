import { memo, useMemo, useState } from 'react';
import { AlertCircle, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { usePersistedExpanded } from '../../lib/collapseState';
import { maskSecrets } from '../../lib/secretMask';
import ReactMarkdown from 'react-markdown';
import { SafeMarkdownImage, safeMarkdownUrl } from './SafeMarkdownImage';
import remarkGfm from 'remark-gfm';
import type { ToolCall } from '../../types';
import { LazyCodeBlock } from '../LazyCodeBlock';
import { summarizeTool } from './toolMeta';
import { focusRing } from '../ui/cn';
import { isGrokMediaToolName, parseGrokMedia } from '../../lib/grokMedia';
import { GrokMediaRow } from './GrokMediaRow';
import { ProofPress, classifyToolOutcome, motionPhaseForTool, proofStateForOutcome, toolOutcomePresentation } from '../motion';
import { StateOrb, fmtToolDuration, observeToolTiming, orbStateForTool } from './ember';

                                                                               
                                                                                
                                                                                
                                                                               
              
export const ToolCallBlock = memo(function ToolCallBlock({
  tc,
  initiallyExpanded,
}: {
  tc: ToolCall;
  initiallyExpanded: boolean;
}) {
                                                                                 
                                                                            
                                                                  
  const [expanded, toggle] = usePersistedExpanded(tc.id ? `tool:${tc.id}` : '', initiallyExpanded);
  const { Icon, label, stat } = summarizeTool(tc);
  const outcome = classifyToolOutcome(tc);
  const presentation = toolOutcomePresentation(tc);
  const isErr = outcome.transportOutcome === 'failure';
  const unhealthyDiagnostic = outcome.transportOutcome === 'success' && (outcome.diagnosticHealth === 'error' || outcome.diagnosticHealth === 'warning');
  const motionPhase = motionPhaseForTool(tc);
  const proofState = proofStateForOutcome({ ...tc, phase: motionPhase });
                                                                       
                                                                             
  const durationMs = observeToolTiming(tc.id, !!tc.inProgress);
                                                                            
                                                                           
                                                                         
                                                                        
  const RENDER_CAP = 16_000;
  const rawResult = tc.result || '';
  const oversized = rawResult.length > RENDER_CAP;
  const result = oversized ? rawResult.slice(0, RENDER_CAP) : rawResult;
  const isMarkdownish =
    result.length > 0 &&
    (/```[\s\S]*?```/.test(result) ||
      /^#{1,3}\s/m.test(result) ||
      /^\s*(-|\*|\d+\.)\s/m.test(result) ||
      /\|.*\|/m.test(result));
                                                                                   
                                                                                  
                                                                                   
  const grokMedia = useMemo(
    () =>
      !tc.inProgress && rawResult && isGrokMediaToolName(tc.name)
        ? parseGrokMedia(rawResult)
        : [],
    [tc.name, tc.inProgress, rawResult],
  );
  const hasGrokMedia = grokMedia.length > 0;
                                                                                
                                                                                
                                                                           
  const [revealed, setRevealed] = useState(false);
  const inputJson = useMemo(() => {
    let s: string;
    try {
      s = JSON.stringify(tc.input, null, 2) ?? '';
    } catch {
      s = String(tc.input ?? '');
    }
                                                                             
                                                                            
                                                                  
    return s.length > RENDER_CAP ? s.slice(0, RENDER_CAP) : s;
  }, [tc.input]);
  const inputMask = useMemo(() => maskSecrets(inputJson), [inputJson]);
  const resultMask = useMemo(() => maskSecrets(result), [result]);
  const secretCount = inputMask.count + resultMask.count;
  const displayInput = revealed ? inputJson : inputMask.masked;
  const displayResult = revealed ? result : resultMask.masked;
  return (
    <ProofPress state={proofState} live={!!tc.inProgress} className="text-xs">
    <div
      data-motion-phase={motionPhase}
      data-motion-target={tc.inProgress ? 'active' : undefined}
                                                                              
                                                                             
                                                                           
      className="ember-tool-row"
      data-rail={tc.inProgress ? 'live' : isErr ? 'error' : 'done'}
    >
      <span className="ember-tool-rail" aria-hidden="true" />
      <button
        onClick={toggle}
        aria-expanded={expanded}
                                                                                
                                                                                
                                                              
        className={`w-full h-7 px-2.5 flex items-center gap-2 text-left rounded-lg font-mono transition hover:bg-bg-overlay hover:shadow-[inset_0_0_0_1px_var(--cd-hairline)] ${focusRing}`}
      >
        {tc.inProgress ? (
          <StateOrb state={orbStateForTool(tc.name)} size={12} className="shrink-0" title="Tool running" />
        ) : isErr ? (
          <AlertCircle size={12} className="text-danger shrink-0" aria-hidden="true" />
        ) : (
          <Icon size={12} className="text-text-tertiary shrink-0" aria-hidden="true" />
        )}
        <span className={`truncate ${isErr ? 'text-danger/90' : 'text-text-tertiary'}`}>{label}</span>
        {stat && (
          <span className="font-mono text-2xs shrink-0 flex gap-1">
            {stat.split(' ').map((t, i) => (
              <span
                key={i}
                className={t.startsWith('+') ? 'text-success' : t.startsWith('-') ? 'text-danger' : 'text-text-muted'}
              >
                {t}
              </span>
            ))}
          </span>
        )}
        {unhealthyDiagnostic && (
          <span className="shrink-0 rounded-full bg-warn/10 px-1.5 py-0.5 text-[9px] text-warn" title="Tool completed successfully; diagnostic health is unhealthy">
            {presentation.label}
          </span>
        )}
        <span className="ml-auto shrink-0 flex items-center gap-1.5">
          {durationMs !== null && !tc.inProgress && (
            <span className="text-[10px] tabular-nums text-text-muted">{fmtToolDuration(durationMs)}</span>
          )}
          <ChevronRight
            size={11}
            className={`text-text-muted transition-transform ${expanded ? 'rotate-90' : ''}`}
            aria-hidden="true"
          />
        </span>
      </button>
      {hasGrokMedia && (
                                                                               
                                                        
        <div className="px-1.5 pt-1.5 pb-1">
          <GrokMediaRow items={grokMedia} />
        </div>
      )}
      {expanded && (
        <div className="px-2 pb-2 pt-1 space-y-1.5">
          {secretCount > 0 && (
                                                                             
                                                                                  
            <div className="flex items-center gap-1.5 pb-0.5">
              <button
                type="button"
                onClick={() => setRevealed((v) => !v)}
                aria-label={revealed ? 'Hide secrets' : 'Reveal secrets'}
                aria-pressed={revealed}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] text-text-muted hover:text-text-secondary hover:bg-bg-overlay transition shadow-[inset_0_0_0_1px_var(--cd-hairline)] ${focusRing}`}
              >
                {revealed ? <EyeOff size={11} aria-hidden="true" /> : <Eye size={11} aria-hidden="true" />}
                {revealed ? 'Hide' : 'Reveal'}
              </button>
              <span className="text-[10px] text-warn">
                {secretCount} secret{secretCount === 1 ? '' : 's'} {revealed ? 'shown' : 'hidden'}
              </span>
            </div>
          )}
          <div className="text-[9px] text-text-muted uppercase tracking-[0.14em] font-semibold">Input</div>
          {                                                                  
                                                    }
          <pre
            style={{ boxShadow: 'var(--cd-wellin)' }}
            className="text-[11px] bg-bg-input rounded-lg px-2.5 py-2 overflow-x-auto whitespace-pre-wrap font-mono"
          >
            {displayInput}
          </pre>
          {tc.result && (
            <>
              <div className="text-[9px] text-text-muted uppercase tracking-[0.14em] font-semibold">Result</div>
              {isMarkdownish ? (
                <div
                  style={{ boxShadow: 'var(--cd-wellin)' }}
                  className="text-[11px] bg-bg-input rounded-lg px-2.5 py-2 max-h-64 overflow-auto markdown-body"
                >
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    urlTransform={safeMarkdownUrl}
                    components={{
                      img: SafeMarkdownImage,
                      code({ inline, className, children, ...props }: any) {
                        const match = /language-(\w+)/.exec(className || '');
                        return !inline && match ? (
                          <LazyCodeBlock
                            code={String(children).replace(/\n$/, '')}
                            language={match[1]}
                            customStyle={{ margin: 0, fontSize: 11 }}
                            preClassName="overflow-x-auto text-[11px]"
                          />
                        ) : (
                          <code className={className} {...props}>
                            {children}
                          </code>
                        );
                      },
                    }}
                  >
                    {displayResult}
                  </ReactMarkdown>
                </div>
              ) : (
                <pre
                  style={{ boxShadow: 'var(--cd-wellin)' }}
                  className="text-[11px] bg-bg-input rounded-lg px-2.5 py-2 overflow-x-auto whitespace-pre-wrap max-h-64 font-mono"
                >
                  {displayResult}
                </pre>
              )}
              {oversized && (
                <div className="text-[10px] text-warn px-1 py-1">
                  Result truncated to {RENDER_CAP.toLocaleString()} chars (full size{' '}
                  {rawResult.length.toLocaleString()} chars). Old session - full content was inline
                  screenshot base64; new screenshots save to disk + return file path.
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
    </ProofPress>
  );
});
