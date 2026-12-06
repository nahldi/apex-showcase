#!/usr/bin/env node
                                                                     
  
                                                                              
                                                                            
                                                                                
                                                                              
                                                                              
                      
  
                                                                                
                                                                             
                                                                            
                                                                      
                                                                              

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, copyFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  loadManifest, readRegistry, validateRegistryAgainstManifest,
  parseGuardCommand, computeManifestDigest, REQUIRED_BOOTSTRAP_IDS, repoRoot,
} from './lib/guard-manifest.mjs';

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                                
const loaded = loadManifest();
expect(loaded.errors.length === 0, `manifest is schema-valid (${loaded.manifest.guards.length} guards)`,
  `manifest is invalid:\n    ${loaded.errors.join('\n    ')}`);

const registry = readRegistry(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
expect(registry.problems.length === 0, 'every registered guard command is a bare node invocation',
  `malformed guard commands:\n    ${registry.problems.join('\n    ')}`);

const drift = validateRegistryAgainstManifest(loaded.manifest, registry);
expect(drift.length === 0, 'live registry matches the manifest exactly',
  `manifest/registry drift:\n    ${drift.slice(0, 12).join('\n    ')}`);

for (const id of REQUIRED_BOOTSTRAP_IDS) {
  expect(loaded.manifest.requiredBootstrapIds.includes(id), `${id} is a required bootstrap guard`);
}

                                                                                
for (const masked of [
  'node scripts/x.mjs || exit 0',
  'node scripts/x.mjs & echo ok',
  'node scripts/x.mjs; true',
  'cmd /c node scripts/x.mjs',
  'node -e "process.exit(0)"',
]) {
  expect(parseGuardCommand(masked).ok === false, `rejected as a guard command: ${masked.slice(0, 34)}`,
    `ACCEPTED a command that can mask a nonzero exit: ${masked}`);
}
expect(parseGuardCommand('node scripts/check-x.mjs').ok, 'a plain guard command is accepted');
expect(parseGuardCommand('node scripts/check-x.mjs --phase package-size').ok, 'a flagged guard command is accepted');

                                                                                
const tmp = mkdtempSync(join(tmpdir(), 'apex-guard-root-'));
const runnerRel = 'scripts/_run-all-guards.mjs';
function makeFixture(name, pkgScripts, manifestOverride) {
  const dir = join(tmp, name);
  mkdirSync(join(dir, 'scripts', 'lib'), { recursive: true });
  copyFileSync(join(repoRoot, runnerRel), join(dir, runnerRel));
  copyFileSync(join(repoRoot, 'scripts/lib/guard-manifest.mjs'), join(dir, 'scripts/lib/guard-manifest.mjs'));
  copyFileSync(join(repoRoot, 'scripts/lib/owned-process.mjs'), join(dir, 'scripts/lib/owned-process.mjs'));
  copyFileSync(join(repoRoot, 'scripts/guard-floor.json'), join(dir, 'scripts/guard-floor.json'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ scripts: pkgScripts }), 'utf8');
  const manifest = manifestOverride ?? { ...loaded.manifest };
  writeFileSync(join(dir, 'scripts/guard-manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  return dir;
}
function runRunner(dir) {
  const r = spawnSync(process.execPath, [runnerRel], { cwd: dir, encoding: 'utf8', windowsHide: true });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

try {
                                            
  const zero = runRunner(makeFixture('zero', { build: 'echo hi' }));
  expect(zero.code !== 0, 'the real runner refuses a zero-guard inventory',
    `zero inventory exited ${zero.code}: an empty suite certified itself`);
  expect(!/ALL 0 guards pass/.test(zero.out), 'the runner does not print an all-pass line for zero guards');

                                                                                 
  const tampered = { ...loaded.manifest, minimumIndependentTargets: 1 };                    
  const badDigest = runRunner(makeFixture('digest', { 'check:guard-root': 'node scripts/check-guard-root.mjs' }, tampered));
  expect(badDigest.code !== 0, 'the real runner refuses a manifest whose digest does not match its content',
    `tampered manifest exited ${badDigest.code}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

                                                                                
const runnerSrc = readFileSync(join(repoRoot, runnerRel), 'utf8').replace(/\r\n/g, '\n');
expect(/guard-manifest\.mjs/.test(runnerSrc), 'the runner loads the manifest module',
  'the runner does not consult the guard manifest, so the manifest authorizes nothing');
expect(/validateRegistryAgainstManifest/.test(runnerSrc), 'the runner validates the registry against the manifest');
expect(/process\.exit\(1\)/.test(runnerSrc), 'the runner can fail closed before running children');

                                                                                
const mutations = [
  ['guard removed from the registry', (m, r) => [m, { ...r, entries: r.entries.filter((e) => e.id !== m.guards[0].id) }]],
  ['guard retargeted at another file', (m, r) => [m, { ...r, entries: r.entries.map((e) => (e.id === m.guards[0].id ? { ...e, target: 'scripts/other.mjs' } : e)) }]],
  ['bootstrap guard unregistered', (m, r) => [m, { ...r, entries: r.entries.filter((e) => e.id !== 'check:guard-runner-integrity') }]],
];
for (const [name, mutate] of mutations) {
  const [m, r] = mutate(loaded.manifest, registry);
  const found = validateRegistryAgainstManifest(m, r);
  expect(found.length > 0, `mutation tooth bites: ${name}`, `mutation tooth did NOT bite: ${name}`);
}
{
                                                                  
  const tampered = { ...loaded.manifest, minimumIndependentTargets: loaded.manifest.minimumIndependentTargets + 1 };
  expect(computeManifestDigest(tampered) !== loaded.manifest.manifestDigest,
    'mutation tooth bites: manifest content changed without regenerating its digest');
}

if (failures) {
  console.error(`check-guard-root: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-guard-root: PASS (${loaded.manifest.guards.length} guards, digest ${loaded.manifest.manifestDigest.slice(0, 12)})`);
