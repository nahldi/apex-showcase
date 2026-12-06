#!/usr/bin/env node
                                                                    
  
                                                                               
                                                                                 
                                                                              
                                                                                
                                                                              
                                                                                
                                                                       
  
                  
                                                                 
                                                                           
                                                                         

import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const source = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
const policyPath = join(root, 'electron', 'browserPermissionPolicy.ts');
const policy = readFileSync(policyPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

const setupAt = source.indexOf('function setupBrowserPermissions(partition = BROWSER_PARTITION)');
const setupEnd = setupAt >= 0 ? source.indexOf('\n}', setupAt) : -1;
const setup = setupAt >= 0 && setupEnd > setupAt ? source.slice(setupAt, setupEnd + 2) : '';
expect(setup.length > 0, 'the browser permission setup could be located',
  'setupBrowserPermissions could not be located; this guard is aimed at nothing');

                                                                               
expect(!/if \(!PROMPTED_PERMISSIONS\.has\(permission\)\) \{ callback\(true\); return; \}/.test(source),
  'an unlisted permission is no longer auto-granted',
  'FAIL-OPEN RESTORED: any permission absent from the prompt list is granted without asking');
expect(/if \(!rule\) return denyResult\('missing_rule'\);/.test(policy),
  'an unlisted permission is denied by the typed policy table',
  'the typed policy has no fail-closed missing-rule branch');

                                                                                
const autoAt = policy.indexOf('const AUTO_ALLOWED = [');
const autoEnd = autoAt >= 0 ? policy.indexOf('] as const;', autoAt) : -1;
const autoBlock = autoAt >= 0 && autoEnd > autoAt ? policy.slice(autoAt, autoEnd) : '';
expect(autoBlock.length > 0, 'the auto-allow set exists', 'no explicit auto-allow set: the policy has no closed default');
const autoNames = [...autoBlock.matchAll(/'([^']+)'/g)].map((m) => m[1]);
expect(autoNames.length > 0 && autoNames.length <= 4,
  `the auto-allow set is small (${autoNames.length}: ${autoNames.join(', ')})`,
  `the auto-allow set has grown to ${autoNames.length} entries; it is meant to be the minimum ordinary browsing needs`);
for (const dangerous of [
  'media', 'geolocation', 'display-capture', 'clipboard-read', 'hid', 'serial', 'usb',
  'notifications', 'idle-detection', 'window-management', 'storage-access', 'openExternal',
]) {
  expect(!autoNames.includes(dangerous),
    `${dangerous} is not silently auto-granted`,
    `${dangerous} was moved into the auto-allow set and is now granted with no prompt`);
}

                                                                                
const promptAt = policy.indexOf('const PROMPTED = [');
const promptEnd = promptAt >= 0 ? policy.indexOf('] as const;', promptAt) : -1;
const promptBlock = promptAt >= 0 && promptEnd > promptAt ? policy.slice(promptAt, promptEnd) : '';
for (const name of ['display-capture', 'idle-detection', 'window-management', 'storage-access']) {
  expect(promptBlock.includes(`'${name}'`),
    `${name} is classified rather than silently granted`,
    `${name} is unclassified again, so it falls through to the default`);
}

                                                                                
expect(/sess\.setPermissionRequestHandler\(/.test(setup),
  'the async permission request handler is installed');
expect(/sess\.setPermissionCheckHandler\(/.test(setup),
  'the synchronous permission CHECK handler is installed',
  'no check handler: Electron answers synchronous permission questions on its own default, bypassing this policy');
{
  expect(/if \(evaluation\.decision === 'deny'\) return false;/.test(policy), 'the check handler has a deny path');
  expect(/if \(!rule\) return denyResult\('missing_rule'\);/.test(policy),
    'the check handler denies unrecognised permissions',
    'the check handler does not deny unrecognised permissions');
  expect(/return options\.readRememberedDecision\(permissionDecisionKey\(input\)\) === 'allow';/.test(policy),
    'the check handler answers only from a remembered per-origin decision',
    'the check handler grants without a remembered operator decision');
}

                                                                                
const validate = (mainSrc, policySrc) => {
  const s = mainSrc.indexOf('function setupBrowserPermissions(partition = BROWSER_PARTITION)');
  const e = s >= 0 ? mainSrc.indexOf('\n}', s) : -1;
  const block = s >= 0 && e > s ? mainSrc.slice(s, e + 2) : '';
  if (!/sess\.setPermissionCheckHandler\(/.test(block)) throw new Error('no check handler');
  if (!/if \(!rule\) return denyResult\('missing_rule'\);/.test(policySrc)) throw new Error('no closed default');
  const a = policySrc.indexOf('const AUTO_ALLOWED = [');
  const ae = a >= 0 ? policySrc.indexOf('] as const;', a) : -1;
  const names = a >= 0 && ae > a ? [...policySrc.slice(a, ae).matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  if (names.includes('display-capture') || names.includes('media')) throw new Error('dangerous auto-allow');
};
const mutations = [
  ['fail-open default restored', (m, p) => [m, p.replace("if (!rule) return denyResult('missing_rule');", "if (!rule) return { decision: 'allow', reason: 'missing_rule', rule: null };")]],
  ['check handler removed', (m, p) => [m.replace('sess.setPermissionCheckHandler(', 'const _removed = (('), p]],
  ['screen capture moved into auto-allow', (m, p) => [m, p.replace("const AUTO_ALLOWED = ['fullscreen',", "const AUTO_ALLOWED = ['display-capture', 'fullscreen',")]],
];
for (const [name, mutate] of mutations) {
  let rejected = false;
  try {
    const [mutatedMain, mutatedPolicy] = mutate(source, policy);
    validate(mutatedMain, mutatedPolicy);
  } catch { rejected = true; }
  expect(rejected, `mutation tooth bites: ${name}`, `mutation tooth did NOT bite: ${name}`);
}

if (failures) {
  console.error(`check-browser-permission-policy: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-browser-permission-policy: PASS (${relative(root, mainPath)})`);
