import type { ReactNode } from 'react';

export const PHONE_PREVIEW_WIDTH = 402;
export const PHONE_PREVIEW_HEIGHT = 874;

export interface PhoneFrameProps {
                                                                                 
  children: ReactNode;
  active: boolean;
}

   
                                        
  
                                                                             
                                                                             
                                                                           
                                                                               
                                      
   
export function PhoneFrame({ children, active }: PhoneFrameProps) {
  return (
    <div
      className={active
        ? 'absolute inset-0 flex items-start justify-center overflow-auto bg-bg-base p-3'
        : 'absolute inset-0 overflow-hidden'}
      data-mobile-layout-preview={active ? 'on' : 'off'}
      data-preview-width={PHONE_PREVIEW_WIDTH}
      data-preview-height={PHONE_PREVIEW_HEIGHT}
    >
      <div
        data-phone-frame-chrome
        className={active
          ? 'relative flex-none overflow-hidden rounded-xl border border-border bg-bg-panel shadow-e2'
          : 'absolute inset-0 overflow-hidden'}
      >
        <div
          data-phone-guest-surface
          data-preview-content-width={PHONE_PREVIEW_WIDTH}
          data-preview-content-height={PHONE_PREVIEW_HEIGHT}
          className={active ? 'relative overflow-hidden' : 'absolute inset-0 overflow-hidden'}
          style={active ? {
            width: PHONE_PREVIEW_WIDTH,
            height: PHONE_PREVIEW_HEIGHT,
          } : undefined}
        >
          {children}
        </div>
      </div>
      {active && (
        <div className="pointer-events-none fixed bottom-5 left-1/2 z-20 -translate-x-1/2 rounded-full border border-border bg-bg-overlay px-3 py-1 font-mono text-[10px] text-text-secondary shadow-e3">
          Mobile layout preview: 402x874, mobile Chromium UA, mouse input, host DPR, no touch or device-DPR emulation
        </div>
      )}
    </div>
  );
}
