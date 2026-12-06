#!/usr/bin/env node
                                                                          
                                                                             
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';

const mainUrl = new URL('../electron/main.ts', import.meta.url);
const pkgUrl = new URL('../package.json', import.meta.url);
const main = fs.readFileSync(mainUrl, 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(fs.readFileSync(pkgUrl, 'utf8'));

                                                                             
                                                                             
                                                                             
                                                                       
                                              
const fenceTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-userdata-fence-'));
const pathScopeExports = {};
try {
  const bundled = path.join(fenceTmp, 'pathScope.mjs');
  await build({
    entryPoints: [fileURLToPath(new URL('../electron/pathScope.ts', import.meta.url))],
    outfile: bundled,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(bundled).href);
  if (typeof mod.classifyOperatorPathFence !== 'function') {
    throw new Error('pathScope.ts must export classifyOperatorPathFence');
  }
                                                                            
                                                                           
                                               
  for (const [name, value] of Object.entries(mod)) {
    if (typeof value === 'function') pathScopeExports[name] = value;
  }
} finally {
  try { fs.rmSync(fenceTmp, { recursive: true, force: true }); } catch {}
}

function functionText(source, name) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = '';
  const visit = (node) => {
    if (found) return;
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) {
      found = source.slice(node.getStart(sf), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function buildChecker(source, userDataDir, skillsDir) {
  const roots = functionText(source, 'protectedFilesystemRoots');
  const guard = functionText(source, 'isPathProtected');
  if (!roots || !guard) throw new Error('protected filesystem helpers not found');
  const js = ts.transpileModule(
    `${roots}\n${guard}\nglobalThis.__checkPath = isPathProtected;`,
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.None,
      },
    },
  ).outputText;
  const sandbox = {
    fs,
    path,
    process: {
      platform: process.platform,
      env: {
        SystemRoot: path.join(path.dirname(userDataDir), 'fake-windows'),
        HOME: path.join(path.dirname(userDataDir), 'fake-home'),
      },
    },
    userDataDir,
    skillsDir,
    ...pathScopeExports,
  };
  vm.runInNewContext(js, sandbox, { timeout: 1_000 });
  if (typeof sandbox.__checkPath !== 'function') throw new Error('isPathProtected did not load');
  return sandbox.__checkPath;
}

function expectAllowed(failures, check, label, target) {
  const result = check(target, 'read');
  if (result !== null) failures.push(`${label} must be readable (got ${String(result)})`);
}

function expectBlocked(failures, check, label, target, op = 'read') {
  const result = check(target, op);
  if (typeof result !== 'string' || !result.includes('blocked')) {
    failures.push(`${label} must be blocked for ${op} (got ${String(result)})`);
  }
}

function runSuite(source, fixture) {
  const failures = [];
  const check = buildChecker(source, fixture.userDataDir, fixture.skillsDir);
  const workerPartial = path.join(fixture.userDataDir, 'subagent-output', 'job-x.partial.md');
  const ownLogs = ['lifecycle.log', 'crash.log', 'error-log.jsonl', 'APEX-ISSUES.md'];

  expectAllowed(failures, check, 'worker partial', workerPartial);
  for (const name of ownLogs) {
    expectAllowed(failures, check, name, path.join(fixture.userDataDir, name));
  }

  for (const [label, target] of [
    ['worker partial', workerPartial],
    ...ownLogs.map((name) => [name, path.join(fixture.userDataDir, name)]),
  ]) {
    for (const operation of ['write', 'edit', 'delete']) {
                                                                      
      expectBlocked(failures, check, `${label} ${operation}`, target, 'write');
    }
  }

  for (const [label, target] of [
    ['Cookies', path.join(fixture.userDataDir, 'Cookies')],
    ['Local Storage', path.join(fixture.userDataDir, 'Local Storage', 'leveldb', '000003.log')],
    ['auth.json', path.join(fixture.userDataDir, 'auth.json')],
    ['tokens.bin', path.join(fixture.userDataDir, 'tokens.bin')],
    ['accounts.bin', path.join(fixture.userDataDir, 'accounts.bin')],
    ['other userData file', path.join(fixture.userDataDir, 'preferences.json')],
    ['worker-root traversal', path.join(fixture.userDataDir, 'subagent-output', '..', 'Cookies')],
    ['worker-root prefix sibling', path.join(fixture.userDataDir, 'subagent-output-evil', 'job-x.partial.md')],
    ['diagnostic filename prefix', path.join(fixture.userDataDir, 'lifecycle.log.bak')],
    ['worker symlink into protected data', path.join(fixture.userDataDir, 'subagent-output', 'protected-link', 'Cookies')],
    ['worker symlink outside userData', path.join(fixture.userDataDir, 'subagent-output', 'outside-link', 'secret.md')],
  ]) {
    expectBlocked(failures, check, label, target);
  }

  expectAllowed(
    failures,
    check,
    'existing skills read carve-out',
    path.join(fixture.skillsDir, 'fixture-skill', 'SKILL.md'),
  );

  const symlinkRootCheck = buildChecker(source, fixture.symlinkUserDataDir, fixture.symlinkSkillsDir);
  expectBlocked(
    failures,
    symlinkRootCheck,
    'symlinked subagent-output root escape',
    path.join(fixture.symlinkUserDataDir, 'subagent-output', 'job-root-escape.partial.md'),
  );

  if (pkg.scripts?.['check:userdata-diagnostic-read'] !== 'node scripts/check-userdata-diagnostic-read.mjs') {
    failures.push('package script check:userdata-diagnostic-read must be registered');
  }
  return failures;
}

function writeFixtureFile(filePath, content = 'fixture') {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content);
}

function makeFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-userdata-read-'));
  const userDataDir = path.join(root, 'Apex');
  const skillsDir = path.join(userDataDir, 'skills');
  const workerDir = path.join(userDataDir, 'subagent-output');
  const outsideDir = path.join(root, 'outside');
  const symlinkUserDataDir = path.join(root, 'Apex-symlink-root');
  const symlinkSkillsDir = path.join(symlinkUserDataDir, 'skills');
  const symlinkWorkerTarget = path.join(root, 'symlink-worker-target');

  for (const target of [
    path.join(workerDir, 'job-x.partial.md'),
    path.join(userDataDir, 'lifecycle.log'),
    path.join(userDataDir, 'crash.log'),
    path.join(userDataDir, 'error-log.jsonl'),
    path.join(userDataDir, 'APEX-ISSUES.md'),
    path.join(userDataDir, 'Cookies'),
    path.join(userDataDir, 'Local Storage', 'leveldb', '000003.log'),
    path.join(userDataDir, 'auth.json'),
    path.join(userDataDir, 'tokens.bin'),
    path.join(userDataDir, 'accounts.bin'),
    path.join(userDataDir, 'preferences.json'),
    path.join(userDataDir, 'subagent-output-evil', 'job-x.partial.md'),
    path.join(userDataDir, 'lifecycle.log.bak'),
    path.join(skillsDir, 'fixture-skill', 'SKILL.md'),
    path.join(outsideDir, 'secret.md'),
    path.join(symlinkWorkerTarget, 'job-root-escape.partial.md'),
    path.join(symlinkSkillsDir, 'fixture-skill', 'SKILL.md'),
  ]) {
    writeFixtureFile(target);
  }

  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  fs.symlinkSync(userDataDir, path.join(workerDir, 'protected-link'), linkType);
  fs.symlinkSync(outsideDir, path.join(workerDir, 'outside-link'), linkType);
  fs.symlinkSync(symlinkWorkerTarget, path.join(symlinkUserDataDir, 'subagent-output'), linkType);

  return {
    root,
    userDataDir,
    skillsDir,
    symlinkUserDataDir,
    symlinkSkillsDir,
  };
}

function mutateProtected(source, search, replacement) {
  const current = functionText(source, 'isPathProtected');
  const changed = current.replace(search, replacement);
  return current && changed !== current ? source.replace(current, changed) : source;
}

const fixture = makeFixture();
try {
  const positive = runSuite(main, fixture);
  if (positive.length) {
    for (const failure of positive) console.error('FAIL:', failure);
    process.exitCode = 1;
  } else {
    console.log('  ok: positive diagnostic-read contract');
  }

  if (!process.exitCode) {
    const mutations = [
      {
        name: 'worker output directory removed from allowlist',
        mutate: (source) => mutateProtected(source, "'subagent-output'", "'subagent-output-disabled'"),
        catches: 'worker partial must be readable',
      },
      {
        name: 'lifecycle log removed from allowlist',
        mutate: (source) => mutateProtected(source, "'lifecycle.log'", "'lifecycle-disabled.log'"),
        catches: 'lifecycle.log must be readable',
      },
      {
        name: 'crash log removed from allowlist',
        mutate: (source) => mutateProtected(source, "'crash.log'", "'crash-disabled.log'"),
        catches: 'crash.log must be readable',
      },
      {
        name: 'error log removed from allowlist',
        mutate: (source) => mutateProtected(source, "'error-log.jsonl'", "'error-log-disabled.jsonl'"),
        catches: 'error-log.jsonl must be readable',
      },
      {
        name: 'Markdown issue ledger removed from allowlist',
        mutate: (source) => mutateProtected(source, "'APEX-ISSUES.md'", "'APEX-ISSUES-disabled.md'"),
        catches: 'APEX-ISSUES.md must be readable',
      },
      {
        name: 'read-only gate broadened to writes',
        mutate: (source) => mutateProtected(source, "if (op === 'read')", 'if (true)'),
        catches: 'must be blocked for write',
      },
      {
        name: 'path boundary weakened to a string prefix',
        mutate: (source) => mutateProtected(
          source,
          'target === root || target.startsWith(root + path.sep)',
          'target.startsWith(root)',
        ),
        catches: 'worker-root prefix sibling must be blocked',
      },
      {
        name: 'realpath canonicalization removed',
        mutate: (source) => mutateProtected(source, 'resolved = fs.realpathSync(p);', 'resolved = path.resolve(p);'),
        catches: 'worker symlink',
      },
      {
        name: 'exact diagnostic filename check weakened',
        mutate: (source) => mutateProtected(
          mutateProtected(source, 'rawTarget === candidate', 'rawTarget.startsWith(candidate)'),
          'norm === canonicalCandidate',
          'norm.startsWith(canonicalCandidate)',
        ),
        catches: 'diagnostic filename prefix must be blocked',
      },
    ];

    for (const mutation of mutations) {
      const changed = mutation.mutate(main);
      if (changed === main) {
        console.error('FAIL: mutation did not change source:', mutation.name);
        process.exitCode = 1;
        break;
      }
      const failures = runSuite(changed, fixture);
      if (!failures.some((failure) => failure.includes(mutation.catches))) {
        console.error('FAIL: mutation escaped guard:', mutation.name);
        process.exitCode = 1;
        break;
      }
      console.log('  ok: mutation caught:', mutation.name);
    }
  }

  if (!process.exitCode) console.log('check-userdata-diagnostic-read: PASS');
} finally {
  fs.rmSync(fixture.root, { recursive: true, force: true });
}
