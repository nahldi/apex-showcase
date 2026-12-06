#!/usr/bin/env node
                                                                                
                                                                              
                                                                               
                                                                             
                                                                               
  
                                                                              
                                                                     
                                                                                
                                                                           
                                                                         
                                                                               
                                                                           
                                                        
                                                                              
                                                                            
                                                       

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'electron', 'pathScope.ts');

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => (cond ? ok(m) : fail(m));

const tmp = mkdtempSync(join(tmpdir(), 'apex-shell-pathguard-'));
try {
  const loadModule = async (contents) => {
    const outfile = join(tmp, `bundle-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
    await build({
      stdin: { contents, resolveDir: join(root, 'electron'), sourcefile: 'pathScope.ts', loader: 'ts' },
      outfile,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    return import(pathToFileURL(outfile).href);
  };

  const source = readFileSync(src, 'utf8');
  const mod = await loadModule(source);
  const { explicitHostShellPathCandidates, validateHostShellExplicitPaths, freezeCanonicalMutationPolicy } = mod;
  expect(typeof explicitHostShellPathCandidates === 'function', 'extractor is exported');
  expect(typeof validateHostShellExplicitPaths === 'function', 'validator is exported');

                                                                       
  const ws = join(tmp, 'fs', 'workspace');
  const outside = join(tmp, 'fs', 'outside');
  mkdirSync(ws, { recursive: true });
  mkdirSync(outside, { recursive: true });
  const opts = freezeCanonicalMutationPolicy({ trustedRoots: [ws] });
  const check = (command) => validateHostShellExplicitPaths(command, ws, opts, 'bash');

                                                                
  for (const command of [
    'echo hi 2>/dev/null',
    'node build.mjs >/dev/null 2>&1',
    'grep -r foo src/ 2>/dev/null',
    "sed -n '/a/,/b/p' file.ts",
    "sed -n '/export interface WindowForecast/,/^}/p' src/preload.ts",
    'curl https://x.ai/v1',
    'curl -o out.json https://api.github.com/repos/x/y',
    'node -e "1+1"',
    'cmd.exe /d /c "ver"',
    'cmd /C:"ver"',
    'start /b cmd.exe /d /c "ver"',
    'findstr /I "version" package.json',
    'grep -n "staging\\|out:\\|outDir\\|packager(" scripts/package.mjs',
  ]) {
    const res = check(command);
    expect(res.ok, `benign command allowed: ${command}${res.ok ? '' : ` [flagged: ${res.raw}]`}`);
  }

                                                                               
                                                                           
                                                               
  for (const [command, expected] of [
    ['C:\\Windows\\system32', 'C:\\Windows\\system32'],
    ['"C:\\out\\x"', 'C:\\out\\x'],
    ['cd C:/Users/x', 'C:/Users/x'],
    ['--prefix=C:\\work', 'C:\\work'],
    ['foo,D:\\bar', 'D:\\bar'],
    ['(E:\\baz)', 'E:\\baz'],
  ]) {
    const extracted = explicitHostShellPathCandidates(command, 'bash');
    expect(extracted.includes(expected), `real drive path still extracted: ${command} -> ${expected}`);
    expect(!check(command).ok, `real outside-root drive path still denied: ${command}`);
  }

                                                                          
  for (const command of [
    'cat /etc/passwd',
    process.platform === 'win32' ? 'cat /c/Windows/System32/drivers/etc/hosts' : 'cat /etc/shadow',
    `echo x > ${join(outside, 'pkg.bak')}`,
    `node ${join(outside, 'evil.mjs')}`,
    'cat /b',
    'type C://evil/x',
    'cmd.exe /d /c "type C://evil/x"',
  ]) {
    expect(!check(command).ok, `outside-workspace file access still denied: ${command}`);
  }

                                                                                       
                                                                              
                                                                        
  const siblingSource = 'source ../private-sibling/shared/load-secrets.sh';
  expect(
    explicitHostShellPathCandidates(siblingSource, 'bash').includes('../private-sibling/shared/load-secrets.sh'),
    'repo sibling source path is extracted by pathScope',
  );
  expect(!check(siblingSource).ok, 'repo sibling source path remains denied outside the frozen workspace root');

                                                                             
                                                                
  expect(
    explicitHostShellPathCandidates('cat /bin/sh', 'bash').includes('/bin/sh'),
    'single /re/cmd-lookalike (/bin/sh) is still extracted - only the /a/,/b/ RANGE form is exempt',
  );
  expect(
    explicitHostShellPathCandidates('type C://evil/x', 'bash').some((c) => c.startsWith('C://')),
    'single-letter "scheme" C:// stays extracted as a drive spelling, not skipped as a URL',
  );

                                                                           
                                                                      
  const stubbedHelper = source.replace(
    'function isHostShellNonPathToken(value: string): boolean {',
    'function isHostShellNonPathToken(value: string): boolean { return false;',
  );
  const mutatedDrive = stubbedHelper.replace(
    'if (!prefixedByWord && !schemeSplinter) starts.push(driveMatch.index);',
    'starts.push(driveMatch.index);',
  );
  const mutated = mutatedDrive.replace(
    'if (programTextPositions.has(index) && !redirectTargetTokens[index]) continue;',
    'if (false && programTextPositions.has(index) && !redirectTargetTokens[index]) continue;',
  );
  expect(mutated !== mutatedDrive && mutatedDrive !== stubbedHelper && stubbedHelper !== source, 'all mutation anchor points exist in the source');
  const withoutWindowsSwitchGrammar = source.replace(
    'const windowsSwitchPayloads = hostShellWindowsSwitchPayloads(commandTokens);',
    'const windowsSwitchPayloads = new Map<number, string>();',
  );
  expect(withoutWindowsSwitchGrammar !== source, 'Windows slash-switch mutation anchor exists in the source');
  const windowsMutant = await loadModule(withoutWindowsSwitchGrammar);
  const windowsMutantCheck = (command) => windowsMutant.validateHostShellExplicitPaths(
    command, ws, windowsMutant.freezeCanonicalMutationPolicy({ trustedRoots: [ws] }), 'bash',
  );
  for (const command of ['cmd.exe /d /c "ver"', 'cmd /C:"ver"', 'start /b cmd.exe /d /c "ver"', 'findstr /I "version" package.json']) {
    expect(!windowsMutantCheck(command).ok, `teeth: without command-owned slash-switch grammar, benign syntax re-breaks: ${command}`);
  }
  expect(!windowsMutantCheck('cat /b').ok, 'teeth control: generic /b remains an outside path even with the fix present');
  expect(!windowsMutantCheck('cmd /C:C://evil/x').ok, 'teeth control: cmd attached payload still exposes an outside drive path');

  const mut = await loadModule(mutated);
  const mutCheck = (command) => mut.validateHostShellExplicitPaths(command, ws, mut.freezeCanonicalMutationPolicy({ trustedRoots: [ws] }), 'bash');
  expect(!mutCheck('echo hi 2>/dev/null').ok, 'teeth: without the device allowlist, /dev/null redirect re-breaks');
  expect(!mutCheck("sed -n '/a/,/b/p' file.ts").ok, 'teeth: without program-text + address-range exemptions, sed ranges re-break');
  expect(!mutCheck('curl https://x.ai/v1').ok, 'teeth: without the URL exemption, https:// commands re-break');
} catch (error) {
  fail(`guard crashed: ${error?.stack || error}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-shell-pathguard: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-shell-pathguard: all assertions passed');

                                                                           
                                                                       
await import('./check-powershell-subexpression.mjs');
