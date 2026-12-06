#!/usr/bin/env node
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  completeIdentity,
  loadFabric,
  loadRuntime,
  openFabric,
  readTreeText,
  userIntentInput,
} from './check-context-conservation.mjs';
import {
  removeApexTransientOwnershipManifest,
  writeApexTransientOwnershipManifest,
} from './lib/apex-owned-transient.mjs';

function runtimeOptions(rootDir) {
  return {
    rootDir,
    maxProviderViewChars: 8000,
    onError: () => undefined,
    sanitizeToolResult: (value) => value,
    isSuccessfulToolResult: () => true,
  };
}

async function createOwnedContextTemp(prefix) {
  const root = await mkdtemp(path.join(os.tmpdir(), prefix));
  try {
    writeApexTransientOwnershipManifest(root);
    return root;
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}

async function removeOwnedContextTemp(root) {
  await rm(root, { recursive: true, force: true });
  removeApexTransientOwnershipManifest(root);
}

const loaded = await loadRuntime();
try {
  const { ContextFabricRuntime } = loaded.module;
  assert.equal(typeof ContextFabricRuntime, 'function', 'ContextFabricRuntime must remain directly testable');
  const root = await createOwnedContextTemp('apex-context-effects-');
  try {
    const runtime = new ContextFabricRuntime(runtimeOptions(root));
    const identity = {
      requestId: 'effect-request-1',
      toolCallId: 'effect-call-1',
      toolName: 'write_file',
      args: { path: 'fixture.txt', content: 'one' },
    };
    let executions = 0;
    const first = await runtime.executeToolExactlyOnce('effect-session', identity, async () => {
      executions += 1;
      return { ok: true, executions };
    });
    const second = await runtime.executeToolExactlyOnce('effect-session', identity, async () => {
      executions += 1;
      return { ok: true, executions };
    });
    assert.equal(executions, 1, 'a known terminal receipt must prevent duplicate execution');
    assert.deepEqual(second, first, 'a known terminal receipt must replay the canonical result');
    await assert.rejects(
      runtime.executeToolExactlyOnce('effect-session', {
        ...identity,
        args: { path: 'fixture.txt', content: 'different canonical content' },
      }, async () => {
        executions += 1;
        return { ok: true };
      }),
      /receipt|identity|collision|mismatch/i,
      'same effect identity with different canonical content must quarantine as a collision',
    );
    assert.equal(executions, 1, 'identity collision must not dispatch the changed effect');
    await runtime.flushAndCloseAll();
  } finally {
    await removeOwnedContextTemp(root);
  }

  const unavailableParent = await createOwnedContextTemp('apex-context-unavailable-');
  const unavailableRoot = path.join(unavailableParent, 'context-fabric-is-a-file');
  await writeFile(unavailableRoot, 'not a directory', 'utf8');
  try {
    const runtime = new ContextFabricRuntime(runtimeOptions(unavailableRoot));
    let dispatched = 0;
    await assert.rejects(
      runtime.executeToolExactlyOnce('unavailable-session', {
        requestId: 'unavailable-request',
        toolCallId: 'unavailable-call',
        toolName: 'write_file',
        args: { path: 'must-not-run.txt', content: 'blocked' },
      }, async () => {
        dispatched += 1;
        return 'mutated';
      }),
      /fabric|ledger|durab|unavailable|fail.?closed/i,
      'effectful tools must fail closed when canonical intent storage is unavailable',
    );
    assert.equal(dispatched, 0, 'Fabric-unavailable mutator must never dispatch');
    let reads = 0;
    const readResult = await runtime.executeToolExactlyOnce('unavailable-session', {
      requestId: 'unavailable-read-request',
      toolCallId: 'unavailable-read-call',
      toolName: 'read_file',
      args: { path: 'fixture-read-only.txt' },
      effectClass: 'read_only',
    }, async () => {
      reads += 1;
      return 'read-only-result';
    });
    assert.equal(readResult, 'read-only-result', 'Fabric-unavailable read-only work must continue');
    assert.equal(reads, 1, 'read-only fallback must execute once without posing as a durable mutator receipt');
    await runtime.flushAndCloseAll();
  } finally {
    await removeOwnedContextTemp(unavailableParent);
  }
} finally {
  await loaded.dispose();
}

const intentRoot = await createOwnedContextTemp('apex-context-effect-intent-');
let intentExecutions = 0;
const intentIdentity = {
  requestId: 'intent-only-request',
  toolCallId: 'intent-only-call',
  toolName: 'remote_mutator',
  args: { operation: 'intent-safe-retry' },
};
try {
  const mutant = await loadRuntime({
    mutations: {
      'electron/contextFabricRuntime.ts': (source) => {
        const marker = 'const result = await execute()';
        assert.ok(source.includes(marker), 'intent crash injector requires the real dispatch boundary');
        return source.replace(
          marker,
          `if (globalThis.__APEX_TEST_CRASH_AFTER_EFFECT_INTENT__) throw new Error('injected crash after intent before dispatch')\n      ${marker}`,
        );
      },
    },
  });
  try {
    globalThis.__APEX_TEST_CRASH_AFTER_EFFECT_INTENT__ = true;
    const crashedRuntime = new mutant.module.ContextFabricRuntime(runtimeOptions(intentRoot));
    await assert.rejects(
      crashedRuntime.executeToolExactlyOnce('intent-session', intentIdentity, async () => {
        intentExecutions += 1;
        return { remoteCommitted: true };
      }),
      /injected crash after intent before dispatch/,
    );
    assert.equal(intentExecutions, 0, 'intent-only crash cut must happen before external dispatch');
    const durableIntent = await readTreeText(intentRoot);
    assert.match(durableIntent, /effect[_-]intent|intent_committed|"state":"intent"/i, 'effect intent must be durable before dispatch');
  } finally {
    delete globalThis.__APEX_TEST_CRASH_AFTER_EFFECT_INTENT__;
    await mutant.dispose();
  }
  const recovered = await loadRuntime();
  try {
    const runtime = new recovered.module.ContextFabricRuntime(runtimeOptions(intentRoot));
    const result = await runtime.executeToolExactlyOnce('intent-session', intentIdentity, async () => {
      intentExecutions += 1;
      return { remoteCommitted: true };
    });
    assert.equal(result?.remoteCommitted, true, 'intent-only recovery must safely dispatch');
    assert.equal(intentExecutions, 1, 'intent-only recovery must dispatch exactly once');
    await runtime.flushAndCloseAll();
  } finally {
    await recovered.dispose();
  }
} finally {
  await removeOwnedContextTemp(intentRoot);
}

const crashRoot = await createOwnedContextTemp('apex-context-effect-crash-');
let sinkObservations = 0;
const crashIdentity = {
  requestId: 'ambiguous-request',
  toolCallId: 'ambiguous-call',
  toolName: 'remote_mutator',
  args: { operation: 'charge-once' },
};
try {
  const mutant = await loadRuntime({
    mutations: {
      'electron/contextFabricRuntime.ts': (source) => {
        const marker = 'const result = await execute()';
        assert.ok(source.includes(marker), 'effect crash injector requires the real dispatch boundary');
        return source.replace(
          marker,
          `${marker}\n      if (globalThis.__APEX_TEST_CRASH_AFTER_EFFECT_DISPATCH__) throw new Error('injected crash after external effect dispatch')`,
        );
      },
    },
  });
  try {
    globalThis.__APEX_TEST_CRASH_AFTER_EFFECT_DISPATCH__ = true;
    const crashedRuntime = new mutant.module.ContextFabricRuntime(runtimeOptions(crashRoot));
    await assert.rejects(
      crashedRuntime.executeToolExactlyOnce('ambiguous-session', crashIdentity, async () => {
        sinkObservations += 1;
        return { remoteCommitted: true };
      }),
      /injected crash after external effect dispatch/,
    );
    assert.equal(sinkObservations, 1, 'fixture must observe one external commit before the crash cut');
  } finally {
    delete globalThis.__APEX_TEST_CRASH_AFTER_EFFECT_DISPATCH__;
    await mutant.dispose();
  }

  const recovered = await loadRuntime();
  try {
    const runtime = new recovered.module.ContextFabricRuntime(runtimeOptions(crashRoot));
    await assert.rejects(
      runtime.executeToolExactlyOnce('ambiguous-session', crashIdentity, async () => {
        sinkObservations += 1;
        return { remoteCommitted: true };
      }),
      /unknown|ambiguous|reconcil|blind replay|dispatched/i,
      'dispatched-without-terminal must recover as unknown and block blind replay',
    );
    assert.equal(sinkObservations, 1, 'unknown external effect must not execute twice');
    await runtime.flushAndCloseAll();
  } finally {
    await recovered.dispose();
  }
} finally {
  await removeOwnedContextTemp(crashRoot);
}

                                                                              
                                                                       
                                                                          
                                                                                
                                                                                   
                  
                                                                                    
                                                                              
                                                                                    
                                                                      
                                                                              
const intentBoundary = {
  requestId: 'retry-request-1',
  text: 'Ship the retry-safe context kernel.',
  provider: 'anthropic',
  model: 'claude-fable-5',
  requestedTarget: { provider: 'anthropic', model: 'claude-fable-5' },
};
const intentFallbackBoundary = {
  ...intentBoundary,
  model: 'claude-opus-4-8',
  requestedTarget: { provider: 'anthropic', model: 'claude-opus-4-8' },
  fallbackLineage: [{ provider: 'anthropic', model: 'claude-opus-4-8', outcome: 'completed', reason: 'refusal' }],
};

async function userIntentRetryProof(ContextFabricRuntime, ContextFabric) {
  const retryRoot = await createOwnedContextTemp('apex-context-intent-retry-');
  try {
    const runtime = new ContextFabricRuntime(runtimeOptions(retryRoot));
    const sessionId = 'retry-session';
    assert.equal(
      await runtime.appendUserIntent(sessionId, intentBoundary), true,
      'the first user intent of a turn must enter the ledger',
    );
                                                                              
    assert.equal(
      await runtime.appendUserIntent(sessionId, { ...intentBoundary }), true,
      'an identical retry of the same turn must be idempotent, never a dropped atom',
    );
    assert.equal(
      await runtime.appendUserIntent(sessionId, { ...intentBoundary }), true,
      'repeated retries of the same turn must stay idempotent',
    );
                                                                                       
                                                                        
    assert.equal(
      await runtime.appendUserIntent(sessionId, intentFallbackBoundary), true,
      'a provider-fallback re-send must record its own atom',
    );
    await runtime.flushAndCloseAll();

    const replay = await ContextFabric.open({ directory: retryRoot, sessionId });
    try {
      assert.equal(
        replay.project().eventCount, 2,
        'two retries must collapse onto one atom and the fallback must add exactly one more',
      );
    } finally {
      await replay.close();
    }
  } finally {
    await removeOwnedContextTemp(retryRoot);
  }
}

const retryLoaded = await loadRuntime();
const retryFabric = await loadFabric();
try {
  await userIntentRetryProof(retryLoaded.module.ContextFabricRuntime, retryFabric.module.ContextFabric);

                                                                                 
                                                                                   
                                          
  const opened = await openFabric(retryFabric.module.ContextFabric);
  try {
    const identity = completeIdentity({ requestId: 'loudness-request' });
    const first = await opened.fabric.append(userIntentInput({
      sourceEventId: 'retry-loudness', identity, goal: 'Original canonical intent.',
    }));
    const replayed = await opened.fabric.append(userIntentInput({
      sourceEventId: 'retry-loudness', identity, goal: 'Original canonical intent.',
    }));
    assert.equal(replayed.id, first.id, 'identical canonical content must still be idempotent');
    await assert.rejects(
      opened.fabric.append(userIntentInput({
        sourceEventId: 'retry-loudness', identity, goal: 'A genuinely different intent.',
      })),
      /collision|content|identity|hash/i,
      'a genuinely different event under one source identity must still collide loudly',
    );
  } finally {
    await opened.dispose();
  }
} finally {
  await retryFabric.dispose();
  await retryLoaded.dispose();
}

                                                                           
for (const [name, target, mutate] of [
  ['wall-clock-source-time', 'electron/contextFabric.ts', (source) => {
    const marker = /const sourceTime = input\.sourceTime === undefined && existingSourceEvent\s*\? existingSourceEvent\.sourceTime\s*: requiredIso\(input\.sourceTime, this\.now\(\)\);/;
    assert.ok(marker.test(source), 'retry mutant requires the durable ledger source-time reuse branch');
    return source.replace(marker, 'const sourceTime = requiredIso(input.sourceTime, this.now());');
  }],
  ['identity-ignores-provenance', 'electron/contextFabricRuntime.ts', (source) => {
    const marker = /sourceEventId: sourceEventId\('user-intent', \[[\s\S]*?\]\),/;
    assert.ok(marker.test(source), 'retry mutant requires the real user-intent source identity');
    return source.replace(marker, "sourceEventId: sourceEventId('user-intent', [boundary.requestId, text]),");
  }],
]) {
  const mutant = await loadRuntime({ mutations: { [target]: mutate } });
  const mutantFabric = await loadFabric();
  try {
    await assert.rejects(
      userIntentRetryProof(mutant.module.ContextFabricRuntime, mutantFabric.module.ContextFabric),
      /must be idempotent|must stay idempotent|must record its own atom|exactly one more/,
      `${name} mutant survived the user-intent retry proof`,
    );
  } finally {
    await mutantFabric.dispose();
    await mutant.dispose();
  }
}

console.log('context exact-once: ok (terminal dedupe, fail-closed storage, dispatched->unknown recovery, user-intent retry/fallback identity, 2 mutants killed)');
