   
                            
  
                                                                             
                                                                                
                                                                                 
  
                                                                           
                                                                          
   
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = process.cwd();
const failures = [];
const fail = (msg) => failures.push(msg);
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');

const helperSrc = read('electron/xaiResponses.ts');
const sanitizeSrc = read('electron/toolSchemaSanitize.ts');

               
if (!/sanitizeTopLevelToolSchema/.test(helperSrc)) {
  fail('electron/xaiResponses.ts must import/use sanitizeTopLevelToolSchema');
}
if (!/export function normalizeXaiResponsesTools/.test(helperSrc)) {
  fail('electron/xaiResponses.ts must export normalizeXaiResponsesTools');
}
if (!/from '\.\/toolSchemaSanitize\.js'/.test(helperSrc) && !/from "\.\/toolSchemaSanitize\.js"/.test(helperSrc)) {
  fail('electron/xaiResponses.ts must import from ./toolSchemaSanitize.js');
}
                                                                      
if (/function sanitizeTopLevelToolSchema/.test(helperSrc)) {
  fail('electron/xaiResponses.ts must not re-declare sanitizeTopLevelToolSchema (import it)');
}
if (!/export function sanitizeTopLevelToolSchema/.test(sanitizeSrc)) {
  fail('electron/toolSchemaSanitize.ts must export sanitizeTopLevelToolSchema');
}

function transpileTs(rel) {
  const source = read(rel);
  return ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: rel,
  }).outputText;
}

function rewriteRelativeImports(js, map) {
  let out = js;
  for (const [spec, abs] of Object.entries(map)) {
    const re = new RegExp(
      `(from\\s+|import\\s*\\(\\s*)(['"])${spec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\2`,
      'g',
    );
    out = out.replace(re, `$1$2${abs}$2`);
  }
  return out;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-xai-tool-schema-'));
try {
  const sanitizeJs = transpileTs('electron/toolSchemaSanitize.ts');
  const sanitizePath = path.join(tmpDir, 'toolSchemaSanitize.mjs');
  fs.writeFileSync(sanitizePath, sanitizeJs, 'utf8');
  const sanitizeUrl = pathToFileURL(sanitizePath).href;

  let helperJs = transpileTs('electron/xaiResponses.ts');
  helperJs = rewriteRelativeImports(helperJs, { './toolSchemaSanitize.js': sanitizeUrl });
  const helperPath = path.join(tmpDir, 'xaiResponses.mjs');
  fs.writeFileSync(helperPath, helperJs, 'utf8');
  const mod = await import(`${pathToFileURL(helperPath).href}?v=${Date.now()}`);
  const { normalizeXaiResponsesTools, hasRootUnionSchema } = mod;

                                                           
  const { sanitizeTopLevelToolSchema } = await import(`${sanitizeUrl}?v=${Date.now()}`);

                                                                               
  const fixtures = [
    {
      name: 'mcp__iphone__drag_and_drop',
      description: 'Drag from one point to another',
      input_schema: {
        type: 'object',
        properties: {
          points: { type: 'array' },
          fromX: { type: 'number' },
          fromY: { type: 'number' },
          toX: { type: 'number' },
          toY: { type: 'number' },
        },
        anyOf: [
          { required: ['points'] },
          { required: ['fromX', 'fromY', 'toX', 'toY'] },
        ],
      },
    },
    {
      name: 'mcp__iphone__uninstall_app',
      description: 'Uninstall an app',
      input_schema: {
        type: 'object',
        properties: {
          bundle_id: { type: 'string' },
          package_id: { type: 'string' },
        },
        anyOf: [{ required: ['bundle_id'] }, { required: ['package_id'] }],
      },
    },
    {
      name: 'root_oneof_tool',
      input_schema: {
        oneOf: [
          { type: 'object', properties: { a: { type: 'string' } }, required: ['a'] },
          { type: 'object', properties: { b: { type: 'number' } }, required: ['b'] },
        ],
      },
    },
    {
      name: 'already_clean_tool',
      description: 'clean',
      input_schema: {
        type: 'object',
        properties: { path: { type: 'string' } },
        required: ['path'],
      },
    },
    {
      name: 'parameters_alias_tool',
                                                      
      parameters: {
        type: 'object',
        properties: { x: { type: 'number' } },
        anyOf: [{ required: ['x'] }, { required: ['y'] }],
      },
    },
  ];

                                                              
  if (!hasRootUnionSchema(fixtures[0].input_schema)) {
    fail('fixture 0 must still have root anyOf before normalize (test harness sanity)');
  }
  if (!hasRootUnionSchema(fixtures[2].input_schema)) {
    fail('fixture 2 must still have root oneOf before normalize');
  }

  const normalized = normalizeXaiResponsesTools(fixtures);
  if (normalized.length !== fixtures.length) {
    fail(`expected ${fixtures.length} tools, got ${normalized.length}`);
  }

  for (const tool of normalized) {
    if (tool.type !== 'function') fail(`${tool.name}: type must be function`);
    if (!tool.name) fail('normalized tool missing name');
    const schema = tool.parameters;
    if (!schema || typeof schema !== 'object' || Array.isArray(schema)) {
      fail(`${tool.name}: parameters missing/invalid`);
      continue;
    }
    if (schema.type !== 'object') fail(`${tool.name}: parameters.type must be object`);
    if (!schema.properties || typeof schema.properties !== 'object' || Array.isArray(schema.properties)) {
      fail(`${tool.name}: parameters.properties must be object`);
    }
    const rootUnions = ['oneOf', 'anyOf', 'allOf'].filter((k) =>
      Object.prototype.hasOwnProperty.call(schema, k),
    );
    if (rootUnions.length) {
      fail(`${tool.name}: root union still present after normalize: ${rootUnions.join(', ')}`);
    }
    if (hasRootUnionSchema(schema)) {
      fail(`${tool.name}: hasRootUnionSchema still true after normalize`);
    }
  }

                                                    
  const drag = normalized.find((t) => t.name === 'mcp__iphone__drag_and_drop');
  if (!drag) fail('drag tool missing');
  else {
    for (const key of ['points', 'fromX', 'fromY', 'toX', 'toY']) {
      if (!drag.parameters.properties[key]) fail(`drag tool lost property ${key}`);
    }
    if (drag.description !== 'Drag from one point to another') fail('drag description lost');
  }

                                                                                                   
  const clean = normalized.find((t) => t.name === 'already_clean_tool');
  if (!clean) fail('clean tool missing');
  else {
    if (!clean.parameters.properties.path) fail('clean tool lost path');
    if (!Array.isArray(clean.parameters.required) || !clean.parameters.required.includes('path')) {
      fail('clean tool lost required:path');
    }
  }

                                           
  const alias = normalized.find((t) => t.name === 'parameters_alias_tool');
  if (!alias) fail('parameters alias tool missing');
  else if (Object.prototype.hasOwnProperty.call(alias.parameters, 'anyOf')) {
    fail('parameters-alias tool still has root anyOf');
  }

                                                                                
                                                                               
                                                                               
                                                                                       
  const direct = sanitizeTopLevelToolSchema(fixtures[0].input_schema);
  if (
    direct &&
    typeof direct === 'object' &&
    direct.properties &&
    typeof direct.properties === 'object' &&
    Object.keys(direct.properties).length === 0
  ) {
                                                                                    
    if (!drag.parameters.properties.points) {
      fail('normalize must preserve parent properties when raw sanitize empties them');
    }
  } else if (JSON.stringify(direct?.properties) === JSON.stringify(drag.parameters.properties)) {
                                                                  
  } else if (!drag.parameters.properties?.points) {
    fail('normalize lost drag properties');
  }

                        
  if (normalizeXaiResponsesTools(null).length !== 0) fail('null tools → []');
  if (normalizeXaiResponsesTools(undefined).length !== 0) fail('undefined tools → []');
  if (normalizeXaiResponsesTools([]).length !== 0) fail('empty tools → []');
  if (normalizeXaiResponsesTools([{ description: 'no name' }]).length !== 0) {
    fail('nameless tools must be dropped');
  }

                                                                           
  const bare = normalizeXaiResponsesTools([{ name: 'bare_tool' }]);
  if (bare.length !== 1) fail('bare tool should emit one entry');
  else if (bare[0].parameters.type !== 'object') fail('bare tool default parameters');

  if (failures.length) {
    console.error(`check-xai-tool-schema: FAIL (${failures.length})`);
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log(
    `check-xai-tool-schema: OK (${normalized.length} tools normalized; root anyOf/oneOf fixtures clean; sanitize parity)`,
  );
} finally {
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
                
  }
}
