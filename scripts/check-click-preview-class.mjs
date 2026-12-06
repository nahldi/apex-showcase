#!/usr/bin/env node
                                               
                                                                                   
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const tmp = mkdtempSync(join(tmpdir(), 'apex-click-preview-'));

let failures = 0;
let bitten = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

async function bundleImport(mutate) {
  let entry = join(root, 'electron', 'actionApproval.ts');
  let generated = null;
  try {
    if (mutate) {
      const src = read(entry);
      const patched = mutate(src);
      if (patched === src) throw new Error('mutation did not change the source');
      generated = join(root, 'electron', `__aa_click_neg_${process.pid}_${Math.random().toString(36).slice(2)}.ts`);
      entry = generated;
      writeFileSync(entry, patched, 'utf8');
    }
    const outfile = join(tmp, `mod_${Math.random().toString(36).slice(2)}.mjs`);
    await build({ entryPoints: [entry], outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent' });
    return await import(pathToFileURL(outfile).href);
  } finally {
    if (generated) { try { rmSync(generated, { force: true }); } catch {} }
  }
}

const base = {
  resolved: true,
  tag: 'button',
  type: 'button',
  role: '',
  href: '',
  formAction: '',
  disabled: false,
  sameOrigin: true,
  insideForm: false,
  submitCapable: false,
  fragmentOnly: false,
  navHandler: false,
  ariaExpanded: null,
  label: 'Details',
  pageUrl: 'https://example.test/app',
};
const preview = (over) => ({ ...base, ...over });

                                   
const CORPUS = [
      
  [null, false, 'no preview at all stays Tier B'],
  [{ resolved: false }, false, 'an unresolved preview stays Tier B'],
  [preview({ resolved: false, tag: 'button' }), false, 'resolved:false is not overridden by a friendly shape'],
      
  [preview({ tag: 'button', label: 'Show more' }), true, 'a non-submit button outside any form is inert'],
  [preview({ tag: 'div', role: 'tab', label: 'Overview' }), true, 'role=tab is inert'],
  [preview({ tag: 'summary', label: 'Advanced' }), true, 'details/summary disclosure is inert'],
  [preview({ tag: 'div', role: '', ariaExpanded: 'false', label: 'Filters' }), true, 'an aria-expanded toggler is inert'],
  [preview({ tag: 'a', href: '#section-2', fragmentOnly: true, sameOrigin: true, label: 'Jump to results' }), true,
    'a same-document fragment link is inert'],
  [preview({ tag: 'button', disabled: true, label: 'Show more' }), true, 'a disabled control is a no-op'],
  [preview({ tag: 'button', disabled: true, label: 'Pay now' }), false,
    'aria-disabled is soft, so a consequential label still wins over disabled'],
      
  [preview({ tag: 'button', type: 'submit', submitCapable: true, insideForm: true, label: 'Go' }), false,
    'a submit button stays Tier B'],
  [preview({ tag: 'button', submitCapable: true, label: 'Go' }), false, 'submit capability alone stays Tier B'],
  [preview({ tag: 'button', formAction: '/charge', label: 'Go' }), false, 'a formaction override stays Tier B'],
  [preview({ tag: 'input', type: 'file', label: 'Choose' }), false, 'a file input stays Tier B'],
  [preview({ tag: 'input', type: 'checkbox', label: 'Toggle' }), false, 'any non-button input stays Tier B'],
  [preview({ tag: 'a', href: 'https://other.test/x', sameOrigin: false, label: 'Docs' }), false,
    'cross-origin navigation stays Tier B'],
  [preview({ tag: 'a', href: '/other-page', sameOrigin: true, fragmentOnly: false, label: 'Next' }), false,
    'same-origin page navigation stays Tier B'],
  [preview({ tag: 'a', href: 'https://other.test/#x', fragmentOnly: true, sameOrigin: false, label: 'Docs' }), false,
    'a fragment on ANOTHER origin is still navigation'],
  [preview({ tag: 'input', type: 'file', ariaExpanded: 'false', label: 'Attach' }), false,
    'a file input is never inert, even dressed as a toggler'],
  [preview({ tag: 'button', navHandler: true, label: 'Open' }), false, 'an inline navigation handler stays Tier B'],
  [preview({ tag: 'button', insideForm: true, label: 'Add row' }), false, 'a button inside a form stays Tier B'],
  [preview({ tag: 'iframe', label: 'frame' }), false, 'a frame boundary stays Tier B'],
  [preview({ tag: 'select', label: 'pick' }), false, 'a select stays Tier B'],
      
  [preview({ tag: 'button', label: 'Buy now' }), false, 'a purchase label stays Tier B'],
  [preview({ tag: 'button', label: 'Sign in with Google' }), false, 'an auth label stays Tier B'],
  [preview({ tag: 'button', label: 'Delete workspace' }), false, 'a destructive label stays Tier B'],
  [preview({ tag: 'div', role: 'tab', label: 'Confirm payment' }), false,
    'a consequential label beats an inert role'],
];

function runCorpus(mod, { quiet = false } = {}) {
  const problems = [];
  const check = (cond, msg) => {
    if (cond) { if (!quiet) ok(msg); return; }
    problems.push(msg);
    if (!quiet) fail(msg);
  };
  for (const tool of ['browser_click', 'browser_click_selector']) {
    for (const [browserClick, wantA, label] of CORPUS) {
      let risk;
      try {
        risk = mod.classifyActionRisk(tool, { selector: '#x', x: 10, y: 10 }, {
          workspaceDir: root, allowDirs: [], browserClick,
        });
      } catch (err) {
        problems.push(`${tool}: ${label}: threw ${err && err.message}`);
        if (!quiet) fail(`${tool}: ${label}: threw`);
        continue;
      }
      const isA = risk.tier === 'A';
                                                                         
      if (tool === 'browser_click') check(isA === wantA, `${label}${isA === wantA ? '' : ` (got tier ${risk.tier})`}`);
      else if (isA !== wantA) { problems.push(`${tool}: ${label}`); if (!quiet) fail(`${tool}: ${label} (got tier ${risk.tier})`); }
    }
  }
  return problems;
}

try {
  const real = await bundleImport();
  const problems = runCorpus(real);
  if (problems.length) fail(`${problems.length} corpus expectation(s) failed`);

                                                                              
  const typeRisk = real.classifyActionRisk('browser_type', { text: 'x' }, {
    workspaceDir: root, allowDirs: [], browserClick: preview({}),
  });
  typeRisk.tier === 'B'
    ? ok('a preview does not leak into other browser tools')
    : fail('a click preview changed the tier of a non-click tool');

                               
  const main = read(join(root, 'electron', 'main.ts'));
  /async function browserClickPreviewForApproval\(/.test(main)
    ? ok('main.ts resolves a click preview before gating')
    : fail('the main.ts click-preview seam is missing');
  /getOrCreateSessionWebContents\(/.test(main.slice(main.indexOf('async function browserClickPreviewForApproval('), main.indexOf('async function runToolInner(')))
    ? fail('the preview CREATES a target; an approval probe must never spawn one')
    : ok('the preview never creates a webContents');
  /if \(tag === 'iframe' \|\| tag === 'frame'\) return \{ resolved: false \};/.test(main)
    ? ok('a frame boundary refuses to produce a preview')
    : fail('the preview does not refuse frame boundaries');
  /browserClick: args === input \? clickPreview : null,/.test(main)
    ? ok('the preview applies ONLY to the original args (a modify rewrite re-resolves)')
    : fail('a verifier modify rewrite could reuse a preview for a different element');
  /const clickPreview = await browserClickPreviewForApproval\(name, input, sessionId\);/.test(main)
    ? ok('the gate awaits the preview before classifying')
    : fail('the gate does not await the click preview');

  const teeth = [
    ['submit capability ignored', (s) => s.replace('  if (preview.submitCapable === true) return null;', '')],
    ['unresolved previews trusted', (s) => s.replace('if (!preview || preview.resolved !== true) return null;', 'if (!preview) return null;')],
    ['label veto removed', (s) => s.replace('  if (CONSEQUENTIAL_CLICK_LABEL.test(String(preview.label || \'\'))) return null;', '')],
    ['cross-origin fragment admitted', (s) => s.replace('    if (preview.sameOrigin !== true) return null;', '')],
    ['file inputs admitted', (s) => s.replace("  if (tag === 'input' && type !== 'button') return null;", '')],
  ];
  for (const [label, mutate] of teeth) {
    let mutant;
    try { mutant = await bundleImport(mutate); } catch (err) { fail(`mutation "${label}" failed to build: ${err && err.message}`); continue; }
    const escaped = runCorpus(mutant, { quiet: true });
    if (escaped.length) { bitten++; ok(`mutation tooth: ${label}`); }
    else fail(`mutation escaped the guard: ${label}`);
  }
  console.log(`mutation teeth: ${bitten}/${teeth.length} bitten`);
  if (bitten !== teeth.length) fail('not every mutation was caught');
} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`\ncheck-click-preview-class: ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck-click-preview-class: all checks passed');
