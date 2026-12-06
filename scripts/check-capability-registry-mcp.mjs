#!/usr/bin/env node
                                                                              

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import ts from 'typescript';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const source = readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const preload = readFileSync(join(root, 'electron', 'preload.ts'), 'utf8').replace(/\r\n/g, '\n');
let failures = 0;
const fail = (message) => { console.error('FAIL:', message); failures++; };
const ok = (message) => console.log('  ok:', message);

let cachedFunctionText = null;
let cachedFunctions = new Map();
function functionSource(text, name) {
  if (text !== cachedFunctionText) {
    const file = ts.createSourceFile('capability-registry-guard.ts', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const functions = new Map();
    const visit = (node) => {
      if (ts.isFunctionDeclaration(node) && node.name && !functions.has(node.name.text)) {
        functions.set(node.name.text, text.slice(node.getStart(file), node.end));
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    cachedFunctionText = text;
    cachedFunctions = functions;
  }
  return cachedFunctions.get(name) || '';
}

function registryRiskBehaviorIssues(text) {
  const helper = functionSource(text, 'registryDisplayRiskForAction');
  if (!helper) return ['registryDisplayRiskForAction is present'];
  try {
    const js = ts.transpileModule(`${helper}\nreturn registryDisplayRiskForAction;`, {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None },
    }).outputText;
    const classify = new Function(js)();
    const cases = [['A', 'low'], ['B', 'high'], ['C', 'high']];
    return cases.flatMap(([tier, expected]) => classify({ tier }) === expected
      ? []
      : [`registry display maps Tier ${tier} to ${expected}`]);
  } catch (error) {
    return [`registry display helper executes: ${error instanceof Error ? error.message : String(error)}`];
  }
}

function audit(text, quiet = false, preloadText = preload) {
  const body = functionSource(text, 'buildCapabilityRegistry');
  const issues = registryRiskBehaviorIssues(text);
  const check = (condition, message) => {
    if (!condition) issues.push(message);
    else if (!quiet) ok(message);
  };
  check(!!body, 'buildCapabilityRegistry is present');
  check(/const mcpDefs = collectMcpToolDefs\(opts\.sessionId\);/.test(body), 'live MCP defs are collected once');
  check(/\.\.\.\(TOOL_DEFS as any\[\]\)\.map\(\(tool\) => \(\{ tool, source: 'native' as const \}\)\)/.test(body), 'native defs enter the merged catalog');
  check(/\.\.\.mcpDefs\.map\(\(tool\) => \(\{ tool, source: 'mcp' as const \}\)\)/.test(body), 'MCP defs enter the merged catalog');
  check(/const seen = new Set<string>\(\)/.test(body) && /if \(seen\.has\(name\)\) return null;\s*seen\.add\(name\);/.test(body), 'merged entries dedupe by name');
  check(/if \(names\.size && !names\.has\(name\)\) return null;/.test(body), 'one names filter covers MCP and native entries');
  check(/const mcpRisk = source === 'mcp'\s*\? classifyActionRisk\(name,/.test(body), 'MCP display risk calls the real action classifier');
  check(/mcpAnnotations \? \{ mcpAnnotations \} : \{\}/.test(body), 'classifier input carries only captured sanitized MCP annotations');
  check(/const risk = mcpRisk \? registryDisplayRiskForAction\(mcpRisk\) : riskForTool\(name\);/.test(body), 'Tier A maps low while Tier B/C map high');
  check(/risk_tier: mcpRisk\?\.tier/.test(body), 'entries expose the exact MCP classifier tier');
  check(/risk_reason: mcpRisk \? mcpRisk\.reasons\[0\] \|\| mcpRisk\.summary : undefined/.test(body), 'entries expose the exact MCP classifier reason');
  check(/permission_requirement: permissionRequirementForTool\(name\)/.test(body), 'registry keeps the real MCP approval gate fail-closed');
  check(/risk_tier\?: 'A' \| 'B' \| 'C'/.test(preloadText), 'preload registry type exposes the exact MCP tier');
  check(/risk_reason\?: string/.test(preloadText), 'preload registry type exposes the MCP classifier reason');
  check(/source,\s*mcp_server: source === 'mcp' \? mcpServerByToolName\.get\(name\) \?\? null : undefined/.test(body), 'entries expose source and exact MCP server');
  check(/input_schema: includeSchemas \? schema : undefined/.test(body), 'include_schemas applies after merge');
  check(/\.filter\(Boolean\)\s*\.slice\(0, limit\)/.test(body), 'limit applies to the final filtered catalog');
  check(/returned: entries\.length/.test(body) && /tools: entries/.test(body), 'returned is sourced from tools.length');
  check(/native_tool_count: nativeToolNames\.size/.test(body), 'native summary count is unique and stable');
  check(/mcp_first_class_tool_count: mcpToolNames\.size/.test(body), 'MCP summary count is unique and stable');
  check(/const mcpServerByToolName = new Map<string, string>\(\)/.test(body), 'MCP server mapping degrades without throwing');
  return issues;
}

const realIssues = audit(source);
for (const issue of realIssues) fail(issue);

function mutation(label, from, to, expectedIssue = null) {
  const occurrences = source.split(from).length - 1;
  if (occurrences !== 1) { fail(`mutation anchor count for ${label}: expected 1, got ${occurrences}`); return; }
  const changed = source.replace(from, to);
  if (changed === source) { fail('mutation anchor missing: ' + label); return; }
  const issues = audit(changed, true);
  if (issues.length === 0) fail('mutation escaped guard: ' + label);
  else if (expectedIssue && !issues.includes(expectedIssue)) fail(`mutation missed expected invariant for ${label}: ${expectedIssue}`);
  else ok('mutation tooth: ' + label);
}

mutation(
  'TOOL_DEFS-only entries fail',
  "    ...mcpDefs.map((tool) => ({ tool, source: 'mcp' as const })),",
  '',
);
mutation(
  'dropping MCP names filter fails',
  '      if (names.size && !names.has(name)) return null;',
  "      if (source === 'native' && names.size && !names.has(name)) return null;",
);
mutation(
  'disconnecting MCP from classifyActionRisk fails',
  "      const mcpRisk = source === 'mcp'",
  "      const mcpRisk = false && source === 'mcp'",
);
mutation(
  'dropping annotations from classifier input fails',
  '          mcpAnnotations ? { mcpAnnotations } : {},',
  '          {},',
  'classifier input carries only captured sanitized MCP annotations',
);
mutation(
  'mapping Tier B to low fails behavior check',
  "  return risk.tier === 'A' ? 'low' : 'high';",
  "  return risk.tier === 'C' ? 'high' : 'low';",
);
mutation(
  'dropping exact risk tier fails',
  '        risk_tier: mcpRisk?.tier,',
  '',
);
mutation(
  'dropping exact risk reason fails',
  '        risk_reason: mcpRisk ? mcpRisk.reasons[0] || mcpRisk.summary : undefined,',
  '',
);
mutation(
  'making registry permission follow display risk fails',
  '        permission_requirement: permissionRequirementForTool(name),',
  "        permission_requirement: risk === 'low' ? 'allowed' : permissionRequirementForTool(name),",
);

function preloadMutation(label, from, to) {
  const changed = preload.replace(from, to);
  if (changed === preload) { fail('mutation anchor missing: ' + label); return; }
  if (audit(source, true, changed).length === 0) fail('mutation escaped guard: ' + label);
  else ok('mutation tooth: ' + label);
}
preloadMutation('dropping preload risk tier fails', "risk_tier?: 'A' | 'B' | 'C'; ", '');
preloadMutation('dropping preload risk reason fails', 'risk_reason?: string; ', '');

if (failures) {
  console.error('check-capability-registry-mcp: ' + failures + ' failure(s)');
  process.exitCode = 1;
} else {
  console.log('check-capability-registry-mcp: PASS');
}
