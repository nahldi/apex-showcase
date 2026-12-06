#!/usr/bin/env node
   
                                                                      
                                                                        
                                                                         
                                                                        
  
                                                 
                                                                        
   
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP_PATH = path.join(ROOT, 'docs', 'MAP.md');
const START = '<!-- AUTOGEN:START -->';
const END = '<!-- AUTOGEN:END -->';
const SCAN_DIRS = ['electron', 'src'];
const EXTS = ['.ts', '.tsx', '.js', '.jsx', '.mjs'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'out', 'release', '.git']);

function* walk(dir) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (ent.name.startsWith('.') || SKIP_DIRS.has(ent.name)) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) yield* walk(p);
    else if (EXTS.includes(path.extname(ent.name))) yield p;
  }
}

const IMPORT_RE = /(?:^|\n)\s*(?:import\s+(?:[\w*{},\s]+\s+from\s+)?|export\s+(?:[\w*{},\s]+\s+from\s+)|const\s+[\w{},\s]+\s*=\s*require\()\s*['"]([^'"]+)['"]/g;

function resolveSpecifier(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(fromFile), spec);
                                                                               
  const ext = path.extname(spec);
  if (EXTS.includes(ext)) {
    const stem = base.slice(0, -ext.length);
    for (const e of EXTS) if (fs.existsSync(stem + e) && fs.statSync(stem + e).isFile()) return stem + e;
  }
  for (const e of EXTS) if (fs.existsSync(base + e)) return base + e;
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const e of EXTS) if (fs.existsSync(path.join(base, 'index' + e))) return path.join(base, 'index' + e);
  return null;
}

const rel = (p) => path.relative(ROOT, p).split(path.sep).join('/');

/** @type {Map<string, {loc:number, imports:Set<string>, importers:Set<string>}>} */
const mods = new Map();
function entry(file) {
  const r = rel(file);
  if (!mods.has(r)) mods.set(r, { loc: 0, imports: new Set(), importers: new Set() });
  return mods.get(r);
}

for (const dirName of SCAN_DIRS) {
  const dir = path.join(ROOT, dirName);
  if (!fs.existsSync(dir)) continue;
  for (const file of walk(dir)) {
    const e = entry(file);
    try {
      const text = fs.readFileSync(file, 'utf-8');
      e.loc = text.split('\n').length;
      for (const m of text.matchAll(IMPORT_RE)) {
        const target = resolveSpecifier(file, m[1]);
        if (target) {
          e.imports.add(rel(target));
          entry(target).importers.add(rel(file));
        }
      }
    } catch {                                        }
  }
}

const rows = [...mods.entries()]
  .map(([mod, d]) => ({ mod, fanIn: d.importers.size, fanOut: d.imports.size, loc: d.loc }))
  .sort((a, b) => b.fanIn - a.fanIn || b.loc - a.loc || a.mod.localeCompare(b.mod));

const totalFiles = rows.length;
const totalEdges = rows.reduce((n, r) => n + r.fanOut, 0);

function section() {
  const top = rows.filter((r) => r.fanIn > 0).slice(0, 25);
  const lines = [];
  lines.push(`_Scanned ${totalFiles} modules (${totalEdges} internal import edges). Ranked by fan-in = how many other modules import it. Regenerate: \`node scripts/gen-code-map.mjs\`._`);
  lines.push('');
  lines.push('| # | Module | Fan-in | Fan-out | LOC |');
  lines.push('| - | ------ | ------ | ------- | --- |');
  top.forEach((r, i) => lines.push(`| ${i + 1} | \`${r.mod}\` | ${r.fanIn} | ${r.fanOut} | ${r.loc} |`));
  lines.push('');
  lines.push('<details><summary>Full module index (all modules with fan-in ≥ 1)</summary>');
  lines.push('');
  lines.push('| Module | Fan-in | Fan-out | LOC |');
  lines.push('| ------ | ------ | ------- | --- |');
  for (const r of rows.filter((x) => x.fanIn > 0)) lines.push(`| \`${r.mod}\` | ${r.fanIn} | ${r.fanOut} | ${r.loc} |`);
  lines.push('');
  lines.push('</details>');
  return lines.join('\n');
}

const fresh = `${START}\n${section()}\n${END}`;
let doc = '';
if (fs.existsSync(MAP_PATH)) doc = fs.readFileSync(MAP_PATH, 'utf-8');

const startIdx = doc.indexOf(START);
const endIdx = doc.indexOf(END);
let next;
if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
  next = doc.slice(0, startIdx) + fresh + doc.slice(endIdx + END.length);
} else {
                                                                                 
  next = (doc.trimEnd() + '\n\n' + fresh + '\n').replace(/^\n+/, '');
}

const checkOnly = process.argv.includes('--check');
if (next === doc) {
  console.log('gen-code-map: MAP.md autogen section already up to date.');
  process.exit(0);
}
if (checkOnly) {
  console.error('gen-code-map: MAP.md autogen section is STALE — run `node scripts/gen-code-map.mjs`.');
  process.exit(1);
}
fs.mkdirSync(path.dirname(MAP_PATH), { recursive: true });
fs.writeFileSync(MAP_PATH, next);
console.log(`gen-code-map: updated docs/MAP.md (${totalFiles} modules, ${totalEdges} edges, top fan-in: ${rows[0] ? `${rows[0].mod}=${rows[0].fanIn}` : 'n/a'}).`);
