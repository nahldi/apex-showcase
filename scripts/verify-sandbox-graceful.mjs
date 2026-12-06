                                                                                            
                                                                                           
                                                                                              
                                                                                             
                                                                                             
                                                                                         
                                                         
import { build } from 'esbuild';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const srcTs = path.join(root, 'electron', 'sandboxBridge.ts');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-sbx-test-'));
const outJs = path.join(tmpRoot, 'sandboxBridge.mjs');
let failed = 0;
const ok = (c, m) => { if (!c) { console.error('  FAIL: ' + m); failed++; } else console.log('  ok: ' + m); };

try {
  await build({ entryPoints: [srcTs], outfile: outJs, format: 'esm', platform: 'node', bundle: false });
  const { SandboxBridge } = await import(pathToFileURL(outJs).href);
  const sb = new SandboxBridge({ scratchRoot: path.join(tmpRoot, 'scratch') });

  const available = await sb.probe();
  console.log('  info: Docker available =', available);

                                                                                   
  const status = await sb.status();
  ok(typeof status.available === 'boolean', 'status() returns a boolean available');
  ok(status.available === available, 'status().available matches probe()');

  if (!available) {
    ok(status.reason && typeof status.reason === 'string', 'unavailable status carries a reason string');
    const ec = await sb.ensureContainer(root);
    ok(ec === null, 'ensureContainer() returns null when Docker is down (no throw)');
    const ex = await sb.exec('echo hi', { workspaceDir: root, timeoutMs: 5000 });
    ok(ex === null, 'exec() returns null when Docker is down (GRACEFUL — caller falls back to host)');
  } else {
                                                      
    const ex = await sb.exec('echo apex-sbx-ok && pwd', { workspaceDir: root, timeoutMs: 60000 });
    ok(ex && ex.sandboxed === true && /apex-sbx-ok/.test(ex.stdout) && ex.code === 0, 'exec() runs in the container and returns stdout');
    ok(ex && /\/workspace/.test(ex.stdout), 'exec() cwd is /workspace');
    await sb.teardownAll();
    console.log('  info: happy-path container torn down');
  }

                                                    
  const swept = await sb.sweepOrphansOnBoot();
  ok(typeof swept === 'number', 'sweepOrphansOnBoot() returns a count without throwing');
  await sb.teardownAll();
  ok(true, 'teardownAll() completes without throwing');

  console.log(failed ? `\nverify-sandbox-graceful: FAIL (${failed})` : `\nverify-sandbox-graceful: OK — subsystem is graceful (Docker ${available ? 'up: happy path' : 'down: clean fallback'})`);
} catch (e) {
  console.error('verify-sandbox-graceful: ERROR', e && e.stack || e);
  failed++;
} finally {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch {}
}
process.exit(failed ? 1 : 0);
