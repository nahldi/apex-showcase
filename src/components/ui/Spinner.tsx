import { HTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from './cn';

export interface SpinnerProps extends Omit<HTMLAttributes<HTMLSpanElement>, 'children'> {
                                      
  size?: number;
                                                                                          
  label?: string;
  className?: string;
}

   
                                                                               
                                                                             
  
                
                                                         
                                         
   
export function Spinner({ size = 16, label, className, ...rest }: SpinnerProps) {
  const icon = (
    <Loader2
      size={size}
      className={cn('animate-spin text-accent motion-reduce:animate-none', !label && className)}
      aria-hidden="true"
    />
  );

  if (label) {
    return (
      <span role="status" className={cn('inline-flex items-center', className)} {...rest}>
        {icon}
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  return icon;
}
