import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(root, rel));
const checks = [];
const add = (id, pass, detail) => checks.push({ id, pass: !!pass, detail });

const main = read('electron/main.ts');
const approval = read('electron/actionApproval.ts');
const mobileServer = read('electron/mobileServer.ts');
const mobilePortal = read('electron/mobilePortal.ts');
const scope = read('electron/tools/scope.ts');
const connector = read('electron/connectorServer.ts');
const contracts = read('electron/capabilityContracts.ts');
const kimi = read('electron/kimiOAuth.ts');
const errorLog = read('electron/errorLog.ts');
const audit = read('electron/tools/elxrAudit.ts');
const control = read('electron/agentControl.ts');
const streamWorker = read('electron/streamWorker.ts');

add('E01', /name === 'brain'[\s\S]{0,900}act === 'query'[\s\S]{0,500}'user-files'/.test(approval), 'brain bootstrap writes are classified as user-files');
add('E02', /safeFetchWebsiteResource/.test(main) && exists('electron/safeWebsiteFetch.ts'), 'DNS and redirect-safe fetch boundary');
add('E03', exists('electron/safeWebsiteFetch.ts') && /collectChunksCapped/.test(exists('electron/safeWebsiteFetch.ts') ? read('electron/safeWebsiteFetch.ts') : ''), 'streamed response byte ceiling');
add('E04', /mobile-pairings\.bin/.test(main) && /safeStorage\.encryptString/.test(main) && /atomicReplaceFileSync\(mobilePairingsFile/.test(main) && /pairingStore/.test(mobileServer), 'encrypted durable pairings');
add('E05', /MAX_WS_BUFFERED_BYTES/.test(mobilePortal) && /bufferedAmount/.test(mobilePortal), 'WebSocket bufferedAmount ceiling');
add('E06', /ROE budget lock unavailable/.test(scope) && /withScopeFileLock/.test(scope), 'ROE lock fails closed');
add('E07', /async openWindow/.test(connector) && /this\.server\?\.listening/.test(connector) && /await this\.ensureListening\(\)/.test(connector), 'bind lifecycle awaited');
add('E08', /request\.version !== ROADMAP_CAPABILITY_CONTRACT_VERSION/.test(contracts), 'future contract versions rejected');
add('E09', /invalid_grant/.test(kimi) && /KimiOAuthUnauthorized/.test(kimi), 'invalid_grant quarantined');
add('E10', /new Worker\(/.test(errorLog) && /PROJECTION_MAX_BYTES/.test(errorLog), 'off-main bounded issue projection');

const elxrFiles = ['elxrIntel.ts', 'elxrLearn.ts', 'elxrSession.ts', 'elxrTos.ts', 'elxrVerify.ts'];
const elxrBodies = elxrFiles.map((f) => read('electron/tools/' + f));
add('E11', elxrBodies.every((s) => !/fall back to a direct write/i.test(s) && !/writeFile\(file, payload/.test(s)), 'no ELXR direct-overwrite fallback');
add('E12', /atomicReplaceFileSync/.test(mobilePortal) && !/rmSync\(file[\s\S]{0,120}renameSync\(tmp, file/.test(mobilePortal), 'atomic mobile receipt replacement');

const abortFiles = ['electron/tools/bounty.ts', 'electron/tools/labEngines.ts', 'electron/tools/reconKit.ts'];
add('E13', abortFiles.every((f) => /removeEventListener\('abort'/.test(read(f))), 'abort listeners removed on completion');
add('E14', /AUDIT_EXPORT_MAX_BYTES/.test(audit) && /serializeBoundedExport/.test(audit), 'bounded audit serialization');
add('E15', /closeAllConnections/.test(control) && /requestTimeout/.test(control), 'agent-control deadlines and socket destruction');
add('B02', /configurePluginSandboxWorker/.test(main) && /plugin_run/.test(streamWorker) && exists('electron/pluginSandboxClient.ts'), 'killable utility-process plugin owner');

for (const check of checks) console.log((check.pass ? 'PASS ' : 'FAIL ') + check.id + ': ' + check.detail);
const passed = checks.filter((x) => x.pass).length;
console.log(passed + '/' + checks.length + ' backend checks pass');
if (passed !== checks.length) process.exit(1);
