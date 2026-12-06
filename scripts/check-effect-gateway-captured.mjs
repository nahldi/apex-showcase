#!/usr/bin/env node
                                                                                
                                                          
  
                                                                               
                                                                         
                                                  
  
                                                                          
                                                                                  
                                                                                   
                                                                                   
                                                                                
                                                                                   
                                                                               
                                                                           
                                                                                 
                                                                                   
  
                                                                               
                                                                                   
                                            

import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { bundleImport, loadRuntime } from './check-context-conservation.mjs';

const PANEL = { title: 'Release status', html: '<p>v6.4.6 shipped</p>' };

function baseRequest(overrides = {}) {
  return {
    sinkId: 'render_panel',
    domain: 'ui_output',
    canonicalizerVersion: 1,
    input: PANEL,
    sessionId: 'session-alpha',
    requestId: 'request-1',
    toolCallId: 'call-1',
    workerId: null,
    providerId: 'anthropic',
    ...overrides,
  };
}

                                                                                  
function driveToDispatched(gateway, intentId) {
  let record = gateway.readIntentRecord(intentId);
  for (const step of ['authorized', 'intent_persisted', 'dispatched']) {
    const appended = gateway.appendTransition(intentId, {
      to: step,
      expectedPriorDigest: gateway.headDigest(record),
      reason: `fixture ${step}`,
                                                                                
      ...(step === 'dispatched' ? { effect: gateway.canonicalEffectFor(record, 1) } : {}),
    });
    assert.equal(appended.ok, true, `fixture must reach ${step}: ${appended.ok ? '' : appended.reason}`);
    record = appended.record;
  }
  return record;
}

async function withGateway(options, body) {
  const loaded = await bundleImport('electron/effectGateway.ts', options);
  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-effect-gateway-'));
  try {
    const gateway = loaded.module;
    gateway.setEffectGatewayDir(root);
    gateway.setEffectGatewayCoreShadowEnabled(true);
    return await body(gateway, root);
  } finally {
    await loaded.dispose();
    await rm(root, { recursive: true, force: true });
  }
}

                                                                              
                                                               
                                                                              

async function runFixtures(gateway, root) {
                                                                           
  assert.equal(gateway.EFFECT_GATEWAY_CORE_SHADOW_FLAG, 'effectGateway.coreShadowV1',
    'the flag name is part of the packet contract');
  assert.equal(gateway.EFFECT_GATEWAY_CORE_SHADOW_DEFAULT, false,
    'the shadow must ship default-off');
  gateway.setEffectGatewayCoreShadowEnabled(null);
  assert.equal(gateway.isEffectGatewayCoreShadowEnabled(), false,
    'with no override the flag resolves to its default-off value');
  gateway.setEffectGatewayCoreShadowEnabled(true);
  gateway.setSinkShadowEnabled('render_panel', false);
  assert.equal(gateway.isSinkShadowEnabled('render_panel'), false,
    'the per-sink kill switch must override an enabled flag');
  gateway.setSinkShadowEnabled('render_panel', true);

                                                                           
  const first = gateway.resolveLogicalIntent(baseRequest());
  assert.equal(first.ok, true, 'the pilot sink must resolve an intent');
  assert.equal(first.created, true, 'the first resolve creates the intent');
  const duplicate = gateway.resolveLogicalIntent(baseRequest());
  assert.equal(duplicate.ok, true, 'a repeat of the same action must resolve');
  assert.equal(duplicate.created, false, 'an intentional duplicate must NOT mint a second intent');
  assert.equal(duplicate.record.intent.intentId, first.record.intent.intentId,
    'an intentional duplicate must land on the same logical intent');

                                                                            
  const near = gateway.resolveLogicalIntent(baseRequest({
    input: { ...PANEL, html: '<p>v6.4.6 shipped.</p>' },
  }));
  assert.equal(near.ok, true, 'a near duplicate must resolve');
  assert.notEqual(near.record.intent.intentId, first.record.intent.intentId,
    'a one-character body change is a DIFFERENT effect, not a duplicate');

                                                                            
  const lookalike = gateway.resolveLogicalIntent(baseRequest({
    input: { title: PANEL.title, html: '<p>totally different body</p>' },
  }));
  assert.notEqual(lookalike.record.intent.intentId, first.record.intent.intentId,
    'equal titles with different bodies must stay distinct intents');
  const sameBodyOtherSession = gateway.resolveLogicalIntent(baseRequest({ sessionId: 'session-beta' }));
  assert.notEqual(sameBodyOtherSession.record.intent.intentId, first.record.intent.intentId,
    'the same panel in another session is another effect');

                                                                            
  const failedOver = gateway.resolveLogicalIntent(baseRequest({ providerId: 'openai' }));
  assert.equal(failedOver.created, false, 'a provider failover must not create a new logical intent');
  assert.equal(failedOver.record.intent.intentId, first.record.intent.intentId,
    'a failover joins the existing intent');
  assert.deepEqual(failedOver.record.intent.lineage.providerIds, ['anthropic', 'openai'],
    'the new provider id must join lineage additively');
  assert.equal(failedOver.record.intent.canonicalKey, first.record.intent.canonicalKey,
    'provider identity must never enter the canonical key');

                                                                           
  const intentId = first.record.intent.intentId;
  let record = gateway.readIntentRecord(intentId);
  assert.equal(record.state.name, 'proposed', 'a fresh intent starts proposed');
  const skip = gateway.appendTransition(intentId, {
    to: 'committed',
    expectedPriorDigest: gateway.headDigest(record),
    reason: 'skipping the ladder',
  });
  assert.equal(skip.ok, false, 'proposed must not jump straight to committed');
  assert.equal(skip.reason, 'illegal_transition', 'an out-of-order transition is rejected as illegal');

  record = driveToDispatched(gateway, intentId);
  assert.equal(record.state.name, 'dispatched', 'the ladder must reach dispatched');
  assert.equal(record.head.priorDigest, record.receipts.at(-2).digest,
    'each receipt must carry the prior receipt digest');
  assert.equal(record.effect.schemaVersion, 'canonical_effect_v1',
    'dispatch must bind a canonical effect record');

  const backwards = gateway.appendTransition(intentId, {
    to: 'intent_persisted',
    expectedPriorDigest: gateway.headDigest(record),
    reason: 'rewind',
  });
  assert.equal(backwards.ok, false, 'a dispatched effect must never rewind to pre-dispatch');
  const neverHappened = gateway.appendTransition(intentId, {
    to: 'failed_before_effect',
    expectedPriorDigest: gateway.headDigest(record),
    reason: 'claiming it never left',
  });
  assert.equal(neverHappened.ok, false,
    'after dispatch nothing may claim the effect never reached the sink');

                                                                            
  const staleHead = gateway.headDigest(record);
  const committed = gateway.appendTransition(intentId, {
    to: 'committed', expectedPriorDigest: staleHead, reason: 'sink returned',
  });
  assert.equal(committed.ok, true, 'a fresh head digest must be accepted');
  const staleApproval = gateway.appendTransition(intentId, {
    to: 'committed', expectedPriorDigest: staleHead, reason: 'replayed approval',
  });
  assert.equal(staleApproval.ok, false, 'an approval bound to a stale head must be refused');
  assert.equal(staleApproval.reason, 'stale_head', 'a stale approval is rejected as stale_head');

  const landed = gateway.settlementFor(intentId);
  assert.equal(landed.classification, 'landed', 'a committed effect is landed');
  assert.equal(landed.safeToRetry, false, 'a landed effect is never safe to retry');

                                                                           
  const lost = gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-lost' }));
  const lostId = lost.record.intent.intentId;
  let lostRecord = driveToDispatched(gateway, lostId);
  const dispatchedSettlement = gateway.settlementFor(lostId);
  assert.equal(dispatchedSettlement.classification, 'still_unknown',
    'a dispatched, unacknowledged effect is unknown, not failed');
  assert.equal(dispatchedSettlement.safeToRetry, false,
    'render_panel has no native idempotency, so an unacknowledged dispatch is not safe to retry');

  const toUnknown = gateway.appendTransition(lostId, {
    to: 'unknown', expectedPriorDigest: gateway.headDigest(lostRecord), reason: 'acknowledgement never arrived',
  });
  assert.equal(toUnknown.ok, true, 'a lost acknowledgement must be recordable as unknown');
  const unknownSettlement = gateway.settlementFor(lostId);
  assert.equal(unknownSettlement.classification, 'still_unknown', 'unknown does not decay into a verdict');
  assert.equal(unknownSettlement.safeToRetry, false, 'unknown is not safe to retry on this sink');
  assert.deepEqual(unknownSettlement.settleableBy, ['idempotency_result', 'operator_reconciliation'],
    'only the evidence kinds the sink can actually produce may settle it');

                                                   
  lostRecord = gateway.readIntentRecord(lostId);
  const bareGuess = gateway.appendTransition(lostId, {
    to: 'committed', expectedPriorDigest: gateway.headDigest(lostRecord), reason: 'it probably worked',
  });
  assert.equal(bareGuess.ok, false, 'unknown must never settle on assumption');
  assert.equal(bareGuess.reason, 'evidence_required', 'settling unknown without evidence is rejected');

  const unqueryable = gateway.settleUnknown(lostId, 'committed', {
    kind: 'sink_observation', reference: 'panel-1', observedAt: new Date().toISOString(),
  });
  assert.equal(unqueryable.ok, false, 'an unqueryable sink cannot produce authoritative observation');
  assert.equal(unqueryable.reason, 'evidence_unauthoritative',
    'evidence the sink capability cannot support is rejected as unauthoritative');

  const noVerdict = gateway.settleUnknown(lostId, 'committed', {
    kind: 'operator_reconciliation', reference: 'ticket-9', observedAt: new Date().toISOString(), operatorId: 'gabriel',
  });
  assert.equal(noVerdict.ok, false, 'operator reconciliation without an explicit verdict is refused');

  const reconciled = gateway.settleUnknown(lostId, 'committed', {
    kind: 'operator_reconciliation',
    reference: 'ticket-9',
    observedAt: new Date().toISOString(),
    operatorId: 'gabriel',
    verdict: 'landed',
  });
  assert.equal(reconciled.ok, true, 'explicit operator reconciliation must settle unknown');
  assert.equal(gateway.settlementFor(lostId).classification, 'landed',
    'a reconciled unknown reports the operator verdict');
  assert.equal(reconciled.receipt.evidence.kind, 'operator_reconciliation',
    'the settling evidence is retained on the receipt');

                                                                            
                                                                                
  const preCut = gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-precut' }));
  const preId = preCut.record.intent.intentId;
  let preRecord = gateway.readIntentRecord(preId);
  for (const step of ['authorized', 'intent_persisted']) {
    const appended = gateway.appendTransition(preId, {
      to: step, expectedPriorDigest: gateway.headDigest(preRecord), reason: 'pre-dispatch ladder',
    });
    preRecord = appended.record;
  }
  const preSettlement = gateway.settlementFor(preId);
  assert.equal(preSettlement.classification, 'not_landed', 'a crash before dispatch never landed');
  assert.equal(preSettlement.safeToRetry, true, 'a pre-dispatch crash is safe to retry');

                                                                       
  const postCut = gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-postcut' }));
  const postId = postCut.record.intent.intentId;
  driveToDispatched(gateway, postId);
  const sealed = gateway.sealOpenIntentsAsUnknown('simulated crash recovery');
  assert.ok(sealed >= 1, 'recovery must seal dispatched intents');
  assert.equal(gateway.readIntentRecord(postId).state.name, 'unknown',
    'a dispatched intent found after a crash is explicitly unknown');
  assert.equal(gateway.readIntentRecord(preId).state.name, 'intent_persisted',
    'recovery must NOT mislabel a pre-dispatch intent as unknown');
  const rerun = gateway.sealOpenIntentsAsUnknown('second recovery pass');
  assert.equal(rerun, 0, 'a second recovery pass must be a no-op, not a second unknown');

                                                                
  const intentsDir = path.join(gateway.effectGatewayDir(), 'intents');
  await writeFile(path.join(intentsDir, `${postId}.json.1234.deadbeef.tmp`), '{"torn":true', 'utf8');
  assert.equal(gateway.readIntentRecord(postId).state.name, 'unknown',
    'a stray .tmp sidecar must not disturb the committed record');
                                                                             
                                                                    
  const mangledId = gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-mangled' })).record.intent.intentId;
  await writeFile(path.join(intentsDir, `${mangledId}.json`), '{ not json', 'utf8');
  assert.throws(() => gateway.readIntentRecord(mangledId), /unreadable|schema/i,
    'an unreadable intent record must fail closed');
  await rm(path.join(intentsDir, `${mangledId}.json`), { force: true });

                                                                            
  const raced = gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-raced' }));
  const racedId = raced.record.intent.intentId;
  const contestedHead = gateway.headDigest(gateway.readIntentRecord(racedId));
  const recovererA = gateway.appendTransition(racedId, {
    to: 'authorized', expectedPriorDigest: contestedHead, reason: 'recoverer A',
  });
  const recovererB = gateway.appendTransition(racedId, {
    to: 'denied', expectedPriorDigest: contestedHead, reason: 'recoverer B',
  });
  assert.equal(recovererA.ok, true, 'the first recoverer wins the contested head');
  assert.equal(recovererB.ok, false, 'the second recoverer must lose the compare-and-append');
  assert.equal(recovererB.reason, 'stale_head', 'the loser is told its head is stale');
  assert.equal(gateway.readIntentRecord(racedId).state.name, 'authorized',
    'only one recoverer may advance the intent');
  assert.equal(gateway.readIntentRecord(racedId).receipts.length, 1,
    'a lost race must leave no receipt behind');

                                                                           
  assert.throws(
    () => gateway.registerCanonicalizer({
      id: 'ui-output-render-panel-impostor',
      domain: 'ui_output',
      version: 1,
      canonicalize: () => ({ sink: 'render_panel' }),
    }),
    /collision/i,
    'a second canonicalizer for a claimed domain version must be refused',
  );
  gateway.registerCanonicalizer({
    id: 'ui-output-render-panel-v1',
    domain: 'ui_output',
    version: 1,
    canonicalize: gateway.PILOT_CANONICALIZER.canonicalize,
  });
  const missing = gateway.resolveLogicalIntent(baseRequest({ canonicalizerVersion: 9 }));
  assert.equal(missing.ok, false, 'an unregistered canonicalizer version cannot resolve an intent');
  assert.equal(missing.reason, 'canonicalizer_missing', 'the refusal names the missing canonicalizer');

                                                                                
                                                                     
  const aliasVictim = gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-alias' }));
  const aliasId = aliasVictim.record.intent.intentId;
  const aliased = JSON.parse(await readFile(path.join(intentsDir, `${aliasId}.json`), 'utf8'));
  aliased.intent.canonicalKey = 'f'.repeat(64);
  aliased.intent.canonicalPayloadDigest = 'e'.repeat(64);
  await writeFile(path.join(intentsDir, `${aliasId}.json`), JSON.stringify(aliased, null, 2), 'utf8');
  const collided = gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-alias' }));
  assert.equal(collided.ok, false, 'an aliased intent id must not be reused');
  assert.equal(collided.reason, 'canonical_collision', 'id aliasing is reported as a canonical collision');

                                                                             
  const limits = gateway.EFFECT_GATEWAY_LIMITS;
  for (const key of ['maxOpenIntents', 'maxTransitionBytesPerIntent', 'maxRetainedReceiptsPerIntent',
    'maxRetainedSettledIntents', 'maxProviderIdsPerIntent', 'maxCanonicalFieldBytes']) {
    assert.equal(typeof limits[key], 'number', `${key} must be an explicit numeric cap`);
    assert.ok(limits[key] > 0, `${key} must be a positive cap`);
  }
  const capped = gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-capped' }));
  const cappedId = capped.record.intent.intentId;
  for (let i = 0; i < limits.maxProviderIdsPerIntent + 4; i += 1) {
    gateway.resolveLogicalIntent(baseRequest({ toolCallId: 'call-capped', providerId: `provider-${i}` }));
  }
  const cappedRecord = gateway.readIntentRecord(cappedId);
  assert.ok(cappedRecord.intent.lineage.providerIds.length <= limits.maxProviderIdsPerIntent,
    'provider lineage must respect its cap');
  assert.equal(cappedRecord.intent.canonicalKey, capped.record.intent.canonicalKey,
    'no number of provider ids may change the canonical key');

                                                                             
  let executions = 0;
  const shadowInput = { title: 'Shadowed', html: '<p>shadow</p>' };
  const observation = {
    sinkId: 'render_panel', input: shadowInput, sessionId: 'session-shadow',
    requestId: 'request-shadow', toolCallId: 'call-shadow', providerId: 'anthropic',
  };
  const returned = await gateway.observePilotDispatch(observation, async () => {
    executions += 1;
    return 'panel rendered';
  });
  assert.equal(returned, 'panel rendered', 'the shadow must return the legacy result verbatim');
  assert.equal(executions, 1, 'the shadow must dispatch legacy execution exactly once');
  const shadowIntent = gateway.resolveLogicalIntent({
    sinkId: 'render_panel', domain: 'ui_output', canonicalizerVersion: 1, input: shadowInput,
    sessionId: 'session-shadow', requestId: 'request-shadow', toolCallId: 'call-shadow', providerId: 'anthropic',
  });
  assert.equal(shadowIntent.created, false, 'the shadow must have already persisted this intent');
  assert.equal(shadowIntent.record.state.name, 'committed', 'a returning dispatch commits');
  assert.deepEqual(shadowIntent.record.receipts.map((r) => r.to),
    ['authorized', 'intent_persisted', 'dispatched', 'committed'],
    'the shadow records the full pre-dispatch ladder, intent persisted BEFORE dispatch');

                                                                       
  const throwingInput = { title: 'Throwing', html: '<p>boom</p>' };
  await assert.rejects(
    gateway.observePilotDispatch(
      { ...observation, input: throwingInput, toolCallId: 'call-throw' },
      async () => { throw new Error('renderer gone'); },
    ),
    /renderer gone/,
    'the shadow must never swallow a legacy error',
  );
  const thrownIntent = gateway.resolveLogicalIntent({
    sinkId: 'render_panel', domain: 'ui_output', canonicalizerVersion: 1, input: throwingInput,
    sessionId: 'session-shadow', requestId: 'request-shadow', toolCallId: 'call-throw', providerId: 'anthropic',
  });
  assert.equal(thrownIntent.record.state.name, 'unknown',
    'a dispatch that threw after the send is unknown, not failed_before_effect');

                                                                         
  gateway.setSinkShadowEnabled('render_panel', false);
  let killedExecutions = 0;
  const killedInput = { title: 'Killed', html: '<p>killed</p>' };
  await gateway.observePilotDispatch(
    { ...observation, input: killedInput, toolCallId: 'call-killed' },
    async () => { killedExecutions += 1; return 'panel rendered'; },
  );
  assert.equal(killedExecutions, 1, 'the kill switch must not stop legacy execution');
  const killedIntent = gateway.resolveLogicalIntent({
    sinkId: 'render_panel', domain: 'ui_output', canonicalizerVersion: 1, input: killedInput,
    sessionId: 'session-shadow', requestId: 'request-shadow', toolCallId: 'call-killed', providerId: 'anthropic',
  });
  assert.equal(killedIntent.created, true, 'a killed sink must record nothing');
  gateway.setSinkShadowEnabled('render_panel', true);

  gateway.setEffectGatewayCoreShadowEnabled(false);
  const offInput = { title: 'Flag off', html: '<p>off</p>' };
  await gateway.observePilotDispatch(
    { ...observation, input: offInput, toolCallId: 'call-off' },
    async () => 'panel rendered',
  );
  const offIntent = gateway.resolveLogicalIntent({
    sinkId: 'render_panel', domain: 'ui_output', canonicalizerVersion: 1, input: offInput,
    sessionId: 'session-shadow', requestId: 'request-shadow', toolCallId: 'call-off', providerId: 'anthropic',
  });
  assert.equal(offIntent.created, true, 'a disabled flag must record nothing');
  gateway.setEffectGatewayCoreShadowEnabled(true);

                                                                
  const files = await readdir(intentsDir);
  assert.ok(files.some((f) => f.endsWith('.json')), 'intents persist as sidecars under the gateway directory');
  assert.ok((await stat(path.join(root, 'effect-gateway'))).isDirectory(),
    'the store lives under the configured userData directory');
}

                                                                              
                                                                              
                                                                              

async function readEffectStates(dir) {
  const states = [];
  const walk = async (current) => {
    for (const name of (await readdir(current)).sort()) {
      const full = path.join(current, name);
      const info = await stat(full);
      if (info.isDirectory()) { await walk(full); continue; }
      if (path.basename(path.dirname(full)) !== 'effects') continue;
      try { states.push(JSON.parse(await readFile(full, 'utf8')).state); } catch {                     }
    }
  };
  await walk(dir);
  return states;
}

async function checkCloseBarrier() {
  const loaded = await loadRuntime();
  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-effect-tail-barrier-'));
  try {
    const { ContextFabricRuntime } = loaded.module;
    const runtime = new ContextFabricRuntime({
      rootDir: root,
      maxProviderViewChars: 8000,
      onError: () => undefined,
      sanitizeToolResult: (value) => value,
      isSuccessfulToolResult: () => true,
    });
    let release = () => undefined;
    const hung = new Promise((resolve) => { release = () => resolve('late'); });
    const tail = runtime.executeToolExactlyOnce('barrier-session', {
      requestId: 'barrier-request',
      toolCallId: 'barrier-call',
      toolName: 'render_panel',
      args: { title: 'hung', html: '<p>hung</p>' },
    }, async () => hung);

                                                                               
    await new Promise((resolve) => setTimeout(resolve, 150));
    const startedAt = Date.now();
    await runtime.flushAndCloseAll();
    const elapsed = Date.now() - startedAt;
    assert.ok(elapsed < 15_000, `the close barrier must be bounded, took ${elapsed}ms`);

    const states = await readEffectStates(root);
    assert.ok(states.includes('unknown'),
      'a tool tail still dispatched when the barrier expires must be recorded as explicit unknown');
    release();
    await tail.catch(() => undefined);
  } finally {
    await loaded.dispose();
    await rm(root, { recursive: true, force: true });
  }
}

                                                                              
                                                         
                                                                              

const MUTANTS = [
  {
    name: 'post-dispatch may claim it never happened',
    mutate: (src) => src.replace(
      "  dispatched: ['committed', 'unknown'],",
      "  dispatched: ['committed', 'unknown', 'failed_before_effect', 'intent_persisted'],",
    ),
  },
  {
    name: 'unknown settles without evidence',
    mutate: (src) => src.replace(
      "const EVIDENCE_REQUIRED: ReadonlySet<string> = new Set([",
      "const EVIDENCE_REQUIRED: ReadonlySet<string> = new Set<string>([].slice(0) as string[]); const UNUSED_EVIDENCE_REQUIRED: ReadonlySet<string> = new Set([",
    ),
  },
  {
    name: 'compare-and-append ignores the head digest',
    mutate: (src) => src.replace(
      '  if (input.expectedPriorDigest !== currentHead) {',
      '  if (false && input.expectedPriorDigest !== currentHead) {',
    ),
  },
  {
    name: 'a new provider id mints a new intent',
    mutate: (src) => src.replace(
      '    sessionId: request.sessionId ?? null,\n    requestId: request.requestId ?? null,',
      '    providerId: request.providerId ?? null,\n    sessionId: request.sessionId ?? null,\n    requestId: request.requestId ?? null,',
    ),
  },
  {
    name: 'an unacknowledged dispatch is reported as not landed',
    mutate: (src) => src.replace(
      "        classification: 'still_unknown',\n        safeToRetry: record.capability.idempotency === 'native',\n        rationale: 'dispatched and not yet acknowledged',",
      "        classification: 'not_landed',\n        safeToRetry: true,\n        rationale: 'dispatched and not yet acknowledged',",
    ),
  },
  {
    name: 'recovery seals pre-dispatch intents as unknown',
                                                                               
                                                            
    mutate: (src) => src
      .replace("    if (record.state.name !== 'dispatched') continue;", '    if (record.state.terminal) continue;')
      .replace("  intent_persisted: ['dispatched', 'failed_before_effect'],", "  intent_persisted: ['dispatched', 'failed_before_effect', 'unknown'],"),
  },
  {
    name: 'canonicalizer collisions are accepted',
    mutate: (src) => src.replace(
      '    if (existing && existing.id !== entry.id) {',
      '    if (false && existing && existing.id !== entry.id) {',
    ),
  },
];

async function run() {
  await withGateway({}, runFixtures);
  console.log('  ok: real effect gateway captures duplicates, unknowns, crash cuts, races and collisions');

  await checkCloseBarrier();
  console.log('  ok: flushAndCloseAll joins active effect tails and records explicit unknown on expiry');

  for (const mutant of MUTANTS) {
    let survived = false;
    try {
      await withGateway(
        { mutations: { 'electron/effectGateway.ts': mutant.mutate } },
        runFixtures,
      );
      survived = true;
    } catch {
                                                               
    }
    assert.equal(survived, false, `negative mutant survived, this guard is decorative: ${mutant.name}`);
    console.log(`  ok: mutant rejected — ${mutant.name}`);
  }

  console.log('effect gateway captured: ok');
}

await run();
