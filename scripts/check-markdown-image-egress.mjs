#!/usr/bin/env node
                                                                              
  
                                                                            
                                                                               
                                                                              
                                                                             
                                                                                
                                                                                 
                                                                    
  
                                                                            
                                                                                
                                                                                
              

import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                           
const SURFACES = [
  'src/components/ChatPane.tsx',
  'src/components/chat/SideChat.tsx',
  'src/components/SideChatDrawer.tsx',
  'src/components/chat/ToolCallBlock.tsx',
];

for (const rel of SURFACES) {
  const text = readFileSync(join(root, rel), 'utf8').replace(/\r\n/g, '\n');
  const renders = (text.match(/<ReactMarkdown/g) || []).length;
  expect(renders > 0, `${rel} renders markdown (${renders} site(s))`,
    `${rel} no longer renders markdown; update this guard's surface list`);

                                                                             
                                                                                
  const transforms = (text.match(/urlTransform=\{safeMarkdownUrl\}/g) || []).length;
  expect(transforms >= renders,
    `${rel} applies safeMarkdownUrl at all ${renders} render site(s)`,
    `${rel} has ${renders} markdown render site(s) but only ${transforms} urlTransform; an ungated site can fetch`);

  expect(/img: SafeMarkdownImage/.test(text),
    `${rel} routes markdown images through the consent gate`,
    `${rel} renders markdown images with no gate, so remote images fetch on render`);
}

                                      
const gatePath = join(root, 'src/components/chat/SafeMarkdownImage.tsx');
const gate = readFileSync(gatePath, 'utf8').replace(/\r\n/g, '\n');
expect(/const LOCAL_SCHEMES = \/\^\(\?:data:\|blob:\|file:\)\/i;/.test(gate),
  'only data/blob/file are treated as local (no network)',
  'the local-scheme set changed; a network scheme may be rendering directly');
expect(/const \[allowed, setAllowed\] = useState\(false\);/.test(gate),
  'remote images start blocked and require an explicit click',
  'remote images no longer default to blocked');
expect(/onClick=\{\(\) => \{[\s\S]{0,120}?setAllowed\(true\);/.test(gate),
  'loading a remote image requires an operator click',
  'the consent click no longer sets the allowed state');
expect(/hostOf\(url\)/.test(gate),
  'the destination host is shown before anything is fetched',
  'the operator cannot see where the image would load from');
expect(/javascript\|vbscript/.test(gate),
  'urlTransform strips executing schemes');

                                                                               
                                                                            
                                                                              
                                                                              
                                                                     
                                                         
expect(/window\.api\.attachment\.fetchActivatedImage\(url\)/.test(gate),
  'activation routes through the host fetch membrane',
  'activation hands the remote URL to the browser, so a click still issues a credentialed request');
expect(/src=\{loaded\}/.test(gate),
  'the rendered image uses inert bytes returned by the host',
  'the rendered image still points at the remote URL');
expect(!/src=\{url\}[\s\S]*?LOCAL_SCHEMES/.test(gate) && /LOCAL_SCHEMES\.test\(url\)[\s\S]{0,220}?src=\{url\}/.test(gate),
  'only local schemes render straight from their URL');

{
  const mainSrc = readFileSync(join(root, 'electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
  const at = mainSrc.indexOf("ipcMain.handle('media:fetchActivatedImage'");
  const membrane = at >= 0 ? mainSrc.slice(at, at + 4200) : '';
  expect(membrane.length > 0, 'the host membrane handler exists',
    'no media:fetchActivatedImage handler; activation has no membrane');
  expect(/parsed\.protocol !== 'https:'/.test(membrane), 'membrane allows https only');
  expect(/isPrivateHost\(parsed\.hostname\)/.test(membrane), 'membrane refuses private/loopback/metadata hosts');
  expect(/dns\.lookup\(parsed\.hostname/.test(membrane), 'membrane resolves DNS to catch a rebind to a private address');
  expect(/redirect: 'manual'/.test(membrane) && /redirected/.test(membrane),
    'membrane does not follow redirects',
    'membrane follows redirects, which can move the request to an unvetted address');
  expect(/useSessionCookies: false/.test(membrane), 'membrane sends no ambient credentials');
  expect(/ACTIVATED_IMAGE_MAX_BYTES/.test(membrane), 'membrane enforces a byte ceiling');
  expect(/ACTIVATED_IMAGE_MIME\.has\(res\.mime\)/.test(membrane), 'membrane enforces an image MIME allowlist');
  const mimeAt = mainSrc.indexOf('const ACTIVATED_IMAGE_MIME = new Set([');
  const mimeBlock = mimeAt >= 0 ? mainSrc.slice(mimeAt, mainSrc.indexOf(']);', mimeAt)) : '';
  expect(!/svg/i.test(mimeBlock),
    'SVG is not an allowed activated image type',
    'SVG is allowed; it can carry script and its own remote references');
}

                                               
const validate = (src) => {
  if (!/const \[allowed, setAllowed\] = useState\(false\)/.test(src)) throw new Error('not default-blocked');
  if (/^(?:data:|blob:|file:|https?:)/.test('https:') && /https\?:/.test(src.match(/const LOCAL_SCHEMES = .*/)?.[0] || '')) {
    throw new Error('http treated as local');
  }
  if (!/setAllowed\(true\);/.test(src)) throw new Error('no consent click');
};
const mutations = [
  ['remote images default to allowed', (s) => s.replace('const [allowed, setAllowed] = useState(false);', 'const [allowed, setAllowed] = useState(true);')],
  ['http added to the local-scheme set', (s) => s.replace('const LOCAL_SCHEMES = /^(?:data:|blob:|file:)/i;', 'const LOCAL_SCHEMES = /^(?:data:|blob:|file:|https?:)/i;')],
  ['consent click removed', (s) => s.replace('setAllowed(true);', 'setAllowed(false);')],
];
for (const [name, mutate] of mutations) {
  let rejected = false;
  try { validate(mutate(gate)); } catch { rejected = true; }
  expect(rejected, `mutation tooth bites: ${name}`, `mutation tooth did NOT bite: ${name}`);
}

if (failures) {
  console.error(`check-markdown-image-egress: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-markdown-image-egress: PASS (${SURFACES.length} surfaces; ${relative(root, gatePath)})`);
