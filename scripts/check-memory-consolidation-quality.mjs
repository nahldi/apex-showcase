#!/usr/bin/env node
                                                                                 
                                                                              

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
                                                                           
import tsc from 'typescript';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainFile = join(root, 'electron', 'main.ts');
const read = () => readFileSync(mainFile, 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
let checks = 0;
const expect = (condition, message) => {
  checks++;
  if (condition) console.log(`  ok: ${message}`);
  else { console.error(`FAIL: ${message}`); failures++; }
};

                                                                             
                                                                 
                                                                              
                                                                           
function previewLeaves(slice) {
  const file = tsc.createSourceFile('slice.ts', slice, tsc.ScriptTarget.ES2022, true, tsc.ScriptKind.TS);
  const inits = [];
  const visit = (node) => {
    if (tsc.isPropertyAssignment(node) && node.name && node.name.getText(file) === 'preview') inits.push(node.initializer);
    else if (tsc.isVariableDeclaration(node) && node.name && node.name.getText(file) === 'preview' && node.initializer) inits.push(node.initializer);
    tsc.forEachChild(node, visit);
  };
  tsc.forEachChild(file, visit);

  const leaves = [];
  const flatten = (node) => {
    if (tsc.isParenthesizedExpression(node)) return flatten(node.expression);
    if (tsc.isConditionalExpression(node)) { flatten(node.whenTrue); flatten(node.whenFalse); return; }
    const text = node.getText(file).replace(/\s+/g, ' ').slice(0, 120);
    if (tsc.isStringLiteral(node) || tsc.isNoSubstitutionTemplateLiteral(node)) { leaves.push({ kind: 'const', safe: true, text }); return; }
    if (tsc.isCallExpression(node) && node.expression.getText(file) === 'redactMemoryPreview') { leaves.push({ kind: 'redact', safe: true, text }); return; }
    leaves.push({ kind: 'raw', safe: false, text });
  };
  for (const init of inits) flatten(init);
  return leaves;
}

function marked(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker);
  if (start < 0 || end <= start) throw new Error(`helper markers missing: ${startMarker}`);
  return source.slice(start, end);
}
async function loadHelpers(source) {
  const ts = [
    marked(source, '// VERIFIER_INTENT_HELPERS_START', '// VERIFIER_INTENT_HELPERS_END'),
    marked(source, '// MEMORY_CONSOLIDATION_QUALITY_HELPERS_START', '// MEMORY_CONSOLIDATION_QUALITY_HELPERS_END'),
  ].join('\n');
  const js = await transform(ts, { loader: 'ts', format: 'esm', target: 'es2022' });
  return import(`data:text/javascript;base64,${Buffer.from(js.code).toString('base64')}`);
}

function freshDb() {
  return {
    version: 2,
    scopes: {
      user: {
        'consolidated/gotcha/auto-captured-at-turn-end': { value: 'auto-captured at turn-end (156 msgs)', ts: 1 },
        'keep/manual': { value: 'auto-captured at turn-end (156 msgs)', ts: 2 },
        'consolidated/fact/durable': { value: 'Apex stores worker launch prompts durably so crash recovery can resume the exact task.', ts: 3 },
      },
      project: {
        ['workspace\\0consolidated/convention/chat-fragment'.replace('\\0', '\0')]: { value: 'bruh wtf kind of idea is that', ts: 4 },
      },
      local: {},
    },
  };
}
function corpus(mod) {
  const errors = [];
  const check = (condition, message) => { if (!condition) errors.push(message); };
  const junk = [
    'auto-captured at turn-end (156 msgs)',
    'auto-captured at app quit (34 msgs)',
    'find bugs and get to doi older',
    'bruh wtf kind of idea is that',
    'you can deploy the portal wym',
    'we have robinhood mcp in ours',
    'what are you doing with this?',
    'resume what you were doing and continue',
    'tsc clean',
    'all 219 guards pass',
    '8d0b677',
  ];
  for (const sample of junk) check(mod.isJunkConsolidatedMemoryClaim(sample), `junk rejected: ${sample}`);
  const durable = 'Apex stores worker launch prompts durably so crash recovery can resume the exact task.';
  check(!mod.isJunkConsolidatedMemoryClaim(durable), 'genuine durable fact accepted');

  const db = freshDb();
  const untouched = db.scopes.user['keep/manual'].value;
  const removed = mod.pruneJunkConsolidatedEntries(db);
  check(removed === 2, 'migration removes both junk consolidated records');
  check(!db.scopes.user['consolidated/gotcha/auto-captured-at-turn-end'], 'user-scope junk removed');
  check(!Object.keys(db.scopes.project).some((key) => key.includes('consolidated/convention/chat-fragment')), 'namespaced project junk removed');
  check(db.scopes.user['keep/manual']?.value === untouched, 'non-consolidated key is untouched');
  check(!!db.scopes.user['consolidated/fact/durable'], 'durable consolidated record survives');

  const entry = { value: 'vcp_1234567890abcdef', ts: 5 };
  const before = entry.value;
  check(mod.redactMemoryPreview(entry.value, 80) === '[redacted]', 'credential-shaped preview is fully redacted');
  check(entry.value === before, 'stored value remains unchanged');
  check(mod.redactMemoryPreview('ordinary durable context', 80) === 'ordinary durable context', 'ordinary preview remains visible');
  return errors;
}

const source = read();
expect(source.includes('if (isJunkConsolidatedMemoryClaim(cleaned)) continue;'),
  'promotion filters candidate sentences through the junk predicate');
expect(source.includes('const junkRemoved = pruneJunkConsolidatedEntries(db);'),
  'memory load runs the idempotent junk migration');
expect(source.includes("const cleanupBackup = `${agentMemoryFile}.pre-consolidation-cleanup-v1`;"),
  'destructive cleanup preserves one reversible pre-migration backup');
expect(source.includes("return db;\n    }\n  }\n  const junkRemoved"),
  'backup failure returns before the destructive prune');
                                                                                   
                                                                         
                                                                                
                                                                                
                                                                                
                                                                             
                                                                               
                                                        
const PREVIEW_SITES = [
  ['agent memory_list', "if (name === 'memory_list') {", 'return legacyCount'],
  ['Memory Center', "ipcMain.handle('memoryCenter:overview'", 'kv.sort('],
];
                                                                   
function previewSiteProblems(text, [label, anchor, stop]) {
  const at = text.indexOf(anchor);
  const end = at < 0 ? -1 : text.indexOf(stop, at);
  if (at < 0 || end <= at) return [`${label} preview site not found (anchor moved: retarget this check, do not delete it)`];
  const leaves = previewLeaves(text.slice(at, end));
  const problems = [];
  if (leaves.length === 0) problems.push(`${label} builds no preview value at all`);
  const unsafe = leaves.filter((leaf) => !leaf.safe).map((leaf) => leaf.text);
  if (unsafe.length) problems.push(`${label} lets an unredacted value reach preview: ${unsafe.join(' | ')}`);
  if (!leaves.some((leaf) => leaf.kind === 'redact')) problems.push(`${label} has no redactMemoryPreview call reaching preview`);
  return problems;
}
for (const site of PREVIEW_SITES) {
  const problems = previewSiteProblems(source, site);
  expect(problems.length === 0, `${site[0]} routes every preview branch through the redacted preview helper${problems.length ? ` -- ${problems.join('; ')}` : ''}`);
}
                                                                               
                                                                              
const PREVIEW_SITE_MUTANTS = [
  ['memory_list preview leaks the raw stored value',
    ': redactMemoryPreview(v.value, 80);', ': v.value;'],
  ['Memory Center preview leaks the raw stored value',
    'preview: memoryKeyLooksSecret(displayKey) ? \'[redacted]\' : redactMemoryPreview(v.value, 200),',
    'preview: v.value,'],
  ['memory_list gains a NEW branch that bypasses redaction',
    "const preview = unscopedLegacy", "const preview = v.value ? v.value : unscopedLegacy"],
];
for (const [label, from, to] of PREVIEW_SITE_MUTANTS) {
  if (!source.includes(from)) { expect(false, `preview mutation fixture no longer matches source (${label}): tooth is a silent no-op`); continue; }
  const mutant = source.replace(from, to);
  const caught = PREVIEW_SITES.some((site) => previewSiteProblems(mutant, site).length > 0);
  expect(caught, `negative mutant: ${label} is detected`);
}

const real = await loadHelpers(source);
for (const error of corpus(real)) expect(false, error);
expect(corpus(real).length === 0, 'real memory-quality corpus passes');

let migrationMutantCaught = false;
try {
  const mutant = source.replace(
    "if (!logicalKey.startsWith('consolidated/')) continue;",
    'if (true) continue;',
  );
  if (mutant === source) throw new Error('migration mutation did not apply');
  migrationMutantCaught = corpus(await loadHelpers(mutant)).length > 0;
} catch (error) { console.error('FAIL: migration mutant setup:', error.message); failures++; }
expect(migrationMutantCaught, 'negative mutant: dropping consolidated cleanup is detected');

let previewMutantCaught = false;
try {
  const mutant = source.replace(
    "const sanitized = sanitizeVerifierIntentSummary(String(raw ?? ''));",
    "const sanitized = String(raw ?? '');",
  );
  if (mutant === source) throw new Error('preview mutation did not apply');
  previewMutantCaught = corpus(await loadHelpers(mutant)).length > 0;
} catch (error) { console.error('FAIL: preview mutant setup:', error.message); failures++; }
expect(previewMutantCaught, 'negative mutant: dropping preview redaction is detected');

if (failures) {
  console.error(`\nmemory consolidation-quality guard FAILED: ${failures}/${checks}`);
  process.exit(1);
}
console.log(`\nmemory consolidation-quality guard passed: ${checks} checks`);
