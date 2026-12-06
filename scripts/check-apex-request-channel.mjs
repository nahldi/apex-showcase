#!/usr/bin/env node
                                                                                      
                                                                                     
                                                                                       
                                                       
  
                                                                                  
                                                                              
                                                                                
                                
  
                        
                                                                              
                                                                                  
                                                                                       
                                                                                 
                                                                                         
                                                                            
                                                                                  
                                                                           
                                                                                  
                                                                                  
                                
                                                                              
                                                                            
                                                                                    
                                                                               
                                                                                  
                                                  
                                                                                         
                                
                                                                                   
                                                                               
                                                                                      

import { build } from 'esbuild';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let failures = 0;
const fail = (m) => { console.error('FAIL:', m); failures++; };
const ok = (m) => console.log('  ok:', m);
const expect = (cond, m) => { cond ? ok(m) : fail(m); };

const tmp = mkdtempSync(join(tmpdir(), 'apex-request-'));
const entry = join(root, 'electron', 'tools', 'apexRequest.ts');

                                                                   
async function bundleAndImport(sourcePath, tag) {
  const outfile = join(tmp, `apexRequest.${tag}.mjs`);
  await build({
    entryPoints: [sourcePath],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'silent',
    external: ['electron'],
  });
  return import(`${pathToFileURL(outfile).href}?t=${Date.now()}`);
}

const readLines = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter((l) => l.trim()) : []);

try {
  if (!existsSync(entry)) throw new Error('electron/tools/apexRequest.ts does not exist - the module under guard is missing');

  const M = await bundleAndImport(entry, 'real');
  const {
    apexRequestsPath, fileApexRequest, listApexRequests, resolveApexRequest,
    isApexDevWorkspace, redactRequestText, apexRequestGateReason, APEX_REQUEST_TOOL_DEF,
  } = M;

  for (const [n, v] of Object.entries({
    apexRequestsPath, fileApexRequest, listApexRequests, resolveApexRequest,
    isApexDevWorkspace, redactRequestText, apexRequestGateReason,
  })) expect(typeof v === 'function', `AR-00 exports ${n}()`);
  expect(APEX_REQUEST_TOOL_DEF && typeof APEX_REQUEST_TOOL_DEF === 'object', 'AR-00 exports APEX_REQUEST_TOOL_DEF');
  if (typeof fileApexRequest !== 'function') throw new Error('core exports missing - cannot continue');

                                                                                
               
                                                                                
  const UD = join(tmp, 'userData');
  mkdirSync(UD, { recursive: true });
  const LOG = apexRequestsPath(UD);
  expect(LOG === join(UD, 'apex-requests.jsonl'), `AR-01 apexRequestsPath -> <userData>/apex-requests.jsonl (got ${LOG})`);

                                                                                
                                                           
                                                                                
  expect(!existsSync(LOG), 'AR-02 log does not exist before the first filing');
  const filed = fileApexRequest(UD, {
    kind: 'bug', title: 'browser_eval crashes on about:blank', detail: 'repro: open about:blank then eval 1+1',
    severity: 'high', workspace: 'C:/some/other/workspace', sessionId: 'sess-abc', appVersion: '6.0.2',
  });
  expect(filed && filed.ok === true && typeof filed.id === 'string' && filed.id.length > 0,
    `AR-02 fileApexRequest -> { ok:true, id } (got ${JSON.stringify(filed)})`);
  expect(existsSync(LOG), 'AR-02 filing creates the JSONL log');
  expect(readLines(LOG).length === 1, `AR-02 exactly ONE line appended (got ${readLines(LOG).length})`);

  const listed = listApexRequests(UD);
  expect(Array.isArray(listed) && listed.length === 1, `AR-02 listApexRequests returns 1 entry (got ${listed && listed.length})`);
  const e0 = listed[0] || {};
  expect(e0.id === filed.id, 'AR-02 the returned id is findable in the list');
  expect(e0.kind === 'bug' && e0.severity === 'high' && e0.status === 'open', 'AR-02 entry carries kind/severity and defaults status=open');
  expect(e0.workspace === 'C:/some/other/workspace' && e0.sessionId === 'sess-abc' && e0.appVersion === '6.0.2',
    'AR-02 entry carries workspace/sessionId/appVersion provenance');
  expect(typeof e0.ts === 'string' && !Number.isNaN(Date.parse(e0.ts)), 'AR-02 entry ts is an ISO timestamp');

                                        
  const noTitle = fileApexRequest(UD, { title: '   ' });
  expect(noTitle && noTitle.ok === false && typeof noTitle.error === 'string', 'AR-02 empty title -> { ok:false, error }');
  expect(readLines(LOG).length === 1, 'AR-02 a rejected filing writes nothing');

                                                                                
                                                                     
                                                                                
  const rawBefore = readFileSync(LOG, 'utf8');
  const firstLine = rawBefore.split('\n').filter((l) => l.trim())[0];
  const res = resolveApexRequest(UD, filed.id, 'resolved', 'fixed in v6.0.3');
  expect(res && res.ok === true, `AR-03 resolveApexRequest -> { ok:true } (got ${JSON.stringify(res)})`);
  const rawAfter = readFileSync(LOG, 'utf8');
  expect(rawAfter.includes(firstLine), 'AR-03 the ORIGINAL request line is still byte-present (append-only)');
  expect(readLines(LOG).length === 2, `AR-03 resolve appended one status record (lines=${readLines(LOG).length})`);
  const afterFold = listApexRequests(UD);
  expect(afterFold.length === 1, 'AR-03 the fold still reports ONE logical request');
  expect(afterFold[0].status === 'resolved', `AR-03 fold reports the superseding status (got ${afterFold[0].status})`);
  expect(String(afterFold[0].note || '').includes('fixed in v6.0.3'), 'AR-03 fold carries the resolution note');
  expect(afterFold[0].id === filed.id && afterFold[0].title === 'browser_eval crashes on about:blank',
    'AR-03 the status record did not clobber the original fields');

  const badResolve = resolveApexRequest(UD, 'no-such-id', 'rejected');
  expect(badResolve && badResolve.ok === false && typeof badResolve.error === 'string', 'AR-03 resolving an unknown id -> { ok:false, error }');

                                                                                
                                                           
                                                                                
  const SECRETS = {
    bearer: 'Authorization: Bearer abc123DEADBEEFabc123DEADBEEFabc123',
    openai: 'sk-liveKeyExampleAAAABBBBCCCCDDDDEEEEFFFF1234',
    vcp: 'vcp_liveVercelStyleTokenAAAABBBBCCCCDDDD1234',
    github: 'ghp_AAAABBBBCCCCDDDDEEEEFFFF0000111122223333',
    slack: 'xoxb-11112222333-44445555666-AbCdEfGhIjKlMnOpQrStUvWx',
    aws: 'AKIAIOSFODNN7EXAMPLE',
    assign: 'password=hunter2SuperSecretValue',
    keyish: 'api_key: 9f8e7d6c5b4a39281706f5e4d3c2b1a09f8e7d6c5b4a3928',
  };
  const secretDetail = Object.values(SECRETS).join(' | ');

  const direct = redactRequestText(secretDetail);
  expect(typeof direct === 'string', 'AR-04 redactRequestText returns a string');
  expect(/\[redacted:/.test(direct), 'AR-04 redactRequestText emits [redacted:<label>] markers');

  const UD2 = join(tmp, 'userData-redact');
  mkdirSync(UD2, { recursive: true });
  const secretFiled = fileApexRequest(UD2, {
    kind: 'access', title: `creds leaked in title too: ${SECRETS.openai}`, detail: secretDetail,
    severity: 'high', workspace: 'C:/ws', sessionId: 's1', appVersion: '6.0.2',
  });
  expect(secretFiled && secretFiled.ok === true, 'AR-04 a filing containing secrets is accepted (redacted, not rejected)');
  const rawSecretFile = readFileSync(apexRequestsPath(UD2), 'utf8');
  for (const [label, secret] of Object.entries(SECRETS)) {
                                                     
    const needle = secret.split(/[:=]\s*/).pop().trim();
    expect(!rawSecretFile.includes(needle), `AR-04 raw ${label} secret is NOT present on disk`);
  }
  const redactedEntry = listApexRequests(UD2)[0] || {};
  expect(/\[redacted:/.test(String(redactedEntry.detail)), 'AR-04 the stored detail carries redaction markers');
  expect(/\[redacted:/.test(String(redactedEntry.title)), 'AR-04 titles are redacted too');
  expect(String(redactedEntry.detail).includes('|'), 'AR-04 redaction is surgical - benign surrounding text survives');

                                                                                
                                                                        
                                                                                
  const UD3 = join(tmp, 'userData-caps');
  mkdirSync(UD3, { recursive: true });
  const bigTitle = 'T'.repeat(500);
  const bigDetail = 'D'.repeat(12000);
  const capped = fileApexRequest(UD3, { kind: 'other', title: bigTitle, detail: bigDetail, workspace: 'C:/ws', sessionId: 's', appVersion: '6.0.2' });
  expect(capped && capped.ok === true, 'AR-05 an oversized filing is ACCEPTED (truncated, not rejected)');
  const cappedEntry = listApexRequests(UD3)[0] || {};
  expect(String(cappedEntry.title).length <= 200, `AR-05 title capped at 200 (got ${String(cappedEntry.title).length})`);
  expect(String(cappedEntry.detail).length <= 4000, `AR-05 detail capped at 4000 (got ${String(cappedEntry.detail).length})`);
  expect(/truncat/i.test(String(cappedEntry.detail)), 'AR-05 truncation is DISCLOSED with a marker in the detail');
  const capLine = readLines(apexRequestsPath(UD3))[0] || '';
  expect(Buffer.byteLength(capLine, 'utf8') <= 16 * 1024, `AR-05 single line <= 16KB (got ${Buffer.byteLength(capLine, 'utf8')})`);

  const UD4 = join(tmp, 'userData-evict');
  mkdirSync(UD4, { recursive: true });
  let firstId = null;
  for (let i = 0; i < 2000; i++) {
    const r = fileApexRequest(UD4, { kind: 'other', title: `entry ${i}`, detail: 'x', workspace: 'w', sessionId: 's', appVersion: '6.0.2' });
    if (i === 0) firstId = r.id;
  }
  const evictLog = apexRequestsPath(UD4);
  expect(readLines(evictLog).length === 2000, `AR-05 file holds 2000 lines at the cap (got ${readLines(evictLog).length})`);
  expect(readFileSync(evictLog, 'utf8').includes(firstId), 'AR-05 the oldest entry is still present AT the cap');
  const lastFiled = fileApexRequest(UD4, { kind: 'other', title: 'entry 2000', detail: 'x', workspace: 'w', sessionId: 's', appVersion: '6.0.2' });
  expect(lastFiled && lastFiled.ok === true, 'AR-05 the 2001st filing is accepted');
  const afterEvict = readFileSync(evictLog, 'utf8');
  expect(readLines(evictLog).length <= 2000, `AR-05 file stays capped at 2000 lines (got ${readLines(evictLog).length})`);
  expect(!afterEvict.includes(firstId), 'AR-05 the OLDEST entry was evicted first');
  expect(afterEvict.includes(lastFiled.id), 'AR-05 the newest entry survived the eviction');

                                                                                
                                 
                                                                                
  const UD5 = join(tmp, 'userData-corrupt');
  mkdirSync(UD5, { recursive: true });
  const goodA = fileApexRequest(UD5, { kind: 'tool', title: 'need a pdf_extract tool', detail: 'a', workspace: 'w', sessionId: 's', appVersion: '6.0.2' });
  appendFileSync(apexRequestsPath(UD5), '{not json at all\n\n[]\n{"t":"req"}\n', 'utf8');
  const goodB = fileApexRequest(UD5, { kind: 'capability', title: 'want workspace-scoped cron', detail: 'b', workspace: 'w', sessionId: 's', appVersion: '6.0.2' });
  let corruptOut = null;
  try { corruptOut = listApexRequests(UD5); } catch (err) { fail(`AR-06 listApexRequests threw on a corrupt line: ${err && err.message}`); }
  expect(Array.isArray(corruptOut) && corruptOut.length === 2, `AR-06 corrupt lines skipped, both good entries survive (got ${corruptOut && corruptOut.length})`);
  expect(corruptOut && corruptOut[0].id === goodB.id, 'AR-06/AR-09 newest-first ordering');
  expect(corruptOut && corruptOut.some((e) => e.id === goodA.id), 'AR-06 the earlier good entry is still readable');

                                                                                
                           
                                                                                
  expect(listApexRequests(UD5, { kind: 'tool' }).length === 1, 'AR-09 kind filter');
  expect(listApexRequests(UD5, { status: 'open' }).length === 2, 'AR-09 status filter');
  resolveApexRequest(UD5, goodA.id, 'rejected', 'out of scope');
  expect(listApexRequests(UD5, { status: 'open' }).length === 1, 'AR-09 a resolved entry drops out of the open filter');
  expect(listApexRequests(UD5, { status: 'rejected' }).length === 1, 'AR-09 rejected filter finds the folded entry');
  expect(listApexRequests(UD5, { limit: 1 }).length === 1, 'AR-09 explicit limit honored');
  expect(listApexRequests(UD4).length === 50, `AR-09 default limit is 50 (got ${listApexRequests(UD4).length})`);
  expect(listApexRequests(UD4, { limit: 9999 }).length === 200, `AR-09 hard cap is 200 (got ${listApexRequests(UD4, { limit: 9999 }).length})`);

                                                                                
                                                                             
                                                                                
  expect(isApexDevWorkspace(root) === true, 'AR-08 true for the exact operator-bound repo root');
  expect(isApexDevWorkspace(tmp) === false, 'AR-08 false for a bare temp dir');

  const onlyPkg = join(tmp, 'only-pkg');
  mkdirSync(onlyPkg, { recursive: true });
  writeFileSync(join(onlyPkg, 'package.json'), JSON.stringify({ name: 'apex' }), 'utf8');
  expect(isApexDevWorkspace(onlyPkg) === false, 'AR-08 false with package.json name only (no electron/main.ts)');

  const onlyMain = join(tmp, 'only-main');
  mkdirSync(join(onlyMain, 'electron'), { recursive: true });
  writeFileSync(join(onlyMain, 'electron', 'main.ts'), '// stub', 'utf8');
  writeFileSync(join(onlyMain, 'package.json'), JSON.stringify({ name: 'not-apex' }), 'utf8');
  expect(isApexDevWorkspace(onlyMain) === false, 'AR-08 false with electron/main.ts but a foreign package name');

  const both = join(tmp, 'both');
  mkdirSync(join(both, 'electron'), { recursive: true });
  writeFileSync(join(both, 'electron', 'main.ts'), '// stub', 'utf8');
  writeFileSync(join(both, 'package.json'), JSON.stringify({ name: 'apex' }), 'utf8');
  expect(isApexDevWorkspace(both) === false, 'AR-08 copied structural markers cannot grant Apex-dev authority');
  expect(isApexDevWorkspace('') === false && isApexDevWorkspace(null) === false, 'AR-08 empty/null dir is false, never throws');

                                                                                
               
                                                                                
  expect(apexRequestGateReason('file', tmp) === null, 'AR-07 file is allowed in ANY workspace');
  expect(apexRequestGateReason('file', root) === null, 'AR-07 file is allowed in the dev workspace too');
  expect(apexRequestGateReason('file', '') === null, 'AR-07 file is allowed even with no workspace dir');
  const listGate = apexRequestGateReason('list', tmp);
  expect(typeof listGate === 'string' && listGate.length > 0, `AR-07 list is REFUSED outside the dev workspace (got ${JSON.stringify(listGate)})`);
  const resolveGate = apexRequestGateReason('resolve', tmp);
  expect(typeof resolveGate === 'string' && resolveGate.length > 0, 'AR-07 resolve is REFUSED outside the dev workspace');
  expect(apexRequestGateReason('list', root) === null, 'AR-07 list is allowed inside THIS repo (the dev workspace)');
  expect(apexRequestGateReason('resolve', root) === null, 'AR-07 resolve is allowed inside THIS repo');
  expect(typeof apexRequestGateReason('nonsense', root) === 'string', 'AR-07 an unknown action is refused');

                                                                                
                      
                                                                                
  {
    const def = APEX_REQUEST_TOOL_DEF || {};
    const schema = def.input_schema || def.parameters || {};
    const props = schema.properties || {};
    expect(def.name === 'apex_request', `AR-10 tool name is apex_request (got ${def.name})`);
    expect(typeof def.description === 'string' && def.description.length > 40, 'AR-10 tool has a real description');
    expect(/dev(elopment)?\s+workspace/i.test(def.description) && /\blist\b/i.test(def.description) && /\bresolve\b/i.test(def.description),
      'AR-10 description states list/resolve are dev-workspace-only');
    expect(/any workspace/i.test(def.description) && /\bfile\b/i.test(def.description), 'AR-10 description states any workspace may file');
    expect(schema.type === 'object', 'AR-10 input_schema is an object schema');
    for (const p of ['action', 'kind', 'title', 'detail', 'severity', 'id', 'status', 'note', 'limit']) {
      expect(!!props[p], `AR-10 schema exposes ${p}`);
    }
    const actions = props.action && props.action.enum;
    expect(Array.isArray(actions) && ['file', 'list', 'resolve'].every((a) => actions.includes(a)),
      `AR-10 action enum is file|list|resolve (got ${JSON.stringify(actions)})`);
    expect(Array.isArray(props.kind && props.kind.enum) && ['bug', 'capability', 'tool', 'access', 'other'].every((k) => props.kind.enum.includes(k)),
      'AR-10 kind enum matches ApexRequestKind');
    expect(Array.isArray(props.status && props.status.enum) && ['resolved', 'rejected'].every((s) => props.status.enum.includes(s)),
      'AR-10 status enum covers resolved|rejected');
  }

                                                                                
                                                                               
                                                                                
  {
    const src = readFileSync(entry, 'utf8');

    const mutants = [
      {
        name: 'neutered redaction',
        mutate: (s) => s.replace(
          /export function redactRequestText\(s: string\): string \{/,
          'export function redactRequestText(s: string): string {\n  if (String(s).length >= 0) return String(s ?? \'\'); // MUTANT',
        ),
                                                         
        check: async (mod) => {
          const dir = mkdtempSync(join(tmp, 'mutant-redact-'));
          mod.fileApexRequest(dir, { kind: 'bug', title: 't', detail: SECRETS.openai, workspace: 'w', sessionId: 's', appVersion: '6.0.2' });
          const raw = readFileSync(mod.apexRequestsPath(dir), 'utf8');
          return !raw.includes(SECRETS.openai);                                             
        },
      },
      {
        name: 'neutered gate',
        mutate: (s) => s.replace(
          /export function apexRequestGateReason\(action: string, workspaceDir: string\): string \| null \{/,
          'export function apexRequestGateReason(action: string, workspaceDir: string): string | null {\n  if (String(action).length >= 0) return null; // MUTANT',
        ),
        check: async (mod) => {
          const r = mod.apexRequestGateReason('list', tmp);
          return typeof r === 'string' && r.length > 0;                                                
        },
      },
    ];

    for (const m of mutants) {
      const mutated = m.mutate(src);
      if (mutated === src) { fail(`AR-M ${m.name}: mutation was a NO-OP (anchor not found) - the mutation test proves nothing`); continue; }
      const mutantFile = join(tmp, `mutant-${m.name.replace(/\W+/g, '-')}.ts`);
      writeFileSync(mutantFile, mutated, 'utf8');
      let stillPasses = true;
      try {
        const mod = await bundleAndImport(mutantFile, `mutant-${m.name.replace(/\W+/g, '-')}`);
        stillPasses = await m.check(mod);
      } catch (err) {
        stillPasses = false;                                                     
      }
      expect(stillPasses === false, `AR-M ${m.name} is DETECTED by this guard's assertions`);
    }
  }

} catch (err) {
  fail(`guard crashed: ${err && err.stack ? err.stack : err}`);
} finally {
  try { rmSync(tmp, { recursive: true, force: true }); } catch {}
}

if (failures) { console.error(`\ncheck:apex-request-channel ${failures} FAILURE(S)`); process.exit(1); }
console.log('\ncheck:apex-request-channel OK');
