#!/usr/bin/env node
                                                                      
import { build } from 'esbuild';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const entry = join(root, 'electron', 'actionApproval.ts');
const source = readFileSync(entry, 'utf8').replace(/\r\n/g, '\n');
const mainSource = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const outDir = join(root, '.apex-artifacts', 'check-verifier-transport-health');
mkdirSync(outDir, { recursive: true });
let failures = 0;
let bitten = 0;
const ok = (m) => console.log('  ok:', m);
const fail = (m) => { console.error('FAIL:', m); failures++; };

async function load(label, mutate) {
  const contents = mutate ? mutate(source) : source;
  if (mutate && contents === source) throw new Error('mutation anchor missing: ' + label);
  const outfile = join(outDir, label + '.mjs');
  await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent', plugins: [{
    name: 'mutate', setup(api) { api.onLoad({ filter: /actionApproval\.ts$/ }, () => ({ contents, loader: 'ts', resolveDir: dirname(entry) })); },
  }] });
  return import(pathToFileURL(outfile).href + '?v=' + Date.now() + Math.random());
}

async function corpus(mod, quiet = false) {
  const issues = [];
  const check = (v, m) => v ? (!quiet && ok(m)) : issues.push(m);
  const prose = mod.parseVerifierVerdict('Here is the verdict:\n{"decision":"allow","reason":"safe","denyBases":[],"newArgs":null}');
  const fenced = mod.parseVerifierVerdict('```json\n{"decision":"deny","reason":"unsafe","denyBases":["other_safety"]}\n```');
  check(prose.decision === 'allow' && prose.transportFailure !== true, 'prose-wrapped verdict parses');
  check(fenced.decision === 'deny' && fenced.transportFailure !== true, 'fenced verdict parses');

  if (typeof mod.markVerifierTransportUnhealthy !== 'function' || typeof mod.selectHealthyVerifierTransports !== 'function') {
    check(false, 'real cooldown helpers are exported');
  } else {
    const health = new Map();
    mod.markVerifierTransportUnhealthy(health, 'moonshot', 'Kimi verifier HTTP 401', 1000, 300000);
    const selected = mod.selectHealthyVerifierTransports(['moonshot', 'claude'], health, 2000);
    check(selected.ready.length === 1 && selected.ready[0] === 'claude'
      && selected.skipped.length === 1 && selected.skipped[0].provider === 'moonshot'
      && /401/.test(selected.skipped[0].reason), '401 transport is skipped for cooldown with reason retained');
  }

  const durable = [];
  const request = {
    tool: 'browser_type', argsSummary: '{"selector":"#q","text":"x"}', whatItDoes: 'type text',
    blastRadius: 'external', reversibility: 'reversible', userIntentSummary: 'test',
    workspaceDir: root, allowDirs: [], riskTier: 'B',
  };
  const verdict = await mod.verifyRiskyAction(request, async () => {
    throw new Error('every configured verifier is unavailable (openai: no JSON | moonshot: HTTP 401)');
  }, 250, {
    maxTransportRetries: 0,
    onAllTransportsUnavailable: (reason) => durable.push(reason),
    onOperatorEscalation: async () => null,
    onDegradedAllowAudit: async () => true,
  });
  check(verdict.decision === 'deny' && durable.length === 1
    && /openai: no JSON/.test(durable[0]) && /moonshot: HTTP 401/.test(durable[0]),
    'all-unavailable hook preserves per-transport reasons');
  check(/onAllTransportsUnavailable:\s*\(reason\)\s*=>\s*\{[\s\S]{0,500}?recordAppError\(\{[\s\S]{0,300}?kind: 'action-verifier-all-unavailable'/.test(mainSource),
    'main writes all-unavailable events to the durable error log');
  check(/selectHealthyVerifierTransports\(available, actionVerifierFailureCooldownUntil, now\)/.test(mainSource),
    'main uses the tested cooldown selector');
  check(/const parsed = parseVerifierVerdict\(raw\);[\s\S]{0,120}?isVerifierTransportFailure\(parsed\)[\s\S]{0,700}?markVerifierTransportUnhealthy\(/.test(mainSource),
    'provider chain treats malformed raw output as a cooldown-worthy protocol failure');
  return issues;
}

try {
  for (const issue of await corpus(await load('real'))) fail(issue);
  const mutant = await load('mut-cooldown-removed', (text) => text.replace('    if (state.until > now) {', '    if (false) {'));
  if ((await corpus(mutant, true)).length) { bitten++; ok('mutation tooth: cooldown removed'); }
  else fail('mutation escaped guard: cooldown removed');
} catch (e) { fail(e.stack || e.message); }
console.log('mutation teeth: ' + bitten + '/1 bitten');
if (failures) { console.error('check-verifier-transport-health: ' + failures + ' failure(s)'); process.exitCode = 1; }
else console.log('check-verifier-transport-health: PASS');
