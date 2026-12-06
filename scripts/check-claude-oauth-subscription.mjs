                                            
                                                                              
                                                                                  
                                                                               
import assert from 'node:assert/strict';
import fs from 'node:fs';
import ts from 'typescript';

const ROOT = new URL('../', import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, ROOT), 'utf8').replace(/\r\n/g, '\n');

const sources = {
  provider: read('electron/providerAuthState.ts'),
  main: read('electron/main.ts'),
  settings: read('src/components/SettingsPage.tsx'),
  title: read('src/components/TitleBar.tsx'),
};

async function loadProvider(source = sources.provider) {
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
      isolatedModules: true,
    },
    fileName: 'providerAuthState.ts',
    reportDiagnostics: true,
  });
  const errors = (output.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, 'providerAuthState.ts must transpile standalone');
  return import(`data:text/javascript;base64,${Buffer.from(output.outputText).toString('base64')}`);
}

function between(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `missing start marker: ${startMarker}`);
  const end = source.indexOf(endMarker, start + startMarker.length);
  assert.notEqual(end, -1, `missing end marker: ${endMarker}`);
  return source.slice(start, end);
}

function sourceFailures(main = sources.main, settings = sources.settings, title = sources.title) {
  const failures = [];
  const status = between(main, "ipcMain.handle('auth:status'", 'function removeClaudeAccount');
  const signIn = between(main, "ipcMain.handle('auth:signIn'", '// ---------------------------------------------------------------------------\n// Multi-account IPC');
  const add = between(main, 'async function addClaudeAccount', "ipcMain.handle('accounts:add'");
  const switching = between(main, 'async function doSwitchAccount', '// Lightweight account list for the mobile portal');
  const resolver = between(main, 'async function resolveClaudeInferenceCredential', 'const TOOL_DEFS = [');
  const verifier = between(main, 'async function callClaudeActionVerifier', 'const ACTION_VERIFIER_SCHEMA');
  const inference = between(main, '// Renderer-provided apiKey is IGNORED', '\nfunction midStreamRetryNotice');
  const modelRefresh = between(main, 'function refreshLiveClaudeModels()', 'function getCachedClaudeModels()');
  const keyWriter = between(main, 'function writeApiKey(', 'function elxrCredentialEncryptionAvailable');
  const settingsSet = between(main, "ipcMain.handle('settings:set'", "ipcMain.handle('store:get'");
  const portalProviders = between(main, 'async function listPortalProviders()', 'function augmentPortalCapabilitiesWithKimi');
  const portalActions = between(main, 'providerSignIn: async', 'getUpdateStatus: async');
  const claudeSettings = between(settings, "\n      id: 'claude',", "\n      id: 'openai',");

                                                   
  if (!/user:sessions:[\s\S]{0,20}claude_code/.test(status) || !/clearTokens\(\);/.test(status)
    || !/needsReauth: true/.test(status)) {
    failures.push('Claude status must clear a scope-downgraded token and surface needsReauth');
  }
  if (!/mode: apiKeySet \? 'apiKey' : 'oauth'/.test(status)) {
    failures.push('Claude status must report oauth mode for a usable subscription token');
  }
                                                        
  if (!/runOAuthSignIn\(\{ partition: 'persist:claude-oauth' \}\)/.test(signIn) || !/saveTokens\(r\.tokens\)/.test(signIn)) {
    failures.push('Claude sign-in must run the managed OAuth flow into tokens.bin');
  }
  if (!/runOAuthSignIn\(\{ partition \}\)/.test(add) || !/missing subscription scope/.test(add)
    || !/setActiveAccount\(id\)/.test(add)) {
    failures.push('Claude account add must mint a scope-checked slot and activate it');
  }
  if (!/setActiveAccount\(id\)/.test(switching) || !/missing subscription scope/.test(switching)) {
    failures.push('Claude account switching must refuse scope-downgraded slots and swap tokens');
  }
                                                           
  if (!/const apiKey = readApiKey\(\);[\s\S]{0,120}selectClaudeInferenceCredential\(\{ apiKey \}\)/.test(resolver)
    || !/getValidAccessToken\(\)/.test(resolver)
    || !/oauthAccessToken/.test(resolver)) {
    failures.push('Claude inference resolver must be API-key-first with an OAuth fallback');
  }
  if (!/hasConfiguredClaudeInferenceCredential[\s\S]*return !!readApiKey\(\) \|\| !!loadTokens\(\)/.test(resolver)) {
    failures.push('worker availability must count a saved subscription token as usable Claude inference');
  }
                                                         
  if (!/'x-api-key': verifierApiKey/.test(verifier)
    || !/Authorization: `Bearer \$\{verifierAccessToken\}`/.test(verifier)
    || !/claude-code-20250219,oauth-2025-04-20/.test(verifier)
    || !/You are Claude Code, Anthropic's official CLI for Claude\./.test(verifier)) {
    failures.push('Claude action verifier must support both credential modes with the CLI identity');
  }
  if (!/credential\.mode === 'api-key'/.test(modelRefresh)
    || !/Bearer \$\{credential\.accessToken\}/.test(modelRefresh)) {
    failures.push('Claude model catalog must support both credential modes');
  }
                                                                    
  if (!/const apiKey = claudeCredential\.mode === 'api-key' \? claudeCredential\.apiKey : '';/.test(inference)
    || !/const accessToken = claudeCredential\.mode === 'oauth' \? claudeCredential\.accessToken : null;/.test(inference)) {
    failures.push('Claude stream must extract both credential modes');
  }
  if (!/headers\['Authorization'\] = `Bearer \$\{accessToken\}`;/.test(inference)
    || !/claude-code-20250219,oauth-2025-04-20,\$\{featureBetas\}/.test(inference)
    || !/headers\['x-app'\] = 'cli';/.test(inference)
    || !/X-Claude-Code-Session-Id/.test(inference)) {
    failures.push('Claude stream OAuth branch must match the CLI request identity');
  }
  if (!/systemBlocks\.unshift\(\{ type: 'text', text: CLAUDE_CODE_SYSTEM_PREFIX \}\)/.test(inference)) {
    failures.push('Claude stream OAuth branch must send the Claude Code system prefix first');
  }
  if (!/accessToken \? filterOAuthSubscriptionTools\(TOOL_DEFS\) : TOOL_DEFS/.test(inference)) {
    failures.push('Claude stream must filter extra-usage tools on the OAuth path');
  }
                                                                                          
  if (!/selectClaudeInferenceCredential\(\{ apiKey: normalized \}\)/.test(keyWriter)
    || !/validatedKey\.mode !== 'api-key'/.test(keyWriter)) {
    failures.push('Claude key persistence must accept only selector-approved Console keys');
  }
  if (!/writeApiKey\(anthropicApiKey\);\s*notifyProviderCredentialChanged\('claude'\);/.test(settingsSet)) {
    failures.push('desktop Claude API-key changes do not refresh other windows and mobile provider state');
  }
                                                 
  if (!/signedIn: claudeApiKeySet \|\| claudeOauthUsable/.test(portalProviders)
    || !/canSignIn: true/.test(portalProviders)
    || !/supportsApiKey: true/.test(portalProviders)) {
    failures.push('mobile provider status must expose both supported Claude paths');
  }
  if (!/provider === 'claude'[\s\S]{0,300}addClaudeAccount\(\)/.test(portalActions)
    || !/provider === 'claude'[\s\S]*writeApiKey\(key\)/.test(portalActions)) {
    failures.push('mobile provider actions must offer Claude sign-in and API-key save');
  }
                                    
  if (!/subscription: \{ label: 'Subscription', pane: claudeSavedIdentitiesPane \}/.test(claudeSettings)
    || !/Sign in with Claude/.test(claudeSettings)
    || !/apiKey: \{ label: 'API key', pane: claudeApiKeyPane \}/.test(claudeSettings)) {
    failures.push('Settings must offer both the subscription sign-in and the API key');
  }
  if (!/auth\.mode === 'oauth' \? 'Claude subscription' : 'Claude Console API key'/.test(title)) {
    failures.push('TitleBar must present the active Claude credential mode truthfully');
  }
  return failures;
}

const provider = await loadProvider();
assert.equal(typeof provider.selectClaudeInferenceCredential, 'function');

                                                             
const apiKey = provider.selectClaudeInferenceCredential({
  apiKey: '  sk-ant-api-key  ',
  oauthAccessToken: 'oauth-token',
  oauthScope: 'user:sessions:claude_code',
});
assert.deepEqual(apiKey, { mode: 'api-key', apiKey: 'sk-ant-api-key' }, 'explicit API key must win over OAuth');

                                                   
assert.deepEqual(
  provider.selectClaudeInferenceCredential({
    apiKey: '',
    oauthAccessToken: 'oauth-token',
    oauthScope: 'openid profile user:sessions:claude_code',
  }),
  { mode: 'oauth', accessToken: 'oauth-token' },
  'claude_code-scoped OAuth must authorize inference',
);
                                                                          
assert.deepEqual(
  provider.selectClaudeInferenceCredential({ apiKey: '', oauthAccessToken: 'oauth-token', oauthScope: '' }),
  { mode: 'oauth', accessToken: 'oauth-token' },
  'scope-omitted OAuth (matched request scope) must authorize inference',
);
                                                                     
assert.throws(
  () => provider.selectClaudeInferenceCredential({
    apiKey: '',
    oauthAccessToken: 'oauth-token',
    oauthScope: 'openid profile user:inference',
  }),
  /claude_code session scope/i,
  'scope-downgraded OAuth must fail closed',
);
assert.throws(
  () => provider.selectClaudeInferenceCredential({ apiKey: '', oauthAccessToken: '', oauthScope: '' }),
  /sign in with claude|console api key/i,
  'missing credentials must name the supported remedies',
);
assert.throws(
  () => provider.selectClaudeInferenceCredential({ apiKey: 'sk-ant-oat-test' }),
  /not a console api key/i,
  'pasted subscription tokens must fail closed in the key field',
);

const failures = sourceFailures();
assert.deepEqual(failures, [], `source contract failures:\n${failures.join('\n')}`);

const mutants = [
  {
    name: 'scope check dropped from selector',
    provider: sources.provider.replace(
      'if (scope && !scope.split(/\\s+/).includes(CLAUDE_CODE_SESSION_SCOPE)) {',
      'if (false) {',
    ),
                                                                              
    probe: (changed) => assert.throws(() => changed.selectClaudeInferenceCredential({
      apiKey: '',
      oauthAccessToken: 'oauth-token',
      oauthScope: 'openid profile user:inference',
    }), /claude_code session scope/i),
  },
  {
    name: 'pasted subscription key accepted',
    provider: sources.provider.replace(
      'throw new Error(CLAUDE_SUBSCRIPTION_CREDENTIAL_REFUSED);',
      "return { mode: 'api-key', apiKey };",
    ),
    probe: (changed) => assert.throws(() => changed.selectClaudeInferenceCredential({ apiKey: 'sk-ant-oat-test' }), /not a console api key/i),
  },
  {
    name: 'OAuth branch stripped from stream headers',
    main: sources.main.replace("headers['Authorization'] = `Bearer ${accessToken}`;", "// removed"),
  },
  {
    name: 'Claude Code prefix dropped from OAuth system blocks',
    main: sources.main.replace("    systemBlocks.unshift({ type: 'text', text: CLAUDE_CODE_SYSTEM_PREFIX });\n", ''),
  },
  {
    name: 'OAuth tool filtering dropped',
    main: sources.main.replace(
      'let baseToolDefs = accessToken ? filterOAuthSubscriptionTools(TOOL_DEFS) : TOOL_DEFS;',
      'let baseToolDefs = TOOL_DEFS;',
    ),
  },
  {
    name: 'resolver loses OAuth fallback',
    main: sources.main.replace(
      'const oauthAccessToken = await getValidAccessToken();',
      'const oauthAccessToken = null as string | null;',
    ),
  },
  {
    name: 'scope hygiene dropped from auth:status',
    main: sources.main.replace("      clearTokens();\n      notifyMobileProvidersChanged();\n      return { signedIn: false, needsReauth: true,", '      return { signedIn: true, needsReauth: false,'),
  },
  {
    name: 'Settings subscription pane removed',
    settings: sources.settings.replace(
      "subscription: { label: 'Subscription', pane: claudeSavedIdentitiesPane },",
      '',
    ),
  },
  {
    name: 'TitleBar hides the OAuth mode',
    title: sources.title.replace(
      "name: auth.mode === 'oauth' ? 'Claude subscription' : 'Claude Console API key',",
      "name: 'Claude Console API key',",
    ),
  },
  {
    name: 'desktop Claude credential broadcast removed',
    main: sources.main.replace("    notifyProviderCredentialChanged('claude');\n", ''),
  },
];

let mutantsKilled = 0;
const escapedMutants = [];
for (const mutant of mutants) {
  if (mutant.provider) {
    assert.notEqual(mutant.provider, sources.provider, `${mutant.name}: mutation did not apply`);
    try {
      const changed = await loadProvider(mutant.provider);
      mutant.probe(changed);
      escapedMutants.push(mutant.name);
    } catch {
      mutantsKilled += 1;
    }
    continue;
  }
  const changedMain = mutant.main || sources.main;
  const changedSettings = mutant.settings || sources.settings;
  const changedTitle = mutant.title || sources.title;
  assert.ok(
    changedMain !== sources.main || changedSettings !== sources.settings || changedTitle !== sources.title,
    `${mutant.name}: mutation did not apply`,
  );
  if (sourceFailures(changedMain, changedSettings, changedTitle).length > 0) {
    mutantsKilled += 1;
  } else {
    escapedMutants.push(mutant.name);
  }
}
assert.deepEqual(escapedMutants, [], `supported-auth mutants escaped: ${escapedMutants.join(', ')}`);

console.log(`check-claude-oauth-subscription: PASS (API-key precedence, subscription OAuth inference, scope hygiene, ${mutantsKilled}/${mutants.length} mutants killed)`);
