#!/usr/bin/env node
import fs from 'node:fs';

const source = fs.readFileSync(new URL('../electron/main.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');

function slice(text, start, end) {
  const a = text.indexOf(start);
  const b = a < 0 ? -1 : text.indexOf(end, a + start.length);
  return a >= 0 && b > a ? text.slice(a, b) : '';
}

function violations(text) {
  const match = slice(text, 'function matchSkillTriggers(', 'function boundedLatestUserTextForSkillTriggers(');
  const bounded = slice(text, 'function boundedLatestUserTextForSkillTriggers(', 'function boundedSkillToolsFromFrontmatter(');
  const failures = [];
  const need = (ok, message) => { if (!ok) failures.push(message); };
  need(!!match && !!bounded, 'skill trigger functions must be extractable');
  need(/for \(let start = 0; start < latestUserText\.length; start \+= step\)/.test(match), 'the whole turn must be scanned in windows');
  need(/latestUserText\.slice\(start, start \+ windowChars\)/.test(match), 'each bounded window must be tested');
  need(/overlapChars/.test(match) && /windowChars - overlapChars/.test(match), 'windows must overlap so boundary triggers survive');
  need(/return text;/.test(bounded), 'the trigger input boundary must preserve the full user turn');
  need(!/slice\(0,\s*half\)|slice\(-half\)/.test(match + bounded), 'head/tail-only sampling must not return');
  return failures;
}

const failures = violations(source);
const mutants = [
  ['whole-turn loop removed', 'for (let start = 0; start < latestUserText.length; start += step)', 'for (let start = 0; start < Math.min(latestUserText.length, 1); start += step)'],
  ['window overlap removed', 'windowChars - overlapChars', 'windowChars'],
  ['input truncated again', '  return text;\n}\n\nfunction boundedSkillToolsFromFrontmatter', '  return text.slice(0, 12000);\n}\n\nfunction boundedSkillToolsFromFrontmatter'],
];
for (const [label, from, to] of mutants) {
  if (!source.includes(from)) failures.push('mutation setup failed: ' + label);
  else if (violations(source.replace(from, to)).length === 0) failures.push('mutation survived: ' + label);
}
if (failures.length) {
  console.error('skill trigger scan guard FAILED');
  for (const failure of failures) console.error(' -', failure);
  process.exit(1);
}
console.log('skill trigger scan guard passed (full turn, bounded overlapping windows; 3/3 mutations killed)');
