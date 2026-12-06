#!/usr/bin/env node
                                                                
                                                                            
                                                                                
                                                   
  
                                                                          
                                                                              
                                                 




import fs from 'node:fs';
import path from 'node:path';

let failed = 0;
const ok = (m) => console.log('ok: ' + m);
const need = (cond, m) => { if (!cond) { console.error('FAIL: ' + m); failed++; } else ok(m); };

                                                    
const SHARED = 'src/lib/markdownPlugins.ts';
const shared = fs.readFileSync(SHARED, 'utf8');

need(/\[\s*remarkMath\s*,\s*\{\s*singleDollarTextMath:\s*false\s*\}\s*\]/.test(shared),
  'MM-01 shared chain passes [remarkMath, { singleDollarTextMath: false }]');
need(/export const CHAT_REMARK_PLUGINS/.test(shared) && /export const CHAT_REHYPE_PLUGINS/.test(shared),
  'MM-02 shared chain exports CHAT_REMARK_PLUGINS + CHAT_REHYPE_PLUGINS');

                                                                                
                                                                                    
const offenders = [];
const usesShared = [];
const walk = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (!/\.(ts|tsx)$/.test(e.name)) continue;
    const rel = p.split(path.sep).join('/');
    if (rel === SHARED) continue;
    const src = fs.readFileSync(p, 'utf8');
    if (/from '(remark-math|rehype-katex)'/.test(src)) offenders.push(rel);
    if (/CHAT_REMARK_PLUGINS/.test(src)) usesShared.push(rel);
  }
};
walk('src');
need(offenders.length === 0,
  `MM-03 no renderer imports remark-math/rehype-katex directly (offenders: ${offenders.join(', ') || 'none'})`);
need(usesShared.length >= 2,
  `MM-04 chat renderers consume the shared chain (${usesShared.length} file(s): ${usesShared.join(', ')})`);

                                                                              
for (const f of ['src/components/ChatPane.tsx', 'src/components/chat/SideChat.tsx']) {
  const src = fs.readFileSync(f, 'utf8');
  need(/remarkPlugins=\{CHAT_REMARK_PLUGINS\}/.test(src) && /rehypePlugins=\{CHAT_REHYPE_PLUGINS\}/.test(src),
    `MM-05 ${f} passes the shared plugin chain`);
}

                                                                           
const { unified } = await import('unified');
const remarkParse = (await import('remark-parse')).default;
const remarkGfm = (await import('remark-gfm')).default;
const remarkMath = (await import('remark-math')).default;
const { visit } = await import('unist-util-visit');

const parse = (md, mathOpts) => {
  const proc = unified().use(remarkParse).use(remarkGfm);
  if (mathOpts === undefined) proc.use(remarkMath);
  else proc.use(remarkMath, mathOpts);
  return proc.runSync(proc.parse(md));
};
const mathNodes = (tree) => {
  const hits = [];
  visit(tree, (n) => { if (n.type === 'inlineMath' || n.type === 'math') hits.push(n); });
  return hits;
};
const flatText = (tree) => {
  let s = '';
  visit(tree, (n) => { if (n.type === 'text' || n.type === 'inlineMath' || n.type === 'math') s += n.value; });
  return s;
};

                                                                            
const MONEY = 'a $1,200 display and a $25 cable, 10-20% off';
const SHIPPED = { singleDollarTextMath: false };

const fixed = parse(MONEY, SHIPPED);
need(mathNodes(fixed).length === 0,
  `MM-06 money prose yields ZERO math nodes with the shipped options (got ${mathNodes(fixed).length})`);
need(flatText(fixed) === MONEY,
  `MM-07 money prose survives verbatim (got: ${JSON.stringify(flatText(fixed))})`);

                                                                                      
const buggy = parse(MONEY, undefined);
need(mathNodes(buggy).length > 0,
  'MM-08 default remark-math options still mangle it (guard can fail => it is meaningful)');

                                         
const text2 = parse('inline $$x^2$$ done', SHIPPED);
const t2 = mathNodes(text2);
need(t2.length === 1 && t2[0].type === 'inlineMath' && t2[0].value === 'x^2',
  `MM-09 $$x^2$$ still parses as text math (got ${JSON.stringify(t2.map((n) => [n.type, n.value]))})`);

                                       
const block = parse('$$\n\\frac{a}{b}\n$$', SHIPPED);
const b1 = mathNodes(block);
need(b1.length === 1 && b1[0].type === 'math' && b1[0].value.includes('\\frac'),
  `MM-10 $$ block math still parses (got ${JSON.stringify(b1.map((n) => n.type))})`);

if (failed) { console.error(`\ncheck-markdown-money: ${failed} FAILED`); process.exit(1); }
console.log('\ncheck-markdown-money: all checks passed');
