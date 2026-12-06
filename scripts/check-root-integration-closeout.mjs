import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseReleaseHistory, RELEASE_DETAIL_FALLBACK } from './release-history.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8');

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function functionBody(source, name) {
  const start = source.indexOf(`function ${name}`);
  check(start >= 0, `missing function ${name}`);
  const brace = source.indexOf('{', start);
  let depth = 0;
  let quote = '';
  let escaped = false;
  for (let i = brace; i < source.length; i += 1) {
    const char = source[i];
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'" || char === '`') {
      quote = char;
      continue;
    }
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(brace + 1, i);
    }
  }
  throw new Error(`unterminated function ${name}`);
}

const inferenceStart = main.indexOf('const mcpDefs = collectMcpToolDefs(payload.sessionId, payload.mcpAllowlist);');
const inferenceEnd = main.indexOf('// ---- Prompt caching', inferenceStart);
check(inferenceStart >= 0 && inferenceEnd > inferenceStart, 'missing Claude tool-composition region');
const inference = main.slice(inferenceStart, inferenceEnd);
check(
  /const composedToolDefs = mcpDefs\.length \? \[\.\.\.baseToolDefs, \.\.\.mcpDefs\] : baseToolDefs;/.test(inference),
  'Claude tools must be composed before the OAuth billing filter',
);
check(
  /body\.tools = composedToolDefs;/.test(inference),
  'API-key Claude inference must include dynamically collected MCP tools',
);
check(/accessToken \? filterOAuthSubscriptionTools\(TOOL_DEFS\) : TOOL_DEFS/.test(inference), 'Claude OAuth inference must filter extra-usage tools (ADR 0060)');

const saveProvider = functionBody(main, 'saveProviderAuthStore');
check(/:\s*boolean\s*\{/.test(main.slice(main.indexOf('function saveProviderAuthStore'), main.indexOf('function saveProviderAuthStore') + 140)), 'provider auth save must return persistence truth');
check(/return writeEncryptedCredentialSync\(/.test(saveProvider), 'provider auth save must return the encrypted-write receipt');

const saveHandlerStart = main.indexOf("ipcMain.handle('providerAuth:save'");
const clearHandlerStart = main.indexOf("ipcMain.handle('providerAuth:clear'");
const handlerEnd = main.indexOf("ipcMain.handle('account:rateLimits'", clearHandlerStart);
check(saveHandlerStart >= 0 && clearHandlerStart > saveHandlerStart && handlerEnd > clearHandlerStart, 'missing provider auth handlers');
const saveHandler = main.slice(saveHandlerStart, clearHandlerStart);
const clearHandler = main.slice(clearHandlerStart, handlerEnd);
for (const [label, handler] of [['save', saveHandler], ['clear', clearHandler]]) {
  check(/if \(!saveProviderAuthStore\(store\)\)/.test(handler), `${label} must reject an unpersisted provider auth mutation`);
  check(/ok:\s*false/.test(handler), `${label} must return an honest failure receipt`);
}

const fixture = [
  '## v2.0.0 (2026-08-15)',
  '',
  'No public details were retained.',
  '',
  '## v1.0.0 (2026-08-14)',
  '',
  '- Added a real public feature.',
].join('\n');
const parsed = parseReleaseHistory(fixture, { currentVersion: '1.0.0' });
check(parsed.releases.length === 1, 'releases without public details must be omitted instead of fabricated');
check(parsed.releases[0].version === '1.0.0', 'substantive release must remain visible');
check(JSON.stringify(parsed).includes(RELEASE_DETAIL_FALLBACK) === false, 'public release history must contain no fallback placeholder');

const generated = JSON.parse(fs.readFileSync(path.join(root, 'build', 'generated', 'release-history.json'), 'utf8'));
check(JSON.stringify(generated).includes(RELEASE_DETAIL_FALLBACK) === false, 'generated release history still contains fallback placeholders');

const billingMutant = inference.replace(
  'body.tools = composedToolDefs;',
  'body.tools = baseToolDefs;',
);
check(!/body\.tools = composedToolDefs;/.test(billingMutant), 'dynamic MCP composition mutation tooth did not bite');

console.log('check-root-integration-closeout: PASS (Claude tool composition, credential persistence, release history)');
