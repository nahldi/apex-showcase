import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const sourceFile = path.join(root, 'electron', 'codexAppServerOwnership.ts');
const source = fs.readFileSync(sourceFile, 'utf8');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-codex-owner-v2-'));
const builtFile = path.join(tempRoot, 'ownership.mjs');

const inside = (parent, child) => {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
};

function identity(pid, creationId, executablePath, commandLine) {
  return { pid, creationId, executablePath, commandLine };
}

function probeTable(initial) {
  const table = new Map(initial);
  const calls = [];
  return {
    calls,
    set(pid, result) { table.set(pid, result); },
    query: async (pid) => {
      calls.push(pid);
      return table.get(pid) || { status: 'absent' };
    },
  };
}

async function rejectsWith(fn, pattern, label) {
  let error;
  try { await fn(); } catch (caught) { error = caught; }
  assert.ok(error instanceof Error, `${label}: expected rejection`);
  assert.match(error.message, pattern, label);
  assert.match(error.message, /did not stop any process/i, `${label}: block must state zero-kill policy`);
  return error;
}

try {
  await build({
    entryPoints: [sourceFile],
    outfile: builtFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    sourcemap: false,
    logLevel: 'silent',
  });
  const mod = await import(`${pathToFileURL(builtFile).href}?v=${Date.now()}`);
  const {
    CodexAppServerOwnership,
    classifyCodexAppServerLeaseV2,
    classifyCodexMutationLockV2,
    codexLeaseIdentityMatches,
    parseCodexAppServerLeaseV2,
    parseCodexMutationLockV2,
  } = mod;

  const exe = path.join(tempRoot, 'fake-node.exe');
  const ownerA = identity(101, '133801632000000001', exe, `"${exe}" apex-main.js`);
  const ownerAReused = identity(101, '133801632999999999', exe, `"${exe}" unrelated.js`);
  const ownerB = identity(202, '133801632000000202', exe, `"${exe}" apex-main.js --second`);
  const ownerC = identity(404, '133801632000000404', exe, `"${exe}" apex-main.js --third`);
  const rootA = identity(303, '133801632000000303', exe, `"${exe}" codex.js app-server`);
  const rootAReused = identity(303, '133801632888888888', exe, `"${exe}" unrelated.js`);

                                                                             
                                                                            
                                                    
  const seedHome = path.join(tempRoot, 'mutation-owner-seed');
  const seedProbes = probeTable([
    [101, { status: 'live', identity: ownerA }],
    [202, { status: 'live', identity: ownerB }],
  ]);
  const seedA = new CodexAppServerOwnership({ home: seedHome, ownerPid: 101, queryProcess: seedProbes.query, randomGeneration: () => 'a'.repeat(32) });
  const seedAPermit = await seedA.acquire();
  const ownerALockIdentity = seedAPermit.owner;
  assert.equal(seedA.release(seedAPermit, true), true);
  const seedB = new CodexAppServerOwnership({ home: seedHome, ownerPid: 202, queryProcess: seedProbes.query, randomGeneration: () => 'b'.repeat(32) });
  const seedBPermit = await seedB.acquire();
  const ownerBLockIdentity = seedBPermit.owner;
  assert.equal(seedB.release(seedBPermit, true), true);
  const lockRecord = (manager, owner, generation, homeFingerprint = manager.homeFingerprint) => ({
    version: 2,
    generation,
    homeFingerprint,
    owner,
    createdAt: 20_000,
  });
  const writeLock = (manager, record) => {
    fs.mkdirSync(manager.home, { recursive: true });
    fs.writeFileSync(manager.lockPath, `${JSON.stringify(record)}\n`, 'utf8');
  };

                                                                             
                                                                               
                                                                     
  for (const [method, label] of [['writeFileSync', 'write'], ['fsyncSync', 'fsync']]) {
    const home = path.join(tempRoot, `mutation-partial-${label}`);
    const probes = probeTable([[202, { status: 'live', identity: ownerB }]]);
    const manager = new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: probes.query, randomGeneration: () => '1'.repeat(32) });
    const original = fs[method];
    let injected = false;
    fs[method] = function (...args) {
      if (!injected) {
        injected = true;
        throw new Error(`synthetic mutation lock ${label} failure`);
      }
      return original.apply(this, args);
    };
    try {
      await rejectsWith(() => manager.acquire(), /mutation lock could not be initialized/i, `${label} partial initialization`);
    } finally {
      fs[method] = original;
    }
    assert.equal(injected, true, `${label}: fault reached lock initialization`);
    assert.equal(fs.existsSync(manager.lockPath), false, `${label}: partial record is never canonical`);
    assert.deepEqual(
      fs.readdirSync(home).filter((name) => name.endsWith('.tmp')),
      [],
      `${label}: exact temporary record and fd are cleaned`,
    );
    const recovered = await manager.acquire();
    assert.equal(manager.release(recovered, true), true, `${label}: later mutation can acquire and release`);
  }

                                                                               
                                                                     
  {
    const home = path.join(tempRoot, 'mutation-hard-crash');
    const probes = probeTable([
      [101, { status: 'absent' }],
      [202, { status: 'live', identity: ownerB }],
    ]);
    const manager = new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: probes.query, randomGeneration: () => '2'.repeat(32) });
    writeLock(manager, lockRecord(manager, ownerALockIdentity, '1'.repeat(32)));
    const permit = await manager.acquire();
    assert.equal(permit.generation, '2'.repeat(32), 'hard-crash stale exact lock is retired before claim');
    assert.equal(manager.release(permit, true), true);
  }

  {
    const home = path.join(tempRoot, 'mutation-live-owner');
    const probes = probeTable([
      [101, { status: 'live', identity: ownerA }],
      [202, { status: 'live', identity: ownerB }],
    ]);
    const manager = new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: probes.query });
    const record = lockRecord(manager, ownerALockIdentity, '3'.repeat(32));
    writeLock(manager, record);
    await rejectsWith(() => manager.acquire(), /live mutation lock owner PID 101/i, 'live mutation owner blocks');
    assert.equal(parseCodexMutationLockV2(fs.readFileSync(manager.lockPath, 'utf8'))?.generation, record.generation);
    fs.unlinkSync(manager.lockPath);
  }

  {
    const home = path.join(tempRoot, 'mutation-pid-reuse');
    const probes = probeTable([
      [101, { status: 'live', identity: ownerAReused }],
      [202, { status: 'live', identity: ownerB }],
    ]);
    const manager = new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: probes.query, randomGeneration: () => '4'.repeat(32) });
    writeLock(manager, lockRecord(manager, ownerALockIdentity, '4'.repeat(32)));
    const permit = await manager.acquire();
    assert.equal(manager.release(permit, true), true, 'PID-reused mutation owner is retired without a signal');
  }

  {
    const cases = [
      ['corrupt', '{bad', probeTable([[202, { status: 'live', identity: ownerB }]]), /corrupt|unsupported/i],
      [
        'query-failure',
        null,
        probeTable([[101, { status: 'unknown', error: 'CIM denied' }], [202, { status: 'live', identity: ownerB }]]),
        /query failed|CIM denied/i,
      ],
      ['wrong-home', null, probeTable([[202, { status: 'live', identity: ownerB }]]), /different isolated home/i],
    ];
    for (const [name, raw, probes, pattern] of cases) {
      const home = path.join(tempRoot, `mutation-block-${name}`);
      const manager = new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: probes.query });
      fs.mkdirSync(home, { recursive: true });
      if (raw !== null) fs.writeFileSync(manager.lockPath, raw, 'utf8');
      else {
        const fingerprint = name === 'wrong-home' ? '0'.repeat(64) : manager.homeFingerprint;
        writeLock(manager, lockRecord(manager, ownerALockIdentity, '5'.repeat(32), fingerprint));
      }
      await rejectsWith(() => manager.acquire(), pattern, `${name} mutation lock blocks`);
      assert.equal(fs.existsSync(manager.lockPath), true, `${name}: blocked mutation lock remains`);
      fs.unlinkSync(manager.lockPath);
    }
  }

                                                                         
                                                                            
                                                                    
  {
    const home = path.join(tempRoot, 'mutation-generation-race');
    let manager;
    let replacementIdentity;
    const query = async (pid) => {
      if (pid === 202) return { status: 'live', identity: ownerB };
      if (pid === 101) {
        const replacement = lockRecord(manager, ownerBLockIdentity, 'e'.repeat(32));
        fs.unlinkSync(manager.lockPath);
        fs.writeFileSync(manager.lockPath, `${JSON.stringify(replacement)}\n`, 'utf8');
        replacementIdentity = fs.statSync(manager.lockPath);
        return { status: 'absent' };
      }
      return { status: 'absent' };
    };
    manager = new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: query });
    writeLock(manager, lockRecord(manager, ownerALockIdentity, 'd'.repeat(32)));
    await rejectsWith(() => manager.acquire(), /mutation lock changed while Apex was checking it/i, 'competing replacement blocks');
    const after = parseCodexMutationLockV2(fs.readFileSync(manager.lockPath, 'utf8'));
    const afterIdentity = fs.statSync(manager.lockPath);
    assert.equal(after?.generation, 'e'.repeat(32), 'competing generation remains canonical');
    assert.equal(afterIdentity.dev, replacementIdentity.dev, 'competing replacement device identity is unchanged');
    assert.equal(afterIdentity.ino, replacementIdentity.ino, 'competing replacement inode was never moved');
    assert.deepEqual(fs.readdirSync(home).filter((name) => name.endsWith('.quarantine')), [], 'no replacement quarantine was created');
    fs.unlinkSync(manager.lockPath);
  }

                                                                              
                                                                             
  {
    const home = path.join(tempRoot, 'mutation-two-contenders');
    const probes = probeTable([
      [202, { status: 'live', identity: ownerB }],
      [404, { status: 'live', identity: ownerC }],
    ]);
    const managers = [
      new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: probes.query, randomGeneration: () => '6'.repeat(32) }),
      new CodexAppServerOwnership({ home, ownerPid: 404, queryProcess: probes.query, randomGeneration: () => '7'.repeat(32) }),
    ];
    const results = await Promise.allSettled(managers.map((manager) => manager.acquire()));
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1, 'exactly one contender acquires');
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1, 'exactly one contender blocks');
    const loser = results.find((result) => result.status === 'rejected');
    assert.match(loser.reason.message, /did not stop any process/i, 'contender rejection preserves zero-signal policy');
    const winnerIndex = results.findIndex((result) => result.status === 'fulfilled');
    assert.equal(managers[winnerIndex].release(results[winnerIndex].value, true), true, 'winning contender releases synchronously');
    assert.equal(fs.existsSync(managers[0].lockPath), false, 'winning lock is removed by exact generation');
  }

                                                                       
  {
    const home = path.join(tempRoot, 'exclusive-home');
    const probes = probeTable([
      [101, { status: 'live', identity: ownerA }],
      [202, { status: 'live', identity: ownerB }],
      [303, { status: 'live', identity: rootA }],
    ]);
    const first = new CodexAppServerOwnership({
      home,
      ownerPid: 101,
      queryProcess: probes.query,
      now: () => 10_000,
      randomGeneration: () => 'a'.repeat(32),
    });
    const permit = await first.acquire();
    assert.equal(permit.generation, 'a'.repeat(32));
    let lease = parseCodexAppServerLeaseV2(fs.readFileSync(first.leasePath, 'utf8'));
    assert.ok(lease, 'acquire writes a valid v2 lease');
    assert.equal(lease.version, 2);
    assert.equal(lease.homeFingerprint, first.homeFingerprint);
    assert.equal(lease.root, null);
    await first.bindRoot(permit, 303);
    lease = parseCodexAppServerLeaseV2(fs.readFileSync(first.leasePath, 'utf8'));
    assert.ok(lease?.root, 'bindRoot atomically adds the exact root identity');
    assert.ok(codexLeaseIdentityMatches(lease.root, rootA));
    assert.deepEqual(fs.readdirSync(home).filter((name) => name.endsWith('.tmp')), [], 'atomic bind cleans temporary files');

    const second = new CodexAppServerOwnership({
      home,
      ownerPid: 202,
      queryProcess: probes.query,
      randomGeneration: () => 'b'.repeat(32),
    });
    await rejectsWith(() => second.acquire(), /live Apex owner PID 101/i, 'exact live owner blocks');
    assert.equal(first.release(permit, false), false, 'unconfirmed death never clears lease');
    assert.ok(fs.existsSync(first.leasePath));
    assert.equal(first.release({ ...permit, generation: 'f'.repeat(32) }, true), false, 'wrong generation never clears lease');
    assert.ok(fs.existsSync(first.leasePath));
    assert.equal(first.release(permit, true), true, 'confirmed death clears exact generation');
    assert.equal(fs.existsSync(first.leasePath), false);
  }

                                                                                
  {
    const home = path.join(tempRoot, 'pid-reuse-home');
    const probes = probeTable([
      [101, { status: 'live', identity: ownerA }],
      [202, { status: 'live', identity: ownerB }],
      [303, { status: 'live', identity: rootA }],
    ]);
    const old = new CodexAppServerOwnership({ home, ownerPid: 101, queryProcess: probes.query, randomGeneration: () => '1'.repeat(32) });
    const oldPermit = await old.acquire();
    await old.bindRoot(oldPermit, 303);
    probes.set(101, { status: 'live', identity: ownerAReused });
    probes.set(303, { status: 'live', identity: rootAReused });
    const replacement = new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: probes.query, randomGeneration: () => '2'.repeat(32) });
    const replacementPermit = await replacement.acquire();
    assert.equal(replacementPermit.generation, '2'.repeat(32), 'PID-reused stale record is replaced');
    const next = parseCodexAppServerLeaseV2(fs.readFileSync(replacement.leasePath, 'utf8'));
    assert.equal(next?.owner.pid, 202);
    replacement.release(replacementPermit, true);
  }

                                                                        
                                                                              
                                                                                
  {
    const home = path.join(tempRoot, 'generation-race-home');
    let manager;
    const query = async (pid) => {
      if (pid === 101) return { status: 'live', identity: ownerA };
      if (pid === 303) {
        const swapped = parseCodexAppServerLeaseV2(fs.readFileSync(manager.leasePath, 'utf8'));
        swapped.generation = 'e'.repeat(32);
        fs.writeFileSync(manager.leasePath, JSON.stringify(swapped));
        return { status: 'live', identity: rootA };
      }
      return { status: 'absent' };
    };
    manager = new CodexAppServerOwnership({ home, ownerPid: 101, queryProcess: query, randomGeneration: () => 'c'.repeat(32) });
    const permit = await manager.acquire();
    await assert.rejects(() => manager.bindRoot(permit, 303), /lease changed before the spawned root was bound/i);
    const after = parseCodexAppServerLeaseV2(fs.readFileSync(manager.leasePath, 'utf8'));
    assert.equal(after.generation, 'e'.repeat(32), 'bindRoot preserves replacement generation');
    assert.equal(after.root, null, 'bindRoot does not write through a swapped generation');
    fs.unlinkSync(manager.leasePath);
  }

                                                                          
  {
    const home = path.join(tempRoot, 'live-orphan-home');
    const probes = probeTable([
      [101, { status: 'live', identity: ownerA }],
      [202, { status: 'live', identity: ownerB }],
      [303, { status: 'live', identity: rootA }],
    ]);
    const old = new CodexAppServerOwnership({ home, ownerPid: 101, queryProcess: probes.query, randomGeneration: () => '3'.repeat(32) });
    const permit = await old.acquire();
    await old.bindRoot(permit, 303);
    probes.set(101, { status: 'absent' });
    const replacement = new CodexAppServerOwnership({ home, ownerPid: 202, queryProcess: probes.query, randomGeneration: () => '4'.repeat(32) });
    await rejectsWith(() => replacement.acquire(), /live orphaned Codex root PID 303/i, 'live orphan blocks');
    assert.equal(parseCodexAppServerLeaseV2(fs.readFileSync(old.leasePath, 'utf8'))?.generation, permit.generation, 'blocked orphan lease remains intact');
  }

                                                                            
                                                                           
                                                                      
  {
    const cases = [
      ['dead-owner', { status: 'absent' }],
      ['reused-owner', { status: 'live', identity: ownerAReused }],
    ];
    for (let index = 0; index < cases.length; index++) {
      const [name, ownerAfter] = cases[index];
      const home = path.join(tempRoot, `rootless-${name}`);
      const probes = probeTable([
        [101, { status: 'live', identity: ownerA }],
        [202, { status: 'live', identity: ownerB }],
      ]);
      const old = new CodexAppServerOwnership({
        home,
        ownerPid: 101,
        queryProcess: probes.query,
        randomGeneration: () => String(index + 5).repeat(32),
      });
      const permit = await old.acquire();
      const before = parseCodexAppServerLeaseV2(fs.readFileSync(old.leasePath, 'utf8'));
      assert.equal(before?.root, null, `${name}: fixture remains in the spawn-to-bind window`);
      probes.set(101, ownerAfter);
      const replacement = new CodexAppServerOwnership({
        home,
        ownerPid: 202,
        queryProcess: probes.query,
        randomGeneration: () => String(index + 7).repeat(32),
      });
      const error = await rejectsWith(
        () => replacement.acquire(),
        /no bound root identity.*unrecorded app-server may still be running/i,
        `${name} root-less lease blocks`,
      );
      assert.ok(error.message.includes(replacement.leasePath), `${name}: error identifies the lease to inspect`);
      assert.equal(
        parseCodexAppServerLeaseV2(fs.readFileSync(old.leasePath, 'utf8'))?.generation,
        permit.generation,
        `${name}: ambiguous root-less lease remains intact`,
      );
    }
  }

                                                                      
  {
    const cases = [
      ['query-failure', '{"version":2}', { status: 'unknown', error: 'CIM unavailable' }, /corrupt|unsupported/i],
    ];
    assert.equal(cases.length, 1);                                                     

    const corruptHome = path.join(tempRoot, 'corrupt-home');
    fs.mkdirSync(corruptHome, { recursive: true });
    const corrupt = new CodexAppServerOwnership({ home: corruptHome, ownerPid: 202, queryProcess: probeTable([[202, { status: 'live', identity: ownerB }]]).query });
    fs.writeFileSync(corrupt.leasePath, '{not-json');
    await rejectsWith(() => corrupt.acquire(), /corrupt|unsupported/i, 'corrupt lease blocks');

    const queryHome = path.join(tempRoot, 'query-home');
    const queryProbes = probeTable([[101, { status: 'live', identity: ownerA }], [202, { status: 'live', identity: ownerB }]]);
    const writer = new CodexAppServerOwnership({ home: queryHome, ownerPid: 101, queryProcess: queryProbes.query, randomGeneration: () => '5'.repeat(32) });
    await writer.acquire();
    queryProbes.set(101, { status: 'unknown', error: 'CIM unavailable' });
    const queryReader = new CodexAppServerOwnership({ home: queryHome, ownerPid: 202, queryProcess: queryProbes.query, randomGeneration: () => '6'.repeat(32) });
    await rejectsWith(() => queryReader.acquire(), /query failed|CIM unavailable/i, 'owner query failure blocks');

    const mismatchLease = parseCodexAppServerLeaseV2(fs.readFileSync(queryReader.leasePath, 'utf8'));
    mismatchLease.homeFingerprint = '0'.repeat(64);
    fs.writeFileSync(queryReader.leasePath, JSON.stringify(mismatchLease));
    await rejectsWith(() => queryReader.acquire(), /different isolated home/i, 'home mismatch blocks');
  }

                                                                                        
  {
    const liveHome = path.join(tempRoot, 'legacy-live');
    const liveProbes = probeTable([[101, { status: 'live', identity: ownerA }], [202, { status: 'live', identity: ownerB }]]);
    const live = new CodexAppServerOwnership({ home: liveHome, ownerPid: 202, queryProcess: liveProbes.query, randomGeneration: () => '7'.repeat(32) });
    fs.mkdirSync(liveHome, { recursive: true });
    fs.writeFileSync(live.legacyPidfilePath, JSON.stringify({ pid: 101 }));
    await rejectsWith(() => live.acquire(), /legacy Codex owner PID 101/i, 'live legacy PID blocks');

    const unknownHome = path.join(tempRoot, 'legacy-unknown');
    const unknownProbes = probeTable([[101, { status: 'unknown', error: 'access denied' }], [202, { status: 'live', identity: ownerB }]]);
    const unknown = new CodexAppServerOwnership({ home: unknownHome, ownerPid: 202, queryProcess: unknownProbes.query, randomGeneration: () => '8'.repeat(32) });
    fs.mkdirSync(unknownHome, { recursive: true });
    fs.writeFileSync(unknown.legacyPidfilePath, JSON.stringify({ pid: 101 }));
    await rejectsWith(() => unknown.acquire(), /could not be classified|access denied/i, 'unknown legacy PID blocks');

    const deadHome = path.join(tempRoot, 'legacy-dead');
    const deadProbes = probeTable([[101, { status: 'absent' }], [202, { status: 'live', identity: ownerB }]]);
    const dead = new CodexAppServerOwnership({ home: deadHome, ownerPid: 202, queryProcess: deadProbes.query, randomGeneration: () => '9'.repeat(32) });
    fs.mkdirSync(deadHome, { recursive: true });
    fs.writeFileSync(dead.legacyPidfilePath, JSON.stringify({ pid: 101 }));
    const deadPermit = await dead.acquire();
    assert.equal(fs.existsSync(dead.legacyPidfilePath), false, 'confirmed-dead legacy record is retired');
    dead.release(deadPermit, true);

    const corruptLegacyHome = path.join(tempRoot, 'legacy-corrupt');
    const corruptLegacy = new CodexAppServerOwnership({ home: corruptLegacyHome, ownerPid: 202, queryProcess: deadProbes.query });
    fs.mkdirSync(corruptLegacyHome, { recursive: true });
    fs.writeFileSync(corruptLegacy.legacyPidfilePath, '{bad');
    await rejectsWith(() => corruptLegacy.acquire(), /legacy Codex ownership record is corrupt/i, 'corrupt legacy record blocks');
  }

                                                                           
  {
    const home = path.join(tempRoot, 'pure-home');
    const probes = probeTable([[101, { status: 'live', identity: ownerA }]]);
    const manager = new CodexAppServerOwnership({ home, ownerPid: 101, queryProcess: probes.query, randomGeneration: () => 'd'.repeat(32) });
    const permit = await manager.acquire();
    const lease = parseCodexAppServerLeaseV2(fs.readFileSync(manager.leasePath, 'utf8'));
    assert.equal(classifyCodexAppServerLeaseV2(lease, manager.homeFingerprint, { status: 'live', identity: ownerA }).status, 'active-owner');
    assert.equal(classifyCodexAppServerLeaseV2(lease, manager.homeFingerprint, { status: 'live', identity: ownerAReused }).status, 'uncertain');
    assert.equal(classifyCodexAppServerLeaseV2(lease, manager.homeFingerprint, { status: 'absent' }).status, 'uncertain');
    assert.equal(classifyCodexAppServerLeaseV2(lease, manager.homeFingerprint, { status: 'unknown', error: 'denied' }).status, 'uncertain');
    const mutation = lockRecord(manager, ownerALockIdentity, 'f'.repeat(32));
    assert.equal(classifyCodexMutationLockV2(mutation, manager.homeFingerprint, { status: 'live', identity: ownerA }).status, 'active-owner');
    assert.equal(classifyCodexMutationLockV2(mutation, manager.homeFingerprint, { status: 'live', identity: ownerAReused }).status, 'stale');
    assert.equal(classifyCodexMutationLockV2(mutation, manager.homeFingerprint, { status: 'absent' }).status, 'stale');
    assert.equal(classifyCodexMutationLockV2(mutation, manager.homeFingerprint, { status: 'unknown', error: 'denied' }).status, 'uncertain');
    manager.release(permit, true);
  }

                                                                                             
  assert.doesNotMatch(source, /taskkill|process\.kill|kill\s*\(/i, 'ownership module must never kill');
  assert.doesNotMatch(source, /Name='node\.exe'|Name='codex\.exe'|Get-Process|ps aux|Win32_Process\s*\|/i, 'ownership module must never enumerate global processes');
  assert.match(source, /Win32_Process -Filter \\"ProcessId=\$\{pid\}\\"/, 'Windows identity query must be exact-PID scoped');
  assert.match(source, /fs\.openSync\(this\.leasePath, 'wx', 0o600\)/, 'lease claim must be exclusive and atomic');
  assert.match(source, /fs\.renameSync\(temp, this\.leasePath\)/, 'root binding must atomically replace the lease');
  assert.match(source, /current\.generation !== permit\.generation/, 'root binding must recheck lease generation');
  assert.match(source, /fs\.openSync\(tempPath, 'wx', 0o600\)[\s\S]{0,1000}fs\.fsyncSync\(fd\)[\s\S]{0,1000}fs\.linkSync\(tempPath, this\.lockPath\)/,
    'mutation lock is fully initialized before atomic publication');
  assert.match(source, /cleanupFailedMutationTemp\(fd, tempPath, fileIdentity\)/,
    'partial mutation initialization closes and cleans its exact temp file');
  assert.match(source, /currentIdentity[\s\S]{0,800}current\?\.generation !== generation[\s\S]{0,500}fs\.renameSync\(this\.lockPath, quarantine\)/,
    'generation and file identity are revalidated before quarantine');
  assert.match(source, /movedIdentity[\s\S]{0,500}moved\?\.generation === generation/,
    'quarantined mutation lock is validated again before deletion');
  assert.doesNotMatch(source, /fs\.unlinkSync\(this\.lockPath\)/,
    'mutation cleanup never unlinks a pathname after a stale read');
  assert.match(source, /owner: CodexLeaseIdentity;/,
    'permit carries the exact owner identity for synchronous release');

  console.log('check-codex-appserver-ownership-v2: OK');
} finally {
  if (inside(os.tmpdir(), tempRoot)) fs.rmSync(tempRoot, { recursive: true, force: true });
}
