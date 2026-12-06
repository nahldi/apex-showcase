                                             
  
                                                                               
                                                                              
                                                                              
                                                                       
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const has = (name) => argv.includes('--' + name);
const arg = (name, fallback) => {
  const index = argv.indexOf('--' + name);
  return index >= 0 && argv[index + 1] && !argv[index + 1].startsWith('--') ? argv[index + 1] : fallback;
};
const PORT = String(arg('port', '9444'));
const TEST_ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-login-recover-'));
const FIXTURE = path.join(TEST_ROOT, 'sample-auth.json');
const MOCK_SERVER = path.join(TEST_ROOT, 'mock-app-server.mjs');
const DEV_EXE = path.join(root, 'release', 'dev', 'Apex Dev-win32-x64', 'Apex Dev.exe');

let failures = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? '  :: ' + detail : ''}`);
  if (!ok) failures++;
  return ok;
};

const isWithin = (parent, candidate) => {
  const relative = path.relative(path.resolve(parent), path.resolve(candidate));
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
};

function resolvePaths(testRoot = TEST_ROOT) {
  const userData = path.join(testRoot, 'user-data');
  const sourceHome = path.join(testRoot, 'source-codex');
  return {
    testRoot,
    userData,
    sourceHome,
    codexHome: path.join(userData, 'codex-home'),
    codexAuthFile: path.join(userData, 'codex-home', 'auth.json'),
    tombstoneFile: path.join(userData, 'codex-auth-signed-out.json'),
  };
}

const b64url = (value) => Buffer.from(JSON.stringify(value)).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const makeJwt = (payload) => `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(payload)}.x`;
const decodeJwtPayload = (jwt) => {
  const payload = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(Buffer.from(payload, 'base64').toString('utf8'));
};

function writeFixture() {
  const exp = Math.floor(Date.now() / 1000) + 365 * 24 * 3600;
  const fixture = {
    tokens: {
      account_id: 'e2e-acct',
      access_token: makeJwt({ sub: 'e2e', exp }),
      refresh_token: 'synthetic-refresh-value',
      id_token: makeJwt({ sub: 'e2e', email: 'e2e@example.test', exp }),
    },
  };
  fs.writeFileSync(FIXTURE, JSON.stringify(fixture, null, 2));
  return fixture;
}

function writeMockServer() {
  const source = String.raw`import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
const home = process.env.CODEX_HOME || '';
const reply = (id, result) => process.stdout.write(JSON.stringify({ id, result }) + '\n');
const account = () => {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(home, 'auth.json'), 'utf8'));
    const tokens = parsed && parsed.tokens;
    if (!tokens || typeof tokens.account_id !== 'string' || typeof tokens.access_token !== 'string') return null;
    return { type: 'chatgpt', email: 'e2e@example.test', planType: 'pro' };
  } catch { return null; }
};
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let message;
  try { message = JSON.parse(line); } catch { return; }
  if (message.id === undefined) return;
  if (message.method === 'initialize') return reply(message.id, { codexHome: home });
  if (message.method === 'account/read') return reply(message.id, { account: account(), requiresOpenaiAuth: true });
  if (message.method === 'account/login/cancel') return reply(message.id, {});
  if (message.method === 'model/list') return reply(message.id, { data: [], nextCursor: null });
  reply(message.id, {});
});
`;
  fs.writeFileSync(MOCK_SERVER, source);
}

function prepareSyntheticState(paths) {
  if (!isWithin(paths.testRoot, paths.userData)
    || !isWithin(paths.testRoot, paths.sourceHome)
    || paths.userData === paths.sourceHome) {
    throw new Error('test paths escaped the throwaway root');
  }
  fs.mkdirSync(paths.sourceHome, { recursive: true });
  fs.writeFileSync(path.join(paths.sourceHome, 'config.toml'), 'model = "synthetic"\n');
  fs.writeFileSync(path.join(paths.sourceHome, 'AGENTS.md'), 'synthetic test source\n');
  fs.writeFileSync(path.join(paths.sourceHome, 'auth.json'), '{"poison":"must-not-import"}');
  fs.mkdirSync(paths.codexHome, { recursive: true });
  fs.rmSync(paths.codexAuthFile, { force: true });
  fs.writeFileSync(paths.tombstoneFile, JSON.stringify({ version: 1, signedOutAt: Date.now() }));
  return { authGone: !fs.existsSync(paths.codexAuthFile), tombstonePresent: fs.existsSync(paths.tombstoneFile) };
}

function cleanupTestRoot() {
  fs.rmSync(TEST_ROOT, { recursive: true, force: true });
}

function runSelfTest() {
  console.log('=== SELFTEST (no app launched) ===');
  try {
    const fixture = writeFixture();
    writeMockServer();
    const accessPayload = decodeJwtPayload(fixture.tokens.access_token);
    const idPayload = decodeJwtPayload(fixture.tokens.id_token);
    check(accessPayload.exp * 1000 > Date.now(), 'access JWT expiry is in the future');
    check(idPayload.exp * 1000 > Date.now(), 'id JWT expiry is in the future');
    check(fixture.tokens.access_token.split('.').length === 3, 'access token has three JWT segments');

    const paths = resolvePaths();
    check(isWithin(TEST_ROOT, paths.codexAuthFile), 'isolated auth path stays under throwaway root');
    check(isWithin(TEST_ROOT, paths.tombstoneFile), 'tombstone path stays under throwaway root');
    check(!paths.codexAuthFile.includes(path.join(os.homedir(), '.codex')), 'harness never targets default Codex home');
    const prepared = prepareSyntheticState(paths);
    check(prepared.authGone && prepared.tombstonePresent, 'synthetic signed-out state prepared');

    const preload = fs.readFileSync(path.join(root, 'electron', 'preload.ts'), 'utf8');
    const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
    check(/signIn:\s*\(\)\s*=>\s*ipcRenderer\.invoke\('openai:signIn'\)/.test(preload),
      'preload exposes openai signIn');
    check(main.includes("ipcMain.handle('openai:signIn', () => addOpenAIAccount())"),
      'main routes openai signIn through account add');
    check(main.includes('APEX_E2E_LOGIN_PLANT_AUTH'), 'synthetic auth plant seam exists');
    check(main.includes('APEX_TEST_CODEX_CMD'), 'mock app-server seam exists');
    check(!/path\.join\(defaultCodexHome,\s*['"]auth\.json['"]\)/.test(main),
      'main contains no default-home auth path');

    for (const file of ['eval-signin.js', 'eval-poll.js']) {
      const full = path.join(root, 'scripts', 'e2e', file);
      let valid = fs.existsSync(full);
      if (valid) {
        try { new Function(fs.readFileSync(full, 'utf8')); } catch { valid = false; }
      }
      check(valid, `eval helper parses: ${file}`);
    }

    let guarded = false;
    try {
      prepareSyntheticState({ ...paths, userData: path.join(os.tmpdir(), 'outside-user-data') });
    } catch { guarded = true; }
    check(guarded, 'state preparation rejects paths outside throwaway root');
  } finally {
    cleanupTestRoot();
  }
  console.log(failures === 0 ? '\nSELFTEST GREEN' : `\nSELFTEST RED: ${failures} failure(s)`);
  process.exitCode = failures === 0 ? 0 : 1;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cdpEvalfile(file) {
  const result = spawnSync(
    process.execPath,
    [path.join(root, 'scripts', 'sweep', 'cdp.mjs'), '--port', PORT, 'evalfile', file],
    { encoding: 'utf8', timeout: 30_000 },
  );
  const output = (result.stdout || '').trim();
  try { return JSON.parse(JSON.parse(output)); } catch {}
  try { return JSON.parse(output); } catch { return { parseError: true, raw: output.slice(0, 400) }; }
}

async function runFull() {
  console.log(`=== FULL HERMETIC E2E === port ${PORT}`);
  const paths = resolvePaths();
  let child = null;
  const teardown = () => {
    if (!child?.pid) return;
    try {
      if (process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
      } else {
        process.kill(-child.pid, 'SIGKILL');
      }
    } catch {}
  };
  process.on('exit', teardown);
  const interrupt = () => { teardown(); cleanupTestRoot(); process.exit(130); };
  process.on('SIGINT', interrupt);

  try {
    if (!check(fs.existsSync(DEV_EXE), 'packaged dev executable exists', DEV_EXE)) return;
    writeFixture();
    writeMockServer();
    const prepared = prepareSyntheticState(paths);
    check(prepared.authGone, 'precondition: isolated auth is absent');
    check(prepared.tombstonePresent, 'precondition: isolated tombstone exists');

    const nodeCommand = `"${process.execPath.replace(/"/g, '\\"')}" "${MOCK_SERVER.replace(/"/g, '\\"')}"`;
    child = spawn(DEV_EXE, [`--remote-debugging-port=${PORT}`, '--no-first-run'], {
      env: {
        ...process.env,
        CAB_APP_CHANNEL: 'dev',
        APEX_TEST_BACKGROUND: '1',
        APEX_TEST_LOGIN_RECOVERY: '1',
        APEX_TEST_CODEX_APPSERVER: '1',
        APEX_USER_DATA_DIR: paths.userData,
        APEX_TEST_ROOT: paths.testRoot,
        APEX_TEST_CODEX_MIGRATION: '1',
        APEX_TEST_CODEX_HOME_SOURCE: paths.sourceHome,
        APEX_TEST_CODEX_CMD: nodeCommand,
        APEX_E2E_LOGIN_FORCE_NATIVE_MISS: '1',
        APEX_E2E_LOGIN_PLANT_AUTH: FIXTURE,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    child.stdout?.on('data', (data) => process.stdout.write('[dev] ' + data));
    child.stderr?.on('data', (data) => process.stdout.write('[dev!] ' + data));

    let pageReady = false;
    for (let attempt = 0; attempt < 60 && !pageReady; attempt++) {
      try {
        const targets = await (await fetch(`http://localhost:${PORT}/json`)).json();
        pageReady = targets.some((target) => target.type === 'page');
      } catch {}
      if (!pageReady) await sleep(1000);
    }
    if (!check(pageReady, 'dev app CDP target is ready')) return;
    await sleep(3000);

    const started = cdpEvalfile(path.join(root, 'scripts', 'e2e', 'eval-signin.js'));
    if (!check(started?.ok === true, 'sign-in trigger accepted', JSON.stringify(started))) return;
    const startedAt = Date.now();
    let last = null;
    let green = false;
    while (Date.now() - startedAt < 45_000) {
      await sleep(1500);
      last = cdpEvalfile(path.join(root, 'scripts', 'e2e', 'eval-poll.js'));
      const status = last?.status || {};
      if (last?.login?.result?.ok === true
        && fs.existsSync(paths.codexAuthFile)
        && !fs.existsSync(paths.tombstoneFile)
        && status.signedIn === true
        && status.mode === 'chatgpt') {
        green = true;
        break;
      }
    }
    check(last?.login?.result?.ok === true, 'signIn resolved ok:true', JSON.stringify(last?.login?.result || null));
    check(fs.existsSync(paths.codexAuthFile), 'isolated auth exists after synthetic login');
    check(!fs.existsSync(paths.tombstoneFile), 'sign-out tombstone cleared after synthetic login');
    check(last?.status?.signedIn === true && last?.status?.mode === 'chatgpt',
      'mock status reports signed-in ChatGPT', JSON.stringify(last?.status || null));
    check(green, 'hermetic recovery converged within 45 seconds');
  } finally {
    teardown();
    process.removeListener('exit', teardown);
    process.removeListener('SIGINT', interrupt);
    cleanupTestRoot();
    process.exitCode = failures === 0 ? 0 : 1;
  }
}

if (has('full')) {
  runFull().catch((error) => {
    console.error('E2E-ERR', error);
    cleanupTestRoot();
    process.exitCode = 1;
  });
} else {
  runSelfTest();
}
