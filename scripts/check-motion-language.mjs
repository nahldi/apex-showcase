import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), 'utf8');
const paths = {
  core: 'src/components/motion/motionState.ts',
  css: 'src/components/motion/motion.css',
  ember: 'src/components/motion/EmberTransit.tsx',
  optic: 'src/components/motion/ThoughtCartography.tsx',
  proof: 'src/components/motion/ProofPress.tsx',
  lab: 'src/components/motion/MotionLab.tsx',
  live: 'src/components/motion/MotionPhaseLiveRegion.tsx',
  environment: 'src/components/motion/useMotionEnvironment.ts',
  index: 'src/components/motion/index.ts',
  chat: 'src/components/ChatPane.tsx',
  thinking: 'src/components/chat/ThinkingRow.tsx',
  workflow: 'src/components/WorkflowPanel.tsx',
  mission: 'src/components/MissionControlPanel.tsx',
};

function load() {
  return Object.fromEntries(Object.entries(paths).map(([key, path]) => [key, read(path)]));
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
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

export function motionContractFailures(s) {
  const failures = [];
  const need = (id, condition, message) => {
    if (!condition) failures.push(`${id}: ${message}`);
  };
  const optic = stripComments(s.optic);
  const css = stripComments(s.css);
  const ember = stripComments(s.ember);
  const proof = stripComments(s.proof);
  const lab = stripComments(s.lab);

  need('O-01',
    /motionPhaseFromWorkflow/.test(s.core)
      && /motionPhaseForMessage/.test(s.core)
      && /motionPhaseFromWorkflow/.test(s.workflow)
      && /motionPhaseFromWorkflow/.test(s.mission)
      && /motionPhaseForMessage/.test(s.chat),
    'every surface must consume the shared real-event phase adapters');

  need('O-02',
    /export function LiquidGlassStatus\s*\(/.test(optic)
      && /className=\{[^}]*liquid-glass-status/.test(optic)
      && (optic.match(/<span\b/g) || []).length === 1
      && !/<(?:svg|circle|path|g|defs)\b/.test(optic),
    'the lifecycle optic must be one childless span with no route or mesh DOM');

  const opticWithoutCompatibilityAlias = optic
    .replace(/export const ThoughtCartography\s*=\s*LiquidGlassStatus\s*;/, '')
    .replace(/LiquidGlassStatus/g, '');
  need('O-03',
    !/(motion-orb|cartography|particle|mesh|rim|core|radar|sweep|beam|route)/i.test(opticWithoutCompatibilityAlias),
    'the one-object component must not retain a rejected visual mechanic');

  need('O-04',
    /data-motion-phase=/.test(optic)
      && /data-motion-paused=/.test(optic)
      && /data-motion-static=/.test(optic)
      && /useMotionEnvironment/.test(optic)
      && /observe:\s*!staticFallback\s*&&\s*!phaseIsStatic/.test(optic),
    'the object must expose real phase, static, and pause state and observe only active instances');

  const rejectedCss = [
    ['radar', /\bradar\b/i],
    ['sweep', /\bsweep\b/i],
    ['conic gradient', /conic-gradient/i],
    ['orbit', /\borbit\b/i],
    ['route', /\broute\b/i],
    ['beam', /\bbeam\b/i],
    ['particle', /\bparticle/i],
    ['mesh', /\bmesh\b/i],
    ['rim', /\brim\b/i],
    ['core', /\bcore\b/i],
  ];
  need('O-05', rejectedCss.every(([, pattern]) => !pattern.test(css)),
    'desktop CSS must contain no radar, sweep, rim, beam, route, mesh, or second optic');

  const keyframes = [...css.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);
  need('O-06',
    keyframes.length === 1
      && keyframes[0] === 'liquid-glass-refraction'
      && !/\.liquid-glass-status::after\b/.test(css)
      && !/animation\s*:[^;]*(?:,|second-unrelated-motion)/.test(css),
    'the object may run only one bounded refraction animation and no second layer');

  const phases = ['idle', 'queued', 'thinking', 'tool', 'browser', 'streaming', 'compaction', 'steered', 'done', 'error', 'stopped'];
  need('O-07',
    phases.every((phase) => new RegExp(`data-motion-phase=["']${phase}["']`).test(css)),
    'every lifecycle phase must have an explicit liquid-glass state');

  need('O-08',
    /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(css)
      && /\.liquid-glass-status::before[\s\S]*?animation:\s*none\s*!important/.test(css)
      && /@media\s*\(forced-colors:\s*active\)/.test(css)
      && /CanvasText|ButtonText/.test(css),
    'reduced-motion and forced-colors must keep a polished static object');

  need('O-09',
    /\[data-motion-paused="true"\][\s\S]*?animation-play-state:\s*paused/.test(css)
      && /will-change:\s*auto/.test(exactRuleBody(s.css, '.liquid-glass-status::before'))
      && /data-motion-static="true"[^{}]*\{[^{}]*will-change:\s*auto/.test(css),
    'paused and settled instances must stop and release compositor hints');

  need('O-10',
    /var\(--(?:accent|success|warn|info|danger|text-|border|bg-)/.test(css)
      && !/(?:#(?:[0-9a-f]{3,8})\b|rgba?\s*\()/i.test(css),
    'the object must derive color from Apex tokens only');

  need('O-11',
    /useSyncExternalStore/.test(s.environment)
      && /sharedIntersectionObserver/.test(s.environment)
      && /unobserve\(node\)/.test(s.environment)
      && /stopObservingRef\.current\?\.\(\)/.test(s.environment),
    'the shared environment must unsubscribe each object on ref change and unmount');

  need('O-12',
    /export function EmberTransit\([^)]*\)[\s\S]*?return null;/.test(ember)
      && /EmberMiniature[\s\S]*?<LiquidGlassStatus\b/.test(ember)
      && !/<(?:svg|path|circle|g)\b/.test(ember)
      && !/(useEffect|setTimeout|setInterval|requestAnimationFrame|proof-press-relief|proof-press-datum)/.test(proof),
    'legacy wrappers must be inert or render the same single object; proof wrappers stay static');

  need('C-01',
    /data-motion-live-region/.test(s.live)
      && /aria-live="polite"/.test(s.live)
      && /aria-hidden="true"/.test(optic)
      && !/role="status"|aria-label=/.test(optic + proof),
    'visuals must be hidden behind one dedicated polite live region');

  need('C-02',
    /verified === true \|\| ok === true/.test(s.core)
      && /return 'partial'/.test(s.core)
      && /proofStateForOutcome/.test(s.workflow)
      && /proofStateForOutcome/.test(s.mission),
    'proof must preserve explicit outcomes and keep unknown output partial');

  need('C-03',
    /LiquidGlassStatus/.test(s.chat)
      && /LiquidGlassStatus/.test(s.workflow)
      && /LiquidGlassStatus/.test(s.mission)
      && /LiquidGlassStatus/.test(s.lab)
      && !/ThoughtCartography|LiquidGlassStatus/.test(s.thinking)
      && !/EmberMiniature/.test(s.chat + s.workflow + s.mission)
      && !/ProofPress/.test(s.lab),
    'chat, workflow, Mission Control, and Motion Lab must share one object without duplicates');

  need('C-04',
    /if \(!import\.meta\.env\.DEV\) return null/.test(lab)
      && /useState\(true\)/.test(lab)
      && /latestEvent/.test(lab)
      && /setPreviewing\(true\)/.test(lab)
      && /setPreviewing\(false\)/.test(lab),
    'Motion Lab must stay dev-only, paused by default, event-bound, and finite');

  need('C-05',
    /const timer = setInterval\(refresh, POLL_MS\)/.test(s.mission)
      && /clearInterval\(timer\)/.test(s.mission)
      && /offWorkflow\?\.\(\)/.test(s.mission)
      && /offRoster\?\.\(\)/.test(s.mission)
      && /cancelled = true/.test(s.mission)
      && /if \(cancelled\) return/.test(s.mission),
    'Mission Control must clear polling and both live-bus subscriptions, including async setup races');

  need('INTEGRATION',
    /LiquidGlassStatus/.test(s.index)
      && /MotionPhaseLiveRegion/.test(s.index)
      && /ProofPress/.test(s.index),
    'the motion barrel must expose the approved object, live region, and static proof wrapper');

  return failures;
}

const source = load();
assert.deepEqual(motionContractFailures(source), [], 'one-object liquid-glass motion contract');

const mutants = [
  ['shared adapter removal', 'core', 'motionPhaseFromWorkflow', 'phaseFromWorkflow'],
  ['stacked status DOM', 'optic', '/>', '><span /></span>'],
  ['radar regression', 'css', ':root {', '.rejected-radar { animation: radar-sweep 1s linear infinite; }\n:root {'],
  ['second keyframe', 'css', '@keyframes liquid-glass-refraction', '@keyframes second-unrelated-motion { from { opacity: 0; } to { opacity: 1; } }\n@keyframes liquid-glass-refraction'],
  ['reduced-motion removal', 'css', '@media (prefers-reduced-motion: reduce)', '@media (prefers-reduced-motion: no-preference)'],
  ['pause removal', 'css', 'animation-play-state: paused !important', 'animation-play-state: running !important'],
  ['observer cleanup removal', 'environment', 'getSharedIntersectionObserver()?.unobserve(node);', 'void node;'],
  ['poll cleanup removal', 'mission', 'return () => clearInterval(timer);', 'return () => undefined;'],
  ['workflow unsubscribe removal', 'mission', 'offWorkflow?.();', 'void offWorkflow;'],
  ['proof inference regression', 'core', 'verified === true || ok === true', 'Boolean(outcome.result)'],
  ['duplicate surface optic', 'thinking', 'return (', 'return (<><LiquidGlassStatus phase="thinking" />'],
  ['legacy transit return', 'ember', 'return null;', 'return <div className="beam-route" />;'],
  ['production lab leak', 'lab', 'if (!import.meta.env.DEV) return null', 'if (false) return null'],
  ['raw color regression', 'css', 'var(--accent)', '#ff6600'],
];

for (const [label, key, from, to] of mutants) {
  assert(source[key].includes(from), `${label}: mutation anchor missing`);
  const mutated = { ...source, [key]: source[key].replace(from, to) };
  assert(motionContractFailures(mutated).length > 0, `${label}: guard accepted negative mutant`);
}

console.log(`check-motion-language: PASS (12 object oracles + 5 integration contracts, ${mutants.length} negative mutants)`);
