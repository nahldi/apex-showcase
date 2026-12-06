                                                                             
                                                                            
                                                                     
  
                
                                                                                 
                                                                       
                                                                             
                                                                          
                                                                                  
                                                                                
                                                      
                                                                               
                                     
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import {
  fingerprintFromTrace,
  fingerprintMatches,
  guardIsCacheable,
  GUARD_CACHE_SCHEMA,
} from './lib/guard-input-cache.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const cacheSource = read('scripts/lib/guard-input-cache.mjs');
const tracerSource = read('scripts/lib/guard-input-tracer.cjs');
const runnerSource = read('scripts/_run-all-guards.mjs');

const baseDigests = { 'a.ts': 'aaa', 'b.ts': 'bbb', 'package-lock.json': 'lock' };
const baseListings = { 'src': 'listing' };
const contextWith = (overrides = {}) => ({
  invocation: '["node","x.mjs"]',
  nodeVersion: 'v22.18.0',
  policyDigest: 'policy-1',
  digestOf: (file) => (overrides.digests || baseDigests)[file] ?? 'missing',
  listingOf: (dir) => (overrides.listings || baseListings)[dir] ?? 'missing',
  ...(overrides.context || {}),
});

const trace = { files: ['a.ts', 'b.ts'], dirs: ['src'], reasons: [], sawNodeModules: true };
const fingerprint = fingerprintFromTrace(trace, contextWith());
assert.ok(fingerprint, 'a complete trace must mint a fingerprint');
assert.equal(fingerprint.schema, GUARD_CACHE_SCHEMA, 'the fingerprint carries its schema');
assert.equal(fingerprint.lockfile, 'lock', 'a guard that touched node_modules pins the lockfile');

                                                                               
assert.equal(fingerprintFromTrace({ ...trace, reasons: ['spawned git'] }, contextWith()), null,
  'a guard that drove a non-Node process is never fingerprinted');
assert.equal(fingerprintFromTrace({ ...trace, reasons: ['read outside the repository'] }, contextWith()), null,
  'a guard that read outside the repository is never fingerprinted');
assert.equal(fingerprintFromTrace({ ...trace, files: [] }, contextWith()), null,
  'a guard that read no repository file is never fingerprinted');
assert.equal(fingerprintFromTrace(null, contextWith()), null, 'a missing trace is never fingerprinted');

                                                                               
assert.equal(fingerprintMatches(fingerprint, contextWith()), true, 'an untouched tree is a hit');
const misses = [
  ['a changed file', { digests: { ...baseDigests, 'b.ts': 'CHANGED' } }],
  ['a deleted file', { digests: { 'a.ts': 'aaa', 'package-lock.json': 'lock' } }],
  ['a changed directory listing', { listings: { src: 'CHANGED' } }],
  ['a changed lockfile', { digests: { ...baseDigests, 'package-lock.json': 'CHANGED' } }],
  ['a different Node version', { context: { nodeVersion: 'v20.0.0' } }],
  ['a different execution policy', { context: { policyDigest: 'policy-2' } }],
  ['a changed invocation', { context: { invocation: '["node","other.mjs"]' } }],
];
for (const [label, overrides] of misses) {
  assert.equal(fingerprintMatches(fingerprint, contextWith(overrides)), false, `${label} must miss`);
}
assert.equal(fingerprintMatches({ ...fingerprint, schema: 'older' }, contextWith()), false, 'a foreign schema must miss');
assert.equal(fingerprintMatches({ ...fingerprint, files: [] }, contextWith()), false, 'an empty file list must miss');
assert.equal(fingerprintMatches(null, contextWith()), false, 'a missing entry must miss');

                                                                              
const neverCacheable = [
  'check:packaged-smoke', 'check:packaged-runtime-stress', 'check:self-test',
  'check:incident-closeout', 'check:publish-provenance', 'check:release-history',
  'check:version-compliance', 'check:memory-headers-fresh', 'check:apex-dev-public-readiness',
];
for (const id of neverCacheable) {
  assert.equal(guardIsCacheable(id, []), false, `${id} depends on state no file digest captures`);
}
assert.equal(guardIsCacheable('check:context-fabric', ['check:context-fabric']), false,
  'a wall-clock-sensitive guard is never cached');
assert.equal(guardIsCacheable('check:update-pill-progress', []), true,
  'an ordinary source-reading guard is cacheable');

                                                                               
const runnerRules = [
  [/if \(cachedPass\(k\)\) \{\s*cacheStats\.hits \+= 1;/, 'a hit must skip the spawn entirely'],
  [/if \(code === 0 && !timedOut && context\.signal\?\.aborted !== true\) \{\s*try \{ rememberPass\(k\); \} catch \{\}\s*\} else if \(inputCache\.guards\) \{\s*delete inputCache\.guards\[k\];/,
    'only a clean pass may store a fingerprint, and any other outcome must drop it'],
  [/function guardTraceDirectory\(id\) \{\s*if \(!cacheEnabled \|\| !guardIsCacheable\(id, wallClockSensitive\)\) return null;/,
    'an uncacheable guard is never traced'],
  [/const cacheEnabled = process\.env\.GUARD_CACHE !== "0" && !process\.argv\.includes\("--no-cache"\);/,
    'a full uncached sweep must stay one flag away'],
];
const missingRules = runnerRules.filter(([re]) => !re.test(runnerSource)).map(([, label]) => label);
assert.deepEqual(missingRules, [], `runner cache wiring: ${missingRules.join('; ')}`);

                                                                               
                                                                           
for (const needle of ['readFileSync', 'readdirSync', 'existsSync', 'statSync', 'spawnSync', 'execFileSync', 'reasons.add']) {
  assert.ok(tracerSource.includes(needle), `the tracer must hook ${needle}`);
}
const tracerRules = [
  [/const sameCase = process\.platform !== 'win32';/,
    'path comparison must be case-insensitive on Windows, or a repo read looks external and the guard never caches'],
  [/const fromNodeModules = raw\.includes\(NODE_MODULES\)[\s\S]{0,80}if \(fromNodeModules\) sawNodeModules = true;/,
    'a helper binary inside node_modules is lockfile-pinned and must not block the fingerprint'],
  [/if \(!NODE_EXECUTABLES\.has\(base\) && raw !== process\.execPath && !fromNodeModules\) \{\s*reasons\.add/,
    'any other executable (git, electron, a packaged app) must still block the fingerprint'],
  [/const TOOLCHAIN_PREFIXES = \[[\s\S]{0,240}os\.tmpdir\(\),[\s\S]{0,240}path\.dirname\(process\.execPath\)/,
    'the Node install and scratch space are pinned elsewhere and must not block the fingerprint'],
  [/for \(const key of Reflect\.ownKeys\(original\)\)/,
    'wrapping must preserve own properties, or fs.realpathSync.native disappears and guards change verdict'],
];
const missingTracerRules = tracerRules.filter(([re]) => !re.test(tracerSource)).map(([, label]) => label);
assert.deepEqual(missingTracerRules, [], `tracer rules: ${missingTracerRules.join('; ')}`);

                                                                               
function loadMutant(source) {
  const compiled = source
    .replace(/^import[^\n]*\n/gm, '')
    .replace(/export const /g, 'const ')
    .replace(/export function /g, 'function ');
  const box = { exports: {} };
  vm.runInNewContext(`${compiled}\nmodule.exports = { fingerprintFromTrace, fingerprintMatches, guardIsCacheable };`, {
    module: box, exports: box.exports, require: (id) => (id === 'node:crypto' ? cryptoModule : id === 'node:fs' ? fs : path),
    crypto: cryptoModule, fs, path, process,
  });
  return box.exports;
}
const cryptoModule = await import('node:crypto').then((m) => m.default);

const mutants = [
  ['a spawn of a foreign process stops blocking the fingerprint',
    (s) => s.replace('if (!trace || trace.reasons.length > 0 || trace.files.length === 0) return null;', 'if (!trace) return null;')],
  ['file digests stop being compared',
    (s) => s.replace(/for \(const \[file, digest\] of entry\.files\) \{[\s\S]*?\n  \}/, '')],
  ['directory listings stop being compared',
    (s) => s.replace(/for \(const \[dir, digest\] of entry\.dirs \|\| \[\]\) \{[\s\S]*?\n  \}/, '')],
  ['the policy digest stops being compared',
    (s) => s.replace('if (entry.policyDigest !== context.policyDigest) return false;', '')],
  ['the packaged and release guards become cacheable',
    (s) => s.replace(/export const UNCACHEABLE_GUARD_PATTERNS = Object\.freeze\(\[[\s\S]*?\]\);/, 'export const UNCACHEABLE_GUARD_PATTERNS = Object.freeze([]);')],
  ['wall-clock sensitivity stops excluding a guard',
    (s) => s.replace('if (wallClockSensitive.includes(id)) return false;', '')],
];
for (const [label, mutate] of mutants) {
  const mutated = mutate(cacheSource);
  assert.notEqual(mutated, cacheSource, `mutation anchor missing: ${label}`);
  const mutant = loadMutant(mutated);
  let caught = false;
  try {
    if (mutant.fingerprintFromTrace({ ...trace, reasons: ['spawned git'] }, contextWith()) !== null) caught = true;
    if (mutant.fingerprintFromTrace({ ...trace, files: [] }, contextWith()) !== null) caught = true;
    const mutantPrint = mutant.fingerprintFromTrace(trace, contextWith()) || fingerprint;
    for (const [, overrides] of misses) {
      if (mutant.fingerprintMatches(mutantPrint, contextWith(overrides)) === true) caught = true;
    }
    for (const id of neverCacheable) {
      if (mutant.guardIsCacheable(id, []) === true) caught = true;
    }
    if (mutant.guardIsCacheable('check:context-fabric', ['check:context-fabric']) === true) caught = true;
  } catch { caught = true; }
  assert.equal(caught, true, `teeth: ${label} escaped`);
}

console.log(`check-guard-input-cache: PASS (${misses.length + neverCacheable.length + 8} fixtures, ${mutants.length} mutations killed)`);
