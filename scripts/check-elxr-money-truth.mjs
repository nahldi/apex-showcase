import { build } from 'esbuild';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const fail = (message) => { throw new Error('check-elxr-money-truth: FAIL - ' + message); };
const check = (condition, message) => { if (!condition) fail(message); };
const parse = async (promise) => JSON.parse(await promise);

async function bundle(entry, outfile) {
  await build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    logLevel: 'silent',
  });
  return import(pathToFileURL(outfile).href + '?v=' + Date.now());
}

async function insert(store, ctx, table, data) {
  const result = await parse(store.runElxrStoreTool('elxr_db', { action: 'insert', table, data }, ctx));
  check(result.ok === true, `failed to insert ${table}: ${result.error || result.summary}`);
  return result.data.row;
}

async function main() {
  const storeSource = await readFile('electron/tools/elxrStore.ts', 'utf8');
  const paymentsSource = await readFile('electron/tools/elxrPayments.ts', 'utf8');
  check(storeSource.includes('export function elxrResolveLedgerStage'), 'shared stage resolver is missing');
  check(storeSource.includes('export function elxrLandedCashSummary'), 'shared landed cash summary is missing');
  check(storeSource.includes('export function elxrNextLedgerSequence'), 'shared ledger sequence allocator is missing');
  check(!paymentsSource.includes('const STAGE_ORDER'), 'payments must not keep a second stage-order implementation');
  check(paymentsSource.includes('elxrLandedCashSummary(db.payouts)'), 'landed_feed/reconcile must use the shared cash summary');
  check(paymentsSource.includes('elxrNextLedgerSequence(fresh.payouts, sub.id)'), 'record_receipt must allocate its sequence inside the DB lock');

  const root = await mkdtemp(path.join(os.tmpdir(), 'apex-elxr-money-truth-'));
  try {
    const built = path.join(root, 'built');
    await mkdir(built);
    const store = await bundle('electron/tools/elxrStore.ts', path.join(built, 'store.mjs'));
    const payments = await bundle('electron/tools/elxrPayments.ts', path.join(built, 'payments.mjs'));

                                                                                 
    const tiedRows = [
      { id: 'z-agreed', created: '2026-07-01T00:00:00.000Z', updated: '2026-07-01T00:00:00.000Z', ts: '2026-07-01T00:00:00.000Z', ledger_sequence: 1, stage: 'agreed' },
      { id: 'a-rejected', created: '2026-07-01T00:00:00.000Z', updated: '2026-07-01T00:00:00.000Z', ts: '2026-07-01T00:00:00.000Z', ledger_sequence: 2, stage: 'rejected' },
    ];
    check(store.elxrResolveLedgerStage(tiedRows).stage === 'rejected', 'sequence tie did not resolve deterministically');
    check(store.elxrResolveLedgerStage([...tiedRows].reverse()).stage === 'rejected', 'tie resolution depended on source order');
    check(store.elxrResolveLedgerStage([
      tiedRows[1],
      { id: '0-landed', created: tiedRows[0].created, updated: tiedRows[0].updated, ts: tiedRows[0].ts, stage: 'landed', amount_usd: 25 },
    ]).stage === 'landed', 'landed was not terminal across a timestamp tie');
    const revisionIdentity = store.elxrBuildReceiptIdentity('revision-sub', 'explicit', 'receipt-1');
    const canonicalRevision = store.elxrLandedCashSummary([
      { id: 'old', created: '2026-07-01T00:00:00.000Z', updated: '2026-07-01T00:00:00.000Z', ts: '2026-07-01T00:00:00.000Z', submission_id: 'revision-sub', stage: 'landed', amount_usd: 100, receipt_identity: revisionIdentity },
      { id: 'new', created: '2026-07-02T00:00:00.000Z', updated: '2026-07-02T00:00:00.000Z', ts: '2026-07-02T00:00:00.000Z', submission_id: 'revision-sub', stage: 'landed', amount_usd: 125, receipt_identity: revisionIdentity },
    ]);
    check(canonicalRevision.rows.length === 1 && canonicalRevision.totalUsd === 125, 'historical receipt revisions were double-counted');

                                                                          
    const rejectedWs = path.join(root, 'later-rejection');
    await mkdir(rejectedWs);
    const rejectedCtx = { workspaceDir: rejectedWs };
    const rejectedSub = await insert(store, rejectedCtx, 'submissions', { status: 'agreed' });
    check((await parse(store.runElxrStoreTool('elxr_ledger', {
      action: 'record', submission_id: rejectedSub.id, stage: 'agreed', amount_usd: 400,
    }, rejectedCtx))).ok === true, 'failed to record agreed stage');
    check((await parse(store.runElxrStoreTool('elxr_ledger', {
      action: 'record', submission_id: rejectedSub.id, stage: 'rejected',
    }, rejectedCtx))).ok === true, 'failed to record later rejection');
    const rejectedLedger = await parse(store.runElxrStoreTool('elxr_ledger', {
      action: 'reconcile', submission_id: rejectedSub.id,
    }, rejectedCtx));
    check(rejectedLedger.data.entries[0].latest_stage === 'rejected', 'ledger ignored the later rejection');
    check(rejectedLedger.data.entries[0].classification === 'rejected', 'ledger misclassified the later rejection');
    check(rejectedLedger.data.projected_total_usd === 0, 'rejected projection still counted');
    const rejectedPayments = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'reconcile' }, rejectedCtx));
    check(rejectedPayments.data.projected_total_usd === 0, 'payments ignored the later rejection');
    check(rejectedPayments.data.still_owed_count === 0, 'payments kept a rejected submission still owed');
    const rejectedAnalytics = await parse(store.runElxrStoreTool('elxr_analytics', {}, rejectedCtx));
    check(rejectedAnalytics.data.projected_pipeline_usd === 0, 'analytics ignored the later rejection');
    check(rejectedAnalytics.data.dud_rate === 1, 'analytics did not classify the later rejection as the outcome');

                                                                       
    const terminalWs = path.join(root, 'landed-terminal');
    await mkdir(terminalWs);
    const terminalCtx = { workspaceDir: terminalWs };
    const terminalSub = await insert(store, terminalCtx, 'submissions', { status: 'paid' });
    await insert(store, terminalCtx, 'payouts', {
      submission_id: terminalSub.id,
      stage: 'landed',
      amount_usd: 90,
      ts: '2026-07-01T00:00:00.000Z',
    });
    await insert(store, terminalCtx, 'payouts', {
      submission_id: terminalSub.id,
      stage: 'rejected',
      ts: '2026-07-03T00:00:00.000Z',
    });
    const terminalLedger = await parse(store.runElxrStoreTool('elxr_ledger', {
      action: 'reconcile', submission_id: terminalSub.id,
    }, terminalCtx));
    check(terminalLedger.data.entries[0].latest_stage === 'landed', 'later rejection downgraded landed cash');
    check(terminalLedger.data.landed_total_usd === 90, 'terminal landed amount changed');
    const terminalPayments = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'reconcile' }, terminalCtx));
    check(terminalPayments.data.landed_total_usd === 90, 'payments did not preserve terminal landed cash');
    const terminalAnalytics = await parse(store.runElxrStoreTool('elxr_analytics', {}, terminalCtx));
    check(terminalAnalytics.data.landed_total_usd === 90, 'analytics did not preserve terminal landed cash');
    check(terminalAnalytics.data.dud_rate === 0, 'analytics let a stale rejection override landed cash');

                                                                             
                                                                               
    const transactionWs = path.join(root, 'transaction-precedence');
    await mkdir(transactionWs);
    const transactionCtx = { workspaceDir: transactionWs };
    const transactionSub = await insert(store, transactionCtx, 'submissions', { status: 'agreed' });
    check((await parse(store.runElxrStoreTool('elxr_ledger', {
      action: 'record', submission_id: transactionSub.id, stage: 'agreed', amount_usd: 50,
    }, transactionCtx))).ok === true, 'mixed-path agreed stage failed');
    const payA = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt',
      submission_id: transactionSub.id,
      text: 'Report #12345 payment id PAY-A paid $25.00 on 2026-07-05',
    }, transactionCtx));
    const payB = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt',
      submission_id: transactionSub.id,
      text: 'Report #12345 payment id PAY-B paid $25.00 on 2026-07-05',
    }, transactionCtx));
    check(payA.ok === true && payB.ok === true, 'distinct labeled transaction installments did not both record');
    check(payA.data.parsed.reference === 'PAY-A' && payB.data.parsed.reference === 'PAY-B', 'report reference beat the labeled transaction id');
    check(payA.data.parsed.reference_kind === 'transaction_labeled', 'labeled transaction reference was misclassified');
    check(payA.data.parsed.submission_reference === '12345', 'report reference was not retained separately for submission linking');
    check(payA.data.receipt_identity !== payB.data.receipt_identity, 'distinct transaction ids collapsed to one receipt identity');
    const mixedList = await parse(store.runElxrStoreTool('elxr_ledger', {
      action: 'list', submission_id: transactionSub.id,
    }, transactionCtx));
    check(JSON.stringify(mixedList.data.stage_progression) === JSON.stringify(['agreed', 'landed', 'landed']), 'mixed-path stage progression is not commit ordered');
    check(JSON.stringify(mixedList.data.entries.map((row) => row.ledger_sequence)) === JSON.stringify([1, 2, 3]), 'mixed-path writers did not share one ledger sequence');
    const transactionFeed = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'landed_feed' }, transactionCtx));
    const transactionPayments = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'reconcile' }, transactionCtx));
    const transactionLedger = await parse(store.runElxrStoreTool('elxr_ledger', { action: 'reconcile' }, transactionCtx));
    const transactionAnalytics = await parse(store.runElxrStoreTool('elxr_analytics', {}, transactionCtx));
    check([
      transactionFeed.data.total_landed_usd,
      transactionPayments.data.landed_total_usd,
      transactionLedger.data.landed_total_usd,
      transactionAnalytics.data.landed_total_usd,
    ].every((total) => total === 50), 'transaction installments disagree across shared cash surfaces');

                                                                                
                                                                                
    const reportWs = path.join(root, 'report-reference-dates');
    await mkdir(reportWs);
    const reportCtx = { workspaceDir: reportWs };
    const reportSub = await insert(store, reportCtx, 'submissions', { status: 'agreed' });
    const reportDayOne = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: reportSub.id, text: 'Report #7788 payout completed $15.00 on 2026-07-06',
    }, reportCtx));
    const reportDayTwo = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: reportSub.id, text: 'Report #7788 payout completed $15.00 on 2026-07-07',
    }, reportCtx));
    check(reportDayOne.data.parsed.reference_kind === 'hash_id', 'report hash was classified as a transaction id');
    check(reportDayOne.data.receipt_identity_source === 'reference', 'report hash did not use the non-transaction identity path');
    check(reportDayOne.data.receipt_identity !== reportDayTwo.data.receipt_identity, 'dated report installments collapsed together');
    const reportFeed = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'landed_feed' }, reportCtx));
    check(reportFeed.data.total_landed_usd === 30 && reportFeed.data.landed_row_count === 2, 'dated report installments did not both count');

                                                                            
    const caseWs = path.join(root, 'explicit-case');
    await mkdir(caseWs);
    const caseCtx = { workspaceDir: caseWs };
    const caseSub = await insert(store, caseCtx, 'submissions', { status: 'agreed' });
    const caseUpper = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: caseSub.id, receipt_id: '  Txn-AbC  ', text: 'Provider payout $11.00 on 2026-07-08',
    }, caseCtx));
    const caseLower = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: caseSub.id, receipt_id: 'Txn-aBc', text: 'Provider payout $11.00 on 2026-07-08',
    }, caseCtx));
    check(caseUpper.ok === true && caseLower.ok === true, 'case-distinct explicit provider ids did not both record');
    check(caseUpper.data.receipt_identity !== caseLower.data.receipt_identity, 'explicit receipt ids were lowercased or case-collapsed');
    const caseFeed = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'landed_feed' }, caseCtx));
    check(caseFeed.data.total_landed_usd === 22 && caseFeed.data.landed_row_count === 2, 'case-distinct installments did not both count');

    const parsedCaseWs = path.join(root, 'parsed-explicit-case');
    await mkdir(parsedCaseWs);
    const parsedCaseCtx = { workspaceDir: parsedCaseWs };
    const parsedCaseSub = await insert(store, parsedCaseCtx, 'submissions', { status: 'agreed' });
    const parsedCaseText = 'Transaction id Txn-AbC paid $7.00 on 2026-07-08';
    check((await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: parsedCaseSub.id, text: parsedCaseText,
    }, parsedCaseCtx))).ok === true, 'parsed case-sensitive transaction did not record');
    check((await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: parsedCaseSub.id, receipt_id: 'Txn-aBc', text: parsedCaseText,
    }, parsedCaseCtx))).ok === true, 'case-distinct explicit id was incorrectly promoted into parsed transaction');
    const parsedCaseFeed = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'landed_feed' }, parsedCaseCtx));
    check(parsedCaseFeed.data.total_landed_usd === 14 && parsedCaseFeed.data.landed_row_count === 2, 'case-distinct parsed/explicit transactions were merged');

    const explicitWinsWs = path.join(root, 'explicit-wins-evidence');
    await mkdir(explicitWinsWs);
    const explicitWinsCtx = { workspaceDir: explicitWinsWs };
    const explicitWinsSub = await insert(store, explicitWinsCtx, 'submissions', { status: 'agreed' });
    const explicitWinsInput = {
      action: 'record_receipt',
      submission_id: explicitWinsSub.id,
      receipt_id: 'EXPLICIT-1',
      text: 'Transaction id TEXT-1 paid $9.00 on 2026-07-08',
    };
    check((await parse(payments.runElxrPaymentsTool('elxr_payments', explicitWinsInput, explicitWinsCtx))).ok === true, 'explicit-id receipt did not record');
    const explicitWinsDuplicate = await parse(payments.runElxrPaymentsTool('elxr_payments', explicitWinsInput, explicitWinsCtx));
    check(explicitWinsDuplicate.ok === false && explicitWinsDuplicate.data.duplicate === true, 'parsed evidence overrode the explicit receipt id');
    const explicitWinsFeed = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'landed_feed' }, explicitWinsCtx));
    check(explicitWinsFeed.data.total_landed_usd === 9 && explicitWinsFeed.data.landed_row_count === 1, 'explicit-id replay double-counted cash');

                                                                                
                                                                      
    const aliasWs = path.join(root, 'identity-alias');
    await mkdir(aliasWs);
    const aliasCtx = { workspaceDir: aliasWs };
    const aliasSub = await insert(store, aliasCtx, 'submissions', { status: 'agreed' });
    const aliasText = 'Report #43210 transaction id TXN-ABCD paid $30.00 on 2026-07-09';
    const parsedAlias = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: aliasSub.id, text: aliasText,
    }, aliasCtx));
    check(parsedAlias.ok === true && parsedAlias.data.receipt_identity_source === 'transaction', 'parsed transaction receipt did not use the transaction namespace');
    const aliasRowId = parsedAlias.data.row.id;
    await store.elxrWithDb(aliasCtx, (db) => {
      const row = db.payouts.find((candidate) => candidate.id === aliasRowId);
      row.receipt_identity = 'legacy-version-one-reference-hash';
      row.receipt_identity_source = 'reference';
      row.evidence.parsed.reference_kind = 'labeled';
    });
    const explicitAlias = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: aliasSub.id, receipt_id: 'TXN-ABCD', text: aliasText,
    }, aliasCtx));
    check(explicitAlias.ok === true && explicitAlias.data.revised === true, 'explicit transaction alias did not upgrade the prior receipt');
    check(explicitAlias.data.row.id === aliasRowId, 'transaction alias appended instead of preserving the row');
    check(explicitAlias.data.row.receipt_identity_source === 'explicit', 'transaction alias did not promote to explicit source');
    const aliasDuplicate = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt', submission_id: aliasSub.id, receipt_id: 'TXN-ABCD', text: aliasText,
    }, aliasCtx));
    check(aliasDuplicate.ok === false && aliasDuplicate.data.duplicate === true, 'promoted explicit receipt was not idempotent');
    const aliasFeed = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'landed_feed' }, aliasCtx));
    check(aliasFeed.data.total_landed_usd === 30 && aliasFeed.data.landed_row_count === 1, 'transaction alias double-counted cash');

                                                                                
                                                                            
    const receiptWs = path.join(root, 'receipt-identity');
    await mkdir(receiptWs);
    const receiptCtx = { workspaceDir: receiptWs };
    const receiptSub = await insert(store, receiptCtx, 'submissions', { status: 'agreed', channel: 'test-channel' });
    const firstInput = {
      action: 'record_receipt',
      submission_id: receiptSub.id,
      receipt_id: 'provider-installment-1',
      text: 'Payout completed $100.00 on 2026-07-04',
    };
    const first = await parse(payments.runElxrPaymentsTool('elxr_payments', firstInput, receiptCtx));
    check(first.ok === true && first.data.revised === false, 'first receipt was not recorded');
    const firstRowId = first.data.row.id;
    const duplicate = await parse(payments.runElxrPaymentsTool('elxr_payments', firstInput, receiptCtx));
    check(duplicate.ok === false && duplicate.data.duplicate === true, 'exact receipt duplicate was not blocked');

    const revision = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      ...firstInput,
      text: 'Payout corrected $125.00 on 2026-07-04',
    }, receiptCtx));
    check(revision.ok === true && revision.data.revised === true, 'changed evidence did not revise the stable receipt');
    check(revision.data.row.id === firstRowId, 'receipt revision appended a new row instead of updating in place');
    check(revision.data.row.amount_usd === 125, 'receipt revision did not replace the economic value');
    check(revision.data.row.receipt_revision_count === 1, 'receipt revision count is wrong');

    const installment = await parse(payments.runElxrPaymentsTool('elxr_payments', {
      action: 'record_receipt',
      submission_id: receiptSub.id,
      receipt_id: 'provider-installment-2',
      text: 'Payout completed $125.00 on 2026-07-04',
    }, receiptCtx));
    check(installment.ok === true && installment.data.revised === false, 'same-amount independent installment was rejected');
    check(installment.data.row.id !== firstRowId, 'independent installment reused the first receipt row');

    const stored = await store.elxrLoadDb(receiptCtx);
    check(stored.payouts.length === 2, `duplicate/revision changed payout row count (${stored.payouts.length}, expected 2)`);
    check(stored.events.filter((event) => event.kind === 'payment').length === 3, 'receipt audit events do not distinguish record/revise/record');
    check(stored.events.some((event) => event.action === 'revise_receipt'), 'receipt revision audit event is missing');

    const feed = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'landed_feed' }, receiptCtx));
    const paymentReconcile = await parse(payments.runElxrPaymentsTool('elxr_payments', { action: 'reconcile' }, receiptCtx));
    const ledgerReconcile = await parse(store.runElxrStoreTool('elxr_ledger', { action: 'reconcile' }, receiptCtx));
    const analytics = await parse(store.runElxrStoreTool('elxr_analytics', {}, receiptCtx));
    const totals = [
      feed.data.total_landed_usd,
      paymentReconcile.data.landed_total_usd,
      ledgerReconcile.data.landed_total_usd,
      analytics.data.landed_total_usd,
    ];
    check(totals.every((total) => total === 250), `cash surfaces disagree or lost installments: ${totals.join(', ')}`);
    check(feed.data.landed_row_count === 2, 'feed did not expose exactly two canonical installments');
    check(ledgerReconcile.data.entries[0].amount_usd === 250, 'ledger entry did not sum installments');
  } finally {
    await rm(root, { recursive: true, force: true });
  }

  console.log('check-elxr-money-truth: PASS');
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
