import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const server = read('electron/mobileServer.ts');
const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');

let failures = 0;
function need(condition, message) {
  if (condition) return;
  failures += 1;
  console.error(`FAIL: ${message}`);
}

function between(source, startNeedle, endNeedle) {
  const start = source.indexOf(startNeedle);
  const end = source.indexOf(endNeedle, start + startNeedle.length);
  if (start < 0 || end < 0) return '';
  return source.slice(start, end);
}

const injectRoute = between(server, "pathname === '/mobile/api/inject'", "pathname === '/mobile/api/sidechat'");
const mobileUrlBuilder = between(main, 'function buildMobileUrl(', 'function loadMobileIconBytes(');
const legacyLanSurface = `${server}\n${main}`;
need(!/liveControlGrant|X-Apex-Live-Control|cab\.mobile\.liveControlGrant/i.test(legacyLanSurface),
  'F0001 legacy LAN mirror must not expose a live-control capability in code, headers, or browser storage');
need(!/[?&]g=|searchParams\.get\(['"]g['"]\)|sessionStorage[^\n]*liveControl|localStorage[^\n]*liveControl/i.test(server),
  'F0001 mobile URLs and browser storage must contain no live-control authority beside the bearer token');
need(/403/.test(injectRoute)
  && /secure paired Mobile Portal/i.test(injectRoute)
  && !/injectIntoSession/.test(legacyLanSurface),
  'F0001 legacy LAN /mobile/api/inject must be disabled and direct callers to secure paired Mobile Portal');
need(/function buildMobileUrl\(port:\s*number,\s*token:\s*string\)/.test(mobileUrlBuilder)
  && !/liveControl|[?&]g=/.test(mobileUrlBuilder),
  'F0001 desktop-generated legacy LAN URLs must carry only the pairing bearer');

const readHandler = between(portal, "case 'files.read':", "case 'browser.view':");
const readDep = between(main, 'readFile:', 'captureBrowser:');
need(/await this\.deps\.readFile/.test(readHandler),
  'F0002 files.read must use the asynchronous workspace-scoped read boundary');
need(/portalApprovedWorkspaceRoots/.test(readDep)
  && /fs\.realpathSync/.test(readDep)
  && /pathInsidePortalRoot/.test(readDep),
  'F0002 file reads must canonicalize the target and require an active approved workspace root');
need(/portalSensitiveReadReason/.test(readDep)
  && /userData/i.test(readDep),
  'F0002 file reads must deny userData and credential-sensitive paths before reading bytes');

const policySource = between(main, 'function pathInsidePortalRoot(', 'async function portalApprovedWorkspaceRoots(');
let sensitiveReadReason = null;
try {
  const compiled = ts.transpileModule(policySource, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  sensitiveReadReason = Function('path', 'process', `${compiled}\nreturn portalSensitiveReadReason;`)(path, process);
} catch {}
need(typeof sensitiveReadReason === 'function',
  'F0002 guard must execute the production sensitive-file classifier');
if (typeof sensitiveReadReason === 'function') {
  const approvedRoot = path.resolve('C:\\apex-mobile-policy-fixture');
  const userDataRoot = path.resolve('C:\\apex-mobile-policy-userdata');
  for (const leaf of ['id_rsa', 'id_dsa', 'id_ecdsa', 'id_ed25519']) {
    need(/Credential-sensitive/.test(String(sensitiveReadReason(path.join(approvedRoot, leaf), userDataRoot) || '')),
      `F0002 production classifier must reject SSH private key ${leaf}`);
  }
  need(sensitiveReadReason(path.join(approvedRoot, 'notes.txt'), userDataRoot) === null,
    'F0002 production classifier must preserve an ordinary workspace text file');
}

const tokenWriter = between(main, 'function writePortalRefreshToken(', 'async function portalSupabaseToken(');
const tokenRefresh = between(main, 'async function getPortalAccessToken(', 'function portalSignedIn(');
need(/atomicWriteSync\(portalAuthFile, data\)/.test(tokenWriter)
  && /syncPortalAuthDirectory\(\)/.test(tokenWriter),
  'F0003 portal refresh-token writes must fsync file data, rename atomically, and sync the parent directory');
need(!/catch\s*\{\s*\}\s*\n\}/.test(tokenWriter)
  && /PortalAuthPersistenceError/.test(tokenWriter),
  'F0003 portal refresh-token persistence failures must not be swallowed');
need(/portalPendingRefreshToken/.test(tokenRefresh)
  && /reportPortalAuthPersistenceFailure/.test(tokenRefresh)
  && /throw error/.test(tokenRefresh),
  'F0003 rotated-token persistence failure must remain retryable in memory and surface to portal status');

const modernCapability = between(portal, "case 'session.capability.set':", "case 'worker.stop'");
const legacyCapability = between(portal, "case 'session.access.set':", "case 'browser.input'");
need(/private async validateSessionCapabilityMutation/.test(portal),
  'F0004 capability mutation validation must have one shared implementation');
need(/validateSessionCapabilityMutation/.test(modernCapability)
  && /validateSessionCapabilityMutation/.test(legacyCapability),
  'F0004 modern and legacy capability setters must call the same live-session/kind/id/boolean validator');

if (failures) {
  console.error(`check-mobile-remote-security: FAIL (${failures})`);
  process.exit(1);
}

console.log('mobile remote security PASS');
