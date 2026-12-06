#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fixtureArg = process.argv.find((arg) => arg.startsWith('--fixture='));
const fixture = fixtureArg ? fixtureArg.slice('--fixture='.length) : '';
const skipMutants = process.argv.includes('--skip-mutants');

const file = (relative) => readFileSync(path.join(root, relative), 'utf8');
const sources = {
  optic: file('src/components/motion/ThoughtCartography.tsx'),
  css: file('src/components/motion/motion.css'),
  ember: file('src/components/motion/EmberTransit.tsx'),
  proof: file('src/components/motion/ProofPress.tsx'),
  index: file('src/components/motion/index.ts'),
  chat: file('src/components/ChatPane.tsx'),
  thinking: file('src/components/chat/ThinkingRow.tsx'),
  workflow: file('src/components/WorkflowPanel.tsx'),
  mission: file('src/components/MissionControlPanel.tsx'),
  lab: file('src/components/motion/MotionLab.tsx'),
  mobileApp: file('mobile-portal/web/app.js'),
  mobileCss: file('mobile-portal/web/styles.css'),
  mobileHtml: file('mobile-portal/web/index.html'),
};

function inject(target, text) {
  sources[target] += '\n' + text + '\n';
}

switch (fixture) {
  case 'radar-sweep':
    inject('css', '.liquid-glass-status::after { animation: radar-sweep 1s linear infinite; }');
    break;
  case 'rotating-conic-rim':
    inject('css', '.liquid-glass-status { background: conic-gradient(red, blue); animation: rim-orbit 1s linear infinite; }');
    break;
  case 'animated-pill-border':
    inject('thinking', 'const animatedPillBorder = "apex-material-pill";');
    break;
  case 'stacked-status-dom':
    sources.optic = sources.optic.replace('/>', '><span className="liquid-core" /></span>');
    break;
  case 'route-beam':
    inject('ember', 'const rejectedBeam = <svg><path className="ember-route beam-route" /></svg>;');
    break;
  case 'composer-decoration':
    inject('chat', 'const rejectedComposer = "apex-metal-control composer-beam";');
    break;
  case 'composer-animation':
    inject('mobileCss', '.composer .comp-row { animation: composer-pulse 1s infinite; }');
    break;
  case 'composer-global-freeze':
    inject('mobileCss', '.composer, .composer * { animation: none !important; transition: none !important; }');
    break;
  case 'composer-functional-transition-missing':
    sources.mobileCss = sources.mobileCss.replace(
      'transition: border-color 150ms var(--ease), box-shadow 150ms var(--ease);',
      'transition: none;',
    );
    break;
  case 'nested-mobile-optic':
    inject('mobileCss', '.liquid-glass-status::after { content: ""; inset: 8%; border: 1px solid white; border-radius: 50%; }');
    break;
  case 'flat-glossy-bead':
    sources.mobileCss = sources.mobileCss
      .replace('border-radius: 46% 54% 51% 49% / 52% 47% 53% 48%;', 'border-radius: 50%;')
      .replace('mix-blend-mode: screen;', 'mix-blend-mode: normal;');
    break;
  case 'phase-semantics-divergence':
    sources.mobileCss = sources.mobileCss.replace('--liquid-glass-speed: 4.4s;', '--liquid-glass-speed: 2.1s;');
    break;
  case 'static-will-change':
    sources.mobileCss = sources.mobileCss.replace(
      'transform: translate3d(6%, -3%, 0) rotate(10deg) scale(1.01);\n  will-change: auto;\n}\n:root[data-motion-paused',
      'transform: translate3d(6%, -3%, 0) rotate(10deg) scale(1.01);\n  will-change: transform, opacity;\n}\n:root[data-motion-paused',
    );
    break;
  case 'static-observer':
    sources.mobileApp = sources.mobileApp.replace(
      'if (!isStatic) PHONE_MOTION_OBSERVER?.observe(status);',
      'PHONE_MOTION_OBSERVER?.observe(status);',
    );
    break;
  case 'aggregate-pulse':
    inject('mobileCss', '.tool-run.live .tool-run-ic { animation: optic-row-pulse 2s infinite; }');
    sources.mobileApp = sources.mobileApp.replace('aggregateStatus,', "el('span', { class: 'tool-run-ic' }, '⚙'),");
    break;
  case 'concurrent-motion':
    inject('css', '.liquid-glass-status::after { animation: second-unrelated-motion 2s infinite; }');
    break;
  case 'missing-reduced-motion':
    sources.css = sources.css.replace('@media (prefers-reduced-motion: reduce)', '@media (prefers-reduced-motion: no-preference)');
    break;
  case 'missing-forced-colors':
    sources.css = sources.css.replace('@media (forced-colors: active)', '@media (forced-colors: none)');
    break;
  case 'missing-pause':
    sources.optic = sources.optic.replace('data-motion-paused', 'data-motion-running');
    break;
  case 'mobile-divergence':
    sources.mobileApp = sources.mobileApp.replaceAll('liquid-glass-status', 'legacy-status-object');
    break;
  default:
    break;
}

let failures = 0;
function need(condition, message) {
  if (condition) return;
  failures += 1;
  console.error('  - ' + message);
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function between(source, start, end, label) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  need(a >= 0 && b > a, label + ' markers missing');
  return a >= 0 && b > a ? source.slice(a, b) : '';
}

function cssRulesFor(source, selectorNeedle) {
  const clean = stripComments(source);
  const rules = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleRe.exec(clean))) {
    if (match[1].includes(selectorNeedle)) rules.push(match[1] + '{' + match[2] + '}');
  }
  return rules.join('\n');
}

function exactRuleBody(source, selector) {
  const clean = stripComments(source);
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleRe.exec(clean))) {
    if (match[1].trim() === selector) return match[2];
  }
  return '';
}

function phaseSemantics(source, phase) {
  const clean = stripComments(source);
  const values = { tone: 'var(--accent)', speed: 5.8, energy: 0.72 };
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleRe.exec(clean))) {
    const selector = match[1].trim();
    const isBase = selector === '.liquid-glass-status';
    const isPhase = selector.includes('[data-motion-phase="' + phase + '"]')
      || selector.includes("[data-motion-phase='" + phase + "']");
    if (!isBase && !isPhase) continue;
    const body = match[2];
    const tone = body.match(/--liquid-glass-tone:\s*([^;]+);/)?.[1]?.trim();
    const speed = body.match(/--liquid-glass-speed:\s*([\d.]+)s;/)?.[1];
    const energy = body.match(/--liquid-glass-energy:\s*([\d.]+);/)?.[1];
    if (tone) values.tone = tone;
    if (speed) values.speed = Number(speed);
    if (energy) values.energy = Number(energy);
  }
  return values;
}

const opticCode = stripComments(sources.optic);
const cssCode = stripComments(sources.css);
const emberCode = stripComments(sources.ember);
const proofCode = stripComments(sources.proof);
const mobileCode = stripComments(sources.mobileApp);
const mobileCssCode = stripComments(sources.mobileCss);

need(/export function LiquidGlassStatus\s*\(/.test(opticCode),
  'desktop must export LiquidGlassStatus');
need(/className=\{[^}]*liquid-glass-status/.test(opticCode),
  'desktop optic must use the shared liquid-glass-status class');
need(!/<(?:svg|circle|path|g|defs)\b/.test(opticCode),
  'desktop optic must not render SVG/mesh/route geometry');
need((opticCode.match(/<span\b/g) || []).length === 1,
  'desktop optic must render exactly one DOM element');
need(!/(motion-orb|cartography|particle|mesh|rim|core|radar|sweep|beam|route)/i.test(
  opticCode.replace(/ThoughtCartography/g, '').replace(/LiquidGlassStatus/g, '')),
  'desktop optic still contains a rejected visual mechanic');
need(/data-motion-paused=/.test(opticCode) && /data-motion-static=/.test(opticCode),
  'desktop optic must expose pause and static state');
need(/useMotionEnvironment/.test(opticCode)
  && /observe:\s*!staticFallback\s*&&\s*!phaseIsStatic/.test(opticCode),
  'desktop optic must pause active objects without observing settled/static history');

need(/\.liquid-glass-status\b/.test(cssCode),
  'desktop liquid-glass CSS is missing');
for (const rejected of [
  ['radar', /\bradar\b/i],
  ['sweep', /\bsweep\b/i],
  ['conic gradient', /conic-gradient/i],
  ['rotating orbit', /\borbit\b/i],
  ['route', /\broute\b/i],
  ['beam', /\bbeam\b/i],
  ['particles', /\bparticle/i],
  ['mesh', /\bmesh\b/i],
  ['stacked rim', /\brim\b/i],
  ['stacked core', /\bcore\b/i],
]) {
  need(!rejected[1].test(cssCode), 'desktop CSS contains rejected ' + rejected[0] + ' mechanics');
}
const desktopKeyframes = [...cssCode.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);
need(desktopKeyframes.length === 1 && desktopKeyframes[0] === 'liquid-glass-refraction',
  'desktop status may have only the liquid-glass-refraction keyframe');
need(!/animation\s*:[^;]*(,|second-unrelated-motion)/.test(cssCode),
  'desktop status must not run concurrent unrelated animations');
need(/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(cssCode)
  && /\.liquid-glass-status::before[\s\S]*?animation:\s*none\s*!important/.test(cssCode),
  'desktop reduced-motion must keep a polished static object');
need(/@media\s*\(forced-colors:\s*active\)/.test(cssCode)
  && /CanvasText|ButtonText/.test(cssCode),
  'desktop forced-colors fallback is missing');
need(/\[data-motion-paused="true"\][\s\S]*?animation-play-state:\s*paused/.test(cssCode),
  'desktop paused/offscreen state must stop the animation');
const desktopBaseBefore = exactRuleBody(sources.css, '.liquid-glass-status::before');
need(/will-change:\s*auto/.test(desktopBaseBefore)
  && /mix-blend-mode:\s*screen/.test(desktopBaseBefore),
  'desktop glass must default to an unpromoted asymmetric caustic layer');
need(/border-radius:\s*\d+%\s+\d+%[\s\S]*?\//.test(exactRuleBody(sources.css, '.liquid-glass-status')),
  'desktop glass silhouette must keep asymmetric edge refraction');
need(/data-motion-static="true"[^{}]*\{[^{}]*will-change:\s*auto/.test(cssCode),
  'desktop static state must release compositor hints');
need(/data-motion-paused="true"[^{}]*\{[^{}]*will-change:\s*auto/.test(cssCode),
  'desktop paused state must release compositor hints');

need(!/(<svg|<path|ember-route|ember-packet|beam-route)/i.test(emberCode),
  'legacy Ember route/beam rendering must be removed');
need(!/(useEffect|setTimeout|proof-press-relief|proof-press-datum)/.test(proofCode),
  'proof wrappers must be static and decoration-free');
need(/LiquidGlassStatus/.test(sources.index),
  'motion barrel must export LiquidGlassStatus');

need(!/(EmberTransit|useEmberOwner|apex-material-pill|apex-metal-control|composer-beam)/.test(sources.chat),
  'ChatPane still mounts a rejected route, animated pill, or composer mechanic');
need(/<LiquidGlassStatus\b/.test(sources.chat),
  'ChatPane must render the shared liquid-glass optic');
need(!/ThoughtCartography|LiquidGlassStatus/.test(sources.thinking),
  'ThinkingRow must not mount a second optic inside the same status row');
need(!/apex-material-pill/.test(sources.thinking),
  'ThinkingRow pill border must be static');
for (const [name, source] of [
  ['WorkflowPanel', sources.workflow],
  ['MissionControlPanel', sources.mission],
  ['MotionLab', sources.lab],
]) {
  need(/LiquidGlassStatus/.test(source), name + ' must use the shared liquid-glass optic');
  need(!/EmberMiniature/.test(source), name + ' still mounts a duplicate miniature optic');
}
need(!/ProofPress/.test(sources.lab),
  'MotionLab must preview one status object, not concurrent proof objects');

need(/function liquidGlassStatus\s*\(/.test(mobileCode),
  'PWA must define liquidGlassStatus');
need(!/function\s+(?:thinkingLens|motionMark)\s*\(/.test(mobileCode),
  'PWA must remove legacy optic constructors');
need(/function chatStateMark[\s\S]*?return liquidGlassStatus\(/.test(mobileCode),
  'PWA chat rows must delegate to the shared liquid object');
need(!/(presence-halo|presence-ring|presence-orb|presence-liquid|presence-sheen|presence-core|working-dots|class:\s*'wd')/.test(mobileCode),
  'PWA DOM still builds stacked presence/dot objects');
need(/liquidGlassStatus\(phase,\s*'hero'/.test(mobileCode),
  'PWA home must use the shared hero-size liquid object');
need(/liquid-glass-status/.test(sources.mobileHtml),
  'PWA boot state must use the shared single object');

for (const rejected of [
  ['legacy motion mark', /\.motion-mark\b/],
  ['legacy thinking lens', /\.thinking-lens\b/],
  ['stacked presence ring', /\.presence-ring\b/],
  ['stacked presence orb', /\.presence-orb\b/],
  ['stacked liquid layer', /\.presence-liquid\b/],
  ['stacked core', /\.presence-core\b/],
  ['rotating material rim', /material-ring-orbit/],
  ['rotating metal rim', /metal-rim-orbit/],
  ['beam orbit', /optic-beam-orbit/],
  ['phone transit route', /phone-ember-transit/],
  ['working dots', /\.working-dots\b/],
]) {
  need(!rejected[1].test(mobileCssCode), 'PWA CSS contains rejected ' + rejected[0]);
}
need(/\.liquid-glass-status\b/.test(mobileCssCode),
  'PWA liquid-glass CSS is missing');
const mobileStatusBlock = between(
  sources.mobileCss,
  '/* P3 LIQUID GLASS STATUS: BEGIN */',
  '/* P3 LIQUID GLASS STATUS: END */',
  'PWA liquid status block',
);
need(!/(conic-gradient|\bradar\b|\bsweep\b|\borbit\b|\bbeam\b|\broute\b|\bparticle\b|\bmesh\b)/i.test(stripComments(mobileStatusBlock)),
  'PWA liquid status block contains a rejected mechanic');
const mobileKeyframes = [...stripComments(mobileStatusBlock).matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);
need(mobileKeyframes.length === 1 && mobileKeyframes[0] === 'liquid-glass-refraction',
  'PWA status may have only the liquid-glass-refraction keyframe');
need(/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(mobileStatusBlock)
  && /animation:\s*none\s*!important/.test(mobileStatusBlock),
  'PWA reduced-motion fallback is missing');
need(/@media\s*\(forced-colors:\s*active\)/.test(mobileStatusBlock),
  'PWA forced-colors fallback is missing');
need(/\[data-motion-paused='true'\][\s\S]*?animation-play-state:\s*paused/.test(mobileStatusBlock),
  'PWA offscreen/hidden status must pause');
need(!/\.liquid-glass-status::after\b/.test(stripComments(sources.mobileCss)),
  'PWA status must not draw a nested second optic');
const mobileBase = exactRuleBody(mobileStatusBlock, '.liquid-glass-status');
const mobileBaseBefore = exactRuleBody(mobileStatusBlock, '.liquid-glass-status::before');
need(/border-radius:\s*\d+%\s+\d+%[\s\S]*?\//.test(mobileBase)
  && /mix-blend-mode:\s*screen/.test(mobileBaseBefore)
  && /radial-gradient[\s\S]*radial-gradient[\s\S]*linear-gradient/.test(mobileBaseBefore),
  'PWA glass must use one translucent asymmetric caustic silhouette');
need(/will-change:\s*auto/.test(mobileBaseBefore),
  'PWA glass must not promote static history by default');
need(/data-motion-static='true'[^{}]*\{[^{}]*will-change:\s*auto/.test(stripComments(mobileStatusBlock)),
  'PWA static state must release compositor hints');
need(/data-motion-paused='true'[^{}]*\{[^{}]*will-change:\s*auto/.test(stripComments(mobileStatusBlock)),
  'PWA paused state must release compositor hints');
for (const phase of ['idle', 'queued', 'thinking', 'tool', 'browser', 'streaming', 'compaction', 'steered', 'done', 'error', 'stopped']) {
  need(JSON.stringify(phaseSemantics(sources.css, phase)) === JSON.stringify(phaseSemantics(mobileStatusBlock, phase)),
    'desktop/PWA phase semantics diverge for ' + phase);
}

const toolRunBlock = between(sources.mobileApp, 'function toolRun', 'function toolRow', 'PWA tool cluster');
const toolRunRules = cssRulesFor(sources.mobileCss, '.tool-run');
need(/aggregateStatus\s*=\s*liquidGlassStatus\(/.test(toolRunBlock)
  && /data-motion-static[\s\S]*?expanded/.test(toolRunBlock),
  'live tool aggregate must use the shared object and settle while expanded');
need(!/tool-run-ic|optic-row-pulse|\bshimmer\b/.test(toolRunBlock + '\n' + toolRunRules),
  'tool aggregate retains a competing pulse/shimmer language');

const composerRules = cssRulesFor(sources.mobileCss, '.comp');
need(!/animation\s*:(?!\s*none\b)/.test(composerRules),
  'PWA composer contains a running animation');
need(!/\.composer\s*,\s*\.composer\s+\*/.test(stripComments(sources.mobileCss))
  && !/\.composer\s+\*\s*\{[^}]*transition:\s*none/.test(stripComments(sources.mobileCss)),
  'PWA composer must not globally freeze functional descendant transitions');
need(/\.composer \.comp-row\s*\{[^}]*transition:[^}]*border-color[^}]*box-shadow/.test(stripComments(mobileStatusBlock))
  && /\.composer \.comp-send\s*\{[^}]*transition:[^}]*background-color[^}]*transform/.test(stripComments(mobileStatusBlock)),
  'PWA composer must preserve restrained focus and press transitions');
need(!/transition\s*:\s*all\b/.test(composerRules),
  'PWA composer transitions must name only functional properties');
need(!/(::before|::after)[^{]*\{[^}]*animation\s*:(?!\s*none\b)/i.test(composerRules),
  'PWA composer contains decorative pseudo motion');

try {
  const phaseDecl = sources.mobileApp.match(/const MOTION_PHASES\s*=\s*\[[^\]]+\];/)?.[0] || '';
  const helper = between(
    sources.mobileApp,
    'function liquidGlassStatus',
    'function phoneMotionPhase',
    'PWA status runtime helper',
  );
  const context = {
    IntersectionObserver: function IntersectionObserver() {},
    observed: [],
  };
  context.globalThis = context;
  vm.createContext(context);
  const runtimeSource = [
    phaseDecl,
    'const PHONE_MOTION_OBSERVER = { observe(node) { globalThis.observed.push(node); } };',
    'function el(tag, attrs = {}, ...children) { return { tag, attrs, children }; }',
    helper,
    "globalThis.hero = liquidGlassStatus('thinking', 'hero', false);",
    "globalThis.micro = chatStateMark('done');",
    "globalThis.staticThinking = liquidGlassStatus('thinking', 'compact', true);",
  ].join('\n');
  new vm.Script(runtimeSource).runInContext(context);
  need(context.hero?.tag === 'span' && context.hero?.children?.length === 0,
    'PWA runtime hero must be one childless span');
  need(context.micro?.tag === 'span' && context.micro?.children?.length === 0,
    'PWA runtime chat state must be one childless span');
  need(String(context.hero?.attrs?.class || '').includes('liquid-glass-status')
    && context.hero?.attrs?.['data-motion-phase'] === 'thinking',
    'PWA runtime hero lost shared class/phase state');
  need(context.observed.length === 1 && context.observed[0] === context.hero,
    'PWA runtime must observe only active objects, never settled/static fallbacks');
  need(context.staticThinking?.attrs?.['data-motion-static'] === 'true',
    'PWA runtime explicit static fallback lost its static semantics');
} catch (error) {
  need(false, 'PWA runtime helper failed: ' + (error instanceof Error ? error.message : String(error)));
}

const mutants = [
  'radar-sweep',
  'rotating-conic-rim',
  'animated-pill-border',
  'stacked-status-dom',
  'route-beam',
  'composer-decoration',
  'composer-animation',
  'composer-global-freeze',
  'composer-functional-transition-missing',
  'nested-mobile-optic',
  'flat-glossy-bead',
  'phase-semantics-divergence',
  'static-will-change',
  'static-observer',
  'aggregate-pulse',
  'concurrent-motion',
  'missing-reduced-motion',
  'missing-forced-colors',
  'missing-pause',
  'mobile-divergence',
];

if (!fixture && !skipMutants && failures === 0) {
  let killed = 0;
  for (const mutant of mutants) {
    const result = spawnSync(process.execPath, [
      fileURLToPath(import.meta.url),
      '--fixture=' + mutant,
      '--skip-mutants',
    ], {
      cwd: root,
      encoding: 'utf8',
      timeout: 20_000,
      windowsHide: true,
    });
    if (result.status !== 0) killed += 1;
    else {
      failures += 1;
      console.error('  - removal mutant survived: ' + mutant);
    }
  }
  need(killed === mutants.length,
    'removal mutants killed ' + killed + '/' + mutants.length);
}

if (failures) {
  console.error('check-liquid-glass-motion: FAIL (' + failures + ')' + (fixture ? ' fixture=' + fixture : ''));
  process.exit(1);
}

console.log('check-liquid-glass-motion: PASS (desktop/PWA source + runtime; mutants '
  + mutants.length + '/' + mutants.length + ' killed)');
