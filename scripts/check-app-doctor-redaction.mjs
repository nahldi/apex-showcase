#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(resolve(root, p), 'utf8');
const failures = [];
const assert = (condition, message) => { if (!condition) failures.push(message); };
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = process.env.APEX_GUARD_FIXTURE_MUTATION || (fixtureArg ? fixtureArg.slice('--fixture='.length) : '');

const modulePath = resolve(root, 'electron/tools/appDoctor.ts');
let source = existsSync(modulePath) ? read('electron/tools/appDoctor.ts') : '';
if (fixture === 'drop-backstop') {
  const mutated = source.replace('return scrubDoctorSecrets(serialized);', 'return serialized;');
  if (mutated === source) throw new Error('fixture setup failed: final scrub return not found');
  source = mutated;
} else if (fixture === 'raw-connector') {
  const mutated = source.replace('redactConnector(row.config)', 'row.config');
  if (mutated === source) throw new Error('fixture setup failed: redactConnector call not found');
  source = mutated;
} else if (fixture === 'secret-file-read') {
  const mutated = source.replace(
    'const stat = fs.statSync(file); // SECRET_STAT_ONLY',
    'const stat = fs.readFileSync(file) as unknown as fs.Stats; // FIXTURE_SECRET_READ',
  );
  if (mutated === source) throw new Error('fixture setup failed: SECRET_STAT_ONLY marker not found');
  source = mutated;
} else if (fixture) {
  throw new Error(`unknown APEX_GUARD_FIXTURE_MUTATION: ${fixture}`);
}

const main = read('electron/main.ts');
assert(!!source, 'electron/tools/appDoctor.ts is missing');
for (const symbol of ['APP_DOCTOR_TOOL_DEFS', 'APP_DOCTOR_TOOL_NAMES', 'runAppDoctorTool']) {
  assert(source.includes(`export ${symbol === 'runAppDoctorTool' ? 'async function ' : 'const '}${symbol}`),
    `appDoctor.ts does not export ${symbol}`);
}
assert(main.includes("from './tools/appDoctor.js'"), 'main.ts missing appDoctor import');
assert(main.includes('...APP_DOCTOR_TOOL_DEFS,'), 'main.ts missing APP_DOCTOR_TOOL_DEFS spread');
assert(main.includes('APP_DOCTOR_TOOL_NAMES.has(name)'), 'main.ts missing appDoctor dispatch branch');

assert(source.includes('SECRET_FILE_PATTERNS'), 'SECRET_FILE_PATTERNS is missing');
for (const token of [
  String.raw`/\.bin$/i`, String.raw`/\.cred$/i`, String.raw`/^tokens\.bin$/i`,
  String.raw`/-oauth\.bin$/i`, String.raw`/-accounts\.bin$/i`,
  String.raw`/^portal-auth\.bin$/i`, String.raw`/^mcp-oauth-tokens\.bin$/i`,
  "'Network'", "'Local Storage'", "'Session Storage'", "'Partitions'", "'Cookies'", "'IndexedDB'",
]) {
  assert(source.includes(token), `appDoctor.ts missing R1 secret pattern token: ${token}`);
}
const secretStart = source.indexOf('function statSecretCredentialFiles(');
const secretEnd = source.indexOf('\nfunction ', secretStart + 10);
const secretBody = secretStart >= 0 ? source.slice(secretStart, secretEnd > secretStart ? secretEnd : source.length) : '';
assert(secretStart >= 0, 'statSecretCredentialFiles helper missing');
assert(secretBody.includes('fs.statSync(file)'), 'secret credential probe is not stat-only');
assert(!/readFileSync|createReadStream/.test(secretBody), 'secret credential probe can open secret-bearing files');
assert(source.includes('redactConnector(row.config)'), 'connector lane no longer calls redactConnector');
assert(!/row\.config\.(?:env|headers)|connector\.(?:env|headers)/.test(source), 'connector lane reads raw env/header values');
assert(/function finalizeReport[\s\S]*return scrubDoctorSecrets\(serialized\);\s*\n}/.test(source),
  'R5 backstop is not the last statement before finalizeReport returns');

if (failures.length) {
  console.error(`check-app-doctor-redaction: ${failures.length} failure(s):`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}
console.log('check-app-doctor-redaction: pass');
