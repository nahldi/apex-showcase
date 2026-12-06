export const MIN_CONTEXT_BUDGET = 8_192
export const MAX_CONTEXT_BUDGET = 2_000_000
export const DEFAULT_CONTEXT_BUDGET = 200_000

type UnknownRecord = Record<string, unknown>

export interface NormalizedProviderUsage {
  inputTokens: number
  outputTokens: number
  cacheReadInputTokens: number
  cacheCreationInputTokens: number
  cachedInputTokens: number
  totalInputTokens: number
  contextTokens: number
  outputIsDelta: boolean
}

export interface ContextTelemetrySnapshot {
  inputTokens: number
  outputTokens: number
  contextTokens: number
  rawContextTokens: number
  displayContextTokens: number
  cumulativeInputTokens: number
  cumulativeOutputTokens: number
  cumulativeTokens: number
  durableInputTokens: number
  peakContextTokens: number
  contextLimit: number
  remainingTokens: number
  percent: number
  durablePercent: number
  nearCompaction: boolean
  source: 'live-provider' | 'persisted' | 'catalog'
  updatedAt: number | null
}

interface TurnUsage {
  inputTokens: number
  outputTokens: number
  contextTokens: number
  durableInputTokens: number
}

interface SessionUsage {
  activeTurnId: string
  activeModelId: string
  inputTokens: number
  outputTokens: number
  contextTokens: number
  advertisedBudget: number
  advertisedModelId: string
  durableInputTokens: number
  source: 'live-provider' | 'persisted' | null
  updatedAt: number | null
  cumulativeInputTokens: number
  cumulativeOutputTokens: number
  turns: Map<string, TurnUsage>
}

const EMPTY_USAGE: Omit<SessionUsage, 'turns'> = {
  activeTurnId: 'active',
  activeModelId: '',
  inputTokens: 0,
  outputTokens: 0,
  contextTokens: 0,
  advertisedBudget: 0,
  advertisedModelId: '',
  durableInputTokens: 0,
  source: null,
  updatedAt: null,
  cumulativeInputTokens: 0,
  cumulativeOutputTokens: 0,
}

function record(value: unknown): UnknownRecord | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : undefined
}

function finiteTokenCount(...values: unknown[]): number {
  for (const value of values) {
    const parsed = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
    if (typeof parsed === 'number' && Number.isFinite(parsed)) {
      return Math.max(0, Math.floor(parsed))
    }
  }
  return 0
}

function unwrapUsage(raw: unknown): UnknownRecord {
  const top = record(raw) ?? {}
  const message = record(top.message)
  const nested = record(top.usage) ?? record(message?.usage)
  return nested
    ? { ...nested, _provider: nested._provider ?? top._provider ?? message?._provider }
    : top
}

   
                                                                              
                                                                            
                                                                                 
   
export function normalizeProviderUsage(raw: unknown): NormalizedProviderUsage {
  const usage = unwrapUsage(raw)
  const inputDetails = record(usage.input_tokens_details) ?? record(usage.prompt_tokens_details)

  const inputTokens = finiteTokenCount(
    usage.input_tokens,
    usage.inputTokens,
    usage.prompt_tokens,
    usage.promptTokens,
  )
  const outputDelta = finiteTokenCount(usage.output_tokens_delta, usage.outputTokensDelta)
  const outputTokens = outputDelta || finiteTokenCount(
    usage.output_tokens,
    usage.outputTokens,
    usage.completion_tokens,
    usage.completionTokens,
  )
  const cacheReadInputTokens = finiteTokenCount(
    usage.cache_read_input_tokens,
    usage.cacheReadInputTokens,
  )
  const cacheCreationInputTokens = finiteTokenCount(
    usage.cache_creation_input_tokens,
    usage.cacheCreationInputTokens,
  )
  const cachedInputTokens = finiteTokenCount(
    inputDetails?.cached_tokens,
    inputDetails?.cachedTokens,
    usage.cached_input_tokens,
    usage.cachedInputTokens,
  )
  const provider = String(usage._provider ?? usage.provider ?? '').toLowerCase()
  const freshMarker = usage.input_tokens_are_fresh ?? usage.inputTokensAreFresh
  const cacheBucketsAreAdditional = freshMarker === true || (!/openai|codex|xai/.test(provider) && freshMarker !== false)
  const totalInputTokens = inputTokens + (cacheBucketsAreAdditional ? cacheReadInputTokens + cacheCreationInputTokens : 0)

  return {
    inputTokens,
    outputTokens,
    cacheReadInputTokens,
    cacheCreationInputTokens,
    cachedInputTokens,
    totalInputTokens,
    contextTokens: totalInputTokens + outputTokens,
    outputIsDelta: outputDelta > 0,
  }
}

                                                                             
export function resolveContextBudget(advertised?: unknown): number {
  const explicit = finiteTokenCount(advertised)
  if (explicit > 0) {
    return Math.min(MAX_CONTEXT_BUDGET, Math.max(MIN_CONTEXT_BUDGET, explicit))
  }
  return DEFAULT_CONTEXT_BUDGET
}

function emptySnapshot(contextLimit: number): ContextTelemetrySnapshot {
  return {
    inputTokens: 0,
    outputTokens: 0,
    contextTokens: 0,
    rawContextTokens: 0,
    displayContextTokens: 0,
    cumulativeInputTokens: 0,
    cumulativeOutputTokens: 0,
    cumulativeTokens: 0,
    durableInputTokens: 0,
    peakContextTokens: 0,
    contextLimit,
    remainingTokens: contextLimit,
    percent: 0,
    durablePercent: 0,
    nearCompaction: false,
    source: 'catalog',
    updatedAt: null,
  }
}

                                                                                
export class ContextTelemetry {
  private readonly sessions = new Map<string, SessionUsage>()

  hasModelMismatch(sessionId: string, modelId?: string | null): boolean {
    const state = this.sessions.get(sessionId)
    const normalizedModelId = String(modelId ?? '').toLowerCase()
    return Boolean(
      state?.activeModelId &&
      normalizedModelId &&
      state.activeModelId !== normalizedModelId
    )
  }

  beginTurn(sessionId: string, turnId: string, modelId?: string | null): void {
    const state = this.ensure(sessionId)
    state.activeTurnId = turnId || 'active'
    state.activeModelId = String(modelId ?? '').toLowerCase()
                                                                                  
                                                                                
                                                                       
    state.inputTokens = 0
    state.outputTokens = 0
    state.contextTokens = 0
    state.durableInputTokens = 0
    state.source = null
    state.updatedAt = null
    state.advertisedBudget = 0
    state.advertisedModelId = ''
    state.turns.set(state.activeTurnId, { inputTokens: 0, outputTokens: 0, contextTokens: 0, durableInputTokens: 0 })
  }

  recordUsage(
    sessionId: string,
    raw: unknown,
    options?: string | {
      turnId?: string
      contextUsed?: unknown
      contextWindow?: unknown
      contextEntry?: unknown
      modelId?: string | null
      source?: 'live-provider' | 'persisted'
      updatedAt?: unknown
    },
  ): ContextTelemetrySnapshot {
    const normalized = normalizeProviderUsage(raw)
    const state = this.ensure(sessionId)
    const config = typeof options === 'string' ? { turnId: options } : (options ?? {})
    const id = config.turnId || state.activeTurnId || 'active'
                                                                                 
                                                                                 
                                                                               
    if (id !== state.activeTurnId) return this.snapshot(sessionId, config.modelId, config.contextWindow)
    const previous = state.turns.get(id) ?? { inputTokens: 0, outputTokens: 0, contextTokens: 0, durableInputTokens: 0 }

    const nextInput = Math.max(previous.inputTokens, normalized.totalInputTokens)
    const nextOutput = normalized.outputIsDelta
      ? previous.outputTokens + normalized.outputTokens
      : Math.max(previous.outputTokens, normalized.outputTokens)
    const explicitContext = finiteTokenCount(config.contextUsed)
    const nextContext = Math.max(previous.contextTokens, explicitContext || normalized.contextTokens)
    const nextDurable = Math.max(previous.durableInputTokens, finiteTokenCount(config.contextEntry))

    state.cumulativeInputTokens += nextInput - previous.inputTokens
    state.cumulativeOutputTokens += nextOutput - previous.outputTokens
    state.inputTokens = nextInput
    state.outputTokens = nextOutput
    state.contextTokens = nextContext
    const normalizedModelId = String(config.modelId ?? state.activeModelId ?? '').toLowerCase()
    state.activeModelId = normalizedModelId
    state.advertisedBudget = finiteTokenCount(config.contextWindow) || state.advertisedBudget
    state.advertisedModelId = state.advertisedBudget ? normalizedModelId : ''
    state.durableInputTokens = nextDurable
    const nextSource = config.source ?? 'live-provider'
    if (nextSource === 'live-provider' || state.source !== 'live-provider') state.source = nextSource
    state.updatedAt = finiteTokenCount(config.updatedAt) || Date.now()
    state.turns.set(id, { inputTokens: nextInput, outputTokens: nextOutput, contextTokens: nextContext, durableInputTokens: nextDurable })

                                                                           
    if (state.turns.size > 64) {
      const oldest = state.turns.keys().next().value as string | undefined
      if (oldest && oldest !== id) state.turns.delete(oldest)
    }
    return this.snapshot(sessionId, config.modelId, state.advertisedBudget)
  }

  snapshot(sessionId: string, modelId?: string | null, advertisedBudget?: unknown): ContextTelemetrySnapshot {
    const state = this.sessions.get(sessionId)
    const normalizedModelId = String(modelId ?? '').toLowerCase()
    const contextLimit = resolveContextBudget(
      state?.advertisedBudget && state.advertisedModelId === normalizedModelId
        ? state.advertisedBudget
        : advertisedBudget,
    )
    if (!state) return emptySnapshot(contextLimit)

                                                                                 
                                                                               
                                                                               
                                                                              
                                                               
    const modelMismatch = this.hasModelMismatch(sessionId, normalizedModelId)
    if (modelMismatch) {
      const empty = emptySnapshot(contextLimit)
      return {
        ...empty,
        cumulativeInputTokens: state.cumulativeInputTokens,
        cumulativeOutputTokens: state.cumulativeOutputTokens,
        cumulativeTokens: state.cumulativeInputTokens + state.cumulativeOutputTokens,
      }
    }

    const rawContextTokens = Math.max(0, state.contextTokens || state.inputTokens + state.outputTokens)
    const contextTokens = Math.min(contextLimit, rawContextTokens)
    const displayContextTokens = contextTokens
    const remainingTokens = Math.max(0, contextLimit - contextTokens)
    const percent = Math.min(100, Math.max(0, (contextTokens / contextLimit) * 100))
    const durablePercent = Math.min(100, Math.max(0, (state.durableInputTokens / contextLimit) * 100))

    return {
      inputTokens: state.inputTokens,
      outputTokens: state.outputTokens,
      contextTokens,
      rawContextTokens,
      displayContextTokens,
      cumulativeInputTokens: state.cumulativeInputTokens,
      cumulativeOutputTokens: state.cumulativeOutputTokens,
      cumulativeTokens: state.cumulativeInputTokens + state.cumulativeOutputTokens,
      durableInputTokens: state.durableInputTokens,
      peakContextTokens: contextTokens,
      contextLimit,
      remainingTokens,
      percent,
      durablePercent,
      nearCompaction: durablePercent >= 85 || percent >= 97,
      source: state.source ?? 'catalog',
      updatedAt: state.updatedAt,
    }
  }

  clear(sessionId: string): void {
    this.sessions.delete(sessionId)
  }

  private ensure(sessionId: string): SessionUsage {
    let state = this.sessions.get(sessionId)
    if (!state) {
      state = { ...EMPTY_USAGE, turns: new Map<string, TurnUsage>() }
      this.sessions.set(sessionId, state)
    }
    return state
  }
}

                                                                                   
export function snapshotPersistedUsage(
  sessionId: string,
  raw: unknown,
  options: {
    modelId?: string | null
    contextLimit: unknown
    contextUsed?: unknown
    contextEntry?: unknown
    updatedAt?: unknown
  },
): ContextTelemetrySnapshot {
  const telemetry = new ContextTelemetry()
  telemetry.beginTurn(sessionId, 'persisted', options.modelId)
  return telemetry.recordUsage(sessionId, raw, {
    turnId: 'persisted',
    modelId: options.modelId,
    contextUsed: options.contextUsed,
    contextEntry: options.contextEntry,
    contextWindow: options.contextLimit,
    updatedAt: options.updatedAt,
    source: 'persisted',
  })
}
