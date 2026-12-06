                                                                                      
  
                                                                                        
                                                                                    
                                                                                       
                                                                                         
                                                                                   
  
                                                                                    
                                                                           
  
                                                                                      
                                                                                             
                                                                                          
                                                                    
  
                                                                                        
                                                                                          
                                                                                           
  
                                                                                        
                                                                                               

import { grokVoicesOrdered, grokVoiceLabel } from './grokVoices';
import { providerForModel } from './models';

                                                                                           
export type TtsEngine = 'grok' | 'system';

                                                                                     
export interface VoiceOption {
  id: string;
  label: string;
  engine: TtsEngine;
  description?: string;
}

                                                                                    
export interface VoiceGroup {
  engine: TtsEngine;
  label: string;
                                                                                    
  available: boolean;
  voices: VoiceOption[];
}

                                                 
const ENGINE_GROUP_LABEL: Record<TtsEngine, string> = {
  grok: 'Grok voices',
  system: 'System voices',
};

                                                                                   
export function grokVoiceOptions(): VoiceOption[] {
  return grokVoicesOrdered().map((v) => ({
    id: v.voice_id,
    label: grokVoiceLabel(v),
    engine: 'grok' as const,
    description: 'xAI neural voice (via Grok synthesize_speech)',
  }));
}

   
                                                                                          
                                                                                           
  
                                                                                          
                                                                                     
                                                            
   
export function systemVoices(): VoiceOption[] {
  const synth =
    typeof globalThis !== 'undefined'
      ? (globalThis as { speechSynthesis?: SpeechSynthesis }).speechSynthesis
      : undefined;
  if (!synth || typeof synth.getVoices !== 'function') return [];
  let voices: SpeechSynthesisVoice[] = [];
  try {
    voices = synth.getVoices() || [];
  } catch {
    return [];
  }
  return voices.map((v) => {
    const bits = [v.lang, v.default ? 'default' : ''].filter(Boolean).join(', ');
    return {
                                                                                      
      id: v.name,
      label: bits ? `${v.name} (${bits})` : v.name,
      engine: 'system' as const,
      description: v.localService ? 'On-device OS voice' : 'OS / network voice',
    };
  });
}

   
                                                        
  
                                                                                        
                                                                                    
                                                                                          
                                                                                            
                            
                                                                                              
                                                                                              
                                                                                            
                                                                                             
                                                      
   
export function voicesForSession(model: string | undefined, grokReady: boolean): VoiceGroup[] {
                                                                                 
  void providerForModel(model);

  const grokGroup: VoiceGroup = {
    engine: 'grok',
    label: ENGINE_GROUP_LABEL.grok,
    available: grokReady,
    voices: grokVoiceOptions(),
  };

  const systemGroup: VoiceGroup = {
    engine: 'system',
    label: ENGINE_GROUP_LABEL.system,
    available: true,
    voices: systemVoices(),
  };

                                                                                      
  return grokReady ? [grokGroup, systemGroup] : [systemGroup, grokGroup];
}

   
                                                                                           
                                                                                            
                                                                                            
                                                                                          
                                                                                          
                           
   
export function resolveVoice(
  voiceId: string | undefined,
  groups: VoiceGroup[],
): { engine: TtsEngine; voice: VoiceOption | null } {
  if (voiceId) {
    for (const g of groups) {
      const hit = g.voices.find((v) => v.id === voiceId);
      if (hit) return { engine: hit.engine, voice: hit };
    }
  }
  const fallback = groups.find((g) => g.available) || groups[0];
  return { engine: fallback ? fallback.engine : 'system', voice: null };
}
