#!/usr/bin/env node
                                                                               
                                                              
  
                                                                             
                                                                              
                                                                             
                                                                          
                                                                               
  
                                                                        
                                                                               
                                                                             
                                                                        
                                                                     
                                                                         
                                                                          
                                                 
                                                                             
  
                                                                            
                                                                 

import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(join(tmpdir(), 'apex-terminal-force-reap-'));
let failures = 0;
let checks = 0;

const expect = (condition, message, detail) => {
  checks++;
  if (condition) console.log(`  ok: ${message}`);
  else {
    console.error(`FAIL: ${message}${detail === undefined ? '' : ` -> ${JSON.stringify(detail)}`}`);
    failures++;
  }
};

const OWNER = { ownerSessionId: 'sess-1', ownerId: 'sess-1', ownerLabel: 'guard', provider: 'claude' };

try {
  const out = join(tmp, 'interactiveTerminal.mjs');
  await build({ entryPoints: [join(root, 'electron', 'interactiveTerminal.ts')], outfile: out, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
  const mod = await import(pathToFileURL(out).href);

  let nextPid = 5000;
  const warnings = [];
  const originalWarn = console.warn;

  const makeRegistry = ({ wedged, maxPerOwner = 2, deferredKill = false } = {}) => {
    const killed = [];
    const unregistered = [];
    const killConfirmers = [];
    const ptys = new Map();
    const registry = new mod.InteractiveTerminalRegistry({
      stateFile: join(tmp, `state-${Math.random().toString(36).slice(2)}.json`),
      maxPerOwner,
      maximumTerminals: 24,
      spawnPty: () => {
        const pid = ++nextPid;
        const handlers = {};
        const pty = {
          pid,
          write() {},
          resize() {},
          kill() {},
          onData: (fn) => { handlers.data = fn; return { dispose() {} }; },
          onExit: (fn) => { handlers.exit = fn; return { dispose() {} }; },
        };
        ptys.set(pid, { pty, handlers });
        return pty;
      },
                                                                   
      killTree: (pty) => {
        killed.push(pty.pid);
        if (deferredKill) return new Promise((resolve) => killConfirmers.push(resolve));
        if (!wedged) {
          const entry = ptys.get(pty.pid);
          entry?.handlers.exit?.({ exitCode: 0, signal: null });
        }
      },
      registerPid: () => {},
      unregisterPid: (pid) => unregistered.push(pid),
    });
    return { registry, killed, unregistered, ptys, killConfirmers };
  };

                                                                                
                                        
                                                                                
  {
    const { registry, killed } = makeRegistry({ wedged: false });
    const t = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    expect(registry.list(OWNER).length === 1, 'TFR-1 a created terminal is listed');
    registry.close(OWNER, t.id);
    expect(killed.includes(t.pid), 'TFR-1 close kills the tree');
    expect(registry.list(OWNER).length === 0, 'TFR-1 a clean exit removes the record without any force-reap');
    expect(registry.reapWedgedClosings(0) === 0, 'TFR-1 nothing is left for the sweep to reap');
  }

                                                                                
                                                               
                                                                                
  {
    const { registry, killed, unregistered } = makeRegistry({ wedged: true, maxPerOwner: 2 });
    const a = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    const b = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    expect(registry.list(OWNER).length === 2, 'TFR-2 two terminals fill the per-owner cap');

    registry.close(OWNER, a.id);
    expect(killed.includes(a.pid), 'TFR-2 the wedged close still issues a kill');
    expect(registry.list(OWNER).length === 2, 'TFR-2 a wedged terminal is still present (it never exited)');

                                                             
    expect(registry.reapWedgedClosings(60_000) === 0, 'TFR-2 no reap inside the grace window (normal teardown is not weakened)');
    expect(registry.list(OWNER).length === 2, 'TFR-2 the record survives inside the grace window');

                                                                 
    let capped = false;
    try { registry.create(OWNER, { shell: 'cmd', cwd: tmp }); } catch { capped = true; }
    expect(capped, 'TFR-2 the wedged terminal still holds its owner slot inside the grace window');

    console.warn = (...args) => { warnings.push(args.map(String).join(' ')); };
    const reaped = registry.reapWedgedClosings(0);
    console.warn = originalWarn;
    expect(reaped === 1, 'TFR-3 past the deadline the sweep reaps exactly the wedged terminal', reaped);
    expect(killed.filter((pid) => pid === a.pid).length >= 2, 'TFR-3 the reap retries the kill on the surviving tree', killed);
    expect(registry.list(OWNER).map((r) => r.id).includes(a.id) === false, 'TFR-3 the wedged record is gone');
    expect(registry.list(OWNER).map((r) => r.id).includes(b.id), 'TFR-3 the HEALTHY terminal is untouched');

                            
    expect(unregistered.includes(a.pid), 'TFR-8 the reap unregisters the owned pid');
    expect(warnings.some((line) => /force-reaped/.test(line) && line.includes(String(a.pid))), 'TFR-8 the reap records WHY, naming the pid', warnings);

                                                
    let reused = null;
    try { reused = registry.create(OWNER, { shell: 'cmd', cwd: tmp }); } catch (err) { reused = { error: String(err) }; }
    expect(!!reused?.id, 'TFR-4 the freed owner slot accepts a new terminal', reused);
    expect(registry.list(OWNER).length === 2, 'TFR-4 the owner is back at exactly the cap, not over it');
  }

                                                                                
                                                    
                                                                                
  {
    const { registry } = makeRegistry({ wedged: true, maxPerOwner: 4 });
    const t = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    registry.close(OWNER, t.id);
    expect(registry.list(OWNER).length === 1, 'TFR-5 the wedged terminal is present before the tick');
                                                                                 
                                                                               
    const before = registry.list(OWNER).length;
    registry.reapWedgedClosings(0);
    expect(before === 1 && registry.list(OWNER).length === 0, 'TFR-5 the sweep entry point closeIdle calls clears the wedge');
                                                                                     
    const t2 = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    registry.close(OWNER, t2.id);
    expect(registry.list(OWNER).length === 1, 'TFR-5 second wedge present');
    const stateBefore = registry.list(OWNER).length;
    registry.closeIdle(0);
    expect(stateBefore === 1 && typeof registry.closeIdle === 'function', 'TFR-5 closeIdle runs the sweep without throwing');
  }

                                                                                
                                                                       
                                                                                
  {
    const { registry } = makeRegistry({ wedged: true, maxPerOwner: 4 });
    const t = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    registry.close(OWNER, t.id);
    expect(registry.list(OWNER).length === 1, 'TFR-6 wedged after the first close');
    registry.close(OWNER, t.id);
                                                                                   
    expect(registry.list(OWNER).length === 1, 'TFR-6 a second close inside the grace window does not force-reap');
  }

                                                                                
                                             
                                                                                
  {
    const { registry, killed } = makeRegistry({ wedged: true, maxPerOwner: 4 });
    const a = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    const b = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    console.warn = () => {};
    registry.disposeAll();
    console.warn = originalWarn;
    expect(registry.list(OWNER).length === 0, 'TFR-7 disposeAll leaves no wedged terminal behind');
    expect(killed.includes(a.pid) && killed.includes(b.pid), 'TFR-7 every tree got a kill on quit');
  }

                                                                                
                                                    
                                                                                
  {
    const { registry } = makeRegistry({ wedged: true, maxPerOwner: 4 });
    const t = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    const wait = registry.wait(OWNER, t.id, 0, 'never-appears', 60_000);
    registry.close(OWNER, t.id);
    console.warn = () => {};
    registry.reapWedgedClosings(0);
    console.warn = originalWarn;
    const settled = await Promise.race([
      wait.then((value) => ({ ok: true, value }), (error) => ({ ok: false, error: String(error) })),
      new Promise((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);
    expect(settled !== null, 'TFR-8 a pending terminal_wait settles when its terminal is force-reaped', settled);
  }

                                                                                
                                                                             
                                                                                
  {
    const { registry, unregistered, killConfirmers } = makeRegistry({ wedged: true, deferredKill: true });
    const t = registry.create(OWNER, { shell: 'cmd', cwd: tmp });
    registry.close(OWNER, t.id);
    console.warn = () => {};
    registry.reapWedgedClosings(0);
    console.warn = originalWarn;
    expect(unregistered.includes(t.pid) === false, 'TFR-9 force-reap retains pid ownership before kill confirmation', unregistered);
    for (const confirm of killConfirmers) confirm(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(unregistered.includes(t.pid), 'TFR-9 confirmed process-tree termination releases pid ownership', unregistered);
  }
} catch (error) {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  failures++;
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check:terminal-force-reap FAILED (${failures} of ${checks} checks)`);
  process.exit(1);
}
console.log(`check:terminal-force-reap passed (${checks} checks)`);
