import fs from 'node:fs';
import vm from 'node:vm';

const fail = (message) => {
  console.error(`check-mobile-error-forward: FAIL — ${message}`);
  process.exit(1);
};
const read = (file) => fs.readFileSync(file, 'utf8');
const need = (source, pattern, message) => { if (!pattern.test(source)) fail(message); };
const no = (source, pattern, message) => { if (pattern.test(source)) fail(message); };

const portal = read('electron/mobilePortal.ts');
const main = read('electron/main.ts');
const pkg = JSON.parse(read('package.json'));

                                                     
need(portal, /export type MobileAppErrorCode =[\s\S]{0,500}\| 'rate_limit'[\s\S]{0,80}\| 'usage_cap'[\s\S]{0,80}\| 'provider_error'[\s\S]{0,80}\| 'auth'[\s\S]{0,80}\| 'invalid_request'[\s\S]{0,80}\| 'not_found'[\s\S]{0,80}\| 'not_supported'[\s\S]{0,80}\| 'conflict'[\s\S]{0,80}\| 'action_failed'[\s\S]{0,80}\| 'unknown';/,
  'mobile portal must define the exact app.error code allowlist');
need(portal, /export interface MobileAppErrorEvent \{[\s\S]{0,800}type: 'app\.error';[\s\S]{0,200}level: 'warn' \| 'error';[\s\S]{0,200}code: MobileAppErrorCode;[\s\S]{0,200}message: string;[\s\S]{0,200}sessionId\?: string;[\s\S]{0,500}retryable\?: boolean;[\s\S]{0,300}ts: number;/,
  'mobile portal must define the exact app.error event fields');

                                                                                  
                                                               
need(portal, /notifyAppError\(event: Omit<MobileAppErrorEvent, 'type'>\)/,
  'mobile portal must expose notifyAppError for main-process failures');
need(portal, /const message = sanitizeAppErrorMessage\(event\.message\);/,
  'app.error messages must pass through the relay-side secret sanitizer');
need(portal, /const frame: MobileAppErrorEvent = \{[\s\S]{0,500}type: 'app\.error',[\s\S]{0,500}ts: Number\.isFinite\(event\.ts\) \? event\.ts : Date\.now\(\),[\s\S]{0,300}\};[\s\S]{0,120}this\.send\(frame\);/,
  'app.error must use the exact contract and route through MobilePortal.send');
need(portal, /function sanitizeAppErrorMessage\([\s\S]{0,1200}\[redacted\]/,
  'app.error must redact credential-shaped content defensively');
need(portal, /else if \(kind === 'error'\) payload\.message = sanitizeAppErrorMessage\(/,
  'legacy watched-session error deltas must use the same secret sanitizer');

                                                                              
                                                                                
const sanitizerMatch = portal.match(/function sanitizeAppErrorMessage\(value: unknown\): string \{[\s\S]*?\n\}/);
if (!sanitizerMatch) fail('could not extract sanitizeAppErrorMessage for behavior checks');
const sanitizerSource = sanitizerMatch[0]
  .replace('function sanitizeAppErrorMessage(value: unknown): string', 'function sanitizeAppErrorMessage(value)');
const sanitize = vm.runInNewContext(`(${sanitizerSource})`);
const secretSamples = [
  ['Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.secret.signature', 'eyJhbGciOiJIUzI1NiJ9'],
  ['https://provider.invalid/callback?access_token=phone-secret-123&ok=1', 'phone-secret-123'],
  ['api_key=sk-example-super-secret-1234567890', 'sk-example-super-secret-1234567890'],
  ["refresh_token='refresh-secret-123456'", 'refresh-secret-123456'],
];
for (const [input, secret] of secretSamples) {
  const output = sanitize(input);
  if (output.includes(secret) || !output.includes('[redacted]')) fail(`sanitizer leaked representative secret: ${input.split(/[ :=?&]/)[0]}`);
}
if (sanitize('x'.repeat(900)).length > 500) fail('sanitized app.error message must be bounded to 500 chars');

                                                                                   
                                                                                    
                                                                                   
need(main, /function classifyMobileAppError\(payload: ChatPayload, err: unknown\)/,
  'main must classify interactive provider failures for the phone');
need(main, /out of extra usage[\s\S]{0,240}classified\.kind === 'usage-limit' \|\| explicitUsageCap/,
  'Anthropic out-of-extra-usage wording must classify as usage_cap');
for (const code of ['rate_limit', 'usage_cap', 'provider_error', 'auth', 'unknown']) {
  need(main, new RegExp(`code: '${code}'`), `main classifier must cover ${code}`);
}
need(main, /function notifyMobileAppError\(payload: ChatPayload, err: unknown\)[\s\S]{0,900}mobilePortal\?\.notifyAppError\(\{[\s\S]{0,400}message: notice\.message,[\s\S]{0,300}sessionId: payload\.sessionId,[\s\S]{0,200}ts: Date\.now\(\),/,
  'main must pass only classified safe copy + session identity to the relay emitter');
const chatCatchStart = main.indexOf('const msg = err instanceof Error ? err.message : String(err);', main.indexOf("ipcMain.handle('claude:chat'"));
const chatCatchEnd = main.indexOf('} finally {', chatCatchStart);
const chatCatch = main.slice(chatCatchStart, chatCatchEnd);
need(chatCatch, /const visibleError = livenessExpiredReason \|\| typedLivenessAbort \|\| \(aborted \? 'Cancelled' : msg\);/,
  'the interactive terminal-error path must preserve normal Cancelled copy plus typed liveness failures');
const phoneNotifyAt = chatCatch.indexOf('notifyMobileAppError(payload, visibleError)');
const rendererErrorAt = chatCatch.indexOf("safeEmit('error', visibleError)");
if (!(phoneNotifyAt >= 0 && rendererErrorAt > phoneNotifyAt)) {
  fail('the interactive terminal-error path must notify the phone before its existing renderer error emit');
}
no(main, /notifyAppError\(\{[\s\S]{0,300}message:\s*(?:msg|raw|err(?:or)?\b)/,
  'raw provider error text must never be assigned to app.error.message');

if (pkg.scripts?.['check:mobile-error-forward'] !== 'node scripts/check-mobile-error-forward.mjs') {
  fail('package.json must register check:mobile-error-forward');
}

console.log('check-mobile-error-forward: OK — exact app.error contract, safe classification/redaction, relay send routing');
