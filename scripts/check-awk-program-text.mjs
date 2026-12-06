#!/usr/bin/env node
                                                                                 
                                                                              
                                                                          
                                     
  
                                                                                   
                                                        
                                                                              
                                                  

import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-awk-program-text-'));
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
  const pathScopeOut = join(tmp, 'pathScope.mjs');
  const actionApprovalOut = join(tmp, 'actionApproval.mjs');
  await Promise.all([
    build({
      entryPoints: [join(root, 'electron', 'pathScope.ts')],
      outfile: pathScopeOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    }),
    build({
      entryPoints: [join(root, 'electron', 'actionApproval.ts')],
      outfile: actionApprovalOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    }),
  ]);

  const [pathScope, actionApproval] = await Promise.all([
    import(pathToFileURL(pathScopeOut).href),
    import(pathToFileURL(actionApprovalOut).href),
  ]);
  const workspace = join(tmp, 'workspace');
  mkdirSync(workspace, { recursive: true });
  const policy = pathScope.freezeCanonicalMutationPolicy({
    trustedRoots: [workspace],
    protectedRoots: [],
  });
  const inspect = (command) => ({
    candidates: pathScope.explicitHostShellPathCandidates(command, 'bash'),
    paths: pathScope.validateHostShellExplicitPaths(command, workspace, policy, 'bash'),
    risk: actionApproval.classifyActionRisk(
      'bash',
      { command, cwd: workspace },
      { workspaceDir: workspace, allowDirs: [] },
    ),
  });

                                                                                
                                                                            
                                             
  const allowed = [
                                                                            
    String.raw`grep " HB gap=" "$LOG" | awk -F']' '$0 ~ /2026-07-30T2[12]:/' | tail -5`,
    String.raw`awk -F':' '{print $1}' file.txt`,
    String.raw`awk '$0 ~ /^C:\\/ {print}'`,
    String.raw`sed -n '/start/,/end/p' notes.md`,
    String.raw`jq '.a/.b' data.json`,
    String.raw`perl -ne 'print if m{/usr/bin}'`,
                                                                  
    String.raw`awk -F '/' '{print $2}' log.txt`,
    String.raw`awk -F '/etc/x' '{print $2}' log.txt`,
    String.raw`awk -v dir=/etc/hosts '{print dir}' log.txt`,
    String.raw`awk -v 'dir=/etc/hosts' '{print dir}' log.txt`,
    String.raw`awk --assign dir=/etc/hosts '{print}' log.txt`,
    String.raw`awk --field-separator '/usr/local' '{print}' log.txt`,
    String.raw`awk --field-separator=/usr/local '{print}' log.txt`,
    String.raw`gawk -F']' '$0 ~ /2026-07-30T2[12]:/' log.txt`,
                                                                     
    String.raw`perl -lne 'print if m{/usr/bin}'`,
    String.raw`perl -nlE 'say if m{/usr/bin}'`,
    String.raw`perl -F/,/ -lane 'print $F[0]'`,
    String.raw`python -c 'open("/etc/passwd")'`,
    String.raw`python3 -c 'x="/etc/passwd"'`,
    String.raw`py -c 'x="/etc/passwd"'`,
    String.raw`node -e 'require("/etc/passwd")'`,
    String.raw`node --eval 'require("/etc/passwd")'`,
    String.raw`node -p '"/etc/passwd"'`,
  ];
  for (const command of allowed) {
    const result = inspect(command);
    expect(
      result.paths.ok && result.risk.tier !== 'C',
      `program text / option value is not a path: ${command}`,
      result,
    );
  }

                                                                                
                                                                               
                                
  const deniedPaths = [
    String.raw`awk '{print}' C:/Windows/System32/config/SAM`,
    String.raw`sed -i 's/a/b/' /etc/passwd`,
    String.raw`cat /etc/shadow`,
    String.raw`del /q C:\Windows\*`,
                                                                               
    String.raw`awk -F']' '$0 ~ /x/' /etc/shadow`,
    String.raw`awk -v dir=1 '{print}' /etc/shadow`,
    String.raw`awk -F '/' '{print}' /etc/shadow`,
    String.raw`awk -f /tmp/prog.awk report.txt`,
    String.raw`perl -lne 'print' /etc/shadow`,
    String.raw`python -c 'x' /etc/passwd`,
    String.raw`node -e 'x' /etc/shadow`,
    String.raw`jq -f /etc/shadow data.json`,
                                                                              
    String.raw`node /etc/evil.js`,
    String.raw`python3 /etc/evil.py`,
    String.raw`node -e 'x' -- /etc/shadow`,
  ];
  for (const command of deniedPaths) {
    const result = inspect(command);
    expect(
      !result.paths.ok,
      `real path operand remains scope-denied: ${command}`,
      { candidates: result.candidates, paths: result.paths },
    );
  }

  const deniedCommands = [
    String.raw`rm -rf /`,
    String.raw`del /q C:\Windows\*`,
    String.raw`cat /etc/shadow`,
    String.raw`sed -i 's/a/b/' /etc/passwd`,
  ];
  for (const command of deniedCommands) {
    const result = inspect(command);
    expect(
      !result.paths.ok || result.risk.tier === 'C',
      `destructive command remains denied: ${command}`,
      { paths: result.paths, tier: result.risk.tier },
    );
  }

                                                                          
                                               
  const stillDestructive = [
    String.raw`awk -F':' '{print}' file.txt > /etc/passwd`,
    String.raw`awk -v x=1 'BEGIN{}' ; rm -rf /`,
  ];
  for (const command of stillDestructive) {
    const result = inspect(command);
    expect(
      !result.paths.ok || result.risk.tier === 'C',
      `masking does not disarm redirect/destructive analysis: ${command}`,
      { paths: result.paths, tier: result.risk.tier },
    );
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:awk-program-text FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:awk-program-text passed (${checks} checks)`);
