                                                                                
                                                                                  
                                                                  
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const models = read('src/lib/models.ts');
const settings = read('src/components/SettingsPage.tsx');
const fail = (m) => { console.error(`check-local-model-lane: FAIL - ${m}`); process.exit(1); };

                                                 
const explicit = main.slice(main.indexOf('function explicitProviderForModelMain'), main.indexOf('function providerForModelMain'));
if (!/if \(\/\^local\[-:\/\]\/i\.test\(id\)\) return 'local';/.test(explicit)) {
  fail('main must route a local- prefixed id to the local provider');
}
if (explicit.indexOf("return 'local'") > explicit.indexOf("return 'openai'")) {
  fail('local routing must precede the cloud families so local builds stay local');
}
if (!/if \(\/\^local\(\[-:\/\]\|\$\)\/i\.test\(id\)\) return 'local';/.test(models)) {
  fail('renderer providerForModel must route local ids');
}

                                                                              
const endpointFn = main.slice(main.indexOf('function localModelEndpoint'), main.indexOf('async function fetchWithKimiCredentialFallback'));
if (!/LOCAL_DEFAULT_BASE_URL = 'http:\/\/127\.0\.0\.1:11434\/v1'/.test(main)) fail('local default endpoint must be the loopback runner');
if (!/localBaseUrl/.test(endpointFn) || !/localModelId/.test(endpointFn)) fail('endpoint must honor operator-configured URL and model tag');
if (!/wireModel: configuredModelId \|\| String\(model \|\| ''\)\.replace\(\/\^local\[-:\/\]\/i, ''\)/.test(endpointFn)) {
  fail("the runner must receive the operator's model tag, not the catalog id");
}
if (!/const res = endpointOverride\s*\n\s*\? await doOpenAiCompatibleFetch\(endpointOverride\)\s*\n\s*: await fetchWithKimiCredentialFallback\(doOpenAiCompatibleFetch, ac\.signal\);/.test(main)) {
  fail('a local request must bypass the Kimi credential chain entirely');
}
if (!/if \(!endpointOverride\) reqBody\.thinking = \{ type: thinkingEnabled \? 'enabled' : 'disabled' \};/.test(main)) {
  fail('Moonshot-only body fields must be omitted on the local route');
}
if (!/const model = endpointOverride \? args\.model : \(\/\^kimi-\/i\.test\(args\.model\) \? args\.model : 'kimi-k3'\);/.test(main)) {
  fail('the local route must not be coerced onto a Kimi model id');
}
if (!/routedProvider === 'moonshot' \|\| routedProvider === 'local'/.test(main)) {
  fail('dispatch must send local through the shared OpenAI-compatible path');
}
                                                                        
                                                           

const fabric = read('electron/contextFabricRuntime.ts');
if (!/if \(provider === 'local'\) return 'moonshot'/.test(fabric)) {
  fail('the context fabric must map the local provider onto the moonshot wire profile (a missing mapping kills every local turn)');
}
if (!/token: apiKey \|\| 'local',/.test(main)) {
  fail('the endpoint must attach the operator API key when set (cloud hosts) and stay credential-free otherwise');
}

                           
if (!/const LOCAL_MODELS_MAIN = \[/.test(main)) fail('main must carry a local catalog');
if (!/local-qwen3\.8-27b-abliterated/.test(main) || !/local-qwen3\.8-27b-abliterated/.test(models)) {
  fail('the local model must exist in both catalogs');
}
if (!/\.\.\.LOCAL_MODELS\]/.test(models)) fail('MODEL_CATALOG must include the local models');
if (!/'moonshot', 'local'\]/.test(models)) fail('PROVIDER_ORDER must list local so the picker groups it');
if (!/if \(provider === 'local'\) return 'Local';/.test(models)) fail('providerLabel must name the local provider');
if (!/pane: localRunnerPane/.test(settings)) fail('Settings must expose the local runner card');
                                                                               
                                                                            
                                                                          
                                                                               
if (!/return \[\.\.\.claudeModels, \.\.\.openaiModels, \.\.\.XAI_MODELS_MAIN, \.\.\.MOONSHOT_MODELS_MAIN, \.\.\.LOCAL_MODELS_MAIN\]\.filter/.test(main)) {
  fail('claude:listModels must include LOCAL_MODELS_MAIN in the returned union (the picker renders this list)');
}

                  
const mutants = [
  ['routing removed', main.replace("  if (/^local[-:/]/i.test(id)) return 'local';\n", '')],
  ['credential bypass dropped', main.replace('const res = endpointOverride', 'const res = false')],
  ['moonshot-only field leaks to local', main.replace('if (!endpointOverride) reqBody.thinking', 'if (true) reqBody.thinking')],
  ['local models dropped from the wire list', main.replace(', ...LOCAL_MODELS_MAIN].filter', '].filter')],
];
for (const [name, mutated] of mutants) {
  assert.notEqual(mutated, main, `${name}: mutation did not apply`);
  const stillOk = /if \(\/\^local\[-:\/\]\/i\.test\(id\)\) return 'local';/.test(mutated)
    && /const res = endpointOverride/.test(mutated)
    && /if \(!endpointOverride\) reqBody\.thinking/.test(mutated)
    && /, \.\.\.LOCAL_MODELS_MAIN\]\.filter/.test(mutated);
  if (stillOk) fail(`mutation tooth failed: ${name}`);
}

console.log('check-local-model-lane: OK (prefix routing, credential-free endpoint, operator model tag, catalog + wire-list picker parity, 4 mutants killed)');
