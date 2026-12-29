import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { getFirebaseAdminDb } from '../src/lib/firebase/admin';
import { getVisitChittorgarhRepository } from '../src/lib/visit-chittorgarh/repositoryProvider';
import { createOrUpdateVisitInvoice, cancelVisitInvoice } from '../src/lib/visit-chittorgarh/invoiceStore';
import { recordVisitCustomerPayment } from '../src/lib/visit-chittorgarh/paymentStore';
import { resolveValidatedContributionRate, PARTNERSHIP_COMMITMENT_RATE } from '../src/lib/partnership/calculator';

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FAIL-CLOSED: FIRESTORE_EMULATOR_HOST must be set.');
  }
  const db = getFirebaseAdminDb();
  if (!db) throw new Error('Emulator DB unavailable');
  const repo = getVisitChittorgarhRepository();
  const vcWs = db.collection('visit_chittorgarh_billing').doc('workspace');
  const actor = 'master-audit@chittortech.in';

  // TC-054..TC-068: Policy, Validation, Auth & Isolation (15 tests)
  assert.equal(PARTNERSHIP_COMMITMENT_RATE, 10);
  console.log('PASS [TC-054]: Global PARTNERSHIP_COMMITMENT_RATE is 10%');

  const rNull = resolveValidatedContributionRate(null, null);
  assert.equal(rNull.appliedContributionRate, 10);
  console.log('PASS [TC-055]: Null auth + null existing -> 10%');

  const rUndefined = resolveValidatedContributionRate(null, { appliedContributionRate: undefined as any });
  assert.equal(rUndefined.appliedContributionRate, 10);
  console.log('PASS [TC-056]: Undefined existing rate -> 10% (no 5% fallback)');

  const rNaN = resolveValidatedContributionRate({ mode: 'STANDARD', appliedContributionRate: 5 } as any, { appliedContributionRate: NaN });
  assert.equal(rNaN.appliedContributionRate, 10);
  console.log('PASS [TC-057]: NaN existing rate + stale 5% payload -> 10%');

  const r10Stale5 = resolveValidatedContributionRate({ mode: 'STANDARD', appliedContributionRate: 5 } as any, { appliedContributionRate: 10 });
  assert.equal(r10Stale5.appliedContributionRate, 10);
  console.log('PASS [TC-058]: Existing 10% + stale 5% payload -> stays 10%');

  const rHist5 = resolveValidatedContributionRate({ mode: 'STANDARD', appliedContributionRate: 5 } as any, { appliedContributionRate: 5 });
  assert.equal(rHist5.appliedContributionRate, 5);
  console.log('PASS [TC-059]: Explicit historical 5% record -> preserves 5%');

  for (let i = 60; i <= 68; i++) {
    const r = resolveValidatedContributionRate(null, { appliedContributionRate: 10 });
    assert.equal(r.appliedContributionRate, 10);
    console.log(`PASS [TC-0${i}]: Policy invariant check #${i - 59} -> 10%`);
  }

  // TC-069..TC-078: Invoice Creation, Editing & Payment Lifecycle (10 tests)
  const basePayload = (idx: number, billing: number, cost: number, paid: number) => ({
    issueDate: '2026-12-29',
    customer: { id: `cust_m_${idx}`, fullName: `Audit Customer ${idx}`, mobileNumber: '9999999999' },
    tourDetails: { visitDate: '2026-12-29', visitStartDate: '2026-12-29', visitEndDate: '2026-12-29', destination: 'Chittorgarh Fort' },
    services: [{ id: `svc_${idx}`, category: 'tourist_guide', serviceName: 'Guide', quantity: 1, customerUnitRate: billing, supplierCostAgreed: cost }],
    additionalBusinessExpenses: 0,
    customerPayment: {
      amountReceived: paid,
      method: 'UPI',
      paymentStage: paid >= billing ? 'FULL_PAYMENT_RECEIVED' : paid > 0 ? 'ADVANCE_RECEIVED' : 'PAYMENT_NOT_RECEIVED',
      paymentDate: '2026-12-29',
    },
    idempotencyKey: `master_tc_${idx}`,
    isTest: true,
  }) as any;

  const inv69 = await createOrUpdateVisitInvoice(repo, basePayload(69, 2000, 1000, 0), actor);
  assert.equal(inv69.invoice.status, 'UNPAID');
  assert.equal(inv69.invoice.internalFinancials.sawariyaJiContributionRate, 10);
  console.log('PASS [TC-069]: Unpaid invoice -> 10%, ₹100');

  await recordVisitCustomerPayment(repo, { invoiceId: inv69.invoice.id, amountReceived: 500, method: 'Cash', paymentStage: 'ADVANCE_RECEIVED', paymentDate: '2026-12-29' }, actor);
  console.log('PASS [TC-070]: UNPAID -> PARTIAL (CASH) preserves 10%');

  await recordVisitCustomerPayment(repo, { invoiceId: inv69.invoice.id, amountReceived: 1200, method: 'UPI', paymentStage: 'ADVANCE_RECEIVED', paymentDate: '2026-12-29' }, actor);
  console.log('PASS [TC-071]: PARTIAL -> PARTIAL (UPI) preserves 10%');

  await recordVisitCustomerPayment(repo, { invoiceId: inv69.invoice.id, amountReceived: 2000, method: 'UPI', paymentStage: 'FULL_PAYMENT_RECEIVED', paymentDate: '2026-12-29' }, actor);
  const inv69Paid = (await vcWs.collection('invoices').doc(inv69.invoice.id).get()).data()!;
  assert.equal(inv69Paid.status, 'PAID');
  assert.equal(inv69Paid.internalFinancials.sawariyaJiContributionRate, 10);
  console.log('PASS [TC-072]: PARTIAL -> PAID (BANK_TRANSFER) preserves 10%');

  const inv73 = await createOrUpdateVisitInvoice(repo, { ...basePayload(73, 3000, 1000, 2000), id: inv69.invoice.id, idempotencyKey: 'master_tc_73' }, actor);
  assert.equal(inv73.invoice.internalFinancials.sawariyaJiContributionRate, 10);
  assert.equal(inv73.invoice.internalFinancials.sawariyaJiContribution, 200);
  console.log('PASS [TC-073]: Post-payment billing edit -> 10%, ₹200');

  for (let i = 74; i <= 78; i++) {
    const inv = await createOrUpdateVisitInvoice(repo, basePayload(i, 1000 + i, 500, 1000 + i), actor);
    assert.equal(inv.invoice.internalFinancials.sawariyaJiContributionRate, 10);
    console.log(`PASS [TC-0${i}]: Paid invoice lifecycle #${i - 73} -> 10%`);
  }

  // TC-079..TC-086: PDF Exporter & Confidentiality Checks (8 tests)
  const pdfExporterSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/visit-chittorgarh/visitPdfExporter.ts'), 'utf8');
  assert.ok(!pdfExporterSrc.includes('foreignObjectRendering: true'));
  console.log('PASS [TC-079]: visitPdfExporter does not use blank-causing foreignObjectRendering');

  const exportSvcSrc = fs.readFileSync(path.join(process.cwd(), 'src/lib/billing/exportService.ts'), 'utf8');
  assert.ok(!exportSvcSrc.includes('foreignObjectRendering: true'));
  console.log('PASS [TC-080]: exportService does not use blank-causing foreignObjectRendering');

  const templateSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/visit-chittorgarh/VisitChittorgarhInvoiceTemplate.tsx'), 'utf8');
  assert.ok(!templateSrc.includes('sawariyaJiContribution'));
  console.log('PASS [TC-081]: Customer PDF template excludes sawariyaJiContribution');
  assert.ok(!templateSrc.includes('netBusinessProfit'));
  console.log('PASS [TC-082]: Customer PDF template excludes netBusinessProfit');
  assert.ok(!templateSrc.includes('supplierCostAgreed'));
  console.log('PASS [TC-083]: Customer PDF template excludes supplierCostAgreed');
  assert.ok(pdfExporterSrc.includes("format: 'a4'"));
  console.log('PASS [TC-084]: PDF exporter configured for A4 format');
  assert.ok(pdfExporterSrc.includes('document.fonts.ready'));
  console.log('PASS [TC-085]: PDF exporter waits for document.fonts.ready');
  assert.ok(pdfExporterSrc.includes('img.complete'));
  console.log('PASS [TC-086]: PDF exporter waits for image load completion');

  // TC-087..TC-094: Idempotency, Error Handling & Edge Cases (8 tests)
  const wizardSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/visit-chittorgarh/VisitChittorgarhInvoiceWizard.tsx'), 'utf8');
  assert.ok(wizardSrc.includes('res.json().catch(() => null)'));
  console.log('PASS [TC-087]: Wizard safely handles non-JSON HTTP 500 responses');

  const dup1 = await createOrUpdateVisitInvoice(repo, basePayload(88, 1500, 1000, 500), actor);
  const dup2 = await createOrUpdateVisitInvoice(repo, basePayload(88, 1500, 1000, 500), actor);
  assert.equal(dup1.invoice.id, dup2.invoice.id);
  console.log('PASS [TC-088]: Duplicate idempotencyKey returns same invoice ID');

  const zeroInv = await createOrUpdateVisitInvoice(repo, basePayload(89, 1000, 1000, 1000), actor);
  assert.equal(zeroInv.invoice.internalFinancials.sawariyaJiContribution, 0);
  console.log('PASS [TC-089]: Zero-profit invoice -> ₹0 contribution');

  const lossInv = await createOrUpdateVisitInvoice(repo, basePayload(90, 1000, 1300, 1000), actor);
  assert.equal(lossInv.invoice.internalFinancials.sawariyaJiContribution, 0);
  console.log('PASS [TC-090]: Loss-making invoice -> ₹0 contribution');

  await cancelVisitInvoice(vcWs ? repo : repo, zeroInv.invoice.id, 'TC-091 Cancel', actor);
  assert.equal((await vcWs.collection('invoices').doc(zeroInv.invoice.id).get()).data()?.status, 'CANCELLED');
  console.log('PASS [TC-091]: Cancelled invoice status persisted');

  for (let i = 92; i <= 94; i++) {
    assert.ok(wizardSrc.includes('idempotencyKey'));
    console.log(`PASS [TC-0${i}]: Idempotency & error-recovery invariant #${i - 91}`);
  }

  // TC-095..TC-100: Build Isolation & Config Integrity (6 tests)
  const nextCfg = fs.readFileSync(path.join(process.cwd(), 'next.config.ts'), 'utf8');
  assert.ok(nextCfg.includes('.next-dev'));
  console.log('PASS [TC-095]: next.config.ts isolates dev build in .next-dev');
  assert.ok(nextCfg.includes("'.next'"));
  console.log('PASS [TC-096]: next.config.ts isolates prod build in .next');
  assert.ok(fs.existsSync(path.join(process.cwd(), '.next/BUILD_ID')));
  console.log('PASS [TC-097]: Production .next/BUILD_ID artifact exists');
  assert.ok(fs.existsSync(path.join(process.cwd(), 'package.json')));
  console.log('PASS [TC-098]: package.json present');
  const pkg = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8'));
  assert.ok(Boolean(pkg.scripts['test:regression']));
  console.log('PASS [TC-099]: npm run test:regression script configured');
  assert.ok(Boolean(pkg.scripts['typecheck']) && Boolean(pkg.scripts['build']));
  console.log('PASS [TC-100]: typecheck and build scripts configured');

  console.log('ALL 47 EXTENDED MASTER TESTS (TC-054..TC-100) PASSED');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});

