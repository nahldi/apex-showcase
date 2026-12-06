                                                                               
  
                                                                            
                                                                                    
                                                                
                                                                                
                                                                                
                                                         
  
                                              
                                                                          
                                                                              
                    
                                                                              
                                                                                
                                                                     
                                                                               
                                                                            
                         
import fs from 'node:fs';
import path from 'node:path';

const CSS = 'src/index.css';
const ROOT = 'src/components';
const fail = (m) => { throw new Error(`check-coarse-pointer-affordances: ${m}`); };

const css = fs.readFileSync(CSS, 'utf8');

                                                                              
                                    
                                                                              

                                                                  
function coarseBlocks(text) {
  const out = [];
  const re = /@media[^{]*\(\s*pointer\s*:\s*coarse\s*\)[^{]*\{/g;
  let m;
  while ((m = re.exec(text))) {
    const query = m[0].slice(0, -1);
    let depth = 1;
    let i = re.lastIndex;
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
    }
    out.push({ query, body: text.slice(re.lastIndex, i - 1) });
  }
  return out;
}

function assertCss(text) {
  const blocks = coarseBlocks(text);
  if (blocks.length === 0) fail(`${CSS} has no @media (pointer: coarse) block — hover-only controls are unreachable on touch`);

                                                                                
                                             
  const scoped = blocks.filter((b) => /hover\s*:\s*none/.test(b.query));
  if (scoped.length === 0) {
    fail('the coarse-pointer block must ALSO require (hover: none) — otherwise a hybrid laptop with a trackpad loses the clean hover behaviour');
  }

  const body = scoped.map((b) => b.body).join('\n');

                                                                             
  const required = [
    { label: 'group-hover:opacity-100 reveals', re: /\[class\*=['"]group-hover:opacity-100['"]\]/ },
    { label: 'group-hover:flex reveals', re: /\[class\*=['"]group-hover:flex['"]\]/ },
    { label: 'the .hover-reveal opt-in', re: /\.hover-reveal\s*[,{]/ },
  ];
  for (const r of required) {
    if (!r.re.test(body)) fail(`the coarse-pointer block does not cover ${r.label}`);
  }
  const opacityDecls = body.match(/opacity:\s*1[^;]*/g) || [];
  if (opacityDecls.length === 0) fail('the coarse-pointer block must force opacity:1 on the hover reveals');
  for (const decl of opacityDecls) {
                                                                                 
                                                                          
    if (!/!important/.test(decl)) fail(`the coarse-pointer block has an opacity reveal without !important: "${decl.trim()}"`);
  }
                                                                   
  if (!/min-(width|height):\s*(3[2-9]|[4-9]\d)px/.test(body)) {
    fail('.hover-reveal must get a >=32px minimum touch target inside the coarse-pointer block');
  }

                                                                                   
                                                               
  const withoutBlocks = blocks.reduce((acc, b) => acc.replace(b.body, ''), text);
  const stray = withoutBlocks.match(/\[class\*=['"]group-hover:opacity-100['"]\][^{]*\{[^}]*opacity:\s*1/);
  if (stray) fail('a group-hover reveal is forced visible OUTSIDE the coarse-pointer query — that breaks the clean desktop hover behaviour');
  return scoped.length;
}

const scopedBlocks = assertCss(css);

const cssMutants = [
  { label: 'delete the coarse-pointer block entirely', from: '@media (hover: none) and (pointer: coarse) {', to: '@media print {' },
  { label: 'drop the (hover: none) scoping so desktop loses hover-reveal', from: '@media (hover: none) and (pointer: coarse) {', to: '@media (pointer: coarse) {' },
  { label: 'stop covering group-hover:opacity-100', from: "  .group [class*='group-hover:opacity-100'],", to: '  .nope-not-a-real-selector,' },
  { label: 'stop covering the .hover-reveal opt-in', from: '  .hover-reveal {', to: '  .hover-reveal-DISABLED {' },
  { label: 'drop the minimum touch-target size', from: '    min-width: 32px;\n    min-height: 32px;', to: '' },
  { label: 'drop !important so the Tailwind utility can win', from: '    opacity: 1 !important;\n  }\n\n  /* 2 — display reveals */', to: '    opacity: 1;\n  }\n\n  /* 2 — display reveals */' },
];

for (const mutant of cssMutants) {
  if (!css.includes(mutant.from)) fail(`mutation setup failed: ${JSON.stringify(mutant.from.slice(0, 50))} not in ${CSS}`);
  const mutated = css.replace(mutant.from, mutant.to);
  let caught = null;
  try { assertCss(mutated); } catch (e) { caught = e; }
  if (!caught) fail(`mutation survived: ${mutant.label}`);
}

                                                                              
                                                          
                                                                              

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isDirectory()) walk(full, out);
    else if (/\.tsx?$/.test(name)) out.push(full);
  }
  return out;
}

const FOCUS_FALLBACK = /focus-visible:opacity-100|focus-within:opacity-100|group-focus-within:opacity-100|hover-reveal/;

   
                                                                            
                                                                             
   
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
}

                                                         
function scanSources(overrides = {}) {
  const offenders = [];
  for (const file of walk(ROOT)) {
    const rel = file.split(path.sep).join('/');
    const text = stripComments(overrides[rel] ?? fs.readFileSync(file, 'utf8'));
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      if (!line.includes('group-hover:opacity-100')) return;
                                                                             
                                                                            
      if (!/\bopacity-0\b/.test(line)) return;
      if (FOCUS_FALLBACK.test(line)) return;
      offenders.push(`${rel}:${i + 1}`);
    });
  }
  return offenders;
}

const offenders = scanSources();
if (offenders.length) {
  fail(
    `${offenders.length} hover-only affordance(s) start at opacity-0 with NO focus fallback — a keyboard user tabs onto an invisible control:\n  ` +
      offenders.join('\n  '),
  );
}

                                                                                        
{
  const probeFile = 'src/components/SessionsBar.tsx';
  const probeText = fs.readFileSync(probeFile, 'utf8');
  const from = 'className={`hover-reveal opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 p-0.5 rounded text-text-tertiary';
  if (!probeText.includes(from)) fail(`mutation setup failed: the P1-8 session-delete class is not in ${probeFile}`);
  const mutated = probeText.replace(from, 'className={`opacity-0 group-hover:opacity-100 p-0.5 rounded text-text-tertiary');
  const caught = scanSources({ [probeFile]: mutated });
  if (!caught.some((o) => o.startsWith(probeFile))) {
    fail('mutation survived: reverting the session-delete focus fallback was not detected');
  }
}

const total = walk(ROOT).filter((f) => fs.readFileSync(f, 'utf8').includes('group-hover:opacity-100')).length;

console.log('check-coarse-pointer-affordances: OK');
console.log(`  css: ${scopedBlocks} scoped (hover:none)+(pointer:coarse) block(s) in ${CSS}, covering opacity + display reveals + the .hover-reveal opt-in with a >=32px target`);
console.log(`  css mutations killed: ${cssMutants.length} (incl. dropping the hover:none scoping, and dropping !important)`);
console.log(`  sources: ${total} component file(s) use group-hover:opacity-100; 0 start at opacity-0 without a focus fallback`);
console.log('  source mutation killed: reverting the P1-8 session-delete focus fallback is detected');
