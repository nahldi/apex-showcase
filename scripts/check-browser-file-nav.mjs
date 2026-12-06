                                                                      
                                                                          
                                                                               
                                                             








import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');

                                                                                
const pins = [
  [/const localNavTarget = resolveLocalFileNavTarget\(rawUrl\);/,
    'browser_navigate must consult the local-file resolver before the scheme allowlist'],
  [/if \(localNavTarget\?\.error\) return localNavTarget\.error;/,
    'a refused local target must surface ITS error, not the generic scheme refusal'],
  [/const denied = isPathProtected\(resolved, 'read'\);/,
    'the resolver must consult the shared protected-path read policy'],
];
const missing = pins.filter(([re]) => !re.test(main)).map(([, label]) => label);
assert.deepEqual(missing, [], `file-nav wiring: ${missing.join('; ')}`);

                                                                                 
const start = main.indexOf('function resolveLocalFileNavTarget(');
const end = main.indexOf('\n}', start);
assert.ok(start > 0 && end > start, 'resolveLocalFileNavTarget must exist in main.ts');
const fnSource = main.slice(start, end + 2);

function loadResolver(source, protectedFake) {
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const box = {};
  vm.runInNewContext(`${compiled}\nglobalThis.__fn = resolveLocalFileNavTarget;`, Object.assign(box, {
    fs, path, process,
    fileURLToPath, pathToFileURL, URL,
    isPathProtected: protectedFake,
    globalThis: box,
  }));
  return box.__fn;
}

const calls = [];
const policy = (p, op) => {
  calls.push({ p, op });
  return /BLOCKED-DIR/i.test(p) ? 'error: read blocked: path under protected dir' : null;
};
const resolve = loadResolver(fnSource, policy);

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-file-nav-'));
try {
  const page = path.join(temp, 'index.html');
  fs.writeFileSync(page, '<!doctype html><title>ok</title>');
  const blockedDir = path.join(temp, 'BLOCKED-DIR');
  fs.mkdirSync(blockedDir);
  const blockedFile = path.join(blockedDir, 'secret.html');
  fs.writeFileSync(blockedFile, 'x');

                                                                     
  const byPath = resolve(page);
  assert.ok(byPath && !byPath.error && /^file:\/\/\//.test(byPath.url), 'a readable absolute path must navigate');
  const byUrl = resolve(pathToFileURL(page).href);
  assert.ok(byUrl && !byUrl.error && /^file:\/\/\//.test(byUrl.url), 'a readable file:// URL must navigate');
  assert.ok(calls.some((c) => c.op === 'read'), 'the read policy must actually be consulted');

                                                        
  const deniedResult = resolve(blockedFile);
  assert.ok(deniedResult?.error && /refused to navigate/.test(deniedResult.error),
    'a policy-blocked file must be refused with the policy reason');

                                              
  const missingResult = resolve(path.join(temp, 'nope.html'));
  assert.ok(missingResult?.error && /not found/.test(missingResult.error), 'a missing file must be named, not navigated');

                                                                
  assert.equal(resolve('https://example.com'), null, 'an http URL is not a local target');
  assert.equal(resolve('google.com'), null, 'a bare domain is not a local target');

                                                                                 
  const mutants = [
    ['policy consultation removed', (s) => s.replace("const denied = isPathProtected(resolved, 'read');", 'const denied = null;')],
    ['denial swallowed', (s) => s.replace("if (denied) return { url: '', error: `error: refused to navigate — ${denied.replace(/^error:\\s*/, '')}` };", '')],
    ['existence check removed', (s) => s.replace('if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {', 'if (false) {')],
  ];
  for (const [label, mutate] of mutants) {
    const mutated = mutate(fnSource);
    assert.notEqual(mutated, fnSource, `mutation anchor missing: ${label}`);
    const mutant = loadResolver(mutated, policy);
    let caught = false;
    try {
      if (mutant(blockedFile)?.error === undefined) caught = true;
      if (!/refused/.test(String(mutant(blockedFile)?.error || ''))) caught = true;
      if (label === 'existence check removed' && !/not found/.test(String(mutant(path.join(temp, 'nope.html'))?.error || ''))) caught = true;
    } catch { caught = true; }
    assert.equal(caught, true, `teeth: ${label} escaped`);
  }

  console.log('check-browser-file-nav: PASS (resolver executed on fixtures; policy denial propagates; 3 mutations killed)');
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}
