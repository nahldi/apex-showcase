                                                                           
                                                                               
                              
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const chat = read('src/components/ChatPane.tsx');
const pkg = JSON.parse(read('package.json'));
let failures = 0;
const need = (condition, message) => {
  if (!condition) { console.error(`FAIL: ${message}`); failures++;
  }
};

const cases = [
  'message.retry',
  'message.regenerate',
  'message.edit',
  'message.stopAfterTool',
  'tool.detail',
  'session.capability.set',
];
for (const frame of cases) {
  need(portal.includes(`case '${frame}':`), `relay handler missing for ${frame}`);
  const start = portal.indexOf(`case '${frame}':`);
  const next = portal.indexOf("\n      case '", start + 8);
  const block = start >= 0 ? portal.slice(start, next > start ? next : undefined) : '';
  const validatesExactSession = frame === 'session.capability.set'
    ? /validateSessionCapabilityMutation\(sid, kind, capabilityId, \(f as any\)\.on\)/.test(block)
    : /validateRelaySession\(sid\)/.test(block);
  need(validatesExactSession, `${frame} must validate its exact sessionId`);
  need(/portalActionReject\(/.test(block), `${frame} must fail closed through the visible reject path`);
  need(/portalActionAccept\(/.test(block), `${frame} must disk-log acceptance`);
}

                                                                            
                                                                               
                                                    
need(/async validateRelaySession\(/.test(portal), 'shared session validator is missing');
need(/this\.deps\.listSessions\(\)/.test(portal), 'session validator must use real session truth');
need(/portalActionReject\(/.test(portal), 'shared reject path is missing');
need(/portalLog\?\.\(`\$\{frame\} REJECT/.test(portal), 'rejects must reach mobile-portal.log');
need(/this\.reply\(f, 'toast'/.test(portal), 'rejects must surface a toast');
need(/this\.notifyAppError\(/.test(portal), 'rejects must surface app.error');
need(/portalActionAccept\(/.test(portal), 'shared accept logger is missing');
need(/portalLog\?\.\(`\$\{frame\} OK/.test(portal), 'accepts must reach mobile-portal.log');

                                                                              
                                                                              
const capabilityValidatorStart = portal.indexOf('private async validateSessionCapabilityMutation(');
const capabilityValidatorEnd = portal.indexOf('\n  private ', capabilityValidatorStart + 8);
const capabilityValidator = capabilityValidatorStart >= 0
  ? portal.slice(capabilityValidatorStart, capabilityValidatorEnd > capabilityValidatorStart ? capabilityValidatorEnd : undefined)
  : '';
need(/this\.validateRelaySession\(sessionId\)/.test(capabilityValidator), 'capability validator must validate the exact sessionId');
need(/\['connector', 'skill', 'app', 'plugin'\]\.includes\(normalizedKind\)/.test(capabilityValidator), 'capability validator must allow only known capability kinds');
need(/!normalizedId \|\| normalizedId\.length > 256 \|\| typeof enabled !== 'boolean'/.test(capabilityValidator), 'capability validator must bound id and require an exact boolean');
need(/!this\.deps\.setSessionAccess/.test(capabilityValidator), 'capability validator must fail closed without the real mutation backend');

                                                                                 
                                                          
need(/runChatControl\?:/.test(portal), 'PortalDeps.runChatControl is missing');
for (const action of ['retry', 'regenerate', 'edit', 'stopAfterTool']) {
  need(new RegExp(`this\\.deps\\.runChatControl\\(sid, '${action}'`).test(portal), `${action} is not wired to runChatControl`);
}
need(/function portalRendererChatControl\(/.test(main), 'main renderer-receipt passthrough is missing');
need(/kind: 'chatControl'/.test(main), 'main must send the chatControl request over the existing renderer bridge');
need(/onRemoteSet\?\.\(\(info: any\)/.test(chat), 'ChatPane relay dependency listener is missing');
need(/info\?\.kind !== 'chatControl'/.test(chat), 'ChatPane listener must ignore unrelated remote-set events');
need(/await regenerateLast\(\)/.test(chat), 'retry/regenerate must reuse regenerateLast');
need(/await commitEditAndResend\(\{ messageId, text \}\)/.test(chat), 'edit must reuse commitEditAndResend');
need(/await stopAfterCurrentTool\(\)/.test(chat), 'stop-after-tool must reuse stopAfterCurrentTool');
need(/portalRespond\(reqId, result\)/.test(chat), 'ChatPane must return an explicit renderer receipt');

                                                                                  
                                                                  
need(/getToolDetail\?:/.test(portal), 'PortalDeps.getToolDetail is missing');
need(/sanitizeToolDetail\?:/.test(portal), 'PortalDeps.sanitizeToolDetail is missing');
need(/maskSecrets\(/.test(main), 'tool.detail must reuse maskSecrets');
need(/TOOL_INPUT_DETAIL_CAP\s*=\s*8 \* 1024/.test(main), 'tool input cap must be 8KiB');
need(/TOOL_RESULT_DETAIL_CAP\s*=\s*16 \* 1024/.test(main), 'tool result cap must be 16KiB');
need(/'tool\.detail\.result'/.test(portal), 'tool.detail.result reply is missing');
need(/payload\.callId = d\?\.id/.test(portal), 'live tool deltas must carry callId for detail requests');
need(/attachPortalToolCallIds\(/.test(main), 'history tool rows must be re-paired with durable call ids');
for (const field of ['callId', 'name', 'input', 'result', 'masked', 'truncated']) {
  need(new RegExp(`\\b${field}\\b`).test(portal.slice(portal.indexOf("case 'tool.detail':"), portal.indexOf("case 'session.capability.set':"))), `tool.detail.result missing ${field}`);
}

                                                                                
                                                                                   
                
need(/case 'session\.capability\.set':/.test(portal), 'session.capability.set handler missing');
need(/enabled = \(f as any\)\.on === true/.test(portal), 'capability frame must consume the contract on boolean');
need(/applyPortalSessionAccess/.test(main), 'capability setter is not wired to the access backend');
need(/setSkillEnabled/.test(main), 'skill capability must reuse the real desktop skill toggle');
need(/setPluginEnabled/.test(main), 'plugin capability must reuse the real desktop plugin toggle');
need(/k === 'app'[\s\S]{0,240}view-only/.test(main), 'apps must explicitly refuse fake toggles as view-only');
need(/'session\.access\.result'/.test(portal), 'capability mutation must push the fresh access snapshot');
need(/reason: 'view-only'/.test(portal), 'view-only capability refusal must use the exact reason');

need(pkg.scripts?.['check:mobile-inchat-backend'] === 'node scripts/check-mobile-inchat-backend.mjs',
  'package.json must register check:mobile-inchat-backend');

if (failures) {
  console.error(`check-mobile-inchat-backend: FAIL (${failures})`);
  process.exit(1);
}
console.log('check-mobile-inchat-backend: PASS (6 validated frames -> real desktop controls, masked detail, truthful capabilities)');
