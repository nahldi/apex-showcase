export interface WorkerModelCatalogRow {
  id: string;
  name: string;
  provider?: string;
}

export type WorkerBatchModelResolution =
  | { index: number; ok: true; modelId: string }
  | { index: number; ok: false; error: string };

function aliasKey(value: unknown): string {
  return String(value ?? '').trim().toLowerCase().replace(/[\s._-]+/g, '');
}

function visibleAliasVariants(value: string): string[] {
  const lower = value.trim().toLowerCase();
  if (!lower) return [];
  const kebab = lower.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const compact = lower.replace(/[^a-z0-9]+/g, '');
  return [...new Set([lower, kebab, compact].filter(Boolean))];
}

function shortFamilyAliases(row: WorkerModelCatalogRow): string[] {
  const id = row.id.trim().toLowerCase();
  const provider = String(row.provider || '').trim().toLowerCase();
  const providerPrefix = provider && id.startsWith(`${provider}-`) ? `${provider}-` : '';
  const unqualified = providerPrefix ? id.slice(providerPrefix.length) : id;
  const parts = unqualified.split('-').filter(Boolean);

  if (provider === 'claude') return parts[0] ? [parts[0]] : [];
  if (provider === 'openai' && parts[0] === 'gpt') {
    const codename = parts.at(-1) || '';
    return codename && !/^\d/.test(codename) ? [codename] : [];
  }
  if (provider === 'xai' || provider === 'moonshot') return parts[0] ? [parts[0]] : [];
  return [];
}

function catalogAliases(rows: readonly WorkerModelCatalogRow[]): {
  byKey: Map<string, string>;
  accepted: string[];
} {
  const byKey = new Map<string, string>();
  const accepted = new Set<string>();

  const register = (alias: string, canonicalId: string) => {
    const key = aliasKey(alias);
    if (!key) return;
    const existing = byKey.get(key);
                                                                               
                                                                              
    if (existing && existing !== canonicalId) return;
    byKey.set(key, canonicalId);
    accepted.add(alias.trim().toLowerCase());
  };

  for (const row of rows) {
    const canonicalId = String(row.id || '').trim().toLowerCase();
    if (!canonicalId) continue;
    const provider = String(row.provider || '').trim().toLowerCase();
    const providerPrefix = provider && canonicalId.startsWith(`${provider}-`) ? `${provider}-` : '';
    const unqualifiedId = providerPrefix ? canonicalId.slice(providerPrefix.length) : canonicalId;
    const aliases = new Set<string>([
      canonicalId,
      unqualifiedId,
      ...visibleAliasVariants(String(row.name || '')),
      ...shortFamilyAliases(row),
    ]);
    for (const alias of aliases) register(alias, canonicalId);
  }

  return { byKey, accepted: [...accepted].sort((left, right) => left.localeCompare(right)) };
}

function isProviderQualifiedModelId(value: string): boolean {
  return /^(?:claude-|gpt-|o\d|codex-|grok-|kimi-)[a-z0-9][a-z0-9._-]*$/i.test(value);
}

                                                                                       
export function resolveWorkerModelAlias(
  rawModel: unknown,
  catalog: readonly WorkerModelCatalogRow[],
): string {
  const raw = String(rawModel ?? '').trim().toLowerCase();
  const aliases = catalogAliases(catalog);
  const canonical = aliases.byKey.get(aliasKey(raw));
  if (canonical) return canonical;
                                                                                 
                                                                      
  if (isProviderQualifiedModelId(raw)) return raw;
  const supplied = String(rawModel || '(empty)').trim() || '(empty)';
  throw new Error(
    `Unknown worker model alias: ${supplied}. Accepted aliases (case-insensitive; whitespace and separators are ignored): ${aliases.accepted.join(', ')}`,
  );
}

                                                                               
export function captureWorkerBatchModelResolution(
  index: number,
  resolve: () => string,
): WorkerBatchModelResolution {
  try {
    return { index, ok: true, modelId: resolve() };
  } catch (error) {
    return { index, ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
