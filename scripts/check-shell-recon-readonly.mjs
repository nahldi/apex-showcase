#!/usr/bin/env node
                                                                        
                                                                           
                                                               
                                                                    






import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-shell-recon-readonly-'));

let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);
const expect = (condition, message) => condition ? ok(message) : fail(message);

try {
  const outfile = join(tmp, 'pathScope.bundle.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'pathScope.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const { analyzeShellMutation } = await import(pathToFileURL(outfile).href);
  expect(typeof analyzeShellMutation === 'function', 'real analyzeShellMutation export loads');

  const recon = String.raw`grep -rn "cache_control\|ephemeral" electron/streamWorker.ts src/lib/*.ts 2>/dev/null | head -20; echo "=== cache_control -> ephemeral ===" && grep -rn "cache_control\|ephemeral" electron/main.ts 2>/dev/null | head -20`;
  const reconResult = analyzeShellMutation(recon);
  expect(
    reconResult.destructive === false
      && reconResult.ambiguous === false
      && reconResult.targets.length === 0,
    `read-only recon stays non-destructive (got ${JSON.stringify(reconResult)})`,
  );

  const readOnly = [
    String.raw`grep "a|b" f`,
    String.raw`rg "a|b" src/*.ts 2>/dev/null | head -20`,
    String.raw`rg 'a;b&c|d' src/*.ts 2>&1 | tail -20`,
    String.raw`cat package.json | head -20`,
    String.raw`sed -n "1,20p" electron/pathScope.ts`,
    String.raw`awk "/a|b/ {print}" f`,
    String.raw`ls src/*.ts`,
    String.raw`find src -name "*.ts"`,
  ];
  for (const command of readOnly) {
    const result = analyzeShellMutation(command);
    expect(
      result.destructive === false && result.ambiguous === false && result.targets.length === 0,
      `read-only command stays non-destructive: ${command} (got ${JSON.stringify(result)})`,
    );
  }

  const destructive = [
    { command: String.raw`rm -rf /`, targets: ['/'] },
    { command: String.raw`rm -rf ~`, targets: ['~'] },
    { command: String.raw`rm -rf /*`, targets: ['/'] },
    { command: String.raw`echo pwned > /`, targets: ['/'] },
    { command: String.raw`: > /etc/passwd`, targets: ['/etc/passwd'] },
    { command: String.raw`echo x > C:\Windows\System32\drivers\etc\hosts`, targets: [String.raw`C:\Windows\System32\drivers\etc\hosts`] },
    { command: String.raw`del /q C:\*`, targets: ['C:\\'] },
    { command: String.raw`mv important /`, targets: ['important', '/'] },
    { command: String.raw`shred -u /home/x`, targets: ['/home/x'] },
    { command: String.raw`echo x > C:\Users\you\other\f.txt`, targets: [String.raw`C:\Users\you\other\f.txt`] },
    { command: String.raw`X=1 rm -rf /`, targets: ['/'] },
    { command: String.raw`timeout 5 rm -rf /`, targets: ['/'] },
    { command: String.raw`rm -rf "a|b"`, targets: ['a|b'] },
  ];
  for (const { command, targets } of destructive) {
    const result = analyzeShellMutation(command);
    expect(result.destructive === true, `destructive command is detected: ${command}`);
    for (const target of targets) {
      expect(result.targets.includes(target), `real target ${JSON.stringify(target)} retained for: ${command} (got ${JSON.stringify(result.targets)})`);
    }
  }

  if (failures) {
    console.error(`check-shell-recon-readonly: ${failures} failure(s)`);
    process.exitCode = 1;
  } else {
    console.log('check-shell-recon-readonly: PASS');
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
