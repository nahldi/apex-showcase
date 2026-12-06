#!/usr/bin/env node
                                                                             
                                                                            
                                                                            
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scriptsDir = path.join(root, 'scripts');
const packagePath = path.join(root, 'package.json');
                                                                           
                                                                             
                                                                            
                                                                               
const PENDING_REGISTRATIONS = new Map([
  ['check-background-browser-visibility.mjs', ['check:background-browser-visibility', 'node scripts/check-background-browser-visibility.mjs']],
  ['check-codex-auth-precedence.mjs', ['check:codex-auth-precedence', 'node scripts/check-codex-auth-precedence.mjs']],
  ['check-codex-follower-safety.mjs', ['check:codex-follower-safety', 'node scripts/check-codex-follower-safety.mjs']],
  ['check-codex-turn-admission.mjs', ['check:codex-turn-admission', 'node scripts/check-codex-turn-admission.mjs']],
  ['check-file-lease.mjs', ['check:file-lease', 'node scripts/check-file-lease.mjs']],
  ['check-guard-health.mjs', ['check:guard-health', 'node scripts/check-guard-health.mjs']],
  ['check-memory-import-bounds.mjs', ['check:memory-import-bounds', 'node scripts/check-memory-import-bounds.mjs']],
  ['check-memory-kv-identity.mjs', ['check:memory-kv-identity', 'node scripts/check-memory-kv-identity.mjs']],
  ['check-mobile-detached-stream-lifecycle.mjs', ['check:mobile-detached-stream-lifecycle', 'node scripts/check-mobile-detached-stream-lifecycle.mjs']],
  ['check-safe-http-electron-cookies.mjs', ['check:safe-http-electron-cookies', 'node scripts/check-safe-http-electron-cookies.mjs']],
  ['check-shell-path-security.mjs', ['check:shell-path-security', 'node scripts/check-shell-path-security.mjs']],
  ['check-toolsim.mjs', ['check:toolsim', 'node scripts/check-toolsim.mjs']],
  ['check-workspace-bootstrap-containment.mjs', ['check:workspace-bootstrap-containment', 'node scripts/check-workspace-bootstrap-containment.mjs']],
]);
const CURATED_EXECUTABLE_GUARDS = new Set([
  'check-activity-event-batching.mjs',
  'check-agent-eval-harness.mjs',
  'check-task-graph.mjs',
  'check-translation-pipeline.mjs',
]);
                                                                       
                                                                                    
                                                                          
const NON_SOURCE_GUARDS = new Set([
  'check-dev-crash-restart-continuity.mjs',
  'check-release-closeout.mjs',
]);
const failures = [];

function fail(message) {
  failures.push(message);
}

function normalizeCommandPath(value) {
  return value.replace(/\\/g, '/').replace(/^\.\//, '');
}

function scriptTargets(command) {
  const targets = [];
  const nodeCommand = /\bnode(?:\.exe)?\s+(?:--[^\s]+\s+)*["']?([^"'\s;&|]+\.mjs)["']?/g;
  let match;
  while ((match = nodeCommand.exec(command))) targets.push(normalizeCommandPath(match[1]));
  return targets;
}

function stripComments(source) {
  let output = '';
  let quote = '';
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    const next = source[i + 1];
    if (lineComment) {
      if (char === '\n') { lineComment = false; output += '\n'; }
      continue;
    }
    if (blockComment) {
      if (char === '*' && next === '/') { blockComment = false; i += 1; }
      continue;
    }
    if (quote) {
      output += char;
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '/' && next === '/') { lineComment = true; i += 1; continue; }
    if (char === '/' && next === '*') { blockComment = true; i += 1; continue; }
    output += char;
    if (char === "'" || char === '"' || char === '`') quote = char;
  }
  return output;
}

function hasAssertionSignal(source) {
  const code = stripComments(source);
  const signals = [
    /\bthrow\s+(?:new\s+)?[A-Za-z_$`'"(]/,
    /process\.exit\(\s*[1-9]\d*\s*\)/,
    /process\.exitCode\s*=\s*1/,
    /process\.exit\([^)]*\?(?:\s*1\s*:|[^:]*:\s*1\s*\))/,
    /process\.exitCode\s*=\s*[^;?]+\?(?:\s*1\s*:|[^:;]*:\s*1\b)/,
    /from\s+['"]node:assert(?:\/strict)?['"]/,
    /\bassert\.(?:ok|equal|strictEqual|deepEqual|deepStrictEqual|match|throws|rejects)\s*\(/,
    /function\s+(?:fail|assert|need|must)\b[\s\S]{0,500}(?:failures?\.push|failures?\s*\+=|failures?\s*\+\+|console\.error|throw|process\.exit)/i,
  ];
  return signals.some((pattern) => pattern.test(code));
}

                                                                           
                                                                           
                                                                              
                                                                                
                         
function hasExecutableAssertion(source) {
  const code = stripComments(source);
  const bundlesAndImports =
    /from\s+['"]esbuild['"]/.test(code)
    && /\b(?:build|transform)\s*\(/.test(code)
    && /\bimport\s*\(/.test(code);
  const transpilesAndImports =
    /from\s+['"]typescript['"]/.test(code)
    && /\btranspileModule\s*\(/.test(code)
    && /\bimport\s*\(/.test(code);
  const spawnsCheckedThing =
    /from\s+['"]node:child_process['"]/.test(code)
    && /\b(?:spawnSync|execFileSync|execSync|spawn|execFile)\s*\(/.test(code);
  const importsAppModule =
    /(?:from\s+|import\s*\()\s*['"][^'"]*(?:\.\.\/)+(?:src|electron)\//.test(code);
  const runsInVm =
    /from\s+['"]node:vm['"]/.test(code)
    && /\b(?:runInNewContext|runInContext|Script)\b/.test(code);
  return bundlesAndImports || transpilesAndImports || spawnsCheckedThing || importsAppModule || runsInVm;
}

function sourceOnlyRank(file, source) {
  const code = stripComments(source);
  const reads = (code.match(/\b(?:readFileSync|readFile)\s*\(/g) || []).length;
  const pins = (code.match(/\.(?:test|match|includes)\s*\(/g) || []).length
    + (code.match(/\b(?:assert|need|must)\s*\(/g) || []).length;
  const lines = source.split(/\r?\n/).length;
  return {
    file,
    reads,
    pins,
    lines,
    score: pins * 4 + reads * 2 + Math.ceil(lines / 80),
  };
}

let packageJson;
try {
  packageJson = JSON.parse(readFileSync(packagePath, 'utf8'));
} catch (error) {
  console.error(`check-guard-health: FAIL — package.json is unreadable: ${error?.message || error}`);
  process.exit(1);
}

const guardFiles = readdirSync(scriptsDir)
  .filter((file) => /^check-.*\.mjs$/.test(file))
  .sort();
const checkEntries = Object.entries(packageJson.scripts || {})
  .filter(([key]) => key.startsWith('check:'));
const registeredGuardFiles = new Set();
const missingRegisteredFiles = [];

for (const [key, commandValue] of checkEntries) {
  const command = String(commandValue || '');
  const targets = scriptTargets(command);
  if (!targets.length) {
    fail(`${key} has no directly executable .mjs target: ${JSON.stringify(command)}`);
    continue;
  }
  for (const target of targets) {
    const absolute = path.resolve(root, target);
    if (!existsSync(absolute)) missingRegisteredFiles.push(`${key} -> ${target}`);
    if (/^scripts\/check-.*\.mjs$/.test(target)) registeredGuardFiles.add(path.basename(target));
  }
}

for (const missing of missingRegisteredFiles) fail(`registered check target does not exist: ${missing}`);

const rawOrphans = guardFiles.filter((file) => !registeredGuardFiles.has(file) && !NON_SOURCE_GUARDS.has(file));
const registrationMigrationOpen = packageJson.scripts?.['check:guard-health'] == null;
const pendingRegistrations = rawOrphans.filter((file) => {
  const pending = PENDING_REGISTRATIONS.get(file);
  return registrationMigrationOpen && pending && packageJson.scripts?.[pending[0]] == null;
});
const orphanedGuards = rawOrphans.filter((file) => !pendingRegistrations.includes(file));
for (const file of orphanedGuards) fail(`orphan guard is not registered by a package.json check:* script: scripts/${file}`);

const teethlessGuards = [];
const sourceOnlyGuards = [];
const metaFixture = process.env.APEX_GUARD_FIXTURE_MUTATION || '';
for (const file of guardFiles) {
  let source = readFileSync(path.join(scriptsDir, file), 'utf8');
  if (metaFixture === 'make-task-graph-source-only' && file === 'check-task-graph.mjs') {
    source = "import fs from 'node:fs'; const source = fs.readFileSync('src/x.ts', 'utf8'); const description = 'synthetic pure source-regex guard used only to prove the curated meta-guard fails closed'; const more = description.repeat(2); if (!/x/.test(source) || !more) process.exit(1);";
  }
  if (source.trim().length < 200 || !hasAssertionSignal(source)) teethlessGuards.push(file);
  const code = stripComments(source);
  const readsSource = /\b(?:readFileSync|readFile)\s*\(/.test(code);
  const pinsSource = /\.(?:test|match|includes)\s*\(/.test(code) || /\b(?:assert|need|must)\s*\(/.test(code);
  if (readsSource && pinsSource && !hasExecutableAssertion(source)) {
    sourceOnlyGuards.push(sourceOnlyRank(file, source));
  }
}
for (const file of teethlessGuards) fail(`guard has no non-trivial assertion/failure signal: scripts/${file}`);
sourceOnlyGuards.sort((a, b) => b.score - a.score || b.pins - a.pins || a.file.localeCompare(b.file));
const sourceOnlyNames = new Set(sourceOnlyGuards.map((item) => item.file));
for (const file of CURATED_EXECUTABLE_GUARDS) {
  if (!guardFiles.includes(file)) fail(`curated executable guard is missing: scripts/${file}`);
  else if (sourceOnlyNames.has(file)) fail(`curated guard has only source-regex assertions: scripts/${file}`);
}

const mutationChecks = [
  {
    file: 'check-activity-event-batching.mjs',
    fixture: 'missing-activity-poller',
    expected: /polling refresher shape mismatch/,
  },
  {
    file: 'check-browser-wait-for-timeout.mjs',
    fixture: 'missing-browser-eval-timeout',
    expected: /must detect page-eval timeout distinctly/,
  },
  {
    file: 'check-activity-errorlog.mjs',
    fixture: 'missing-activity-error-message',
    expected: /no longer renders the error MESSAGE/,
  },
  {
    file: 'check-release-audit.mjs',
    fixture: 'prod-default',
    expected: /B01: npm run package must route to DEV packaging/,
  },
];

let mutationFailuresObserved = 0;
const { APEX_GUARD_FIXTURE_MUTATION: _metaFixture, ...childEnv } = process.env;
for (const test of mutationChecks) {
  const result = spawnSync(process.execPath, [path.join(scriptsDir, test.file), `--fixture=${test.fixture}`], {
    cwd: root,
    encoding: 'utf8',
    timeout: 60_000,
    windowsHide: true,
    env: childEnv,
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (result.error) {
    fail(`${test.file} fixture ${test.fixture} could not run: ${result.error.message}`);
  } else if (result.status === 0) {
    fail(`${test.file} fixture ${test.fixture} passed — representative guard has no teeth`);
  } else if (!test.expected.test(output)) {
    fail(`${test.file} fixture ${test.fixture} failed for the wrong reason (expected ${test.expected}); output=${JSON.stringify(output.trim().slice(-500))}`);
  } else {
    mutationFailuresObserved += 1;
  }
}

if (failures.length) {
  console.error(`check-guard-health: FAIL (${failures.length})`);
  for (const message of failures) console.error(`  - ${message}`);
  console.error(`  orphan guards: ${orphanedGuards.length ? orphanedGuards.join(', ') : 'none'}`);
  console.error(`  missing registered files: ${missingRegisteredFiles.length ? missingRegisteredFiles.join(', ') : 'none'}`);
  console.error(`  teethless guards: ${teethlessGuards.length ? teethlessGuards.join(', ') : 'none'}`);
  console.error(`  source-only curated violations: ${[...CURATED_EXECUTABLE_GUARDS].filter((file) => sourceOnlyNames.has(file)).join(', ') || 'none'}`);
  process.exit(1);
}

console.log('check-guard-health: PASS');
console.log(`  guard files: ${guardFiles.length}`);
console.log(`  registered check scripts: ${checkEntries.length}`);
console.log(`  pending package registrations: ${pendingRegistrations.length}`);
for (const file of pendingRegistrations) {
  const [key, command] = PENDING_REGISTRATIONS.get(file);
  console.log(`    ${JSON.stringify(key)}: ${JSON.stringify(command)}`);
}
console.log('  unacknowledged orphan guards: none');
console.log('  missing registered files: none');
console.log('  teethless guards: none');
console.log(`  mutation fixtures: ${mutationFailuresObserved}/${mutationChecks.length} failed on the expected assertion`);
console.log(`  source-regex-only guards: ${sourceOnlyGuards.length} (ranked; informational outside the curated teeth set)`);
const recommendationLimit = 10;
for (const [index, item] of sourceOnlyGuards.slice(0, recommendationLimit).entries()) {
  console.log(`    ${String(index + 1).padStart(3, ' ')}. ${item.file} score=${item.score} pins=${item.pins} reads=${item.reads} lines=${item.lines}`);
}
if (sourceOnlyGuards.length > recommendationLimit) {
  console.log(`    ... ${sourceOnlyGuards.length - recommendationLimit} more source-only guards omitted`);
}
console.log(`  curated executable teeth: ${[...CURATED_EXECUTABLE_GUARDS].sort().join(', ')}`);
