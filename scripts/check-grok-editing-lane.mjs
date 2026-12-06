import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => {
  console.error(`check-grok-editing-lane: FAIL - ${message}`);
  process.exit(1);
};
const must = (condition, message) => { if (!condition) fail(message); };
const section = (source, start, end, label) => {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) fail(`cannot locate ${label}`);
  return source.slice(from, to);
};

const main = read('electron/main.ts');
const models = read('src/lib/models.ts');
const effort = read('src/lib/effort.ts');
const thinkingSelector = read('src/components/chat/ThinkingSelector.tsx');
const chat = read('src/components/ChatPane.tsx');
const xaiAuth = read('electron/xaiAuth.ts');
const pkg = JSON.parse(read('package.json'));

                                                                                  
                                                                                
                                                                                 
const rendererXaiCatalog = section(models, 'export const XAI_MODELS:', 'export const MOONSHOT_MODELS:', 'renderer xAI catalog');
const mainXaiCatalog = section(main, 'const XAI_MODELS_MAIN = [', 'const MOONSHOT_MODELS_MAIN = [', 'main xAI catalog');
must(/id: 'grok-4\.3'[\s\S]{0,180}?provider: 'xai'[\s\S]{0,120}?contextWindow: 1_000_000/.test(rendererXaiCatalog), 'renderer catalog must expose verified grok-4.3 as xai with its 1M context');
must(!/grok-4\.5/.test(rendererXaiCatalog), 'renderer static xAI catalog must not advertise unavailable grok-4.5');
must(/xai: 'grok-4\.3'/.test(models), 'provider-only renderer selection must default to grok-4.3');
must(/FRONTIER_MODEL_IDS[\s\S]{0,260}?'grok-4\.3'/.test(models), 'grok-4.3 must be frontier-visible without More models');
must(/return RETIRED_MODEL_REMAP\[m\] \|\| m;/.test(models), 'migrateModelId must preserve current Grok ids unchanged');
must(/const XAI_FALLBACK_MODEL = 'grok-4\.3';/.test(main), 'main xAI fallback must be the account-verified grok-4.3');
must(/id: XAI_FALLBACK_MODEL[\s\S]{0,180}?provider: 'xai'[\s\S]{0,120}?contextWindow: 1_000_000/.test(mainXaiCatalog), 'main catalog must expose the verified xAI fallback with its 1M context');
must(!/grok-4\.5/.test(mainXaiCatalog), 'main static xAI catalog must not advertise unavailable grok-4.5');
must(/if \(\/\^\(grok\|xai\)\/i\.test\(id\)\) return 'xai';/.test(main), 'main provider detection must route grok/xai ids to xai');

                                                                             
                                                                                  
must(/window\.api\.claude\.listModels\(\)\.then\(setModels\)/.test(chat), 'ChatPane must load the main-process model catalog');
must(/isFrontierModel\(m\.id\) \|\| m\.id === effectiveSessionModelId/.test(chat), 'frontier Grok and current-model truth must remain visible');
must(/\{ claude: \[\], openai: \[\], xai: \[\],[^}]*bedrock: \[\],[^}]*vertex: \[\]/.test(chat), 'picker provider groups must include xai');
const liveTruth = section(main, '// B5 MODEL TRUTH: record', '// ---- Provider routing (universal)', 'B5 live model truth');
must(/sessionLiveModel\.set\(String\(payload\.sessionId\)/.test(liveTruth), 'callClaudeStream must update sessionLiveModel');
must(/provider: String\(providerForPayloadMain\(payload\)\)/.test(liveTruth), 'sessionLiveModel provider must follow the concrete model family');
must(/const liveTruth = activeSessionLiveModel\(sessionId\);/.test(main), 'get_runtime must read only the active session live model');

                                                                          
                                                                       
const xaiLevels = section(effort, 'const XAI_LEVELS:', 'const MOONSHOT_LEVELS:', 'xAI effort ladder');
for (const id of ['low', 'medium', 'high']) must(new RegExp(`id: '${id}'`).test(xaiLevels), `xAI ladder must include ${id}`);
for (const invalid of ['xhigh', 'ascend', 'max', 'ultracode']) must(!new RegExp(`id: '${invalid}'`).test(xaiLevels), `xAI ladder must not expose unsupported ${invalid}`);
must(/if \(provider === 'xai'\) return XAI_LEVELS;/.test(effort), 'effortLevelsForProvider must select XAI_LEVELS');
must(/if \(provider === 'xai'\) return 'Grok';/.test(effort), 'xAI effort ladder must have a truthful Grok label');
must(/effortLadderLabel\(model\)/.test(thinkingSelector), 'thinking selector must render the provider-aware ladder label');

const xaiChat = section(main, 'async function xaiChat(', 'async function callClaudeStream(', 'native xAI chat bridge');
must(/effort\?: string;/.test(xaiChat), 'xaiChat must accept session effort');
must(/const model = \/\^grok-\/i\.test\(args\.model\) \? args\.model : XAI_FALLBACK_MODEL;/.test(xaiChat), 'bare xai/grok must resolve to the verified fallback constant');
must(/const reasoningEffort: 'low' \| 'medium' \| 'high'/.test(xaiChat), 'xaiChat must clamp reasoning effort at the provider boundary');
must(/applyXaiResponsesRequestDefaults/.test(xaiChat), 'xai request must use the Responses defaults adapter');
must(/effort: args\.effort/.test(xaiChat), 'xai Responses request must receive the selected effort');

                                                                              
                                                                             
must(/getXaiAccessToken, hasXaiAuth, forceRefreshXaiToken/.test(main), 'main must import the shared xaiAuth credential helpers');
                                                                                       
                                                                                               
must(/await fetchWithXaiCredentialFallback\(doFetch/.test(xaiChat), 'xaiChat must route auth through fetchWithXaiCredentialFallback (xaiAuth primary + encrypted-key fallback)');
must(/Authorization: `Bearer \$\{token\}`/.test(xaiChat), 'xaiChat must attach the resolved bearer token');
must(/async function getXaiRequestCredential[\s\S]*?await getXaiAccessToken\(\)/.test(main), 'xAI credential resolver must use xaiAuth (getXaiAccessToken) as the PRIMARY path');
must(/function readXaiApiKey[\s\S]*?safeStorage\.decryptString/.test(main), 'xAI API-key fallback must read from the OS-encrypted store (safeStorage), not a renderer/hardcoded secret');
must(/finalContent\.push\(\{ type: 'tool_use'/.test(xaiChat), 'xai stream function calls must become Apex tool_use blocks');

const providerRoute = section(main, '// ---- Provider routing (universal)', '  let claudeCredential: Awaited<ReturnType<typeof resolveClaudeInferenceCredential>>;', 'callClaudeStream provider routing');
const xaiBranch = providerRoute.indexOf("if (routedProvider === 'xai')");
must(xaiBranch >= 0, 'xAI routing must return before Claude auth');
must(/effort: payload\.fastMode === true \? 'low' : payload\.effort/.test(providerRoute),
  'callClaudeStream must pass the selected effort into xaiChat (Fast truthfully selects low)');
must(/collectMcpToolDefs\(payload\.sessionId/.test(providerRoute) && /filterToolsForSessionScope\(TOOL_DEFS/.test(providerRoute), 'xAI must receive the same scoped native and MCP editing tools');

const xaiRoute = section(providerRoute, "if (routedProvider === 'xai')", "if (routedProvider === 'moonshot' || routedProvider === 'local')", 'xAI provider route');
const preservesUnavailableFallback = (source) =>
  /const requestedXaiModel = \/\^grok-\/i\.test\(String\(payload\.model \|\| ''\)\)/.test(source)
  && /await runXai\(requestedXaiModel\)/.test(source)
  && /if \(payload\.strictModel !== true && requestedXaiModel !== XAI_FALLBACK_MODEL\)/.test(source)
  && /await runXai\(XAI_FALLBACK_MODEL\)/.test(source)
  && /isXaiModelUnavailableError\(error\)/.test(source);
must(preservesUnavailableFallback(xaiRoute), 'an explicitly requested unavailable Grok id must retry once on verified grok-4.3 unless strictModel disables fallback');
const removedFallbackMutant = xaiRoute.replace('const fallbackResult = await runXai(XAI_FALLBACK_MODEL);', 'throw error;');
must(removedFallbackMutant !== xaiRoute, 'mutation setup could not remove the unavailable-model fallback call');
must(!preservesUnavailableFallback(removedFallbackMutant), 'mutation survived: unavailable explicit Grok ids can lose their verified fallback retry');

const handlerStart = main.indexOf("ipcMain.handle('claude:chat'");
const streamCall = main.indexOf('await callClaudeStream({', handlerStart);
const sharedRunTool = main.indexOf('const result = await runTool(', streamCall);
must(handlerStart >= 0 && streamCall > handlerStart && sharedRunTool > streamCall, 'interactive Grok tool_use must execute through the shared runTool loop');
must(/messages = pruneRetainedMessages\(\[\.\.\.messages, \{ role: 'user', content: toolResults \}\]\)/.test(main), 'tool results must re-enter the next provider round');

const liveLoop = section(main, 'function beginLiveSessionRequest(', '// Hand any still-pending steers back', 'live session loop lifecycle');
must(/liveProvider === 'claude' \|\| liveProvider === 'xai'/.test(liveLoop), 'shared xAI loop must register for live steering and worker-note injection');
must((liveLoop.match(/liveProvider === 'claude' \|\| liveProvider === 'xai'/g) || []).length >= 2, 'shared xAI loop must unregister at turn end');

must(/xaiAuthFilePath\(\)/.test(xaiAuth) && /\.grok', 'auth\.json'/.test(xaiAuth), 'xaiAuth must reuse the Grok CLI credential store');
must(pkg.scripts?.['check:grok-editing-lane'] === 'node scripts/check-grok-editing-lane.mjs', 'package scripts must register the Grok editing-lane guard');

console.log('check-grok-editing-lane: OK');
