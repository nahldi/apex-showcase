                                                                            
                                                                             
                                                                
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = path.join(root, 'electron/main.ts');
const passivePath = path.join(root, 'electron/claudePassiveUsage.ts');
const main = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
const passive = readFileSync(passivePath, 'utf8').replace(/\r\n/g, '\n');

function mutateClaudeSwitch(source, replacement) {
  const start = source.indexOf('async function doSwitchAccount(');
  const end = source.indexOf('\nfunction portalListAccounts', start);
  if (start < 0 || end <= start) return source;
  const body = source.slice(start, end);
                                                                                 
  const mutatedBody = body
    .replace(/  if \(targetSlot\.tokens\.scope[\s\S]*?\n  \}\n/, '')
    .replace('  try { clearClaudePassiveUsageForCredentialChange(); } catch {}\n', replacement ? `${replacement}\n` : '');
  return source.slice(0, start) + mutatedBody + source.slice(end);
}

function evaluate(mainSource, passiveSource) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const executableMain = mainSource.replace(/\/\*[\s\S]*?\*\//g, '');
  const switchStart = mainSource.indexOf('async function doSwitchAccount(');
  const switchEnd = mainSource.indexOf('\nfunction portalListAccounts', switchStart);
  const switchBody = mainSource.slice(switchStart, switchEnd);
  const captureStart = mainSource.indexOf('function captureRateLimits(');
  const captureEnd = mainSource.indexOf('\n// Claude usage is passive.', captureStart);
  const capture = mainSource.slice(captureStart, captureEnd);
  const probeStart = mainSource.indexOf('async function probeRateLimitsNow(');
  const probeEnd = mainSource.indexOf('\n// Compact 5h/weekly', probeStart);
  const probe = mainSource.slice(probeStart, probeEnd);
  const resetStart = mainSource.indexOf('function clearClaudePassiveUsageForCredentialChange(');
  const resetEnd = mainSource.indexOf('\nfunction captureRateLimits(', resetStart);
  const reset = mainSource.slice(resetStart, resetEnd);

  need(switchStart >= 0 && switchEnd > switchStart, 'saved Claude identity switch boundary must remain explicit');
                                                                       
                                                                        
                                                                          
                                   
  need(/missing subscription scope/.test(switchBody)
    && /setActiveAccount\(id\)/.test(switchBody)
    && /clearClaudePassiveUsageForCredentialChange\(\)/.test(switchBody)
    && !/probeRateLimitsNow|rateLimitsByAccount/.test(switchBody),
  'Claude account switch must scope-check, activate, and reset passive usage without billing probes');
  need(!/const rateLimitsByAccount = new Map/.test(executableMain),
    'retired OAuth account usage caches must not return');
  need(/claudePassiveUsageState\.byIdentity\.set\(CLAUDE_API_KEY_USAGE_ID, entry\)/.test(capture),
    'captured headers must be owned by the Console API-key identity');
  need(!/getValidAccessToken|loadTokens|activeAccountId|OAuth|Bearer/.test(capture),
    'passive usage capture must not read subscription credentials or account slots');
  need(/resetClaudePassiveUsageState\(claudePassiveUsageState\)/.test(reset)
    && /invalidateAccountUsage\(CLAUDE_API_KEY_USAGE_ID\)/.test(reset),
  'key add, replacement, or removal must clear every passive usage projection');
  need(/Apex does not send billing pings/.test(probe)
    && /return \{ ok: false/.test(probe)
    && !/fetch\(|authedFetch|getValidAccessToken|loadTokens/.test(probe),
  'manual refresh must be a zero-network honest passive read');
  need(/import \{ ACCOUNT_USAGE_TTL_MS \}/.test(passiveSource)
    && /now - capturedAt >= ACCOUNT_USAGE_TTL_MS/.test(passiveSource),
  'passive usage must expire at the exact five-minute boundary');
  return failures;
}

const failures = evaluate(main, passive);
if (failures.length) {
  console.error('check-usage-per-account: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}

const mutants = [
  main.replace('claudePassiveUsageState.byIdentity.set(CLAUDE_API_KEY_USAGE_ID, entry);',
    "claudePassiveUsageState.byIdentity.set('legacy-oauth', entry);"),
  main.replace('resetClaudePassiveUsageState(claudePassiveUsageState);',
    'void claudePassiveUsageState;'),
  main.replace('Apex does not send billing pings.', 'Usage refresh succeeded.'),
  mutateClaudeSwitch(main, ''),
];
let killed = 0;
for (const mutant of mutants) {
  if (mutant !== main && evaluate(mutant, passive).length > 0) killed += 1;
}
if (killed !== mutants.length) {
  console.error(`check-usage-per-account: FAIL (${killed}/${mutants.length} mutants killed)`);
  process.exit(1);
}

console.log(`check-usage-per-account: OK (saved identities inert, Console-key usage ownership, zero-network refresh, ${killed}/${mutants.length} mutants killed)`);
