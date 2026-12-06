export type TranslationReplyLanguage = 'match-user' | 'target';

export interface TranslationSettings {
  translationAutoDetect: boolean;
  translationTargetLanguage: string;
  translationReplyLanguage: TranslationReplyLanguage;
}

export const DEFAULT_TRANSLATION_SETTINGS: TranslationSettings = {
  translationAutoDetect: false,
  translationTargetLanguage: 'en-US',
  translationReplyLanguage: 'match-user',
};

export const TRANSLATION_LANGUAGES = [
  { id: 'en-US', label: 'English (US)' },
  { id: 'en-GB', label: 'English (UK)' },
  { id: 'es', label: 'Spanish' },
  { id: 'fr', label: 'French' },
  { id: 'de', label: 'German' },
  { id: 'ja', label: 'Japanese' },
  { id: 'zh', label: 'Chinese' },
] as const;

export function languageLabel(id: string): string {
  return TRANSLATION_LANGUAGES.find((x) => x.id === id)?.label || id || 'English (US)';
}

export function normalizeTranslationSettings(raw: unknown): TranslationSettings {
  const src = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const target =
    typeof src.translationTargetLanguage === 'string' && src.translationTargetLanguage.trim()
      ? src.translationTargetLanguage.trim()
      : typeof src.displayLanguage === 'string' && src.displayLanguage.trim()
        ? src.displayLanguage.trim()
        : DEFAULT_TRANSLATION_SETTINGS.translationTargetLanguage;
  const reply =
    src.translationReplyLanguage === 'target' || src.translationReplyLanguage === 'match-user'
      ? src.translationReplyLanguage
      : DEFAULT_TRANSLATION_SETTINGS.translationReplyLanguage;
  return {
    translationAutoDetect: src.translationAutoDetect === true,
    translationTargetLanguage: target,
    translationReplyLanguage: reply,
  };
}

export function detectLikelyNonEnglish(text: string): boolean {
  const sample = text.trim().slice(0, 4000);
  if (!sample) return false;
  const letterCount = sample.match(/\p{L}/gu)?.length || 0;
  if (letterCount < 2) return false;
  if (/[\p{Script=Arabic}\p{Script=Cyrillic}\p{Script=Devanagari}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(sample)) {
    return true;
  }
  const latinExtended = /[\u00c0-\u024f]/u.test(sample);
  const markerHits =
    sample
      .toLowerCase()
      .match(/\b(el|la|los|las|que|para|porque|gracias|hola|como|bonjour|merci|avec|vous|und|nicht|ich|bitte|danke)\b/g)
      ?.length || 0;
  return markerHits >= 2 || (latinExtended && markerHits >= 1);
}

export function translationBadge(settings: TranslationSettings, userPrompt: string): string | null {
  if (!settings.translationAutoDetect) return null;
  const target = languageLabel(settings.translationTargetLanguage);
  if (detectLikelyNonEnglish(userPrompt)) return `Translate to ${target}`;
  return 'Auto-translate on';
}

export function translationSystemPrompt(userPrompt: string, rawSettings: unknown): string | undefined {
  const settings = normalizeTranslationSettings(rawSettings);
  if (!settings.translationAutoDetect || !detectLikelyNonEnglish(userPrompt)) return undefined;
  const target = languageLabel(settings.translationTargetLanguage);
  const reply =
    settings.translationReplyLanguage === 'target'
      ? `Respond in ${target}.`
      : 'Respond in the same language the user used unless they explicitly ask otherwise.';
  return [
    '# Translation pipeline',
    `When the latest user message is not in ${target}, translate non-English user input into ${target} for reasoning before answering.`,
    'Do not show a separate translation step unless the user asks for it.',
    'Always preserve the original user text in your interpretation; do not drop names, code, paths, commands, quoted text, or identifiers.',
    reply,
  ].join('\n');
}
