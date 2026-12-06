                                                                             
                   
  
                                                                            
                                                                                 
                                                                                 
                                                         
  
                                          
                                                                             
                                                                           
                                                    
                                                                               
                                                
                                                                              
                                                                               
                                   
                                                                             
  
                                                                           
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => {
  console.error(`check:http-mcp-auth-recovery FAIL: ${message}`);
  process.exit(1);
};
const section = (text, start, end) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  return from >= 0 && to > from ? text.slice(from, to) : '';
};

function inspect(text) {
  const errors = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };

                                                                             
  const registry = section(text, 'const mcpDegraded = new Map<', 'function operatorStandingOrdersBlock');
  const mark = section(text, 'function markMcpDegraded(', 'function clearMcpDegraded(');
  need(!!mark, 'markMcpDegraded must exist (the visible degraded state)');
  need(/needsSignIn: boolean/.test(mark) && /retrying: boolean/.test(mark),
    'a degraded state must distinguish operator-action-required from still-retrying');
  need(/mcpDegraded\.set\(name, state\)/.test(mark), 'the degraded state must be stored per server name');
                                                          
  need(/broadcastMcpStatus\(\)/.test(mark), 'entering a degraded state must broadcast MCP status to the UI');
                                                          
  need(/if \(!state\.retrying && !state\.notified\)/.test(mark),
    'a still-retrying transient failure must stay silent; only a terminal state notifies');
  need(/state\.notified = true/.test(mark), 'the notification must be gated by a once-per-episode flag');
  need(/notified: prev\?\.notified === true/.test(mark),
    'the once-flag must carry across an episode so backoff attempts cannot re-notify');
  need(/pushAppNotification\(/.test(mark), 'a terminal degraded state must actually notify the operator');
  need(/category: 'error'/.test(mark), 'the degraded notification must be categorised as an error');
  need(/\$\{name\}/.test(mark), 'the notification must name the failing server');
  need(/Sign-in required/.test(mark), 'a sign-in failure must say so in words the operator can act on');

  const clear = section(text, 'function clearMcpDegraded(', 'function mcpDegradedInfo(');
  need(/mcpDegraded\.delete\(name\)/.test(clear), 'recovery must clear the degraded state');

                                                                              
  const statusIpc = section(text, "ipcMain.handle('mcp:status'", "ipcMain.handle('mcp:call'");
  need(/degraded: mcpDegradedInfo\(name\)/.test(statusIpc) && /degraded: mcpDegradedInfo\(s\.name\)/.test(statusIpc),
    'mcp:status must report the degraded state for BOTH live and not-running servers');
  const connectorList = section(text, "const rows = servers.map((s) =>", 'on_demand servers (autostart:false)');
  need(/const degraded = mcpDegradedInfo\(s\.name\)/.test(connectorList),
    'connector_control list must expose the degraded state (running:false alone is indistinguishable from never-started)');

                                                                             
  const start = section(text, 'async function startHttpMcpServer(', 'async function startMcpServerCore(');
  const background = section(start, 'if (!opts?.interactive) {', 'const auth = await mcpRunOAuth');
  need(!!background, 'the background (non-interactive) auth branch must exist');
        
  need(/recordHttpMcpErrorOnce\(srv\.name, proc, `MCP \$\{srv\.name\}/.test(background),
    'a background auth failure must reach the durable error log, naming the server');
        
  need(/const scheduled = scheduleMcpRespawn\(srv\);/.test(background),
    'a transient auth failure must reuse the SHARED respawn policy, not a second scheduler');
  need(!/setTimeout\(/.test(background),
    'the auth path must not invent its own retry timer beside scheduleMcpRespawn');
              
  need(/markMcpDegraded\(srv\.name, \{ reason, needsSignIn: false, retrying: scheduled \}\)/.test(background),
    'a transient failure must report retrying EXACTLY as the shared budget decided');
  need(/markMcpDegraded\(srv\.name, \{ reason, needsSignIn: true, retrying: false \}\)/.test(background),
    'a hard sign-in failure must stop retrying and say it needs the operator');
  need(/if \(transient\) \{/.test(background), 'the auth path must branch on transient vs operator-action-required');
  need(!/mcpRunOAuth/.test(background), 'a background path must never open an interactive OAuth window');

                                                                       
  const respawn = section(text, 'function scheduleMcpRespawn(srv: MCPServer)', 'function stopMcpServer');
  need(/: boolean \{/.test(section(text, 'function scheduleMcpRespawn(srv: MCPServer)', '{\n  const attempts')) ||
    /function scheduleMcpRespawn\(srv: MCPServer\): boolean/.test(text),
    'scheduleMcpRespawn must report whether it actually scheduled a retry');
                                                                                 
                                                                                
                                                                               
                                                                                
                                                                            
                                                                              
                                                                      
  need(/if \(attempts > 3\) \{/.test(respawn), 'the fast respawn budget must remain a real ceiling');
  need(/return slowPending;/.test(respawn) || /return false;/.test(respawn),
    'an exhausted fast budget must report whether any retry is actually still scheduled');
  if (/return slowPending;/.test(respawn)) {
    need(/const slowPending = scheduleMcpSlowRecovery\(srv\);/.test(respawn),
      'the handoff value must come from the slow-recovery scheduler, never a hardcoded true');
    const slowMax = /const MCP_SLOW_RECOVERY_MAX\s*=\s*(\d+)\s*;/.exec(text);
    need(!!slowMax && Number(slowMax[1]) > 0 && Number(slowMax[1]) <= 10,
      'the slow-recovery lane must itself be bounded, or "retrying" could be claimed forever');
    need(/if \(used >= MCP_SLOW_RECOVERY_MAX\) return false;/.test(text),
      'the slow-recovery lane must return false once its own budget is spent');
  }

                                                                              
  const refresh = section(text, 'async function mcpRefreshTokenCore(', '// Consume a Streamable-HTTP SSE response body');
  need(/reason:/.test(refresh) && /transient:/.test(refresh),
    'a failed refresh must report WHY it failed and whether that cause is retryable');
  need(/transient: r\.status >= 500 \|\| r\.status === 429/.test(refresh),
    'only a 5xx/429 token endpoint is transient; a 4xx rejection needs the operator');
  const attach = section(text, 'let startupRefreshFailure', 'mcpProcesses.set(srv.name, proc);');
  need(/const expired = /.test(attach), 'the start path must know whether the stored token is genuinely expired');
  need(/\} else if \(!expired\) \{/.test(attach),
    'a token still inside the skew window may be reused; an EXPIRED one may not');
  need(!/\(await mcpRefreshToken\(srv\.name\)\) \|\| rec\.token/.test(text),
    'a failed refresh must never fall through to the known-expired token');
  need(/lastRefreshFailure/.test(attach), 'the refresh failure reason must be carried to the error the operator sees');

  return errors;
}

const errors = inspect(source);
if (errors.length) fail(errors.join('; '));

                                                                               
                                                                                 
                                                                           
function mutateInSection(text, start, end, pattern, replacement) {
  const from = text.indexOf(start);
  if (from < 0) return text;
  const to = text.indexOf(end, from + start.length);
  if (to <= from) return text;
  const slice = text.slice(from, to);
  const mutated = slice.replace(pattern, replacement);
  if (mutated === slice) return text;
  return text.slice(0, from) + mutated + text.slice(to);
}

const mutations = [
  ['degraded state is never recorded', (s) => s.replace('  mcpDegraded.set(name, state);', '  // mutation: forget it')],
  ['degraded state never reaches the UI', (s) => s.replace('  try { broadcastMcpStatus(); } catch {}\n  return state;', '  return state;')],
                                                                              
                                                                          
  ['operator is never notified', (s) => s.replace('      pushAppNotification({\n        title: `MCP server "${name}" is offline`,', '      void ({\n        title: `MCP server "${name}" is offline`,')],
  ['notification loses the once-gate (spams)', (s) => s.replace('  if (!state.retrying && !state.notified) {', '  if (true) {')],
  ['once-gate resets every episode', (s) => s.replace('    notified: prev?.notified === true,', '    notified: false,')],
  ['a still-retrying failure notifies anyway', (s) => s.replace('if (!state.retrying && !state.notified)', 'if (!state.notified)')],
  ['transient auth failure skips the shared respawn', (s) => s.replace('            const scheduled = scheduleMcpRespawn(srv);', '            const scheduled = true;')],
  ['transient auth failure claims a retry it never scheduled', (s) => s.replace('            markMcpDegraded(srv.name, { reason, needsSignIn: false, retrying: scheduled });', '            markMcpDegraded(srv.name, { reason, needsSignIn: false, retrying: true });')],
  ['hard auth failure keeps retrying (unbounded)', (s) => s.replace('            markMcpDegraded(srv.name, { reason, needsSignIn: true, retrying: false });', '            markMcpDegraded(srv.name, { reason, needsSignIn: true, retrying: true });')],
  ['auth failure stops reaching the durable error log', (s) => s.replace('          recordHttpMcpErrorOnce(srv.name, proc, `MCP ${srv.name}: ${e.message}`); // (a) durable log, named', '          // mutation: silent')],
  ['background path opens an OAuth window', (s) => s.replace('          if (transient) {', '          await mcpRunOAuth(srv.name, url, e.resourceMetadataUrl);\n          if (transient) {')],
                                                                               
                                                                                
                                        
  ['respawn budget stops reporting exhaustion', (s) => s.replace('    return slowPending;', '    return true;')],
                                                                               
                                          
  ['slow-recovery lane becomes unbounded', (s) => s.replace('  if (used >= MCP_SLOW_RECOVERY_MAX) return false;', '  if (false) return false;')],
  ['connector_control hides the degraded state', (s) => s.replace('          const degraded = mcpDegradedInfo(s.name);', '          const degraded = undefined;')],
                                                                               
                                                                             
                                                                                  
                                                                              
                                                                           
                                                                              
                                                            
  ['mcp:status hides the degraded state (not-running rows)',
    (s) => mutateInSection(s, "ipcMain.handle('mcp:status'", "ipcMain.handle('mcp:call'", /,\s*degraded: mcpDegradedInfo\(s\.name\)/, '')],
  ['mcp:status hides the degraded state (live rows)',
    (s) => mutateInSection(s, "ipcMain.handle('mcp:status'", "ipcMain.handle('mcp:call'", /,\s*degraded: mcpDegradedInfo\(name\)/, '')],
  ['failed refresh silently reuses the expired token', (s) => s.replace('      } else if (!expired) {', '      } else if (true) {')],
  ['refresh failure loses its reason', (s) => s.replace('      return { token: null, reason: `refresh rejected: HTTP ${r.status}`, transient: r.status >= 500 || r.status === 429 };', '      return { token: null };')],
  ['a 4xx refusal is treated as retryable', (s) => s.replace('transient: r.status >= 500 || r.status === 429', 'transient: true')],
];
for (const [name, mutate] of mutations) {
  const mutant = mutate(source);
  if (mutant === source) fail(`mutation fixture did not alter source: ${name}`);
  if (inspect(mutant).length === 0) fail(`mutation escaped guard: ${name}`);
}

console.log(`check:http-mcp-auth-recovery OK (${mutations.length} source mutations rejected)`);
