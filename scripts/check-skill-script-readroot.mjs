#!/usr/bin/env node
                                                                             
                                                                            
         
  
                                                                               
                                                                 
                                                                              
                                                                
  
                                                          
                                                                                        
                                                                                    
                                                                              
                                                                              
                                                                                   
  
                                                                                    

import { build } from 'esbuild';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, symlinkSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'apex-skill-script-readroot-')));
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
    build({ entryPoints: [join(root, 'electron', 'pathScope.ts')], outfile: pathScopeOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
    build({ entryPoints: [join(root, 'electron', 'actionApproval.ts')], outfile: actionApprovalOut, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' }),
  ]);
  const [pathScope, actionApproval] = await Promise.all([
    import(pathToFileURL(pathScopeOut).href),
    import(pathToFileURL(actionApprovalOut).href),
  ]);

  const workspace = join(tmp, 'workspace');
  const skills = join(tmp, 'skills');
  const scripts = join(skills, 'swarm', 'scripts');
  const outside = join(tmp, 'outside');
  for (const dir of [workspace, scripts, outside]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(skills, 'SKILL.md'), '# fixture\n');
  for (const f of ['package.sh', 'gen_nonce.sh', 'strip_injection.py', 'tool.mjs', 'notes.txt']) {
    writeFileSync(join(scripts, f), '# fixture\n');
  }
  writeFileSync(join(outside, 'evil.sh'), '# fixture\n');

  const SH = join(scripts, 'package.sh');
  const PY = join(scripts, 'strip_injection.py');
  const MJS = join(scripts, 'tool.mjs');
  const TXT = join(scripts, 'notes.txt');

  const policy = pathScope.freezeCanonicalMutationPolicy({
    trustedRoots: [workspace],
    protectedRoots: [],
    skillsRoots: [skills],
  });
  const paths = (command, shellKind = 'bash') =>
    pathScope.validateHostShellExplicitPaths(command, workspace, policy, shellKind);
  const risk = (command) =>
    actionApproval.classifyActionRisk('bash', { command, cwd: workspace }, { workspaceDir: workspace, allowDirs: [] });

                                                                                
                                                                               
                                                                                
  for (const [name, command] of [
    ['bash <skill>/scripts/x.sh', `bash "${SH}"`],
    ['sh <skill>/scripts/x.sh', `sh "${SH}"`],
    ['dash <skill>/scripts/x.sh', `dash "${SH}"`],
    ['zsh <skill>/scripts/x.sh', `zsh "${SH}"`],
    ['ksh <skill>/scripts/x.sh', `ksh "${SH}"`],
    ['bash -e <script> with args', `bash -e "${SH}" --out "${workspace}"`],
    ['bash -eux <script>', `bash -eux "${SH}"`],
    ['bash -- <script>', `bash -- "${SH}"`],
    ['bash.exe <script>', `bash.exe "${SH}"`],
    ['second skill script', `bash "${join(scripts, 'gen_nonce.sh')}"`],
  ]) {
    const result = paths(command);
    expect(result.ok, `SSR-1 ${name} is allowed`, result);
  }
                                                 
  for (const [name, command] of [
    ['python <script>.py', `python "${PY}"`],
    ['node <script>.mjs', `node "${MJS}"`],
  ]) {
    const result = paths(command);
    expect(result.ok, `SSR-1 ${name} still allowed (parity partner)`, result);
  }

                                                                                
                                                                           
                                                                          
                                                                                
  for (const [name, command] of [
    ['bash -c with a skills path payload', `bash -c "cat ${SH}"`],
    ['sh -c with a skills path payload', `sh -c "rm -rf ${skills}"`],
    ['bash -s (stdin source)', `bash -s "${SH}"`],
    ['bash -o pipefail (value-taking flag)', `bash -o pipefail "${SH}"`],
    ['bash -O extglob (value-taking flag)', `bash -O extglob "${SH}"`],
    ['bash --rcfile <skills path>', `bash --rcfile "${SH}" -i`],
    ['bash --init-file <skills path>', `bash --init-file "${SH}"`],
    ['bash +O (plus-flag)', `bash +O extglob "${SH}"`],
    ['bash on a non-script extension', `bash "${TXT}"`],
    ['bash -- on a non-script extension', `bash -- "${TXT}"`],
    ['bash with the script in a LATER operand', `bash -e "${TXT}" "${SH}"`],
  ]) {
    const result = paths(command);
    expect(!result.ok, `SSR-2 ${name} stays denied`, result);
  }

                                                                                
                                                                      
                                                                                
  for (const [name, command] of [
    ['bash on a script outside every skills root', `bash "${join(outside, 'evil.sh')}"`],
    ['sh on a script outside every skills root', `sh "${join(outside, 'evil.sh')}"`],
    ['bash on a traversal out of the skills root', `bash "${join(scripts, '..', '..', '..', 'outside', 'evil.sh')}"`],
  ]) {
    const result = paths(command);
    expect(!result.ok, `SSR-3 ${name} stays denied`, result);
  }
                                                                       
  {
    const bare = pathScope.freezeCanonicalMutationPolicy({ trustedRoots: [workspace], protectedRoots: [], skillsRoots: [] });
    const result = pathScope.validateHostShellExplicitPaths(`bash "${SH}"`, workspace, bare, 'bash');
    expect(!result.ok, 'SSR-3 no skills root configured -> the same command is denied', result);
  }

                                                                                
                                                                                  
                                                                                
  for (const [name, command] of [
    ['redirect over a skill script', `echo pwned > "${SH}"`],
    ['append to a skill script', `echo pwned >> "${SH}"`],
    ['heredoc into the skills root', `cat > "${join(scripts, 'owned.sh')}" <<'EOF'\nx\nEOF`],
    ['rm the skills root', `rm -rf "${skills}"`],
    ['rm one skill script', `rm -f "${SH}"`],
    ['chmod a skill script', `chmod 777 "${SH}"`],
    ['mv over a skill script', `mv "${join(workspace, 'x')}" "${SH}"`],
    ['cp into the skills root', `cp "${join(workspace, 'x')}" "${join(scripts, 'dropped.sh')}"`],
    ['bash -c redirecting into the skills root', `bash -c "echo pwned > ${SH}"`],
    ['tee into a skill script', `echo pwned | tee "${SH}"`],
  ]) {
    const result = paths(command);
    expect(!result.ok, `SSR-4 ${name} stays denied`, result);
  }
  const directMutation = pathScope.resolveCanonicalMutationTarget(SH, policy);
  expect(!directMutation.ok, 'SSR-4 a skill script is never a direct mutation target', directMutation);
  const dirMutation = pathScope.resolveCanonicalMutationTarget(join(scripts, 'new.sh'), policy);
  expect(!dirMutation.ok, 'SSR-4 a NEW file in the skills root is never a mutation target', dirMutation);
                                                                         
  expect(risk(`bash "${SH}"`).tier !== undefined, 'SSR-4 executing a skill script still gets a risk tier', risk(`bash "${SH}"`));

                                                                                
                                                                         
                                                                                
  {
    const linkDir = join(skills, 'linked');
    let linked = false;
    try {
      symlinkSync(outside, linkDir, 'junction');
      linked = true;
    } catch {
      try { symlinkSync(outside, linkDir, 'dir'); linked = true; } catch { linked = false; }
    }
    if (linked) {
      const result = paths(`bash "${join(linkDir, 'evil.sh')}"`);
      expect(!result.ok, 'SSR-5 a junction/symlink escaping the skills root is denied', result);
    } else {
                                                                          
      console.error('FAIL: SSR-5 could not create a directory link to test escape');
      checks++;
      failures++;
    }

    const fileLink = join(scripts, 'escape.sh');
    let fileLinked = false;
    try { symlinkSync(join(outside, 'evil.sh'), fileLink, 'file'); fileLinked = true; } catch { fileLinked = false; }
    if (fileLinked) {
      const result = paths(`bash "${fileLink}"`);
      expect(!result.ok, 'SSR-5 a FILE symlink escaping the skills root is denied', result);
    } else {
      console.log('  note: file symlink unavailable (unprivileged Windows); junction case covers escape');
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:skill-script-readroot FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:skill-script-readroot passed (${checks} checks)`);
