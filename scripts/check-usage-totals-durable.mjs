import fs from 'node:fs';
import ts from 'typescript';

const paths = {
  cost: 'src/lib/cost.ts',
  profile: 'src/components/ProfileDashboardModal.tsx',
  usage: 'src/components/UsageModal.tsx',
  sessions: 'src/stores/sessions.ts',
};

const sources = Object.fromEntries(
  Object.entries(paths).map(([key, file]) => [key, fs.readFileSync(file, 'utf8')]),
);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function functionBody(source, fileName, functionName) {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let body = '';
  const visit = (node) => {
    if (
      (ts.isFunctionDeclaration(node) && node.name?.text === functionName)
      || (ts.isMethodDeclaration(node) && node.name?.getText(sourceFile) === functionName)
    ) {
      body = node.body?.getText(sourceFile) || '';
    }
    node.forEachChild(visit);
  };
  visit(sourceFile);
  return body;
}

function problems(candidate) {
  const found = [];
  const aggregate = functionBody(candidate.cost, paths.cost, 'aggregateLocalCosts');
  const usageSetter = functionBody(candidate.sessions, paths.sessions, 'setMessageUsage');

  if (!aggregate) found.push('aggregateLocalCosts must exist');
  if (/\bsession\.messages\b/.test(aggregate)) found.push('dashboard aggregation must never scan session.messages');
  if (!/readSessionUsageTotals\s*\(/.test(aggregate)) found.push('dashboard aggregation must read persisted session usage totals');
  if (/m\.usage\??\.|s\.messages\.reduce/.test(candidate.profile)) {
    found.push('Profile dashboard totals must not scan resident message usage');
  }
  if (!/updateSessionUsageTotals\s*\(/.test(usageSetter)) {
    found.push('setMessageUsage must increment the durable usage ledger at the existing usage landing site');
  }
  if (!/markSessionDirty\s*\(\s*sessionId\s*\)/.test(usageSetter) || !/schedulePersist\s*\(/.test(usageSetter)) {
    found.push('setMessageUsage must persist the durable ledger update');
  }
  if (!/usageTotals\s*:\s*createEmptySessionUsageTotals\s*\(\s*true\s*\)/.test(candidate.sessions)) {
    found.push('new sessions must start with a complete durable usage ledger');
  }
  if (!/unknownSessions|complete/.test(candidate.profile) || !/partial/i.test(candidate.profile)) {
    found.push('Profile dashboard must disclose unknown legacy-session contribution');
  }
  if (!/unknownSessions|complete/.test(candidate.usage) || !/partial/i.test(candidate.usage)) {
    found.push('Usage dashboard must disclose unknown legacy-session contribution');
  }
  if (!/Notional cost estimate/i.test(candidate.profile) || !/Notional cost estimate/i.test(candidate.usage)) {
    found.push('every dashboard notional-cost estimate must be labelled as an estimate');
  }
  return found;
}

const baselineProblems = problems(sources);
assert(baselineProblems.length === 0, baselineProblems.join('\n'));

const compiledCost = ts.transpileModule(sources.cost, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const runtime = await import(`data:text/javascript;base64,${Buffer.from(compiledCost).toString('base64')}`);
const at = Date.UTC(2026, 7, 2, 12);
const empty = runtime.createEmptySessionUsageTotals(true);
const first = {
  ts: at,
  model: 'claude-opus-5',
  effort: 'ultracode',
  usage: {
    input_tokens: 100,
    output_tokens: 20,
    cache_read_input_tokens: 50,
    cache_creation_input_tokens: 10,
  },
};
const refined = {
  ...first,
  usage: { ...first.usage, output_tokens: 30 },
};
const once = runtime.updateSessionUsageTotals(empty, { ...first, usage: undefined }, first, first.model);
const twice = runtime.updateSessionUsageTotals(once, first, refined, first.model);
assert(twice.total.input === 100, 'refined usage must not double-count input');
assert(twice.total.output === 30, 'refined usage must replace prior cumulative output');
assert(twice.total.cacheRead === 50 && twice.total.cacheCreate === 10, 'cache totals must persist');
assert(twice.total.messages === 1, 'one refined message must remain one measured turn');
assert(twice.byModel[first.model].messages === 1, 'per-model durable breakdown must update');
const sessionBase = {
  id: 'durable',
  title: 'Durable',
  model: first.model,
  updatedAt: at,
  lastActivityAt: at,
};
const durableDashboard = runtime.aggregateLocalCosts([
  { ...sessionBase, messages: [], usageTotals: twice },
]);
assert(durableDashboard.total.output === 30 && durableDashboard.complete, 'dashboard must read the ledger with no resident messages');
const legacyDashboard = runtime.aggregateLocalCosts([
  { ...sessionBase, id: 'legacy', messages: [{ ...refined, id: 'resident', role: 'assistant', content: '' }] },
]);
assert(legacyDashboard.total.messages === 0, 'legacy resident messages must never leak into dashboard totals');
assert(legacyDashboard.unknownSessions === 1 && !legacyDashboard.complete, 'legacy contribution must be explicitly unknown');

const mutations = [
  ['dashboard scans resident messages', (s) => ({
    ...s,
    cost: s.cost.replace('const usageTotals = readSessionUsageTotals(session);', 'const usageTotals = session.messages;'),
  })],
  ['incremental ledger update removed', (s) => ({
    ...s,
    sessions: s.sessions.replace('usageTotals: updateSessionUsageTotals(', 'usageTotals: skipSessionUsageTotals('),
  })],
  ['usage-ledger dirty mark removed', (s) => ({
    ...s,
    sessions: s.sessions.replace('markSessionDirty(sessionId);\n    schedulePersist();\n  },\n\n  setMessageModel', 'markSessionDirty();\n    schedulePersist();\n  },\n\n  setMessageModel'),
  })],
  ['profile estimate label removed', (s) => ({
    ...s,
    profile: s.profile.replace(/Notional cost estimate/g, 'Notional cost'),
  })],
  ['usage estimate label removed', (s) => ({
    ...s,
    usage: s.usage.replace(/Notional cost estimate/g, 'Notional cost'),
  })],
  ['profile partial disclosure removed', (s) => ({
    ...s,
    profile: s.profile.replace(/partial/gi, 'limited'),
  })],
  ['usage partial disclosure removed', (s) => ({
    ...s,
    usage: s.usage.replace(/partial/gi, 'limited'),
  })],
];

for (const [label, mutate] of mutations) {
  const mutant = mutate(sources);
  assert(JSON.stringify(mutant) !== JSON.stringify(sources), `mutation did not apply: ${label}`);
  assert(problems(mutant).length > 0, `mutation survived: ${label}`);
}

console.log(`durable usage totals contract checks passed (${mutations.length} mutations)`);
