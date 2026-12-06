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

const tmp = mkdtempSync(join(tmpdir(), 'apex-pathscope-'));
try {
  const outfile = join(tmp, 'pathScope.mjs');
  await build({
    entryPoints: [src],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const mod = await import(pathToFileURL(outfile).href);
  const { classifyPathScope, isDestructiveShellCommand, destructiveShellTargets, analyzeShellMutation, pathIsWithin } = mod;

  if (typeof classifyPathScope !== 'function') fail('classifyPathScope not exported');
  if (typeof isDestructiveShellCommand !== 'function') fail('isDestructiveShellCommand not exported');
  if (typeof destructiveShellTargets !== 'function') fail('destructiveShellTargets not exported');
  if (typeof analyzeShellMutation !== 'function') fail('analyzeShellMutation not exported');
  if (typeof pathIsWithin !== 'function') fail('pathIsWithin not exported');

                                                                             
                                           
  const ws = join(tmp, 'proj', 'workspace');
  const sibling = join(tmp, 'proj', 'outside');
  mkdirSync(join(ws, 'src'), { recursive: true });
  mkdirSync(sibling, { recursive: true });

                                                                    
  if (!classifyPathScope(join(ws, 'src', 'index.ts'), ws).inScope) fail('in-workspace file should be in scope');
  else ok('in-workspace file in scope');
  if (!classifyPathScope(join(ws, 'new', 'deep', 'file.txt'), ws).inScope) fail('not-yet-existing in-workspace path should be in scope');
  else ok('not-yet-existing in-workspace path in scope');
  if (!classifyPathScope(ws, ws).inScope) fail('the workspace dir itself should be in scope');
  else ok('workspace dir itself in scope');

                                                                          
                                                                         
                                                                
  if (classifyPathScope(join(sibling, 'x.txt'), ws, { allowTemp: false }).inScope) fail('sibling dir outside workspace should be OUT of scope');
  else ok('sibling dir out of scope');

                                                                             
  if (classifyPathScope(join(ws, '..', 'secret.txt'), ws, { allowTemp: false }).inScope) fail('<ws>/../secret.txt should be OUT of scope');
  else ok('.. traversal out of scope');

                                                                       
  if (!classifyPathScope(join(tmpdir(), 'scratch.txt'), ws).inScope) fail('OS temp dir should be allowed');
  else ok('OS temp dir allowed');
  if (classifyPathScope(join(tmpdir(), 'scratch.txt'), ws, { allowTemp: false }).inScope) fail('allowTemp:false should gate the temp dir');
  else ok('allowTemp:false gates temp');

                                             
  if (!classifyPathScope(join(sibling, 'y.txt'), ws, { allowDirs: [sibling] }).inScope) fail('allowDirs dir should be in scope');
  else ok('approved allowDirs dir in scope');

                                               
  if (classifyPathScope('', ws).inScope) fail('empty path should be OUT (fail closed)');
  else ok('empty path fails closed');
  if (classifyPathScope('foo\0bar', ws).inScope) fail('NUL-byte path should be OUT (fail closed)');
  else ok('NUL-byte path fails closed');
  const bogusRoot = process.platform === 'win32' ? '\\\\?\\Q:\\no-such-drive\\x' : '/\0bad';
  if (classifyPathScope(bogusRoot, ws).inScope) fail('bogus-root path should be OUT (fail closed)');
  else ok('bogus-root path fails closed');

                            
  if (!pathIsWithin(join(ws, 'a', 'b.txt'), ws)) fail('pathIsWithin should accept a descendant');
  else ok('pathIsWithin descendant true');
  if (pathIsWithin(sibling, ws)) fail('pathIsWithin should reject a sibling');
  else ok('pathIsWithin sibling false');

                                            
  if (!isDestructiveShellCommand('rm -rf /x')) fail("isDestructiveShellCommand('rm -rf /x') should be true");
  else ok('rm -rf detected as destructive');
  if (isDestructiveShellCommand('ls')) fail("isDestructiveShellCommand('ls') should be false");
  else ok('ls not destructive');
  if (!isDestructiveShellCommand('del /s /q C:\\stuff')) fail('del should be destructive');
  else ok('del detected');
  if (!isDestructiveShellCommand('echo hi > out.txt')) fail('> truncation should be destructive');
  else ok('> truncation detected');
  if (isDestructiveShellCommand('echo hi >> log.txt')) fail('>> append should NOT be destructive');
  else ok('>> append not destructive');
  if (isDestructiveShellCommand('git rm --cached file')) fail('git rm (subcommand) should NOT match the rm head');
  else ok('git rm not matched as head command');
  if (!isDestructiveShellCommand('npm test && rm -rf dist')) fail('rm after && should be detected');
  else ok('rm after && detected');

                                                                            
                                                                               
  const t1 = destructiveShellTargets('rm -rf dist build');
  if (!(t1.includes('dist') && t1.includes('build'))) fail('rm targets should be extracted: ' + JSON.stringify(t1));
  else ok('rm targets extracted');
  const a2 = analyzeShellMutation('rm -rf $DIR');
  if (!(a2.destructive && a2.ambiguous && a2.targets.length === 0)) fail('rm $DIR should be destructive + ambiguous: ' + JSON.stringify(a2));
  else ok('variable target flagged ambiguous (caller fails closed)');
  const a3 = analyzeShellMutation('node x.js > /dev/null');
  if (a3.destructive || a3.ambiguous || a3.targets.length !== 0) fail('> /dev/null should be inert: ' + JSON.stringify(a3));
  else ok('> /dev/null inert (no nag)');
  const a4 = analyzeShellMutation('rm -rf build/*');
  if (!(a4.destructive && !a4.ambiguous && a4.targets.includes('build/'))) fail('glob should keep its static dir part: ' + JSON.stringify(a4));
  else ok('glob resolves to its static dir part');
  const a5 = analyzeShellMutation('rm /x');
  if (!(a5.destructive && a5.targets.includes('/x'))) fail('rm /x target should be extracted (not a cmd.exe flag): ' + JSON.stringify(a5));
  else ok('rm /x extracts the root path target');
  const a6 = analyzeShellMutation('del /s /q C:\\stuff');
  if (!(a6.destructive && a6.targets.includes('C:\\stuff') && !a6.targets.some((t) => t === '/s' || t === '/q'))) fail('del /s /q flags should be skipped: ' + JSON.stringify(a6));
  else ok('del /s /q flags skipped, target kept');

                                                                      
                                                                               
                                                                               
                                                                              
                                                                       
                                                                        
                                                                        
  const mainSrc = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const skipRe = /const scopeHit = \(permissionMode === 'plan' \|\| permissionMode === 'bypassPermissions' \|\| permissionMode === 'dontAsk'\)\s*\?\s*null\s*:\s*classifyMutationScope\(name, input, sessionId\);/;
  const skipMatch = mainSrc.match(skipRe);
  if (!skipMatch) fail('runToolInner must skip classifyMutationScope for plan AND bypassPermissions AND dontAsk (zero-prompt contract)');
  else ok('bypass/dontAsk/plan skip the scope gate (no prompt possible)');
  if (skipMatch) {
    const cond = skipMatch[0].slice(0, skipMatch[0].indexOf('?'));
                                                                        
                                                                            
    if (/'default'|'auto'|acceptEdits/.test(cond)) fail('default/auto/acceptEdits must NOT skip the scope gate: ' + cond);
    else ok('default/auto/acceptEdits still classify (forced approval unchanged)');
  }
  if (!mainSrc.includes('const scopeDecision = await requestScopeApproval(name, input, scopeHit, sessionId);')) fail('the forced-approval call must pass sessionId for session-scoped approval metadata');
  else ok('requestScopeApproval call site intact for interactive modes');
                                                                               
                                                                             
  const rsaStart = mainSrc.indexOf('async function requestScopeApproval');
  const rsaBody = rsaStart >= 0 ? mainSrc.slice(rsaStart, mainSrc.indexOf('\n}\n', rsaStart)) : '';
  if (!(rsaStart >= 0 && rsaBody.includes('pendingPermissions.set'))) fail('requestScopeApproval must still register a real pending approval prompt');
  else ok('requestScopeApproval still registers a real prompt');
  if (/bypassPermissions|dontAsk|acceptEdits/.test(rsaBody) || /^\s*return 'allow';/m.test(rsaBody)) fail('requestScopeApproval must not consult permissionMode or unconditionally auto-allow (mode skip lives at the call site only)');
  else ok('requestScopeApproval has no mode-based auto-allow inside');

  if (failures) {
    console.error('\ncheck:path-scope FAILED (' + failures + ')');
    process.exit(1);
  }
  console.log('check:path-scope OK - workspace path-scope classifier is fail-closed');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
