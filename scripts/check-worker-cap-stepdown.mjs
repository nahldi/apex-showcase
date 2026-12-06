import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const root = process.cwd();
const mainPath = path.join(root, 'electron', 'main.ts');
const main = fs.readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');

function sourceFile(source = main) {
  return ts.createSourceFile(mainPath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function functionSource(name, source = main) {
  const sf = sourceFile(source);
  let found;
  const visit = (node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node;
    else ts.forEachChild(node, visit);
  };
  visit(sf);
  assert.ok(found, name + ' must exist in electron/main.ts');
  return found.getText(sf);
}

function variableSource(name, source = main) {
  const sf = sourceFile(source);
  const found = sf.statements.find((node) =>
    ts.isVariableStatement(node)
    && node.declarationList.declarations.some((declaration) => declaration.name.getText(sf) === name));
  assert.ok(found, name + ' must exist in electron/main.ts');
  return found.getText(sf);
}

                                                                             
                                                              

const routingSource = fs.readFileSync(path.join(root, 'electron', 'workerModelRouting.ts'), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/^export /gm, '');
const helperSource = [
  routingSource,
  variableSource('CODEX_FALLBACK_CONTEXT_WINDOW'),
  variableSource('XAI_FALLBACK_MODEL'),
  variableSource('CLAUDE_MODELS_MAIN'),
  variableSource('OPENAI_FALLBACK_MODELS_MAIN'),
  variableSource('XAI_MODELS_MAIN'),
  variableSource('MOONSHOT_MODELS_MAIN'),
  variableSource('LOCAL_MODELS_MAIN'),
  functionSource('workerModelAliasCatalog'),
  'export ' + functionSource('canonicalWorkerModelId'),
  "function providerForModelMain(model) { if (model.startsWith('claude-')) return 'claude'; if (model.startsWith('gpt-')) return 'openai'; if (model.startsWith('grok-')) return 'xai'; if (model.startsWith('kimi-')) return 'moonshot'; return 'unknown'; }",
  'export ' + functionSource('chooseWorkerRecoveryTarget'),
].join('\n');
const compiled = ts.transpileModule(helperSource, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022, strict: true },
  fileName: mainPath,
});
const helper = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputText).toString('base64'));

assert.equal(helper.canonicalWorkerModelId('fable-5'), 'claude-fable-5', 'literal fable-5 must canonicalize before admission');
assert.equal(helper.canonicalWorkerModelId('Sol'), 'gpt-5.6-sol', 'human OpenAI alias must canonicalize');
assert.throws(() => helper.canonicalWorkerModelId('definitely-not-a-model'), /Unknown worker model alias/);

const catalog = [
  { id: 'gpt-5.6-sol', provider: 'openai' },
  { id: 'gpt-5.5', provider: 'openai' },
  { id: 'claude-opus-5', provider: 'claude' },
  { id: 'claude-fable-5', provider: 'claude' },
  { id: 'grok-4.3', provider: 'xai' },
  { id: 'kimi-k3', provider: 'moonshot' },
  { id: 'kimi-k2.7-code', provider: 'moonshot' },
];

const decide = (overrides = {}) => helper.chooseWorkerRecoveryTarget({
  currentModel: 'gpt-5.6-sol',
  currentProvider: 'openai',
  failureKind: 'usage-limit',
  failureProvider: 'openai',
  triedTargets: ['gpt-5.6-sol'],
  unavailableProviders: [],
  availableModels: catalog,
  ...overrides,
});

assert.deepEqual(decide(), {
  fromModel: 'gpt-5.6-sol',
  toModel: 'gpt-5.5',
  provider: 'openai',
  kind: 'usage-limit',
}, 'same-provider fallback must win first');
assert.equal(decide({ failureKind: 'generic' }), null, 'generic application failures must not reroute');
assert.equal(decide({
  currentModel: 'claude-fable-5',
  currentProvider: 'claude',
  failureKind: 'missing-model',
  failureProvider: 'anthropic',
  triedTargets: ['claude-fable-5'],
})?.toModel, 'claude-opus-5', 'missing Fable id must recover provider-locally first');
assert.equal(decide({
  currentModel: 'kimi-k3',
  currentProvider: 'moonshot',
  failureKind: 'protocol-error',
  failureProvider: 'moonshot',
  triedTargets: ['kimi-k3'],
})?.toModel, 'kimi-k2.7-code', 'Moonshot must participate in same-provider recovery');
assert.equal(decide({
  currentModel: 'kimi-k3',
  currentProvider: 'moonshot',
  failureKind: 'auth-error',
  failureProvider: 'moonshot',
  triedTargets: ['kimi-k3'],
  unavailableProviders: ['moonshot'],
})?.toModel, 'claude-opus-5', 'proven-dead auth must skip that provider and cross providers');
assert.equal(decide({
  currentModel: 'grok-4.3',
  currentProvider: 'xai',
  failureKind: 'usage-limit',
  failureProvider: 'xai',
  triedTargets: ['grok-4.3', 'claude-opus-5'],
  unavailableProviders: ['claude'],
})?.toModel, 'gpt-5.6-sol', 'Grok cap must move to the first healthy untried provider');
assert.equal(decide({
  triedTargets: catalog.map((row) => row.id),
}), null, 'an exhausted tried-target set must terminate instead of looping');

function assertRuntimeWiring(source) {
  const run = functionSource('runSubagent', source);
  assert.match(run, /const triedTargets = new Set<string>/, 'runSubagent must own a finite tried-target set');
  assert.match(run, /const cls = classifyWorkerFailure\(rawMsg\);\s*if \(cls\.kind === 'generic'\) throw err;/, 'generic application failures must preserve their original terminal error');
  assert.match(run, /const fallback = chooseWorkerRecoveryTarget\(\{[\s\S]*?failureKind: cls\.kind,[\s\S]*?triedTargets: \[\.\.\.triedTargets\],[\s\S]*?unavailableProviders: \[\.\.\.unavailableProviders\],[\s\S]*?availableModels: workerRecoveryCatalog\(\)/, 'recovery must use typed failure, tried targets, health, and the complete catalog');
  assert.match(run, /if \(!fallback\) \{[\s\S]*?worker provider attempts exhausted:[\s\S]*?WorkerProviderAttemptsExhausted[\s\S]*?recordTypedStop\(stopKind, exhausted\.message\)[\s\S]*?throw exhausted;/, 'only exhaustion may settle, with one typed error carrying the attempt trail');
  assert.match(run, /checkpointPartial\(true,[\s\S]*?buildWorkerAttemptRecoveryContext\([\s\S]*?assembled = roundStartAssembled;/, 'failed output must be checkpointed and handed off as untrusted context before rollback');
  assert.match(run, /wfEmit\('text',[\s\S]*?\[worker recovery\]/, 'Workflow must show every recovered provider attempt');
  assert.match(run, /safety = Math\.max\(0, safety - 1\);\s*continue;/, 'provider attempts must not consume logical round budget');
  assert.doesNotMatch(run, /wfEmit\('error'[\s\S]{0,900}continue;/, 'a recovered attempt must never emit terminal Workflow error');
  assert.match(run, /workerToolReceiptKey\(payload\.requestId, toolCallId\)[\s\S]*?getWorkerToolReceipt[\s\S]*?putWorkerToolReceipt/, 'outer worker tools must share requestId+toolCallId receipts');
  assert.match(run, /canonicalWorkerModelId\(model\)/, 'runSubagent must canonicalize defensively');
}

assertRuntimeWiring(main);
                                                                                 
assert.match(functionSource('workerRecoveryCatalog'), /workerModelAliasCatalog\(\)/, 'recovery catalog must consume the shared alias catalog');
assert.match(functionSource('workerModelAliasCatalog'), /MOONSHOT_MODELS_MAIN/, 'recovery catalog must include Moonshot');
assert.match(functionSource('locallyUnavailableWorkerProviders'), /codexBridge\.health\(\)\.authUnavailable/, 'known-dead OpenAI auth must be skipped');
assert.match(functionSource('workerToolInputFingerprint'), /stableToolCacheJson\(input\)/, 'tool receipts must reuse the existing stable executor serializer');
assert.match(main, /active\.payload\.workerJobId[\s\S]{0,240}workerToolReceiptKey\(active\.requestId/, 'Codex dynamic worker tools must share the same receipt state');
assert.match(main, /const requestedModel = canonicalWorkerModelId\([\s\S]{0,180}orchestratorWorkerModelFloor\(requestedModel/, 'spawn admission must canonicalize before the orchestrator floor');
assert.match(functionSource('preallocateQueuedSubagentJob'), /canonicalWorkerModelId\(model\)/, 'queued records must store a canonical model');
assert.match(functionSource('launchSubagentJob'), /canonicalWorkerModelId\(model\)/, 'launch must canonicalize legacy callers');

const applyFallback = functionSource('applyWorkerModelFallback');
assert.match(applyFallback, /job\.model = info\.toModel;[\s\S]*?job\.provider = providerForModelMain\(info\.toModel\)/, 'durable job identity must follow each target');
assert.match(applyFallback, /updateRunningWorkerRecovery\(job, true\)/, 'recovery identity must persist immediately');

assert.throws(
  () => assertRuntimeWiring(main.replace('triedTargets: [...triedTargets],', 'triedTargets: [],')),
  /typed failure, tried targets/,
  'guard teeth: erasing the tried-target set must fail',
);
assert.throws(
  () => assertRuntimeWiring(main.replace('recordTypedStop(stopKind, exhausted.message);', '')),
  /attempt trail/,
  'guard teeth: dropping the terminal attempt trail must fail',
);
assert.throws(
  () => assertRuntimeWiring(main.replace('safety = Math.max(0, safety - 1);', '')),
  /logical round budget/,
  'guard teeth: charging provider recovery against logical rounds must fail',
);

console.log('worker provider recovery guard: OK');
