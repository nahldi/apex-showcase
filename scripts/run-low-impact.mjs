                                                                               
                                                                               
                                                                                  
                                                                      
import { availableParallelism, constants as osConstants, setPriority } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

                                                                             
                                                                                 
                                                                                 
                                                                           
                                                                                 
                                                                            
                                                         
export const LOW_IMPACT_CPU_CEILING = 8;
export function lowImpactCpuBudget(logical = availableParallelism()) {
  const available = Math.max(1, Math.floor(Number(logical) || 1));
  return Math.min(LOW_IMPACT_CPU_CEILING, Math.max(1, Math.floor(available / 2)));
}

export function windowsAffinityMask(cpus) {
  const count = Math.max(1, Math.min(32, Math.floor(Number(cpus) || 1)));
  return ((1n << BigInt(count)) - 1n).toString(16).toUpperCase();
}

export function resolveLowImpactCommand(commandArgs, options = {}) {
  const lifecycleEvent = String(options.lifecycleEvent ?? process.env.npm_lifecycle_event ?? '');
  const execPath = options.execPath || process.execPath;
  const scriptsDir = options.scriptsDir || path.dirname(fileURLToPath(import.meta.url));
  const args = [...commandArgs];
  const executableName = path.basename(String(args[0] || '')).toLowerCase();
  const isNpm = executableName === 'npm' || executableName === 'npm.cmd';

  if (lifecycleEvent === 'package:prod') {
    throw new Error('npm run package:prod is disabled because it cannot create production bytes. Use npm run publish:prod.');
  }

  if (isNpm && args[1] === 'run' && args[2] === 'internal:publish-prod') {
    const publisherArgs = args.slice(3);
    if (publisherArgs[0] === '--') publisherArgs.shift();
    return {
      executable: execPath,
      args: [path.join(scriptsDir, 'publish-update.mjs'), ...publisherArgs],
    };
  }

  return { executable: args[0], args: args.slice(1) };
}

export async function runLowImpact(args) {
  const split = args.indexOf('--');
  const commandArgs = split >= 0 ? args.slice(split + 1) : args;
  if (!commandArgs.length) throw new Error('run-low-impact requires a command after --');
                                                                                
                                                                                
                                                                                 
                                                                      







  const inheritedCpus = Number(process.env.APEX_LOW_IMPACT_CPUS);
  const alreadyLowImpact = Number.isFinite(inheritedCpus) && inheritedCpus >= 1;
  const logical = availableParallelism();
  const budget = alreadyLowImpact
    ? Math.max(1, Math.floor(inheritedCpus))
    : lowImpactCpuBudget(logical);
  const env = {
    ...process.env,
    GOMAXPROCS: String(budget),
    UV_THREADPOOL_SIZE: String(budget),
    APEX_LOW_IMPACT_CPUS: String(budget),
  };
  const resolved = resolveLowImpactCommand(commandArgs);
  let executable = resolved.executable;
  let childArgs = resolved.args;
                                                                                 
                                                                               
  if (process.platform === 'win32' && executable.toLowerCase() === 'npm') {
    const npmCli = process.env.npm_execpath
      || path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
    if (!fs.existsSync(npmCli)) throw new Error('npm CLI entry is unavailable; cannot launch npm without cmd.exe');
    executable = process.execPath;
    childArgs = [npmCli, ...childArgs];
  }
  const child = spawn(executable, childArgs, {
    cwd: process.cwd(),
    env,
    stdio: 'inherit',
    windowsHide: true,
    detached: process.platform !== 'win32',
  });
  if (process.platform === 'win32') {
    let affinity = 'best-effort failed';
    try {
      if (child.pid) {
        setPriority(child.pid, osConstants.priority.PRIORITY_BELOW_NORMAL);
        const mask = Number.parseInt(windowsAffinityMask(budget), 16);
        const result = spawnSync('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-Command',
          `(Get-Process -Id ${child.pid}).ProcessorAffinity = ${mask}`,
        ], { windowsHide: true, stdio: 'ignore', timeout: 2_000 });
        if (result.status === 0) affinity = windowsAffinityMask(budget);
      }
    } catch {                                                           }
    console.log(`[low-impact] below-normal priority; ${budget}/${logical} logical CPUs${alreadyLowImpact ? ' (reused inherited budget; nested wrap does not re-halve)' : ''}; affinity=${affinity}; ${commandArgs.join(' ')}`);
  } else {
    console.log(`[low-impact] conservative worker pools; ${budget}/${logical} logical CPUs; ${commandArgs.join(' ')}`);
  }

  const killTree = () => {
    if (!child?.pid) return;
    try {
      if (process.platform === 'win32') {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
        killer.unref();
      } else {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} }
      }
    } catch {}
  };
  const signalHandlers = new Map();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) {
    try {
      const handler = () => { killTree(); process.exit(130); };
      process.once(signal, handler);
      signalHandlers.set(signal, handler);
    } catch {}
  }
  const removeSignalHandlers = () => {
    for (const [signal, handler] of signalHandlers) {
      try { process.removeListener(signal, handler); } catch {}
    }
    signalHandlers.clear();
  };
  return await new Promise((resolve, reject) => {
    child.once('error', (error) => { removeSignalHandlers(); reject(error); });
    child.once('close', (code) => { removeSignalHandlers(); resolve(code == null ? 1 : code); });
  });
}

const direct = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (direct) {
  runLowImpact(process.argv.slice(2))
    .then((code) => { process.exitCode = code; })
    .catch((error) => {
      console.error('[low-impact] launch failed:', error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
    });
}
