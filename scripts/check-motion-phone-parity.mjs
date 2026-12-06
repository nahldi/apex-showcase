import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const read = (path) => readFileSync(join(process.cwd(), path), 'utf8');
const portal = read('mobile-portal/web/app.js');
const portalCss = read('mobile-portal/web/styles.css');
const lan = read('electron/mobileServer.ts');
const index = read('mobile-portal/web/index.html');
const sw = read('mobile-portal/web/sw.js');
const relay = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const app = read('src/App.tsx');
const phases = ['idle', 'queued', 'thinking', 'tool', 'browser', 'streaming', 'compaction', 'steered', 'done', 'error', 'stopped'];

function extractFunction(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert(start >= 0, `missing executable helper: ${name}`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`unterminated executable helper: ${name}`);
}

function loadFunction(source, name) {
  return vm.runInNewContext(`(${extractFunction(source, name)})`, { String });
}

function loadTypeScriptFunction(source, name) {
  const body = extractFunction(source, name);
  const output = ts.transpileModule(body, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
  }).outputText;
  return vm.runInNewContext(`(() => { ${output}; return ${name}; })()`);
}

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function between(source, start, end, label) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  assert(a >= 0 && b > a, `${label} boundary missing`);
  return source.slice(a, b);
}

export function phoneVisualFailures({ appSource, cssSource, htmlSource }) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const cleanApp = stripComments(appSource);
  const statusBlock = stripComments(between(
    cssSource,
    '/* P3 LIQUID GLASS STATUS: BEGIN */',
    '/* P3 LIQUID GLASS STATUS: END */',
    'PWA liquid status block',
  ));
  const helper = extractFunction(appSource, 'liquidGlassStatus');
  const chatMark = extractFunction(appSource, 'chatStateMark');

  need(/function liquidGlassStatus\s*\(/.test(cleanApp),
    'PWA must define the one-object liquidGlassStatus constructor');
  need(!/function\s+(?:motionMark|thinkingLens)\s*\(/.test(cleanApp),
    'PWA must not revive a legacy mark/lens constructor');
  need(/return liquidGlassStatus\(/.test(chatMark),
    'PWA chat state must delegate to liquidGlassStatus');
  need((helper.match(/el\(['"]span['"]/g) || []).length === 1
      && !/<(?:svg|circle|path|g|defs)\b/.test(helper),
    'PWA constructor must create exactly one span and no SVG geometry');
  need(/liquidGlassStatus\(phase,\s*['"]hero['"]/.test(cleanApp),
    'PWA live hero must use the shared object');
  need(/liquid-glass-status/.test(htmlSource),
    'PWA boot state must use the shared object');

  need(/\.liquid-glass-status\b/.test(statusBlock),
    'PWA liquid-glass CSS is missing');
  need(!/\.liquid-glass-status::after\b/.test(statusBlock),
    'PWA status must not draw a nested second optic');
  need(!/(conic-gradient|\bradar\b|\bsweep\b|\borbit\b|\bbeam\b|\broute\b|\bparticle\b|\bmesh\b|\brim\b|\bcore\b)/i.test(statusBlock),
    'PWA status contains a rejected radar/sweep/rim/beam/route mechanic');
  const keyframes = [...statusBlock.matchAll(/@keyframes\s+([\w-]+)/g)].map((match) => match[1]);
  need(keyframes.length === 1 && keyframes[0] === 'liquid-glass-refraction',
    'PWA status may run only the liquid-glass-refraction keyframe');
  need(/@media\s*\(prefers-reduced-motion:\s*reduce\)/.test(statusBlock)
      && /animation:\s*none\s*!important/.test(statusBlock),
    'PWA reduced-motion fallback is missing');
  need(/@media\s*\(forced-colors:\s*active\)/.test(statusBlock),
    'PWA forced-colors fallback is missing');
  need(/\[data-motion-paused='true'\][\s\S]*?animation-play-state:\s*paused/.test(statusBlock),
    'PWA offscreen/hidden object must pause');
  need(phases.every((phase) => new RegExp(`data-motion-phase=["']${phase}["']`).test(statusBlock)),
    'PWA status is missing a lifecycle phase');

  return failures;
}

const portalMessagePhase = loadFunction(portal, 'phoneMotionPhase');
const portalFramePhase = loadFunction(portal, 'phoneMotionPhaseFromFrame');
const portalProof = loadFunction(portal, 'phoneProofState');
const portalExplicitOutcome = loadFunction(portal, 'phoneExplicitToolOutcome');
const relayToolResultOutcome = loadTypeScriptFunction(relay, 'relayToolResultOutcome');
const lanEventPhase = loadFunction(lan, 'lanMotionPhaseForEvent');
const lanJsStart = lan.indexOf('const MOBILE_JS = `') + 'const MOBILE_JS = `'.length;
const lanJsEnd = lan.indexOf('\n`;\n\nconst MANIFEST', lanJsStart);
assert(lanJsStart > 0 && lanJsEnd > lanJsStart, 'LAN embedded client boundary missing');
new vm.Script(lan.slice(lanJsStart, lanJsEnd), { filename: 'electron/mobileServer.MOBILE_JS.js' });

const portalFixtures = [
  [{ role: 'user' }, false, 'idle'],
  [{ role: 'assistant' }, true, 'queued'],
  [{ role: 'assistant', thinking: 'x' }, true, 'thinking'],
  [{ role: 'assistant', toolCalls: [{ name: 'bash', inProgress: true }] }, true, 'tool'],
  [{ role: 'assistant', toolCalls: [{ name: 'browser_click', inProgress: true }] }, true, 'browser'],
  [{ role: 'assistant', content: 'x' }, true, 'streaming'],
  [{ role: 'assistant', compacting: true }, true, 'compaction'],
  [{ role: 'assistant', steered: true }, true, 'steered'],
  [{ role: 'assistant', content: 'x' }, false, 'done'],
  [{ role: 'assistant', error: 'provider failed' }, false, 'error'],
  [{ role: 'assistant', stopped: true }, false, 'stopped'],
];
for (const [message, live, expected] of portalFixtures) {
  assert.equal(portalMessagePhase(message, live), expected, `portal transition fixture: ${expected}`);
}

const portalFrameFixtures = [
  [{ kind: 'compaction' }, 'compaction'],
  [{ kind: 'stopped' }, 'stopped'],
  [{ kind: 'error', message: 'Cancelled by operator' }, 'stopped'],
];
for (const [frame, expected] of portalFrameFixtures) {
  assert.equal(portalFramePhase(frame), expected, `portal frame fixture: ${expected}`);
}

const lanFixtures = [
  ['idle', null, 'idle'],
  ['queued', null, 'queued'],
  ['thinking', null, 'thinking'],
  ['tool_use', { name: 'bash' }, 'tool'],
  ['tool_use', { name: 'browser_click' }, 'browser'],
  ['chunk', 'x', 'streaming'],
  ['compaction', null, 'compaction'],
  ['steer', null, 'steered'],
  ['done', null, 'done'],
  ['error', 'provider failed', 'error'],
  ['error', 'Cancelled by operator', 'stopped'],
];
for (const [kind, data, expected] of lanFixtures) {
  assert.equal(lanEventPhase(kind, data), expected, `LAN transition fixture: ${expected}`);
}

assert.equal(portalProof({ ok: true }, true), 'success', 'explicit ok=true must verify');
assert.equal(portalProof({ verified: true }, true), 'success', 'explicit verified=true must verify');
assert.equal(portalProof({ summary: 'nonempty output' }, true), 'partial', 'nonempty output must stay partial');
assert.equal(portalProof({ ok: false }, true), 'error', 'explicit ok=false must fail');
assert(main.includes("safeEmit('tool_result', { id: block.id, name: block.name, result: uiResult })"), 'Anthropic producer fixture shape drifted');
assert(main.includes("active.emit('tool_result', { id: meta.id, name: meta.name, result: meta.result })"), 'OpenAI producer fixture shape drifted');
const relayedVerified = relayToolResultOutcome({ id: 'c1', name: 'test', result: '{"ok":true,"verified":true}' });
assert.equal(relayedVerified.ok, true, 'producer must preserve explicit ok=true');
assert.equal(relayedVerified.verified, true, 'producer must preserve explicit verified=true');
assert.equal(portalProof(relayedVerified, true), 'success', 'producer-to-consumer explicit outcome must verify');
assert.equal(portalProof(relayToolResultOutcome({ result: 'nonempty output' }), true), 'partial', 'producer must not infer proof from output');
assert.equal(portalProof(relayToolResultOutcome({ id: 'c2', name: 'test', result: '{"ok":false}' }), true), 'error', 'producer-to-consumer explicit failure must fail');
assert.equal(portalProof(portalExplicitOutcome('{"ok":true,"verified":true}'), true), 'success', 'history replay must preserve structured explicit success');
assert.equal(portalProof(portalExplicitOutcome('{"ok":false}'), true), 'error', 'history replay must preserve structured explicit failure');
assert.equal(portalProof(portalExplicitOutcome('ordinary nonempty output'), true), 'partial', 'history replay must keep unstructured output partial');
assert.equal(portalProof({ summary: '{"ok":true}' }, true), 'partial', 'ambiguous history summary must stay partial');
assert.equal(portalProof({ ok: true, verified: true }, true), 'success', 'phone-local replay must preserve explicit success');
assert.equal(portalProof({ ok: false }, true), 'error', 'phone-local replay must preserve explicit failure');
assert(/summary:\s*typeof t\.result === 'string'/.test(app), 'renderer history builder summary shape drifted');
assert(/typeof call\.result === 'string'/.test(main) && /summary,\s*\n\s*done: !call\.inProgress/.test(main), 'disk history builder summary shape drifted');
assert(relay.includes('Object.assign(payload, relayToolResultOutcome(d))'), 'tool_result relay must use the tested outcome producer');
assert(portal.includes('const explicit = phoneExplicitToolOutcome(t.result);'), 'history replay must ignore ambiguous summary text');
assert(portal.includes("typeof t.ok === 'boolean'") && portal.includes("typeof t.verified === 'boolean'"), 'phone-local replay must preserve explicit outcome fields');

for (const phase of phases) {
  assert(new RegExp(`['"]${phase}['"]`).test(portal), `portal phase missing: ${phase}`);
  assert(new RegExp(`['"]${phase}['"]`).test(lan), `LAN phase missing: ${phase}`);
}
assert(portal.includes('MOTION_PHASES') && portal.includes('motionAriaLabel') && portal.includes('IntersectionObserver'),
  'PWA normalized phase table, copy, or pause observer missing');
assert(lan.includes('MOTION_PHASES') && lan.includes('motionAriaLabel') && lan.includes('motionMark') && lan.includes('IntersectionObserver'),
  'LAN lifecycle mapping or pause observer missing');
const portalMotion = between(portal, 'const MOTION_PHASES', 'function phoneMotionPhase', 'PWA motion runtime');
const lanMotion = between(lan, 'var MOTION_PHASES', '/* ---- slash-command registry', 'LAN motion runtime');
assert(!/requestAnimationFrame|<canvas|createElement\(['"]canvas|<svg/i.test(portalMotion + lanMotion), 'phone lifecycle runtime must stay CSS-only');
assert(/aria-hidden['"]?:\s*['"]true/.test(portalMotion), 'PWA visual object must be aria-hidden');
assert(!/node\.setAttribute\(['"]role['"],\s*['"]status/.test(lanMotion), 'LAN bubbles must not become status regions');
assert(portal.includes("id: 'motion-phase-live'") && lan.includes('id="motionPhaseLive"'), 'each phone client needs one dedicated phase live region');
assert(/if \(role === 'assistant'\) motionMark/.test(lan), 'ordinary LAN user bubbles must not reserve lifecycle padding');
assert(/case 'compaction'/.test(portal) && /case 'stopped'/.test(portal), 'PWA must consume compaction and stopped lifecycle frames');
assert(/evName === 'tool_use'/.test(lan) && /evName === 'stopped'/.test(lan), 'LAN must consume tool and stopped lifecycle events');
assert.deepEqual(phoneVisualFailures({ appSource: portal, cssSource: portalCss, htmlSource: index }), [],
  'PWA one-object liquid-glass visual contract');

const appAsset = index.match(/\/app\.js\?b=([^"']+)/)?.[0];
const styleAsset = index.match(/\/styles\.css\?b=([^"']+)/)?.[0];
assert(appAsset && sw.includes(`'${appAsset}'`), 'app.js cache-bust must match index and service worker');
assert(styleAsset && sw.includes(`'${styleAsset}'`), 'styles.css cache-bust must match index and service worker');
assert(/apex-portal-v\d+/.test(sw), 'phone cache version missing');

const semanticMutants = [
  portal.replace("if (message.stopped || message._stopped) return 'stopped';", "if (message.stopped || message._stopped) return 'done';"),
  portal.replace("if (message.compacting || message.compaction || message._compacting) return 'compaction';", "if (message.compacting || message.compaction || message._compacting) return 'thinking';"),
  lan.replace("if (kind === 'done') return 'done';", "if (kind === 'done') return 'streaming';"),
  lan.replace("if (kind === 'stopped') return 'stopped';", "if (kind === 'stopped') return 'error';"),
  relay.replace("typeof value.ok === 'boolean'", 'false'),
  relay.replace('Object.assign(payload, relayToolResultOutcome(d));', ''),
  relay.replace("text.startsWith('{') && text.endsWith('}')", 'false'),
  portal.replace("typeof t.ok === 'boolean'", 'false'),
];
assert.notEqual(loadFunction(semanticMutants[0], 'phoneMotionPhase')({ stopped: true }, false), 'stopped', 'portal stopped mutant survived');
assert.notEqual(loadFunction(semanticMutants[1], 'phoneMotionPhase')({ compacting: true }, true), 'compaction', 'portal compaction mutant survived');
assert.notEqual(loadFunction(semanticMutants[2], 'lanMotionPhaseForEvent')('done'), 'done', 'LAN done mutant survived');
assert.notEqual(loadFunction(semanticMutants[3], 'lanMotionPhaseForEvent')('stopped'), 'stopped', 'LAN stopped mutant survived');
assert.equal(loadTypeScriptFunction(semanticMutants[4], 'relayToolResultOutcome')({ ok: true }).ok, undefined, 'relay ok mutant survived');
assert(!semanticMutants[5].includes('Object.assign(payload, relayToolResultOutcome(d))'), 'relay wiring mutant survived');
assert.equal(loadTypeScriptFunction(semanticMutants[6], 'relayToolResultOutcome')({ result: '{"ok":true}' }).ok, undefined, 'producer-shape mutant survived');
assert(!semanticMutants[7].includes("typeof t.ok === 'boolean'"), 'phone-local replay outcome mutant survived');

const visualMutants = [
  {
    appSource: portal.replace('function liquidGlassStatus', 'function legacyStatusObject'),
    cssSource: portalCss,
    htmlSource: index,
  },
  {
    appSource: portal,
    cssSource: portalCss.replace('/* P3 LIQUID GLASS STATUS: END */', '.liquid-glass-status::after { content: ""; }\n/* P3 LIQUID GLASS STATUS: END */'),
    htmlSource: index,
  },
  {
    appSource: portal,
    cssSource: portalCss.replace('/* P3 LIQUID GLASS STATUS: END */', '.rejected { animation: radar-sweep 1s linear infinite; }\n/* P3 LIQUID GLASS STATUS: END */'),
    htmlSource: index,
  },
  {
    appSource: portal + '\nfunction motionMark() {}',
    cssSource: portalCss,
    htmlSource: index,
  },
];
for (const [i, mutant] of visualMutants.entries()) {
  let failed = false;
  try {
    failed = phoneVisualFailures(mutant).length > 0;
  } catch {
    failed = true;
  }
  assert(failed, `one-object visual mutant ${i + 1} survived`);
}

console.log(`check-motion-phone-parity: PASS (${portalFixtures.length + portalFrameFixtures.length + lanFixtures.length + 15} executable fixtures, ${semanticMutants.length + visualMutants.length} negative mutants)`);
