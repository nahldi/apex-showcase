import fs from 'node:fs';

const chat = fs.readFileSync('src/components/ChatPane.tsx', 'utf8');
const tool = fs.readFileSync('src/components/chat/ToolCallBlock.tsx', 'utf8');
const code = fs.readFileSync('src/components/CodeEditorPane.tsx', 'utf8');
const vite = fs.readFileSync('vite.config.ts', 'utf8');
const lazy = fs.existsSync('src/components/LazyCodeBlock.tsx')
  ? fs.readFileSync('src/components/LazyCodeBlock.tsx', 'utf8')
  : '';
const highlighted = fs.existsSync('src/components/HighlightedCodeBlock.tsx')
  ? fs.readFileSync('src/components/HighlightedCodeBlock.tsx', 'utf8')
  : '';
const roadmap = fs.readFileSync('ROADMAP.md', 'utf8');
const done = fs.readFileSync('ROADMAP-DONE.md', 'utf8');
const builtHtml = fs.existsSync('dist/index.html') ? fs.readFileSync('dist/index.html', 'utf8') : '';

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(lazy.includes("lazy(() => import('./HighlightedCodeBlock'))"), 'LazyCodeBlock must lazy import local highlighted chunk');
assert(!lazy.includes('react-syntax-highlighter'), 'LazyCodeBlock wrapper must not import syntax package directly');
assert(highlighted.includes("react-syntax-highlighter/dist/esm/prism-async"), 'highlighted chunk must import syntax highlighter');
assert(highlighted.includes("react-syntax-highlighter/dist/esm/styles/prism"), 'highlighted chunk must import syntax style');
assert(lazy.includes('<Suspense'), 'LazyCodeBlock must render through Suspense');
assert(lazy.includes('<pre'), 'LazyCodeBlock fallback must render plain code');
assert(lazy.includes('export function LazyCodeBlock'), 'LazyCodeBlock component missing');

assert(!chat.includes("react-syntax-highlighter/dist/esm/prism-async"), 'ChatPane still eagerly imports syntax highlighter');
assert(!chat.includes('vscDarkPlus'), 'ChatPane still imports syntax style');
assert(chat.includes('LazyCodeBlock'), 'ChatPane must use LazyCodeBlock');
assert(!tool.includes("react-syntax-highlighter/dist/esm/prism-async"), 'ToolCallBlock still eagerly imports syntax highlighter');
assert(!tool.includes('vscDarkPlus'), 'ToolCallBlock still imports syntax style');
assert(tool.includes('LazyCodeBlock'), 'ToolCallBlock must use LazyCodeBlock');

assert(!/^import Editor/m.test(code), 'CodeEditorPane still eagerly imports Monaco Editor');
assert(code.includes("import type { OnMount } from '@monaco-editor/react'"), 'CodeEditorPane must keep OnMount type-only');
                                                                                  
                                                                                   
                                                                                
                                                                                 
                                                       
assert(code.includes('lazy(async () =>'), 'CodeEditorPane must lazy import Monaco editor (async factory)');
assert(code.includes("import('@monaco-editor/react')"), 'CodeEditorPane lazy factory must import @monaco-editor/react');
assert(code.includes("import('../lib/monacoEnv')"), 'CodeEditorPane lazy factory must import the monacoEnv local-loader setup (no CDN)');
assert(fs.existsSync('src/lib/monacoEnv.ts'), 'src/lib/monacoEnv.ts (local Monaco loader config) must exist');
assert(code.includes('<Suspense'), 'CodeEditorPane must wrap lazy Monaco editor in Suspense');
assert(!/return ['"]vendor-syntax['"]/.test(vite), 'Vite config must not force a startup vendor-syntax manual chunk');
if (builtHtml) {
  assert(!/modulepreload[^>]+vendor-syntax/.test(builtHtml), 'built HTML must not modulepreload syntax highlighter');
  assert(!/modulepreload[^>]+vendor-monaco/.test(builtHtml), 'built HTML must not modulepreload Monaco');
}

assert(!/Smaller bundle/.test(roadmap), 'smaller bundle item still in live roadmap');
assert(!/Renderer bundle > 500 KB warning/.test(roadmap), 'renderer warning item still in live roadmap');
assert(/component-level bundle splitting/.test(done), 'done ledger missing bundle split entry');

console.log('bundle split contract checks passed');
