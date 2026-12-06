#!/usr/bin/env node

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { bundleImport } from './check-context-conservation.mjs';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
const mainSrc = readFileSync(path.join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');

async function loadPolicy(mutator) {
  return bundleImport(
    'electron/browserPermissionPolicy.ts',
    mutator ? { mutations: { 'electron/browserPermissionPolicy.ts': mutator } } : undefined,
  );
}

function fakeWebContents(url = 'https://docs.example.test/page') {
  return {
    id: 41,
    isDestroyed: () => false,
    getURL: () => url,
  };
}

async function runPolicyFixtures(policy) {
  assert.equal(policy.BROWSER_PERMISSION_POLICY_FLAG, 'browser.permissionPolicyV1');
  assert.equal(policy.PERMISSION_POLICY_EPOCH, 1);
  assert.ok(Array.isArray(policy.PERMISSION_RULES_V1) && policy.PERMISSION_RULES_V1.length > 0);
  for (const rule of policy.PERMISSION_RULES_V1) {
    assert.equal(rule.schemaVersion, 'permission_rule_v1');
    for (const field of [
      'permission', 'windowRole', 'requestingOrigin', 'embeddingOrigin', 'framePolicy',
      'gestureRequirement', 'scope', 'expiry', 'decision', 'policyEpoch',
    ]) assert.ok(Object.hasOwn(rule, field), `rule missing ${field}`);
  }

  const unknown = policy.evaluateBrowserPermission({
    permission: 'future-chromium-capability',
    windowRole: 'embedded-browser',
    requestingOrigin: 'https://docs.example.test',
    embeddingOrigin: 'https://docs.example.test',
    isMainFrame: true,
    hasUserGesture: true,
    scope: 'browser',
    nowMs: Date.now(),
  });
  assert.equal(unknown.decision, 'deny', 'unknown permission must deny');
  assert.equal(unknown.rule, null, 'unknown permission must not borrow a rule');

  const crossOrigin = policy.evaluateBrowserPermission({
    permission: 'fullscreen',
    windowRole: 'embedded-browser',
    requestingOrigin: 'https://frame.evil.test',
    embeddingOrigin: 'https://docs.example.test',
    isMainFrame: true,
    hasUserGesture: true,
    scope: 'browser',
    nowMs: Date.now(),
  });
  assert.equal(crossOrigin.decision, 'deny', 'cross-origin subframe must not inherit a grant');

  const subframe = policy.evaluateBrowserPermission({
    permission: 'fullscreen',
    windowRole: 'embedded-browser',
    requestingOrigin: 'https://docs.example.test',
    embeddingOrigin: 'https://docs.example.test',
    isMainFrame: false,
    hasUserGesture: true,
    scope: 'browser',
    nowMs: Date.now(),
  });
  assert.equal(subframe.decision, 'deny', 'same-origin subframe must obey main-frame policy');

  const extension = policy.evaluateBrowserPermission({
    permission: 'fullscreen',
    windowRole: 'extension-popup',
    requestingOrigin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    embeddingOrigin: 'chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    isMainFrame: true,
    hasUserGesture: true,
    scope: 'browser',
    nowMs: Date.now(),
  });
  assert.equal(extension.decision, 'deny', 'extension popup has no browser grant');

  const oauth = policy.evaluateBrowserPermission({
    permission: 'fullscreen',
    windowRole: 'oauth',
    requestingOrigin: 'https://claude.ai',
    embeddingOrigin: 'https://claude.ai',
    isMainFrame: true,
    hasUserGesture: true,
    scope: 'browser',
    nowMs: Date.now(),
  });
  assert.equal(oauth.decision, 'deny', 'OAuth window has no browser grant');

  let prompts = 0;
  const remembered = new Map();
  const handlers = policy.createBrowserPermissionHandlers({
    roleForWebContents: () => 'embedded-browser',
    readRememberedDecision: (key) => remembered.get(key) ?? null,
    requestOperatorDecision: async () => { prompts += 1; return { decision: 'allow', remember: false }; },
  });
  const wc = fakeWebContents();

  const request = (permission, details) => new Promise((resolve) => {
    handlers.requestHandler(wc, permission, resolve, details);
  });
  assert.equal(await request('future-chromium-capability', {
    requestingUrl: 'https://docs.example.test/page',
    embeddingOrigin: 'https://docs.example.test',
    isMainFrame: true,
    userGesture: true,
  }), false);
  assert.equal(prompts, 0, 'unknown permission must deny without prompting');

  assert.equal(handlers.checkHandler(
    wc,
    'future-chromium-capability',
    'https://docs.example.test',
    { embeddingOrigin: 'https://docs.example.test', isMainFrame: true, userGesture: true },
  ), false, 'check handler must share the default deny');

  assert.equal(handlers.checkHandler(
    wc,
    'fullscreen',
    'https://frame.evil.test',
    { embeddingOrigin: 'https://docs.example.test', isMainFrame: true, userGesture: true },
  ), false, 'check handler must reject cross-origin frames');

  assert.equal(handlers.checkHandler(
    null,
    'fullscreen',
    'https://docs.example.test',
    { isMainFrame: true },
  ), true, 'same-origin main-frame checks with Electron null webContents must retain browser-partition behavior');
  assert.equal(handlers.checkHandler(
    null,
    'fullscreen',
    'https://frame.evil.test',
    { embeddingOrigin: 'https://docs.example.test', isMainFrame: false },
  ), false, 'null webContents must never make a cross-origin subframe attributable');
}

const loaded = await loadPolicy();
try {
  await runPolicyFixtures(loaded.module);
} finally {
  await loaded.dispose();
}

assert.match(mainSrc, /createBrowserPermissionHandlers\s*\(/, 'main must use the real policy adapter');
assert.match(mainSrc, /setPermissionRequestHandler\s*\(browserPermissionHandlers\.requestHandler\)/,
  'browser partition must install the policy request handler');
assert.match(mainSrc, /setPermissionCheckHandler\s*\(browserPermissionHandlers\.checkHandler\)/,
  'browser partition must install the policy check handler');

const mutants = [
  {
    name: 'unknown permission grants',
    mutate: (src) => src.replace("return denyResult('missing_rule');", "return { decision: 'allow', reason: 'mutant', rule: null };"),
  },
  {
    name: 'cross-origin frame grants',
    mutate: (src) => src.replace(/if \(!originsMatch\([^\n]+\)\) return denyResult\('origin_mismatch'\);/, "if (false) return denyResult('origin_mismatch');"),
  },
];
for (const mutant of mutants) {
  const changed = await loadPolicy(mutant.mutate);
  let rejected = false;
  try { await runPolicyFixtures(changed.module); } catch { rejected = true; }
  finally { await changed.dispose(); }
  assert.equal(rejected, true, `fixture must reject mutant: ${mutant.name}`);
}

console.log('check-browser-permission-default-deny: PASS');
