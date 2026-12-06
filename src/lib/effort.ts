import type { Effort, AIProvider } from '../types';
import { providerForModel } from './models';

                                                                            
                                                                         
export interface EffortLevel {
  id: Effort;
  name: string;
                                                                               
                                                                       
  short?: string;
  desc: string;
  tier: 'normal' | 'max' | 'ultra' | 'ascend';
}

                                                                             
                                                                             
                                                                          
                                                                              
                                                                                     
                                                                                        
const CLAUDE_LEVELS: EffortLevel[] = [
  { id: 'low', name: 'Low', desc: 'Fast, light reasoning', tier: 'normal' },
  { id: 'medium', name: 'Medium', desc: 'Balanced reasoning', tier: 'normal' },
  { id: 'high', name: 'High', desc: 'Deeper reasoning', tier: 'normal' },
                                                                                
                                                                                 
  { id: 'xhigh', name: 'Extra', short: 'Extra', desc: 'Extra-deep reasoning · above High, below Max', tier: 'normal' },
  { id: 'max', name: 'Max', desc: 'Full extended thinking · very high round budget', tier: 'max' },
  { id: 'ultracode', name: 'Ultracode', short: 'Ultra', desc: 'Team mode: a lead agent plans and hands independent pieces to a 10-agent team working at once (2 Fable + 2 GPT-5.6 + 4 Grok + 2 Kimi) · unlimited rounds', tier: 'ultra' },
];

                                                                              
                                                                            
                                                                          
                                                                         
                                                                              
const OPENAI_LEVELS: EffortLevel[] = [
  { id: 'low', name: 'Low', desc: 'Light reasoning', tier: 'normal' },
  { id: 'medium', name: 'Medium', desc: 'Balanced reasoning', tier: 'normal' },
  { id: 'high', name: 'High', desc: 'Deeper reasoning', tier: 'normal' },
  { id: 'xhigh', name: 'X-High', desc: 'Maximum reasoning effort', tier: 'max' },
  { id: 'ascend', name: 'Ascend', short: 'Asc', desc: 'CEO orchestrator · xhigh · delegates by default · 10 workers (2 Fable + 2 GPT-5.6 + 4 Grok + 2 Kimi) · GPT-5.6 Sol/Opus 5 floor', tier: 'ascend' },
];

                                                                       
                                                                      
                                                                               
                                                                             
const XAI_LEVELS: EffortLevel[] = [
  { id: 'low', name: 'Low', desc: 'Fast reasoning for simple edits and tool calls', tier: 'normal' },
  { id: 'medium', name: 'Medium', desc: 'Balanced reasoning for multi-step editing', tier: 'normal' },
  { id: 'high', name: 'High', desc: 'Deep reasoning for difficult coding work', tier: 'max' },
];

                                                                             
                                                                                 
                                                                                
const MOONSHOT_LEVELS: EffortLevel[] = [
  { id: 'low', name: 'Low', desc: 'Fast response with thinking disabled', tier: 'normal' },
  { id: 'medium', name: 'Medium', desc: 'Balanced reasoning with thinking enabled', tier: 'normal' },
  { id: 'high', name: 'High', desc: 'Deep reasoning with thinking enabled', tier: 'normal' },
  { id: 'xhigh', name: 'X-High', desc: 'Maximum Kimi reasoning with thinking enabled', tier: 'max' },
  { id: 'ultracode', name: 'Ultracode', short: 'Ultra', desc: 'CEO orchestrator with Kimi thinking enabled', tier: 'ultra' },
];

                                                                            
const SCALE: Record<Effort, number> = {
  fast: 0,
  minimal: 0,
  low: 1,
  medium: 2,
  high: 3,
  xhigh: 4,
  ascend: 5,
  ascended: 5,
  max: 6,
  ultracode: 7,
};

                                                                          
export function normalizeEffortAlias(effort: Effort | string | undefined | null): Effort | undefined {
  const raw = String(effort || '').trim().toLowerCase();
  if (!raw) return undefined;
  if (raw === 'ascended') return 'ascend';
  return raw as Effort;
}

                                                                              
                                     
export function effortLevelsForProvider(provider: AIProvider): EffortLevel[] {
  if (provider === 'openai') return OPENAI_LEVELS;
  if (provider === 'xai') return XAI_LEVELS;
  if (provider === 'moonshot') return MOONSHOT_LEVELS;
  return CLAUDE_LEVELS;
}

                                                                 
export function effortLevelsForModel(model: string | undefined | null): EffortLevel[] {
  return effortLevelsForProvider(providerForModel(model));
}

                                                                               
                                                                    
export function normalizeEffortForProvider(effort: Effort | undefined, provider: AIProvider): Effort {
  effort = normalizeEffortAlias(effort);
  const levels = effortLevelsForProvider(provider);
  if (effort && levels.some((l) => l.id === effort)) return effort;
  const want = SCALE[effort || 'high'] ?? 3;
  let best = levels[0];
  let bestDist = Infinity;
  for (const l of levels) {
    const d = Math.abs(SCALE[l.id] - want);
    if (d < bestDist) {
      bestDist = d;
      best = l;
    }
  }
  return best.id;
}

export function normalizeEffortForModel(effort: Effort | undefined, model: string | undefined | null): Effort {
  return normalizeEffortForProvider(effort, providerForModel(model));
}

                                                                           
export function effortLevel(effort: Effort | undefined, provider: AIProvider): EffortLevel {
  const levels = effortLevelsForProvider(provider);
  const norm = normalizeEffortForProvider(effort, provider);
  return levels.find((l) => l.id === norm) || levels[0];
}

                                                                     
export function effortLabel(effort: Effort | undefined, provider: AIProvider): string {
  return effortLevel(effort, provider).name;
}

                                                                         
                                                                           
                                                                            
                                                                         
                                                                             
                        
export function thinkAccentFamily(model: string | undefined | null): 'claude' | 'codex' {
  return providerForModel(model) === 'openai' ? 'codex' : 'claude';
}

                                                                                
                                                                           
export function effortLadderLabel(model: string | undefined | null): 'Claude' | 'Codex' | 'Grok' | 'Kimi' {
  const provider = providerForModel(model);
  if (provider === 'openai') return 'Codex';
  if (provider === 'xai') return 'Grok';
  if (provider === 'moonshot') return 'Kimi';
  return 'Claude';
}
