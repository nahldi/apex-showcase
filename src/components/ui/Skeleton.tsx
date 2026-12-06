import { HTMLAttributes } from 'react';
import { cn } from './cn';

export interface SkeletonProps extends HTMLAttributes<HTMLDivElement> {
                                                                                               
  rounded?: string;
  className?: string;
}

   
                                                                             
                                                                                 
                                   
  
                                      
                                                            
                                
                                         
                                         
           
   
export function Skeleton({ rounded = 'rounded-md', className, ...rest }: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'bg-bg-elevated animate-pulse-soft motion-reduce:animate-none',
        rounded,
        className,
      )}
      {...rest}
    />
  );
}
