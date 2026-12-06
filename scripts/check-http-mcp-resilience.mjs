                                                                                 
                                                                              
                                                                               
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => {
  console.error(`check:http-mcp-resilience FAIL: ${message}`);
  process.exit(1);
};
const section = (text, start, end) => {
  const from = text.indexOf(start);
  const to = text.indexOf(end, from + start.length);
  return from >= 0 && to > from ? text.slice(from, to) : '';
};
const count = (text, pattern) => (text.match(pattern) || []).length;

function inspect(text) {
  const errors = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };
  const conn = section(text, 'interface HttpMcpConn {', 'interface McpProcess {');
  const proc = section(text, 'interface McpProcess {', 'const mcpProcesses');
  const recovery = section(text, 'async function reinitializeHttpMcpSession(', '// Send one JSON-RPC message');
  const send = section(text, 'function httpMcpSend(', '// Best-effort end of a remote MCP session');
                                                                             
                                                                         
                                                                            
  const start = section(text, 'async function startHttpMcpServer(', 'async function startMcpServerCore(');
  const respawn = section(text, 'const mcpRespawnAttempts', '// Persist a server');

  need(/reinitializePromise\?:\s*Promise<void>/.test(conn), 'HTTP connection must own one reinitializePromise single-flight');
  need(/httpErrorRecorded\?:\s*boolean/.test(proc), 'MCP process must dedupe durable HTTP error records');

  need(/expiredSessionId: string/.test(recovery), 'session recovery must identify the exact expired session observed by the caller');
  need(/if \(conn\.sessionId && conn\.sessionId !== expiredSessionId\) return/.test(recovery), 'a late concurrent 404 must preserve a session another caller already renewed');
  need(/if \(!conn\.reinitializePromise\)/.test(recovery), 'session re-initialize must be single-flighted');
  need(/conn\.sessionId = undefined/.test(recovery), '404 recovery must clear the expired session id before initialize');
  need(/conn\.reinitializePromise = \(async \(\) =>/.test(recovery), 'single-flight promise must wrap the initialize handshake');
  need(/'initialize'[\s\S]*protocolVersion:[\s\S]*clientInfo: \{ name: 'Apex', version: '0\.1\.0' \}/.test(recovery), '404 recovery must send a fresh InitializeRequest');
  need(/'notifications\/initialized'/.test(recovery), '404 recovery must finish the initialized notification handshake');
  need(count(recovery, /httpMcpSend\(/g) === 2 && count(recovery, /, false\)/g) === 2, 'recovery handshake sends must disable recursive session recovery');
  need(/\.finally\(\(\) => \{ conn\.reinitializePromise = undefined; \}\)/.test(recovery), 'single-flight promise must clear after settlement');

  need(/allowSessionRecovery = true/.test(send), 'each httpMcpSend call must carry a one-recovery-attempt gate');
  need(/let sentSessionId: string \| undefined/.test(send) && /sentSessionId = conn\.sessionId/.test(send), '404 handling must test the session id actually sent');
  need(/if \(res\.status === 404 && sentSessionId && allowSessionRecovery\)/.test(send), '404 with a sent session id must enter bounded recovery');
  need(count(send, /await reinitializeHttpMcpSession\(name, p, sentSessionId\)/g) === 1, 'the original request may re-initialize at most once and must identify its expired session');
  need(/session expired and re-initialize failed/.test(send), 'failed recovery must preserve a clear session-expiry failure note');
  need(/const originalError = await httpMcpResponseError\(res\)/.test(send), 'failed recovery must retain the original HTTP error text');

  const hard401 = section(send, "if (res.status === 401) {\n        const authError", 'throw authError;');
  need(/p\.ready = false/.test(hard401), 'a hard mid-session 401 must set ready=false');
  need(/broadcastMcpStatus\(\)/.test(hard401), 'a hard mid-session 401 must broadcast MCP status');
  need(/recordHttpMcpErrorOnce\(name, p, authError\.message/.test(hard401), 'a hard mid-session 401 must record one durable error');
  need(/start the server to log in/.test(hard401), 'hard 401 rejection must plainly tell the operator how to sign in');

  need(/if \(!opts\?\.interactive\) \{[\s\S]{0,220}?proc\.ready = false;[\s\S]{0,120}?broadcastMcpStatus\(\);[\s\S]{0,180}?recordHttpMcpErrorOnce/.test(start), 'non-interactive auth-required start must degrade, broadcast, and record without OAuth');
                                                                                 
                                                                                 
                                                                                    
                                                                                  
  const nonInteractiveAuth = section(start, 'if (!opts?.interactive) {', 'const auth = await mcpRunOAuth');
  need(!!nonInteractiveAuth, 'the non-interactive auth-required branch must exist');
  need(!/mcpRunOAuth/.test(nonInteractiveAuth), 'non-interactive auth-required start must never open OAuth from a background path');
  need(/mcpProcesses\.delete\(srv\.name\)/.test(nonInteractiveAuth), 'non-interactive auth-required start must not leave a phantom running server');
  need(/markMcpDegraded\(srv\.name, \{ reason, needsSignIn: true, retrying: false \}\)/.test(nonInteractiveAuth), 'a hard auth failure must enter a visible degraded state that stops retrying');
  need(/const scheduled = scheduleMcpRespawn\(srv\);[\s\S]{0,320}?markMcpDegraded\(srv\.name, \{ reason, needsSignIn: false, retrying: scheduled \}\)/.test(nonInteractiveAuth), 'a transient auth failure must use the shared bounded respawn and report whether it is still retrying');
  need(/return \{ ok: false, error: reason, tools: 0 \}/.test(nonInteractiveAuth), 'non-interactive auth-required start must return the real failure reason');

  const startCatch = section(start, '} catch (err) {', '\n  }\n}');
  need(/const authRequired = err instanceof McpAuthRequired/.test(startCatch), 'HTTP start catch must distinguish auth-required failures');
  need(/broadcastMcpStatus\(\)/.test(startCatch) && /recordHttpMcpErrorOnce/.test(startCatch), 'HTTP start failure must broadcast and enter the durable error log');
  need(/if \(!authRequired\) \{[\s\S]{0,320}?scheduleMcpRespawn\(srv\)/.test(startCatch), 'transient HTTP start failure must schedule bounded respawn');
  need(!/if \(authRequired\)[\s\S]{0,240}?scheduleMcpRespawn\(srv\)/.test(startCatch), 'auth-required HTTP start must not respawn-loop');
  need(/\} else \{[\s\S]{0,240}?markMcpDegraded\(srv\.name, \{ reason: message, needsSignIn: true, retrying: false \}\)/.test(startCatch), 'an auth-required start failure must still be visible as degraded instead of vanishing');

  need(/const MCP_STABLE_RUN_MS = 60_000/.test(respawn), 'MCP stable-run window must remain 60 seconds');
  need(/if \(attempts > 3\)/.test(respawn), 'MCP respawn budget must remain three attempts');
  need(/2000 \* Math\.pow\(2, attempts - 1\)/.test(respawn), 'MCP respawn backoff must remain exponential from two seconds');
  need(/if \(mcpProcesses\.has\(srv\.name\) \|\| mcpIntentionalStop\.has\(srv\.name\)\) return/.test(respawn), 'respawn must still stop for a running or intentionally stopped server');
  need(count(start, /mcpRespawnAttempts\.delete\(srv\.name\)/g) === 1, 'HTTP respawn budget may be cleared only on successful ready');
  return errors;
}

const errors = inspect(source);
if (errors.length) fail(errors.join('; '));

const mutations = [
  ['expired session id is not cleared', (s) => s.replace('    conn.sessionId = undefined; // initialize without the expired Mcp-Session-Id', '    // mutation: keep the expired session id')],
  ['late concurrent 404 clears a newly renewed session', (s) => s.replace('  if (conn.sessionId && conn.sessionId !== expiredSessionId) return;', '  // mutation: clear even a newly renewed session')],
  ['single-flight gate is removed', (s) => s.replace('  if (!conn.reinitializePromise) {', '  if (true) {')],
  ['per-call recovery bound is removed', (s) => s.replace('allowSessionRecovery = true', 'allowSessionRecovery = false')],
  ['hard 401 no longer degrades readiness', (s) => s.replace("        p.ready = false; // hard 401: connected transport now needs operator sign-in", "        // mutation: leave ready true")],
                                                                            
                                                                               
                                      
  ['transient HTTP start no longer respawns', (s) => s.replace('      const scheduled = scheduleMcpRespawn(srv);\n      markMcpDegraded(srv.name, { reason: message, needsSignIn: false, retrying: scheduled });', '      // mutation: transient failure stays dead')],
  ['auth-required HTTP start respawns', (s) => s.replace('    if (!authRequired) {', '    if (authRequired) {')],
  ['background auth failure stops surfacing a degraded state', (s) => s.replace('            markMcpDegraded(srv.name, { reason, needsSignIn: true, retrying: false });', '            // mutation: vanish silently')],
  ['background auth failure skips the shared respawn policy', (s) => s.replace('            const scheduled = scheduleMcpRespawn(srv);', '            const scheduled = true;')],
  ['background auth failure stops recording a durable error', (s) => s.replace('          recordHttpMcpErrorOnce(srv.name, proc, `MCP ${srv.name}: ${e.message}`); // (a) durable log, named', '          // mutation: no durable record')],
  ['respawn budget is weakened', (s) => s.replace('if (attempts > 3) {', 'if (attempts > 30) {')],
  ['stable-run circuit breaker is weakened', (s) => s.replace('const MCP_STABLE_RUN_MS = 60_000;', 'const MCP_STABLE_RUN_MS = 0;')],
];
for (const [name, mutate] of mutations) {
  const mutant = mutate(source);
  if (mutant === source) fail(`mutation fixture did not alter source: ${name}`);
  if (inspect(mutant).length === 0) fail(`mutation escaped guard: ${name}`);
}

console.log(`check:http-mcp-resilience OK (${mutations.length} source mutations rejected)`);
