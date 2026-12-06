#!/usr/bin/env node
                                                                            
  
                                                     
                                                                                            
                              
                                                                       
                                                                                 
                                                                              
                                                                              
                                                                           
                            
  
                                                                                
                                                        

import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ledgerPath = join(root, 'ROADMAP-DONE.md');
const publisherPath = join(root, 'scripts', 'publish-update.mjs');
const ledger = readFileSync(ledgerPath, 'utf8').replace(/\r\n/g, '\n');
const publisher = readFileSync(publisherPath, 'utf8').replace(/\r\n/g, '\n');

let failures = 0;
const ok = (m) => console.log('  ok:', m);
const expect = (cond, pass, fail) => {
  if (cond) ok(pass);
  else { console.error('FAIL:', fail || pass); failures++; }
};

                                                                               
const entries = [];
const headingRe = /^## v(\d+\.\d+\.\d+)[^\n]*$/gm;
let match;
const starts = [];
while ((match = headingRe.exec(ledger)) !== null) starts.push({ version: match[1], index: match.index });
for (let i = 0; i < starts.length; i += 1) {
  const end = i + 1 < starts.length ? starts[i + 1].index : ledger.length;
  entries.push({ version: starts[i].version, body: ledger.slice(starts[i].index, end) });
}
expect(entries.length > 0, `ledger parsed (${entries.length} entries)`, 'no ledger entries parsed; this guard is aimed at nothing');

const contradictory = entries.filter((e) =>
  /^- Status: verified, pending publish\./m.test(e.body)
  && /^- Release evidence: published from release commit/m.test(e.body));
expect(contradictory.length === 0,
  'no entry claims both published and pending',
  `these entries assert BOTH "pending publish" and a published receipt: ${contradictory.map((e) => `v${e.version}`).join(', ')}`);

                                                    
const publishedWithoutStatus = entries.filter((e) =>
  /^- Release evidence: published from release commit/m.test(e.body)
  && !/^- Status: PUBLISHED\./m.test(e.body)
  && /^- Status:/m.test(e.body));
expect(publishedWithoutStatus.length === 0,
  'every entry with a published receipt reports a published status',
  `published entries whose status was not finalized: ${publishedWithoutStatus.map((e) => `v${e.version}`).join(', ')}`);

                                                                                
                                                                              
                                                                            
                                                                            
                                                                                 
                                                                                 
                                    
{
  const rewrite = /\/\^- Status: \(\?:verified, pending publish\|PENDING PUBLICATION\)\\\.\[\^\\n\]\*\$\/m/;
  expect(rewrite.test(publisher),
    'publisher rewrites every pending status wording when it records the receipt',
    'publisher does not cover all pending status wordings, so a shipped entry can still claim it did not ship');
  for (const wording of ['verified, pending publish', 'PENDING PUBLICATION']) {
    expect(publisher.includes(wording),
      `publisher recognises the "${wording}" pre-publication wording`,
      `publisher no longer recognises "${wording}"; entries using it would ship still claiming they had not`);
  }
}
expect(/- Status: PUBLISHED\./.test(publisher),
  'publisher writes an explicit published status');
{
                                                                             
                                                                        
  const receiptAt = publisher.indexOf('const receipt = `- Release evidence: published from release commit');
  const rewriteAt = publisher.indexOf('- Status: PUBLISHED.');
  expect(receiptAt >= 0 && rewriteAt >= 0 && Math.abs(rewriteAt - receiptAt) < 2000,
    'the status rewrite sits alongside the receipt it pairs with',
    'the status rewrite drifted away from the receipt write; they can now diverge');
}

                                                                                
const validate = (text) => {
  const found = [];
  const re = /^## v(\d+\.\d+\.\d+)[^\n]*$/gm;
  const idx = [];
  let m2;
  while ((m2 = re.exec(text)) !== null) idx.push({ v: m2[1], i: m2.index });
  for (let i = 0; i < idx.length; i += 1) {
    const body = text.slice(idx[i].i, i + 1 < idx.length ? idx[i + 1].i : text.length);
    if (/^- Status: verified, pending publish\./m.test(body)
      && /^- Release evidence: published from release commit/m.test(body)) found.push(idx[i].v);
  }
  if (found.length) throw new Error(`contradictory: ${found.join(',')}`);
};
{
                                                                         
  const firstPublished = entries.find((e) => /^- Release evidence: published/m.test(e.body)
    && /^- Status: PUBLISHED\./m.test(e.body));
  expect(!!firstPublished, 'a finalized published entry exists to mutate');
  if (firstPublished) {
    const mutated = ledger.replace(
      firstPublished.body,
      firstPublished.body.replace(/^- Status: PUBLISHED\.[^\n]*$/m,
        `- Status: verified, pending publish. This entry does not claim v${firstPublished.version} has been published.`),
    );
    let rejected = false;
    try { validate(mutated); } catch { rejected = true; }
    expect(rejected, 'mutation tooth bites: published entry re-claims it is pending',
      'mutation tooth did NOT bite; the contradiction check is not actually checking');
  }
}

if (failures) {
  console.error(`check-ledger-publish-status: ${failures} failure(s)`);
  process.exit(1);
}
console.log(`check-ledger-publish-status: PASS (${entries.length} entries; ${relative(root, ledgerPath)})`);
