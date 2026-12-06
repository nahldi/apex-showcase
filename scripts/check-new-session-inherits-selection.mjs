                                                                            
                                                                             
                                              
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const read = (path) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const sessions = read('src/stores/sessions.ts');
const pkg = JSON.parse(read('package.json'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

const start = sessions.indexOf('  newSession(model?: string, opts?: Partial<Session>) {');
const end = sessions.indexOf('\n  async refreshOpenAIAccounts()', start);
const newSession = start >= 0 && end > start ? sessions.slice(start, end) : '';

need(newSession.length > 0, 'newSession implementation must be inspectable');
need(/const currentSelection = get\(\)\.sessions\.find\(\(session\) => session\.id === get\(\)\.activeId\);/.test(newSession),
  'newSession must read the live active-session selection');
need(/const currentModel = migrateModelId\(currentSelection\?\.model\);/.test(newSession),
  'newSession must read the current model');
need(/const currentEffort = normalizeEffortAlias\(currentSelection\?\.effort\);/.test(newSession),
  'newSession must read the current effort');
need(/(?:const|let) selectedModel =\s*requestedModel \|\| providerDefault \|\| currentModel \|\| customizeModel \|\| fallbackModel;/.test(newSession),
  'model precedence must be explicit override, provider, live, pinned customize, then last/default fallback');
                                                                             
                                                                                 
                                                                               
                                                                             
                                                                                   
                                                                                 
                                                                             
                                                                          
                                                                       
need(/if \(!requestedModel && !providerDefault && providerKnownSignedOut\(providerForModel\(selectedModel\)\)\) \{\s*selectedModel = DEFAULT_MODEL;/.test(newSession),
  'a new session off a KNOWN signed-out inherited provider must fall back to DEFAULT_MODEL (explicit override/provider still wins)');
                                                                               
                                                                 
                                                                                
                                                                              
                              
need(/const selectedEffort = normalizeEffortForModel\((?:\s|\/\/[^\r\n]*)*capInheritedEffort\(currentEffort\) \|\| customizeEffort \|\| capInheritedEffort\(lastEffort\) \|\| fallbackEffort,\s*selectedModel,\s*\);/.test(newSession),
  'effort precedence must be live, pinned customize, then last/default fallback, each inherited source capped and normalized for the model');
need(/model: selectedModel,/.test(newSession) && /effort: selectedEffort,/.test(newSession),
  'newSession must construct from the resolved live selection');
need(/const DEFAULT_MODEL = 'claude-opus-5';/.test(sessions),
  'fresh-session model fallback must remain claude-opus-5');
need(/\(window as any\)\.__cab_lastEffort = normalizeEffortAlias\(\(settings as any\)\.lastEffort\)/.test(sessions),
  'load must restore the last selected effort');
function selectionPersistenceProblems(source) {
  const sourceFile = ts.createSourceFile('sessions.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const methods = new Map();
  const visit = (node) => {
    if (ts.isMethodDeclaration(node) && node.name && ts.isIdentifier(node.name)) methods.set(node.name.text, node);
    node.forEachChild(visit);
  };
  visit(sourceFile);
  const problems = [];
  const analyzeMethod = (name) => {
    const method = methods.get(name);
    if (!method?.body) {
      problems.push(`${name} method missing`);
      return null;
    }
    const persistenceCalls = [];
    const assignments = [];
    const inspect = (node) => {
      if (ts.isCallExpression(node) && node.expression.getText(sourceFile) === 'persistSetting') persistenceCalls.push(node);
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) assignments.push(node);
      node.forEachChild(inspect);
    };
    method.body.forEachChild(inspect);
    return { method, persistenceCalls, assignments };
  };
  const effort = analyzeMethod('setEffort');
  const model = analyzeMethod('setModel');
  if (effort) {
    const cached = effort.assignments.some((assignment) =>
      assignment.left.getText(sourceFile).includes('__cab_lastEffort')
      && assignment.right.getText(sourceFile) === 'normalizedEffort');
    if (!cached) problems.push('setEffort must cache the normalized effort');
    const call = effort.persistenceCalls[0];
    const object = call?.arguments[0];
    const text = object?.getText(sourceFile).replace(/\s+/g, ' ') || '';
    if (effort.persistenceCalls.length !== 1 || !ts.isObjectLiteralExpression(object)
      || !/lastEffort:\s*normalizedEffort/.test(text)) {
      problems.push('setEffort must persist normalized effort through one persistSetting call');
    }
  }
  if (model) {
    const call = model.persistenceCalls[0];
    const object = call?.arguments[0];
    const text = object?.getText(sourceFile).replace(/\s+/g, ' ') || '';
    if (model.persistenceCalls.length !== 1 || !ts.isObjectLiteralExpression(object)
      || !/lastModel:\s*model/.test(text) || !/lastEffort:\s*selectedEffort/.test(text)) {
      problems.push('setModel must atomically persist model and provider-normalized effort in one patch');
    }
  }
  return problems;
}

for (const problem of selectionPersistenceProblems(sessions)) need(false, problem);
const persistenceMutations = [
  ['drop cached effort', (source) => source.replace('(window as any).__cab_lastEffort = normalizedEffort;', '(window as any).__cab_lastEffort = effort;')],
  ['bypass persistSetting for effort', (source) => source.replace('void persistSetting({ lastEffort: normalizedEffort });', 'void settings.set({ lastEffort: normalizedEffort });')],
  ['drop normalized effort from model patch', (source) => source.replace('void persistSetting({ lastModel: model, lastEffort: selectedEffort });', 'void persistSetting({ lastModel: model });')],
  ['split the atomic model-effort patch', (source) => source.replace(
    'void persistSetting({ lastModel: model, lastEffort: selectedEffort });',
    'void persistSetting({ lastModel: model }); void persistSetting({ lastEffort: selectedEffort });',
  )],
];
for (const [label, mutate] of persistenceMutations) {
  const mutant = mutate(sessions);
  need(mutant !== sessions && selectionPersistenceProblems(mutant).length > 0, `mutation survived: ${label}`);
}
need(pkg.scripts?.['check:new-session-inherits-selection'] === 'node scripts/check-new-session-inherits-selection.mjs',
  'package.json must register check:new-session-inherits-selection');

if (failures.length) {
  console.error('check-new-session-inherits-selection: FAIL');
  for (const failure of failures) console.error(`  - ${failure}`);
  process.exit(1);
}

console.log(`check-new-session-inherits-selection: OK (${persistenceMutations.length} mutations)`);
