#!/usr/bin/env node
                                                                         
  
                                                                         
                                                                            
                                                                        
                                                                                
                                                                              
                                                                 
  
                                                                                
                                                                                 
                                                                              
                                                           
  
                                                                                
                                                           

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyWorkingTreeMatchesCommit, buildSourceBindingRecord } from './lib/release-source-binding.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const packagerPath = join(root, 'scripts', 'package.mjs');
const packager = readFileSync(packagerPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                               
expect(/import \{ verifyWorkingTreeMatchesCommit, buildSourceBindingRecord \}/.test(packager),
  'packager imports the source-binding module');
expect(/function bindReleaseSource\(\)/.test(packager), 'packager defines the binding step');
expect(/bindReleaseSource\(\);/.test(packager), 'packager calls the binding step');
{
                                                                               
                                                                   
  const bindAt = packager.indexOf('bindReleaseSource();');
  const authorityAt = packager.indexOf('validateProductionAuthority();');
  expect(bindAt > 0 && authorityAt > 0 && bindAt > authorityAt && bindAt < packager.indexOf('const buildId'),
    'the binding runs before the build id is minted');
}
expect(/if \(plan\.channel !== 'prod'\) return;[\s\S]{0,400}?verifyWorkingTreeMatchesCommit/.test(packager),
  'the binding applies to prod only (dev packaging runs on a dirty tree by design)',
  'the binding is not scoped to prod, so ordinary dev packaging would fail');
expect(/\.\.\.\(sourceBinding \? \{ sourceBinding \} : \{\}\)/.test(packager),
  'the binding record is stamped into the channel manifest');
expect(/channelManifest\.sourceBinding/.test(packager),
  'the binding record is carried into the release manifest');

                                                                               
const record = buildSourceBindingRecord({ commit: 'a'.repeat(40), treeId: 'b'.repeat(40), notes: [] });
expect(record.reproducibility === 'not-claimed',
  'the recorded evidence does NOT claim reproducibility',
  'the evidence claims reproducibility, which a single build cannot establish');
expect(record.derivation === 'exact-input-derivation', 'the recorded evidence states its actual claim level');
expect(typeof record.sourceTree === 'string' && record.sourceTree.length === 40,
  'the evidence records the source TREE object, not only the commit');

                                                                               
const tmp = mkdtempSync(join(tmpdir(), 'apex-source-binding-'));
const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
function repo(name) {
  const dir = join(tmp, name);
  mkdirSync(dir, { recursive: true });
  git(['init', '-q'], dir);
  git(['config', 'user.email', 'guard@example.invalid'], dir);
  git(['config', 'user.name', 'guard'], dir);
  writeFileSync(join(dir, 'app.js'), 'export const build = 1;\n', 'utf8');
  git(['add', '.'], dir);
  git(['commit', '-q', '-m', 'release'], dir);
  return dir;
}

try {
                                                                         
  const clean = repo('clean');
  const head = git(['rev-parse', 'HEAD'], clean);
  const good = verifyWorkingTreeMatchesCommit(clean, head);
  expect(good.ok === true, 'a clean tree at the named commit binds successfully',
    `clean tree refused: ${good.reason}`);
  expect(typeof good.treeId === 'string' && good.treeId.length === 40,
    'the binding resolves the commit tree object');

                                                                              
                                                              
  const drifted = repo('drifted');
  const driftedHead = git(['rev-parse', 'HEAD'], drifted);
  writeFileSync(join(drifted, 'app.js'), 'export const build = 2; // slipped in\n', 'utf8');
  const bad = verifyWorkingTreeMatchesCommit(drifted, driftedHead);
  expect(bad.ok === false, 'a tracked file modified after the commit is REFUSED',
    'a drifted working tree was accepted; packaged bytes could differ from the named commit');
  expect(/tracked path/.test(bad.reason || ''), 'the refusal names the drifted tracked paths');

                                                                                
  const moved = repo('moved');
  const first = git(['rev-parse', 'HEAD'], moved);
  writeFileSync(join(moved, 'app.js'), 'export const build = 3;\n', 'utf8');
  git(['add', '.'], moved);
  git(['commit', '-q', '-m', 'second'], moved);
  const mismatch = verifyWorkingTreeMatchesCommit(moved, first);
  expect(mismatch.ok === false, 'a clean tree at the WRONG commit is refused',
    'HEAD moved away from the named commit and the binding still accepted it');
  expect(/HEAD is/.test(mismatch.reason || ''), 'the refusal explains the commit mismatch');

                                                                                
  const extra = repo('extra');
  const extraHead = git(['rev-parse', 'HEAD'], extra);
  writeFileSync(join(extra, 'scratch.log'), 'noise\n', 'utf8');
  const withUntracked = verifyWorkingTreeMatchesCommit(extra, extraHead);
  expect(withUntracked.ok === true, 'untracked files do not block the binding');
  expect((withUntracked.notes || []).some((n) => /untracked/.test(n)),
    'untracked files are RECORDED rather than silently ignored');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-release-source-binding-v2: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-release-source-binding-v2: PASS (${relative(root, packagerPath)}; exact-input-derivation, reproducibility not claimed)`);
