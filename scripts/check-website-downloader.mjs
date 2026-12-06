                                                                                      
                                                                                    
                                                        
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:website-downloader FAIL: ' + m); process.exit(1); };
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const safeFetch = fs.readFileSync(path.join(root, 'electron/safeWebsiteFetch.ts'), 'utf8').replace(/\r\n/g, '\n');

                                    
if (!/name:\s*'download_website'/.test(main)) fail('main.ts missing the download_website tool definition');
if (!/input_schema:[\s\S]{0,400}url:[\s\S]{0,300}max_pages:/.test(main.slice(main.indexOf("name: 'download_website'")))) fail('download_website schema must expose url + max_pages');
                                                                   
if (!/if \(name === 'download_website'\)/.test(main)) fail('main.ts missing the download_website dispatcher');
const disp = (main.match(/if \(name === 'download_website'\)\s*\{[\s\S]*?\n {4}\}/) || [''])[0];
if (!/readSessionWorkspaceDir\(sessionId\)/.test(disp)) fail('download_website must default out_dir under the session workspace');
if (!/Math\.min\(50,\s*Math\.max\(1,/.test(disp)) fail('download_website must clamp max_pages (1..50)');
if (!/downloadWebsite\(/.test(disp)) fail('download_website dispatcher must call the downloadWebsite helper');
                                                                                      
if (!/async function downloadWebsite\(/.test(main)) fail('main.ts missing the downloadWebsite helper');
const fn = (main.match(/async function downloadWebsite\([\s\S]*?\n\}\n/) || [''])[0];
if (!/safeFetchWebsiteResource\(u, remainingBytes,/.test(fn)) fail('downloadWebsite must route every page and asset through safeWebsiteFetch');
if (!/safeFetchWebsiteResource/.test(main.slice(0, main.indexOf('\n', main.indexOf('safeFetchWebsiteResource')) + 1))) fail('main must import the safe website fetch boundary');
if (!/dns\.lookup\(hostname, \{ all: true, verbatim: true \}\)/.test(safeFetch)) fail('safeWebsiteFetch must resolve and inspect every DNS answer');
if (!/answers\.some\(\(answer\) => !addressAllowed\(answer\.address, answer\.family as 4 \| 6\)\)/.test(safeFetch)) fail('safeWebsiteFetch must reject a hostname when any resolved address is private');
if (!/\['169\.254\.0\.0', 16\]/.test(safeFetch)) fail('safeWebsiteFetch must block link-local and cloud metadata addresses');
if (!/lookup: \(_hostname, _lookupOptions, callback\) => callback\(null, selected\.address, selected\.family\)/.test(safeFetch)) fail('safeWebsiteFetch must pin the vetted DNS address into the request');
if (!/const next = new URL\(location, url\)\.href;[\s\S]*visit\(next, redirectsLeft - 1\)/.test(safeFetch)) fail('safeWebsiteFetch must re-run the DNS boundary on every redirect hop');
if (!/url\.protocol !== 'http:' && url\.protocol !== 'https:'/.test(safeFetch)) fail('safeWebsiteFetch must reject non-http protocols');
if (!/collectChunksCapped\(response, maxBytes\)/.test(safeFetch)) fail('safeWebsiteFetch must enforce the byte cap while streaming');
if (!/totalBytes\s*<\s*opts\.maxBytes/.test(fn)) fail('downloadWebsite must enforce a total-byte cap');
if (!/MANIFEST\.json/.test(fn)) fail('downloadWebsite must write a MANIFEST.json');
if (!/req\.setTimeout\(timeoutMs, \(\) => req\.destroy\(new Error\('request timed out'\)\)\)/.test(safeFetch)) fail('safeWebsiteFetch must apply a socket timeout');
                                                                                 
if (!/download_website:\s*'high'/.test(main)) fail('download_website must be classified high-risk in TOOL_RISK');

const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(fs.readFileSync(path.join(root, 'scripts/check-website-downloader.mjs'), 'utf8'))) fail('this guard contains an em/en dash');
console.log('check:website-downloader OK');
