                                                                                     
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const palettePath = path.join(root, 'src', 'components', 'CommandPalette.tsx');
const source = fs.readFileSync(palettePath, 'utf8');
const fail = (message) => { throw new Error('check:palette-ranking FAIL: ' + message); };

function matcherBlock(input) {
  const match = input.match(/\/\/ PALETTE_MATCHER_START\n([\s\S]*?)\/\/ PALETTE_MATCHER_END/);
  if (!match) fail('real matcher block markers are missing');
  return match[1];
}

async function loadMatcher(input) {
  const result = await build({
    stdin: { contents: matcherBlock(input), loader: 'ts', sourcefile: 'CommandPalette.matcher.ts', resolveDir: path.dirname(palettePath) },
    bundle: true, format: 'esm', platform: 'node', target: 'node20', write: false, logLevel: 'silent',
  });
  const encoded = Buffer.from(result.outputFiles[0].text).toString('base64');
  return import('data:text/javascript;base64,' + encoded);
}

function sourceFailures(input) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const closedReturn = input.indexOf('if (!open) return null;');
  const lastEffectHook = input.lastIndexOf('useEffect(() => {');
  need(
    closedReturn > lastEffectHook && lastEffectHook >= 0,
    'closed palette returns before every hook is registered',
  );
  need(!/\.label\.toLowerCase\(\)\.includes\(q\.toLowerCase\(\)\)/.test(input), 'plain substring filter survived');
  need(/scoreSubsequence\(/.test(input) && /\.sort\(/.test(input), 'scored fuzzy results are not sorted');
  need(/apex\.command-palette\.usage\.v1/.test(input), 'versioned usage key is missing');
  need(/localStorage\.(?:getItem|setItem)/.test(input), 'usage is not persisted');
  need(/MAX_USAGE_ENTRIES/.test(input) && /slice\(0,\s*MAX_USAGE_ENTRIES\)/.test(input), 'usage store is not bounded');
  need(/lastUsed/.test(input) && /count/.test(input), 'recency/frequency fields are missing');
  need(/Array\.isArray\(activeSession\?\.previewTabs\)/.test(input), 'active previewTabs source is missing');
  need(/typeof tab === ['"]string['"]/.test(input) && /\.url/.test(input), 'defensive string/object tab reader is missing');
  need(/cab:switch-tab/.test(input) && /sessionId:\s*activeSession\.id/.test(input), 'tab selection action is missing');
  need(/role="combobox"/.test(input) && /aria-controls=\{listboxId\}/.test(input), 'combobox role/controls regressed');
  need(/aria-autocomplete="list"/.test(input) && /aria-activedescendant=/.test(input), 'combobox autocomplete/active descendant regressed');
  need(/role="listbox"/.test(input) && /role="option"/.test(input), 'listbox/option roles regressed');
  return failures;
}

function assertMatcher(mod, label) {
  assert.equal(typeof mod.scoreSubsequence, 'function', label + ': scorer export missing');
  const scattered = mod.scoreSubsequence('cmp', 'CommandPalette');
  assert.equal(typeof scattered, 'number', label + ': cmp must match CommandPalette');
  const exactPrefix = mod.scoreSubsequence('cmp', 'cmp command');
  assert.ok(exactPrefix > scattered, label + ': exact prefix must outrank scattered match');
  assert.equal(mod.scoreSubsequence('xyz', 'CommandPalette'), null, label + ': non-subsequence matched');
}

const failures = sourceFailures(source);
if (failures.length) fail(failures.join('; '));
assertMatcher(await loadMatcher(source), 'production');

for (const [name, mutate] of [
  ['usage bound', (s) => s.replace('slice(0, MAX_USAGE_ENTRIES)', 'slice()')],
  ['preview tabs', (s) => s.replace('activeSession?.previewTabs', 'undefined')],
  ['combobox role', (s) => s.replace('role="combobox"', 'role="searchbox"')],
  ['hook order', (s) => s.replace(
    '  // Keyboard nav scroll-follow:',
    '  if (!open) return null;\n\n  // Keyboard nav scroll-follow:',
  )],
]) {
  const mutant = mutate(source);
  assert.notEqual(mutant, source, name + ' mutation anchor missing');
  assert.ok(sourceFailures(mutant).length > 0, name + ' mutation escaped');
}
const matcherMutant = source.replace('const CONTIGUOUS_BONUS = 18;', 'const CONTIGUOUS_BONUS = -100;');
assert.notEqual(matcherMutant, source, 'matcher mutation anchor missing');
let rejected = false;
try { assertMatcher(await loadMatcher(matcherMutant), 'matcher mutant'); } catch { rejected = true; }
assert.ok(rejected, 'matcher mutation escaped');

console.log('check:palette-ranking PASS (real scorer + bounded usage + tabs + ARIA; 5/5 mutation teeth)');
