                                                                   
  
                              
                                                                              
                                                                             
                                                                             
                                                                       
  
                                                                              
                                                                             
                                                    
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const helperSource = read('src/lib/updateStageProgress.ts');
const titleBar = read('src/components/TitleBar.tsx');

function loadHelper(source) {
  const compiled = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText;
  const box = { exports: {} };
  vm.runInNewContext(compiled, { module: box, exports: box.exports, Number, Math });
  return box.exports.stagePercentFromUpdaterState;
}

const stagePercent = loadHelper(helperSource);
assert.equal(typeof stagePercent, 'function', 'stagePercentFromUpdaterState must be exported');

                                                                                
const cases = [
  [{ bytesDone: 0, bytesTotal: 400, filesDone: 0, filesTotal: 10 }, 0, 'a fresh download reads zero, not null'],
  [{ bytesDone: 100, bytesTotal: 400, filesDone: 9, filesTotal: 10 }, 25, 'bytes win over the file count'],
  [{ bytesDone: 400, bytesTotal: 400, filesDone: 10, filesTotal: 10 }, 100, 'a finished download reads 100'],
  [{ bytesDone: 0, bytesTotal: 0, filesDone: 3, filesTotal: 12 }, 25, 'a byte-less phase falls back to files'],
  [{ bytesDone: 0, bytesTotal: 0, filesDone: 0, filesTotal: 0 }, null, 'no totals stays indeterminate'],
  [{}, null, 'an empty broadcast stays indeterminate'],
  [{ bytesDone: 'x', bytesTotal: 'y', filesDone: 'a', filesTotal: 'b' }, null, 'a non-numeric broadcast stays indeterminate'],
  [{ bytesDone: 900, bytesTotal: 400, filesDone: 0, filesTotal: 0 }, 100, 'an over-count cannot exceed the track'],
  [{ bytesDone: -50, bytesTotal: 400, filesDone: 0, filesTotal: 0 }, 0, 'a negative count cannot underflow the track'],
  [{ bytesDone: 1, bytesTotal: 3, filesDone: 0, filesTotal: 0 }, 33, 'the figure is a whole percent'],
];
for (const [state, expected, label] of cases) {
  assert.equal(stagePercent(state), expected, label);
}

                                                                               
const mathMutants = [
  ['clamp removed', (s) => s.replace('return Math.min(100, Math.max(0, Math.round(ratio * 100)));', 'return Math.round(ratio * 100);')],
  ['file fallback removed', (s) => s.replace(/: Number\.isFinite\(filesTotal\)[\s\S]*?: null;/, ': null;')],
  ['byte priority inverted', (s) => s.replace('bytesDone / bytesTotal', 'filesDone / filesTotal')],
  ['zero-total guard removed', (s) => s.replace('bytesTotal > 0 &&', 'bytesTotal >= 0 &&')],
];
for (const [label, mutate] of mathMutants) {
  const mutated = mutate(helperSource);
  assert.notEqual(mutated, helperSource, `mutation anchor missing: ${label}`);
  const mutantFn = loadHelper(mutated);
  const survived = cases.every(([state, expected]) => {
    let actual;
    try { actual = mutantFn(state); } catch { return false; }
    return actual === expected;
  });
  assert.equal(survived, false, `teeth: ${label} escaped the fixtures`);
}

                                                                                
const wiring = [
  [/import \{ stagePercentFromUpdaterState \} from '\.\.\/lib\/updateStageProgress';/,
    'the pill must consume the shared percent helper, not re-derive the math'],
  [/setStagePercent\(stagePercentFromUpdaterState\(state\)\);/,
    'a staging broadcast must update the reading'],
  [/if \(state\.state === 'staged' \|\| state\.state === 'error' \|\| state\.state === 'half-applied'\) \{\s*setUpdating\(\(u\) => \(u === 'staging' \? 'idle' : u\)\);\s*setStagePercent\(null\);/,
    'every terminal update state must clear the reading'],
  [/role=\{updating === 'staging' && stagePercent !== null \? 'progressbar' : undefined\}/,
    'the pill must announce itself as a progressbar only while it is actually measuring'],
  [/aria-valuenow=\{updating === 'staging' && stagePercent !== null \? stagePercent : undefined\}/,
    'the measured percent must reach assistive tech'],
  [/className="absolute inset-y-0 right-0 bg-black\/30 transition-\[left\][^"]*"\s*style=\{\{ left: `\$\{stagePercent\}%` \}\}/,
    'the unfilled remainder must be drawn from the measured percent'],
  [/<span className="font-mono tabular-nums">\{stagePercent\}%<\/span>/,
    'the pill must show the mono tabular figure beside the fill'],
  [/stagePercent !== null \? \([\s\S]{0,400}\) : \(\s*<>\s*<Loader2 size=\{11\} className="animate-spin" \/> Updating/,
    'an unmeasurable phase must keep the indeterminate spinner'],
];
const missing = wiring.filter(([re]) => !re.test(titleBar)).map(([, label]) => label);
assert.deepEqual(missing, [], `update pill wiring: ${missing.join('; ')}`);

                                                                             
                                                                  
const manualResets = (titleBar.match(/setUpdating\('staging'\);\n\s*setStagePercent\(null\);/g) || []).length;
assert.ok(manualResets >= 2, `every manual stage entry point must reset the reading (found ${manualResets})`);

                                                                               
const wiringMutants = [
  ['fill width detached from the reading', (s) => s.replace('style={{ left: `${stagePercent}%` }}', 'style={{ left: \'50%\' }}')],
  ['reading never cleared', (s) => s.replace(/setUpdating\(\(u\) => \(u === 'staging' \? 'idle' : u\)\);\n\s*setStagePercent\(null\);/, "setUpdating((u) => (u === 'staging' ? 'idle' : u));")],
  ['helper bypassed', (s) => s.replace('setStagePercent(stagePercentFromUpdaterState(state));', 'setStagePercent(0);')],
];
for (const [label, mutate] of wiringMutants) {
  const mutated = mutate(titleBar);
  assert.notEqual(mutated, titleBar, `wiring mutation anchor missing: ${label}`);
  const survived = wiring.every(([re]) => re.test(mutated))
    && (mutated.match(/setUpdating\('staging'\);\n\s*setStagePercent\(null\);/g) || []).length >= 2;
  assert.equal(survived, false, `teeth: ${label} escaped the wiring assertions`);
}

console.log(`check-update-pill-progress: PASS (${cases.length} fixtures, ${mathMutants.length + wiringMutants.length} mutations killed)`);
