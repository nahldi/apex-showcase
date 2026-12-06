#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import tsPackage from 'typescript';
import { bundleImport, repoRoot } from './check-context-conservation.mjs';

const ts = tsPackage.default ?? tsPackage;
const componentPath = path.join(repoRoot, 'src', 'components', 'chat', 'ContextInspector.tsx');

export function snapshotFixture(sessionId = 'inspector-session') {
  return {
    schemaVersion: 2,
    status: 'ready',
    sessionId,
    generatedAt: '2026-08-05T07:00:00.000Z',
    frontier: {
      seq: 42,
      chainHash: 'a'.repeat(64),
      truthRoot: 'b'.repeat(64),
      projectionEpoch: 7,
      canonical: true,
    },
    consumer: {
      workspaceId: 'workspace-alpha',
      sessionId,
      branchId: 'branch-main',
      agentId: 'main',
      consumerId: 'openai-thread-a',
      provider: 'openai',
      accountHash: 'c'.repeat(32),
      threadHash: 'd'.repeat(32),
      generation: 2,
      model: 'gpt-5.6-sol',
      workerId: 'worker-1',
      workerAttemptId: 'worker-attempt-2',
      policyEpoch: 9,
      deliveryState: 'acked',
      acceptedAt: '2026-08-05T06:59:59.000Z',
      requestIdHash: 'e'.repeat(32),
      providerInternalized: 'unknowable',
    },
    semanticFloor: { state: 'satisfied', required: ['intent', 'effects', 'conflicts'], missing: [] },
    budget: { model: 'gpt-5.6-sol', tokenizer: 'provider-native', hardTokens: 4096, reservedTokens: 512, usedTokens: 1880 },
    partitions: {
      included: { count: 4, root: '1'.repeat(64), atoms: [{ atomIdHash: '11'.repeat(16), kind: 'intent', disposition: 'inline', outputHash: '12'.repeat(32), poisonState: 'clean' }] },
      omittedRecoverable: { count: 2, root: '2'.repeat(64), byReason: { deferred_budget: 2 }, atoms: [{ atomIdHash: '21'.repeat(16), kind: 'tool_result', disposition: 'deferred_budget', sourceHash: '22'.repeat(32), retrievalHandle: 'context://sha256/22', reasonCode: 'budget' }] },
      inactive: { count: 1, root: '3'.repeat(64), atoms: [{ atomIdHash: '31'.repeat(16), kind: 'claim', disposition: 'expired', reasonCode: 'expired' }] },
      erased: { count: 1, root: '4'.repeat(64), atoms: [{ atomIdHash: '41'.repeat(16), kind: 'secret', disposition: 'tombstoned', reasonCode: 'operator_delete' }] },
    },
    transformations: [{ id: 'summary-v2', version: '2', inputRoot: '5'.repeat(64), outputHash: '6'.repeat(64), parentAtomHashes: ['7'.repeat(64)] }],
    lineage: [{ attemptId: 'attempt-2', parentAttemptId: 'attempt-1', requestedModel: 'grok-4.3', actualModel: 'gpt-5.6-sol', provider: 'openai', workerId: 'worker-1', workerAttemptId: 'worker-attempt-2', state: 'running', fallbackReason: 'ordered usage-cap fallback' }],
    corrections: [{ correctionHash: '8'.repeat(64), targetHash: '9'.repeat(64), state: 'active' }],
    conflicts: [{ conflictHash: 'a1'.repeat(32), memberHashes: ['a2'.repeat(32), 'a3'.repeat(32)], state: 'unresolved' }],
    effects: { intents: 2, dispatched: 1, succeeded: 1, failed: 0, unknown: 1, unknownHandles: ['effect://unknown/1'], replayPolicy: 'blocked_pending_reconciliation' },
    poison: { quarantinedCount: 1, producerHashes: ['b1'.repeat(32)] },
    deletion: {
      terminal: 'partial',
      tombstoneRoot: 'c1'.repeat(32),
      replicas: [
        { store: 'session-jsonl', status: 'erased', proofHash: 'c2'.repeat(32) },
        { store: 'provider-native-thread', status: 'external_unverifiable' },
      ],
    },
    cutover: {
      state: 'shadow_verifying',
      legacyRoot: 'd1'.repeat(32),
      importedRoot: 'd1'.repeat(32),
      bypassWritersSealed: true,
    },
  };
}

function inspectAst(source) {
  const file = ts.createSourceFile(componentPath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let apiCall = false;
  let rootMarker = false;
  let payloadMarker = false;
  const partitionNames = new Set();
  const testIds = new Set();
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const text = node.expression.getText(file).replace(/\s+/g, '');
      if (text === 'window.api.contextIntelligence.inspect') apiCall = true;
    }
    if (ts.isJsxAttribute(node)) {
      const name = node.name.getText(file);
      const literal = node.initializer && ts.isStringLiteral(node.initializer) ? node.initializer.text : null;
      if (name === 'data-testid' && literal) {
        testIds.add(literal);
        if (literal === 'context-inspector') rootMarker = true;
      }
      if (name === 'testId' && literal) testIds.add(literal);
      if (name === 'data-payload-safe' && literal === 'metadata-only') payloadMarker = true;
      if (name === 'name' && literal && node.parent.parent && ts.isJsxSelfClosingElement(node.parent.parent)
        && node.parent.parent.tagName.getText(file) === 'PartitionCard') partitionNames.add(literal);
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  assert.equal(apiCall, true, 'Inspector must load the real contextIntelligence.inspect runtime API');
  assert.equal(rootMarker, true, 'Inspector must expose a stable packaged DOM root');
  assert.equal(payloadMarker, true, 'Inspector root must declare metadata-only rendering');
  assert.deepEqual(partitionNames, new Set(['included', 'omittedRecoverable', 'inactive', 'erased']), 'Inspector must render all four conservation partitions');
  assert.ok(testIds.has('context-inspector-frontier'), 'Inspector must expose the canonical frontier card to packaged verification');
}

async function run() {
  const componentSource = await readFile(componentPath, 'utf8');
  inspectAst(componentSource);
  assert.throws(
    () => inspectAst(componentSource.replace('window.api.contextIntelligence.inspect(sessionId)', 'Promise.resolve({})')),
    /real contextIntelligence\.inspect runtime API/,
    'the AST oracle must kill a disconnected Inspector mutation',
  );

  const exposed = await bundleImport('src/components/chat/ContextInspector.tsx');
  try {
    const { ContextInspector, isInspectorSnapshot } = exposed.module;
    assert.equal(typeof ContextInspector, 'function', 'real ContextInspector component must bundle');
    assert.equal(typeof isInspectorSnapshot, 'function', 'snapshot validator must remain executable');
    const valid = snapshotFixture();
    assert.equal(isInspectorSnapshot(valid, valid.sessionId), true, 'complete receipt snapshot must validate');
    assert.equal(isInspectorSnapshot({ ...valid, sessionId: 'other-session' }, valid.sessionId), false, 'cross-session snapshot must be rejected');
    assert.equal(isInspectorSnapshot({ ...valid, partitions: { ...valid.partitions, erased: undefined } }, valid.sessionId), false, 'missing partition must be rejected');
    assert.equal(isInspectorSnapshot({ ...valid, partitions: { ...valid.partitions, included: { count: -1 } } }, valid.sessionId), false, 'negative partition count must be rejected');
    assert.equal(isInspectorSnapshot({ ...valid, status: 'provider_remembered_everything' }, valid.sessionId), false, 'invented provider-memory status must be rejected');
  } finally {
    await exposed.dispose();
  }

  console.log('context inspector: ok (real API wiring, runtime validator, four partitions, mutation tooth)');
}

const isMain = process.argv[1] && path.basename(process.argv[1]).toLowerCase() === 'check-context-inspector.mjs';
if (isMain) await run();
