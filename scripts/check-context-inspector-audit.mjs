#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import tsPackage from 'typescript';
import {
  bundleImport,
  completeIdentity,
  loadFabric,
  openFabric,
  repoRoot,
  userIntentInput,
} from './check-context-conservation.mjs';
import { snapshotFixture } from './check-context-inspector.mjs';

const ts = tsPackage.default ?? tsPackage;
const FORBIDDEN_KEYS = new Set(['payload', 'rawPayload', 'raw', 'text', 'content', 'value', 'prompt', 'messages', 'systemPrompt']);
const SENTINEL = 'INSPECTOR_HIDDEN_PAYLOAD_98A61E';

function walkKeys(value, pathParts = []) {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkKeys(item, [...pathParts, String(index)]));
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, child] of Object.entries(value)) {
    assert.ok(!FORBIDDEN_KEYS.has(key), `Inspector audit must reject hidden payload field ${[...pathParts, key].join('.')}`);
    walkKeys(child, [...pathParts, key]);
  }
}

const typesPath = path.join(repoRoot, 'src', 'types.ts');
const typesSource = await readFile(typesPath, 'utf8');
const typesFile = ts.createSourceFile(typesPath, typesSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
let atomProperties = null;
const findInterface = (node) => {
  if (ts.isInterfaceDeclaration(node) && node.name.text === 'ContextInspectorAtom') {
    atomProperties = node.members
      .filter(ts.isPropertySignature)
      .map((member) => member.name.getText(typesFile).replace(/["']/g, ''));
  }
  ts.forEachChild(node, findInterface);
};
findInterface(typesFile);
assert.ok(atomProperties, 'ContextInspectorAtom must remain a declared shared IPC contract');
for (const forbidden of FORBIDDEN_KEYS) {
  assert.ok(!atomProperties.includes(forbidden), `ContextInspectorAtom must never expose ${forbidden}`);
}

const componentPath = path.join(repoRoot, 'src', 'components', 'chat', 'ContextInspector.tsx');
const componentSource = await readFile(componentPath, 'utf8');
const componentFile = ts.createSourceFile(componentPath, componentSource, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
const atomReads = new Set();
const collectAtomReads = (node) => {
  if (ts.isPropertyAccessExpression(node) && node.expression.getText(componentFile) === 'atom') {
    atomReads.add(node.name.text);
  }
  ts.forEachChild(node, collectAtomReads);
};
collectAtomReads(componentFile);
for (const read of atomReads) {
  assert.ok(!FORBIDDEN_KEYS.has(read), `ContextInspector renderer must not read atom.${read}`);
}
assert.ok(atomReads.has('atomIdHash') && atomReads.has('disposition'), 'Inspector atom rows must be receipt metadata, not decorative prose');

const exposed = await bundleImport('src/components/chat/ContextInspector.tsx');
let validateSnapshot;
try {
  validateSnapshot = exposed.module.isInspectorSnapshot;
  assert.equal(typeof validateSnapshot, 'function');
  const valid = snapshotFixture();
  assert.equal(validateSnapshot(valid, valid.sessionId), true);
  const payloadVariants = [
    { ...valid, payload: SENTINEL },
    { ...valid, prompt: SENTINEL },
    {
      ...valid,
      partitions: {
        ...valid.partitions,
        omittedRecoverable: {
          ...valid.partitions.omittedRecoverable,
          atoms: valid.partitions.omittedRecoverable.atoms.map((atom) => ({ ...atom, text: SENTINEL })),
        },
      },
    },
  ];
  for (const variant of payloadVariants) {
    assert.equal(validateSnapshot(variant, valid.sessionId), false, 'payload-bearing Inspector snapshots must be rejected at the IPC trust boundary');
  }
} finally {
  await exposed.dispose();
}

const loaded = await loadFabric();
try {
  const { ContextFabric } = loaded.module;
  const opened = await openFabric(ContextFabric);
  try {
    const identity = completeIdentity({ requestId: 'inspector-audit-source', actorKind: 'user', actorId: 'operator' });
    await opened.fabric.append(userIntentInput({
      sourceEventId: 'inspector-audit-source',
      identity,
      goal: `This source payload stays hidden: ${SENTINEL}`,
      claims: [{ key: 'hidden-source', value: SENTINEL, confidence: 1 }],
    }));
    assert.equal(typeof opened.fabric.inspectContext, 'function', 'ContextFabric.inspectContext must expose the receipt-backed Inspector read model');
    const snapshot = await opened.fabric.inspectContext({
      sessionId: opened.sessionId,
      consumer: { ...identity, consumerId: 'inspector-audit', projectionEpoch: 2 },
      budget: 1024,
    });
    assert.equal(validateSnapshot(snapshot, opened.sessionId), true, 'kernel Inspector snapshot must satisfy the renderer IPC contract');
    walkKeys(snapshot);
    const serialized = JSON.stringify(snapshot);
    assert.ok(!serialized.includes(SENTINEL), 'Inspector audit must expose no hidden source payload bytes');
    assert.ok(!serialized.includes('inspector-audit-source'), 'Inspector audit must hash raw atom/source identifiers');
    assert.ok(snapshot.frontier?.canonical, 'Inspector must expose canonical frontier state');
    assert.ok(snapshot.partitions?.omittedRecoverable, 'Inspector must expose omission audit state');
    assert.ok(snapshot.poison, 'Inspector must expose producer poison state even when empty');
    assert.ok(snapshot.deletion, 'Inspector must expose deletion replica state even when inactive');
    assert.ok(snapshot.effects, 'Inspector must expose effect recovery state even when empty');
  } finally {
    await opened.dispose();
  }
} finally {
  await loaded.dispose();
}

console.log('context inspector audit: ok (IPC payload rejection, hashed read model, poison/effect/deletion visibility)');
