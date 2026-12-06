                                                                                 
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const chat = rd('src/components/ChatPane.tsx');
const helperSource = rd('src/lib/transcriptWindow.ts');
const settings = rd('src/components/SettingsPage.tsx');
const failures = [];
let teeth = 0;
const need = (condition, message) => { if (!condition) failures.push(message); };

async function load(source, label) {
  const js = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64') + '#' + label);
}

function behaviorFailures(mod) {
  const bad = [];
  const ids = Array.from({ length: 180 }, (_, index) => 'row-' + index);
  const heights = new Map(ids.map((id, index) => [id, 45 + (index % 13) * 31]));
  const expectedTotal = ids.reduce((sum, id) => sum + heights.get(id), 0)
    + (ids.length - 1) * mod.DEFAULT_ROW_GAP_PX;
  const offsets = mod.buildOffsets(ids, heights);
  if (offsets.total !== expectedTotal) bad.push('measured variable row heights must determine total extent');

  const middle = mod.computeTranscriptWindow({
    ids, heights, scrollTop: Math.floor(expectedTotal / 2), viewportHeight: 760,
  });
  if (!(middle.start > 0 && middle.end < ids.length)) bad.push('middle viewport must unmount rows on both sides');
  if (!(middle.topSpacer > 0 && middle.bottomSpacer > 0)) bad.push('middle viewport must emit both spacers');
  if (middle.mounted > mod.MAX_MOUNTED_ROWS) bad.push('mounted rows must stay bounded');

  const newest = mod.computeTranscriptWindow({
    ids, heights, scrollTop: expectedTotal, viewportHeight: 760,
  });
  if (newest.end !== ids.length || newest.bottomSpacer !== 0) {
    bad.push('the current newest rows must be mounted with no fake bottom spacer');
  }

  const find = mod.computeTranscriptWindow({
    ids, heights, scrollTop: Math.floor(expectedTotal / 2), viewportHeight: 760, forceIndex: 1,
  });
  if (!(find.start <= 1 && find.end > 1 && find.mounted <= mod.MAX_MOUNTED_ROWS)) {
    bad.push('offscreen find target must mount in a bounded neighborhood');
  }
  return bad;
}

function rendererFailures(source) {
  const bad = [];
  if (!/import \{ buildOffsets, computeTranscriptWindow, MAX_MOUNTED_ROWS, WINDOW_THRESHOLD \} from '\.\.\/lib\/transcriptWindow'/.test(source)) {
    bad.push('ChatPane must import the production transcript-window helper');
  }
  if (!/const shouldWindow = virtualize \|\| messages\.length > WINDOW_THRESHOLD/.test(source)) {
    bad.push('automatic threshold plus manual override must select windowing');
  }
  if (!/messages\.slice\(windowed\.start, windowed\.end\)/.test(source)) {
    bad.push('renderer must map only the computed message slice');
  }
  if (!/windowed\.topSpacer > 0/.test(source) || !/windowed\.bottomSpacer > 0/.test(source)) {
    bad.push('renderer must mount both computed spacers');
  }
  if (!/forceMessageId=\{findOpen \?/.test(source) || !/forceIndex: forceIndex >= 0 \? forceIndex : null/.test(source)) {
    bad.push('find target must reach the helper forceIndex');
  }
  if (!/data-mid=\{m\.id\}/.test(source) || !/querySelector[\s\S]{0,80}data-mid/.test(source)) {
    bad.push('materialized find rows must retain their data-mid navigation hook');
  }
  if (/['"]msg-cv['"]/.test(source)) bad.push('retired msg-cv row tagging returned');
  return bad;
}

const real = await load(helperSource, 'real');
for (const issue of behaviorFailures(real)) failures.push(issue);
for (const issue of rendererFailures(chat)) failures.push(issue);
need(/const \[virtualize, setVirtualize\] = useState\(false\)/.test(chat)
    && /setVirtualize\(!!s\?\.virtualizeTranscript\)/.test(chat),
  'manual virtualize setting must remain an always-on override');
need(/label="Virtualize long transcripts"/.test(settings) && /virtualizeTranscript: v/.test(settings),
  'Settings must keep the override wired');

const helperMutations = [
  ['top spacer zeroed', /const topSpacer = start <= 0 \? 0 : offsets\[start\];/, 'const topSpacer = 0;'],
  ['measured map heights ignored', "return typeof v === 'number' && v > 0 ? v : estimate;", 'return estimate;'],
];
for (const [label, from, to] of helperMutations) {
  const mutant = helperSource.replace(from, to);
  if (mutant === helperSource) { failures.push('mutation anchor missing: ' + label); continue; }
  if (behaviorFailures(await load(mutant, label)).length) teeth++;
  else failures.push('mutation survived: ' + label);
}
const noForceHook = chat.replace('forceIndex: forceIndex >= 0 ? forceIndex : null,', 'forceIndex: null,');
if (noForceHook !== chat && rendererFailures(noForceHook).length) teeth++;
else failures.push('mutation survived or anchor missing: renderer drops find forceIndex');
const remountAll = chat.replace('messages.slice(windowed.start, windowed.end)', 'messages');
if (remountAll !== chat && rendererFailures(remountAll).length) teeth++;
else failures.push('mutation survived or anchor missing: renderer remounts all messages');

if (failures.length) {
  console.error('check-transcript-virtualize: FAIL');
  failures.forEach((failure) => console.error('  - ' + failure));
  process.exit(1);
}
console.log('check-transcript-virtualize: OK (variable heights, spacers, newest rows, find hook; ' + teeth + '/4 mutations bitten)');
