                                                                        
                                                                        
                                                                              
                                            
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const owner = fs.readFileSync(path.join(root, 'electron', 'codexAppServerOwnership.ts'), 'utf8').replace(/\r\n/g, '\n');
const fail = (message) => { throw new Error(`check:codex-sqlite-heal FAIL: ${message}`); };
const need = (text, re, message) => { if (!re.test(text)) fail(message); };
const forbid = (text, re, message) => { if (re.test(text)) fail(message); };

need(src, /import \{[\s\S]{0,180}CodexAppServerOwnership[\s\S]{0,180}from '\.\/codexAppServerOwnership\.js';/,
  'main must import the exact-identity ownership layer');
need(src, /const codexAppServerOwnership = new CodexAppServerOwnership\(\{ home: apexCodexHome \}\);/,
  'ownership must be scoped to the isolated Apex CODEX_HOME');
const acquireAt = src.indexOf('const permit = await codexAppServerOwnership.acquire();');
const spawnAt = src.indexOf('child = spawn(command, args, {', acquireAt);
const bindAt = src.indexOf('await codexAppServerOwnership.bindRoot(permit, spawnedPid);', spawnAt);
const initializeAt = src.indexOf("await this.rawRequest('initialize'", bindAt);
if (!(acquireAt >= 0 && acquireAt < spawnAt && spawnAt < bindAt && bindAt < initializeAt)) {
  fail('startProcess must acquire before spawn and bind the exact root before initialize');
}
need(src, /const ownershipBarrier = this\.beginExactTeardown\(exitedChild, false\);/,
  'the exact ChildProcess exit event must settle its paired lease');
need(src, /private beginExactTeardown\([\s\S]{0,1200}requestStop \? await this\.stopExactChildAndConfirm\(child\) : true;[\s\S]{0,240}this\.settleOwnedRootAfterDeath\(child\)/,
  'awaited teardown must settle the lease only after exact child death is confirmed');
need(src, /if \(!owned \|\| owned\.child !== child \|\| !deathConfirmed\) return false;/,
  'lease release must be child-bound and death-confirmed');
need(src, /ownership lease preserved/,
  'unconfirmed teardown must explicitly preserve ownership');

                                                                                
                                                                               
need(src, /private exitRecoveryChain: Promise<void> = Promise\.resolve\(\);/,
  'serialized exit recovery chain missing');
need(src, /private queueBridgeRecovery\(reason: string,[\s\S]{0,120}\): Promise<void>[\s\S]{0,1400}this\.exitRecoveryChain = next\.catch/,
  'exit recovery is not serialized');
need(src, /private onExit\([\s\S]{0,1400}this\.queueBridgeRecovery\(err\.message, ownershipBarrier\);/,
  'onExit must route through the single recovery chain');
need(src, /private disconnectBridgeForRecovery[\s\S]{0,900}beginExactTeardown\(child, true\)[\s\S]{0,420}queueBridgeRecovery\(reason, ownershipBarrier\)/,
  'transport recovery must await exact teardown/lease settlement before replacement');
need(src, /private recoverBridge[\s\S]{0,320}return this\.disconnectBridgeForRecovery\(reason\)[\s\S]{0,320}this\.queuedRecovery\.promise/,
  'callers must await the ownership-gated recovery promise');

for (const [re, label] of [
  [/reapCodexAppServerOrphans/, 'global Codex orphan scan'],
  [/collectSiblingCodexAppServerPids/, 'sibling directory scan'],
  [/reapStaleCodexAppServerFromPidfile/, 'PID-only pre-spawn reaper'],
  [/taskkillCodexTree/, 'image/PID Codex taskkill helper'],
  [/codexAppServerPidImage/, 'image-name PID classifier'],
  [/CODEX_APPSERVER_REAP_/, 'legacy reap loop'],
  [/APEX_APPSERVER_REAP_DRYRUN/, 'legacy global-scan switch'],
  [/registerChildPid\([^\n]*['"]codex['"]/, 'generic child registry Codex registration'],
]) forbid(src, re, `${label} must stay removed`);

need(src, /type ApexChildKind = 'mcp' \| 'bg' \| 'shell' \| 'remote';/,
  'generic child kinds must exclude codex');
need(src, /const current = a\.filter\(\(entry\) => entry\?\.kind !== 'codex'\);/,
  'legacy generic codex rows must be dropped before any kill sweep');

                                                                  
forbid(owner, /taskkill|process\.kill|kill\s*\(/i, 'ownership module must never signal a process');
forbid(owner, /Name='node\.exe'|Name='codex\.exe'|Get-Process|ps aux|Win32_Process\s*\|/i,
  'ownership module must never enumerate processes');
need(owner, /Win32_Process -Filter \\"ProcessId=\$\{pid\}\\"/,
  'Windows ownership probe must query one exact PID');
need(owner, /status: 'live-orphan'/, 'exact live leftover root must classify as blocking');
need(owner, /Apex did not stop any process\./, 'blocking errors must state the zero-kill contract');

for (const banned of ['healCorruptCodexStateDb', 'corrupt-state-backup', "codexAuthLog('sqlite-state-heal'"]) {
  if (src.includes(banned)) fail(`stale DB-rotate remedy remains: ${banned}`);
}

console.log('check:codex-sqlite-heal OK - exact-identity ownership blocks unsafe leftovers; no scans, kills, or DB rotation');
