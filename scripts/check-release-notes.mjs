                                                                                   
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const publishPath = path.join(root, 'scripts', 'publish-update.mjs');
const packagePath = path.join(root, 'scripts', 'package.mjs');
const aboutPath = path.join(root, 'src', 'components', 'AboutModal.tsx');
const publish = fs.readFileSync(publishPath, 'utf8');
const packageSource = fs.readFileSync(packagePath, 'utf8');
const about = fs.readFileSync(aboutPath, 'utf8');
const fail = (message) => { throw new Error('check:release-notes FAIL: ' + message); };

function composerBlock(input) {
  const match = input.match(/\/\/ RELEASE_NOTES_COMPOSER_START\n([\s\S]*?)\/\/ RELEASE_NOTES_COMPOSER_END/);
  if (!match) fail('release-notes composer block markers are missing');
  return match[1];
}

async function loadComposer(input) {
  const result = await build({
    stdin: { contents: composerBlock(input), loader: 'js', sourcefile: 'publish-update.release-notes.mjs', resolveDir: path.dirname(publishPath) },
    bundle: true, format: 'esm', platform: 'node', target: 'node20', write: false, logLevel: 'silent',
  });
  const encoded = Buffer.from(result.outputFiles[0].text).toString('base64');
  return import('data:text/javascript;base64,' + encoded);
}

function sourceFailures(pub, modal) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  need(/fs\.readFileSync\(path\.join\(root, ['"]ROADMAP-DONE\.md['"]\), ['"]utf8['"]\)/.test(pub), 'publisher does not read ROADMAP-DONE.md');
  need(/parseReleaseHistory\(ledgerText, \{ currentVersion: version \}\)/.test(pub), 'publisher default is not wired to canonical parsed history');
  need(/const canonicalNotes = defaultReleaseNotes\(targetVersion\)/.test(pub), 'canonical target notes are not required before publication');
  need(/Release notes preflight FAILED/.test(pub), 'missing notes do not fail closed before publication');
  need(/lines\.push\([^\n]*category\.name/.test(pub), 'live canonical payload omits the Changes heading');
  need(/RELEASE_NOTES_MAX_CHARS/.test(pub), 'release notes have no cap');
  need(/## Changes/.test(pub), 'fixed Changes section is missing');
  need(/## Security/.test(pub), 'fixed Security section is missing');
  need(/import ReactMarkdown from ['"]react-markdown['"]/.test(modal), 'About modal does not import ReactMarkdown');
  need(/import remarkGfm from ['"]remark-gfm['"]/.test(modal), 'About modal does not import GFM');
  need(/<ReactMarkdown[\s\S]*?\{check\.releaseNotes\}[\s\S]*?<\/ReactMarkdown>/.test(modal), 'releaseNotes are not rendered as Markdown');
  need(!/dangerouslySetInnerHTML|rehypeRaw/.test(modal), 'unsafe raw HTML rendering is enabled');
  need(!/className="text-\[11px\][^"]*">\{check\.releaseNotes\}<\/div>/.test(modal), 'raw releaseNotes renderer survived');
  return failures;
}

function exerciseComposer(mod, label) {
  assert.equal(typeof mod.composeReleaseNotes, 'function', label + ': composer export missing');
  assert.equal(typeof mod.releaseCdtDate, 'function', label + ': fixed-CDT date formatter missing');
  assert.equal(mod.releaseCdtDate(new Date('2026-08-16T00:30:00.000Z')), '2026-08-15',
    label + ': UTC rollover escaped fixed CDT');
  assert.ok(mod.RELEASE_NOTES_MAX_CHARS > 0 && mod.RELEASE_NOTES_MAX_CHARS <= 12_000, label + ': cap is not sane');
  const ledger = [
    '# Completion ledger',
    '',
    '## v1.2.30 (2026-07-30) — wrong version',
    '- WRONG VERSION BODY',
    '',
    '## v1.2.3 (2026-07-29) — target',
    '- Fixed command routing ([issue](https://example.test/123)).',
    '- Kept local data intact.',
    '',
    '## v1.2.2 (2026-07-20) — old',
    '- OLD VERSION BODY',
  ].join('\n');
  const notes = mod.composeReleaseNotes('1.2.3', ledger, '2026-08-01');
  assert.match(notes, /^# Apex v1\.2\.3 - 2026-08-01$/m, label + ': version/date heading missing');
  assert.match(notes, /^## Changes$/m, label + ': Changes heading missing');
  assert.match(notes, /Fixed command routing/, label + ': exact entry body missing');
  assert.doesNotMatch(notes, /WRONG VERSION BODY|OLD VERSION BODY/, label + ': adjacent version leaked');
  assert.match(notes, /^## Security$/m, label + ': Security heading missing');
  assert.match(notes, /OS keychain/, label + ': standing security posture missing');
  assert.equal(mod.composeReleaseNotes('9.9.9', ledger, '2026-08-01'), 'Apex prod v9.9.9', label + ': fallback regressed');
  const hugeLedger = '## v1.2.3 (2026-08-01) — huge\n' + 'x'.repeat(mod.RELEASE_NOTES_MAX_CHARS * 2) + '\n';
  const bounded = mod.composeReleaseNotes('1.2.3', hugeLedger, '2026-08-01');
  assert.ok(bounded.length <= mod.RELEASE_NOTES_MAX_CHARS, label + ': notes exceed cap');
  assert.match(bounded, /^## Security$/m, label + ': bounded notes dropped Security');
}

const sourceErrors = sourceFailures(publish, about);
if (sourceErrors.length) fail(sourceErrors.join('; '));
if (!/import \{ formatCdtDate \} from ['"]\.\/sync-memory-headers\.mjs['"]/.test(packageSource)
  || !/date:\s*formatCdtDate\(\)/.test(packageSource)) {
  fail('package release-history fallback is not fixed to CDT');
}
exerciseComposer(await loadComposer(publish), 'production');

for (const [name, pubMutant, aboutMutant] of [
  ['ledger wiring', publish.replace("fs.readFileSync(path.join(root, 'ROADMAP-DONE.md'), 'utf8')", "fs.readFileSync(path.join(root, 'NOTES.md'), 'utf8')"), about],
  ['live Changes heading', publish.replace("    lines.push(`## ${category.name}`, '');", '    void category.name;'), about],
  ['markdown renderer', publish, about.replace('<ReactMarkdown', '<div')],
]) {
  assert.ok(pubMutant !== publish || aboutMutant !== about, name + ' mutation anchor missing');
  assert.ok(sourceFailures(pubMutant, aboutMutant).length > 0, name + ' mutation escaped');
}
for (const [name, mutate] of [
  ['missing-entry fallback', (s) => s.replace("return 'Apex prod v' + version;", "throw new Error('missing entry');")],
  ['security suffix', (s) => s.replace('const RELEASE_NOTES_SECURITY =', 'const RELEASE_NOTES_SECURITY_REMOVED =')],
  ['size cap', (s) => s.replace('const RELEASE_NOTES_MAX_CHARS = 12_000;', 'const RELEASE_NOTES_MAX_CHARS = 1_000_000;')],
  ['CDT rollover', (s) => s.replace('const RELEASE_CDT_OFFSET_MS = 5 * 60 * 60 * 1000;', 'const RELEASE_CDT_OFFSET_MS = 0;')],
]) {
  const mutant = mutate(publish);
  assert.notEqual(mutant, publish, name + ' mutation anchor missing');
  let rejected = false;
  try { exerciseComposer(await loadComposer(mutant), name + ' mutant'); } catch { rejected = true; }
  assert.ok(rejected, name + ' mutation escaped');
}

console.log('check:release-notes PASS (canonical ledger preflight + fixed CDT/Security/cap + safe Markdown; 6/6 mutation teeth)');
