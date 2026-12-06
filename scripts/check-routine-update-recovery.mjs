                                                                            
                                                                               
                                                                             
                                                  




import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
const fail = (msg) => {
  console.error(`check-routine-update-recovery: FAIL - ${msg}`);
  process.exit(1);
};

function namedFunctionSource(source, name) {
  const sf = ts.createSourceFile('main.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  let found = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === name) found = node.getText(sf);
    if (!found) ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function classifiesMessageAbort(source) {
  const routineOnce = namedFunctionSource(source, 'runAutonomousRoutineOnce');
  return !!routineOnce
    && /catch\s*\([^)]*\)\s*\{[\s\S]*?const aborted\s*=/.test(routineOnce)
    && /name\s*===\s*'AbortError'/.test(routineOnce)
    && /\/\^aborted\\b\/i\.test\([^)]+\)/.test(routineOnce)
    && /return\s*\{[^}]*aborted/.test(routineOnce);
}

                                                                                 
                                                                          
if (!classifiesMessageAbort(main)) {
  fail("the autonomous-headless catch must treat an 'aborted' message as an abort (not only AbortError), so an update relaunch does not disable the routine");
}

                                                                                
                                                             
const routineOnceSource = namedFunctionSource(main, 'runAutonomousRoutineOnce') || '';
const mutatedAbort = routineOnceSource.replace(/\/\^aborted\\b\/i\.test\(([^)]+)\)/, '/^cancelled\\b/i.test($1)');
if (mutatedAbort === routineOnceSource) fail('mutation setup could not find the aborted-message classifier');
if (classifiesMessageAbort(mutatedAbort)) fail('mutation tooth failed: a non-aborted message classifier was accepted');

                                                                              
                                                                          
const fireRoutineNow = namedFunctionSource(main, 'fireRoutineNow') || '';
if (!/if\s*\(!once\.aborted\)\s*\{[\s\S]*?r\.enabled\s*=\s*false;[\s\S]*?r\.terminalAt\s*=/.test(fireRoutineNow)) {
  fail('fireRoutineNow must gate its failure terminal-disable write on !once.aborted');
}

                                                                      
if (!/rescheduleAllRoutines\(\);/.test(main)) {
  fail('rescheduleAllRoutines must still be called (routines re-arm on boot)');
}

console.log('check-routine-update-recovery: OK');
