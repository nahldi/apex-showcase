import { ButtonHTMLAttributes, CSSProperties, forwardRef, ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { cn, focusRing } from './cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
                                                                                           
  variant?: ButtonVariant;
  size?: ButtonSize;
                                                                 
  loading?: boolean;
                                             
  fullWidth?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

                                                                                    
                                                                                  
                                                                                      
                                                                                 
                                                                           
  
                                                                                  
                                                                                 
                                                                                
                                                                                  
                                                                                   
const VARIANTS: Record<ButtonVariant, string> = {
                                                                              
                                                                              
                                                                               
                                                                          
  primary:
    'text-accent-foreground border border-transparent shadow-[inset_0_1px_0_rgba(255,255,255,0.18)] hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.26)] hover:-translate-y-px active:translate-y-0',
  secondary:
    'bg-bg-elevated text-text-secondary border border-transparent shadow-[inset_0_0_0_1px_var(--cd-hairline),inset_0_1px_0_var(--cd-edge2)] hover:bg-bg-overlay hover:text-text-primary hover:-translate-y-px active:translate-y-0',
  ghost:
    'bg-transparent text-text-secondary border border-transparent hover:bg-bg-hover hover:text-text-primary',
  danger:
    'text-danger border border-transparent shadow-[inset_0_0_0_1px_var(--cd-stopring)] hover:-translate-y-px active:translate-y-0',
};

                                                                              
const VARIANT_STYLE: Partial<Record<ButtonVariant, CSSProperties>> = {
  primary: { backgroundImage: 'var(--cd-acgrad)' },
  danger: { background: 'var(--cd-stopsoft)' },
};

                                                                                
                                                                           
                                                                           
                              
const SIZES: Record<ButtonSize, string> = {
  sm: 'h-7 px-3 text-xs gap-1.5 rounded-full',
  md: 'h-9 px-4 text-[13px] gap-2 rounded-full',
  lg: 'h-11 px-5 text-sm gap-2 rounded-full',
};

const ICON_SIZE: Record<ButtonSize, number> = { sm: 13, md: 15, lg: 16 };

const BASE =
  'inline-flex items-center justify-center font-semibold whitespace-nowrap select-none ' +
                                                                                
                                                                            
  'transition-[color,background-color,border-color,box-shadow,transform] ' +
  'duration-[var(--dur-fast)] ease-[var(--ease-out)] ' +
  'active:scale-[0.97] motion-reduce:active:scale-100 ' +
  'disabled:opacity-50 disabled:cursor-not-allowed';

   
                                                                                
                                                                              
                                                                                      
   
export function buttonClasses(opts?: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}): string {
  const { variant = 'secondary', size = 'md', fullWidth, className } = opts || {};
  return cn(BASE, focusRing, SIZES[size], VARIANTS[variant], fullWidth && 'w-full', className);
}

   
                                                                 
                                                                      
  
                                                           
                                                                                 
                                                                
  
                                                                                   
                                                                              
   
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    loading = false,
    fullWidth = false,
    leftIcon,
    rightIcon,
    disabled,
    className,
    children,
    type = 'button',
    style,
    ...rest
  },
  ref,
) {
  const isDisabled = disabled || loading;
  const variantStyle = VARIANT_STYLE[variant];
  return (
                                                                         
                                                                
    <button
      {...rest}
      ref={ref}
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
                                                                               
      style={variantStyle ? { ...variantStyle, ...style } : style}
      className={cn(BASE, focusRing, SIZES[size], VARIANTS[variant], fullWidth && 'w-full', className)}
    >
      {loading ? (
        <Loader2 size={ICON_SIZE[size]} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
      ) : (
        leftIcon != null && <span aria-hidden="true" className="inline-flex shrink-0">{leftIcon}</span>
      )}
      {children}
      {!loading && rightIcon != null && (
        <span aria-hidden="true" className="inline-flex shrink-0">{rightIcon}</span>
      )}
    </button>
  );
});

Button.displayName = 'Button';
