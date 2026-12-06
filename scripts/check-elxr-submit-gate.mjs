                                                                              
                                                                              
  
                                                                             
                                                                           
                                                                

  
                                                                              
                                                                                
                                                                               
                                                                           
                                                                                
                                                                            
                                                                           
                                                         
                                                                          
                                                                           
                                                            
                                                                                 
                                                            
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');

let checks = 0;
const ok = () => { checks++; };
const fail = (msg) => { console.error(`check-elxr-submit-gate: FAIL — ${msg}`); process.exit(1); };
const must = (cond, msg) => { if (!cond) fail(msg); ok(); };

const main = read('electron/main.ts');
const pkg = JSON.parse(read('package.json'));

                                                                                                                                                                                              
must(/name:\s*'elxr_verify_submission'/.test(main), "tool def 'elxr_verify_submission' not present in TOOL_DEFS");
must(/async function runElxrVerifySubmission\(/.test(main), 'runElxrVerifySubmission implementation missing');
must(/name === 'elxr_verify_submission'[\s\S]{0,400}runElxrVerifySubmission\(input, sessionId\)/.test(main),
  'elxr_verify_submission is not dispatched in runToolInner');

                                                                                  
const verifierBody = main.slice(main.indexOf('async function runElxrVerifySubmission('),
  main.indexOf('async function runElxrVerifySubmission(') + 12000);
must(/runSubagent\(/.test(verifierBody), 'verifier must spawn a subagent via runSubagent');
must(/allowedTools:\s*ELXR_VERIFIER_ALLOWED_TOOLS/.test(verifierBody),
  'verifier subagent is not restricted to ELXR_VERIFIER_ALLOWED_TOOLS');
must(/responseFormat:\s*\{\s*schema:\s*ELXR_VERIFIER_SCHEMA\s*\}/.test(verifierBody),
  'verifier does not force structured output (responseFormat: { schema: ELXR_VERIFIER_SCHEMA })');
                                                                                 
                                                                        
must(/const verifierRunId = `verify-/.test(verifierBody), 'verifier must mint its own independent run id');
must(/elxrInvalidateAttestation\(ctx, findingId/.test(verifierBody),
  'verifier must invalidate any prior attestation before re-verifying');
must(/elxrSaveAttestation\(ctx, findingId, attestation, elxrAttestSecret\(\)\)/.test(verifierBody),
  'verifier must persist the attestation via elxrSaveAttestation WITH the userData secret');
must(/verifierRunId,/.test(verifierBody) && /artifactHash,/.test(verifierBody),
  'attestation must carry the verifierRunId + the artifact hash');
                                                                               
                                                                                 
                           
must(/elxrOutboundEnvelope\('elxr_platform',/.test(verifierBody),
  'verifier must derive the outbound envelope via elxrOutboundEnvelope (same as the gate)');
must(/await elxrComputeEnvelopeHash\(env\)/.test(verifierBody),
  'verifier must hash the EXACT outbound envelope via elxrComputeEnvelopeHash');
must(!/elxrComputeArtifactHash/.test(main),
  'the report-body-only elxrComputeArtifactHash must no longer be used (envelope hash binds the whole outbound)');

                                                                                                                 
must(/const elxrAttestKeyFile = path\.join\(userDataDir, 'elxr-attest\.key'\)/.test(main),
  'the attestation secret must be stored at <userData>/elxr-attest.key (outside any workspace)');
must(/function elxrAttestSecret\(\)/.test(main), 'elxrAttestSecret loader must exist');
must(/crypto\.randomBytes\(32\)/.test(main), 'the secret must be 32 random bytes');
must(/mode:\s*0o600/.test(main), 'the secret file must be created with mode 0o600');

                                                                                                         
must(/function elxrParseRequiredJudgeIds\(/.test(main), 'elxrParseRequiredJudgeIds must parse the required ids from RULES.md');
must(/\\\[JUDGE\\\]/.test(main) || /\[JUDGE\\\]/.test(main) || /\\\[JUDGE\]/.test(main),
  'the required-id parser must match the [JUDGE] tag in RULES.md');
must(/if \(!requiredJudgeIds \|\| requiredJudgeIds\.length === 0\)/.test(main),
  'the gate must FAIL-CLOSED when the required [JUDGE] ids cannot be parsed from RULES.md');

                                                                                 
                                                                                  
                                                                                  
const allowMatch = main.match(/const ELXR_VERIFIER_ALLOWED_TOOLS:\s*Set<string>\s*=\s*new Set<string>\(\[([\s\S]*?)\]\);/);
must(!!allowMatch, 'ELXR_VERIFIER_ALLOWED_TOOLS allowlist not defined');
const allowBody = allowMatch[1];
for (const banned of ['elxr_platform', 'elxr_email', 'elxr_payments', 'elxr_approve_request', 'http_request', 'request_replay', 'request_compare', 'spawn_subagent', 'elxr_db']) {
  must(!new RegExp(`'${banned}'`).test(allowBody), `verifier allowlist must NOT include the outbound/financial/db-write tool '${banned}' (P1 read-only db)`);
}
for (const needed of ['read_file', 'grep', 'list_files']) {
  must(new RegExp(`'${needed}'`).test(allowBody), `verifier allowlist should include the read/inspect tool '${needed}'`);
}

                                                                                                                  
const gateMatch = main.match(/async function elxrSubmitGate\(([\s\S]*?)\n\}\n/);
must(!!gateMatch, 'elxrSubmitGate function not defined');
const gateBody = main.slice(main.indexOf('async function elxrSubmitGate('),
  main.indexOf('async function elxrSubmitGate(') + 9000);

                                                                             
must(/function elxrClassifyOutbound\(/.test(main), 'elxrClassifyOutbound classifier must exist');
const clsBody = main.slice(main.indexOf('function elxrClassifyOutbound('),
  main.indexOf('function elxrClassifyOutbound(') + 3500);
must(/action === 'submit' && input\.dry_run === false/.test(clsBody),
  'classifier must detect a live submit (action==submit && dry_run===false)');
must(/action === 'request' && mutatingMethods\.has\(method\) && input\.dry_run === false/.test(clsBody),
  'classifier must detect a live mutating request');
must(/toolName === 'elxr_email'/.test(clsBody) && /action !== 'send' \|\| isDry/.test(clsBody),
  'classifier must gate a live (non-dry-run) elxr_email send');
must(/toolName === 'http_request' \|\| toolName === 'request_replay' \|\| toolName === 'request_compare' \|\| toolName === 'request_capture'/.test(clsBody),
  'classifier must gate the raw outbound primitives (http_request / request_replay / request_compare / request_capture)');
must(/mutatingMethods\.has\(method\)/.test(clsBody) && /hasBody/.test(clsBody),
  'raw outbound gating must require a mutating method + a body');

                                                                                   
                                                                                
must(/const ELXR_GATED_OUTBOUND_TOOLS:\s*Set<string>\s*=\s*new Set\(\['elxr_platform', 'elxr_email', \.\.\.ELXR_RAW_OUTBOUND_TOOLS\]\)/.test(main),
  'ELXR_GATED_OUTBOUND_TOOLS must cover elxr_platform + elxr_email + the raw outbound set');
                                                                                    
                                                                          
must(/const ELXR_RAW_OUTBOUND_TOOLS:\s*Set<string>\s*=\s*new Set\(\['http_request', 'request_replay', 'request_compare', 'request_capture'\]\)/.test(main),
  'ELXR_RAW_OUTBOUND_TOOLS must include request_capture (its replay action sends)');
                                                                                  
                                           
must(/toolName === 'request_capture' && String\(input\.action \?\? ''\)\.toLowerCase\(\) !== 'replay'/.test(clsBody),
  "classifier must gate request_capture only on its 'replay' action");
must(/ELXR_GATED_OUTBOUND_TOOLS\.has\(name\)\s*\n?\s*&&\s*\(!ELXR_RAW_OUTBOUND_TOOLS\.has\(name\) \|\| sessionScope === 'elxr'\)/.test(main),
  'raw outbound tools must be gated ONLY in an ELXR-scoped session (normal sessions untouched)');
must(/await elxrSubmitGate\(name, input, sessionId\)/.test(main),
  'the gate must be invoked with the tool name so it can vet every outbound path');

                                                                                    
must(/if \(!findingId\) \{[\s\S]{0,400}cannot attest/.test(gateBody),
  'gate must FAIL-CLOSED on a live outbound that carries no finding_id');

                                                    
must(/elxrRunMechChecks\(findingId, reportBody, proofPaths, ws\)/.test(gateBody),
  'gate must run the MECH checks (elxrRunMechChecks)');

                                                                                
                                                                               
                                                 
must(/elxrOutboundEnvelope\(toolName, input\)/.test(gateBody),
  'gate must derive the outbound envelope via the shared elxrOutboundEnvelope helper');
must(/await elxrComputeEnvelopeHash\(env\)/.test(gateBody),
  'gate must recompute the current envelope hash from the live outbound bytes');
must(/elxrAttestationValid\(ctx, findingId, envelopeHash, requiredJudgeIds, elxrAttestSecret\(\)\)/.test(gateBody),
  'gate must call elxrAttestationValid with the envelope hash, the required JUDGE ids, AND the secret');
                                                                               
                                                                                 
                                                                   
must(/import\s*\{[\s\S]*?\belxrOutboundEnvelope\b[\s\S]*?\}\s*from\s*'\.\/tools\/elxrStore\.js'/.test(main),
  'elxrOutboundEnvelope must be imported from ./tools/elxrStore.js (shared, not a local copy)');
must(!/function elxrOutboundEnvelope\(/.test(main),
  'the duplicate LOCAL elxrOutboundEnvelope must be removed from main.ts (use the shared import)');
                                                                                   
                                                                                     
const store = read('electron/tools/elxrStore.ts');
must(/export function elxrOutboundEnvelope\(/.test(store), 'elxrStore must export elxrOutboundEnvelope');
const storeEnvBody = store.slice(store.indexOf('export function elxrOutboundEnvelope('),
  store.indexOf('export function elxrOutboundEnvelope(') + 3500);
for (const f of ['title', 'severity', 'team_handle', 'body']) {
  must(new RegExp(f).test(storeEnvBody), `the shared envelope payload must fold '${f}' so a changed value re-hashes`);
}
must(/request_capture/.test(storeEnvBody),
  'the shared envelope helper must handle request_capture (its replay sends)');
                                                                                
                                                                                
must(/function elxrEnvelopeMechText\(/.test(main),
  'gate must use a shape-aware envelope->MECH-text extractor (elxrEnvelopeMechText)');
must(/const reportBody = elxrEnvelopeMechText\(env\.payload\)/.test(gateBody),
  'the gate must extract its MECH report body via elxrEnvelopeMechText(env.payload)');

                                                                                
const mechBody = main.slice(main.indexOf('async function elxrRunMechChecks('),
  main.indexOf('async function elxrRunMechChecks(') + 6000);
must(/ELXR_DASH_RE\.test\(body\)/.test(mechBody), 'MECH must grep em/en dashes in the report body');
must(/ELXR_AI_MENTION_RE\.test\(body\)/.test(mechBody), 'MECH must grep AI/Claude/tooling mentions');
must(/elxrHasPayoutMention\(body\)/.test(mechBody), 'MECH must grep payout/$/bounty content');
must(/ELXR_LAB_PROOF_MARKER/.test(mechBody) && /LAB PROOF: PASSED/.test(main),
  'MECH must require the literal run-log "LAB PROOF: PASSED" tail');
must(/VM-CONFIRMED end-to-end on shipped code/.test(main),
  'MECH must require the literal honesty status "VM-CONFIRMED end-to-end on shipped code"');
must(/band < ELXR_MIN_PAYOUT_USD/.test(mechBody) && /ELXR_MIN_PAYOUT_USD = 100/.test(main),
  'MECH must require a payout tier >= $100');
must(/RULES\.md/.test(mechBody) && /SUBMITTABLE CHECKLIST/.test(mechBody),
  'MECH must load RULES.md fresh from disk and confirm it carries the checklist');
                                           
must(/m === '\$1'/.test(main), "the payout grep must except the SQL '$1' case");

                                                                                                                                          
must(/function elxrSubmitKey\(platform:[^)]*program:[^)]*findingId:[^)]*artifactHash:/.test(main),
  'idempotency key must be platform|program|findingId|artifactHash');
must(/\[platform \|\| '\?', program \|\| '\?', findingId, artifactHash\]\.join\('\|'\)/.test(main),
  'idempotency key composition is wrong');
                                                                                 
must(/function elxrWithSubmitLedgerLock</.test(main), 'a submit-ledger mutex (elxrWithSubmitLedgerLock) must exist');
must(/await elxrWithSubmitLedgerLock</.test(gateBody),
  'the gate must run the reserve+check under the ledger mutex (serialized, no race)');
must(/state:\s*'in_flight'/.test(gateBody), 'gate must reserve an in_flight ledger record');
must(/existing\.state === 'completed'/.test(gateBody) && /No double-fire/.test(gateBody),
  'gate must BLOCK a completed (already-submitted) record (no double-fire)');
must(/in-flight and never recorded a definite response/.test(gateBody),
  'gate must BLOCK + not auto-retry a crashed/timed-out in-flight record');
                                                                                   
                                                    
must(/function elxrFinalizeOutcome\(/.test(main), 'elxrFinalizeOutcome must encode the safe finalize policy');
const finBody = main.slice(main.indexOf('function elxrFinalizeOutcome('),
  main.indexOf('function elxrFinalizeOutcome(') + 2500);
must(/looksTimeout/.test(finBody), 'finalize must detect a timeout/transport-failure signature');
                                                                                  
                                                                                     
                                                                           
must(/const definiteNoSend = \/\^\(error:\|permission denied\|tool error:\)\/i\.test\(txt\)/.test(finBody),
  'finalize must clear in_flight on an unparseable result ONLY for a definite pre-flight error/refusal string');
must(/if \(definiteNoSend\) \{ elxrClearInFlight\(gate\.ledgerKey\); return; \}\s*\n\s*return;/.test(finBody),
  'finalize must KEEP in_flight on a timeout / wrapped / unknown unparseable response (no clear, no complete)');
must(/const landed = parsed\?\.ok === true && hasStatus && status >= 200 && status < 300/.test(finBody),
  'finalize must complete ONLY on a definite 2xx accept');
must(/elxrFinalizeSubmit\(gate, ref\)/.test(finBody), 'a definite accept must finalize (completed + notify)');
must(/elxrClearInFlight\(gate\.ledgerKey\)/.test(finBody), 'a definite rejection / no-send must clear the reservation');
              
must(/function elxrNotifySubmitted\(/.test(main), 'elxrNotifySubmitted not defined');
const notifyBody = main.slice(main.indexOf('function elxrNotifySubmitted('),
  main.indexOf('function elxrNotifySubmitted(') + 1500);
must(/pushAppNotification\(/.test(notifyBody), 'notify must fire a desktop Notification');
must(/STATUS\.md/.test(notifyBody) && /## LOG/.test(notifyBody), 'notify must append to STATUS.md LOG');
must(/pushBuzz\(/.test(notifyBody), 'notify must buzz the phone');
must(/Submitted \$\{opts\.findingId\} to \$\{opts\.channel\}: \$\{opts\.ref\}/.test(notifyBody),
  'notify line must state "Submitted <finding> to <channel>: <ref>"');
                                                                                           
must(/if \(submitGate\) \{ if \(gateToken != null\) elxrPendingGate\.delete\(gateToken\); elxrFinalizeOutcome\(submitGate, out\); \}/.test(main),
  'the inline (platform/email) handlers must finalize + deregister the pending gate');
must(/const pending = elxrPendingGate\.get\(gateToken\);[\s\S]{0,120}elxrFinalizeOutcome\(pending, result\)/.test(main),
  'runTool must finalize any still-pending gate (raw outbound paths) against the result');

                                                                                                                      
const interceptIdx = main.indexOf('const gate = await elxrSubmitGate(name, input, sessionId)');
                                                                              
                                                                               
const permIdx = main.indexOf('const decision = await requestPermission(name, input, permissionMode');
must(interceptIdx !== -1, 'gate is not invoked in runToolInner');
must(permIdx !== -1, 'requestPermission call not found in runToolInner');
must(interceptIdx < permIdx,
  'gate must run BEFORE requestPermission (so bypassPermissions / the daemon cannot skip it)');
                                                                                        
must(/if \(gate && gate\.allow === false\) \{[\s\S]{0,200}return `error: \$\{gate\.reason\}`;/.test(main),
  'a blocked gate must hard-return an error before dispatch');

                                                                                                 
                                                                                  
                                                                           
                                                                                
                                                                                   
const autoMatch = main.match(/const ELXR_AUTONOMOUS_ALLOWED_TOOLS:\s*Set<string>\s*=\s*new Set<string>\(\[([\s\S]*?)\]\);/);
must(!!autoMatch, 'ELXR_AUTONOMOUS_ALLOWED_TOOLS allowlist not defined');
const autoBody = autoMatch[1];
                                                                                  
for (const banned of [
  'bash', 'shell_exec', 'process_start', 'process_exec',
  'browser_eval', 'browser_exec', 'javascript_tool',
  'http_request', 'request_replay', 'request_compare', 'request_capture',
  'write_file', 'edit_file', 'spawn_subagent',
]) {
  must(!new RegExp(`'${banned}'`).test(autoBody),
    `ELXR_AUTONOMOUS_ALLOWED_TOOLS must NOT include the bypass/secret-read tool '${banned}'`);
}
                                                                              
must(!/'browser_/.test(autoBody),
  'ELXR_AUTONOMOUS_ALLOWED_TOOLS must exclude ALL browser_* tools (a form-submit discloses outside the gate)');
                                                                                    
                       
for (const needed of [
  'sandbox_run', 'lab_exec', 'read_file', 'grep', 'list_files',
  'elxr_verify_submission', 'elxr_platform', 'elxr_email', 'elxr_firehose',
]) {
  must(new RegExp(`'${needed}'`).test(autoBody),
    `ELXR_AUTONOMOUS_ALLOWED_TOOLS should include the needed tool '${needed}'`);
}
                                                                           
must(/allowedToolNames\?:\s*Set<string>/.test(main),
  'runTool must accept an optional per-call allowedToolNames set');
must(/if \(allowedToolNames && !allowedToolNames\.has\(name\)\)/.test(main),
  'runTool must hard-refuse a tool not in the per-call allowlist BEFORE dispatch');
                                                                        
const leasedBody = main.slice(main.indexOf('async function elxrRunLeasedJob('),
  main.indexOf('async function elxrRunLeasedJob(') + 12000);
must(/runTool\([\s\S]{0,400}ELXR_AUTONOMOUS_ALLOWED_TOOLS/.test(leasedBody),
  'elxrRunLeasedJob must restrict its runTool calls to ELXR_AUTONOMOUS_ALLOWED_TOOLS');
                                            
                                                                                   
const resumeBody = main.slice(main.indexOf('async function maybeAutoResumeSession('),
  main.indexOf('async function maybeAutoResumeSession(') + 24000);
must(/const autoResumeAllowed = undefined;/.test(resumeBody),
  'maybeAutoResumeSession must run FULL-POWER (autoResumeAllowed = undefined) per the operator full-autonomy decision; the scope-based submit gate is the safety, not the allowlist');
must(/runTool\([\s\S]{0,400}autoResumeAllowed/.test(resumeBody),
  'maybeAutoResumeSession must still pass autoResumeAllowed to runTool (now undefined = full surface)');
                                                                       
const interactiveDispatch = main.indexOf("ipcMain.handle('claude:chat'");
must(interactiveDispatch !== -1, "claude:chat handler not found");
                                                                                     
                                                                                      
                    
                                                                                      
                                                                                      
                                                                         
must(!/ELXR_AUTONOMOUS_ALLOWED_TOOLS/.test(resumeBody),
  'maybeAutoResumeSession must NOT use ELXR_AUTONOMOUS_ALLOWED_TOOLS (auto-resume is full-power now per the operator full-autonomy decision)');

                                                                                                                                                                                                        
must(pkg.scripts['check:elxr-submit-gate'] === 'node scripts/check-elxr-submit-gate.mjs',
  'check:elxr-submit-gate not registered in package.json');
                                                                                     
must(/'elxr_verify_submission',/.test(main), 'elxr_verify_submission must be in the inline tool-name lists');

console.log(`check-elxr-submit-gate: PASS (${checks} assertions)`);
