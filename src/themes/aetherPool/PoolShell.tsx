                                                                                                                                                                                       
  
                                                                              
                                                                            
                                                                             
                                                                             
                                                                                
                                                
  
                                
                                                                     
                                                                               
                                                                    
                                                                           
  
                        
                                                                                 
                                                                           
                                
                                                                               
                                                              
                                                                            
                                                                               

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import './tokens.css';
import { useCurrentActivity, type LensId, type LensRects } from './activityBus';
import LiquidField from './LiquidField';
import TheCurrent from './TheCurrent';
import LiquidLens from './LiquidLens';
import useAgentActivityEmitter from './useAgentActivityEmitter';

interface PoolShellProps {
                                                                         
  browser: ReactNode;
  editor: ReactNode;
  chat: ReactNode;
}

const LENS_IDS: readonly LensId[] = ['browser', 'editor', 'chat'];

const LENS_LABELS: Record<LensId, string> = {
  browser: 'browser',
  editor: 'editor',
  chat: 'chat',
};

const LENS_NAMES: Record<LensId, string> = {
  browser: 'Surface',                                    
  editor: 'Strata',                            
  chat: 'Confluence',                                  
};

                                                                              
interface SedimentChip {
  id: number;
  kind: 'ok' | 'error';
  target: LensId | null;
  label: string;
  at: number;
}

const MAX_SEDIMENT = 40;

   
                                                                           
                                                                             
                                                                   
   
function useLensRects(rootRef: React.RefObject<HTMLDivElement | null>) {
  const lensEls = useRef<Partial<Record<LensId, HTMLElement>>>({});
  const [rects, setRects] = useState<LensRects>({});
  const rafRef = useRef(0);

  const measure = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      const root = rootRef.current;
      if (!root) return;
      const rb = root.getBoundingClientRect();
      if (rb.width < 2 || rb.height < 2) return;
      const next: LensRects = {};
      for (const id of LENS_IDS) {
        const el = lensEls.current[id];
        if (!el) continue;
        const b = el.getBoundingClientRect();
        next[id] = {
          x: (b.left - rb.left) / rb.width,
          y: (b.top - rb.top) / rb.height,
          w: b.width / rb.width,
          h: b.height / rb.height,
        };
      }
      setRects(next);
    });
  }, [rootRef]);

  useEffect(() => {
    const ro = new ResizeObserver(measure);
    const root = rootRef.current;
    if (root) ro.observe(root);
    for (const id of LENS_IDS) {
      const el = lensEls.current[id];
      if (el) ro.observe(el);
    }
    measure();
    return () => {
      ro.disconnect();
      cancelAnimationFrame(rafRef.current);
    };
                                                                        
                                                         
  }, [measure, rootRef]);

                                                                         
                                                                             
                             
  const lensRefs = useMemo(() => {
    const make = (id: LensId) => (el: HTMLElement | null) => {
      if (el) lensEls.current[id] = el;
      else delete lensEls.current[id];
      measure();
    };
    return {
      browser: make('browser'),
      editor: make('editor'),
      chat: make('chat'),
    } as Record<LensId, (el: HTMLElement | null) => void>;
  }, [measure]);

  return { rects, lensRefs, measure };
}

export function PoolShell({ browser, editor, chat }: PoolShellProps) {
                                                                               
                                                                            
  useAgentActivityEmitter();                                                
  const [focused, setFocused] = useState<LensId>('chat');
  const [pinned, setPinned] = useState<Partial<Record<LensId, boolean>>>({});
  const activity = useCurrentActivity();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const { rects, lensRefs, measure } = useLensRects(rootRef);

                                                                      
                                                       
  useEffect(() => {
    const tm = setTimeout(measure, 700);
    return () => clearTimeout(tm);
  }, [focused, pinned, measure]);

                                                                                               
  const [sediment, setSediment] = useState<SedimentChip[]>([]);
  const prevRef = useRef(activity);
  const chipSeq = useRef(0);
  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = activity;
    if (activity.seq === prev.seq) return;
    let kind: SedimentChip['kind'] | null = null;
    if (activity.phase === 'error') kind = 'error';
    else if (prev.phase === 'tool' && activity.phase !== 'tool') kind = 'ok';
    if (!kind) return;
    const chip: SedimentChip = {
      id: ++chipSeq.current,
      kind,
      target: (kind === 'error' ? activity.target : prev.target) ?? null,
      label: (kind === 'error' ? activity.label : prev.label) ?? (kind === 'error' ? 'error' : 'tool'),
      at: Date.now(),
    };
    setSediment((s) => [...s.slice(-(MAX_SEDIMENT - 1)), chip]);
  }, [activity]);

  const energy = activity.active ? Math.max(0.25, activity.intensity) : 0;
  const targeted = activity.active ? activity.target : null;

  const renderLens = (id: LensId, content: ReactNode) => (
    <LiquidLens
      key={id}
      id={id}
      label={LENS_LABELS[id]}
      poeticName={LENS_NAMES[id]}
      focused={focused === id}
      pinned={pinned[id] === true}
      targeted={targeted === id}
      phase={activity.phase}
      onFocus={setFocused}
      onTogglePin={(lid) => setPinned((p) => ({ ...p, [lid]: !p[lid] }))}
      lensRef={lensRefs[id]}
    >
      {content}
    </LiquidLens>
  );

  return (
    <div
      ref={rootRef}
      className="pool-root"
                                                                          
                                                                             
      data-active={activity.active ? 'true' : 'false'}
      data-phase={activity.active ? activity.phase : 'idle'}
    >
      {                                                                        
                                                                           }
      <LiquidField energy={Math.min(1, energy * 0.4)} />
      {                                                                     
                                                                          }
      <TheCurrent
        phase={activity.phase}
        energy={energy}
        target={activity.target}
        label={activity.label}
        rects={rects}
      />
      {                                                                  
                                                                               
                                                                     }
      <nav className="pool-shore-nav" aria-label="Pool lenses">
        {LENS_IDS.map((id) => (
          <button
            key={id}
            id={`pool-tab-${id}`}
            type="button"
            className="pool-shore-tab"
            aria-controls={`pool-lens-${id}`}
            aria-pressed={focused === id}
            data-targeted={targeted === id ? 'true' : 'false'}
            onClick={() => setFocused(id)}
          >
            <span className="pool-shore-mark" aria-hidden="true" />
            {LENS_NAMES[id]}
          </button>
        ))}
      </nav>
      <div className="pool-lenses">
        {renderLens('browser', browser)}
        {renderLens('editor', editor)}
        {renderLens('chat', chat)}
      </div>
      {                                                                    
                                                                                }
      <div className="pool-sediment" role="toolbar" aria-label="Agent activity sediment">
        <span className="pool-sediment-bed" aria-hidden="true" />
        {sediment.map((chip) => (
          <button
            key={chip.id}
            type="button"
            className="pool-sediment-chip"
            data-kind={chip.kind}
            title={`${chip.kind === 'error' ? 'Turbulence' : 'Deposit'}: ${chip.label}${
              chip.target ? ` → ${LENS_NAMES[chip.target]}` : ''
            } · ${new Date(chip.at).toLocaleTimeString()}`}
            onClick={() => chip.target && setFocused(chip.target)}
            aria-label={`${chip.kind === 'error' ? 'Failed' : 'Completed'}: ${chip.label}`}
          />
        ))}
      </div>
    </div>
  );
}

export default PoolShell;
