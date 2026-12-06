import type { ReactNode } from 'react';
import type { ProofState } from './motionState';

export function ProofPress({
  state,
  children,
  className = '',
}: {
  state: ProofState;
  children: ReactNode;
  className?: string;
  staticFallback?: boolean;
  live?: boolean;
  eventKey?: string | number;
}) {
  return (
    <div className={className || undefined} data-proof-state={state}>
      {children}
    </div>
  );
}
