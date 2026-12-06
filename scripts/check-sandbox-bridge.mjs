                                                                                     
                                                                                          
                                                                                            
                                                                                            
                                                                                             
                                                                               
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const bridge = rd('electron/sandboxBridge.ts');
const bounty = rd('electron/tools/bounty.ts');
const labEngines = rd('electron/tools/labEngines.ts');
const advisory = rd('electron/tools/advisory.ts');
const reconKit = rd('electron/tools/reconKit.ts');
const main = rd('electron/main.ts');
const preload = rd('electron/preload.ts');
const fails = [];
const need = (c, m) => { if (!c) fails.push(m); };

                     
need(/export class SandboxBridge/.test(bridge), 'sandboxBridge must export SandboxBridge');
need(/spawn\('docker'/.test(bridge), 'bridge must invoke the docker CLI via spawn (arg array, no host shell)');
need(/async probe\(force = false\)/.test(bridge), 'bridge must expose a cached probe()');
need(/async ensureContainer\(workspaceDir: string, ports: number\[\] = \[\]\)/.test(bridge), 'bridge must expose ensureContainer with port publishing');
need(/if \(!\(await this\.probe\(\)\)\) return null;/.test(bridge), 'ensureContainer must return null when Docker is unavailable (graceful)');
need(/async exec\(/.test(bridge) && /return null;\s*\/\/ never throws|if \(!container\) return null;/.test(bridge), 'exec must return null (never throw) when the sandbox is unavailable');
need(/`apex-instance=\$\{this\.instanceId\}`/.test(bridge), 'containers must carry a per-instance ownership label');
need(/--memory', '2g'|--memory`|'--memory'/.test(bridge), 'containers must be memory-bounded (anti-bloat)');
need(/'-p', `\$\{port\}:\$\{port\}`/.test(bridge), 'ensureContainer must publish requested ports (localhost bridge)');
                                                                                               
need(/sweepOrphansOnBoot/.test(bridge) && /'status=exited'[\s\S]*?'status=created'/.test(bridge), 'boot sweep must filter to STOPPED containers only (never kill a live foreign lab)');
need(/async teardownAll\(\)/.test(bridge) && /label=apex-instance=\$\{this\.instanceId\}/.test(bridge), 'teardownAll must remove only THIS instance\'s containers');
need(/const execTag = `apexsbx-\$\{crypto\.randomBytes/.test(bridge), 'each sandbox exec must carry a random per-exec tag');
need(/pgrep -f "\$APEX_SBX_TAG"/.test(bridge)
  && /signal: 'TERM' \| 'KILL'/.test(bridge)
  && /pkill -\$\{signal\} -P "\$p"/.test(bridge), 'sandbox cancellation must target only the tagged exec subtree');
need(!/pkill -TERM -1/.test(bridge.replace(/old container-wide `pkill -TERM -1`/, '')), 'the old container-wide process kill must not remain executable');
need(/const container = `apex-nuclei-\$\{crypto\.randomBytes/.test(reconKit), 'nuclei runs must have a random per-run container name');
need(/\['rm', '-f', container\]/.test(reconKit), 'nuclei cancellation must remove only its exact named container');
need(!/docker ps -q --last 1/.test(reconKit), 'nuclei cleanup must never target whichever Docker container ran last');
need(/DOCKER_IMAGE_REF_RE = \/\^\[A-Za-z0-9\]/.test(bounty) && /isSafeDockerImageRef/.test(bounty), 'model-facing lab images must use a shared strict reference validator');
need(/if \(!isSafeDockerImageRef\(image\)\)/.test(labEngines), 'lab engines must validate every selected image before Docker execution');
need(!/^\s*image,\s*'sh'/m.test(bounty) && !/^\s*image,\s*'sh'/m.test(labEngines), 'user-selectable lab images must always follow a Docker option separator');
need(/'--', image, 'sh', '-lc'/.test(advisory), 'runtime dependency introspection must terminate Docker option parsing before its image');
need(/'--', image, '-silent'/.test(reconKit), 'nuclei must terminate Docker option parsing before its fixed image');

                         
need(/import \{ getSandboxBridge \} from '\.\/sandboxBridge\.js'/.test(main), 'main must import getSandboxBridge');
need(/const sandboxBridge = getSandboxBridge\(/.test(main), 'main must initialize the sandbox bridge');
need(/name: 'sandbox_exec'/.test(main) && /name: 'sandbox_status'/.test(main), 'main must define sandbox_exec + sandbox_status tools');
need(/sandbox_exec: 'high'/.test(main) && /sandbox_status: 'low'/.test(main), 'TOOL_RISK must classify the sandbox tools');
need(/if \(name === 'sandbox_exec'\)/.test(main), 'main must dispatch sandbox_exec');
need(/await sandboxBridge\.exec\(cmd, \{ workspaceDir/.test(main), 'sandbox_exec must call the bridge');
                                                                                    
need(/UNSANDBOXED — ran on your REAL machine/.test(main), 'sandbox_exec host fallback must carry a loud UNSANDBOXED notice');
need(/const hostR = await execBash\(cmd, hostCwd/.test(main), 'sandbox_exec must fall back to host execBash when the sandbox is unavailable');
need(/if \(name === 'sandbox_status'\)/.test(main), 'main must dispatch sandbox_status');
                                                                                  
                                                               
need(!/void sandboxBridge\.sweepOrphansOnBoot\(\)/.test(main), 'boot must NOT call sweepOrphansOnBoot (a docker call at boot auto-launches Docker Desktop)');
need(/private swept = false/.test(bridge) && /if \(!this\.swept\)[\s\S]{0,220}?sweepOrphansOnBoot\(\)/.test(bridge), 'orphan sweep must be LAZY (first sandbox use in ensureContainer), never at boot/idle');
need(/sandboxBridge\.teardownAll\(\)/.test(main), 'before-quit must tear down sandbox containers');
                                                                                
                                                                                       
const deadSandboxStatusBridgeAbsent = (mainSource, preloadSource) =>
  !/ipcMain\.handle\('sandbox:status'/.test(mainSource)
  && !/sandboxStatus:\s*\(force\?: boolean\)/.test(preloadSource);
need(deadSandboxStatusBridgeAbsent(main, preload), 'proven-dead sandbox status IPC/preload bridge must stay removed');
need(!deadSandboxStatusBridgeAbsent(
  main + "\nipcMain.handle('sandbox:status', () => null);",
  preload + "\nsandboxStatus: (force?: boolean) => null,",
), 'dead-bridge mutation tooth must detect a resurrected sandbox status bridge');

if (fails.length) {
  console.error('check-sandbox-bridge: FAIL');
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log('check-sandbox-bridge: OK');
