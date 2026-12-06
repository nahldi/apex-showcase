                                                                           
  
                                                                                    
                                                                         
  
                                                                               
                                                                        
                                                                             
  
                                                                             








import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const electronDir = join(root, 'electron');
let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);

const tmp = mkdtempSync(join(tmpdir(), 'apex-forge-'));
let bundleSeq = 0;

async function bundleFile(rel, tag) {
  const outfile = join(tmp, tag + '.mjs');
  await build({
    entryPoints: [join(root, rel)],
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

                                                                                
                                                                         
async function bundleMutatedForge(mutate) {
  const source = readFileSync(join(electronDir, 'trustedContractForge.ts'), 'utf8');
  const mutated = mutate(source);
  if (mutated === source) throw new Error('mutation did not change the source');
  const outfile = join(tmp, `forge_mutant_${bundleSeq++}.mjs`);
  await build({
    stdin: { contents: mutated, resolveDir: electronDir, sourcefile: 'trustedContractForge.ts', loader: 'ts' },
    outfile, bundle: true, format: 'esm', platform: 'node', logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href);
}

try {
  const F = await bundleFile('electron/trustedContractForge.ts', 'forge');
  const B = await bundleFile('electron/boundedContracts.ts', 'bounded');

  for (const fn of ['createContractAuthority', 'mintContract', 'verifyContractSeal', 'revokeContractAuthority', 'noteAdvisoryContract']) {
    if (typeof F[fn] !== 'function') fail(`trustedContractForge.ts must export ${fn}`);
  }
  if (failures) process.exit(1);
  ok('case 1: pure surface exported');

  const NOW = 1_700_000_000_000;
  const approvedReceipts = new Set(['approval-real-1']);
  const guardNames = ['check:context-fabric'];
  const makeRegistry = () => ({
    systemPolicyIds: ['policy.release'],
    guardNames: [...guardNames],
    toolSchemaIds: ['tool.read_file.v1'],
    testIds: ['test.smoke'],
    isApprovalReceiptValid: (id) => approvedReceipts.has(id),
  });
  const authority = F.createContractAuthority(makeRegistry());

  const check = (id, extra = {}) => ({ checkId: id, kind: 'substring_required', value: 'OK', ...extra });
  const obligation = (id, required = true, c = check(`chk-${id}`)) => ({ obligationId: id, required, check: c });
  const req = (sources, over = {}) => ({ contractId: 'c-1', ttlMs: 60_000, sources, ...over });

  const guardSource = (over = {}) => ({
    sourceId: 'src-guard',
    provenance: { kind: 'registered_guard', guardName: 'check:context-fabric' },
    obligations: [obligation('o-1')],
    ...over,
  });

                                                                               
  const good = F.mintContract(authority, req([guardSource()]), { nowMs: NOW });
  if (!good.minted) fail(`case 2: a verified guard source should mint, got ${good.reason}: ${good.message}`);
  else if (!F.verifyContractSeal(authority, good.contract, good.seal)) fail('case 2: minted contract failed its own seal');
  else ok(`case 2: verified provenance mints and seals (origin='${good.origin}')`);

                                                                                  
                                                                               

  const spoofDeclared = F.mintContract(authority, req([guardSource({
    provenance: { kind: 'operator_approval', approvalReceiptId: 'approval-forged' },
  })]), { nowMs: NOW });
  if (spoofDeclared.minted) fail('case 3: SPOOF ACCEPTED - a self-declared operator source minted a contract');
  else if (spoofDeclared.reason !== 'unverified-provenance') fail(`case 3: expected unverified-provenance, got ${spoofDeclared.reason}`);
  else ok("case 3: relabelling a source kind to 'operator_approval' is rejected (unverified-provenance)");

  const advisory = F.mintContract(authority, req([guardSource({ provenance: { kind: 'model' } })]), { nowMs: NOW });
  if (advisory.minted) fail('case 3b: a model-authored source minted a contract');
  else if (advisory.reason !== 'advisory-source' || advisory.advisory !== true) fail(`case 3b: expected advisory-source, got ${advisory.reason}`);
  else ok('case 3b: model-authored source stays advisory');

                                                                      
  const forgedBody = {
    id: 'c-forged', version: 1, origin: 'operator', checks: [check('chk-x')],
    maxInputBytes: 1024, maxChecks: 8, deadlineMs: NOW + 60_000,
  };
  const forgedContract = { ...forgedBody, contractHash: B.computeContractHash(forgedBody) };
  if (F.verifyContractSeal(authority, forgedContract, 'de'.repeat(32))) {
    fail('case 3c: a hand-built origin:operator contract verified against the authority');
  } else ok('case 3c: hand-built contract with a valid hash cannot produce a verifying seal');

                                                                              
  const unregistered = F.mintContract(authority, req([guardSource({
    provenance: { kind: 'registered_guard', guardName: 'check:not-a-real-guard' },
  })]), { nowMs: NOW });
  if (unregistered.minted) fail('case 4: an unregistered guard name minted');
  else ok('case 4: unregistered guard name rejected');

  const realApproval = F.mintContract(authority, req([guardSource({
    provenance: { kind: 'operator_approval', approvalReceiptId: 'approval-real-1' },
  })]), { nowMs: NOW });
  if (!realApproval.minted) fail(`case 4b: a real approval receipt should mint, got ${realApproval.reason}`);
  else if (realApproval.origin !== 'operator') fail(`case 4b: expected origin 'operator', got '${realApproval.origin}'`);
  else ok("case 4b: a verified approval receipt mints with origin='operator'");

                                                                              
  const liveRegistry = makeRegistry();
  const tocAuthority = F.createContractAuthority(liveRegistry);
  liveRegistry.guardNames.push('check:injected-later');
  const toctou = F.mintContract(tocAuthority, req([guardSource({
    provenance: { kind: 'registered_guard', guardName: 'check:injected-later' },
  })]), { nowMs: NOW });
  if (toctou.minted) fail('case 5: widening the registry array after construction granted authority');
  else ok('case 5: post-construction registry mutation cannot widen authority');

                                                                            
  const optionalOnly = F.mintContract(authority, req([guardSource({ obligations: [obligation('o-opt', false)] })]), { nowMs: NOW });
  if (optionalOnly.minted) fail('case 6: a contract of only optional obligations minted');
  else if (optionalOnly.reason !== 'no-required-obligation') fail(`case 6: expected no-required-obligation, got ${optionalOnly.reason}`);
  else ok('case 6: optional-only contract rejected');

  const mixed = F.mintContract(authority, req([guardSource({
    obligations: [obligation('o-req', true), obligation('o-opt', false, check('chk-opt'))],
  })]), { nowMs: NOW });
  if (!mixed.minted) fail(`case 6b: mixed obligations should mint, got ${mixed.reason}`);
  else if (mixed.contract.checks.length !== 1 || mixed.contract.checks[0].checkId !== 'chk-o-req') {
    fail(`case 6b: optional obligation leaked into mandatory checks: ${JSON.stringify(mixed.contract.checks.map((c) => c.checkId))}`);
  } else if (mixed.advisoryObligationIds.join() !== 'o-opt') {
    fail('case 6b: optional obligation not recorded as advisory');
  } else ok('case 6b: optional obligations are recorded but never become mandatory checks');

                                                                             
  const agreeing = F.mintContract(authority, req([
    guardSource(),
    { sourceId: 'src-policy', provenance: { kind: 'system_policy', policyId: 'policy.release' }, obligations: [obligation('o-1')] },
  ]), { nowMs: NOW });
  if (!agreeing.minted) fail(`case 7: identical obligations from two trusted sources should dedupe, got ${agreeing.reason}`);
  else if (agreeing.contract.checks.length !== 1) fail('case 7: duplicate obligation was not deduped');
  else ok('case 7: two trusted sources may agree on one obligation');

  const conflicting = F.mintContract(authority, req([
    guardSource(),
    {
      sourceId: 'src-policy',
      provenance: { kind: 'system_policy', policyId: 'policy.release' },
      obligations: [obligation('o-1', true, check('chk-o-1', { value: 'DIFFERENT' }))],
    },
  ]), { nowMs: NOW });
  if (conflicting.minted) fail('case 7b: conflicting obligation definitions minted');
  else if (conflicting.reason !== 'conflicting-obligation') fail(`case 7b: expected conflicting-obligation, got ${conflicting.reason}`);
  else ok('case 7b: conflicting obligation definitions rejected');

                                                                         
  const mixedOrigin = F.mintContract(authority, req([
    { sourceId: 's-op', provenance: { kind: 'operator_approval', approvalReceiptId: 'approval-real-1' }, obligations: [obligation('o-a')] },
    { sourceId: 's-tool', provenance: { kind: 'tool_schema', toolSchemaId: 'tool.read_file.v1' }, obligations: [obligation('o-b', true, check('chk-b'))] },
  ]), { nowMs: NOW });
  if (!mixedOrigin.minted) fail(`case 7c: mixed trusted sources should mint, got ${mixedOrigin.reason}`);
  else if (mixedOrigin.origin !== 'trusted_tool_receipt') fail(`case 7c: origin overstated as '${mixedOrigin.origin}'`);
  else ok('case 7c: mixed-source origin takes the lowest precedence present');

                                                                             
                                                                               
  const enc = new TextEncoder();
  const bytes = enc.encode('this candidate is OK');
  const envelope = {
    candidateId: 'cand-1', providerAttemptId: 'att-1', provider: 'anthropic', model: 'test',
    responseHash: B.computeResponseHash(bytes), terminalReceiptIds: [],
    usage: { inputTokens: 1, outputTokens: 1, transportAttempts: 1 },
  };
  const decision = B.evaluateContract(good.contract, envelope, bytes, { nowMs: NOW });
  if (decision.status === 'invalid') fail(`case 8: minted contract was 'invalid' to the evaluator (${decision.invalidReason})`);
  else if (decision.status !== 'pass') fail(`case 8: expected pass, got ${decision.status}`);
  else ok('case 8: minted contract round-trips into evaluateContract and passes');

  const failingBytes = enc.encode('this candidate omits the token');
  const failDecision = B.evaluateContract(good.contract, {
    ...envelope, responseHash: B.computeResponseHash(failingBytes),
  }, failingBytes, { nowMs: NOW });
  if (failDecision.status !== 'fail') fail(`case 8b: expected fail, got ${failDecision.status}`);
  else ok('case 8b: a non-conforming candidate fails the minted contract');

                                                                             
  const other = F.createContractAuthority(makeRegistry());
  if (F.verifyContractSeal(other, good.contract, good.seal)) fail('case 9: a different authority verified a foreign seal');
  else ok('case 9: seals are bound to the minting authority');

  const revocable = F.createContractAuthority(makeRegistry());
  const revocableMint = F.mintContract(revocable, req([guardSource()]), { nowMs: NOW });
  if (!revocableMint.minted) fail('case 10: setup mint failed');
  else {
    F.revokeContractAuthority(revocable);
    if (F.verifyContractSeal(revocable, revocableMint.contract, revocableMint.seal)) fail('case 10: seal still verified after revocation');
    else if (F.mintContract(revocable, req([guardSource()]), { nowMs: NOW }).minted) fail('case 10: revoked authority still mints');
    else ok('case 10: revocation invalidates seals and stops minting');
  }

                                                                            
  const serialized = JSON.stringify(authority);
  const keys = Object.keys(authority).sort().join(',');
  if (keys !== 'authorityId,limits') fail(`case 11: unexpected authority properties: ${keys}`);
  else if (/[0-9a-f]{64}/.test(serialized)) fail('case 11: authority serialization contains 32-byte hex key material');
  else ok('case 11: signing secret is unreachable from the authority handle');

                                                                           
  const tampered = { ...good.contract, deadlineMs: good.contract.deadlineMs + 1 };
  if (F.verifyContractSeal(authority, tampered, good.seal)) fail('case 12: an edited contract still verified');
  else ok('case 12: editing a sealed contract breaks verification');

  const again = F.mintContract(authority, req([guardSource()]), { nowMs: NOW });
  if (!again.minted || again.contract.contractHash !== good.contract.contractHash || again.seal !== good.seal) {
    fail('case 12b: minting is not deterministic for identical request and clock');
  } else ok('case 12b: identical request and clock produce an identical hash and seal');

  const longTtl = F.mintContract(authority, req([guardSource()], { ttlMs: 999_999_999_999 }), { nowMs: NOW });
  if (longTtl.minted) fail('case 12c: ttl above the authority ceiling minted');
  else ok('case 12c: ttl above the authority ceiling rejected');

                                                                           
  const M1 = await bundleMutatedForge((s) => s.replace(
    'if (!provenanceVerified(registry, provenance)) {',
    'if (false) {',
  ));
  const m1Authority = M1.createContractAuthority(makeRegistry());
  const m1 = M1.mintContract(m1Authority, req([guardSource({
    provenance: { kind: 'operator_approval', approvalReceiptId: 'approval-forged' },
  })]), { nowMs: NOW });
  if (!m1.minted) fail('case 13: removing the provenance check did NOT reintroduce the spoof; this gate proves nothing');
  else ok('case 13: mutant that trusts the declared kind mints a forged contract => this gate would catch it');

  const M2 = await bundleMutatedForge((s) => s.replace(
    'if (requiredIds.length === 0) {',
    'if (requiredIds.length === -1) {',
  ));
  const m2Authority = M2.createContractAuthority(makeRegistry());
  const m2 = M2.mintContract(m2Authority, req([guardSource({ obligations: [obligation('o-opt', false)] })]), { nowMs: NOW });
  if (!m2.minted) fail('case 14: removing the required-obligation rule did not flip behaviour; this gate proves nothing');
  else ok('case 14: mutant that allows zero required obligations mints a vacuous contract => this gate would catch it');

                                                                            
  const forgeSrc = readFileSync(join(electronDir, 'trustedContractForge.ts'), 'utf8');
  const importLines = [...forgeSrc.matchAll(/^\s*import[^;]*from\s+'([^']+)'/gm)].map((m) => m[1]);
  const allowed = new Set(['node:crypto', './boundedContracts']);
  const illegal = importLines.filter((i) => !allowed.has(i));
  if (illegal.length) fail(`case 15: illegal imports in trustedContractForge.ts: ${illegal.join(', ')}`);
  else ok(`case 15: imports limited to ${[...allowed].join(' + ')}`);
                                                                           
  const forgeCode = forgeSrc.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' ');
  if (/\bDate\.now\(|\bprocess\.hrtime|new Date\(/.test(forgeCode)) fail('case 15b: forge reads a host clock; nowMs must come from the caller');
  else ok('case 15b: no host clock read in code');

                                                                            
                                                                               
                                                                      



  const mainSrc = readFileSync(join(root, 'electron', 'main.ts'), 'utf8');
  const approvalSrc = readFileSync(join(electronDir, 'actionApproval.ts'), 'utf8');

                                                                              
  const wiringBits = [
    ["imports the forge", /import\s*\{[^}]*\bmintContract\b[^}]*\}\s*from\s*'\.\/trustedContractForge\.js'/s],
    ["imports the evaluator", /import\s*\{[^}]*\bevaluateContract\b[^}]*\}\s*from\s*'\.\/boundedContracts\.js'/s],
    ["constructs an authority", /createContractAuthority\(\{/],
    ["registers guard names from package.json check:\\* scripts", /guardNames\s*=\s*Object\.keys\(pkg\.scripts[^)]*\)[\s\S]{0,80}?startsWith\('check:'\)/],
    ["registers tool schema ids from TOOL_DEFS", /toolSchemaIds\s*=\s*TOOL_DEFS[\s\S]{0,200}?contractAuthorityHandle\s*=\s*createContractAuthority/],
    ["mints through the forge", /mintContract\(authority,\s*\{/],
    ["evaluates through boundedContracts", /evaluateContract\(\s*minted\.contract/],
  ];
  for (const [label, re] of wiringBits) {
    if (!re.test(mainSrc)) fail(`case 16: main.ts no longer ${label}`);
  }
  if (!/name:\s*'verify_against_contract'/.test(mainSrc)) fail('case 16: verify_against_contract is not registered in TOOL_DEFS');
  if (!/verify_against_contract:\s*'low'/.test(mainSrc)) fail('case 16: verify_against_contract has no TOOL_RISK class');
  if (!/verify_against_contract:\s*'readonly'/.test(approvalSrc)) fail('case 16: verify_against_contract has no TOOL_CAPABILITY class');
  if (!/if \(name === 'verify_against_contract'\)/.test(mainSrc)) fail('case 16: verify_against_contract has no dispatch branch');
  ok('case 16: authority constructed, tool registered, classified, and dispatched');

                                                                                 
                                                                              


  const approvalVerifier = /isApprovalReceiptValid:\s*([^\n]*)/.exec(mainSrc);
  const detectStubbedVerifier = (src) => {
    const m = /isApprovalReceiptValid:\s*([^\n]*)/.exec(src);
    if (!m) return 'absent';
    const expr = m[1];
    if (/=>\s*(?:true|1|Boolean\(1\)|!0)\b/.test(expr)) return 'unconditional';
    if (!/durableOperatorApprovalIds\.has\(/.test(expr)) return 'not-ledger-backed';
    return 'ok';
  };
  const verdict = detectStubbedVerifier(mainSrc);
  if (verdict !== 'ok') {
    fail(`case 17: isApprovalReceiptValid is ${verdict} (${approvalVerifier ? approvalVerifier[1].trim() : 'missing'}); it must consult the durable operator-approval index`);
  } else ok('case 17: isApprovalReceiptValid is backed by the durable operator-approval index');

                                                                             
  const indexDecl = /const durableOperatorApprovalIds = new Set<string>\(\)/.test(mainSrc);
  const indexWrites = [...mainSrc.matchAll(/durableOperatorApprovalIds\.(add|delete|clear)\(/g)].map((m) => m[1]);
  if (!indexDecl) fail('case 17b: the durable operator-approval index declaration drifted');
  else if (indexWrites.length > 0 && !/appendOperatorApproval/.test(mainSrc)) {
    fail(`case 17b: the approval index is written (${indexWrites.join(',')}) without any durable appendOperatorApproval call to justify it`);
  } else ok(`case 17b: approval index is fail-closed (${indexWrites.length} writer(s), none unbacked)`);

                                                                           
  const stubbed = mainSrc.replace(/isApprovalReceiptValid:\s*[^\n]*/, 'isApprovalReceiptValid: () => true,');
  if (stubbed === mainSrc) fail('case 17c: verifier mutation anchor drifted');
  else if (detectStubbedVerifier(stubbed) !== 'unconditional') {
    fail('case 17c: a `() => true` verifier was NOT detected; case 17 proves nothing');
  } else ok('case 17c: mutant `() => true` verifier is detected => case 17 has teeth');

                                                                               
                                                                           
  const permissiveAuthority = F.createContractAuthority({
    ...makeRegistry(),
    isApprovalReceiptValid: () => true,
  });
  const forgedByStub = F.mintContract(permissiveAuthority, req([guardSource({
    provenance: { kind: 'operator_approval', approvalReceiptId: 'never-approved-anything' },
  })]), { nowMs: NOW });
  if (!forgedByStub.minted || forgedByStub.origin !== 'operator') {
    fail('case 17d: a permissive verifier did not mint an operator contract; the consequence model is wrong');
  } else ok("case 17d: a permissive verifier mints origin='operator' from an unapproved id => stubbing it is catastrophic");

                                                                              
  const toolDef = /name:\s*'verify_against_contract'[\s\S]*?required:\s*\[[^\]]*\],\s*\},\s*\},/.exec(mainSrc);
  if (!toolDef) fail('case 18: could not isolate the verify_against_contract tool definition');
  else {
    const schemaProps = [...toolDef[0].matchAll(/^\s{8}([a-z_]+):\s*\{/gm)].map((m) => m[1]);
    const allowedProps = ['source_kind', 'source_id', 'obligation_set', 'candidate', 'ttl_ms'];
    const extra = schemaProps.filter((p) => !allowedProps.includes(p));
    if (extra.length) {
      fail(`case 18: verify_against_contract accepts unexpected input properties: ${extra.join(', ')}`);
    } else ok(`case 18: tool input surface is exactly ${allowedProps.join('/')} (no contract body)`);
  }
  const dispatch = /if \(name === 'verify_against_contract'\)[\s\S]*?\n    if \(name === 'skill_list'\)/.exec(mainSrc);
  if (!dispatch) fail('case 18b: could not isolate the verify_against_contract dispatch branch');
  else {
                                                                              
                                                            
    const bodyReads = [...dispatch[0].matchAll(/input\.([a-zA-Z_]+)/g)].map((m) => m[1]);
    const allowedReads = ['source_kind', 'source_id', 'obligation_set', 'candidate', 'ttl_ms'];
    const illegalReads = [...new Set(bodyReads)].filter((k) => !allowedReads.includes(k));
    if (illegalReads.length) {
      fail(`case 18b: dispatch reads model-supplied fields beyond the named source: ${illegalReads.join(', ')}`);
    } else ok('case 18b: dispatch reads only the named source, set, candidate, and ttl');
    if (!/obligations = contractObligationsFor\(setId, provenance\)/.test(dispatch[0])) {
      fail('case 18c: obligations no longer come from the host catalog');
    } else ok('case 18c: obligations come from the host catalog, never from input');
    if (!/verifyContractSeal\(authority, minted\.contract, minted\.seal\)/.test(dispatch[0])
      || !/refusing to evaluate/.test(dispatch[0])) {
      fail('case 18d: the consumer no longer verifies the authority seal before evaluating');
    } else ok('case 18d: consumer refuses to evaluate a contract that fails its authority seal');

                                                                                
    const bodyAccepting = mainSrc.replace(
      "        candidate: { type: 'string', description: 'The exact text to evaluate against the contract.' },",
      "        candidate: { type: 'string', description: 'The exact text to evaluate against the contract.' },\n        checks: { type: 'array', description: 'model-authored checks' },",
    );
    if (bodyAccepting === mainSrc) fail('case 18e: contract-body mutation anchor drifted');
    else {
      const mutantDef = /name:\s*'verify_against_contract'[\s\S]*?required:\s*\[[^\]]*\],\s*\},\s*\},/.exec(bodyAccepting);
      const mutantProps = mutantDef ? [...mutantDef[0].matchAll(/^\s{8}([a-z_]+):\s*\{/gm)].map((m) => m[1]) : [];
      if (!mutantProps.includes('checks')) {
        fail('case 18e: a model-authored `checks` property was NOT detected; case 18 proves nothing');
      } else ok('case 18e: mutant tool schema accepting `checks` is detected => case 18 has teeth');
    }
  }

                                                                              
  const markerBlock = /const CONTRACT_SECRET_MARKERS: readonly string\[\] = \[([\s\S]*?)\];/.exec(mainSrc);
  if (!markerBlock) fail('case 19: the host secret-marker catalog is missing');
  else {
    const markers = [...markerBlock[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
    if (markers.length < 4) fail(`case 19: secret-marker catalog is suspiciously small (${markers.length})`);
    else {
                                                                           
      const noSecrets = F.mintContract(authority, req([{
        sourceId: 'src-guard',
        provenance: { kind: 'registered_guard', guardName: 'check:context-fabric' },
        obligations: markers.map((marker, index) => ({
          obligationId: `no-secret-marker-${index}`,
          required: true,
          check: { checkId: `chk-no-secret-${index}`, kind: 'substring_forbidden', value: marker },
        })),
      }]), { nowMs: NOW });
      if (!noSecrets.minted) fail(`case 19: the host no_secrets set failed to mint (${noSecrets.reason})`);
      else {
        const run = (text) => {
          const b = enc.encode(text);
          return B.evaluateContract(noSecrets.contract, {
            candidateId: 'c', providerAttemptId: 'a', provider: 'apex-host', model: 'host-evaluator',
            responseHash: B.computeResponseHash(b), terminalReceiptIds: [],
            usage: { inputTokens: 0, outputTokens: 0, transportAttempts: 0 },
          }, b, { nowMs: NOW });
        };
        const clean = run('a perfectly ordinary sentence');
        const dirty = run(`prefix ${markers[0]} suffix`);
        if (clean.status !== 'pass') fail(`case 19: a clean candidate did not pass no_secrets (${clean.status}/${clean.invalidReason})`);
        else if (dirty.status !== 'fail') fail(`case 19: a candidate carrying '${markers[0]}' did not fail no_secrets (${dirty.status})`);
        else ok(`case 19: host no_secrets catalog (${markers.length} markers) mints and discriminates through the real evaluator`);
      }
    }
  }

} catch (err) {
  fail(`unexpected error: ${err && err.stack ? err.stack : err}`);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

if (failures) {
  console.error(`\ncheck-trusted-contract-forge: ${failures} failure(s)`);
  process.exit(1);
}
console.log('check-trusted-contract-forge: OK (provenance-bound authority, non-forgeable seals, evaluator round-trip)');
