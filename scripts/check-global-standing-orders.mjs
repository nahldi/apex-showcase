import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const packagePath = path.join(root, 'package.json');
const projectMemoryPath = path.join(root, '.apex', 'MEMORY.md');
const source = fs.readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(fs.readFileSync(packagePath, 'utf8').replace(/\r\n/g, '\n'));
const projectMemory = fs.readFileSync(projectMemoryPath, 'utf8').replace(/\r\n/g, '\n');

const failures = [];
const ok = (condition, message) => { if (!condition) failures.push(message); };
const between = (start, end) => {
  const a = source.indexOf(start);
  const b = a < 0 ? -1 : source.indexOf(end, a + start.length);
  return a >= 0 && b > a ? source.slice(a, b) : '';
};

const operatorBlock = between(
  'function operatorStandingOrdersBlock(): string',
  'function appendOrchestratorWorkflowBlock',
);
const appendSeam = between(
  'function appendOrchestratorWorkflowBlock',
  'function providerOrchestratorTurnInput',
);
const resumedOpenAISeam = between(
  'function providerOrchestratorTurnInput',
  'function enrichedCodexPayload',
);
const freshOpenAISeam = between(
  'function enrichedCodexPayload',
  '// Turn a raw Claude failure',
);
const subagentSeam = between(
  'function composeSubagentSystemPrompt',
  '/** Keep the newest complete Markdown memory entries.',
);
const readHelper = between(
  'function readGlobalStandingOrders',
  'function appendGlobalRuleLine',
);
const appendHelper = between(
  'function appendGlobalRuleLine',
  'function coreMemoryFile',
);
const appendGlobalHelper = between(
  'function appendGlobalRuleLine',
  'interface GlobalStandingOrdersView',
);
const editGlobalHelper = between(
  'function editGlobalStandingOrder',
  'function coreMemoryFile',
);
const rememberHandler = between(
  "if (name === 'remember')",
  "if (name === 'memory_core')",
);
const memoryCoreHandler = between(
  "if (name === 'memory_core')",
  "if (name === 'memory_put')",
);
const rememberDefinition = between(
  "name: 'remember'",
  "name: 'memory_core'",
);
const memoryCoreDefinition = between(
  "name: 'memory_core'",
  "name: 'run_routine'",
);

ok(operatorBlock.length > 0, 'operatorStandingOrdersBlock must be defined');
ok(/<operator_standing_orders>/.test(operatorBlock) && /<\/operator_standing_orders>/.test(operatorBlock),
  'operatorStandingOrdersBlock must emit the labeled XML block');
ok(!/(ULTRACODE|ASCEND|normalizeEffortMain|orchestratorWorkflowBlock|enableTools)/.test(operatorBlock),
  'operatorStandingOrdersBlock must not be effort-, provider-, or tools-gated');

for (const [name, seam] of [
  ['claude append seam', appendSeam],
  ['resumed OpenAI turn seam', resumedOpenAISeam],
  ['fresh OpenAI system seam', freshOpenAISeam],
  ['subagent system seam', subagentSeam],
]) {
  ok(seam.includes('operatorStandingOrdersBlock()'), name + ' must call operatorStandingOrdersBlock()');
  ok(!/(ULTRACODE|ASCEND)[^\n]{0,160}operatorStandingOrdersBlock\(\)|operatorStandingOrdersBlock\(\)[^\n]{0,160}(ULTRACODE|ASCEND)/i.test(seam),
    name + ' must not tier-gate the standing-orders call');
}

const defaultsAt = source.indexOf('const DEFAULT_GLOBAL_STANDING_ORDERS');
const defaultsEnd = defaultsAt < 0 ? -1 : source.indexOf('function readGlobalStandingOrders', defaultsAt);
const defaults = defaultsAt >= 0 && defaultsEnd > defaultsAt ? source.slice(defaultsAt, defaultsEnd) : '';
ok(defaultsAt >= 0, 'DEFAULT_GLOBAL_STANDING_ORDERS must exist');
const defaultLines = [...defaults.matchAll(/^\s*'((?:\\.|[^'])*)',?$/gm)]
  .map((match) => match[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'));
const pinnedProjectLines = projectMemory.split(/\r?\n/).filter((line) => line.startsWith('- 📌 '));
ok(defaultLines.length === 6,
  'DEFAULT_GLOBAL_STANDING_ORDERS must contain exactly six pinned standing-order lines');
ok(JSON.stringify(defaultLines) === JSON.stringify(pinnedProjectLines),
  'DEFAULT_GLOBAL_STANDING_ORDERS must match the six .apex/MEMORY.md pinned lines verbatim');
ok(source.includes("const globalRulesFile = path.join(userDataDir, 'memory', 'RULES.md');"),
  'globalRulesFile must be <userData>/memory/RULES.md');
ok(/const GLOBAL_RULES_CAP_CHARS\s*=\s*6000/.test(source),
  'GLOBAL_RULES_CAP_CHARS must be 6000');

ok(readHelper.length > 0, 'readGlobalStandingOrders must exist');
for (const token of ['fs.existsSync(globalRulesFile)', 'fs.mkdirSync(', 'DEFAULT_GLOBAL_STANDING_ORDERS', 'atomicWriteSync(', 'fs.readFileSync(', 'newestCompleteMemoryEntries(', 'GLOBAL_RULES_CAP_CHARS']) {
  ok(readHelper.includes(token), 'readGlobalStandingOrders must seed-on-absence and bounded-read via ' + token);
}

ok(appendHelper.length > 0, 'appendGlobalRuleLine must exist');
ok(appendHelper.includes('canonicalCoreIdentity') && appendHelper.includes("createHash('sha1')")
  && appendHelper.includes(".replace(/^📌\\s*/, '')"),
  'appendGlobalRuleLine must use canonical full-entry identity hashing for dedup, ignoring the storage prefix');
ok(appendHelper.includes('- 📌 '),
  'appendGlobalRuleLine must prefix new entries with - 📌');
for (const [name, helper] of [
  ['appendGlobalRuleLine', appendGlobalHelper],
  ['editGlobalStandingOrder', editGlobalHelper],
]) {
  ok(helper.includes('evictOldestCoreEntriesToCap('),
    name + ' must auto-evict oldest rules when an over-cap write can be made to fit');
  ok(helper.includes('DEFAULT_GLOBAL_STANDING_ORDERS'),
    name + ' must protect the seeded default rules during cap eviction');
  ok(helper.includes('(evicted oldest global rule to fit)'),
    name + ' must return the explicit eviction note');
  ok(!/evict a rule first/i.test(helper),
    name + ' must not hard-reject an otherwise evictable over-cap write');
}

                                                                               
                                                                               
                                                                       
const evictStart = source.indexOf('function evictOldestCoreEntriesToCap(');
const evictEnd = evictStart >= 0 ? source.indexOf('\n}\n', evictStart) : -1;
if (evictStart < 0 || evictEnd < 0) failures.push('evictOldestCoreEntriesToCap must exist');
else {
  const jsSrc = source.slice(evictStart, evictEnd + 2)
    .replace('body: string,', 'body,')
    .replace('cap: number,', 'cap,')
    .replace('isPinned?: (blockLines: string[]) => boolean,', 'isPinned,')
    .replace('): string | null {', ') {')
    .replace('const bulletIdx: number[] = []', 'const bulletIdx = []')
    .replace('const blocks: Array<{ start: number; end: number }> = []', 'const blocks = []')
    .replace('new Set<number>()', 'new Set()');
  let evict;
  try { evict = new Function(`${jsSrc}; return evictOldestCoreEntriesToCap;`)(); }
  catch (error) { failures.push('eviction helper did not evaluate: ' + error.message); }
  if (evict) {
    const seedSet = new Set(defaultLines);
    const extras = Array.from({ length: 10 }, (_, index) => `- 📌 old non-seed ${index} ${'x'.repeat(500)}`);
    const newest = `- 📌 newest operator rule ${'n'.repeat(500)}`;
    const overCap = [...defaultLines, ...extras, newest].join('\n') + '\n';
    const capped = evict(overCap, 6000, (blockLines) => seedSet.has(blockLines[0]));
    ok(overCap.length > 6000, 'behavior fixture must begin over the global cap');
    ok(capped !== null && capped.length <= 6000,
      'behavior: over-cap global rules must evict down to the 6000-character cap');
    ok(capped !== null && defaultLines.every((line) => capped.includes(line)),
      'behavior: all seeded default standing orders must survive auto-eviction');
    ok(capped !== null && capped.includes(newest),
      'behavior: the newest operator rule must never be dropped');
    ok(capped !== null && !capped.includes(extras[0]),
      'behavior: the oldest non-seed global rule must be evicted first');
  }
}

ok(/scope:\s*\{[^}]*enum:\s*\[[^\]]*'global'/.test(rememberDefinition),
  "remember tool schema must accept scope:'global'");
ok(/scope:\s*\{[^}]*enum:\s*\[[^\]]*'global'/.test(memoryCoreDefinition),
  "memory_core tool schema must accept scope:'global'");
ok(rememberHandler.includes('input.scope') && rememberHandler.includes("'global'") && rememberHandler.includes('appendGlobalRuleLine('),
  "remember handler must route scope:'global' to appendGlobalRuleLine");
ok(memoryCoreHandler.includes('input.scope') && memoryCoreHandler.includes("'global'"),
  "memory_core handler must accept scope:'global'");
for (const action of ["action === 'read'", "action === 'search'", "action === 'evict'"]) {
  ok(memoryCoreHandler.includes(action), 'memory_core global scope must support ' + action);
}
ok(memoryCoreHandler.includes('readGlobalStandingOrders') && memoryCoreHandler.includes('globalRulesFile'),
  'memory_core global read/search/evict must operate on globalRulesFile');

ok(pkg.scripts?.['check:global-standing-orders'] === 'node scripts/check-global-standing-orders.mjs',
  'package.json must register check:global-standing-orders');

if (failures.length) {
  console.error('global standing-orders guard FAILED (' + failures.length + ')');
  for (const failure of failures) console.error('- ' + failure);
  process.exit(1);
}
console.log('global standing-orders guard passed');
