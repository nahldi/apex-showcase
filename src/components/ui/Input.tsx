import { CSSProperties, InputHTMLAttributes, forwardRef, ReactNode, useId } from 'react';
import { cn } from './cn';

                                                                              
                                                         
const WELL_STYLE: CSSProperties = { boxShadow: 'var(--cd-wellin)' };

export type InputSize = 'sm' | 'md' | 'lg';

export interface InputProps
  extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
                                                                    
  label?: ReactNode;
                                                                                       
  error?: string;
                                                                                   
  leftIcon?: ReactNode;
                                                                                    
  rightIcon?: ReactNode;
  size?: InputSize;
}

                                                                            
const SIZES: Record<InputSize, string> = {
  sm: 'h-7 text-xs rounded-md',
  md: 'h-9 text-[13px] rounded-md',
  lg: 'h-11 text-sm rounded-lg',
};

                                                                         
const PAD_X: Record<InputSize, string> = { sm: 'px-2.5', md: 'px-3', lg: 'px-3.5' };
const PAD_LEFT_ICON: Record<InputSize, string> = { sm: 'pl-7', md: 'pl-8', lg: 'pl-9' };
const PAD_RIGHT_ICON: Record<InputSize, string> = { sm: 'pr-7', md: 'pr-8', lg: 'pr-9' };
const ICON_INSET: Record<InputSize, string> = { sm: 'w-7', md: 'w-8', lg: 'w-9' };

   
                                                                     
                                                          
  
                                              
                                                                           
                                                                             
   
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  {
    label,
    error,
    leftIcon,
    rightIcon,
    size = 'md',
    id,
    className,
    disabled,
    style,
    ...rest
  },
  ref,
) {
  const reactId = useId();
  const inputId = id ?? reactId;
  const errorId = `${inputId}-error`;
  const hasError = Boolean(error);

  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="text-xs font-medium text-text-secondary select-none"
        >
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        {leftIcon && (
          <span
            className={cn(
              'pointer-events-none absolute left-0 inset-y-0 flex items-center justify-center text-text-tertiary',
              ICON_INSET[size],
            )}
            aria-hidden="true"
          >
            {leftIcon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? errorId : undefined}
                                                                                  
          style={{ ...WELL_STYLE, ...style }}
          className={cn(
                                                                                       
            'w-full bg-bg-input border border-transparent text-text-primary placeholder:text-text-muted',
            'transition-[box-shadow,color] duration-[var(--dur-fast)] ease-[var(--ease-out)]',
                                                            
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cd-acfocus)]',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            hasError && 'ring-2 ring-danger/70 focus-visible:ring-danger',
            SIZES[size],
            leftIcon ? PAD_LEFT_ICON[size] : PAD_X[size],
            rightIcon ? PAD_RIGHT_ICON[size] : PAD_X[size],
            className,
          )}
          {...rest}
        />
        {rightIcon && (
          <span
            className={cn(
              'pointer-events-none absolute right-0 inset-y-0 flex items-center justify-center text-text-tertiary',
              ICON_INSET[size],
            )}
            aria-hidden="true"
          >
            {rightIcon}
          </span>
        )}
      </div>
      {hasError && (
        <p id={errorId} className="text-2xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
});

Input.displayName = 'Input';
