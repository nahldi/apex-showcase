#!/usr/bin/env node
                                                                          
                                                                          
                                                                              
                                                                             
                                                             
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const modPath = path.join(root, 'electron', 'editAssist.ts');
const source = fs.readFileSync(modPath, 'utf8').replace(/\r\n/g, '\n');

function fail(message) {
  console.error(`check-edit-assist: FAIL — ${message}`);
  process.exit(1);
}

let explainEditMiss;
try {
  const transformed = await transform(source, { loader: 'ts', format: 'esm', target: 'es2022' });
  ({ explainEditMiss } = await import(
    `data:text/javascript;base64,${Buffer.from(transformed.code).toString('base64')}`
  ));
} catch (error) {
  fail(`editAssist.ts must transform + execute in isolation: ${error?.message || error}`);
}
if (typeof explainEditMiss !== 'function') fail('explainEditMiss must be exported');

let checks = 0;
function check(name, cond) {
  checks += 1;
  if (!cond) fail(name);
}

const content = [
  'function greet(name) {',                
  '  const message = `hi ${name}`;',       
  '  console.log(message);',               
  '  return message;',                     
  '}',                                     
  '',                                      
  'function farewell(name) {',             
  '  console.log(message);',               
  '  return null;',                        
  '}',                                      
].join('\n');

                                                  
{
  const r = explainEditMiss(content, '  return message;');
  check('unique match: matchCount === 1', r.matchCount === 1);
  check('unique match: empty message', r.message === '');
  check('unique match: no suggestions', r.suggestions.length === 0);
}

                                                                               
                                                
{
  const r = explainEditMiss(content, '\tconst message  =  `hi ${name}`;');
  check('ws miss: matchCount === 0', r.matchCount === 0);
  check('ws miss: one suggestion min', r.suggestions.length >= 1);
  check('ws miss: points at line 2', r.suggestions[0].line === 2);
  check('ws miss: whitespace reason', /whitespace\/indentation differs/.test(r.suggestions[0].reason));
  check('ws miss: message names line 2', r.message.includes('line 2'));
  check('ws miss: snippet from the file', r.suggestions[0].snippet.includes('const message'));
}

                                                                               
{
  const r = explainEditMiss(content, '\tconsole.log(message);\n\treturn message;');
  check('ws multi: matchCount === 0', r.matchCount === 0);
  check('ws multi: points at line 3', r.suggestions[0]?.line === 3);
  check('ws multi: whitespace reason', /whitespace\/indentation differs/.test(r.suggestions[0].reason));
}

                                                                             
{
  const r = explainEditMiss(content, '  const message = `hello ${name}`;');
  check('fuzzy: matchCount === 0', r.matchCount === 0);
  check('fuzzy: has a suggestion', r.suggestions.length >= 1);
  check('fuzzy: closest is line 2', r.suggestions[0].line === 2);
  check('fuzzy: reason names the line', r.suggestions[0].reason === 'closest text at line 2');
  check('fuzzy: message says closest', /closest text at line 2/.test(r.message));
}

                                                
{
  const r = explainEditMiss(content, '  console.log(message);');
  check('multi: matchCount === 2', r.matchCount === 2);
  check('multi: add-context message', /found 2 matches/.test(r.message) && /add surrounding context/.test(r.message));
  check('multi: no suggestions', r.suggestions.length === 0);
}

                                                                  
{
  const r = explainEditMiss(content, 'console', { maxSuggestions: 1 });
  check('cap: at most 1 suggestion', r.suggestions.length <= 1);
  const none = explainEditMiss(content, 'zzz qqq xyzzy');
  check('nothing similar: 0 matches', none.matchCount === 0);
  check('nothing similar: no suggestions', none.suggestions.length === 0);
  check('nothing similar: says not found', /not found/.test(none.message));
  const empty = explainEditMiss(content, '');
  check('empty search: matchCount 0 + message', empty.matchCount === 0 && empty.message.length > 0);
}

                                                   
{
  const long = 'x'.repeat(300);
  const c2 = `   const value = ${long};\nother line`;
  const r = explainEditMiss(c2, `\tconst value = ${long};`);
  check('snippet: capped near 120 chars', r.suggestions[0].snippet.length <= 120);
  check('snippet: trimmed (no leading spaces)', !/^\s/.test(r.suggestions[0].snippet));
}

console.log(`check-edit-assist: all ${checks} checks passed`);
