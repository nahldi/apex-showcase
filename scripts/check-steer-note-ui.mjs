import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const chat = read('src/components/ChatPane.tsx');
const composer = read('src/components/chat/Composer.tsx');
const css = read('src/index.css');
const pkg = JSON.parse(read('package.json'));
const behaviorRel = 'src/components/chat/steerNoteBehavior.ts';
const behaviorPath = path.join(root, behaviorRel);

let failures = 0;
function need(condition, message) {
  if (condition) return;
  failures += 1;
  console.error(`FAIL: ${message}`);
}

function between(source, start, end, label) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from + start.length);
  need(from >= 0 && to > from, `${label} markers must exist in order`);
  return from >= 0 && to > from ? source.slice(from, to) : '';
}

const dock = between(chat, '{/* STEER / NOTE is a live-turn control surface', '{/* /btw side chat', 'ChatPane steer-note dock');
const styles = between(css, '/* STEER_NOTE_UI_START', '/* STEER_NOTE_UI_END */', 'steer-note CSS block');

async function loadBehaviorModule() {
  if (!fs.existsSync(behaviorPath)) return null;
  const source = read(behaviorRel);
  const output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ES2022,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: behaviorPath,
  }).outputText;
  return import(`data:text/javascript;base64,${Buffer.from(output).toString('base64')}`);
}

                                                                        
need(/role="radiogroup" aria-label="Steer tone"/.test(dock), 'dock must expose one labeled radiogroup');
need(/\(\['steer', 'note'\] as const\)\.map/.test(dock), 'dock must render exactly steer and note as its primary modes');
need(/role="radio"/.test(dock) && /aria-checked=\{active\}/.test(dock), 'mode controls must expose radio semantics and selection state');
need(/Steer: redirect the current work/.test(dock), 'Steer must state its redirect affordance');
need(/Note: add context without redirecting/.test(dock), 'Note must state its append-context affordance');
need(/Redirect what it is doing now/.test(dock), 'Steer card needs explicit redirect copy');
need(/Add context, keep course/.test(dock), 'Note card needs explicit keep-course copy');
need(/aria-label="Queue message after the current turn"/.test(dock), 'after-turn queue must remain a secondary labeled action');

                                                                                     
need(/Steer landed . Applying now/.test(chat), 'injected steer must report landed and applying');
need(/Note queued . Agent will fold it in/.test(chat), 'accepted note must report queued');
need(/Note received . Staying on course/.test(chat), 'injected note must confirm receipt without redirect wording');
need(/role="status"/.test(dock) && /aria-live="polite"/.test(dock) && /aria-atomic="true"/.test(dock), 'receipt must be an atomic polite live region');
need(/data-status=\{steerNoteReceipt\?\.state \?\? 'ready'\}/.test(dock), 'receipt must expose a stable status hook');
need(/onSteer\(reqId,[\s\S]{0,180}?info\?\.injected[\s\S]{0,6200}?showSteerNoteReceipt\(/.test(chat), 'landed receipt must be driven by the actual onSteer injected callback');
need(fs.existsSync(behaviorPath), 'receipt and keyboard behavior must live in an executable pure module');
need(/addPendingGuidance\(pendingGuidanceToneRef\.current, reqId, \{ id: segmentId, tone: submittedTone \}\)/.test(chat), 'ChatPane must register each guidance submission by its unique id');
need(/removePendingGuidance\(pendingGuidanceToneRef\.current, reqId, segmentId\)/.test(chat), 'a rejected submission must remove only its own pending identity');
need(/shouldShowProvisionalReceipt\(pendingGuidanceToneRef\.current, reqId, segmentId, accepted\)/.test(chat), 'post-await provisional receipts must be gated by exact pending identity');
need(/consumePendingGuidanceTone\(\s*pendingGuidanceToneRef\.current,\s*reqId,\s*info\.assistantMessageId,?\s*\)/.test(chat), 'the authoritative event must consume only through its echoed batch id');

                                                                                 
const behavior = await loadBehaviorModule();
if (behavior) {
  const pending = new Map();
  behavior.addPendingGuidance(pending, 'req-mixed', { id: 'note-1', tone: 'note' });
  behavior.addPendingGuidance(pending, 'req-mixed', { id: 'redirect-1', tone: 'redirect' });
  need(
    behavior.consumePendingGuidanceTone(pending, 'req-mixed') === 'redirect',
    'mixed note+redirect batches must truthfully resolve to redirect',
  );
  need(!pending.has('req-mixed'), 'consuming an injected batch must clear only that request batch');

  const splitBatches = new Map();
  behavior.addPendingGuidance(splitBatches, 'req-split', { id: 'batch-a', tone: 'note' });
  behavior.addPendingGuidance(splitBatches, 'req-split', { id: 'batch-b', tone: 'redirect' });
  need(
    behavior.consumePendingGuidanceTone(splitBatches, 'req-split', 'batch-a') === 'note',
    'an earlier injected batch must not borrow a later redirect tone',
  );
  need(
    behavior.hasPendingGuidance(splitBatches, 'req-split', 'batch-b'),
    'an earlier injected batch must leave later same-request submissions pending',
  );
  need(
    behavior.consumePendingGuidanceTone(splitBatches, 'req-split', 'batch-b') === 'redirect',
    'the later batch must retain and report its own redirect tone',
  );

  behavior.addPendingGuidance(pending, 'req-race', { id: 'first', tone: 'redirect' });
  behavior.addPendingGuidance(pending, 'req-race', { id: 'second', tone: 'note' });
  behavior.removePendingGuidance(pending, 'req-race', 'second');
  need(
    behavior.hasPendingGuidance(pending, 'req-race', 'first'),
    'rejecting one submission must not erase another pending submission on the request',
  );
  behavior.consumePendingGuidanceTone(pending, 'req-race');
  need(
    !behavior.shouldShowProvisionalReceipt(pending, 'req-race', 'first', true),
    'an injected authoritative receipt must win when the steer promise resolves later',
  );

  const keyboard = { selected: [], focused: [], dismissed: 0, prevented: 0 };
  const actions = {
    selectTone: (tone) => keyboard.selected.push(tone),
    focusTone: (tone) => keyboard.focused.push(tone),
    dismissDock: () => { keyboard.dismissed += 1; },
  };
  const key = (value, targetRole = 'radio') => ({
    key: value,
    targetRole,
    preventDefault: () => { keyboard.prevented += 1; },
  });
  need(behavior.handleSteerToneKeyDown(key('ArrowRight'), 'redirect', actions), 'ArrowRight must be handled inside the radiogroup');
  need(keyboard.selected.at(-1) === 'note' && keyboard.focused.at(-1) === 'note', 'ArrowRight must select and focus Note');
  need(behavior.handleSteerToneKeyDown(key('ArrowLeft'), 'note', actions), 'ArrowLeft must be handled inside the radiogroup');
  need(keyboard.selected.at(-1) === 'redirect' && keyboard.focused.at(-1) === 'redirect', 'ArrowLeft must select and focus Steer');
  need(behavior.handleSteerToneKeyDown(key('ArrowDown'), 'redirect', actions), 'ArrowDown must be handled inside the radiogroup');
  need(keyboard.selected.at(-1) === 'note' && keyboard.focused.at(-1) === 'note', 'ArrowDown must select and focus Note');
  need(behavior.handleSteerToneKeyDown(key('ArrowUp'), 'note', actions), 'ArrowUp must be handled inside the radiogroup');
  need(keyboard.selected.at(-1) === 'redirect' && keyboard.focused.at(-1) === 'redirect', 'ArrowUp must select and focus Steer');
  behavior.handleSteerToneKeyDown(key('Home'), 'note', actions);
  need(keyboard.selected.at(-1) === 'redirect', 'Home must select the first guidance mode');
  behavior.handleSteerToneKeyDown(key('End'), 'redirect', actions);
  need(keyboard.selected.at(-1) === 'note', 'End must select the last guidance mode');
  const untouchedBefore = { selected: keyboard.selected.length, focused: keyboard.focused.length, prevented: keyboard.prevented };
  need(!behavior.handleSteerToneKeyDown(key('ArrowRight', 'button'), 'redirect', actions), 'arrow keys outside radios must remain untouched');
  need(!behavior.handleSteerToneKeyDown(key('Enter'), 'note', actions), 'native Enter activation must not be double-handled');
  need(!behavior.handleSteerToneKeyDown(key(' '), 'note', actions), 'native Space activation must not be double-handled');
  need(
    keyboard.selected.length === untouchedBefore.selected && keyboard.focused.length === untouchedBefore.focused && keyboard.prevented === untouchedBefore.prevented,
    'non-radio and native activation keys must not mutate composite-widget state',
  );
  need(behavior.handleSteerToneKeyDown(key('Escape', 'region'), 'note', actions), 'Escape must be handled anywhere in the dock');
  need(keyboard.dismissed === 1, 'Escape must dismiss the dock exactly once');
  need(keyboard.prevented === 7, 'only six navigation keys plus Escape may be prevented in this probe');
}

                                                  
need(/aria-label="Live turn guidance"/.test(dock), 'dock region needs an accessible name');
need(/aria-label="Dismiss live guidance dock"/.test(dock), 'dock dismiss button needs an accessible name');
need(/onKeyDown=\{handleSteerDockKeyDown\}/.test(dock), 'dock must route keyboard events through the executable controller');
need(/tabIndex=\{steerTone === tone \? 0 : -1\}/.test(dock), 'radiogroup must use one roving tab stop');
need(/type="button"[\s\S]{0,220}role="radio"[\s\S]{0,620}onClick=\{\(\) =>/.test(dock), 'radio controls must remain native buttons for Enter and Space activation');
function composerEscapeProblems(source) {
  const sourceFile = ts.createSourceFile('Composer.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let handleKeyDown = null;
  const visit = (node) => {
    if (ts.isFunctionDeclaration(node) && node.name?.text === 'handleKeyDown') handleKeyDown = node;
    node.forEachChild(visit);
  };
  visit(sourceFile);
  if (!handleKeyDown?.body) return ['Composer.handleKeyDown missing'];
  const escape = handleKeyDown.body.statements
    .filter(ts.isIfStatement)
    .find((statement) => statement.expression.getText(sourceFile).includes("event.key === 'Escape'"));
  const escapeText = escape?.thenStatement.getText(sourceFile) || '';
  const problems = [];
  const dismissConditionAt = escapeText.indexOf('streaming && !steerDockDismissed');
  const dismissAt = escapeText.indexOf('onDismissSteerDock()');
  const stopAt = escapeText.indexOf('onStop()');
  if (dismissConditionAt < 0 || dismissAt <= dismissConditionAt || stopAt <= dismissAt) {
    problems.push('Escape must dismiss the live guidance dock before stopping the turn');
  }
  return problems;
}

const escapeProblems = composerEscapeProblems(composer);
for (const problem of escapeProblems) need(false, problem);
const escapeMutations = [
  ['remove dock dismissal', (source) => source.replace('onDismissSteerDock();', 'onStop();')],
  ['remove dock-open precedence', (source) => source.replace('streaming && !steerDockDismissed', 'streaming')],
  ['stop before dock dismissal', (source) => source.replace('onDismissSteerDock();', 'onStop();\n        onDismissSteerDock();')],
];
for (const [label, mutate] of escapeMutations) {
  const mutant = mutate(composer);
  need(mutant !== composer && composerEscapeProblems(mutant).length > 0, `mutation survived: ${label}`);
}
need(!/Claude|ChatGPT|Codex|Anthropic|OpenAI/.test(dock), 'dock wording must stay provider-neutral');

                                                                       
need(styles.length > 500, 'steer-note CSS block must contain the full component treatment');
need(!/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/.test(styles), 'steer-note CSS block must contain no raw hex, rgb, rgba, hsl, or hsla colors');
const colorDeclarations = styles.match(/^\s*(?:color|background|background-color|border|border-color|outline|outline-color|box-shadow):[^;]+;/gm) ?? [];
need(colorDeclarations.length >= 20, 'guard must inspect a substantial set of color-bearing declarations');
for (const declaration of colorDeclarations) {
  need(/var\(--/.test(declaration) || /:\s*none\s*;/.test(declaration), `color declaration must resolve through a token: ${declaration.trim()}`);
}
const radiusDeclarations = styles.match(/^\s*border-radius:[^;]+;/gm) ?? [];
need(radiusDeclarations.length >= 6, 'dock must use a deliberate radius hierarchy');
for (const declaration of radiusDeclarations) {
  need(/var\(--radius-/.test(declaration), `radius must resolve through the Apex scale: ${declaration.trim()}`);
}
need(/var\(--dur(?:-fast|-slow)?\)/.test(styles) && /var\(--ease-out\)/.test(styles), 'motion must use Apex duration and easing tokens');
need(!/transition:\s*all/.test(styles), 'dock must never use transition: all');

                                                                   
need(/@media \(prefers-reduced-motion: reduce\)[\s\S]{0,900}animation: none;[\s\S]{0,400}transition: none;/.test(styles), 'dock must collapse animation and transitions for reduced motion');
need(/html\.high-contrast \.steer-note-dock/.test(styles), 'dock must define a high-contrast root treatment');
need(/html\.high-contrast \.steer-note-dock__mode\[data-active='true'\][\s\S]{0,260}border-width: 2px;/.test(styles), 'high contrast must strengthen the selected mode boundary');
need(/html\.high-contrast[\s\S]{0,700}outline-width: 3px;/.test(styles), 'high contrast must strengthen keyboard focus');

need(pkg.scripts?.['check:steer-note-ui'] === 'node scripts/check-steer-note-ui.mjs', 'package.json must register check:steer-note-ui');
need(!/[^\x00-\x7f]/.test(read('scripts/check-steer-note-ui.mjs')), 'guard script must stay ASCII-only');

if (failures) {
  console.error(`check:steer-note-ui FAILED (${failures})`);
  process.exit(1);
}

console.log(`check:steer-note-ui PASS (${escapeMutations.length} mutations)`);
