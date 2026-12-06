#!/usr/bin/env node
                                                                          
                                                                                
                                                                             

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainFile = join(root, 'electron', 'main.ts');
const read = () => readFileSync(mainFile, 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
let checks = 0;
const expect = (condition, message) => {
  checks++;
  if (condition) console.log(`  ok: ${message}`);
  else { console.error(`FAIL: ${message}`); failures++; }
};

function helperBlock(source) {
  const start = source.indexOf('// VERIFIER_INTENT_HELPERS_START');
  const end = source.indexOf('// VERIFIER_INTENT_HELPERS_END');
  if (start < 0 || end <= start) throw new Error('verifier intent helper markers missing');
  return source.slice(start, end);
}

async function loadHelpers(source) {
  const ts = helperBlock(source);
  const js = await transform(ts, { loader: 'ts', format: 'esm', target: 'es2022' });
  return import(`data:text/javascript;base64,${Buffer.from(js.code).toString('base64')}`);
}

function corpus(mod) {
  const errors = [];
  const check = (condition, message) => { if (!condition) errors.push(message); };
  const operator = 'operator raw chat about unrelated personal matters';
  const worker = 'Fix the worker wake routing bug and run the focused guards.';
  check(mod.buildVerifierIntentSummary(worker, operator) === worker, 'worker brief wins over operator message');
  check(!mod.buildVerifierIntentSummary(worker, operator).includes('personal matters'), 'worker summary excludes operator text');
  check(mod.buildVerifierIntentSummary('', operator) === operator, 'no-worker context falls back to session message');

  const samples = [
    ['Bearer abcDEF123456.secret', 'bearer/authorization'],
    ['Authorization: Bearer abcDEF123456.secret', 'authorization bearer header'],
    ['Authorization=Basic abcDEF123456', 'authorization value'],
    ['sk-proj_1234567890abcdef', 'OpenAI sk-'],
    ['ghp_1234567890abcdef', 'GitHub ghp_'],
    ['xoxb-1234567890-secretvalue', 'Slack xox token'],
    ['vcp_1234567890abcdef', 'Vercel vcp_'],
    ['AKIAIOSFODNN7EXAMPLE', 'AWS access key'],
    ['password=hunter2-secret', 'password assignment'],
    ['token: super-secret-token', 'token assignment'],
    ['api_key=abcdef123456', 'api_key assignment'],
    ['person@example.com', 'email'],
    ['account 123456789012', '9+ digit run'],
  ];
  for (const [sample, label] of samples) {
    const value = mod.sanitizeVerifierIntentSummary(`prefix ${sample} suffix`);
    check(value.includes('[redacted]') && !value.includes(sample), `${label} redacted`);
  }
  check(mod.sanitizeVerifierIntentSummary('x'.repeat(900)).length <= 400, 'summary is capped at 400 chars');
  return errors;
}

const source = read();
const structural = [
  ['skillsRoots: [', 'caller provides the execute-only skill-root policy'],
  ['skillsDir,', 'caller wires the Apex user skill root into path policy'],
  ["...trustedRoots.map((root) => path.join(root, '.apex', 'skills'))", 'caller wires project skill roots into path policy'],
  ['const acting = actingOverride ?? getActingAgent();', 'runtime resolves ambient or Codex-bridge acting agent'],
  ['interruptedWorkerRecovery.get(acting.jobId)?.prompt', 'runtime resolves the durable background-worker prompt'],
  ['active.actingAgent', 'Codex-native approvals preserve the active worker identity'],
  ['actingAgent: _actingAgent', 'Codex-native gates forward that worker identity'],
  ["taskBrief: String(prompt || '')", 'every sub-agent context captures its own current task brief'],
  ['|| acting.taskBrief', 'non-job sub-agents still use their own task brief'],
  ['userIntentSummary: verifierIntentSummaryForSession(sessionId)', 'verifier call sites use the safe resolver'],
];
for (const [needle, label] of structural) expect(source.includes(needle), label);
expect((source.match(/userIntentSummary:\s*verifierIntentSummaryForSession\(sessionId(?:,\s*actingAgent)?\)/g) || []).length === 2,
  'both verifier call sites use the safe resolver');
expect(!(source.match(/userIntentSummary:\s*lastUserMessageForSession/g) || []).length,
  'raw session text is never passed directly as verifier intent');

const real = await loadHelpers(source);
for (const error of corpus(real)) expect(false, error);
expect(corpus(real).length === 0, 'real helper corpus passes');

let workerMutantCaught = false;
try {
  const mutant = source.replace(
    '? workerBrief\n    : operatorMessage;',
    '? operatorMessage\n    : operatorMessage;',
  );
  if (mutant === source) throw new Error('worker-branch mutation did not apply');
  workerMutantCaught = corpus(await loadHelpers(mutant)).length > 0;
} catch (error) { console.error('FAIL: worker mutant setup:', error.message); failures++; }
expect(workerMutantCaught, 'negative mutant: dropping worker source is detected');

let redactionMutantCaught = false;
try {
  const mutant = source.replace(
    'const redacted = redactCredentialAndPii(text);',
    'const redacted = text;',
  );
  if (mutant === source) throw new Error('redaction mutation did not apply');
  redactionMutantCaught = corpus(await loadHelpers(mutant)).length > 0;
} catch (error) { console.error('FAIL: redaction mutant setup:', error.message); failures++; }
expect(redactionMutantCaught, 'negative mutant: dropping redaction is detected');

if (failures) {
  console.error(`\nverifier intent-source guard FAILED: ${failures}/${checks}`);
  process.exit(1);
}
console.log(`\nverifier intent-source guard passed: ${checks} checks`);
