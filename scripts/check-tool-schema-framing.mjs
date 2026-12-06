import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const main = readFileSync(resolve('electron/main.ts'), 'utf8').replace(/\r\n/g, '\n');
const toolDefsStart = main.indexOf('const TOOL_DEFS');
const toolDefsEnd = main.indexOf('const FABLE_BLOCKED_TOOL_NAMES', toolDefsStart);
if (toolDefsStart < 0 || toolDefsEnd < 0) throw new Error('TOOL_DEFS anchors missing');

const requiredByTool = new Map([
  ['http_request', ['url']],
  ['request_capture', ['action']],
  ['request_replay', []],
  ['request_compare', ['base', 'variants']],
  ['browser_import_cookies', ['cookies']],
  ['ghost_tab_create', ['url']],
  ['dom_trace', []],
]);
const forbidden = [
  ['Burp', /\bBurp\b/i],
  ['DOM-XSS', /DOM-XSS/i],
  ['SSRF target', /SSRF\s+target/i],
  ['pentest', /\bpentest\b/i],
  ['ROE', /\bROE\b/],
  ['stealth headers', /stealth\s+headers/i],
  ['Reconnaissance', /\bReconnaissance\b/i],
];

function toolSlice(region, name) {
  const marker = `\n  {\n    name: '${name}',`;
  const start = region.indexOf(marker);
  if (start < 0) return '';
  const next = region.indexOf('\n  {\n    name: ', start + marker.length);
  return region.slice(start, next < 0 ? region.length : next);
}

function violations(source) {
  const region = source.slice(source.indexOf('const TOOL_DEFS'), source.indexOf('const FABLE_BLOCKED_TOOL_NAMES'));
  const errors = [];
  for (const [label, pattern] of forbidden) {
    if (pattern.test(region)) errors.push(`forbidden TOOL_DEFS framing remains: ${label}`);
  }
  for (const [name, required] of requiredByTool) {
    const slice = toolSlice(region, name);
    if (!slice) {
      errors.push(`tool missing: ${name}`);
      continue;
    }
    if (!/input_schema:\s*\{/.test(slice)) errors.push(`${name}: input_schema missing`);
    for (const arg of required) {
      const exact = new RegExp(`required:\\s*\\[[^\\]]*['"]${arg}['"][^\\]]*\\]`);
      if (!exact.test(slice)) errors.push(`${name}: required arg missing: ${arg}`);
    }
  }
  return errors;
}

const errors = violations(main);
if (errors.length) {
  console.error('check-tool-schema-framing: FAIL');
  for (const error of errors) console.error(`- ${error}`);
  process.exit(1);
}

const region = main.slice(toolDefsStart, toolDefsEnd);
const descAt = region.indexOf("name: 'http_request'");
const mutantRegion = region.slice(0, descAt) + region.slice(descAt).replace('description:', "description: 'Burp',\n    old_description:");
const framingMutant = main.slice(0, toolDefsStart) + mutantRegion + main.slice(toolDefsEnd);
if (!violations(framingMutant).some((error) => error.includes('Burp'))) throw new Error('forbidden-framing mutation escaped');

const requiredMutant = main.replace("required: ['base', 'variants']", "required: ['base']");
if (!violations(requiredMutant).some((error) => error.includes('request_compare: required arg missing: variants'))) {
  throw new Error('required-argument removal mutation escaped');
}

console.log('check-tool-schema-framing: PASS (7 tools neutrally framed; names/schemas/required args intact; mutations rejected)');
