                                                                                
import fs from 'node:fs';

const source = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');

function analyze(input) {
  const issues = [];
  const anchor = input.indexOf('You are running inside Apex');
  const templateStart = anchor < 0 ? -1 : input.lastIndexOf('`', anchor);
  const templateEnd = anchor < 0 ? -1 : input.indexOf('`;', anchor);
  if (anchor < 0 || templateStart < 0 || templateEnd <= templateStart) issues.push('host notice template not found');
  const hostNotice = issues.length ? '' : input.slice(templateStart + 1, templateEnd);

  const toolStart = input.indexOf('const TOOL_DEFS = [');
  const toolEnd = toolStart < 0 ? -1 : input.indexOf('\n];', toolStart);
  if (toolStart < 0 || toolEnd <= toolStart) issues.push('TOOL_DEFS array not found');
  const toolSpan = toolStart >= 0 && toolEnd > toolStart ? input.slice(toolStart, toolEnd) : '';
  const toolNames = [...toolSpan.matchAll(/name:\s*'([a-z_0-9]+)'/g)].map((match) => match[1]);
  const unique = [...new Set(toolNames)];
  if (toolNames.length === 0) issues.push('TOOL_DEFS contains no named tools');
  if (unique.length !== toolNames.length) issues.push('TOOL_DEFS contains duplicate names');
  if (!/payload\.system/.test(input.slice(Math.max(0, toolEnd), Math.max(0, toolEnd) + 50000))) {
    issues.push('payload.system request wiring not found after TOOL_DEFS');
  }
  return { issues, hostNotice, toolSpan, toolNames, unique };
}

const audit = analyze(source);
if (audit.issues.length) {
  audit.issues.forEach((issue) => console.error('FAIL: ' + issue));
  process.exit(1);
}
const mutant = source.replace('You are running inside Apex', 'host notice removed');
if (analyze(mutant).issues.length === 0) {
  console.error('FAIL: host-notice mutation was not detected');
  process.exit(1);
}

console.log('--- host notice ---');
console.log('chars:', audit.hostNotice.length, '~tokens:', Math.round(audit.hostNotice.length / 4));
console.log('first 300:', JSON.stringify(audit.hostNotice.slice(0, 300)));
console.log('--- TOOL_DEFS ---');
console.log('source span chars:', audit.toolSpan.length, '~tokens:', Math.round(audit.toolSpan.length / 4));
console.log('tool count:', audit.toolNames.length, 'unique:', audit.unique.length);
console.log(audit.unique.join(' '));
console.log('audit mutation: PASS');
