import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicWriteJsonSync, atomicWriteFileSync } from './lib/atomic-release.mjs';

export const RELEASE_HISTORY_SCHEMA_VERSION = 1;
export const RELEASE_HISTORY_MAX_RELEASES = 300;
export const RELEASE_HISTORY_MAX_BYTES = 2 * 1024 * 1024;

const VERSION_RE = /^\d+\.\d+\.\d+$/;
const STRICT_HEADING_RE = /^## v(\d+\.\d+\.\d+)(?: \((\d{4}-\d{2}-\d{2})\))?(?:\s+(?:—|-)\s+(.+))?\s*$/;
const LEGACY_HEADING_RE = /^## (Session\b[^\n]*?)(?:→|->)\s*v(\d+\.\d+\.\d+)\b[^\n]*$/i;
export const RELEASE_DETAIL_FALLBACK = 'Details weren’t recorded for this release.';

                                                                                   
                                                                                 
const INTERNAL_ONLY_RE = /(?:^|\b)(?:evidence|verification|ship evidence|release evidence|guards? pass|checks? pass|tested|test(?:s|ing)? pass|typescript exit|tsc\b|build pass|self-test|oracle|mutation(?:s| testing)?|artifact(?: sha)?|sha-?256|sourcecommit|release commit|ledger commit|feature commit|auto-recorded at publish|published from|backfill(?:ed| provenance)?|provenance|close-?out|audit (?:closure|ledger|lane|finding)|accepted findings|tracked files|zero unread|operator(?:-reported| asked| said| called| action| directive| complaint)|user (?:reported|said|asked|complaint)|delegation|delegated|orchestrator|worker lane|sub-?agent lane|verified every claim|own run|hand-edited|root cause \(proven|internal-only|standing orders?)\b/i;
const PROCESS_DETAIL_RE = /(?:\b(?:gpt|claude|grok|kimi|opus|fable)-[\w.-]+\s+worker\b|\bworker\b.*\b(?:owned|lane|verifier|delegat|orchestrat|model)\b|\b(?:lane|orchestrator)\b.*\b(?:worker|verified|owned|edit)\b)/i;
const SOURCE_PATH_RE = /(?:^|[\s(`'"])(?:(?:[a-z]:[\\/]|\.\.?[\\/]|~[\\/])[^\s)`'"]+|(?:src|electron|scripts|build|docs|\.agent|\.apex|release|tradingterm)[\\/][^\s)`'"]+|[\w.-]+\.(?:mjs|cjs|js|jsx|ts|tsx|py|ps1|json|md|yml|yaml)(?::\d+)?)(?=$|[\s,;:)`'"])/i;
const FILE_LINE_RE = /\b(?:file|line|lines?)\s+\d+(?:[-:]\d+)?\b/i;
const SECRET_OR_IDENTITY_RE = /(?:\b(?:email|oauth uuid|account uuid|user id|org id|token|password|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|secret)\s*[:=]|\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b|\b(?:sk|pk|rk)_(?:live|test)_[a-z0-9_-]{12,}\b|\bsk-[a-z0-9_-]{16,}\b|\bBearer\s+[a-z0-9._~+\/-]{16,}=*|\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b)/i;
const EMOJI_STATUS_RE = /^(?:[\u2705\u274c\u26a0\uFE0F\u{1F300}-\u{1FAFF}]|\p{Extended_Pictographic})/u;
const GENERIC_TITLE_RE = /^(?:#?\s*)?(?:apex(?:\s+prod)?\s+)?v?\d+\.\d+\.\d+(?:\s*[-\u2014]\s*\d{4}-\d{2}-\d{2})?[.!]?$/i;
const INTERNAL_TITLE_RE = /\b(?:audit|provenance|total-verify|close-?out|repair wave|ledger|backfill|orchestrat|delegat|guard|test|build|commit|internal|operator asks?|root-?fix)\b/i;
const INTERNAL_TECH_RE = /(?:\b(?:evidence|verification|guards?|checks?|tests?|testing|tsc|typescript|self-test|oracle|probe|artifact|sha-?256|sourcecommit|commits?|backfill|provenance|audit|ledger|tracked files?|accepted findings?|operator|complaint|delegation|delegated|orchestrator|orchestration|worker lanes?|sub-?agent lanes?|internal)\b|\b(?:electron|src|scripts|build|docs|\.agent|\.apex|release|tradingterm)\/|\b(?:own run|hand-edited|verified every claim|found by my|honest note|cross-model verdict|queued for \d|not yet built)\b|\b[0-9a-f]{7,64}\b)/i;
const DIRECT_QUOTE_RE = /(?:\b(?:you|user|operator)\s+(?:said|asked|reported|called)|\byour complaint\b|^[^.!?]{0,60}:\s*[\u201c\u201d"])/i;
const SECRET_REPLACEMENTS = [
  [/\b(?:sk|pk|rk)_(?:live|test)_[a-z0-9_-]{12,}\b/gi, '[redacted]'],
  [/\bsk-[a-z0-9_-]{16,}\b/gi, '[redacted]'],
  [/\bBearer\s+[a-z0-9._~+\/-]{16,}=*/gi, 'Bearer [redacted]'],
  [/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[redacted-email]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi, '[redacted-id]'],
  [/([?&](?:token|key|secret|password)=)[^&#\s]+/gi, '$1[redacted]'],
  [/\b((?:api[_-]?key|access[_-]?token|refresh[_-]?token|password|secret)\s*[:=]\s*)[^\s,;]+/gi, '$1[redacted]'],
  [/published from release commit.*$/i, ''],
  [/sha256.*$/i, ''],
  [/commit [0-9a-f]{7,}/gi, ''],
	];

function bounded(value, max) {
  const text = String(value || '').trim();
  return text.length <= max ? text : text.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
}

export function sanitizeReleaseText(value, max = 500) {
  let text = String(value || '')
    .replace(/\r?\n/g, ' ')
    .replace(/^#{1,6}\s+/, '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/`{1,3}([^`]*)`{1,3}/g, '$1')
    .replace(/[*_~]/g, '')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
  for (const [pattern, replacement] of SECRET_REPLACEMENTS) text = text.replace(pattern, replacement);
  return bounded(text.replace(/\s+/g, ' '), max);
}

export function isInternalReleaseText(value) {
  const text = String(value || '').trim();
  return !text
    || INTERNAL_ONLY_RE.test(text)
    || INTERNAL_TECH_RE.test(text)
    || DIRECT_QUOTE_RE.test(text)
    || PROCESS_DETAIL_RE.test(text)
    || SOURCE_PATH_RE.test(text)
    || FILE_LINE_RE.test(text)
    || SECRET_OR_IDENTITY_RE.test(text)
    || EMOJI_STATUS_RE.test(text);
}

function publicTitle(value, version) {
  const title = sanitizeReleaseText(value, 240);
  if (!/[\p{L}\p{N}]/u.test(title) || GENERIC_TITLE_RE.test(title) || INTERNAL_TITLE_RE.test(title) || isInternalReleaseText(title)) {
    return `Apex v${version}`;
  }
  return title;
}

function stripTrailingInternalDetail(value) {
  return String(value || '')
    .replace(/^(?:Evidence|Verification|Ship evidence|Release evidence)\s*:.*$/i, '')
    .replace(/\s+(?:Evidence|Verification|Ship evidence|Release evidence)\s*:.*$/i, '')
    .trim();
}

function semverParts(version) {
  return version.split('.').map((part) => Number.parseInt(part, 10));
}

function isIsoDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function newestFirst(a, b) {
  const left = semverParts(a.version);
  const right = semverParts(b.version);
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return right[i] - left[i];
  }
  return a.sourceIndex - b.sourceIndex;
}

function legacyTitle(heading) {
  return heading
    .replace(/^Session\s+/i, '')
    .replace(/^\d{4}-\d{2}(?:-\d{2})?(?:\/\d{1,2})?\s+(?:CDT|CST|UTC)?\s*(?:\([^)]*\))?\s*[-—]?\s*/i, '')
    .trim();
}

function parseHeading(line, index) {
  const strict = line.match(STRICT_HEADING_RE);
  if (strict) {
    return {
      version: strict[1],
      date: strict[2] || '',
      title: publicTitle(strict[3], strict[1]),
      sourceIndex: index,
    };
  }
  const legacy = line.match(LEGACY_HEADING_RE);
  if (!legacy) return null;
  return {
    version: legacy[2],
    date: legacy[1].match(/\b(\d{4}-\d{2}-\d{2})\b/)?.[1] || '',
    title: publicTitle(legacyTitle(legacy[1]), legacy[2]),
    sourceIndex: index,
  };
}

function safeItem(line) {
  const raw = stripTrailingInternalDetail(line.replace(/^\s*(?:[-*+] |\d+[.)] )/, ''));
  if (isInternalReleaseText(raw)) return '';
  const text = sanitizeReleaseText(raw, 500);
  if (!/[\p{L}\p{N}]/u.test(text) || isInternalReleaseText(text)) return '';
  if (/^(?:npm|node|npx|git)\b/i.test(text)) return '';
  return text;
}

function parseBody(lines, start, end) {
  const categories = [];
  let current = { name: 'Changes', items: [] };
  categories.push(current);
  for (let i = start; i < end; i += 1) {
    const category = lines[i].match(/^###\s+(.+)\s*$/);
    if (category) {
      const candidate = sanitizeReleaseText(category[1], 80);
      const name = candidate && !isInternalReleaseText(candidate) ? candidate : 'Changes';
      current = { name, items: [] };
      categories.push(current);
      continue;
    }
    if (!/^\s*(?:[-*+] |\d+[.)] )/.test(lines[i])) continue;
    const item = safeItem(lines[i]);
    if (item && current.items.length < 40) current.items.push(item);
  }
  return categories.filter((category) => category.items.length).slice(0, 16);
}

function withFallbackDetail(categories) {
  return categories.filter((category) => category.items.length).slice(0, 16);
}

function publicSummary(value, title) {
  const summary = sanitizeReleaseText(stripTrailingInternalDetail(value), 600);
  return summary && !isInternalReleaseText(summary) ? summary : title;
}

function releaseFromPending(pending, sourceIndex) {
  if (!pending || !VERSION_RE.test(String(pending.version || ''))) return null;
  const version = String(pending.version);
  const rawNotes = String(pending.notes || '').replace(/\r\n/g, '\n').trim();
  if (!rawNotes) return null;
  const lines = rawNotes.split('\n');
  const categories = [];
  let current = { name: 'Changes', items: [] };
  categories.push(current);
  for (const line of lines) {
    const heading = line.match(/^##\s+(.+)$/);
    if (heading) {
      const candidate = sanitizeReleaseText(heading[1], 80);
      const name = candidate && !isInternalReleaseText(candidate) ? candidate : 'Changes';
      current = { name, items: [] };
      categories.push(current);
      continue;
    }
    if (!/^\s*(?:[-*+] |\d+[.)] )/.test(line)) continue;
    const item = safeItem(line);
    if (item && current.items.length < 40) current.items.push(item);
  }
  let populated = withFallbackDetail(categories);
  if (!populated.length && lines.length === 1) {
    const proseItem = safeItem(`- ${rawNotes}`);
    if (proseItem) populated = [{ name: 'Changes', items: [proseItem] }];
  }
  if (!populated.length) return null;
  const firstItem = populated[0].items[0];
  const headingLine = lines.find((line) => /^#\s+/.test(line)) || '';
  const title = publicTitle(headingLine || firstItem, version);
  return {
    version,
    date: isIsoDate(String(pending.date || '')) ? String(pending.date) : '',
    title,
    summary: publicSummary(firstItem, title),
    categories: populated,
    sourceIndex,
  };
}

export function parseReleaseHistory(markdown, options = {}) {
  if (typeof markdown !== 'string') throw new TypeError('release ledger must be a string');
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const headings = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (/^##\s+Unreleased\b/i.test(lines[i])) continue;
    const heading = parseHeading(lines[i], i);
    if (heading) headings.push(heading);
  }

  const releases = headings.map((heading, headingIndex) => {
    let end = lines.length;
    for (let i = heading.sourceIndex + 1; i < lines.length; i += 1) {
      if (/^##\s+/.test(lines[i])) {
        end = i;
        break;
      }
    }
    const categories = withFallbackDetail(parseBody(lines, heading.sourceIndex + 1, end));
    if (!categories.length) return null;
    const firstItem = categories[0].items[0];
    return {
      version: heading.version,
      date: heading.date,
      title: heading.title,
      summary: publicSummary(firstItem, heading.title),
      categories,
      sourceIndex: heading.sourceIndex + headingIndex / 1000,
    };
  }).filter(Boolean);

  const pending = releaseFromPending(options.pending, Number.MAX_SAFE_INTEGER);
  if (pending) releases.push(pending);
  releases.sort(newestFirst);
  const seen = new Set();
  const deduped = [];
  for (const release of releases) {
    if (seen.has(release.version)) continue;
    seen.add(release.version);
    const { sourceIndex: _sourceIndex, ...clean } = release;
    deduped.push(clean);
    if (deduped.length === RELEASE_HISTORY_MAX_RELEASES) break;
  }

  const currentVersion = VERSION_RE.test(String(options.currentVersion || ''))
    ? String(options.currentVersion)
    : deduped[0]?.version || '';
  const result = { schemaVersion: RELEASE_HISTORY_SCHEMA_VERSION, currentVersion, releases: deduped };
  validateReleaseHistory(result);
  return result;
}

export function validateReleaseHistory(value) {
  if (!value || value.schemaVersion !== RELEASE_HISTORY_SCHEMA_VERSION) throw new Error('release history schemaVersion must be 1');
  if (!VERSION_RE.test(String(value.currentVersion || ''))) throw new Error('release history currentVersion is malformed');
  if (!Array.isArray(value.releases) || value.releases.length < 1 || value.releases.length > RELEASE_HISTORY_MAX_RELEASES) {
    throw new Error(`release history must contain 1-${RELEASE_HISTORY_MAX_RELEASES} releases`);
  }
  const seen = new Set();
  let previousVersion = null;
  for (const release of value.releases) {
    if (!VERSION_RE.test(String(release?.version || '')) || seen.has(release.version)) throw new Error('release history has a malformed or duplicate version');
    if (previousVersion && newestFirst({ version: previousVersion, sourceIndex: 0 }, { version: release.version, sourceIndex: 1 }) > 0) {
      throw new Error('release history is not newest-first');
    }
    previousVersion = release.version;
    seen.add(release.version);
    if (!(release.date === '' || isIsoDate(release.date))) throw new Error(`release ${release.version} has a malformed date`);
    if (typeof release.title !== 'string' || release.title.length > 240 || sanitizeReleaseText(release.title, 240) !== release.title || isInternalReleaseText(release.title)) throw new Error(`release ${release.version} has a malformed or internal title`);
    if (typeof release.summary !== 'string' || release.summary.length > 600 || sanitizeReleaseText(release.summary, 600) !== release.summary || isInternalReleaseText(release.summary)) throw new Error(`release ${release.version} has a malformed or internal summary`);
    if (!Array.isArray(release.categories) || release.categories.length < 1 || release.categories.length > 16) throw new Error(`release ${release.version} has malformed categories`);
    for (const category of release.categories) {
      if (!category || typeof category.name !== 'string' || !category.name || category.name.length > 80 || sanitizeReleaseText(category.name, 80) !== category.name || isInternalReleaseText(category.name)) throw new Error(`release ${release.version} has a malformed or internal category`);
      if (!Array.isArray(category.items) || category.items.length < 1 || category.items.length > 40 || category.items.some((item) => (
        typeof item !== 'string' || !item || item.length > 500 || sanitizeReleaseText(item, 500) !== item || isInternalReleaseText(item)
      ))) {
        throw new Error(`release ${release.version} has malformed category items`);
      }
    }
  }
  if (!seen.has(value.currentVersion)) throw new Error('release history currentVersion is not represented');
  const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (bytes > RELEASE_HISTORY_MAX_BYTES) throw new Error(`release history exceeds ${RELEASE_HISTORY_MAX_BYTES} bytes`);
  return value;
}

export function renderChangelog(history) {
  validateReleaseHistory(history);
  const lines = [
    '# Changelog',
    '',
    '> Generated automatically. Do not edit by hand.',
    '',
  ];
  for (const release of history.releases) {
    lines.push(`## v${release.version}${release.date ? ` (${release.date})` : ''} - ${release.title}`, '');
    const firstBullet = release.categories.flatMap((category) => category.items)[0] || '';
    if (release.summary && release.summary !== release.title && release.summary !== firstBullet) lines.push(release.summary, '');
    for (const category of release.categories) {
      if (release.categories.length > 1 || category.name !== 'Changes') lines.push(`### ${category.name}`, '');
      for (const item of category.items) lines.push(`- ${item}`);
      if (category.items.length) lines.push('');
    }
  }
  return lines.join('\n').trimEnd() + '\n';
}

export function generateReleaseHistory(options = {}) {
  const root = path.resolve(options.root || path.join(path.dirname(fileURLToPath(import.meta.url)), '..'));
  const inputPath = path.resolve(options.inputPath || path.join(root, 'ROADMAP-DONE.md'));
  const jsonPath = path.resolve(options.jsonPath || path.join(root, 'build', 'generated', 'release-history.json'));
  const changelogPath = path.resolve(options.changelogPath || path.join(root, 'CHANGELOG.md'));
  const canonicalJsonPath = path.join(root, 'build', 'generated', 'release-history.json');
  const canonicalChangelogPath = path.join(root, 'CHANGELOG.md');
  const staleGeneratedJsonTemp = path.join(root, 'build', 'generated', 'release-history.tmp.json');
  const staleRootChangelogTemp = path.join(root, 'CHANGELOG.tmp.md');
  if (jsonPath === canonicalJsonPath) fs.rmSync(staleGeneratedJsonTemp, { force: true });
  if (changelogPath === canonicalChangelogPath) fs.rmSync(staleRootChangelogTemp, { force: true });
  const history = parseReleaseHistory(fs.readFileSync(inputPath, 'utf8'), {
    currentVersion: options.currentVersion,
    pending: options.pending,
  });
  fs.mkdirSync(path.dirname(jsonPath), { recursive: true });
  fs.mkdirSync(path.dirname(changelogPath), { recursive: true });
  atomicWriteJsonSync(jsonPath, history);
  atomicWriteFileSync(changelogPath, renderChangelog(history));
  validateReleaseHistory(JSON.parse(fs.readFileSync(jsonPath, 'utf8')));
  return { history, inputPath, jsonPath, changelogPath };
}

function cliOptions(argv) {
  const values = new Map();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const split = arg.indexOf('=');
    if (split >= 0) values.set(arg.slice(2, split), arg.slice(split + 1));
    else if (argv[i + 1] && !argv[i + 1].startsWith('--')) values.set(arg.slice(2), argv[++i]);
  }
  return values;
}

const isDirectExecution = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectExecution) {
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
  const args = cliOptions(process.argv.slice(2));
  const packageVersion = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  const currentVersion = args.get('current-version') || packageVersion;
  const pendingNotes = args.get('pending-notes') || process.env.CAB_PACKAGE_RELEASE_NOTES || '';
  const result = generateReleaseHistory({
    root,
    inputPath: args.get('input'),
    jsonPath: args.get('json'),
    changelogPath: args.get('changelog'),
    currentVersion,
    pending: pendingNotes ? { version: currentVersion, notes: pendingNotes, date: args.get('pending-date') } : undefined,
  });
  console.log(`release-history: ${result.history.releases.length} releases -> ${result.jsonPath}`);
  console.log(`release-history: changelog -> ${result.changelogPath}`);
}
