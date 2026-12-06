import fs from 'node:fs';

const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const e2e = fs.readFileSync('scripts/codex-subagent-e2e.mjs', 'utf8').replace(/\r\n/g, '\n');
let failed = false;

function check(condition, message) {
  if (condition) return;
  failed = true;
  console.error(`FAIL: ${message}`);
}

const disabledNativeToolFeatures = [
  'multi_agent', 'multi_agent_v2',
  'browser_use', 'browser_use_external', 'browser_use_full_cdp_access',
  'computer_use', 'image_generation', 'standalone_web_search',
  'apps', 'tool_call_mcp_elicitation',
];
const disabledFeatureBlock = main.match(/const CODEX_DISABLED_NATIVE_TOOL_FEATURES\s*=\s*\[([\s\S]*?)\];/)?.[1] || '';
for (const feature of disabledNativeToolFeatures) {
  check(disabledFeatureBlock.includes(`'${feature}'`), `Codex app-server must disable native ${feature}`);
}
for (const feature of ['shell_tool', 'shell_snapshot']) {
  check(!disabledFeatureBlock.includes(`'${feature}'`), `Codex app-server must enable managed native ${feature}`);
}
check(/mcp_servers=\{\}/.test(main), 'Codex app-server must suppress private MCP servers in favor of Apex dynamic tools');
check(/Apex is the sole worker orchestrator/.test(main), 'the mandatory host contract must name Apex as sole worker orchestrator');
check(/spawn_subagent\(s\)/.test(main), 'the host contract must require Apex spawn_subagent(s)');
check(/const hostNotice = providerHostNotice\(payload\);\s*const runtimeBlock = providerRuntimeBlock\(payload\);\s*const mandatoryPayload/.test(main), 'provider host identity must be composed outside optional enrichment');
check(/const mandatoryPayload = \{ \.\.\.payload, system: \[hostNotice, runtimeBlock/.test(main) && /catch \{\s*return mandatoryPayload/.test(main), 'optional enrichment failure must retain mandatory host identity');
check(/OPENAI_HOST_BEHAVIOR_EPOCH\s*=\s*4/.test(main), 'OpenAI host behavior epoch must be rolled');
check(/replaceForHostBehaviorEpoch/.test(main) && /hostBehaviorEpoch: OPENAI_HOST_BEHAVIOR_EPOCH/.test(main), 'stale OpenAI threads must roll and persist the new epoch');
check(/function isUnmanagedCodexAgentItem/.test(main), 'Codex native collaboration events must be detected');
check(/function isUnmanagedCodexNativeToolItem/.test(main), 'unmanaged Codex MCP, web, and image items must be detected as leaks');
check(/Unmanaged Codex native tool activity/.test(main), 'native Codex tool leaks must emit a visible Workflow warning');
check(/private async handleCodexApprovalRequest/.test(main) && /gateCodexApproval/.test(main), 'native command/file approvals must route through Apex safety');
check(/const ok = status === 'completed'/.test(main) && /Codex applied \$\{count\} native file change/.test(main), 'native file changes must use app-server terminal status as the authoritative receipt');
check(!/routeNativeFileChange|translateCodexFileChanges/.test(main), 'completed native file changes must never be applied a second time by Apex');
check(/Unmanaged Codex worker activity/.test(main) && /phase:\s*'error'/.test(main), 'unmanaged Codex activity must emit a visible Workflow warning');
check(/workflow\.recent\(sid\)/.test(e2e), 'Codex subagent E2E must inspect the Apex workflow registry');
check(/function parseApexSpawnResult/.test(e2e), 'Codex subagent E2E must parse the actual Apex spawn result');
check(/spawnedAgentPhases/.test(e2e) && /nativeCollaboration/.test(e2e), 'Codex subagent E2E must require the spawned agent registry events and reject native collaboration');
check(/spawnResultJobId/.test(e2e) && /spawnResultWorkerOk/.test(e2e), 'Codex subagent E2E must require a concrete Apex job id and worker result');
check(/agent_id:\s*j\.agentId/.test(main), 'subagent job results must expose the exact workflow agent id for correlation');
check(/spawnResultAgentId/.test(e2e) && /phasesByAgent\.get\(spawnResultAgentId\)/.test(e2e), 'Codex subagent E2E must correlate start+done to the workflow agent returned by the current spawn');
check(!/\.find\(\(\[, phases\]\) => phases\.has\('start'\) && phases\.has\('done'\)\)/.test(e2e), 'Codex subagent E2E must not accept an unrelated historical workflow agent');

if (failed) process.exit(1);
console.log('apex Codex orchestration contract OK');
