#!/usr/bin/env node
                                                                              
  
                                                                                 
                                                                                
                                                                         
                                                                              
                                                                                 
                                                                   
  
                                                                            
                                                                     

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publisherPath = join(root, 'scripts', 'publish-update.mjs');
const source = readFileSync(publisherPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => { if (cond) ok(m); else { console.error('FAIL:', m); failures++; } };

                                                                                
expect(/const reviewedIndexTree = \(\(\) => \{/.test(source), 'publisher captures a reviewed index tree at preflight');
expect(/execFileSync\('git', \['write-tree'\]/.test(source), 'the binding uses a real git tree hash, not a file list');
expect(/function assertReviewedIndexUnchanged\(stage\)/.test(source), 'publisher defines the re-verification step');
expect(/assertReviewedIndexUnchanged\('release commit'\)/.test(source), 'the release commit path re-verifies the reviewed index');

                                                                               
                                                                                 
                                                                           
const checkAt = source.indexOf("assertReviewedIndexUnchanged('release commit')");
const stageAt = source.indexOf('stageGeneratedReleasePaths(root);', checkAt >= 0 ? checkAt : 0);
expect(checkAt >= 0 && stageAt > checkAt,
  'the index re-verification must run BEFORE stageGeneratedReleasePaths, which changes the index on purpose');

                                                  
                                                                              
                                                                             
                                                         
const fnAt = source.indexOf('function assertReviewedIndexUnchanged(stage)');
const fnEnd = fnAt >= 0 ? source.indexOf('\n}', fnAt) : -1;
const fnBody = fnAt >= 0 && fnEnd > fnAt ? source.slice(fnAt, fnEnd + 2) : '';
expect(fnBody.length > 0, 'the re-verification function body could be located');
expect(/throw new Error\(/.test(fnBody), 'a moved index aborts the release by throwing');
expect(!/console\.warn/.test(fnBody), 'a moved index is not downgraded to a warning');

                                                                                
                                                                              
                                                                              
                                                                              
                                                                                
expect(/const reviewedPackageJson = \(\(\) => \{/.test(source), 'publisher captures the reviewed package.json blob');
expect(/execFileSync\('git', \['show', ':package\.json'\]/.test(source), 'the reviewed blob is read from the INDEX, not the working tree');
expect(/function assertGeneratedPackageJsonOnlyVersionChanged\(stage, expectedVersion\)/.test(source),
  'publisher pins package.json drift to the version field');
expect(/assertGeneratedPackageJsonOnlyVersionChanged\('release commit', version\)/.test(source),
  'the release commit path enforces version-only package.json drift');
const pkgCheckAt = source.indexOf("assertGeneratedPackageJsonOnlyVersionChanged('release commit', version)");
const pkgStageAt = source.indexOf('stageGeneratedReleasePaths(root);', pkgCheckAt >= 0 ? pkgCheckAt : 0);
expect(pkgCheckAt >= 0 && pkgStageAt > pkgCheckAt,
  'the package.json pin runs BEFORE the generated paths are staged');
{
                                                                            
                                                                        
  const fnAt = source.indexOf('function assertGeneratedPackageJsonOnlyVersionChanged');
  const fnEnd = fnAt >= 0 ? source.indexOf('\n}', fnAt) : -1;
  const body = fnAt >= 0 && fnEnd > fnAt ? source.slice(fnAt, fnEnd + 2) : '';
  expect(/const drifted = /.test(body) && /if \(drifted\.length\)/.test(body),
    'package.json drift is computed key-by-key rather than by whole-object stringify');
  expect(/throw new Error\(/.test(body), 'package.json drift aborts the release');
}
{
                                                                           
                                   
  const reviewed = { name: 'apex', version: '6.4.2', dependencies: { a: '1.0.0' }, scripts: { 'check:x': 'node x.mjs' } };
  const bumpedOnly = { ...reviewed, version: '6.4.3' };
  const smuggledDep = { ...reviewed, version: '6.4.3', dependencies: { a: '1.0.0', evil: '9.9.9' } };
  const droppedGuard = { ...reviewed, version: '6.4.3', scripts: {} };
  const drift = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((k) => k !== 'version' && JSON.stringify(a[k]) !== JSON.stringify(b[k]));
  expect(drift(reviewed, bumpedOnly).length === 0, 'a pure version bump is accepted (no false abort)');
  expect(drift(reviewed, smuggledDep).includes('dependencies'), 'a smuggled dependency is detected');
  expect(drift(reviewed, droppedGuard).includes('scripts'), 'a dropped guard registration is detected');
}

                                                                                 
const tmp = mkdtempSync(join(tmpdir(), 'apex-index-binding-'));
try {
  const git = (args) => execFileSync('git', args, { cwd: tmp, encoding: 'utf8' }).trim();
  git(['init', '-q']);
  git(['config', 'user.email', 'guard@example.invalid']);
  git(['config', 'user.name', 'guard']);
  writeFileSync(join(tmp, 'a.txt'), 'reviewed\n', 'utf8');
  git(['add', 'a.txt']);
  const before = git(['write-tree']);

                                                                   
  mkdirSync(join(tmp, 'electron'), { recursive: true });
  writeFileSync(join(tmp, 'electron', 'sneaky.ts'), 'export const x = 1;\n', 'utf8');
  git(['add', 'electron/sneaky.ts']);
  const after = git(['write-tree']);

  expect(before !== after, 'git write-tree changes when a file is staged after review (the binding can actually detect it)');

                                                                              
  const again = git(['write-tree']);
  expect(again === after, 'git write-tree is stable across calls with an unchanged index (no false aborts)');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-release-index-binding: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-release-index-binding: PASS (${relative(root, publisherPath)})`);
