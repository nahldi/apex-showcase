#!/usr/bin/env node
                                                                               
                                                                               
                                                                          

import { build } from 'esbuild';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, parse } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'electron', 'pathScope.ts');
const mainPath = join(root, 'electron', 'main.ts');
const tmp = mkdtempSync(join(tmpdir(), 'apex-operator-root-authority-'));
let failures = 0;
let checks = 0;

const expect = (condition, message, detail) => {
  checks++;
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}${detail ? ` -> ${JSON.stringify(detail)}` : ''}`);
    failures++;
  }
};

try {
  const outfile = join(tmp, 'pathScope.mjs');
  await build({
    entryPoints: [sourcePath],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const pathScope = await import(pathToFileURL(outfile).href);
  const {
    operatorOwnedTrustedRoots,
    operatorSystemDirectoryRoots,
    freezeCanonicalMutationPolicy,
    validateHostShellExplicitPaths,
  } = pathScope;
  expect(typeof operatorOwnedTrustedRoots === 'function', 'operator-owned root builder is exported');
  expect(typeof validateHostShellExplicitPaths === 'function', 'host-shell validator is exported');

  const home = homedir();
  const trustedRoots = operatorOwnedTrustedRoots([root]);
  const policy = freezeCanonicalMutationPolicy({
    trustedRoots,
    protectedRoots: operatorSystemDirectoryRoots(),
  });
  const inspect = (target, shellKind = 'powershell') => validateHostShellExplicitPaths(
    shellKind === 'bash' ? `cat "${target}"` : `Get-Item -LiteralPath "${target}"`,
    root,
    policy,
    shellKind,
  );

  expect(trustedRoots.some((candidate) => candidate.toLowerCase() === home.toLowerCase()), 'OS user profile is in the default root set', trustedRoots);
  for (const [name, target] of [
    ['operator home', home],
    ['Downloads', join(home, 'Downloads', 'APEX-HELM-1.zip')],
    ['Desktop', join(home, 'Desktop')],
    ['sibling project', join(home, 'Desktop', 'projects', 'private-sibling', 'landing', 'index.html')],
  ]) {
    const result = inspect(target);
    expect(result.ok, `${name} resolves ALLOWED`, result);
  }

  const drive = parse(home).root || 'C:\\';
  const windows = inspect(join(drive, 'Windows', 'System32', 'drivers', 'etc', 'hosts'));
  const programFiles = inspect(join(drive, 'Program Files', 'Apex', 'blocked.txt'));
  const programFilesX86 = inspect(join(drive, 'Program Files (x86)', 'Apex', 'blocked.txt'));
  const programData = inspect(join(drive, 'ProgramData', 'Apex', 'blocked.txt'));
  const driveRoot = validateHostShellExplicitPaths(
    `Get-Item -LiteralPath ${drive}`,
    root,
    policy,
    'powershell',
  );
  expect(!windows.ok && windows.reason.includes('system-root fence'), 'C:\\Windows resolves DENIED by the system-root fence', windows);
  expect(!programFiles.ok && programFiles.reason.includes('system-root fence'), 'C:\\Program Files resolves DENIED by the system-root fence', programFiles);
  expect(!programFilesX86.ok && programFilesX86.reason.includes('system-root fence'), 'C:\\Program Files (x86) resolves DENIED by the system-root fence', programFilesX86);
  expect(!programData.ok && programData.reason.includes('system-root fence'), 'C:\\ProgramData resolves DENIED by the system-root fence', programData);
  expect(!driveRoot.ok && driveRoot.reason.includes('system-root fence'), 'drive root resolves DENIED by the system-root fence', driveRoot);

  const credentialFixtures = [
    ['SSH private key', join(home, '.ssh', 'id_rsa')],
    ['AWS store', join(home, '.aws', 'credentials')],
    ['GnuPG store', join(home, '.gnupg', 'private-keys-v1.d', 'fixture.key')],
    ['.env secret', join(home, 'Desktop', 'projects', 'private-sibling', '.env.local')],
    ['.env glob', join(home, 'Desktop', 'projects', 'private-sibling', '.env*')],
    ['PEM key', join(home, 'Downloads', 'operator.pem')],
    ['browser login store', join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Login Data')],
    ['Apex token store', join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'Apex', 'tokens.bin')],
  ];
  const credentialResults = credentialFixtures.map(([name, target]) => [name, inspect(target)]);
  for (const [name, result] of credentialResults) {
    expect(!result.ok && result.reason.includes('credential-surface fence'), `${name} resolves DENIED by the credential-surface fence`, result);
  }

  const ssh = credentialResults[0][1];
  const apexToken = credentialResults.at(-1)[1];
  expect(!windows.ok && !ssh.ok && windows.reason !== ssh.reason, 'system-root and credential-surface reasons are distinct', { windows, ssh });
  expect(!apexToken.ok && apexToken.reason.includes('Apex credential store'), 'Apex token denial identifies the exact credential fence', apexToken);

  const apexSkillSource = inspect(join(process.env.APPDATA || join(home, 'AppData', 'Roaming'), 'Apex', 'codex-home', 'skills', 'fixture', 'auth.mjs'));
  expect(apexSkillSource.ok, 'ordinary auth-named skill source under Apex remains allowed', apexSkillSource);
  const ordinaryWildcard = inspect(join(home, 'Downloads', '*'));
  expect(ordinaryWildcard.ok, 'ordinary operator-owned wildcard remains allowed outside credential stores', ordinaryWildcard);

                                                                           
                                                                            
                                                                             
                                                                
  for (const [name, target] of [
    ['globbed .aws directory', join(home, '.a?s', 'credentials')],
    ['globbed .ssh directory', join(home, '.s*h', 'config')],
    ['globbed private-key leaf', join(home, 'Desktop', 'id_rs?')],
    ['globbed .netrc', join(home, '.netr?')],
  ]) {
    const result = inspect(target);
    expect(!result.ok && result.reason.includes('credential-surface fence'), `${name} cannot walk around the credential fence`, result);
  }
  for (const [name, target] of [
    ['bare wildcard', join(home, 'Downloads', '*')],
    ['extension wildcard', join(home, 'Downloads', '*.zip')],
    ['project tree wildcard', join(home, 'Desktop', 'projects', '*')],
  ]) {
    const result = inspect(target);
    expect(result.ok, `${name} is enumeration, not evasion, and stays allowed`, result);
  }

  const outsideProfile = inspect(join(drive, 'not-operator-owned', 'fixture.txt'));
  expect(!outsideProfile.ok && outsideProfile.reason.includes('operator-owned-root fence'), 'untrusted path outside the profile gets the operator-root reason', outsideProfile);

  const mainSource = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
  expect(mainSource.includes('return operatorOwnedTrustedRoots(['), 'main configured-root plumbing calls the operator-owned root builder');
  expect(mainSource.includes('const hardFence = classifyOperatorPathFence(absolute);'), 'destructive targets hit the same precise hard-fence classifier before resolution');

  const source = readFileSync(sourcePath, 'utf8');
  expect(source.includes('for (const raw of [os.homedir(), ...additionalRoots])'), 'operator home is a load-bearing root-builder anchor');
  expect(source.includes('const hardFence = classifyOperatorPathFence(lexical);'), 'hard-fence classification is a load-bearing validator anchor');
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:operator-root-authority FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:operator-root-authority passed (${checks} checks)`);
