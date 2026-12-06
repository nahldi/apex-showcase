                                                                             
                                                                                  
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
let fails = 0;
function assert(cond, msg) {
  if (!cond) {
    console.error('FAIL: ' + msg);
    fails++;
  }
}

const main = read('electron/main.ts');
const chatPane = read('src/components/ChatPane.tsx');
const pkg = read('package.json');

assert(/WORKSPACE_BOOTSTRAP_FILE\s*=\s*'AGENTS\.md'/.test(main), 'bootstrap file constant must be AGENTS.md');
assert(/function inspectWorkspaceApexStorage\(workspaceRaw: string, createApex: boolean\)/.test(main), 'inspectWorkspaceApexStorage (bootstrap path resolver) must exist');
assert(/const apexDir = path\.join\(workspace, '\.apex'\);[\s\S]{0,200}path\.join\(apexDir, WORKSPACE_BOOTSTRAP_FILE\)/.test(main), 'bootstrap must live under .apex, not project root');
assert(/function ensureWorkspaceBootstrap\(/.test(main), 'ensureWorkspaceBootstrap must exist');
assert(/function buildWorkspaceBootstrapBlock\(workspaceDir\?: string\)/.test(main), 'buildWorkspaceBootstrapBlock must exist');
assert(/ensureWorkspaceBootstrap\(workspaceDir/.test(main), 'persona/bootstrap prompt path must ensure the workspace scaffold');
assert(/<workspace_bootstrap/.test(main), 'system prompt must include a workspace_bootstrap block');

assert(/name:\s*'workspace_bootstrap'/.test(main), 'TOOL_DEFS must expose workspace_bootstrap');
assert(/workspace_bootstrap:\s*'low'/.test(main), 'workspace_bootstrap must be low risk');
assert(/if \(name === 'workspace_bootstrap'\)/.test(main), 'runTool must dispatch workspace_bootstrap');
assert(/workspace_bootstrap/.test(main.match(/const CODEX_EAGER_DYNAMIC_TOOL_NAMES[\s\S]*?\]\);/)?.[0] || ''), 'Codex must get workspace_bootstrap eagerly');

assert(/persona_update/.test(main) && /\.apex\/AGENTS\.md/.test(main), 'bootstrap text must point agents at persona_update and .apex/AGENTS.md');
assert(/Do not auto-create root CLAUDE\.md, CODEX\.md, or AGENTS\.md/.test(main), 'bootstrap must explicitly avoid root doc spam');
const subagentIdentity = main.match(/<subagent_workspace_identity>[\s\S]*?<\/subagent_workspace_identity>/)?.[0] || '';
assert(/\.apex\/AGENTS\.md/.test(subagentIdentity), 'subagent identity block must mention .apex/AGENTS.md');
assert(/workspace_bootstrap/.test(subagentIdentity), 'subagent identity block must tell workers to bootstrap when missing');

assert(/'CLAUDE\.md', 'AGENTS\.md', 'CODEX\.md'/.test(chatPane), 'renderer prompt builder must consider CLAUDE.md, AGENTS.md, and CODEX.md');
assert(/12_000 - memoryChars/.test(chatPane), 'renderer workspace memory must have a small total cap');
assert(/Math\.min\(5_000, remaining\)/.test(chatPane), 'renderer workspace memory must have a small per-file cap');
assert(!/slice\(0, 16_000\)/.test(chatPane), 'renderer must not inject one large CLAUDE.md blob');

assert(/"check:workspace-bootstrap":\s*"node scripts\/check-workspace-bootstrap\.mjs"/.test(pkg), 'package.json must register check:workspace-bootstrap');

if (fails) {
  console.error(`\n${fails} workspace bootstrap check(s) failed.`);
  process.exit(1);
}
console.log('check-workspace-bootstrap: OK');
