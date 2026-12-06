import { memo } from 'react';
import { dayLabel } from '../../lib/messageTime';

                                                                            
                                                                   
                                                                           
const DayDivider = memo(function DayDivider({ ts }: { ts: number }) {
  const label = dayLabel(ts);
  if (!label) return null;
  return (
    <div role="separator" aria-label={label} className="flex items-center gap-3 px-1 my-4 select-none">
      <span className="flex-1 h-px bg-border-subtle" aria-hidden="true" />
      <span
        className="rounded-full bg-bg-elevated/60 px-2.5 py-0.5 text-[10px] tracking-wide text-text-tertiary"
        style={{ boxShadow: 'inset 0 1px 0 rgb(var(--text-primary-rgb) / 0.04), inset 0 0 0 1px var(--cd-hairline)' }}
      >
        {label}
      </span>
      <span className="flex-1 h-px bg-border-subtle" aria-hidden="true" />
    </div>
  );
});

export default DayDivider;
