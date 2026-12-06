                                                                           
                                                                          
                                                                               
                                                         
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import ts from 'typescript';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');
const src = readFileSync(path.join(root, 'electron/toolSchemaSanitize.ts'), 'utf8');
const js = ts.transpileModule(src, { compilerOptions: { module: 'ESNext', target: 'ES2022' } }).outputText;
const tmp = path.join(os.tmpdir(), `apex-toolsan-${Date.now()}.mjs`);
writeFileSync(tmp, js);
const { sanitizeTopLevelToolSchema, sanitizeToolsForAnthropic } = await import('file://' + tmp.replace(/\\/g, '/'));
rmSync(tmp, { force: true });

let fails = 0;
const check = (name, cond) => { if (!cond) { console.error('FAIL: ' + name); fails++; } else console.log('ok: ' + name); };
const hasRootUnion = (s) => !!s && typeof s === 'object' && ('oneOf' in s || 'allOf' in s || 'anyOf' in s);

                                                                    
const anyOf = { anyOf: [
  { type: 'object', properties: { a: { type: 'string' }, b: { type: 'number' } }, required: ['a'] },
  { type: 'object', properties: { c: { type: 'boolean' } }, required: ['c'] },
], description: 'do a thing' };
const r1 = sanitizeTopLevelToolSchema(anyOf);
check('anyOf: no root union remains', !hasRootUnion(r1));
check('anyOf: becomes type object', r1.type === 'object');
check('anyOf: unions all variant props', r1.properties.a && r1.properties.b && r1.properties.c);
check('anyOf: nothing required (variant-specific)', Array.isArray(r1.required) && r1.required.length === 0);
check('anyOf: keeps description', r1.description === 'do a thing');

                      
const r2 = sanitizeTopLevelToolSchema({ oneOf: [
  { type: 'object', properties: { x: { type: 'string' } }, required: ['x'] },
  { type: 'object', properties: { y: { type: 'string' } } },
] });
check('oneOf: no root union', !hasRootUnion(r2));
check('oneOf: props unioned, none required', r2.properties.x && r2.properties.y && r2.required.length === 0);

                                                                       
const r3 = sanitizeTopLevelToolSchema({ allOf: [
  { type: 'object', properties: { p: { type: 'string' } }, required: ['p'] },
  { type: 'object', properties: { q: { type: 'number' } }, required: ['q'] },
] });
check('allOf: no root union', !hasRootUnion(r3));
check('allOf: merged props', r3.properties.p && r3.properties.q);
check('allOf: merged required', r3.required.includes('p') && r3.required.includes('q'));

                                                                         
const nested = { type: 'object', properties: { runs: { type: 'array', items: { oneOf: [ { type: 'string' }, { type: 'object' } ] } } } };
const r4 = sanitizeTopLevelToolSchema(nested);
check('nested union: returned unchanged (same ref)', r4 === nested);
check('nested union: still present', r4.properties.runs.items.oneOf.length === 2);

                                      
const normal = { type: 'object', properties: { n: { type: 'string' } }, required: ['n'] };
check('normal schema: unchanged (same ref)', sanitizeTopLevelToolSchema(normal) === normal);

                                                        
const r6 = sanitizeTopLevelToolSchema({ anyOf: [ { type: 'string' }, { type: 'number' } ] });
check('non-object union: type object', r6.type === 'object' && !hasRootUnion(r6));
check('non-object union: additionalProperties true', r6.additionalProperties === true);

                                                                              
const tools = [
  { name: 'good', input_schema: normal },
  { name: 'bad', input_schema: anyOf },
];
const out = sanitizeToolsForAnthropic(tools);
check('array: good tool kept by reference', out[0] === tools[0]);
check('array: bad tool rewritten', out[1] !== tools[1] && !hasRootUnion(out[1].input_schema));
check('array: no tool in output has a root union', out.every((t) => !hasRootUnion(t.input_schema)));

if (fails) { console.error(`\nverify-tool-schema-sanitize: FAIL (${fails})`); process.exit(1); }
console.log('\nverify-tool-schema-sanitize: OK');
