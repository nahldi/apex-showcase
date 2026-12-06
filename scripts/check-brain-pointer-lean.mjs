import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const main = readFileSync(resolve('electron/main.ts'), 'utf8');
const chat = readFileSync(resolve('src/components/ChatPane.tsx'), 'utf8');

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  if (start < 0) return '';
  const open = source.indexOf('{', start);
  if (open < 0) return '';
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = open; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { quote = ch; continue; }
    if (ch === '{') depth++;
    if (ch === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  return '';
}

function compileLean(source) {
  const fn = extractFunction(source, 'leanSecondBrainIndex');
  if (!fn) throw new Error('leanSecondBrainIndex helper missing');
  const js = fn
    .replace('function leanSecondBrainIndex(raw: string): string', 'function leanSecondBrainIndex(raw)')
    .replace(/const entries: string\[\]/g, 'const entries');
  return Function(`${js}; return leanSecondBrainIndex;`)();
}

function normalizeFixtureWs(value) {
  return String(value || '').replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase();
}

function compileEpisodeWsKey(source, sessions) {
  const fn = extractFunction(source, 'episodeWsKey');
  if (!fn) throw new Error('episodeWsKey helper missing');
  const js = fn
    .replace('function episodeWsKey(ep: Episode): string', 'function episodeWsKey(ep)')
    .replace('new Map<string, string>()', 'new Map()')
    .replace(
      'readJson<{ sessions?: Array<{ id: string; workspaceDir?: string }> }>(storeFile, {})',
      'readJson(storeFile, {})',
    );
  return Function(
    'normalizeWsKey',
    'readJson',
    'storeFile',
    `let _epWsKeyStoreCache = null;\n${js}\nreturn episodeWsKey;`,
  )(normalizeFixtureWs, () => ({ sessions }), 'fixture-store.json');
}

function compileRecallScope(source) {
  const recall = source.slice(source.indexOf('function recallEpisodes'), source.indexOf('\ninterface HookCfg'));
  const match = recall.match(/const eps = loadEpisodes\(\)\.filter\(\(ep\) => ([^;\n]+)\);/);
  if (!match) throw new Error('recallEpisodes workspace predicate missing');
  return Function('episodeWsKey', 'workspaceKey', 'ep', `return (${match[1]});`);
}

function recallFixtureErrors(source) {
  const errors = [];
  const sessions = [
    { id: 'legacy-same', workspaceDir: 'C:\\Repo' },
    { id: 'legacy-other', workspaceDir: 'D:\\Other' },
  ];
  let episodeWsKey;
  let inScope;
  try {
    episodeWsKey = compileEpisodeWsKey(source, sessions);
    inScope = compileRecallScope(source);
  } catch (error) {
    return [`recall executable fixture: ${error.message}`];
  }
  const episodes = [
    { id: 'explicit-same', workspaceDir: 'c:\\repo' },
    { id: 'legacy-same-episode', sessionId: 'legacy-same' },
    { id: 'explicit-mismatch', sessionId: 'legacy-same', workspaceDir: 'D:\\Other' },
    { id: 'legacy-other-episode', sessionId: 'legacy-other' },
    { id: 'legacy-unresolved', sessionId: 'missing-session' },
    { id: 'legacy-missing' },
  ];
  try {
    const scopedIds = episodes
      .filter((ep) => inScope(episodeWsKey, normalizeFixtureWs('C:\\Repo'), ep))
      .map((ep) => ep.id);
    const expectedScoped = ['explicit-same', 'legacy-same-episode'];
    if (JSON.stringify(scopedIds) !== JSON.stringify(expectedScoped)) {
      errors.push(`scoped fixture expected ${expectedScoped.join(',')} but got ${scopedIds.join(',')}`);
    }
    const globalIds = episodes
      .filter((ep) => inScope(episodeWsKey, '', ep))
      .map((ep) => ep.id);
    if (JSON.stringify(globalIds) !== JSON.stringify(episodes.map((ep) => ep.id))) {
      errors.push('unscoped fixture must remain global');
    }
  } catch (error) {
    errors.push(`recall executable fixture: ${error.message}`);
  }
  return errors;
}

function violations(mainSource, chatSource) {
  const errors = [];
  let mainLean;
  let chatLean;
  try { mainLean = compileLean(mainSource); } catch (error) { errors.push(`main helper: ${error.message}`); }
  try { chatLean = compileLean(chatSource); } catch (error) { errors.push(`ChatPane helper: ${error.message}`); }
  const fixture = [
    '# Brain index — typed catalog',
    '| Page | Type | Category | Tags | Confidence | Updated |',
    '| --- | --- | --- | --- | --- | --- |',
    '| [[wiki/example.md]] | synthesis | [[categories/Syntheses]] | rce, huntr, cve-2025-32434 | high | 2026-07-25 |',
  ].join('\n');
  for (const [label, lean] of [['main', mainLean], ['ChatPane', chatLean]]) {
    if (!lean) continue;
    const output = lean(fixture);
    if (!output.includes('[[wiki/example.md]]') || !output.includes('synthesis') || !output.includes('2026-07-25')) {
      errors.push(`${label} lean catalog drops page/type/date`);
    }
    if (/Tags|cve-|\brce\b|huntr/i.test(output)) errors.push(`${label} lean catalog leaks tags`);
  }
  if (!/leanSecondBrainIndex\(fs\.readFileSync\(ip,\s*['"]utf-8['"]\)\)/.test(mainSource)) {
    errors.push('subagent second_brain injection does not use leanSecondBrainIndex');
  }
  if (!/brainIndex\s*=\s*leanSecondBrainIndex\(idx\)/.test(chatSource)) {
    errors.push('ChatPane second_brain injection does not use leanSecondBrainIndex');
  }
  const recall = mainSource.slice(mainSource.indexOf('function recallEpisodes'), mainSource.indexOf('\ninterface HookCfg'));
  if (!/function recallEpisodes\(query: string, k: number, workspaceDir\?: string\)/.test(recall)) {
    errors.push('recallEpisodes lacks current-workspace parameter');
  }
  if (!/!workspaceKey\s*\|\|\s*episodeWsKey\(ep\)\s*===\s*workspaceKey/.test(recall)) {
    errors.push('recall workspace filter must resolve every scoped episode through episodeWsKey');
  }
  errors.push(...recallFixtureErrors(mainSource));
  if (!/recallEpisodes\(qtext,\s*3,\s*payload\.cwd\)/.test(mainSource)) {
    errors.push('auto-recall does not pass the current workspace');
  }
  return errors;
}

const errors = violations(main, chat);
if (errors.length) {
  console.error('check-brain-pointer-lean: FAIL');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const recallMutants = [
  [
    '!workspaceKey || episodeWsKey(ep) === workspaceKey',
    '!workspaceKey || !ep.workspaceDir || normalizeWsKey(ep.workspaceDir) === workspaceKey',
    'permissive missing-workspace filter',
  ],
  [
    "return _epWsKeyStoreCache.map.get(ep.sessionId) || '';",
    "return '';",
    'legacy sessionId backfill removal',
  ],
  [
    '!workspaceKey || episodeWsKey(ep) === workspaceKey',
    'episodeWsKey(ep) === workspaceKey',
    'unscoped global recall removal',
  ],
];
for (const [from, to, label] of recallMutants) {
  if (!main.includes(from)) throw new Error(`recall mutant target missing: ${label}`);
  const mutant = main.replace(from, to);
  if (violations(mutant, chat).length === 0) throw new Error(`recall mutation escaped: ${label}`);
}
const brainMutant = main.replace('return entries.join', "entries.push('- cve-2025-32434 | rce | 2026-07-25');\n  return entries.join");
if (!violations(brainMutant, chat).some((error) => error.includes('leaks tags'))) {
  throw new Error('brain-tag leakage mutation escaped');
}

console.log('check-brain-pointer-lean: PASS (lean brain pointer; scoped recall resolves legacy sessions and fails unresolved episodes closed; unscoped recall stays global)');
