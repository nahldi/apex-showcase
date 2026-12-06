import { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

                                                                              
                                                                               
                                                                           
                                                                          
                                                                                 
export interface PaneHeaderProps extends HTMLAttributes<HTMLDivElement> {
                                                             
  label: string;
                                                                                   
  detail?: string;
                                
  children?: ReactNode;
}

export function PaneHeader({ label, detail, children, className, ...rest }: PaneHeaderProps) {
  return (
    <div {...rest} className={cn('pane-header shrink-0', className)}>
      <span className="t-micro text-text-muted truncate">
        {label}
        {detail ? <span className="text-text-muted/70">{' · '}{detail}</span> : null}
      </span>
      {children != null && <span className="ml-auto flex items-center gap-1 shrink-0">{children}</span>}
    </div>
  );
}

PaneHeader.displayName = 'PaneHeader';
