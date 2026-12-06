export interface ClaudeRateLimitResponse {
  ok: boolean;
  data?: Record<string, string | null>;
  error?: string;
}

export interface ClaudeRateLimitResolution {
  data: Record<string, string | null> | null;
  error: string | null;
}

export const DEFAULT_CLAUDE_RATE_LIMIT_ERROR =
  'Usage updates after a real Claude API-key response. Apex does not send billing pings.';

export function resolveClaudeRateLimitResponse(
  response: ClaudeRateLimitResponse | null | undefined,
): ClaudeRateLimitResolution {
  if (!response?.ok) {
    return {
      data: null,
      error: String(response?.error || DEFAULT_CLAUDE_RATE_LIMIT_ERROR),
    };
  }
  return { data: response.data || {}, error: null };
}
