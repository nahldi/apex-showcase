#!/usr/bin/env node
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
                                                                             
                                                                         
                                                                   
const publicOrigin = String(process.env.APEX_MOBILE_PORTAL_ORIGIN || '').replace(/\/+$/, '');

function runGuard(relativePath) {
  const result = spawnSync(process.execPath, [relativePath], {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120_000,
  });
  if (result.status !== 0) {
    const detail = `${result.stdout || ''}${result.stderr || ''}`.trim();
    throw new Error(`${relativePath} failed${detail ? `: ${detail}` : ''}`);
  }
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function requireSameBytes(label, actual, expected) {
  assert.equal(sha256(actual), sha256(expected), `${label} bytes differ from the audited source`);
}

async function fetchBytes(relativePath) {
  const target = new URL(relativePath, publicOrigin);
  target.searchParams.set('apex_probe', String(Date.now()));
  let response;
  try {
    response = await fetch(target, {
      cache: 'no-store',
      redirect: 'follow',
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    const cause = error instanceof Error && error.cause instanceof Error
      ? `${error.cause.name}: ${error.cause.message}`
      : error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error);
    throw new Error(`${target.pathname} fetch failed: ${cause}`);
  }
  const finalUrl = new URL(response.url);
  assert.equal(finalUrl.origin, new URL(publicOrigin).origin, `${target.pathname} redirected outside the mobile portal origin`);
  assert.equal(response.status, 200, `${target.pathname} returned ${response.status}`);
  if (['/index.html', '/bootstrap.js', '/app.js', '/config.js', '/styles.css', '/sw.js'].includes(target.pathname)) {
    assert.equal(
      response.headers.get('cache-control'),
      'no-cache',
      `${target.pathname} must revalidate instead of pinning an old phone protocol`,
    );
  }
  if (target.pathname === '/icon-192.png') {
    assert.equal(
      response.headers.get('cache-control'),
      'public, max-age=604800, immutable',
      'content-stable phone icons should retain bounded immutable caching',
    );
  }
  return Buffer.from(await response.arrayBuffer());
}

async function main() {
  runGuard('scripts/check-mobile-secure-control-boundary.mjs');
  runGuard('scripts/check-mobile-reconnect-live-turn.mjs');

  const cachebust = JSON.parse(fs.readFileSync(path.join(root, 'mobile-portal/web/.cachebust.json'), 'utf8'));
  assert.match(String(cachebust.appRev || ''), /^[a-f0-9]{12}$/, 'local app revision is invalid');
  assert.ok(Number.isInteger(cachebust.cacheV) && cachebust.cacheV > 0, 'local cache version is invalid');

  const localBootstrapBytes = fs.readFileSync(path.join(root, 'mobile-portal/web/bootstrap.js'));
  const localIndexText = fs.readFileSync(path.join(root, 'mobile-portal/web/index.html'), 'utf8');
  const localBootstrapUrl = /<script src="(\/bootstrap\.js\?b=[a-f0-9]{12})"><\/script>/.exec(localIndexText)?.[1];
  assert.ok(localBootstrapUrl, 'local index does not pin bootstrap.js to a content revision');
  assert.equal(localBootstrapUrl, `/bootstrap.js?b=${sha256(localBootstrapBytes).slice(0, 12)}`, 'local bootstrap revision does not match its bytes');
  const localConfigBytes = fs.readFileSync(path.join(root, 'mobile-portal/web/config.js'));
  assert.throws(
    () => requireSameBytes('malicious config fixture', Buffer.from('export const RELAY_URL = "wss://evil.invalid";'), localConfigBytes),
    /bytes differ from the audited source/,
    'byte-different public config negative fixture must fail',
  );

  if (!publicOrigin) {
    console.log(`check-mobile-relay-live-reconnect: PASS (local integrity only; set APEX_MOBILE_PORTAL_ORIGIN to compare against a deployed portal) app ${cachebust.appRev}, cache v${cachebust.cacheV}`);
    return;
  }

  const publicIndex = (await fetchBytes('/index.html')).toString('utf8');
  const publicConfig = await fetchBytes('/config.js');
  await fetchBytes('/styles.css');
  await fetchBytes('/icon-192.png');
  const publicWorker = (await fetchBytes('/sw.js')).toString('utf8');
  assert.ok(publicIndex.includes(`/app.js?b=${cachebust.appRev}`), 'public index does not reference the current phone app revision');
  const localIndex = fs.readFileSync(path.join(root, 'mobile-portal/web/index.html'), 'utf8');
  const bootstrapUrl = /<script src="(\/bootstrap\.js\?b=[a-f0-9]{12})"><\/script>/.exec(localIndex)?.[1];
  assert.ok(bootstrapUrl, 'local index does not pin bootstrap.js to a content revision');
  assert.ok(publicIndex.includes(`src="${bootstrapUrl}"`), 'public index does not reference the current bootstrap revision');
  assert.ok(publicWorker.includes(`apex-portal-v${cachebust.cacheV}`), 'public service worker does not use the current cache version');

  const localBootstrap = fs.readFileSync(path.join(root, 'mobile-portal/web/bootstrap.js'));
  assert.equal(bootstrapUrl, `/bootstrap.js?b=${sha256(localBootstrap).slice(0, 12)}`, 'local bootstrap revision does not match its bytes');
  const publicBootstrap = await fetchBytes(bootstrapUrl);
  requireSameBytes('public phone bootstrap', publicBootstrap, localBootstrap);
  const localApp = fs.readFileSync(path.join(root, 'mobile-portal/web/app.js'));
  const publicApp = await fetchBytes(`/app.js?b=${cachebust.appRev}`);
  requireSameBytes('public phone app', publicApp, localApp);
  const localConfig = fs.readFileSync(path.join(root, 'mobile-portal/web/config.js'));
  requireSameBytes('public phone config', publicConfig, localConfig);
  assert.throws(
    () => requireSameBytes('malicious config fixture', Buffer.from('export const RELAY_URL = "wss://evil.invalid";'), localConfig),
    /bytes differ from the audited source/,
    'byte-different public config negative fixture must fail',
  );

  console.log(`check-mobile-relay-live-reconnect: PASS (relay v2, public app ${cachebust.appRev}, cache v${cachebust.cacheV})`);
}

main().catch((error) => {
  console.error(`check-mobile-relay-live-reconnect: FAIL: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
