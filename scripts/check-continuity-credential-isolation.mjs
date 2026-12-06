import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const probe = fs.readFileSync(path.join(root, 'scripts', 'check-dev-crash-restart-continuity.mjs'), 'utf8').replace(/\r\n/g, '\n');
const pkg = fs.readFileSync(path.join(root, 'package.json'), 'utf8').replace(/\r\n/g, '\n');

const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(/"check:continuity-credential-isolation":\s*"node scripts\/check-continuity-credential-isolation\.mjs"/.test(pkg),
  'package.json must register the source credential-isolation guard');
need(main.includes('APEX_TEST_CODEX_HOME_SOURCE'),
  'main must expose an explicit packaged-test Codex migration-source override');
need(/const packagedMigrationHarness = APP_CHANNEL_INFO\.channel === 'dev'[\s\S]{0,100}APP_CHANNEL_INFO\.channel === 'prod'/.test(main),
  'artifact-bound migration harness must support both exact dev and prod packages');
need(/APEX_TEST_BACKGROUND[^\n]*===\s*['"]1['"]/.test(main)
    && /APEX_USER_DATA_DIR/.test(main)
    && /APEX_TEST_CODEX_HOME_SOURCE/.test(main),
  'test migration source must require background test mode plus isolated userData');
need(/path\.relative\([^\n]*testRoot/.test(main) || /isPathWithin\([^\n]*testRoot/.test(main),
  'test source must be constrained to the isolated test root');
need(!/path\.join\(defaultCodexHome,\s*['"]auth\.json['"]\)/.test(main)
    && !/healApexCodexAuthFromDefault|defaultSnapshot|hasDefaultAuth/.test(main),
  'main must not retain a default-home auth import or healing path');
need(/skipped:\s*\['auth\.json:isolated'\]/.test(main),
  'Codex migration must explicitly skip auth.json');

need(probe.includes('poison-auth-decoy-must-not-import')
    && probe.includes('poison-account-decoy-must-not-import'),
  'continuity probe must seed a synthetic auth decoy');
need(/APEX_TEST_CODEX_HOME_SOURCE:\s*codexFixtureHome/.test(probe),
  'continuity launch must select the synthetic Codex fixture explicitly');
need(/APEX_TEST_CODEX_MIGRATION:\s*['"]1['"]/.test(probe),
  'continuity launch must opt into the migration-source test hook explicitly');
need(/isWithin\(probeRoot, userData\)\s*&&\s*isWithin\(probeRoot, codexFixtureHome\)/.test(probe),
  'continuity probe must constrain source and destination to its throwaway root');
need((probe.match(/!fs\.existsSync\(migratedAuthFile\)/g) || []).length >= 2,
  'continuity probe must prove eager and sliced migration never import auth');
need(/config\.toml exactly/.test(probe) && /AGENTS\.md exactly/.test(probe),
  'continuity probe must still verify safe config and AGENTS migration');
need(!/defaultCodexHome|realAuthMetadata|os\.homedir\(\)|treeStats\([^\n]*default|[\\/]\.codex/.test(probe),
  'continuity probe must not address, inspect, or enumerate the real default Codex home');

if (failures.length) {
  console.error('check-continuity-credential-isolation: FAIL');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log('check-continuity-credential-isolation: OK');
console.log('  packaged continuity uses only temp-root Codex fixtures and never imports auth');
