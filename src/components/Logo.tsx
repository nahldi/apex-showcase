interface Props {
  size?: number;
  className?: string;
}

   
                                                                      
                                                                                
                                                                        
                                                                          
                                                                                
   
export function Logo({ size = 16, className = '' }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Apex"
    >
      <defs>
        <linearGradient id="cab-grad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--accent, #cc785c)" />
          <stop offset="100%" stopColor="var(--accent-hover, #d68a72)" />
        </linearGradient>
        {                                                                               }
        <mask id="cab-plus" maskUnits="userSpaceOnUse" x="0" y="0" width="512" height="512">
          <rect width="512" height="512" fill="#fff" />
          <path
            d="M244 203 H268 L274 209 V244 H309 L315 250 V262 L309 268 H274 V303 L268 309 H244 L238 303 V268 H203 L197 262 V250 L203 244 H238 V209 Z"
            fill="#000"
          />
        </mask>
      </defs>

      {                                                                                      }
      <rect x="0" y="0" width="24" height="24" rx="6.5" fill="url(#cab-grad)" />
      <rect x="0.5" y="0.5" width="23" height="23" rx="6" fill="none" stroke="#ffffff" strokeOpacity="0.12" />

      {                                                                       }
      <g transform="translate(4 4) scale(0.03125)" mask="url(#cab-plus)">
        {                                              }
        <path d="M256 38 L293 204 L256 251 L219 204 Z" fill="#1a120e" opacity="0.9" />
        <path d="M256 61 L287 210 L256 251 L225 210 Z" fill="#1a120e" opacity="0.9" transform="rotate(90 256 256)" />
        <path d="M256 61 L287 210 L256 251 L225 210 Z" fill="#1a120e" opacity="0.9" transform="rotate(180 256 256)" />
        <path d="M256 61 L287 210 L256 251 L225 210 Z" fill="#1a120e" opacity="0.9" transform="rotate(270 256 256)" />
        <path d="M256 77 L282 209 L256 246 L230 209 Z" fill="#1a120e" opacity="0.9" transform="rotate(45 256 256)" />
        <path d="M256 77 L282 209 L256 246 L230 209 Z" fill="#1a120e" opacity="0.9" transform="rotate(135 256 256)" />
        <path d="M256 77 L282 209 L256 246 L230 209 Z" fill="#1a120e" opacity="0.9" transform="rotate(225 256 256)" />
        <path d="M256 77 L282 209 L256 246 L230 209 Z" fill="#1a120e" opacity="0.9" transform="rotate(315 256 256)" />
        {                          }
        <path d="M256 151 L319 177 L361 237 L335 319 L256 361 L177 335 L151 256 L177 177 Z" fill="#1a120e" opacity="0.9" />
      </g>
    </svg>
  );
}
