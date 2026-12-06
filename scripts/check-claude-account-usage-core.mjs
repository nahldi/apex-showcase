import fs from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const service = read('electron/usageWindows.ts');
const passive = read('electron/claudePassiveUsage.ts');
const main = read('electron/main.ts');
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

function verifySource(serviceSource, passiveSource, mainSource, prefix = '') {
  const fail = (condition, message) => need(condition, prefix + message);
  fail(/ACCOUNT_USAGE_TTL_MS\s*=\s*5\s*\*\s*60_000/.test(serviceSource), 'cache TTL must be five minutes');
  fail(/ACCOUNT_USAGE_MAX_CONCURRENCY\s*=\s*2/.test(serviceSource), 'probe concurrency must be capped at two');
  fail(/accountUsageCache\s*=\s*new Map/.test(serviceSource), 'service needs a per-id snapshot cache');
  fail(/accountUsageInflight\s*=\s*new Map/.test(serviceSource), 'service needs per-id in-flight dedupe');
  fail(/accountUsageBackoff\s*=\s*new Map/.test(serviceSource), 'service needs per-id failure backoff');
  fail(/if \(!force && backoff && backoff\.retryAt > now\)/.test(serviceSource), 'manual force refresh must bypass retry backoff');
  const slotPrefix = serviceSource.match(/task = runWithAccountUsageSlot\(async \(\) => \{[\s\S]*?const controller = new AbortController/)?.[0] || '';
  fail(/accountUsageEpoch\.get\(target\.id\)/.test(slotPrefix), 'queued targets must re-check removal epoch after slot acquisition and before controller creation');
  fail(/runWithAccountUsageSlot/.test(serviceSource) && /activeAccountUsageProbes\s*>=\s*ACCOUNT_USAGE_MAX_CONCURRENCY/.test(serviceSource), 'service must enforce the concurrency cap');
  fail(/abortAccountUsageProbes/.test(serviceSource) && /AbortController/.test(serviceSource), 'service must abort probes on shutdown');
  fail(/cached[\s\S]{0,1000}stale:\s*true/.test(serviceSource), 'failed refresh must retain and mark a stale cached snapshot');
  fail(/Promise\.allSettled/.test(serviceSource), 'one account failure must not poison the batch');
  fail(/invalidateAccountUsage/.test(serviceSource) && /accountUsageCache\.delete\(id\)/.test(serviceSource), 'remove must invalidate per-id usage state');
  fail(/parseAnthropicRateLimitWindows/.test(serviceSource), 'inactive and active usage must reuse the canonical Anthropic parser');
                                                                                
                                                                               
                                                                            
  fail(/accountRefreshById\s*=\s*new Map<string, Promise<Tokens>>/.test(mainSource),
  'Claude subscription refresh must dedupe by originating account id');
  fail(/getValidAccessTokenForAccountSnapshot/.test(mainSource) && /persistRefreshedTokens\(originId/.test(mainSource),
  'Claude subscription refresh must persist rotations through the snapshot-safe path');
  const usageProbe = mainSource.match(/async function fetchClaudeAccountUsageHeaders[\s\S]*?\n\}/)?.[0] || '';
  fail(usageProbe.length > 0
    && /readFreshClaudePassiveUsageSnapshot\(claudePassiveUsageState\)/.test(usageProbe)
    && /return snapshot;/.test(usageProbe)
    && !/authedFetch|fetch\(|getValidAccessToken|captureRateLimits|broadcastCab|mobilePortal|recordWindowSamples/.test(usageProbe),
  'usage projection must copy the passive rate-limit snapshot without network, credential, or side-effect paths');
  fail(/function resetClaudePassiveUsageState[\s\S]*?state\.active = null;[\s\S]*?state\.byIdentity\.clear\(\)/.test(passiveSource),
  'credential replacement must clear active and identity-indexed passive snapshots');
  fail(/function readFreshClaudePassiveUsageSnapshot[\s\S]*?now - capturedAt >= ACCOUNT_USAGE_TTL_MS/.test(passiveSource),
  'passive snapshots must expire at the canonical account-usage TTL');
  const keyWriter = mainSource.match(/function writeApiKey\([\s\S]*?\n\}/)?.[0] || '';
  fail(/const previous = readApiKey\(\);/.test(keyWriter)
    && /if \(previous\) clearClaudePassiveUsageForCredentialChange\(\);/.test(keyWriter)
    && /if \(normalized !== previous\) clearClaudePassiveUsageForCredentialChange\(\);/.test(keyWriter),
  'API-key add, replacement, and removal must invalidate prior passive usage');
  const credentialReset = mainSource.match(/function clearClaudePassiveUsageForCredentialChange\([\s\S]*?\n\}/)?.[0] || '';
  fail(/resetClaudePassiveUsageState\(claudePassiveUsageState\)/.test(credentialReset)
    && /invalidateAccountUsage\(CLAUDE_API_KEY_USAGE_ID\)/.test(credentialReset),
  'credential changes must clear both passive headers and the parsed usage cache');
  fail(/async function quiesceSessionProducersForQuit\([\s\S]{0,180}abortAccountUsageProbes\(\)/.test(mainSource)
    && /runQuitSessionPersistenceTransaction\([\s\S]{0,500}quiesceSessionProducersForQuit\(\)/.test(mainSource),
  'main quit transaction must abort account usage probes during producer quiescence');
}

function compilePassive(source) {
  const output = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  const context = {
    module,
    exports: module.exports,
    require(specifier) {
      if (specifier === './usageWindows.js') return { ACCOUNT_USAGE_TTL_MS: 5 * 60_000 };
      throw new Error(`Unexpected test require: ${specifier}`);
    },
    Date,
    Map,
    Math,
    Number,
    Object,
  };
  vm.runInNewContext(output, context, { filename: 'electron/claudePassiveUsage.compiled.cjs' });
  return module.exports;
}

function compileService(source) {
  const output = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      esModuleInterop: true,
    },
  }).outputText;
  const module = { exports: {} };
  const parseAnthropicRateLimitWindows = (snapshot) => snapshot.__windows || [];
  const context = {
    module,
    exports: module.exports,
    require(specifier) {
      if (specifier === '../src/lib/usageWindows') return { parseAnthropicRateLimitWindows };
      throw new Error(`Unexpected test require: ${specifier}`);
    },
    AbortController,
    DOMException,
    Date,
    Error,
    Map,
    Math,
    Object,
    Promise,
    Set,
    String,
  };
  vm.runInNewContext(output, context, { filename: 'electron/usageWindows.compiled.cjs' });
  return module.exports;
}

const sleep = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};
const snapshot = (used5 = 0.25, used7 = 0.5) => ({
  headers: {},
  at: Date.now(),
  __windows: [
    { key: 'unified-5h', usedPct: used5, resetAt: Date.now() + 60_000, status: 'allowed' },
    { key: 'unified-7d', usedPct: used7, resetAt: Date.now() + 120_000, status: 'allowed' },
  ],
});
const target = (id, probe, active = false) => ({ id, email: `${id}@example.com`, active, probe });

async function behaviorFailures(serviceSource) {
  const found = [];
  const assert = (condition, message) => { if (!condition) found.push(message); };

  {
    const api = compileService(serviceSource);
    const gate = deferred();
    let calls = 0;
    const one = target('dedupe', async () => { calls += 1; await gate.promise; return snapshot(); });
    const first = api.readClaudeAccountUsage([one]);
    const second = api.readClaudeAccountUsage([one]);
    await sleep();
    gate.resolve();
    const [a, b] = await Promise.all([first, second]);
    assert(calls === 1, `in-flight dedupe made ${calls} probes instead of one`);
    assert(a[0]?.id === 'dedupe' && b[0]?.id === 'dedupe', 'deduped readers did not receive the same account');
  }

  {
    const api = compileService(serviceSource);
    let active = 0;
    let maximum = 0;
    const targets = Array.from({ length: 5 }, (_, index) => target(`cap-${index}`, async () => {
      active += 1;
      maximum = Math.max(maximum, active);
      await sleep(4);
      active -= 1;
      return snapshot();
    }));
    const result = await api.readClaudeAccountUsage(targets);
    assert(maximum === 2, `probe concurrency reached ${maximum}, expected exactly two`);
    assert(result.length === 5 && result.every((entry) => !entry.error), 'bounded batch lost a successful account');
  }

  {
    const api = compileService(serviceSource);
    let calls = 0;
    let fail = false;
    const one = target('cache', async () => {
      calls += 1;
      if (fail) throw new api.AccountUsageProbeError('offline');
      return snapshot(0.73, 0.2);
    });
    const fresh = (await api.readClaudeAccountUsage([one]))[0];
    const cached = (await api.readClaudeAccountUsage([one]))[0];
    assert(calls === 1, 'fresh TTL cache did not suppress a second probe');
    assert(fresh.windows[0]?.usedPct === 73 && fresh.windows[0]?.headroomPct === 27, 'canonical parser math diverged from 73% used / 27% headroom');
    assert(!cached.stale && !cached.error, 'fresh cached data was marked stale or errored');
    fail = true;
    const stale = (await api.readClaudeAccountUsage([one], true))[0];
    const backedOff = (await api.readClaudeAccountUsage([one]))[0];
    assert(stale.stale && stale.error === 'offline' && stale.windows.length === 2, 'failed refresh did not retain stale windows');
    assert(backedOff.stale && backedOff.error === 'retry-later' && Number.isFinite(backedOff.retryAt), 'per-account backoff did not return retained stale data');
    assert(calls === 2, 'backoff allowed an unforced request storm');
    fail = false;
    const forced = (await api.readClaudeAccountUsage([one], true))[0];
    assert(calls === 3 && !forced.stale && !forced.error, 'manual force refresh did not bypass backoff safely');
  }

  {
    const api = compileService(serviceSource);
    const result = await api.readClaudeAccountUsage([
      target('good-a', async () => snapshot(0.1, 0.2)),
      target('bad', async () => { throw new api.AccountUsageProbeError('offline'); }),
      target('good-b', async () => snapshot(0.3, 0.4)),
    ]);
    assert(result.length === 3, 'one failed account poisoned the batch shape');
    assert(!result[0]?.error && result[1]?.error === 'offline' && !result[2]?.error, 'account failures were not isolated to their own slot');
  }

  {
    const api = compileService(serviceSource);
    const left = deferred();
    const right = deferred();
    const calls = [];
    const batch = api.readClaudeAccountUsage([
      target('busy-a', async () => { calls.push('busy-a'); await left.promise; return snapshot(); }),
      target('busy-b', async () => { calls.push('busy-b'); await right.promise; return snapshot(); }),
      target('removed', async () => { calls.push('removed'); return snapshot(); }),
    ]);
    await sleep();
    api.invalidateAccountUsage('removed');
    left.resolve();
    right.resolve();
    const result = await batch;
    assert(!calls.includes('removed'), 'an account removed while queued still touched its credential snapshot');
    assert(result.find((entry) => entry.id === 'removed')?.error === 'cancelled', 'queued removal did not return a safe cancelled state');
  }

  {
    const api = compileService(serviceSource);
    let calls = 0;
    const one = target('invalidate', async () => { calls += 1; return snapshot(); });
    await api.readClaudeAccountUsage([one]);
    await api.readClaudeAccountUsage([one]);
    api.invalidateAccountUsage('invalidate');
    await api.readClaudeAccountUsage([one]);
    assert(calls === 2, 'remove-account invalidation retained cached usage');
  }

  {
    const api = compileService(serviceSource);
    let started = 0;
    const waitForAbort = (signal) => new Promise((resolve, reject) => {
      started += 1;
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    });
    const batch = api.readClaudeAccountUsage([
      target('quit-a', waitForAbort),
      target('quit-b', waitForAbort),
      target('quit-queued', waitForAbort),
    ]);
    await sleep();
    api.abortAccountUsageProbes();
    const result = await batch;
    assert(started === 2, `quit started ${started} probes instead of respecting the cap`);
    assert(result.every((entry) => entry.error === 'cancelled'), 'quit did not cancel active and queued account reads');
  }

  return found;
}

function passiveBehaviorFailures(passiveSource) {
  const found = [];
  const assert = (condition, message) => { if (!condition) found.push(message); };
  const api = compilePassive(passiveSource);
  const now = 1_800_000_000_000;
  const oldSnapshot = { headers: { 'anthropic-ratelimit-unified-5h-utilization': '0.9' }, at: now - 1_000 };
  const state = api.createClaudePassiveUsageState();
  state.active = oldSnapshot;
  state.byIdentity.set(api.CLAUDE_API_KEY_USAGE_ID, oldSnapshot);
  api.resetClaudePassiveUsageState(state);
  assert(state.active === null && state.byIdentity.size === 0, 'old-key to new-key reset retained the previous credential usage');

  const freshSnapshot = { headers: { 'anthropic-ratelimit-unified-5h-utilization': '0.2' }, at: now - (5 * 60_000) + 1 };
  state.active = freshSnapshot;
  const fresh = api.readFreshClaudePassiveUsageSnapshot(state, now);
  assert(fresh?.headers?.['anthropic-ratelimit-unified-5h-utilization'] === '0.2', 'snapshot inside the TTL was rejected');
  assert(fresh !== freshSnapshot && fresh?.headers !== freshSnapshot.headers, 'fresh snapshot escaped without a defensive copy');
  state.active = { ...freshSnapshot, at: now - (5 * 60_000) };
  assert(api.readFreshClaudePassiveUsageSnapshot(state, now) === null, 'snapshot at the TTL boundary was reported fresh');
  state.active = { ...freshSnapshot, at: now + 1 };
  assert(api.readFreshClaudePassiveUsageSnapshot(state, now) === null, 'future-dated snapshot was reported fresh');
  return found;
}

verifySource(service, passive, main);
failures.push(...await behaviorFailures(service));
failures.push(...passiveBehaviorFailures(passive));

const sourceMutants = [
  ['TTL source contract', service.replace(/5\s*\*\s*60_000/, '60_000'), passive, main],
  ['concurrency source contract', service.replace(/ACCOUNT_USAGE_MAX_CONCURRENCY\s*=\s*2/, 'ACCOUNT_USAGE_MAX_CONCURRENCY = 3'), passive, main],
  ['force backoff source contract', service.replace('if (!force && backoff && backoff.retryAt > now)', 'if (backoff && backoff.retryAt > now)'), passive, main],
  ['queued removal source contract', service.replace('if ((accountUsageEpoch.get(target.id) || 0) !== epoch)', 'if (false)'), passive, main],
  ['stale source contract', service.replace(/stale:\s*true/g, 'stale: false'), passive, main],
  ['batch source contract', service.replace(/Promise\.allSettled/, 'Promise.all'), passive, main],
  ['dropped refresh dedupe map', service, passive, main.replace('const accountRefreshById = new Map<string, Promise<Tokens>>();', 'const accountRefreshById = new WeakMap();')],
  ['passive projection side effect', service, passive, main.replace('const snapshot = readFreshClaudePassiveUsageSnapshot(claudePassiveUsageState);', "broadcastCab('usage:changed'); const snapshot = readFreshClaudePassiveUsageSnapshot(claudePassiveUsageState);")],
  ['key replacement reset', service, passive, main.replace('if (normalized !== previous) clearClaudePassiveUsageForCredentialChange();', '')],
  ['key removal reset', service, passive, main.replace('if (previous) clearClaudePassiveUsageForCredentialChange();', '')],
  ['parsed cache reset', service, passive, main.replace('invalidateAccountUsage(CLAUDE_API_KEY_USAGE_ID);', '')],
];
if (!failures.length) {
  for (const [name, mutatedService, mutatedPassive, mutatedMain] of sourceMutants) {
    const before = failures.length;
    verifySource(mutatedService, mutatedPassive, mutatedMain, `mutant ${name}: `);
    if (failures.length === before) failures.push(`mutant ${name}: survived`);
    else failures.length = before;
  }
}

const passiveBehaviorMutants = [
  ['old-key reset', passive.replace('state.active = null;', '')],
  ['identity cache reset', passive.replace('state.byIdentity.clear();', '')],
  ['stale boundary', passive.replace('now - capturedAt >= ACCOUNT_USAGE_TTL_MS', 'now - capturedAt > ACCOUNT_USAGE_TTL_MS')],
  ['future timestamp', passive.replace('capturedAt > now || ', '')],
  ['defensive copy', passive.replace('return { headers: { ...snapshot.headers }, at: capturedAt };', 'return snapshot;')],
];
if (!failures.length) {
  for (const [name, mutant] of passiveBehaviorMutants) {
    if (!passiveBehaviorFailures(mutant).length) failures.push(`passive behavior mutant ${name}: survived`);
  }
}

const behaviorMutants = [
  ['dedupe', service.replace('const existing = accountUsageInflight.get(target.id);', 'const existing = undefined;')],
  ['concurrency', service.replace('export const ACCOUNT_USAGE_MAX_CONCURRENCY = 2;', 'export const ACCOUNT_USAGE_MAX_CONCURRENCY = 3;')],
  ['TTL', service.replace('now - cached.fetchedAt < ACCOUNT_USAGE_TTL_MS', 'false')],
  ['force backoff', service.replace('if (!force && backoff && backoff.retryAt > now)', 'if (backoff && backoff.retryAt > now)')],
  ['queued removal', service.replace('if ((accountUsageEpoch.get(target.id) || 0) !== epoch)', 'if (false)')],
  ['stale retention', service.replace(/stale:\s*true/g, 'stale: false')],
  ['batch settlement', service.replace('Promise.allSettled(', 'Promise.all(')],
];
if (!failures.length) {
  for (const [name, mutant] of behaviorMutants) {
    try {
      const killed = await behaviorFailures(mutant);
      if (!killed.length) failures.push(`behavior mutant ${name}: survived`);
    } catch {
                                                                         
    }
  }
}

if (failures.length) {
  console.error('check-claude-account-usage-core: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log(`check-claude-account-usage-core: OK (9 scenarios, ${sourceMutants.length + behaviorMutants.length + passiveBehaviorMutants.length} mutants killed)`);
