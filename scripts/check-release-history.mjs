import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {
  RELEASE_DETAIL_FALLBACK,
  RELEASE_HISTORY_MAX_BYTES,
  RELEASE_HISTORY_MAX_RELEASES,
  generateReleaseHistory,
  isInternalReleaseText,
  parseReleaseHistory,
  renderChangelog,
  sanitizeReleaseText,
  validateReleaseHistory,
} from './release-history.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let assertions = 0;
function check(value, message) {
  assert.ok(value, message);
  assertions += 1;
}
function equal(actual, expected, message) {
  assert.equal(actual, expected, message);
  assertions += 1;
}
function rejects(fn, pattern, message) {
  assert.throws(fn, pattern, message);
  assertions += 1;
}

const fixture = `# Ledger

## v2.0.0 (2026-08-02) — Better conversations
### Product
- Added the real feature.
- Evidence: node check-feature.mjs PASS
- Your complaint: "the worker ignored me."
- Delegation: orchestrator assigned src/App.tsx:44 to a GPT worker.
- ✅ ALL 99 guards pass; npx tsc -b clean.
- Published from release commit abcdef123 with sha256 deadbeef.
- operator@example.com OAuth UUID: 13572468-9abc-4def-8123-456789abcdef
- <script>alert("raw")</script> Safe text with api_key=super-secret-value

## Unreleased (2026-08-03): private work
- Must not ship.

## v1.9.0 (2026-08-01) — full-product audit closure
- Verification: build and tests pass.

## Session 2026-07-10 CDT (cont) - Legacy launch -> v1.8.0
- Shipped the legacy behavior.

## v1.9.0 (2026-07-31) — Duplicate older entry
- This duplicate must lose.

## v1.2 (2026-07-01) — malformed
- Must not parse.
`;

const parsed = parseReleaseHistory(fixture, { currentVersion: '2.0.0' });
equal(parsed.schemaVersion, 1, 'schema version');
equal(parsed.currentVersion, '2.0.0', 'current version');
assert.deepEqual(parsed.releases.map((release) => release.version), ['2.0.0', '1.9.0', '1.8.0']);
assertions += 1;
equal(parsed.releases[0].title, 'Better conversations', 'public title retained');
equal(parsed.releases[0].categories[0].items[0], 'Added the real feature.', 'public feature retained');
equal(parsed.releases[1].title, 'Duplicate older entry', 'public duplicate replaces omitted internal-only entry');
equal(parsed.releases[1].categories[0].items[0], 'This duplicate must lose.', 'public duplicate detail retained');
equal(parsed.releases[2].date, '2026-07-10', 'legacy date');
equal(parsed.releases[2].title, 'Legacy launch', 'legacy title');
const fixtureOutput = JSON.stringify(parsed);
for (const phrase of [
  'Must not ship',
  'check-feature',
  'Your complaint',
  'Delegation',
  'orchestrator',
  'src/App.tsx',
  'guards pass',
  'tsc',
  'release commit',
  'sha256',
  'operator@example.com',
  '13572468',
  'super-secret-value',
  '<script>',
]) check(!fixtureOutput.toLowerCase().includes(phrase.toLowerCase()), `fixture strips ${phrase}`);

const pending = parseReleaseHistory(fixture, {
  currentVersion: '2.1.0',
  pending: { version: '2.1.0', date: '2026-08-03', notes: 'Improved startup reliability.' },
});
equal(pending.releases[0].version, '2.1.0', 'pending overlay is newest');
equal(pending.releases[0].summary, 'Improved startup reliability.', 'pending public prose preserved');

rejects(() => parseReleaseHistory(fixture, {
  currentVersion: '2.1.0',
  pending: { version: '2.1.0', date: '2026-08-03', notes: '- Evidence: all checks pass' },
}), /currentVersion is not represented/, 'internal-only pending notes cannot fabricate a public release');

const existingWins = parseReleaseHistory(fixture, {
  currentVersion: '2.0.0',
  pending: { version: '2.0.0', notes: 'Pending duplicate must lose' },
});
equal(existingWins.releases[0].title, 'Better conversations', 'ledger entry wins over pending duplicate');

const many = Array.from({ length: RELEASE_HISTORY_MAX_RELEASES + 25 }, (_, index) => {
  const major = 400 - index;
  return `## v${major}.0.0 (2026-08-03) — Release ${major}\n- ${'x'.repeat(900)}`;
}).join('\n\n');
const bounded = parseReleaseHistory(many, { currentVersion: '400.0.0' });
equal(bounded.releases.length, RELEASE_HISTORY_MAX_RELEASES, 'release count bounded');
check(bounded.releases.every((release) => release.categories.every((category) => category.items.every((item) => item.length <= 500))), 'items bounded');
check(Buffer.byteLength(JSON.stringify(bounded), 'utf8') <= RELEASE_HISTORY_MAX_BYTES, 'JSON byte budget');

equal(sanitizeReleaseText('hello <b>world</b>', 200), 'hello world', 'ordinary prose sanitized');
check(!sanitizeReleaseText('Bearer abcdefghijklmnopqrstuvwxyz', 200).includes('abcdefghijklmnopqrstuvwxyz'), 'bearer token redacted');

rejects(() => validateReleaseHistory({ ...parsed, schemaVersion: 2 }), /schemaVersion/, 'malformed schema rejected');
rejects(() => validateReleaseHistory({ ...parsed, currentVersion: 'bad' }), /currentVersion/, 'malformed current version rejected');
rejects(() => validateReleaseHistory({ ...parsed, releases: [] }), /must contain/, 'empty history rejected');
const duplicateMutation = structuredClone(parsed);
duplicateMutation.releases.push(structuredClone(duplicateMutation.releases[0]));
rejects(() => validateReleaseHistory(duplicateMutation), /duplicate/, 'duplicate mutation rejected');
const oversizedMutation = structuredClone(parsed);
oversizedMutation.releases[0].categories = [{ name: 'Changes', items: Array.from({ length: 41 }, () => 'item') }];
rejects(() => validateReleaseHistory(oversizedMutation), /category items/, 'item-count mutation rejected');
const undatedMutation = structuredClone(parsed);
undatedMutation.releases[0].date = '';
equal(validateReleaseHistory(undatedMutation), undatedMutation, 'canonical validator accepts an empty date');

const schemaMutations = [
  ['current version absent', (history) => { history.currentVersion = '9.9.9'; }, /not represented/],
  ['non-ISO date', (history) => { history.releases[0].date = '2026-02-30'; }, /malformed date/],
  ['title over 240', (history) => { history.releases[0].title = 'x'.repeat(241); }, /title/],
  ['summary over 600', (history) => { history.releases[0].summary = 'x'.repeat(601); }, /summary/],
  ['empty categories', (history) => { history.releases[0].categories = []; }, /categories/],
  ['more than 16 categories', (history) => {
    history.releases[0].categories = Array.from({ length: 17 }, (_, index) => ({ name: `Category ${index}`, items: ['item'] }));
  }, /categories/],
  ['empty category name', (history) => { history.releases[0].categories[0].name = ''; }, /category/],
  ['category name over 80', (history) => { history.releases[0].categories[0].name = 'x'.repeat(81); }, /category/],
  ['empty category items', (history) => { history.releases[0].categories[0].items = []; }, /category items/],
  ['empty item', (history) => { history.releases[0].categories[0].items[0] = ''; }, /category items/],
  ['item over 500', (history) => { history.releases[0].categories[0].items[0] = 'x'.repeat(501); }, /category items/],
];
for (const [label, mutate, pattern] of schemaMutations) {
  const mutation = structuredClone(parsed);
  mutate(mutation);
  rejects(() => validateReleaseHistory(mutation), pattern, `bounded schema rejects ${label}`);
}

const internalMutations = [
  'Evidence: node scripts/check-release-history.mjs PASS',
  'Your complaint: "this broke again."',
  'Delegation: orchestrator gave the worker src/App.tsx:44.',
  '✅ all guards pass and tsc is clean',
  'Published from release commit abcdef123 with sha256 deadbeef',
  'operator@example.com',
];
for (const phrase of internalMutations) {
  const mutation = structuredClone(parsed);
  mutation.releases[0].categories[0].items[0] = phrase;
  rejects(() => validateReleaseHistory(mutation), /category items/, `mutation rejected: ${phrase}`);
}

const changelog = renderChangelog(parsed);
check(changelog.startsWith('# Changelog\n'), 'changelog heading');
check(changelog.includes('Generated automatically'), 'neutral generated notice');
check(!changelog.includes('ROADMAP-DONE.md'), 'source ledger path hidden');
check(!changelog.includes('scripts/release-history.mjs'), 'generator path hidden');
check(!/[\u2013\u2014]/u.test(changelog), 'generated changelog uses plain punctuation');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-release-history-check-'));
const tempJson = path.join(tempRoot, 'release-history.json');
const tempLog = path.join(tempRoot, 'CHANGELOG.md');
const gen = generateReleaseHistory({
  jsonPath: tempJson,
  changelogPath: tempLog,
  currentVersion: JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version,
});
check(fs.existsSync(gen.jsonPath), 'atomic json written');
check(fs.existsSync(gen.changelogPath), 'atomic changelog written');
check(!fs.readdirSync(tempRoot).some((name) => /^\..*\.tmp$/.test(name)), 'no atomic temp residue');

const packageSource = fs.readFileSync(path.join(root, 'scripts', 'package.mjs'), 'utf8');
const publishSource = fs.readFileSync(path.join(root, 'scripts', 'publish-update.mjs'), 'utf8');
const generatorSource = fs.readFileSync(path.join(root, 'scripts', 'release-history.mjs'), 'utf8');
const runtimeSource = fs.readFileSync(path.join(root, 'electron', 'releaseHistory.ts'), 'utf8');
const aboutSource = fs.readFileSync(path.join(root, 'src', 'components', 'AboutModal.tsx'), 'utf8');
const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

function loadRuntimeHarness(fsOverrides = {}) {
  const outputText = ts.transpileModule(runtimeSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const runtimeFs = Object.assign(Object.create(fs), fsOverrides);
  const moduleRecord = { exports: {} };
  const context = vm.createContext({
    module: moduleRecord,
    exports: moduleRecord.exports,
    require: (id) => {
      if (id === 'fs') return runtimeFs;
      if (id === 'path') return path;
      if (id === 'electron') return { app: { isPackaged: false, getVersion: () => packageJson.version } };
      throw new Error(`unexpected runtime dependency: ${id}`);
    },
    process: { cwd: () => root, resourcesPath: root },
    Buffer,
    console,
  });
  new vm.Script(outputText, { filename: 'releaseHistory.runtime.cjs' }).runInContext(context);
  return moduleRecord.exports;
}

const runtimeValidator = loadRuntimeHarness();
check(runtimeValidator.validateReleaseHistory(parsed), 'runtime accepts canonical bounded schema');
check(runtimeValidator.validateReleaseHistory(undatedMutation), 'runtime accepts an empty date');
for (const [label, mutate] of schemaMutations) {
  const mutation = structuredClone(parsed);
  mutate(mutation);
  check(!runtimeValidator.validateReleaseHistory(mutation), `runtime bounded schema rejects ${label}`);
}

let oversizedReadAttempted = false;
const oversizedRuntime = loadRuntimeHarness({
  existsSync: () => true,
  statSync: () => ({ size: RELEASE_HISTORY_MAX_BYTES + 1 }),
  readFileSync: () => {
    oversizedReadAttempted = true;
    throw new Error('oversized file was read');
  },
});
const oversizedResult = oversizedRuntime.readReleaseHistory();
check(oversizedResult.ok === false && /2 MiB/.test(oversizedResult.error), 'runtime rejects release history over 2 MiB');
check(!oversizedReadAttempted, 'runtime rejects oversized file before read/parse');

for (const marker of [
  'generateReleaseHistory({',
  'validateReleaseHistory(',
  'RELEASE_HISTORY_RESOURCE_SRC',
  "'release-history.json'",
  'extraResource:',
  'validatePackagedReleaseHistory(out[0])',
  'atomicWriteJsonSync',
]) check(packageSource.includes(marker), `package source contract: ${marker}`);
for (const marker of [
  'RELEASE_DETAIL_FALLBACK, generateReleaseHistory, parseReleaseHistory',
  'recordInLedger(version, notes, root)',
  'releaseHistoryRegenerated',
  'RELEASE_HISTORY_GENERATED_PATHS',
  'regenerated CHANGELOG.md',
  'promoteReleaseTransaction',
]) check(publishSource.includes(marker), `publish source contract: ${marker}`);
check(!/(?:fetch\s*\(|https?:\/\/|node:https|node:http)/.test(generatorSource), 'generator is offline');
check(generatorSource.includes('atomicWriteJsonSync') && generatorSource.includes('atomicWriteFileSync'), 'generator uses atomic writers');

function auditHardeningSources(sources) {
  assert.ok(sources.generator.includes("const staleGeneratedJsonTemp = path.join(root, 'build', 'generated', 'release-history.tmp.json');"), 'canonical JSON stale-temp path is exact');
  assert.ok(sources.generator.includes('if (jsonPath === canonicalJsonPath) fs.rmSync(staleGeneratedJsonTemp, { force: true });'), 'canonical JSON stale temp is removed');
  assert.ok(sources.generator.includes("if (!(release.date === '' || isIsoDate(release.date)))"), 'generator accepts empty dates or valid ISO dates only');
  assert.ok(sources.generator.includes('if (!categories.length) return null;'), 'generator omits releases without public details');
  assert.ok(sources.generator.includes('if (!populated.length) return null;'), 'pending release refuses internal-only notes');

  const statIndex = sources.runtime.indexOf('fs.statSync(filePath).size > RELEASE_HISTORY_MAX_BYTES');
  const readIndex = sources.runtime.indexOf("fs.readFileSync(filePath, 'utf8')");
  assert.ok(sources.runtime.includes('export const RELEASE_HISTORY_MAX_BYTES = 2 * 1024 * 1024;'), 'runtime byte cap is 2 MiB');
  assert.ok(statIndex >= 0 && readIndex > statIndex, 'runtime size gate runs before read/parse');
  for (const marker of [
    'history.releases.length < 1 || history.releases.length > RELEASE_HISTORY_MAX_RELEASES',
    '!VERSION_RE.test(release.version) || seen.has(release.version)',
    "!(release.date === '' || isIsoDate(release.date))",
    '!isBoundedText(release.title, 240)',
    '!isBoundedText(release.summary, 600)',
    'release.categories.length < 1 || release.categories.length > 16',
    '!isBoundedText(category.name, 80)',
    'category.items.length < 1 || category.items.length > 40',
    '!category.items.every((item) => isBoundedText(item, 500))',
    'return seen.has(history.currentVersion);',
    'if (!validateReleaseHistory(parsed))',
  ]) assert.ok(sources.runtime.includes(marker), `runtime schema marker: ${marker}`);

  for (const marker of [
    "const RELEASE_DETAIL_FALLBACK = 'Details weren’t recorded for this release.';",
    'populatedCategories.length === 1',
    'populatedCategories[0].items.length === 1',
    'populatedCategories[0].items[0] === RELEASE_DETAIL_FALLBACK',
    'categoryIndex === 0 && category.items[0] === r.summary',
    'const hay = `v${r.version} ',
    'const hasDisclosure = !isFallbackOnly && detailCategories.length > 0;',
    '{isFallbackOnly && <div className="text-[10px] text-text-muted mt-2">{RELEASE_DETAIL_FALLBACK}</div>}',
    "import { Modal, Button, Input, Skeleton, cn, focusRing } from './ui';",
    'variant="secondary"\n                size="sm"',
    '<Input\n                type="text"',
    '<Skeleton className="h-3 w-full" />',
    "className={cn(focusRing, 'flex w-full items-center gap-2 rounded text-left')}",
    'className="max-h-80 overflow-y-auto',
    'className="flex flex-wrap items-center justify-between gap-2"',
    'className="w-full sm:w-48"',
    '<Button variant="ghost" size="sm" type="button"',
  ]) assert.ok(sources.about.includes(marker), `About release-history marker: ${marker}`);
  assert.ok(!sources.about.includes('style={{ maxHeight: 320 }}'), 'About uses the max-h-80 utility instead of an inline max height');
  assert.ok(sources.about.split('.filter((category) => category.items.length > 0)').length - 1 >= 2,
    'About filters empty input and rendered categories');
  assert.equal(sources.about.split("aria-current={isCurrent ? 'page' : undefined}").length - 1, 2,
    'About marks both current release row variants with the valid page token');
}

const hardeningSources = { generator: generatorSource, runtime: runtimeSource, about: aboutSource };
auditHardeningSources(hardeningSources);
assertions += 36;

function mutationMustFail(label, key, from, to) {
  const mutated = hardeningSources[key].replace(from, to);
  assert.notEqual(mutated, hardeningSources[key], `mutation setup changed source: ${label}`);
  let rejected = false;
  try {
    auditHardeningSources({ ...hardeningSources, [key]: mutated });
  } catch {
    rejected = true;
  }
  check(rejected, `source mutation rejected: ${label}`);
}

mutationMustFail('stale JSON cleanup removed', 'generator',
  'if (jsonPath === canonicalJsonPath) fs.rmSync(staleGeneratedJsonTemp, { force: true });', 'void staleGeneratedJsonTemp;');
mutationMustFail('generator empty-date support removed', 'generator',
  "if (!(release.date === '' || isIsoDate(release.date)))", 'if (!isIsoDate(release.date))');
mutationMustFail('empty public releases retained', 'generator',
  'if (!categories.length) return null;', 'void categories;');
mutationMustFail('internal-only pending release retained', 'generator',
  'if (!populated.length) return null;', 'void populated;');
mutationMustFail('runtime empty-date support removed', 'runtime',
  "!(release.date === '' || isIsoDate(release.date))", '!isIsoDate(release.date)');
mutationMustFail('pre-read size gate bypassed', 'runtime',
  'fs.statSync(filePath).size > RELEASE_HISTORY_MAX_BYTES', '0 > RELEASE_HISTORY_MAX_BYTES');
mutationMustFail('current version representation dropped', 'runtime',
  'return seen.has(history.currentVersion);', 'return true;');
mutationMustFail('fallback widened beyond exact singleton', 'about',
  'populatedCategories[0].items[0] === RELEASE_DETAIL_FALLBACK', 'populatedCategories[0].items[0].includes(RELEASE_DETAIL_FALLBACK)');
mutationMustFail('summary filter widened beyond first item', 'about',
  'categoryIndex === 0 && category.items[0] === r.summary', 'category.items.includes(r.summary)');
mutationMustFail('leading-v release search removed', 'about',
  'const hay = `v${r.version} ', 'const hay = `${r.version} ');
mutationMustFail('empty categories allowed', 'about',
  '.filter((category) => category.items.length > 0)', '.filter(() => true)');
mutationMustFail('What\'s new Button primitive removed', 'about',
  'variant="secondary"\n                size="sm"', 'size="sm"');
mutationMustFail('search Input primitive removed', 'about',
  '<Input\n                type="text"', '<input\n                type="text"');
mutationMustFail('loading Skeleton removed', 'about',
  '<Skeleton className="h-3 w-full" />', '<div>Loading release history…</div>');
mutationMustFail('disclosure focus ring helper removed', 'about',
  "className={cn(focusRing, 'flex w-full items-center gap-2 rounded text-left')}", 'className="flex w-full items-center gap-2 rounded text-left"');
mutationMustFail('scroll max height utility removed', 'about',
  'className="max-h-80 overflow-y-auto', 'className="overflow-y-auto');
mutationMustFail('responsive header wrapping removed', 'about',
  'className="flex flex-wrap items-center justify-between gap-2"', 'className="flex items-center justify-between"');
mutationMustFail('responsive search width removed', 'about',
  'className="w-full sm:w-48"', 'className="w-48"');
mutationMustFail('Load more Button primitive removed', 'about',
  '<Button variant="ghost" size="sm" type="button"', '<button type="button"');

equal(packageJson.scripts?.['check:release-history'], 'node scripts/check-release-history.mjs', 'release-history guard registration');
equal(packageJson.scripts?.['check:native-compaction-priority'], 'node scripts/check-native-compaction-priority.mjs', 'native compaction guard registration');

const realRoadmap = fs.readFileSync(path.join(root, 'ROADMAP-DONE.md'), 'utf8');
const realParsed = parseReleaseHistory(realRoadmap, { currentVersion: packageJson.version });
const realVersions = new Set(realParsed.releases.map((release) => release.version));
const headings = [
  ...Array.from(realRoadmap.matchAll(/^##\s+v?(\d+\.\d+\.\d+)/gm)).map((match) => match[1]),
  ...Array.from(realRoadmap.matchAll(/^##\s+Session\b[^\n]*?(?:->|→)\s*v(\d+\.\d+\.\d+)\b/gmi)).map((match) => match[1]),
];
check(realParsed.releases.every((release) => headings.includes(release.version)), 'every public release comes from the real ledger');
                                                                               
                                                                             
                           
check(realVersions.size <= new Set(headings).size, 'internal-only releases are omitted instead of receiving placeholders');
equal(realParsed.currentVersion, packageJson.version, 'real history uses current package version');
check(realVersions.has(packageJson.version), 'current version has a release');
check(!JSON.stringify(realParsed).includes(RELEASE_DETAIL_FALLBACK), 'real public history contains no fallback placeholders');
for (const release of realParsed.releases) {
  check(!isInternalReleaseText(release.title), `public title safe: ${release.version}`);
  check(!isInternalReleaseText(release.summary), `public summary safe: ${release.version}`);
  check(release.categories.length > 0, `release has details: ${release.version}`);
  for (const category of release.categories) {
    check(!isInternalReleaseText(category.name), `public category safe: ${release.version}`);
    check(category.items.length > 0, `category has item: ${release.version}`);
    for (const item of category.items) check(!isInternalReleaseText(item), `public item safe: ${release.version}`);
  }
}

const realChangelog = renderChangelog(realParsed);
                                                                                 
                                                                               
                                                                     
check(realParsed.releases.length > 0, 'the real ledger publishes at least one release');
for (const { version } of realParsed.releases) {
  const release = realParsed.releases.find((candidate) => candidate.version === version);
  check(Boolean(release), `repaired release exists: ${version}`);
  const items = release?.categories.flatMap((category) => category.items) || [];
  check(items.length >= 2, `repaired release has organized details: ${version}`);
  check(items.every((item) => item !== RELEASE_DETAIL_FALLBACK), `repaired release has no fallback: ${version}`);
  check(items.every((item) => !isInternalReleaseText(item)), `repaired release items are public: ${version}`);
  const sectionStart = realChangelog.indexOf(`## v${version} `);
  const nextSection = realChangelog.indexOf('\n## v', sectionStart + 1);
  const section = sectionStart >= 0
    ? realChangelog.slice(sectionStart, nextSection >= 0 ? nextSection : undefined)
    : '';
  check((section.match(/^- /gm) || []).length >= 2, `rendered changelog has bullets: ${version}`);
}

const realSerialized = JSON.stringify(realParsed);
for (const phrase of [
  'Your complaint:',
  'operator said',
  'delegation:',
  'orchestrator',
  'worker lane',
  'src/App.tsx',
  'scripts/publish-update.mjs',
  'all guards pass',
  'npx tsc',
  'self-test',
  'release commit',
  'sha256',
  'sourceCommit',
  'auto-recorded at publish',
  'published from',
  'accepted findings',
]) check(!realSerialized.toLowerCase().includes(phrase.toLowerCase()), `real output strips ${phrase}`);

const canonicalFixtureRoot = path.join(tempRoot, 'canonical-root');
fs.mkdirSync(path.join(canonicalFixtureRoot, 'build', 'generated'), { recursive: true });
fs.copyFileSync(path.join(root, 'ROADMAP-DONE.md'), path.join(canonicalFixtureRoot, 'ROADMAP-DONE.md'));
fs.copyFileSync(path.join(root, 'package.json'), path.join(canonicalFixtureRoot, 'package.json'));
const staleRootTemp = path.join(canonicalFixtureRoot, 'CHANGELOG.tmp.md');
const staleGeneratedTemp = path.join(canonicalFixtureRoot, 'build', 'generated', 'release-history.tmp.json');
fs.writeFileSync(staleRootTemp, 'stale sentinel', 'utf8');
fs.writeFileSync(staleGeneratedTemp, 'stale sentinel', 'utf8');
generateReleaseHistory({ root: canonicalFixtureRoot, currentVersion: packageJson.version });
check(!fs.existsSync(staleRootTemp), 'stale root CHANGELOG.tmp.md removed');
check(!fs.existsSync(staleGeneratedTemp), 'stale build/generated/release-history.tmp.json removed');
check(!fs.readdirSync(canonicalFixtureRoot).some((name) => /^\.CHANGELOG\.md\..*\.tmp$/.test(name)), 'no root changelog atomic residue');
check(!fs.readdirSync(path.join(canonicalFixtureRoot, 'build', 'generated')).some((name) => /^\.release-history\.json\..*\.tmp$/.test(name)), 'no generated JSON atomic residue');

try {
  check(fs.existsSync(tempRoot), 'isolated release-history fixture existed through verification');
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
console.log(`check-release-history: PASS (${assertions} assertions, ${realParsed.releases.length} real releases)`);
