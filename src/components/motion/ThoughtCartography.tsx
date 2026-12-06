import type { MotionPhase } from './motionState';
import { useMotionEnvironment } from './useMotionEnvironment';
import './motion.css';

export type LiquidGlassStatusProps = {
  phase: MotionPhase;
  compact?: boolean;
  paused?: boolean;
  staticFallback?: boolean;
  className?: string;
  eventKey?: string | number;
};

   
                                                                            
                                                                          
   
export function LiquidGlassStatus({
  phase,
  compact = false,
  paused = false,
  staticFallback = false,
  className = '',
  eventKey,
}: LiquidGlassStatusProps) {
  const phaseIsStatic = phase === 'idle' || phase === 'done' || phase === 'error' || phase === 'stopped';
  const env = useMotionEnvironment<HTMLSpanElement>({ observe: !staticFallback && !phaseIsStatic });
  const isStatic = staticFallback || phaseIsStatic || env.reduced;
  const isPaused = paused || env.paused;

  return (
    <span
      ref={env.ref}
      className={`liquid-glass-status ${compact ? 'liquid-glass-status-compact' : ''} ${className}`}
      data-motion-phase={phase}
      data-motion-paused={isPaused ? 'true' : 'false'}
      data-motion-reduced={env.reduced ? 'true' : 'false'}
      data-motion-static={isStatic ? 'true' : 'false'}
      data-motion-unfocused={env.unfocused ? 'true' : 'false'}
      data-motion-event={eventKey == null ? undefined : String(eventKey)}
      aria-hidden="true"
    />
  );
}

                                                                        
export const ThoughtCartography = LiquidGlassStatus;
