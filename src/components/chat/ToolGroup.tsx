import { memo, useMemo } from 'react';
import { AlertCircle, ChevronRight, FileText, Wrench } from 'lucide-react';
import type { ToolCall } from '../../types';
import { ToolCallBlock } from './ToolCallBlock';
import { isRunning, isToolError, readFileName, segmentCalls, summarizeGroup } from './toolMeta';
import { usePersistedExpanded } from '../../lib/collapseState';
import { focusRing } from '../ui/cn';
import { StateOrb } from './ember';

                                                                               
                                                                                 
                                                                              
const ReadStack = memo(function ReadStack({ calls }: { calls: ToolCall[] }) {
  const [open, toggle] = usePersistedExpanded(calls[0]?.id ? `reads:${calls[0].id}` : '', false);
  const names = useMemo(() => calls.map(readFileName), [calls]);
  const anyRunning = calls.some(isRunning);
                                                                          
  const shown = names.slice(0, 3).join(', ');
  const extra = names.length - 3;
  const summary = `Read ${names.length} ${names.length === 1 ? 'file' : 'files'}`;
  return (
    <div className="text-xs">
      <button
        onClick={toggle}
        aria-expanded={open}
        className={`w-full h-7 px-2 flex items-center gap-2 text-left rounded-lg hover:bg-bg-hover transition ${focusRing}`}
      >
        {anyRunning ? (
          <StateOrb state="searching" size={12} className="shrink-0" title="Reading files" />
        ) : (
          <FileText size={12} className="text-text-tertiary shrink-0" aria-hidden="true" />
        )}
        <span className="text-text-secondary shrink-0 font-medium">{summary}</span>
        <span className="text-text-muted truncate font-mono text-2xs">
          {shown}
          {extra > 0 ? `, +${extra} more` : ''}
        </span>
        <ChevronRight
          size={11}
          className={`ml-auto text-text-muted shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="relative pl-3 mt-0.5 space-y-0.5 ml-2.5">
          <span aria-hidden="true" className="absolute left-0 top-1 bottom-1 w-px rounded-full bg-border-subtle" />
          {calls.map((tc) => (
            <ToolCallBlock key={tc.id} tc={tc} initiallyExpanded={false} />
          ))}
        </div>
      )}
    </div>
  );
});

                                                                          
                                                                        
                                                                            
                                                                               
                                                                            
                                                                    
export const ToolGroup = memo(function ToolGroup({ calls }: { calls: ToolCall[] }) {
                                                                            
                                                                               
                                                                              
  const anyRunning = calls.some(isRunning);
  const anyError = calls.some(isToolError);
  const single = calls.length === 1;
                                                                                 
                                                                                 
                                                                      
  const [open, toggle] = usePersistedExpanded(calls[0]?.id ? `toolgroup:${calls[0].id}` : '', false);
  const summary = useMemo(() => summarizeGroup(calls), [calls]);
  const segments = useMemo(() => segmentCalls(calls), [calls]);

                                                                              
                                                                            
  if (single) {
    return (
      <div className="space-y-1 mb-2">
        <ToolCallBlock tc={calls[0]} initiallyExpanded={false} />
      </div>
    );
  }

  return (
    <div
      className="mb-2 rounded-xl overflow-hidden"
      style={{
        background: 'rgb(var(--bg-panel-rgb) / 0.55)',
        boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.04), inset 0 0 0 1px var(--cd-hairline)',
      }}
    >
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className={`w-full h-8 flex items-center gap-2.5 px-2.5 text-xs text-left hover:bg-bg-hover transition ${focusRing}`}
      >
        {                                                                    
                                                                           
                                                                             }
        {anyRunning ? (
          <StateOrb state="working" size={14} className="shrink-0" title="Tools running" />
        ) : (
          <span
            className={`h-5 w-5 shrink-0 rounded-full flex items-center justify-center ${
              anyError ? 'bg-danger/12 text-danger' : 'bg-bg-elevated text-text-tertiary'
            }`}
            style={{ boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}
            aria-hidden="true"
          >
            {anyError ? <AlertCircle size={11} /> : <Wrench size={11} />}
          </span>
        )}
        <span className="font-medium text-text-secondary truncate">{summary}</span>
        <span className="shrink-0 rounded-full px-1.5 py-px font-mono text-[10px] tabular-nums text-text-muted bg-bg-base/60" style={{ boxShadow: 'inset 0 0 0 1px var(--cd-hairline)' }}>
          {calls.length} {calls.length === 1 ? 'step' : 'steps'}
        </span>
        <ChevronRight
          size={11}
          className={`ml-auto text-text-muted shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div className="px-1.5 pb-1.5 pt-1 space-y-0.5 border-t border-border-subtle" style={{ background: 'rgb(var(--bg-base-rgb) / 0.3)' }}>
          {segments.map((seg, i) =>
            seg.kind === 'reads' ? (
              seg.calls.length === 1 ? (
                <ToolCallBlock key={seg.calls[0].id} tc={seg.calls[0]} initiallyExpanded={false} />
              ) : (
                <ReadStack key={`reads-${seg.calls[0].id}-${i}`} calls={seg.calls} />
              )
            ) : (
              <ToolCallBlock key={seg.call.id} tc={seg.call} initiallyExpanded={false} />
            ),
          )}
        </div>
      )}
    </div>
  );
}, function areEqual(a, b) {
                                                                               
                                                                           
                                                                              
                                                                        
  return a.calls === b.calls;
});
