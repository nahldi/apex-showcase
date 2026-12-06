import { InputHTMLAttributes, forwardRef, ReactNode, useId } from 'react';
import { Check } from 'lucide-react';
import { cn } from './cn';

export interface CheckboxProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
                                                                       
  label?: ReactNode;
}

   
                                                                      
                                                                            
                                                                               
  
                                                    
                                                                                              
   
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox({ label, id, className, disabled, ...rest }, ref) {
    const reactId = useId();
    const boxId = id ?? reactId;

    return (
      <label
        htmlFor={boxId}
        className={cn(
          'inline-flex items-center gap-2 select-none',
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        )}
      >
        <span className="relative inline-flex">
          <input
            ref={ref}
            id={boxId}
            type="checkbox"
            disabled={disabled}
            className="peer sr-only"
            {...rest}
          />
          <span
            aria-hidden="true"
                                                                                  
                                                            
            style={{ boxShadow: 'var(--cd-wellin)' }}
            className={cn(
              'flex h-4 w-4 items-center justify-center rounded-xs border border-transparent bg-bg-input',
              'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
              'peer-hover:border-accent',
              'peer-checked:border-transparent peer-checked:bg-accent peer-checked:text-accent-foreground',
              'peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--cd-acfocus)]',
              'peer-checked:[&>svg]:opacity-100',
            )}
          >
            <Check
              size={12}
              strokeWidth={3}
              className="opacity-0 transition-opacity duration-[var(--dur-fast)]"
              aria-hidden="true"
            />
          </span>
        </span>
        {label && (
          <span className="text-[13px] text-text-secondary">{label}</span>
        )}
      </label>
    );
  },
);

Checkbox.displayName = 'Checkbox';
