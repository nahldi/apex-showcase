export type ProviderTurnContextPlacement = 'before-latest-human' | 'after-tool-results';

type ProviderHumanContent = string | Array<{ type?: unknown }> | undefined;

                                                                                      
export function chooseTurnContextPlacement(
  latestHumanContent: ProviderHumanContent,
): ProviderTurnContextPlacement {
  return Array.isArray(latestHumanContent)
    && latestHumanContent.some((block) => block?.type === 'tool_result')
    ? 'after-tool-results'
    : 'before-latest-human';
}

export function mergeTurnContext(turnContext: string, userText: string): string {
  if (!turnContext) return userText;
  return userText ? `${turnContext}\n\n${userText}` : turnContext;
}
