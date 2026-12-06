                                                                                   
                                                                                     
                                                                                   
                                                                                      
                                                                               
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:self-test FAIL: ' + m); process.exit(1); };
const p = path.join(root, 'scripts', 'self-test.mjs');
if (!fs.existsSync(p)) fail('scripts/self-test.mjs is missing');
const s = fs.readFileSync(p, 'utf8');

const requiredShotNames = [
  '01-main-populated',
  '02-second-session',
  '03-participant-popover',
  '04-interrupted-turn-restart',
];
const namedShotContractErrors = (source) => {
  const match = source.match(/const REQUIRED_SHOTS = \[([^\]]*)\];/);
  if (!match) return ['must declare REQUIRED_SHOTS'];
  const names = [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((entry) => entry[1]);
  return names.length === requiredShotNames.length
    && names.every((name, index) => name === requiredShotNames[index])
    ? []
    : ['must require the exact four named screenshots'];
};
const interruptedTurnContractErrors = (source) => {
  const requirements = [
    [/const interruptedTurnProbe = await evalJs\(/, 'must collect interruptedTurnProbe through CDP'],
    [/partialVisible: visibleText\(\$\{JSON\.stringify\(INTERRUPTED_PARTIAL\)\}\)/, 'interruptedTurnProbe must visibly require partial prose'],
    [/toolReceiptVisible: visibleText\(\$\{JSON\.stringify\(INTERRUPTED_RECEIPT\)\}\)/, 'interruptedTurnProbe must visibly require the settled tool receipt'],
    [/button\.getAttribute\('aria-label'\) === 'Resume this turn'/, 'interruptedTurnProbe must identify the Resume control by its exact aria label'],
    [/button\.textContent\?\.trim\(\) === 'Resume'/, 'interruptedTurnProbe must identify the Resume control by its exact text'],
    [/partialVisible: interruptedTurnProbe\?\.partialVisible === true/, 'interruptedTurn summary must fail closed on missing partial prose'],
    [/toolReceiptVisible: interruptedTurnProbe\?\.toolReceiptVisible === true/, 'interruptedTurn summary must fail closed on missing tool receipt'],
    [/resumeVisible: interruptedTurnProbe\?\.resumeVisible === true\s*&& interruptedTurnProbe\?\.resumeLabel === 'Resume'/, 'interruptedTurn summary must fail closed on the Resume control'],
    [/await shot\('04-interrupted-turn-restart'\)/, 'must capture the interrupted-turn restart screenshot'],
    [/&& interruptedTurnProbe\?\.tabOpened === true/, 'pass gate must require the interrupted turn tab'],
    [/&& interruptedTurnProbe\?\.completedToolExpanded === true/, 'pass gate must require the completed tool receipt to expand'],
    [/&& interruptedTurn\.partialVisible === true/, 'pass gate must require visible partial prose'],
    [/&& interruptedTurn\.toolReceiptVisible === true/, 'pass gate must require the visible tool receipt'],
    [/&& interruptedTurn\.resumeVisible === true/, 'pass gate must require the visible Resume control'],
  ];
  return requirements.filter(([pattern]) => !pattern.test(source)).map(([, message]) => message);
};
const expectMutationRejected = (label, source, mutated, validate) => {
  if (mutated === source) fail('mutation tooth did not apply: ' + label);
  if (validate(mutated).length === 0) fail('mutation tooth was not rejected: ' + label);
};

                                                                                      
                                                          
if (!/function seedSandbox\(\)/.test(s)) fail('must seed a sandbox userData (seedSandbox)');
if (!/store\.json/.test(s) || !/messages:/.test(s)) fail('the seed must write a populated store.json with messages');
if (!/apex-smoke-selftest-/.test(s)) fail('the sandbox must be named apex-smoke-* so the app janitor sweeps it');
if (!/import \{ writeApexTransientOwnershipManifest, removeApexTransientOwnershipManifest \} from ['"]\.\/lib\/apex-owned-transient\.mjs['"]/.test(s)) {
  fail('must use the shared transient ownership helper');
}
if (!/fs\.mkdirSync\(ud, \{ recursive: true \}\);\s*writeApexTransientOwnershipManifest\(ud\);/.test(s)) {
  fail('must write sandbox ownership immediately after creation');
}
if ((s.match(/removeApexTransientOwnershipManifest\(ud\)/g) || []).length < 2) {
  fail('must remove the ownership sidecar after success and failure cleanup');
}
const transientHelperPath = path.join(root, 'scripts', 'lib', 'apex-owned-transient.mjs');
if (!fs.existsSync(transientHelperPath)) fail('shared transient ownership helper is missing');
const transientHelper = fs.readFileSync(transientHelperPath, 'utf8');
if (!/apex-owned-transient-root\/v1/.test(transientHelper)) fail('shared helper must write the canonical ownership schema');
const hygieneSource = fs.readFileSync(path.join(root, 'electron', 'apexOwnedStateHygiene.ts'), 'utf8');
if (!/prefix:\s*'apex-smoke-selftest-',\s*staleAfterMs:\s*6 \* HOUR_MS,\s*legacy:\s*true/.test(hygieneSource)) {
  fail('hygiene must opt only the exact self-test prefix into legacy cleanup');
}
if (!/\^apex-smoke-selftest-\\d\{13\}\$/.test(hygieneSource)) {
  fail('legacy self-test cleanup must require the exact 13-digit grammar');
}
                                                                                       
                                                                                      
                                                                                         
if (!/resolveDevArtifact\(/.test(s)) fail('must resolve the DEV build via resolveDevArtifact (never prod)');
if (!/DEV_EXE = DEV_ARTIFACT\.executablePath/.test(s)) fail('must launch the resolved DEV artifact executable');
const artifactSrc = fs.readFileSync(path.join(root, 'scripts', 'dev-package-artifact.mjs'), 'utf8');
if (!/DEV_OUTPUT_NAME = 'Apex Dev-win32-x64'/.test(artifactSrc)) fail('the DEV resolver must be scoped to the Apex Dev-win32-x64 output (never prod)');
if (!/'release', 'dev'/.test(artifactSrc)) fail('the DEV resolver must be scoped to the release/dev boundary');
if (!/APEX_TEST_BACKGROUND: '1'/.test(s)) fail('must launch the dev build in background (APEX_TEST_BACKGROUND)');
if (!/APEX_USER_DATA_DIR: ud/.test(s)) fail('must launch with the seeded sandbox userData (APEX_USER_DATA_DIR)');
if (!/remote-debugging-port=/.test(s)) fail('must launch with a CDP remote-debugging port');
                                                                                      
if (!/Page\.captureScreenshot/.test(s)) fail('must screenshot the populated surface');
if (!/consoleErrors/.test(s)) fail('must collect console errors (boot-clean check)');
if (!/populated\?\.hasSessions === true/.test(s)) fail('must require the first session surface');
if (!/populated\?\.hasTranscript === true/.test(s)) fail('must require the first transcript');
if (!/Number\(populated\?\.tabs\) >= 2/.test(s)) fail('must require at least two tabs on the first surface');
if (!/populated\?\.modalOpen === false/.test(s)) fail('must reject a blocking modal on the first surface');
if (!/secondPopulated\?\.hasSession === true/.test(s)) fail('must require the second session surface');
if (!/secondPopulated\?\.hasTranscript === true/.test(s)) fail('must require the second transcript');
if (!/secondPopulated\?\.modalOpen === false/.test(s)) fail('must reject a blocking modal on the second surface');
if (!/REQUIRED_SHOTS\.every\(\(name\) => shots\.includes\(name\)\)/.test(s)) fail('must require the named screenshots');
const namedShotErrors = namedShotContractErrors(s);
if (namedShotErrors.length > 0) fail(namedShotErrors[0]);
const interruptedTurnErrors = interruptedTurnContractErrors(s);
if (interruptedTurnErrors.length > 0) fail(interruptedTurnErrors[0]);
expectMutationRejected(
  'fourth required screenshot',
  s,
  s.replace("'04-interrupted-turn-restart'", "'04-interrupted-turn-missing'"),
  namedShotContractErrors,
);
expectMutationRejected(
  'partial prose fail-closed gate',
  s,
  s.replace('partialVisible: interruptedTurnProbe?.partialVisible === true', 'partialVisible: interruptedTurnProbe?.partialVisible !== false'),
  interruptedTurnContractErrors,
);
expectMutationRejected(
  'tool receipt pass gate',
  s,
  s.replace('&& interruptedTurn.toolReceiptVisible === true', '&& true'),
  interruptedTurnContractErrors,
);
expectMutationRejected(
  'Resume exact label',
  s,
  s.replace("button.getAttribute('aria-label') === 'Resume this turn'", "button.getAttribute('aria-label') === 'Resume'"),
  interruptedTurnContractErrors,
);
                                                                                
                                                                                  
if (!/participants = \[\{/.test(s)) fail('must seed a chatroom participant so the ParticipantBar renders');
if (!/Chatroom participants/.test(s)) fail('must open the participant options popover');
if (!/portaledToBody/.test(s) || !/inViewport/.test(s)) fail('must assert the popover portals to body and lands in-viewport');
if (!/popover\?\.inViewport === true/.test(s)) fail('the pass gate must require the popover in-viewport');
                                                                                  
if (!/timeoutMs = \d+/.test(s)) fail('CDP send must be time-bounded (a hung reply must not wedge the harness)');
                                                                                         
if (!/import \{ captureProcessIdentity, killOwnedProcessTree \} from ['"]\.\/lib\/owned-process\.mjs['"]/.test(s)) fail('must use the exact owned-process teardown helper');
if (!/const childIdentity = await captureProcessIdentity\(child\.pid\)/.test(s)) fail('must capture the launched Apex Dev process identity');
if ((s.match(/await killOwnedProcessTree\(childIdentity\)/g) || []).length < 2) fail('must tear the exact Apex Dev tree down on success and failure');
if (/\/im', 'Apex\.exe'/.test(s)) fail('teardown must NEVER kill the operator prod Apex.exe by image name');

const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(s)) fail('self-test.mjs contains an em/en dash');
if (DASH_RE.test(fs.readFileSync(path.join(root, 'scripts', 'check-self-test.mjs'), 'utf8'))) fail('this guard contains an em/en dash');

console.log('check:self-test OK');
