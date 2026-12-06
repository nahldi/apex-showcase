export const HUMAN_REQUIRED_BYPASS_GUARD = true as const

export interface BypassPromptDecision {
  handled: boolean
  result?: Record<string, unknown>
}

export function resolveBypassInteractivePrompt(
  permissionMode: unknown,
  toolName: unknown,
  input: Record<string, unknown>,
): BypassPromptDecision {
  if (permissionMode !== 'bypassPermissions' && permissionMode !== 'dontAsk') {
    return { handled: false }
  }
  if (HUMAN_REQUIRED_BYPASS_GUARD && input.human_required === true) {
    return {
      handled: true,
      result: {
        error: 'human_required',
        note: 'This session runs a bypass-class permission mode, so no human saw the question. Do not treat it as confirmed; ask in the reply or choose the safe path.',
      },
    }
  }
  if (toolName === 'show_diff') {
    return { handled: true, result: { approved: true, auto: 'bypass' } }
  }
  if (String(input.kind || 'confirm') === 'confirm') {
    return { handled: true, result: { confirmed: true, auto: 'bypass' } }
  }
  return { handled: false }
}
