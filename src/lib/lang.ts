                                                                               
                                                                                
                                 

export const LANG_BY_EXT: Record<string, string> = {
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  py: 'python',
  pyw: 'python',
  go: 'go',
  rs: 'rust',
  rb: 'ruby',
  java: 'java',
  kt: 'kotlin',
  kts: 'kotlin',
  cs: 'csharp',
  cpp: 'cpp',
  cxx: 'cpp',
  cc: 'cpp',
  c: 'c',
  h: 'c',
  hpp: 'cpp',
  hxx: 'cpp',
  m: 'objective-c',
  mm: 'objective-c',
  php: 'php',
  swift: 'swift',
  scala: 'scala',
  json: 'json',
  jsonc: 'json',
  json5: 'json',
  md: 'markdown',
  markdown: 'markdown',
  html: 'html',
  htm: 'html',
  xml: 'xml',
  xhtml: 'html',
  svg: 'xml',
  css: 'css',
  scss: 'scss',
  sass: 'scss',
  less: 'less',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'plaintext',
  ini: 'ini',
  conf: 'ini',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  fish: 'shell',
  ps1: 'powershell',
  bat: 'bat',
  cmd: 'bat',
  sql: 'sql',
  lua: 'lua',
  dart: 'dart',
  perl: 'perl',
  pl: 'perl',
  r: 'r',
  vue: 'html',
  svelte: 'html',
  graphql: 'graphql',
  gql: 'graphql',
  proto: 'proto',
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  env: 'plaintext',
  gitignore: 'plaintext',
  log: 'plaintext',
};

export function langForPath(name: string | null | undefined): string {
  if (!name) return 'plaintext';
  const base = name.split(/[/\\]/).pop() || name;
  const low = base.toLowerCase();
  if (low === 'dockerfile') return 'dockerfile';
  if (low === 'makefile') return 'makefile';
  if (low.startsWith('.')) {
                                     
    return LANG_BY_EXT[low.slice(1)] || 'plaintext';
  }
  const ext = low.split('.').pop() || '';
  return LANG_BY_EXT[ext] || 'plaintext';
}
