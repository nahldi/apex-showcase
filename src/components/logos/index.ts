import type { ComponentType } from 'react';
import { ClaudeMark, type LogoMarkProps } from './ClaudeMark';
import { OpenAIMark } from './OpenAIMark';
import { GrokMark } from './GrokMark';
import { KimiMark } from './KimiMark';

export { ClaudeMark, OpenAIMark, GrokMark, KimiMark };
export type { LogoMarkProps };

   
                                                                   
                                                                                
                                                                                 
                                                                             
                                                           
   
export function providerMark(providerOrModel: string | undefined | null): ComponentType<LogoMarkProps> | null {
  const key = (providerOrModel || '').toLowerCase();
  if (!key) return null;
  if (/(claude|anthropic|sonnet|opus|haiku)/.test(key)) return ClaudeMark;
  if (/(openai|codex|gpt|o\d|chatgpt)/.test(key)) return OpenAIMark;
  if (/(grok|xai)/.test(key)) return GrokMark;
  if (/(kimi|moonshot)/.test(key)) return KimiMark;
  return null;
}
