                                                                                 
                                                                                
                                                                              
                                                                       
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:read-file-image FAIL: ' + m); process.exit(1); };
const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');

                                                                                       
if (!/function imageToolResult\(images: Array<\{ media_type: string; data: string \}>, text: string\)/.test(main)) fail('imageToolResult helper missing');

                                                                                   
                                                                          
const rf = (main.match(/if \(name === 'read_file'\)\s*\{[\s\S]*?\n    \}/) || [''])[0];
if (!rf) fail('read_file handler block not found');
if (!/const imgMt =/.test(rf)) fail('read_file must detect an image media type');
for (const ext of ["'.png'", "'.webp'", "'.gif'", "'.bmp'", "'.jpg'", "'.jpeg'"]) {
  if (!rf.includes(ext)) fail(`read_file image detection must cover ${ext}`);
}
if (!/if \(imgMt\) \{[\s\S]{0,400}return imageToolResult\(\[\{ media_type: imgMt, data: imgBuf\.toString\('base64'\) \}\]/.test(rf)) fail('read_file must return the image via imageToolResult when the path is an image');
if (!/stat\.size > 4_400_000/.test(rf)) fail('read_file image path must enforce the ~4.4MB vision cap');
                                                                                   
const imgIdx = rf.indexOf('if (imgMt)');
const utf8Idx = rf.indexOf("fs.readFileSync(p, 'utf-8')");
if (imgIdx < 0 || utf8Idx < 0 || imgIdx > utf8Idx) fail('the image branch must come BEFORE the utf-8 read in read_file');
                                                           
if (!/ocr_read/.test(rf)) fail('read_file image result should mention ocr_read for verbatim text extraction');

console.log('check:read-file-image OK');
