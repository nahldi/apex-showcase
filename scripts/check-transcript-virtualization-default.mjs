                                                                               
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = process.env.VIRT_GUARD_ROOT
  ? path.resolve(process.env.VIRT_GUARD_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const chat = rd('src/components/ChatPane.tsx');
const helperSource = rd('src/lib/transcriptWindow.ts');
const failures = [];
let teeth = 0;
const need = (condition, message) => { if (!condition) failures.push(message); };

async function loadHelper(source, label) {
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64') + '#' + label);
}

function windowFailures(mod) {
  const bad = [];
  const ids = Array.from({ length: 225 }, (_, index) => 'm-' + index);
  const heights = new Map(ids.map((id, index) => [id, 52 + (index % 11) * 29]));
  const middle = mod.computeTranscriptWindow({
    ids, heights, scrollTop: 17_000, viewportHeight: 880,
  });
  if (!(middle.start > 0 && middle.end < ids.length && middle.mounted <= mod.MAX_MOUNTED_ROWS)) {
    bad.push('middle viewport must unmount both historical sides within MAX_MOUNTED_ROWS');
  }
  if (!(middle.topSpacer > 0 && middle.bottomSpacer > 0)) {
    bad.push('variable-height top and bottom spacers must preserve scroll extent');
  }
  const tail = mod.computeTranscriptWindow({
    ids, heights, scrollTop: 1_000_000, viewportHeight: 880,
  });
  if (!(tail.end === ids.length && tail.start < ids.length - 1 && tail.mounted <= mod.MAX_MOUNTED_ROWS)) {
    bad.push('bottom viewport must keep the current newest rows mounted');
  }
  const forced = mod.computeTranscriptWindow({
    ids, heights, scrollTop: 17_000, viewportHeight: 880, forceIndex: 3,
  });
  if (!(forced.start <= 3 && forced.end > 3 && forced.mounted <= mod.MAX_MOUNTED_ROWS)) {
    bad.push('find target must materialize without remounting the whole transcript');
  }
  const pathological = mod.computeTranscriptWindow({
    ids, heights, scrollTop: 0, viewportHeight: 100_000,
  });
  if (pathological.mounted > mod.MAX_MOUNTED_ROWS) {
    bad.push('pathological viewport escaped the mounted-row safety cap');
  }
  return bad;
}

function rendererWindowIsLive(source) {
  return /messages\.length > WINDOW_THRESHOLD/.test(source)
    && /computeTranscriptWindow\(\{[\s\S]{0,260}?forceIndex:[\s\S]{0,160}?maxMounted: MAX_MOUNTED_ROWS/.test(source)
    && /messages\.slice\(windowed\.start, windowed\.end\)/.test(source)
    && /windowed\.topSpacer > 0[\s\S]{0,180}?height: windowed\.topSpacer/.test(source)
    && /windowed\.bottomSpacer > 0[\s\S]{0,180}?height: windowed\.bottomSpacer/.test(source)
    && /data-transcript-mounted=\{visibleMessages\.length\}/.test(source)
    && /forceMessageId=\{findOpen \?/.test(source)
    && /querySelector[\s\S]{0,80}data-mid/.test(source);
}

const helper = await loadHelper(helperSource, 'real');
need(helper.WINDOW_THRESHOLD <= 60, 'automatic window threshold must stay <=60 rows (got ' + helper.WINDOW_THRESHOLD + ')');
for (const issue of windowFailures(helper)) failures.push(issue);
need(rendererWindowIsLive(chat), 'ChatPane must use the helper window, bounded slice, spacers, mounted count, and find materialization hook');
need(!/['"]msg-cv['"]/.test(chat), 'the retired content-visibility msg-cv path must not return');

const helperMutations = [
  ['mounted-row cap removed', '  if (end - start > maxMounted) {', '  if (false) {'],
  ['find force-range removed', "  if (typeof force === 'number' && force >= 0 && force < ids.length) {", '  if (false) {'],
];
for (const [label, from, to] of helperMutations) {
  const mutant = helperSource.replace(from, to);
  if (mutant === helperSource) { failures.push('mutation anchor missing: ' + label); continue; }
  if (windowFailures(await loadHelper(mutant, label)).length) teeth++;
  else failures.push('mutation survived: ' + label);
}
const unsliced = chat.replace('messages.slice(windowed.start, windowed.end)', 'messages');
if (unsliced !== chat && !rendererWindowIsLive(unsliced)) teeth++;
else failures.push('mutation survived or anchor missing: renderer stops slicing to the window');
const highThreshold = helperSource.replace('export const WINDOW_THRESHOLD = 40;', 'export const WINDOW_THRESHOLD = 400;');
if (highThreshold !== helperSource && (await loadHelper(highThreshold, 'high-threshold')).WINDOW_THRESHOLD > 60) teeth++;
else failures.push('mutation survived or anchor missing: automatic threshold disabled');

if (failures.length) {
  console.error('check-transcript-virtualization-default: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-transcript-virtualization-default: OK (' + helper.WINDOW_THRESHOLD + '-row threshold, ' + teeth + '/4 mutations bitten)');
