import { useEffect, useRef, useState } from 'react';
import { motionAriaLabel, type MotionPhase } from './motionState';

export function MotionPhaseLiveRegion({ phase, active }: { phase: MotionPhase; active: boolean }) {
  const [announcement, setAnnouncement] = useState('');
  const previousPhase = useRef<MotionPhase>('idle');
  const wasActive = useRef(false);

  useEffect(() => {
    const shouldAnnounce = active || wasActive.current;
    wasActive.current = active;
    if (!shouldAnnounce || phase === previousPhase.current) return;
    previousPhase.current = phase;
    setAnnouncement(motionAriaLabel(phase));
  }, [active, phase]);

  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-motion-live-region="true">
      {announcement}
    </div>
  );
}
