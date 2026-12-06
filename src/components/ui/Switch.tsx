import { KeyboardEvent, useId } from 'react';
import { cn } from './cn';

export interface SwitchProps {
                                 
  checked: boolean;
                                                         
  onCheckedChange: (value: boolean) => void;
                                                                             
  label?: string;
  disabled?: boolean;
  id?: string;
                                                                               
  'aria-label'?: string;
}

   
                                                                               
                                                                            
  
                                                                          
                                                                               
   
export function Switch({
  checked,
  onCheckedChange,
  label,
  disabled = false,
  id,
  'aria-label': ariaLabel,
}: SwitchProps) {
  const reactId = useId();
  const switchId = id ?? reactId;
  const labelId = label ? `${switchId}-label` : undefined;

  const toggle = () => {
    if (!disabled) onCheckedChange(!checked);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault();
      toggle();
    }
  };

  return (
    <div className="inline-flex items-center gap-2.5">
      <button
        type="button"
        role="switch"
        id={switchId}
        aria-checked={checked}
        aria-label={!label ? ariaLabel : undefined}
        aria-labelledby={labelId}
        disabled={disabled}
        onClick={toggle}
        onKeyDown={onKeyDown}
                                                                                 
                                                                               
        style={
          checked
            ? { backgroundImage: 'var(--cd-acgrad)', boxShadow: 'var(--cd-acsh)' }
            : { boxShadow: 'var(--cd-wellin)' }
        }
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-transparent',
          'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)] cursor-pointer',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cd-acfocus)]',
          'disabled:opacity-50 disabled:cursor-not-allowed',
          checked ? '' : 'bg-bg-input',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'pointer-events-none inline-block h-3.5 w-3.5 rounded-full bg-white shadow-e1',
            'transition-transform duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            checked ? 'translate-x-[18px]' : 'translate-x-0.5',
          )}
        />
      </button>
      {label && (
        <label
          id={labelId}
          htmlFor={switchId}
          className={cn(
            'text-[13px] text-text-secondary select-none',
            disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
          )}
        >
          {label}
        </label>
      )}
    </div>
  );
}
