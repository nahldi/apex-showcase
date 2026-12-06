#!/usr/bin/env node
                                                                       
                                                                               
                                                                                
                                                                                   
                                                                               
                                                                                  
                                                                                        
                                                                                        
                                                                                  
                                                                       
                                                                                

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-ghoauth-'));
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

                                                    
let fetchCalls = 0;
globalThis.fetch = async () => {
  fetchCalls++;
  throw new Error('network disabled in guard');
};

async function load(tag) {
                                                                
  const stub = join(tmp, 'electron-stub.mjs');
  writeFileSync(stub, [
    'export const safeStorage = {',
    '  isEncryptionAvailable: () => false,',
    '  encryptString: (s) => Buffer.from(s),',
    '  decryptString: (b) => b.toString(),',
    '};',
    'export const app = { getPath: () => process.cwd() };',
    'export default { safeStorage, app };',
  ].join('\n'));
  const outfile = join(tmp, `mod-${tag}.mjs`);
  await build({
    entryPoints: [join(root, 'electron', 'githubAccounts.ts')],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
    alias: { electron: stub },
  });
                                                                                
  return import(pathToFileURL(outfile).href);
}

try {
                                                                   
  delete process.env.GITHUB_OAUTH_CLIENT_ID;
  const mod = await load('placeholder');
                                                                             
                                                                           
                                                                                
                                                                      
  const configuredByDefault = mod.githubOAuthConfigured() === true;

  for (const name of ['startGithubDeviceFlow', 'pollGithubDeviceToken', 'githubOAuthConfigured']) {
    typeof mod[name] === 'function'
      ? ok(`GH-01 ${name} is an exported function`)
      : fail(`GH-01 ${name} missing or not a function`);
  }
  (typeof mod.GITHUB_OAUTH_CLIENT_ID === 'string' && mod.GITHUB_OAUTH_CLIENT_ID.length > 0)
    ? ok('GH-01 GITHUB_OAUTH_CLIENT_ID is an exported non-empty string')
    : fail('GH-01 GITHUB_OAUTH_CLIENT_ID missing or empty');

  if (!configuredByDefault) {
                                                                                            
    ok('GH-02a githubOAuthConfigured() is false with the placeholder');
    const start = await mod.startGithubDeviceFlow();
    (start && start.ok === false && typeof start.error === 'string')
      ? ok('GH-02b startGithubDeviceFlow refuses when unconfigured (no throw)')
      : fail('GH-02b startGithubDeviceFlow should return ok:false when unconfigured');
  } else {
                                                                               
                                                                                
    ok('GH-02 real client id shipped: githubOAuthConfigured() is true by default');
  }

                                                                  
  process.env.GITHUB_OAUTH_CLIENT_ID = 'Iv1.guardtestclientid';
  const mod2 = await load('env');
  mod2.githubOAuthConfigured() === true
    ? ok('GH-03 githubOAuthConfigured() is true when GITHUB_OAUTH_CLIENT_ID env is set')
    : fail('GH-03 githubOAuthConfigured() should be true with env client id');
  mod2.GITHUB_OAUTH_CLIENT_ID === 'Iv1.guardtestclientid'
    ? ok('GH-03 GITHUB_OAUTH_CLIENT_ID reflects the env value')
    : fail('GH-03 GITHUB_OAUTH_CLIENT_ID should equal the env value');
  delete process.env.GITHUB_OAUTH_CLIENT_ID;

                                                                     
  const cancelled = await mod2.pollGithubDeviceToken('devcode', 1, 900, () => true);
  (cancelled && cancelled.ok === false && /cancel/i.test(String(cancelled.error)))
    ? ok('GH-04 pollGithubDeviceToken returns cancelled when isCancelled() is true')
    : fail(`GH-04 pollGithubDeviceToken should honor isCancelled (got ${JSON.stringify(cancelled)})`);

  fetchCalls === 0
    ? ok('GH-05 no network calls were made by the guard')
    : fail(`GH-05 guard hit the fetch tripwire ${fetchCalls} time(s)`);

                                     
  const preload = readFileSync(join(root, 'electron', 'preload.ts'), 'utf8');
  /signIn:\s*\(\)[^]*?ipcRenderer\.invoke\('github:signIn'\)/.test(preload)
    ? ok('GH-06a preload exposes github.signIn -> github:signIn')
    : fail('GH-06a preload github.signIn missing');
  preload.includes("ipcRenderer.invoke('github:cancelSignIn')")
    ? ok('GH-06b preload exposes github.cancelSignIn -> github:cancelSignIn')
    : fail('GH-06b preload github.cancelSignIn missing');

                                                                                       
  const uiCandidates = ['src/components/GitHubModal.tsx', 'src/components/SettingsPage.tsx'];
  const uiHit = uiCandidates.find((p) => {
    const f = join(root, ...p.split('/'));
    return existsSync(f) && readFileSync(f, 'utf8').includes('window.api.github.signIn');
  });
  uiHit
    ? ok(`GH-07 GitHub UI calls window.api.github.signIn (${uiHit})`)
    : fail('GH-07 no GitHub UI file calls window.api.github.signIn');
} catch (e) {
  fail(`guard crashed: ${e && e.stack ? e.stack : e}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`check-github-oauth: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-github-oauth: all assertions pass');
