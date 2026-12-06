                                           
                                                                                   
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (m) => { console.error('check:error-surfacing FAIL: ' + m); process.exit(1); };
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
const main = read('electron/main.ts');
const cp = read('src/components/ChatPane.tsx');
const providerAuthState = read('electron/providerAuthState.ts');

                                                                                    
if (!/function friendlyClaudeError\(opts:/.test(main)) fail('main.ts missing the friendlyClaudeError classifier');
const fn = (main.match(/function friendlyClaudeError\([\s\S]*?\n\}\n/) || [''])[0];
if (!fn) fail('could not isolate friendlyClaudeError body');
if (!/plan rate limit/i.test(fn)) fail('friendlyClaudeError must classify the 429 plan rate limit case');
if (!/It resets in about/.test(fn)) fail('friendlyClaudeError must compute a human reset time for 429');
if (!/mid-stream/.test(fn)) fail('friendlyClaudeError must classify the mid-stream overload case');
if (!/HTTP \$\{status\}/.test(fn)) fail('friendlyClaudeError must classify the HTTP 5xx case with the status');
if (!/temporary server error/.test(fn)) fail('friendlyClaudeError 5xx branch must read as an Anthropic-side temporary server error');
if (!/request-id/.test(fn) || !/request_id/.test(fn)) fail('friendlyClaudeError must extract + carry the request_id');

                                                                                 
                                                                                 
                                                                                 
const requiredMessage = (providerAuthState.match(/CLAUDE_INFERENCE_API_KEY_REQUIRED\s*=\s*\n?\s*['"]([^'"]+)['"]/) || [])[1];
if (!requiredMessage) fail('could not isolate the shared Claude API-key-required message');
const compiledClassifier = ts.transpileModule(`const CLAUDE_INFERENCE_API_KEY_REQUIRED = ${JSON.stringify(requiredMessage)};\nexport ${fn}`, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
  fileName: 'friendlyClaudeError.ts',
});
const classifierModule = await import(`data:text/javascript;base64,${Buffer.from(compiledClassifier.outputText).toString('base64')}`);
const blockedOAuth = classifierModule.friendlyClaudeError({
  status: 403,
  rawText: JSON.stringify({ error: { message: 'OAuth authentication is currently not allowed for this organization.' } }),
});
if (!/requires an Anthropic API key/i.test(blockedOAuth)) fail('organization-blocked Claude OAuth must name the supported API-key remedy');
if (!/saved Claude\.ai identity (?:is|was) kept/i.test(blockedOAuth)) fail('organization-blocked Claude OAuth must say the saved identity is retained');
if (/sign in again/i.test(blockedOAuth)) fail('organization-blocked Claude OAuth must not recommend the same rejected sign-in loop');
const rejectedApiKey = classifierModule.friendlyClaudeError({ status: 401, rawText: '{"error":{"message":"invalid x-api-key"}}' });
if (!/configured Anthropic API key/i.test(rejectedApiKey) || !/replace/i.test(rejectedApiKey)) {
  fail('Claude API-key rejection must name the configured key and replacement action');
}

                                                                                     
if (!/friendlyClaudeError\(\{ status: lastStatus, headers: lastHeaders, rawText: lastBodyText, attempts: 4 \}\)/.test(main)) fail('the fetchWithRetry exhaustion throw must use friendlyClaudeError (was a bare "HTTP 500")');
if (!/const friendly = friendlyClaudeError\(\{ status: res\.status, headers: res\.headers, rawText: text \}\);[\s\S]*?throw new Error\(friendly\)/.test(main)) {
  fail('the non-ok response throw must use friendlyClaudeError');
}
if (!/throw new Error\(friendlyClaudeError\(\{ midStreamMsg: midStreamRetryable \}\)\)/.test(main)) fail('the mid-stream exhaustion throw must use friendlyClaudeError');
                                                                             
if (/throw new Error\(`API error \$\{res\.status\}: \$\{text \|\| res\.statusText\}`\)/.test(main)) fail('the old bare "API error N" throw must be replaced');
if (!/function recordClaudeAuthFailure\(/.test(main)) fail('main.ts must durably record Claude 401 and 403 failures');
const nonOkStart = main.indexOf('if (!res.ok || !res.body) {');
const nonOkEnd = main.indexOf('const anthropicSettlement', nonOkStart);
if (nonOkStart < 0 || nonOkEnd < 0) fail('could not isolate the non-ok Claude response path');
const nonOkClaude = main.slice(nonOkStart, nonOkEnd);
if (!/recordClaudeAuthFailure\(payload, res\.status, friendly\)/.test(nonOkClaude)) fail('the non-ok Claude response must record the classified auth failure before throwing');
const mobileStart = main.indexOf('function classifyMobileAppError(');
const mobileEnd = main.indexOf('function notifyMobileAppError(', mobileStart);
if (mobileStart < 0 || mobileEnd < 0) fail('could not isolate the mobile provider error classifier');
const mobileClassifier = main.slice(mobileStart, mobileEnd);
if (!/provider === ['"]claude['"][\s\S]*CLAUDE_INFERENCE_API_KEY_REQUIRED/.test(mobileClassifier)) {
  fail('mobile Claude auth errors must name the API-key remedy instead of sign-in again');
}

                                                                                    
if (!/function isOverloadError\(/.test(cp)) fail('ChatPane must define isOverloadError to detect the overload class');
if (!/plan rate limit/i.test(cp)) fail('isOverloadError must EXCLUDE the plan-rate-limit case (Sonnet would not help)');
if (!/function retryOnSonnet\(/.test(cp)) fail('ChatPane must define retryOnSonnet');
if (!/claude-sonnet-5/.test(cp)) fail('retryOnSonnet must switch the session to claude-sonnet-5');
if (!/onRetryOnSonnet\?: \(\) => void/.test(cp)) fail('the message row must accept an onRetryOnSonnet prop');
                                                                                    
                                                                              
if (!/onRetryOnSonnet=\{(?:retryOnSonnet|handlers\.retryOnSonnet)\}/.test(cp)) fail('ChatPane must pass retryOnSonnet to the message row');
if (!/isOverloadError\(m\.error\)/.test(cp)) fail('the Sonnet-retry button must be gated on isOverloadError');
if (!/Retry on Sonnet 5/.test(cp)) fail('the overload error row must render a "Retry on Sonnet 5" button');

                                                                              
const DASH_RE = new RegExp('[' + String.fromCharCode(0x2014, 0x2013) + ']');
if (DASH_RE.test(read('scripts/check-error-surfacing.mjs'))) fail('this guard contains an em/en dash');

console.log('check:error-surfacing OK');
