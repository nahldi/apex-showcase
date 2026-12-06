import fs from 'node:fs';
import ts from 'typescript';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const router = read('src/lib/providerRouter.ts');
const modal = read('src/components/ProviderRouterModal.tsx');
const app = read('src/App.tsx');
const commands = read('src/components/CommandPalette.tsx');
const slash = read('src/lib/slashCommands.ts');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');
const main = read('electron/main.ts');
const models = read('src/lib/models.ts');

assert(/export function routeProviderModel/.test(router), 'provider router scoring utility must exist');
assert(/inferTaskType/.test(router), 'provider router must infer task type');
assert(/toolsNeeded/.test(router) && /Codex dynamic Apex tool bridge available/.test(router), 'provider router must account for shipped Codex dynamic tool support');
assert(!/Codex app-owned tool bridge still pending/.test(router), 'provider router must not penalize shipped Codex dynamic tool support as pending');
assert(/contextTokens/.test(router) && /contextWindowFor/.test(router), 'provider router must account for context size');
assert(/parseAnthropicRateLimitWindows/.test(router) && /parseOpenAIRateLimitWindows/.test(router), 'provider router must account for provider usage health');
assert(/providerToolFailureRates/.test(router), 'provider router must use provider-specific tool health');
assert(!/recentToolFailureRate\(input\.toolHealth\)/.test(router), 'global tool health must not uniformly distort every provider score');
assert(/availableProviders/.test(router) && /availableModels/.test(router), 'provider router must support explicit runtime availability');
assert(/security/.test(router) && /research/.test(router) && /light/.test(router), 'provider router must score task categories');
assert(/function isOpenAIFrontierModel/.test(router) && /gpt-5\\\.6-\(\?:sol\|terra\|luna\)/.test(router), 'GPT-5.6 flagship variants must be explicit in the frontier classifier');
assert((router.match(/\|\| isOpenAIFrontier/g) || []).length >= 4, 'security, UI, research, and light scoring must all use the shared frontier classifier');

                                                                          
                                                                              
                                                 
function extractFunction(source, name) {
  const sourceFile = ts.createSourceFile('guard.ts', source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TS);
  let found = null;
  sourceFile.forEachChild((node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(sourceFile);
  });
  if (!found) throw new Error(`${name} not found`);
  return found;
}

async function importFunctions(source, names) {
  const declarations = names.map((name) => extractFunction(source, name)).join('\n');
  const js = ts.transpileModule(`${declarations}\nexport { ${names.join(', ')} };`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);
}

try {
  const { normalizeMoonshotToolSchema, isXaiModelUnavailableError } = await importFunctions(
    main,
    ['normalizeMoonshotToolSchema', 'isXaiModelUnavailableError'],
  );
  const normalized = normalizeMoonshotToolSchema({
    type: 'object',
    properties: {
      lanes: { type: 'array', items: { enum: ['identity', 'logs'] } },
      task: { properties: { prompt: { type: 'string' } }, required: ['prompt'] },
    },
    required: ['lanes', 'task'],
  });
  assert(normalized.properties.lanes.items.type === 'string', 'Kimi tool array items must gain the primitive type implied by enum');
  assert(normalized.properties.task.type === 'object', 'Kimi nested object schemas must gain an explicit object type');
  assert(JSON.stringify(normalized.required) === '["lanes","task"]', 'Kimi normalization must preserve required fields');
  assert(isXaiModelUnavailableError(new Error('Grok request failed (HTTP 404): model grok-4.5 is unavailable')), 'xAI model-unavailable errors must be classified');
  assert(!isXaiModelUnavailableError(new Error('Grok Responses request failed (HTTP 404): endpoint not found')), 'generic endpoint 404 must not be mislabeled as model unavailability');
} catch (error) {
  assert(false, `provider contract runtime check failed: ${error instanceof Error ? error.message : String(error)}`);
}
const xaiStaticBlock = models.match(/export const XAI_MODELS:[\s\S]*?\n\];/)?.[0] || '';
assert(!xaiStaticBlock.includes("id: 'grok-4.5'"), 'unverified Grok 4.5 must not be statically selectable');
assert(/xai:\s*'grok-4\.3'/.test(models), 'xAI provider-only sessions must use the verified fallback');
assert(/parameters:\s*normalizeMoonshotToolSchema\(def\.input_schema\)/.test(main), 'every Kimi tool schema must cross the normalizer');
assert(/modelUsed:\s*xaiModelUsed/.test(main), 'xAI fallback must report the model that actually ran');

try {
  const scoreTs = extractFunction(router, 'scoreModel');
  const frontierTs = extractFunction(router, 'isOpenAIFrontierModel');
  const wrappedTs = `
    const providerForModel = () => 'openai';
    const contextWindowFor = () => 200000;
    ${frontierTs}
    ${scoreTs}
    export { scoreModel };
  `;
  const scoreJs = ts.transpileModule(wrappedTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const scoreMod = await import(`data:text/javascript;base64,${Buffer.from(scoreJs).toString('base64')}`);
  const score = scoreMod.scoreModel;
  const gpt56 = { id: 'gpt-5.6-sol', name: 'GPT-5.6 Sol', provider: 'openai', contextWindow: 200000 };
  const generic = { id: 'other-model', name: 'Other', provider: 'openai', contextWindow: 200000 };
  const base = {
    prompt: '', toolsNeeded: false, contextTokens: 1000, models: [],
    claudeUsage: {}, openaiUsage: null, toolHealth: null,
  };
  for (const taskType of ['security', 'ui', 'research']) {
    const frontierScore = score(gpt56, { ...base, taskType }, 0, 0, 0).score;
    const genericScore = score(generic, { ...base, taskType }, 0, 0, 0).score;
    assert(frontierScore > genericScore, `GPT-5.6 must outrank a generic model for ${taskType}`);
  }
  assert(
    score(gpt56, { ...base, taskType: 'light' }, 0, 0, 0).score
      < score(generic, { ...base, taskType: 'light' }, 0, 0, 0).score,
    'GPT-5.6 must retain the frontier overkill penalty for light tasks',
  );
  const mini = { id: 'gpt-5.4-mini', name: 'GPT-5.4 Mini', provider: 'openai', contextWindow: 200000 };
  assert(
    score(mini, { ...base, taskType: 'security' }, 0, 0).score
      < score({ ...mini, id: 'gpt-5.4', name: 'GPT-5.4' }, { ...base, taskType: 'security' }, 0, 0).score,
    'mini models must not inherit the OpenAI frontier security bonus',
  );
  const grok = { id: 'grok-4.3', name: 'Grok 4.3', provider: 'xai', contextWindow: 200000 };
  assert(
    score(grok, { ...base, taskType: 'research' }, 0.99, 0).score
      === score(grok, { ...base, taskType: 'research' }, 0, 0).score,
    'Claude subscription usage must not penalize xAI candidates',
  );
} catch (error) {
  assert(false, `provider score runtime check failed: ${error instanceof Error ? error.message : String(error)}`);
}

try {
  const inferTs = extractFunction(router, 'inferTaskType');
  const inferJs = ts.transpileModule(`${inferTs}; export { inferTaskType };`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const inferMod = await import(`data:text/javascript;base64,${Buffer.from(inferJs).toString('base64')}`);
  assert(inferMod.inferTaskType('fix the authentication API bug') === 'code', 'auth bugs must not be overclassified as security work');
  assert(inferMod.inferTaskType('look up the latest market sources') === 'research', 'explicit source research must route as research');
} catch (error) {
  assert(false, `task inference runtime check failed: ${error instanceof Error ? error.message : String(error)}`);
}

                                                                         
                                                                                
                                                        
try {
  const runtimeTs = extractFunction(modal, 'deriveRouterRuntimeInputs');
  const wrappedTs = `
    const providerForModel = (id) => id.startsWith('gpt-') ? 'openai' : id.startsWith('grok-') ? 'xai' : id.startsWith('kimi-') ? 'moonshot' : 'claude';
    ${runtimeTs}
    export { deriveRouterRuntimeInputs };
  `;
  const runtimeJs = ts.transpileModule(wrappedTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const runtimeMod = await import(`data:text/javascript;base64,${Buffer.from(runtimeJs).toString('base64')}`);
  const derive = runtimeMod.deriveRouterRuntimeInputs;
  const models = [
    { id: 'claude-live', provider: 'claude' },
    { id: 'gpt-live', provider: 'openai' },
    { id: 'grok-live', provider: 'xai' },
    { id: 'kimi-live', provider: 'moonshot' },
    { id: 'bedrock-live', provider: 'bedrock' },
    { id: 'hidden-live', provider: 'vertex', hidden: true },
  ];
  const observed = derive({
    models,
    catalogReady: true,
    providerEvidence: {
      claude: true,
      openai: false,
      xai: true,
      moonshot: true,
      bedrock: true,
      vertex: true,
    },
    toolCapabilities: [{ name: 'read_file', status: 'available' }],
    toolHealth: {
      recent: [
        { sessionId: 'claude-session', ok: false },
        { sessionId: 'claude-session', ok: true },
        { sessionId: 'xai-session', ok: true },
        { sessionId: 'signed-out-session', ok: false },
        { ok: false },
      ],
    },
    sessionProviders: {
      'claude-session': 'claude',
      'xai-session': 'xai',
      'signed-out-session': 'openai',
    },
  });
  assert(observed.availableProviders.claude === true, 'signed-in Claude with a discovered model must be available');
  assert(observed.availableProviders.openai === false, 'signed-out OpenAI must be unavailable');
  assert(observed.availableProviders.vertex === false, 'a provider with no visible catalog model must be unavailable');
  assert(observed.availableModels['gpt-live'] === false, 'signed-out provider models must be unselectable');
  assert(observed.availableModels['grok-live'] === true, 'signed-in discovered provider models must remain selectable');
  assert(observed.availableModels['hidden-live'] === false, 'hidden catalog models must be unavailable');
  assert(observed.toolCapableProviders.claude === true && observed.toolCapableProviders.xai === true, 'observed host tools must propagate only to available provider bridges');
  assert(observed.toolCapableProviders.openai === undefined, 'signed-out providers must not receive invented tool capability');
  assert(observed.providerToolFailureRates.claude === 0.5, 'Claude tool failures must use only Claude-owned recent runs');
  assert(observed.providerToolFailureRates.xai === 0, 'successful xAI runs must produce a real zero failure rate');
  assert(observed.providerToolFailureRates.openai === undefined, 'signed-out provider telemetry must be omitted');

  const neutral = derive({
    models,
    catalogReady: true,
    providerEvidence: { claude: true },
    toolCapabilities: null,
    toolHealth: null,
    sessionProviders: {},
  });
  assert(neutral.toolCapableProviders === undefined, 'missing capability data must remain neutral instead of fabricating support');
  assert(neutral.providerToolFailureRates === undefined, 'missing provider-attributed runs must omit failure telemetry');

  const unavailableCatalog = derive({
    models,
    catalogReady: false,
    providerEvidence: { claude: true, openai: true, xai: true, moonshot: true },
    toolCapabilities: [],
    toolHealth: { recent: [] },
    sessionProviders: {},
  });
  assert(
    Object.values(unavailableCatalog.availableProviders).every((available) => available === false),
    'an unavailable model catalog must fail closed for every provider',
  );
} catch (error) {
  assert(false, `provider modal runtime evidence check failed: ${error instanceof Error ? error.message : String(error)}`);
}

assert(/export function ProviderRouterModal/.test(modal), 'ProviderRouterModal must exist');
assert(/window\.api\.claude\.listModels/.test(modal), 'router modal must use live model discovery');
assert(/window\.api\.usage\.get/.test(modal) && /window\.api\.usage\.openai\.get/.test(modal), 'router modal must load provider usage');
assert(/window\.api\.agentTools\.health/.test(modal), 'router modal must load tool health');
assert(/window\.api\.agentTools\.list/.test(modal), 'router modal must load the real host tool capability catalog');
assert(/window\.api\.auth\.status/.test(modal) && /window\.api\.openai\.status/.test(modal), 'router modal must probe Claude and OpenAI auth');
assert(/window\.api\.grok\.status/.test(modal) && /window\.api\.claude\.kimiStatus/.test(modal), 'router modal must probe xAI and Kimi auth');
assert(/bedrock:\s*providerAuth\s*\?\s*false\s*:\s*null/.test(modal) && /vertex:\s*providerAuth\s*\?\s*false\s*:\s*null/.test(modal), 'saved cloud configuration must not masquerade as runnable chat execution');
assert(/availableProviders:\s*runtimeInputs\.availableProviders/.test(modal), 'router modal must propagate provider availability into scoring');
assert(/availableModels:\s*runtimeInputs\.availableModels/.test(modal), 'router modal must propagate model availability into scoring');
assert(/toolCapableProviders:\s*runtimeInputs\.toolCapableProviders/.test(modal), 'router modal must propagate observed provider tool capability');
assert(/providerToolFailureRates:\s*runtimeInputs\.providerToolFailureRates/.test(modal), 'router modal must propagate provider-attributed tool health');
assert(/if \(loading \|\| !active \|\| runtimeInputs\.availableModels\[modelId\] !== true\) return/.test(modal), 'apply must reject loading or unavailable models even if invoked directly');
assert(/disabled=\{disabled\}/.test(modal) && /Checking availability/.test(modal) && /Provider unavailable/.test(modal) && /No active session/.test(modal), 'candidate apply actions must visibly and truthfully disable unavailable routes');
assert(/setModel\(active\.id/.test(modal), 'router modal must apply selected model to active session');
assert(/Tools needed/.test(modal), 'router modal must expose tool-needed policy');

assert(/ProviderRouterModal/.test(app), 'app shell must lazy-load ProviderRouterModal');
assert(/providerRouterOpen/.test(app), 'app shell must own provider router state');
assert(/'provider-router': \(\) => setProviderRouterOpen\(true\)/.test(app), 'cab route must include provider-router');
assert(/router: \(\) => setProviderRouterOpen\(true\)/.test(app), 'cab route must include router alias');
assert(/openProviderRouter/.test(app), 'command handlers must expose provider router');
assert(/label: 'Provider router'/.test(commands), 'command palette must include Provider router');
assert(/name: '\/provider-router'/.test(slash) && /ctx\.openModal\('provider-router'\)/.test(slash), 'slash commands must include /provider-router');
assert(/name: '\/router'/.test(slash), 'slash commands must include /router alias');

assert(!/\[ \] \*\*Provider router\*\*/.test(roadmap), 'provider router must be removed from live roadmap when shipped');
assert(/Provider router/.test(done) && /ProviderRouterModal/.test(done), 'done ledger must record provider router evidence');
assert(/Provider router/.test(memory), 'Codex memory must retain provider router resume fact');

if (!process.exitCode) {
  console.log('provider router contract OK');
}
