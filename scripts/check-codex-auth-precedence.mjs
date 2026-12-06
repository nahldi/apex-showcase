import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import ts from 'typescript';

let main = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = fixtureArg ? fixtureArg.slice('--fixture='.length) : '';
if (fixture === 'missing-spawn-home-alias') {
  main = main.replace('env: { ...process.env, CODEX_HOME: home },', 'env: { ...process.env, CODEX_HOME: process.env.CODEX_HOME },');
} else if (fixture) {
  throw new Error(`unknown fixture: ${fixture}`);
}
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(/const codexAuthSignOutTombstoneFile = path\.join\(userDataDir, 'codex-auth-signed-out\.json'\)/.test(main),
  'explicit ChatGPT sign-out needs a durable Apex-owned tombstone');
need(/function resolveCodexAuthBootChoice\(/.test(main), 'auth boot precedence must be one explicit policy function');
need(!/healApexCodexAuthFromDefault|apexCodexAuthImportBlocked|allowAuthImport|defaultSnapshot|hasDefaultAuth/.test(main),
  'default-home auth import and healing paths must remain absent');
need(!/path\.join\(defaultCodexHome,\s*['"]auth\.json['"]\)/.test(main),
  'main must never read or write default-home auth.json');
need(!/type CodexAuthBootChoice\s*=.*['"]default['"]/.test(main),
  'auth boot policy must not expose a default-home credential choice');
need(/function ensureApexCodexHome\([\s\S]*?enforceCodexAuthSignOutTombstone\(\)[\s\S]*?prepareCodexHomeEssentials\(defaultCodexHome, apexCodexHome\)/.test(main),
  'CODEX_HOME preparation must enforce sign-out and migrate only non-auth essentials');
need(/function ensureOpenAIAccountsBootstrapped\([\s\S]*?resolveCodexAuthBootChoice\([\s\S]*?writeCodexAuthSnapshotAtomic\(active\.auth\)/.test(main),
  'encrypted active Apex account must be restored before live auth reconciliation');
need(!/healStaleCodexSignOutTombstone/.test(main),
  'a leftover auth file must never reverse durable sign-out intent');
need(/async function removeOpenAIAccount\([\s\S]*?writeCodexAuthSignOutTombstone\(\)[\s\S]*?clearCodexAuthSnapshot\(\)/.test(main),
  'removing the last account must commit the sign-out tombstone before clearing auth');
need(/function writeCodexAuthSnapshotAtomic\([\s\S]*?clearCodexAuthSignOutTombstone\(\)/.test(main),
  'a successful explicit account activation must clear the sign-out tombstone');
need(/function apexCodexHomeForSpawn\([\s\S]*?if \(apexCodexAuthBlockedError\) throw/.test(main)
  && /private async startProcess\(epoch: number\)[\s\S]{0,1000}?const home = apexCodexHomeForSpawn\(\);[\s\S]{0,3000}?CODEX_HOME: home/.test(main),
  'an uncleared signed-out credential must block Codex app-server starts without crashing Apex boot');
need(/ipcMain\.handle\('openai:signIn', \(\) => addOpenAIAccount\(\)\)/.test(main),
  'callable sign-in IPC must route through transactional account policy');
const noLegacySignOutIpc = (source) => !/ipcMain\.handle\('openai:signOut'/.test(source);
need(noLegacySignOutIpc(main),
  'proven-dead openai:signOut bridge must stay removed; unified provider sign-out owns the live path');
need(!noLegacySignOutIpc(`${main}\nipcMain.handle('openai:signOut', () => signOutAllOpenAIAccounts());`),
  'dead-bridge mutation tooth must detect a resurrected openai:signOut handler');
for (const [label, source] of [
  ['last-account removal', main.match(/async function removeOpenAIAccount\([\s\S]*?\n\}/)?.[0] || ''],
  ['sign-out-all', main.match(/async function signOutAllOpenAIAccounts\([\s\S]*?\n\}/)?.[0] || ''],
]) {
  const tombstone = source.indexOf('writeCodexAuthSignOutTombstone()');
  const logout = source.indexOf('await codexBridge.signOut()');
  need(tombstone >= 0 && logout > tombstone, `${label} must durably commit intent before destructive app-server logout`);
}

try {
  const source = main.match(/type CodexAuthBootChoice[\s\S]*?function resolveCodexAuthBootChoice\([\s\S]*?\n\}/)?.[0] || '';
  need(Boolean(source), 'could not extract auth precedence policy');
  if (source) {
    const js = ts.transpileModule(`${source}\n;globalThis.__resolve = resolveCodexAuthBootChoice;`, {
      compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = { globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const choose = context.__resolve;
    need(choose({ tombstoned: false, hasStoredActive: true, hasApexAuth: false }) === 'stored-active',
      'stored active account must be the encrypted Apex authority');
    need(choose({ tombstoned: true, hasStoredActive: false, hasApexAuth: true }) === 'signed-out',
      'explicit sign-out must beat every credential source');
    need(choose({ tombstoned: false, hasStoredActive: false, hasApexAuth: true }) === 'apex',
      'an existing isolated Apex auth file must remain authoritative');
    need(choose({ tombstoned: false, hasStoredActive: false, hasApexAuth: false }) === 'none',
      'missing isolated auth must require managed OAuth instead of default-home import');
  }
} catch (error) {
  failures.push(`executable auth precedence fixture threw: ${error instanceof Error ? error.message : String(error)}`);
}

try {
  const present = main.match(/function codexAuthSignOutTombstonePresent\([\s\S]*?\n\}/)?.[0] || '';
  const enforce = main.match(/function enforceCodexAuthSignOutTombstone\([\s\S]*?\n\}/)?.[0] || '';
  need(Boolean(present && enforce), 'could not extract sign-out cleanup helpers');
  if (present && enforce) {
    const js = ts.transpileModule(`let apexCodexAuthBlockedError = '';\n${present}\n${enforce}\n;globalThis.__authCleanup={ enforceCodexAuthSignOutTombstone, error:()=>apexCodexAuthBlockedError };`, {
      compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    const context = { fs, path, console, globalThis: {} };
    context.globalThis = context;
    vm.createContext(context);
    new vm.Script(js).runInContext(context);
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-auth-block-'));
    try {
      const tombstone = path.join(temp, 'signed-out.json');
      const auth = path.join(temp, 'auth.json');
      fs.writeFileSync(tombstone, '{}');
      fs.writeFileSync(auth, '{"tokens":{}}');
      const realUnlink = fs.unlinkSync;
      fs.unlinkSync = (file) => {
        if (path.resolve(String(file)) === path.resolve(auth)) {
          const error = new Error('simulated locked auth');
          error.code = 'EACCES';
          throw error;
        }
        return realUnlink(file);
      };
      let result;
      let threw = false;
      try { result = context.__authCleanup.enforceCodexAuthSignOutTombstone(tombstone, auth); } catch { threw = true; }
      finally { fs.unlinkSync = realUnlink; }
      need(!threw && result === false && fs.existsSync(auth) && /signed out/.test(context.__authCleanup.error()),
        'locked auth cleanup must keep Apex bootable while marking Codex blocked/signed-out');
      need(context.__authCleanup.enforceCodexAuthSignOutTombstone(tombstone, auth) === true && !fs.existsSync(auth),
        'auth cleanup must recover automatically after the lock clears');
    } finally {
      fs.rmSync(temp, { recursive: true, force: true });
    }
  }
} catch (error) {
  failures.push(`executable signed-out cleanup fixture threw: ${error instanceof Error ? error.message : String(error)}`);
}

if (failures.length) {
  console.error('check-codex-auth-precedence: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-codex-auth-precedence: OK');
