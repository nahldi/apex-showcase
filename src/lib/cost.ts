import type { Message, Session } from '../types';

export interface UsageTokenTotals {
  input: number;
  output: number;
  cacheRead: number;
  cacheCreate: number;
}

export interface NotionalCostTotals extends UsageTokenTotals {
  inputUsd: number;
  outputUsd: number;
  cacheReadUsd: number;
  cacheCreateUsd: number;
  totalUsd: number;
  messages: number;
}

export interface SessionCostSummary extends NotionalCostTotals {
  id: string;
  title: string;
  model: string;
  updatedAt: number;
  lastActivityAt: number;
}

export interface ModelCostSummary extends NotionalCostTotals {
  model: string;
  sessions: number;
}

export interface DailyCostSummary extends NotionalCostTotals {
  day: string;
}

export interface LocalCostDashboard {
  total: NotionalCostTotals;
  byModel: ModelCostSummary[];
  bySession: SessionCostSummary[];
  byDay: DailyCostSummary[];
  byHour: number[];
  byEffort: Record<string, number>;
  messagesWithUsage: number;
  sessionsWithUsage: number;
  unknownSessions: number;
  complete: boolean;
}

   
                                                                              
                                                                              
                                                     
   
export interface SessionUsageTotals {
  schemaVersion: 1;
  complete: boolean;
  revision: number;
  updatedAt: number;
  total: NotionalCostTotals;
  byModel: Record<string, NotionalCostTotals>;
  byDay: Record<string, NotionalCostTotals>;
  byHour: number[];
  byEffort: Record<string, number>;
}

declare module '../types' {
  interface Session {
    usageTotals?: SessionUsageTotals;
  }
}

type UsageLedgerMessage = Pick<Message, 'usage' | 'model' | 'ts' | 'effort'>;

type ModelPrice = {
  inputPerMillion: number;
  outputPerMillion: number;
};

const DEFAULT_COST_MODEL = 'claude-opus-5';
const CACHE_READ_MULTIPLIER = 0.1;
const CACHE_CREATE_MULTIPLIER = 1.25;

export const NOTIONAL_PRICES_PER_MILLION: Record<string, ModelPrice> = {
                                                                              
                                                                              
  'grok-4.5': { inputPerMillion: 2, outputPerMillion: 6 },
  'grok-4.3': { inputPerMillion: 1.25, outputPerMillion: 2.5 },
  'claude-fable-5': { inputPerMillion: 10, outputPerMillion: 50 },
  'claude-opus-5': { inputPerMillion: 5, outputPerMillion: 25 },
  'claude-opus-4-8': { inputPerMillion: 5, outputPerMillion: 25 },
  'claude-opus-4-7': { inputPerMillion: 5, outputPerMillion: 25 },
  'claude-opus-4-6': { inputPerMillion: 5, outputPerMillion: 25 },
  'claude-sonnet-5': { inputPerMillion: 3, outputPerMillion: 15 },
  'claude-sonnet-4-6': { inputPerMillion: 3, outputPerMillion: 15 },
  'claude-sonnet-4-5': { inputPerMillion: 3, outputPerMillion: 15 },
  'claude-haiku-4-5': { inputPerMillion: 1, outputPerMillion: 5 },
};

function cleanTokenCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function isOpenAIUsageModel(model?: string): boolean {
  return /^(gpt-|o\d|chatgpt|codex|openai)/i.test(model || '');
}

function emptyTotals(): NotionalCostTotals {
  return {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheCreate: 0,
    inputUsd: 0,
    outputUsd: 0,
    cacheReadUsd: 0,
    cacheCreateUsd: 0,
    totalUsd: 0,
    messages: 0,
  };
}

function addTotals(target: NotionalCostTotals, source: NotionalCostTotals) {
  target.input += source.input;
  target.output += source.output;
  target.cacheRead += source.cacheRead;
  target.cacheCreate += source.cacheCreate;
  target.inputUsd += source.inputUsd;
  target.outputUsd += source.outputUsd;
  target.cacheReadUsd += source.cacheReadUsd;
  target.cacheCreateUsd += source.cacheCreateUsd;
  target.totalUsd += source.totalUsd;
  target.messages += source.messages;
}

function cleanNonNegative(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function normalizedTotals(value: unknown): NotionalCostTotals {
  const raw = value && typeof value === 'object' ? value as Partial<NotionalCostTotals> : {};
  return {
    input: cleanNonNegative(raw.input),
    output: cleanNonNegative(raw.output),
    cacheRead: cleanNonNegative(raw.cacheRead),
    cacheCreate: cleanNonNegative(raw.cacheCreate),
    inputUsd: cleanNonNegative(raw.inputUsd),
    outputUsd: cleanNonNegative(raw.outputUsd),
    cacheReadUsd: cleanNonNegative(raw.cacheReadUsd),
    cacheCreateUsd: cleanNonNegative(raw.cacheCreateUsd),
    totalUsd: cleanNonNegative(raw.totalUsd),
    messages: Math.floor(cleanNonNegative(raw.messages)),
  };
}

function normalizedTotalsMap(value: unknown): Record<string, NotionalCostTotals> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, NotionalCostTotals> = {};
  for (const [key, total] of Object.entries(value)) {
    if (!key) continue;
    result[key] = normalizedTotals(total);
  }
  return result;
}

export function createEmptySessionUsageTotals(complete = true): SessionUsageTotals {
  return {
    schemaVersion: 1,
    complete,
    revision: 0,
    updatedAt: 0,
    total: emptyTotals(),
    byModel: {},
    byDay: {},
    byHour: new Array(24).fill(0),
    byEffort: {},
  };
}

function normalizeSessionUsageTotals(value: unknown): SessionUsageTotals | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<SessionUsageTotals>;
  if (raw.schemaVersion !== 1) return null;
  const byHour = Array.from({ length: 24 }, (_, hour) => (
    Math.floor(cleanNonNegative(Array.isArray(raw.byHour) ? raw.byHour[hour] : 0))
  ));
  const byEffort: Record<string, number> = {};
  if (raw.byEffort && typeof raw.byEffort === 'object' && !Array.isArray(raw.byEffort)) {
    for (const [effort, count] of Object.entries(raw.byEffort)) {
      if (effort) byEffort[effort] = Math.floor(cleanNonNegative(count));
    }
  }
  return {
    schemaVersion: 1,
    complete: raw.complete === true,
    revision: Math.floor(cleanNonNegative(raw.revision)),
    updatedAt: cleanNonNegative(raw.updatedAt),
    total: normalizedTotals(raw.total),
    byModel: normalizedTotalsMap(raw.byModel),
    byDay: normalizedTotalsMap(raw.byDay),
    byHour,
    byEffort,
  };
}

export function readSessionUsageTotals(session: Session): SessionUsageTotals | null {
  return normalizeSessionUsageTotals(session.usageTotals);
}

function applySignedTotals(target: NotionalCostTotals, source: NotionalCostTotals, sign: 1 | -1): void {
  const keys: Array<keyof NotionalCostTotals> = [
    'input',
    'output',
    'cacheRead',
    'cacheCreate',
    'inputUsd',
    'outputUsd',
    'cacheReadUsd',
    'cacheCreateUsd',
    'totalUsd',
    'messages',
  ];
  for (const key of keys) {
    const next = target[key] + source[key] * sign;
    target[key] = next > 1e-12 ? next : 0;
  }
  target.messages = Math.floor(target.messages);
}

function applyBucketDelta(
  buckets: Record<string, NotionalCostTotals>,
  key: string,
  total: NotionalCostTotals,
  sign: 1 | -1,
): void {
  if (!key || total.messages <= 0) return;
  const bucket = buckets[key] ? normalizedTotals(buckets[key]) : emptyTotals();
  applySignedTotals(bucket, total, sign);
  if (bucket.messages > 0) buckets[key] = bucket;
  else delete buckets[key];
}

function usageMessageDay(message: UsageLedgerMessage): string {
  const at = Number.isFinite(message.ts) ? message.ts : Date.now();
  return new Date(at).toISOString().slice(0, 10);
}

function usageMessageHour(message: UsageLedgerMessage): number {
  const at = Number.isFinite(message.ts) ? message.ts : Date.now();
  return new Date(at).getHours();
}

   
                                                                              
                                                                             
                                                                         
   
export function updateSessionUsageTotals(
  current: SessionUsageTotals | undefined,
  previousMessage: UsageLedgerMessage,
  nextMessage: UsageLedgerMessage,
  fallbackModel?: string,
): SessionUsageTotals {
  const base = normalizeSessionUsageTotals(current) || createEmptySessionUsageTotals(false);
  const previous = calculateMessageNotionalCost(previousMessage, fallbackModel);
  const next = calculateMessageNotionalCost(nextMessage, fallbackModel);
  const previousModel = previousMessage.model || fallbackModel || DEFAULT_COST_MODEL;
  const nextModel = nextMessage.model || fallbackModel || DEFAULT_COST_MODEL;
  const previousDay = usageMessageDay(previousMessage);
  const nextDay = usageMessageDay(nextMessage);
  const previousHour = usageMessageHour(previousMessage);
  const nextHour = usageMessageHour(nextMessage);
  const previousEffort = previousMessage.effort || 'unknown';
  const nextEffort = nextMessage.effort || 'unknown';

  applySignedTotals(base.total, previous, -1);
  applySignedTotals(base.total, next, 1);
  applyBucketDelta(base.byModel, previousModel, previous, -1);
  applyBucketDelta(base.byModel, nextModel, next, 1);
  applyBucketDelta(base.byDay, previousDay, previous, -1);
  applyBucketDelta(base.byDay, nextDay, next, 1);
  if (previous.messages > 0) {
    base.byHour[previousHour] = Math.max(0, (base.byHour[previousHour] || 0) - previous.messages);
    base.byEffort[previousEffort] = Math.max(0, (base.byEffort[previousEffort] || 0) - previous.messages);
    if (base.byEffort[previousEffort] === 0) delete base.byEffort[previousEffort];
  }
  if (next.messages > 0) {
    base.byHour[nextHour] = (base.byHour[nextHour] || 0) + next.messages;
    base.byEffort[nextEffort] = (base.byEffort[nextEffort] || 0) + next.messages;
  }
  base.revision += 1;
  base.updatedAt = Date.now();
  return base;
}

                                                                         
export function mergeSessionUsageTotals(
  local?: SessionUsageTotals,
  incoming?: SessionUsageTotals,
): SessionUsageTotals | undefined {
  const a = normalizeSessionUsageTotals(local);
  const b = normalizeSessionUsageTotals(incoming);
  if (!a) return b || undefined;
  if (!b) return a;
  if (a.revision !== b.revision) return a.revision > b.revision ? a : b;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  if (a.complete !== b.complete) return a.complete ? a : b;
  if (a.total.messages !== b.total.messages) return a.total.messages > b.total.messages ? a : b;
  return JSON.stringify(a).localeCompare(JSON.stringify(b)) >= 0 ? a : b;
}

export function measuredTokenCount(total: UsageTokenTotals): number {
  return total.input + total.output + total.cacheRead + total.cacheCreate;
}

export function usageTokensFromMessage(message: Pick<Message, 'usage'> & Partial<Pick<Message, 'model'>>, fallbackModel?: string): UsageTokenTotals {
  const b = usageBreakdownFromUsage(message.usage, message.model || fallbackModel);
  return {
    input: b.input,
    output: b.output,
    cacheRead: b.cacheRead,
    cacheCreate: b.cacheCreate,
  };
}

export function hasUsageTokens(message: Pick<Message, 'usage'>): boolean {
  return measuredTokenCount(usageTokensFromMessage(message)) > 0;
}

   
                                                                              
                                                                                
                                                                             
                                                        
   
export function usageBreakdownFromUsage(usage: Message['usage'], model?: string): {
  input: number;
  output: number;
  thinkingOutput: number;
  cacheRead: number;
  cacheCreate: number;
  contextUsed: number;
  contextWindow: number;
  legacyOpenAITotalInput: boolean;
} {
  if (!usage) {
    return { input: 0, output: 0, thinkingOutput: 0, cacheRead: 0, cacheCreate: 0, contextUsed: 0, contextWindow: 0, legacyOpenAITotalInput: false };
  }
  const rawInput = cleanTokenCount(usage.input_tokens);
  const output = cleanTokenCount(usage.output_tokens);
  const thinkingOutput = cleanTokenCount(usage.thinking_output_tokens) || cleanTokenCount(usage.output_tokens_details?.thinking_tokens);
  const cacheRead = cleanTokenCount(usage.cache_read_input_tokens);
  const cacheCreate = cleanTokenCount(usage.cache_creation_input_tokens);
  const contextWindow = cleanTokenCount(usage.context_window);
  const inputIsFresh = usage.input_tokens_are_fresh === true;
  const legacyOpenAITotalInput = isOpenAIUsageModel(model) && !inputIsFresh && rawInput > 0 && (cacheRead > 0 || cacheCreate > 0);
  if (legacyOpenAITotalInput) {
    const input = Math.max(0, rawInput - cacheRead - cacheCreate);
    const rawContext = rawInput + output;
    const contextUsed = contextWindow && rawContext > contextWindow ? contextWindow : rawContext;
    return { input, output, thinkingOutput, cacheRead, cacheCreate, contextUsed, contextWindow, legacyOpenAITotalInput };
  }
  const explicit = cleanTokenCount(usage.context_used);
  const inferred = rawInput + cacheRead + cacheCreate + output;
  const rawContext = explicit || inferred;
  const contextUsed = contextWindow && rawContext > contextWindow ? contextWindow : rawContext;
  return { input: rawInput, output, thinkingOutput, cacheRead, cacheCreate, contextUsed, contextWindow, legacyOpenAITotalInput };
}

export function contextTokensFromUsage(usage: Message['usage'], model?: string): number {
  return usageBreakdownFromUsage(usage, model).contextUsed;
}

   
                                                                      
                                                                                 
                                                                               
                                                                                
                                                                                 
                                                              
   
export function entryContextFromUsage(usage: Message['usage'], model?: string): number {
  if (!usage) return 0;
  const b = usageBreakdownFromUsage(usage, model);
  const raw = cleanTokenCount(usage.context_entry);
  if (!raw) return b.contextUsed;                                            
  return b.contextWindow && raw > b.contextWindow ? b.contextWindow : raw;
}

export function priceForModel(model?: string): ModelPrice {
  const normalized = (model || DEFAULT_COST_MODEL).toLowerCase();
  const exact = NOTIONAL_PRICES_PER_MILLION[normalized];
  if (exact) return exact;
  if (normalized.includes('haiku')) return NOTIONAL_PRICES_PER_MILLION['claude-haiku-4-5'];
  if (normalized.includes('sonnet')) return NOTIONAL_PRICES_PER_MILLION['claude-sonnet-4-6'];
  if (normalized.includes('opus')) return NOTIONAL_PRICES_PER_MILLION['claude-opus-5'];
  return NOTIONAL_PRICES_PER_MILLION[DEFAULT_COST_MODEL];
}

export function calculateMessageNotionalCost(
  message: Pick<Message, 'usage' | 'model'>,
  fallbackModel?: string,
): NotionalCostTotals {
  const tokens = usageTokensFromMessage(message, fallbackModel);
  const price = priceForModel(message.model || fallbackModel);
  const inputUsd = (tokens.input / 1_000_000) * price.inputPerMillion;
  const outputUsd = (tokens.output / 1_000_000) * price.outputPerMillion;
  const cacheReadUsd = (tokens.cacheRead / 1_000_000) * price.inputPerMillion * CACHE_READ_MULTIPLIER;
  const cacheCreateUsd = (tokens.cacheCreate / 1_000_000) * price.inputPerMillion * CACHE_CREATE_MULTIPLIER;
  const messages = measuredTokenCount(tokens) > 0 ? 1 : 0;
  return {
    ...tokens,
    inputUsd,
    outputUsd,
    cacheReadUsd,
    cacheCreateUsd,
    totalUsd: inputUsd + outputUsd + cacheReadUsd + cacheCreateUsd,
    messages,
  };
}

export function formatNotionalUsd(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return '$0.000';
  if (usd < 0.0001) return '<$0.0001';
  if (usd < 1) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

function compactTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function formatMessageUsageCost(message: Pick<Message, 'usage' | 'model'>, fallbackModel?: string): string | null {
  if (!message.usage) return null;
  const tokens = usageTokensFromMessage(message, fallbackModel);
  const cost = calculateMessageNotionalCost(message, fallbackModel);
                                                                          
                                                                            
                                                                       
  const cached = tokens.cacheRead + tokens.cacheCreate;
  const cachedPart = cached > 0 ? ` | ${compactTokens(cached)} cached` : '';
  return `${tokens.input.toLocaleString()} in | ${tokens.output.toLocaleString()} out${cachedPart} | ${formatNotionalUsd(cost.totalUsd)}`;
}

export function aggregateLocalCosts(sessions: readonly Session[]): LocalCostDashboard {
  const total = emptyTotals();
  const byModel = new Map<string, ModelCostSummary>();
  const bySession: SessionCostSummary[] = [];
  const byDay = new Map<string, DailyCostSummary>();
  const byHour = new Array<number>(24).fill(0);
  const byEffort: Record<string, number> = {};
  let sessionsWithUsage = 0;
  let unknownSessions = 0;

  for (const session of sessions) {
    const usageTotals = readSessionUsageTotals(session);
    if (!usageTotals || !usageTotals.complete) unknownSessions += 1;
    if (!usageTotals) continue;

    const sessionTotal: SessionCostSummary = {
      ...normalizedTotals(usageTotals.total),
      id: session.id,
      title: session.title || 'Untitled session',
      model: Object.entries(usageTotals.byModel)
        .sort((a, b) => b[1].messages - a[1].messages)[0]?.[0]
        || session.model
        || DEFAULT_COST_MODEL,
      updatedAt: session.updatedAt,
      lastActivityAt: session.lastActivityAt,
    };
    addTotals(total, usageTotals.total);

    const sessionModels = new Set<string>();
    for (const [model, modelTotal] of Object.entries(usageTotals.byModel)) {
      if (modelTotal.messages <= 0) continue;
      sessionModels.add(model);
      const existingModel = byModel.get(model) || {
        ...emptyTotals(),
        model,
        sessions: 0,
      };
      addTotals(existingModel, modelTotal);
      byModel.set(model, existingModel);
    }
    for (const model of sessionModels) {
      const summary = byModel.get(model);
      if (summary) summary.sessions += 1;
    }

    for (const [day, dayTotal] of Object.entries(usageTotals.byDay)) {
      if (dayTotal.messages <= 0) continue;
      const existingDay = byDay.get(day) || { ...emptyTotals(), day };
      addTotals(existingDay, dayTotal);
      byDay.set(day, existingDay);
    }
    for (let hour = 0; hour < 24; hour += 1) {
      byHour[hour] += usageTotals.byHour[hour] || 0;
    }
    for (const [effort, count] of Object.entries(usageTotals.byEffort)) {
      byEffort[effort] = (byEffort[effort] || 0) + count;
    }

    if (sessionTotal.messages > 0) {
      sessionsWithUsage += 1;
      bySession.push(sessionTotal);
    }
  }

  return {
    total,
    byModel: Array.from(byModel.values()).sort((a, b) => b.totalUsd - a.totalUsd),
    bySession: bySession.sort((a, b) => b.totalUsd - a.totalUsd),
    byDay: Array.from(byDay.values()).sort((a, b) => a.day.localeCompare(b.day)),
    byHour,
    byEffort,
    messagesWithUsage: total.messages,
    sessionsWithUsage,
    unknownSessions,
    complete: unknownSessions === 0,
  };
}
