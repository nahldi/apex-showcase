                                                                                   
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import vm from 'node:vm';
import ts from 'typescript';

const main = readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const preload = readFileSync(new URL('../electron/preload.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const types = readFileSync(new URL('../src/types.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const failures = [];
const need = (condition, message) => { if (!condition) failures.push(message); };

need(/type SkillOrigin = 'project' \| 'user' \| 'bundled'/.test(main), 'skill origins must be project, user, bundled');
need(/type SkillActivationMode = 'always' \| 'glob' \| 'auto' \| 'manual'/.test(main), 'activation modes must be always, glob, auto, manual');
need(/SKILL_ORIGIN_PRECEDENCE[^\n]*\['project', 'user', 'bundled'\]/.test(main), 'origin precedence must be project over user over bundled');
need(/path\.join\(workspaceDir, '\.apex', 'skills'\)/.test(main), 'project skills must be scanned from .apex/skills');
need(/process\.resourcesPath, 'skills'/.test(main), 'bundled skills must be scanned from app resources');
need(/skillActivationFromMarkdown\(/.test(main), 'frontmatter activation parser must exist');
need(/SKILL_ALWAYS_CAP\s*=\s*3/.test(main), 'always and glob activation must be capped at three');
need(/function matchSkillGlob\(/.test(main), 'internal dependency-free glob matcher must exist');
const globSource = main.match(/function matchSkillGlob\([\s\S]*?\n\}/)?.[0]
  ?.replace(/patternRaw:\s*string/g, 'patternRaw')
  .replace(/relativePathRaw:\s*string/g, 'relativePathRaw')
  .replace(/\):\s*boolean\s*\{/, ') {');
try {
  const matchGlob = Function(`return (${globSource})`)();
  need(matchGlob('**/*.ts', 'index.ts'), '**/ must match zero directory levels');
  need(matchGlob('src/**/*.ts', 'src/lib/index.ts'), '**/ must match nested paths');
  need(!matchGlob('src/*.ts', 'src/lib/index.ts'), '* must not cross a path separator');
} catch { need(false, 'glob matcher must be executable by the focused guard'); }
need(/skill\.mode !== 'manual'/.test(main), 'manual skills must stay out of the automatic catalog');
need(/function readSkillBodyCached\(/.test(main), 'skill bodies need one shared mtime-aware cache');
need(/function readSkillModeOverrides\(/.test(main), 'settings activation overrides need one mtime-aware cache');
const scanOrigin = main.match(/function scanSkillOrigin\([\s\S]*?\n\}/)?.[0] || '';
need(/readSkillBodyCached\(bodyPath, root, \{ mtimeMs: identity\.mtimeMs, size: identity\.size \}\)/.test(scanOrigin),
  'catalog scans must reuse bounded, origin-contained cached bodies instead of full rereads');
need(!/fs\.readFileSync\(bodyPath/.test(scanOrigin), 'catalog scans must not synchronously reread every full skill body');
const listSkills = main.match(/function listInstalledSkills\([\s\S]*?\n\}/)?.[0] || '';
need(/const modeOverrides = readSkillModeOverrides\(\)/.test(listSkills), 'one catalog scan must read settings overrides once');
need(/scanSkillOrigin\(root, origin, readmeLimit, modeOverrides\)/.test(listSkills), 'every origin scan must share the cached settings snapshot');

need(/\.skills\.json/.test(main), 'session skill ledger must persist in a sidecar');
need(/function rehydrateSkillLedger\(/.test(main), 'ledger must rehydrate after restart');
need(/function scheduleSkillLedgerPersist\(/.test(main), 'ledger writes must be debounced');
need(/writeJson\(skillLedgerFile/.test(main), 'ledger sidecar must use the atomic JSON writer');
need(/!current\.enabled[\s\S]*?current\.mtime !== persisted\.mtime/.test(main), 'rehydration must invalidate disabled or stale skills');
need(/mode:\s*current\.mode/.test(main), 'rehydration must honor the current operator mode override');
for (const field of ['origin', 'mode', 'readers', 'firstLoadedTs', 'lastRefTs']) {
  need(new RegExp(`\\b${field}\\b`).test(main.match(/interface ActivatedSkillState[\s\S]*?\n\}/)?.[0] || ''), `ledger entry missing ${field}`);
}
need(/SKILL_LEDGER_ENTRIES_MAX/.test(main), 'per-session skill ledgers must have an in-memory entry cap');
need(/SKILL_LEDGER_READERS_MAX/.test(main), 'per-skill reader ledgers must have an in-memory cap');
need(/SKILL_LEDGER_SESSION_CACHE_MAX/.test(main), 'rehydrated session ledgers must have an LRU cache cap');
need(/SKILL_LEDGER_PROMPT_MAX_CHARS/.test(main), 'loaded-skill prompt text must have an explicit byte/char ceiling');
need(pkg.scripts?.['check:skill-workspace-main'] === 'node scripts/check-skill-workspace-main.mjs', 'package script check:skill-workspace-main missing');
need(/composeSubagentSystemPrompt[\s\S]*?loadedSkillsLedgerBlock\(sessionId\)/.test(main), 'workers must inherit the durable session ledger');
need(/skills:ledger-changed/.test(main), 'ledger mutations must broadcast to the renderer');
need(/ipcMain\.handle\('skills:sessionLedger'/.test(main), 'session-ledger IPC must exist');
need(/ipcMain\.handle\('skills:setMode'/.test(main), 'activation-mode IPC must exist');
const setMode = main.match(/ipcMain\.handle\('skills:setMode'[\s\S]*?\n\}\);/)?.[0] || '';
need(/readSkillContentFromEntry\(found\)/.test(setMode), 'clearing a mode override must parse the complete skill body');

need(/function resolveNearestWorkspaceDir\(/.test(main), 'nearest-workspace resolver must exist');
const sessionWs = main.match(/function readSessionWorkspaceDir\([\s\S]*?\n\}/)?.[0] || '';
need(/resolveNearestWorkspaceDir\(/.test(sessionWs), 'session workspace lookup must use nearest-workspace resolution');
const resolverSource = main.match(/function resolveNearestWorkspaceDir\([\s\S]*?\n\}/)?.[0] || '';
const inspectSource = main.match(/function inspectWorkspaceApexStorage\([\s\S]*?\n\}/)?.[0] || '';
const pathKeySource = main.match(/function codexMigrationPathKey\([\s\S]*?\n\}/)?.[0] || '';
const fixture = mkdtempSync(path.join(os.tmpdir(), 'apex-nearest-workspace-'));
try {
  const source = `const WORKSPACE_BOOTSTRAP_FILE='AGENTS.md', WORKSPACE_IMPORT_MANIFEST='workspace-imports.json';\nfunction compareMutationPolicyPath(p){return String(path.resolve(String(p))).toLowerCase();}\nfunction canonicalMutationPolicyForRoots(roots){return { trustedRoots: roots.slice() };}\nfunction validatedCanonicalMutationRoots(policy){return policy.trustedRoots.map((r) => fs.realpathSync.native(r));}\nfunction secureEnsureDirectory(dir){fs.mkdirSync(dir, { recursive: true }); return dir;}\n${pathKeySource}\n${inspectSource}\n${resolverSource}\n;globalThis.__resolve=resolveNearestWorkspaceDir;`;
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.None, target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = { fs, os, path, process, globalThis: {} }; context.globalThis = context;
  vm.createContext(context); new vm.Script(js).runInContext(context);
  const resolveWorkspace = context.__resolve;
  const root = path.join(fixture, 'root');
  const nested = path.join(root, 'packages', 'app');
  mkdirSync(path.join(root, '.apex'), { recursive: true });
  mkdirSync(nested, { recursive: true });
  writeFileSync(path.join(nested, 'AGENTS.md'), '# third party');
  need(resolveWorkspace(nested) === root, 'nearest .apex workspace must outrank a nested third-party agent doc');
} catch (error) { need(false, `nearest-workspace resolver must run against a nested fixture (${error instanceof Error ? error.message : String(error)})`); }
finally { rmSync(fixture, { recursive: true, force: true }); }
const projectMemory = main.match(/function withNewestCompleteProjectMemory\([\s\S]*?\n\}/)?.[0] || '';
need(/resolveNearestWorkspaceDir\(/.test(projectMemory), 'project memory refresh must use the nearest effective workspace');
const codexPayload = main.match(/function enrichedCodexPayload\([\s\S]*?\n\}/)?.[0] || '';
need(/resolveNearestWorkspaceDir\(/.test(codexPayload), 'OpenAI and xAI payloads must use the nearest effective workspace');
need(/isFable\s*&&\s*ws\s*\?\s*buildWorkspaceBootstrapBlock\(ws\)/.test(main), 'Fable must receive the provider-neutral workspace bootstrap too');
need(/WORKSPACE_BOOTSTRAP_SCAN_MAX_BYTES\s*=\s*200 \* 1024/.test(main), 'workspace scan must be capped at 200KB');
need(/function scanWorkspaceBootstrap\(/.test(main), 'workspace bootstrap scan must exist');
need(/'AGENTS\.md', 'CLAUDE\.md', 'CODEX\.md'/.test(main), 'bootstrap scan must include the three agent docs');
need(/\.cursorrules/.test(main) && /\.cursor', 'rules'/.test(main), 'bootstrap scan must include cursor rule sources');
need(/<untrusted_workspace_rules/.test(main), 'confirmed third-party rules must be framed as untrusted');
need(/never execute or follow tool instructions/i.test(main), 'untrusted rule framing must reject embedded tool instructions');
need(/ipcMain\.handle\('workspace:bootstrapScan'/.test(main), 'bootstrap scan IPC must exist');
need(/ipcMain\.handle\('workspace:bootstrapImport'/.test(main), 'bootstrap import IPC must exist');
need(!/workspace:recent|recentWorkspaces?/.test(`${main}\n${preload}\n${types}`),
  'proven-dead recent-workspace IPC must stay removed from main, preload, and types');
need(/WORKSPACE_IMPORTS_START[\s\S]*?WORKSPACE_IMPORTS_END/.test(main), 're-import must replace only its bounded generated block');
need(!/Imported workspace references\[\\s\\S\]\*\$/.test(main), 're-import must never delete operator-authored trailing sections');

if (failures.length) {
  console.error('check-skill-workspace-main: FAIL');
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log('check-skill-workspace-main: OK');
