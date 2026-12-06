                                                                      
                                                                              
                                                       
import { readFileSync } from 'node:fs';

const chatPane = readFileSync(new URL('../src/components/ChatPane.tsx', import.meta.url), 'utf8');

function inspect(source) {
  const problems = [];
  const require = (condition, message) => {
    if (!condition) problems.push(message);
  };

  const sendStart = source.indexOf('async function sendCore(');
  const sendEnd = source.indexOf('// Builds the renderer-owned system payload', sendStart);
  const sendCore = sendStart >= 0 && sendEnd > sendStart ? source.slice(sendStart, sendEnd) : '';

  const helperStart = source.indexOf('function autoBootstrapWorkspaceOnFirstSend(');
  const helperEnd = source.indexOf('function WorkspaceSetupBanner(', helperStart);
  const helper = helperStart >= 0 && helperEnd > helperStart ? source.slice(helperStart, helperEnd) : '';

  require(sendCore.length > 0, 'sendCore must remain locatable');
  require(helper.length > 0, 'autoBootstrapWorkspaceOnFirstSend helper must exist');
  require(
    /const workspaceBootstrapAttempts = new Set<string>\(\);/.test(source),
    'workspace bootstrap attempts must be guarded by a module-level per-workspace Set',
  );
  require(
    /if \(!workspaceDir \|\| workspaceBootstrapAttempts\.has\(workspaceDir\)\) return;/.test(helper),
    'helper must return for missing or already-attempted workspaces',
  );

  const getDismissedAt = helper.indexOf('localStorage.getItem(dismissKey)');
  const markAttemptAt = helper.indexOf('workspaceBootstrapAttempts.add(workspaceDir)');
  const scanAt = helper.indexOf('bootstrapScan(workspaceDir)');
  require(getDismissedAt >= 0, 'helper must honor the existing dismissed/bootstrap key');
  require(markAttemptAt > getDismissedAt, 'attempt must be claimed only after checking the dismissed key');
  require(scanAt > markAttemptAt, 'attempt must be claimed before the async scan starts');

  require(
    /if \(!scan \|\| scan\.error \|\| scan\.ok === false \|\| scan\.bootstrapped\) return;/.test(helper),
    'helper must import only a successful not-bootstrapped scan',
  );
  require(
    /const found = \[\.\.\.\(scan\.docs \|\| \[\]\), \.\.\.\(scan\.cursorRules \|\| \[\]\)\];/.test(helper),
    'helper must pass every found doc and cursor rule to the importer',
  );
  require(
    /bootstrapImport\(workspaceDir, found\)/.test(helper),
    'helper must use the existing bootstrapImport contract',
  );
  require(
    /if \(result\?\.ok\)[\s\S]*localStorage\.setItem\(dismissKey, '1'\)/.test(helper),
    'a successful import must persist the existing one-shot key',
  );

  require(
    /void autoBootstrapWorkspaceOnFirstSend\(s\.workspaceDir\);/.test(sendCore),
    'the accepted user-message path must launch auto-bootstrap',
  );
  require(
    !/await\s+autoBootstrapWorkspaceOnFirstSend/.test(sendCore),
    'auto-bootstrap must never be awaited by sendCore',
  );
  const autoAt = sendCore.indexOf('void autoBootstrapWorkspaceOnFirstSend(s.workspaceDir);');
  const providerAt = sendCore.indexOf('await window.api.claude.chat({');
  require(autoAt >= 0 && providerAt > autoAt, 'auto-bootstrap must launch before the provider send');
  require(
    /if \(text \|\| turnAttachments\.length > 0\) \{[\s\S]*?void autoBootstrapWorkspaceOnFirstSend\(s\.workspaceDir\);/.test(sendCore),
    'auto-bootstrap must be tied to a real user text/attachment send',
  );

  return problems;
}

const failures = inspect(chatPane);
if (failures.length) {
  for (const failure of failures) console.error('FAIL: ' + failure);
  console.error(`\n${failures.length} workspace auto-bootstrap check(s) failed.`);
  process.exit(1);
}

                                                                                      
const mutations = [
  ['one-shot claim', 'workspaceBootstrapAttempts.add(workspaceDir);', 'workspaceBootstrapAttempts.has(workspaceDir);'],
  ['contained importer', 'bootstrapImport(workspaceDir, found)', 'bootstrapScan(workspaceDir)'],
  ['non-blocking send', 'void autoBootstrapWorkspaceOnFirstSend(s.workspaceDir);', 'await autoBootstrapWorkspaceOnFirstSend(s.workspaceDir);'],
  ['persisted success key', "localStorage.setItem(dismissKey, '1');", "localStorage.removeItem(dismissKey);"],
];
for (const [name, before, after] of mutations) {
  const mutated = chatPane.replace(before, after);
  if (mutated === chatPane) {
    console.error(`FAIL: mutation fixture not found: ${name}`);
    process.exit(1);
  }
  if (inspect(mutated).length === 0) {
    console.error(`FAIL: guard mutation tooth did not bite: ${name}`);
    process.exit(1);
  }
}

console.log('check-workspace-autobootstrap: OK (4 mutation teeth)');
