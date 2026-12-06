#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const modulePath = resolve(root, 'electron/tools/appDoctor.ts');
let source = existsSync(modulePath) ? readFileSync(modulePath, 'utf8') : '';
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = process.env.APEX_GUARD_FIXTURE_MUTATION || (fixtureArg ? fixtureArg.slice('--fixture='.length) : '');

if (fixture === 'verifier-lane-missing') {
  const mutated = source.replace("  'verifier',\n] as const;", '] as const;');
  if (mutated === source) throw new Error('fixture setup failed: default verifier lane marker not found');
  source = mutated;
} else if (fixture === 'verifier-claims-validity') {
  const mutated = source.replaceAll('credentialPresent', 'credentialValid');
  if (mutated === source) throw new Error('fixture setup failed: credentialPresent not found');
  source = mutated;
} else if (fixture === 'verifier-pings-provider') {
  source = source.replace('async function runVerifierLane(', "async function fixtureProviderPing() { await fetch('https://example.invalid'); }\n\nasync function runVerifierLane(");
} else if (fixture) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixture}`);
}

assert(!!source, 'electron/tools/appDoctor.ts is missing');
assert(/type DoctorLane\s*=\s*[\s\S]*'verifier'/.test(source), 'DoctorLane omits verifier');
assert(source.includes("const DEFAULT_LANES = [") && source.includes("  'verifier',\n] as const;"),
  'default lane set omits verifier');
assert(source.includes("'verifier.no-provider-available'") && /verifier\.no-provider-available[\s\S]{0,300}'critical'/.test(source),
  'verifier.no-provider-available critical finding missing');
assert(source.includes("'verifier.capability-gap'") && /verifier\.capability-gap[\s\S]{0,300}'warn'/.test(source),
  'verifier.capability-gap warn finding missing');
assert(source.includes('const capabilityNames = new Set(Object.keys(TOOL_CAPABILITY));')
  && source.includes('.filter((toolName) => !capabilityNames.has(toolName))'),
  'capability gap is not TOOL_DEFS names minus TOOL_CAPABILITY keys');
assert(source.includes('credentialPresent'), 'credential field is not named credentialPresent');
assert(source.includes('presence is not validity'), 'verifier lane lost the literal presence-is-not-validity warning');
assert(!/providerNeutralActionVerifier|\bcallModel\b|\bfetch\s*\(|from ['"](?:node:)?https['"]/.test(source),
  'shallow verifier lane can call a provider/network');

if (failures.length) {
  console.error(`check-app-doctor-verifier-lane: ${failures.length} failure(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-app-doctor-verifier-lane: pass');
