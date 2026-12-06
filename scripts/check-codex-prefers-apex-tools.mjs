#!/usr/bin/env node
                                                                              
                                                         
import fs from 'node:fs';

const file = 'electron/main.ts';
const src = fs.readFileSync(file, 'utf8');
const fail = (msg) => { console.error(`check-codex-prefers-apex-tools FAIL: ${msg}`); process.exit(1); };

                                                                      
if (!/function providerHostNotice\(/.test(src)) fail('providerHostNotice() not found.');

const need = [
  ['Native Codex command and file-edit tools are enabled and integrated with Apex', 'managed native command/file contract'],
  ['use them naturally for local repository work', 'natural local-work guidance'],
  ['Use Apex browser_*, MCP, memory, app-control, and worker tools', 'Apex-owned capability list'],
  ['process_start/process_logs/process_stop for genuinely long-running commands', 'long-command path'],
  ['Native Codex browser, web-search, MCP/app, image, computer-use, and multi-agent surfaces remain fenced', 'unmanaged native fence'],
];
for (const [text, label] of need) {
  if (!src.includes(text)) fail(`missing directive fragment: ${label} ("${text}").`);
}

                                                                                  
                                                  
const fnStart = src.indexOf('function providerHostNotice(');
const hostBlock = src.indexOf('<apex_host>', fnStart);
const directiveAt = src.indexOf('Native Codex command and file-edit tools are enabled', fnStart);
if (directiveAt < 0 || directiveAt > hostBlock) {
  fail('managed native-tool directive is not assembled inside providerHostNotice before the <apex_host> block.');
}
if (src.includes('Attempting a Codex-native tool only yields a blocked no-op')) fail('stale all-native-tools-disabled guidance survived.');

console.log('check-codex-prefers-apex-tools OK: Codex command/file is native through Apex; Apex-owned surfaces stay explicit.');
