#!/usr/bin/env node
                                                                          
                                                                            
                                                                
  
                                                                               
                                                                            
                                                                     
                                                                                
  
                                                                    
                                                                              
                                               
                                                                                
                                                                          
                                
                                                                           
  
                                                                              
                                                                                
                                                                              

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fileLeaseSrc = join(root, 'electron', 'fileLease.ts');
const agentKitPath = join(root, 'electron', 'tools', 'agentKit.ts');
const mainPath = join(root, 'electron', 'main.ts');

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => (cond ? ok(m) : fail(m));

const tmp = mkdtempSync(join(tmpdir(), 'apex-file-lease-'));
try {
  const bundleContents = async (contents, sourcefile, resolveDir) => {
    const outfile = join(tmp, `b-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
    await build({
      stdin: { contents, resolveDir, sourcefile, loader: 'ts' },
      outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
    });
    return import(pathToFileURL(outfile).href);
  };
  const bundleFile = async (entry) => {
    const outfile = join(tmp, `f-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`);
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return import(pathToFileURL(outfile).href);
  };

  const leaseSource = readFileSync(fileLeaseSrc, 'utf8');
  const lease = await bundleContents(leaseSource, 'fileLease.ts', join(root, 'electron'));
  const kit = await bundleFile(agentKitPath);

  const { decideLeaseWrite, canonicalLeasePath, leaseMatchesPath } = lease;
  const { acquireFileLease, allLiveFileLeases, releaseFileLeasesForOwner } = kit;
  expect(typeof decideLeaseWrite === 'function', 'fileLease.decideLeaseWrite exported');
  expect(typeof canonicalLeasePath === 'function', 'fileLease.canonicalLeasePath exported');
  expect(typeof leaseMatchesPath === 'function', 'fileLease.leaseMatchesPath exported');
  expect(typeof acquireFileLease === 'function', 'agentKit.acquireFileLease exported');
  expect(typeof allLiveFileLeases === 'function', 'agentKit.allLiveFileLeases exported');
  expect(typeof releaseFileLeasesForOwner === 'function', 'agentKit.releaseFileLeasesForOwner exported');

  const ws = join(tmp, 'ws');
  mkdirSync(ws, { recursive: true });
  const ctx = { userDataDir: join(tmp, 'userData') };
  const F = canonicalLeasePath(join(ws, 'src', 'foo.ts'));
  const G = canonicalLeasePath(join(ws, 'src', 'bar.ts'));
  const titles = { 'job-A': 'Worker A', 'job-B': 'Worker B' };

                                                                              
  let live = new Set(['job-A', 'job-B']);
  const decide = (opts) => decideLeaseWrite({
    targetCanonical: opts.target,
    leases: allLiveFileLeases(ctx).map((l) => ({ owner: l.owner, pathOrGlob: l.canonicalPath })),
    isLiveWorker: (o) => live.has(o),
    titleForOwner: (o) => titles[o],
    callerIsWorker: opts.callerIsWorker,
    callerJobId: opts.callerJobId,
  });

                
  const acq = acquireFileLease(ctx, F, 'job-A', 3600);
  expect(acq.acquired === true, 'worker A acquires the lease on F');
  const reacq = acquireFileLease(ctx, F, 'job-A', 3600);
  expect(reacq.acquired === true, 'same-owner re-acquire renews (still A)');
  const steal = acquireFileLease(ctx, F, 'job-B', 3600);
  expect(steal.acquired === false && steal.owner === 'job-A', 'a different worker cannot steal a live lease');

                                                           
  const bBlocked = decide({ callerIsWorker: true, callerJobId: 'job-B', target: F });
  expect(bBlocked.allowed === false, 'worker B writing A-leased F is DENIED');
  expect(!!bBlocked.error && bBlocked.error.includes('leased by job-A') && bBlocked.error.includes('coordinate or wait'),
    `deny message names the owner + coordinate hint: ${bBlocked.error}`);

                                                          
  expect(decide({ callerIsWorker: false, target: F }).allowed === true, 'MAIN session writing F is ALLOWED (advisory bypass)');

                                                
  expect(decide({ callerIsWorker: true, callerJobId: 'job-A', target: F }).allowed === true, 'owner worker A writing F is ALLOWED');

                                                 
  expect(decide({ callerIsWorker: true, callerJobId: 'job-B', target: G }).allowed === true, 'worker B writing unowned G is ALLOWED');

                                                                                     
  live = new Set(['job-B']);
  expect(decide({ callerIsWorker: true, callerJobId: 'job-B', target: F }).allowed === true,
    'stale lease (owner A not live) does not block B');
  live = new Set(['job-A', 'job-B']);

                                                                         
  const freed = releaseFileLeasesForOwner(ctx, 'job-A');
  expect(freed.includes(F), 'releaseFileLeasesForOwner frees A\'s lease on F');
  expect(!allLiveFileLeases(ctx).some((l) => l.canonicalPath === F), 'store no longer lists F after release');
  expect(decide({ callerIsWorker: true, callerJobId: 'job-B', target: F }).allowed === true, 'after A stops, worker B writing F is ALLOWED');

                                    
  const glob = canonicalLeasePath(join(ws, 'src', '**', '*.ts'));
  acquireFileLease(ctx, glob, 'job-A', 3600);
  const deep = canonicalLeasePath(join(ws, 'src', 'deep', 'x.ts'));
  const other = canonicalLeasePath(join(ws, 'other', 'x.ts'));
  expect(leaseMatchesPath(glob, deep) === true, 'glob matches a nested path');
  expect(leaseMatchesPath(glob, other) === false, 'glob does not match outside its tree');
  expect(decide({ callerIsWorker: true, callerJobId: 'job-B', target: deep }).allowed === false, 'worker B writing a glob-leased path is DENIED');
  expect(decide({ callerIsWorker: true, callerJobId: 'job-B', target: other }).allowed === true, 'worker B writing outside the glob is ALLOWED');
  releaseFileLeasesForOwner(ctx, 'job-A');

                                                                                   
  const mutated = leaseSource.replace('allowed: false, leasedBy: blocker.owner', 'allowed: true, leasedBy: blocker.owner');
  expect(mutated !== leaseSource, 'mutation anchor (deny branch) exists in fileLease.ts');
  const mut = await bundleContents(mutated, 'fileLease.ts', join(root, 'electron'));
  acquireFileLease(ctx, F, 'job-A', 3600);
  const mutDecision = mut.decideLeaseWrite({
    targetCanonical: F,
    leases: allLiveFileLeases(ctx).map((l) => ({ owner: l.owner, pathOrGlob: l.canonicalPath })),
    isLiveWorker: () => true,
    callerIsWorker: true, callerJobId: 'job-B',
  });
  expect(mutDecision.allowed === true, 'teeth: without the deny branch, B is no longer blocked (deny is load-bearing)');
  releaseFileLeasesForOwner(ctx, 'job-A');

                                                                             
  const mainSrc = readFileSync(mainPath, 'utf8');
  const gateCalls = (mainSrc.match(/enforceFileLease\(/g) || []).length;
  expect(gateCalls >= 2, `write_file + edit_file both call the lease gate (found ${gateCalls} enforceFileLease calls)`);
  expect(mainSrc.includes('acquireFileLease('), 'launch path acquires worker leases');
  expect(mainSrc.includes('releaseFileLeasesForOwner('), 'terminal path releases worker leases');
  expect(/owns\??:\s*string\[\]/.test(mainSrc), 'SubagentOpts declares owns: string[]');
  expect(mainSrc.includes('decideLeaseWrite('), 'main.ts uses the real decideLeaseWrite decision');
} catch (error) {
  fail(`guard crashed: ${error?.stack || error}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-file-lease: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-file-lease: all assertions passed');
