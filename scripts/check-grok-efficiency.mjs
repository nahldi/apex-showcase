   
                                                                               
                                                                               
                                 
   
import fs from 'node:fs';

const fail = (message) => {
  console.error(`check-grok-efficiency: FAIL - ${message}`);
  process.exit(1);
};
const read = (path) => {
  if (!fs.existsSync(path)) fail(`${path} is missing`);
  return fs.readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
};
const need = (source, pattern, message) => {
  if (!pattern.test(source)) fail(message);
};

const xai = read('electron/xaiResponses.ts');
const tokenEstimate = read('electron/tokenEstimate.ts');
const cost = read('src/lib/cost.ts');

need(
  xai,
  /include:\s*\[\s*['"]reasoning\.encrypted_content['"]\s*\]/,
  'every xAI Responses body must request reasoning.encrypted_content',
);

const clampStart = xai.indexOf('export function clampXaiReasoningEffort');
const clampEnd = xai.indexOf('\n// ---------------------------------------------------------------------------', clampStart);
if (clampStart < 0 || clampEnd < 0) fail('clampXaiReasoningEffort is missing');
const clamp = xai.slice(clampStart, clampEnd);
need(clamp, /return ['"]medium['"];\s*\}/, 'unknown/empty xAI effort must default to medium');
need(clamp, /e === ['"]xhigh['"]/, 'xhigh must be handled explicitly instead of falling through');
need(clamp, /e === ['"]xhigh['"][\s\S]*?return ['"]high['"];/, 'xhigh must safely clamp to high for public Grok models');
need(
  xai,
  /const effort = clampXaiReasoningEffort\(opts\?\.effort\);/,
  'request defaults must stamp medium even when effort is omitted',
);
if (/if \(opts\?\.effort !== undefined\)/.test(xai)) {
  fail('request defaults must not skip the medium default when effort is omitted');
}

need(tokenEstimate, /export const BYTES_PER_TOKEN\s*=\s*4\s*;/, 'BYTES_PER_TOKEN must be exported as 4');
need(tokenEstimate, /export const IMAGE_TOKEN_ESTIMATE\s*=\s*765\s*;/, 'IMAGE_TOKEN_ESTIMATE must be exported as 765');
need(
  tokenEstimate,
  /export function estimateTokens\(s:\s*string\):\s*number\s*\{[\s\S]*?Math\.floor\(s\.length\s*\/\s*BYTES_PER_TOKEN\)[\s\S]*?\}/,
  'estimateTokens must export the floor(length / 4) heuristic',
);
need(
  tokenEstimate,
  /export function exceedsThreshold\(used:\s*number,\s*cw:\s*number,\s*pct:\s*number\):\s*boolean\s*\{[\s\S]*?used\s*\*\s*100\s*>=\s*cw\s*\*\s*pct[\s\S]*?\}/,
  'exceedsThreshold must use an integer >= boundary',
);

need(cost, /['"]grok-4\.5['"]\s*:\s*\{\s*inputPerMillion:\s*[\d.]+,\s*outputPerMillion:\s*[\d.]+\s*\}/, 'grok-4.5 notional price row is missing');
need(cost, /['"]grok-4\.3['"]\s*:\s*\{\s*inputPerMillion:\s*[\d.]+,\s*outputPerMillion:\s*[\d.]+\s*\}/, 'grok-4.3 notional price row is missing');

console.log('check-grok-efficiency: OK');
