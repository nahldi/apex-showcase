import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const chat = fs.readFileSync(path.join(root, 'src/components/ChatPane.tsx'), 'utf8');
const source = fs.readFileSync(path.join(root, 'src/lib/transcriptWindow.ts'), 'utf8');
const entry = path.join(root, 'src/lib/transcriptWindow.ts');
const outDir = path.join(root, '.apex-artifacts', 'check-perf-200msg');
fs.mkdirSync(outDir, { recursive: true });
const failures = [];
let teeth = 0;
const check = (value, label) => { if (!value) failures.push(label); };

async function load(label, contents = source) {
  const outfile = path.join(outDir, label + '.mjs');
  await build({
    entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'source', setup(api) {
      api.onLoad({ filter: /transcriptWindow\.ts$/ }, () => ({ contents, loader: 'ts', resolveDir: path.dirname(entry) }));
    } }],
  });
  return import(pathToFileURL(outfile).href + '?v=' + Date.now() + Math.random());
}

function rendererContractIssues(contents) {
  const issues = [];
  const check = (value, label) => { if (!value) issues.push(label); };
  check(/followLatest: boolean;/.test(contents) && /followLatest=\{followLatest\}/.test(contents),
    'bottom-follow state reaches the memoized MessageList explicitly');
  check(/const forceIndex = forceMessageId\s*\?\s*ids\.indexOf\(forceMessageId\)\s*:\s*followLatest && ids\.length > 0\s*\?\s*ids\.length - 1\s*:\s*-1;/.test(contents),
    'latest is forced only while bottom-following; scrolled-up history stays viewport-derived');
  check(/if \(dist <= 8\) updateBottomFollow\(true\);\s*else if \(top < lastTopRef\.current - 1\) updateBottomFollow\(false\);/.test(contents),
    'physical bottom state wins over programmatic scrollTop decreases during virtual reflow');
  return issues;
}

function exercise(mod) {
  const issues = [];
  const check = (value, label) => { if (!value) issues.push(label); };
  const ids = Array.from({ length: 225 }, (_, i) => 'm' + i);
  const heights = new Map(ids.map((id, i) => [id, 48 + (i % 9) * 37]));
  const middle = mod.computeTranscriptWindow({
    ids, heights, scrollTop: 18_000, viewportHeight: 900,
  });
  check(middle.mounted > 0 && middle.mounted <= 64, '225-message viewport mounts at most 64 rows');
  const pathological = mod.computeTranscriptWindow({ ids, heights, scrollTop: 0, viewportHeight: 100_000 });
  check(pathological.mounted <= 64, 'hard cap survives a pathological viewport');
  check(middle.start > 0 && middle.end < ids.length, 'middle viewport unmounts both historical sides');
  check(middle.topSpacer > 0 && middle.bottomSpacer > 0, 'variable-height spacers preserve scroll extent');
  const forced = mod.computeTranscriptWindow({
    ids, heights, scrollTop: 18_000, viewportHeight: 900, forceIndex: 3,
  });
  check(forced.start <= 3 && forced.end > 3 && forced.mounted <= 64, 'offscreen find target materializes without remounting history');
  const tailForced = mod.computeTranscriptWindow({
    ids, heights, scrollTop: 18_000, viewportHeight: 900, forceIndex: ids.length - 1,
  });
  check(tailForced.end === ids.length && tailForced.mounted <= 64,
    'bottom-follow tail materializes newest row without escaping the cap');
  check(middle.end < ids.length,
    'unforced scrolled-up viewport preserves its historical window');
  check(mod.scrollJumpCompensation(100, 50, 90, 500) === 40, 'height changes above viewport preserve visual anchor');
  return issues;
}

const real = await load('real');
for (const issue of exercise(real)) failures.push(issue);
for (const issue of rendererContractIssues(chat)) failures.push(issue);
check(/const MessageList = memo\(function MessageList/.test(chat), 'MessageList stays memoized');
check(/createComposerController\(\)/.test(chat), 'composer value stays outside ChatPane React state');
check(/messages\.slice\(windowed\.start, windowed\.end\)/.test(chat), 'renderer slices to the computed window');
check(/data-transcript-mounted=\{visibleMessages\.length\}/.test(chat), 'live DOM exposes mounted-row count');
check(/forceMessageId=\{findOpen/.test(chat), 'find can materialize an offscreen row');
check(/ResizeObserver/.test(chat) && /heightsRef/.test(chat), 'variable row heights are measured');

const mutants = [
  ['remove hard cap', '  if (end - start > maxMounted) {', '  if (false) {'],
  ['remove force jump', "  if (typeof force === 'number' && force >= 0 && force < ids.length) {", '  if (false) {'],
];
for (const [label, from, to] of mutants) {
  const mutated = source.replace(from, to);
  if (mutated === source) {
    failures.push('mutation anchor missing: ' + label);
    continue;
  }
  const issues = exercise(await load('mut-' + label.replaceAll(' ', '-'), mutated));
  if (issues.length > 0) teeth++;
  else failures.push('mutation escaped: ' + label);
}

const rendererMutants = [
  ['disable bottom-follow tail', 'followLatest && ids.length > 0', 'false && ids.length > 0'],
  ['force tail while scrolled up', 'followLatest && ids.length > 0', 'ids.length > 0'],
  ['misclassify bottom reflow as user scroll', 'if (dist <= 8) updateBottomFollow(true);\n      else if (top < lastTopRef.current - 1) updateBottomFollow(false);', 'if (top < lastTopRef.current - 1) updateBottomFollow(false);\n      else if (dist <= 8) updateBottomFollow(true);'],
];
for (const [label, from, to] of rendererMutants) {
  const mutated = chat.replace(from, to);
  if (mutated === chat) failures.push('mutation anchor missing: ' + label);
  else if (rendererContractIssues(mutated).length > 0) teeth++;
  else failures.push('mutation escaped: ' + label);
}

const unsliced = chat.replace('messages.slice(windowed.start, windowed.end)', 'messages');
if (unsliced === chat) failures.push('mutation anchor missing: remove transcript slice');
else if (!/messages\.slice\(windowed\.start, windowed\.end\)/.test(unsliced)) teeth++;
else failures.push('mutation escaped: remove transcript slice');

if (failures.length) {
  console.error('check-perf-200msg FAIL:');
  failures.forEach((failure) => console.error('  ' + failure));
  process.exit(1);
}
console.log('check-perf-200msg OK (225 messages, <=64 mounted, ' + teeth + '/6 mutations bitten)');
