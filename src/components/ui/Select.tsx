import { SelectHTMLAttributes, forwardRef, ReactNode, useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from './cn';

export type SelectSize = 'sm' | 'md' | 'lg';

export interface SelectProps
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> {
                                                                     
  label?: ReactNode;
                                                                                       
  error?: string;
  size?: SelectSize;
                               
  children?: ReactNode;
}

                                                                                 
const SIZES: Record<SelectSize, string> = {
  sm: 'h-7 text-xs rounded-md pl-2.5 pr-7',
  md: 'h-9 text-[13px] rounded-md pl-3 pr-8',
  lg: 'h-11 text-sm rounded-lg pl-3.5 pr-9',
};

const CHEVRON: Record<SelectSize, number> = { sm: 13, md: 15, lg: 16 };

   
                                                                                  
                                                                    
  
                                               
                                         
                                           
              
   
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, size = 'md', id, className, disabled, children, ...rest },
  ref,
) {
  const reactId = useId();
  const selectId = id ?? reactId;
  const errorId = `${selectId}-error`;
  const hasError = Boolean(error);

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={selectId}
          className="text-xs font-medium text-text-secondary select-none"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <select
          ref={ref}
          id={selectId}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? errorId : undefined}
          className={cn(
                                                                                 
                                                                             
            'w-full appearance-none bg-bg-overlay border border-transparent text-text-secondary font-medium cursor-pointer',
            'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            'hover:bg-bg-hover hover:text-text-primary',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cd-acfocus)]',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            hasError && 'ring-2 ring-danger/70 focus-visible:ring-danger',
            SIZES[size],
            className,
          )}
          {...rest}
        >
          {children}
        </select>
        <ChevronDown
          size={CHEVRON[size]}
          className="pointer-events-none absolute right-2.5 text-text-tertiary"
          aria-hidden="true"
        />
      </div>
      {hasError && (
        <p id={errorId} className="text-2xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
});

Select.displayName = 'Select';
