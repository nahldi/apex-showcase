import { memo, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import type { ToolCall } from '../../types';
import { ToolGroup } from './ToolGroup';
import { stripEchoedToolActivity } from '../../lib/toolTranscript';
import './ember.css';

                                                                             
                                                         
type Segment = { kind: 'text'; text: string } | { kind: 'tools'; calls: ToolCall[] };
                                           
type ToolRun = { anchor: number; calls: ToolCall[] };
type SanitizedSegmentCache = { raw: string; clean: string };

                                                                             
                                                                                
                                                                             
export function cacheSanitizedSegment(
  raw: string,
  cached: SanitizedSegmentCache | undefined,
  sanitize: (value: string) => string,
): SanitizedSegmentCache {
  if (cached?.raw === raw) return cached;
  return { raw, clean: sanitize(raw) };
}

                                                                              
                                                                              
                                                                               
                                                                              
                                                          
function groupCalls(calls: ToolCall[]): ToolRun[] {
  const sorted = calls
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (a.c.seq ?? 0) - (b.c.seq ?? 0) || a.i - b.i)
    .map((x) => x.c);
  const runs: ToolRun[] = [];
  for (const c of sorted) {
    const anchor = Math.max(c.seq ?? 0, 0);
    const last = runs[runs.length - 1];
    if (last && last.anchor === anchor) last.calls.push(c);
    else runs.push({ anchor, calls: [c] });
  }
  return runs;
}

                                                                                
                                                                                    
                                                                              
                                                                               
                                                                           
                                                                             
export function buildTimeline(content: string, calls: ToolCall[]): Segment[] {
  const text = content || '';
  if (!calls.length) return text ? [{ kind: 'text', text: stripEchoedToolActivity(text) }] : [];
  const len = text.length;
  const clamp = (n: number) => Math.min(Math.max(n, 0), len);
  const runs = groupCalls(calls);
  const segs: Segment[] = [];
  let cursor = 0;
  for (const run of runs) {
    const anchor = clamp(run.anchor);
    if (anchor > cursor) {
                                                                               
                                                                               
                                                                               
                                                                  
      segs.push({ kind: 'text', text: stripEchoedToolActivity(text.slice(cursor, anchor)) });
      cursor = anchor;
    }
    segs.push({ kind: 'tools', calls: run.calls });
  }
  if (cursor < len) segs.push({ kind: 'text', text: stripEchoedToolActivity(text.slice(cursor)) });
  return segs;
}

   
                                                                                
                                                                                
                                                                              
                                                                             
   
export const MessageTimeline = memo(function MessageTimeline({
  content,
  calls,
  streaming,
  renderProse,
}: {
  content: string;
  calls: ToolCall[];
  streaming?: boolean;
                                                                            
                                                                            
  renderProse: (text: string, key: string, opts: { tail: boolean }) => ReactNode;
}) {
                                                                                  
                                                                                  
  const runs = useMemo(() => groupCalls(calls), [calls]);
  const sanitizedSegmentCacheRef = useRef<SanitizedSegmentCache[]>([]);
  const segments = useMemo<Segment[]>(() => {
    const text = content || '';
    if (!runs.length) {
      if (!text) {
        sanitizedSegmentCacheRef.current = [];
        return [];
      }
      const cache = sanitizedSegmentCacheRef.current;
      cache[0] = cacheSanitizedSegment(text, cache[0], stripEchoedToolActivity);
      cache.length = 1;
      return [{ kind: 'text', text: cache[0].clean }];
    }
    const len = text.length;
    const clamp = (n: number) => Math.min(Math.max(n, 0), len);
    const segs: Segment[] = [];
    const cache = sanitizedSegmentCacheRef.current;
    let textSegmentIndex = 0;
    const sanitizeSegment = (raw: string) => {
      const cached = cacheSanitizedSegment(raw, cache[textSegmentIndex], stripEchoedToolActivity);
      cache[textSegmentIndex] = cached;
      textSegmentIndex += 1;
      return cached.clean;
    };
    let cursor = 0;
    for (const run of runs) {
      const anchor = clamp(run.anchor);
      if (anchor > cursor) {
        segs.push({ kind: 'text', text: sanitizeSegment(text.slice(cursor, anchor)) });
        cursor = anchor;
      }
      segs.push({ kind: 'tools', calls: run.calls });
    }
    if (cursor < len) segs.push({ kind: 'text', text: sanitizeSegment(text.slice(cursor)) });
    cache.length = textSegmentIndex;
    return segs;
  }, [content, runs]);
  const lastTextIdx = useMemo(() => {
    for (let j = segments.length - 1; j >= 0; j--) {
      const s = segments[j];
      if (s.kind === 'text' && s.text.trim()) return j;
    }
    return -1;
  }, [segments]);
  return (
                                                                           
                                                                             
                                                                          
                                                                           
                                                                            
    <div className="ember-turn" data-live={streaming ? 'true' : undefined}>
      <span className="ember-turn-rail" aria-hidden="true" />
      {segments.map((seg, i) => {
        if (seg.kind === 'tools') {
          return <ToolGroup key={`tg-${seg.calls[0]?.id ?? i}`} calls={seg.calls} />;
        }
        if (!seg.text.trim()) return null;
        return (
          <div key={`pr-${i}`}>{renderProse(seg.text, `pr-${i}`, { tail: !!streaming && i === lastTextIdx })}</div>
        );
      })}
    </div>
  );
});
