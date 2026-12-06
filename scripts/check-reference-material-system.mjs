import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const read = (path) => readFileSync(join(root, path), 'utf8');
const paths = {
  optic: 'src/components/motion/ThoughtCartography.tsx',
  phases: 'src/components/motion/motionState.ts',
  desktopCss: 'src/components/motion/motion.css',
  motionIndex: 'src/components/motion/index.ts',
  liveRegion: 'src/components/motion/MotionPhaseLiveRegion.tsx',
  thinking: 'src/components/chat/ThinkingRow.tsx',
  chat: 'src/components/ChatPane.tsx',
  workflow: 'src/components/WorkflowPanel.tsx',
  mission: 'src/components/MissionControlPanel.tsx',
  lab: 'src/components/motion/MotionLab.tsx',
  mobileApp: 'mobile-portal/web/app.js',
  mobileCss: 'mobile-portal/web/styles.css',
  mobileHtml: 'mobile-portal/web/index.html',
};
const source = Object.fromEntries(Object.entries(paths).map(([key, path]) => [key, read(path)]));

const EXPECTED_PHASES = [
  'idle',
  'queued',
  'thinking',
  'tool',
  'browser',
  'streaming',
  'compaction',
  'steered',
  'done',
  'error',
  'stopped',
];

function stripComments(value) {
  return value
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function between(value, start, end) {
  const from = value.indexOf(start);
  const to = value.indexOf(end, from + start.length);
  return from >= 0 && to > from ? value.slice(from, to) : '';
}

function cssRulesFor(value, selectorNeedle) {
  const rules = [];
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleRe.exec(stripComments(value)))) {
    if (match[1].includes(selectorNeedle)) rules.push(match[1] + '{' + match[2] + '}');
  }
  return rules.join('\n');
}

function phaseList(value, declaration) {
  const match = value.match(declaration);
  return match ? [...match[1].matchAll(/['"]([^'"]+)['"]/g)].map((item) => item[1]) : [];
}

function phaseSemantics(value, phase) {
  const result = { tone: 'var(--accent)', speed: 5.8, energy: 0.72 };
  const ruleRe = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = ruleRe.exec(stripComments(value)))) {
    const selector = match[1].trim();
    const base = selector === '.liquid-glass-status';
    const phased = selector.includes('[data-motion-phase="' + phase + '"]')
      || selector.includes("[data-motion-phase='" + phase + "']");
    if (!base && !phased) continue;
    const body = match[2];
    const tone = body.match(/--liquid-glass-tone:\s*([^;]+);/)?.[1]?.trim();
    const speed = body.match(/--liquid-glass-speed:\s*([\d.]+)s;/)?.[1];
    const energy = body.match(/--liquid-glass-energy:\s*([\d.]+);/)?.[1];
    if (tone) result.tone = tone;
    if (speed) result.speed = Number(speed);
    if (energy) result.energy = Number(energy);
  }
  return result;
}

export function referenceMaterialFailures(s) {
  const failures = [];
  const need = (id, ok, message) => {
    if (!ok) failures.push(id + ': ' + message);
  };

  const optic = stripComments(s.optic);
  const desktopCss = stripComments(s.desktopCss);
  const mobileStatus = between(
    s.mobileCss,
    '/* P3 LIQUID GLASS STATUS: BEGIN */',
    '/* P3 LIQUID GLASS STATUS: END */',
  );
  const mobileStatusCode = stripComments(mobileStatus);
  const mobileHelper = between(s.mobileApp, 'function liquidGlassStatus', 'function chatStateMark');
  const mobileAnnouncement = between(s.mobileApp, 'function announceMotionPhase', 'function syncMotionVisibility');
  const desktopComposer = between(s.chat, 'function ChatPaneShell', 'export function ChatPane');
  const mobileComposer = between(s.mobileApp, 'function composerNode', 'function quickChipsNode');

  need(
    'RM-01',
    /export function LiquidGlassStatus\s*\(/.test(optic)
      && /className=\{[^}]*liquid-glass-status/.test(optic)
      && (optic.match(/<span\b/g) || []).length === 1
      && !/<(?:svg|circle|path|g|defs)\b/.test(optic),
    'desktop status must be one childless liquid-glass span',
  );

  need(
    'RM-02',
    /function liquidGlassStatus\s*\(/.test(mobileHelper)
      && /const status = el\('span',\s*\{[\s\S]*?'data-motion-phase': safe[\s\S]*?\}\);/.test(mobileHelper)
      && !/(appendChild|innerHTML|insertAdjacentHTML)/.test(mobileHelper)
      && /liquid-glass-status/.test(s.mobileHtml),
    'mobile status and boot state must use one childless liquid-glass span',
  );

  const rejectedMechanic = /\b(?:radar|sweep|beam|route|particle|mesh|orbit|rim-orbit|rotating-rim)\b|conic-gradient/i;
  need(
    'RM-03',
    !rejectedMechanic.test(optic + '\n' + desktopCss)
      && !rejectedMechanic.test(mobileStatusCode)
      && !/\.liquid-glass-status::after\b/.test(desktopCss + '\n' + mobileStatusCode),
    'status optics must not contain radar, beam, rotating rim, particle, mesh, route, or a second optic layer',
  );

  const desktopKeyframes = [...desktopCss.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);
  const mobileKeyframes = [...mobileStatusCode.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);
  need(
    'RM-04',
    desktopKeyframes.length === 1
      && desktopKeyframes[0] === 'liquid-glass-refraction'
      && mobileKeyframes.length === 1
      && mobileKeyframes[0] === 'liquid-glass-refraction',
    'each surface may animate only the single bounded liquid-glass refraction',
  );

  const desktopPhases = phaseList(s.phases, /export const MOTION_PHASES\s*=\s*\[([\s\S]*?)\]\s*as const/);
  const mobilePhases = phaseList(s.mobileApp, /const MOTION_PHASES\s*=\s*\[([^\]]*)\]/);
  need(
    'RM-05',
    JSON.stringify(desktopPhases) === JSON.stringify(EXPECTED_PHASES)
      && JSON.stringify(mobilePhases) === JSON.stringify(EXPECTED_PHASES),
    'desktop and mobile must expose the approved 11 lifecycle phases',
  );

  need(
    'RM-06',
    EXPECTED_PHASES.every((phase) =>
      JSON.stringify(phaseSemantics(s.desktopCss, phase))
        === JSON.stringify(phaseSemantics(mobileStatus, phase))),
    'desktop and mobile phase tone, speed, and energy semantics must stay identical',
  );

  const settled = ['idle', 'done', 'error', 'stopped'];
  need(
    'RM-07',
    /phaseIsStatic\s*=\s*phase === 'idle' \|\| phase === 'done' \|\| phase === 'error' \|\| phase === 'stopped'/.test(optic)
      && /observe:\s*!staticFallback\s*&&\s*!phaseIsStatic/.test(optic)
      && /phaseIsStatic\s*=\s*safe === 'idle' \|\| safe === 'done' \|\| safe === 'error' \|\| safe === 'stopped'/.test(mobileHelper)
      && /if \(!isStatic\) PHONE_MOTION_OBSERVER\?\.observe\(status\)/.test(mobileHelper)
      && settled.every((phase) =>
        /animation:\s*none/.test(cssRulesFor(s.desktopCss, '[data-motion-phase="' + phase + '"]::before'))
          && /animation:\s*none/.test(cssRulesFor(mobileStatus, "[data-motion-phase='" + phase + "']::before"))),
    'settled history must be static and excluded from motion observers',
  );

  need(
    'RM-08',
    /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(desktopCss)
      && /@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(mobileStatusCode)
      && /animation:\s*none\s*!important/.test(desktopCss)
      && /animation:\s*none\s*!important/.test(mobileStatusCode)
      && /will-change:\s*auto/.test(desktopCss)
      && /will-change:\s*auto/.test(mobileStatusCode),
    'reduced-motion and settled modes must render polished static glass without compositor churn',
  );

  need(
    'RM-09',
    /<LiquidGlassStatus\b/.test(s.chat)
      && !/ThoughtCartography|LiquidGlassStatus|apex-material-pill/.test(stripComments(s.thinking))
      && /LiquidGlassStatus/.test(s.workflow)
      && /LiquidGlassStatus/.test(s.mission)
      && /LiquidGlassStatus/.test(s.lab)
      && !/EmberMiniature/.test(s.workflow + s.mission + s.lab)
      && !/ProofPress/.test(s.lab)
      && /LiquidGlassStatus/.test(s.motionIndex),
    'every status surface must share one optic without a nested or duplicate status object',
  );

  const mobileComposerCss = cssRulesFor(mobileStatus, '.composer');
  need(
    'RM-10',
    !/(LiquidGlassStatus|ThoughtCartography|apex-metal-control|composer-beam)/.test(desktopComposer)
      && !/(liquidGlassStatus|motion-mark|thinking-lens|composer-beam)/.test(mobileComposer)
      && !/content\s*:/.test(mobileComposerCss)
      && !/animation\s*:(?!\s*none\b)/.test(mobileComposerCss),
    'desktop and mobile composers must stay free of decorative optics and running animation',
  );

  const desktopLiveRegion = stripComments(s.liveRegion);
  const mobileLiveRegionCreations = mobileAnnouncement.match(/id:\s*'motion-phase-live'/g) || [];
  need(
    'RM-11',
    /aria-hidden="true"/.test(optic)
      && /'aria-hidden': 'true'/.test(mobileHelper)
      && /MotionPhaseLiveRegion/.test(s.motionIndex)
      && /export function MotionPhaseLiveRegion/.test(desktopLiveRegion)
      && /role="status"/.test(desktopLiveRegion)
      && /aria-live="polite"/.test(desktopLiveRegion)
      && /aria-atomic="true"/.test(desktopLiveRegion)
      && mobileLiveRegionCreations.length === 1
      && /role:\s*'status'/.test(mobileAnnouncement)
      && /'aria-live':\s*'polite'/.test(mobileAnnouncement)
      && /'aria-atomic':\s*'true'/.test(mobileAnnouncement)
      && /document\.body\.appendChild\(region\)/.test(mobileAnnouncement)
      && /region\.textContent\s*=\s*motionAriaLabel\(safe\)/.test(mobileAnnouncement),
    'the decorative object must stay hidden behind one polite lifecycle live region',
  );

  return failures;
}

assert.deepEqual(referenceMaterialFailures(source), [], 'approved single liquid-glass status object');

const mutants = [
  ['nested desktop optic', 'optic', (value) => value.replace('/>', '><span /></span>')],
  ['radar sweep', 'desktopCss', (value) => value + '\n.liquid-glass-status::after { animation: radar-sweep 1s infinite; }\n'],
  ['phone particle field', 'mobileCss', (value) => value.replace('/* P3 LIQUID GLASS STATUS: END */', '.liquid-glass-status::after { content: ""; animation: particle-field 1s infinite; }\n/* P3 LIQUID GLASS STATUS: END */')],
  ['nested mobile optic', 'mobileApp', (value) => value.replace('  return status;\n}\nfunction chatStateMark', "  status.appendChild(el('span'));\n  return status;\n}\nfunction chatStateMark")],
  ['desktop phase removed', 'phases', (value) => value.replace("  'compaction',\n", '')],
  ['static history animated', 'desktopCss', (value) => value.replace('  animation: none;\n  opacity: 0.52;', '  animation: liquid-glass-refraction 1s infinite;\n  opacity: 0.52;')],
  ['reduced motion removed', 'desktopCss', (value) => value.replace('prefers-reduced-motion: reduce', 'prefers-reduced-motion: no-preference')],
  ['mobile phase semantics diverged', 'mobileCss', (value) => value.replace('--liquid-glass-speed: 4.4s;', '--liquid-glass-speed: 2.1s;')],
  ['thinking row duplicate', 'thinking', (value) => value + '\nconst duplicateStatus = LiquidGlassStatus;\n'],
  ['composer decoration', 'mobileApp', (value) => value.replace('  return node;\n}\n\n// Composer-docked', "  node.appendChild(liquidGlassStatus('thinking'));\n  return node;\n}\n\n// Composer-docked")],
  ['desktop live region silenced', 'liveRegion', (value) => value.replace('aria-live="polite"', 'aria-live="off"')],
  ['mobile live region silenced', 'mobileApp', (value) => value.replace("'aria-live': 'polite', 'aria-atomic': 'true'", "'aria-live': 'off', 'aria-atomic': 'true'")],
];

for (const [label, key, mutate] of mutants) {
  const mutated = { ...source, [key]: mutate(source[key]) };
  assert.notEqual(mutated[key], source[key], label + ': mutation anchor missing');
  assert(referenceMaterialFailures(mutated).length > 0, label + ': guard accepted mutant');
}

console.log('check-reference-material-system: PASS (single liquid-glass object; 11 phases; desktop/mobile parity; mutants '
  + mutants.length + '/' + mutants.length + ' killed)');
