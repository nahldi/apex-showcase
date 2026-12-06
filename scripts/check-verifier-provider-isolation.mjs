#!/usr/bin/env node
                                                                                  
                                                                           
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const mainUrl = new URL('../electron/main.ts', import.meta.url);
const main = readFileSync(mainUrl, 'utf8').replace(/\r\n/g, '\n');

function sourceFile(source) {
  return ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function declarationText(source, name) {
  const sf = sourceFile(source);
  let found = '';
  const visit = (node) => {
    if (found) return;
    const namedFunction = ts.isFunctionDeclaration(node) && node.name?.text === name;
    const namedType = (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) && node.name.text === name;
    const namedVariable = ts.isVariableStatement(node) && node.declarationList.declarations.some(
      (decl) => ts.isIdentifier(decl.name) && decl.name.text === name,
    );
    if (namedFunction || namedType || namedVariable) {
      found = source.slice(node.getStart(sf), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function inspect(source) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const queue = declarationText(source, 'actionVerifierQueue');
  const active = declarationText(source, 'actionVerifierActive');
  const concurrency = declarationText(source, 'ACTION_VERIFIER_CONCURRENCY');
  const queueLimit = declarationText(source, 'ACTION_VERIFIER_QUEUE_LIMIT');
  const drain = declarationText(source, 'drainActionVerifierQueue');
  const enqueue = declarationText(source, 'runInActionVerifierLane');
  const isolate = declarationText(source, 'isolateActionVerifier');
  const chain = declarationText(source, 'providerNeutralActionVerifier');
  const isolatedCallSites = (source.match(/isolateActionVerifier\(providerNeutralActionVerifier\(sessionId\)\)/g) || []).length;

  need(!!queue && !!active && !!drain && !!enqueue, 'dedicated verifier queue and dispatcher must exist');
  need(/=\s*2\s*;?$/.test(concurrency.trim()), 'verifier concurrency must be bounded at two');
  need(/=\s*32\s*;?$/.test(queueLimit.trim()), 'verifier pending queue must be bounded at 32');
  need(enqueue.includes('ACTION_VERIFIER_QUEUE_LIMIT') && enqueue.includes('action verifier queue is full'),
    'the dedicated verifier queue must reject saturation explicitly');
  need(drain.includes('ACTION_VERIFIER_CONCURRENCY') && drain.includes('actionVerifierActive++')
    && drain.includes('actionVerifierActive--'), 'dispatcher must acquire and release only its own verifier slots');
  need(isolate.includes('runInActionVerifierLane') && !isolate.includes('codexTurnAdmission.runTurn')
    && isolatedCallSites >= 2,
    'every Tier-B provider chain must enter the dedicated verifier lane, never worker/turn admission');
  need(chain.includes('selectHealthyVerifierTransports') && chain.includes('const ordered = [...selected.ready]'),
    'cooled providers must be excluded before provider ordering');
  need(chain.includes('parseVerifierVerdict(raw)') && chain.includes('isVerifierTransportFailure(parsed)'),
    'empty or malformed verdicts must be transport failures that continue the chain');
  need(chain.includes('markVerifierTransportUnhealthy'),
    'provider failures must cool down and fall through naturally to the next loop iteration');
  need(chain.includes('every configured verifier is unavailable'),
    'exhausting the isolated chain must remain fail-closed');
  return failures;
}

function loadQueue(source) {
  const pieces = [
    declarationText(source, 'ActionVerifierQueueEntry'),
    declarationText(source, 'ACTION_VERIFIER_CONCURRENCY'),
    declarationText(source, 'ACTION_VERIFIER_QUEUE_LIMIT'),
    declarationText(source, 'actionVerifierActive'),
    declarationText(source, 'actionVerifierQueue'),
    declarationText(source, 'drainActionVerifierQueue'),
    declarationText(source, 'runInActionVerifierLane'),
  ];
  if (pieces.some((piece) => !piece)) throw new Error('queue declarations missing');
  const harnessTs = `${pieces.join('\n')}\nreturn { runInActionVerifierLane };`;
  const js = ts.transpileModule(harnessTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return new Function(js)();
}

async function queueBehaviorFailures(source) {
  const failures = [];
  let api;
  try { api = loadQueue(source); }
  catch (error) { return [`queue harness failed: ${error instanceof Error ? error.message : String(error)}`]; }

  let active = 0;
  let peak = 0;
  const releases = [];
  const task = (label) => api.runInActionVerifierLane(async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise((resolve) => releases.push(resolve));
    active--;
    return label;
  });
  const p1 = task('one');
  const p2 = task('two');
  const p3 = task('three');
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (peak !== 2 || active !== 2 || releases.length !== 2) {
    failures.push('dedicated queue must run at most two verifier calls concurrently');
  }
  releases.shift()?.();
  await new Promise((resolve) => setTimeout(resolve, 0));
  if (active !== 2 || releases.length !== 2) failures.push('queued verifier call must start when its own slot opens');
  while (releases.length) releases.shift()?.();
  await Promise.all([p1, p2, p3]);

  const blockers = [];
  const hold = () => api.runInActionVerifierLane(() => new Promise((resolve) => blockers.push(resolve)));
  const h1 = hold();
  const h2 = hold();
  await new Promise((resolve) => setTimeout(resolve, 0));
  let ranAborted = false;
  const controller = new AbortController();
  const aborted = api.runInActionVerifierLane(async () => { ranAborted = true; return 'bad'; }, controller.signal)
    .then(() => 'resolved', (error) => error instanceof Error ? error.message : String(error));
  controller.abort(new Error('queued-stop'));
  const abortResult = await aborted;
  if (abortResult !== 'queued-stop' || ranAborted) failures.push('an aborted queued verifier must reject without running');
  while (blockers.length) blockers.shift()?.('released');
  await Promise.all([h1, h2]);
  return failures;
}

function loadChain(source) {
  const declarations = [
    'ACTION_VERIFIER_CHAIN_BUDGET_MS',
    'ACTION_VERIFIER_ATTEMPT_FLOOR_MS',
    'ACTION_VERIFIER_FAILURE_COOLDOWN_MS',
    'actionVerifierFailureCooldownUntil',
    'ActionVerifierQueueEntry',
    'ACTION_VERIFIER_CONCURRENCY',
    'ACTION_VERIFIER_QUEUE_LIMIT',
    'actionVerifierActive',
    'actionVerifierQueue',
    'drainActionVerifierQueue',
    'runInActionVerifierLane',
    'providerNeutralActionVerifier',
  ].map((name) => declarationText(source, name));
  if (declarations.some((piece) => !piece)) throw new Error('chain declarations missing');
  const harnessTs = `
    type ActionVerifierProvider = 'claude' | 'openai' | 'xai' | 'moonshot';
    ${declarations.join('\n').replace('18_000', '200').replace('4_000', '20').replace('5 * 60_000', '1_000')}
    let harnessCalls: string[] = [];
    function actionVerifierActorProvider(): ActionVerifierProvider | null { return null; }
    function availableActionVerifierProviders(): ActionVerifierProvider[] { return ['moonshot', 'claude']; }
    function selectHealthyVerifierTransports(providers: ActionVerifierProvider[], health: Map<ActionVerifierProvider, { until: number; reason: string }>, now: number) {
      const ready: ActionVerifierProvider[] = [];
      const skipped: Array<{ provider: ActionVerifierProvider; until: number; reason: string }> = [];
      for (const provider of providers) {
        const state = health.get(provider);
        if (state && state.until > now) skipped.push({ provider, ...state });
        else { if (state) health.delete(provider); ready.push(provider); }
      }
      return { ready, skipped };
    }
    function markVerifierTransportUnhealthy(health: Map<ActionVerifierProvider, { until: number; reason: string }>, provider: ActionVerifierProvider, reason: string, now: number, cooldownMs: number) {
      health.set(provider, { until: now + cooldownMs, reason });
    }
    function parseVerifierVerdict(raw: string) {
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed.reason === 'string' && /^(allow|deny|modify)$/.test(parsed.decision)
          ? parsed : { decision: 'deny', reason: 'malformed verdict', transportFailure: true };
      } catch { return { decision: 'deny', reason: 'malformed verdict', transportFailure: true }; }
    }
    function isVerifierTransportFailure(verdict: { transportFailure?: boolean }) { return verdict.transportFailure === true; }
    function noteVerifierTransportRecovered(_sessionId: string | undefined, _provider: string): void {}
    async function callMoonshotActionVerifier(): Promise<string> { harnessCalls.push('moonshot'); return ''; }
    async function callClaudeActionVerifier(): Promise<string> { harnessCalls.push('claude'); return '{"decision":"allow","reason":"healthy","denyBases":[]}'; }
    async function callOpenAIActionVerifier(): Promise<string> { harnessCalls.push('openai'); throw new Error('unexpected'); }
    async function callXaiActionVerifier(): Promise<string> { harnessCalls.push('xai'); throw new Error('unexpected'); }
    function harnessReset(): void { harnessCalls = []; }
    function harnessRead(): string[] { return [...harnessCalls]; }
    return { providerNeutralActionVerifier, harnessReset, harnessRead, actionVerifierFailureCooldownUntil };
  `;
  const js = ts.transpileModule(harnessTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return new Function(js)();
}

async function chainBehaviorFailures(source) {
  const failures = [];
  let api;
  try { api = loadChain(source); }
  catch (error) { return [`chain harness failed: ${error instanceof Error ? error.message : String(error)}`]; }
  api.actionVerifierFailureCooldownUntil.clear();
  const raw = await api.providerNeutralActionVerifier().call('system', 'user');
  if (typeof raw !== 'string' || !raw.includes('"allow"') || api.harnessRead().join(',') !== 'moonshot,claude') {
    failures.push('malformed first-provider output must fall through to the next provider');
  }
  api.harnessReset();
  const cooled = await api.providerNeutralActionVerifier().call('system', 'user');
  if (typeof cooled !== 'string' || !cooled.includes('"allow"') || api.harnessRead().join(',') !== 'claude') {
    failures.push('a provider in cooldown must be skipped without consuming an attempt');
  }
  return failures;
}

const positive = [...inspect(main), ...await queueBehaviorFailures(main), ...await chainBehaviorFailures(main)];
if (positive.length) {
  for (const failure of positive) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('  ok: dedicated queue, malformed fallthrough, cooldown skip, fail-closed exhaustion');

const mutations = [
  {
    name: 'verifier concurrency cap bypassed',
    source: main.replace('actionVerifierActive < ACTION_VERIFIER_CONCURRENCY', 'actionVerifierActive < Number.POSITIVE_INFINITY'),
    catches: (failures) => failures.some((f) => f.includes('at most two')),
  },
  {
    name: 'provider chain bypasses dedicated lane',
    source: main.replace('const verifier = isolateActionVerifier(providerNeutralActionVerifier(sessionId));', 'const verifier = providerNeutralActionVerifier(sessionId);'),
    catches: (failures) => failures.some((f) => f.includes('dedicated verifier lane')),
  },
  {
    name: 'malformed verdict returned as authoritative',
    source: main.replace('if (isVerifierTransportFailure(parsed)) throw new Error(parsed.reason);', 'if (isVerifierTransportFailure(parsed)) return raw;'),
    catches: (failures) => failures.some((f) => f.includes('malformed first-provider')),
  },
  {
    name: 'cooled provider reinserted into attempt order',
    source: main.replace('const ordered = [...selected.ready].sort', 'const ordered = [...selected.ready, ...selected.skipped.map((item) => item.provider)].sort'),
    catches: (failures) => failures.some((f) => f.includes('cooldown must be skipped') || f.includes('excluded before provider ordering')),
  },
];

for (const mutation of mutations) {
  if (mutation.source === main) {
    console.error('FAIL: mutation did not change source:', mutation.name);
    process.exit(1);
  }
  const failures = [...inspect(mutation.source), ...await queueBehaviorFailures(mutation.source), ...await chainBehaviorFailures(mutation.source)];
  if (!mutation.catches(failures)) {
    console.error('FAIL: mutation escaped guard:', mutation.name);
    process.exit(1);
  }
  console.log('  ok: mutation caught:', mutation.name);
}

console.log(`check-verifier-provider-isolation: PASS (${mutations.length} mutations)`);
