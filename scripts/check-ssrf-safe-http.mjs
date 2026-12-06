#!/usr/bin/env node
                                                       
                                                                             
                                                                               
                                                                

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'electron', 'ssrfSafeHttp.ts');
const source = readFileSync(sourcePath, 'utf8');
const packageJson = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
const packageLock = JSON.parse(readFileSync(path.join(root, 'package-lock.json'), 'utf8'));
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'apex-ssrf-http-'));
const bundlePath = path.join(tempDir, 'ssrf-safe-http.cjs');

function checkSourceContract() {
  assert.match(source, /new net\.BlockList\(\)/, 'private classifier must use net.BlockList');
  assert.match(source, /dns\.lookup\(hostname, options\)/, 'production resolver must use dns.lookup(all)');
  assert.match(source, /new UndiciAgent\(\{ connect \}\)/, 'production transport must use an Undici Agent');
  assert.match(source, /connect\.servername = context\.servername/, 'HTTPS transport must retain the original TLS servername');
  assert.match(source, /redirect: 'manual'/, 'fetch must never auto-follow a redirect');
  assert.match(source, /pinnedAddress: validated\[0\]/, 'each hop must select exactly one validated address');
  assert.match(source, /jarRedirectScopeOpen = false/, 'cross-origin redirects must permanently close jar scope');
  assert.equal(packageJson.dependencies?.undici, '7.28.0', 'undici must be a pinned direct runtime dependency');
  assert.equal(packageLock.packages?.['']?.dependencies?.undici, '7.28.0', 'root lock entry must pin undici');
  assert.equal(packageLock.packages?.['node_modules/undici']?.version, '7.28.0', 'installed undici lock version must match');
  assert.notEqual(packageLock.packages?.['node_modules/undici']?.dev, true, 'undici must not be prunable as dev-only');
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
  assert.equal(result.outputFiles.length, 1, 'expected one bundled helper output');
  writeFileSync(bundlePath, result.outputFiles[0].contents);
  return createRequire(import.meta.url)(bundlePath);
}

function errorCode(error) {
  return error && typeof error === 'object' ? error.code : undefined;
}

async function rejectsCode(promise, code, label) {
  await assert.rejects(promise, (error) => {
    assert.equal(errorCode(error), code, `${label}: wrong error code`);
    return true;
  }, label);
}

function fakeRuntime(mod, { answers = {}, responder, lookupError } = {}) {
  const lookups = [];
  const fetches = [];
  const agents = [];
  const runtime = {
    lookupAll: async (hostname, options) => {
      lookups.push({ hostname, options });
      if (lookupError) throw lookupError;
      const value = answers[hostname];
      if (typeof value === 'function') return value();
      if (!value) throw new Error(`fixture has no DNS answer for ${hostname}`);
      return value.map((entry) => ({ ...entry }));
    },
    createAgent: (context) => {
      const state = { context, closeCount: 0, destroyCount: 0 };
      agents.push(state);
      return {
        dispatcher: { fixtureAgent: agents.length - 1 },
        close: async () => { state.closeCount++; },
        destroy: async () => { state.destroyCount++; },
      };
    },
    fetch: async (url, init) => {
      const record = {
        url,
        method: init.method,
        headers: new Headers(init.headers),
        body: init.body,
        redirect: init.redirect,
        dispatcher: init.dispatcher,
      };
      fetches.push(record);
      return responder
        ? responder(record, fetches.length - 1)
        : new Response('ok', { status: 200 });
    },
  };
  return { client: mod.createSafeHttpClient(runtime), lookups, fetches, agents };
}

async function listen(server) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return server.address().port;
}

async function closeServer(server) {
  await new Promise((resolve) => server.close(resolve));
}

async function run() {
  checkSourceContract();
  const mod = await loadProductionModule();

                                                                               
                                                               
  for (const address of [
    '0.0.0.1',
    '10.2.3.4',
    '100.64.0.1',
    '127.0.0.1',
    '169.254.169.254',
    '172.31.255.255',
    '192.0.0.1',
    '192.0.2.1',
    '192.168.1.1',
    '198.18.0.1',
    '198.51.100.1',
    '203.0.113.1',
    '224.0.0.1',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
    '::',
    '::1',
    '::7f00:1',
    '64:ff9b::c000:201',
    '64:ff9b:1::1',
    '100::1',
    'fd00::1',
    'fe90::1',
    'fec0::1',
    '2001:2::1',
    '2001:10::1',
    '2001:20::1',
    '2001:db8::1',
    '2002::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '[::ffff:7f00:1]',
  ]) assert.equal(mod.isPrivateIpAddress(address), true, `must classify ${address} private`);
  assert.equal(mod.isPrivateIpAddress('93.184.216.34'), false, 'ordinary public IPv4 must be allowed');
  assert.equal(mod.isPrivateIpAddress('2606:4700:4700::1111'), false, 'ordinary public IPv6 must be allowed');
  assert.equal(mod.isPrivateIpAddress('::ffff:5db8:d822'), false, 'mapped public IPv4 must remain public');
  assert.equal(mod.normalizeSafeHostname('[FE90::1%25eth0]'), 'fe90::1', 'brackets and zone must normalize');
  assert.equal(mod.isPrivateHostnameLiteral('service.internal'), true, '.internal must be blocked');

                                                                         
  {
    const f = fakeRuntime(mod, { lookupError: new Error('fixture DNS outage') });
    await rejectsCode(f.client.request({ url: 'https://public.test/' }), 'DNS_FAILURE', 'DNS errors fail closed');
    assert.equal(f.fetches.length, 0);
    const empty = fakeRuntime(mod, { answers: { 'public.test': [] } });
    await rejectsCode(empty.client.request({ url: 'https://public.test/' }), 'DNS_FAILURE', 'empty DNS fails closed');
    assert.equal(empty.fetches.length, 0);
  }

                                                                                
                                                                
  {
    const f = fakeRuntime(mod, {
      answers: {
        'mixed.test': [
          { address: '93.184.216.34', family: 4 },
          { address: '127.0.0.1', family: 4 },
        ],
      },
    });
    await rejectsCode(f.client.request({ url: 'https://mixed.test/' }), 'DNS_PRIVATE', 'mixed DNS must be rejected');
    assert.equal(f.fetches.length, 0);
    assert.equal(f.agents.length, 0);
  }

                                                                               
                                                                   
  {
    let calls = 0;
    const resolved = await mod.resolvePinnedAddress(
      'https://pin.test/',
      false,
      async () => {
        calls++;
        return [
          { address: '93.184.216.34', family: 4 },
          { address: '1.1.1.1', family: 4 },
        ];
      },
    );
    assert.deepEqual(resolved.pinnedAddress, { address: '93.184.216.34', family: 4 });
    const lookup = mod.createPinnedLookup(resolved.pinnedAddress);
    const all = await new Promise((resolve, reject) => lookup('attacker.changed.test', { all: true }, (error, value) => error ? reject(error) : resolve(value)));
    assert.deepEqual(all, [{ address: '93.184.216.34', family: 4 }]);
    const one = await new Promise((resolve, reject) => lookup('another.test', {}, (error, address, family) => error ? reject(error) : resolve({ address, family })));
    assert.deepEqual(one, { address: '93.184.216.34', family: 4 });
    assert.equal(calls, 1, 'the connection lookup must not trigger a second DNS resolution');
  }

                                                                                
                                                                                  
  {
    const f = fakeRuntime(mod, {
      answers: { 'start.test': [{ address: '93.184.216.34', family: 4 }] },
      responder: () => new Response('', { status: 302, headers: { location: 'http://127.0.0.1/secret' } }),
    });
    await rejectsCode(
      f.client.request({ url: 'https://start.test/', followRedirects: true }),
      'DNS_PRIVATE',
      'private literal redirect must be blocked',
    );
    assert.equal(f.fetches.length, 1);
    assert.equal(f.agents[0].closeCount, 1, 'redirect hop agent must close');
  }

                                                                            
  {
    const f = fakeRuntime(mod, {
      answers: {
        'a.test': [{ address: '93.184.216.34', family: 4 }],
        'b.test': [{ address: '1.1.1.1', family: 4 }],
      },
      responder: (_request, index) => index === 0
        ? new Response('', { status: 307, headers: { location: 'https://b.test/final' } })
        : new Response('done', { status: 200 }),
    });
    const handle = await f.client.request({ url: 'https://a.test/start', followRedirects: true });
    assert.deepEqual(f.lookups.map((entry) => entry.hostname), ['a.test', 'b.test']);
    assert.deepEqual(f.agents.map((entry) => entry.context.pinnedAddress.address), ['93.184.216.34', '1.1.1.1']);
    assert.deepEqual(f.agents.map((entry) => entry.context.servername), ['a.test', 'b.test']);
    assert.deepEqual(f.fetches.map((entry) => entry.url), ['https://a.test/start', 'https://b.test/final']);
    assert.deepEqual(handle.redirects, ['https://b.test/final']);
    assert.equal(f.agents[0].closeCount, 1, 'intermediate dispatcher closes before the next hop');
    assert.equal(await handle.response.text(), 'done');
    await handle.dispose();
    await handle.dispose();
    assert.equal(f.agents[1].closeCount, 1, 'final dispatcher disposes exactly once');
  }

                                                                         
  {
    const f = fakeRuntime(mod, {
      answers: {
        'a.test': [{ address: '93.184.216.34', family: 4 }],
        'b.test': [
          { address: '1.1.1.1', family: 4 },
          { address: '169.254.169.254', family: 4 },
        ],
      },
      responder: () => new Response('', { status: 302, headers: { location: 'https://b.test/metadata' } }),
    });
    await rejectsCode(
      f.client.request({ url: 'https://a.test/', followRedirects: true }),
      'DNS_PRIVATE',
      'redirect mixed DNS must be rejected',
    );
    assert.equal(f.fetches.length, 1);
    assert.deepEqual(f.lookups.map((entry) => entry.hostname), ['a.test', 'b.test']);
  }

                                                                      
  {
    const f = fakeRuntime(mod, {
      answers: { 'loop.test': [{ address: '93.184.216.34', family: 4 }] },
      responder: (_request, index) => new Response('', {
        status: 302,
        headers: { location: `https://loop.test/${index + 1}` },
      }),
    });
    await rejectsCode(
      f.client.request({ url: 'https://loop.test/0', followRedirects: true, maxRedirects: 2 }),
      'REDIRECT_LIMIT',
      'redirect cap',
    );
    assert.equal(f.fetches.length, 3);
    assert.ok(f.agents.every((agent) => agent.closeCount === 1), 'all redirect dispatchers must close');
  }

                                                                               
                                                                                  
  {
    const f = fakeRuntime(mod, {
      answers: {
        'post.test': [{ address: '93.184.216.34', family: 4 }],
        'other.test': [{ address: '1.1.1.1', family: 4 }],
      },
      responder: (_request, index) => index === 0
        ? new Response('', { status: 302, headers: { location: 'https://other.test/final' } })
        : new Response('ok'),
    });
    const handle = await f.client.request({
      url: 'https://post.test/start',
      method: 'POST',
      headers: { authorization: 'Bearer fixture', cookie: 'sid=fixture', 'content-type': 'text/plain' },
      body: 'payload',
      followRedirects: true,
      cookiePolicy: { mode: 'explicit' },
    });
    assert.equal(f.fetches[0].method, 'POST');
    assert.equal(f.fetches[0].body, 'payload');
    assert.equal(f.fetches[1].method, 'GET');
    assert.equal(f.fetches[1].body, undefined);
    assert.equal(f.fetches[1].headers.has('authorization'), false);
    assert.equal(f.fetches[1].headers.has('cookie'), false);
    assert.equal(f.fetches[1].headers.has('content-type'), false);
    await handle.dispose();
  }

                                                                            
  {
    const answers = { 'safe.test': [{ address: '93.184.216.34', family: 4 }] };
    await rejectsCode(
      fakeRuntime(mod, { answers }).client.request({ url: 'https://safe.test/', headers: { host: 'evil.test' } }),
      'HEADER_REJECTED',
      'Host override rejected',
    );
    await rejectsCode(
      fakeRuntime(mod, { answers }).client.request({ url: 'https://safe.test/', method: 'TRACE' }),
      'INVALID_METHOD',
      'forbidden Fetch method rejected',
    );
    await rejectsCode(
      fakeRuntime(mod, { answers }).client.request({ url: 'https://safe.test/', body: 'x' }),
      'INVALID_BODY',
      'GET body rejected',
    );
    await rejectsCode(
      fakeRuntime(mod, { answers }).client.request({ url: 'https://safe.test/', method: 'POST', body: '12345', maxRequestBodyBytes: 4 }),
      'INVALID_BODY',
      'request body cap',
    );
    await rejectsCode(
      fakeRuntime(mod, { answers }).client.request({ url: 'https://safe.test/', headers: { cookie: 'sid=x' } }),
      'COOKIE_POLICY',
      'cookies require an explicit policy',
    );
  }

                                                                               
                                                                            
                                                            
  {
    const reads = [];
    const writes = [];
    const f = fakeRuntime(mod, {
      answers: {
        'cookie-a.test': [{ address: '93.184.216.34', family: 4 }],
        'cookie-b.test': [{ address: '1.1.1.1', family: 4 }],
      },
      responder: (_request, index) => {
        if (index === 0) {
          return new Response('', { status: 302, headers: { location: '/same', 'set-cookie': 'a=1; Path=/' } });
        }
        if (index === 1) {
          return new Response('', { status: 302, headers: { location: 'https://cookie-b.test/cross', 'set-cookie': 'a=2; Path=/' } });
        }
        if (index === 2) {
          return new Response('', { status: 302, headers: { location: 'https://cookie-a.test/return', 'set-cookie': 'b=1; Path=/' } });
        }
        return new Response('ok', { headers: { 'set-cookie': 'a=3; Path=/' } });
      },
    });
    const handle = await f.client.request({
      url: 'https://cookie-a.test/start',
      followRedirects: true,
      cookiePolicy: {
        mode: 'jar',
        jar: {
          getCookieHeader: async (url) => { reads.push(url); return 'a=old'; },
          storeSetCookieHeaders: async (url, lines) => { writes.push({ url, lines: [...lines] }); },
        },
      },
    });
    assert.deepEqual(reads, ['https://cookie-a.test/start', 'https://cookie-a.test/same']);
    assert.equal(f.fetches[0].headers.get('cookie'), 'a=old');
    assert.equal(f.fetches[1].headers.get('cookie'), 'a=old');
    assert.equal(f.fetches[2].headers.has('cookie'), false);
    assert.equal(f.fetches[3].headers.has('cookie'), false);
    assert.equal(writes.length, 2);
    assert.deepEqual(writes.map((write) => write.url), [
      'https://cookie-a.test/start',
      'https://cookie-a.test/same',
    ]);
    await handle.dispose();

    const broken = fakeRuntime(mod, {
      answers: { 'cookie.test': [{ address: '93.184.216.34', family: 4 }] },
      responder: () => new Response('x', { headers: { 'set-cookie': 'sid=new' } }),
    });
    await rejectsCode(
      broken.client.request({
        url: 'https://cookie.test/',
        cookiePolicy: {
          mode: 'jar',
          jar: {
            getCookieHeader: async () => undefined,
            storeSetCookieHeaders: async () => { throw new Error('fixture jar locked'); },
          },
        },
      }),
      'COOKIE_POLICY',
      'cookie write fails closed',
    );
    assert.equal(broken.agents[0].destroyCount, 1);
  }

                                                             
  {
    const f = fakeRuntime(mod, {
      answers: { 'hang.test': () => new Promise(() => {}) },
    });
    await rejectsCode(
      f.client.request({ url: 'https://hang.test/', timeoutMs: 10 }),
      'ABORTED',
      'DNS timeout',
    );
    assert.equal(f.fetches.length, 0);
  }

                                                           
  {
    const capped = await mod.readResponseBytesCapped(new Response('abcdefghij'), 4);
    assert.equal(new TextDecoder().decode(capped.bytes), 'abcd');
    assert.equal(capped.truncated, true);
  }

                                                                               
                                                                               
                                                 
  {
    let observedHost = '';
    const server = http.createServer((request, response) => {
      observedHost = request.headers.host || '';
      response.end('socket-ok');
    });
    const port = await listen(server);
    try {
      let lookupCount = 0;
      const client = mod.createSafeHttpClient({
        lookupAll: async (hostname) => {
          lookupCount++;
          assert.equal(hostname, 'pin-http.test');
          return [
            { address: '127.0.0.1', family: 4 },
            { address: '127.0.0.2', family: 4 },
          ];
        },
      });
      const handle = await client.request({
        url: `http://pin-http.test:${port}/probe`,
        allowPrivate: true,
        timeoutMs: 2_000,
      });
      assert.equal(await handle.response.text(), 'socket-ok');
      assert.equal(handle.pinnedAddress.address, '127.0.0.1');
      assert.equal(observedHost, `pin-http.test:${port}`);
      assert.equal(lookupCount, 1);
      await handle.dispose();
    } finally {
      await closeServer(server);
    }
  }

  console.log('check:ssrf-safe-http OK: fail-closed DNS, pinned hops, sticky same-origin jar scope, explicit cookies, caps, SNI, and disposal');
}

try {
  await run();
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
