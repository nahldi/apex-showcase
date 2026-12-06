import { contextWindowFor, providerForModel } from './models';
import type { AIProvider, Model, ToolHealthSnapshot } from '../types';
import type { UsageSnapshot } from './usageWindows';
import { parseAnthropicRateLimitWindows, parseOpenAIRateLimitWindows } from './usageWindows';
import type { OpenAIUsageSnapshot } from '../types';

export type RouteTaskType = 'auto' | 'code' | 'research' | 'ui' | 'security' | 'light';

export interface ProviderRouteInput {
  prompt: string;
  taskType: RouteTaskType;
  toolsNeeded: boolean;
  contextTokens: number;
  models: Model[];
  claudeUsage: UsageSnapshot;
  openaiUsage: OpenAIUsageSnapshot | null;
  toolHealth: ToolHealthSnapshot | null;
                                                                              
                                                                       
  availableProviders?: Partial<Record<AIProvider, boolean>>;
  availableModels?: Readonly<Record<string, boolean>>;
                                                                              
                                                                                  
  toolCapableProviders?: Partial<Record<AIProvider, boolean>>;
  providerToolFailureRates?: Partial<Record<AIProvider, number>>;
}

export interface ProviderRouteCandidate {
  model: Model;
  provider: AIProvider;
  score: number;
  reasons: string[];
  penalties: string[];
}

export interface ProviderRouteResult {
  taskType: Exclude<RouteTaskType, 'auto'>;
  candidates: ProviderRouteCandidate[];
}

export function inferTaskType(prompt: string): Exclude<RouteTaskType, 'auto'> {
  const text = prompt.toLowerCase();
  const scores: Record<Exclude<RouteTaskType, 'auto' | 'light'>, number> = {
    security: 0,
    code: 0,
    ui: 0,
    research: 0,
  };
  if (/\b(security|vulnerabilit(?:y|ies)|exploit|xss|csrf|ssrf|idor|bounty|cve|semgrep|codeql|penetration|threat model)\b/.test(text)) scores.security += 12;
  if (/\b(code|typescript|javascript|electron|react|api|ipc|compile|implementation|function|class)\b/.test(text)) scores.code += 6;
  if (/\b(bug|fix|test|build|refactor|debug|crash|regression|auth(?:entication|orization)?)\b/.test(text)) scores.code += 7;
  if (/\b(ui|ux|design|layout|css|tailwind|responsive|modal|dashboard|visual|accessibility)\b/.test(text)) scores.ui += 7;
  if (/\b(component|screen|dialog|animation|typography|spacing)\b/.test(text)) scores.ui += 4;
  if (/\b(research|latest|sources?|cite|compare|market|news|look up|browse|investigate)\b/.test(text)) scores.research += 7;
  if (/\b(current|recent|evidence|benchmark|survey)\b/.test(text)) scores.research += 3;
  const ranked = (Object.entries(scores) as Array<[Exclude<RouteTaskType, 'auto' | 'light'>, number]>)
    .sort((a, b) => b[1] - a[1]);
  return ranked[0][1] > 0 ? ranked[0][0] : 'light';
}

function isOpenAIFrontierModel(modelId: string): boolean {
  const id = modelId.toLowerCase();
                                                                            
                                                                                 
  return /^gpt-5\.(?:4|5)$/.test(id)
    || /^gpt-5\.6-(?:sol|terra|luna)$/.test(id);
}

export function routeProviderModel(input: ProviderRouteInput): ProviderRouteResult {
  const taskType = input.taskType === 'auto' ? inferTaskType(input.prompt) : input.taskType;
  const claudeUsed = maxUsedPct(parseAnthropicRateLimitWindows(input.claudeUsage));
  const openaiUsed = maxUsedPct(parseOpenAIRateLimitWindows(input.openaiUsage));
  const candidates = input.models
    .filter((model) => {
      if (model.hidden || input.availableModels?.[model.id] === false) return false;
      const provider = model.provider || providerForModel(model.id);
      return input.availableProviders?.[provider] !== false;
    })
    .map((model) => scoreModel(model, { ...input, taskType }, claudeUsed, openaiUsed))
    .sort((a, b) => b.score - a.score);
  return { taskType, candidates };
}

function scoreModel(
  model: Model,
  input: ProviderRouteInput & { taskType: Exclude<RouteTaskType, 'auto'> },
  claudeUsed: number,
  openaiUsed: number,
): ProviderRouteCandidate {
  const provider = model.provider || providerForModel(model.id);
  const id = model.id.toLowerCase();
  const name = `${model.name} ${model.id}`.toLowerCase();
  const isOpenAIFrontier = isOpenAIFrontierModel(id);
  const reasons: string[] = [];
  const penalties: string[] = [];
  let score = 50;

  const contextWindow = model.contextWindow || contextWindowFor(model.id);
  if (contextWindow >= input.contextTokens * 1.4) {
    score += 8;
    reasons.push('fits current context with headroom');
  } else if (contextWindow < input.contextTokens) {
    score -= 30;
    penalties.push('context may not fit');
  }

  if (input.toolsNeeded) {
    const toolCapable = input.toolCapableProviders?.[provider] !== false;
    if (toolCapable) {
      const toolBonus: Record<AIProvider, number> = {
        claude: 18,
        openai: 16,
        bedrock: 16,
        vertex: 16,
        xai: 10,
        moonshot: 10,
                                                                                  
                                                                               
                                                                
        local: 6,
      };
      const bridgeLabel: Record<AIProvider, string> = {
        claude: 'Apex tool bridge available',
        openai: 'Codex dynamic Apex tool bridge available',
        bedrock: 'Bedrock Claude tool bridge available',
        vertex: 'Vertex Claude tool bridge available',
        xai: 'Grok dynamic Apex tool bridge available',
        moonshot: 'Kimi dynamic Apex tool bridge available',
        local: 'Local model dynamic Apex tool bridge available',
      };
      score += toolBonus[provider];
      reasons.push(bridgeLabel[provider]);
    } else {
      score -= 35;
      penalties.push('required tool bridge is unavailable');
    }
    const toolFailureRate = input.providerToolFailureRates?.[provider];
    if (typeof toolFailureRate === 'number' && toolFailureRate > 0.25) {
      score -= 6;
      penalties.push(`recent ${provider} tool failures`);
    }
  }

  if (input.taskType === 'code') {
    if (provider === 'openai' || /codex|gpt-5/.test(id)) {
      score += 16;
      reasons.push('strong coding route');
    }
    if (provider === 'moonshot') {
      score += 8;
      reasons.push('strong long-context coding route');
    } else if (provider === 'xai') {
      score += 5;
      reasons.push('capable coding route');
    }
    if (/mini|nano/.test(id)) {
      score -= 5;
      penalties.push('smaller coding model');
    }
  } else if (input.taskType === 'security') {
    if (/opus|fable/.test(id) || isOpenAIFrontier) {
      score += 15;
      reasons.push('frontier reasoning for security work');
    }
    if (/haiku|mini|nano/.test(id)) {
      score -= 10;
      penalties.push('lighter model for security depth');
    }
  } else if (input.taskType === 'ui') {
    if (/sonnet|fable/.test(id) || isOpenAIFrontier) {
      score += 10;
      reasons.push('good UI implementation balance');
    }
  } else if (input.taskType === 'research') {
    if (/opus|fable/.test(id) || isOpenAIFrontier) {
      score += 12;
      reasons.push('strong synthesis route');
    }
    if (provider === 'xai') {
      score += 10;
      reasons.push('strong current-information research route');
    } else if (provider === 'moonshot') {
      score += 7;
      reasons.push('strong long-context synthesis route');
    }
  } else if (input.taskType === 'light') {
    if (/haiku|mini|nano/.test(id) || /spark/.test(id)) {
      score += 14;
      reasons.push('fast light-task model');
    }
    if (/opus|fable/.test(id) || isOpenAIFrontier) {
      score -= 4;
      penalties.push('probably overkill');
    }
  }

  if (/\b(?:pro|opus|fable)\b/.test(name) || isOpenAIFrontier) {
    score += input.taskType === 'light' ? 0 : 6;
  }
  if (/mini|nano|haiku|spark/.test(name)) {
    score += input.taskType === 'light' ? 6 : -3;
  }

                                                                             
                                                             
  const providerUsed = provider === 'openai'
    ? openaiUsed
    : provider === 'claude'
      ? claudeUsed
      : 0;
  if (providerUsed > 0.9) {
    score -= 20;
    penalties.push('provider usage is near limit');
  } else if (providerUsed > 0.7) {
    score -= 8;
    penalties.push('provider usage is elevated');
  } else if (providerUsed > 0) {
    reasons.push('provider usage has room');
  }

  if (reasons.length === 0) reasons.push('general fallback fit');
  return { model, provider, score: Math.round(score), reasons, penalties };
}

function maxUsedPct(windows: Array<{ usedPct: number }>): number {
  return windows.reduce((max, window) => Math.max(max, window.usedPct || 0), 0);
}
