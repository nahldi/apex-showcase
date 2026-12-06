import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const sync = read('electron/sync.ts');
const sessions = read('src/stores/sessions.ts');
const accountSwitcher = read('src/components/AccountSwitcher.tsx');
const titleBar = read('src/components/TitleBar.tsx');
const settings = read('src/components/SettingsPage.tsx');
const accountModal = read('src/components/AccountModal.tsx');
const app = read('src/App.tsx');
const pkg = JSON.parse(read('package.json'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };
const body = (source, start, end) => {
  const from = source.indexOf(start);
  const to = from < 0 ? -1 : source.indexOf(end, from);
  return from >= 0 && to >= 0 ? source.slice(from, to) : '';
};

                                                 
need(pkg.scripts?.['check:account-switcher-dualprov'] === 'node scripts/check-account-switcher-dualprov.mjs', 'package: targeted guard is registered');
need(/openai-accounts\.bin/.test(main), 'store: uses a provider-specific openai-accounts.bin');
need(/saveOpenAIAccountsStore[\s\S]*?safeStorage\.encryptString/.test(main), 'store: encrypts ChatGPT slots with safeStorage');
need(/loadOpenAIAccountsStore[\s\S]*?safeStorage\.decryptString/.test(main), 'store: decrypts ChatGPT slots in the main process only');
need(/function saveOpenAIAccountsStore\([\s\S]*?atomicWriteSync\(openAIAccountsFile, payload\)/.test(main)
  && /function atomicWriteSync\([\s\S]*?writeAllSync\(fd, payload, 0\)[\s\S]*?fs\.fsyncSync\(fd\)[\s\S]*?atomicRenameWithRetry\(tmp, file\)/.test(main),
  'store: persists through the strict write-all + fsync + atomic-rename helper');
need(/'openai-accounts\.bin'/.test(sync), 'sync: credential slots are excluded from encrypted export/sync');

                                                                    
const redactedMain = (main.match(/type OpenAIAccountInfoMain = \{[\s\S]*?\n\};/) || [''])[0];
const redactedRenderer = (types.match(/export interface OpenAIAccountInfo \{[\s\S]*?\n\}/) || [''])[0];
need(redactedMain.length > 0 && !/auth|token|accountId/.test(redactedMain), 'security: main account rows expose no auth, token, or provider account id');
need(redactedRenderer.length > 0 && !/auth|token|accountId/.test(redactedRenderer), 'security: renderer account type exposes no auth, token, or provider account id');
need(/isCodexAuthSnapshot[\s\S]*?access_token[\s\S]*?account_id/.test(main), 'store: validates required Codex auth fields before persistence or activation');
need(/reconcileOpenAIAccountStore/.test(main) && /readCodexAuthSnapshot/.test(main), 'bootstrap: reconciles the active shared Codex auth into encrypted slots');

                                                                              
                                                                   
need(/withOpenAIAccountLock/.test(main), 'switch: account mutations are serialized');
need(/from '\.\/codexTurnAdmission\.js'/.test(main)
  && /const codexTurnAdmission = new CodexTurnAdmission<SessionProviderState>/.test(main),
  'turn gate: one process-wide production CodexTurnAdmission owns admission and lineage');
need(!/openAIAccountMutationInProgress|threadTurnQueues/.test(main),
  'turn gate: legacy boolean and thread-id-only queue are removed');
const codexChat = body(main, '  chat(payload: ChatPayload', '  private async runChatTurn');
need(codexChat.length > 0 && !/^\s*async chat\(/m.test(codexChat)
  && /codexTurnAdmission\.runTurn\([\s\S]*?\{ requestId: payload\.requestId, scope \}/.test(codexChat),
  'turn gate: chat admits synchronously at a non-async boundary before provider work');
need(/function codexTurnScopeForPayload[\s\S]*?payload\.workerExecution[\s\S]*?kind: 'worker'[\s\S]*?workerKey: requestId/.test(main)
  && /const requestId = String\(payload\.requestId \|\| ''\)\.trim\(\)/.test(main)
  && /if \(!requestId\) throw new Error\('requestId is required for Codex turn admission'\)/.test(main)
  && /if \(sessionId\)[\s\S]*?kind: 'session'[\s\S]*?sessionId/.test(main)
  && /kind: 'thread', threadId/.test(main)
  && /kind: 'isolated', isolatedKey: requestId/.test(main),
  'turn gate: sessions have stable scope while required worker, known-thread, and isolated keys retain intended concurrency');
need(/historyRewoundTurns[\s\S]*?\? 'rewind'[\s\S]*?explicitThreadReset[\s\S]*?\? 'reset'/.test(main)
  && /hasOwnProperty\.call\(openAIState, 'codexThreadId'\)/.test(main)
  && /lineageIntent === 'rewind'[\s\S]*?failureBarrierSnapshot: codexRewindFailureBarrier\(payload\.providerState\)/.test(main)
  && /function codexRewindFailureBarrier[\s\S]*?codexThreadId: undefined[\s\S]*?lastTurnId: undefined[\s\S]*?codexSessionId: undefined[\s\S]*?codexSessionPath: undefined/.test(main),
  'lineage: reset and rewind override cached state while failed rewind retains a cleared-thread barrier');
need(/hydrateCodexPayloadForAdmission[\s\S]*?context\.sessionSnapshot\.present[\s\S]*?providerState: context\.sessionSnapshot\.value/.test(main)
  && /runHydratedChatTurn\([\s\S]*?hydrateCodexPayloadForAdmission\(payload, context\)/.test(codexChat),
  'lineage: queued session payloads hydrate from the admitted FIFO context at execution time');
const hydratedTurn = body(main, '  private async runHydratedChatTurn(', '  private async runChatTurn(');
const providerTailSet = hydratedTurn.indexOf('this.providerThreadTurnTails.set(providerThreadId, tail)');
const providerTailWait = hydratedTurn.indexOf('await waitForCodexProviderThreadQueue(previous, ac.signal)');
const providerTurnStart = hydratedTurn.indexOf('return await this.runChatTurn(');
need(/providerThreadId = String\(payload\.providerState\?\.openai\?\.codexThreadId/.test(hydratedTurn)
  && providerTailSet >= 0 && providerTailWait > providerTailSet && providerTurnStart > providerTailWait,
  'turn gate: distinct sessions sharing one hydrated provider thread serialize before active routing');
need(/function waitForCodexProviderThreadQueue[\s\S]*?signal\.addEventListener\('abort', onAbort/.test(main)
  && /function waitForCodexProviderThreadQueue[\s\S]*?signal\.removeEventListener\('abort', onAbort\)/.test(main)
  && /void tail\.then\([\s\S]*?providerThreadTurnTails\.delete\(providerThreadId\)/.test(hydratedTurn)
  && /finally \{\s*release\(\);\s*\}/.test(hydratedTurn)
  && !/providerThreadTurnTails\.clear\(/.test(main),
  'turn gate: a canceled shared-thread waiter releases its gate without bypassing the live predecessor');
const runChatTurn = body(main, '  private async runChatTurn(', '  private resetBridgeCapabilityGates');
need(/ensureThreadWithRecovery\(payload, emit, ac\)/.test(runChatTurn),
  'lineage: the hydrated admitted payload is the one used for provider thread acquisition');
const providerStateEmitter = body(main, '  private emitProviderState(', '  private async ensureStarted');
need(/const state: SessionProviderState/.test(providerStateEmitter)
  && /active\.admissionContext\.publishSessionSnapshot\(state\)/.test(providerStateEmitter)
  && /active\.emit\('provider_state', \{ provider: 'openai', state \}\)/.test(providerStateEmitter),
  'lineage: the exact admitted turn publishes the full emitted provider state');
const mutationGate = body(main, 'function withOpenAIAccountMutationLock', 'function reconcileOpenAIAccountStore');
need(/return codexTurnAdmission\.runAccountMutation\([\s\S]*?\(\) => withOpenAIAccountLock\(work\)/.test(mutationGate),
  'switch: every mutation acquires its synchronous lease before joining the account lock');
need(/assertOpenAIAccountSwitchIdle[\s\S]*?codexTurnAdmission\.health\(\)\.admittedTurns/.test(main),
  'switch: queued, startup, and initialized Codex turns all block account changes');
need(/for \(const id of removedIds\) \{[\s\S]*?codexTurnAdmission\.forgetSession\(id\)/.test(main),
  'lineage: authoritative session deletion releases bridge-local snapshots and sequence state');
const credentialRestart = body(main, 'async restartWithCredentialMutation(', 'private async ensureThread');
const stopAt = credentialRestart.indexOf('await this.stopAndWait(');
const mutateAt = credentialRestart.indexOf('await mutateCredential()');
const startAt = credentialRestart.indexOf('await this.ensureStartedUnlocked()');
need(stopAt >= 0 && mutateAt > stopAt && startAt > mutateAt,
  'switch: credential restart must await teardown, mutate auth, then start the replacement writer');
need(/private async ensureStarted\([^)]*\)[\s\S]*?await this\.lifecycleBarrier;/.test(main),
  'switch: status and other bridge starts must wait behind the lifecycle barrier');
const activateOpenAIAccount = body(main, 'async function activateOpenAIAccountUnlocked', 'async function waitForOpenAIAccountLogin');
need(/restartWithCredentialMutation\([\s\S]*?writeCodexAuthSnapshotAtomic\(target\.auth\)[\s\S]*?verifyOpenAIAccountActive\(target\)/.test(activateOpenAIAccount),
  'switch: mirrors auth only inside the stopped-writer boundary and verifies the selected account');
const rollbackActivation = body(main, 'async function rollbackOpenAIAccountActivation', 'function resetOpenAIAccountUsage');
need(/restartWithCredentialMutation\([\s\S]*?writeCodexAuthSnapshotAtomic\(previousSnapshot\)[\s\S]*?clearCodexAuthSnapshot\(\)/.test(rollbackActivation),
  'rollback: restores or clears auth only inside the stopped-writer boundary');
need(/rollbackOpenAIAccountActivation/.test(main), 'switch: has an explicit rollback path when restart or verification fails');
const addOpenAIAccount = body(main, 'async function addOpenAIAccount()', 'async function switchOpenAIAccount');
need(/codexBridge\.signIn\(\)/.test(addOpenAIAccount), 'add: starts managed ChatGPT OAuth directly');
need(!/codexBridge\.signOut\(\)|(?:request|rawRequest)\(['"]account\/logout['"]/.test(addOpenAIAccount), 'add: never revokes the current ChatGPT token before replacement OAuth succeeds');
const addRollbacks = [...addOpenAIAccount.matchAll(/rollbackOpenAIAccountActivation\(/g)].map((match) => match.index ?? -1);
need(addRollbacks.length >= 3 && addRollbacks.every((at) => {
  const cancelledAt = addOpenAIAccount.lastIndexOf('cancelPendingLogin()', at);
  return cancelledAt >= 0 && at - cancelledAt < 400;
}), 'add: every pending-login rollback is preceded by cancellation');
need(addOpenAIAccount.indexOf('pendingLoginId = undefined', addOpenAIAccount.indexOf('verifyOpenAIAccountActive(target)')) > 0,
  'add: retains the pending login id until restart verification commits');
need(/account\/login\/cancel/.test(main), 'add: bridge exposes native pending-login cancellation');
need(/ipcMain\.handle\('openai:accountsList'/.test(main) && /ipcMain\.handle\('openai:accountsAdd'/.test(main), 'ipc: ChatGPT list and add handlers exist');
need(/ipcMain\.handle\('openai:accountsSwitch'/.test(main) && /ipcMain\.handle\('openai:accountsRemove'/.test(main), 'ipc: ChatGPT switch and remove handlers exist');
need(/accounts:\s*\{[\s\S]*?list:[\s\S]*?add:[\s\S]*?switch:[\s\S]*?remove:/.test(preload), 'preload: exposes provider-specific account operations');
need(/openai:\s*\{[\s\S]*?accounts:\s*\{[\s\S]*?Promise<\{ accounts: OpenAIAccountInfo\[\]/.test(types), 'types: exposes redacted ChatGPT account operations');

                                                                                
                                                              
need(/openaiAccounts:\s*OpenAIAccountInfo\[\]/.test(sessions) && /refreshOpenAIAccounts:\s*\(\) => Promise<void>/.test(sessions), 'renderer store: tracks redacted ChatGPT slots and refresh contract');
need(/async refreshOpenAIAccounts\(\)[\s\S]*?window\.api\.openai\?\.accounts\?\.list/.test(sessions), 'renderer store: refreshes ChatGPT slots through provider IPC');
need(/type AccountProvider = 'claude' \| 'openai'/.test(accountSwitcher), 'shared actions: provider is explicit');
need(/provider === 'claude'[\s\S]*?window\.api\.accounts[\s\S]*?window\.api\.openai\.accounts/.test(accountSwitcher), 'shared actions: routes each provider to its own IPC');
                                                                                   
                                                                                 
need(/caption:\s*providerLabel\('claude'\)/.test(titleBar),
  'titlebar: identity caption uses providerLabel for Claude');
need(/id:\s*'claude' as const[\s\S]*?id:\s*'openai' as const[\s\S]*?id:\s*'xai' as const[\s\S]*?id:\s*'moonshot' as const/.test(titleBar),
  'titlebar: all four providers render through one uniform row array');
need(/acct\.addAccount\(p\.id as 'claude' \| 'openai'\)/.test(titleBar),
  'titlebar: Claude and ChatGPT share the same managed sign-in affordance');
need(/acct\.switchTo\(p\.id as 'claude' \| 'openai', a\.id\)/.test(titleBar),
  'titlebar: Claude and ChatGPT share the same account switch rows');
need(/grok\?\.status\?\.\(\)[\s\S]*?kimiStatus\?\.\(\)/.test(titleBar), 'titlebar: probes Grok and Kimi auth status when the menu opens');
                                                                                
                                                                         
                                                                                
                                  
need(/id:\s*'claude'[\s\S]*?name:\s*'Claude'/.test(settings) && /id:\s*'openai'[\s\S]*?name:\s*'ChatGPT'/.test(settings), 'settings: renders co-equal provider account cards');
                                                                      
                                                         
need(/addAccount\('claude'\)/.test(settings) && /addAccount\('openai'\)/.test(settings),
  'settings: both Claude and ChatGPT cards expose their managed add actions');
need(/Sign in with your Claude subscription/.test(settings)
  && /an explicit Console API key still takes precedence/.test(settings),
  'settings: the Claude card states the subscription flow and API-key precedence');
need(/switchTo\('openai', a\.id\)/.test(settings) && /removeAccount\('openai', a\.id\)/.test(settings), 'settings: ChatGPT rows support switch and removal');
need(!/Section title="Codex \/ OpenAI"/.test(settings), 'settings: single ChatGPT account avoids the old expanded status panel');
need(/title="Claude account"/.test(accountModal) && /Sign in with Claude/.test(accountModal), 'account modal: remains explicitly Claude-only');
need(/detail\.provider === 'openai'[\s\S]*?refreshOpenAIAccounts[\s\S]*?Switched ChatGPT account/.test(app), 'feedback: auth-change events are provider-aware');

                                                                        
                                                                                
                                                                              
                                                                                
                                                                                
                                                    
need(/persistRefreshedTokens/.test(main) && /refreshAccountSnapshot/.test(main)
  && /getValidAccessTokenForAccountSnapshot/.test(main) && /function refreshTokens\(/.test(main),
  'refresh ownership: the Claude token-refresh stack must live in main');
need(/export function setActiveAccount\(id: string\): boolean/.test(main)
  && /function saveAccountsStore\(s: AccountsStore\)/.test(main),
  'saved Claude identity slots must stay locally managed for identification and removal');
need(/async function doSwitchAccount\([\s\S]{0,900}?missing subscription scope[\s\S]{0,300}?setActiveAccount\(id\)/.test(main),
  'Claude account switching must refuse scope-downgraded slots before activating');

if (failures.length) {
  console.error('check-account-switcher-dualprov: FAIL');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-account-switcher-dualprov: OK');
