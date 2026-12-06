import { HTMLAttributes, ReactNode } from 'react';
import { AlertTriangle } from 'lucide-react';
import { cn } from './cn';
import { Button } from './Button';

export interface ErrorStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
                                                 
  icon?: ReactNode;
                                                                        
  title: string;
                                                                   
  description?: string;
                                                               
  onRetry?: () => void;
                                                          
  retryLabel?: string;
                                                           
  action?: ReactNode;
  className?: string;
}

   
                                                                             
                                                      
  
                
                                     
                                                         
                        
       
   
export function ErrorState({
  icon,
  title,
  description,
  onRetry,
  retryLabel = 'Try again',
  action,
  className,
  ...rest
}: ErrorStateProps) {
  return (
    <div
      role="alert"
      className={cn('flex flex-col items-center justify-center text-center px-6 py-12 animate-fade-in', className)}
      {...rest}
    >
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-danger/15 text-danger ring-1 ring-danger/20 shadow-e1">
        {icon ?? <AlertTriangle size={20} />}
      </div>
      <h3 className="text-danger font-semibold text-[15px]">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-text-tertiary">{description}</p>
      )}
      {(onRetry || action) && (
        <div className="mt-4 flex items-center gap-2">
          {onRetry && (
            <Button variant="secondary" onClick={onRetry}>
              {retryLabel}
            </Button>
          )}
          {action}
        </div>
      )}
    </div>
  );
}
