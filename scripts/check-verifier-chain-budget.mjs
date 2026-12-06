#!/usr/bin/env node
                                                                          
                                                                                
                                                                      
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const mainUrl = new URL('../electron/main.ts', import.meta.url);
const main = readFileSync(mainUrl, 'utf8').replace(/\r\n/g, '\n');

function functionText(source, name) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = source.slice(node.getStart(sf), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function variableStatementText(source, name) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (found) return;
    if (ts.isVariableStatement(node) && node.declarationList.declarations.some(
      (decl) => ts.isIdentifier(decl.name) && decl.name.text === name,
    )) {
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
  const fn = functionText(source, 'providerNeutralActionVerifier');
  const cooldown = variableStatementText(source, 'actionVerifierFailureCooldownUntil');
  const chainBudget = variableStatementText(source, 'ACTION_VERIFIER_CHAIN_BUDGET_MS');
  const attemptFloor = variableStatementText(source, 'ACTION_VERIFIER_ATTEMPT_FLOOR_MS');
  const cooldownBudget = variableStatementText(source, 'ACTION_VERIFIER_FAILURE_COOLDOWN_MS');

  need(!!fn, 'providerNeutralActionVerifier must exist');
  need(/18_000/.test(chainBudget), 'verifier chain must stay inside the 20s outer budget');
  need(/4_000/.test(attemptFloor), 'per-attempt allocation must enforce a sane floor');
  need(/5\s*\*\s*60_000/.test(cooldownBudget), 'failed verifier cooldown must be five minutes');
  need(/new Map<ActionVerifierProvider, \{ until: number; reason: string \}>\(\)/.test(cooldown),
    'failed verifier cooldown must be in-memory, provider-scoped, and retain the transport reason');
  need(/const deadline = Date\.now\(\) \+ ACTION_VERIFIER_CHAIN_BUDGET_MS/.test(fn),
    'verifier chain must track one local deadline');
  need(/remainingMs = deadline - Date\.now\(\)/.test(fn) &&
       /remainingProviders = ordered\.length - index/.test(fn),
    'attempt slices must derive from remaining time and remaining providers');
  need(/Math\.min\([\s\S]*?remainingMs[\s\S]*?ACTION_VERIFIER_ATTEMPT_FLOOR_MS[\s\S]*?remainingMs \/ remainingProviders/.test(fn),
    'each attempt must receive a bounded fair slice');
  need(/AbortSignal\.timeout\(Math\.max\(1, sliceMs\)\)/.test(fn),
    'each provider attempt must own a timeout signal');
  need(/AbortSignal\.any\(\[signal, attemptTimeout\]\)/.test(fn),
    'caller and per-attempt abort signals must be combined');
  need((fn.match(/call(?:Claude|OpenAI|Xai|Moonshot)ActionVerifier\([^;]*attemptSignal/g) || []).length === 4,
    'every verifier transport must receive the per-attempt signal');
  need((fn.match(/if \(signal\?\.aborted\)/g) || []).length >= 2 &&
       (fn.match(/signal\.reason instanceof Error \? signal\.reason/g) || []).length >= 2,
    'caller abort must exit immediately before and during an attempt');
  need(/selectHealthyVerifierTransports\(available, actionVerifierFailureCooldownUntil, now\)/.test(fn) &&
       /markVerifierTransportUnhealthy\([\s\S]{0,220}?actionVerifierFailureCooldownUntil[\s\S]{0,220}?ACTION_VERIFIER_FAILURE_COOLDOWN_MS/.test(fn),
    'failed providers must be skipped during cooldown and expired by the shared health selector');
  need(/throw new Error\(\`every configured verifier is unavailable \(\$\{failures\.join\('\s*\|\s*'\)\}\)\`\)/.test(fn),
    'total verifier failure must preserve the aggregated fail-closed error');
  need(!/return\s+(?:true|['"`]\s*(?:allow|\{[^\n]*decision[^\n]*allow))/i.test(fn),
    'verifier transport failure must never become an allow result');
  return failures;
}

const positive = inspect(main);
if (positive.length) {
  for (const failure of positive) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('  ok: positive per-provider budget and cooldown contract');

const mutations = [
  {
    name: 'per-attempt timeout removed',
    source: main.replace(
      'const attemptTimeout = AbortSignal.timeout(Math.max(1, sliceMs));',
      'const attemptTimeout = signal || new AbortController().signal;',
    ),
    catches: (failures) => failures.some((f) => f.includes('own a timeout signal')),
  },
  {
    name: 'shared caller signal sent to transports',
    source: main.replace(/(call(?:Claude|OpenAI|Xai|Moonshot)ActionVerifier\([^;]*?)attemptSignal/g, '$1signal'),
    catches: (failures) => failures.some((f) => f.includes('every verifier transport')),
  },
  {
    name: 'caller abort distinction removed',
    source: main.replace(/if \(signal\?\.aborted\)/g, 'if (false)'),
    catches: (failures) => failures.some((f) => f.includes('caller abort')),
  },
  {
    name: 'failure cooldown write removed',
    source: main.replace(
      'markVerifierTransportUnhealthy(\n            actionVerifierFailureCooldownUntil,\n            provider,\n            reason,\n            Date.now(),\n            ACTION_VERIFIER_FAILURE_COOLDOWN_MS,\n          );',
      '// cooldown disabled',
    ),
    catches: (failures) => failures.some((f) => f.includes('skipped during cooldown')),
  },
  {
    name: 'total failure converted to allow',
    source: main.replace(
      "throw new Error(\`every configured verifier is unavailable (\${failures.join(' | ')})\`);",
      "return '{\"decision\":\"allow\"}';",
    ),
    catches: (failures) => failures.some((f) => f.includes('fail-closed') || f.includes('never become an allow')),
  },
];

for (const mutation of mutations) {
  if (mutation.source === main) {
    console.error('FAIL: mutation did not change source:', mutation.name);
    process.exit(1);
  }
  const failures = inspect(mutation.source);
  if (!mutation.catches(failures)) {
    console.error('FAIL: mutation escaped guard:', mutation.name);
    process.exit(1);
  }
  console.log('  ok: mutation caught:', mutation.name);
}

function buildHarness() {
  const functionSource = functionText(main, 'providerNeutralActionVerifier');
  const declarationNames = [
    'ACTION_VERIFIER_CHAIN_BUDGET_MS',
    'ACTION_VERIFIER_ATTEMPT_FLOOR_MS',
    'ACTION_VERIFIER_FAILURE_COOLDOWN_MS',
    'actionVerifierFailureCooldownUntil',
  ];
  const declarations = declarationNames.map((name) => variableStatementText(main, name)).join('\n')
    .replace('18_000', '120')
    .replace('4_000', '20')
    .replace('5 * 60_000', '1_000');

  const harnessTs = `
    type ActionVerifierProvider = 'claude' | 'openai' | 'xai' | 'moonshot';
    ${declarations}
    let harnessProviders: ActionVerifierProvider[] = ['moonshot', 'claude'];
    let harnessMode = 'fallback';
    let harnessCalls: string[] = [];
    function actionVerifierActorProvider(): ActionVerifierProvider | null { return null; }
    function availableActionVerifierProviders(): ActionVerifierProvider[] { return [...harnessProviders]; }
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
          ? parsed
          : { decision: 'deny', reason: 'malformed', transportFailure: true };
      } catch { return { decision: 'deny', reason: 'malformed', transportFailure: true }; }
    }
    function isVerifierTransportFailure(verdict: { transportFailure?: boolean }) { return verdict.transportFailure === true; }
    function noteVerifierTransportRecovered(_sessionId: string | undefined, _provider: string): void {}
    function rejectWhenAborted(signal?: AbortSignal): Promise<string> {
      return new Promise((_resolve, reject) => {
        const stop = () => reject(signal?.reason instanceof Error ? signal.reason : new Error('attempt timeout'));
        if (signal?.aborted) stop();
        else signal?.addEventListener('abort', stop, { once: true });
      });
    }
    async function callMoonshotActionVerifier(_s: string, _u: string, signal?: AbortSignal): Promise<string> {
      harnessCalls.push('moonshot');
      if (harnessMode === 'all-fail') throw new Error('moonshot transport failed');
      if (harnessMode === 'fallback' || harnessMode === 'caller-abort') {
        return await rejectWhenAborted(signal);
      }
      return '{"decision":"allow","reason":"moonshot healthy","denyBases":[]}';
    }
    async function callClaudeActionVerifier(): Promise<string> {
      harnessCalls.push('claude');
      if (harnessMode === 'all-fail') throw new Error('claude transport failed');
      return '{"decision":"allow","reason":"claude healthy","denyBases":[]}';
    }
    async function callOpenAIActionVerifier(): Promise<string> {
      harnessCalls.push('openai');
      throw new Error('unexpected openai call');
    }
    async function callXaiActionVerifier(): Promise<string> {
      harnessCalls.push('xai');
      throw new Error('unexpected xai call');
    }
    ${functionSource}
    function harnessSet(mode: string, providers: ActionVerifierProvider[] = ['moonshot', 'claude']) {
      harnessMode = mode;
      harnessProviders = providers;
      harnessCalls = [];
    }
    function harnessCallsRead(): string[] { return [...harnessCalls]; }
    function harnessCooldownClear(): void { actionVerifierFailureCooldownUntil.clear(); }
  `;
  const js = ts.transpileModule(harnessTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return new Function(`${js}\nreturn { providerNeutralActionVerifier, harnessSet, harnessCallsRead, harnessCooldownClear };`)();
}

const harness = buildHarness();
                                                                               
                                                                  
const keepAlive = setInterval(() => {}, 1_000);

harness.harnessCooldownClear();
harness.harnessSet('fallback');
const fallbackVerdict = await harness.providerNeutralActionVerifier().call('system', 'user');
if (fallbackVerdict !== '{"decision":"allow","reason":"claude healthy","denyBases":[]}' ||
    harness.harnessCallsRead().join(',') !== 'moonshot,claude') {
  console.error('FAIL: hanging first provider did not fall through to a healthy verifier');
  process.exit(1);
}
console.log('  ok: hanging first provider still reaches a healthy verifier');

harness.harnessSet('fallback');
const cooledVerdict = await harness.providerNeutralActionVerifier().call('system', 'user');
if (cooledVerdict !== '{"decision":"allow","reason":"claude healthy","denyBases":[]}' || harness.harnessCallsRead()[0] !== 'claude') {
  console.error('FAIL: recently failed provider was not de-prioritized');
  process.exit(1);
}
console.log('  ok: failed provider is de-prioritized during cooldown');

harness.harnessCooldownClear();
harness.harnessSet('caller-abort');
const controller = new AbortController();
const abortStarted = Date.now();
setTimeout(() => controller.abort(new Error('caller-stop')), 5);
let callerAbort = '';
try {
  await harness.providerNeutralActionVerifier().call('system', 'user', controller.signal);
} catch (err) {
  callerAbort = err instanceof Error ? err.message : String(err);
}
                                                                                 
                                                                                   
                                                                                  
                                                                           
                                                                                  
                                                                       
  
                                                                               
                                                                                
                                                                       
                                                                             
                                                                                 
                                                                                
                                                                     
const FIXTURE_CHAIN_BUDGET_MS = 120;
const abortElapsed = Date.now() - abortStarted;
const abortCeiling = Math.max(2_000, FIXTURE_CHAIN_BUDGET_MS * 4);
if (callerAbort !== 'caller-stop' || abortElapsed >= abortCeiling ||
    harness.harnessCallsRead().join(',') !== 'moonshot') {
  console.error(
    'FAIL: caller abort did not stop the whole chain immediately'
    + ` (reason=${callerAbort}, elapsed=${abortElapsed}ms, ceiling=${abortCeiling}ms,`
    + ` providersCalled=${harness.harnessCallsRead().join(',') || 'none'})`,
  );
  process.exit(1);
}
console.log('  ok: caller abort stops the chain immediately');

harness.harnessCooldownClear();
harness.harnessSet('all-fail');
let aggregateFailure = '';
try {
  await harness.providerNeutralActionVerifier().call('system', 'user');
} catch (err) {
  aggregateFailure = err instanceof Error ? err.message : String(err);
}
if (!aggregateFailure.startsWith('every configured verifier is unavailable (') ||
    !aggregateFailure.includes('moonshot: moonshot transport failed') ||
    !aggregateFailure.includes('claude: claude transport failed')) {
  console.error('FAIL: all-provider failure did not remain aggregated and fail-closed');
  process.exit(1);
}
console.log('  ok: all-provider failure remains aggregated and fail-closed');

clearInterval(keepAlive);
console.log('check-verifier-chain-budget: PASS');
