import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const current = {
  title: read('src/components/TitleBar.tsx'),
  settings: read('src/components/SettingsPage.tsx'),
  meter: read('src/components/UsageMeter.tsx'),
  modal: read('src/components/UsageModal.tsx'),
  stats: read('src/components/UsageStatsPanel.tsx'),
  account: read('src/components/AccountModal.tsx'),
  main: read('electron/main.ts'),
  resolver: fs.existsSync('src/lib/claudeRateLimitRefresh.ts') ? read('src/lib/claudeRateLimitRefresh.ts') : '',
};

function compileResolver(source) {
  if (!source) return null;
  const output = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const module = { exports: {} };
  vm.runInNewContext(output, { module, exports: module.exports, String }, { filename: 'claudeRateLimitRefresh.compiled.cjs' });
  return module.exports;
}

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
  const title = codeOnly(source.title);
  const settings = codeOnly(source.settings);
  const usageTab = settings.match(/function UsageTab\(\)[\s\S]*?(?=function UsageBar\()/)?.[0] || '';
  const retiredMultiAccountSurface = /window\.api\.accounts\.usage\(|ClaudeAccountUsage(?:Card|Result)|AccountUsageMini/;

  need(!retiredMultiAccountSurface.test(title), 'TitleBar must not revive retired Claude subscription account-usage probes or bars');
  need(!retiredMultiAccountSurface.test(settings), 'Settings must not revive retired Claude subscription multi-account usage probes or cards');
  need(!/window\.api\.account\.profile\(\)/.test(title), 'TitleBar must not poll the retired Claude subscription profile');

  need(/window\.api\.account\.usage\(\)/.test(settings), 'supported generic account plan usage display must remain');
  need(/Claude Console API-key limit snapshot/.test(settings) && /Weekly limits/.test(settings), 'passive Console API-key usage content must remain');
  need(/Updates passively after successful Claude Console API-key turns\./.test(settings), 'Usage must explain its passive API-key source');
  need(/Apex never sends a billing probe\./.test(settings), 'Usage must state that it does not generate billing traffic');
  need(/No Claude Console API-key usage snapshot is available yet\./.test(settings),
    'empty passive usage must identify the missing Console API-key snapshot');
  need(!/Claude Pro and Max subscription usage/.test(settings),
    'usage UI must not promise access to Claude subscription usage');
  need(!/Reflects your account's extra-usage setting/.test(settings), 'Usage must not claim unsupported OAuth overage state');
  need(usageTab.length > 0 && !/extra_usage|extraUsageEnabled|Additional features|Extra usage|routines/i.test(usageTab), 'passive usage must not render fabricated routine or extra-usage values');
  need(/\{session && \(/.test(usageTab) && /\{weekly\.length > 0 && \(/.test(usageTab), 'usage bars must render only when passive windows exist');
  need(/if \(uv\?\.ok\) \{[\s\S]*?setLastUpdated\(Date\.now\(\)\);[\s\S]*?\} else \{/.test(settings), 'Last updated must advance only after a successful plan-usage read');

  need(/apiKeySet/.test(settings), 'Claude readiness must use main-owned API-key presence');
  need(/tagline:\s*'Anthropic · subscription or Console API key'/.test(settings), 'Claude provider card must identify both supported credentials');
  need(/Sign in with your Claude subscription/.test(settings)
    && /an explicit Console API key still takes precedence/.test(settings), 'Settings must present the subscription flow with API-key precedence (ADR 0060)');
  need(/name:\s*auth\.mode === 'oauth' \? 'Claude subscription' : 'Claude Console API key'/.test(title),
    'TitleBar must identify the active Claude credential mode truthfully');
  need(/label="Remove Claude API key"/.test(title)
    && /window\.api\.settings\.set\(\{ apiKey: '' \}\)/.test(title),
    'TitleBar must remove the active Claude API key through main-owned settings');
  need(!/ping the API/i.test(source.account), 'Account usage copy must not claim that Refresh sends a Claude billing request');
  need(/Refresh[\s\S]*?re-reads the latest stored provider headers/.test(source.account), 'Account usage copy must describe passive refresh truthfully');
  need(!/1-token ping|refreshed before the probe|getValidAccessToken \(in probeRateLimitsNow\)/i.test(source.main), 'main usage comments must not preserve the retired billing-probe contract');

  need(/export function resolveClaudeRateLimitResponse/.test(source.resolver), 'renderer needs one shared resolved-envelope decoder');
  const expectedResolverUses = new Map([
    ['UsageMeter', [source.meter, 2]],
    ['UsageModal', [source.modal, 2]],
    ['UsageStatsPanel', [source.stats, 1]],
    ['AccountModal', [source.account, 1]],
  ]);
  for (const [name, [componentSource, expected]] of expectedResolverUses) {
    const uses = componentSource.match(/resolveClaudeRateLimitResponse\(/g)?.length || 0;
    need(uses === expected, `${name} must decode every resolved account.rateLimits envelope (${uses}/${expected})`);
  }
  need(/claudeErr/.test(source.meter) && /claudeError/.test(source.modal)
    && /claudeLimitError/.test(source.stats) && /setError\(resolved\.error\)/.test(source.account),
  'all active rate-limit surfaces must retain the resolved error in visible state');
  need(/if \(s\) setClaudeErr\(null\)/.test(source.meter)
    && /cl\.status === 'fulfilled' && !claudeResult\?\.error/.test(source.meter)
    && /claudeErr && !readFailed/.test(source.meter),
  'UsageMeter must not clear or reload away a resolved Claude failure');
  need(/errorText=\{claudeError \|\| undefined\}/.test(source.modal)
    && /\{errorText && \([\s\S]*?role="status"[\s\S]*?\{errorText\}/.test(source.modal)
    && !/!primary && errorText/.test(source.modal),
  'UsageModal must render the resolved Claude failure on its provider card');
  need(/\{claudeLimitError && \([\s\S]*?Claude usage: \{claudeLimitError\}/.test(source.stats),
  'UsageStatsPanel must render the resolved Claude failure independently of ledger state');

  try {
    const resolver = compileResolver(source.resolver);
    const failed = resolver?.resolveClaudeRateLimitResponse({ ok: false, error: 'passive only' });
    const succeeded = resolver?.resolveClaudeRateLimitResponse({ ok: true, data: { limit: '1' } });
    need(failed?.error === 'passive only' && failed?.data === null, 'resolved ok:false must preserve its error and expose no data');
    need(succeeded?.error === null && succeeded?.data?.limit === '1', 'resolved ok:true must preserve data and clear its error');
  } catch (error) {
    need(false, `resolved-envelope decoder must execute: ${error instanceof Error ? error.message : String(error)}`);
  }

  return failures;
}

const failures = verify(current);
const mutants = [
  ['revive title usage probe', { ...current, title: current.title + '\nwindow.api.accounts.usage();' }],
  ['revive settings usage card', { ...current, settings: current.settings + '\nfunction ClaudeAccountUsageCard() {}' }],
  ['drop supported plan usage', { ...current, settings: current.settings.replace('window.api.account.usage()', 'window.api.account.retiredUsage()') }],
  ['hide supported usage failure', { ...current, settings: current.settings.replace('No Claude Console API-key usage snapshot is available yet.', 'Usage unavailable.') }],
  ['promise unavailable subscription usage', { ...current, settings: current.settings.replace('No Claude Console API-key usage snapshot is available yet.', 'No Claude Console API-key usage snapshot is available yet. Claude Pro and Max subscription usage appears here too.') }],
  ['hide passive source', { ...current, settings: current.settings.replace('Updates passively after successful Claude Console API-key turns.', 'Usage updates here.') }],
  ['fabricate routine usage', { ...current, settings: current.settings.replace('Claude Console API-key limit snapshot', 'Claude Console API-key limit snapshot</h2><div>Additional features: 0 of 15 routines</div><h2>') }],
  ['fabricate extra usage', { ...current, settings: current.settings.replace('Claude Console API-key limit snapshot', 'Claude Console API-key limit snapshot</h2><div>Extra usage: 0</div><h2>') }],
  ['render missing session window', { ...current, settings: current.settings.replace('{session && (', '{true && (') }],
  ['false successful refresh time', { ...current, settings: current.settings.replace('        setLastUpdated(Date.now());', '') }],
  ['hide API-key provider method', { ...current, settings: current.settings.replace("tagline: 'Anthropic · subscription or Console API key'", "tagline: 'Claude account'") }],
  ['hide API-key precedence truth', { ...current, settings: current.settings.replace('an explicit Console API key still takes precedence', 'the subscription always wins') }],
  ['mislabel active Claude credential', { ...current, title: current.title.replace("name: auth.mode === 'oauth' ? 'Claude subscription' : 'Claude Console API key'", "name: 'Claude Console API key'") }],
  ['remove API-key removal path', { ...current, title: current.title.replace('label="Remove Claude API key"', 'label="Sign out of Claude"') }],
  ['revive profile polling', { ...current, title: current.title + '\nwindow.api.account.profile();' }],
  ['drop meter resolved failure', { ...current, meter: current.meter.replace('resolveClaudeRateLimitResponse(', 'ignoreClaudeRateLimitResponse(') }],
  ['drop modal resolved failure', { ...current, modal: current.modal.replace('resolveClaudeRateLimitResponse(', 'ignoreClaudeRateLimitResponse(') }],
  ['drop stats resolved failure', { ...current, stats: current.stats.replace('resolveClaudeRateLimitResponse(', 'ignoreClaudeRateLimitResponse(') }],
  ['drop account resolved failure', { ...current, account: current.account.replace('resolveClaudeRateLimitResponse(', 'ignoreClaudeRateLimitResponse(') }],
  ['erase fulfilled failure error', { ...current, resolver: current.resolver.replace("error: String(response?.error || DEFAULT_CLAUDE_RATE_LIMIT_ERROR)", 'error: null') }],
  ['clear meter error on blank reload', { ...current, meter: current.meter.replace('if (s) setClaudeErr(null);', 'setClaudeErr(null);') }],
  ['reload meter after fulfilled failure', { ...current, meter: current.meter.replace("cl.status === 'fulfilled' && !claudeResult?.error", "cl.status === 'fulfilled'") }],
  ['hide meter error beside other provider', { ...current, meter: current.meter.replace('claudeErr && !readFailed', 'false') }],
  ['hide modal resolved error', { ...current, modal: current.modal.replace('errorText={claudeError || undefined}', '') }],
  ['hide modal error beside cached data', { ...current, modal: current.modal.replace('{errorText && (', '{!primary && errorText && (') }],
  ['hide stats resolved error', { ...current, stats: current.stats.replace('{claudeLimitError && (', '{false && (') }],
  ['revive account billing ping promise', { ...current, account: current.account.replace('re-reads the latest stored provider headers', 'pings the API for fresh headers') }],
  ['revive main billing probe comment', { ...current, main: current.main + '\n// 1-token ping for fresh Claude usage' }],
];

if (!failures.length) {
  for (const [name, mutant] of mutants) {
    if (!verify(mutant).length) failures.push('mutant ' + name + ': survived');
  }
}

if (failures.length) {
  console.error('check-claude-account-usage-ui: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('check-claude-account-usage-ui: OK, OAuth billing probes absent and API-key plus local-identity truth preserved (' + mutants.length + ' mutants killed)');
