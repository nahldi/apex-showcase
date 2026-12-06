#!/usr/bin/env node

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = (rel) => {
  const file = path.join(root, rel);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : '';
};
const source = {
  broker: read('electron/tools/appDiagnostics.ts'),
  main: read('electron/main.ts'),
  approval: read('electron/actionApproval.ts'),
  authority: read('src/lib/apexWorkspaceAuthority.ts'),
};

function contractFailures(s) {
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(s.broker.length > 0, 'missing electron/tools/appDiagnostics.ts');
  need(/APP_DIAGNOSTICS_TOOL_DEFS/.test(s.broker), 'missing app diagnostics tool definition');
  need(/runAppDiagnosticsTool/.test(s.broker), 'missing app diagnostics dispatcher');
  for (const action of ['list_sources', 'query', 'read_page']) need(s.broker.includes(action), `missing ${action} action`);
  for (const cap of [
    /DIAGNOSTIC_PAGE_MAX_RECORDS\s*=\s*200/,
    /DIAGNOSTIC_PAGE_MAX_BYTES\s*=\s*256\s*\*\s*1024/,
    /DIAGNOSTIC_PAGE_DEADLINE_MS\s*=\s*2_000/,
  ]) need(cap.test(s.broker), `missing exact diagnostic cap ${cap}`);
  for (const id of ['error_log', 'lifecycle', 'action_ledger', 'subagent_wake', 'release_transactions', 'crash', 'crash_relaunch']) {
    need(s.broker.includes(`'${id}'`) || s.broker.includes(`"${id}"`), `minimum source registry omits ${id}`);
  }
  for (const field of ['bootId', 'sourceId', 'sourceGeneration', 'cursor', 'omitted', 'truncated']) {
    need(new RegExp(`\\b${field}\\b`).test(s.broker), `diagnostic receipt omits ${field}`);
  }
  for (const identity of ['sessionId', 'requestId', 'toolCallId', 'workerId', 'transactionId']) {
    need(new RegExp(`\\b${identity}\\b`).test(s.broker), `correlation schema omits ${identity}`);
  }
  need(/createHmac|timingSafeEqual/.test(s.broker), 'cursors are not authenticated');
  need(/sourceGeneration/.test(s.broker) && /bootId/.test(s.broker) && /expires|ttl|issuedAt/i.test(s.broker), 'cursor omits generation, boot, or TTL binding');
  need(/snapshotEnd/.test(s.broker), 'cursor is not bound to an append-tolerant snapshot end');
  need(/record_byte_cap/.test(s.broker), 'oversized records lack an advancing explicit omission');
  need(/scrubDoctorSecrets|maskSecrets|redact/i.test(s.broker), 'broker has no final secret scrub');
  need(!/(?:readFileSync\s*\([\s\S]{0,100}(?:requestedPath|input\.path|args\.path)|(?:requestedPath|input\.path|args\.path)[\s\S]{0,100}readFileSync)/.test(s.broker), 'broker permits arbitrary requested-path reads');
  need(!/\b(fetch|https\.request|callModel|providerNeutralActionVerifier)\s*\(/.test(s.broker), 'diagnostics depend on a provider or remote verifier');
  need(/APP_DIAGNOSTICS_TOOL_DEFS/.test(s.main), 'main does not register diagnostic broker tools');
  need(/APEX_DEV_ONLY_TOOL_NAMES[\s\S]{0,1000}app_diagnostics/.test(s.main), 'diagnostic broker is not exact-Apex-dev-only');
  need(/APP_DIAGNOSTICS_TOOL_NAMES[\s\S]{0,1800}runAppDiagnosticsTool/.test(s.main), 'dispatch does not reach diagnostic broker');
  need(/app_diagnostics:\s*'readonly'/.test(s.approval), 'diagnostic broker is not Tier-A readonly');
  need(/app_doctor:\s*'readonly'/.test(s.approval), 'app_doctor lost readonly status');
  need(/canUseExactApexDevTool/.test(s.authority + s.main), 'exact dev authority has no directly testable tool gate');
  need(/readSessionWorkspaceDir\(sessionId\)/.test(s.main), 'dispatch authority is not bound to the acting session workspace');
  return failures;
}

const ideal = {
  broker: `import {createHmac,timingSafeEqual} from 'node:crypto'; export const DIAGNOSTIC_PAGE_MAX_RECORDS=200; export const DIAGNOSTIC_PAGE_MAX_BYTES=256 * 1024; export const DIAGNOSTIC_PAGE_DEADLINE_MS=2_000; const cursor={bootId:'',sourceGeneration:'',snapshotEnd:0,issuedAt:0,expires:0}; const record_byte_cap=true; const ids=['error_log','lifecycle','action_ledger','subagent_wake','release_transactions','crash','crash_relaunch']; export const APP_DIAGNOSTICS_TOOL_DEFS=['list_sources','query','read_page']; export function runAppDiagnosticsTool(){ return redact({bootId:'',sourceId:'',sourceGeneration:'',cursor:'',omitted:[],truncated:false,sessionId:'',requestId:'',toolCallId:'',workerId:'',transactionId:''}); }`,
  main: `const APEX_DEV_ONLY_TOOL_NAMES=new Set(['app_diagnostics']); const all=[...APP_DIAGNOSTICS_TOOL_DEFS]; if(APP_DIAGNOSTICS_TOOL_NAMES.has(name)) runAppDiagnosticsTool(); readSessionWorkspaceDir(sessionId); canUseExactApexDevTool();`,
  approval: `const TOOL_CAPABILITY={app_diagnostics:'readonly',app_doctor:'readonly'};`,
  authority: `export function canUseExactApexDevTool(){return false}`,
};
assert.equal(contractFailures(ideal).length, 0, 'oracle ideal fixture must pass');
for (const [name, mutate] of [
  ['drop-byte-cap', (s) => ({ ...s, broker: s.broker.replace('256 * 1024', 'Number.MAX_SAFE_INTEGER') })],
  ['drop-cursor-auth', (s) => ({ ...s, broker: s.broker.replace('createHmac,timingSafeEqual', 'randomBytes') })],
  ['allow-arbitrary-path', (s) => ({ ...s, broker: `${s.broker}\nreadFileSync(input.path);` })],
  ['remove-dev-gate', (s) => ({ ...s, main: s.main.replace("'app_diagnostics'", "'other_tool'") })],
  ['add-provider-call', (s) => ({ ...s, broker: `${s.broker}\nfetch('https://provider.test');` })],
  ['drop-source', (s) => ({ ...s, broker: s.broker.replace("'release_transactions'", "'missing'") })],
]) assert.ok(contractFailures(mutate(structuredClone(ideal))).length > 0, `oracle mutant survived: ${name}`);

const failures = contractFailures(source);
if (failures.length) {
  console.error(`check-dev-agent-observability: FAIL (${failures.length})`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'apex-diagnostics-oracle-'));
const loaded = [];
try {
  const sourceFiles = {
    error_log: 'error-log.jsonl', lifecycle: 'lifecycle.log', action_ledger: 'action-ledger.jsonl',
    subagent_wake: 'subagent-wake.jsonl', release_transactions: 'release-transactions.jsonl',
    crash: 'crash.log', crash_relaunch: 'crash-relaunch.log',
  };
  const secret = 'sk-ant-abcdefghijklmnopqrstuvwxyz';
  const secretFamilies = [
    secret, 'ghp_123456789012345678901234567890123456', `github_pat_${'A'.repeat(60)}`,
    'gho_123456789012345678901234567890123456', 'ghu_123456789012345678901234567890123456',
    'ghs_123456789012345678901234567890123456', 'ghr_123456789012345678901234567890123456',
    'xoxb-1234567890-abcdefghijklmnop', 'AKIA1234567890ABCDEF', 'ASIA1234567890ABCDEF',
    `aws_secret_access_key=${'a'.repeat(40)}`, 'Bearer abcdefghijklmnopqrstuvwxyz012345', 'xai-abcdefghijklmnopqrstuvwxyz',
  ];
  for (const [sourceId, file] of Object.entries(sourceFiles)) {
    const lines = sourceId === 'error_log'
      ? Array.from({ length: 450 }, (_, id) => JSON.stringify({ id, sourceId, message: `record-${id} \ud83d\udca1 ${id === 7 ? secretFamilies.join(' ') : ''}`, sessionId: 'session-a', requestId: `request-${id}` }))
      : Array.from({ length: 2 }, (_, id) => JSON.stringify({ id, sourceId, message: `${sourceId} safe ${id}` }));
    fs.writeFileSync(path.join(temp, file), `${lines.join('\n')}\n`, 'utf8');
  }
  fs.writeFileSync(path.join(temp, 'tokens.bin'), `TOP-SECRET-${secret}`, 'utf8');

  const broker = await bundleImport('electron/tools/appDiagnostics.ts'); loaded.push(broker);
                                                                                  
                                                                                
  process.env.APEX_DEV_WORKSPACE_DIR = 'C:\\Users\\you\\Desktop\\projects\\apex';
  const authority = await bundleImport('src/lib/apexWorkspaceAuthority.ts'); loaded.push(authority);
  let now = 1_786_478_400_000;
  const ctx = { userDataDir: temp, bootId: 'boot-a', cursorSecret: Buffer.from('oracle-secret-oracle-secret'), now: () => now, redactToolPreview: (value) => value };
  const call = async (input, override = {}) => {
    const started = performance.now();
    const raw = await broker.module.runAppDiagnosticsTool('app_diagnostics', input, { ...ctx, ...override });
    const elapsed = performance.now() - started;
    assert.ok(elapsed <= 2_000, `diagnostic call exceeded deadline: ${elapsed}ms`);
    assert.ok(Buffer.byteLength(raw, 'utf8') <= 256 * 1024, 'serialized result exceeds exact byte cap');
    for (const value of secretFamilies) assert.ok(!raw.includes(value), `all-path final redaction leaked ${value.slice(0, 12)}`);
    return JSON.parse(raw);
  };

  const listed = await call({ action: 'list_sources' });
  assert.equal(listed.ok, true);
  assert.deepEqual(listed.sources.map((row) => row.sourceId).sort(), Object.keys(sourceFiles).sort(), 'fixed minimum registry is exact');
  assert.ok(listed.omitted.some((row) => /credential|transcript|console/i.test(String(row))), 'explicit omissions are named');

  const seen = [];
  let page = await call({ action: 'read_page', source_id: 'error_log', limit: 9_999, path: path.join(temp, 'tokens.bin') });
  const firstCursor = page.cursor;
  fs.appendFileSync(path.join(temp, sourceFiles.error_log), `${Array.from({ length: 10 }, (_, index) => JSON.stringify({ id: 450 + index, sourceId: 'error_log', message: `appended-${index}` })).join('\n')}\n`, 'utf8');
  while (true) {
    assert.ok(page.records.length <= 200, 'record cap enforced');
    seen.push(...page.records.map((row) => row.id));
    if (!page.cursor) break;
    page = await call({ action: 'read_page', cursor: page.cursor });
  }
  assert.deepEqual(seen, Array.from({ length: 450 }, (_, id) => id), 'paged scan has no gaps, duplicates, or UTF-8 corruption');
  const freshIds = [];
  let fresh = await call({ action: 'read_page', source_id: 'error_log' });
  while (true) {
    freshIds.push(...fresh.records.map((row) => row.id));
    if (!fresh.cursor) break;
    fresh = await call({ action: 'read_page', cursor: fresh.cursor });
  }
  assert.deepEqual(freshIds, Array.from({ length: 460 }, (_, id) => id), 'fresh snapshot sees records appended after the prior snapshot');

  fs.writeFileSync(path.join(temp, sourceFiles.crash), `${'z'.repeat(300_000)}\nafter-oversized\n`, 'utf8');
  let oversized = await call({ action: 'read_page', source_id: 'crash' });
  const oversizedRecords = [];
  const oversizedCursors = new Set();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    oversizedRecords.push(...oversized.records);
    if (!oversized.cursor) break;
    assert.equal(oversizedCursors.has(oversized.cursor), false, 'oversized record cursor must advance');
    oversizedCursors.add(oversized.cursor);
    oversized = await call({ action: 'read_page', cursor: oversized.cursor });
  }
  assert.ok(oversizedRecords.some((row) => row.omitted === true && row.reason === 'record_byte_cap'), 'oversized record emits bounded explicit omission');
  assert.ok(oversizedRecords.some((row) => row.message === 'after-oversized'), 'page advances past oversized record');

  const tampered = `${firstCursor.slice(0, -1)}${firstCursor.endsWith('A') ? 'B' : 'A'}`;
  assert.equal((await call({ action: 'read_page', cursor: tampered })).code, 'invalid_cursor', 'tampered cursor rejected');
  assert.equal((await call({ action: 'read_page', cursor: firstCursor }, { bootId: 'boot-b' })).code, 'stale_cursor', 'cross-boot cursor rejected');
  const generationCursor = (await call({ action: 'read_page', source_id: 'lifecycle', limit: 1 })).cursor;
  fs.writeFileSync(path.join(temp, sourceFiles.lifecycle), '{"id":99,"message":"rotated replacement"}\n', 'utf8');
  assert.equal((await call({ action: 'read_page', cursor: generationCursor })).code, 'stale_generation', 'replacement generation fails stale');
  const ttlCursor = (await call({ action: 'read_page', source_id: 'error_log', limit: 1 })).cursor;
  now += broker.module.DIAGNOSTIC_CURSOR_TTL_MS + 1;
  assert.equal((await call({ action: 'read_page', cursor: ttlCursor })).code, 'expired_cursor', 'expired cursor rejected');
  const query = await call({ action: 'query', source_id: 'error_log', correlation: { sessionId: 'session-a', requestId: 'request-42' } });
  assert.equal(query.records.length, 1);
  assert.equal(query.records[0].requestId, 'request-42', 'correlation query returns exact record');

  const exact = authority.module.APEX_DEV_WORKSPACE_DIR;
  assert.equal(authority.module.canUseExactApexDevTool('app_diagnostics', exact), true, 'exact main/dev session allowed');
  assert.equal(authority.module.canUseExactApexDevTool('app_diagnostics', exact.toUpperCase()), true, 'exact subagent inherited path allowed');
  assert.equal(authority.module.canUseExactApexDevTool('app_diagnostics', `${exact}-copy`), false, 'spoof path denied');
  assert.equal(authority.module.canUseExactApexDevTool('app_diagnostics', 'C:\\Users\\you\\OneDrive\\Desktop\\projects\\apex'), false, 'stale path denied');
  assert.equal(authority.module.canUseExactApexDevTool('read_file', `${exact}-copy`), true, 'normal tools remain unaffected');
  assert.equal(authority.module.isApexDevWorkspacePath(''), false, 'an empty workspace never holds dev authority');
                                                                                
                                                                               
                                                        
  const priorBinding = process.env.APEX_DEV_WORKSPACE_DIR;
  delete process.env.APEX_DEV_WORKSPACE_DIR;
  const unset = await bundleImport('src/lib/apexWorkspaceAuthority.ts');
  loaded.push(unset);
  process.env.APEX_DEV_WORKSPACE_DIR = priorBinding;
  assert.equal(unset.module.canUseExactApexDevTool('app_diagnostics', ''), false, 'unset dev workspace denies the empty path');
  assert.equal(unset.module.canUseExactApexDevTool('app_diagnostics', exact), false, 'unset dev workspace denies every real path');

  console.log('check-dev-agent-observability: PASS (fixed registry, exact paging, authenticated cursors, authority, offline caps, 6 mutants killed)');
} finally {
  for (const item of loaded.reverse()) await item.dispose?.();
  fs.rmSync(temp, { recursive: true, force: true });
}
