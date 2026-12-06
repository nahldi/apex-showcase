                                                                      
                                                                            
                                                                         
                                                                          
                                                    
                                                                           
                                                                             
                                                                         
                                                                        
                                                                           
                                                                       
                                                                        
                                                                                
                                                                             
                      
                                                                          
                                                                              
                                 
import fs from 'node:fs';

const fail = (m) => { throw new Error(`check-codex-elicitation: ${m}`); };
const main = fs.readFileSync('electron/main.ts', 'utf8').replace(/\r\n/g, '\n');
const need = (re, m) => { if (!re.test(main)) fail(m); };

                                                                      
need(/method === 'item\/commandExecution\/requestApproval' \|\| method === 'item\/fileChange\/requestApproval'/,
  'bridge dispatch must handle commandExecution + fileChange approval requests');
need(/await this\.handleCodexApprovalRequest\(msg, method\)/,
  'approval requests must route through the interactive approval handler');
need(/method === 'item\/tool\/requestUserInput'[\s\S]{0,400}await this\.handleCodexUserInputRequest\(msg\)/,
  'item/tool/requestUserInput must route through the interactive elicitation handler');

                                                                             
                                                                             
                                                                  
function approvalSignalProblems(source) {
  const start = source.indexOf('private async handleCodexApprovalRequest(');
  const end = source.indexOf('/** item/tool/requestUserInput', start);
  if (start < 0 || end < 0) return ['approval handler bounded section is missing'];
  const handler = source.slice(start, end);
  const problems = [];
  if (!/const approvalAc = new AbortController\(\);/.test(handler)
    || !/const approvalSignal = AbortSignal\.any\(\[active\.ac\.signal, approvalAc\.signal, evaluationSignal\]\);/.test(handler)) {
    problems.push('approvalSignal must compose the live turn, per-approval, and authority-evaluation signals');
  }
                                                                             
                                                                                 
                                                                                 
                                                                          
                                                                                 
  if (!/return await requestObservedOperatorDecision\(authority, approvalSignal\);/.test(handler)) {
    problems.push('the observed-operator-decision path must receive the composed approvalSignal');
  }
  if (!/sessionId: active\.payload\.sessionId,\s*display: permissionDisplayMetadata\(promptName, input, 'high'\),/.test(handler)) {
    problems.push('the approval slot must carry the exact active-session id plus secret-safe display metadata');
  }
  return problems;
}
const approvalProblems = approvalSignalProblems(main);
if (approvalProblems.length) fail(approvalProblems.join('; '));
const undefinedSignalMutant = main.replace(
  /(requestObservedOperatorDecision\(authority, )approvalSignal(\))/,
  '$1undefined$2',
);
if (undefinedSignalMutant === main || approvalSignalProblems(undefinedSignalMutant).length === 0) {
  fail('negative self-test: undefined approval signal mutant escaped');
}
need(/'codex_command_approval' : 'codex_file_change_approval'/,
  'approval prompts must use the synthetic (unclassified => always-prompt) tool names');
                                                                          
                                                                             
need(/cb: \(verdict\) => \{\s*if \(verdict === 'allow'\) \{\s*finish\(\s*\{ decision: 'accept'/,
  'an allow verdict must map to the accept wire decision');
need(/finish\(\{\s*decision: 'decline',\s*reason: encodeCodexDenial\(\{\s*basis: 'operator-deny'/,
  'a deny verdict must map to the decline wire decision and record the operator-deny basis');
need(/this\.send\(\{ id: msg\.id, result: \{ decision \} \}\)/,
  'the approval handler must ALWAYS reply with a decision (no hang)');

                                                                             
need(/handleCodexUserInputRequest\(msg: any\)[\s\S]{0,3800}await askWidget\('form'/,
  'elicitation handler must reuse the existing askWidget/ask_user form surface');
need(/this\.send\(\{ id: msg\.id, result: \{ answers \} \}\)/,
  'the elicitation handler must ALWAYS reply with answers (no hang)');
need(/this\.send\(\{ id: msg\.id, result: \{ answers: \{\} \} \}\)/,
  'a question-less elicitation must get the safe empty-answers reply');

                                                                       
                                                                            
                                                                          
need(/method === 'item\/permissions\/requestApproval'/,
  'item/permissions/requestApproval must be exact-match dispatched (no broad suffix match)');
need(/result: \{ permissions: \[\], scope, strictAutoReview: true \}/,
  'permissions approval must reply with the PermissionsRequestApprovalResponse shape (least privilege)');
need(/Apex denies additional permission grants \(least privilege\)/,
  'permissions approval without a constructible grant must resolve via an explicit JSON-RPC error');
                                                                          
                                                                              
                                                
if (/endsWith\('\/requestApproval'\)/.test(main)) {
  fail('the broad endsWith(\'/requestApproval\') fallback must not exist — unknown approval kinds fall to -32601');
}
                                                                             
                                                                             
                             
need(/signal\?: AbortSignal,[\s\S]{0,500}appPolicy\?: NativeAppPromptMeta,\s*\): Promise<'allow' \| 'deny'>/,
  'requestPermission must accept the turn AbortSignal before the app-policy metadata argument');
need(/const finish = \(decision: 'allow' \| 'deny'\) => \{\s*const slot = pendingPermissions\.get\(id\);\s*if \(!slot\) return;\s*pendingPermissions\.delete\(id\);/,
  'requestPermission must resolve through a single-resolution finish() (no double-resolve)');
need(/webContents\.send\('permission:dismiss', \{ id \}\)/,
  'an aborted prompt must dismiss the renderer popup via permission:dismiss');

                                                                          
need(/code: -32601, message: `Unsupported Codex server request/,
  'unknown server requests must get a -32601 error reply, not silence');

                                                                             
                                                                               
need(/if \(!win \|\| win\.isDestroyed\(\)\) return 'deny'/,
  'requestPermission must keep denying when no window exists (headless safety)');
need(/Unrecognized \/ unlisted \/ dynamic tool name/,
  'riskForTool must keep routing unrecognized names to the approval path');

console.log('check-codex-elicitation: OK');
