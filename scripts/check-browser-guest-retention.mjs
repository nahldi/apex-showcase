import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { pathToFileURL, fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const policyPath = path.join(root, 'src', 'lib', 'browserGuestRetention.ts');
const panePath = path.join(root, 'src', 'components', 'BrowserPane.tsx');
const slotPath = path.join(root, 'src', 'components', 'BrowserSlot.tsx');
const splitPath = path.join(root, 'src', 'components', 'SplitContainer.tsx');
const failures = [];
let checks = 0;
let mutationsKilled = 0;

function expect(condition, message) {
  checks += 1;
  if (!condition) failures.push(message);
}

async function compilePolicy(source, name) {
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      strict: true,
    },
    fileName: `${name}.ts`,
    reportDiagnostics: true,
  });
  const errors = (result.diagnostics || []).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error(`${name} has ${errors.length} TypeScript diagnostics`);
  const temp = path.join(os.tmpdir(), `apex-browser-guest-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.mjs`);
  fs.writeFileSync(temp, result.outputText);
  try {
    return await import(`${pathToFileURL(temp).href}?v=${Date.now()}`);
  } finally {
    try { fs.rmSync(temp, { force: true }); } catch {}
  }
}

async function policyContract(source, name) {
  let mod;
  try { mod = await compilePolicy(source, name); }
  catch { return false; }
  const retain = mod.retainBrowserGuestUids;
  if (typeof retain !== 'function' || mod.BROWSER_GUESTS_PER_PANE !== 3) return false;
  try {
    const first = retain([], 'A', ['A', 'B', 'C']);
    if (JSON.stringify(first) !== JSON.stringify({ retained: ['A'], evicted: [] })) return false;

    const filled = retain(['B', 'C'], 'A', ['A', 'B', 'C']);
    if (JSON.stringify(filled) !== JSON.stringify({ retained: ['A', 'B', 'C'], evicted: [] })) return false;

    const evicted = retain(['C', 'B', 'A'], 'D', ['A', 'B', 'C', 'D']);
    if (JSON.stringify(evicted) !== JSON.stringify({ retained: ['D', 'C', 'B'], evicted: ['A'] })) return false;

    const background = retain(['A', 'B', 'C'], 'A', ['A', 'B', 'C', 'D'], 'D');
    if (JSON.stringify(background) !== JSON.stringify({ retained: ['A', 'D', 'B'], evicted: ['C'] })) return false;

    const activeAgain = retain(evicted.retained, 'C', ['A', 'B', 'C', 'D']);
    if (JSON.stringify(activeAgain) !== JSON.stringify({ retained: ['C', 'D', 'B'], evicted: [] })) return false;

    const stale = retain(['gone', 'B', 'A'], 'C', ['A', 'B', 'C']);
    if (JSON.stringify(stale) !== JSON.stringify({ retained: ['C', 'B', 'A'], evicted: [] })) return false;

    const closedActive = retain(['C', 'B', 'A'], 'B', ['A', 'B']);
    if (JSON.stringify(closedActive) !== JSON.stringify({ retained: ['B', 'A'], evicted: [] })) return false;
  } catch {
    return false;
  }

  return true;
}

if (!fs.existsSync(policyPath)) {
  failures.push('missing src/lib/browserGuestRetention.ts');
} else {
  const policy = fs.readFileSync(policyPath, 'utf8');
  expect(await policyContract(policy, 'production'), 'active-first three-guest LRU behavior is not exact');

  const mutants = [
    ['cap-four', policy.replace('BROWSER_GUESTS_PER_PANE = 3', 'BROWSER_GUESTS_PER_PANE = 4')],
    ['active-last', policy.replace('[activeUid, touchedUid, ...current', '[touchedUid, ...current, activeUid')],
    ['skip-present-filter', policy.replace('.filter((uid) => present.has(uid))', '')],
    ['keep-oldest', policy.replace('.slice(0, boundedLimit)', '.slice(-boundedLimit)')],
  ];
  for (const [name, mutant] of mutants) {
    const changed = mutant !== policy;
    const killed = changed && !(await policyContract(mutant, name));
    expect(changed && killed, `mutation ${name} must be compiler-valid and killed by behavior`);
    if (changed && killed) mutationsKilled += 1;
  }
}

const pane = fs.readFileSync(panePath, 'utf8');
const slot = fs.readFileSync(slotPath, 'utf8');
const split = fs.readFileSync(splitPath, 'utf8');

expect(/retainBrowserGuestUids/.test(pane) && /BROWSER_GUESTS_PER_PANE/.test(pane),
  'BrowserPane must consume the shared retention policy');
expect(/touchRetainedBrowserGuest\(activeUid\)/.test(pane),
  'active tab transition must enter the retention policy');
expect(/background[\s\S]{0,900}touchRetainedBrowserGuest\(uid\)/.test(pane),
  'background tab mount must enter the same retention policy');
expect(/mountedSrcByUidRef\.current\.delete\(uid\)/.test(pane)
  && /setGuestPoolRevision/.test(pane),
  'eviction must clear frozen mount source and trigger an unmount render');
expect(!/mountedUidsRef\.current\.add\(/.test(pane),
  'BrowserPane must not bypass the bounded retention policy with direct mounted-set adds');
expect(/const BROWSER_WARM_CAP = 3/.test(slot),
  'single-pane topology must retain at most three BrowserPane owners');
expect(/maxLeaves = 4/.test(split),
  'split topology must retain at most four BrowserPane owners');

if (failures.length) {
  console.error(`check:browser-guest-retention FAILED (${failures.length} of ${checks || failures.length} checks; ${mutationsKilled} mutations killed)`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check:browser-guest-retention passed (${checks} checks; ${mutationsKilled} mutations killed)`);
