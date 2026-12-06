import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    process.exitCode = 1;
  }
}

const main = read('electron/main.ts');
const alias = read('electron/codexToolAlias.ts');
const sessions = read('src/stores/sessions.ts');
const chatPane = read('src/components/ChatPane.tsx');
const usageMeter = read('src/components/UsageMeter.tsx');
const sessionsBar = read('src/components/SessionsBar.tsx');
const types = read('src/types.ts');

assert(/codexThreadId\?: string/.test(types), 'Codex provider state must persist a thread id');
assert(/providerState\?: SessionProviderState/.test(types), 'Session type must persist provider continuation state');

assert(/thread\/resume/.test(main), 'Codex bridge must resume existing provider threads');
assert(/thread\/start/.test(main), 'Codex bridge must start a durable thread when no continuation exists');
assert(/thread: resumed,\s*startedNew: false,\s*resumeFailed: false,\s*offeredCatalogFingerprint: resumedFingerprint \|\| undefined,/.test(main), 'resumed Codex threads must be marked as not-new and carry the offer-time catalog baseline');
assert(/thread: started,\s*startedNew: true,\s*resumeFailed: !!threadId,\s*offeredCatalogFingerprint: offeredFingerprint,/.test(main), 'new/replacement Codex threads must persist EXACTLY the offered catalog baseline (an empty catalog is the non-empty sentinel, so tools-off is a first-class state that rolls the thread)');
assert(/if \(!set\.length\) return CODEX_EMPTY_CATALOG_FINGERPRINT;/.test(alias), 'an empty dynamic tool catalog must fingerprint to the non-empty sentinel (never \'\') (electron/codexToolAlias.ts)');
assert(/const CODEX_EMPTY_CATALOG_FINGERPRINT = '[^']+';/.test(alias), 'the empty-catalog sentinel fingerprint must be a real non-empty constant (electron/codexToolAlias.ts)');
                                                                         
                                                                              
                                                                               
assert(/const persistedAliasMap = offeredToolAliasesFromPersisted\(\s*payload\.providerState\?\.openai\?\.offeredToolAliases,?\s*\);/.test(main), 'resume must rehydrate the persisted offer-time alias map from providerState.openai.offeredToolAliases');
assert(/const offerBoundAliasMap = persistedAliasMap \?\? catalog\.apexNameByOfferedName;/.test(main), 'resume decode must prefer the persisted offer-time map (recompute is only the pre-upgrade fallback)');
assert(/offeredToolAliases: serializeOfferedToolAliases\(active\.apexNameByOfferedName\),/.test(main), 'emitProviderState must persist the offer-time offered->canonical map alongside the fingerprint');
assert(/offeredToolAliases\?: Record<string, string>/.test(types) && /offeredToolAliases\?: Record<string, string>/.test(main), 'providerState.openai.offeredToolAliases must be typed in both main and renderer');
assert(!/if \(!current\) return false;/.test(main), 'codexThreadCatalogChanged must compare normally (no empty-current bypass that let tools-off keep the old thread)');
assert(/if \(active\.payload\.enableTools !== true\) \{/.test(main), 'Codex dynamic tool dispatch must reject calls at call time when tools are disabled for the session');
assert(/const fabricView = await prepareContextFabricTurn\([\s\S]{0,240}threadLease\.startedNew,\s*threadId,\s*\);/.test(main), 'new Codex provider threads must force-replay full Fabric truth');
assert(main.includes('this.inputForPayload(payload, { includeHistory: threadLease.startedNew && !fabricView.available })'), 'raw local transcript history is only the unavailable-Fabric bootstrap fallback');
const codexTurnStart = main.indexOf('const assembledTurnInput = [');
const codexRequestStart = main.indexOf("const turn = await this.request('turn/start'", codexTurnStart);
const codexRequestEnd = main.indexOf('active.turnId =', codexRequestStart);
const codexInputSetup = main.slice(codexTurnStart, codexRequestStart);
const codexRequest = main.slice(codexRequestStart, codexRequestEnd);
assert(codexTurnStart >= 0
  && /(?:quarantine|sanitize)PayloadImageItems\(assembledTurnInput\)/.test(codexInputSetup)
  && !codexInputSetup.includes('fabricView.block')
  && /input:\s*turnInput,/.test(codexRequest)
  && /additionalContext:[\s\S]{0,180}'apex\.context_fabric': \{ value: fabricView\.block, kind: 'application' \}/.test(codexRequest),
'legacy fallback input stays inside final image sanitization while Fabric uses application context');
assert(/historyTextForPayload/.test(main) && /APEX_LOCAL_TRANSCRIPT/.test(main), 'Codex history hydration must wrap the local transcript explicitly');
assert(/historyContentBudget = Math\.max\(0, CODEX_HISTORY_TEXT_MAX_CHARS - 1_000\)/.test(main) && /conversationBudget = Math\.max\(0, historyContentBudget - boundedToolRecord\.length/.test(main), 'unavailable-Fabric legacy transcript fallback remains bounded before provider delivery');

                                                                          
                                                                              
assert(/providerState: (?:chatroomOn \? undefined : )?fresh\.providerState/.test(chatPane), 'ChatPane must pass saved provider state into each turn');
assert(/window\.api\.claude\.onProviderState/.test(chatPane), 'ChatPane must listen for provider-state stream updates');
assert(/providerState:\s*\{[\s\S]*\.\.\.\(live\?\.providerState/.test(chatPane), 'ChatPane must merge provider-state updates into the same app session');

assert(/title: `\$\{src\.title\} \(fork\)`[\s\S]*providerState: undefined/.test(sessions), 'forkSession must not share provider continuation ids');
assert(/title: `\$\{src\.title\} \(branch\)`[\s\S]*providerState: undefined/.test(sessions), 'forkSessionFromMessage must not share provider continuation ids');

assert(/onClick=\{onOpenUsage\}/.test(usageMeter), 'top usage control must open Usage, not context');
assert(/ProviderBubble/.test(usageMeter) && /conic-gradient/.test(usageMeter), 'provider usage must remain visible live bubbles');
assert(/cab:show-context-usage/.test(sessionsBar), 'context usage must stay behind the per-session context bubble');

if (!process.exitCode) {
  console.log('Persistent provider session contract OK');
}
