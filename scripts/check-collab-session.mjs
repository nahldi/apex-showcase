import fs from 'node:fs';

function read(path) {
  return fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

const server = read('electron/collabServer.ts');
const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const protocol = read('src/lib/collab/protocol.ts');
const bridge = read('src/components/collab/CollabHostBridge.tsx');
const modal = read('src/components/CollabSessionModal.tsx');
const app = read('src/App.tsx');
const sessionsBar = read('src/components/SessionsBar.tsx');
const leftRail = read('src/components/LeftRailSessions.tsx');
const chatPane = read('src/components/ChatPane.tsx');
const slash = read('src/lib/slashCommands.ts');
const pkg = read('package.json');

assert(/createShare/.test(server) && /sendSignalToPeer/.test(server), 'collab server must create shares and send signals');
assert(/EventSource/.test(server) && /RTCPeerConnection/.test(server), 'guest shell must use SSE signaling and WebRTC');
assert(/cab-collab-session-v1/.test(server), 'guest data channel must use stable protocol name');
assert(/crypto\.randomBytes/.test(server), 'share tokens must be random');
assert(/normalizeBindHost/.test(server) && /targetBindHost !== bindHost/.test(server), 'collab server must guard bind-mode changes');
assert(/stop active shares before switching/.test(server), 'collab server must fail clearly when active shares block rebind');
assert(/pendingSignals/.test(server) && /flushPendingSignals/.test(server), 'collab signaling must queue host answers until SSE is attached');
assert(/sseReadyPromise/.test(server), 'guest shell must wait for SSE hello before sending an offer');

assert(/collab:start/.test(main) && /collab:stop/.test(main) && /collab:sendSignal/.test(main), 'main must expose collab IPC');
assert(/stopCollabServer/.test(main), 'main must stop collab server on quit');
assert(/collab:\s*\{[\s\S]*start:[\s\S]*sendSignal:[\s\S]*onSignal:/.test(preload), 'preload must expose collab API');
assert(/CollabShareStatus/.test(types) && /CollabSignalEnvelope/.test(types), 'types must expose collab shapes');

assert(/projectSessionForCollab/.test(protocol), 'collab protocol must project sessions');
assert(/providerState/.test(protocol) && /enabledMcpTools/.test(protocol) && /workspaceDir/.test(protocol), 'projection must explicitly consider sensitive fields');
assert(/includeToolDetails/.test(protocol), 'projection must gate tool details');
assert(/opts\.includeToolDetails && m\.toolCalls\?\.length/.test(protocol), 'projection must only include tool calls when details are enabled');
assert(!/:\s*m\.toolCalls\?\.map\(\(tc\)\s*=>\s*\(\{\s*id:\s*tc\.id/.test(protocol), 'default projection must not leak tool call ids or names');

assert(/RTCPeerConnection/.test(bridge) && /makeSnapshot/.test(bridge), 'host bridge must answer WebRTC and send projected snapshots');
assert(/CollabSessionModal/.test(modal) && /Start LAN/.test(modal), 'collab modal must expose local/LAN share controls');
assert(/CollabHostBridge/.test(app) && /CollabSessionModal/.test(app), 'App must mount bridge and modal');
assert(/Share live session/.test(sessionsBar) && /Share live session/.test(leftRail), 'session context menus must expose share');
assert(/Share2/.test(chatPane) && /cab:open-collab-session/.test(chatPane), 'ChatPane header must expose share action');
assert(/\/collab/.test(slash) && /\/share/.test(slash), 'slash commands must expose collab/share');
assert(/"check:collab-session": "node scripts\/check-collab-session\.mjs"/.test(pkg), 'package.json must register check:collab-session');

console.log('collab session contract OK');
