                                                                               
  
                                                                 
                                                                             
                                                                               
                                                                             
                                                                                
                                                                             
                                                                            
                                                    
  
                                                                            
                                                                             
                                                                          
                                                                              
                                                                  
import fs from 'node:fs';
import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(join(root, 'electron', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
const modSrc = fs.readFileSync(join(root, 'electron', 'payloadImage.ts'), 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failures++;
  }
}

                                                  
const tmp = mkdtempSync(join(tmpdir(), 'apex-payload-image-'));
let mod;
try {
  const outfile = join(tmp, 'payloadImage.mjs');
  await build({
    entryPoints: [join(root, 'electron', 'payloadImage.ts')],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
  });
  mod = await import(pathToFileURL(outfile).href);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
const { isValidPayloadImageUrl, sanitizePayloadImageItems, sanitizePayloadImageUrls } = mod;
assert(typeof isValidPayloadImageUrl === 'function', 'payloadImage.ts exports isValidPayloadImageUrl');
assert(typeof sanitizePayloadImageItems === 'function', 'payloadImage.ts exports sanitizePayloadImageItems');
assert(typeof sanitizePayloadImageUrls === 'function', 'payloadImage.ts exports sanitizePayloadImageUrls');

                                                                              
const GOOD_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const MUST_PASS = [
  GOOD_PNG,
  'https://x.ai/img.png',
  'http://localhost:8080/shot.png',                                          
  'data:image/jpeg;base64,/9j/4AAQSkZJRg==',                                
  'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',                           
];
const MUST_REJECT = [
  '',         
  '   ',                   
  ` ${GOOD_PNG}`,                                                       
  'https://x.ai/img.png ',                                                
  'https://x.ai/bad path.png',                                                          
  'data:image/png;base64,',                                                     
  'data:image/png;base64,AAA',                                
  'data:image/png;base64,AA==',                                        
  'data:image/png;base64,!!!not-base64!!!!',                          
  'data:text/html;base64,AAAAAAAA',                        
  'data:image/png,rawnotbase64',                      
  'data:',                    
  'file:///c:/x.png',                                          
  'blob:abc',                                                  
  'blob:https://x.ai/550e8400-e29b-41d4-a716-446655440000',
  'iVBORw0KGgo',                                  
  '/relative/path.png',                 
  'C:\\Users\\you\\shot.png',                
  'not a url',
  'file-Abc123XYZ',                                  
  'assets/grok/img_01.png',                                                    
  'https://',                           
  'http:///x',                                                                    
  'https://x.ai\\bad.png',                                                                     
  'ftp://x.ai/img.png',                      
  null,
  undefined,
  42,
  {},
  ['data:image/png;base64,AAAAAAAA'],
];
for (const url of MUST_PASS) {
  assert(isValidPayloadImageUrl(url) === true, `validator must ACCEPT ${JSON.stringify(url)}`);
}
for (const url of MUST_REJECT) {
  let verdict;
  try {
    verdict = isValidPayloadImageUrl(url);
  } catch (e) {
    verdict = `THREW: ${e?.message}`;
  }
  assert(verdict === false, `validator must REJECT ${JSON.stringify(String(url)).slice(0, 80)} (got ${verdict})`);
}

                                                                           
const sanitized = sanitizePayloadImageUrls([
  GOOD_PNG,
  '',
  null,
  undefined,
  'data:image/png;base64,',
  'https://x.ai/img.png',
  'https://x.ai/img.png',              
  '/relative/path.png',
]);
assert(
  sanitized.length === 2 && sanitized[0] === GOOD_PNG && sanitized[1] === 'https://x.ai/img.png',
  `sanitizePayloadImageUrls must keep exactly the 2 valid urls in order (got ${JSON.stringify(sanitized.map((u) => u.slice(0, 40)))})`,
);
let nonArray;
try {
  nonArray = sanitizePayloadImageUrls('not-an-array');
} catch (e) {
  nonArray = `THREW: ${e?.message}`;
}
assert(Array.isArray(nonArray) && nonArray.length === 0, `sanitizePayloadImageUrls must be total on non-array input (got ${nonArray})`);

                                                                                
assert(
  /import \{ isValidPayloadImageUrl, sanitizePayloadImageItems, sanitizePayloadImageUrls \} from '\.\/payloadImage\.js';/.test(main),
  "main.ts imports all shared payload image validators from './payloadImage.js'",
);

                                                                               
                                                                          
                                                                                 
function siteGuarded(name, anchorRe) {
  const m = anchorRe.exec(main);
  assert(m, `push site present: ${name} (anchor ${anchorRe})`);
  return m;
}

                                                                               
                                                                   
siteGuarded(
  'pushImageUrl chokepoint',
  /const pushImageUrl = \(url: string\) => \{\n(?:[^\n]*\n){0,4}?\s*if \(!isValidPayloadImageUrl\(url\)\) return;/,
);

                                       
siteGuarded(
  'inputForPayload PDF pages',
  /const pageUrl = `data:\$\{page\.media_type\};base64,\$\{page\.data\}`;\n\s*if \(isValidPayloadImageUrl\(pageUrl\)\) inputs\.push\(\{ type: 'image', url: pageUrl/,
);

                                                                             
                                                                                      
siteGuarded(
  'inputForPayload image attachment',
  /const imgUrl = `data:\$\{a\.mediaType\};base64,\$\{a\.data\}`;\n\s*if \(isValidPayloadImageUrl\(imgUrl\)\) inputs\.push\(\{ type: 'image', url: imgUrl/,
);
assert(
  /if \(a\.path\) inputs\.push\(\{ type: 'localImage', path: a\.path, detail: 'high' \}\);/.test(main),
  "localImage/path branch remains an UNVALIDATED local-path input (it is not a url)",
);

                                          
siteGuarded(
  'inputForPayload video frames',
  /const frUrl = `data:\$\{fr\.media_type\};base64,\$\{fr\.data\}`;\n\s*if \(isValidPayloadImageUrl\(frUrl\)\) inputs\.push\(\{ type: 'image', url: frUrl/,
);

                                                                            
                                                  
siteGuarded(
  'carried-history allImageUrls sanitize',
  /const allImageUrls = sanitizePayloadImageUrls\(\[\n\s*\.\.\.recent\.flatMap\(\(m\) => this\.transcriptImageUrls\(m\.content\)\),\n\s*\.\.\.storedToolActivity\.imageUrls,\n\s*\]\);/,
);

                                                                                     
siteGuarded(
  'transcriptImageUrls base64 branch',
  /const dataUrl = `data:\$\{mediaType\};base64,\$\{source\.data\}`;\n\s*if \(isValidPayloadImageUrl\(dataUrl\)\) urls\.push\(dataUrl\);/,
);
siteGuarded(
  'transcriptImageUrls source.url branch',
  /source\?\.type === 'url' && typeof source\.url === 'string'\) \{\n\s*if \(isValidPayloadImageUrl\(source\.url\)\) urls\.push\(source\.url\);/,
);
siteGuarded(
  'transcriptImageUrls item.url branch',
  /typeof item\.url === 'string'\) \{\n\s*if \(isValidPayloadImageUrl\(item\.url\)\) urls\.push\(item\.url\);/,
);

                                                                                
                                                                           
                                                                  
siteGuarded(
  'transcript collector base64 branch',
  /const dataUrl = `data:\$\{mediaType\};base64,\$\{source\.data\}`;\n\s*if \(isValidPayloadImageUrl\(dataUrl\)\) urls\.push\(dataUrl\);/,
);
siteGuarded(
  'transcript collector source.url branch',
  /source\?\.type === 'url' && typeof source\.url === 'string'\) \{\n\s*if \(isValidPayloadImageUrl\(source\.url\)\) urls\.push\(source\.url\);/,
);
siteGuarded(
  'transcript collector item.url branch (raw-string url — the likely culprit)',
  /typeof item\.url === 'string'\) \{\n\s*if \(isValidPayloadImageUrl\(item\.url\)\) urls\.push\(item\.url\);/,
);
                                                                           
                                                                         
                                                             
{
  const stripped = main.replace(/if \(isValidPayloadImageUrl\((?:src|blk|item|source)\.url\)\) urls\.push\((?:src|blk|item|source)\.url\);/g, '');
  assert(
    !/urls\.push\((?:src|blk|item|source)\.url\)/.test(stripped),
    'no unguarded urls.push(<raw url>) remains in the image-url collectors',
  );
  const strippedData = main.replace(/if \(isValidPayloadImageUrl\(dataUrl\)\) urls\.push\(dataUrl\);/g, '');
  assert(!/urls\.push\(dataUrl\)/.test(strippedData) && !/urls\.push\(`data:/.test(main), 'no unguarded data-url push remains in the image-url collectors');
}

                                                                              
                                                                               
                                                                             
                                                          
siteGuarded(
  'Grok tool-result images bounded via xaiBoundImageUrls',
  /const capped = xaiBoundImageUrls\(turnToolImages\);/,
);
siteGuarded(
  'xaiBoundImageUrls sanitizes every url via sanitizePayloadImageUrls',
  /for \(const url of sanitizePayloadImageUrls\(raw\)\) \{/,
);
assert(
  /\.\.\.capped\.map\(\(url\) => \(\{ type: 'image_url' as const, image_url: \{ url \} \}\)\),/.test(main),
  'Grok image_url push still maps only the capped (sanitized) list',
);

                                                                              
assert(/export function isValidPayloadImageUrl\(url: unknown\): boolean \{\n\s*try \{/.test(modSrc), 'isValidPayloadImageUrl body is wrapped in try/catch (total)');
assert(/new URL\(/.test(modSrc), 'validator actually parses http(s) urls via new URL');

if (failures > 0) {
  console.error(`check-payload-image-url: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-payload-image-url OK — production validator executed against corpus; all image push sites wired');
