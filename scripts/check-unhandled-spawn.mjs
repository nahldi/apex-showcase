#!/usr/bin/env node
                                                                                  
                                                                                  
                                                                             
                                              
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  const full = join(root, p);
  return existsSync(full) ? readFileSync(full, 'utf8').replace(/\r\n/g, '\n') : '';
};
const snapshot = { main: read('electron/main.ts') };

function fnBody(main, name) {
  const start = main.indexOf(`function ${name}(`);
  if (start < 0) return null;
  const end = main.indexOf('\n}\n', start);
  return end < 0 ? null : main.slice(start, end + 3);
}

                                                                                 
const STDIN_FED_CHILDREN = [
  ['codex app-server', 'spawnedChild.stdin?.on(\'error\''],
  ['persistent shell', 'child.stdin?.on(\'error\''],
];

function inspect({ main }) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };

                                                                      
  const helper = fnBody(main, 'spawnOptionalBinaryDetached');
  need(!!helper, 'spawnOptionalBinaryDetached (the safe optional-binary launcher) must exist');
  if (helper) {
    need(/cp\.on\('error'/.test(helper),
      'the launcher must attach an error listener — that is what keeps ENOENT off the top level');
    need(/ENOENT/.test(helper),
      'the launcher must recognise ENOENT specifically so the reason names the real cause');
    need(/not installed or not on PATH/.test(helper),
      'a missing binary must degrade with an HONEST reason the operator can act on');
    need(/console\.(warn|error)\(/.test(helper),
      'the degradation must be LOGGED, not silently swallowed');
    const errAt = helper.indexOf("cp.on('error'");
    const unrefAt = helper.indexOf('cp.unref()');
    need(errAt > -1 && unrefAt > errAt,
      'the error listener must be attached BEFORE unref, or the ENOENT still escapes');
    need(/\{\s*ok:\s*false;?\s*reason/.test(helper) || /ok:\s*false,\s*reason/.test(helper),
      'the launcher must return a typed failure the caller can surface');
  }

  const opener = fnBody(main, 'openNativeTarget');
  need(!!opener, 'openNativeTarget must exist');
  if (opener) {
    const bareSpawns = [...opener.matchAll(/(?<!spawnOptionalBinaryDetached\()\bspawn\(target/g)];
    need(bareSpawns.length === 0,
      `openNativeTarget must never spawn a target directly — every launch goes through spawnOptionalBinaryDetached (found ${bareSpawns.length} bare spawn)`);
    need((opener.match(/spawnOptionalBinaryDetached\(/g) || []).length >= 2,
      'BOTH launch branches (trusted-folder exe and PATH name) must use the safe launcher');
    need(/if \(!launched\.ok\) return `error: \$\{launched\.reason\}`;/.test(opener),
      'a failed launch must be returned to the caller as an error, not reported as "launched"');
  }

                                                                                
  need(/\[app-embed\] launch of/.test(main),
    'the embedded-app launcher must handle its async spawn error (a missing exe must not crash main)');
  need(/is not installed or not on PATH`\s*\n?\s*:\s*\(err instanceof Error/.test(main)
    || /command "\$\{cmd\}" is not installed or not on PATH/.test(main),
    'a user-configured MCP command is an optional binary and must degrade honestly on ENOENT');

                                              
  for (const [label, anchor] of STDIN_FED_CHILDREN) {
    need(main.includes(anchor),
      `${label}: a child fed via stdin.write() must have a stdin 'error' listener or EPIPE reaches the top level`);
  }
  need(/EPIPE/.test(main),
    'EPIPE must be recognised by name so the handler can distinguish a closed pipe from a real fault');

                                                             
  const blanket = [...main.matchAll(/process\.on\('uncaughtException'[\s\S]{0,300}?\)/g)].map((m) => m[0]);
  for (const site of blanket) {
    need(!/\{\s*\}\s*\)/.test(site) && !/=>\s*\{\s*\}/.test(site),
      'an empty process-level uncaughtException handler would hide REAL crashes — fix at the source instead');
  }

  return failures;
}

const failures = inspect(snapshot);
if (failures.length) {
  console.error(`check-unhandled-spawn: FAIL (${failures.length})`);
  for (const f of failures) console.error('- ' + f);
  process.exit(1);
}

                                                                                
                                                                               
                                                                               
{
  const helper = fnBody(snapshot.main, 'spawnOptionalBinaryDetached');
                                                                           
  const src = `async ${helper}`
    .replace(/:\s*Promise<[^>]*>/g, '')
    .replace(/:\s*\{ ok: true \} \| \{ ok: false; reason: string \}/g, '')
    .replace(/<\{ ok: true \} \| \{ ok: false; reason: string \}>/g, '')
    .replace(/:\s*string\[\]/g, '')
    .replace(/:\s*string/g, '')
    .replace(/\s+as NodeJS\.ErrnoException/g, '')
    .replace(/ReturnType<typeof spawn>/g, 'any')
    .replace(/let cp:\s*any;/, 'let cp;');
  const capVerdict = /const OPTIONAL_SPAWN_VERDICT_MS = (\d+);/.exec(snapshot.main)?.[1] || '750';
  // eslint-disable-next-line no-new-func
  const make = new Function('spawn', 'console', `
    const OPTIONAL_SPAWN_VERDICT_MS = ${capVerdict};
    ${src}
    return spawnOptionalBinaryDetached;
  `);
  const logged = [];
  const launcher = make(spawn, { warn: (...a) => logged.push(a.join(' ')), error: (...a) => logged.push(a.join(' ')) });
  const missing = 'apex-guard-definitely-not-a-real-binary-9f3a';
  const verdict = await launcher(missing, []);
  if (verdict.ok !== false) {
    console.error('check-unhandled-spawn: FAIL (1)');
    console.error('- a missing binary must produce ok:false, got: ' + JSON.stringify(verdict));
    process.exit(1);
  }
  if (!/not installed or not on PATH/.test(verdict.reason)) {
    console.error('check-unhandled-spawn: FAIL (1)');
    console.error('- the missing-binary reason must be honest, got: ' + verdict.reason);
    process.exit(1);
  }
  if (!logged.some((line) => line.includes(missing))) {
    console.error('check-unhandled-spawn: FAIL (1)');
    console.error('- the degradation must be logged naming the target');
    process.exit(1);
  }
                                                                              
                         
  const present = process.platform === 'win32' ? 'cmd.exe' : '/bin/sh';
  const okVerdict = await launcher(present, process.platform === 'win32' ? ['/c', 'exit'] : ['-c', 'exit']);
  if (okVerdict.ok !== true) {
    console.error('check-unhandled-spawn: FAIL (1)');
    console.error('- an EXISTING binary must still launch (ok:true), got: ' + JSON.stringify(okVerdict));
    process.exit(1);
  }
}

                                                                               
const mutants = [
  ['error listener removed from the launcher', 'main', "    cp.on('error', (err) => {", '    (() => {})(); const _unused = (err) => {'],
  ['honest ENOENT reason removed', 'main', 'is not installed or not on PATH`', 'failed`'],
  ['launcher bypassed for PATH targets', 'main',
    '  const launched = await spawnOptionalBinaryDetached(target, args);\n  if (!launched.ok) return `error: ${launched.reason}`;\n  return `launched: ${target}',
    "  const cp = spawn(target, args, { detached: true, stdio: 'ignore', windowsHide: false, shell: false });\n  cp.unref();\n  return `launched: ${target}"],
  ['failed launch reported as success', 'main',
    'if (!launched.ok) return `error: ${launched.reason}`;',
    'if (false) return `error: ${launched.reason}`;'],
  ['codex stdin EPIPE listener removed', 'main', "spawnedChild.stdin?.on('error'", "spawnedChild.stdin?.off('error'"],
  ['shell stdin EPIPE listener removed', 'main', "child.stdin?.on('error'", "child.stdin?.off('error'"],
  ['embed launch error handler removed', 'main', '[app-embed] launch of', '[app-embed] ignored'],
];
for (const [label, file, from, to] of mutants) {
  if (!snapshot[file].includes(from)) throw new Error(`mutation anchor missing: ${label}`);
  const mutant = { ...snapshot, [file]: snapshot[file].split(from).join(to) };
  if (inspect(mutant).length === 0) throw new Error(`mutation survived: ${label}`);
}
console.log(`check-unhandled-spawn: PASS (missing binary degrades to a logged typed failure, ${STDIN_FED_CHILDREN.length} stdin-fed children EPIPE-safe, no blanket swallow, ${mutants.length} mutation teeth rejected)`);
