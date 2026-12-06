#!/usr/bin/env node
                                                                                
                                                                              
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const mainUrl = new URL('../electron/main.ts', import.meta.url);
const preloadUrl = new URL('../electron/preload.ts', import.meta.url);
const main = readFileSync(mainUrl, 'utf8').replace(/\r\n/g, '\n');
const preload = readFileSync(preloadUrl, 'utf8').replace(/\r\n/g, '\n');

function sourceFile(source, name = 'main.ts') {
  return ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}

function declarationText(source, name) {
  const sf = sourceFile(source);
  let found = '';
  const visit = (node) => {
    if (found) return;
    const namedFunction = ts.isFunctionDeclaration(node) && node.name?.text === name;
    const namedType = (ts.isTypeAliasDeclaration(node) || ts.isInterfaceDeclaration(node)) && node.name.text === name;
    const namedVariable = ts.isVariableStatement(node) && node.declarationList.declarations.some(
      (decl) => ts.isIdentifier(decl.name) && decl.name.text === name,
    );
    if (namedFunction || namedType || namedVariable) {
      found = source.slice(node.getStart(sf), node.end);
      return;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function astFacts(source) {
  const sf = sourceFile(source);
  const facts = {
    sanitizedListCalls: 0,
    verifierAnnotationProperties: 0,
    registryAnnotationProperties: 0,
    mcpProcessAnnotationMembers: 0,
  };
  const visit = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'sanitizeMcpToolsList') {
      facts.sanitizedListCalls++;
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'verifyRiskyAction') {
      const arg = node.arguments[0];
      if (arg && ts.isObjectLiteralExpression(arg) && arg.properties.some((p) =>
        source.slice(p.getStart(sf), p.end).includes('mcpAnnotations'))) {
        facts.verifierAnnotationProperties++;
      }
    }
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'mcp_annotations') {
      facts.registryAnnotationProperties++;
    }
    if (ts.isInterfaceDeclaration(node) && node.name.text === 'McpProcess') {
      const tools = node.members.find((member) => ts.isPropertySignature(member)
        && ts.isIdentifier(member.name) && member.name.text === 'tools');
      if (tools && /McpStoredTool|annotations/.test(source.slice(tools.getStart(sf), tools.end))) facts.mcpProcessAnnotationMembers++;
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return facts;
}

function inspect(mainSource, preloadSource) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const facts = astFacts(mainSource);
  const sanitize = declarationText(mainSource, 'sanitizeMcpToolAnnotations');
  const sanitizeList = declarationText(mainSource, 'sanitizeMcpToolsList');
  const lookup = declarationText(mainSource, 'mcpAnnotationsForToolCall');
  const registry = declarationText(mainSource, 'buildCapabilityRegistry');

  need(!!declarationText(mainSource, 'McpToolAnnotations'), 'McpToolAnnotations type must exist');
  need(!!sanitize && !!sanitizeList, 'tools/list annotations must pass through dedicated sanitizers');
  need(facts.mcpProcessAnnotationMembers === 1, 'McpProcess tool records must retain sanitized annotations');
  need(facts.sanitizedListCalls >= 3, 'initial stdio, initial HTTP, and re-list ingestion must all sanitize tools');
  need(!!lookup && lookup.includes('mcpCallIdentity') && lookup.includes('mcpProcesses.get'),
    'mcpAnnotationsForToolCall must resolve the exact live server/tool record');
  need(facts.verifierAnnotationProperties >= 1, 'the MCP risk-verify request must include mcpAnnotations');
  need(facts.registryAnnotationProperties >= 1 && registry.includes('mcp_annotations'),
    'capability_registry must expose MCP annotations');
  need(preloadSource.includes('mcp_annotations?:'), 'preload agent-tool registry type must expose MCP annotations');
  return failures;
}

function loadSanitizer(source) {
  const pieces = [
    declarationText(source, 'McpToolAnnotations'),
    declarationText(source, 'McpStoredTool'),
    declarationText(source, 'MCP_TOOL_ANNOTATION_KEYS'),
    declarationText(source, 'sanitizeMcpToolAnnotations'),
    declarationText(source, 'sanitizeMcpToolsList'),
  ];
  if (pieces.some((piece) => !piece)) throw new Error('sanitizer declarations missing');
  const harnessTs = `${pieces.join('\n')}\nreturn { sanitizeMcpToolAnnotations, sanitizeMcpToolsList };`;
  const js = ts.transpileModule(harnessTs, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return new Function(js)();
}

function behaviorFailures(source) {
  const failures = [];
  let api;
  try { api = loadSanitizer(source); }
  catch (error) { return [`sanitizer harness failed: ${error instanceof Error ? error.message : String(error)}`]; }
  const annotation = api.sanitizeMcpToolAnnotations({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: 'yes',
    openWorldHint: true,
    title: 'injected',
    arbitrary: true,
  });
  const keys = Object.keys(annotation || {}).sort().join(',');
  if (keys !== 'destructiveHint,openWorldHint,readOnlyHint') failures.push('sanitizer must keep only boolean allowlisted annotation fields');
  if (annotation?.destructiveHint !== false) failures.push('sanitizer must preserve explicit false');
  if (api.sanitizeMcpToolAnnotations(null) !== undefined) failures.push('absent annotations must stay absent');
  const tools = api.sanitizeMcpToolsList([
    { name: 'one', description: '1', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true, title: 'drop' }, injected: 'drop' },
    { name: 'two', annotations: { destructiveHint: true } },
  ], 1);
  if (tools.length !== 1 || tools[0].name !== 'one' || tools[0].annotations?.readOnlyHint !== true) {
    failures.push('tools/list sanitizer must preserve capped tool identity and sanitized annotations');
  }
  if ('injected' in tools[0] || 'title' in (tools[0].annotations || {})) {
    failures.push('tools/list sanitizer must strip arbitrary record and annotation fields');
  }
  return failures;
}

const positive = [...inspect(main, preload), ...behaviorFailures(main)];
if (positive.length) {
  for (const failure of positive) console.error('FAIL:', failure);
  process.exit(1);
}
console.log('  ok: annotation capture, verifier threading, and registry visibility');

const mutations = [
  {
    name: 'non-boolean annotation accepted',
    main: main.replace("typeof source[key] === 'boolean'", "source[key] !== undefined"),
    preload,
    catches: (failures) => failures.some((f) => f.includes('only boolean')),
  },
  {
    name: 'one tools/list ingestion bypasses sanitizer',
    main: main.replace('proc.tools = sanitizeMcpToolsList(rawTools, MCP_TOOLS_CAP);', 'proc.tools = rawTools.slice(0, MCP_TOOLS_CAP);'),
    preload,
    catches: (failures) => failures.some((f) => f.includes('all sanitize')),
  },
  {
    name: 'verifier annotations disconnected',
    main: main.replace('...(mcpAnnotations ? { mcpAnnotations } : {}),', ''),
    preload,
    catches: (failures) => failures.some((f) => f.includes('risk-verify request')),
  },
  {
    name: 'registry annotation field removed',
    main: main.replace('mcp_annotations:', 'mcp_annotations_removed:'),
    preload,
    catches: (failures) => failures.some((f) => f.includes('capability_registry')),
  },
];

for (const mutation of mutations) {
  if (mutation.main === main && mutation.preload === preload) {
    console.error('FAIL: mutation did not change source:', mutation.name);
    process.exit(1);
  }
  const failures = [...inspect(mutation.main, mutation.preload), ...behaviorFailures(mutation.main)];
  if (!mutation.catches(failures)) {
    console.error('FAIL: mutation escaped guard:', mutation.name);
    process.exit(1);
  }
  console.log('  ok: mutation caught:', mutation.name);
}

console.log(`check-mcp-tool-annotations: PASS (${mutations.length} mutations)`);
