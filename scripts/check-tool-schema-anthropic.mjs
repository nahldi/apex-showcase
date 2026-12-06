                                                                             
                                                                     
  
                                                                                
                                                                         
                                                                        
                                                                              
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const sourcePaths = [
  'electron/main.ts',
  'electron/vantage.ts',
  ...readdirSync(path.join(root, 'electron/tools'))
    .filter((name) => name.endsWith('.ts'))
    .sort()
    .map((name) => `electron/tools/${name}`),
];

const failures = [];
const arrays = new Map();

function propertyName(node) {
  return ts.isIdentifier(node) || ts.isStringLiteralLike(node) ? node.text : null;
}

function unwrap(node) {
  let value = node;
  while (
    ts.isAsExpression(value)
    || ts.isSatisfiesExpression(value)
    || ts.isParenthesizedExpression(value)
  ) value = value.expression;
  return value;
}

for (const sourcePath of sourcePaths) {
  const source = read(sourcePath);
  const file = ts.createSourceFile(sourcePath, source, ts.ScriptTarget.Latest, true);
  function visit(node) {
    if (
      ts.isVariableDeclaration(node)
      && ts.isIdentifier(node.name)
      && (node.name.text === 'TOOL_DEFS' || node.name.text.endsWith('_TOOL_DEFS'))
      && node.initializer
    ) {
      const initializer = unwrap(node.initializer);
      if (!ts.isArrayLiteralExpression(initializer)) {
        failures.push(`${sourcePath}:${file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1} ${node.name.text} is not an array literal`);
      } else if (arrays.has(node.name.text)) {
        failures.push(`${sourcePath}: duplicate tool array symbol ${node.name.text}`);
      } else {
        arrays.set(node.name.text, { file, sourcePath, initializer });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}

const names = new Set();
let nativeCount = 0;

function location(entry, node) {
  return `${entry.sourcePath}:${entry.file.getLineAndCharacterOfPosition(node.getStart(entry.file)).line + 1}`;
}

function validateTool(entry, tool) {
  const props = new Map();
  for (const prop of tool.properties) {
    if (ts.isPropertyAssignment(prop)) props.set(propertyName(prop.name), prop);
  }
  const nameProp = props.get('name');
  const schemaProp = props.get('input_schema');
  const toolName = nameProp && ts.isStringLiteralLike(unwrap(nameProp.initializer))
    ? unwrap(nameProp.initializer).text
    : `<unnamed at ${location(entry, tool)}>`;

  if (!nameProp || toolName.startsWith('<unnamed')) failures.push(`${location(entry, tool)} tool name must be a string literal`);
  if (names.has(toolName)) failures.push(`${location(entry, tool)} duplicate tool name ${toolName}`);
  names.add(toolName);
  nativeCount++;

  if (!schemaProp) {
    failures.push(`${location(entry, tool)} ${toolName}: missing input_schema`);
    return;
  }
  const schema = unwrap(schemaProp.initializer);
  if (!ts.isObjectLiteralExpression(schema)) {
    failures.push(`${location(entry, schemaProp)} ${toolName}: input_schema must be a literal object root`);
    return;
  }
  const schemaProps = new Map();
  for (const prop of schema.properties) {
    if (ts.isPropertyAssignment(prop)) schemaProps.set(propertyName(prop.name), prop);
  }
  const rootUnions = ['oneOf', 'anyOf', 'allOf'].filter((key) => schemaProps.has(key));
  if (rootUnions.length) {
    failures.push(`${location(entry, schemaProp)} ${toolName}: top-level ${rootUnions.join(', ')} is forbidden by Anthropic`);
  }
  const typeProp = schemaProps.get('type');
  const typeValue = typeProp ? unwrap(typeProp.initializer) : null;
  if (!typeValue || !ts.isStringLiteralLike(typeValue) || typeValue.text !== 'object') {
    failures.push(`${location(entry, schemaProp)} ${toolName}: top-level type must be "object"`);
  }
  const propertiesProp = schemaProps.get('properties');
  const propertiesValue = propertiesProp ? unwrap(propertiesProp.initializer) : null;
  if (!propertiesValue || !ts.isObjectLiteralExpression(propertiesValue)) {
    failures.push(`${location(entry, schemaProp)} ${toolName}: top-level properties object is required`);
  }
}

function walkArray(symbol, stack = []) {
  if (stack.includes(symbol)) {
    failures.push(`tool array spread cycle: ${[...stack, symbol].join(' -> ')}`);
    return;
  }
  const entry = arrays.get(symbol);
  if (!entry) {
    failures.push(`TOOL_DEFS spreads unresolved array ${symbol}`);
    return;
  }
  for (const element of entry.initializer.elements) {
    const value = unwrap(element);
    if (ts.isSpreadElement(value)) {
      const spread = unwrap(value.expression);
      if (!ts.isIdentifier(spread)) failures.push(`${location(entry, value)} spread target must be an identifier`);
      else walkArray(spread.text, [...stack, symbol]);
    } else if (ts.isObjectLiteralExpression(value)) {
      validateTool(entry, value);
    } else {
      failures.push(`${location(entry, value)} ${symbol} contains a non-literal tool entry`);
    }
  }
}

if (!arrays.has('TOOL_DEFS')) failures.push('electron/main.ts must declare TOOL_DEFS');
else walkArray('TOOL_DEFS');

                                                                            
                                                                               
                                                                                
const main = read('electron/main.ts');
function sendBoundaryWiring(source) {
  const composeAt = source.indexOf('const composedToolDefs = mcpDefs.length ? [...baseToolDefs, ...mcpDefs] : baseToolDefs;');
  const assignAt = source.indexOf('body.tools = composedToolDefs;', composeAt);
  const sanitizeAt = source.indexOf('const tools = sanitizeToolsForAnthropic(body.tools as', assignAt);
  const commitAt = source.indexOf('body.tools = tools;', sanitizeAt);
  return composeAt >= 0 && composeAt < assignAt && assignAt < sanitizeAt && sanitizeAt < commitAt;
}
if (!/const composedToolDefs = mcpDefs\.length \? \[\.\.\.baseToolDefs, \.\.\.mcpDefs\] : baseToolDefs;/.test(main)) {
  failures.push('electron/main.ts must combine native and MCP definitions before policy filtering');
}
if (!/body\.tools = composedToolDefs;/.test(main)) {
  failures.push('electron/main.ts must assign the final API-key tool catalog before sanitizing it');
}
if (!/const tools = sanitizeToolsForAnthropic\(body\.tools as[\s\S]{0,200}body\.tools = tools;/.test(main)) {
  failures.push('electron/main.ts must sanitize the final body.tools array before send');
}
if (!sendBoundaryWiring(main)) {
  failures.push('electron/main.ts must compose, assign, sanitize, then commit the final tool catalog in order');
}
const wiringMutants = [
  main.replace('body.tools = composedToolDefs;', 'body.tools = baseToolDefs;'),
  main.replace('const tools = sanitizeToolsForAnthropic(', 'const tools = Array.from('),
];
for (const mutant of wiringMutants) {
  if (mutant === main || sendBoundaryWiring(mutant)) {
    failures.push('Anthropic send-boundary mutation tooth did not bite');
  }
}

const sanitizerSource = read('electron/toolSchemaSanitize.ts');
const sanitizerJs = ts.transpileModule(sanitizerSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText;
const tempModule = path.join(os.tmpdir(), `apex-anthropic-tool-schema-${process.pid}-${Date.now()}.mjs`);
let sanitizeToolsForAnthropic;
try {
  writeFileSync(tempModule, sanitizerJs);
  ({ sanitizeToolsForAnthropic } = await import(`${pathToFileURL(tempModule).href}?v=${Date.now()}`));
} finally {
  rmSync(tempModule, { force: true });
}

const dynamicFixtures = [
  {
    name: 'mcp__iphone__drag_and_drop',
    input_schema: {
      type: 'object',
      properties: { points: { type: 'array' }, fromX: { type: 'number' }, toX: { type: 'number' } },
      anyOf: [{ required: ['points'] }, { required: ['fromX', 'toX'] }],
    },
  },
  {
    name: 'mcp__iphone__uninstall_app',
    input_schema: {
      type: 'object',
      properties: { bundle_id: { type: 'string' }, package_id: { type: 'string' } },
      anyOf: [{ required: ['bundle_id'] }, { required: ['package_id'] }],
    },
  },
];
const sanitizedDynamic = sanitizeToolsForAnthropic(dynamicFixtures);
for (const tool of sanitizedDynamic) {
  const schema = tool.input_schema;
  const rootUnions = ['oneOf', 'anyOf', 'allOf'].filter((key) => Object.prototype.hasOwnProperty.call(schema, key));
  if (!schema || typeof schema !== 'object' || Array.isArray(schema) || schema.type !== 'object') {
    failures.push(`${tool.name}: send-boundary sanitizer did not produce a type object root`);
  }
  if (!schema.properties || typeof schema.properties !== 'object' || Array.isArray(schema.properties)) {
    failures.push(`${tool.name}: send-boundary sanitizer did not produce a properties object`);
  }
  if (rootUnions.length) failures.push(`${tool.name}: send-boundary sanitizer left root ${rootUnions.join(', ')}`);
}

if (failures.length) {
  console.error(`check-tool-schema-anthropic: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-tool-schema-anthropic: OK (${nativeCount} native schemas; ${sanitizedDynamic.length} dynamic regression schemas sanitized)`);
