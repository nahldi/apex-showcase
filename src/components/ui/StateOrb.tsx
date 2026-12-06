import { HTMLAttributes } from 'react';
import { cn } from './cn';

                                                                           
                                                                               
                                                                               
                                                                  
export type OrbState = 'idle' | 'listening' | 'thinking' | 'working' | 'searching' | 'blocked';

export interface StateOrbProps extends HTMLAttributes<HTMLSpanElement> {
  state?: OrbState;
                                                                                      
  size?: 'xs' | 'sm' | 'lg';
                                                                           
                                                            
  label?: string;
}

export function StateOrb({ state = 'idle', size = 'sm', label, className, ...rest }: StateOrbProps) {
  const orb = (
    <span
      aria-hidden="true"
      data-state={state}
      className={cn('orb', size === 'lg' && 'orb-lg', size === 'xs' && 'orb-xs', !label && className)}
      {...(label ? {} : rest)}
    />
  );
  if (!label) return orb;
  return (
    <span {...rest} className={cn('orb-pill t-meta text-text-secondary', className)}>
      {orb}
      <span className="normal-case tracking-normal">{label}</span>
    </span>
  );
}

StateOrb.displayName = 'StateOrb';
