#!/usr/bin/env node
                                                                                
                                                                                
                                                                              
                                                                     
                                                                            
                                                                               










import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const source = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => { if (cond) ok(m); else { console.error('FAIL:', m); failures++; } };

function validate(src) {
  const assert = (cond, m) => { if (!cond) throw new Error(m); };

                                                                               
  const handshake = /const MCP_HANDSHAKE_TIMEOUT_MS\s*=\s*([\d_]+)\s*;/.exec(src);
  assert(!!handshake, 'cold-start handshake budget constant is missing');
  const handshakeMs = Number(String(handshake[1]).replace(/_/g, ''));
  assert(handshakeMs >= 60_000, `handshake budget ${handshakeMs}ms is back at a steady-state value; cold start needs headroom`);
  assert(handshakeMs <= 600_000, `handshake budget ${handshakeMs}ms is unbounded enough to hide a dead server`);
                                                                             
                                                                          
  const initAt = src.indexOf("await mcpSend(srv.name, 'initialize',");
  assert(initAt >= 0, 'stdio initialize handshake call not found');
  const toolsAt = src.indexOf("mcpSend(srv.name, 'tools/list'", initAt);
  assert(toolsAt > initAt, 'tools/list handshake call not found after initialize');
  const initCall = src.slice(initAt, toolsAt);
  assert(initCall.includes('MCP_HANDSHAKE_TIMEOUT_MS'), 'initialize does not use the cold-start budget');
  assert(/mcpSend\(srv\.name, 'tools\/list', \{\}, MCP_HANDSHAKE_TIMEOUT_MS\)/.test(src),
    'tools/list handshake does not use the cold-start budget');

                                                                               
  assert(/function scheduleMcpSlowRecovery\(/.test(src), 'slow-recovery lane is missing');
  const slowMax = /const MCP_SLOW_RECOVERY_MAX\s*=\s*(\d+)\s*;/.exec(src);
  assert(!!slowMax && Number(slowMax[1]) > 0 && Number(slowMax[1]) <= 10,
    'slow-recovery budget is missing or not a small finite number');
  const slowDelay = /const MCP_SLOW_RECOVERY_DELAY_MS\s*=\s*([^;]+);/.exec(src);
  assert(!!slowDelay, 'slow-recovery delay is missing');
  assert(/60_000|60000/.test(slowDelay[1]),
    'slow recovery must be minutes apart; seconds would just be the fast lane again');
  assert(/if \(used >= MCP_SLOW_RECOVERY_MAX\) return false;/.test(src),
    'slow recovery is unbounded, so a permanently broken server would retry forever');
  assert(/if \(mcpSlowRecoveryTimers\.has\(srv\.name\)\) return true;/.test(src),
    'slow recovery can stack concurrent timers for one server');
  assert(/scheduleMcpSlowRecovery\(srv\)/.test(src),
    'the spent fast budget does not hand off to the slow lane');

                                                                            
                                                                           
  const slowFn = src.slice(src.indexOf('function scheduleMcpSlowRecovery('),
    src.indexOf('function scheduleMcpSlowRecovery(') + 1400);
  assert(/timer\.unref\?\.\(\)/.test(slowFn), 'slow-recovery timer is not unref-ed and can hold the app open at quit');
  assert(/if \(mcpProcesses\.has\(srv\.name\) \|\| mcpIntentionalStop\.has\(srv\.name\)\) return;/.test(slowFn),
    'slow recovery can resurrect a server the operator explicitly stopped');
  const stopFn = src.slice(src.indexOf('function stopMcpServer('), src.indexOf('function stopMcpServer(') + 900);
  assert(/clearMcpSlowRecovery\(name\)/.test(stopFn), 'an explicit stop leaves a pending slow-recovery timer armed');
  assert(/opts\?\.interactive[\s\S]{0,200}?clearMcpSlowRecovery\(srv\.name\)/.test(src),
    'an explicit operator start does not reset the slow-recovery budget');
  assert(/MCP_STABLE_RUN_MS[\s\S]{0,400}?clearMcpSlowRecovery\(srv\.name\)/.test(src),
    'a stable run does not earn back the slow-recovery budget');
}

try {
  validate(source);
  ok('cold-start handshake budget is generous, bounded, and used by both handshake calls');
  ok('slow-recovery lane is bounded, minutes-spaced, unref-ed, and stop/start aware');
} catch (error) {
  console.error('FAIL:', error.message);
  failures++;
}

                                                           
const mutations = [
  ['handshake back to the steady-state budget', (s) => s.replace(/const MCP_HANDSHAKE_TIMEOUT_MS\s*=\s*[\d_]+\s*;/, 'const MCP_HANDSHAKE_TIMEOUT_MS = 30_000;')],
  ['initialize stops using the cold-start budget', (s) => s.replace('}, MCP_HANDSHAKE_TIMEOUT_MS);', '});')],
  ['slow recovery made unbounded', (s) => s.replace('if (used >= MCP_SLOW_RECOVERY_MAX) return false;', 'if (false) return false;')],
  ['slow recovery collapsed to seconds', (s) => s.replace(/const MCP_SLOW_RECOVERY_DELAY_MS\s*=\s*[^;]+;/, 'const MCP_SLOW_RECOVERY_DELAY_MS = 3000;')],
  ['fast budget no longer hands off', (s) => s.replace('const slowPending = scheduleMcpSlowRecovery(srv);', 'const slowPending = false;')],
  ['recovery timer holds the app open', (s) => s.replace('try { timer.unref?.(); } catch {}\n  mcpSlowRecoveryTimers.set', 'mcpSlowRecoveryTimers.set')],
  ['explicit stop leaves the timer armed', (s) => s.replace('  clearMcpSlowRecovery(name);\n', '\n')],
  ['concurrent timers allowed to stack', (s) => s.replace('if (mcpSlowRecoveryTimers.has(srv.name)) return true;', '')],
];

for (const [name, mutate] of mutations) {
  let rejected = false;
  try { validate(mutate(source)); } catch { rejected = true; }
  expect(rejected, `mutation tooth bites: ${name}`);
}

if (failures) {
  console.error(`check-mcp-connector-recovery: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-mcp-connector-recovery: PASS (${mutations.length}/${mutations.length} mutation teeth; ${relative(root, mainPath)})`);
