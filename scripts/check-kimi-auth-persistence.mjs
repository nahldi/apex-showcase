#!/usr/bin/env node
                                                                           
                                                                            
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const authPath = path.join(root, 'electron', 'kimiAuth.ts');
const authSource = fs.readFileSync(authPath, 'utf8');
const oauthSource = fs.readFileSync(path.join(root, 'electron', 'kimiOAuth.ts'), 'utf8');
const mainSource = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
const outDir = path.join(root, '.apex-artifacts', 'check-kimi-auth-persistence');
fs.mkdirSync(outDir, { recursive: true });

const REQUIRED = [
  'User-Agent',
  'X-Msh-Platform',
  'X-Msh-Version',
  'X-Msh-Device-Name',
  'X-Msh-Device-Model',
  'X-Msh-Os-Version',
  'X-Msh-Device-Id',
];
const failures = [];
let bitten = 0;
const fail = (message) => failures.push(message);

async function load(label, contents = authSource) {
  const outfile = path.join(outDir, label + '.mjs');
  await build({
    entryPoints: [authPath],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    plugins: [{
      name: 'source',
      setup(api) {
        api.onLoad({ filter: /kimiAuth\.ts$/ }, () => ({
          contents,
          loader: 'ts',
          resolveDir: path.dirname(authPath),
        }));
      },
    }],
  });
  return import(pathToFileURL(outfile).href + '?v=' + Date.now() + Math.random());
}

function exercise(mod) {
  const issues = [];
  const valid = mod.parseKimiCliRequestCredential(
    JSON.stringify({ access_token: 'synthetic-token', expires_at: 2000 }),
    'synthetic-device',
    1000,
  );
  if (!valid || valid.token !== 'synthetic-token') issues.push('fresh CLI snapshot is not selected');
  for (const key of REQUIRED) {
    if (!valid?.headers?.[key]) issues.push('fresh CLI request omits ' + key);
  }
  if (valid?.headers?.['X-Msh-Device-Id'] !== 'synthetic-device') {
    issues.push('CLI request is not bound to the persisted device id');
  }
  if (mod.parseKimiCliRequestCredential(
    JSON.stringify({ access_token: 'stale', expires_at: 1029 }),
    'synthetic-device',
    1000,
  ) !== null) issues.push('expired CLI token is still selected');
  if (mod.parseKimiCliRequestCredential(
    JSON.stringify({ access_token: 'fresh', expires_at: 2000 }),
    '',
    1000,
  ) !== null) issues.push('CLI token without device id is still selected');
  if (mod.parseKimiCliRequestCredential(
    JSON.stringify({ access_token: 'no-expiry' }),
    'synthetic-device',
    1000,
  ) !== null) issues.push('CLI token without expiry is still selected');
  return issues;
}

function staticIssues(auth = authSource, oauth = oauthSource, main = mainSource) {
  const issues = [];
  if (!/kimiCredentialsDir\(\),\s*'kimi-code\.json'/.test(auth)) {
    issues.push('CLI resolver does not target the official kimi-code.json credential');
  }
  const oauthCommonHasDevice = /function commonHeaders\(\)[\s\S]*?'X-Msh-Device-Id'/.test(oauth);
  const oauthRequestUsesCommon = /getKimiOAuthRequestHeaders\(\)[\s\S]*?commonHeaders\(\)[\s\S]*?'User-Agent'/.test(oauth);
  if (!oauthCommonHasDevice || !oauthRequestUsesCommon) {
    issues.push('Apex OAuth does not export device-bound chat headers');
  }
  const merged = (main.match(/headers:\s*\{\s*\.\.\.credential\.headers,\s*'Content-Type':\s*'application\/json'/g) || []).length;
  if (merged !== 2) issues.push('both Kimi chat fetches must merge credential headers (found ' + merged + ')');
  const oauthHeaderAttachments = (main.match(/headers:\s*getKimiOAuthRequestHeaders\(\)/g) || []).length;
  if (oauthHeaderAttachments !== 2) {
    issues.push('both Apex OAuth credential selections must carry request headers (found ' + oauthHeaderAttachments + ')');
  }
  if (!/getKimiCliRequestCredential\(\)/.test(main)) {
    issues.push('Kimi fallback does not select the exact CLI request credential');
  }
  if (!/interface KimiOAuthRefreshFlight\s*\{[\s\S]*?refreshToken:\s*string;[\s\S]*?promise:\s*Promise<string \| null>;[\s\S]*?\}/.test(oauth)
    || !/if \(refreshInFlight\?\.refreshToken === token\.refresh_token\) return refreshInFlight\.promise;/.test(oauth)
    || !/if \(refreshInFlight\?\.promise === promise\) refreshInFlight = null;/.test(oauth)
    || !/refreshInFlight = \{ refreshToken: token\.refresh_token, promise \};/.test(oauth)) {
    issues.push('Kimi refresh single-flight is not owned by the refresh-token generation');
  }
  if (!/const current = loadStoredOAuth\(\)\?\.token;\s*if \(current\?\.refresh_token !== token\.refresh_token\) return current\?\.access_token \|\| null;\s*saveToken\(refreshed\);/.test(oauth)) {
    issues.push('Kimi refresh can overwrite a newer stored credential generation');
  }
  if (!/function clearStoredToken\(expectedRefreshToken: string\)[\s\S]*?record\.token\?\.refresh_token !== expectedRefreshToken/.test(oauth)) {
    issues.push('Kimi rejected refresh can clear a newer stored credential generation');
  }
  if (!/mode:\s*'apikey'[\s\S]{0,120}?headers:\s*\{\}/.test(main)) {
    issues.push('API-key mode must not inherit subscription device headers');
  }
  return issues;
}

for (const issue of exercise(await load('real'))) fail(issue);
for (const issue of staticIssues()) fail(issue);

const mutations = [
  ['expired CLI selected', 'expiresAt <= nowSeconds + MIN_USABLE_TOKEN_SECONDS', 'false'],
  ["device header removed", "    'X-Msh-Device-Id': asciiHeaderValue(deviceId),\n", ''],
];
for (const [label, from, to] of mutations) {
  const mutated = authSource.replace(from, to);
  if (mutated === authSource) {
    fail('mutation anchor missing: ' + label);
    continue;
  }
  if (exercise(await load('mut-' + label.replaceAll(' ', '-'), mutated)).length) bitten++;
  else fail('mutation escaped: ' + label);
}

const staticMutations = [
  ['wrong CLI credential', authSource.replace("'kimi-code.json'", "'other.json'"), oauthSource, mainSource],
  ['OAuth headers detached', authSource, oauthSource, mainSource.replaceAll('headers: getKimiOAuthRequestHeaders(),', 'headers: {},')],
  ['chat headers dropped', authSource, oauthSource, mainSource.replaceAll('...credential.headers, ', '')],
  [
    'refresh single-flight loses token ownership',
    authSource,
    oauthSource.replace(
      'if (refreshInFlight?.refreshToken === token.refresh_token) return refreshInFlight.promise;',
      'if (refreshInFlight) return refreshInFlight.promise;',
    ),
    mainSource,
  ],
  [
    'stale refresh response overwrites fresh login',
    authSource,
    oauthSource.replace(
      '  const current = loadStoredOAuth()?.token;\n  if (current?.refresh_token !== token.refresh_token) return current?.access_token || null;\n  saveToken(refreshed);',
      '  saveToken(refreshed);',
    ),
    mainSource,
  ],
];
for (const [label, auth, oauth, main] of staticMutations) {
  if (auth === authSource && oauth === oauthSource && main === mainSource) {
    fail('mutation anchor missing: ' + label);
    continue;
  }
  if (staticIssues(auth, oauth, main).length) bitten++;
  else fail('mutation escaped: ' + label);
}

if (failures.length) {
  console.error('check-kimi-auth-persistence FAIL:');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-kimi-auth-persistence OK (fresh device-bound round trip; stale token rejected; ' + bitten + '/7 mutations bitten)');
