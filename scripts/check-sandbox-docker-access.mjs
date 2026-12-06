import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');

function assertContract(bridge, main, pkg) {
  const errors = [];
  const need = (condition, message) => { if (!condition) errors.push(message); };
  const section = (start, end) => bridge.slice(bridge.indexOf(start), bridge.indexOf(end, bridge.indexOf(start) + start.length));
  const probe = section('async probe(force = false)', 'private keyFor(');
  const socket = section('private dockerSocketSource()', 'private async ensureDockerAccessImage()');

  need(/dockerAccess: \{[\s\S]{0,240}?supported: boolean;[\s\S]{0,240}?transport: 'unix-socket' \| null;[\s\S]{0,240}?reason: string \| null;/.test(bridge),
    'sandbox status must expose structured Docker-access support and diagnostics');
  need(/\{\{\.Server\.Version\}\}\|\{\{\.Server\.Os\}\}\|\{\{\.Client\.Context\}\}/.test(bridge),
    'the host probe must distinguish Linux and Windows engines and capture the active context');
  need(/'context', 'inspect'[\s\S]{0,160}?'\{\{\.Endpoints\.docker\.Host\}\}'/.test(bridge),
    'Docker access must inspect the active context endpoint instead of guessing a host transport');
  need(/if \(this\.engineOs !== 'linux'\)[\s\S]{0,220}?(?:Windows containers|Linux Docker engine)/.test(probe),
    'a Windows engine must fail with an actionable Linux-engine diagnostic');
  need(/if \(this\.engineOs !== 'linux'\)/.test(socket),
    'Docker socket selection must independently reject a non-Linux engine');
  need(/process\.platform === 'win32'[\s\S]{0,300}?startsWith\('npipe:\/\/'\)[\s\S]{0,160}?\/var\/run\/docker\.sock/.test(socket),
    'Docker Desktop Linux mode must use its VM Unix socket inside the Linux sandbox');
  need(/not a local Docker Desktop named pipe/.test(socket),
    'remote Windows Docker contexts must not be silently redirected to a local daemon');
  need(/FROM docker:\$\{cliVersion\}-cli AS docker_cli[\s\S]{0,180}?COPY --from=docker_cli \/usr\/local\/bin\/docker/.test(bridge),
    'Docker access must add a server-compatible Linux Docker CLI without replacing the configured sandbox image');
  need(/private keyFor\(workspaceDir: string\)[\s\S]{0,180}?update\(\(workspaceDir \|\| 'default'\)\.toLowerCase\(\)\)/.test(bridge),
    'the original workspace key must remain stable so existing sandbox scratch data survives');
  need(/containerKeyFor\(workspaceDir: string, dockerAccess: boolean\)[\s\S]{0,220}?dockerAccess \? `\$\{workspaceKey\}-docker-\$\{this\.instanceId\}` : workspaceKey/.test(bridge),
    'Docker-enabled containers must use separate, per-instance ownership keys');
  need(/const scratch = await this\.touchWorkspaceScratch\(workspaceDir\)/.test(bridge),
    'both capability variants must share the existing persistent workspace scratch directory');
  need(/async ensureContainerWithCapabilities\(workspaceDir: string, ports: number\[\] = \[\], dockerAccess = false\)/.test(bridge),
    'container creation must accept an opt-in Docker capability flag');
  need(/const dockerSpec = dockerAccess \? await this\.ensureDockerAccessImage\(\) : null;[\s\S]{0,180}?if \(dockerAccess && !dockerSpec\) \{[\s\S]{0,120}?return null;/.test(bridge),
    'Docker setup must run only when requested and fail gracefully when unavailable');
  need(/if \(dockerSpec\) \{[\s\S]{0,240}?'--mount'[\s\S]{0,160}?target=\/var\/run\/docker\.sock[\s\S]{0,160}?DOCKER_HOST=unix:\/\/\/var\/run\/docker\.sock/.test(bridge),
    'the host socket and DOCKER_HOST must be added only to Docker-capable containers');
  need(/docker\?: boolean/.test(bridge) && /opts\.docker === true/.test(bridge),
    'SandboxBridge.exec must carry the opt-in Docker flag to container creation');
  need(/private shuttingDown = false/.test(bridge) && /if \(this\.shuttingDown\) return null;/.test(bridge),
    'container creation must stop once teardown begins');
  need(/if \(this\.shuttingDown\) \{[\s\S]{0,180}?\['rm', '-f', name\][\s\S]{0,180}?return null;/.test(bridge),
    'a container that finishes starting during teardown must remove itself');
  need(/async teardownAll\(\): Promise<void> \{[\s\S]{0,100}?this\.shuttingDown = true;/.test(bridge),
    'teardown must latch shutdown before it snapshots owned containers');

  need(/docker: \{ type: 'boolean'/.test(main), 'sandbox_exec schema must expose the Docker capability flag');
  need(/const dockerAccess = input\.docker === true/.test(main) && /docker: dockerAccess/.test(main),
    'sandbox_exec dispatch must pass the normalized Docker capability flag');
  need(/docker-host-access/.test(main), 'Docker-capable command output must visibly disclose host daemon access');
  need(/st\.dockerAccess\.reason/.test(main), 'Docker setup failure must surface its precise diagnostic');
  need(pkg.scripts?.['check:sandbox-docker-access'] === 'node scripts/check-sandbox-docker-access.mjs',
    'package.json must register check:sandbox-docker-access in the check chain');

  if (errors.length) throw new Error(errors.join('\n'));
}

const bridge = read('electron/sandboxBridge.ts');
const main = read('electron/main.ts');
const pkg = JSON.parse(read('package.json'));

try {
  assertContract(bridge, main, pkg);
} catch (error) {
  console.error(`check:sandbox-docker-access FAIL\n${error.message}`);
  process.exit(1);
}

const mutants = [
  ['dispatch flag', main.replace('docker: dockerAccess', 'docker: false')],
  ['capability key', bridge.replace('dockerAccess ? `${workspaceKey}-docker-${this.instanceId}` : workspaceKey', 'workspaceKey')],
  ['shared scratch', bridge.replace('const scratch = await this.touchWorkspaceScratch(workspaceDir);', 'const scratch = this.scratchFor(key);')],
  ['engine guard', bridge.replaceAll("if (this.engineOs !== 'linux')", 'if (false)')],
  ['socket mount', bridge.replace("'--mount', `type=bind,source=${dockerSpec.socketSource},target=/var/run/docker.sock`,", '')],
  ['teardown latch', bridge.replace('this.shuttingDown = true;', '')],
];
for (const [label, mutant] of mutants) {
  const mutatedBridge = label === 'dispatch flag' ? bridge : mutant;
  const mutatedMain = label === 'dispatch flag' ? mutant : main;
  if (mutant === (label === 'dispatch flag' ? main : bridge)) throw new Error(`removal mutant did not alter source: ${label}`);
  let rejected = false;
  try { assertContract(mutatedBridge, mutatedMain, pkg); } catch { rejected = true; }
  if (!rejected) throw new Error(`guard accepted removal mutant: ${label}`);
}

console.log(`check:sandbox-docker-access PASS (${mutants.length} removal mutants rejected)`);
