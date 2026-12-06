                                                                          
                                                                            
                                                                           
import fs from 'node:fs';
import { transform } from 'esbuild';

const read = (path) => fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const chatPane = read('src/components/ChatPane.tsx');
const slash = read('src/lib/slashCommands.ts');
const types = read('src/types.ts');
const pkg = JSON.parse(read('package.json'));
let failures = 0;

function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failures++;
  }
}

function poisonHealFailures(source) {
  const out = [];
  const need = (condition, message) => { if (!condition) out.push(message); };

  const detectorStart = source.indexOf('function isCodexPoisonedImageUrlError(');
  const detectorEnd = source.indexOf('function withFreshCodexThreadAfterPoison(', detectorStart);
  const detector = detectorStart >= 0 && detectorEnd > detectorStart
    ? source.slice(detectorStart, detectorEnd)
    : '';
  need(detectorStart >= 0, 'poisoned image_url detector exists');
  need(/try \{[\s\S]*catch \{[\s\S]*return false;/.test(detector),
    'detector is total and returns false for malformed error values');
  need(/image_url[\s\S]*Expected a valid URL/.test(detector),
    'detector recognizes the invalid image URL message signature');
  need(/input\\\[\\d\+\\\][\s\S]*image_url/.test(detector),
    'detector recognizes the provider input[N] image_url param signature');
  need(/hasStatus400 \|\| hasInvalidValueCode/.test(detector),
    'detector requires status 400 or code invalid_value');

  const helperStart = source.indexOf('function withFreshCodexThreadAfterPoison(');
  const helperEnd = source.indexOf('function acknowledgeAgentBehaviorEpoch(', helperStart);
  const helper = helperStart >= 0 && helperEnd > helperStart ? source.slice(helperStart, helperEnd) : '';
  need(/codexThreadId: undefined/.test(helper), 'fresh-thread helper abandons the poisoned Codex thread id');
  need(/parentCodexThreadId:[\s\S]*poisonedThreadId/.test(helper), 'fresh-thread helper preserves thread lineage');

  const openaiStart = source.indexOf("if (provider === 'openai') {");
  const openaiEnd = source.indexOf("if (provider === 'bedrock' || provider === 'vertex')", openaiStart);
  const openai = openaiStart >= 0 && openaiEnd > openaiStart ? source.slice(openaiStart, openaiEnd) : '';
  need(/let poisonHealRetries = 0;/.test(openai), 'interactive OpenAI loop has a one-shot poison retry guard');
  need(/k === 'error' && isCodexPoisonedImageUrlError\(d\)[\s\S]*emittedPoisonError = d;[\s\S]*return;/.test(openai),
    'interactive OpenAI loop withholds an emitted raw poison 400');
  need(/isCodexPoisonedImageUrlError\(poisonError\)[\s\S]*poisonHealRetries === 0[\s\S]*poisonHealRetries\+\+[\s\S]*const freshCodexPayload = withFreshCodexThreadAfterPoison\(activeCodexPayload\)[\s\S]*activeCodexPayload = freshCodexPayload[\s\S]*continue;/.test(openai),
    'interactive OpenAI loop rebuilds a fresh thread and retries exactly once');
  need(/withFreshCodexThreadAfterPoison\(activeCodexPayload\)[\s\S]*safeEmit\('provider_state', \{ provider: 'openai', state: freshCodexPayload\.providerState \}\)[\s\S]*safeEmit\('reset', null\)/.test(openai),
    'interactive heal persists the abandoned id before replacement thread start');
  need(/if \(ac\.signal\.aborted\) \{[\s\S]*abortError\.name = 'AbortError';[\s\S]*throw abortError;/.test(openai),
    'aborting while a poison 400 is held normalizes the error to AbortError');
  need(/const aborted = ac\.signal\.aborted \|\| \(err instanceof Error && err\.name === 'AbortError'\);[\s\S]*const typedLivenessAbort = abortReason instanceof Error && abortReason\.name === 'LivenessTimeoutError'[\s\S]*const visibleError = livenessExpiredReason \|\| typedLivenessAbort \|\| \(aborted \? 'Cancelled' : msg\);[\s\S]*safeEmit\('error', visibleError\);/.test(source),
    'outer chat catch surfaces the normalized abort as Cancelled');
  need(/CODEX_POISON_HEAL_REPEAT_MESSAGE[\s\S]*return \{ ok: false, error: CODEX_POISON_HEAL_REPEAT_MESSAGE \}/.test(openai),
    'repeat poison failure returns a clear terminal result');

  const compactStart = source.indexOf('async compactThread(params:');
  const compactEnd = source.indexOf('/** Native thread fork:', compactStart);
  const compact = compactStart >= 0 && compactEnd > compactStart ? source.slice(compactStart, compactEnd) : '';
  need(/isCodexPoisonedImageUrlError\(err\)[\s\S]*healed: true[\s\S]*CODEX_POISON_HEAL_MESSAGE/.test(compact),
    'compactThread converts the poison 400 into a graceful healed result');
  need(/const msg = safeCodexErrorMessage\(err\);/.test(compact),
    'compactThread remains total when a non-poison thrown value cannot stringify');
  need(/codex:compact-thread[\s\S]*healed: result\.healed/.test(source),
    'session compact IPC propagates the healed signal');

  const assembledInputStart = source.indexOf('const assembledTurnInput = [');
  const turnInputStart = source.indexOf('const turnInput = (payload.codexImageQuarantine', assembledInputStart);
  const turnRequestStart = source.indexOf("const turn = await this.request('turn/start'", turnInputStart);
  const turnRequestEnd = source.indexOf('active.turnId =', turnRequestStart);
  const turnInputSetup = source.slice(assembledInputStart, turnRequestStart);
  const turnRequest = source.slice(turnRequestStart, turnRequestEnd);
  need(/const fabricView = await prepareContextFabricTurn\([\s\S]{0,240}threadLease\.startedNew,\s*threadId,\s*\);/.test(source),
    'fresh replacement threads force-replay full Fabric truth');
  need(assembledInputStart >= 0
    && turnInputStart > assembledInputStart
    && turnRequestStart > turnInputStart
    && turnInputSetup.includes('this.inputForPayload(payload, { includeHistory: threadLease.startedNew && !fabricView.available })')
    && turnInputSetup.includes('quarantinePayloadImageItems(assembledTurnInput)')
    && turnInputSetup.includes('sanitizePayloadImageItems(assembledTurnInput)')
    && !turnInputSetup.includes('fabricView.block')
    && /input:\s*turnInput,/.test(turnRequest)
    && /additionalContext:[\s\S]{0,180}'apex\.context_fabric': \{ value: fabricView\.block, kind: 'application' \}/.test(turnRequest),
    'fresh threads sanitize local history while Fabric stays out of user input');
  need(/const codexPayload = provider === 'openai' \?[\s\S]{0,180}: payload;/.test(source),
    'non-OpenAI provider payload remains the original object');
  return out;
}

const productionFailures = poisonHealFailures(main);
for (const message of productionFailures) assert(false, message);

                                                                              
                                                                              
const detectorStart = main.indexOf('function isCodexPoisonedImageUrlError(');
const detectorEnd = main.indexOf('function withFreshCodexThreadAfterPoison(', detectorStart);
const detectorSource = main.slice(detectorStart, detectorEnd);
const compiledDetector = await transform(
  `${detectorSource}\nexport { isCodexPoisonedImageUrlError };`,
  { loader: 'ts', format: 'esm', target: 'es2022' },
);
const detectorModule = await import(`data:text/javascript;base64,${Buffer.from(compiledDetector.code).toString('base64')}`);
const detectPoison = detectorModule.isCodexPoisonedImageUrlError;
const poisonJson = JSON.stringify({
  code: 'invalid_value',
  message: "Invalid 'input[139].output[3].image_url'. Expected a valid URL, but got a value with an invalid format.",
  param: 'input[139].output[3].image_url',
  status: 400,
});
assert(detectPoison(poisonJson) === true, 'detector accepts the reproduced JSON-in-message poison 400');
assert(detectPoison(Object.assign(new Error('image_url: Expected a valid URL'), { status: 400 })) === true,
  'detector accepts an Error carrying the message signature and numeric status');
assert(detectPoison({ code: 'invalid_value', param: 'input[7].output[0].image_url' }) === true,
  'detector accepts the param signature with invalid_value code');
assert(detectPoison({ status: 400, message: 'ordinary bad request' }) === false,
  'detector rejects unrelated OpenAI 400 errors');
const circular = { status: 400 };
circular.self = circular;
const hostile = new Proxy({}, { get() { throw new Error('hostile getter'); } });
for (const value of [undefined, null, circular, hostile]) {
  let returned = false;
  try { returned = detectPoison(value); } catch { assert(false, 'detector must never throw for malformed or hostile values'); }
  assert(returned === false, 'detector returns false for malformed or hostile values');
}

assert(/res\?\.healed[\s\S]*codexThreadId: _poisonedThreadId[\s\S]*updateSession\(s\.id/.test(chatPane),
  'normal /compact clears the poisoned Codex thread id from renderer session state');
assert(/res\.healed[\s\S]*codexThreadId: _poisonedThreadId[\s\S]*updateSession\(ctx\.sessionId/.test(slash),
  'native /codex-compact clears the poisoned Codex thread id from renderer session state');
assert(/compactThread:[\s\S]{0,180}healed\?: boolean/.test(types)
  && /compactSessionThread:[\s\S]{0,180}healed\?: boolean/.test(types),
  'both compact renderer result types expose the healed signal');
assert(pkg.scripts?.['check:codex-poison-heal'] === 'node scripts/check-codex-poison-heal.mjs',
  'package.json registers check:codex-poison-heal');
assert(
  pkg.scripts?.check === 'node scripts/run-low-impact.mjs -- npm run internal:check-all'
    && pkg.scripts?.['internal:check-all'] === 'node scripts/_run-all-guards.mjs',
  'package.json low-impact aggregate check runs every registered check:* guard',
);

                                                                               
                                                                              
const mutants = [
  main.replace('function isCodexPoisonedImageUrlError(', 'function removedCodexPoisonDetector('),
  main.replace('const freshCodexPayload = withFreshCodexThreadAfterPoison(activeCodexPayload);', 'const freshCodexPayload = activeCodexPayload;'),
  main.replace("safeEmit('provider_state', { provider: 'openai', state: freshCodexPayload.providerState });", ''),
  main.replace("abortError.name = 'AbortError';", "abortError.name = 'Error';"),
  main.replace("const visibleError = livenessExpiredReason || typedLivenessAbort || (aborted ? 'Cancelled' : msg);", "const visibleError = livenessExpiredReason || typedLivenessAbort || msg;"),
  main.replace('return { supported: true, ok: false, healed: true, error: CODEX_POISON_HEAL_MESSAGE };', 'return { supported: true, ok: false, error: msg };'),
];
const caughtMutants = mutants.filter((mutant) => poisonHealFailures(mutant).length > 0).length;
assert(caughtMutants === mutants.length,
  `removal-mutant self-test must catch detector, interactive abort, and compact heal deletion (caught ${caughtMutants}/${mutants.length})`);

if (failures) {
  console.error(`check-codex-poison-heal: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-codex-poison-heal: PASS (detector, interactive, compact, removal-mutants ${caughtMutants}/${mutants.length} caught)`);
