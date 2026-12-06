#!/usr/bin/env node
                                                                             
  
                                                                                
                                                                                   
                                                                                
                                                                                   
                                                                                 
                                                                                  
  
                                                                                 
                                                                                 
                        
                                                                                 
                                                                              
                                                                        
                                                                                 
                                                              
                                                                                  
                                                            
  
                                                                              
                                                              

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mainPath = join(root, 'electron', 'main.ts');
const mainSrc = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                                
expect(/name: 'web_read'/.test(mainSrc), 'web_read is registered as an agent tool');
expect(/if \(name === 'web_read'\)/.test(mainSrc), 'web_read has a dispatch branch');
expect(/web_read: 'high'/.test(mainSrc),
  'web_read is classified as network egress like its siblings',
  'web_read is not classified high; a read path that reaches the network is still egress');
{
  const at = mainSrc.indexOf("if (name === 'web_read')");
  const body = mainSrc.slice(at, at + 2600);
  expect(/isPrivateHost\(host\)/.test(body) && /dns\.lookup\(host/.test(body),
    'the dispatch refuses private addresses literally AND after DNS resolution',
    'the dispatch does not apply the SSRF posture, so reading a page could probe the LAN');
  expect(/AbortSignal\.timeout\(WEB_READ_TIMEOUT_MS\)/.test(body),
    'every fetch is bounded by a timeout so a slow host cannot hold a turn open');
  expect(!/credentials|cookie/i.test(body),
    'the reader sends no cookies or credentials',
    'the reader appears to attach credentials, which would make it an authenticated fetch');
}
{
                                                                                  
                                                                                  
                                     
  const at = mainSrc.indexOf("name: 'web_read'");
  const def = mainSrc.slice(at, at + 1800);
  expect(/does NOT run JavaScript|browser_navigate/.test(def),
    'the tool description names the browser fallback for pages it cannot read');
  expect(/CONCURRENT/i.test(def), 'the description advertises concurrent reads');
}

                                                                                
const tmp = mkdtempSync(join(tmpdir(), 'apex-web-read-'));
try {
  const bundle = join(tmp, 'webRead.mjs');
  execFileSync(process.execPath, [
    join(root, 'node_modules', 'esbuild', 'bin', 'esbuild'),
    join(root, 'electron', 'webRead.ts'),
    '--bundle', '--format=esm', '--platform=node', `--outfile=${bundle}`, '--log-level=silent',
  ], { cwd: root });
  const mod = await import(`file://${bundle.replace(/\\/g, '/')}`);

  const PAGE = '<!doctype html><html><head><title>Doc</title></head><body>'
    + '<nav><a href="/n">Nav</a></nav><script>var tracker = 1;</script><style>.x{}</style>'
    + '<article><h1>Heading</h1><p>Body &amp; text.</p><ul><li>One</li></ul>'
    + '<p><a href="/next">next</a></p></article><footer>Foot</footer></body></html>';
  const deps = (over = {}) => ({
    assertPublicAddress: async () => {},
    fetchUrl: async (url) => ({ status: 200, finalUrl: url, contentType: 'text/html', body: PAGE, bytes: PAGE.length }),
    ...over,
  });

  const [doc] = await mod.webRead(mod.normalizeRequest({ url: 'https://example.test/doc' }), deps());
  expect(doc.ok === true && /# Heading/.test(doc.text) && /Body & text/.test(doc.text),
    'a page is returned as readable text with structure preserved');
  expect(!/tracker/.test(doc.text) && !/Nav/.test(doc.text) && !/Foot/.test(doc.text) && !/<[a-z]/i.test(doc.text),
    'scripts, navigation, footers and raw tags are stripped',
    'page furniture or markup leaked into the text, which is what burns context');
  expect(!/Doc/.test(doc.text),
    'the document <head> never leaks into the body text',
    'the <title> leaked into the body, so the title reads as the first line of the article');

                                                                
  let fetched = false;
  const [blocked] = await mod.webRead(mod.normalizeRequest({ url: 'https://internal.test/' }), deps({
    assertPublicAddress: async () => { throw new Error('resolves to a private address'); },
    fetchUrl: async () => { fetched = true; throw new Error('should never run'); },
  }));
  expect(blocked.ok === false && blocked.reason === 'blocked_address' && fetched === false,
    'a refused address is never fetched at all',
    'the reader attempted the request before deciding the address was refused');

  const [scheme] = await mod.webRead(mod.normalizeRequest({ url: 'file:///etc/passwd' }), deps());
  expect(scheme.ok === false && scheme.reason === 'blocked_scheme', 'non-http schemes are refused');

  const [huge] = await mod.webRead(mod.normalizeRequest({ url: 'https://a.test/big' }), deps({
    fetchUrl: async (url) => ({ status: 200, finalUrl: url, contentType: 'text/html', body: 'x', bytes: 999 * 1024 * 1024 }),
  }));
  expect(huge.ok === false && huge.reason === 'too_large', 'an oversized response is refused, not silently truncated');

  const [spa] = await mod.webRead(mod.normalizeRequest({ url: 'https://a.test/app' }), deps({
    fetchUrl: async (url) => ({ status: 200, finalUrl: url, contentType: 'text/html', body: '<html><body><div id=root></div></body></html>', bytes: 45 }),
  }));
  expect(spa.ok === false && spa.reason === 'empty_extraction' && /browser_/.test(spa.detail || ''),
    'a client-rendered page reports WHY it was empty and names the browser tools',
    'an empty client-rendered page returns as ordinary empty content, which reads as "nothing there"');

                                                        
  let inFlight = 0; let peak = 0;
  const urls = Array.from({ length: 6 }, (_u, i) => `https://a.test/${i}`);
  const docs = await mod.webRead(mod.normalizeRequest({ urls, concurrency: 3 }), deps({
    fetchUrl: async (url) => {
      inFlight += 1; peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight -= 1;
      return { status: 200, finalUrl: url, contentType: 'text/html', body: `<html><body><p>${url}</p></body></html>`, bytes: 50 };
    },
  }));
  expect(peak > 1, `reads actually run in parallel (peak ${peak})`, 'reads ran serially, so the concurrency is decorative');
  expect(peak <= 3, `parallelism respects the requested cap (peak ${peak})`, `peak ${peak} exceeded the cap of 3`);
  expect(docs.every((d, i) => d.ok && d.text.includes(urls[i])),
    'results stay aligned with the requested order',
    'results came back misaligned, so an agent would attribute content to the wrong URL');

                                              
  const wild = mod.normalizeRequest({ urls: Array.from({ length: 99 }, (_u, i) => `https://a.test/${i}`), concurrency: 500, maxCharsPerDoc: 5e8 });
  expect(wild.urls.length <= mod.WEB_READ_MAX_URLS
    && wild.concurrency <= mod.WEB_READ_MAX_CONCURRENCY
    && wild.maxCharsPerDoc <= mod.WEB_READ_MAX_CHARS,
    'URL count, concurrency and character budget are all clamped',
    'a caller can exceed the declared bounds');

  const long = `<html><body>${'<p>filler.</p>'.repeat(9000)}</body></html>`;
  const [truncated] = await mod.webRead(mod.normalizeRequest({ url: 'https://a.test/long', maxCharsPerDoc: 1500 }), deps({
    fetchUrl: async (url) => ({ status: 200, finalUrl: url, contentType: 'text/html', body: long, bytes: long.length }),
  }));
  expect(truncated.truncated === true && /truncated at 1500 characters/.test(truncated.text),
    'truncation is stated in the text rather than silently dropping content');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`check-web-read: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-web-read: PASS (${relative(root, mainPath)} + electron/webRead.ts; no webview, SSRF-refused before fetch, bounded, honest about client-rendered pages)`);
