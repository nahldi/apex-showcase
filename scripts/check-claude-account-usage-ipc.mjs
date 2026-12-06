import fs from 'node:fs';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const current = {
  main: read('electron/main.ts'),
  preload: read('electron/preload.ts'),
  types: read('src/types.ts'),
  registry: read('electron/ipcRouteRegistry.ts'),
  service: read('electron/usageWindows.ts'),
  passive: read('electron/claudePassiveUsage.ts'),
};

function codeOnly(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .filter((line) => !/^\s*\/\//.test(line))
    .join('\n');
}

function verify(source) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const main = codeOnly(source.main);
  const preload = codeOnly(source.preload);
  const types = codeOnly(source.types);
  const registry = codeOnly(source.registry);
  const usageStart = main.indexOf("ipcMain.handle('account:usage'");
  const usageEnd = main.indexOf('async function fetchClaudeAccountUsageHeaders', usageStart);
  const usageHandler = usageStart >= 0 && usageEnd > usageStart ? main.slice(usageStart, usageEnd) : '';

  need(!/ipcMain\.handle\('accounts:usage'/.test(main), 'retired accounts:usage handler must stay absent');
  need(!/ipcRenderer\.invoke\('accounts:usage'/.test(preload), 'retired accounts.usage preload bridge must stay absent');
  need(!/ClaudeAccountUsage(?:Error|Window|Result)/.test(types), 'retired renderer-only Claude account usage types must stay absent');
  need(!/["']accounts:usage["']/.test(registry), 'retired accounts:usage route must stay out of the IPC registry');

  need(/ipcMain\.handle\('account:usage'/.test(main), 'generic account:usage plan handler must remain');
  need(/computeUsageWindowsLite\(\)/.test(usageHandler), 'generic account:usage must project passively captured API-key headers');
  need(/source: 'passive-api-key-rate-limits'/.test(usageHandler), 'generic account:usage must label its passive source');
  need(!/(?:authedFetch|fetch)\s*\(/.test(usageHandler), 'generic account:usage must not perform network I/O');
  need(!/Send a Claude API-key turn to load passive plan limits\./.test(usageHandler), 'empty passive usage must not imply Claude subscription usage needs a Console API-key turn');
  need(/No Claude Console API-key usage snapshot is available yet\./.test(usageHandler),
    'empty passive usage must identify the missing Console API-key snapshot');
  need(!/Claude Pro and Max subscription usage/.test(usageHandler),
    'empty passive usage must not promise access to Claude subscription usage');
  need(/invalid orgId \(must be UUID\)/.test(main), 'organization usage lookup must validate its UUID path segment');
  need(/usage:\s*\(orgId\?: string\) => ipcRenderer\.invoke\('account:usage', orgId\)/.test(preload), 'generic account.usage preload bridge must remain');
  need(/usage:\s*\(orgId\?: string\) => Promise<\{ ok: boolean; data\?: any; error\?: string \}>/.test(types), 'generic account.usage renderer type must remain');

  need(/async function getClaudeAccountUsage\(/.test(main), 'mobile usage backend helper must remain');
  need(/getClaudeAccountUsage:\s*async \(force = false\)/.test(main), 'mobile usage service must retain its backend consumer');
  need(/const snapshot = readFreshClaudePassiveUsageSnapshot\(claudePassiveUsageState\);/.test(main), 'mobile usage backend must consume only fresh passive API-key rate-limit headers');
  need(/CLAUDE_API_KEY_USAGE_ID = 'claude-api-key'/.test(source.passive)
    && /id = CLAUDE_API_KEY_USAGE_ID/.test(main)
    && /label: 'Claude Console API key'/.test(main),
  'mobile usage must identify API-key usage instead of retired subscription identities');
  need(!/fetchClaudeAccountUsageHeaders[\s\S]{0,1200}\/v1\/messages/.test(main), 'mobile usage must never send a subscription inference probe');
  need(/export interface ClaudeAccountUsageResult \{/.test(source.service), 'main-only mobile usage result type must remain');
  need(/error:\s*normalizeAccountUsageError/.test(source.service), 'mobile usage backend must keep normalized errors');
  return failures;
}

const failures = verify(current);
const mutants = [
  ['revive main handler', { ...current, main: current.main + "\nipcMain.handle('accounts:usage', async () => ({}));" }],
  ['revive preload bridge', { ...current, preload: current.preload + "\nipcRenderer.invoke('accounts:usage');" }],
  ['revive renderer type', { ...current, types: current.types + '\ninterface ClaudeAccountUsageResult {}' }],
  ['revive route registry', { ...current, registry: current.registry + '\nconst retired = "accounts:usage";' }],
  ['remove generic plan bridge', { ...current, preload: current.preload.replace("usage: (orgId?: string) => ipcRenderer.invoke('account:usage', orgId),", '') }],
  ['stub generic plan handler', { ...current, main: current.main.replace('const windows = computeUsageWindowsLite()', 'const windows = []') }],
  ['revive generic usage network', { ...current, main: current.main.replace('const windows = computeUsageWindowsLite()', "await authedFetch('https://api.claude.ai/usage');\n  const windows = computeUsageWindowsLite()") }],
  ['revive API-key-only usage guidance', { ...current, main: current.main.replace('No Claude Console API-key usage snapshot is available yet.', 'Send a Claude API-key turn to load passive plan limits.') }],
  ['promise unavailable subscription usage', { ...current, main: current.main.replace('No Claude Console API-key usage snapshot is available yet.', 'No Claude Console API-key usage snapshot is available yet. Claude Pro and Max subscription usage appears here too.') }],
  ['remove mobile consumer', { ...current, main: current.main.replace('getClaudeAccountUsage: async (force = false)', 'retiredClaudeUsage: async (force = false)') }],
  ['disable passive mobile usage', { ...current, main: current.main.replace('const snapshot = readFreshClaudePassiveUsageSnapshot(claudePassiveUsageState);', 'const snapshot = null;') }],
  ['misattribute API-key usage', { ...current, main: current.main.replace('id = CLAUDE_API_KEY_USAGE_ID', "id = 'legacy-subscription'") }],
  ['raw mobile error leak', { ...current, service: current.service.replace(/error:\s*normalizeAccountUsageError/g, 'error: String') }],
];

if (!failures.length) {
  for (const [name, mutant] of mutants) {
    if (!verify(mutant).length) failures.push('mutant ' + name + ': survived');
  }
}

if (failures.length) {
  console.error('check-claude-account-usage-ipc: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('check-claude-account-usage-ipc: OK, retired renderer IPC absent and mobile plan usage preserved (' + mutants.length + ' mutants killed)');
