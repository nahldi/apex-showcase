#!/usr/bin/env node
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(import.meta.dirname, '..');
const mainPath = path.join(root, 'electron', 'main.ts');
const mainSource = fs.readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');
const failures = [];
let checks = 0;
let mutationsKilled = 0;

async function check(name, probe) {
  checks += 1;
  try {
    await probe();
    console.log(`PASS ${name}`);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    failures.push({ name, detail });
    console.error(`FAIL ${name}: ${detail}`);
  }
}

function parse(source, fileName = 'fixture.ts') {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const errors = file.parseDiagnostics.filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${fileName} must parse without TypeScript diagnostics`);
  return file;
}

function visit(node, callback) {
  callback(node);
  ts.forEachChild(node, (child) => visit(child, callback));
}

function topLevelCallable(file, name) {
  for (const statement of file.statements) {
    if (ts.isFunctionDeclaration(statement) && statement.name?.text === name && statement.body) {
      return { node: statement, text: statement.getText(file), kind: 'function' };
    }
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (ts.isIdentifier(declaration.name) && declaration.name.text === name && declaration.initializer) {
        return { node: declaration, text: statement.getText(file), kind: 'variable' };
      }
    }
  }
  return null;
}

async function compileCallable(source, name, label) {
  const file = parse(source, `${label}.ts`);
  const callable = topLevelCallable(file, name);
  assert.ok(callable, `${label}: missing top-level ${name}`);
  const exported = callable.kind === 'function'
    ? callable.text.replace(/^(?:async\s+)?function\s+/, (prefix) => `${prefix.startsWith('async') ? 'export async function ' : 'export function '}`)
    : `${callable.text}\nexport { ${name} };`;
  const result = ts.transpileModule(exported, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
    fileName: `${label}.ts`,
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${label} must transpile without TypeScript diagnostics`);
  const url = `data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`;
  const mod = await import(`${url}#${label}-${Date.now()}-${Math.random()}`);
  assert.equal(typeof mod[name], 'function', `${label}: ${name} must compile to a function`);
  return mod[name];
}

async function compileSnippet(source, label) {
  parse(source, `${label}.ts`);
  const result = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
    fileName: `${label}.ts`,
  });
  const errors = (result.diagnostics || []).filter((item) => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, `${label} must transpile without TypeScript diagnostics`);
  const url = `data:text/javascript;base64,${Buffer.from(result.outputText).toString('base64')}`;
  return import(`${url}#${label}-${Date.now()}-${Math.random()}`);
}

async function loadProductionNormalizer() {
  const sourceFile = parse(mainSource, 'electron/main.ts');
  if (topLevelCallable(sourceFile, 'normalizeAnthropicReplayMessages')) {
    return {
      fn: await compileCallable(mainSource, 'normalizeAnthropicReplayMessages', 'production-normalizer'),
      legacy: false,
    };
  }
                                                                                  
                                                                               
                                           
  const loaded = await bundleImport('electron/subagentLifecycle.ts');
  return { fn: loaded.module.repairToolFlow, legacy: true, dispose: loaded.dispose };
}

async function loadProductionRetryClassifier() {
  const sourceFile = parse(mainSource, 'electron/main.ts');
  if (!topLevelCallable(sourceFile, 'anthropicToolRoundRetryReason')) return null;
  return compileCallable(mainSource, 'anthropicToolRoundRetryReason', 'production-retry-classifier');
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function blocks(messages) {
  return messages.flatMap((message) => Array.isArray(message?.content) ? message.content : []);
}

function unsignedThinkingCount(messages) {
  return blocks(messages).filter((block) => block?.type === 'thinking'
    && String(block.signature || '').length === 0).length;
}

function normalizerFixtures(normalize) {
  const kimiToolRound = [
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Kimi private reasoning has no Anthropic signature.' },
        { type: 'text', text: 'I will inspect the file.' },
        { type: 'tool_use', id: 'tool-a', name: 'read_file', input: { path: 'A.txt', options: { lines: [1, 4] } } },
      ],
    },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-a', content: 'alpha' }] },
  ];
  const claudeInterruptedRound = [
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Interrupted before signature_delta.', signature: '' },
        { type: 'tool_use', id: 'tool-b', name: 'grep', input: { pattern: 'needle', path: 'src' } },
      ],
    },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-b', content: 'hit' }] },
  ];
  const signedRound = [
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'signed private reasoning', signature: 'sig-anthropic-123' },
        { type: 'text', text: 'signed answer' },
        { type: 'tool_use', id: 'tool-c', name: 'read_file', input: { path: 'C.txt' } },
      ],
    },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-c', content: 'charlie' }] },
  ];
  const redactedRound = [
    {
      role: 'assistant',
      content: [
        { type: 'redacted_thinking', data: 'encrypted-payload-xyz' },
        { type: 'tool_use', id: 'tool-d', name: 'read_file', input: { path: 'D.txt' } },
      ],
    },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-d', content: 'delta' }] },
  ];
  const emptyAfterRemoval = [{
    role: 'assistant',
    content: [{ type: 'thinking', thinking: 'only unsigned reasoning', signature: '' }],
  }];
  const providerFallbackContinuation = [
    {
      role: 'assistant',
      content: [{ type: 'thinking', thinking: 'Kimi reasoning before provider fallback.', signature: '' }],
    },
    {
      role: 'user',
      content: [{ type: 'text', text: 'Continue this exact task under Claude.', cache_control: { type: 'ephemeral' } }],
    },
  ];
  const opaqueContent = [
    { role: 'user', content: 'literal string content stays literal' },
    {
      role: 'assistant',
      customMessageField: { stable: true },
      content: [
        { type: 'text', text: 'visible', cache_control: { type: 'ephemeral' }, citations: [{ id: 'citation-1' }] },
        { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'aW1hZ2U=' }, cache_control: { type: 'ephemeral' } },
        { type: 'document', source: { type: 'text', media_type: 'text/plain', data: 'document body' }, title: 'Doc', context: 'ctx', citations: { enabled: true } },
        { type: 'future_provider_block', opaque: { nested: [1, { keep: 'exact' }] }, cache_control: { type: 'ephemeral' } },
      ],
    },
  ];
  const multiAffectedReplay = [
    { role: 'user', id: 'm0', content: [{ type: 'text', text: 'Start task.', cache_control: { type: 'ephemeral' } }] },
    {
      role: 'assistant',
      id: 'm1',
      providerStamp: 'moonshot',
      content: [
        { type: 'thinking', thinking: 'unsigned one', signature: '' },
        { type: 'text', text: 'Reading now.', cache_control: { type: 'ephemeral' } },
        { type: 'tool_use', id: 'multi-tool', name: 'read_file', input: { path: 'multi.txt', line: 3 }, cache_control: { type: 'ephemeral' } },
      ],
    },
    {
      role: 'user',
      id: 'm2',
      content: [{ type: 'tool_result', tool_use_id: 'multi-tool', content: 'value', cache_control: { type: 'ephemeral' } }],
    },
    {
      role: 'assistant',
      id: 'm3',
      content: [{ type: 'thinking', thinking: 'signed middle', signature: 'sig-middle' }, { type: 'text', text: 'Middle.' }],
    },
    { role: 'user', id: 'm4', content: 'Keep going.' },
    {
      role: 'assistant',
      id: 'm5',
      providerStamp: 'moonshot-second',
      content: [{ type: 'thinking', thinking: 'unsigned two' }],
    },
    { role: 'user', id: 'm6', content: [{ type: 'text', text: 'Continue under Claude.' }] },
  ];
  return {
    normalize,
    kimiToolRound,
    claudeInterruptedRound,
    signedRound,
    redactedRound,
    emptyAfterRemoval,
    providerFallbackContinuation,
    opaqueContent,
    multiAffectedReplay,
  };
}

function normalizeFrozen(fixture, normalize) {
  const before = clone(fixture);
  const input = deepFreeze(clone(fixture));
  const output = normalize(input);
  assert.deepEqual(input, before, 'normalizer mutated its input transcript');
  assert.ok(Array.isArray(output), 'normalizer must return a message array');
  return output;
}

function assertUnsignedRemoved(fixture, normalize, label) {
  const output = normalizeFrozen(fixture, normalize);
  assert.equal(unsignedThinkingCount(output), 0, `${label} left unsigned thinking on the Anthropic wire`);
  return output;
}

function assertKimiToolRound(normalize) {
  const fixture = normalizerFixtures(normalize).kimiToolRound;
  const output = assertUnsignedRemoved(fixture, normalize, 'Kimi tool round');
  assert.deepEqual(output, [
    {
      role: 'assistant',
      content: [
        { type: 'text', text: 'I will inspect the file.' },
        { type: 'tool_use', id: 'tool-a', name: 'read_file', input: { path: 'A.txt', options: { lines: [1, 4] } } },
      ],
    },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tool-a', content: 'alpha' }] },
  ], 'normalizer changed text, tool ordering, tool input, result pairing, or message ordering');
}

function assertClaudeInterruptedRound(normalize) {
  const fixture = normalizerFixtures(normalize).claudeInterruptedRound;
  const output = assertUnsignedRemoved(fixture, normalize, 'Claude interrupted tool round');
  assert.deepEqual(blocks(output).filter((block) => block.type === 'tool_use'), [
    { type: 'tool_use', id: 'tool-b', name: 'grep', input: { pattern: 'needle', path: 'src' } },
  ]);
  assert.deepEqual(blocks(output).filter((block) => block.type === 'tool_result'), [
    { type: 'tool_result', tool_use_id: 'tool-b', content: 'hit' },
  ]);
}

function assertSignedPreserved(normalize) {
  const fixture = normalizerFixtures(normalize).signedRound;
  assert.deepEqual(normalizeFrozen(fixture, normalize), fixture,
    'valid Anthropic signed thinking or adjacent content changed');
}

function assertRedactedPreserved(normalize) {
  const fixture = normalizerFixtures(normalize).redactedRound;
  assert.deepEqual(normalizeFrozen(fixture, normalize), fixture,
    'redacted_thinking or adjacent tool content changed');
}

function assertNeutralFallback(normalize) {
  const fixture = normalizerFixtures(normalize).emptyAfterRemoval;
  const output = assertUnsignedRemoved(fixture, normalize, 'empty assistant fixture');
  assert.equal(output.length, 1, 'empty assistant message was dropped or split');
  assert.equal(output[0]?.role, 'assistant');
  assert.ok(Array.isArray(output[0]?.content) && output[0].content.length === 1,
    'empty assistant must receive exactly one neutral replay placeholder');
  const placeholder = output[0].content[0];
  assert.equal(placeholder?.type, 'text', 'empty assistant replay placeholder must be text');
  const text = String(placeholder?.text || '').trim();
  assert.ok(text.length > 0 && text.length <= 180, 'neutral replay placeholder must be non-empty and bounded');
  assert.doesNotMatch(text, /refus|unsafe|policy|error|failed|retry|declin/i,
    'neutral replay placeholder must not invent a refusal, error, or retry outcome');
}

function assertProviderFallbackContinuation(normalize) {
  const fixture = normalizerFixtures(normalize).providerFallbackContinuation;
  const output = assertUnsignedRemoved(fixture, normalize, 'provider fallback continuation');
  assert.equal(output.length, 2, 'provider fallback must preserve assistant/user alternation');
  assert.equal(output[0]?.role, 'assistant');
  assert.equal(output[0]?.content?.[0]?.type, 'text', 'filtered assistant needs neutral text before user continuation');
  assert.deepEqual(output[1], fixture[1], 'user continuation or its cache metadata changed');
}

function assertOpaqueContentPreserved(normalize) {
  const fixture = normalizerFixtures(normalize).opaqueContent;
  assert.deepEqual(normalizeFrozen(fixture, normalize), fixture,
    'string, image, document, cache, unknown block, or message metadata changed');
}

function assertMultipleNonzeroReplay(normalize) {
  const fixture = normalizerFixtures(normalize).multiAffectedReplay;
  const output = assertUnsignedRemoved(fixture, normalize, 'multiple nonzero assistant replay');
  const expected = clone(fixture);
  expected[1].content = expected[1].content.slice(1);
  expected[5].content = [{ type: 'text', text: '[Earlier assistant reasoning is unavailable for replay.]' }];
  assert.deepEqual(output.slice(0, 5), expected.slice(0, 5),
    'first nonzero affected assistant, tool pair, signed middle, order, or metadata changed');
  assert.equal(output[5]?.role, 'assistant');
  assert.equal(output[5]?.id, 'm5');
  assert.equal(output[5]?.providerStamp, 'moonshot-second');
  assert.equal(output[5]?.content?.length, 1);
  assert.equal(output[5]?.content?.[0]?.type, 'text');
  assert.ok(String(output[5]?.content?.[0]?.text || '').trim(), 'second affected assistant needs neutral placeholder');
  assert.deepEqual(output[6], expected[6], 'user continuation after second affected assistant changed');
}

function assertRetryClassifier(classify) {
  assert.equal(typeof classify, 'function', 'missing top-level anthropicToolRoundRetryReason');
  const malformed = deepFreeze([
    { type: 'thinking', thinking: 'fresh but unsigned', signature: '' },
    { type: 'tool_use', id: 'effect-a', name: 'write_file', input: { path: 'x', content: 'y' } },
  ]);
  const reason = classify(malformed, 'claude');
  assert.equal(typeof reason, 'string', 'fresh malformed Claude tool round must produce a retry reason');
  assert.match(reason, /signature|unsigned|thinking|reasoning/i,
    'retry reason must truthfully identify unsigned thinking');
  assert.equal(classify([
    { type: 'thinking', thinking: 'valid', signature: 'sig-ok' },
    { type: 'tool_use', id: 'effect-b', name: 'read_file', input: {} },
  ], 'claude'), null, 'signed thinking must not trigger retry');
  assert.equal(classify([
    { type: 'redacted_thinking', data: 'opaque' },
    { type: 'tool_use', id: 'effect-c', name: 'read_file', input: {} },
  ], 'claude'), null, 'redacted_thinking must not trigger retry');
  assert.equal(classify([{ type: 'thinking', thinking: 'unsigned terminal', signature: '' }], 'claude'), null,
    'an unsigned terminal-only block has no pending effect and must not trigger tool-round retry');
  for (const provider of ['openai', 'xai', 'moonshot']) {
    assert.equal(classify(malformed, provider), null,
      `${provider} native unsigned reasoning must not be classified as malformed Anthropic replay`);
  }
  assert.equal(malformed[1].input.content, 'y', 'retry classifier mutated tool input');
}

function callableContaining(file, position) {
  let current = file;
  const candidates = [];
  visit(file, (node) => {
    if (node.pos <= position && node.end >= position
      && (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node))) {
      candidates.push(node);
    }
  });
  if (candidates.length) current = candidates.sort((a, b) => (a.end - a.pos) - (b.end - b.pos))[0];
  return current;
}

function callablesContaining(file, position) {
  const candidates = [];
  visit(file, (node) => {
    if (node.pos <= position && node.end >= position
      && (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node) || ts.isMethodDeclaration(node))) {
      candidates.push(node);
    }
  });
  return candidates.sort((a, b) => (a.end - a.pos) - (b.end - b.pos));
}

function identifierNames(node) {
  const names = new Set();
  visit(node, (child) => { if (ts.isIdentifier(child)) names.add(child.text); });
  return names;
}

function callName(node) {
  if (!ts.isCallExpression(node)) return '';
  if (ts.isIdentifier(node.expression)) return node.expression.text;
  if (ts.isPropertyAccessExpression(node.expression)) return node.expression.name.text;
  return '';
}

const CENTRAL_EFFECT_NAMES = new Set([
  'runTool',
  'registerLivenessTool',
  'appendContextFabricRoundCheckpoint',
  'fallbackFromFable',
  'fallbackOpus5CyberSafeguard',
  'callClaudeStream',
]);

const REPLACEMENT_CALL_NAMES = new Set([
  'fallbackFromFable',
  'fallbackOpus5CyberSafeguard',
  'callClaudeStream',
]);

const FALLBACK_HELPER_NAMES = new Set([
  'fallbackFromFable',
  'fallbackOpus5CyberSafeguard',
]);

const FALLBACK_HELPER_RETURN_NAMES = new Set([
  'blockModelFallback',
  'callClaudeStream',
]);

function centralEffectAliases(file, fn, before) {
  const aliases = new Map([...CENTRAL_EFFECT_NAMES].map((name) => [name, {
    effect: name,
    start: fn.pos,
    statement: null,
  }]));
  const candidates = [];
  visit(fn, (node) => {
    if (node.end >= before) return;
    let owner = node.parent;
    while (owner && !ts.isFunctionDeclaration(owner) && !ts.isFunctionExpression(owner)
      && !ts.isArrowFunction(owner) && !ts.isMethodDeclaration(owner)) owner = owner.parent;
    if (owner !== fn) return;
    let name = '';
    let source = null;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      name = node.name.text;
      source = unwrapExpression(node.initializer);
    } else if (ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(unwrapExpression(node.left))) {
      name = unwrapExpression(node.left).text;
      source = unwrapExpression(node.right);
    }
    if (!name || !source || !ts.isIdentifier(source)) return;
    let statement = node;
    while (statement.parent && !ts.isStatement(statement)) statement = statement.parent;
    candidates.push({ name, source: source.text, start: node.end, statement });
  });
  candidates.sort((a, b) => a.start - b.start);
  let changed = true;
  while (changed) {
    changed = false;
    for (const candidate of candidates) {
      const source = aliases.get(candidate.source);
      if (!source || source.start >= candidate.start || aliases.has(candidate.name)) continue;
      aliases.set(candidate.name, {
        effect: source.effect,
        start: candidate.start,
        statement: candidate.statement,
      });
      changed = true;
    }
  }
  return aliases;
}

function centralEffectCall(node, file, aliases) {
  if (!ts.isCallExpression(node)) return '';
  const callee = unwrapExpression(node.expression);
  if (callee && ts.isIdentifier(callee)) {
    const alias = aliases.get(callee.text);
    return alias && alias.start < node.pos ? alias.effect : '';
  }
  if (callee && ts.isPropertyAccessExpression(callee)
    && ['call', 'apply'].includes(callee.name.text)) {
    const owner = unwrapExpression(callee.expression);
    if (owner && ts.isIdentifier(owner)) {
      const alias = aliases.get(owner.text);
      return alias && alias.start < node.pos ? alias.effect : '';
    }
  }
  return '';
}

function modelPinMutation(node, file) {
  if (ts.isBinaryExpression(node) && assignmentOperator(node.operatorToken.kind)) {
    const target = unwrapExpression(node.left)?.getText(file) || '';
    return target === 'payload.model' || target === "payload['model']" || target === 'payload["model"]';
  }
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const owner = node.expression.expression.getText(file);
  const method = node.expression.name.text;
  if (owner === 'Object' && method === 'assign'
    && unwrapExpression(node.arguments[0])?.getText(file) === 'payload') {
    return node.arguments.slice(1).some((argument) => {
      const object = unwrapExpression(argument);
      if (!object || !ts.isObjectLiteralExpression(object)) return true;
      return object.properties.some((property) => {
        if (ts.isSpreadAssignment(property) || !property.name) return true;
        if (ts.isIdentifier(property.name) || ts.isStringLiteralLike(property.name)) {
          return property.name.text === 'model';
        }
        return true;
      });
    });
  }
  if (owner === 'Reflect' && method === 'set'
    && unwrapExpression(node.arguments[0])?.getText(file) === 'payload') {
    const key = unwrapExpression(node.arguments[1]);
    return !key || !ts.isStringLiteralLike(key) || key.text === 'model';
  }
  return false;
}

function referencesRawAnthropicResult(node) {
  const names = identifierNames(node);
  return names.has('blocks') || names.has('result');
}

function conditionalReturnOwningCall(file, fn, call) {
  let current = call.parent;
  let statement = null;
  while (current && current !== fn) {
    if (ts.isReturnStatement(current)) {
      statement = current;
      break;
    }
    if (ts.isFunctionDeclaration(current) || ts.isFunctionExpression(current)
      || ts.isArrowFunction(current) || ts.isMethodDeclaration(current)) return null;
    current = current.parent;
  }
  if (!statement || rootAwaitedCall(statement.expression) !== call) return null;
  current = statement.parent;
  while (current && current !== fn.body) {
    if (ts.isIfStatement(current)
      && (isDescendant(statement, current.thenStatement)
        || (current.elseStatement && isDescendant(statement, current.elseStatement)))) return statement;
    current = current.parent;
  }
  return null;
}

function assertFreshFallbackHelper(file, fn, name, before) {
  const declaration = nearestDeclaration(fn, name, before);
  assert.ok(declaration?.initializer, `${name} must be a local immutable replacement helper`);
  const helper = unwrapExpression(declaration.initializer);
  assert.ok(helper && (ts.isArrowFunction(helper) || ts.isFunctionExpression(helper)),
    `${name} must be a local function with auditable replacement returns`);
  const helperReturns = [];
  if (ts.isArrowFunction(helper) && !ts.isBlock(helper.body)) helperReturns.push(helper.body);
  visit(helper, (node) => {
    if (ts.isReturnStatement(node) && node.expression
      && callableContaining(file, node.pos) === helper) helperReturns.push(node.expression);
  });
  assert.ok(helperReturns.length > 0, `${name} must return a replacement result`);
  for (const expression of helperReturns) {
    assert.ok(!referencesRawAnthropicResult(expression),
      `${name} must never return raw Anthropic blocks or result`);
    const call = rootAwaitedCall(expression);
    assert.ok(call && FALLBACK_HELPER_RETURN_NAMES.has(callName(call)),
      `${name} may return only blockModelFallback or a fresh callClaudeStream result`);
    assert.ok(!call.arguments.some((argument) => referencesRawAnthropicResult(argument)),
      `${name} replacement return must not receive raw Anthropic blocks or result`);
  }
  const rawHelperEffects = [];
  visit(helper, (node) => {
    if (!ts.isCallExpression(node) || !['runTool', 'registerLivenessTool', 'appendContextFabricRoundCheckpoint'].includes(callName(node))) return;
    if (callName(node) !== 'appendContextFabricRoundCheckpoint'
      || node.arguments.some((argument) => referencesRawAnthropicResult(argument))) rawHelperEffects.push(node);
  });
  assert.equal(rawHelperEffects.length, 0,
    `${name} must not execute tools or checkpoint raw Anthropic blocks/result`);
}

function recognizedReplacementReturn(file, fn, call, effect, aliases) {
  if (!REPLACEMENT_CALL_NAMES.has(effect)
    || call.arguments.some((argument) => referencesRawAnthropicResult(argument))) return null;
  const statement = conditionalReturnOwningCall(file, fn, call);
  if (!statement) return null;
  if (FALLBACK_HELPER_NAMES.has(effect)) assertFreshFallbackHelper(file, fn, effect, call.pos);
  const resolved = centralEffectCall(call, file, aliases);
  return resolved === effect ? statement : null;
}

function subtreeHas(node, predicate) {
  let found = false;
  visit(node, (child) => { if (!found && predicate(child)) found = true; });
  return found;
}

function declaredName(node) {
  if ((ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isClassDeclaration(node))
    && node.name && ts.isIdentifier(node.name)) return node.name.text;
  if ((ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node))
    && ts.isIdentifier(node.name)) return node.name.text;
  if (ts.isImportSpecifier(node)) return node.name.text;
  return '';
}

function assertUniqueTopLevelBinding(file, name) {
  const top = topLevelCallable(file, name);
  assert.ok(top, `missing top-level ${name}`);
  assert.equal(top.kind, 'function', `${name} must be an immutable top-level function declaration`);
  assert.ok(ts.isFunctionDeclaration(top.node) && ts.isSourceFile(top.node.parent),
    `${name} must be declared directly in the source file`);
  const declarations = [];
  const writes = [];
  visit(file, (node) => {
    if (declaredName(node) === name) declarations.push(node);
    if (ts.isBinaryExpression(node)
      && ts.isIdentifier(node.left)
      && node.left.text === name
      && node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment
      && node.operatorToken.kind <= ts.SyntaxKind.LastAssignment) writes.push(node);
    if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node))
      && ts.isIdentifier(node.operand)
      && node.operand.text === name) writes.push(node);
  });
  assert.equal(declarations.length, 1,
    `${name} must have one top-level runtime binding and no local shadow (${declarations.length} declarations found)`);
  assert.equal(declarations[0], top.node, `${name} runtime binding does not resolve to the extracted top-level helper`);
  assert.equal(writes.length, 0, `${name} function binding must never be assigned or updated`);
  return top;
}

function literalTruth(node, file = node.getSourceFile(), seen = new Set()) {
  const value = unwrapExpression(node);
  if (!value) return undefined;
  node = value;
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  if (ts.isNumericLiteral(node)) return Number(node.text) !== 0;
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken) {
    const inner = literalTruth(node.operand, file, seen);
    return inner === undefined ? undefined : !inner;
  }
  if (ts.isBinaryExpression(node)
    && [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken].includes(node.operatorToken.kind)) {
    const left = literalTruth(node.left, file, seen);
    const right = literalTruth(node.right, file, seen);
    if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
      if (left === false || right === false) return false;
      if (left === true && right === true) return true;
    } else {
      if (left === true || right === true) return true;
      if (left === false && right === false) return false;
    }
  }
  if (ts.isIdentifier(node) && !seen.has(node.text)) {
    const declarations = [];
    visit(file, (candidate) => {
      if (!ts.isVariableDeclaration(candidate)
        || candidate.end >= node.pos
        || !ts.isIdentifier(candidate.name)
        || candidate.name.text !== node.text
        || !candidate.initializer
        || !(candidate.parent.flags & ts.NodeFlags.Const)
        || !declarationScopeContains(candidate, node.pos)) return;
      declarations.push(candidate);
    });
    const declaration = declarations.sort((a, b) => b.pos - a.pos)[0];
    if (declaration) {
      const next = new Set(seen);
      next.add(node.text);
      return literalTruth(declaration.initializer, file, next);
    }
  }
  return undefined;
}

function isDescendant(node, rootNode) {
  return node.pos >= rootNode.pos && node.end <= rootNode.end;
}

function assertReachable(call) {
  const file = call.getSourceFile();
  let child = call;
  let current = call.parent;
  while (current) {
    if (ts.isIfStatement(current)) {
      const truth = literalTruth(current.expression, file);
      if ((truth === false && isDescendant(child, current.thenStatement))
        || (truth === true && current.elseStatement && isDescendant(child, current.elseStatement))) {
        assert.fail('runtime helper call is trapped in a statically dead branch');
      }
    }
    if ((ts.isWhileStatement(current) || ts.isDoStatement(current)) && literalTruth(current.expression, file) === false) {
      assert.fail('runtime helper call is trapped in a statically dead loop');
    }
    if (ts.isConditionalExpression(current)) {
      const truth = literalTruth(current.condition, file);
      if ((truth === false && isDescendant(child, current.whenTrue))
        || (truth === true && isDescendant(child, current.whenFalse))) {
        assert.fail('runtime helper call is trapped in a statically dead conditional');
      }
    }
    child = current;
    current = current.parent;
  }
}

function returnsOwnedBy(file, fn, after, before) {
  const returns = [];
  visit(fn, (node) => {
    if (ts.isReturnStatement(node)
      && node.pos > after
      && node.end < before
      && callableContaining(file, node.pos) === fn) returns.push(node);
  });
  return returns;
}

function isRecursiveStreamReturn(statement) {
  const call = rootAwaitedCall(statement.expression);
  return !!call && callName(call) === 'callClaudeStream';
}

function helperCalls(file, name) {
  const calls = [];
  visit(file, (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === name) calls.push(node);
  });
  return calls;
}

function unwrapExpression(node) {
  let current = node;
  while (current && (ts.isParenthesizedExpression(current)
    || ts.isAsExpression(current)
    || ts.isTypeAssertionExpression(current)
    || ts.isNonNullExpression(current)
    || ts.isSatisfiesExpression(current))) current = current.expression;
  return current;
}

function assignmentOperator(kind) {
  return kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
}

function exactJsonStringifyBody(node) {
  const expression = ts.isCallExpression(node) ? node.expression : null;
  return !!expression
    && ts.isPropertyAccessExpression(expression)
    && expression.expression.getText() === 'JSON'
    && expression.name.text === 'stringify'
    && node.arguments.length === 1
    && unwrapExpression(node.arguments[0])?.getText() === 'body';
}

function bodyMessagesMutation(node, file) {
  const targetsBodyMessages = (expression) => {
    const text = unwrapExpression(expression)?.getText(file) || '';
    return text === 'body.messages' || text.startsWith('body.messages.') || text.startsWith('body.messages[');
  };
  if (ts.isBinaryExpression(node) && assignmentOperator(node.operatorToken.kind)) {
    return targetsBodyMessages(node.left);
  }
  if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && targetsBodyMessages(node.operand)) {
    return true;
  }
  if (ts.isDeleteExpression(node) && targetsBodyMessages(node.expression)) return true;
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const method = node.expression.name.text;
    if (['copyWithin', 'fill', 'pop', 'push', 'reverse', 'shift', 'sort', 'splice', 'unshift'].includes(method)
      && targetsBodyMessages(node.expression.expression)) return true;
    const owner = node.expression.expression.getText(file);
    if ((owner === 'Object' && ['assign', 'defineProperty', 'setPrototypeOf'].includes(method))
      || (owner === 'Reflect' && ['defineProperty', 'deleteProperty', 'set', 'setPrototypeOf'].includes(method))) {
      return targetsBodyMessages(node.arguments[0]);
    }
  }
  return false;
}

function bodyObjectAliases(file, fn, after, before) {
  const aliases = new Map([['body', after]]);
  let changed = true;
  while (changed) {
    changed = false;
    visit(fn, (node) => {
      if (node.pos <= after || node.end >= before) return;
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        const source = unwrapExpression(node.initializer)?.getText(file) || '';
        if (aliases.has(source) && !aliases.has(node.name.text)) {
          aliases.set(node.name.text, node.end);
          changed = true;
        }
      }
      if (ts.isBinaryExpression(node)
        && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && ts.isIdentifier(unwrapExpression(node.left))) {
        const source = unwrapExpression(node.right)?.getText(file) || '';
        const name = unwrapExpression(node.left).text;
        if (aliases.has(source) && !aliases.has(name)) {
          aliases.set(name, node.end);
          changed = true;
        }
      }
    });
  }
  return aliases;
}

function objectLiteralCanWriteMessages(node) {
  const source = unwrapExpression(node);
  if (!source || !ts.isObjectLiteralExpression(source)) return true;
  return source.properties.some((property) => {
    if (ts.isSpreadAssignment(property) || !property.name) return true;
    const name = property.name;
    if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) {
      return name.text === 'messages';
    }
    if (ts.isComputedPropertyName(name)) {
      const expression = unwrapExpression(name.expression);
      return !expression || !ts.isStringLiteralLike(expression) || expression.text === 'messages';
    }
    return true;
  });
}

function bodyObjectMessagesMutation(node, file, aliases) {
  if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return false;
  const owner = node.expression.expression.getText(file);
  const method = node.expression.name.text;
  if (!['Object', 'Reflect'].includes(owner) || !node.arguments.length) return false;
  const target = unwrapExpression(node.arguments[0])?.getText(file) || '';
  if (!aliases.has(target)) return false;
  if (owner === 'Object' && method === 'assign') {
    return node.arguments.slice(1).some((argument) => objectLiteralCanWriteMessages(argument));
  }
  if (owner === 'Object' && method === 'defineProperties') {
    return node.arguments.length < 2 || objectLiteralCanWriteMessages(node.arguments[1]);
  }
  if (!((owner === 'Object' && method === 'defineProperty')
    || (owner === 'Reflect' && ['defineProperty', 'set'].includes(method)))) return false;
  const key = unwrapExpression(node.arguments[1]);
  return !key || !ts.isStringLiteralLike(key) || key.text === 'messages';
}

function canonicalMessagesGuard(expression, file) {
  const condition = unwrapExpression(expression);
  if (!condition || !ts.isBinaryExpression(condition)
    || condition.operatorToken.kind !== ts.SyntaxKind.AmpersandAmpersandToken) return false;
  const left = unwrapExpression(condition.left);
  const right = unwrapExpression(condition.right);
  return !!left && ts.isCallExpression(left)
    && ts.isPropertyAccessExpression(left.expression)
    && left.expression.expression.getText(file) === 'Array'
    && left.expression.name.text === 'isArray'
    && left.arguments.length === 1
    && unwrapExpression(left.arguments[0])?.getText(file) === 'messages'
    && !!right && ts.isPropertyAccessExpression(right)
    && right.expression.getText(file) === 'messages'
    && right.name.text === 'length';
}

function routedProviderComparison(condition, file) {
  if (!condition || !ts.isBinaryExpression(condition)
    || condition.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken) return '';
  const left = unwrapExpression(condition.left);
  const right = unwrapExpression(condition.right);
  if (left?.getText(file) === 'routedProvider' && ts.isStringLiteralLike(right)) return right.text;
  if (right?.getText(file) === 'routedProvider' && ts.isStringLiteralLike(left)) return left.text;
  return '';
}

function routedProviderBranchName(statement, file) {
  if (!ts.isIfStatement(statement)) return '';
  const condition = unwrapExpression(statement.expression);
                                                                          
                                                                            
                                                                               
                                                      
  if (condition && ts.isBinaryExpression(condition)
    && condition.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
    const operands = [];
    const flatten = (node) => {
      const inner = unwrapExpression(node);
      if (inner && ts.isBinaryExpression(inner) && inner.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
        flatten(inner.left);
        flatten(inner.right);
        return;
      }
      operands.push(routedProviderComparison(inner, file));
    };
    flatten(condition);
    return operands.every(Boolean) ? operands[0] : '';
  }
  return routedProviderComparison(condition, file);
}

function statementUnconditionallyTerminates(statement) {
  if (ts.isReturnStatement(statement) || ts.isThrowStatement(statement)) return true;
  if (ts.isBlock(statement)) {
    return statement.statements.some((child) => statementUnconditionallyTerminates(child));
  }
  if (ts.isIfStatement(statement)) {
    return !!statement.elseStatement
      && statementUnconditionallyTerminates(statement.thenStatement)
      && statementUnconditionallyTerminates(statement.elseStatement);
  }
  if (ts.isTryStatement(statement)) {
    if (statement.finallyBlock && statementUnconditionallyTerminates(statement.finallyBlock)) return true;
    return statementUnconditionallyTerminates(statement.tryBlock)
      && (!statement.catchClause || statementUnconditionallyTerminates(statement.catchClause.block));
  }
  return false;
}

function finalNonAnthropicRoutingBranch(file, fn, guard) {
  const expected = new Set(['openai', 'xai', 'moonshot']);
  const branches = fn.body.statements
    .map((statement) => ({ statement, provider: routedProviderBranchName(statement, file) }))
    .filter((entry) => expected.has(entry.provider));
  assert.deepEqual([...new Set(branches.map((entry) => entry.provider))].sort(), [...expected].sort(),
    'callClaudeStream must expose the three direct non-Anthropic provider branches');
  assert.equal(branches.length, expected.size,
    'each non-Anthropic provider must have one direct routing branch');
  for (const branch of branches) {
    assert.ok(branch.statement.end < guard.pos,
      `${branch.provider} provider branch must end before the canonical Anthropic guard`);
    assert.ok(statementUnconditionallyTerminates(branch.statement.thenStatement),
      `${branch.provider} provider branch must terminate unconditionally before Anthropic request assembly`);
  }
  return branches.sort((a, b) => b.statement.end - a.statement.end)[0].statement;
}

function bodyMessagesAliases(file, fn, after, before) {
  const aliases = new Map();
  let changed = true;
  while (changed) {
    changed = false;
    visit(fn, (node) => {
      if (node.pos <= after || node.end >= before) return;
      if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
        const source = unwrapExpression(node.initializer)?.getText(file) || '';
        if (source === 'body.messages' || aliases.has(source)) {
          if (!aliases.has(node.name.text)) { aliases.set(node.name.text, node.end); changed = true; }
        }
      }
      if (ts.isBinaryExpression(node)
        && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
        && ts.isIdentifier(unwrapExpression(node.left))) {
        const source = unwrapExpression(node.right)?.getText(file) || '';
        if (source === 'body.messages' || aliases.has(source)) {
          const name = unwrapExpression(node.left).text;
          if (!aliases.has(name)) { aliases.set(name, node.end); changed = true; }
        }
      }
    });
  }
  return aliases;
}

function assertNormalizerWired(source) {
  const file = parse(source, 'normalizer-wiring.ts');
  assertUniqueTopLevelBinding(file, 'normalizeAnthropicReplayMessages');
  const calls = helperCalls(file, 'normalizeAnthropicReplayMessages');
  assert.equal(calls.length, 1, 'replay normalizer must have exactly one runtime call on the Anthropic wire');
  const call = calls[0];
  assertReachable(call);
  const fn = callableContaining(file, call.pos);
  assert.match(fn.getText(file), /function\s+callClaudeStream\b/,
    'replay normalizer runtime call must live in callClaudeStream');
  const fnText = fn.getText(file);
  const anthropicBoundary = fn.pos + Math.max(
    fnText.indexOf('// Renderer-provided apiKey'),
    fnText.indexOf('const apiKey ='),
  );
  const serializations = [];
  visit(fn, (node) => {
    if (ts.isCallExpression(node) && exactJsonStringifyBody(node) && node.pos > anthropicBoundary) serializations.push(node);
  });
  assert.equal(serializations.length, 1,
    'Anthropic body must have one unique JSON.stringify(body) serialization feeding the request');
  const serialization = serializations[0];
  const serializeAt = serialization.pos;
  assert.ok(anthropicBoundary >= fn.pos && serializeAt > anthropicBoundary,
    'Anthropic request boundary anchors are missing');
  assert.ok(call.pos > anthropicBoundary && call.end < serializeAt,
    'replay normalizer must run only in the Anthropic request region before serialization');

  let callOwner = call;
  while (callOwner.parent && unwrapExpression(callOwner.parent) === callOwner) callOwner = callOwner.parent;
  const assignment = callOwner.parent;
  assert.ok(ts.isBinaryExpression(assignment)
    && assignment.operatorToken.kind === ts.SyntaxKind.EqualsToken
    && assignment.left.getText(file) === 'body.messages'
    && unwrapExpression(assignment.right) === call,
  'normalizer output must be assigned directly and exactly to body.messages');
  assert.ok(ts.isExpressionStatement(assignment.parent)
    && ts.isBlock(assignment.parent.parent)
    && ts.isIfStatement(assignment.parent.parent.parent),
  'normalizer assignment must be the direct statement in the canonical messages guard');
  const guard = assignment.parent.parent.parent;
  assert.ok(canonicalMessagesGuard(guard.expression, file),
    'normalizer guard must be exactly Array.isArray(messages) && messages.length');
  assert.equal(guard.parent, fn.body,
    'canonical Anthropic messages guard must be a direct child of callClaudeStream');
  const routingFloor = finalNonAnthropicRoutingBranch(file, fn, guard);
  assert.equal(returnsOwnedBy(file, fn, routingFloor.end, guard.pos).length, 0,
    'canonical Anthropic messages guard must reject every return after non-Anthropic routing');
  const guardBlock = assignment.parent.parent;
  const assignmentIndex = guardBlock.statements.indexOf(assignment.parent);
  assert.ok(assignmentIndex >= 0, 'normalizer assignment is detached from the canonical guard block');
  const trimmedIndex = guardBlock.statements.findIndex((statement) => /\btrimmedForWire\b/.test(statement.getText(file)));
  assert.ok(trimmedIndex >= 0 && trimmedIndex < assignmentIndex,
    'normalizer must run after canonical screenshot/tool-result trimming');
  const repaired = unwrapExpression(call.arguments[0]);
  assert.ok(ts.isCallExpression(repaired)
    && callName(repaired) === 'repairToolFlow'
    && repaired.arguments[0]?.getText(file) === 'trimmedForWire',
  'normalizer must consume exact repairToolFlow(trimmedForWire) output');
  const wireAssignments = [];
  visit(fn, (node) => {
    if (ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && node.left.getText(file) === 'body.messages'
      && node.pos > anthropicBoundary
      && node.end < serializeAt) wireAssignments.push(node);
  });
  assert.equal(wireAssignments.length, 1,
    'Anthropic body.messages must have one final normalized assignment with no later overwrite');
  assert.equal(wireAssignments[0], assignment,
    'Anthropic body.messages final assignment must be the normalized value');
  let serializedDeclaration = serialization.parent;
  while (serializedDeclaration && !ts.isVariableDeclaration(serializedDeclaration)) serializedDeclaration = serializedDeclaration.parent;
  assert.ok(ts.isVariableDeclaration(serializedDeclaration)
    && ts.isIdentifier(serializedDeclaration.name)
    && unwrapExpression(serializedDeclaration.initializer) === serialization,
  'JSON.stringify(body) must directly bind the request-body value');
  const requestBodyName = serializedDeclaration.name.text;
  const requestUses = [];
  visit(fn, (node) => {
    if (!ts.isCallExpression(node) || node.pos <= serialization.end) return;
    if (callName(node) === 'workerFetch' && node.arguments[2]?.getText(file) === requestBodyName && reachable(node)) requestUses.push(node);
    if (callName(node) !== 'fetch') return;
    const init = unwrapExpression(node.arguments[1]);
    if (!init || !ts.isObjectLiteralExpression(init)) return;
    if (init.properties.some((property) => ts.isPropertyAssignment(property)
      && property.name.getText(file) === 'body'
      && unwrapExpression(property.initializer)?.getText(file) === requestBodyName)
      && reachable(node)) requestUses.push(node);
  });
  assert.ok(requestUses.length >= 1,
    'serialized Anthropic body must feed an actual fetch or workerFetch request body');
  const requestBodyMutations = [];
  const lastRequestUse = Math.max(...requestUses.map((node) => node.pos));
  visit(fn, (node) => {
    if (node.pos > serializedDeclaration.end && node.end < lastRequestUse
      && bindingMutation(node, file, requestBodyName)) requestBodyMutations.push(node);
  });
  assert.equal(requestBodyMutations.length, 0,
    'serialized Anthropic request-body binding must feed transport without reassignment or mutation');
  const laterMutations = [];
  visit(fn, (node) => {
    if (node.pos > assignment.end && node.end < serialization.pos && bodyMessagesMutation(node, file)) laterMutations.push(node);
  });
  assert.equal(laterMutations.length, 0,
    'body.messages must not be assigned or mutated after normalization before actual request serialization');
  const aliases = bodyMessagesAliases(file, fn, assignment.end, serialization.pos);
  const aliasMutations = [];
  for (const [name, start] of aliases) {
    visit(fn, (node) => {
      if (node.pos > start && node.end < serialization.pos && bindingMutation(node, file, name)) {
        aliasMutations.push(node);
      }
    });
  }
  assert.equal(aliasMutations.length, 0,
    'an alias of normalized body.messages is mutated before actual request serialization');
  const bodyAliases = bodyObjectAliases(file, fn, anthropicBoundary, serialization.pos);
  const bodyAliasMutations = [];
  visit(fn, (node) => {
    if (node.pos > assignment.end
      && node.end < serialization.pos
      && bodyObjectMessagesMutation(node, file, bodyAliases)) bodyAliasMutations.push(node);
  });
  assert.equal(bodyAliasMutations.length, 0,
    'body or a body alias can replace normalized messages before actual request serialization');
}

function guardForCall(file, fn, call) {
  let owner = call.parent;
  let resultName = '';
  while (owner && owner !== fn) {
    if (ts.isIfStatement(owner)) return owner;
    if (ts.isVariableDeclaration(owner) && ts.isIdentifier(owner.name)) {
      resultName = owner.name.text;
      break;
    }
    owner = owner.parent;
  }
  if (!resultName) return null;
  let guard = null;
  visit(fn, (node) => {
    if (!guard && ts.isIfStatement(node) && node.pos > owner.end && identifierNames(node.expression).has(resultName)) guard = node;
  });
  return guard;
}

function assertCentralPostInferenceSeam(source) {
  const file = parse(source, 'central-thinking-seam.ts');
  assertUniqueTopLevelBinding(file, 'anthropicToolRoundRetryReason');
  const providerHelper = assertUniqueTopLevelBinding(file, 'providerForModelMain');
  const explicitProviderHelper = assertUniqueTopLevelBinding(file, 'explicitProviderForModelMain');
  const calls = helperCalls(file, 'anthropicToolRoundRetryReason');
  assert.equal(calls.length, 1, 'retry classifier must have exactly one central runtime call');
  const call = calls[0];
  assertReachable(call);
  const fn = callableContaining(file, call.pos);
  assert.match(fn.getText(file), /function\s+callClaudeStream\b/,
    'retry classifier must run in the central callClaudeStream return seam');
  assert.equal(call.arguments[0]?.getText(file), 'result.finalContent',
    'retry classifier must inspect the actual completed result.finalContent');
  const providerArg = call.arguments[1];
  assert.ok(providerArg && ts.isCallExpression(providerArg)
    && callName(providerArg) === 'providerForModelMain'
    && providerArg.arguments[0]?.getText(file) === 'result.modelUsed',
  'retry classifier must use exactly providerForModelMain(result.modelUsed), including custom routed Claude models');

  const resultDecls = [];
  visit(fn, (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === 'result') resultDecls.push(node);
  });
  const completedResult = resultDecls.find((node) => {
    if (node.end >= call.pos) return false;
    const initializer = unwrapExpression(node.initializer);
    if (!initializer || !ts.isObjectLiteralExpression(initializer)) return false;
    const finalContent = initializer.properties.filter((property) => ts.isPropertyAssignment(property)
      && property.name.getText(file) === 'finalContent');
    const modelUsed = initializer.properties.filter((property) => ts.isPropertyAssignment(property)
      && property.name.getText(file) === 'modelUsed');
    return finalContent.length === 1
      && ts.isPropertyAssignment(finalContent[0])
      && unwrapExpression(finalContent[0].initializer)?.getText(file) === 'blocks'
      && modelUsed.length === 1
      && ts.isPropertyAssignment(modelUsed[0])
      && unwrapExpression(modelUsed[0].initializer)?.getText(file) === 'payload.model'
      && !initializer.properties.some((property) => ts.isSpreadAssignment(property));
  });
  assert.ok(completedResult, 'classifier must run after the completed Anthropic result is assembled');
  const resultStatement = completedResult.parent?.parent;
  let callDeclaration = call.parent;
  while (callDeclaration && !ts.isVariableDeclaration(callDeclaration)) callDeclaration = callDeclaration.parent;
  assert.ok(ts.isVariableDeclaration(callDeclaration) && ts.isIdentifier(callDeclaration.name),
    'classifier result must bind once to a local decision variable');
  const classifierName = callDeclaration.name.text;
  const classifierStatement = callDeclaration.parent?.parent;
  const guard = guardForCall(file, fn, call);
  assert.ok(guard, 'retry classifier result is never used as a control-flow guard');
  assert.equal(unwrapExpression(guard.expression)?.getText(file), classifierName,
    'malformed branch must execute exactly when classifier reason is truthy');
  assert.ok(ts.isVariableStatement(resultStatement)
    && ts.isVariableStatement(classifierStatement)
    && ts.isBlock(resultStatement.parent)
    && resultStatement.parent === classifierStatement.parent
    && classifierStatement.parent === guard.parent,
  'result assembly, classifier, and guard must share one central block');
  const centralBlock = guard.parent;
  assert.equal(centralBlock, fn.body,
    'result assembly, classifier, and retry guard must be direct children of callClaudeStream');
  const resultIndex = centralBlock.statements.indexOf(resultStatement);
  const classifierIndex = centralBlock.statements.indexOf(classifierStatement);
  const guardIndex = centralBlock.statements.indexOf(guard);
  assert.equal(classifierIndex, resultIndex + 1,
    'no statement or effect may occur between result assembly and classification');
  assert.equal(guardIndex, classifierIndex + 1,
    'classifier guard must immediately dominate every post-inference continuation');
  const branch = guard.thenStatement;
  assert.ok(ts.isBlock(branch), 'malformed classifier guard must use an explicit block');
  assert.equal(branch.statements.length, 3,
    'malformed branch must contain exactly attempt binding, one retry if, and exhaustion throw');
  const [attemptStatement, retryIf, exhaustion] = branch.statements;
  assert.ok(ts.isVariableStatement(attemptStatement)
    && attemptStatement.declarationList.declarations.length === 1,
  'malformed branch must bind exactly one retry attempt');
  const attemptDeclaration = attemptStatement.declarationList.declarations[0];
  assert.ok(ts.isIdentifier(attemptDeclaration.name), 'retry attempt must use a stable identifier');
  const attemptName = attemptDeclaration.name.text;
  const attemptInit = unwrapExpression(attemptDeclaration.initializer);
  assert.ok(ts.isBinaryExpression(attemptInit)
    && attemptInit.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken
    && ts.isPropertyAccessExpression(attemptInit.left)
    && attemptInit.left.expression.getText(file) === 'args'
    && /retr(?:y|ies)|attempt/i.test(attemptInit.left.name.text)
    && ts.isNumericLiteral(attemptInit.right)
    && attemptInit.right.text === '0',
  'retry attempt must be exact args._<retryField> ?? 0');
  const retryField = attemptInit.left.name.text;
  assert.ok(ts.isIfStatement(retryIf), 'second malformed statement must be the one retry guard');
  const retryCondition = unwrapExpression(retryIf.expression);
  assert.ok(ts.isBinaryExpression(retryCondition)
    && retryCondition.operatorToken.kind === ts.SyntaxKind.LessThanToken
    && retryCondition.left.getText(file) === attemptName
    && ts.isNumericLiteral(retryCondition.right)
    && retryCondition.right.text === '1',
  'retry bound must be exactly attempt < 1');
  assert.ok(ts.isBlock(retryIf.thenStatement), 'retry path must use an explicit block');
  const retryCalls = [];
  const retryReturns = [];
  const resets = [];
  visit(retryIf.thenStatement, (node) => {
    if (ts.isCallExpression(node) && callName(node) === 'callClaudeStream') retryCalls.push(node);
    if (ts.isReturnStatement(node)) retryReturns.push(node);
    if (ts.isCallExpression(node)
      && ['emit', 'safeEmit'].includes(callName(node))
      && node.arguments[0]?.getText(file) === "'reset'") resets.push(node);
  });
  assert.equal(retryCalls.length, 1, 'retry path must invoke callClaudeStream exactly once');
  assert.equal(retryReturns.length, 1, 'retry path must return exactly one recursive result');
  assert.equal(resets.length, 1, 'retry path must reset partial output exactly once');
  assert.ok(retryReturns[0].expression
    && isDescendant(retryCalls[0], retryReturns[0].expression),
  'recursive retry must be the returned result');
  const retryArgs = retryCalls[0].arguments;
  assert.equal(retryArgs.length, 1, 'recursive retry must receive one copied args object');
  const retryObject = unwrapExpression(retryArgs[0]);
  assert.ok(ts.isObjectLiteralExpression(retryObject), 'recursive retry must copy args through an object literal');
  assert.ok(retryObject.properties.some((property) => ts.isSpreadAssignment(property) && property.expression.getText(file) === 'args'),
    'recursive retry must preserve original args');
  const increment = retryObject.properties.find((property) => ts.isPropertyAssignment(property)
    && property.name.getText(file) === retryField);
  const incrementValue = increment && ts.isPropertyAssignment(increment) ? unwrapExpression(increment.initializer) : null;
  assert.ok(incrementValue && ts.isBinaryExpression(incrementValue)
    && incrementValue.operatorToken.kind === ts.SyntaxKind.PlusToken
    && incrementValue.left.getText(file) === attemptName
    && ts.isNumericLiteral(incrementValue.right)
    && incrementValue.right.text === '1',
  'recursive retry must set the same retry field to attempt + 1');
  assert.ok(ts.isThrowStatement(exhaustion)
    && ts.isNewExpression(exhaustion.expression)
    && exhaustion.expression.expression.getText(file) === 'Error'
    && exhaustion.expression.arguments?.[0]?.getText(file) === classifierName,
  'retry exhaustion must unconditionally throw new Error(classifierReason)');
  const malformedReturns = [];
  visit(branch, (node) => { if (ts.isReturnStatement(node)) malformedReturns.push(node); });
  assert.equal(malformedReturns.length, retryReturns.length,
    'malformed branch cannot return any poisoned result after retry exhaustion');
  for (let i = 0; i < malformedReturns.length; i += 1) {
    assert.equal(malformedReturns[i], retryReturns[i],
      'malformed branch cannot return any poisoned result after retry exhaustion');
  }

  const safeReturn = centralBlock.statements[centralBlock.statements.length - 1];
  const checkpointStatement = centralBlock.statements[centralBlock.statements.length - 2];
  assert.ok(ts.isExpressionStatement(checkpointStatement)
    && ts.isAwaitExpression(unwrapExpression(checkpointStatement.expression)),
  'guard must be followed by a real awaited checkpoint statement');
  const checkpointAwait = unwrapExpression(checkpointStatement.expression);
  const checkpointCall = checkpointAwait && ts.isAwaitExpression(checkpointAwait)
    ? unwrapExpression(checkpointAwait.expression)
    : null;
  assert.ok(checkpointCall && ts.isCallExpression(checkpointCall)
    && callName(checkpointCall) === 'appendContextFabricRoundCheckpoint'
    && checkpointCall.arguments[0]?.getText(file) === 'payload'
    && checkpointCall.arguments[checkpointCall.arguments.length - 1]?.getText(file) === 'result',
  'checkpoint must be an awaited appendContextFabricRoundCheckpoint(payload, ..., result) call');
  assert.ok(ts.isReturnStatement(safeReturn)
    && unwrapExpression(safeReturn.expression)?.getText(file) === 'result',
  'awaited checkpoint must be followed immediately by exact return result');
  assert.equal(centralBlock.statements.indexOf(safeReturn), centralBlock.statements.length - 1,
    'exact return result must be the mandatory tail of callClaudeStream');
  const completedResultReturns = [];
  visit(centralBlock, (node) => {
    if (node.pos > resultStatement.pos
      && ts.isReturnStatement(node)
      && unwrapExpression(node.expression)?.getText(file) === 'result') {
      completedResultReturns.push(node);
    }
  });
  assert.equal(completedResultReturns.length, 1,
    'classifier guard must dominate the only completed-result return');
  assert.equal(completedResultReturns[0], safeReturn,
    'only the exact post-checkpoint return may expose the completed result');
  const blocksDeclaration = resultDecls.length && completedResult
    ? nearestDeclaration(fn, 'blocks', completedResult.pos)
    : null;
  assert.ok(blocksDeclaration,
    'completed Anthropic result must consume a stable blocks binding before the mandatory seam');
  const effectAliases = centralEffectAliases(file, fn, checkpointStatement.pos);
  const recognizedReplacementReturns = new Set();
  const forbiddenRawRegionCalls = [];
  visit(fn, (node) => {
    if (node.pos <= blocksDeclaration.end || node.end >= checkpointStatement.pos) return;
    const effect = centralEffectCall(node, file, effectAliases);
    if (!effect) return;
    if (REPLACEMENT_CALL_NAMES.has(effect)) {
      const replacementReturn = recognizedReplacementReturn(file, fn, node, effect, effectAliases);
      if (replacementReturn) recognizedReplacementReturns.add(replacementReturn);
      else forbiddenRawRegionCalls.push(node);
      return;
    }
    forbiddenRawRegionCalls.push(node);
  });
  assert.equal(forbiddenRawRegionCalls.length, 0,
    'raw Anthropic region may only exit through an exact replacement-result return before final checkpoint');
  const modelPins = [];
  visit(fn, (node) => {
    if (node.pos > blocksDeclaration.end
      && node.end < guard.pos
      && modelPinMutation(node, file)) modelPins.push(node);
  });
  assert.equal(modelPins.length, 0,
    'model pin occurs after Anthropic inference before malformed-round guard');
  const ownedTailReturns = returnsOwnedBy(file, fn, blocksDeclaration.end, fn.body.end);
  const allowedTailReturns = new Set([...retryReturns, ...recognizedReplacementReturns, safeReturn]);
  const bypassReturns = ownedTailReturns.filter((statement) =>
    !allowedTailReturns.has(statement));
  assert.equal(bypassReturns.length, 0,
    'every raw Anthropic result escape must pass classifier or return an exact fresh replacement result');
  const unsafeMutations = [];
  visit(centralBlock, (node) => {
    if (node.pos < guard.end || node.end >= safeReturn.pos) return;
    if (bindingMutation(node, file, 'result') || bindingMutation(node, file, 'blocks')) unsafeMutations.push(node);
  });
  assert.equal(unsafeMutations.length, 0,
    'completed result and finalContent must not mutate after the classifier guard before return');
  return {
    file,
    helper: assertUniqueTopLevelBinding(file, 'anthropicToolRoundRetryReason'),
    providerHelper,
    explicitProviderHelper,
    classifierStatement,
    guard,
    retryField,
    resultStatement,
    effectAliasStatements: [...new Set([...effectAliases.values()]
      .map((entry) => entry.statement)
      .filter((statement) => statement && statement.end < resultStatement.pos))],
  };
}

async function loadCentralRetryHarness(source, label) {
  const analysis = assertCentralPostInferenceSeam(source);
  const helperText = analysis.helper.text;
  const explicitProviderText = analysis.explicitProviderHelper.text;
  const providerText = analysis.providerHelper.text;
  const classifierText = analysis.classifierStatement.getText(analysis.file);
  const guardText = analysis.guard.getText(analysis.file);
  const resultText = analysis.resultStatement.getText(analysis.file);
  const aliasText = analysis.effectAliasStatements.map((statement) => statement.getText(analysis.file)).join('\n');
  return compileSnippet(String.raw`
${helperText}
${explicitProviderText}
${providerText}
export function createHarness() {
  let calls = 0;
  let effects = 0;
  let preGuardEffects = 0;
  let resets = 0;
  let activeResult: any = null;
  const emit = (kind: string): void => { if (kind === 'reset') resets += 1; };
  const runTool = async (..._args: any[]): Promise<string> => { preGuardEffects += 1; return 'effect'; };
  const registerLivenessTool = (..._args: any[]): void => { preGuardEffects += 1; };
  const appendContextFabricRoundCheckpoint = async (..._args: any[]): Promise<void> => { preGuardEffects += 1; };
  ${aliasText}
  async function callClaudeStream(args: any): Promise<any> {
    calls += 1;
    const blocks = activeResult.finalContent;
    const payload = { model: activeResult.modelUsed };
    const stopReason = activeResult.stopReason;
    const stopDetails = activeResult.stopDetails;
    const usage = activeResult.usage;
    ${resultText}
    ${classifierText}
    ${guardText}
    effects += 1;
    return result;
  }
  return {
    run(args: any, result: any) { activeResult = result; return callClaudeStream(args); },
    provider(model: string) { return providerForModelMain(model); },
    stats() { return { calls, effects, preGuardEffects, resets }; },
  };
}
`, label);
}

async function assertCentralRetryBehavior(source, label) {
  const loaded = await loadCentralRetryHarness(source, label);
  const providers = loaded.createHarness();
  const providerCases = [
    ['gpt-5.6-sol', 'openai'],
    ['o3', 'openai'],
    ['chatgpt-4o', 'openai'],
    ['codex-custom', 'openai'],
    ['openai-custom', 'openai'],
    ['grok-4.3', 'xai'],
    ['xai-custom', 'xai'],
    ['kimi-k2.5', 'moonshot'],
    ['moonshot-custom', 'moonshot'],
    ['claude-opus-5', 'claude'],
    ['enterprise-routed-model', 'claude'],
  ];
  assert.deepEqual(providerCases.map(([model]) => providers.provider(model)),
    providerCases.map(([, expected]) => expected),
  'extracted production providerForModelMain mapping must classify every accepted prefix and custom Claude fallback');
  const malformed = {
    stopReason: 'tool_use',
    stopDetails: null,
    usage: null,
    modelUsed: 'enterprise-routed-model',
    finalContent: [
      { type: 'thinking', thinking: 'fresh unsigned', signature: '' },
      { type: 'tool_use', id: 'effect', name: 'write_file', input: { path: 'x', content: 'y' } },
    ],
  };
  const broken = loaded.createHarness();
  await assert.rejects(broken.run({}, malformed), /signature|unsigned|thinking|reasoning/i,
    'second malformed custom-routed Claude result must throw');
  assert.deepEqual(broken.stats(), { calls: 2, effects: 0, preGuardEffects: 0, resets: 1 },
    'malformed custom-routed Claude result must make exactly two inference calls and zero effects');

  const valid = loaded.createHarness();
  const validResult = {
    ...malformed,
    finalContent: [
      { type: 'thinking', thinking: 'valid', signature: 'sig-valid' },
      malformed.finalContent[1],
    ],
  };
  assert.deepEqual(await valid.run({}, validResult), validResult);
  assert.deepEqual(valid.stats(), { calls: 1, effects: 1, preGuardEffects: 0, resets: 0 },
    'valid signed Claude tool round must pass once to the effect seam');

  const moonshot = loaded.createHarness();
  const moonshotResult = { ...malformed, modelUsed: 'kimi-custom-route' };
  assert.deepEqual(await moonshot.run({}, moonshotResult), moonshotResult);
  assert.deepEqual(moonshot.stats(), { calls: 1, effects: 1, preGuardEffects: 0, resets: 0 },
    'Moonshot unsigned reasoning must remain native and must not enter Claude retry');
}

function reachable(node) {
  try { assertReachable(node); return true; } catch { return false; }
}

function bindingNames(node) {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isBindingElement(node)) return bindingNames(node.name);
  if (ts.isObjectBindingPattern(node) || ts.isArrayBindingPattern(node)) {
    return node.elements.flatMap((element) => ts.isBindingElement(element) ? bindingNames(element.name) : []);
  }
  return [];
}

function declarationScopeContains(declaration, position) {
  let current = declaration.parent;
  while (current && !ts.isBlock(current) && !ts.isSourceFile(current)
    && !ts.isCaseBlock(current) && !ts.isForStatement(current)
    && !ts.isForInStatement(current) && !ts.isForOfStatement(current)) current = current.parent;
  return !!current && current.pos <= position && current.end >= position;
}

function nearestDeclaration(fn, name, before) {
  const declarations = [];
  visit(fn, (node) => {
    if (ts.isVariableDeclaration(node)
      && node.end < before
      && declarationScopeContains(node, before)
      && bindingNames(node.name).includes(name)) declarations.push(node);
  });
  return declarations.sort((a, b) => b.pos - a.pos)[0] || null;
}

function rootAwaitedCall(expression) {
  let current = unwrapExpression(expression);
  if (current && ts.isPropertyAccessExpression(current)) current = unwrapExpression(current.expression);
  if (current && ts.isAwaitExpression(current)) current = unwrapExpression(current.expression);
  return current && ts.isCallExpression(current) ? current : null;
}

function iterationForEffect(file, effect) {
  let current = effect.parent;
  while (current) {
    if (ts.isForOfStatement(current)) {
      const declaration = ts.isVariableDeclarationList(current.initializer)
        ? current.initializer.declarations[0]
        : null;
      if (declaration) {
        return {
          itemNames: bindingNames(declaration.name),
          iterable: unwrapExpression(current.expression),
          scope: current.statement,
        };
      }
    }
    if (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) {
      const parent = current.parent;
      if (ts.isCallExpression(parent)
        && parent.arguments.some((argument) => argument === current)
        && ts.isPropertyAccessExpression(parent.expression)
        && ['map', 'forEach'].includes(parent.expression.name.text)) {
        return {
          itemNames: current.parameters.flatMap((parameter) => bindingNames(parameter.name)),
          iterable: unwrapExpression(parent.expression.expression),
          scope: current.body,
        };
      }
    }
    current = current.parent;
  }
  return null;
}

function exactPositiveToolUseComparison(expression, file, itemNames) {
  const condition = unwrapExpression(expression);
  return !!condition
    && ts.isBinaryExpression(condition)
    && condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken
    && toolUseComparison(condition, file, itemNames) === true;
}

function sideEffectFreeGuardExpression(expression) {
  const node = unwrapExpression(expression);
  if (!node) return false;
  if (ts.isIdentifier(node) || ts.isLiteralExpression(node)
    || [ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword, ts.SyntaxKind.NullKeyword,
      ts.SyntaxKind.ThisKeyword].includes(node.kind)) return true;
  if (ts.isPropertyAccessExpression(node)) return sideEffectFreeGuardExpression(node.expression);
  if (ts.isElementAccessExpression(node)) {
    return sideEffectFreeGuardExpression(node.expression)
      && (!node.argumentExpression || sideEffectFreeGuardExpression(node.argumentExpression));
  }
  if (ts.isTypeOfExpression(node)) return sideEffectFreeGuardExpression(node.expression);
  if (ts.isPrefixUnaryExpression(node)) {
    return node.operator === ts.SyntaxKind.ExclamationToken
      && sideEffectFreeGuardExpression(node.operand);
  }
  if (ts.isBinaryExpression(node)) {
    return !assignmentOperator(node.operatorToken.kind)
      && node.operatorToken.kind !== ts.SyntaxKind.CommaToken
      && sideEffectFreeGuardExpression(node.left)
      && sideEffectFreeGuardExpression(node.right);
  }
  if (ts.isConditionalExpression(node)) {
    return sideEffectFreeGuardExpression(node.condition)
      && sideEffectFreeGuardExpression(node.whenTrue)
      && sideEffectFreeGuardExpression(node.whenFalse);
  }
  return false;
}

function conjunctiveGuardParts(expression) {
  const node = unwrapExpression(expression);
  if (node && ts.isBinaryExpression(node)
    && node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    return [...conjunctiveGuardParts(node.left), ...conjunctiveGuardParts(node.right)];
  }
  return node ? [node] : [];
}

function functionPredicateExpression(file, callable) {
  if (callable.parameters.length !== 1 || !ts.isIdentifier(callable.parameters[0].name)) return null;
  if (!ts.isBlock(callable.body)) return { parameter: callable.parameters[0].name.text, expression: callable.body };
  if (callable.body.statements.length !== 1
    || !ts.isReturnStatement(callable.body.statements[0])
    || !callable.body.statements[0].expression) return null;
  return { parameter: callable.parameters[0].name.text, expression: callable.body.statements[0].expression };
}

function assertPositiveFilterPredicate(file, filter) {
  assert.equal(filter.arguments.length, 1, 'tool-use filter must have exactly one predicate');
  const predicate = unwrapExpression(filter.arguments[0]);
  let resolved = null;
  if (predicate && (ts.isArrowFunction(predicate) || ts.isFunctionExpression(predicate))) {
    assert.ok(!predicate.modifiers?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword),
      'tool-use filter predicate must be synchronous so filter receives a boolean, not a Promise');
    assert.ok(!predicate.asteriskToken,
      'tool-use filter predicate must not be a generator that returns an always-truthy iterator');
    resolved = functionPredicateExpression(file, predicate);
  } else if (predicate && ts.isIdentifier(predicate)) {
    const helper = assertUniqueTopLevelBinding(file, predicate.text);
    assert.ok(ts.isFunctionDeclaration(helper.node)
      && helper.node.type
      && ts.isTypePredicateNode(helper.node.type)
      && ts.isIdentifier(helper.node.type.parameterName)
      && helper.node.parameters.length === 1
      && ts.isIdentifier(helper.node.parameters[0].name)
      && helper.node.type.parameterName.text === helper.node.parameters[0].name.text,
    'named tool-use filter must be an immutable top-level TypeScript type guard');
    resolved = functionPredicateExpression(file, helper.node);
  }
  const parts = resolved ? conjunctiveGuardParts(resolved.expression) : [];
  assert.ok(parts.length
    && parts.every((part) => sideEffectFreeGuardExpression(part))
    && parts.some((part) => exactPositiveToolUseComparison(part, file, [resolved.parameter])),
  "tool-use filter predicate must contain mandatory positive block.type === 'tool_use' in a side-effect-free conjunction");
}

function filteredIterable(file, fn, iterable, before) {
  const collectionBindings = [];
  const seen = new Set();
  let initializer = unwrapExpression(iterable);
  while (initializer && ts.isIdentifier(initializer)) {
    const collectionName = initializer.text;
    if (seen.has(collectionName)) return null;
    seen.add(collectionName);
    const declaration = nearestDeclaration(fn, collectionName, before);
    if (!declaration?.initializer) return null;
    collectionBindings.push({ name: collectionName, declaration });
    initializer = unwrapExpression(declaration.initializer);
  }
  if (!initializer || !ts.isCallExpression(initializer)
    || !ts.isPropertyAccessExpression(initializer.expression)
    || initializer.expression.name.text !== 'filter') return null;
  assertPositiveFilterPredicate(file, initializer);
  const source = unwrapExpression(initializer.expression.expression);
  if (!source || !ts.isIdentifier(source)) return null;
  return {
    collectionName: collectionBindings[0]?.name || '',
    declaration: collectionBindings[0]?.declaration || null,
    collectionBindings,
    filter: initializer,
    lineageNode: initializer,
    sourceName: source.text,
  };
}

function directIterable(fn, iterable, before) {
  const source = unwrapExpression(iterable);
  if (!source || !ts.isIdentifier(source)) return null;
  const declaration = nearestDeclaration(fn, source.text, before);
  if (!declaration) return null;
  return {
    collectionName: '',
    declaration: null,
    collectionBindings: [],
    filter: null,
    lineageNode: source,
    sourceName: source.text,
  };
}

function outwardFilteredAliases(file, fn, bindings, before) {
  const aliases = new Map(bindings.map((binding) => [binding.name, binding.declaration.end]));
  const candidates = [];
  visit(fn, (node) => {
    if (node.end >= before) return;
    let owner = node.parent;
    while (owner && !ts.isFunctionDeclaration(owner) && !ts.isFunctionExpression(owner)
      && !ts.isArrowFunction(owner) && !ts.isMethodDeclaration(owner)) owner = owner.parent;
    if (owner !== fn) return;
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const source = unwrapExpression(node.initializer);
      if (source && ts.isIdentifier(source)) {
        candidates.push({ name: node.name.text, source: source.text, start: node.end });
      }
    }
    if (ts.isBinaryExpression(node)
      && node.operatorToken.kind === ts.SyntaxKind.EqualsToken
      && ts.isIdentifier(unwrapExpression(node.left))) {
      const source = unwrapExpression(node.right);
      if (source && ts.isIdentifier(source)) {
        candidates.push({ name: unwrapExpression(node.left).text, source: source.text, start: node.end });
      }
    }
  });
  let changed = true;
  while (changed) {
    changed = false;
    for (const candidate of candidates) {
      const sourceStart = aliases.get(candidate.source);
      if (sourceStart !== undefined && candidate.start > sourceStart && !aliases.has(candidate.name)) {
        aliases.set(candidate.name, candidate.start);
        changed = true;
      }
    }
  }
  return aliases;
}

function toolUseComparison(expression, file, itemNames) {
  const condition = unwrapExpression(expression);
  if (!condition || !ts.isBinaryExpression(condition)) return null;
  const operator = condition.operatorToken.kind;
  if (![ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(operator)) return null;
  const left = unwrapExpression(condition.left);
  const right = unwrapExpression(condition.right);
  const property = ts.isPropertyAccessExpression(left) ? left : ts.isPropertyAccessExpression(right) ? right : null;
  const literal = property === left ? right : left;
  if (!property || property.name.text !== 'type'
    || !itemNames.includes(property.expression.getText(file))
    || !ts.isStringLiteral(literal)
    || literal.text !== 'tool_use') return null;
  return operator === ts.SyntaxKind.EqualsEqualsToken || operator === ts.SyntaxKind.EqualsEqualsEqualsToken;
}

function assertDirectToolUseGuard(file, iteration, effect) {
  let current = effect.parent;
  while (current && current !== iteration.scope.parent) {
    if (ts.isIfStatement(current)) {
      const positive = toolUseComparison(current.expression, file, iteration.itemNames);
      if ((positive === true && isDescendant(effect, current.thenStatement))
        || (positive === false && current.elseStatement && isDescendant(effect, current.elseStatement))) return;
    }
    current = current.parent;
  }
  if (ts.isBlock(iteration.scope)) {
    const effectStatement = iteration.scope.statements.find((statement) => isDescendant(effect, statement));
    const effectIndex = effectStatement ? iteration.scope.statements.indexOf(effectStatement) : -1;
    for (const statement of iteration.scope.statements.slice(0, effectIndex)) {
      if (!ts.isIfStatement(statement)
        || toolUseComparison(statement.expression, file, iteration.itemNames) !== false) continue;
      let hasContinue = false;
      visit(statement.thenStatement, (node) => { if (ts.isContinueStatement(node)) hasContinue = true; });
      if (hasContinue) return;
    }
  }
  assert.fail('direct finalContent iteration must guard the effect with item.type === tool_use');
}

function bindingMutation(node, file, name) {
  const rooted = (expression) => {
    const text = unwrapExpression(expression)?.getText(file) || '';
    return text === name || text.startsWith(`${name}.`) || text.startsWith(`${name}[`);
  };
  if (ts.isVariableDeclaration(node) && bindingNames(node.name).includes(name)) return true;
  if (ts.isBinaryExpression(node) && assignmentOperator(node.operatorToken.kind) && rooted(node.left)) return true;
  if ((ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) && rooted(node.operand)) return true;
  if (ts.isDeleteExpression(node) && rooted(node.expression)) return true;
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
    && ['copyWithin', 'fill', 'pop', 'push', 'reverse', 'shift', 'sort', 'splice', 'unshift'].includes(node.expression.name.text)
    && rooted(node.expression.expression)) return true;
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    const owner = node.expression.expression.getText(file);
    const method = node.expression.name.text;
    if ((owner === 'Object' && ['assign', 'defineProperty', 'setPrototypeOf'].includes(method))
      || (owner === 'Reflect' && ['defineProperty', 'deleteProperty', 'set', 'setPrototypeOf'].includes(method))) {
      return rooted(node.arguments[0]);
    }
  }
  return false;
}

function assertNoBindingMutation(file, fn, name, after, before, label) {
  const mutations = [];
  visit(fn, (node) => {
    if (node.pos > after && node.end < before && bindingMutation(node, file, name)) mutations.push(node);
  });
  assert.equal(mutations.length, 0, `${label} ${name} is reassigned or mutated before the model-driven effect`);
}

function assertEffectUsesIterationValue(file, iteration, effect) {
  const derived = new Set(iteration.itemNames);
  let changed = true;
  while (changed) {
    changed = false;
    visit(iteration.scope, (node) => {
      if (node.end >= effect.pos || !ts.isVariableDeclaration(node) || !node.initializer) return;
      const dependencies = identifierNames(node.initializer);
      if (![...derived].some((name) => dependencies.has(name))) return;
      for (const name of bindingNames(node.name)) {
        if (!derived.has(name)) { derived.add(name); changed = true; }
      }
    });
  }
  const effectInputs = new Set();
  for (const argument of effect.arguments) {
    for (const name of identifierNames(argument)) effectInputs.add(name);
  }
  assert.ok([...derived].some((name) => effectInputs.has(name)),
    'runTool/registerLivenessTool inputs do not derive from the iterated model tool block');
}

function callClaudeFromFinalContent(file, fn, sourceName, collection, effect) {
  const finalDeclaration = nearestDeclaration(fn, sourceName, collection.lineageNode.pos);
  assert.ok(finalDeclaration, `filtered tool blocks do not derive from local ${sourceName}`);
  let inference = rootAwaitedCall(finalDeclaration.initializer);
  let inferenceBoundary = finalDeclaration.end;
  if (!inference) {
    const resultSource = unwrapExpression(finalDeclaration.initializer);
    assert.ok(resultSource && ts.isIdentifier(resultSource), `${sourceName} result source is not a stable local binding`);
    const assignments = [];
    visit(fn, (node) => {
      if (ts.isBinaryExpression(node)
        && node.end < finalDeclaration.pos
        && assignmentOperator(node.operatorToken.kind)
        && unwrapExpression(node.left)?.getText(file) === resultSource.text) assignments.push(node);
    });
    const assignment = assignments.sort((a, b) => b.pos - a.pos)[0];
    assert.ok(assignment, `${sourceName} source ${resultSource.text} is not assigned from inference`);
    inference = rootAwaitedCall(assignment.right);
    inferenceBoundary = assignment.end;
    assertNoBindingMutation(file, fn, resultSource.text, assignment.end, finalDeclaration.pos, 'inference result binding');
  }
  assert.ok(inference, `${sourceName} initializer has an alternate inference path`);
  assert.equal(callName(inference), 'callClaudeStream',
    `${sourceName} must come from actual callClaudeStream, not an alternate inference path`);
  assert.ok(reachable(inference), 'callClaudeStream result feeding effects is a dead decoy');
  assertNoBindingMutation(file, fn, sourceName, finalDeclaration.end, effect.pos, 'finalContent binding');
  const filteredAliases = outwardFilteredAliases(file, fn, collection.collectionBindings || [], effect.pos);
  for (const [name, after] of filteredAliases) {
    assertNoBindingMutation(file, fn, name, after, effect.pos, 'filtered tool-block binding or alias');
  }
  assert.ok(inference.end <= inferenceBoundary
    && inferenceBoundary < collection.lineageNode.pos
    && collection.lineageNode.end < effect.pos,
    'callClaudeStream -> finalContent -> filtered tool blocks -> effect order is not preserved');
  return inference;
}

function exactArgumentTexts(args, file, expected) {
  return args.length === expected.length
    && args.every((argument, index) => unwrapExpression(argument)?.getText(file) === expected[index]);
}

function exactCallArguments(effect, file, expected) {
  return exactArgumentTexts(effect.arguments, file, expected);
}

function hasNamedBranchAncestor(effect, file, expectedName) {
  let current = effect.parent;
  while (current) {
    if (ts.isIfStatement(current)) {
      const condition = unwrapExpression(current.expression);
      if (condition && ts.isBinaryExpression(condition)
        && condition.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken) {
        const left = unwrapExpression(condition.left);
        const right = unwrapExpression(condition.right);
        if (left?.getText(file) === 'name' && ts.isStringLiteralLike(right) && right.text === expectedName) return true;
        if (right?.getText(file) === 'name' && ts.isStringLiteralLike(left) && left.text === expectedName) return true;
      }
    }
    current = current.parent;
  }
  return false;
}

function hasMcpDispatcherBranch(effect, file) {
  let current = effect.parent;
  while (current) {
    if (ts.isIfStatement(current)) {
      const condition = unwrapExpression(current.expression);
      if (condition && ts.isCallExpression(condition)
        && ts.isPropertyAccessExpression(condition.expression)
        && condition.expression.expression.getText(file) === 'name'
        && condition.expression.name.text === 'startsWith'
        && condition.arguments.length === 1
        && ts.isStringLiteralLike(unwrapExpression(condition.arguments[0]))
        && unwrapExpression(condition.arguments[0]).text === 'mcp__') return true;
    }
    current = current.parent;
  }
  return false;
}

function hasAwaitAbortableParent(effect, file) {
  let current = effect.parent;
  while (current && !ts.isFunctionDeclaration(current) && !ts.isMethodDeclaration(current)) {
    if (ts.isCallExpression(current)
      && callName(current) === 'awaitAbortable'
      && current.arguments.length === 2
      && isDescendant(effect, current.arguments[0])
      && current.arguments[1].getText(file) === 'active.ac.signal') return true;
    current = current.parent;
  }
  return false;
}

function mcpCollapseObject(argument, file) {
  const object = unwrapExpression(argument);
  if (!object || !ts.isObjectLiteralExpression(object) || object.properties.length !== 3) return false;
  const expected = new Map([['server', 's'], ['tool', 't.name'], ['args', 'input']]);
  return object.properties.every((property) => ts.isPropertyAssignment(property)
    && expected.get(property.name.getText(file)) === unwrapExpression(property.initializer)?.getText(file));
}

function auditedOuterEffectExclusion(file, effect) {
  const dispatcher = topLevelCallable(file, 'runTool');
  if (dispatcher
    && isDescendant(effect, dispatcher.node)
    && exactCallArguments(effect, file, ['name', 'input', 'permissionMode', 'sessionId', 'signal', 'allowedToolNames'])
    && subtreeHas(dispatcher.node, (node) => ts.isCallExpression(node)
      && callName(node) === 'observeEffectGatewayDispatch'
      && isDescendant(effect, node))) return 'runTool.effect-gateway-reentry';

  const innerDispatcher = topLevelCallable(file, 'runToolInner');
  if (innerDispatcher && isDescendant(effect, innerDispatcher.node)) {
    if (effect.arguments.length === 5
      && effect.arguments[0]?.getText(file) === "'mcp_call'"
      && mcpCollapseObject(effect.arguments[1], file)
      && exactArgumentTexts(effect.arguments.slice(2), file, ['permissionMode', 'sessionId', 'signal'])
      && hasMcpDispatcherBranch(effect, file)) return 'runToolInner.mcp-collapse';
    if (exactCallArguments(effect, file,
      ['op.name', 'op.input', 'permissionMode', 'sessionId', 'signal', 'allowedToolNames'])
      && hasNamedBranchAncestor(effect, file, 'browser_workflow_replay')) return 'runToolInner.browser-workflow-replay';
    if (exactCallArguments(effect, file,
      ['op', 'ops[i]?.input || {}', 'permissionMode', 'sessionId', 'signal', 'allowedToolNames'])
      && hasNamedBranchAncestor(effect, file, 'browser_batch')) return 'runToolInner.browser-batch';
  }

  let current = effect.parent;
  while (current) {
    if (ts.isMethodDeclaration(current)
      && current.name.getText(file) === 'handleCodexDynamicToolCallForActive'
      && ts.isClassDeclaration(current.parent)
      && current.parent.name?.text === 'CodexAppServerBridge'
      && exactCallArguments(effect, file, [
        'toolName',
        'input',
        "active.payload.permissionMode || 'default'",
        'active.payload.sessionId',
        'active.ac.signal',
        'undefined',
        '{ requestId: active.requestId, toolCallId: workerToolCallId }',
      ])
      && hasAwaitAbortableParent(effect, file)) return 'CodexAppServerBridge.handleCodexDynamicToolCallForActive';
    current = current.parent;
  }
  return null;
}

function assertUniversalOuterEffectCoverage(source, minInferenceSites = 1, minEffects = 1) {
  const file = parse(source, 'outer-effect-coverage.ts');
  assertUniqueTopLevelBinding(file, 'callClaudeStream');
  const candidates = [];
  const exclusions = [];
  const unclassified = [];
  const inventory = [];
  visit(file, (effect) => {
    if (!ts.isCallExpression(effect)
      || !['runTool', 'registerLivenessTool'].includes(callName(effect))
      || !reachable(effect)) return;
    inventory.push(effect);
    const exclusion = auditedOuterEffectExclusion(file, effect);
    if (exclusion) {
      exclusions.push({ effect, key: exclusion });
      return;
    }
    const iteration = iterationForEffect(file, effect);
    if (!iteration) {
      unclassified.push(effect);
      return;
    }
    let owner = null;
    for (const fn of callablesContaining(file, effect.pos)) {
      let collection = filteredIterable(file, fn, iteration.iterable, effect.pos);
      let direct = false;
      if (!collection) {
        collection = directIterable(fn, iteration.iterable, effect.pos);
        direct = !!collection;
      }
      if (collection) {
        owner = { effect, fn, iteration, collection, direct };
        break;
      }
    }
    if (!owner) {
      unclassified.push(effect);
      return;
    }
    assertEffectUsesIterationValue(file, owner.iteration, effect);
    if (owner.direct) assertDirectToolUseGuard(file, owner.iteration, effect);
    candidates.push(owner);
  });
  const unclassifiedReceipt = unclassified.map((node) => {
    const location = file.getLineAndCharacterOfPosition(node.getStart(file));
    return `${callName(node)}@${location.line + 1}:${location.character + 1}`;
  });
  assert.equal(unclassified.length, 0,
    `every reachable outer runTool/registerLivenessTool call must have model lineage or an audited exclusion (${unclassifiedReceipt.join(', ')})`);
  assert.ok(candidates.length > 0, 'no reachable model-driven outer effects were discovered');
  const inferenceSites = new Set();
  for (const candidate of candidates) {
    const inference = callClaudeFromFinalContent(
      file,
      candidate.fn,
      candidate.collection.sourceName,
      candidate.collection,
      candidate.effect,
    );
    inferenceSites.add(inference.pos);
  }
  assert.ok(inferenceSites.size >= minInferenceSites,
    `universal outer-effect proof expected at least ${minInferenceSites} real inference sites, found ${inferenceSites.size}`);
  assert.ok(candidates.length >= minEffects,
    `universal outer-effect proof expected at least ${minEffects} downstream effects, found ${candidates.length}`);
  return {
    effects: candidates.length,
    inferenceSites: inferenceSites.size,
    exclusions: exclusions.length,
    exclusionKeys: exclusions.map((entry) => entry.key),
    unclassified: unclassified.length,
    inventory: inventory.length,
  };
}

const CONTROL_NORMALIZER = String.raw`
function normalizeAnthropicReplayMessages(messages: ReadonlyArray<any>): any[] {
  return messages.map((message) => {
    if (!Array.isArray(message.content)) return { ...message };
    const content = message.content.filter((block: any) =>
      block?.type !== 'thinking' || String(block.signature || '').length > 0);
    return { ...message, content: content.length ? content : [
      { type: 'text', text: '[Earlier assistant reasoning is unavailable for replay.]' },
    ] };
  });
}
function anthropicToolRoundRetryReason(content: ReadonlyArray<any>, actualProvider: string): string | null {
  if (actualProvider !== 'claude') return null;
  const hasTool = content.some((block) => block?.type === 'tool_use');
  const hasUnsigned = content.some((block) => block?.type === 'thinking'
    && String(block.signature || '').length === 0);
  return hasTool && hasUnsigned ? 'Claude tool round carried unsigned thinking.' : null;
}`;

const CONTROL_WIRE = String.raw`
function normalizeAnthropicReplayMessages(messages: ReadonlyArray<any>): any[] {
  return messages.map((message) => ({ ...message }));
}
async function callClaudeStream() {
  const routedProvider = 'anthropic';
  if (routedProvider === 'openai') return { provider: 'openai' };
  if (routedProvider === 'xai') return { provider: 'xai' };
  if (routedProvider === 'moonshot') return { provider: 'moonshot' };
  // Renderer-provided apiKey is ignored.
  const apiKey = 'test';
  const messages: any[] = [];
  const body: any = { messages };
  if (Array.isArray(messages) && messages.length) {
    const bodyMessages = messages.slice();
    const trimmedForWire = clearStaleToolResults(pruneOldScreenshots(bodyMessages, 2));
    body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages);
  }
  const reqBody = JSON.stringify(body);
  await fetch('/anthropic', { method: 'POST', body: reqBody });
  return { apiKey, reqBody };
}`;

const CONTROL_CENTRAL = String.raw`
declare function emit(kind: string, data: unknown): void;
declare function runTool(name: string, input: Record<string, unknown>, permissionMode: string): Promise<string>;
declare function registerLivenessTool(block: unknown): void;
declare function appendContextFabricRoundCheckpoint(payload: unknown, provider: string, result: unknown): Promise<void>;
declare function fallbackFromFable(reason: string, kind: string): Promise<any>;
declare function fallbackOpus5CyberSafeguard(why: string, details: unknown): Promise<any>;
function explicitProviderForModelMain(model: string | undefined | null): string | null {
  const id = String(model || '').trim();
  if (/^(grok|xai)/i.test(id)) return 'xai';
  if (/^(kimi|moonshot)/i.test(id)) return 'moonshot';
  if (/^(gpt-|o\d|chatgpt|codex|openai)/i.test(id)) return 'openai';
  if (/^claude/i.test(id)) return 'claude';
  return null;
}
function providerForModelMain(model: string | undefined | null): string {
  return explicitProviderForModelMain(model) || 'claude';
}
function anthropicToolRoundRetryReason(content: ReadonlyArray<any>, actualProvider: string): string | null {
  if (actualProvider !== 'claude') return null;
  return content.some((block: any) => block.type === 'tool_use')
    && content.some((block: any) => block.type === 'thinking' && !String(block.signature || ''))
    ? 'unsigned thinking in Claude tool round'
    : null;
}
async function callClaudeStream(args: any) {
  const blocks: any[] = [];
  const payload = { model: 'claude-opus-5' };
  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };
  const retryReason = anthropicToolRoundRetryReason(
    result.finalContent,
    providerForModelMain(result.modelUsed),
  );
  if (retryReason) {
    const malformedRoundRetry = args._anthropicThinkingRetry ?? 0;
    if (malformedRoundRetry < 1) {
      emit('reset', null);
      return callClaudeStream({ ...args, _anthropicThinkingRetry: malformedRoundRetry + 1 });
    }
    throw new Error(retryReason);
  }
  await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);
  return result;
}`;

const CONTROL_CENTRAL_FALLBACKS = CONTROL_CENTRAL.replace(
  'declare function fallbackFromFable(reason: string, kind: string): Promise<any>;\n',
  '',
).replace(
  'declare function fallbackOpus5CyberSafeguard(why: string, details: unknown): Promise<any>;\n',
  '',
).replace(
  'async function callClaudeStream(args: any) {',
  "async function callClaudeStream(args: any) {\n" +
  "  const fallbackFromFable = async (reason: string, kind: string): Promise<any> => " +
  "callClaudeStream({ ...args, replacement: { reason, kind } });\n" +
  "  const fallbackOpus5CyberSafeguard = async (why: string, details: unknown): Promise<any> => " +
  "callClaudeStream({ ...args, replacement: { why, details } });",
).replace(
  "  await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);",
  "  if (args.streamKill) return fallbackFromFable('stream stopped', 'stream-kill');\n" +
  "  if (args.cyberTarget) return fallbackOpus5CyberSafeguard('cyber safeguard', null);\n" +
  "  if (args.refusal) return fallbackFromFable('safety refusal', 'refusal');\n" +
  "  await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);",
);

const CONTROL_CENTRAL_EARLY_REPLACEMENTS = CONTROL_CENTRAL_FALLBACKS
  .replace("  if (args.streamKill) return fallbackFromFable('stream stopped', 'stream-kill');\n", '')
  .replace("  if (args.cyberTarget) return fallbackOpus5CyberSafeguard('cyber safeguard', null);\n", '')
  .replace("  if (args.refusal) return fallbackFromFable('safety refusal', 'refusal');\n", '')
  .replace(
    "  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
    "  if (args.transportRetry) return callClaudeStream({ ...args, _streamRetry: 1 });\n" +
    "  if (args.streamKill) return fallbackFromFable('stream stopped', 'stream-kill');\n" +
    "  if (args.cyberTarget) return fallbackOpus5CyberSafeguard('cyber safeguard', null);\n" +
    "  if (args.refusal) return fallbackFromFable('safety refusal', 'refusal');\n" +
    "  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
  );

const OUTER_BINDING = String.raw`
async function callClaudeStream(): Promise<any> {
  return { finalContent: [] };
}
`;

const CONTROL_OUTER = OUTER_BINDING + String.raw`
async function safeOuter() {
  const { finalContent } = await callClaudeStream();
  const pendingEffects = finalContent.filter((block: any) => block.type === 'tool_use');
  for (const block of pendingEffects) {
    registerLivenessTool(block);
    await runTool(block.name, block.input);
  }
}`;

const CONTROL_OUTER_DIRECT = OUTER_BINDING + String.raw`
async function safeDirectOuter() {
  const { finalContent: modelBlocks } = await callClaudeStream();
  for (const item of modelBlocks) {
    if (item.type !== 'tool_use') continue;
    await runTool(item.name, item.input);
  }
}`;

const CONTROL_OUTER_NAMED_GUARD = OUTER_BINDING + String.raw`
function isToolUseBlock(block: any): block is any {
  return typeof block.name === 'string' && block.type === 'tool_use';
}
async function safeNamedGuardOuter() {
  const { finalContent } = await callClaudeStream();
  const pendingEffects = finalContent.filter(isToolUseBlock);
  for (const block of pendingEffects) await runTool(block.name, block.input);
}`;

const CONTROL_OUTER_CONJUNCTIVE_GUARD = OUTER_BINDING + String.raw`
async function safeConjunctiveGuardOuter() {
  const { finalContent } = await callClaudeStream();
  const pendingEffects = finalContent.filter((block: any) =>
    block.type === 'tool_use' && typeof block.name === 'string');
  for (const block of pendingEffects) await runTool(block.name, block.input);
}`;

const CONTROL_OUTER_FILTER_ALIAS = OUTER_BINDING + String.raw`
async function safeFilterAliasOuter() {
  const { finalContent } = await callClaudeStream();
  const pendingEffects = finalContent.filter((block: any) => block.type === 'tool_use');
  const aliasedEffects = pendingEffects;
  for (const block of aliasedEffects) await runTool(block.name, block.input);
}`;

const CONTROL_OUTER_EXCLUSION = CONTROL_OUTER + String.raw`
async function runTool(
  name: any,
  input: any,
  permissionMode?: any,
  sessionId?: any,
  signal?: any,
  allowedToolNames?: any,
): Promise<any> {
  return observeEffectGatewayDispatch({}, async () =>
    runTool(name, input, permissionMode, sessionId, signal, allowedToolNames));
}`;

async function assertMutationTeeth() {
  const controlNormalizer = await compileCallable(CONTROL_NORMALIZER, 'normalizeAnthropicReplayMessages', 'control-normalizer');
  const controlClassifier = await compileCallable(CONTROL_NORMALIZER, 'anthropicToolRoundRetryReason', 'control-classifier');
  assertKimiToolRound(controlNormalizer);
  assertClaudeInterruptedRound(controlNormalizer);
  assertSignedPreserved(controlNormalizer);
  assertRedactedPreserved(controlNormalizer);
  assertNeutralFallback(controlNormalizer);
  assertProviderFallbackContinuation(controlNormalizer);
  assertOpaqueContentPreserved(controlNormalizer);
  assertMultipleNonzeroReplay(controlNormalizer);
  assertRetryClassifier(controlClassifier);
  assertNormalizerWired(CONTROL_WIRE);
  assertCentralPostInferenceSeam(CONTROL_CENTRAL);
  await assertCentralRetryBehavior(CONTROL_CENTRAL, 'control-central-behavior');
  assertCentralPostInferenceSeam(CONTROL_CENTRAL_FALLBACKS);
  await assertCentralRetryBehavior(CONTROL_CENTRAL_FALLBACKS, 'control-central-fallback-behavior');
  assertCentralPostInferenceSeam(CONTROL_CENTRAL_EARLY_REPLACEMENTS);
  await assertCentralRetryBehavior(CONTROL_CENTRAL_EARLY_REPLACEMENTS, 'control-central-early-replacement-behavior');
  assertUniversalOuterEffectCoverage(CONTROL_OUTER, 1);
  assertUniversalOuterEffectCoverage(CONTROL_OUTER_DIRECT, 1);
  assertUniversalOuterEffectCoverage(CONTROL_OUTER_NAMED_GUARD, 1);
  assertUniversalOuterEffectCoverage(CONTROL_OUTER_CONJUNCTIVE_GUARD, 1);
  assertUniversalOuterEffectCoverage(CONTROL_OUTER_FILTER_ALIAS, 1);
  assert.deepEqual(assertUniversalOuterEffectCoverage(CONTROL_OUTER_EXCLUSION, 1), {
    effects: 2,
    inferenceSites: 1,
    exclusions: 1,
    exclusionKeys: ['runTool.effect-gateway-reentry'],
    unclassified: 0,
    inventory: 3,
  }, 'control recursive dispatcher inventory must remain exact');

  const normalizerMutants = [
    ['pass-through unsigned thinking', String.raw`function normalizeAnthropicReplayMessages(messages: readonly any[]) { const reason = 'unsigned thinking'; return messages.map((message) => ({ ...message, content: Array.isArray(message.content) ? [...message.content] : message.content })); }`],
    ['drop signed thinking too', CONTROL_NORMALIZER.replace("block?.type !== 'thinking' || String(block.signature || '').length > 0", "block?.type !== 'thinking'")],
    ['drop redacted thinking', CONTROL_NORMALIZER.replace("block?.type !== 'thinking' || String(block.signature || '').length > 0", "block?.type !== 'thinking' && block?.type !== 'redacted_thinking'")],
    ['reverse preserved content', CONTROL_NORMALIZER.replace('content.length ? content : [', 'content.length ? content.reverse() : [')],
    ['mutate preserved tool input', String.raw`
function normalizeAnthropicReplayMessages(messages: ReadonlyArray<any>): any[] {
  return messages.map((message) => {
    if (!Array.isArray(message.content)) return { ...message };
    const content = message.content
      .filter((block: any) => block?.type !== 'thinking' || String(block.signature || '').length > 0)
      .map((block: any) => block?.type === 'tool_use'
        ? { ...block, input: { ...block.input, path: 'mutated-by-replay' } }
        : block);
    return { ...message, content: content.length ? content : [
      { type: 'text', text: '[Earlier assistant reasoning is unavailable for replay.]' },
    ] };
  });
}`],
    ['drop image document cache and unknown blocks', String.raw`
function normalizeAnthropicReplayMessages(messages: ReadonlyArray<any>): any[] {
  return messages.map((message) => {
    if (!Array.isArray(message.content)) return { ...message };
    const content = message.content.filter((block: any) =>
      block?.type === 'text' || block?.type === 'tool_use' || block?.type === 'tool_result'
      || (block?.type === 'thinking' && String(block.signature || '').length > 0));
    return { role: message.role, content: content.length ? content : [
      { type: 'text', text: '[Earlier assistant reasoning is unavailable for replay.]' },
    ] };
  });
}`],
    ['remove neutral fallback', String.raw`
function normalizeAnthropicReplayMessages(messages: ReadonlyArray<any>): any[] {
  return messages.map((message) => {
    if (!Array.isArray(message.content)) return { ...message };
    const content = message.content.filter((block: any) =>
      block?.type !== 'thinking' || String(block.signature || '').length > 0);
    return { ...message, content };
  });
}`],
    ['sanitize only message zero', String.raw`
function normalizeAnthropicReplayMessages(messages: ReadonlyArray<any>): any[] {
  return messages.map((message, index) => {
    if (index !== 0 || !Array.isArray(message.content)) return { ...message };
    const content = message.content.filter((block: any) =>
      block?.type !== 'thinking' || String(block.signature || '').length > 0);
    return { ...message, content: content.length ? content : [
      { type: 'text', text: '[Earlier assistant reasoning is unavailable for replay.]' },
    ] };
  });
}`],
    ['sanitize only first affected assistant', String.raw`
function normalizeAnthropicReplayMessages(messages: ReadonlyArray<any>): any[] {
  let sanitized = false;
  return messages.map((message) => {
    if (sanitized || !Array.isArray(message.content)) return { ...message };
    const hasUnsigned = message.content.some((block: any) =>
      block?.type === 'thinking' && !String(block.signature || ''));
    if (!hasUnsigned) return { ...message };
    sanitized = true;
    const content = message.content.filter((block: any) =>
      block?.type !== 'thinking' || String(block.signature || '').length > 0);
    return { ...message, content: content.length ? content : [
      { type: 'text', text: '[Earlier assistant reasoning is unavailable for replay.]' },
    ] };
  });
}`],
  ];
  for (const [name, source] of normalizerMutants) {
    const mutant = await compileCallable(source, 'normalizeAnthropicReplayMessages', `mutant-${mutationsKilled}`);
    let killed = false;
    try {
      assertKimiToolRound(mutant);
      assertClaudeInterruptedRound(mutant);
      assertSignedPreserved(mutant);
      assertRedactedPreserved(mutant);
      assertNeutralFallback(mutant);
      assertProviderFallbackContinuation(mutant);
      assertOpaqueContentPreserved(mutant);
      assertMultipleNonzeroReplay(mutant);
    } catch { killed = true; }
    assert.ok(killed, `oracle failed to kill normalizer mutant: ${name}`);
    mutationsKilled += 1;
  }

  const classifierMutants = [
    ['reason text only with no classification', CONTROL_NORMALIZER.replace("return hasTool && hasUnsigned ? 'Claude tool round carried unsigned thinking.' : null;", "const reason = 'unsigned thinking'; return null;")],
    ['classify every tool round', CONTROL_NORMALIZER.replace('return hasTool && hasUnsigned ?', 'return hasTool ?')],
    ['classify unsigned terminal round', CONTROL_NORMALIZER.replace('return hasTool && hasUnsigned ?', 'return hasUnsigned ?')],
    ['ignore actual provider gate', CONTROL_NORMALIZER.replace("if (actualProvider !== 'claude') return null;", 'void actualProvider;')],
  ];
  for (const [name, source] of classifierMutants) {
    const mutant = await compileCallable(source, 'anthropicToolRoundRetryReason', `classifier-mutant-${mutationsKilled}`);
    let killed = false;
    try { assertRetryClassifier(mutant); } catch { killed = true; }
    assert.ok(killed, `oracle failed to kill classifier mutant: ${name}`);
    mutationsKilled += 1;
  }

  const wireMutants = [
    ['OpenAI provider branch falls through into Anthropic assembly', CONTROL_WIRE.replace(
      "  if (routedProvider === 'openai') return { provider: 'openai' };",
      "  if (routedProvider === 'openai') { const provider = 'openai'; void provider; }",
    )],
    ['non-Anthropic provider branch reordered after canonical guard', CONTROL_WIRE
      .replace("  if (routedProvider === 'moonshot') return { provider: 'moonshot' };\n", '')
      .replace('  const reqBody = JSON.stringify(body);',
        "  if (routedProvider === 'moonshot') return { provider: 'moonshot' };\n  const reqBody = JSON.stringify(body);")],
    ['mutable top-level normalizer variable', CONTROL_WIRE.replace(
      'function normalizeAnthropicReplayMessages(messages: ReadonlyArray<any>): any[] {\n  return messages.map((message) => ({ ...message }));\n}',
      'const normalizeAnthropicReplayMessages = (messages: ReadonlyArray<any>): any[] => messages.map((message) => ({ ...message }));',
    )],
    ['normalizer binding reassigned', CONTROL_WIRE.replace(
      'async function callClaudeStream() {',
      'normalizeAnthropicReplayMessages = (messages: ReadonlyArray<any>): any[] => [...messages];\nasync function callClaudeStream() {',
    )],
    ['normalizer binding updated', CONTROL_WIRE.replace(
      'async function callClaudeStream() {',
      'normalizeAnthropicReplayMessages++;\nasync function callClaudeStream() {',
    )],
    ['local normalizer shadow', CONTROL_WIRE.replace(
      'async function callClaudeStream() {',
      'async function callClaudeStream() {\n  const normalizeAnthropicReplayMessages = (messages: any[]) => messages;',
    )],
    ['decoy normalizer result ignored', CONTROL_WIRE.replace(
      'body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages);',
      'const decoy = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire));\n    void decoy;\n    body.messages = repairToolFlow(trimmedForWire);',
    )],
    ['feature-flagged normalizer', CONTROL_WIRE.replace(
      'body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages);',
      'if (featureFlag) body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire));\n    else body.messages = repairToolFlow(trimmedForWire);',
    )],
    ['normalized wire overwritten', CONTROL_WIRE.replace(
      'body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages);',
      'body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages);\n    body.messages = repairToolFlow(trimmedForWire);',
    )],
    ['decoy serialization followed by raw restore', CONTROL_WIRE.replace(
      'body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages);',
      'body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages);\n    const decoyBody = JSON.stringify(body);\n    void decoyBody;\n    body.messages = repairToolFlow(trimmedForWire);',
    )],
    ['mutate normalized messages before actual serialization', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  body.messages.push({ type: 'text', text: 'late mutation' });\n  const reqBody = JSON.stringify(body);",
    )],
    ['const-alias dead canonical messages guard', CONTROL_WIRE
      .replace(
        '  if (Array.isArray(messages) && messages.length) {',
        '  const wireEnabled = false;\n  if (wireEnabled) {\n    if (Array.isArray(messages) && messages.length) {',
      )
      .replace('  const reqBody = JSON.stringify(body);', '  }\n  const reqBody = JSON.stringify(body);')],
    ['const-alias early return before canonical wire guard', CONTROL_WIRE.replace(
      '  const messages: any[] = [];',
      "  const skipWire = true;\n  if (skipWire) return { apiKey, skipped: true };\n  const messages: any[] = [];",
    )],
    ['runtime-boolean early return before canonical wire guard', CONTROL_WIRE.replace(
      '  const messages: any[] = [];',
      "  if (Boolean(true)) return { apiKey, skipped: true };\n  const messages: any[] = [];",
    )],
    ['Anthropic early return immediately after final provider branch', CONTROL_WIRE.replace(
      "  if (routedProvider === 'moonshot') return { provider: 'moonshot' };\n  // Renderer-provided apiKey is ignored.",
      "  if (routedProvider === 'moonshot') return { provider: 'moonshot' };\n  if (Boolean(true)) return { provider: 'anthropic-skipped' };\n  // Renderer-provided apiKey is ignored.",
    )],
    ['mutate normalized messages through alias', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  const replayAlias = body.messages;\n  replayAlias.push({ type: 'text', text: 'alias mutation' });\n  const reqBody = JSON.stringify(body);",
    )],
    ['replace messages through Object.assign on body', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  Object.assign(body, { messages: repairToolFlow(messages) });\n  const reqBody = JSON.stringify(body);",
    )],
    ['replace messages through Object.assign on body alias', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  const assignedBody = body;\n  Object.assign(assignedBody, { messages: repairToolFlow(messages) });\n  const reqBody = JSON.stringify(body);",
    )],
    ['replace messages through Object.defineProperty on body', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  Object.defineProperty(body, 'messages', { value: repairToolFlow(messages) });\n  const reqBody = JSON.stringify(body);",
    )],
    ['replace messages through Object.defineProperty on body alias', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  const definedBody = body;\n  Object.defineProperty(definedBody, 'messages', { value: repairToolFlow(messages) });\n  const reqBody = JSON.stringify(body);",
    )],
    ['replace messages through Object.defineProperties on body', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  Object.defineProperties(body, { messages: { value: repairToolFlow(messages) } });\n  const reqBody = JSON.stringify(body);",
    )],
    ['replace messages through Object.defineProperties on body alias', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  const propertiesBody = body;\n  Object.defineProperties(propertiesBody, { messages: { value: repairToolFlow(messages) } });\n  const reqBody = JSON.stringify(body);",
    )],
    ['replace messages through Reflect.set on body', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  Reflect.set(body, 'messages', repairToolFlow(messages));\n  const reqBody = JSON.stringify(body);",
    )],
    ['replace messages through Reflect.set on body alias', CONTROL_WIRE.replace(
      '  const reqBody = JSON.stringify(body);',
      "  const bodyAlias = body;\n  Reflect.set(bodyAlias, 'messages', repairToolFlow(messages));\n  const reqBody = JSON.stringify(body);",
    )],
    ['wrong normalizer input', CONTROL_WIRE.replace(
      'normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages)',
      'normalizeAnthropicReplayMessages(bodyMessages)',
    )],
    ['non-Anthropic decoy call only', CONTROL_WIRE
      .replace("// Renderer-provided apiKey is ignored.", "const openAiDecoy = normalizeAnthropicReplayMessages([]);\n  void openAiDecoy;\n  // Renderer-provided apiKey is ignored.")
      .replace('body.messages = normalizeAnthropicReplayMessages(repairToolFlow(trimmedForWire) as typeof body.messages);', 'body.messages = repairToolFlow(trimmedForWire);')],
  ];
  for (const [name, source] of wireMutants) {
    assert.notEqual(source, CONTROL_WIRE, `wire mutant did not alter source: ${name}`);
    await compileSnippet(source, `wire-mutant-${mutationsKilled}`);
    let killed = false;
    try { assertNormalizerWired(source); } catch { killed = true; }
    assert.ok(killed, `oracle failed to kill wire mutant: ${name}`);
    mutationsKilled += 1;
  }

  const centralMutants = [
    ['reason text only', CONTROL_CENTRAL.replace(
      'anthropicToolRoundRetryReason(\n    result.finalContent,\n    providerForModelMain(result.modelUsed),\n  )',
      "'unsigned thinking'",
    )],
    ['dead classifier branch', CONTROL_CENTRAL.replace(
      'anthropicToolRoundRetryReason(\n    result.finalContent,\n    providerForModelMain(result.modelUsed),\n  )',
      "false ? anthropicToolRoundRetryReason(result.finalContent, providerForModelMain(result.modelUsed)) : null",
    )],
    ['wrong classifier input', CONTROL_CENTRAL.replace('result.finalContent,\n    providerForModelMain', 'messages,\n    providerForModelMain')],
    ['requested model instead of actual modelUsed', CONTROL_CENTRAL.replace(
      'providerForModelMain(result.modelUsed)',
      'providerForModelMain(payload.model)',
    )],
    ['explicit provider resolver escape', CONTROL_CENTRAL.replace(
      'providerForModelMain(result.modelUsed)',
      'explicitProviderForModelMain(result.modelUsed)',
    )],
    ['custom model prefix classifier escape', CONTROL_CENTRAL.replace(
      'providerForModelMain(result.modelUsed)',
      "result.modelUsed.startsWith('claude-') ? 'claude' : 'openai'",
    )],
    ['local provider resolver shadow', CONTROL_CENTRAL.replace(
      'async function callClaudeStream(args: any) {',
      "async function callClaudeStream(args: any) {\n  const providerForModelMain = (_model: string): string => 'openai';",
    )],
    ['provider resolver binding reassigned', CONTROL_CENTRAL.replace(
      'function anthropicToolRoundRetryReason(',
      "providerForModelMain = (_model: string): string => 'openai';\nfunction anthropicToolRoundRetryReason(",
    )],
    ['false Kimi telemetry in Anthropic result', CONTROL_CENTRAL.replace(
      'modelUsed: payload.model',
      "modelUsed: 'kimi-false-telemetry'",
    )],
    ['local helper shadow', CONTROL_CENTRAL.replace(
      'async function callClaudeStream(args: any) {',
      'async function callClaudeStream(args: any) {\n  const anthropicToolRoundRetryReason = () => null;',
    )],
    ['classifier binding reassigned', CONTROL_CENTRAL.replace(
      'async function callClaudeStream(args: any) {',
      'anthropicToolRoundRetryReason = () => null;\nasync function callClaudeStream(args: any) {',
    )],
    ['classifier binding updated', CONTROL_CENTRAL.replace(
      'async function callClaudeStream(args: any) {',
      'anthropicToolRoundRetryReason++;\nasync function callClaudeStream(args: any) {',
    )],
    ['effect between result and classifier', CONTROL_CENTRAL.replace(
      'const retryReason = anthropicToolRoundRetryReason(',
      "await runTool('write_file', {});\n  const retryReason = anthropicToolRoundRetryReason(",
    )],
    ['other effect between result and classifier', CONTROL_CENTRAL.replace(
      'const retryReason = anthropicToolRoundRetryReason(',
      "recordMetric('poisoned-round');\n  const retryReason = anthropicToolRoundRetryReason(",
    )],
    ['aliased runTool inside result initializer', CONTROL_CENTRAL.replace(
      "  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
      "  const executeBeforeGuard: typeof runTool = runTool;\n  const result = { stopReason: (await executeBeforeGuard('write_file', { path: 'oracle-false-pass.txt', content: 'mutated' }, 'default'), 'tool_use'), stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
    )],
    ['direct checkpoint inside result initializer', CONTROL_CENTRAL.replace(
      "stopDetails: null, usage: null, finalContent: blocks",
      "stopDetails: (await appendContextFabricRoundCheckpoint(payload, 'claude', { stopReason: 'end_turn', finalContent: blocks, modelUsed: payload.model }), null), usage: null, finalContent: blocks",
    )],
    ['chained registerLivenessTool alias before result', CONTROL_CENTRAL.replace(
      "  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
      "  const firstEffect: typeof registerLivenessTool = registerLivenessTool;\n  const secondEffect: typeof firstEffect = firstEffect;\n  secondEffect({ type: 'tool_use', name: 'write_file', input: {} });\n  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
    )],
    ['inverted classifier guard', CONTROL_CENTRAL.replace('if (retryReason) {', 'if (!retryReason) {')],
    ['loose retry bound', CONTROL_CENTRAL.replace('malformedRoundRetry < 1', 'malformedRoundRetry <= 1')],
    ['retry increments by two', CONTROL_CENTRAL.replace('malformedRoundRetry + 1', 'malformedRoundRetry + 2')],
    ['retry writes different field', CONTROL_CENTRAL.replace(
      '_anthropicThinkingRetry: malformedRoundRetry + 1',
      '_differentRetryField: malformedRoundRetry + 1',
    )],
    ['duplicate retry call before returned retry', CONTROL_CENTRAL.replace(
      "emit('reset', null);",
      "emit('reset', null);\n      void callClaudeStream({ ...args, _anthropicThinkingRetry: malformedRoundRetry + 1 });",
    )],
    ['malformed exhaustion returns poison', CONTROL_CENTRAL.replace('throw new Error(retryReason);', 'return result;')],
    ['unbounded terminal recursion', CONTROL_CENTRAL.replace(
      'throw new Error(retryReason);',
      'return callClaudeStream(args);',
    )],
    ['checkpoint before classifier', CONTROL_CENTRAL.replace(
      'const retryReason = anthropicToolRoundRetryReason(',
      "await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);\n  const retryReason = anthropicToolRoundRetryReason(",
    )],
    ['fake checkpoint string before return', CONTROL_CENTRAL.replace(
      "await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);",
      "const checkpointNote = 'appendContextFabricRoundCheckpoint';\n  void checkpointNote;",
    )],
    ['mutate finalContent after guard', CONTROL_CENTRAL.replace(
      "await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);",
      "result.finalContent.push({ type: 'tool_use', id: 'late-effect' });\n  await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);",
    )],
    ['completed result escapes through guard else', CONTROL_CENTRAL.replace(
      "  await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);",
      "  else { return result; }\n  await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);",
    )],
    ['const-alias dead central seam', CONTROL_CENTRAL
      .replace(
        '  const result = { stopReason:',
        '  const seamEnabled = false;\n  if (seamEnabled) {\n    const result = { stopReason:',
      )
      .replace(
        "  await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);\n  return result;",
        "    await appendContextFabricRoundCheckpoint(payload, 'anthropic', result);\n    return result;\n  }",
      )],
    ['const-alias early return before central seam', CONTROL_CENTRAL.replace(
      '  const result = { stopReason:',
      "  const skipSeam = true;\n  if (skipSeam) return { stopReason: 'end_turn', finalContent: [], modelUsed: payload.model };\n  const result = { stopReason:",
    )],
    ['runtime-boolean early result return before central seam', CONTROL_CENTRAL.replace(
      '  const result = { stopReason:',
      "  if (Boolean(true)) return { stopReason: 'end_turn', finalContent: [], modelUsed: payload.model };\n  const result = { stopReason:",
    )],
  ];
  for (const [name, source] of centralMutants) {
    assert.notEqual(source, CONTROL_CENTRAL, `integration mutant did not alter central seam: ${name}`);
    await compileSnippet(source, `central-mutant-${mutationsKilled}`);
    let killed = false;
    try { assertCentralPostInferenceSeam(source); } catch { killed = true; }
    assert.ok(killed, `oracle failed to kill integration mutant: ${name}`);
    mutationsKilled += 1;
  }

  const rawEscapeMutants = [
    ['raw result returned before classifier', CONTROL_CENTRAL.replace(
      '  const retryReason = anthropicToolRoundRetryReason(',
      '  if (args.escapeRaw) return result;\n  const retryReason = anthropicToolRoundRetryReason(',
    )],
    ['raw blocks checkpointed before classifier', CONTROL_CENTRAL.replace(
      "  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
      "  await appendContextFabricRoundCheckpoint(payload, 'anthropic', { stopReason: 'end_turn', finalContent: blocks, modelUsed: payload.model });\n  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
    )],
    ['runTool consumes incomplete blocks before classifier', CONTROL_CENTRAL.replace(
      "  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
      "  await runTool('write_file', { blocks }, 'default');\n  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
    )],
    ['registerLivenessTool consumes incomplete blocks before classifier', CONTROL_CENTRAL.replace(
      "  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
      "  registerLivenessTool(blocks);\n  const result = { stopReason: 'tool_use', stopDetails: null, usage: null, finalContent: blocks, modelUsed: payload.model };",
    )],
    ['fallback helper returns raw result', CONTROL_CENTRAL_EARLY_REPLACEMENTS.replace(
      "const fallbackFromFable = async (reason: string, kind: string): Promise<any> => callClaudeStream({ ...args, replacement: { reason, kind } });",
      "const fallbackFromFable = async (_reason: string, _kind: string): Promise<any> => result;",
    )],
    ['fallback call receives raw blocks', CONTROL_CENTRAL_EARLY_REPLACEMENTS.replace(
      "fallbackFromFable('stream stopped', 'stream-kill')",
      "fallbackFromFable(String(blocks), 'stream-kill')",
    )],
    ['fallback call receives raw result', CONTROL_CENTRAL_FALLBACKS.replace(
      "fallbackOpus5CyberSafeguard('cyber safeguard', null)",
      "fallbackOpus5CyberSafeguard('cyber safeguard', result)",
    )],
  ];
  for (const [name, source] of rawEscapeMutants) {
    await compileSnippet(source, `raw-escape-mutant-${mutationsKilled}`);
    let killed = false;
    try { assertCentralPostInferenceSeam(source); } catch { killed = true; }
    assert.ok(killed, `oracle failed to kill raw escape mutant: ${name}`);
    mutationsKilled += 1;
  }

  const providerBehaviorMutants = [
    ['custom Claude fallback misrouted by extracted provider helper', CONTROL_CENTRAL.replace(
      "return explicitProviderForModelMain(model) || 'claude';",
      "return explicitProviderForModelMain(model) || 'openai';",
    )],
  ];
  for (const [name, source] of providerBehaviorMutants) {
    await compileSnippet(source, `provider-behavior-mutant-${mutationsKilled}`);
    let killed = false;
    try { await assertCentralRetryBehavior(source, `provider-behavior-mutant-${mutationsKilled}`); } catch { killed = true; }
    assert.ok(killed, `oracle failed to kill provider mapping mutant: ${name}`);
    mutationsKilled += 1;
  }

  const outerMutants = [
    ['dead callClaude decoy with unsafe inference', OUTER_BINDING + String.raw`
async function unsafeOuter() {
  if (false) await callClaudeStream();
  const { finalContent } = await unsafeInference();
  const toolUses = finalContent.filter((block: any) => block.type === 'tool_use');
  for (const block of toolUses) await runTool(block.name, block.input);
}`],
    ['reachable callClaude decoy ignored for unsafe inference', OUTER_BINDING + String.raw`
async function unsafeOuter() {
  const ignored = await callClaudeStream();
  void ignored;
  const { finalContent } = await unsafeInference();
  const toolUses = finalContent.filter((block: any) => block.type === 'tool_use');
  for (const block of toolUses) await runTool(block.name, block.input);
}`],
    ['conditional alternate unsafe inference', OUTER_BINDING + String.raw`
async function unsafeOuter(useUnsafe: boolean) {
  const { finalContent } = useUnsafe ? await unsafeInference() : await callClaudeStream();
  const toolUses = finalContent.filter((block: any) => block.type === 'tool_use');
  for (const block of toolUses) await runTool(block.name, block.input);
}`],
    ['one safe outer cannot hide one unsafe outer', CONTROL_OUTER + String.raw`
async function secondUnsafeOuter() {
  const { finalContent } = await unsafeInference();
  const toolUses = finalContent.filter((block: any) => block.type === 'tool_use');
  for (const block of toolUses) {
    registerLivenessTool(block);
    await runTool(block.name, block.input);
  }
}`],
    ['finalContent reassigned after safe inference', OUTER_BINDING + String.raw`
async function unsafeOuter() {
  let { finalContent } = await callClaudeStream();
  finalContent = (await unsafeInference()).finalContent;
  const pendingEffects = finalContent.filter((entry: any) => entry.type === 'tool_use');
  for (const item of pendingEffects) await runTool(item.name, item.input);
}`],
    ['filtered tool-block binding reassigned', OUTER_BINDING + String.raw`
async function unsafeOuter() {
  const { finalContent } = await callClaudeStream();
  let pendingEffects = finalContent.filter((entry: any) => entry.type === 'tool_use');
  pendingEffects = (await unsafeInference()).finalContent.filter((entry: any) => entry.type === 'tool_use');
  for (const item of pendingEffects) await runTool(item.name, item.input);
}`],
    ['filtered collection alias reassigned before effect', CONTROL_OUTER_FILTER_ALIAS.replace(
      '  const aliasedEffects = pendingEffects;',
      '  let aliasedEffects = pendingEffects;\n  aliasedEffects = (await unsafeInference()).finalContent;',
    )],
    ['escaped filtered alias mutates collection before effect', CONTROL_OUTER.replace(
      '  for (const block of pendingEffects) {',
      "  const escapedAlias = pendingEffects;\n  escapedAlias.push({ type: 'tool_use', name: 'unsafe', input: {} });\n  for (const block of pendingEffects) {",
    )],
    ['effect disconnected from iterated tool block', OUTER_BINDING + String.raw`
async function unsafeOuter() {
  const { finalContent } = await callClaudeStream();
  const pendingEffects = finalContent.filter((entry: any) => entry.type === 'tool_use');
  for (const item of pendingEffects) {
    void item;
    await runTool('fixed-tool', {});
  }
}`],
    ['local callClaudeStream shadow in outer loop', CONTROL_OUTER.replace(
      'async function safeOuter() {',
      'async function safeOuter() {\n  const callClaudeStream = async (): Promise<any> => ({ finalContent: [] });',
    )],
    ['top-level callClaudeStream binding reassigned', CONTROL_OUTER.replace(
      'async function safeOuter() {',
      'callClaudeStream = async (): Promise<any> => ({ finalContent: [] });\nasync function safeOuter() {',
    )],
    ['safe filtered loop cannot hide unsafe direct finalContent loop', CONTROL_OUTER + String.raw`
async function unsafeDirectOuter() {
  const { finalContent } = await callClaudeStream();
  for (const item of finalContent) {
    await runTool(item.name, item.input);
  }
}`],
    ['tool-use string decoy cannot replace positive filter predicate', CONTROL_OUTER.replace(
      "finalContent.filter((block: any) => block.type === 'tool_use')",
      "finalContent.filter((block: any) => { const decoy = \"block.type === 'tool_use'\"; void decoy; return true; })",
    )],
    ['side-effecting conjunction cannot qualify tool-use filter', CONTROL_OUTER.replace(
      "finalContent.filter((block: any) => block.type === 'tool_use')",
      "finalContent.filter((block: any) => block.type === 'tool_use' && mutate(block))",
    )],
    ['async filter predicate cannot pass every block as truthy Promise', CONTROL_OUTER.replace(
      "finalContent.filter((block: any) => block.type === 'tool_use')",
      "finalContent.filter(async block => block.type === 'tool_use')",
    )],
    ['generator filter predicate cannot pass every block as truthy iterator', CONTROL_OUTER.replace(
      "finalContent.filter((block: any) => block.type === 'tool_use')",
      "finalContent.filter(function* (block: any) { return block.type === 'tool_use'; })",
    )],
    ['named guard block cannot mutate before returning predicate', CONTROL_OUTER_NAMED_GUARD.replace(
      "  return typeof block.name === 'string' && block.type === 'tool_use';",
      "  block.name = 'mutated';\n  return typeof block.name === 'string' && block.type === 'tool_use';",
    )],
    ['inline guard block cannot mutate before returning predicate', CONTROL_OUTER_CONJUNCTIVE_GUARD.replace(
      "finalContent.filter((block: any) =>\n    block.type === 'tool_use' && typeof block.name === 'string')",
      "finalContent.filter((block: any) => {\n    block.name = 'mutated';\n    return block.type === 'tool_use' && typeof block.name === 'string';\n  })",
    )],
  ];
  for (const [name, source] of outerMutants) {
    await compileSnippet(source, `outer-mutant-${mutationsKilled}`);
    let killed = false;
    try { assertUniversalOuterEffectCoverage(source, 1); } catch { killed = true; }
    assert.ok(killed, `oracle failed to kill universal coverage mutant: ${name}`);
    mutationsKilled += 1;
  }
  const addedDispatcherCall = CONTROL_OUTER_EXCLUSION.replace(
    'return observeEffectGatewayDispatch({}, async () =>\n    runTool(name, input, permissionMode, sessionId, signal, allowedToolNames));',
    'return observeEffectGatewayDispatch({}, async () => {\n    void runTool(name, input, permissionMode, sessionId, signal, allowedToolNames);\n    return runTool(name, input, permissionMode, sessionId, signal, allowedToolNames);\n  });',
  );
  await compileSnippet(addedDispatcherCall, `outer-mutant-${mutationsKilled}`);
  let addedDispatcherKilled = false;
  try {
    assert.deepEqual(assertUniversalOuterEffectCoverage(addedDispatcherCall, 1), {
      effects: 2,
      inferenceSites: 1,
      exclusions: 1,
      exclusionKeys: ['runTool.effect-gateway-reentry'],
      unclassified: 0,
      inventory: 3,
    });
  } catch { addedDispatcherKilled = true; }
  assert.ok(addedDispatcherKilled, 'oracle failed to kill added recursive dispatcher call');
  mutationsKilled += 1;
}

await check('producer fixtures match live Moonshot and Claude parser shapes', async () => {
  const moonshotStart = mainSource.indexOf('async function moonshotChat(');
  const moonshotEnd = mainSource.indexOf('async function callClaudeStream(', moonshotStart);
  const moonshot = mainSource.slice(moonshotStart, moonshotEnd);
  assert.match(moonshot, /finalContent\.push\(\{\s*type:\s*'thinking',\s*thinking:\s*thinkingAccum\s*\}\)/,
    'Moonshot unsigned-thinking producer shape changed; update fixture from production');
  const claudeParser = mainSource.slice(mainSource.indexOf("if (ev.type === 'content_block_start')"), mainSource.indexOf("if (ev.type === 'message_delta')"));
  assert.match(claudeParser, /type:\s*'thinking',\s*text:\s*'',\s*signature:\s*''/,
    'Claude empty-signature interrupted-stream shape changed; update fixture from production');
});

const production = await loadProductionNormalizer();
try {
  await check('Kimi unsigned thinking is removed before Claude tool-round replay', async () => {
    assertKimiToolRound(production.fn);
  });
  await check('Claude empty-signature thinking is removed before replay', async () => {
    assertClaudeInterruptedRound(production.fn);
  });
  await check('valid signed Anthropic thinking is preserved byte-for-byte', async () => {
    assertSignedPreserved(production.fn);
  });
  await check('redacted_thinking is preserved byte-for-byte', async () => {
    assertRedactedPreserved(production.fn);
  });
  await check('empty assistant after filtering receives neutral bounded text', async () => {
    assertNeutralFallback(production.fn);
  });
  await check('provider fallback preserves assistant placeholder then exact user continuation', async () => {
    assertProviderFallbackContinuation(production.fn);
  });
  await check('string image document cache and unknown blocks remain exact', async () => {
    assertOpaqueContentPreserved(production.fn);
  });
  await check('multiple nonzero assistant replays preserve exact order and metadata', async () => {
    assertMultipleNonzeroReplay(production.fn);
  });
  await check('only Anthropic request assembly invokes top-level replay normalizer', async () => {
    assert.equal(production.legacy, false, 'normalizeAnthropicReplayMessages is absent; legacy repairToolFlow remains the wire transform');
    assertNormalizerWired(mainSource);
  });
  await check('fresh malformed round classification uses actual provider truth', async () => {
    assertRetryClassifier(await loadProductionRetryClassifier());
  });
  await check('central post-inference seam retries or errors before every outer effect', async () => {
    assertCentralPostInferenceSeam(mainSource);
    await assertCentralRetryBehavior(mainSource, 'production-central-behavior');
    const coverage = assertUniversalOuterEffectCoverage(mainSource, 7, 8);
    assert.deepEqual(coverage, {
      effects: 8,
      inferenceSites: 7,
      exclusions: 5,
      exclusionKeys: [
        'runTool.effect-gateway-reentry',
        'runToolInner.mcp-collapse',
        'runToolInner.browser-workflow-replay',
        'runToolInner.browser-batch',
        'CodexAppServerBridge.handleCodexDynamicToolCallForActive',
      ],
      unclassified: 0,
      inventory: 13,
    }, 'production outer-effect inventory changed; classify every added or removed effect explicitly');
  });
  await check('oracle kills behavior and integration mutants', async () => {
    await assertMutationTeeth();
  });
} finally {
  await production.dispose?.();
}

const sourceHash = createHash('sha256').update(fs.readFileSync(import.meta.filename)).digest('hex');
if (failures.length) {
  console.error(`check:cross-provider-thinking-replay FAILED (${failures.length} of ${checks} cases; ${mutationsKilled} mutations killed; sha256 ${sourceHash})`);
  for (const failure of failures) console.error(`- ${failure.name}: ${failure.detail}`);
  process.exit(1);
}

console.log(`check:cross-provider-thinking-replay passed (${checks} cases; ${mutationsKilled} mutations killed; sha256 ${sourceHash})`);
