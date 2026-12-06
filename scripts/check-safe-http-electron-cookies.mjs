#!/usr/bin/env node
                                                                     
                                                                          
                                                                                     

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'electron', 'safeHttpElectronCookies.ts');
const source = readFileSync(sourcePath, 'utf8');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'apex-safe-http-cookies-'));
const bundlePath = path.join(tempDir, 'safe-http-electron-cookies.cjs');
const NOW_MS = Date.UTC(2027, 0, 15, 12, 0, 0);
const MAX_COOKIE_EXPIRATION_SECONDS = 8_640_000_000_000;

function checkSourceContract() {
  assert.match(source, /cookies\.get\(\{ url \}\)/, 'cookie selection must be delegated to Electron for each URL');
  assert.match(source, /await cookies\.set\(cookie\.details\)/, 'every parsed Set-Cookie line must reach Electron');
  assert.match(source, /await cookies\.flushStore\(\)/, 'successful response-cookie batches must flush');
  assert.match(source, /Omitting Domain is what preserves host-only/, 'host-only cookies must omit Domain');
  assert.match(source, /HttpOnly is intentionally not filtered/, 'network requests must include matching HttpOnly cookies');
  assert.match(source, /cookie\.partitioned === true \|\| cookie\.partitionKey != null/,
    'partitioned cookies returned by Electron must never be flattened');
  assert.match(source, /report\(\{ kind: 'set-failed'/, 'persistence rejection must be reported without aborting');
  assert.doesNotMatch(source, /Date\.parse/, 'Expires must use deterministic RFC 6265 parsing');
  assert.doesNotMatch(source, /console\./, 'adapter must not log cookie material');
  assert.doesNotMatch(source, /[\u2013\u2014]/, 'adapter must not add en dash or em dash characters');
}

async function loadProductionModule() {
  const result = await build({
    entryPoints: [sourcePath],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node22',
    write: false,
    logLevel: 'silent',
  });
  assert.equal(result.outputFiles.length, 1, 'expected one bundled adapter output');
  writeFileSync(bundlePath, result.outputFiles[0].contents);
  return createRequire(import.meta.url)(bundlePath);
}

function domainMatches(hostname, domain) {
  return hostname === domain || hostname.endsWith(`.${domain}`);
}

function pathMatches(requestPath, cookiePath) {
  if (requestPath === cookiePath) return true;
  if (!requestPath.startsWith(cookiePath)) return false;
  return cookiePath.endsWith('/') || requestPath.charAt(cookiePath.length) === '/';
}

class FakeElectronCookies {
  constructor(nowMs = NOW_MS) {
    this.nowMs = nowMs;
    this.records = [];
    this.getCalls = [];
    this.setCalls = [];
    this.flushCount = 0;
    this.nextCreation = 1;
    this.failGet = false;
    this.failSetAt = -1;
    this.failFlush = false;
    this.overrideGet = undefined;
  }

  async get(filter) {
    this.getCalls.push({ ...filter });
    if (this.failGet) throw new Error('fake read failed with supersecret');
    if (this.overrideGet) return this.overrideGet.map((cookie) => ({ ...cookie }));
    const url = new URL(filter.url);
    const nowSeconds = this.nowMs / 1_000;
    return this.records
      .filter((record) => record.expirationDate == null || record.expirationDate > nowSeconds)
      .filter((record) => !record.secure || url.protocol === 'https:')
      .filter((record) => record.hostOnly ? url.hostname === record.domain : domainMatches(url.hostname, record.domain))
      .filter((record) => pathMatches(url.pathname || '/', record.path))
      .map((record) => ({
        name: record.name,
        value: record.value,
        domain: record.hostOnly ? record.domain : `.${record.domain}`,
        path: record.path,
        secure: record.secure,
        httpOnly: record.httpOnly,
        expirationDate: record.expirationDate,
        sameSite: record.sameSite,
      }));
  }

  async set(details) {
    this.setCalls.push({ ...details });
    if (this.setCalls.length - 1 === this.failSetAt) {
      throw new Error(`fake set failed with ${details.value}`);
    }
    const url = new URL(details.url);
    const hostOnly = details.domain == null;
    const domain = hostOnly ? url.hostname : String(details.domain).replace(/^\./, '').toLowerCase();
    if (!hostOnly && (domain === 'com' || domain === 'test')) {
      throw new Error(`Electron rejected public suffix with ${details.value}`);
    }
    if (!hostOnly && !domainMatches(url.hostname, domain)) {
      throw new Error(`Electron rejected unrelated domain with ${details.value}`);
    }
    const cookiePath = details.path || '/';
    const sameIdentity = (record) => record.name === details.name
      && record.domain === domain
      && record.hostOnly === hostOnly
      && record.path === cookiePath;
    if (details.expirationDate != null && details.expirationDate <= this.nowMs / 1_000) {
      this.records = this.records.filter((record) => !sameIdentity(record));
      return;
    }
    const existing = this.records.find(sameIdentity);
    const replacement = {
      name: details.name,
      value: details.value,
      domain,
      hostOnly,
      path: cookiePath,
      secure: details.secure === true,
      httpOnly: details.httpOnly === true,
      expirationDate: details.expirationDate,
      sameSite: details.sameSite,
      creation: existing?.creation ?? this.nextCreation++,
    };
    if (existing) Object.assign(existing, replacement);
    else this.records.push(replacement);
  }

  async flushStore() {
    if (this.failFlush) throw new Error('fake flush failed with supersecret');
    this.flushCount++;
  }
}

function cookieMap(header) {
  const result = new Map();
  for (const pair of header?.split('; ') ?? []) {
    const equals = pair.indexOf('=');
    assert.ok(equals > 0, `malformed Cookie pair in guard output: ${pair}`);
    const name = pair.slice(0, equals);
    const value = pair.slice(equals + 1);
    const values = result.get(name) ?? [];
    values.push(value);
    result.set(name, values);
  }
  return result;
}

async function rejectsRedacted(promise, forbidden, expectedPattern) {
  await assert.rejects(promise, (error) => {
    const message = error instanceof Error ? error.message : String(error);
    assert.doesNotMatch(message, new RegExp(forbidden, 'i'), 'cookie error exposed protected material');
    if (expectedPattern) assert.match(message, expectedPattern);
    return true;
  });
}

async function testMultiSetCookieAndRedirectScopes(createJar) {
  const store = new FakeElectronCookies();
  const jar = createJar(store, { now: () => NOW_MS });
  const firstUrl = 'https://www.example.test/start/login#fragment';
  await jar.storeSetCookieHeaders(firstUrl, [
    'hostOnly=alpha; HttpOnly',
    'domainWide=beta; Domain=.Example.Test; Path=/; Secure; HttpOnly; SameSite=Lax',
    'expiresCookie=gamma; Path=/start; Expires=Mon, 21 Oct 2030 07:28:00 GMT',
    'invalidPath=epsilon; Path=relative',
  ]);

  assert.equal(store.flushCount, 1, 'one successful response batch should flush once');
  assert.equal(store.setCalls.length, 4, 'all raw Set-Cookie lines must be stored separately');
  assert.equal(store.setCalls[0].domain, undefined, 'host-only cookie must omit Domain');
  assert.equal(store.setCalls[0].path, '/start', 'missing Path must use the RFC default path');
  assert.equal(store.setCalls[0].httpOnly, true, 'HttpOnly must be retained');
  assert.equal(store.setCalls[0].url, 'https://www.example.test/start/login', 'response fragments must be removed');
  assert.equal(store.setCalls[0].sameSite, 'unspecified', 'missing SameSite must remain unspecified');
  assert.equal(store.setCalls[1].domain, '.Example.Test', 'Domain validation and normalization belong to Electron');
  assert.equal(store.setCalls[1].sameSite, 'lax');
  assert.equal(store.setCalls[2].expirationDate, Date.UTC(2030, 9, 21, 7, 28, 0) / 1_000,
    'an Expires comma must remain part of one Set-Cookie line');
  assert.equal(store.setCalls[3].path, '/start', 'an invalid Path attribute must use the RFC default path');

  const firstHeader = await jar.getCookieHeader('https://www.example.test/start/next');
  const firstCookies = cookieMap(firstHeader);
  assert.deepEqual(firstCookies.get('hostOnly'), ['alpha'], 'matching host-only HttpOnly cookie must be sent');
  assert.deepEqual(firstCookies.get('domainWide'), ['beta'], 'matching parent-domain cookie must be sent');
  assert.deepEqual(firstCookies.get('expiresCookie'), ['gamma'], 'matching Expires cookie must be sent');
  assert.deepEqual(firstCookies.get('invalidPath'), ['epsilon']);
  assert.ok(firstHeader.indexOf('hostOnly=alpha') < firstHeader.indexOf('domainWide=beta'),
    'longer cookie paths must precede shorter paths');

  const redirectedHeader = await jar.getCookieHeader('https://api.example.test/start/next');
  assert.deepEqual([...cookieMap(redirectedHeader).keys()], ['domainWide'],
    'a sibling redirect hop must receive only parent-domain cookies');
  const outsidePathHeader = await jar.getCookieHeader('https://www.example.test/elsewhere');
  assert.deepEqual([...cookieMap(outsidePathHeader).keys()], ['domainWide'],
    'default and explicit path cookies must not escape their paths');
  const insecureHeader = await jar.getCookieHeader('http://www.example.test/start/next');
  assert.equal(cookieMap(insecureHeader).has('domainWide'), false, 'Secure cookies must not be sent over HTTP');

  await jar.storeSetCookieHeaders('https://api.example.test/next/hop', [
    'apiHop=delta; Path=/next; HttpOnly',
  ]);
  assert.equal(cookieMap(await jar.getCookieHeader('https://api.example.test/next/final')).get('apiHop')?.[0], 'delta');
  assert.equal(cookieMap(await jar.getCookieHeader('https://www.example.test/next/final')).has('apiHop'), false,
    'host-only cookies set on a redirect hop must stay on that hop host');
  assert.deepEqual(store.getCalls.map((call) => call.url).slice(0, 3), [
    'https://www.example.test/start/next',
    'https://api.example.test/start/next',
    'https://www.example.test/elsewhere',
  ], 'the exact redirect-hop URL must be used for every cookie selection');
}

async function testDuplicateNameOrdering(createJar) {
  const store = new FakeElectronCookies();
  const jar = createJar(store, { now: () => NOW_MS });
  await jar.storeSetCookieHeaders('https://order.example.test/deep/page', [
    'duplicate=root; Path=/',
    'duplicate=deep; Path=/deep',
  ]);
  const header = await jar.getCookieHeader('https://order.example.test/deep/next');
  assert.equal(header, 'duplicate=deep; duplicate=root',
    'duplicate names must survive and the longest path must be serialized first');
  assert.equal(await jar.getCookieHeader('https://empty.example.test/'), undefined,
    'a URL with no matching cookies must omit the Cookie header');
}

async function testExpiryAndDeletion(createJar) {
  const store = new FakeElectronCookies();
  const jar = createJar(store, { now: () => NOW_MS });
  const url = 'https://delete.example.test/account/page';
  await jar.storeSetCookieHeaders(url, [
    'gone=live; Path=/; Max-Age=120',
    'ttl=short; Path=/account; Max-Age=60',
  ]);
  assert.equal(store.setCalls[0].expirationDate, NOW_MS / 1_000 + 120);
  assert.equal(store.setCalls[1].expirationDate, NOW_MS / 1_000 + 60);
  assert.equal(cookieMap(await jar.getCookieHeader(url)).get('gone')?.[0], 'live');

  await jar.storeSetCookieHeaders(url, [
    'gone=deleted; Path=/; Max-Age=0; Expires=Wed, 21 Oct 2037 07:28:00 GMT',
    'negative=deleted; Path=/; Max-Age=-1',
    'old=deleted; Path=/; Expires=Wed, 21 Oct 2015 07:28:00 GMT',
  ]);
  const deletionCalls = store.setCalls.slice(-3);
  assert.ok(deletionCalls.every((call) => call.expirationDate < NOW_MS / 1_000),
    'Max-Age zero/negative and past Expires must become expired sets');
  assert.equal(cookieMap(await jar.getCookieHeader(url)).has('gone'), false,
    'Max-Age deletion must override a future Expires value');

  await jar.storeSetCookieHeaders(url, [
    'fallback=date; Path=/; Max-Age=wat; Expires=Mon, 21 Oct 2030 07:28:00 GMT',
    'emptyMax=date; Path=/; Max-Age=; Expires=Mon, 21 Oct 2030 07:28:00 GMT',
    'session=alive; Path=/; Expires=not-a-cookie-date',
    'invalidBoth=alive; Path=/; Max-Age=wat; Expires=not-a-cookie-date',
    'overflow=clipped; Path=/; Max-Age=999999999999999999999999999999999999',
    'legacy=date; Path=/; Expires=Mon, 21-Oct-30 07:28:00 GMT',
    'tabDate=date; Path=/; Expires=Mon,\t21 Oct 2030 07:28:00 GMT',
    'impossible=session; Path=/; Expires=Fri, 31 Feb 2030 07:28:00 GMT',
  ]);
  const expiryCalls = new Map(store.setCalls.slice(-8).map((call) => [call.name, call]));
  const expected2030 = Date.UTC(2030, 9, 21, 7, 28, 0) / 1_000;
  assert.equal(expiryCalls.get('fallback').expirationDate, expected2030,
    'invalid Max-Age must fall back to valid Expires');
  assert.equal(expiryCalls.get('emptyMax').expirationDate, expected2030,
    'empty Max-Age must fall back to valid Expires');
  assert.equal(expiryCalls.get('session').expirationDate, undefined,
    'invalid Expires must be ignored and produce a session cookie');
  assert.equal(expiryCalls.get('invalidBoth').expirationDate, undefined,
    'invalid Max-Age and Expires together must still produce a session cookie');
  assert.equal(expiryCalls.get('overflow').expirationDate, MAX_COOKIE_EXPIRATION_SECONDS,
    'Max-Age overflow must clip to the last representable timestamp');
  assert.equal(expiryCalls.get('legacy').expirationDate, expected2030,
    'RFC 6265 delimiters and two-digit years must parse deterministically');
  assert.equal(expiryCalls.get('tabDate').expirationDate, expected2030,
    'RFC 6265 horizontal-tab delimiters must parse deterministically');
  assert.equal(expiryCalls.get('impossible').expirationDate, undefined,
    'a calendar date that does not exist must be ignored');
}

async function testPrefixAndIsolationConstraints(createJar) {
  const store = new FakeElectronCookies();
  const jar = createJar(store, { now: () => NOW_MS });
  await jar.storeSetCookieHeaders('https://secure.example.test/root', [
    '__Host-session=hostvalue; Secure; Path=/; HttpOnly; SameSite=None',
    '__Secure-token=securevalue; Secure; Path=/',
  ]);
  assert.equal(store.setCalls[0].domain, undefined);
  assert.equal(store.setCalls[0].path, '/');
  assert.equal(store.setCalls[0].secure, true);
  assert.equal(store.setCalls[0].sameSite, 'no_restriction');

  const invalid = [
    '__Host-a=x; Path=/',
    '__Host-b=x; Secure',
    '__Host-c=x; Secure; Path=/; Domain=example.test',
    '__Host-d=x; Secure; Path=/other',
    '__Secure-e=x; Path=/',
    'none=x; Path=/; SameSite=None',
  ];
  for (const line of invalid) {
    const before = store.setCalls.length;
    await assert.rejects(jar.storeSetCookieHeaders('https://secure.example.test/root', [line]));
    assert.equal(store.setCalls.length, before, 'invalid prefix or SameSite line must fail before persistence');
  }
  await assert.rejects(jar.storeSetCookieHeaders('http://secure.example.test/root', [
    '__Secure-f=x; Secure; Path=/',
  ]), /insecure origin/);

  const beforePartitioned = store.setCalls.length;
  const flushesBeforePartitioned = store.flushCount;
  await jar.storeSetCookieHeaders('https://secure.example.test/root', [
    'chip=value; Secure; Path=/; Partitioned',
    'sameparty=value; Secure; Path=/; SameParty',
    'ordinaryAfterIsolation=ok; Secure; Path=/',
  ]);
  assert.equal(store.setCalls.length, beforePartitioned + 1,
    'unsupported partitioning must be ignored rather than become an unpartitioned cookie');
  assert.equal(store.setCalls.at(-1).name, 'ordinaryAfterIsolation');
  assert.equal(store.flushCount, flushesBeforePartitioned + 1, 'the ordinary cookie in a mixed batch must flush');
}

async function testMalformedAndPersistenceFailures(createJar) {
  const preflightStore = new FakeElectronCookies();
  const preflightJar = createJar(preflightStore, { now: () => NOW_MS });
  await rejectsRedacted(preflightJar.storeSetCookieHeaders('https://a.example.test/path', [
    'valid=supersecret; Path=/',
    'not-a-cookie',
  ]), 'supersecret', /no valid cookie pair/);
  assert.equal(preflightStore.setCalls.length, 0, 'the full batch must parse before the first write');

  for (const malformed of [
    'a=1, b=2; Path=/',
    'a=1\r\nInjected: yes',
  ]) {
    await assert.rejects(preflightJar.storeSetCookieHeaders('https://a.example.test/path', [malformed]));
  }

  const domainStore = new FakeElectronCookies();
  const domainDiagnostics = [];
  const domainJar = createJar(domainStore, {
    now: () => NOW_MS,
    onDiagnostic: (diagnostic) => domainDiagnostics.push(diagnostic),
  });
  await domainJar.storeSetCookieHeaders('https://a.example.com/path', [
    'suffix=domainsecret; Domain=com; Path=/',
  ]);
  assert.equal(domainStore.setCalls[0].domain, 'com', 'public-suffix validation must be delegated to Electron');
  assert.equal(domainStore.flushCount, 0, 'a batch with no successful mutation must not flush');
  assert.deepEqual(domainDiagnostics, [{ kind: 'set-failed', headerNumber: 1 }]);
  assert.doesNotMatch(JSON.stringify(domainDiagnostics), /domainsecret/, 'diagnostics must not expose cookie values');

  const lateFailureStore = new FakeElectronCookies();
  lateFailureStore.failSetAt = 1;
  const lateDiagnostics = [];
  const lateFailureJar = createJar(lateFailureStore, {
    now: () => NOW_MS,
    onDiagnostic: (diagnostic) => lateDiagnostics.push(diagnostic),
  });
  await lateFailureJar.storeSetCookieHeaders('https://a.example.test/path', [
    'first=firstsecret; Path=/',
    'second=secondsecret; Path=/',
    'third=thirdsecret; Path=/',
  ]);
  assert.equal(lateFailureStore.setCalls.length, 3, 'a late set rejection must not stop later cookie writes');
  assert.deepEqual(lateFailureStore.records.map((record) => record.name), ['first', 'third']);
  assert.equal(lateFailureStore.flushCount, 1, 'successful writes around a late rejection must still flush');
  assert.deepEqual(lateDiagnostics, [{ kind: 'set-failed', headerNumber: 2 }]);
  assert.doesNotMatch(JSON.stringify(lateDiagnostics), /secret/, 'late-failure diagnostics must stay redacted');

  const flushFailureStore = new FakeElectronCookies();
  flushFailureStore.failFlush = true;
  const flushDiagnostics = [];
  const flushFailureJar = createJar(flushFailureStore, {
    now: () => NOW_MS,
    onDiagnostic: (diagnostic) => flushDiagnostics.push(diagnostic),
  });
  await flushFailureJar.storeSetCookieHeaders('https://a.example.test/path', [
    'failure=flushsecret; Path=/',
  ]);
  assert.equal(flushFailureStore.records[0].name, 'failure', 'flush failure must not undo the in-memory mutation');
  assert.deepEqual(flushDiagnostics, [{ kind: 'flush-failed' }]);
  assert.doesNotMatch(JSON.stringify(flushDiagnostics), /flushsecret/, 'flush diagnostics must stay redacted');

  const readFailureStore = new FakeElectronCookies();
  readFailureStore.failGet = true;
  const readFailureJar = createJar(readFailureStore, { now: () => NOW_MS });
  await rejectsRedacted(readFailureJar.getCookieHeader('https://a.example.test/path'), 'supersecret', /read failed/);

  const unsafeReadStore = new FakeElectronCookies();
  unsafeReadStore.overrideGet = [{ name: 'unsafe', value: 'hidden\r\nX-Test: exposed', httpOnly: true, path: '/' }];
  const unsafeReadJar = createJar(unsafeReadStore, { now: () => NOW_MS });
  await rejectsRedacted(unsafeReadJar.getCookieHeader('https://a.example.test/path'), 'hidden', /unsafe for an HTTP header/);

  const partitionedReadStore = new FakeElectronCookies();
  partitionedReadStore.overrideGet = [
    { name: 'ordinary', value: 'visible', httpOnly: true, path: '/' },
    {
      name: 'partitionKeyCookie',
      value: 'partitionsecret',
      path: '/',
      partitionKey: { topLevelSite: 'https://top.example', hasCrossSiteAncestor: true },
    },
    { name: 'partitionFlagCookie', value: 'flagsecret\r\nInjected: yes', path: '/', partitioned: true },
  ];
  const partitionedReadJar = createJar(partitionedReadStore, { now: () => NOW_MS });
  const partitionedHeader = await partitionedReadJar.getCookieHeader('https://a.example.test/path');
  assert.equal(partitionedHeader, 'ordinary=visible', 'partitioned cookies must be omitted from the network jar');
  assert.doesNotMatch(partitionedHeader, /secret/, 'partitioned values must never be flattened into Cookie');
}

async function main() {
  checkSourceContract();
  const mod = await loadProductionModule();
  assert.equal(typeof mod.createSafeHttpElectronCookieJar, 'function', 'adapter factory export is missing');
  await testMultiSetCookieAndRedirectScopes(mod.createSafeHttpElectronCookieJar);
  await testDuplicateNameOrdering(mod.createSafeHttpElectronCookieJar);
  await testExpiryAndDeletion(mod.createSafeHttpElectronCookieJar);
  await testPrefixAndIsolationConstraints(mod.createSafeHttpElectronCookieJar);
  await testMalformedAndPersistenceFailures(mod.createSafeHttpElectronCookieJar);
  console.log('safe HTTP Electron cookie adapter guard: PASS');
}

try {
  await main();
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
