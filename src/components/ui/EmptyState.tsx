import { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export interface EmptyStateProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
                                                                       
  icon?: ReactNode;
                                        
  title: string;
                                           
  description?: string;
                                                      
  action?: ReactNode;
  className?: string;
}

   
                                                                                    
                                         
  
                
                                 
                              
                                                 
                                                           
       
   
export function EmptyState({ icon, title, description, action, className, ...rest }: EmptyStateProps) {
  return (
    <div
      className={cn('flex flex-col items-center justify-center text-center px-6 py-12 animate-fade-in', className)}
      {...rest}
    >
      {icon && (
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-accent/10 text-accent ring-1 ring-accent/15 shadow-e1">
          {icon}
        </div>
      )}
      <h3 className="text-text-primary font-semibold text-[15px]">{title}</h3>
      {description && (
        <p className="mt-1 max-w-sm text-sm text-text-tertiary">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
