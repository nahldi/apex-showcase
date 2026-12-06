import type { AIProvider, Model } from '../types';

export const PROVIDER_ORDER: AIProvider[] = ['claude', 'openai', 'xai', 'bedrock', 'vertex', 'moonshot', 'local'];

                                                                              
                                                                            
                              
export const CLAUDE_MODELS: Model[] = [
  {
    id: 'claude-opus-5',
    name: 'Opus 5',
    desc: 'Apex default for coding, agents, and complex work',
    provider: 'claude',
    contextWindow: 1_000_000,
    supportsReasoning: true,
    supportsFast: true,
    source: 'static',
  },
  {
    id: 'claude-fable-5',
    name: 'Fable 5',
    desc: 'Most powerful, new tier above Opus',
    provider: 'claude',
    contextWindow: 1_000_000,
    supportsReasoning: true,
    source: 'static',
  },
  {
    id: 'claude-opus-4-8',
    name: 'Opus 4.8',
    desc: 'Previous Opus, kept for compatibility',
    provider: 'claude',
    contextWindow: 1_000_000,
    supportsReasoning: true,
    supportsFast: true,
    source: 'static',
  },
  {
    id: 'claude-sonnet-5',
    name: 'Sonnet 5',
    desc: 'Best speed + intelligence',
    provider: 'claude',
    contextWindow: 1_000_000,
    supportsReasoning: true,
    source: 'static',
  },
  {
    id: 'claude-sonnet-4-6',
    name: 'Sonnet 4.6',
    desc: 'Previous Sonnet',
    provider: 'claude',
    contextWindow: 1_000_000,
    supportsReasoning: true,
    source: 'static',
  },
  {
    id: 'claude-haiku-4-5',
    name: 'Haiku 4.5',
    desc: 'Fastest, near-frontier',
    provider: 'claude',
    contextWindow: 200_000,
    supportsReasoning: false,
    source: 'static',
  },
  {
    id: 'claude-opus-4-7',
    name: 'Opus 4.7',
    desc: 'Previous flagship',
    provider: 'claude',
    contextWindow: 1_000_000,
    supportsReasoning: true,
    source: 'static',
  },
  {
    id: 'claude-sonnet-4-5',
    name: 'Sonnet 4.5',
    desc: 'Stable',
    provider: 'claude',
    contextWindow: 200_000,
    supportsReasoning: false,
    source: 'static',
  },
];

                                                                      
                                                                     
                                                                       




export const OPENAI_FALLBACK_MODELS: Model[] = [
  {
    id: 'gpt-5.6-sol',
    name: 'GPT-5.6 Sol',
    desc: 'Latest frontier agentic coding model',
    provider: 'openai',
    contextWindow: 258_400,
    supportsReasoning: true,
    source: 'fallback',
  },
  {
    id: 'gpt-5.6-terra',
    name: 'GPT-5.6 Terra',
    desc: 'Balanced agentic coding model for everyday work',
    provider: 'openai',
    contextWindow: 258_400,
    supportsReasoning: true,
    source: 'fallback',
  },
  {
    id: 'gpt-5.6-luna',
    name: 'GPT-5.6 Luna',
    desc: 'Fast and affordable agentic coding model',
    provider: 'openai',
    contextWindow: 258_400,
    supportsReasoning: true,
    source: 'fallback',
  },
  {
    id: 'gpt-5.5',
    name: 'GPT-5.5',
    desc: 'Previous-generation model for complex coding and research',
    provider: 'openai',
    contextWindow: 258_400,
    supportsReasoning: true,
    source: 'fallback',
  },
  {
    id: 'gpt-5.4',
    name: 'GPT-5.4',
    desc: 'Strong model for everyday coding',
    provider: 'openai',
    contextWindow: 258_400,
    supportsReasoning: true,
    source: 'fallback',
  },
  {
    id: 'gpt-5.4-mini',
    name: 'GPT-5.4 Mini',
    desc: 'Small, fast, cost-efficient model for simpler tasks',
    provider: 'openai',
    contextWindow: 258_400,
    supportsReasoning: true,
    source: 'fallback',
  },
  {
    id: 'gpt-5.3-codex-spark',
    name: 'GPT-5.3 Codex Spark',
    desc: 'Ultra-fast coding model',
    provider: 'openai',
    contextWindow: 258_400,
    supportsReasoning: true,
    source: 'fallback',
  },
];

                                                                              
                                                                              
                                                                                 
export const XAI_MODELS: Model[] = [
  {
    id: 'grok-4.3',
    name: 'Grok 4.3',
    desc: 'Verified xAI fallback with long-context tool calling',
    provider: 'xai',
    contextWindow: 1_000_000,
    supportsReasoning: true,
    source: 'static',
  },
];

                                                                              
                                                                               
export const MOONSHOT_MODELS: Model[] = [
  {
    id: 'kimi-k3',
    name: 'Kimi K3',
    desc: 'Moonshot flagship for coding, knowledge, vision, and agentic work',
    provider: 'moonshot',
    contextWindow: 1_000_000,
    supportsReasoning: true,
    supportsVision: true,
    source: 'static',
  },
  {
    id: 'kimi-k2.7-code',
    name: 'Kimi K2.7 Code',
    desc: 'Dedicated Moonshot coding model',
    provider: 'moonshot',
    contextWindow: 256_000,
    supportsReasoning: true,
    supportsVision: false,
    source: 'static',
  },
  {
    id: 'kimi-k2.7-code-highspeed',
    name: 'Kimi K2.7 Code Highspeed',
    desc: 'High-speed Moonshot coding model',
    provider: 'moonshot',
    contextWindow: 256_000,
    supportsReasoning: true,
    supportsVision: false,
    source: 'static',
  },
  {
    id: 'kimi-k2.6',
    name: 'Kimi K2.6',
    desc: 'Moonshot vision, thinking, and agent model',
    provider: 'moonshot',
    contextWindow: 256_000,
    supportsReasoning: true,
    supportsVision: true,
    source: 'static',
  },
];

                                                                          
                                                                            
export const DEFAULT_MODEL_IDS = {
  claude: 'claude-opus-5',
  openai: 'gpt-5.6-sol',
  xai: 'grok-4.3',
  moonshot: 'kimi-k3',
} as const;

export function defaultModelForProvider(provider?: AIProvider | null): string | undefined {
  if (provider === 'claude' || provider === 'openai' || provider === 'xai' || provider === 'moonshot') {
    return DEFAULT_MODEL_IDS[provider];
  }
  return undefined;
}

                                                                               
                                                                                 
                                                                             
                                                                            
export const RETIRED_MODEL_REMAP: Record<string, string> = {
  'gpt-5.5-pro': 'gpt-5.5',
  'gpt-5.4-pro': 'gpt-5.4',
  'gpt-5.4-nano': 'gpt-5.4-mini',
  'gpt-5.3-codex': 'gpt-5.3-codex-spark',
  'codex-mini-latest': 'gpt-5.6-sol',
  'chatgpt-5.4-latest': 'gpt-5.6-sol',
};

                                                                                 
                                                    
export function migrateModelId(id?: string | null): string {
  const m = id || '';
  return RETIRED_MODEL_REMAP[m] || m;
}


                                                                               
                                                                           
                                                                             
                                                          
export const LOCAL_MODELS: Model[] = [
  {
    id: 'local-qwen3.8-27b-abliterated',
    name: 'Qwen3.8 27B (local)',
    desc: 'Runs on your hardware, no subscription usage',
    provider: 'local',
    contextWindow: 262_144,
    supportsReasoning: true,
    supportsVision: true,
    source: 'static',
  },
];

export const MODEL_CATALOG: Model[] = [...CLAUDE_MODELS, ...OPENAI_FALLBACK_MODELS, ...XAI_MODELS, ...MOONSHOT_MODELS, ...LOCAL_MODELS];

                                                                          
                                                                        
                                                                            
export const FRONTIER_MODEL_IDS: ReadonlySet<string> = new Set([
  'claude-opus-5',
  'claude-fable-5',
  'claude-opus-4-8',
  'claude-sonnet-5',
  'gpt-5.6-sol',
  'grok-4.3',
  'kimi-k3',
]);

export function isFrontierModel(id?: string | null): boolean {
  return !!id && FRONTIER_MODEL_IDS.has(id);
}

export const CONTEXT_WINDOWS: Record<string, number> = Object.fromEntries(
  MODEL_CATALOG.map((m) => [m.id, m.contextWindow || 200_000]),
);

export function providerForModel(model: string | undefined | null): AIProvider {
  const id = (model || '').toLowerCase();
  const known = MODEL_CATALOG.find((m) => m.id.toLowerCase() === id);
  if (known?.provider) return known.provider;
                                                                                 
                                                                                 
                                                                      
  if (/^bedrock([:/-]|$)/i.test(id)) return 'bedrock';
  if (/^vertex([:/-]|$)/i.test(id)) return 'vertex';
                                                                           
                                                                        
  if (/^xai$/i.test(id)) return 'xai';
  if (/^grok/i.test(id)) return 'xai';
  if (/^moonshot$/i.test(id)) return 'moonshot';
  if (/^local([-:/]|$)/i.test(id)) return 'local';
  if (/^kimi/i.test(id)) return 'moonshot';
  if (/^(gpt-|o\d|chatgpt|codex|openai)/i.test(id)) return 'openai';
  return 'claude';
}

export function providerLabel(provider: AIProvider | undefined | null): string {
  if (provider === 'openai') return 'OpenAI';
  if (provider === 'xai') return 'Grok';
  if (provider === 'moonshot') return 'Kimi';
  if (provider === 'local') return 'Local';
  if (provider === 'bedrock') return 'Bedrock';
  if (provider === 'vertex') return 'Vertex AI';
  return 'Claude';
}

                                                                        
export function contextWindowFor(model: string | undefined | null): number {
  return CONTEXT_WINDOWS[model || ''] || (/^(gpt-|o\d|chatgpt|codex|openai)/i.test(model || '') ? 258_400 : 200_000);
}

                                                                
export function formatContextWindow(windowSize: number): string {
  return windowSize >= 1_000_000 ? `${windowSize / 1_000_000}M` : `${Math.round(windowSize / 1000)}K`;
}

                                                                                
export function contextWindowLabel(model: string | undefined | null): string {
  return formatContextWindow(contextWindowFor(model));
}
