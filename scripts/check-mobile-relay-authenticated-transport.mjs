#!/usr/bin/env node
import assert from 'node:assert/strict';
import process from 'node:process';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const relayOrigin = process.env.APEX_MOBILE_RELAY_URL || 'https://relay.example.com';
const accessToken = String(process.env.APEX_MOBILE_RELAY_TEST_ACCESS_TOKEN || '').trim();
const isolatedUser = process.env.APEX_MOBILE_RELAY_TEST_USER_ISOLATED === '1';
const hermeticOnly = process.argv.includes('--hermetic-only');

function need(condition, message) {
  if (!condition) throw new Error(message);
}

function runHermeticProtocolGuard() {
  const result = spawnSync(process.execPath, ['scripts/check-mobile-secure-control-boundary.mjs'], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0) {
    const detail = `${result.stdout || ''}${result.stderr || ''}`.trim();
    throw new Error(`hermetic secure-control protocol failed${detail ? `: ${detail}` : ''}`);
  }
}

function boundedSocket(url, expectedOpen) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    let opened = false;
    const timer = setTimeout(() => {
      try { ws.close(); } catch {}
      reject(new Error('authenticated relay WebSocket timed out'));
    }, 12_000);
    const settle = (outcome) => {
      clearTimeout(timer);
      resolve({ ws, opened, outcome });
    };
    ws.addEventListener('open', () => {
      opened = true;
      if (expectedOpen) settle('open');
      else {
        try { ws.close(); } catch {}
        reject(new Error('single-use relay ticket unexpectedly opened twice'));
      }
    }, { once: true });
    ws.addEventListener('close', (event) => {
      if (!expectedOpen && !opened) settle(`rejected:${event.code}`);
      else if (expectedOpen && !opened) reject(new Error(`authenticated relay WebSocket closed before open (${event.code})`));
    }, { once: true });
    ws.addEventListener('error', () => {
      if (!expectedOpen && !opened) settle('rejected:error');
      else if (expectedOpen && !opened) reject(new Error('authenticated relay WebSocket failed before open'));
    }, { once: true });
  });
}

async function main() {
  runHermeticProtocolGuard();
  if (hermeticOnly) {
    console.log('check-mobile-relay-authenticated-transport: PASS (hermetic protocol fixture only)');
    return;
  }

  need(accessToken, 'missing APEX_MOBILE_RELAY_TEST_ACCESS_TOKEN; release proof requires a short-lived access token for a dedicated relay test user');
  need(isolatedUser, 'missing APEX_MOBILE_RELAY_TEST_USER_ISOLATED=1; release proof must never connect with the operator account or replace its live desktop socket');
  need(accessToken.split('.').length === 3, 'APEX_MOBILE_RELAY_TEST_ACCESS_TOKEN is not a JWT');

  const relayUrl = new URL(relayOrigin);
  need(relayUrl.protocol === 'https:', 'authenticated relay proof requires an https relay URL');
  const ticketResponse = await fetch(new URL('/ticket', relayUrl), {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ role: 'agent', device: 'apex-release-auth-proof' }),
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  });
  need(ticketResponse.status === 200, `authenticated ticket mint returned ${ticketResponse.status}`);
  need(ticketResponse.headers.get('cache-control') === 'no-store', 'authenticated ticket response must be no-store');
  const ticket = await ticketResponse.json();
  need(/^[a-f0-9]{64}\.[A-Za-z0-9_-]{40,96}$/.test(String(ticket?.ticket || '')), 'authenticated ticket response has an invalid one-time ticket');
  need(Number.isFinite(Number(ticket?.expiresAt)) && Number(ticket.expiresAt) > Date.now(), 'authenticated ticket is already expired');

  const socketOrigin = new URL(relayUrl);
  socketOrigin.protocol = 'wss:';
  socketOrigin.pathname = '/agent';
  socketOrigin.search = new URLSearchParams({ ticket: String(ticket.ticket), v: '2' }).toString();
  const first = await boundedSocket(socketOrigin.toString(), true);
  assert.equal(first.opened, true, 'authenticated ticket did not open the live relay WebSocket');
  try { first.ws.close(1000, 'proof complete'); } catch {}

  const replay = await boundedSocket(socketOrigin.toString(), false);
  assert.equal(replay.opened, false, 'single-use ticket replay was accepted');
  console.log('check-mobile-relay-authenticated-transport: PASS (authenticated mint, socket open, and replay rejection)');
}

main().catch((error) => {
  console.error(`check-mobile-relay-authenticated-transport: FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
