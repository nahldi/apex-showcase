                                                  
                                                                                   
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (p) => readFileSync(path.join(root, p), 'utf8');
const types = R('src/types.ts');
const main = R('electron/main.ts');
const preload = R('electron/preload.ts');
const app = R('src/App.tsx');
const modal = R('src/components/RoutinesModal.tsx');
const fail = (m) => { console.error(`check-routine-origin-session: FAIL - ${m}`); process.exit(1); };

function originRoutingInvariant(source) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let fire = null;
  const autonomousCalls = [];
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'fireRoutineNow') fire = node;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'runAutonomousRoutineOnce') {
      autonomousCalls.push(node);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!fire) return false;

  const start = fire.getStart(sf);
  const end = fire.end;
  const insideFire = (pos) => pos >= start && pos < end;
  const fireText = fire.getText(sf);
  const eventMatches = [...source.matchAll(/['"]routine:(?:origin-send|spawn-session|fire)['"]/g)];
  const originMatches = eventMatches.filter((m) => m[0].includes('origin-send'));
  if (originMatches.length !== 1 || !insideFire(originMatches[0].index)) return false;
  if (eventMatches.some((m) => !insideFire(m.index))) return false;
  if (autonomousCalls.length !== 1 || autonomousCalls.some((call) => !insideFire(call.getStart(sf)))) return false;

  const acceptedSources = new Set();
  const sourceType = fire.parameters[1]?.type;
  if (sourceType) {
    const collectSourceLiterals = (node) => {
      if (ts.isLiteralTypeNode(node) && ts.isStringLiteral(node.literal)) acceptedSources.add(node.literal.text);
      ts.forEachChild(node, collectSourceLiterals);
    };
    collectSourceLiterals(sourceType);
  }
  const allTriggerKinds = ['schedule', 'command', 'prompt', 'agent', 'http', 'mcp_tool'];
  return allTriggerKinds.every((kind) => acceptedSources.has(kind))
    && /mode === 'origin-session' && !routineOriginSessionUsable\(r\.originSessionId \|\| sessionId\)[\s\S]*pauseRoutineMissingOrigin\(r\)/.test(fireText)
    && /if \(mode === 'origin-session'\)[\s\S]*const sid = r\.originSessionId \|\| sessionId;[\s\S]*routine:origin-send['"][\s\S]*sessionId:\s*sid/.test(fireText);
}

                                            
if (!/RoutineMode =[^\n]*'origin-session'/.test(types)) fail("RoutineMode must include 'origin-session'");
if (!/originSessionId\?: string;/.test(types) || !/workspaceDir\?: string;/.test(types)) {
  fail('Routine must carry originSessionId + workspaceDir');
}
if (!/onOriginSend: \(cb:[\s\S]{0,160}sessionId\?: string/.test(types)) fail('types must declare routine.onOriginSend');

                                                                           
if (!/mode\?: 'inject' \| 'spawn-session' \| 'autonomous-headless' \| 'origin-session';/.test(main)) {
  fail('ScheduledRoutine.mode must include origin-session');
}
if (!/function routineOriginSessionUsable\(/.test(main)) fail('main must validate the origin session exists + not archived');
if (!/function pauseRoutineMissingOrigin\(/.test(main)) fail('main must pause+notify (never spawn) when the origin session is gone');
                                                             
if (!/function pauseRoutineMissingOrigin\([\s\S]{0,220}r\.enabled = false;[\s\S]{0,160}notifyRoutineFailure/.test(main)) {
  fail('pauseRoutineMissingOrigin must set enabled=false + notify (soft pause, not a spawn)');
}
                                                                              
                                                                               
                             
if (!originRoutingInvariant(main)) {
  fail('fireRoutineNow must be the single execution path for every trigger and must send routine:origin-send only after origin validation');
}
const mutatedOriginSend = main.replace("'routine:origin-send'", "'routine:origin-send-broken'");
if (mutatedOriginSend === main) fail('mutation setup could not find the consolidated origin-session delivery');
if (originRoutingInvariant(mutatedOriginSend)) fail('mutation tooth failed: a broken origin-session delivery was accepted');

                          
if (!/onOriginSend:[\s\S]{0,160}ipcRenderer\.on\('routine:origin-send'/.test(preload)) {
  fail('preload must bridge routine:origin-send -> onOriginSend');
}

                                                                                 
const handler = app.match(/onOriginSend\(\(info\) => \{[\s\S]{0,1100}?\}\);/);
if (!handler) fail('App.tsx must register routine.onOriginSend');
if (/newSession\(/.test(handler[0])) fail('the origin-send handler must NOT create a new session');
if (!/cab:remote-send/.test(handler[0]) || !/queueDrain\.notifyTurnEnded/.test(handler[0])) {
  fail('the origin-send handler must deliver via cab:remote-send (active) + queueDrain (background)');
}
if (!/offOriginSend\(\)/.test(app)) fail('App.tsx must clean up the origin-send listener');

                                                                                   
if (!/mode: active \? 'origin-session' : 'inject'/.test(modal)) fail('startNew must default to origin-session with the active session');
if (!/originSessionId: active\?\.id/.test(modal)) fail('startNew must capture the active session id');
if (!/permissionMode: \(active\?\.permissionMode/.test(modal)) fail("startNew must capture the active session's permissionMode (bypass)");
if (!/id: 'origin-session',/.test(modal)) fail('the mode picker must offer origin-session');
if (!/r\.workspaceDir\.split\(\/\[\\\\\/\]\/\)/.test(modal)) fail('the routine card must show the workspace basename');

                                                                                 
                                                                          
if (!/const SAFE_PERM_MODES = new Set\(\['default', 'plan', 'acceptEdits', 'auto'\]\);/.test(main)) {
  fail('create_routine SAFE_PERM_MODES firewall must exclude bypassPermissions/dontAsk');
}
if (!/mode: 'autonomous-headless',[\s\S]{0,400}permissionMode: safePerm/.test(main)) {
  fail('agent-created routines must be forced to autonomous-headless with clamped perms');
}

console.log('check-routine-origin-session: OK');
