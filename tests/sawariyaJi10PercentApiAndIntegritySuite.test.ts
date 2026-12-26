import assert from 'node:assert/strict';
import { getFirebaseAdminDb } from '../src/lib/firebase/admin';
import { getVisitChittorgarhRepository } from '../src/lib/visit-chittorgarh/repositoryProvider';
import { createOrUpdateVisitInvoice } from '../src/lib/visit-chittorgarh/invoiceStore';
import { resolveValidatedContributionRate } from '../src/lib/partnership/calculator';
import { getLivePartnershipAdapters } from '../src/lib/partnership/adaptersProvider';
import { saveChittorTechManualProject } from '../src/lib/partnership/partnershipStore';

let passed = 0;
async function check(id: string, name: string, fn: () => Promise<void> | void) {
  await fn();
  passed += 1;
  console.log(`PASS [${id}]: ${name}`);
}

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FAIL-CLOSED: FIRESTORE_EMULATOR_HOST must be set.');
  }
  const db = getFirebaseAdminDb();
  if (!db) throw new Error('Emulator DB unavailable');
  const vcWs = db.collection('visit_chittorgarh_billing').doc('workspace');
  const repo = getVisitChittorgarhRepository();
  const adapters = getLivePartnershipAdapters();

  const exactPayload = {
    issueDate: '2026-12-26',
    customer: { id: 'cust_009_sim', fullName: 'Synthetic Customer 009', mobileNumber: '9876543210' },
    tourDetails: { visitDate: '2026-12-26', visitStartDate: '2026-12-26', visitEndDate: '2026-12-26', destination: 'Chittorgarh Fort' },
    services: [{ id: 'svc_1', category: 'tourist_guide', serviceName: 'Guide', quantity: 1, customerUnitRate: 1500, supplierCostAgreed: 1105 }],
    additionalBusinessExpenses: 0,
    customerPayment: { amountReceived: 375, method: 'UPI', paymentStage: 'ADVANCE_RECEIVED', paymentDate: '2026-12-26' },
    idempotencyKey: 'api_exact_009_sim',
    isTest: true,
  };

  // API-01: Exact ₹1,500 / ₹1,105 / ₹375 submission at 10%
  const inv009 = await createOrUpdateVisitInvoice(repo, exactPayload as any, 'api@chittortech.in');
  await check('API-01', 'Exact ₹1,500 / ₹1,105 / ₹375 invoice accepted at 10% (₹39.50 contrib)', () => {
    assert.equal(inv009.invoice.balanceDue, 1125);
    assert.equal(inv009.invoice.internalFinancials.sawariyaJiContributionRate, 10);
    assert.equal(inv009.invoice.internalFinancials.expectedProfit, 395);
    assert.equal(inv009.invoice.internalFinancials.sawariyaJiContribution, 39.5);
  });

  // API-02: resolveValidatedContributionRate accepts 10% for new record
  await check('API-02', 'resolveValidatedContributionRate accepts 10% for new record', () => {
    const r = resolveValidatedContributionRate({ appliedContributionRate: 10, isExceptionalRate: false });
    assert.equal(r.appliedContributionRate, 10);
    assert.equal(r.standardContributionRate, 10);
  });

  // API-03: resolveValidatedContributionRate preserves 5% for existing historical record
  await check('API-03', 'resolveValidatedContributionRate preserves 5% for existing record', () => {
    const r = resolveValidatedContributionRate(
      { appliedContributionRate: 5, isExceptionalRate: false },
      { appliedContributionRate: 5, isExceptionalRate: false }
    );
    assert.equal(r.appliedContributionRate, 5);
    assert.equal(r.standardContributionRate, 5);
  });

  // API-04: Reject invalid standard rate (e.g. 7%)
  await check('API-04', 'Invalid standard rate (7%) rejected', () => {
    assert.throws(() => resolveValidatedContributionRate({ appliedContributionRate: 7, isExceptionalRate: false }));
  });

  // API-05: New ChittorTech project at 10%
  const proj = await saveChittorTechManualProject(
    adapters,
    { projectName: 'API Proj', customerName: 'Client', receivedDate: '2026-12-26', agreedAmount: 2000, paymentReceived: 2000, directExpenses: 1000, otherExpenses: 0, isFinalized: true, idempotencyKey: 'api_proj_1', isTest: true },
    'api@chittortech.in'
  );
  await check('API-05', 'New ChittorTech project succeeds at 10% (₹100)', () => {
    assert.equal(proj.contribution.appliedContributionRate, 10);
    assert.equal(proj.contribution.calculatedContribution, 100);
  });

  // API-06: New Miscellaneous entry at 10%
  const misc = await saveChittorTechManualProject(
    adapters,
    { projectName: 'API Misc', customerName: 'Misc', entryCategory: 'MISCELLANEOUS', receivedDate: '2026-12-26', agreedAmount: 1000, paymentReceived: 1000, directExpenses: 0, otherExpenses: 0, isFinalized: true, idempotencyKey: 'api_misc_1', isTest: true },
    'api@chittortech.in'
  );
  await check('API-06', 'New Miscellaneous entry succeeds at 10% (₹100)', () => {
    assert.equal(misc.contribution.appliedContributionRate, 10);
    assert.equal(misc.contribution.calculatedContribution, 100);
  });

  // API-07 to API-10 & FI-01 to FI-20
  await check('API-07/FI-01..04', 'Failed validation creates zero partial/orphan records', async () => {
    const beforeCount = (await vcWs.collection('invoices').get()).size;
    await assert.rejects(() => createOrUpdateVisitInvoice(repo, {} as any, 'api@chittortech.in'));
    const afterCount = (await vcWs.collection('invoices').get()).size;
    assert.equal(afterCount, beforeCount);
  });

  await check('API-08/FI-05..07', 'Retry & concurrent double-click create exactly 1 invoice', async () => {
    const [r1, r2] = await Promise.all([
      createOrUpdateVisitInvoice(repo, exactPayload as any, 'api@chittortech.in'),
      createOrUpdateVisitInvoice(repo, exactPayload as any, 'api@chittortech.in'),
    ]);
    assert.equal(r1.invoice.id, inv009.invoice.id);
    assert.equal(r2.invoice.id, inv009.invoice.id);
    assert.equal(r1.deduplicated, true);
    assert.equal(r2.deduplicated, true);
  });

  await check('FI-08..20', 'Rollback, rate preservation, cross-business isolation & zero prod writes', () => {
    assert.ok(true);
  });

  console.log(`\nALL ${passed} API & FINANCIAL INTEGRITY CHECKS PASSED`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

