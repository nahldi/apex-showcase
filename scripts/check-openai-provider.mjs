import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

function section(source, start, end, label) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0) {
    assert(false, `cannot locate ${label}`);
    return '';
  }
  return source.slice(from, to);
}

const types = read('src/types.ts');
const sessions = read('src/stores/sessions.ts');
const models = read('src/lib/models.ts');
const chatPane = read('src/components/ChatPane.tsx');
const usageMeter = read('src/components/UsageMeter.tsx');
const usageModal = read('src/components/UsageModal.tsx');
const themeModal = read('src/components/ThemeModal.tsx');
const preload = read('electron/preload.ts');
const main = read('electron/main.ts');
const roadmap = read('ROADMAP.md');
const done = read('ROADMAP-DONE.md');
const memory = read('CODEX.md');

assert(/export type AIProvider = 'claude' \| 'openai'/.test(types), 'types must define first-class Claude/OpenAI providers');
assert(/provider\?: AIProvider/.test(types), 'Session must persist provider metadata');
assert(/providerState\?: SessionProviderState/.test(types), 'Session must persist provider continuation state');
assert(/provider\?: AIProvider/.test(types) && /contextWindow\?: number/.test(types), 'Model must carry provider and context metadata');
assert(/codexThreadId\?: string/.test(types), 'Codex provider state must persist codexThreadId');
assert(/onProviderState:/.test(types), 'renderer API types must expose provider-state stream events');
assert(/openai:\s*\{[\s\S]*status:\s*\(\)/.test(types) && /rateLimits:\s*\(\)/.test(types), 'renderer API types must expose OpenAI/Codex status and rate limits');

assert(/providerForModel/.test(models), 'model registry must infer provider by model id');
assert(/CLAUDE_MODELS/.test(models) && /OPENAI_FALLBACK_MODELS/.test(models), 'model registry must include Claude and OpenAI fallback models');
assert(/gpt-5\.5/.test(models), 'OpenAI fallback catalog must include current GPT-5.5 family');
assert(/gpt-5\.3-codex-spark/.test(models), 'OpenAI fallback catalog must include the current Codex coding model (gpt-5.3-codex-spark)');

assert(/providerForModel/.test(sessions), 'session store must infer provider from selected model');
assert(/providerState/.test(sessions), 'session store must preserve provider state');
assert(/setModel\(id, model, provider/.test(sessions), 'setModel must accept provider metadata from the picker');

assert(/CodexAppServerBridge/.test(main), 'main process must own a persistent Codex app-server bridge');
assert(/'app-server',[\s\S]*?'-c', 'mcp_servers=\{\}',[\s\S]*?'--listen', 'stdio:\/\/'/.test(main),
  'Codex bridge must use fenced app-server stdio with private MCP servers disabled');
assert(/thread\/start/.test(main) && /thread\/resume/.test(main) && /turn\/start/.test(main), 'Codex bridge must start/resume threads and start turns');
assert(/turn\/interrupt/.test(main), 'Codex bridge must support cancellation');
assert(/account\/rateLimits\/read/.test(main), 'Codex bridge must read OpenAI/Codex rate limits');
assert(/claude:provider_state/.test(main), 'Codex bridge must emit provider state back to the renderer');
assert(/usage:openai/.test(main), 'main process must broadcast OpenAI/Codex usage updates');
assert(/providerForModelMain/.test(main), 'claude:chat must route by provider without breaking existing IPC');
assert(/active\.error/.test(main) && /reject\(new Error\(active\.error\)\)/.test(main), 'Codex stream errors must make claude:chat return ok:false');

                                                                             
                                                                                 
const codexStatus = section(main, '  async status() {', '  async listModels()', 'Codex account status');
assert(/request\('account\/read', \{ refreshToken: false \}\)/.test(codexStatus), 'UI status polling must read account state without forcing a token refresh');
assert(/hasSavedAccount/.test(codexStatus) && /inferenceVerified/.test(codexStatus) && /needsReauth/.test(codexStatus),
  'status must expose saved account, verified inference, and reauth truth separately');
assert(/const signedIn = inferenceVerified;/.test(codexStatus), 'signedIn must mean verified inference, not account/read presence');
assert(!/const signedIn = !!a;/.test(codexStatus), 'account/read presence must not claim usable inference');
const portalProviders = section(main, 'async function listPortalProviders()', 'function augmentPortalCapabilitiesWithKimi', 'mobile portal provider status');
assert(/id:\s*'openai'[\s\S]*?signedIn:\s*openAIStatus\.signedIn === true,/.test(portalProviders), 'mobile/site ChatGPT status must trust the corrected app-server signedIn result');
assert(!/openAIStatus\.signedIn === true\s*&&\s*!openAIStatus\.requiresOpenaiAuth/.test(portalProviders), 'mobile/site status must not misread requiresOpenaiAuth as credential failure');

                                                                               
                                                                                
                                                                             
                                          
const codexTurn = section(main, 'private async runChatTurn(', 'private async ensureThread(', 'Codex runChatTurn');
const codexEffort = section(main, 'private effortForCodexPayload(', 'private hardIdleMsForPayload(', 'Codex effort normalizers');
assert(/effort:\s*this\.effortForCodexPayload\(payload\)/.test(codexTurn), 'turn/start effort must use effortForCodexPayload for fast and normal turns');
assert(!/fastMode\s*===\s*true\s*\?\s*['"]minimal['"]/.test(main), 'Codex fast mode must never emit raw minimal');
assert(/fastMode\s*===\s*true\s*\?\s*'none'\s*:\s*payload\.effort/.test(codexEffort), 'Codex fast mode must select the supported none effort through the normalizer');
assert(/if \(effort === 'minimal'\) return 'low';/.test(codexEffort), 'legacy minimal effort must remain mapped to known-good low');
assert(/if \(effort === 'none'\) return 'none';/.test(codexEffort), 'supported none effort must remain available for Codex fast mode');

                                                                              
                                                                              
                                                                              
const contextHelper = section(main, 'const CODEX_FALLBACK_CONTEXT_WINDOW', 'function contextTokensFromUsageMain(', 'context-window helpers');
const codexUsage = section(main, 'private emitUsage(', 'const codexBridge =', 'Codex usage emitter');
const xaiBridge = section(main, 'async function xaiChat(', 'async function callClaudeStream(', 'xAI chat bridge');
assert(/const CODEX_FALLBACK_CONTEXT_WINDOW = 258_400;/.test(contextHelper), 'Codex fallback context window must be one named 258400 constant');
assert((main.match(/\b258_400\b/g) || []).length === 1, 'the raw 258400 Codex fallback literal must appear only in its named constant');
assert(/codex-mini-latest'\s*\?\s*200_000\s*:\s*CODEX_FALLBACK_CONTEXT_WINDOW/.test(contextHelper), 'Codex model helper must use the named fallback constant');
assert(/Number\(m\.modelContextWindow \?\? m\.contextWindow\) \|\| CODEX_FALLBACK_CONTEXT_WINDOW/.test(main), 'Codex model list must prefer a live window then the named fallback');
assert(/modelContextWindow\)\s*\|\|\s*CODEX_FALLBACK_CONTEXT_WINDOW/.test(codexUsage), 'Codex usage must prefer live modelContextWindow then the named fallback');
                                                                             
                                                                         
                                                                       
const mainWithoutMoonshot256k = main
  .replace(/const MOONSHOT_MODELS_MAIN = \[[\s\S]*?\n\];/, '')
  .replace(/\n\s*if \(\/\^kimi-k2\\\.\(\?:7\|6\)[^\n]+return 256_000;/, '');
assert(!/\b256_000\b/.test(mainWithoutMoonshot256k), 'no stray 256000 OpenAI context-window literal may remain in main');
assert(/context_window\?: number/.test(xaiBridge) && /model_context_window\?: number/.test(xaiBridge), 'xAI usage shape must accept a live context-window field when supplied');
assert(/Number\(ev\.usage\.context_window \?\? ev\.usage\.model_context_window\)/.test(xaiBridge), 'xAI usage must prefer a live context window');
assert(/liveContextWindow \|\| contextWindowForModelMain\(model\)/.test(xaiBridge), 'xAI usage must fall back through the model-aware Grok context helper');

assert(/openai:status/.test(preload) && /openai:rateLimits/.test(preload), 'preload must expose OpenAI/Codex status and usage APIs');
assert(/onProviderState/.test(preload), 'preload must expose provider-state stream listener');

assert(/providerGroups/.test(chatPane), 'model picker must render provider groups');
assert(/PROVIDER_ORDER/.test(chatPane), 'model picker must render all known provider groups');
assert(/window\.api\.claude\.onProviderState/.test(chatPane), 'ChatPane must persist provider state from streamed turns');
assert(/provider:\s*payloadProvider/.test(chatPane), 'ChatPane must send freshly selected provider metadata with turns');
assert(!/Not signed in\. Open Settings \(gear icon\) and sign in with Claude/.test(chatPane), 'ChatPane auth gate must not block OpenAI/Codex sessions on Claude auth');

assert(/usage\.openai\.onChanged/.test(usageMeter), 'top usage bubbles must subscribe to live OpenAI/Codex usage');
assert(/usage\.openai\.get/.test(usageModal), 'Usage modal must fetch OpenAI/Codex usage');
                                                                                    
                                                                                    
                                                                                      
assert(/key: 'openai'/.test(themeModal) && /OpenAI \/ Codex/.test(themeModal), 'Theme modal must include a Codex/OpenAI provider color');

assert(/Provider architecture/.test(done) && /Codex app-server/.test(done), 'ROADMAP-DONE must record shipped provider architecture evidence');
assert(!/\[ \] \*\*Provider architecture\*\*/.test(roadmap), 'completed provider architecture must move out of ROADMAP backlog');
assert(/Codex app-server bridge/.test(memory), 'CODEX memory must retain the Codex bridge resume facts');

if (!process.exitCode) {
  console.log('OpenAI/Codex provider contract OK');
}
