                                                                        
                                                                        
                                                             
                                                                      
                                                          
                                                                             
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let src = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');
const fixtureArg = process.argv.find((value) => value.startsWith('--fixture='));
const fixture = fixtureArg ? fixtureArg.slice('--fixture='.length) : '';
if (fixture === 'default-home-auth-write') {
  src += "\nfs.writeFileSync(path.join(defaultCodexHome, 'auth.json'), '{}');\n";
} else if (fixture) {
  throw new Error(`unknown fixture: ${fixture}`);
}

let failures = 0;
const ok = (m) => console.log(`  ok: ${m}`);
const fail = (m) => { console.log(`  FAIL: ${m}`); failures++; };
const has = (re, m) => (re.test(src) ? ok(m) : fail(m));

                                                                
has(/const apexCodexHome = path\.join\(userDataDir, ['"]codex-home['"]\);/,
  'Apex owns an isolated codex-home under userData');
has(/const codexAuthFile = path\.join\(apexCodexHome, ['"]auth\.json['"]\);/,
  'codexAuthFile is rooted under apexCodexHome');
const authWriter = src.match(/function writeCodexAuthSnapshotAtomic\([\s\S]*?\n\}/)?.[0] || '';
authWriter && /writeJson\(codexAuthFile, snapshot\);/.test(authWriter)
  ? ok('the auth snapshot write choke point targets only codexAuthFile')
  : fail('the auth snapshot write choke point targets only codexAuthFile');

                                                                 
has(/private async startProcess\(epoch: number\)[\s\S]{0,1000}?const home = apexCodexHomeForSpawn\(\);[\s\S]{0,3000}?CODEX_HOME: home/,
  'app-server receives the Apex-owned home through CODEX_HOME');

                                                                                
const essentials = src.match(/function prepareCodexHomeEssentials\([\s\S]*?\n\}/)?.[0] || '';
if (!essentials) {
  fail('prepareCodexHomeEssentials exists');
} else {
  ok('prepareCodexHomeEssentials exists');
  /skipped: \['auth\.json:isolated'\]/.test(essentials)
    ? ok('prepareCodexHomeEssentials explicitly excludes auth.json')
    : fail('prepareCodexHomeEssentials explicitly excludes auth.json');
  /for \(const name of \['config\.toml', 'AGENTS\.md'\]\)/.test(essentials)
    ? ok('bounded migration allowlist contains only non-auth essentials')
    : fail('bounded migration allowlist contains only non-auth essentials');
}

                                                                            
                                                                              
const defaultHomeAuth = /path\.join\(\s*defaultCodexHome\s*,\s*['"]auth\.json['"]\s*\)/;
defaultHomeAuth.test(src)
  ? fail('main references the operator default ~/.codex/auth.json')
  : ok('main never reads or writes the operator default ~/.codex/auth.json');

if (failures) {
  console.log(`\ncheck-codex-follower-safety: ${failures} FAILURE(S)`);
  process.exit(1);
}
console.log('\ncheck-codex-follower-safety: all checks passed');
