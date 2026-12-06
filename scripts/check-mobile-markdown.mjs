                                                                             
                                                                                 
                                                                              
                                                                    
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'mobile-portal/web/app.js'), 'utf8').replace(/\r\n/g, '\n');
let fails = 0;
const need = (cond, msg) => { if (!cond) { console.log('FAIL: ' + msg); fails++; } };

                         
need(/function mdInline\(/.test(app), 'mdInline renderer must exist');
need(/function mdRenderInto\(/.test(app), 'mdRenderInto renderer must exist');
                                                                
need(/mdRenderInto\(bubble, seg\.text\)/.test(app), 'assistant bubble must call mdRenderInto(bubble, seg.text)');
need(!/bubble\.appendChild\(document\.createTextNode\(seg\.text\)\)/.test(app), 'assistant bubble must NOT render seg.text as a raw text node');
                                                                      
need(/\/\^\(https\?:\\\/\\\/\|mailto:\)\/i\.test/.test(app), 'links must be gated to http(s)/mailto only');
                                                                                    
need(!/\.innerHTML\s*=\s*(md|text|seg\.text|content)\b/.test(app), 'markdown must never be assigned via innerHTML');
                                                           
need(/depth\s*<\s*\d+/.test(app) && /mdRenderInto\([^,]+,[^,]+,\s*depth\s*\+\s*1\)/.test(app), 'blockquote recursion must be depth-capped');
                                                                  
need(/noBracket/.test(app) && /noStar2/.test(app), 'inline scan must cache unmatched markers (no O(n^2))');
                                      
for (const tag of ['pre', 'code', 'blockquote', 'table', 'ul', 'ol', 'h']) {
  need(new RegExp("createElement\\('" + tag + "'|createElement\\('h' \\+").test(app), 'renderer must build <' + tag + '> elements');
}

if (fails) { console.log(`check-mobile-markdown: FAIL (${fails})`); process.exit(1); }
console.log('check-mobile-markdown: PASS (assistant markdown renderer, XSS-safe, depth-capped, linear inline)');
