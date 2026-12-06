                                                                
                                                                               
                                                                                
                                                                                










import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const failures = [];
const assert = (cond, msg) => { if (!cond) failures.push(msg); };

                                            
function ipcSourceFiles() {
  const dir = path.join(root, 'electron');
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'))
    .map((f) => path.join(dir, f));
}

   
                                                                               
                                                                          
                                                                             
                                                       
                                            
   
export function stripComments(text) {
  const out = [];
  let inBlock = false;
  for (const line of String(text).split('\n')) {
    let res = '';
    let i = 0;
    let quote = '';
    while (i < line.length) {
      const c = line[i];
      const next = line[i + 1];
      if (inBlock) {
        if (c === '*' && next === '/') { inBlock = false; i += 2; continue; }
        i += 1;
        continue;
      }
      if (quote) {
        if (c === '\\') { res += '  '; i += 2; continue; }
        if (c === quote) quote = '';
        res += c;
        i += 1;
        continue;
      }
      if (c === '"' || c === "'" || c === '`') { quote = c; res += c; i += 1; continue; }
      if (c === '/' && next === '/') break;                                          
      if (c === '/' && next === '*') { inBlock = true; i += 2; continue; }
      res += c;
      i += 1;
    }
    out.push(res);
  }
  return out.join('\n');
}

   
                                                                    
                                        
   
export function collectHandleChannels(sources) {
  const seen = new Map();
  for (const { file, text } of sources) {
    const lines = stripComments(text).split('\n');
    for (let i = 0; i < lines.length; i++) {
                                                                               
      const re = /\bipcMain\s*\.\s*handle(?:Once)?\s*\(\s*(['"`])([^'"`]+)\1/g;
      let m;
      while ((m = re.exec(lines[i])) !== null) {
        const chan = m[2];
        if (!seen.has(chan)) seen.set(chan, []);
        seen.get(chan).push({ file, line: i + 1 });
      }
    }
  }
  return seen;
}

function readSources() {
  return ipcSourceFiles().map((file) => ({
    file: path.relative(root, file).replace(/\\/g, '/'),
    text: fs.readFileSync(file, 'utf8'),
  }));
}

                                                                                
const sources = readSources();
const channels = collectHandleChannels(sources);
assert(channels.size > 50, `expected a substantial IPC surface, found ${channels.size} channels (parser likely broken)`);

const dupes = [...channels.entries()].filter(([, hits]) => hits.length > 1);
for (const [chan, hits] of dupes) {
  const where = hits.map((h) => `${h.file}:${h.line}`).join(', ');
  failures.push(`duplicate ipcMain.handle channel '${chan}' registered ${hits.length}x (${where}) -- Electron throws at boot on the second registration`);
}

                                                                                
{
  const firstChan = [...channels.keys()][0];
  const mutated = [
    ...sources,
    { file: 'electron/__mutant__.ts', text: `ipcMain.handle('${firstChan}', () => 1);\n` },
  ];
  const mutatedChannels = collectHandleChannels(mutated);
  const caught = (mutatedChannels.get(firstChan) || []).length > 1;
  assert(caught, 'TOOTHLESS: an injected duplicate handle registration was not detected');
}

                                                                                
{
  const empty = collectHandleChannels([{ file: 'x.ts', text: 'ipcMain.on("a", () => {});\n' }]);
  assert(empty.size === 0, 'TOOTHLESS: ipcMain.on must NOT be treated as a handle registration (multiple listeners are legal)');
  const one = collectHandleChannels([{ file: 'x.ts', text: "ipcMain.handle('a:b', () => {});\n" }]);
  assert(one.size === 1 && one.has('a:b'), 'TOOTHLESS: parser failed to detect a plain ipcMain.handle registration');
}

                                                                                
{
  const commented = collectHandleChannels([{
    file: 'x.ts',
    text: [
      "ipcMain.handle('real:one', () => {});",
      "//   2. ipcMain.handle('doc:only', () => {})",
      '/* ipcMain.handle("block:only", () => {}) */',
      '/*',
      "   ipcMain.handle('multiline:only', () => {})",
      '*/',
    ].join('\n'),
  }]);
  assert(commented.has('real:one'), 'TOOTHLESS: a real registration next to comments was dropped');
  for (const ghost of ['doc:only', 'block:only', 'multiline:only']) {
    assert(!commented.has(ghost), `FALSE POSITIVE: '${ghost}' is only named in a comment but was counted as a registration`);
  }
                                                                           
  const urlish = collectHandleChannels([{
    file: 'x.ts',
    text: "const u = 'https://example.com'; ipcMain.handle('after:url', () => {});\n",
  }]);
  assert(urlish.has('after:url'), 'TOOTHLESS: a `//` inside a string literal wrongly truncated live code');
}

if (failures.length) {
  for (const f of failures) console.error('FAIL: ' + f);
  process.exit(1);
}
console.log(`check:ipc-channel-uniqueness OK -- ${channels.size} ipcMain.handle channels, 0 duplicates (7 mutation/parser self-tests passed; comment-only mentions excluded)`);
