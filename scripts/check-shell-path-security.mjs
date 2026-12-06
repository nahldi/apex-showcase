#!/usr/bin/env node
                                                                              
                                                                          
                                                                               
                                           

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path, { dirname, join } from 'node:path';
import fs from 'node:fs';
import {
  existsSync,
  linkSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainFile = join(root, 'electron', 'main.ts');
const pathScopeFile = join(root, 'electron', 'pathScope.ts');
const actionApprovalFile = join(root, 'electron', 'actionApproval.ts');
const main = readFileSync(mainFile, 'utf8').replace(/\r\n/g, '\n');
const pathScope = readFileSync(pathScopeFile, 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'apex-shell-path-security-'));

let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);
const expect = (condition, message) => condition ? ok(message) : fail(message);
const normalized = (p) => process.platform === 'win32'
  ? path.resolve(p).toLowerCase()
  : path.resolve(p);

function section(startNeedle, endNeedle) {
  const start = main.indexOf(startNeedle);
  if (start < 0) return '';
  const end = main.indexOf(endNeedle, start + startNeedle.length);
  return main.slice(start, end < 0 ? main.length : end);
}

function linkFixture(label, target, linkPath, type, assertion) {
  try {
    symlinkSync(target, linkPath, type);
    assertion();
    return true;
  } catch (error) {
    const code = error?.code || 'unknown';
    if (process.platform === 'win32' && ['EPERM', 'EACCES', 'UNKNOWN'].includes(code)) {
      console.log(`  skip: ${label} fixture not permitted by Windows (${code})`);
      return false;
    }
    fail(`${label} fixture failed unexpectedly (${code}): ${error?.message || error}`);
    return false;
  }
}

function expectDenied(operation, message) {
  try {
    operation();
    fail(message);
  } catch {
    ok(message);
  }
}

try {
  const outfile = join(tmp, 'pathScope.mjs');
  await build({
    entryPoints: [pathScopeFile],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);
  const actionOutfile = join(tmp, 'actionApproval.mjs');
  await build({
    entryPoints: [actionApprovalFile],
    outfile: actionOutfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const actionMod = await import(pathToFileURL(actionOutfile).href);
  const {
    resolveCanonicalMutationTarget,
    isPrivilegedRendererShellUrl,
    secureWriteFile,
    secureEditTextFile,
    secureDeletePath,
    secureRenamePath,
    freezeCanonicalMutationPolicy,
    secureEnsureDirectory,
    explicitHostShellPathCandidates,
    validateHostShellExplicitPaths,
  } = mod;
  expect(typeof resolveCanonicalMutationTarget === 'function', 'canonical mutation resolver is exported');
  expect(typeof isPrivilegedRendererShellUrl === 'function', 'privileged renderer URL validator is exported');
  expect(typeof secureWriteFile === 'function', 'handle-bound write helper is exported');
  expect(typeof secureEditTextFile === 'function', 'handle-bound edit helper is exported');
  expect(typeof secureDeletePath === 'function', 'staged delete helper is exported');
  expect(typeof secureRenamePath === 'function', 'staged rename helper is exported');
  expect(typeof freezeCanonicalMutationPolicy === 'function', 'canonical root snapshot helper is exported');
  expect(typeof secureEnsureDirectory === 'function', 'bound directory creation helper is exported');
  expect(typeof explicitHostShellPathCandidates === 'function', 'explicit host-shell path extractor is exported');
  expect(typeof validateHostShellExplicitPaths === 'function', 'frozen-root host-shell validator is exported');
  expect(typeof actionMod.classifyActionRisk === 'function' && typeof actionMod.verifyRiskyAction === 'function', 'real approval classifier and verifier are exported');
  expect(typeof actionMod.isProvablyReadOnlyHostShellCommand === 'undefined', 'obsolete builtin-only production shell boundary is absent');

                                                                             
  const entry = join(tmp, 'dist', 'index.html');
  mkdirSync(dirname(entry), { recursive: true });
  writeFileSync(entry, '<!doctype html>');
  const entryUrl = pathToFileURL(entry).href;
  expect(isPrivilegedRendererShellUrl(entryUrl, entry), 'production accepts exact renderer index');
  expect(isPrivilegedRendererShellUrl(`${entryUrl}?mode=quick#/quick`, entry), 'production accepts query and hash on exact index');
  expect(!isPrivilegedRendererShellUrl(pathToFileURL(entry + '.lookalike').href, entry), 'production rejects index path prefix lookalike');
  expect(!isPrivilegedRendererShellUrl(pathToFileURL(join(dirname(entry), 'other.html')).href, entry), 'production rejects arbitrary file URL');
  for (const raw of ['data:text/html,pwn', 'javascript:alert(1)', 'about:blank', 'https://example.com/']) {
    expect(!isPrivilegedRendererShellUrl(raw, entry), `production rejects ${raw.split(':')[0]} scheme`);
  }

                                                                        
  const vite = 'http://127.0.0.1:5173/app/';
  expect(isPrivilegedRendererShellUrl('http://127.0.0.1:5173/', entry, vite), 'development accepts exact Vite origin');
  expect(isPrivilegedRendererShellUrl('http://127.0.0.1:5173/src/main.ts?x=1#hmr', entry, vite), 'development accepts Vite same-origin paths');
  for (const raw of [
    'http://127.0.0.1:51730/',
    'http://127.0.0.1:5173.evil.test/',
    'https://127.0.0.1:5173/',
    entryUrl,
    'data:text/html,pwn',
    'javascript:alert(1)',
    'about:blank',
  ]) {
    expect(!isPrivilegedRendererShellUrl(raw, entry, vite), `development rejects non-origin URL ${raw}`);
  }

                                        
  const ws = join(tmp, 'fs', 'workspace');
  const outside = join(tmp, 'fs', 'outside');
  const protectedDir = join(ws, 'protected');
  mkdirSync(join(ws, 'src'), { recursive: true });
  mkdirSync(outside, { recursive: true });
  mkdirSync(protectedDir, { recursive: true });
  const existing = join(ws, 'src', 'existing.txt');
  writeFileSync(existing, 'ok');

  const opts = freezeCanonicalMutationPolicy({ trustedRoots: [ws], protectedRoots: [protectedDir] });

                                                                             
                                                                              
                                                                                
  for (const command of [
    'npm run build',
    'git status --short',
    'python scripts/build.py',
    'node ./scripts/build.mjs',
    'echo generated > dist/output.txt',
  ]) {
    const checked = validateHostShellExplicitPaths(command, ws, opts);
    expect(checked.ok, `dynamic host boundary preserves approved workspace command: ${command}`);
  }
  const insideAbsolute = join(ws, 'directory with spaces', 'output.txt');
  const outsidePrefix = join(dirname(ws), `${path.basename(ws)} escaped`, 'victim.txt');
  mkdirSync(dirname(insideAbsolute), { recursive: true });
  mkdirSync(dirname(outsidePrefix), { recursive: true });
  expect(validateHostShellExplicitPaths(`node "${insideAbsolute}"`, ws, opts).ok, 'quoted in-root absolute path with spaces is accepted');
  expect(!validateHostShellExplicitPaths(`node "${outsidePrefix}"`, ws, opts).ok, 'quoted outside path sharing the workspace prefix is rejected without truncation');
  expect(!validateHostShellExplicitPaths(`node "${join(outside, 'outside.txt')}"`, ws, opts).ok, 'outside absolute path is rejected');
  expect(!validateHostShellExplicitPaths('node ../outside/build.mjs', ws, opts).ok, 'parent traversal outside the frozen root is rejected');
  expect(explicitHostShellPathCandidates(`node "${outsidePrefix}"`).some((candidate) => normalized(candidate) === normalized(outsidePrefix)), 'quoted explicit path extraction preserves spaces and the complete operand');
  if (process.platform === 'win32') {
    const asMsys = (value) => `/${value[0].toLowerCase()}${value.slice(2).replace(/\\/g, '/')}`;
    expect(validateHostShellExplicitPaths(`node "${asMsys(insideAbsolute)}"`, ws, opts, 'bash').ok, 'Git-Bash drive spelling inside the frozen root is accepted');
    expect(!validateHostShellExplicitPaths(`node "${asMsys(outsidePrefix)}"`, ws, opts, 'bash').ok, 'Git-Bash drive spelling outside the frozen root is rejected');
  }

  const approvalCases = [
    ['bash', { command: 'node ./scripts/build.mjs' }],
    ['shell_exec', { command: 'python scripts/build.py' }],
    ['process_start', { command: 'npm run build' }],
    ['terminal_input', { key: 'Enter', projected_command: 'node ./scripts/build.mjs' }],
  ];
  for (const [tool, args] of approvalCases) {
    const risk = actionMod.classifyActionRisk(tool, args, { workspaceDir: ws, allowDirs: [] });
    expect(risk.tier !== 'C', `${tool} external workspace command remains approvable (Tier ${risk.tier})`);
    if (risk.tier === 'B') {
      let calls = 0;
      const verdict = await actionMod.verifyRiskyAction({
        tool,
        argsSummary: JSON.stringify(args),
        whatItDoes: risk.summary,
        blastRadius: risk.blastRadius,
        reversibility: risk.reversible ? 'reversible' : 'hard to reverse',
        userIntentSummary: 'Build and test the workspace.',
      }, async () => {
        calls++;
        return '{"decision":"allow","reason":"bounded workspace build","denyBases":[]}';
      });
      expect(calls === 1 && verdict.decision === 'allow', `${tool} Tier-B production path executes after one verifier verdict`);
    }
  }
  const existingResult = resolveCanonicalMutationTarget(existing, opts);
  expect(existingResult.ok && normalized(existingResult.canonicalPath) === normalized(realpathSync(existing)), 'existing internal target returns its canonical path');
  if (process.platform === 'win32') {
    const caseVariant = join(dirname(existing), 'EXISTING.TXT');
    const caseResult = resolveCanonicalMutationTarget(caseVariant, opts);
    expect(caseResult.ok && path.basename(caseResult.canonicalPath) === 'EXISTING.TXT', 'Windows preserves requested leaf case for case-only rename');
  }
  const newTarget = join(ws, 'new', 'deep', 'file.txt');
  const newResult = resolveCanonicalMutationTarget(newTarget, opts);
  expect(newResult.ok && normalized(newResult.canonicalPath) === normalized(newTarget), 'new internal target resolves below deepest existing parent');
  expect(!resolveCanonicalMutationTarget(join(outside, 'escape.txt'), opts).ok, 'outside target is rejected');
  expect(!resolveCanonicalMutationTarget(join(protectedDir, 'secret.txt'), opts).ok, 'protected target is rejected inside a trusted root');
  expect(!resolveCanonicalMutationTarget('', opts).ok, 'empty mutation target fails closed');
  expect(!resolveCanonicalMutationTarget(existing, { trustedRoots: [] }).ok, 'missing trusted roots fail closed');

  try {
    const normalDir = join(ws, 'normal-ops');
    mkdirSync(normalDir, { recursive: true });
    const normalFile = join(normalDir, 'normal.txt');
    const created = secureWriteFile(normalFile, 'one', opts, { mustCreate: true });
    expect(!created.existed && readFileSync(normalFile, 'utf8') === 'one', 'staged creation publishes the expected file');
    const deepFile = join(normalDir, 'new', 'deep', 'created.txt');
    secureWriteFile(deepFile, 'deep', opts, { mustCreate: true });
    expect(readFileSync(deepFile, 'utf8') === 'deep', 'staged creation safely creates missing parent directories');
    const ensuredDirectory = secureEnsureDirectory(join(normalDir, 'ensured', 'deep'), opts);
    expect(fs.statSync(ensuredDirectory).isDirectory(), 'bound directory helper creates and returns the canonical directory generation');
    const overwritten = secureWriteFile(normalFile, 'two', opts, { captureBeforeBytes: 1024 });
    expect(overwritten.existed && overwritten.before?.toString('utf8') === 'one' && readFileSync(normalFile, 'utf8') === 'two', 'handle-bound overwrite captures and replaces one generation');
    const edited = secureEditTextFile(normalFile, opts, 1024, (before) => `${before}-edited`);
    expect(edited.before === 'two' && edited.after === 'two-edited' && readFileSync(normalFile, 'utf8') === 'two-edited', 'handle-bound edit reads and writes one generation');
    let renamedFile = join(normalDir, 'renamed.txt');
    const renamed = secureRenamePath(normalFile, renamedFile, opts);
    expect(normalized(renamed.destinationPath) === normalized(renamedFile) && readFileSync(renamedFile, 'utf8') === 'two-edited', 'staged rename publishes the expected destination');
    if (process.platform === 'win32') {
      const caseOnlyDestination = join(normalDir, 'RENAMED.TXT');
      const caseRenamed = secureRenamePath(renamedFile, caseOnlyDestination, opts);
      renamedFile = caseRenamed.destinationPath;
      expect(path.basename(renamedFile) === 'RENAMED.TXT' && readFileSync(renamedFile, 'utf8') === 'two-edited', 'staged rename supports a Windows case-only destination');
    }
    const deleted = secureDeletePath(renamedFile, opts, { captureBeforeBytes: 1024, requireFile: true });
    expect(deleted.existed && deleted.before?.toString('utf8') === 'two-edited' && !existsSync(renamedFile), 'staged delete removes the requested file generation');
    const deleteDir = join(normalDir, 'delete-dir');
    mkdirSync(deleteDir);
    writeFileSync(join(deleteDir, 'child.txt'), 'child');
    const deletedDir = secureDeletePath(deleteDir, opts);
    expect(deletedDir.existed && !existsSync(deleteDir), 'staged delete removes a directory tree');
  } catch (error) {
    fail(`normal secure mutation operations failed: ${error?.message || error}`);
  }

  const createCollisionTarget = join(ws, 'create-collision.txt');
  const createCollisionLink = fs.linkSync;
  let createCollisionInjected = false;
  fs.linkSync = function patchedCreatePublication(oldPath, newPath, ...args) {
    if (!createCollisionInjected && normalized(String(newPath)) === normalized(createCollisionTarget)) {
      createCollisionInjected = true;
      writeFileSync(createCollisionTarget, 'concurrent-create');
    }
    return createCollisionLink.call(fs, oldPath, newPath, ...args);
  };
  try {
    expectDenied(() => secureWriteFile(createCollisionTarget, 'apex-create', opts, { mustCreate: true }), 'exclusive create refuses a destination claimed at publication time');
  } finally {
    fs.linkSync = createCollisionLink;
  }
  expect(createCollisionInjected && readFileSync(createCollisionTarget, 'utf8') === 'concurrent-create', 'exclusive create preserves the concurrent destination');

  const renameCollisionSource = join(ws, 'rename-collision-source.txt');
  const renameCollisionDestination = join(ws, 'rename-collision-destination.txt');
  writeFileSync(renameCollisionSource, 'rename-source');
  const renameCollisionLink = fs.linkSync;
  let renameCollisionInjected = false;
  fs.linkSync = function patchedRenamePublication(oldPath, newPath, ...args) {
    if (!renameCollisionInjected && normalized(String(newPath)) === normalized(renameCollisionDestination)) {
      renameCollisionInjected = true;
      writeFileSync(renameCollisionDestination, 'concurrent-rename');
    }
    return renameCollisionLink.call(fs, oldPath, newPath, ...args);
  };
  try {
    expectDenied(() => secureRenamePath(renameCollisionSource, renameCollisionDestination, opts), 'exclusive rename refuses a destination claimed at publication time');
  } finally {
    fs.linkSync = renameCollisionLink;
  }
  expect(renameCollisionInjected && readFileSync(renameCollisionDestination, 'utf8') === 'concurrent-rename', 'exclusive rename preserves the concurrent destination');
  expect(readFileSync(renameCollisionSource, 'utf8') === 'rename-source', 'failed exclusive rename restores the original source');

  const rollbackCollisionSource = join(ws, 'rollback-collision-source.txt');
  const rollbackCollisionDestination = join(ws, 'rollback-collision-destination.txt');
  writeFileSync(rollbackCollisionSource, 'staged-original');
  const rollbackCollisionLink = fs.linkSync;
  let rollbackCollisionInjected = false;
  fs.linkSync = function patchedRollbackCollision(oldPath, newPath, ...args) {
    if (!rollbackCollisionInjected && normalized(String(newPath)) === normalized(rollbackCollisionDestination)) {
      rollbackCollisionInjected = true;
      writeFileSync(rollbackCollisionSource, 'concurrent-source');
      throw Object.assign(new Error('injected publication failure'), { code: 'EEXIST' });
    }
    return rollbackCollisionLink.call(fs, oldPath, newPath, ...args);
  };
  try {
    expectDenied(() => secureRenamePath(rollbackCollisionSource, rollbackCollisionDestination, opts), 'rollback refuses to overwrite a concurrently recreated source');
  } finally {
    fs.linkSync = rollbackCollisionLink;
  }
  expect(rollbackCollisionInjected && readFileSync(rollbackCollisionSource, 'utf8') === 'concurrent-source', 'rollback preserves the concurrent source generation');
  expect(!existsSync(rollbackCollisionDestination), 'failed rollback test does not publish a destination');

  const outsideFile = join(outside, 'outside.txt');
  writeFileSync(outsideFile, 'outside');
  const hardlinkLeaf = join(ws, 'leaf-hardlink.txt');
  try {
    linkSync(outsideFile, hardlinkLeaf);
    expect(!resolveCanonicalMutationTarget(hardlinkLeaf, opts).ok, 'existing leaf hardlink is rejected');
    expect(!validateHostShellExplicitPaths(`node "${hardlinkLeaf}"`, ws, opts).ok, 'host-shell explicit hardlink operand is rejected');
    expectDenied(
      () => secureWriteFile(hardlinkLeaf, 'changed', opts),
      'real hardlink write is denied by the mutation helper',
    );
    expect(readFileSync(outsideFile, 'utf8') === 'outside', 'hardlink denial leaves the outside file unchanged');
  } catch (error) {
    const code = error?.code || 'unknown';
    fail(`hardlink fixture failed unexpectedly (${code}): ${error?.message || error}`);
  }
  const hardlinkRaceTarget = join(ws, 'hardlink-race.txt');
  const hardlinkRaceBackup = join(ws, 'hardlink-race-original.txt');
  const hardlinkRaceOutside = join(outside, 'hardlink-race-outside.txt');
  writeFileSync(hardlinkRaceTarget, 'inside-race');
  writeFileSync(hardlinkRaceOutside, 'outside-race');
  const hardlinkRaceOpen = fs.openSync;
  let hardlinkSwapped = false;
  fs.openSync = function patchedHardlinkOpen(openPath, ...args) {
    if (!hardlinkSwapped && normalized(String(openPath)) === normalized(hardlinkRaceTarget)) {
      hardlinkSwapped = true;
      renameSync(hardlinkRaceTarget, hardlinkRaceBackup);
      linkSync(hardlinkRaceOutside, hardlinkRaceTarget);
    }
    return hardlinkRaceOpen.call(fs, openPath, ...args);
  };
  try {
    expectDenied(() => secureWriteFile(hardlinkRaceTarget, 'changed', opts), 'post-open validation rejects a leaf changed to a hardlink after initial resolution');
  } finally {
    fs.openSync = hardlinkRaceOpen;
    try { fs.unlinkSync(hardlinkRaceTarget); } catch {}
    try { renameSync(hardlinkRaceBackup, hardlinkRaceTarget); } catch {}
  }
  expect(hardlinkSwapped, 'hardlink replacement race was exercised');
  expect(readFileSync(hardlinkRaceOutside, 'utf8') === 'outside-race', 'hardlink replacement race leaves outside content unchanged');

  const lateHardlinkTarget = join(ws, 'late-hardlink-target.txt');
  const lateHardlinkAlias = join(outside, 'late-hardlink-alias.txt');
  writeFileSync(lateHardlinkTarget, 'late-original');
  const lateIdentity = fs.statSync(lateHardlinkTarget, { bigint: true });
  const originalTruncate = fs.ftruncateSync;
  let lateHardlinkAttached = false;
  fs.ftruncateSync = function patchedTruncate(fd, length, ...args) {
    const fdIdentity = fs.fstatSync(fd, { bigint: true });
    if (!lateHardlinkAttached && length === 0 && fdIdentity.dev === lateIdentity.dev && fdIdentity.ino === lateIdentity.ino) {
      lateHardlinkAttached = true;
      linkSync(lateHardlinkTarget, lateHardlinkAlias);
    }
    return originalTruncate.call(fs, fd, length, ...args);
  };
  try {
    expectDenied(() => secureWriteFile(lateHardlinkTarget, 'late-changed', opts), 'post-write validation rejects a hardlink attached at the truncate boundary');
  } finally {
    fs.ftruncateSync = originalTruncate;
  }
  expect(lateHardlinkAttached, 'late hardlink attachment race was exercised');
  expect(readFileSync(lateHardlinkTarget, 'utf8') === 'late-original', 'late hardlink detection rolls the workspace generation back');
  expect(readFileSync(lateHardlinkAlias, 'utf8') === 'late-original', 'late hardlink detection leaves the outside alias with original content');
  linkFixture(
    'leaf link',
    outsideFile,
    join(ws, 'leaf-link.txt'),
    'file',
    () => expect(!resolveCanonicalMutationTarget(join(ws, 'leaf-link.txt'), opts).ok, 'existing leaf symlink is rejected'),
  );

  const parentEscape = join(ws, 'parent-escape');
  linkFixture(
    'outside parent junction',
    outside,
    parentEscape,
    process.platform === 'win32' ? 'junction' : 'dir',
    () => {
      expect(!resolveCanonicalMutationTarget(join(parentEscape, 'new.txt'), opts).ok, 'outside parent junction escape is rejected');
      expect(!validateHostShellExplicitPaths(`node "${join(parentEscape, 'new.txt')}"`, ws, opts).ok, 'host-shell explicit junction escape is rejected');
    },
  );

  const insideReal = join(ws, 'inside-real');
  mkdirSync(insideReal, { recursive: true });
  const insideParentLink = join(ws, 'inside-parent-link');
  linkFixture(
    'inside parent link',
    insideReal,
    insideParentLink,
    process.platform === 'win32' ? 'junction' : 'dir',
    () => {
      const result = resolveCanonicalMutationTarget(join(insideParentLink, 'new.txt'), opts);
      expect(result.ok && normalized(result.canonicalPath) === normalized(join(insideReal, 'new.txt')), 'internal parent link returns canonical internal target');
    },
  );

  const leafJunction = join(ws, 'leaf-junction');
  linkFixture(
    'leaf junction',
    outside,
    leafJunction,
    process.platform === 'win32' ? 'junction' : 'dir',
    () => expect(!resolveCanonicalMutationTarget(leafJunction, opts).ok, 'existing leaf junction is rejected'),
  );

                                                                              
                                                                           
                                                                           
                                                                               
  const swappedParentFixture = (label, createTarget, operation) => {
    const parent = join(ws, `swap-${label}`);
    const originalParent = join(ws, `swap-${label}-original`);
    const outsideParent = join(outside, `swap-${label}`);
    mkdirSync(parent, { recursive: true });
    mkdirSync(outsideParent, { recursive: true });
    const target = join(parent, createTarget ? 'created.txt' : 'victim.txt');
    const outsideTarget = join(outsideParent, createTarget ? 'created.txt' : 'victim.txt');
    if (!createTarget) {
      writeFileSync(target, `inside-${label}`);
      writeFileSync(outsideTarget, `outside-${label}`);
    }
    const initial = resolveCanonicalMutationTarget(target, opts);
    expect(initial.ok, `${label} target resolves before parent generation swap`);
    if (!initial.ok) return;
    const destination = join(parent, 'renamed.txt');
    const initialDestination = resolveCanonicalMutationTarget(destination, opts);
    expect(initialDestination.ok, `${label} destination resolves before parent generation swap`);
    if (!initialDestination.ok) return;
    renameSync(parent, originalParent);
    linkFixture(
      `${label} parent swap junction`,
      outsideParent,
      parent,
      process.platform === 'win32' ? 'junction' : 'dir',
      () => {
        expectDenied(
          () => operation(initial.canonicalPath, initialDestination.canonicalPath),
          `${label} rejects a stale canonical path after parent junction swap`,
        );
        if (createTarget) {
          expect(!existsSync(outsideTarget), `${label} does not create the outside target`);
          expect(!existsSync(join(originalParent, 'created.txt')), `${label} does not mutate the quarantined inside generation`);
        } else {
          expect(readFileSync(outsideTarget, 'utf8') === `outside-${label}`, `${label} leaves outside content unchanged`);
          expect(readFileSync(join(originalParent, 'victim.txt'), 'utf8') === `inside-${label}`, `${label} leaves the original inside generation unchanged`);
          expect(!existsSync(join(outsideParent, 'renamed.txt')), `${label} does not publish an outside rename destination`);
        }
      },
    );
  };

  swappedParentFixture('write', false, (target) => secureWriteFile(target, 'changed', opts));
  swappedParentFixture('edit', false, (target) => secureEditTextFile(target, opts, 4096, () => 'changed'));
  swappedParentFixture('delete', false, (target) => secureDeletePath(target, opts));
  swappedParentFixture('rename', false, (target, destination) => secureRenamePath(target, destination, opts));
  swappedParentFixture('create', true, (target) => secureWriteFile(target, 'created', opts, { mustCreate: true }));

  const mutableRoot = join(tmp, 'fs', 'mutable-workspace-root');
  const originalMutableRoot = `${mutableRoot}-original`;
  const mutableRootOutside = join(outside, 'mutable-workspace-root');
  mkdirSync(mutableRoot, { recursive: true });
  mkdirSync(mutableRootOutside, { recursive: true });
  const mutableRootTarget = join(mutableRoot, 'victim.txt');
  const mutableRootOutsideTarget = join(mutableRootOutside, 'victim.txt');
  writeFileSync(mutableRootTarget, 'inside-root');
  writeFileSync(mutableRootOutsideTarget, 'outside-root');
  const mutableRootOpts = { trustedRoots: [mutableRoot] };
  const mutableRootInitial = resolveCanonicalMutationTarget(mutableRootTarget, mutableRootOpts);
  expect(mutableRootInitial.ok, 'trusted workspace root is snapshotted before mutation');
  expect(!resolveCanonicalMutationTarget(mutableRoot, mutableRootOpts).ok, 'trusted root itself is never a mutation target');
  renameSync(mutableRoot, originalMutableRoot);
  linkFixture(
    'mutable trusted root swap junction',
    mutableRootOutside,
    mutableRoot,
    process.platform === 'win32' ? 'junction' : 'dir',
    () => {
      if (mutableRootInitial.ok) {
        expectDenied(
          () => secureWriteFile(mutableRootInitial.canonicalPath, 'changed', mutableRootOpts),
          'frozen trusted root rejects a workspace-root junction swap',
        );
      }
      expect(readFileSync(mutableRootOutsideTarget, 'utf8') === 'outside-root', 'workspace-root swap leaves outside content unchanged');
      expect(readFileSync(join(originalMutableRoot, 'victim.txt'), 'utf8') === 'inside-root', 'workspace-root swap leaves original trusted generation unchanged');
    },
  );

  const replacedRoot = join(tmp, 'fs', 'replaced-workspace-root');
  const originalReplacedRoot = `${replacedRoot}-original`;
  mkdirSync(replacedRoot, { recursive: true });
  const replacedTarget = join(replacedRoot, 'victim.txt');
  writeFileSync(replacedTarget, 'trusted-generation');
  const replacedRootOpts = freezeCanonicalMutationPolicy({ trustedRoots: [replacedRoot] });
  expect(resolveCanonicalMutationTarget(replacedTarget, replacedRootOpts).ok, 'trusted root directory generation is captured');
  renameSync(replacedRoot, originalReplacedRoot);
  mkdirSync(replacedRoot);
  writeFileSync(replacedTarget, 'replacement-generation');
  expectDenied(
    () => secureWriteFile(replacedTarget, 'changed', replacedRootOpts),
    'frozen trusted root rejects a different directory at the same pathname',
  );
  expect(readFileSync(replacedTarget, 'utf8') === 'replacement-generation', 'same-name root replacement remains unchanged');
  expect(readFileSync(join(originalReplacedRoot, 'victim.txt'), 'utf8') === 'trusted-generation', 'original frozen root generation remains unchanged');

                                                                             
                                                                             
                                                                  
  const insideOpenSwapFixture = (label, operation) => {
    const parent = join(ws, `inside-open-${label}`);
    const originalParent = `${parent}-original`;
    const outsideParent = join(outside, `inside-open-${label}`);
    mkdirSync(parent, { recursive: true });
    mkdirSync(outsideParent, { recursive: true });
    const target = join(parent, 'victim.txt');
    const outsideTarget = join(outsideParent, 'victim.txt');
    writeFileSync(target, `inside-open-${label}`);
    writeFileSync(outsideTarget, `outside-open-${label}`);
    const originalOpen = fs.openSync;
    let swapped = false;
    fs.openSync = function patchedOpen(openPath, ...args) {
      if (!swapped && normalized(String(openPath)) === normalized(target)) {
        swapped = true;
        renameSync(parent, originalParent);
        symlinkSync(outsideParent, parent, process.platform === 'win32' ? 'junction' : 'dir');
      }
      return originalOpen.call(fs, openPath, ...args);
    };
    try {
      expectDenied(() => operation(target), `${label} denies a parent swap between resolve and non-truncating open`);
    } finally {
      fs.openSync = originalOpen;
    }
    expect(swapped, `${label} exercised the post-resolve open race`);
    expect(readFileSync(outsideTarget, 'utf8') === `outside-open-${label}`, `${label} open race leaves outside content unchanged`);
    expect(readFileSync(join(originalParent, 'victim.txt'), 'utf8') === `inside-open-${label}`, `${label} open race leaves inside content unchanged`);
  };
  insideOpenSwapFixture('write', (target) => secureWriteFile(target, 'changed', opts));
  insideOpenSwapFixture('edit', (target) => secureEditTextFile(target, opts, 4096, () => 'changed'));

  const insideStageRenameSwapFixture = (label, operation) => {
    const parent = join(ws, `inside-stage-${label}`);
    const originalParent = `${parent}-original`;
    const outsideParent = join(outside, `inside-stage-${label}`);
    mkdirSync(parent, { recursive: true });
    mkdirSync(outsideParent, { recursive: true });
    const target = join(parent, 'victim.txt');
    const outsideTarget = join(outsideParent, 'victim.txt');
    writeFileSync(target, `inside-stage-${label}`);
    writeFileSync(outsideTarget, `outside-stage-${label}`);
    const destination = join(parent, 'renamed.txt');
    const originalLink = fs.linkSync;
    let swapAttempted = false;
    let swapCompleted = false;
    let swapErrorCode = '';
    fs.linkSync = function patchedStageLink(oldPath, newPath, ...args) {
      const isTargetStage = normalized(String(oldPath)) === normalized(target)
        && path.basename(String(newPath)).startsWith(`.apex-${label}-`);
      if (!swapAttempted && isTargetStage) {
        swapAttempted = true;
        try {
          renameSync(parent, originalParent);
          symlinkSync(outsideParent, parent, process.platform === 'win32' ? 'junction' : 'dir');
          swapCompleted = true;
        } catch (error) {
          swapErrorCode = error?.code || 'unknown';
          throw error;
        }
      }
      return originalLink.call(fs, oldPath, newPath, ...args);
    };
    try {
      expectDenied(() => operation(target, destination), `${label} denies a parent swap at the staged rename boundary`);
    } finally {
      fs.linkSync = originalLink;
    }
    expect(swapAttempted, `${label} exercised the staged rename race`);
    expect(readFileSync(outsideTarget, 'utf8') === `outside-stage-${label}`, `${label} leaves the outside generation at its original name`);
    if (swapCompleted) {
      expect(readFileSync(join(originalParent, 'victim.txt'), 'utf8') === `inside-stage-${label}`, `${label} quarantines the intended inside generation without changing it`);
    } else {
      expect(process.platform === 'win32' && ['EPERM', 'EACCES', 'EBUSY'].includes(swapErrorCode), `${label} Windows handle blocks the parent generation swap (${swapErrorCode})`);
      expect(readFileSync(target, 'utf8') === `inside-stage-${label}`, `${label} blocked swap leaves inside content unchanged`);
    }
    expect(!existsSync(join(outsideParent, 'renamed.txt')), `${label} stage race does not publish an outside destination`);
  };
  insideStageRenameSwapFixture('delete', (target) => secureDeletePath(target, opts));
  insideStageRenameSwapFixture('rename', (target, destination) => secureRenamePath(target, destination, opts));

  const createParent = join(ws, 'inside-stage-create');
  const originalCreateParent = `${createParent}-original`;
  const outsideCreateParent = join(outside, 'inside-stage-create');
  mkdirSync(createParent, { recursive: true });
  mkdirSync(outsideCreateParent, { recursive: true });
  const createTarget = join(createParent, 'created.txt');
  const originalOpen = fs.openSync;
  let createSwapped = false;
  fs.openSync = function patchedCreateOpen(openPath, ...args) {
    if (!createSwapped && args[0] === 'wx+' && normalized(dirname(String(openPath))) === normalized(createParent)) {
      createSwapped = true;
      renameSync(createParent, originalCreateParent);
      symlinkSync(outsideCreateParent, createParent, process.platform === 'win32' ? 'junction' : 'dir');
    }
    return originalOpen.call(fs, openPath, ...args);
  };
  try {
    expectDenied(() => secureWriteFile(createTarget, 'created', opts, { mustCreate: true }), 'create denies a parent swap between stage resolution and open');
  } finally {
    fs.openSync = originalOpen;
  }
  expect(createSwapped, 'create exercised the staged open race');
  expect(!existsSync(join(outsideCreateParent, 'created.txt')), 'create stage race does not publish an outside target');
  expect(fs.readdirSync(outsideCreateParent).length === 0, 'create stage race removes its outside random stage by opened identity');
  expect(!existsSync(join(originalCreateParent, 'created.txt')), 'create stage race leaves the original inside generation unchanged');

                                                                             
                                                                            
  expect(pathScope.includes("fs.openSync(initial.canonicalPath, 'r+')"), 'existing writes open non-truncating before mutation');
  expect(pathScope.includes('fs.fstatSync(fd, { bigint: true })') && pathScope.includes('sameFileIdentity(fdStat, pathStat)'), 'opened generation is matched against post-open path identity');
  expect(pathScope.includes('fs.ftruncateSync(fd, 0)') && pathScope.includes('fs.writeSync(fd,'), 'write and edit truncate/write through the validated handle');
  expect(pathScope.includes('uniqueStagePath(opened.canonicalPath, purpose)') && pathScope.includes('restoreStagedTarget(staged, opts)'), 'delete and rename use same-directory stages with rollback');
  expect(pathScope.includes('leafStat.nlink > 1') && pathScope.includes('stat.nlink > 1n'), 'resolver and opened-handle validation reject hardlinks');
  expect(pathScope.includes('trustedRootIdentitySnapshots')
    && pathScope.includes('firstTrustedRootIdentityByLexicalPath')
    && pathScope.includes('lexicalStat.dev === identity.dev')
    && pathScope.includes('lexicalStat.ino === identity.ino')
    && main.includes('canonicalMutationPolicyCache')
    && main.includes('freezeCanonicalMutationPolicy(rawPolicy)'), 'main-process trust policies retain frozen root generations across mutations');
  expect(pathScope.includes('fs.linkSync(opened.canonicalPath, finalCheck.canonicalPath)') && pathScope.includes('fs.linkSync(staged.stagePath, freshDestination.canonicalPath)'), 'file create and rename publish with atomic no-replace links');

                                                                              
                                                                               
  const containment = section('function installPrivilegedRendererContainment(', 'const userDataDir =');
  expect(main.includes('const RENDERER_ENTRY_FILE = path.resolve(RENDERER_DIST, \'index.html\');'), 'renderer entry is an exact resolved index path');
  expect(containment.includes("contents.setWindowOpenHandler(({ url }) =>") && containment.includes("return { action: 'deny' };"), 'shared containment denies window.open');
  expect(containment.includes("contents.on('will-navigate', blockAndRoute);"), 'shared containment guards navigation');
  expect(containment.includes("contents.on('will-redirect', blockAndRoute);"), 'shared containment guards redirects');
  expect(containment.includes("contents.on('did-navigate'"), 'shared containment recovers unexpected committed navigation');
  expect(main.includes('routeHttp(parsed.toString());') && main.includes('safeOpenExternal(rawUrl);'), 'blocked links preserve in-app http(s) and vetted external routing');
  expect(!main.includes('startsWith(VITE_DEV_SERVER_URL)'), 'raw Vite prefix allowlist is absent');
  expect(!main.includes("return new URL(url).protocol === 'file:'"), 'blanket file scheme allowlist is absent');

  const quick = section('function toggleQuickWindow()', "ipcMain.handle('quick:submit'");
  const primary = section('function createWindow()', '// In-memory network log per webview.');
  const side = section("ipcMain.handle('window:openSessionWindow'", '// Mission Control is a real pop-out');
  const mission = section("ipcMain.handle('window:openMissionControlWindow'", '// Models temporarily withheld');
  expect(quick.includes('installPrivilegedRendererContainment(quickWin, url') && quick.indexOf('installPrivilegedRendererContainment') < quick.indexOf('quickWin.loadURL(url)'), 'quick shell installs containment before load');
  expect(primary.includes('installPrivilegedRendererContainment(win, shellUrl') && primary.indexOf('installPrivilegedRendererContainment') < primary.indexOf('win.loadURL(shellUrl)'), 'main shell installs containment before load');
  expect(side.includes('installPrivilegedRendererContainment(w, target') && side.indexOf('installPrivilegedRendererContainment') < side.indexOf('w.loadURL(target)'), 'side shell installs containment before load');
  expect(mission.includes("const target = privilegedRendererShellUrl('/mission');") && mission.includes('installPrivilegedRendererContainment(w, target') && mission.indexOf('installPrivilegedRendererContainment') < mission.indexOf('w.loadURL(target)'), 'Mission Control shell installs containment before load');
  const installCalls = main.match(/^\s*installPrivilegedRendererContainment\(/gm) || [];
  expect(installCalls.length === 4, 'only main, quick, side, and Mission Control privileged shells install shared containment');
  const oauth = section('function runOAuthSignIn', "ipcMain.handle('auth:signIn'");
  expect(!oauth.includes('installPrivilegedRendererContainment'), 'provider OAuth window is excluded from app-shell containment');

                                                                         
                                                                           
  const rendererWrites = section("ipcMain.handle('workspace:writeFile'", 'const VIDEO_EXTS =');
  expect(rendererWrites.includes('secureWriteFile(p, content, rendererMutationPolicy()'), 'renderer write uses handle-bound mutation helper');
  expect(rendererWrites.includes("secureWriteFile(path.join(dir, base), '', rendererMutationPolicy()"), 'renderer new-file uses staged creation helper');
  expect(rendererWrites.includes('const canonicalOld = requireRendererMutationTarget(oldPath);'), 'renderer rename resolves canonical source');
  expect(rendererWrites.includes('const renamed = secureRenamePath('), 'renderer rename uses staged identity-bound helper');
  expect(rendererWrites.includes('secureDeletePath(p, rendererMutationPolicy())'), 'renderer delete uses staged identity-bound helper');
  expect(!rendererWrites.includes('fs.writeFileSync(') && !rendererWrites.includes('fs.renameSync(') && !rendererWrites.includes('fs.unlinkSync(') && !rendererWrites.includes('fs.rmSync('), 'renderer mutation handlers have no direct pathname mutation sinks');

  const agentWrites = section("if (name === 'write_file')", '// Common cwd realpath + protected-dir gate');
  expect(agentWrites.includes('secureWriteFile(requestedPath, content, agentMutationPolicy()'), 'agent write uses handle-bound mutation helper');
  expect(agentWrites.includes('secureEditTextFile(requestedPath, agentMutationPolicy()'), 'agent edit binds read and write to one opened generation');
  expect(agentWrites.includes('pushFileUndo({ path: p'), 'agent undo ledger stores canonical write target');
  expect(agentWrites.includes('const undoable = !written.existed || written.before !== null;') && agentWrites.includes('if (undoable) {'), 'large uncaptured overwrites are not recorded as destructive empty undo snapshots');
  expect(agentWrites.includes('canonicalAgentMutationTarget(entry.path)'), 'agent undo re-resolves canonical target');
  expect(agentWrites.includes('secureDeletePath(undoPath, agentMutationPolicy()') && agentWrites.includes('secureWriteFile(undoPath, entry.before, agentMutationPolicy()'), 'agent undo uses staged delete and handle-bound restore helpers');
  expect(!agentWrites.includes('fs.writeFileSync(') && !agentWrites.includes('fs.unlinkSync(') && !agentWrites.includes('fs.rmSync(') && !agentWrites.includes('fs.renameSync('), 'agent write/edit/undo have no direct pathname mutation sinks');
  expect(!main.includes('function enforceTrust('), 'legacy lexical renderer trust gate is removed');
  expect(!main.includes('assertAgentFileAccess'), 'legacy lexical agent write gate is removed');

  const hostBoundary = section('function hostShellExecutionBoundaryError(', 'function hostShellTrustedRootsForSession(');
  const hostBoundaryCalls = main.match(/hostShellExecutionBoundaryError\(/g) || [];
  expect(hostBoundaryCalls.length >= 8
    && hostBoundary.includes('classifyCommandSafety(command)')
    && hostBoundary.includes('if (!options.operatorAuthorized)')
    && hostBoundary.includes('const pathAnalysisCommand = hostShellCommandForPathAnalysis(command)')
    && hostBoundary.includes('analyzeShellMutation(pathAnalysisCommand)')
    && hostBoundary.includes('validateHostShellExplicitPaths(pathAnalysisCommand, liveCwd.path, policy, options.shellKind)'), 'every production host-shell surface shares the dynamic authorized frozen-root boundary');
  expect(!main.includes('isProvablyReadOnlyHostShellCommand') && !main.includes('unboundHostShellMutationError'), 'obsolete builtin-only/static host-shell boundary is absent');
  expect(main.includes("key === 'Enter' && terminalInputPreview.projectedCommand") && main.includes('descriptor.shell'), 'interactive terminal validates the complete command at Enter');
  expect(main.includes('sandbox unavailable; ${hostBoundary}') && main.includes('const hostBoundary = hostShellExecutionBoundaryError(command, {'), 'sandbox host fallback and background process launch use the shared boundary');
  expect(main.includes('HOST_SHELL_CWD_DEV_FIELD') && main.includes('HOST_SHELL_CWD_INO_FIELD') && main.includes('openValidatedHostShellCwd(expectedCwd)'), 'shell approval carries and revalidates cwd directory identity');
  expect(main.includes('cwdDev: bigint;') && main.includes('sh.cwdDev !== expectedCwd.dev') && main.includes('sh!.cwdDev = next.dev;'), 'persistent shell tracks retained cwd generation across commands');
  expect(main.includes('sanitizedHostShellEnv') && main.includes("lower.startsWith('bash_func_')") && main.includes("['/D', '/Q']"), 'host shells suppress startup hooks and cmd AutoRun');
  expect(main.includes('canonicalMutationPolicyCache')
    && main.includes('const frozen = freezeCanonicalMutationPolicy(rawPolicy)')
    && main.includes('for (const root of persistedTrust) authorizeWorkspaceMutationRoot(root);')
    && main.includes('authorizeWorkspaceMutationRoot(resolveNearestWorkspaceDir(session.workspaceDir))'), 'session and persisted trust roots are frozen before first mutation');
  const permissionGate = section('async function requestPermission(', '// WORKSPACE PATH-SCOPE GATE');
  expect(permissionGate.includes("toolName === 'terminal_input'")
    && permissionGate.includes("input.key === 'Enter'")
    && permissionGate.includes("typeof input.projected_command === 'string'")
    && main.includes("terminal_create: 'high'"), 'terminal creation and exact complete Enter command use the standard high-risk approval card');
  const agentHostExecution = section("    if (name === 'terminal_create') {", '    // Helper: resolve agent-supplied path relative to active workspace.');
  expect(agentHostExecution.includes('hostShellExecutionBoundaryError')
    && !agentHostExecution.includes('confirmNativeHostShellExecution'), 'approved agent terminal/shell/process execution has no second native prompt');
  const rendererShell = section("ipcMain.handle('shell:run'", 'function loadTerminalPty');
  expect(rendererShell.includes("title: 'Run command on this computer?'")
    && rendererShell.includes('hostShellExecutionBoundaryError(command, {')
    && rendererShell.includes('snapshotHostShellCwd(cwd)')
    && rendererShell.includes('boundCwd);'), 'direct renderer one-shot shell keeps one native confirmation and the cwd-generation boundary');
  const rendererTerminal = section("ipcMain.handle('terminal:create'", "ipcMain.handle('shell:kill'");
  expect(rendererTerminal.includes("title: `Open ${shellName === 'powershell' ? 'PowerShell' : 'Command Prompt'}?`")
    && rendererTerminal.includes('terminalRegistry.create(uiTerminalOwner()')
    && rendererTerminal.includes('terminalRegistry.previewInput(uiTerminalOwner()')
    && rendererTerminal.includes('confirmNativeHostShellExecution(')
    && rendererTerminal.includes('hostShellExecutionBoundaryError(preview.projectedCommand, {')
    && rendererTerminal.includes('terminalRegistry.commitInput(uiTerminalOwner(), preview)'), 'direct renderer terminal creation and complete Enter commands keep native confirmation plus dynamic boundary');
  expect(rendererTerminal.includes("ipcMain.handle('shell:start', () => false)") && rendererTerminal.includes("ipcMain.handle('shell:write', () => false)"), 'legacy renderer raw shell start/write IPCs fail closed');

  const apexStorage = section('function inspectWorkspaceApexStorage(', 'function resolveNearestWorkspaceDir(');
  expect(apexStorage.includes('secureEnsureDirectory(apexDir, workspacePolicy)')
    && apexStorage.includes('canonicalMutationPolicyForRoots([apexDir])')
    && apexStorage.includes('validatedCanonicalMutationRoots(mutationPolicy)'), '.apex root creation and policy are generation-bound');
  const apexWriters = section('function workspaceBootstrapImport(', '// --- Fable');
  expect(apexWriters.includes('secureWriteWorkspaceApexFile') && apexWriters.includes('writeCoreMemoryDurableSync'), 'bootstrap, persona, and core-memory writes share secure .apex writers');
  const fixedMemory = section("ipcMain.handle('memory:write'", "ipcMain.handle('memory:autoStatus'");
  expect(!main.includes("ipcMain.handle('files:write'") && !main.includes("ipcMain.handle('files:delete'"), 'dead Files mutation IPC remains absent');
  expect(fixedMemory.includes('secureWriteFile') && fixedMemory.includes('secureDeletePath'), 'Memory writers use the frozen secure policy');

  const agentGitOps = section("if (name === 'git_op')", "if (name === 'summarize_session')");
  expect(agentGitOps.includes('worktree-add is disabled: Git cannot bind this path mutation') && agentGitOps.includes('worktree-remove is disabled: Git cannot bind this path mutation'), 'agent worktree path mutations fail closed');
  expect(!agentGitOps.includes("args = ['worktree', 'add'") && !agentGitOps.includes("args = ['worktree', 'remove'"), 'agent worktree add/remove never reach Git');
  const rendererWorktrees = section("ipcMain.handle('git:worktreeAdd'", "ipcMain.handle('git:show'");
  expect(rendererWorktrees.includes('Worktree creation is disabled') && !rendererWorktrees.includes("execSpawn('git', ['worktree', 'add'"), 'renderer worktree creation fails closed without invoking Git');
  expect(rendererWorktrees.includes('Worktree removal is disabled') && !rendererWorktrees.includes("execSpawn('git', args, cwd"), 'renderer worktree removal fails closed without invoking Git');

  if (failures) {
    console.error(`\ncheck:shell-path-security FAILED (${failures})`);
    process.exitCode = 1;
  } else {
    console.log('\ncheck:shell-path-security OK');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
