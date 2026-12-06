import type { RefObject } from 'react';
import type { MotionPhase, MotionTargetKind } from './motionState';
import { LiquidGlassStatus } from './ThoughtCartography';

type LegacyTransitProps = {
  hostRef?: RefObject<HTMLElement | null>;
  phase: MotionPhase;
  eventKey?: string | number;
  targetKind?: MotionTargetKind;
  activeOwner?: boolean;
  sessionId?: string;
  allowGlobalShellTarget?: boolean;
};

                                                                       
export function EmberTransit(_props: LegacyTransitProps) {
  return null;
}

                                                                                   
export function EmberMiniature({ phase, className = '' }: { phase: MotionPhase; className?: string }) {
  return <LiquidGlassStatus compact phase={phase} className={className} />;
}
