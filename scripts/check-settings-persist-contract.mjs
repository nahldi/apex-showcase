                                                                               
                                                                                
                                                                           
                                                








  
                                                                        
                                                                        
                                                                    
                                                                 
                                                                    
                                                                                
                                                               
                                                                                 
                                           
import fs from 'node:fs';
import ts from 'typescript';

const FILE = 'src/stores/sessions.ts';
const HELPER = 'persistSetting';
const fail = (m) => { throw new Error(`check-settings-persist-contract: ${m}`); };
const source = fs.readFileSync(FILE, 'utf8');

const parse = (text) => ts.createSourceFile(FILE, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);

                                                                              
                                                                   
                                                                              

function findHelper(sf) {
  let found = null;
  const walk = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name && node.name.text === HELPER) {
      if (found) fail(`expected exactly one ${HELPER} declaration`);
      found = node;
    }
    node.forEachChild(walk);
  };
  walk(sf);
  return found;
}

                                                                                     
function settingsSetCalls(sf) {
  const calls = [];
  const walk = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'set' &&
      /(^|\.)settings$/.test(node.expression.expression.getText(sf).trim())
    ) {
      calls.push(node);
    }
    node.forEachChild(walk);
  };
  walk(sf);
  return calls;
}

function enclosingFunctionName(node, sf) {
  let cur = node.parent;
  while (cur) {
    if (ts.isFunctionDeclaration(cur) && cur.name) return cur.name.text;
    if (ts.isMethodDeclaration(cur) && cur.name) return cur.name.getText(sf);
    if (
      (ts.isFunctionExpression(cur) || ts.isArrowFunction(cur)) &&
      ts.isVariableDeclaration(cur.parent) &&
      ts.isIdentifier(cur.parent.name)
    ) {
      return cur.parent.name.text;
    }
    cur = cur.parent;
  }
  return '<module scope>';
}

function lineOf(sf, node) {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

                                                                 
function assertStructure(text) {
  const sf = parse(text);
  const helper = findHelper(sf);
  if (!helper) fail(`no ${HELPER} declaration found in ${FILE}`);

  const isAsync = (helper.modifiers || []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword);
  if (!isAsync) fail(`${HELPER} must be async — a synchronous helper cannot observe a rejection`);

                                                                                
  const calls = settingsSetCalls(sf);
  if (calls.length === 0) fail('no settings.set call found at all — the helper lost its IPC call');
  const outside = calls.filter(
    (c) => !(c.getStart(sf) >= helper.getStart(sf) && c.getEnd() <= helper.getEnd()),
  );
  if (outside.length) {
    const where = outside
      .map((c) => `${enclosingFunctionName(c, sf)}() line ${lineOf(sf, c)}`)
      .join(', ');
    fail(
      `${outside.length} settings.set call(s) bypass ${HELPER}: ${where}. ` +
        'Every settings write must go through the shared awaited helper.',
    );
  }
  if (calls.length !== 1) fail(`expected exactly 1 settings.set call inside ${HELPER}, saw ${calls.length}`);

                                                               
  const call = calls[0];
  if (!ts.isAwaitExpression(call.parent)) {
    fail(`${HELPER} must AWAIT settings.set — an unawaited call cannot observe a rejection`);
  }
  let tryBlock = call.parent;
  while (tryBlock && !ts.isTryStatement(tryBlock)) tryBlock = tryBlock.parent;
  if (!tryBlock || tryBlock.getEnd() > helper.getEnd()) {
    fail(`${HELPER}'s awaited settings.set must sit inside a try/catch`);
  }
  if (!tryBlock.catchClause) fail(`${HELPER}'s try must have a catch clause`);

                                                                           
  let throws = 0;
  const walkThrow = (node) => {
    if (ts.isThrowStatement(node)) throws += 1;
    node.forEachChild(walkThrow);
  };
  walkThrow(helper);
  if (throws) fail(`${HELPER} contains ${throws} throw statement(s) — it must never throw into the caller`);

                                                                                   
  const floating = [];
  const walkCalls = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === HELPER) {
      const p = node.parent;
      const handled =
        ts.isAwaitExpression(p) ||
        (ts.isVoidExpression(p)) ||
        ts.isVariableDeclaration(p) ||
        ts.isReturnStatement(p) ||
        ts.isBinaryExpression(p) ||
        ts.isPropertyAccessExpression(p);
      if (!handled) floating.push(lineOf(sf, node));
    }
    node.forEachChild(walkCalls);
  };
  walkCalls(sf);
  if (floating.length) {
    fail(`${HELPER} call(s) on line(s) ${floating.join(', ')} are neither awaited nor void-ed`);
  }

  return { callSites: countHelperCalls(sf) };
}

function countHelperCalls(sf) {
  let n = 0;
  const walk = (node) => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === HELPER) n += 1;
    node.forEachChild(walk);
  };
  walk(sf);
  return n;
}

const structure = assertStructure(source);
                                                                             
                                                                       
if (structure.callSites < 15) {
  fail(`only ${structure.callSites} ${HELPER} call sites — the store had ~19 settings writes to route`);
}

                                                                              
                                                                      
                                                                              

function extractHelper(text) {
  const sf = parse(text);
  const helper = findHelper(sf);
  if (!helper) fail(`no ${HELPER} declaration to execute`);
  return helper.getText(sf).replace(/^export\s+/, '');
}

function compileHelper(text) {
  const js = ts.transpileModule(`${extractHelper(text)}\nmodule.exports = { ${HELPER} };`, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: 'persist.ts',
  }).outputText;

  const state = { settingsPersistError: null };
  const useSessions = {
    getState: () => state,
    setState: (patch) => Object.assign(state, patch),
  };
  const logged = [];
  const consoleStub = { error: (...a) => logged.push(a.join(' ')), warn: () => {}, log: () => {} };
  const win = { api: { settings: { set: async () => true } } };
  const mod = { exports: {} };
  new Function('module', 'exports', 'window', 'useSessions', 'console', js)(
    mod,
    mod.exports,
    win,
    useSessions,
    consoleStub,
  );
  return { persist: mod.exports[HELPER], state, logged, win };
}

                                                              
async function assertBehaviour(text) {
                                                                              
                                            
  {
    const h = compileHelper(text);
    h.win.api.settings.set = async () => { throw new Error('EROFS: settings.json read-only'); };
    let rolledBack = 0;
    let threw = null;
    let result;
    try {
      result = await h.persist({ theme: 'light' }, { onFailure: () => { rolledBack += 1; } });
    } catch (err) {
      threw = err;
    }
    if (threw) fail(`a rejected write threw into the caller: ${threw.message}`);
    if (!result || result.ok !== false) fail(`a rejected write must resolve { ok: false }, got ${JSON.stringify(result)}`);
    if (rolledBack !== 1) fail(`onFailure rollback ran ${rolledBack} times on a rejected write, expected 1`);
    if (!h.state.settingsPersistError) fail('a rejected write must record settingsPersistError on the store');
    if (!h.state.settingsPersistError.keys.includes('theme')) {
      fail(`recorded failure lost its key: ${JSON.stringify(h.state.settingsPersistError)}`);
    }
    if (!h.logged.length) fail('a rejected write must log the real reason');
    if (!/read-only/.test(h.logged.join('\n'))) fail('the log must carry the underlying failure reason');
  }

                                                                   
  {
    const h = compileHelper(text);
    h.win.api.settings.set = async () => false;
    let rolledBack = 0;
    const result = await h.persist({ hooks: [] }, { onFailure: () => { rolledBack += 1; } });
    if (!result || result.ok !== false) {
      fail(`a \`false\` resolution must be treated as failure, got ${JSON.stringify(result)}`);
    }
    if (rolledBack !== 1) fail('a `false` resolution must run the rollback');
    if (!h.state.settingsPersistError) fail('a `false` resolution must record settingsPersistError');
  }

                                                                                   
  {
    const h = compileHelper(text);
    h.state.settingsPersistError = { keys: ['theme'], reason: 'earlier failure', ts: 1 };
    let rolledBack = 0;
    const result = await h.persist({ theme: 'dark' }, { onFailure: () => { rolledBack += 1; } });
    if (!result || result.ok !== true) fail(`a successful write must resolve { ok: true }, got ${JSON.stringify(result)}`);
    if (rolledBack !== 0) fail('a successful write must not run the rollback');
    if (h.state.settingsPersistError) fail('a later success must clear the stale failure record for the same key');
  }

                                                                                  
                                                                                
  {
    const h = compileHelper(text);
    h.win.api.settings.set = async () => { throw new Error('boom'); };
    let threw = null;
    try {
      await h.persist({ layout: {} }, { onFailure: () => { throw new Error('rollback exploded'); } });
    } catch (err) {
      threw = err;
    }
    if (threw) fail(`a throwing rollback escaped the helper: ${threw.message}`);
  }

                                                                                    
  {
    const h = compileHelper(text);
    h.win.api.settings.set = async () => { throw new Error('nope'); };
    const result = await h.persist({ lastActiveSessionId: 's1' });
    if (!result || result.ok !== false) fail('a rollback-less call site must still resolve { ok: false }');
  }
}

await assertBehaviour(source);

                                                                              
                                                              
                                                                              

const structuralMutants = [
  {
    label: 'a bare unawaited settings.set is reintroduced outside the helper',
    from: '    void persistSetting({ sidebarExpanded: expanded }',
    to: '    try { window.api.settings.set({ sidebarExpanded: expanded }); } catch {}\n    void persistSetting({ sidebarExpanded: expanded }',
  },
  {
    label: 'the helper stops awaiting the IPC call',
    from: '    const accepted = await window.api.settings.set(patch);',
    to: '    const accepted = window.api.settings.set(patch);',
  },
  {
    label: 'the helper rethrows instead of absorbing the failure',
    from: '  } catch (err) {\n    reason = err instanceof Error ? err.message : String(err);\n  }',
    to: '  } catch (err) {\n    reason = err instanceof Error ? err.message : String(err);\n    throw err;\n  }',
  },
];

let structuralKills = 0;
for (const mutant of structuralMutants) {
  if (!source.includes(mutant.from)) fail(`mutation setup failed: could not find ${JSON.stringify(mutant.from.slice(0, 60))}`);
  const mutated = source.replace(mutant.from, mutant.to);
  if (mutated === source) fail(`mutation setup failed: no-op replace for "${mutant.label}"`);
  let caught = null;
  try {
    assertStructure(mutated);
  } catch (err) {
    caught = err;
  }
  if (!caught) fail(`mutation survived: ${mutant.label}`);
  structuralKills += 1;
}

const behaviouralMutants = [
  {
    label: 'a `false` refusal is treated as success',
    from: '    if (accepted !== false) {',
    to: '    if (accepted !== undefined) {',
  },
  {
    label: 'the rollback is never invoked',
    from: '    opts?.onFailure?.();',
    to: '    void opts;',
  },
  {
    label: 'the failure is not recorded on the store',
    from: '    useSessions.setState({ settingsPersistError: { keys, reason, ts: Date.now() } });',
    to: '    void keys;',
  },
  {
    label: 'a throwing rollback escapes the helper',
    from: '  try {\n    opts?.onFailure?.();\n  } catch (rollbackErr) {',
    to: '  try {\n    opts?.onFailure?.();\n  } finally { if (false) console.error(); }\n  try { /* removed */ } catch (rollbackErr) {',
  },
  {
    label: 'a stale failure record is never cleared after a later success',
    from: '          useSessions.setState({ settingsPersistError: null });',
    to: '          void prior;',
  },
];

let behaviouralKills = 0;
for (const mutant of behaviouralMutants) {
  if (!source.includes(mutant.from)) fail(`mutation setup failed: could not find ${JSON.stringify(mutant.from.slice(0, 60))}`);
  const mutated = source.replace(mutant.from, mutant.to);
  if (mutated === source) fail(`mutation setup failed: no-op replace for "${mutant.label}"`);
  let caught = null;
  try {
    await assertBehaviour(mutated);
  } catch (err) {
    caught = err;
  }
  if (!caught) fail(`mutation survived: ${mutant.label}`);
  behaviouralKills += 1;
}

console.log('check-settings-persist-contract: OK');
console.log(`  structure: 1 async ${HELPER}, ${structure.callSites} call sites, 0 bypassing settings.set, 0 rethrows, 0 floating promises`);
console.log('  behaviour: rejection AND `false` both -> { ok: false } + rollback + recorded failure + honest log; success clears stale record');
console.log(`  mutations killed: ${structuralKills} structural, ${behaviouralKills} behavioural`);
