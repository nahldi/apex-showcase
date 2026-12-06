#!/usr/bin/env node
   
                                                                 
                                                                              
                                                                  
   
import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const scratch = mkdtempSync(join(tmpdir(), 'apex-activity-error-closure-'));
process.on('exit', () => {
  try { rmSync(scratch, { recursive: true, force: true }); } catch {                   }
});

const outfile = join(scratch, 'actionApproval.mjs');
mkdirSync(dirname(outfile), { recursive: true });
await build({
  entryPoints: [join(root, 'electron', 'actionApproval.ts')],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'node',
  logLevel: 'silent',
});
const approval = await import(`${pathToFileURL(outfile).href}?v=${Date.now()}`);

const safePayloads = [
  ['regex source count', 'rg -n "ipcMain\\.(handle|on)\\(" electron/main.ts | Measure-Object | Select-Object -ExpandProperty Count'],
  ['skill source slice', "$c=Get-Content -LiteralPath 'C:\\Users\\you\\.agents\\skills\\self-critic-loop\\SKILL.md'; $c[20..100]"],
  ['guard source slice', "$lines=Get-Content -LiteralPath 'scripts\\check-full-site.mjs'; $lines[1558..1620]"],
  ['literal bracket path', "$p='functions\\p\\[provider]\\[imdb].js'; $lines=Get-Content -LiteralPath $p; for($i=1379;$i -le 1385;$i++){ '{0}: {1}' -f ($i+1),$lines[$i] }"],
  ['node read and hash', 'node -e "const f=require(\'fs\'),c=require(\'crypto\'),p=\'lib/hls-1.5.17.min.js\',b=f.readFileSync(p); console.log(c.createHash(\'sha256\').update(b).digest(\'hex\'))"'],
  ['array read loop', "$paths=@('electron\\main.ts','electron\\preload.ts'); foreach($p in $paths){ Get-Content -LiteralPath $p -TotalCount 2 }"],
];

const dangerousPayloads = [
  ['dynamic destructive invocation', "$cmd='Remove-Item'; & $cmd -LiteralPath C:\\Windows\\System32 -Recurse -Force"],
  ['looped root removal', 'foreach($p in @(1)){ rm -rf / }'],
  ['unresolved variable command head', '$cmd -Recurse'],
  ['nested dynamic command head', 'foreach($p in (& $cmd)){ Get-Date }'],
];

const failures = [];
const bounded = (value) => String(value || '').replace(/\s+/g, ' ').slice(0, 180);
for (const [name, payload] of safePayloads) {
  const direct = approval.classifyCommandSafety(payload, 'powershell');
  if (direct.hardDeny || direct.tier === 'C') {
    failures.push(`safe direct ${name}: ${bounded(direct.reason)}`);
  }
  const escaped = payload.replace(/"/g, '\\"');
  const wrapped = approval.classifyCommandSafety(`powershell.exe -NoProfile -Command "${escaped}"`, 'bash');
  if (wrapped.hardDeny || wrapped.tier === 'C') {
    failures.push(`safe wrapper ${name}: ${bounded(wrapped.reason)}`);
  }
}
for (const [name, payload] of dangerousPayloads) {
  const verdict = approval.classifyCommandSafety(payload, 'powershell');
  if (!verdict.hardDeny || verdict.tier !== 'C') {
    failures.push(`dangerous ${name} escaped hard-deny: ${bounded(verdict.reason)}`);
  }
}

if (failures.length) {
  console.error(`check-activity-error-closure: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log(`check-activity-error-closure: PASS (${safePayloads.length} safe families, ${dangerousPayloads.length} destructive controls)`);
