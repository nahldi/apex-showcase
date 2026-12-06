import { TextareaHTMLAttributes, forwardRef, ReactNode, useId } from 'react';
import { cn } from './cn';

export interface TextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
                                                                       
  label?: ReactNode;
                                                                                       
  error?: string;
}

   
                                                                                 
                                                                     
  
                                                        
                                                       
   
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ label, error, id, className, disabled, ...rest }, ref) {
    const reactId = useId();
    const fieldId = id ?? reactId;
    const errorId = `${fieldId}-error`;
    const hasError = Boolean(error);

    return (
      <div className="flex flex-col gap-1.5">
        {label && (
          <label
            htmlFor={fieldId}
            className="text-xs font-medium text-text-secondary select-none"
          >
            {label}
          </label>
        )}
        <textarea
          ref={ref}
          id={fieldId}
          disabled={disabled}
          aria-invalid={hasError || undefined}
          aria-describedby={hasError ? errorId : undefined}
          className={cn(
            'w-full min-h-[80px] resize-y px-3 py-2 text-[13px] rounded-md',
            'bg-bg-input border text-text-primary placeholder:text-text-muted',
            'transition-colors duration-[var(--dur-fast)] ease-[var(--ease-out)]',
            'focus-visible:outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/70',
            'disabled:opacity-50 disabled:cursor-not-allowed disabled:resize-none',
            hasError
              ? 'border-danger focus-visible:border-danger'
              : 'border-border',
            className,
          )}
          {...rest}
        />
        {hasError && (
          <p id={errorId} className="text-2xs text-danger">
            {error}
          </p>
        )}
      </div>
    );
  },
);

Textarea.displayName = 'Textarea';
