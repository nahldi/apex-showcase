#!/usr/bin/env node
import fs from 'node:fs';

const appEmbed = fs.readFileSync(new URL('../electron/appEmbed.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const main = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function between(text, startText, endText) {
  const start = text.indexOf(startText);
  if (start < 0) return '';
  const end = text.indexOf(endText, start + startText.length);
  return text.slice(start, end < 0 ? text.length : end);
}

function violations(embedText, mainText) {
  const failures = [];
  const need = (condition, message) => { if (!condition) failures.push(message); };
  const self = between(embedText, 'export function isSelfExecutable', '/** B11. The one refusal');
  const usable = between(embedText, 'private async ensureUsable', '// Agent SEE+CONTROL');
  const openCore = between(mainText, 'async function embedOpenCore', 'async function embedOpenStudio');
  const capture = between(mainText, 'async function captureEmbedImage', 'function embeddedWindowOwnerPid');

  need(/fs\.realpathSync\.native/.test(self), 'self-executable comparison must resolve filesystem aliases');
  need(/fs\.statSync\(resolved, \{ bigint: true \}\)/.test(self) && /stat\.dev/.test(self) && /stat\.ino/.test(self), 'self-executable comparison must catch hardlink aliases by stable file identity');
  need(/process\.execPath/.test(self) && /process\.argv\[0\]/.test(self), 'packaged and dev executable identities must be covered');
  need(/SELF_EMBED_REFUSAL/.test(embedText) && /selfEmbedRefusal/.test(embedText), 'one canonical self-embed refusal must exist');
  need(/const refusal = selfEmbedRefusal\(target\);[\s\S]{0,100}?if \(refusal\) return \{ ok: false, error: refusal \};/.test(openCore), 'embedOpenCore must enforce the canonical self guard before spawn');

  need(/IsWindowVisible/.test(embedText) && /IsIconic/.test(embedText) && /GetClientRect/.test(embedText), 'bridge state must report visibility, minimization, and client area');
  need(/if \(!st \|\| st\.ok !== true\)/.test(usable), 'state transport failure must fail closed');
  need(/st\.alive === false/.test(usable) && /st\.minimized === true/.test(usable) && /st\.visible === false/.test(usable), 'every unusable window state must be refused');
  for (const method of ['click', 'typeText', 'key', 'capture']) {
    const start = method === 'click' ? 'async click(' : method === 'typeText' ? 'async typeText(' : method === 'key' ? 'async key(' : 'async capture(';
    const body = between(embedText, start, method === 'click' ? 'async typeText(' : method === 'typeText' ? 'async key(' : method === 'key' ? 'async capture(' : '// Guest window rect');
    need(/await this\.ensureUsable/.test(body), `${method} must check live window state immediately before use`);
  }
  need(/\.state\(hwnd\)|\.capture\(hwnd/.test(capture), 'screen-capture entrypoint must prove the guest is visible before reading pixels');
  return failures;
}

const failures = violations(appEmbed, main);
const mutants = [
  ['realpath alias bypass', appEmbed, 'fs.realpathSync.native(absolute)', 'path.resolve(absolute)', main],
  ['hardlink identity removed', appEmbed, "const stat = fs.statSync(resolved, { bigint: true });", "const stat = { dev: 0n, ino: 0n };", main],
  ['state fail-open', appEmbed, 'if (!st || st.ok !== true) {', 'if (false) {', main],
  ['click guard removed', appEmbed, "const bad = await this.ensureUsable(hwnd, 'click');", "const bad = null;", main],
  ['main self guard removed', main, 'const refusal = selfEmbedRefusal(target);', 'const refusal = null;', appEmbed, true],
];
for (const mutant of mutants) {
  const [label, base, from, to, other, swapped] = mutant;
  if (!base.includes(from)) {
    failures.push(`mutation setup failed: ${label}`);
    continue;
  }
  const changed = base.replace(from, to);
  const result = swapped ? violations(other, changed) : violations(changed, other);
  if (result.length === 0) failures.push(`mutation survived: ${label}`);
}

if (failures.length) {
  console.error('embed self/visibility guard FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log(`embed self/visibility guard passed (canonical self refusal + fail-closed live-state gate; ${mutants.length}/${mutants.length} mutations killed)`);
