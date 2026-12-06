import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const mainPath = resolve('electron/main.ts');
const main = readFileSync(mainPath, 'utf8').replace(/\r\n/g, '\n');

function between(source, start, end) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a + start.length);
  if (a < 0 || b < 0) throw new Error(`missing source anchors: ${start} -> ${end}`);
  return source.slice(a, b);
}

function violations(source) {
  const errors = [];
  const fn = between(source, 'const fallbackOpus5CyberSafeguard', '\n  const headers:');
  const strictAt = fn.indexOf('if (strictModel)');
  const retryAt = fn.indexOf('return callClaudeStream');
  const applied = strictAt >= 0 && retryAt > strictAt ? fn.slice(strictAt, retryAt) : '';
  if (!/recordFableFallback\s*\(\s*\{/.test(applied)) errors.push('applied cyber fallback does not recordFableFallback');
  if (!/kind:\s*['"]cyber-safeguard['"]/.test(applied)) errors.push('applied cyber fallback log lacks cyber-safeguard kind');
  if (!/outcome:\s*['"]applied['"]/.test(applied)) errors.push('applied cyber fallback log lacks outcome applied');
  if (!/stopCategory:\s*stopCategory/.test(applied)) errors.push('applied cyber fallback log lacks stop category');
  if (!/recommendedModel:\s*recommendedModel/.test(applied)) errors.push('applied cyber fallback log lacks recommended model');
  const type = between(source, 'interface FableFallback {', '\n}\nfunction recordFableFallback');
  if (!/stopCategory\?:\s*string;/.test(type)) errors.push('FableFallback.stopCategory optional field missing');
  if (!/recommendedModel\?:\s*string;/.test(type)) errors.push('FableFallback.recommendedModel optional field missing');
  if (!/fallbackOpus5CyberSafeguard\(why,\s*stopDetails\)/.test(source)) errors.push('stop details are not passed into applied cyber fallback');
  return errors;
}

const errors = violations(main);
if (errors.length) {
  console.error('check-cyber-fallback-observability: FAIL');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const fnAt = main.indexOf('const fallbackOpus5CyberSafeguard');
const recordAt = main.indexOf('recordFableFallback(', fnAt);
if (recordAt < 0) throw new Error('mutation setup could not find applied recordFableFallback call');
const mutant = main.slice(0, recordAt) + 'removedFableFallback(' + main.slice(recordAt + 'recordFableFallback('.length);
if (!violations(mutant).some((error) => error.includes('does not recordFableFallback'))) {
  throw new Error('removing the applied log call escaped the guard');
}

console.log('check-cyber-fallback-observability: PASS (applied downgrade logged; removal mutation rejected)');
