#!/usr/bin/env node
                                                                       
                                                                                 
                                                                               
                                                                        

import { build } from 'esbuild';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = join(root, 'electron', 'actionApproval.ts');
const source = readFileSync(sourcePath, 'utf8');
const tmp = mkdtempSync(join(tmpdir(), 'apex-powershell-subexpression-'));
let failures = 0;

const ok = (message) => console.log(`  ok: ${message}`);
const fail = (message) => { console.error(`FAIL: ${message}`); failures++; };

async function bundleImport(contents, label) {
  const outfile = join(tmp, `${label}.mjs`);
  await build({
    stdin: { contents, resolveDir: join(root, 'electron'), sourcefile: 'actionApproval.ts', loader: 'ts' },
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  return import(`${pathToFileURL(outfile).href}?v=${Date.now()}-${Math.random()}`);
}

function runCorpus(mod, quiet = false) {
  const local = [];
  const expect = (condition, message) => {
    if (!condition) local.push(message);
    else if (!quiet) ok(message);
  };
  const safety = (command) => mod.classifyCommandSafety(command);
  const workspaceDir = process.platform === 'win32' ? 'C:\\Users\\tester\\workspace' : '/home/tester/workspace';
  const homeDir = process.platform === 'win32' ? 'C:\\Users\\tester' : '/home/tester';
  const risk = (command) => mod.classifyActionRisk('bash', { command, cwd: workspaceDir }, {
    workspaceDir,
    allowDirs: [],
    homeDir,
  });

  const benign = safety('powershell -NoProfile -Command "$(Get-Date)"');
  expect(benign.hardDeny === false && benign.tier === 'B', 'benign PowerShell head-position $(Get-Date) -> Tier B');
  expect(risk('powershell -NoProfile -Command "$(Get-Date)"').tier === 'B', 'full approval path keeps benign PowerShell $(Get-Date) approvable');
  const benignPwsh = safety('pwsh -c "$(Resolve-Path .)"');
  expect(benignPwsh.hardDeny === false && benignPwsh.tier === 'B', 'benign pwsh $(Resolve-Path .) -> Tier B');

  const dotInvocationCases = [
    'powershell -Command ". $(Get-Command whoami)"',
    'powershell -Command ".    $(Get-Command whoami)"',
    'powershell -Command ".\u00a0$(Get-Command whoami)"',
    'powershell -Command ". <#gap#> $(Get-Command whoami)"',
    'powershell -Command "; . $(Get-Command whoami)"',
    'powershell -Command "Write-Host ready; . $(Get-Command whoami)"',
    'powershell -Command "Write-Host ready\n. $(Get-Command whoami)"',
    'powershell -Command "if ($true) { . $(Get-Command whoami) }"',
    "powershell -Command '. \"$(Get-Command whoami)\"'",
    "powershell -Command '. ($(Get-Command whoami))'",
    "powershell -Command 'Write-Host (. $(Get-Command whoami))'",
  ];
  for (const command of dotInvocationCases) {
    const classified = safety(command);
    expect(classified.hardDeny === true && classified.tier === 'C', `PowerShell command-head dot invocation remains Tier C: ${JSON.stringify(command)}`);
    expect(risk(command).tier === 'C', `full approval path keeps PowerShell command-head dot invocation Tier C: ${JSON.stringify(command)}`);
  }

  const punctuationDataCases = [
    'powershell -Command \'Write-Host ".$(Get-Date)"\'',
    'powershell -Command \'Write-Host ". $(Get-Date)"\'',
    "powershell -Command 'Write-Host . $(Get-Date)'",
    "powershell -Command './script'",
    "powershell -Command '../path'",
    "powershell -Command '1.$x'",
    "powershell -Command '1.25.$x'",
    "powershell -Command '. ./script $(Get-Date)'",
    "powershell -Command '. \"static.ps1\" $(Get-Date)'",
  ];
  for (const command of punctuationDataCases) {
    const classified = safety(command);
    expect(classified.hardDeny === false && classified.tier === 'B', `ordinary PowerShell punctuation is not a dynamic invocation: ${JSON.stringify(command)}`);
    expect(risk(command).tier === 'B', `full approval path keeps ordinary PowerShell punctuation approvable: ${JSON.stringify(command)}`);
  }

  const callOperator = safety('powershell -Command "&$(Get-Date)"');
  expect(callOperator.hardDeny === true && callOperator.tier === 'C', 'PowerShell call operator &$(...) remains Tier C');
  expect(risk('powershell -Command "&$(Get-Date)"').tier === 'C', 'full approval path keeps PowerShell &$(...) Tier C');
  const destructive = safety('powershell -Command "$(rm -rf /)"');
  expect(destructive.hardDeny === true && destructive.tier === 'C', 'catastrophic command inside PowerShell $(...) remains Tier C');
  expect(risk('powershell -Command "$(rm -rf /)"').tier === 'C', 'full approval path keeps catastrophic PowerShell $(rm ...) Tier C');
  const deleteTarget = process.platform === 'win32' ? 'C:\\Windows' : '/etc';
  const deleteRisk = risk(`powershell -Command "$(Remove-Item ${deleteTarget} -Recurse -Force)"`);
  expect(
    deleteRisk.tier === 'C' && deleteRisk.reasons.some((reason) => /interpreter payload:.*(?:system|delete-family)/i.test(reason)),
    'PowerShell delete subexpression is recursively path-classified and remains Tier C',
  );

  const posixHead = safety('$(printf rm) -rf /');
  expect(posixHead.hardDeny === true && posixHead.tier === 'C', 'POSIX dynamic substitution head remains Tier C');
  expect(risk('$(printf rm) -rf /').tier === 'C', 'full approval path keeps POSIX dynamic substitution head Tier C');
  const psBackticks = safety('powershell -Command "`Get-Date`"');
  expect(psBackticks.hardDeny === true && psBackticks.tier === 'C', 'PowerShell backtick span remains conservatively Tier C');
  const unterminated = safety('powershell -Command "$(Get-Date"');
  expect(unterminated.hardDeny === true && unterminated.tier === 'C', 'unterminated PowerShell subexpression fails closed');
  return local;
}

try {
  const real = await bundleImport(source, 'real');
  for (const message of runCorpus(real)) fail(message);

                                                                                
                                                                                 
  if (failures === 0) {
    const relaxed = /sp\.headPosition\s*\r?\n\s*&& !\(psDialect && sp\.kind === 'dollar' && !sp\.afterCallOperator && !sp\.afterDotInvocation\)/;
    const mutated = source.replace(relaxed, 'sp.headPosition');
    if (mutated === source) {
      fail('negative-test dialect exception anchor is missing');
    } else {
      const negative = await bundleImport(mutated, 'negative');
      const caught = runCorpus(negative, true);
      if (caught.length === 0) fail('negative mutation was not detected');
      else ok(`negative mutation detected (${caught.length} corpus failure${caught.length === 1 ? '' : 's'})`);
    }

                                                                              
                                                                             
                                                                                 
    const dotDeny = /\s*if \(psDialect && substitutions\.some\(\(sp\) => sp\.kind === 'dollar' && sp\.afterDotInvocation\)\) \{\r?\n\s*return \{ hardDeny: true, tier: 'C', reason: 'PowerShell dot-source operator executes a dynamic substitution result' \};\r?\n\s*\}/;
    const dotMutated = source.replace(dotDeny, '');
    if (dotMutated === source) {
      fail('negative-test dot-source deny anchor is missing');
    } else {
      const negativeDot = await bundleImport(dotMutated, 'negative-dot');
      const caught = runCorpus(negativeDot, true);
      if (caught.length === 0) fail('dot-source negative mutation was not detected');
      else ok(`dot-source negative mutation detected (${caught.length} corpus failure${caught.length === 1 ? '' : 's'})`);
    }
  }
} catch (error) {
  fail(error instanceof Error ? error.stack || error.message : String(error));
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck:powershell-subexpression FAILED (${failures})`);
  process.exit(1);
}
console.log('\ncheck:powershell-subexpression passed');
