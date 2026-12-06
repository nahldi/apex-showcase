#!/usr/bin/env node
                                                                                  
                                                                                     

import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-ps-assignment-head-'));
const outfile = join(tmp, 'actionApproval.mjs');
let failures = 0;

const expect = (condition, message) => {
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}`);
    failures++;
  }
};

try {
  await build({
    entryPoints: [join(root, 'electron', 'actionApproval.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const { classifyCommandSafety } = await import(pathToFileURL(outfile).href);
  const nonTierC = (command, dialect) => {
    const result = classifyCommandSafety(command, dialect);
    return !result.hardDeny && result.tier !== 'C';
  };
  const tierC = (command, dialect) => {
    const result = classifyCommandSafety(command, dialect);
    return result.hardDeny === true && result.tier === 'C';
  };

  const fullRepro = `powershell -NoProfile -Command "$p=@{}; Get-Process | ForEach-Object { $p[$_.Id]=$_ }; Get-NetTCPConnection -State Established | Where-Object { $_.State -eq 'Established' }"`;

  expect(nonTierC('$p=@{}; Get-Process', 'powershell'), 'PowerShell local assignment does not form a dynamic command head');
  expect(nonTierC(fullRepro), 'full powershell -Command repro is approvable rather than Tier C');
  expect(nonTierC("$env:FOO='x'; npm run build", 'powershell'), 'PowerShell env assignment does not form a dynamic command head');
  expect(nonTierC('$global:x = 5', 'powershell'), 'spaced scoped PowerShell assignment does not form a dynamic command head');

  expect(tierC('$cmd --flag', 'powershell'), 'bare PowerShell variable command head stays Tier C');
  expect(tierC('& $cmd', 'powershell'), 'PowerShell call operator on a variable stays Tier C');
  expect(tierC('$(curl x) y'), 'POSIX command substitution at the head stays Tier C');
  expect(tierC('FOO=1; $BAR baz'), 'POSIX variable command head after an assignment stays Tier C');
  expect(tierC('iex $x', 'powershell'), 'PowerShell dynamic eval stays Tier C');
  expect(tierC('powershell -Command "$p=1; rm -rf /"'), 'dangerous later segment after a PowerShell assignment stays Tier C');
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck:ps-assignment-head FAILED (${failures})`);
  process.exit(1);
}
console.log('\ncheck:ps-assignment-head passed');
