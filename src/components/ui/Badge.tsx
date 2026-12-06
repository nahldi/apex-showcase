import { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export type BadgeVariant = 'neutral' | 'accent' | 'success' | 'warn' | 'danger';

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
                                                                        
  variant?: BadgeVariant;
  children: ReactNode;
  className?: string;
}

                                                                              
                                                                             
                                                                               
                                                     
const VARIANTS: Record<BadgeVariant, string> = {
  neutral: 'bg-bg-overlay text-text-tertiary shadow-[inset_0_0_0_1px_var(--cd-hairline)]',
  accent: 'bg-accent/15 text-accent shadow-[inset_0_0_0_1px_var(--cd-acring)]',
  success: 'bg-success/15 text-success shadow-[inset_0_0_0_1px_rgb(var(--success-rgb)/0.28)]',
  warn: 'bg-warn/15 text-warn shadow-[inset_0_0_0_1px_rgb(var(--warn-rgb)/0.28)]',
  danger: 'bg-danger/15 text-danger shadow-[inset_0_0_0_1px_var(--cd-stopring)]',
};

   
                                                       
  
                                            
                                       
                         
   
export function Badge({ variant = 'neutral', children, className, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-0.5 text-2xs font-medium whitespace-nowrap select-none',
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {children}
    </span>
  );
}
