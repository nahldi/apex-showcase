                                                                           
                                                                            
                                                                            
                                                                               
                                                                             
                                                                         
  
                                                                              
                                                                              
                                                                                
                                    
import fs from 'node:fs';

function read(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}
let failures = 0;
function assert(condition, message) {
  if (!condition) {
    console.error(`FAIL: ${message}`);
    failures += 1;
  }
}

const main = read('electron/main.ts');

                                                                                             
const ccsIdx = main.indexOf('async function callClaudeStream(');
assert(ccsIdx > 0, 'callClaudeStream must exist');
                                                              
const afterCcs = main.indexOf('\nfunction formatStopDetailsForUser', ccsIdx);
const ccsBody = main.slice(ccsIdx, afterCcs > 0 ? afterCcs : ccsIdx + 60000);

const routedIdx = ccsBody.indexOf("payload.provider || providerForModelMain(payload.model)");
const openaiBranchIdx = ccsBody.indexOf("routedProvider === 'openai'");
const codexChatIdx = ccsBody.indexOf('codexBridge.chat(');
const authGateIdx = ccsBody.indexOf('resolveClaudeInferenceCredential()');

assert(routedIdx >= 0, 'callClaudeStream must compute routedProvider from payload.provider || providerForModelMain(payload.model)');
assert(openaiBranchIdx >= 0, "callClaudeStream must branch on routedProvider === 'openai'");
assert(codexChatIdx >= 0, 'callClaudeStream openai branch must call codexBridge.chat');
assert(authGateIdx >= 0, 'callClaudeStream must still have the Claude dual credential gate');
                                                                          
                                                                    
assert(
  openaiBranchIdx >= 0 && authGateIdx >= 0 && openaiBranchIdx < authGateIdx,
  'openai routing branch must precede the Claude credential gate (a Codex worker must not require Claude auth)',
);
assert(
  codexChatIdx >= 0 && authGateIdx >= 0 && codexChatIdx < authGateIdx,
  'codexBridge.chat must be called before the Claude credential gate',
);
                                                                              
                                                                         
const openaiEndIdx = ccsBody.indexOf("if (routedProvider === 'xai')", openaiBranchIdx);
const branchSlice = ccsBody.slice(openaiBranchIdx, openaiEndIdx);
const resultIdx = branchSlice.indexOf('const result = {');
const finalContentIdx = branchSlice.indexOf('finalContent:', resultIdx);
const checkpointIdx = branchSlice.indexOf('await appendContextFabricRoundCheckpoint(payload, routedProvider, result);');
const returnIdx = branchSlice.indexOf('return result;', checkpointIdx);
assert(
  openaiEndIdx > openaiBranchIdx && openaiEndIdx < authGateIdx,
  'openai branch must terminate before the xAI branch and Claude credential gate',
);
assert(
  resultIdx >= 0 && finalContentIdx > resultIdx && checkpointIdx > finalContentIdx && returnIdx > checkpointIdx,
  'openai branch must build finalContent, await its Context Fabric checkpoint, then return that result',
);

                                                                        
assert(/health\(\):\s*\{\s*running:\s*boolean/.test(main), 'CodexAppServerBridge must expose a synchronous health() snapshot');
assert(/async restart\(\):\s*Promise/.test(main), 'CodexAppServerBridge must expose restart() for recovery');

                                                                             
const grIdx = main.indexOf("if (name === 'get_runtime')");
assert(grIdx > 0, 'get_runtime tool must exist');
const grBody = main.slice(grIdx, grIdx + 8000);
assert(/app_version:\s*app\.getVersion\(\)/.test(grBody), 'get_runtime must report app_version from app.getVersion() (ground truth), not a stale manifest');
assert(/app_version_manifest:\s*APP_VERSION/.test(grBody), 'get_runtime must keep the manifest version as a cross-check (app_version_manifest)');
assert(/codex_session:\s*codexBridge\.health\(\)/.test(grBody), 'get_runtime must surface the persistent Codex session health');

                                                                                               
assert(/const runtimeBlock = `<runtime>/.test(main), 'a <runtime> system block must be built with the live running version');
assert(/app\.getVersion\(\)\}\$\{stagedVersionNote\}/.test(main), 'the <runtime> block must use app.getVersion() + a staged-update note');
assert(/\{ type: 'text', text: runtimeBlock \}/.test(main), 'the <runtime> block must be pushed into systemBlocks');
                                                                             
assert((main.match(/\{ type: 'text', text: runtimeBlock \}/g) || []).length === 1, 'the <runtime> block must be injected exactly once on the Claude API-key system path');

                                                                                
                                                                            
                                                                              
                                                                          
const correlationStart = main.indexOf('// CODEX_FILE_APPROVAL_CORRELATION_START');
const correlationEnd = main.indexOf('// CODEX_FILE_APPROVAL_CORRELATION_END', correlationStart);
const approvalResolver = correlationStart >= 0 && correlationEnd > correlationStart
  ? main.slice(correlationStart, correlationEnd)
  : '';
assert(
  /resolveCodexFileChangeApprovalTarget\(params, direct/.test(main),
  'id-less file approvals must resolve item/started identity before permission and scope classification',
);
assert(
  /fileChangeApprovalStartedAtMs === startedAtMs/.test(approvalResolver)
    && /matches\.length === 1 \? matches\[0\] : null/.test(approvalResolver),
  'id-less file approval correlation must require one exact liveness identity',
);
assert(
  !/params\?\.grantRoot/.test(approvalResolver) && !/live\.length === 1/.test(approvalResolver),
  'id-less file approvals must not correlate by grantRoot or single-live-turn fallback',
);
assert(
                                                                            
                                                                         
                                                         
  /const sessionId = active\.payload\.sessionId as string \| undefined;[\s\S]{0,1200}gateCodexApproval\(method, approvalParams, authority\.mode, sessionId, active\.actingAgent\)/.test(main),
  'native approval gate must receive stored item paths plus the recovered turn sessionId and acting-agent identity',
);

if (failures) {
  console.error(`\ncheck:subagent-codex-routing FAILED (${failures})`);
  process.exit(1);
}
console.log('sub-agent Codex routing + running-version visibility OK');
