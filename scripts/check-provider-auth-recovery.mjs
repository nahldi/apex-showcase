import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

const ROOT = new URL('../', import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, ROOT), 'utf8').replace(/\r\n/g, '\n');
const exists = (file) => fs.existsSync(new URL(file, ROOT));
const scopeArg = process.argv.find((arg) => arg.startsWith('--scope='));
const scope = scopeArg ? scopeArg.slice('--scope='.length).toUpperCase() : 'ALL';
const validScopes = new Set(['ALL', 'O1', 'O2', 'O3', 'O4']);
if (!validScopes.has(scope)) throw new Error(`unknown scope: ${scope}`);

const sources = {
  main: read('electron/main.ts'),
  settings: read('src/components/SettingsPage.tsx'),
  title: read('src/components/TitleBar.tsx'),
  sessions: read('src/stores/sessions.ts'),
  types: read('src/types.ts'),
  sync: read('electron/sync.ts'),
  provider: exists('electron/providerAuthState.ts') ? read('electron/providerAuthState.ts') : '',
};

const EXACT_CODEX_REFRESH_ERROR = 'Your access token could not be refreshed. Please log out and sign in again.';
                                                                            
                                                                            
                                                                       
                                         
const EXACT_CLAUDE_API_KEY_REQUIRED = 'Claude is not signed in. Sign in with Claude in Settings, or add an Anthropic Console API key.';
const EXACT_CLAUDE_SUBSCRIPTION_REFUSED = 'That value is a Claude.ai subscription token, not a Console API key. Use Sign in with Claude for subscription access, or paste a Claude Console API key.';
const failures = new Map();
for (const id of ['O1', 'O2', 'O3', 'O4']) failures.set(id, []);

function fail(id, message) {
  failures.get(id).push(message);
}

function need(id, condition, message) {
  if (!condition) fail(id, message);
}

function selected(id) {
  return scope === 'ALL' || scope === id;
}

async function loadProviderModule() {
  if (!sources.provider) return null;
  try {
    const output = ts.transpileModule(sources.provider, {
      compilerOptions: {
        module: ts.ModuleKind.ES2022,
        target: ts.ScriptTarget.ES2022,
        isolatedModules: true,
      },
      fileName: 'providerAuthState.ts',
      reportDiagnostics: true,
    });
    const diagnostics = output.diagnostics || [];
    if (diagnostics.some((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)) {
      return { __loadError: 'providerAuthState.ts did not transpile' };
    }
    const payload = Buffer.from(output.outputText, 'utf8').toString('base64');
    return await import(`data:text/javascript;base64,${payload}`);
  } catch (error) {
    return { __loadError: error instanceof Error ? error.message : String(error) };
  }
}

function claudeInferenceRegion(source) {
  const start = source.indexOf('// Renderer-provided apiKey is IGNORED');
  const end = source.indexOf('\nfunction midStreamRetryNotice', Math.max(0, start + 1));
  if (start < 0) return '';
  return source.slice(start, end > start ? end : source.length);
}

function claudeResolverRegion(source) {
  const start = source.indexOf('async function resolveClaudeInferenceCredential');
  if (start < 0) return '';
  const end = source.indexOf('\n}', start);
  return end > start ? source.slice(start, end + 2) : '';
}

function claudeInferenceViolations(source) {
  const region = claudeInferenceRegion(source);
  const resolver = claudeResolverRegion(source);
  const out = [];
  if (!region) return ['Claude inference region was not found'];
  if (!resolver) return ['Claude credential resolver was not found'];
  if (!/resolveClaudeInferenceCredential\s*\(\)/.test(region)) {
    out.push('Claude inference does not use the shared credential resolver');
  }
                                                                                 
  if (!/const apiKey = readApiKey\(\);[\s\S]{0,120}selectClaudeInferenceCredential\(\{ apiKey \}\)/.test(resolver)) {
    out.push('Claude credential resolver does not give the encrypted Console API key precedence');
  }
  if (!/getValidAccessToken\s*\(\)/.test(resolver) || !/oauthAccessToken/.test(resolver)) {
    out.push('Claude credential resolver must fall back to the refreshable subscription grant');
  }
  if (!/readApiKey\s*\(\)/.test(source)) {
    out.push('Claude inference does not read the encrypted main-process API key');
  }
                                                                                
                                                                 
  if (!/Authorization['"]?\s*\]?\s*=\s*`Bearer/.test(region)) {
    out.push('Claude inference is missing the subscription OAuth Bearer branch');
  }
  if (!/claude-code-20250219,oauth-2025-04-20/.test(region)) {
    out.push('Claude inference OAuth branch is missing the CLI request identity betas');
  }
  if (!/headers\[['"]x-api-key['"]\]\s*=/.test(region)) {
    out.push('Claude inference does not set x-api-key from the selected credential');
  }
  if (!/accessToken \? filterOAuthSubscriptionTools\(TOOL_DEFS\) : TOOL_DEFS/.test(region)
    || !/body\.tools\s*=\s*composedToolDefs;/.test(region)) {
    out.push('Claude inference must filter extra-usage tools on OAuth and send the composed catalog');
  }
  return out;
}

function bypassClaudeCredentialResolver(source) {
  return source.replace(
    'claudeCredential = await resolveClaudeInferenceCredential();',
    "claudeCredential = { mode: 'oauth', accessToken: await getValidAccessToken() } as never;",
  );
}

function dropClaudeOAuthFallback(source) {
  return source.replace(
    'const oauthAccessToken = await getValidAccessToken();',
    'const oauthAccessToken = null;',
  );
}

function dropClaudeOAuthHeaders(source) {
  return source.replace(
    "    headers['Authorization'] = `Bearer ${accessToken}`;",
    '    // Bearer removed',
  );
}

   
                                                                              
                                                                              
                                                      
   
function claudeCopyViolations(main, settings) {
  const out = [];
                                                                                
                                                                  
  if (!settings.includes('Claude inference uses your subscription sign-in (claude_code scope) or an Anthropic Console API key.')) {
    out.push('Billing does not state the supported Claude inference contract');
  }
  if (/subscription sign-in cannot authorize|does not use Claude\.ai OAuth for inference/.test(settings)) {
    out.push('Billing falsely denies the supported Claude subscription inference');
  }
  if (settings.includes('Send a Claude API-key turn to load passive plan limits.')
    || main.includes('Send a Claude API-key turn to load passive plan limits.')) {
    out.push('Usage still mislabels Console API-key headers as Claude subscription plan limits');
  }
  if (!settings.includes('No Claude Console API-key usage snapshot is available yet.')
    || !main.includes('No Claude Console API-key usage snapshot is available yet.')) {
    out.push('main and renderer do not share truthful empty Console API-key snapshot guidance');
  }
  if (!settings.includes('Claude Console API-key limit snapshot')) {
    out.push('Usage does not identify its passive data as a Console API-key snapshot');
  }
  if (/Claude Pro and Max subscription usage/.test(settings) || /Claude Pro and Max subscription usage/.test(main)) {
    out.push('Usage still promises Claude subscription usage Apex cannot read');
  }
  return out;
}

function rendererSecretViolations(main, settings) {
  const out = [];
  const start = main.indexOf('function settingsForRenderer()');
  const end = main.indexOf('\n}', start);
  const rendererSettings = start >= 0 && end > start ? main.slice(start, end + 2) : '';
  if (!/redactProviderSettingsForRenderer\s*\(/.test(rendererSettings)) {
    out.push('settingsForRenderer does not use the provider secret redactor');
  }
  if (/settings\.apiKey\s*=|apiKey:\s*readApiKey\s*\(/.test(rendererSettings)) {
    out.push('settingsForRenderer exposes the decrypted Anthropic API key');
  }
  if (/\bs\.apiKey\b/.test(settings)) {
    out.push('SettingsPage hydrates its input from a renderer-visible Anthropic key');
  }
  if (!/const \[apiKeySet,\s*setApiKeySet\]\s*=\s*useState\(false\)/.test(settings)) {
    out.push('SettingsPage lacks separate saved-key presence state');
  }
  if (!/setApiKeySet\s*\(\s*!!nextKey\s*\)/.test(settings) || !/setApiKey\s*\(\s*['"]['"]\s*\)/.test(settings)) {
    out.push('Anthropic key save/remove does not clear input and update presence honestly');
  }
  return out;
}

function leakAnthropicKeyToRenderer(main) {
  const marker = '  return settings;\n}';
  return main.replace(marker, '  settings.apiKey = readApiKey();\n  return settings;\n}');
}

function hydrateAnthropicKeyInRenderer(settings) {
  const marker = '      setMoonshotApiKeySet(s.moonshotApiKeySet === true);';
  return settings.replace(marker, `      setApiKey((s.apiKey as string) || '');\n${marker}`);
}

async function runO1(provider) {
  if (!sources.provider) fail('O1', 'electron/providerAuthState.ts is missing');
  if (provider?.__loadError) fail('O1', `provider auth module load failed: ${provider.__loadError}`);
  need('O1', typeof provider?.selectClaudeInferenceCredential === 'function',
    'selectClaudeInferenceCredential behavior is missing');
  need('O1', typeof provider?.redactProviderSettingsForRenderer === 'function',
    'redactProviderSettingsForRenderer behavior is missing');

  if (typeof provider?.selectClaudeInferenceCredential === 'function') {
    try {
      const selectedCredential = provider.selectClaudeInferenceCredential({ apiKey: '  sk-ant-test-value  ' });
      need('O1', selectedCredential?.mode === 'api-key' && selectedCredential?.apiKey === 'sk-ant-test-value',
        'API-key selector did not normalize and select the supported key');
    } catch (error) {
      fail('O1', `API-key selector rejected a valid key: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      provider.selectClaudeInferenceCredential({ apiKey: '', oauthAccessToken: '', oauthScope: '' });
      fail('O1', 'missing Claude credential did not throw');
    } catch (error) {
      need('O1', (error instanceof Error ? error.message : String(error)) === EXACT_CLAUDE_API_KEY_REQUIRED,
        'missing Claude credential error does not name the supported Console API-key remedy');
    }
    try {
      const oauthSelected = provider.selectClaudeInferenceCredential({
        apiKey: '',
        oauthAccessToken: 'oauth-token',
        oauthScope: 'user:profile user:sessions:claude_code',
      });
      need('O1', oauthSelected?.mode === 'oauth' && oauthSelected?.accessToken === 'oauth-token',
        'a claude_code-scoped subscription token must authorize inference (ADR 0060)');
    } catch (error) {
      fail('O1', `claude_code-scoped OAuth was refused: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      provider.selectClaudeInferenceCredential({
        apiKey: '',
        oauthAccessToken: 'oauth-token',
        oauthScope: 'user:profile user:inference',
      });
      fail('O1', 'a scope-downgraded OAuth token still authorized Apex inference');
    } catch (error) {
      need('O1', /claude_code session scope/i.test(error instanceof Error ? error.message : String(error)),
        'scope-downgraded OAuth refusal must name the missing claude_code scope');
    }
    try {
      provider.selectClaudeInferenceCredential({ apiKey: 'sk-ant-oat-pasted-subscription-token' });
      fail('O1', 'a pasted Claude.ai subscription credential was accepted as an API key');
    } catch (error) {
      need('O1', (error instanceof Error ? error.message : String(error)) === EXACT_CLAUDE_SUBSCRIPTION_REFUSED,
        'pasted subscription credential refusal does not explain the supported remedy');
    }
  }

  if (typeof provider?.redactProviderSettingsForRenderer === 'function') {
    const secret = 'sk-ant-APEX_SENTINEL_NEVER_RENDER';
    const input = {
      apiKey: secret,
      xaiApiKey: 'xai-secret',
      moonshotApiKey: 'moonshot-secret',
      ordinarySetting: 'kept',
    };
    try {
      const redacted = provider.redactProviderSettingsForRenderer(input, {
        anthropic: true,
        xai: true,
        moonshot: true,
      });
      const wire = JSON.stringify(redacted);
      need('O1', redacted?.ordinarySetting === 'kept', 'settings redactor dropped a non-secret setting');
      need('O1', redacted?.apiKeySet === true, 'settings redactor omitted Anthropic key presence');
      need('O1', !Object.prototype.hasOwnProperty.call(redacted || {}, 'apiKey') && !wire.includes(secret),
        'settings redactor leaked the Anthropic key sentinel');
      need('O1', input.apiKey === secret, 'settings redactor mutated its input object');
    } catch (error) {
      fail('O1', `settings redactor threw: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  for (const violation of claudeInferenceViolations(sources.main)) fail('O1', violation);
  for (const violation of rendererSecretViolations(sources.main, sources.settings)) fail('O1', violation);
  for (const violation of claudeCopyViolations(sources.main, sources.settings)) fail('O1', violation);

  const bypassMutation = bypassClaudeCredentialResolver(sources.main);
  need('O1', bypassMutation !== sources.main, 'resolver bypass mutation could not be applied');
  need('O1', claudeInferenceViolations(bypassMutation).some((item) => /shared credential resolver/.test(item)),
    'resolver bypass mutation tooth did not fail the Claude inference audit');
  const resolverOAuthMutation = dropClaudeOAuthFallback(sources.main);
  need('O1', resolverOAuthMutation !== sources.main, 'resolver OAuth-drop mutation could not be applied');
  need('O1', claudeInferenceViolations(resolverOAuthMutation).some((item) => /refreshable subscription grant/.test(item)),
    'resolver OAuth-drop mutation tooth did not fail the Claude inference audit');
  const oauthHeaderMutation = dropClaudeOAuthHeaders(sources.main);
  need('O1', oauthHeaderMutation !== sources.main, 'OAuth header-drop mutation could not be applied');
  need('O1', claudeInferenceViolations(oauthHeaderMutation).some((item) => /missing the subscription OAuth Bearer branch/.test(item)),
    'OAuth header-drop mutation tooth did not fail the Claude inference audit');
  const mainLeakMutation = leakAnthropicKeyToRenderer(sources.main);
  need('O1', mainLeakMutation !== sources.main, 'main-process secret leak mutation could not be applied');
  need('O1', rendererSecretViolations(mainLeakMutation, sources.settings).some((item) => /exposes/.test(item)),
    'main-process secret leak mutation tooth did not fail');
  const rendererLeakMutation = hydrateAnthropicKeyInRenderer(sources.settings);
  need('O1', rendererLeakMutation !== sources.settings, 'renderer secret hydration mutation could not be applied');
  need('O1', rendererSecretViolations(sources.main, rendererLeakMutation).some((item) => /hydrates/.test(item)),
    'renderer secret hydration mutation tooth did not fail');
  const copyMutation = sources.settings.replace(
    'Claude inference uses your subscription sign-in (claude_code scope) or an Anthropic Console API key.',
    'Claude subscription sign-in cannot authorize inference here.',
  );
  need('O1', copyMutation !== sources.settings, 'Claude billing copy mutation could not be applied');
  need('O1', claudeCopyViolations(sources.main, copyMutation).some((item) => /falsely denies|does not state/.test(item)),
    'Claude billing copy mutation tooth did not fail the copy audit');
  const usageCopyMutation = sources.settings.replace(
    'No Claude Console API-key usage snapshot is available yet.',
    'Send a Claude API-key turn to load passive plan limits.',
  );
  need('O1', usageCopyMutation !== sources.settings, 'Claude usage copy mutation could not be applied');
  need('O1', claudeCopyViolations(sources.main, usageCopyMutation).some((item) => /mislabels Console API-key headers/.test(item)),
    'Claude usage copy mutation tooth did not fail the copy audit');
  const mainUsageCopyMutation = sources.main.replace(
    'No Claude Console API-key usage snapshot is available yet.',
    'Send a Claude API-key turn to load passive plan limits.',
  );
  need('O1', mainUsageCopyMutation !== sources.main, 'main Claude usage copy mutation could not be applied');
  need('O1', claudeCopyViolations(mainUsageCopyMutation, sources.settings).some((item) => /mislabels Console API-key headers/.test(item)),
    'main Claude usage copy mutation tooth did not fail the copy audit');
  const subscriptionUsageMutation = sources.settings.replace(
    'Claude Console API-key limit snapshot',
    'Claude Console API-key limit snapshot. Claude Pro and Max subscription usage appears here too',
  );
  need('O1', subscriptionUsageMutation !== sources.settings, 'Claude subscription usage promise mutation could not be applied');
  need('O1', claudeCopyViolations(sources.main, subscriptionUsageMutation).some((item) => /subscription usage Apex cannot read/.test(item)),
    'Claude subscription usage promise mutation tooth did not fail the copy audit');

  need('O1', /const apiKeyFile = path\.join\(userDataDir, 'anthropic-api-key\.bin'\)/.test(sources.main)
    && /atomicWriteSync\(apiKeyFile, safeStorage\.encryptString\(normalized\)\)/.test(sources.main),
  'Anthropic API key is not persisted through the encrypted main-process store');
}

function initialCodexFixture(provider) {
  return provider.createCodexAuthRecoveryState({
    hasSavedAccount: true,
    inferenceVerified: true,
  });
}

async function runO2(provider) {
  if (!sources.provider) fail('O2', 'electron/providerAuthState.ts is missing');
  if (provider?.__loadError) fail('O2', `provider auth module load failed: ${provider.__loadError}`);
  need('O2', typeof provider?.isTerminalCodexRefreshError === 'function',
    'terminal Codex refresh classifier behavior is missing');
  need('O2', typeof provider?.createCodexAuthRecoveryState === 'function',
    'Codex auth recovery initial-state behavior is missing');
  need('O2', typeof provider?.reduceCodexAuthRecovery === 'function',
    'Codex auth recovery reducer behavior is missing');

  if (typeof provider?.isTerminalCodexRefreshError === 'function') {
    need('O2', provider.isTerminalCodexRefreshError(EXACT_CODEX_REFRESH_ERROR) === true,
      'exact Codex refresh rejection is not terminal');
    need('O2', provider.isTerminalCodexRefreshError('temporary HTTP 401 while refreshing') === false,
      'ambiguous refresh noise is incorrectly terminal');
  }

  if (typeof provider?.createCodexAuthRecoveryState === 'function'
    && typeof provider?.reduceCodexAuthRecovery === 'function') {
    try {
      let state = initialCodexFixture(provider);
      let step = provider.reduceCodexAuthRecovery(state, { type: 'inference-failed', error: EXACT_CODEX_REFRESH_ERROR });
      state = step.state;
      need('O2', state.hasSavedAccount === true && state.inferenceVerified === false && state.needsReauth === true,
        'terminal refresh rejection did not immediately preserve slot and latch inference unusable');
      need('O2', JSON.stringify(step.effects) === JSON.stringify(['needs-reauth']),
        'first terminal refresh rejection did not emit exactly one needs-reauth effect');

      step = provider.reduceCodexAuthRecovery(state, { type: 'inference-failed', error: EXACT_CODEX_REFRESH_ERROR });
      state = step.state;
      need('O2', Array.isArray(step.effects) && step.effects.length === 0,
        'repeated terminal refresh rejection broadcast needs-reauth again');

      step = provider.reduceCodexAuthRecovery(state, { type: 'account-polled', present: true });
      state = step.state;
      need('O2', state.hasSavedAccount === true && state.inferenceVerified === false && state.needsReauth === true,
        'saved account polling falsely cleared terminal auth state');

      step = provider.reduceCodexAuthRecovery(state, { type: 'inference-succeeded' });
      state = step.state;
      need('O2', state.needsReauth === true && state.inferenceVerified === false,
        'inference alone cleared reauth before managed login completed');

      step = provider.reduceCodexAuthRecovery(state, { type: 'managed-login-completed', success: true });
      state = step.state;
      need('O2', state.needsReauth === true && state.inferenceVerified === false,
        'managed login alone claimed inference health before a successful inference');

      step = provider.reduceCodexAuthRecovery(state, { type: 'inference-succeeded' });
      state = step.state;
      need('O2', state.hasSavedAccount === true && state.inferenceVerified === true && state.needsReauth === false,
        'managed login plus successful inference did not clear terminal auth state');
    } catch (error) {
      fail('O2', `Codex auth recovery fixture threw: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  need('O2', /isTerminalCodexRefreshError/.test(sources.main) && /reduceCodexAuthRecovery/.test(sources.main),
    'main process does not integrate the terminal classifier and auth reducer');
  need('O2', /reason:\s*['"]needs-reauth['"]/.test(sources.main),
    'main process does not broadcast the needs-reauth transition');
  need('O2', /codex-auth-recovery\.json/.test(sources.main)
    && /loadCodexAuthRecoveryState\(\)/.test(sources.main)
    && /saveCodexAuthRecoveryState\(this\.authRecoveryState\)/.test(sources.main),
  'terminal Codex auth latch is not durably restored and saved');
  need('O2', /private openaiAuthRevoked = this\.authRecoveryState\.needsReauth/.test(sources.main),
    'the process breaker does not restore the durable terminal latch');
  need('O2', /codex-auth-recovery\.json/.test(sources.sync),
    'device-local Codex auth recovery state is not excluded from encrypted sync');
  const statusStart = sources.main.indexOf('  async status() {');
  const statusEnd = sources.main.indexOf('\n  private codexHomeFromResponse', statusStart);
  const statusRegion = statusStart >= 0 && statusEnd > statusStart ? sources.main.slice(statusStart, statusEnd) : '';
  need('O2', Boolean(statusRegion), 'Codex status function was not found');
  need('O2', !/clearOpenaiAuthRevoked|clearOpenaiAuthLatchOnly/.test(statusRegion),
    'account/read polling still clears terminal auth state from account presence');
  need('O2', /inferenceVerified/.test(statusRegion) && /needsReauth/.test(statusRegion) && /hasSavedAccount/.test(statusRegion),
    'Codex status does not expose saved-account and verified-inference truth separately');
  const signInStart = sources.main.indexOf('  async signIn() {');
  const signInEnd = sources.main.indexOf('\n  async signOut()', signInStart);
  const signInRegion = signInStart >= 0 && signInEnd > signInStart ? sources.main.slice(signInStart, signInEnd) : '';
  need('O2', /ensureStarted\(\{ managedLogin: true \}\)/.test(signInRegion),
    'managed ChatGPT login does not own the only terminal-latch startup exception');
  const ensureStart = sources.main.indexOf('  private async ensureStartedUnlocked(');
  const ensureEnd = sources.main.indexOf('\n  private async request(', ensureStart);
  const ensureRegion = ensureStart >= 0 && ensureEnd > ensureStart ? sources.main.slice(ensureStart, ensureEnd) : '';
  need('O2', /this\.openaiAuthRevoked/.test(ensureRegion)
    && /options\.managedLogin/.test(ensureRegion)
    && /this\.authRecoveryState\.managedLoginCompleted/.test(ensureRegion),
  'ordinary app-server starts are not refused until managed login can prove inference');
  const loginCompletedStart = sources.main.indexOf("if (method === 'account/login/completed')");
  const loginCompletedEnd = sources.main.indexOf("if (method === 'account/rateLimits/updated')", loginCompletedStart);
  const loginCompletedRegion = loginCompletedStart >= 0 && loginCompletedEnd > loginCompletedStart
    ? sources.main.slice(loginCompletedStart, loginCompletedEnd)
    : '';
  need('O2', /managed-login-completed/.test(loginCompletedRegion)
    && !/clearOpenaiAuthRevoked/.test(loginCompletedRegion),
  'managed login completion still clears the breaker before inference succeeds');
}

function presentationCall(source) {
  const match = source.match(/providerAuthPresentation\(\{\s*hasSavedAccount:\s*([^,\n]+),\s*inferenceVerified:\s*([^,\n]+),\s*needsReauth:\s*([^}\n]+)\}\)/m);
  if (!match) return null;
  return { full: match[0], saved: match[1].trim(), verified: match[2].trim(), reauth: match[3].trim() };
}

function uiTruthViolations(source, name) {
  const out = [];
  const call = presentationCall(source);
  if (!call) return [`${name} does not call providerAuthPresentation with all three truth inputs`];
  if (call.saved.replace(/\s+/g, '') === call.verified.replace(/\s+/g, '')) {
    out.push(`${name} derives verified inference from saved-account presence`);
  }
  if (!/\.label\}/.test(source)) out.push(`${name} does not render the presentation label`);
  if (!/sign-in-again/.test(source)) out.push(`${name} does not expose a managed reauth action`);
  return out;
}

function mutateUiToSavedSlotTruth(source) {
  const call = presentationCall(source);
  if (!call) return source;
  return source.replace(call.full, call.full.replace(call.verified, call.saved));
}

async function runO3(provider) {
  if (!sources.provider) fail('O3', 'electron/providerAuthState.ts is missing');
  if (provider?.__loadError) fail('O3', `provider auth module load failed: ${provider.__loadError}`);
  need('O3', typeof provider?.providerAuthPresentation === 'function',
    'providerAuthPresentation behavior is missing');
  if (typeof provider?.providerAuthPresentation === 'function') {
    try {
      const stale = provider.providerAuthPresentation({
        hasSavedAccount: true,
        inferenceVerified: false,
        needsReauth: true,
      });
      need('O3', stale?.connected === false && stale?.label === 'Sign in again' && stale?.action === 'sign-in-again',
        'saved but unverified auth does not present Sign in again');
      const healthy = provider.providerAuthPresentation({
        hasSavedAccount: true,
        inferenceVerified: true,
        needsReauth: false,
      });
      need('O3', healthy?.connected === true && healthy?.action === 'manage',
        'verified inference does not present connected management state');
      const missing = provider.providerAuthPresentation({
        hasSavedAccount: false,
        inferenceVerified: false,
        needsReauth: false,
      });
      need('O3', missing?.connected === false && missing?.label === 'Sign in' && missing?.action === 'sign-in',
        'missing account does not present first sign-in state');
    } catch (error) {
      fail('O3', `provider auth presentation fixture threw: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  for (const violation of uiTruthViolations(sources.settings, 'SettingsPage')) fail('O3', violation);
  for (const violation of uiTruthViolations(sources.title, 'TitleBar')) fail('O3', violation);
  need('O3', /openaiInferenceVerified/.test(sources.sessions) && /openaiNeedsReauth/.test(sources.sessions),
    'session store does not retain verified inference and reauth state separately');
  need('O3', /inferenceVerified\?:\s*boolean/.test(sources.types) && /needsReauth\?:\s*boolean/.test(sources.types),
    'OpenAI auth IPC type does not expose inference verification and reauth state');

  const settingsMutation = mutateUiToSavedSlotTruth(sources.settings);
  need('O3', settingsMutation !== sources.settings, 'SettingsPage saved-slot mutation could not be applied');
  need('O3', uiTruthViolations(settingsMutation, 'SettingsPage').some((item) => /saved-account presence/.test(item)),
    'SettingsPage saved-slot-only mutation tooth did not fail');
  const titleMutation = mutateUiToSavedSlotTruth(sources.title);
  need('O3', titleMutation !== sources.title, 'TitleBar saved-slot mutation could not be applied');
  need('O3', uiTruthViolations(titleMutation, 'TitleBar').some((item) => /saved-account presence/.test(item)),
    'TitleBar saved-slot-only mutation tooth did not fail');
}

function runExistingGuard(script) {
  const result = spawnSync(process.execPath, [script], {
    cwd: new URL('.', ROOT),
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120_000,
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`.trim().replace(/\s+/g, ' ');
  return { ok: result.status === 0, output: output.slice(0, 500), status: result.status };
}

async function runO4() {
  for (const script of [
    'scripts/check-openai-provider.mjs',
    'scripts/check-codex-home-isolation.mjs',
    'scripts/check-codex-auth-precedence.mjs',
  ]) {
    const result = runExistingGuard(script);
    need('O4', result.ok, `${script} exited ${result.status}: ${result.output}`);
  }
}

const provider = scope === 'O4' ? null : await loadProviderModule();
if (selected('O1')) await runO1(provider);
if (selected('O2')) await runO2(provider);
if (selected('O3')) await runO3(provider);
if (selected('O4')) await runO4();

let failed = false;
for (const id of ['O1', 'O2', 'O3', 'O4']) {
  if (!selected(id)) continue;
  const rows = failures.get(id);
  if (rows.length) {
    failed = true;
    console.error(`provider-auth-recovery ${id}: FAIL`);
    for (const row of rows) console.error(`  - ${row}`);
  } else {
    console.log(`provider-auth-recovery ${id}: OK`);
  }
}
if (failed) process.exit(1);
