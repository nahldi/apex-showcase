                                                                         
                                                                                
                                                                              
                                                                                 
                                           

import type { GrokMediaKind } from '../../lib/grokMedia';

export type GrokStudioTab = 'image' | 'video' | 'voice';

                                                                            
export interface GrokGalleryItem {
  id: string;
  kind: GrokMediaKind;
                                                                         
  path?: string;
                                               
  url?: string;
  mime?: string;
  name?: string;
                                                                                   
  prompt?: string;
  createdAt: number;
}

                                                                         
export interface GrokVoice {
  voice_id: string;
  name?: string;
  language?: string;
  gender?: string;
}
