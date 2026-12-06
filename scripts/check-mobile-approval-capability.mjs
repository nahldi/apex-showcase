import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const temp = mkdtempSync(join(tmpdir(), 'apex-mobile-approval-cap-'));

function sourceSection(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  if (start < 0) return '';
  const end = source.indexOf(endMarker, start + startMarker.length);
  return source.slice(start, end < 0 ? source.length : end);
}

async function runDynamicChecks() {
  const outfile = join(temp, 'approval-capability.mjs');
  await build({
    entryPoints: ['electron/approvalActionTokens.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });
  const { ApprovalActionTokenRegistry } = await import(
    `${pathToFileURL(outfile).href}?t=${Date.now()}`
  );

  assert.throws(
    () => new ApprovalActionTokenRegistry(0),
    /1ms through 10 minutes/,
    'zero-length credentials must be rejected',
  );
  assert.throws(
    () => new ApprovalActionTokenRegistry(600_001),
    /1ms through 10 minutes/,
    'approval capabilities must never outlive the ten-minute ceiling',
  );

  let now = 1_000;
  const registry = new ApprovalActionTokenRegistry(600_000, () => now);
  assert.throws(
    () => registry.issue(' approval-a'),
    /canonical string/,
    'approval ids must bind exactly rather than being silently normalized',
  );
  const first = registry.issue('approval-a');
  assert.match(first.approved, /^[A-Za-z0-9_-]{32}$/, 'approved token must carry 192 bits as base64url');
  assert.match(first.rejected, /^[A-Za-z0-9_-]{32}$/, 'rejected token must carry 192 bits as base64url');
  assert.notEqual(first.approved, first.rejected, 'sibling decisions need independent credentials');
  assert.equal(first.expiresAt, 601_000, 'token expiry must use the configured bounded TTL');

  assert.equal(registry.consume(first.approved, 'approval-a', 'approved'), true, 'bound decision must succeed once');
  assert.equal(registry.consume(first.approved, 'approval-a', 'approved'), false, 'token replay must fail');
  assert.equal(registry.consume(first.rejected, 'approval-a', 'rejected'), false, 'successful use must revoke sibling');

  const replaced = registry.issue('approval-b');
  const replacement = registry.issue('approval-b');
  assert.equal(registry.consume(replaced.approved, 'approval-b', 'approved'), false, 'reissue must revoke older actions');
  assert.equal(registry.consume(replacement.rejected, 'approval-b', 'rejected'), true, 'new action must remain valid');

  const alteredId = registry.issue('approval-c');
  assert.equal(registry.consume(alteredId.approved, 'approval-other', 'approved'), false, 'token must bind approval id');
  assert.equal(registry.consume(alteredId.approved, 'approval-c', 'approved'), false, 'altered use must burn the credential');
  assert.equal(registry.consume(alteredId.rejected, 'approval-c', 'rejected'), false, 'altered use must revoke sibling');

  const alteredDecision = registry.issue('approval-decision');
  assert.equal(
    registry.consume(alteredDecision.approved, 'approval-decision', 'rejected'),
    false,
    'token must bind the exact decision',
  );
  assert.equal(
    registry.consume(alteredDecision.rejected, 'approval-decision', 'rejected'),
    false,
    'a wrong-decision attempt must revoke the sibling',
  );

  const revoked = registry.issue('approval-revoked');
  assert.equal(registry.revokeApproval('approval-revoked'), 2, 'explicit resolution must revoke both decisions');
  assert.equal(registry.revokeApproval('approval-revoked'), 0, 'revocation must be idempotent');
  assert.equal(registry.consume(revoked.approved, 'approval-revoked', 'approved'), false);

  const expired = registry.issue('approval-d');
  now = expired.expiresAt;
  assert.equal(registry.consume(expired.approved, 'approval-d', 'approved'), false, 'expired token must fail closed');

  const cleared = registry.issue('approval-e');
  registry.clear();
  assert.equal(registry.consume(cleared.approved, 'approval-e', 'approved'), false, 'shutdown clear must revoke all tokens');

  const timerRegistry = new ApprovalActionTokenRegistry(15);
  const timerExpired = timerRegistry.issue('approval-timer');
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(
    timerRegistry.consume(timerExpired.approved, 'approval-timer', 'approved'),
    false,
    'the expiry timer must retire idle credentials without another issue call',
  );
  timerRegistry.clear();

  const serverOutfile = join(temp, 'mobile-server.mjs');
  await build({
    entryPoints: ['electron/mobileServer.ts'],
    outfile: serverOutfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });
  const { startMobileServer } = await import(
    `${pathToFileURL(serverOutfile).href}?t=${Date.now()}`
  );

  let endpointNow = 10_000;
  const endpointRegistry = new ApprovalActionTokenRegistry(600_000, () => endpointNow);
  const resolutions = [];
  let startedStreams = 0;
  const handle = await startMobileServer({
    port: 0,
    startStream: () => { startedStreams += 1; return 'unexpected'; },
    cancelStream: () => {},
    listSessions: () => [{ id: 'session-1', title: 'One', model: 'gpt-5.6-sol' }],
    resolveApproval: (id, decision) => {
      if (id === 'approval-resolver-throws') throw new Error('simulated resolver failure');
      resolutions.push({ id, decision });
      return true;
    },
    consumeApprovalActionToken: (token, id, decision) => {
      if (token === 'throws') throw new Error('simulated capability failure');
      if (token === 'truthy-non-boolean') return {};
      return endpointRegistry.consume(token, id, decision);
    },
  });
  try {
    const base = `http://127.0.0.1:${handle.port}`;
    const approvalRequest = (token, id, decision, path = '/mobile/api/approve') =>
      fetch(`${base}${path}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, decision }),
      });

    const action = endpointRegistry.issue('approval-http');
    const approve = await approvalRequest(action.approved, 'approval-http', 'approved');
    assert.equal(approve.status, 200, 'scoped action token must reach its exact approve decision');
    assert.deepEqual(resolutions, [{ id: 'approval-http', decision: 'approved' }]);

    const replay = await approvalRequest(action.approved, 'approval-http', 'approved');
    assert.equal(replay.status, 401, 'HTTP replay must be rejected before resolution');
    assert.equal(resolutions.length, 1, 'HTTP replay must not reach the resolver');

    const wrongBinding = endpointRegistry.issue('approval-wrong-binding');
    const wrongBindingResponse = await approvalRequest(
      wrongBinding.approved,
      'different-approval',
      'approved',
    );
    assert.equal(wrongBindingResponse.status, 401, 'an altered request id must fail');
    assert.equal(
      (await approvalRequest(wrongBinding.rejected, 'approval-wrong-binding', 'rejected')).status,
      401,
      'an altered binding attempt must burn both sibling decisions',
    );

    const concurrent = endpointRegistry.issue('approval-concurrent');
    const concurrentStatuses = await Promise.all([
      approvalRequest(concurrent.approved, 'approval-concurrent', 'approved'),
      approvalRequest(concurrent.rejected, 'approval-concurrent', 'rejected'),
    ]).then((responses) => responses.map((response) => response.status).sort());
    assert.deepEqual(concurrentStatuses, [200, 401], 'concurrent sibling decisions must resolve at most once');
    assert.equal(
      resolutions.filter((entry) => entry.id === 'approval-concurrent').length,
      1,
      'only one concurrent sibling may reach the resolver',
    );

    const scoped = endpointRegistry.issue('approval-scoped');
    const deniedRequests = [
      fetch(`${base}/mobile/api/sessions`, { headers: { Authorization: `Bearer ${scoped.approved}` } }),
      fetch(`${base}/mobile/api/prompt`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${scoped.approved}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: 'must not run' }),
      }),
      fetch(`${base}/mobile/api/inject`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${scoped.approved}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: 'session-1', prompt: 'must not run' }),
      }),
      fetch(`${base}/mobile/api/stream/nope`, { headers: { Authorization: `Bearer ${scoped.approved}` } }),
      fetch(`${base}/mobile/api/cancel`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${scoped.approved}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ streamId: 'nope' }),
      }),
      fetch(`${base}/mobile/api/brief`, { headers: { Authorization: `Bearer ${scoped.approved}` } }),
      fetch(`${base}/mobile/api/approvals`, { headers: { Authorization: `Bearer ${scoped.approved}` } }),
      fetch(`${base}/mobile/api/approve`, { headers: { Authorization: `Bearer ${scoped.approved}` } }),
      approvalRequest(scoped.approved, 'approval-scoped', 'approved', '/mobile/api/approve/'),
    ];
    const deniedResponses = await Promise.all(deniedRequests);
    assert.deepEqual(
      deniedResponses.map((response) => response.status),
      new Array(deniedResponses.length).fill(401),
      'approval capability must be confined to POST /mobile/api/approve',
    );
    assert.equal(startedStreams, 0, 'scoped credential must never start a model turn');
    assert.equal(
      (await approvalRequest(scoped.approved, 'approval-scoped', 'approved')).status,
      200,
      'rejected access to another endpoint must not consume the scoped capability',
    );

    const queryOnly = endpointRegistry.issue('approval-query');
    const queryAction = await fetch(
      `${base}/mobile/api/approve?t=${encodeURIComponent(queryOnly.approved)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'approval-query', decision: 'approved' }),
      },
    );
    assert.equal(queryAction.status, 401, 'approval capability must be header-only');
    assert.equal(
      (await approvalRequest(queryOnly.approved, 'approval-query', 'approved')).status,
      200,
      'query rejection must not consume a valid header capability',
    );

    assert.equal(
      (await approvalRequest('throws', 'approval-throws', 'approved')).status,
      401,
      'a throwing capability adapter must fail closed without crashing the server',
    );
    assert.equal(
      (await approvalRequest('truthy-non-boolean', 'approval-truthy', 'approved')).status,
      401,
      'a non-boolean capability adapter result must fail closed',
    );

    const expiredHttp = endpointRegistry.issue('approval-expired-http');
    endpointNow = expiredHttp.expiresAt;
    assert.equal(
      (await approvalRequest(expiredHttp.approved, 'approval-expired-http', 'approved')).status,
      401,
      'expired HTTP capability must fail before resolution',
    );

    const resolverFailure = endpointRegistry.issue('approval-resolver-throws');
    assert.equal(
      (await approvalRequest(resolverFailure.approved, 'approval-resolver-throws', 'approved')).status,
      500,
      'resolver exceptions must fail closed without escaping the request handler',
    );

    const pairedHeader = await fetch(`${base}/mobile/api/sessions`, {
      headers: { Authorization: `Bearer ${handle.pairingToken}` },
    });
    assert.equal(pairedHeader.status, 200, 'existing pairing header must retain full API access');
    const pairedQuery = await fetch(
      `${base}/mobile/api/sessions?t=${encodeURIComponent(handle.pairingToken)}`,
    );
    assert.equal(pairedQuery.status, 200, 'legacy pairing query auth must remain compatible');
    const pairedApproval = await fetch(
      `${base}/mobile/api/approve?t=${encodeURIComponent(handle.pairingToken)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'pairing-approval', decision: 'rejected' }),
      },
    );
    assert.equal(pairedApproval.status, 200, 'pairing credentials must retain approval access');
    assert.ok(
      resolutions.some((entry) => entry.id === 'pairing-approval' && entry.decision === 'rejected'),
      'pairing approval must still reach the resolver',
    );
  } finally {
    endpointRegistry.clear();
    await handle.close();
  }

  console.log('mobile approval capability dynamic: PASS');
}

function runMainIntegrationChecks() {
  const main = readFileSync('electron/main.ts', 'utf8');
  const targetSource = sourceSection(main, 'function activeMobileApproveTarget', '\nfunction detectLanIp');
  const resolveSource = sourceSection(main, 'function resolveApproval', '\nfunction askWidget');
  const buzzSource = sourceSection(main, 'function approvalBuzz', "\nipcMain.handle('push:get'");
  const beforeQuitStart = main.lastIndexOf("app.on('before-quit'");
  const beforeQuitSource = beforeQuitStart >= 0 ? main.slice(beforeQuitStart, beforeQuitStart + 20_000) : '';
  const missing = [];
  const requireSource = (condition, message) => {
    if (!condition) missing.push(message);
  };

  requireSource(
    /import\s*\{\s*ApprovalActionTokenRegistry\s*\}\s*from\s*['"]\.\/approvalActionTokens\.js['"]/.test(main),
    "import ApprovalActionTokenRegistry from './approvalActionTokens.js'",
  );
  requireSource(
    /const\s+approvalActionTokens\s*=\s*new\s+ApprovalActionTokenRegistry\(\)/.test(main),
    'create one process-wide ApprovalActionTokenRegistry',
  );
  requireSource(Boolean(targetSource), 'retain activeMobileApproveTarget');
  requireSource(
    Boolean(targetSource) && !/pairingToken|\btoken\s*:/.test(targetSource),
    'return only the LAN base URL from activeMobileApproveTarget; never expose the pairing token',
  );
  requireSource(
    /approvalActionTokens\.issue\(req\.id\)/.test(buzzSource),
    'issue a fresh decision-token pair for each approval notification',
  );
  requireSource(
    /tokens\.approved[\s\S]*tokens\.rejected/.test(buzzSource),
    'put the approved token only on Approve and the rejected token only on Reject',
  );
  requireSource(
    !/pairingToken|tgt\.token/.test(buzzSource),
    'remove the long-lived pairing credential from push action headers',
  );
  requireSource(
    /consumeApprovalActionToken\s*:[\s\S]{0,300}?approvalActionTokens\.consume\(token,\s*id,\s*decision\)/.test(main),
    'wire MobileServerConfig.consumeApprovalActionToken to the registry',
  );
  const revokeIndex = resolveSource.indexOf('approvalActionTokens.revokeApproval(id)');
  const lookupIndex = resolveSource.indexOf('approvalQueue.get(id)');
  requireSource(
    revokeIndex >= 0 && lookupIndex >= 0 && revokeIndex < lookupIndex,
    'revoke both action tokens at the start of resolveApproval, including stale/already-resolved ids',
  );
  requireSource(
    /approvalActionTokens\.clear\(\)/.test(beforeQuitSource),
    'clear approval action tokens during the substantive before-quit teardown',
  );

  if (missing.length) {
    throw new Error(`mobile approval capability main integration: FAIL\n- ${missing.join('\n- ')}`);
  }
  console.log('mobile approval capability main integration: PASS');
}

try {
  await runDynamicChecks();
  runMainIntegrationChecks();
  console.log('mobile approval capability: PASS');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
