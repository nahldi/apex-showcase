#!/usr/bin/env node
                                                                                 
                                                                                  
                                                                         
                                                                                  
                                                                             
                        
  
                                                                                 
                                                                             
  
                                                                                   
                                                                                  
                                                                                   
                                                                                  
                                                                        
                                                                                  
  
                                                                             
                                                                                
                                                                              
                                                                                 
                                                                               
  
                                                                                  
                                                                                 
                                                                                 
                                                                                 
                                     
  
                                                                                   
                                                                                   
                                                                                    
                                  
  
                                                                                   
                                                                          
                                                                    
  
                                                                                  
                                                               

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');             

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-errhyg-'));
const WS = join(tmp, 'ws');
mkdirSync(WS, { recursive: true });
writeFileSync(join(WS, 'file.txt'), 'x', 'utf8');
const CTX = { workspaceDir: WS, allowDirs: [], homeDir: homedir() };

                                                                                
                                                     
const SPILL_DIR = join(tmpdir(), 'apex-tool-spill');
const SPILL_FILE = join(SPILL_DIR, `errhyg-guard-${process.pid}.txt`);
const SCRATCH_DIR = join(tmpdir(), `errhyg-guard-scratch-${process.pid}`);

async function bundleImport(relPath, mutate) {
  let entry = join(root, relPath);
  let generatedEntry = null;
  try {
    if (mutate) {
      const src = read(entry);
      const patched = mutate(src);
      if (patched === src) throw new Error(`mutation did not change ${relPath}`);
      const base = relPath.split(/[\\/]/).pop().replace(/\.ts$/, '');
      generatedEntry = join(root, 'electron', `__${base}_neg_${process.pid}_${Math.random().toString(36).slice(2)}.ts`);
      entry = generatedEntry;
      writeFileSync(entry, patched, 'utf8');
    }
    const outfile = join(tmp, `mod_${Math.random().toString(36).slice(2)}.mjs`);
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return await import(pathToFileURL(outfile).href);
  } finally {
    if (generatedEntry) {
      try { rmSync(generatedEntry, { force: true }); } catch {}
    }
  }
}

   
                                                                                
                                                                       
   
function runCorpus(aa, ps, { quiet = false } = {}) {
  const problems = [];
  const check = (cond, msg) => {
    if (cond) { if (!quiet) ok(msg); return; }
    problems.push(msg);
    if (!quiet) fail(msg);
  };
  const risk = (command) => aa.classifyActionRisk('bash', { command, cwd: WS }, CTX);
  const mut = (command) => ps.analyzeShellMutation(command);

                                                                             
  const readOnly = [
    `sed -n '1,80p' "$f"`,
    `sed --quiet '1,80p' file.txt`,
    `awk '{print $1}' "$f"`,
    'grep -rn pattern "$dir"',
    'head -5 "$f"', 'tail -n 3 "$f"', 'cat "$f"', 'wc -l "$f"',
    'sort "$f"', 'uniq "$f"', 'cut -d, -f1 "$f"', 'tr a b',
  ];
  for (const command of readOnly) {
    const analysis = mut(command);
    check(!analysis.destructive && !analysis.verbDestructive,
      `ERR-HYG-1 read-only stays non-destructive: ${command}`);
  }
  check(risk(`sed -n '1,80p' "$f"`).tier !== 'C',
    'ERR-HYG-1 read-only sed with a dynamic operand does NOT escalate to Tier C');
  check(!/destructive shell command with a dynamic/.test(
    (risk(`sed -n '1,80p' "$f"`).reasons || []).join(' ')),
    'ERR-HYG-1 read-only sed is not reported as a destructive dynamic-target op');

                                                                              
  const inPlace = [
    [`sed -i 's/a/b/' file.txt`, ['file.txt']],
    [`sed -i.bak -e 's/a/b/' a.txt b.txt`, ['a.txt', 'b.txt']],
    [`sed --in-place 's/a/b/' file.txt`, ['file.txt']],
    [`perl -pi -e 's/a/b/' f.txt`, ['f.txt']],
    [`gawk -i inplace '{print}' f.txt`, ['f.txt']],
  ];
  for (const [command, targets] of inPlace) {
    const analysis = mut(command);
    check(analysis.destructive && analysis.verbDestructive,
      `ERR-HYG-1 in-place edit stays destructive: ${command}`);
    check(targets.every((t) => analysis.targets.includes(t))
      && analysis.targets.length === targets.length,
      `ERR-HYG-1 in-place operands are the file targets: ${command} -> ${JSON.stringify(analysis.targets)}`);
  }
  const noOperand = mut(`sed -i 's/a/b/'`);
  check(noOperand.destructive && noOperand.ambiguous,
    'ERR-HYG-1 in-place edit with no provable operand is destructive AND ambiguous (fail closed)');

                                                                              
  if (process.platform === 'win32') {
    check(ps.mapPosixShellPathToWindows('/c/tmp/x') === 'C:\\tmp\\x',
      'ERR-HYG-2 /c/tmp/x maps to C:\\tmp\\x');
    check(ps.mapPosixShellPathToWindows('/mnt/d/data/a.txt') === 'D:\\data\\a.txt',
      'ERR-HYG-2 /mnt/d/... maps to the D: drive');
    check(ps.mapPosixShellPathToWindows('/etc/passwd') === '/etc/passwd',
      'ERR-HYG-2 unproven POSIX roots are NOT invented into Windows paths');
    check(ps.mapPosixShellPathToWindows('/tmp/x.js') === join(tmpdir(), 'x.js'),
      'ERR-HYG-2/4 /tmp maps to the OS temp dir');

    const driveDeny = risk('rm -rf /c/tmp/x');
    const driveReason = (driveDeny.reasons || []).join(' ');
    check(driveDeny.tier === 'C', 'ERR-HYG-2 rm -rf /c/tmp/x is still hard-denied (outside workspace)');
    check(driveReason.includes('C:\\tmp\\x') && !driveReason.includes('C:\\c\\tmp'),
      `ERR-HYG-2 the deny reason names the REAL Windows path: ${driveReason}`);
  }

                                                                              
  const tempDelete = risk(`rm -rf "${SCRATCH_DIR}"`);
  check(tempDelete.tier !== 'C',
    `ERR-HYG-3 deleting an agent scratch dir inside os.tmpdir() is routine cleanup (got ${tempDelete.tier})`);
  check(!/outside the workspace/.test((tempDelete.reasons || []).join(' ')),
    'ERR-HYG-3 temp cleanup is not reported as out-of-workspace destruction');
  if (process.platform === 'win32') {
    const posixTempDelete = risk('rm -rf /tmp/errhyg-guard-scratch');
    check(posixTempDelete.tier !== 'C',
      `ERR-HYG-3 the git-bash /tmp spelling gets the same routine treatment (got ${posixTempDelete.tier})`);
  }
  const tempRoot = risk(`rm -rf "${tmpdir()}"`);
  check(tempRoot.tier === 'C',
    `ERR-HYG-3 the OS temp ROOT itself is still hard-denied (got ${tempRoot.tier})`);
  check(/temp root/i.test((tempRoot.reasons || []).join(' ')),
    'ERR-HYG-3 the temp-root deny says so explicitly');
  const outsideDelete = risk(`rm -rf "${join(homedir(), 'Documents', 'errhyg-not-real')}"`);
  check(outsideDelete.tier === 'C',
    `ERR-HYG-3 deleting outside temp + workspace is still hard-denied (got ${outsideDelete.tier})`);

                                                                              
  const spillReads = [`grep -n foo "${SPILL_FILE}"`, `cat "${SPILL_FILE}"`];
  for (const command of spillReads) {
    const r = risk(command);
    check(r.tier === 'A', `ERR-HYG-5 reading the app's own spilled tool output is Tier A: ${command} (got ${r.tier})`);
  }
  const spillWrite = risk(`echo x > "${SPILL_FILE}"`);
  check(spillWrite.tier !== 'A',
    `ERR-HYG-5 WRITING into the spill dir keeps normal rules (got ${spillWrite.tier})`);
  const otherTempRead = risk(`cat "${join(tmpdir(), 'someone-elses-secret.txt')}"`);
  check(otherTempRead.tier !== 'A',
    `ERR-HYG-5 the allowance is the spill dir ONLY, not all of temp (got ${otherTempRead.tier})`);

  return problems;
}

try {
  mkdirSync(SPILL_DIR, { recursive: true });
  writeFileSync(SPILL_FILE, 'spilled tool output', 'utf8');
  mkdirSync(SCRATCH_DIR, { recursive: true });

  const aa = await bundleImport('electron/actionApproval.ts');
  const ps = await bundleImport('electron/pathScope.ts');
  const problems = runCorpus(aa, ps);
  if (problems.length) fail(`${problems.length} ERR-HYG corpus expectation(s) failed`);

                                                                             
  if (process.platform === 'win32') {
    const policy = { trustedRoots: [WS, tmpdir()] };
    const tmpWrite = ps.validateHostShellExplicitPaths('echo hi > /tmp/errhyg.js', WS, policy, 'bash');
    tmpWrite.ok
      ? ok('ERR-HYG-4 /tmp/... canonicalizes through the host-shell fence')
      : fail(`ERR-HYG-4 /tmp/... still fails the fence: ${tmpWrite.reason}`);

    const outsideRoot = ps.validateHostShellExplicitPaths('cat /c/Windows/System32/drivers/etc/hosts', WS, policy, 'bash');
    outsideRoot.ok === false && !/could not be canonicalized/.test(String(outsideRoot.reason || ''))
      ? ok('ERR-HYG-4 an out-of-root path still denies, and for the RIGHT reason (scope, not resolution)')
      : fail(`ERR-HYG-4 out-of-root path deny regressed: ${JSON.stringify(outsideRoot)}`);

    const unmapped = ps.validateHostShellExplicitPaths('cat /etc/shadow', WS, policy, 'bash');
    unmapped.ok === false
      ? ok('ERR-HYG-4 unmapped POSIX roots still fail closed')
      : fail('ERR-HYG-4 an unmapped POSIX root was allowed');
  }

                                                                     
  for (const command of ['cmd /C type file.txt', 'cmd.exe /c dir', 'cmd /C:type file.txt', 'tasklist /FI "IMAGENAME eq x"']) {
    const candidates = ps.explicitHostShellPathCandidates(command, 'bash');
    candidates.some((c) => /^\/[A-Za-z](?::|$)/.test(c))
      ? fail(`ERR-HYG-4 a Windows switch token leaked in as a path candidate: ${command} -> ${JSON.stringify(candidates)}`)
      : ok(`ERR-HYG-4 switch tokens are syntax, not paths: ${command}`);
  }
                                                                  
  const driveRootCandidates = ps.explicitHostShellPathCandidates('ls /c/Users', 'bash');
  driveRootCandidates.includes('/c/Users')
    ? ok('ERR-HYG-4 a real git-bash drive path is still scanned as a path candidate')
    : fail(`ERR-HYG-4 a real drive path stopped being scanned: ${JSON.stringify(driveRootCandidates)}`);

                                                                              
  const brokenInPlace = await bundleImport('electron/pathScope.ts', (src) => {
    const out = src.replace(
      'if (editorRunsInPlace(head, args)) {',
      'if (false && editorRunsInPlace(head, args)) {',
    );
    if (out === src) throw new Error('in-place anchor not found for negative test');
    return out;
  });
  const inPlaceProblems = runCorpus(aa, brokenInPlace, { quiet: true });
  inPlaceProblems.some((m) => /in-place edit stays destructive/.test(m))
    ? ok('negative test: a build that stops seeing `sed -i` as destructive FAILS this guard')
    : fail('negative test USELESS: dropping in-place detection did not trip the corpus');

  const brokenMapping = await bundleImport('electron/pathScope.ts', (src) => {
    const out = src.replace(
      'export function mapPosixShellPathToWindows(raw: string): string {',
      'export function mapPosixShellPathToWindows(raw: string): string {\n  if (raw) return raw;',
    );
    if (out === src) throw new Error('mapper anchor not found for negative test');
    return out;
  });
  const mappingProblems = runCorpus(aa, brokenMapping, { quiet: true });
  (process.platform !== 'win32' || mappingProblems.some((m) => /ERR-HYG-2/.test(m)))
    ? ok('negative test: a build that stops mapping git-bash paths FAILS this guard')
    : fail('negative test USELESS: disabling the POSIX->Windows mapper did not trip the corpus');

  const brokenSpill = await bundleImport('electron/actionApproval.ts', (src) => {
    const out = src.replace(
      'function isToolOutputSpillPath(absPath: string): boolean {',
      'function isToolOutputSpillPath(absPath: string): boolean {\n  if (absPath) return false;',
    );
    if (out === src) throw new Error('spill anchor not found for negative test');
    return out;
  });
  const spillProblems = runCorpus(brokenSpill, ps, { quiet: true });
  spillProblems.some((m) => /ERR-HYG-5 reading the app's own spilled tool output/.test(m))
    ? ok("negative test: a build that verifier-gates the app's own spill files FAILS this guard")
    : fail('negative test USELESS: removing the spill-read allowance did not trip the corpus');

  const brokenTempRoot = await bundleImport('electron/actionApproval.ts', (src) => {
    const out = src.replace("if (tmp && canon === tmp) return 'the OS temp root';", '');
    if (out === src) throw new Error('temp-root anchor not found for negative test');
    return out;
  });
  const tempRootProblems = runCorpus(brokenTempRoot, ps, { quiet: true });
  tempRootProblems.some((m) => /temp ROOT itself is still hard-denied|temp-root deny says so/.test(m))
    ? ok('negative test: a build that lets `rm -rf <tmpdir>` through FAILS this guard')
    : fail('negative test USELESS: removing the temp-root hard deny did not trip the corpus');

                                                                              
                                    
  const approvalSrc = read(join(root, 'electron', 'actionApproval.ts'));
  /mapPosixShellPathToWindows/.test(approvalSrc)
    ? ok('the risk classifier resolves shell targets through the shared pathScope mapper')
    : fail('actionApproval.ts no longer uses the shared POSIX->Windows mapper');
  /const spill = canonicalizePath\(path\.join\(os\.tmpdir\(\), TOOL_SPILL_DIR_NAME\)\)/.test(approvalSrc)
    ? ok('the spill allowance is derived from os.tmpdir() + the shared dir name')
    : fail('the spill-dir allowance is no longer derived from os.tmpdir()');
  const budgetSrc = read(join(root, 'electron', 'toolResultBudget.ts'));
  budgetSrc.includes("'apex-tool-spill'") && approvalSrc.includes("'apex-tool-spill'")
    ? ok('the spill dir name matches toolResultBudget.ts')
    : fail('the spill dir name drifted from toolResultBudget.ts');

} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
  try { rmSync(SCRATCH_DIR, { recursive: true, force: true }); } catch {}
  try { rmSync(SPILL_FILE, { force: true }); } catch {}
}

if (failures) { console.error(`\ncheck-shell-path-classification: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-shell-path-classification: all checks passed');
