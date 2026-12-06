                                                                                                                                                                                     
  
                                                                            
                                                                         
                                                                           
                                                                            
                                                                           
  
                                                                          
                                                                                 
                                                                        

import type { ReactNode } from 'react';
import type { CurrentPhase, LensId } from './activityBus';

export interface LiquidLensProps {
  id: LensId;
  label: string;
                                                          
  poeticName: string;
  focused: boolean;
  pinned: boolean;
                                                              
  targeted: boolean;
                                                                  
  phase: CurrentPhase;
  onFocus: (id: LensId) => void;
  onTogglePin: (id: LensId) => void;
                                                                             
  lensRef: (el: HTMLElement | null) => void;
  children: ReactNode;
}

export function LiquidLens({
  id,
  label,
  poeticName,
  focused,
  pinned,
  targeted,
  phase,
  onFocus,
  onTogglePin,
  lensRef,
  children,
}: LiquidLensProps) {
  return (
    <section
      ref={lensRef}
      id={`pool-lens-${id}`}
      className="pool-lens"
      data-lens={id}
      data-focused={focused ? 'true' : 'false'}
      data-pinned={pinned ? 'true' : 'false'}
      data-targeted={targeted ? 'true' : 'false'}
      data-phase={targeted ? phase : undefined}
      aria-label={`${poeticName} lens (${label})`}
    >
      {                                                                     
                                                                               }
      <span className="pool-lens-halo" aria-hidden="true" />
      <header className="pool-lens-rim">
        <button
          type="button"
          className="pool-lens-focus"
          onClick={() => onFocus(id)}
          aria-pressed={focused}
          title={focused ? `${poeticName} — focused` : `Draw the current to ${poeticName}`}
        >
          <span className="pool-lens-dot" aria-hidden="true" />
          <span className="pool-lens-name">{poeticName}</span>
          <span className="pool-lens-sub">{label}</span>
        </button>
        <button
          type="button"
          className="pool-lens-pin"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePin(id);
          }}
          aria-pressed={pinned}
          title={pinned ? `Unpin ${poeticName} (let it shrink)` : `Pin ${poeticName} (hold its breadth)`}
        >
          {pinned ? '◆' : '◇'}
        </button>
      </header>
      <div className="pool-lens-body" onFocusCapture={() => onFocus(id)}>
        {children}
      </div>
    </section>
  );
}

export default LiquidLens;
