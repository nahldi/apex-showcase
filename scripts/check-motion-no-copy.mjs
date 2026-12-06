import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), 'utf8');
const stripComments = (source) => source
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|[^:])\/\/.*$/gm, '$1');

const motionFiles = readdirSync(join(root, 'src/components/motion'))
  .filter((name) => /\.(?:ts|tsx|css)$/.test(name))
  .sort();
const desktopPaths = [
  ...motionFiles.map((name) => `src/components/motion/${name}`),
  'src/components/ChatPane.tsx',
  'src/components/WorkflowPanel.tsx',
  'src/components/chat/ThinkingRow.tsx',
  'src/components/MissionControlPanel.tsx',
];
const portalPaths = ['mobile-portal/web/app.js', 'mobile-portal/web/styles.css', 'mobile-portal/web/index.html'];
const lanPaths = ['electron/mobileServer.ts'];

const copiedLanguage = [
  /jakubantalik/i,
  /orbs?\.jakub/i,
  /beam\.jakub/i,
  /metal\.jakub/i,
  /rainbow/i,
  /point\s*(?:cloud|shell)/i,
  /particle\s*(?:swarm|cloud)/i,
  /liquid[-\s]?metal/i,
  /reflection\s*(?:canvas|capture|layer)/i,
  /(?:silver|gold|chromatic)\s+preset/i,
];

const rejectedMechanics = [
  /\bradar\b/i,
  /\bsweep\b/i,
  /conic-gradient/i,
  /\borbit\b/i,
  /\broute\b/i,
  /\bbeam\b/i,
  /\bparticle/i,
  /\bmesh\b/i,
  /\brim\b/i,
  /\bcore\b/i,
];

function between(source, start, end, label) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, `${label} markers missing`);
  return source.slice(a, b);
}

export function boundaryFailures(sources) {
  const failures = [];
  for (const [surface, source] of Object.entries(sources)) {
    for (const re of copiedLanguage) {
      if (re.test(source)) failures.push(`${surface}: copied language ${re}`);
    }
  }
  for (const surface of ['desktopObject', 'portalObject']) {
    const source = stripComments(sources[surface] || '');
    for (const re of rejectedMechanics) {
      if (re.test(source)) failures.push(`${surface}: rejected mechanic ${re}`);
    }
  }
  return failures;
}

const portalApp = read('mobile-portal/web/app.js');
const portalCss = read('mobile-portal/web/styles.css');
const portalHtml = read('mobile-portal/web/index.html');
const lan = read('electron/mobileServer.ts');
const optic = read('src/components/motion/ThoughtCartography.tsx');
const motionCss = read('src/components/motion/motion.css');
const ember = read('src/components/motion/EmberTransit.tsx');
const proof = read('src/components/motion/ProofPress.tsx');
const lab = read('src/components/motion/MotionLab.tsx');
const chat = read('src/components/ChatPane.tsx');
const thinking = read('src/components/chat/ThinkingRow.tsx');
const workflow = read('src/components/WorkflowPanel.tsx');
const mission = read('src/components/MissionControlPanel.tsx');

const portalStatusBlock = between(
  portalCss,
  '/* P3 LIQUID GLASS STATUS: BEGIN */',
  '/* P3 LIQUID GLASS STATUS: END */',
  'PWA liquid status block',
);
const portalRuntime = between(
  portalApp,
  'const MOTION_PHASES',
  'function phoneMotionPhase',
  'PWA liquid status runtime',
);
const lanMotion = between(
  lan,
  'var MOTION_PHASES',
  '/* ---- slash-command registry',
  'LAN lifecycle runtime',
);

const desktopObject = [
  stripComments(optic)
    .replace(/export const ThoughtCartography\s*=\s*LiquidGlassStatus\s*;/, '')
    .replace(/LiquidGlassStatus/g, ''),
  stripComments(motionCss),
  stripComments(ember).replace(/EmberMiniature|EmberTransit|LegacyTransitProps/g, ''),
  stripComments(proof),
  stripComments(lab).replace(/LiquidGlassStatus/g, ''),
].join('\n');
const portalObject = stripComments(portalStatusBlock);
const sources = {
  desktopObject,
  portalObject,
  desktopBoundary: desktopPaths.map((path) => stripComments(read(path))).join('\n'),
  portalBoundary: stripComments(portalApp + '\n' + portalCss + '\n' + portalHtml),
  lanBoundary: stripComments(lanMotion),
};

assert.deepEqual(boundaryFailures(sources), [], 'no-copy and one-object boundary');

const localMotionSource = motionFiles.map((name) => read(`src/components/motion/${name}`)).join('\n');
assert(!/https?:\/\//.test(localMotionSource), 'motion implementation must not import remote code/assets');
const packageImports = [...localMotionSource.matchAll(/from\s+['"]([^.'"][^'"]*)['"]/g)]
  .map((match) => match[1]);
const allowedExisting = new Set(['react', 'react-dom', 'lucide-react']);
assert(
  packageImports.every((name) => allowedExisting.has(name)),
  `motion implementation added a runtime package: ${packageImports.filter((name) => !allowedExisting.has(name)).join(', ')}`,
);

const opticCode = stripComments(optic);
assert.equal((opticCode.match(/<span\b/g) || []).length, 1, 'desktop status must stay one DOM object');
assert(!/<(?:svg|circle|path|g|defs)\b/.test(opticCode), 'desktop status must not add SVG geometry');
assert(!/\.liquid-glass-status::after\b/.test(stripComments(motionCss)), 'desktop status must not add a second optic layer');
assert(!/\.liquid-glass-status::after\b/.test(portalObject), 'PWA status must not add a second optic layer');
assert(/function liquidGlassStatus\s*\(/.test(portalRuntime), 'PWA must use the shared liquidGlassStatus constructor');
assert(/return liquidGlassStatus\(/.test(portalApp.slice(portalApp.indexOf('function chatStateMark'), portalApp.indexOf('function phoneMotionPhase'))),
  'PWA chat state must delegate to the one-object constructor');
assert(!/function\s+(?:motionMark|thinkingLens)\s*\(/.test(portalApp),
  'PWA must not revive legacy motionMark or thinkingLens constructors');
assert(/LiquidGlassStatus/.test(chat + workflow + mission + lab), 'desktop surfaces must import the shared object');
assert(!/ThoughtCartography|LiquidGlassStatus/.test(thinking), 'ThinkingRow must not mount a duplicate optic');
assert(!/(<svg|<path|ember-route|beam-route)/i.test(stripComments(ember)), 'legacy transit wrapper must remain geometry-free');
assert(!/(useEffect|setTimeout|setInterval|requestAnimationFrame)/.test(stripComments(proof)),
  'proof wrapper must remain static and timer-free');

for (const surface of Object.keys(sources)) {
  const mutated = { ...sources, [surface]: `${sources[surface]}\nconst copied = "conic-gradient(rainbow chromatic preset)";` };
  assert(
    boundaryFailures(mutated).some((failure) => failure.startsWith(`${surface}:`)),
    `${surface} no-copy negative mutant escaped`,
  );
}
for (const surface of ['desktopObject', 'portalObject']) {
  const mutated = { ...sources, [surface]: `${sources[surface]}\n.rejected { animation: radar-sweep 1s linear infinite; }` };
  assert(
    boundaryFailures(mutated).some((failure) => failure.startsWith(`${surface}:`)),
    `${surface} one-object negative mutant escaped`,
  );
}

console.log(`check-motion-no-copy: PASS (${desktopPaths.length + portalPaths.length + lanPaths.length} files, 5 boundary + 2 object mutants)`);
