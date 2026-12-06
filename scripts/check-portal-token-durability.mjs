#!/usr/bin/env node
                                                                             
                                                                             
                                                             
                                                                             



import fs from 'node:fs';
import ts from 'typescript';

const main = fs.readFileSync('electron/main.ts', 'utf8');
let failed = 0;
const ok = (m) => console.log('  ok:', m);
const fail = (m) => { failed++; console.error('  FAIL:', m); };
function need(re, m) { (re instanceof RegExp ? re.test(main) : main.includes(re)) ? ok(m) : fail(m); }
function absent(re, m) { !(re instanceof RegExp ? re.test(main) : main.includes(re)) ? ok(m) : fail(m); }
function needIn(source, re, m) { re.test(source) ? ok(m) : fail(m); }
function section(startMarker, endMarker) {
  const start = main.indexOf(startMarker);
  const end = main.indexOf(endMarker, start + startMarker.length);
  return start >= 0 ? main.slice(start, end > start ? end : undefined) : '';
}

function extractFunction(source, signature) {
  const start = source.indexOf(signature);
  if (start < 0) throw new Error(`missing production function: ${signature}`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  throw new Error(`unterminated production function: ${signature}`);
}

async function exerciseRefreshSingleton(source = main) {
  const getPortalAccessToken = extractFunction(source, 'async function getPortalAccessToken(');
  const harness = `
    type PortalAuth = { rt: string; access?: string; expMs?: number };
    let persisted: PortalAuth = { rt: '' };
    let portalRefreshInFlight: Promise<string | null> | null = null;
    let portalPendingRefreshToken: string | null = null;
    let portalAccessCache: { token: string; expMs: number } | null = null;
    let refreshCalls = 0;
    class PortalAuthPersistenceError extends Error {}
    function readPortalAuth(): PortalAuth { return { ...persisted }; }
    function readPortalRefreshToken(): string { return persisted.rt; }
    function writePortalRefreshToken(token: string): void { persisted.rt = token; }
    function reportPortalAuthPersistenceFailure(): void {}
    function notifyPortalSignedOut(): void {}
    async function portalSupabaseToken(): Promise<any> {
      refreshCalls += 1;
      return { access_token: 'fresh-access', refresh_token: 'rotated', expires_in: 3600 };
    }
    ${getPortalAccessToken}
    export async function run(): Promise<any> {
      const beforeSignIn = await getPortalAccessToken();
      persisted.rt = 'first-refresh';
      const afterSignIn = await getPortalAccessToken();
      await Promise.resolve();
      return { beforeSignIn, afterSignIn, refreshCalls, latchCleared: portalRefreshInFlight === null };
    }
  `;
  const transpiled = ts.transpileModule(harness, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(transpiled).toString('base64')}`);
  return mod.run();
}

                                                                                      
need(/type PortalAuth = \{ rt: string; access\?: string; expMs\?: number \}/, 'PT-01 PortalAuth blob type {rt, access, expMs}');
need(/function readPortalAuth\(\): PortalAuth/, 'PT-01b readPortalAuth() parses the blob');
need(/function readPortalRefreshToken\(\): string \{\s*return readPortalAuth\(\)\.rt;/, 'PT-01c readPortalRefreshToken delegates to readPortalAuth');

                                                                                     
                                                                                             
need(/isEncryptionAvailable\(\)\) \{[\s\S]{0,320}decryptString\(buf\); \} catch \{ return ''; \}/, 'PT-02 decrypt-fail returns "" (never raw ciphertext) when encryption is available');

                                                                             
need(/JSON\.stringify\(\{ rt: token, access: portalAccessCache\?\.token, expMs: portalAccessCache\?\.expMs \} satisfies PortalAuth\)/, 'PT-03 write persists {rt, access, expMs}');

                                                                                  
                                                                                  
const atomicWriter = section('function atomicWriteSync(', 'function writeJson(');
const portalWriter = section('function writePortalRefreshToken(', 'async function portalSupabaseToken(');
needIn(portalWriter, /atomicWriteSync\(portalAuthFile, data\);\s*syncPortalAuthDirectory\(\);/, 'PT-04 portal auth uses shared atomic writer plus directory durability fence');
needIn(atomicWriter, /const tmp = atomicTmpPath\(file\);[\s\S]*fs\.openSync\(tmp, 'wx', 0o600\);[\s\S]*writeAllSync\(fd, payload, 0\);[\s\S]*fs\.fsyncSync\(fd\);[\s\S]*atomicRenameWithRetry\(tmp, file\);/, 'PT-04b shared writer fully writes, fsyncs, and atomically renames');

                                                                                 
need(/if \(!portalAccessCache\) \{\s*const a = readPortalAuth\(\);\s*if \(a\.access && a\.expMs && a\.expMs - 5 \* 60_000 > Date\.now\(\)\) portalAccessCache = \{ token: a\.access, expMs: a\.expMs \};/, 'PT-05 getPortalAccessToken hydrates cached access on boot (no rotation when valid)');

                                                                                  
                                                                                
const portalRefresh = section('async function getPortalAccessToken(', 'function portalSignedIn(');
const refreshCacheAt = portalRefresh.indexOf('portalAccessCache = { token: j.access_token');
const refreshPersistAt = portalRefresh.indexOf('writePortalRefreshToken(j.refresh_token)');
(refreshCacheAt >= 0 && refreshPersistAt > refreshCacheAt)
  ? ok('PT-06 refresh caches access before persisting rotated RT')
  : fail('PT-06 refresh caches access before persisting rotated RT');
needIn(portalRefresh, /catch \(error\) \{\s*portalPendingRefreshToken = j\.refresh_token;\s*reportPortalAuthPersistenceFailure\(error\);\s*throw error;/, 'PT-06b failed rotated RT commit stays pending and surfaces failure');
needIn(portalRefresh, /if \(portalPendingRefreshToken\) \{[\s\S]*writePortalRefreshToken\(portalPendingRefreshToken\);\s*portalPendingRefreshToken = null;[\s\S]*catch \(error\) \{[\s\S]*throw error;/, 'PT-06c pending rotated RT retries before cached access can return');

                                                                                   
absent(/setInterval\(\(\) => \{\s*if \(portalSignedIn\(\) && readMobilePortalCfg\(\)\.enabled !== false\) void getPortalAccessToken\(\);/, 'PT-07 no periodic keepalive token rotation');

                                                                                      
need(/const dead = \/invalid\[_ \]\?grant\|already used/, 'PT-08 only a definitively dead refresh token triggers a wipe (transient blips do not)');

                                                                                 
                                                                             
const singleton = await exerciseRefreshSingleton();
if (
  singleton.beforeSignIn === null
  && singleton.afterSignIn === 'fresh-access'
  && singleton.refreshCalls === 1
  && singleton.latchCleared === true
) ok('PT-09 no-token probe clears its refresh generation and later sign-in reconnects');
else fail(`PT-09 refresh singleton latched across sign-in: ${JSON.stringify(singleton)}`);

console.log(failed === 0 ? '\ncheck-portal-token-durability: all checks pass' : `\ncheck-portal-token-durability: ${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
