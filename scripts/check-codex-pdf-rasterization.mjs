import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-codex-pdf-rasterization: ${m}`); };
const read = (p) => fs.readFileSync(p, 'utf8');
const need = (src, re, m) => { if (!re.test(src)) fail(m); };
const no = (src, re, m) => { if (re.test(src)) fail(m); };

const main = read('electron/main.ts');
const preload = read('electron/preload.ts');
const types = read('src/types.ts');
const chat = read('src/components/ChatPane.tsx');
const pkg = read('package.json');

need(types, /pdfPages\?: Array<\{ media_type: string; data: string; page: number \}>/,
  'Attachment must persist cached PDF page screenshots');
need(types, /pdfPages: \(path: string, maxPages\?: number\) => Promise<Array<\{ media_type: string; data: string; page: number \}>>/,
  'window.api.attachment.pdfPages must be typed');
need(preload, /pdfPages: \(path: string, maxPages\?: number\) => ipcRenderer\.invoke\('media:pdfPages', path, maxPages\)/,
  'preload must bridge media:pdfPages');

need(main, /pathToFileURL/, 'main must use file URLs for hidden PDF rendering');
need(main, /ipcMain\.handle\('media:pdfPages'[\s\S]{0,900}new BrowserWindow\(/,
  'main must expose media:pdfPages using a hidden BrowserWindow');
need(main, /offscreen:\s*true/, 'PDF renderer window must be offscreen');
need(main, /capturePage\(\)/, 'PDF renderer must capture page images');
need(main, /toJPEG\(82\)/, 'PDF renderer must emit bounded JPEG page images');
need(main, /page: number/, 'PDF page frames must retain their page number');

need(chat, /turnProvider === 'openai' && a\.type === 'pdf' && a\.path && !a\.pdfPages/,
  'ChatPane must rasterize PDFs only for OpenAI/Codex turns');
need(chat, /window\.api\.attachment\.pdfPages\(a\.path, 4\)/,
  'ChatPane must request a bounded PDF page count');
                                                                      
                                                                              
                                                      
need(chat, /for \(const attArr of \[turnAttachments, replayAttachments\]\)/,
  'ChatPane extraction pass must cover replay attachments too');
need(chat, /attArr\[i\] = \{ \.\.\.a, pdfPages: pages \}/,
  'ChatPane must cache rendered PDF pages on the attachment');

need(main, /Array\.isArray\(a\.pdfPages\) && a\.pdfPages\.length/,
  'Codex input conversion must prefer cached PDF page images');
need(main, /<pdf name="\$\{a\.name\}" pages="\$\{a\.pdfPages\.length\}"/,
  'Codex input conversion must bracket PDF page images');
                                                                       
                                                                           
                                                                                 
                                             
need(main, /const pageUrl = `data:\$\{page\.media_type\};base64,\$\{page\.data\}`;\s*\n\s*if \(isValidPayloadImageUrl\(pageUrl\)\) inputs\.push\(\{ type: 'image', url: pageUrl, detail: 'high' \}\);/,
  'Codex input conversion must send each PDF page as a validated high-detail image');
need(main, /page rasterization failed, so this model only has file metadata/,
  'Codex PDF fallback must be honest when rendering fails');
no(main, /not directly viewable by this model/,
  'Codex PDF path must no longer always claim PDFs are not viewable');

need(pkg, /"check:codex-pdf-rasterization":\s*"node scripts\/check-codex-pdf-rasterization\.mjs"/,
  'package.json must register this guard');

console.log('check-codex-pdf-rasterization: OK');
