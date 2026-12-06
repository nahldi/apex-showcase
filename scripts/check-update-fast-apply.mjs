                                                                               
                                       
  
                                                               
                                                                       
                                                                            
                                                                                 
                                                                                
                                                                
                                                                               
                                                                     
                                                                                 
                                                                                
                                                              
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildBootstrapTreeManifestResponsive,
  manifestMatchesTreeMetadata,
  writeExternalUpdateTransactionResponsive,
} from './lib/external-update-bootstrap.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const mainSource = read('electron/main.ts');
const bootstrapSource = read('scripts/lib/external-update-bootstrap.mjs');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-fast-apply-'));
const writeTree = (dir, marker) => {
  fs.mkdirSync(path.join(dir, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'Apex.exe'), `exe-${marker}`);
  fs.writeFileSync(path.join(dir, 'resources', 'app.asar'), `asar-${marker}`);
  fs.writeFileSync(path.join(dir, 'resources', 'channel.json'), JSON.stringify({ channel: 'prod', buildId: `build-${marker}` }));
};

try {
                                                                               
  const tree = path.join(temp, 'tree');
  writeTree(tree, 'new');
  const manifest = await buildBootstrapTreeManifestResponsive(tree, 'Apex.exe');
  assert.equal(manifestMatchesTreeMetadata(manifest, tree), true, 'an untouched tree anchors');
  fs.writeFileSync(path.join(tree, 'resources', 'app.asar'), 'asar-new-grown');
  assert.equal(manifestMatchesTreeMetadata(manifest, tree), false, 'a size change breaks the anchor');
  fs.writeFileSync(path.join(tree, 'resources', 'app.asar'), 'asar-new');
  fs.writeFileSync(path.join(tree, 'extra.txt'), 'x');
  assert.equal(manifestMatchesTreeMetadata(manifest, tree), false, 'a new file breaks the anchor');
  fs.rmSync(path.join(tree, 'extra.txt'));
  assert.equal(manifestMatchesTreeMetadata(manifest, tree), true, 'the anchor recovers when the tree does');

                                                                               
  const updates = path.join(temp, 'updates');
  const install = path.join(temp, 'install');
  const source = path.join(updates, 'staged-prod-fixture', 'package');
  fs.mkdirSync(updates, { recursive: true });
  writeTree(install, 'old');
  writeTree(source, 'new');
  fs.mkdirSync(path.join(updates, 'rollback'), { recursive: true });
  const sourceManifest = await buildBootstrapTreeManifestResponsive(source, 'Apex.exe');
  const installManifest = await buildBootstrapTreeManifestResponsive(install, 'Apex.exe');
  const args = {
    updatesDir: updates,
    sourceDir: source,
    installDir: install,
    backupDir: path.join(updates, 'rollback'),
    executableName: 'Apex.exe',
    channel: 'prod',
    mode: 'update',
    backupMode: 'bootstrap-rename',
  };
  const txn = await writeExternalUpdateTransactionResponsive(args, {
    precomputedManifests: { sourceManifest, installManifest },
  });
  assert.equal(txn.backupMode, 'bootstrap-rename', 'the transaction must record the fast-apply backup mode');
  assert.equal(txn.sourceManifest.treeSha256, sourceManifest.treeSha256, 'the stored source manifest must be used verbatim');
  assert.equal(txn.installManifest.treeSha256, installManifest.treeSha256, 'the stored install manifest must be used verbatim');

                                                                              
                                     
  fs.writeFileSync(path.join(source, 'resources', 'app.asar'), 'asar-new-tampered-grown');
  await assert.rejects(
    () => writeExternalUpdateTransactionResponsive(args, { precomputedManifests: { sourceManifest, installManifest } }),
    /tree changed since staging/,
    'a stale stored manifest must fail the transaction, not silently rebuild',
  );
  fs.writeFileSync(path.join(source, 'resources', 'app.asar'), 'asar-new');

                                                                               
                                                                        
                                                                        
  writeTree(path.join(updates, 'rollback'), 'stale-backup');
  await assert.rejects(
    () => writeExternalUpdateTransactionResponsive({ ...args, backupMode: undefined }),
    /rollback backup does not match/,
    'the pre-copied mode must still verify the pre-made backup',
  );

                                                                                
  const wiring = [
    [/sourceManifest: stagedSourceManifest,\s*installManifest: stagedInstallManifest,/,
      'stage time must store both precomputed manifests in the staged state'],
    [/if \(staged\.sourceManifest && staged\.installManifest\) \{\s*return await spawnApplyHelper\(staged\.stagedPath, 'update', \{\s*backupDir: path\.join\(updatesDir, 'rollback'\),\s*skipBackup: true,\s*backupMode: 'bootstrap-rename',/,
      'the apply click must take the fast path when stored manifests exist'],
    [/backupMode: rollbackTransaction\.backupMode,/,
      'spawnApplyHelper must forward the backup mode into the transaction'],
    [/precomputedManifests: rollbackTransaction\.precomputedManifests \|\| null,/,
      'spawnApplyHelper must forward the stored manifests into the transaction'],
  ];
  const missing = wiring.filter(([re]) => !re.test(mainSource)).map(([, label]) => label);
  assert.deepEqual(missing, [], `fast-apply wiring: ${missing.join('; ')}`);
                                                                        
                                                         
  const fastAt = mainSource.indexOf("backupMode: 'bootstrap-rename',");
  const slowHashAt = mainSource.indexOf('staged package could not be re-hashed before apply');
  const slowCopyAt = mainSource.indexOf('const prepared = await prepareLiveRollbackSlot(backupDir, applyDeadline);');
  assert.ok(fastAt > 0 && slowHashAt > fastAt && slowCopyAt > fastAt,
    'the fast path must precede the legacy re-hash and rollback pre-copy');

                                                                                 
  const bootstrapRules = [
    [/function Test-ManifestAnchor[\s\S]{0,1600}if \(\[Int64\]\$entry\.size -le 1048576\) \{[\s\S]{0,300}Get-Sha256 \$file/,
      'the anchor must hash every small file, so two builds can never anchor as each other'],
    [/if \(!\(Test-Manifest \$Destination \$Manifest\)\) \{ throw 'candidate full-tree manifest mismatch' \}/,
      'the pre-swap candidate check must remain a FULL-tree hash'],
    [/Copy-VerifiedCandidate \$sourceDir \$candidate \$txn\.sourceManifest \$fastApply/,
      'only a fast-apply transaction may consume the staged source by rename'],
    [/if \(!\(Test-ManifestAnchor \$installDir \$txn\.sourceManifest\)\) \{ throw 'promoted install failed manifest anchor' \}/,
      'the post-swap check re-anchors the renamed tree'],
    [/function Save-PreviousAsRollback[\s\S]{0,900}Move-Item -LiteralPath \$Previous -Destination \$BackupDir/,
      'the displaced install must become the rollback slot by rename'],
    [/tree changed since staging; re-stage the update/,
      'a stale precomputed manifest must fail the transaction writer closed'],
  ];
  const missingBootstrap = bootstrapRules.filter(([re]) => !re.test(bootstrapSource)).map(([, label]) => label);
  assert.deepEqual(missingBootstrap, [], `bootstrap fast-apply rules: ${missingBootstrap.join('; ')}`);

                                                                                 
  const mutants = [
    ['anchor stops hashing small files', (s) => s.replace("if ([Int64]$entry.size -le 1048576) {", 'if ($false) {')],
    ['candidate check downgraded', (s) => s.replace("if (!(Test-Manifest $Destination $Manifest)) { throw 'candidate full-tree manifest mismatch' }", "if (!(Test-ManifestAnchor $Destination $Manifest)) { throw 'candidate full-tree manifest mismatch' }")],
    ['stale manifest silently rebuilt', (s) => s.replace("throw new Error(`${label} tree changed since staging; re-stage the update`);", 'return null;')],
    ['move allowed for every caller', (s) => s.replace('Copy-VerifiedCandidate $sourceDir $candidate $txn.sourceManifest $fastApply', 'Copy-VerifiedCandidate $sourceDir $candidate $txn.sourceManifest $true')],
  ];
  for (const [label, mutate] of mutants) {
    const mutated = mutate(bootstrapSource);
    assert.notEqual(mutated, bootstrapSource, `mutation anchor missing: ${label}`);
    const survived = bootstrapRules.every(([re]) => re.test(mutated));
    assert.equal(survived, false, `teeth: ${label} escaped`);
  }

  console.log('check-update-fast-apply: PASS (anchor + fail-closed transaction executed on fixtures; wiring pinned; 4 mutations killed)');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
