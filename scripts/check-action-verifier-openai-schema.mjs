#!/usr/bin/env node
                                                                                  
                                                                                         

import { build } from 'esbuild';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const approvalPath = join(root, 'electron', 'actionApproval.ts');
const artifactDir = join(root, '.apex-artifacts', 'action-verifier-openai-schema');
mkdirSync(artifactDir, { recursive: true });

const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const snapshot = { main: read(mainPath), approval: read(approvalPath) };

function balancedObjectAfter(source, marker) {
  const markerAt = source.indexOf(marker);
  if (markerAt < 0) throw new Error(`missing marker: ${marker}`);
  const start = source.indexOf('{', markerAt + marker.length);
  if (start < 0) throw new Error(`missing object after: ${marker}`);
  let depth = 0;
  let quote = '';
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      continue;
    }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`unterminated object after: ${marker}`);
}

function denyBasisVocabulary(source) {
  const match = source.match(/export const VERIFIER_DENY_BASES = Object\.freeze\((\[[\s\S]*?\]) as const\);/);
  if (!match) throw new Error('missing shared VERIFIER_DENY_BASES vocabulary');
  return Function(`"use strict"; return (${match[1]});`)();
}

function actionSchema(source, approvalSource = snapshot.approval) {
  const literal = balancedObjectAfter(source, 'const ACTION_VERIFIER_SCHEMA = Object.freeze(');
  return Function('VERIFIER_DENY_BASES', `"use strict"; return (${literal});`)(denyBasisVocabulary(approvalSource));
}

function strictSchemaErrors(schema, path = '$') {
  const errors = [];
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return [`${path}: schema is not an object`];
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (types.includes('object')) {
    if (schema.additionalProperties !== false) errors.push(`${path}: object must set additionalProperties:false`);
    const properties = schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? schema.properties
      : {};
    const propertyKeys = Object.keys(properties).sort();
    const required = Array.isArray(schema.required) ? [...schema.required].sort() : [];
    if (JSON.stringify(propertyKeys) !== JSON.stringify(required)) {
      errors.push(`${path}: required must contain every property (properties=${propertyKeys.join(',')}; required=${required.join(',')})`);
    }
    for (const [key, child] of Object.entries(properties)) {
      errors.push(...strictSchemaErrors(child, `${path}.properties.${key}`));
    }
  }
  for (const keyword of ['anyOf', 'oneOf', 'allOf']) {
    if (Array.isArray(schema[keyword])) {
      schema[keyword].forEach((child, index) => errors.push(...strictSchemaErrors(child, `${path}.${keyword}[${index}]`)));
    }
  }
  if (schema.items && typeof schema.items === 'object') {
    errors.push(...strictSchemaErrors(schema.items, `${path}.items`));
  }
  return errors;
}

function validate(s) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  let schema;
  try {
    schema = actionSchema(s.main, s.approval);
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
    return failures;
  }
  const strictErrors = strictSchemaErrors(schema);
  need(strictErrors.length === 0, `ACTION_VERIFIER_SCHEMA must satisfy OpenAI strict output: ${strictErrors.join('; ')}`);
  need(JSON.stringify(schema.required) === JSON.stringify(['decision', 'reason', 'denyBases', 'newArgs']),
    'strict schema must require decision, reason, typed denyBases, and nullable newArgs');
  need(schema.properties?.denyBases?.uniqueItems === true
      && JSON.stringify(schema.properties.denyBases.items?.enum) === JSON.stringify(denyBasisVocabulary(s.approval)),
    'denyBases schema must consume the shared bounded vocabulary with unique items');
  need(Array.isArray(schema.properties?.newArgs?.type)
      && schema.properties.newArgs.type.includes('string')
      && schema.properties.newArgs.type.includes('null')
      && !schema.properties.newArgs.type.includes('object'),
    'newArgs must be nullable JSON text so arbitrary replacement args remain representable under strict mode');
  const openaiStart = s.main.indexOf('async function callOpenAIActionVerifier');
  const openaiEnd = s.main.indexOf('async function callXaiActionVerifier', openaiStart);
  const openai = openaiStart >= 0 && openaiEnd > openaiStart ? s.main.slice(openaiStart, openaiEnd) : '';
  need(/codexBridge\.consult\(\{/.test(openai)
      && /outputSchema: ACTION_VERIFIER_SCHEMA/.test(openai)
      && /enableTools: false/.test(openai),
    'OpenAI verifier must route the strict schema through tool-free codexBridge.consult');
  need(/always include "denyBases" and "newArgs"/.test(openai)
      && /Use \[\] for allow\/modify denyBases/.test(openai)
      && /Use null for allow\/deny/.test(openai)
      && /JSON-encoded object containing the full replacement tool arguments/.test(openai),
    'OpenAI transport must explain nullable/encoded newArgs without changing shared provider semantics');
  need(/let candidate: unknown = obj\.newArgs;[\s\S]{0,300}typeof candidate === 'string'[\s\S]{0,300}JSON\.parse\(candidate\)/.test(s.approval),
    'verdict parser must restore OpenAI JSON-encoded newArgs before validating modify');
  need(/candidate && typeof candidate === 'object' && !Array\.isArray\(candidate\)/.test(s.approval),
    'decoded modify args must still fail closed unless they are a non-array object');
  return failures;
}

const failures = validate(snapshot);
if (failures.length) {
  console.error('check-action-verifier-openai-schema: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}

                                                                               
                                                                                 
const oldSchema = {
  ...actionSchema(snapshot.main, snapshot.approval),
  required: ['decision', 'reason'],
  properties: {
    ...actionSchema(snapshot.main, snapshot.approval).properties,
    newArgs: { type: 'object' },
  },
};
const oldErrors = strictSchemaErrors(oldSchema);
if (!oldErrors.some((error) => /required must contain every property/.test(error))
    || !oldErrors.some((error) => /newArgs.*additionalProperties:false/.test(error))) {
  throw new Error('runtime fixture did not reproduce the old strict-schema rejection');
}

                                                                               
                                                                              
                                  
function assertRuntimeContract(approval) {
                                                                              
                                                                                 
                                                                                
                                                                              
                                                                          
  for (const invalid of [
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":"{not json"}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":"[]"}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":null}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":"null"}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":"123"}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":"true"}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":"\\"a string\\""}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":"[{\\"path\\":\\"x\\"}]"}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":[]}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":42}',
    '{"decision":"modify","reason":"bad","denyBases":[],"newArgs":true}',
    '{"decision":"modify","reason":"bad","denyBases":[]}',
  ]) {
    const verdict = approval.parseVerifierVerdict(invalid);
    if (verdict.decision !== 'deny') {
      throw new Error(`invalid encoded modify args did not fail closed: ${invalid}`);
    }
    if (verdict.transportFailure !== true) {
      throw new Error(`invalid encoded modify args denied without a transport-failure flag: ${invalid}`);
    }
    if (verdict.newArgs !== undefined) {
      throw new Error(`invalid encoded modify args leaked replacement args onto a deny: ${invalid}`);
    }
    if (typeof verdict.reason !== 'string' || !verdict.reason.trim()) {
      throw new Error(`invalid encoded modify args denied without a reason: ${invalid}`);
    }
  }

                                                                              
                                                                
  for (const duplicated of [
    '{"decision":"deny","decision":"allow","reason":"dup","denyBases":[]}',
    '{"decision":"allow","decision":"deny","reason":"dup","denyBases":["other_safety"]}',
    '{"decision":"allow","reason":"ok","decision":"allow","denyBases":[]}',
    '{"reason":"dup","decision":"modify","decision":"allow","denyBases":[],"newArgs":null}',
  ]) {
    const verdict = approval.parseVerifierVerdict(duplicated);
    if (verdict.decision !== 'deny' || verdict.transportFailure !== true) {
      throw new Error(`duplicate top-level decision key did not fail closed: ${duplicated}`);
    }
  }

                                                                          
                                                                               
                                                                                  
                                                                      
  const promptReq = (userIntentSummary) => ({
    tool: 'read_file',
    argsSummary: '{"path":"package.json"}',
    whatItDoes: 'read one file',
    blastRadius: 'none',
    reversibility: 'reversible',
    userIntentSummary,
  });
  const secretProse = 'ZZQ-OPERATOR-PROSE-MARKER-9137';
  const prompt = approval.buildVerifierPrompt(promptReq('inspect the verifier'));
  const facts = JSON.parse(prompt.user);
  if (Object.keys(facts).sort().join(',') !== 'argsSummary,blastRadius,evidence_incomplete,intentContext,reversibility,tool,whatItDoes') {
    throw new Error('reason-blind verifier prompt changed its seven-field structured payload');
  }
  if (prompt.system.includes('package.json')) {
    throw new Error('reason-blind verifier prompt leaked action facts into system context');
  }
  if (facts.intentContext?.textIncluded !== false || typeof facts.intentContext?.operatorContextPresent !== 'boolean') {
    throw new Error('intentContext must stay a text-free app-generated signal');
  }
  if (facts.evidence_incomplete !== false) {
    throw new Error('complete verifier evidence must carry an explicit false completeness signal');
  }
  const incompleteFacts = JSON.parse(approval.buildVerifierPrompt({ ...promptReq(''), evidenceIncomplete: true }).user);
  if (incompleteFacts.evidence_incomplete !== true) {
    throw new Error('known incomplete verifier evidence lost its app-generated completeness signal');
  }
  const proseCarrying = approval.buildVerifierPrompt(promptReq(secretProse));
  if (proseCarrying.user.includes(secretProse) || proseCarrying.system.includes(secretProse)) {
    throw new Error('operator prose reached the verifier payload');
  }
  if (proseCarrying.user !== prompt.user) {
    throw new Error('verifier payload was not byte-identical across different operator prose');
  }
  const noProse = approval.buildVerifierPrompt(promptReq(''));
  if (JSON.parse(noProse.user).intentContext?.operatorContextPresent !== false
      || facts.intentContext?.operatorContextPresent !== true) {
    throw new Error('operatorContextPresent must stay an honest present/absent boolean');
  }
}

const approvalOut = join(artifactDir, `action-approval-${process.pid}.mjs`);
const consultOut = join(artifactDir, `openai-consult-${process.pid}.mjs`);
try {
  await build({
    entryPoints: [approvalPath],
    outfile: approvalOut,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  const approval = await import(`${pathToFileURL(approvalOut).href}?v=${Date.now()}`);

  const allowWithNull = approval.parseVerifierVerdict('{"decision":"allow","reason":"safe read","denyBases":[],"newArgs":null}');
  if (allowWithNull.decision !== 'allow') throw new Error('strict allow verdict was not preserved');
  const allowLegacyOptional = approval.parseVerifierVerdict('{"decision":"allow","reason":"safe read","denyBases":[]}');
  if (allowLegacyOptional.decision !== 'allow') throw new Error('non-OpenAI optional newArgs semantics regressed');
  const denyWithNull = approval.parseVerifierVerdict('{"decision":"deny","reason":"unsafe","denyBases":["other_safety"],"newArgs":null}');
  if (denyWithNull.decision !== 'deny') throw new Error('strict deny verdict was not preserved');

  const replacement = { path: 'src/a.ts', nested: { keep: true }, values: [1, 'two', null] };
  const modify = approval.parseVerifierVerdict(JSON.stringify({
    decision: 'modify',
    reason: 'narrow scope',
    denyBases: [],
    newArgs: JSON.stringify(replacement),
  }));
  if (modify.decision !== 'modify' || JSON.stringify(modify.newArgs) !== JSON.stringify(replacement)) {
    throw new Error('JSON-encoded modify args did not round-trip to the existing object contract');
  }
  const legacyModify = approval.parseVerifierVerdict(JSON.stringify({
    decision: 'modify',
    reason: 'legacy provider',
    denyBases: [],
    newArgs: replacement,
  }));
  if (legacyModify.decision !== 'modify') throw new Error('direct-object modify semantics regressed for other providers');
  assertRuntimeContract(approval);
} finally {
  rmSync(approvalOut, { force: true });
  rmSync(consultOut, { force: true });
  delete globalThis.__actionVerifierConsultFixture;
}

const mutants = [
  ['main', "required: ['decision', 'reason', 'denyBases', 'newArgs']", "required: ['decision', 'reason']"],
  ['main', "type: ['string', 'null']", "type: 'object'"],
  ['main', 'outputSchema: ACTION_VERIFIER_SCHEMA', 'outputSchema: undefined'],
  ['main', 'enableTools: false', 'enableTools: true'],
  ['approval', "if (typeof candidate === 'string')", 'if (false)'],
];
for (const [file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutant target missing: ${file}:${from}`);
  const mutant = { ...snapshot, [file]: snapshot[file].replace(from, to) };
  if (validate(mutant).length === 0) throw new Error(`removal mutant survived: ${file}:${from}`);
}

                                                                                  
                                                                               
                                               
const runtimeMutants = [
  ['drop transport flag on malformed encoded newArgs',
    "return { decision: 'deny', reason, denyBases: [], transportFailure: true };",
    "return { decision: 'deny', reason, denyBases: [] };"],
  ['allow non-object decoded newArgs through',
    "if (candidate && typeof candidate === 'object' && !Array.isArray(candidate))",
    'if (candidate !== undefined)'],
  ['stop treating duplicate top-level keys as a transport failure',
    'if (hasDuplicateTopLevelKeys(objText))',
    'if (false)'],
  ['leak operator prose into the verifier payload',
    'operatorContextPresent: typeof req.userIntentSummary === \'string\' && req.userIntentSummary.trim().length > 0,',
    'operatorContextPresent: String(req.userIntentSummary ?? \'\'),'],
];
let runtimeMutantsKilled = 0;
for (const [label, from, to] of runtimeMutants) {
  if (!snapshot.approval.includes(from)) throw new Error(`runtime mutant target missing: ${label}`);
  const mutantOut = join(artifactDir, `mutant-${runtimeMutantsKilled}-${process.pid}.mjs`);
  try {
    await build({
      stdin: {
        contents: snapshot.approval.replace(from, to),
        resolveDir: join(root, 'electron'),
        sourcefile: 'actionApproval.ts',
        loader: 'ts',
      },
      outfile: mutantOut,
      bundle: true,
      format: 'esm',
      platform: 'node',
      logLevel: 'silent',
    });
    const mutated = await import(`${pathToFileURL(mutantOut).href}?v=${Date.now()}`);
    let bit = false;
    try {
      assertRuntimeContract(mutated);
    } catch {
      bit = true;
    }
    if (!bit) throw new Error(`runtime mutant survived: ${label}`);
    runtimeMutantsKilled++;
  } finally {
    rmSync(mutantOut, { force: true });
  }
}

console.log(`check-action-verifier-openai-schema: strict schema + consult runtime + verdict semantics OK (${mutants.length} static + ${runtimeMutantsKilled} runtime mutants killed)`);
