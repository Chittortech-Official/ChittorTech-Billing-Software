import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';
import {
  computePartnershipMetrics,
  resolveValidatedContributionRate,
} from '../src/lib/partnership/calculator.ts';
import {
  buildPartnershipExcelWorkbook,
  buildPartnershipPdfDocument,
} from '../src/lib/partnership/partnershipExportService.ts';
import {
  applyPartnershipAdjustmentAction,
  buildPartnershipStatementData,
  getPartnershipSummary,
  invalidatePartnershipSummaryCache,
  queryPartnershipAuditPage,
  queryPartnershipContributionsPage,
  queryPartnershipPaymentsPage,
  recordPartnershipContributionPayment,
  saveChittorTechManualProject,
  type PartnershipAdapters,
} from '../src/lib/partnership/partnershipStore.ts';
import {
  createChittorTechPartnershipAdapter,
  createVisitPartnershipAdapter,
} from '../src/lib/partnership/repository.ts';
import {
  cancelVisitInvoice,
  createOrUpdateVisitInvoice,
  sanitizeInvoiceForCustomer,
} from '../src/lib/visit-chittorgarh/invoiceStore.ts';
import type { VisitChittorgarhContributionDoc } from '../src/lib/visit-chittorgarh/types.ts';
import { InMemoryChittorTechPartnershipRepository } from './helpers/inMemoryChittorTechRepo.ts';
import { InMemoryVisitRepository } from './helpers/inMemoryVisitRepo.ts';

function createTestAdapters() {
  invalidatePartnershipSummaryCache();
  const visitRepo = new InMemoryVisitRepository();
  const ctRepo = new InMemoryChittorTechPartnershipRepository();
  const adapters: PartnershipAdapters = {
    visit_chittorgarh: createVisitPartnershipAdapter(visitRepo),
    chittortech: createChittorTechPartnershipAdapter(ctRepo),
  };
  return { visitRepo, ctRepo, adapters };
}

function buildVisitPayload(overrides: Record<string, unknown> = {}) {
  return {
    issueDate: '2026-12-13',
    customerId: '',
    customer: {
      fullName: 'Vikram Rathore',
      country: 'India',
      countryCode: 'IN',
      dialCode: '+91',
      mobileNumber: '9829011111',
      email: '',
      city: 'Jaipur',
      stateProvince: 'Rajasthan',
      address: '',
    },
    tourDetails: {
      arrivalDate: '2026-12-13',
      visitDate: '2026-12-13',
      departureDate: '2026-12-13',
      touristCount: 2,
      destination: 'Chittorgarh Fort Tour',
    },
    services: [
      {
        id: 'svc_taxi_1',
        category: 'taxi_cab' as const,
        serviceName: 'Local Taxi Sightseeing',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 10000,
        supplierCostAgreed: 8000,
        supplierCostConfirmed: true,
        supplierName: 'Kishan Driver',
        details: {},
      },
    ],
    discountAmount: 0,
    additionalCharges: 0,
    additionalBusinessExpenses: 0,
    serviceCompleted: true,
    customerPayment: {
      method: 'UPI' as const,
      paymentStage: 'FULL_PAYMENT_RECEIVED' as const,
      amountReceived: 10000,
      paymentDate: '2026-12-13',
      upiReference: 'UTR-10K',
      remarks: '',
    },
    supplierPayments: [],
    terms: [],
    notes: '',
    internalRemarks: 'Internal confidential margin note',
    idempotencyKey: `idemp_${Math.random().toString(36).slice(2)}`,
    ...overrides,
  };
}

test('Calculation Scenarios 1-4 & Exception Rate Validation: ₹10,000/₹8,000, ₹1,200/₹1,000, 0 profit, negative profit, 2% historical, invalid rates', () => {
  // Scenario 1: ₹10,000 revenue, ₹8,000 expenses -> Net ₹2,000 -> 5% = ₹100
  const s1 = computePartnershipMetrics({
    agreedBillingAmount: 10000,
    amountReceived: 10000,
    supplierCosts: 8000,
    additionalExpenses: 0,
    contributionPaid: 0,
    isFinalized: true,
  });
  assert.equal(s1.standardContributionRate, 5);
  assert.equal(s1.appliedContributionRate, 5);
  assert.equal(s1.netRealizedProfit, 2000);
  assert.equal(s1.actualContributionAmount, 100);
  assert.equal(s1.remainingBusinessProfit, 1900);
  assert.equal(s1.contributionStatus, 'PENDING');

  // Scenario 2: ₹1,200 billing, ₹1,000 taxi -> Net ₹200 -> 5% = ₹10, remaining ₹190
  const s2 = computePartnershipMetrics({
    agreedBillingAmount: 1200,
    amountReceived: 1200,
    supplierCosts: 1000,
    additionalExpenses: 0,
    contributionPaid: 0,
    isFinalized: true,
  });
  assert.equal(s2.netRealizedProfit, 200);
  assert.equal(s2.actualContributionAmount, 10);
  assert.equal(s2.remainingBusinessProfit, 190);

  // Scenario 3: Zero profit -> ₹0 contribution (NOT_APPLICABLE)
  const s3 = computePartnershipMetrics({
    agreedBillingAmount: 5000,
    amountReceived: 5000,
    supplierCosts: 4500,
    additionalExpenses: 500,
    contributionPaid: 0,
    isFinalized: true,
  });
  assert.equal(s3.netRealizedProfit, 0);
  assert.equal(s3.actualContributionAmount, 0);
  assert.equal(s3.contributionStatus, 'NOT_APPLICABLE');

  // Scenario 4: Negative profit (₹5,000 billing, ₹6,000 costs) -> ₹0 contribution (even if rate=2% or 5%)
  const s4 = computePartnershipMetrics({
    agreedBillingAmount: 5000,
    amountReceived: 5000,
    supplierCosts: 6000,
    additionalExpenses: 0,
    contributionPaid: 0,
    appliedContributionRate: 2,
    isExceptionalRate: true,
    isFinalized: true,
  });
  assert.equal(s4.netRealizedProfit, -1000);
  assert.equal(s4.actualContributionAmount, 0);
  assert.equal(s4.contributionStatus, 'NOT_APPLICABLE');

  // ₹2,000 net profit at authorized 2% produces ₹40 (benchmark 5% = ₹100)
  const s2pct = computePartnershipMetrics({
    agreedBillingAmount: 10000,
    amountReceived: 10000,
    supplierCosts: 8000,
    additionalExpenses: 0,
    contributionPaid: 0,
    appliedContributionRate: 2,
    isExceptionalRate: true,
    isFinalized: true,
  });
  assert.equal(s2pct.standardContributionAmount, 100);
  assert.equal(s2pct.actualContributionAmount, 40);
  assert.equal(s2pct.remainingBusinessProfit, 1960);
  assert.equal(s2pct.isExceptionalRate, true);

  // Rate validator rejects invalid percentages, missing confirmation, and missing reason
  assert.equal(resolveValidatedContributionRate(null, null).appliedContributionRate, 5);
  assert.throws(
    () =>
      resolveValidatedContributionRate({
        isExceptionalRate: true,
        appliedContributionRate: 0,
        exceptionReason: 'Invalid zero',
        explicitlyConfirmed: true,
      }),
    /strictly less than 5%/
  );
  assert.throws(
    () =>
      resolveValidatedContributionRate({
        isExceptionalRate: true,
        appliedContributionRate: 6,
        exceptionReason: 'Above 5',
        explicitlyConfirmed: true,
      }),
    /strictly less than 5%/
  );
  assert.throws(
    () =>
      resolveValidatedContributionRate({
        isExceptionalRate: true,
        appliedContributionRate: 2,
        exceptionReason: 'Pre-agreed historical deal',
        explicitlyConfirmed: false,
      }),
    /Explicit administrator confirmation/
  );
  assert.throws(
    () =>
      resolveValidatedContributionRate({
        isExceptionalRate: true,
        appliedContributionRate: 2,
        exceptionReason: '  ',
        explicitlyConfirmed: true,
      }),
    /mandatory reason/i
  );
});

test('Invoice sync lifecycle: auto-create at default 5%, edit without duplication preserving rate & payments, payment register, idempotency, reversals, cancel & PDF/Excel', async () => {
  const { visitRepo, adapters } = createTestAdapters();
  const actor = 'kushsharma.cor@gmail.com';

  // Scenario 5: Invoice creation (₹10,000 billing, ₹8,000 taxi) auto-creates 1 contribution at 5% = ₹100
  const inv1 = await createOrUpdateVisitInvoice(
    visitRepo,
    buildVisitPayload({ idempotencyKey: 'vc_sync_001' }),
    actor
  );
  const cId = `contribution_${inv1.invoice.id}`;
  const contrib1 = await adapters.visit_chittorgarh.getContributionDoc(cId);
  assert.ok(contrib1);
  assert.equal(contrib1.appliedContributionRate, 5);
  assert.equal(contrib1.actualContributionAmount, 100);
  assert.equal(contrib1.pendingContribution, 100);
  assert.equal(contrib1.contributionStatus, 'PENDING');

  // Strict Customer-Facing Confidentiality: zero supplier/profit/contribution info exposed
  const customerSafe = sanitizeInvoiceForCustomer(inv1.invoice) as unknown as Record<string, unknown>;
  assert.equal('internalFinancials' in customerSafe, false);
  assert.equal('partnershipPreview' in customerSafe, false);
  const safeJson = JSON.stringify(customerSafe);
  assert.equal(safeJson.includes('Kishan Driver'), false);
  assert.equal(safeJson.includes('appliedContributionRate'), false);
  assert.equal(safeJson.includes('sawariyaJi'), false);

  // Scenario 8 & 10: Partial payment ₹40 -> PARTIALLY_PAID, duplicate idempotency blocked, excessive payment blocked
  const pay1 = await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId: cId,
      paymentDate: '2026-12-13',
      amount: 40,
      method: 'UPI',
      transactionRef: 'UTR-PART-40',
      templeReceiptNumber: 'RCP-101',
      remarks: 'First installment',
      idempotencyKey: 'cpay_idemp_001',
    },
    actor
  );
  assert.equal(pay1.deduplicated, false);
  assert.equal(pay1.contribution.contributionPaid, 40);
  assert.equal(pay1.contribution.pendingContribution, 60);
  assert.equal(pay1.contribution.contributionStatus, 'PARTIALLY_PAID');

  const payDup = await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId: cId,
      paymentDate: '2026-12-13',
      amount: 40,
      method: 'UPI',
      idempotencyKey: 'cpay_idemp_001',
    },
    actor
  );
  assert.equal(payDup.deduplicated, true);
  assert.equal(payDup.contribution.contributionPaid, 40);

  await assert.rejects(
    () =>
      recordPartnershipContributionPayment(
        adapters,
        {
          businessId: 'visit_chittorgarh',
          contributionId: cId,
          paymentDate: '2026-12-13',
          amount: 100, // Exceeds remaining ₹60
          method: 'CASH',
          idempotencyKey: 'cpay_idemp_overpay',
        },
        actor
      ),
    /exceeds pending contribution/
  );

  // Scenario 9: Remaining ₹60 -> PAID
  const pay2 = await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId: cId,
      paymentDate: '2026-12-13',
      amount: 60,
      method: 'CASH',
      templeReceiptNumber: 'RCP-102',
      idempotencyKey: 'cpay_idemp_002',
    },
    actor
  );
  assert.equal(pay2.contribution.contributionPaid, 100);
  assert.equal(pay2.contribution.pendingContribution, 0);
  assert.equal(pay2.contribution.contributionStatus, 'PAID');

  // Scenario 6 & 11: Edit invoice reducing profit to ₹1,000 (contribution ₹50) WITHOUT duplicating doc & preserving ₹100 paid -> ADJUSTED with ₹50 excess!
  const editedInv = await createOrUpdateVisitInvoice(
    visitRepo,
    buildVisitPayload({
      id: inv1.invoice.id,
      additionalBusinessExpenses: 1000, // Net profit becomes 10000 - 8000 - 1000 = 1000 -> 5% = ₹50
      idempotencyKey: 'vc_sync_001',
    }),
    actor
  );
  const countContribs = await visitRepo.countSubcollection('contributions', true);
  assert.equal(countContribs, 1); // No duplicate contribution doc created!
  assert.equal(editedInv.invoice.partnershipPreview.calculatedContribution, 50);
  assert.equal(editedInv.invoice.partnershipPreview.contributionPaid, 100);
  assert.equal(editedInv.invoice.partnershipPreview.contributionStatus, 'ADJUSTED');

  // Scenario: Audited Payment Reversal restores balance accurately without deleting historical payment row
  const revRes = await applyPartnershipAdjustmentAction(
    adapters,
    {
      actionType: 'REVERSE_PAYMENT',
      businessId: 'visit_chittorgarh',
      contributionId: cId,
      targetPaymentId: pay2.payment.id,
      adjustmentDate: '2026-12-13',
      reason: 'Reconcile excess ₹60 entry cleanly',
      idempotencyKey: 'adj_rev_001',
    },
    actor
  );
  assert.equal(revRes.contribution.contributionPaid, 40);
  assert.equal(revRes.contribution.pendingContribution, 10);

  // Payment history now contains 3 immutable entries: +40, +60, -60
  const payPage = await queryPartnershipPaymentsPage(adapters, {
    scope: 'visit_chittorgarh',
    includeTest: true,
  });
  assert.equal(payPage.items.length, 3);

  // Create a second Visit Chittorgarh booking WITH authorized 2% historical deal (₹10k - ₹8k = ₹2k profit -> ₹40)
  const inv2Pct = await createOrUpdateVisitInvoice(
    visitRepo,
    buildVisitPayload({
      customer: {
        fullName: 'Historical Deal Guest',
        country: 'India',
        countryCode: 'IN',
        dialCode: '+91',
        mobileNumber: '9829022222',
        email: '',
        city: 'Udaipur',
        stateProvince: 'Rajasthan',
        address: '',
      },
      partnershipRateAuthorization: {
        appliedContributionRate: 2,
        isExceptionalRate: true,
        exceptionReason: 'Pre-agreed historical tour contract #1',
        historicalAgreementReference: 'HIST-VC-2025-01',
        explicitlyConfirmed: true,
      },
      idempotencyKey: 'vc_sync_2pct',
    }),
    actor
  );
  const c2Pct = await adapters.visit_chittorgarh.getContributionDoc(
    `contribution_${inv2Pct.invoice.id}`
  );
  assert.ok(c2Pct);
  assert.equal(c2Pct.appliedContributionRate, 2);
  assert.equal(c2Pct.standardContributionAmount, 100);
  assert.equal(c2Pct.actualContributionAmount, 40);
  assert.equal(c2Pct.isExceptionalRate, true);

  // Edit inv2Pct WITHOUT changing rate -> MUST preserve authorized 2% (never revert to 5%)
  const edited2Pct = await createOrUpdateVisitInvoice(
    visitRepo,
    buildVisitPayload({
      id: inv2Pct.invoice.id,
      customer: {
        fullName: 'Historical Deal Guest',
        country: 'India',
        countryCode: 'IN',
        dialCode: '+91',
        mobileNumber: '9829022222',
        email: '',
        city: 'Udaipur',
        stateProvince: 'Rajasthan',
        address: '',
      },
      notes: 'Updated notes only',
      idempotencyKey: 'vc_sync_2pct',
    }),
    actor
  );
  assert.equal(edited2Pct.invoice.partnershipPreview.appliedContributionRate, 2);
  assert.equal(edited2Pct.invoice.partnershipPreview.actualContributionAmount, 40);

  // Next NEW booking automatically defaults back to 5% (never inherits 2%)
  const invNextDefault = await createOrUpdateVisitInvoice(
    visitRepo,
    buildVisitPayload({ idempotencyKey: 'vc_sync_next_5pct' }),
    actor
  );
  assert.equal(invNextDefault.invoice.partnershipPreview.appliedContributionRate, 5);
  assert.equal(invNextDefault.invoice.partnershipPreview.actualContributionAmount, 100);

  // Scenario 7: Cancelling invNextDefault sets its liability to ₹0 and updates dashboard totals
  await cancelVisitInvoice(visitRepo, invNextDefault.invoice.id, 'Trip cancelled by guest', actor);
  const cCancelled = await adapters.visit_chittorgarh.getContributionDoc(
    `contribution_${invNextDefault.invoice.id}`
  );
  assert.equal(cCancelled?.actualContributionAmount, 0);
  assert.equal(cCancelled?.contributionStatus, 'NOT_APPLICABLE');

  // Statement PDF & Excel generation produce accurate data without errors
  const statement = await buildPartnershipStatementData(adapters, {
    reportType: 'PROJECT_WISE',
    scope: 'visit_chittorgarh',
    includeTest: true,
    generatedBy: actor,
  });
  const pdfRes = buildPartnershipPdfDocument(statement);
  const pdfBytes = pdfRes.pdf.output('arraybuffer').byteLength;
  assert.ok(pdfBytes > 1000, 'Generated PDF must be non-empty');

  const xlRes = buildPartnershipExcelWorkbook(statement);
  assert.ok(xlRes.workbook.SheetNames.includes('Summary'));
  assert.ok(xlRes.workbook.SheetNames.includes('Project Ledger'));
  const xlRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
    xlRes.workbook.Sheets['Project Ledger']
  );
  assert.equal(xlRows.length, 3);
});

test('ChittorTech Manual Projects, Business Isolation, Duplicate Visit Invoice Prevention & Consolidated Group Totals', async () => {
  const { visitRepo, adapters } = createTestAdapters();
  const actor = 'kushsharma.cor@gmail.com';

  // 1. Create a Visit Chittorgarh booking (₹1,200 billing, ₹1,000 taxi -> ₹10 contribution)
  await createOrUpdateVisitInvoice(
    visitRepo,
    buildVisitPayload({
      services: [
        {
          id: 't1',
          category: 'taxi_cab' as const,
          serviceName: 'Short Transfer',
          pricingMode: 'LUMP_SUM' as const,
          quantity: 1,
          customerUnitRate: 1200,
          supplierCostAgreed: 1000,
          supplierCostConfirmed: true,
          supplierName: 'Auto Raju',
          details: {},
        },
      ],
      customerPayment: {
        method: 'Cash' as const,
        paymentStage: 'FULL_PAYMENT_RECEIVED' as const,
        amountReceived: 1200,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      idempotencyKey: 'vc_iso_001',
    }),
    actor
  );

  // 2. Reject duplicate entry attempting to reference a Visit Chittorgarh invoice number inside ChittorTech
  await assert.rejects(
    () =>
      saveChittorTechManualProject(
        adapters,
        {
          projectRef: 'VC/2026-27/001',
          projectName: 'Duplicate Attempt',
          customerName: 'Test',
          receivedDate: '2026-12-13',
          projectStatus: 'COMPLETED',
          agreedAmount: 1200,
          paymentReceived: 1200,
          directExpenses: 1000,
          otherExpenses: 0,
        },
        actor
      ),
    /Duplicate manual profit entry is prohibited/
  );

  // 3. Create ChittorTech manual project at default 5% (₹10,000 received, ₹8,000 expenses -> ₹100)
  const ctStd = await saveChittorTechManualProject(
    adapters,
    {
      projectName: 'Enterprise Portal Build',
      customerName: 'Apex Cement',
      receivedDate: '2026-12-13',
      completionDate: '2026-12-13',
      projectStatus: 'COMPLETED',
      agreedAmount: 10000,
      paymentReceived: 10000,
      directExpenses: 6000,
      otherExpenses: 2000,
    },
    actor
  );
  assert.equal(ctStd.contribution.appliedContributionRate, 5);
  assert.equal(ctStd.contribution.actualContributionAmount, 100);
  assert.match(ctStd.project.projectRef, /^SJP-CT\/2026-27\/\d{3}$/);

  // 4. Create ChittorTech historical 2% deal (₹2,000 net profit at 2% = ₹40)
  const ctHist = await saveChittorTechManualProject(
    adapters,
    {
      projectName: 'Historical Deal Contract #2',
      customerName: 'Legacy Partner Ltd',
      receivedDate: '2026-12-13',
      completionDate: '2026-12-13',
      projectStatus: 'COMPLETED',
      agreedAmount: 5000,
      paymentReceived: 5000,
      directExpenses: 3000,
      otherExpenses: 0,
      rateAuthorization: {
        appliedContributionRate: 2,
        isExceptionalRate: true,
        exceptionReason: 'Historical deal #2 agreed prior to standard 5% rate',
        historicalAgreementReference: 'HIST-CT-02',
        explicitlyConfirmed: true,
      },
    },
    actor
  );
  assert.equal(ctHist.contribution.appliedContributionRate, 2);
  assert.equal(ctHist.contribution.actualContributionAmount, 40);

  // 5. Verify strict entity isolation & non-double-counted consolidated summary
  const vcSummary = await getPartnershipSummary(adapters, {
    scope: 'visit_chittorgarh',
    bypassCache: true,
  });
  const ctSummary = await getPartnershipSummary(adapters, {
    scope: 'chittortech',
    bypassCache: true,
  });
  const groupSummary = await getPartnershipSummary(adapters, {
    scope: 'consolidated',
    bypassCache: true,
  });

  assert.equal(vcSummary.totals.totalProjects, 1);
  assert.equal(vcSummary.totals.totalSawariyaJiContribution, 10);
  assert.equal(ctSummary.totals.totalProjects, 2);
  assert.equal(ctSummary.totals.totalSawariyaJiContribution, 140);
  assert.equal(groupSummary.totals.totalProjects, 3);
  assert.equal(groupSummary.totals.totalSawariyaJiContribution, 150);
  assert.equal(groupSummary.totals.totalBusinessBilling, 16200);
  assert.equal(groupSummary.totals.totalNetProfit, 4200);

  // Audit trail captured creation & exceptional authorization
  const auditPage = await queryPartnershipAuditPage(adapters, { scope: 'chittortech' });
  assert.ok(auditPage.items.length >= 3);
});

test('Server-side cursor pagination (> 220 partnership records) & synthetic test data isolation', async () => {
  const { visitRepo, ctRepo, adapters } = createTestAdapters();
  const actor = 'kushsharma.cor@gmail.com';

  // Seed 120 Visit Chittorgarh production contributions + 110 ChittorTech production contributions = 230
  // plus 5 synthetic isTest=true records that MUST be excluded when includeTest=false
  for (let i = 1; i <= 120; i += 1) {
    const pad = String(i).padStart(4, '0');
    const createdAt = `2026-11-${String(Math.floor((i - 1) / 10) + 1).padStart(2, '0')}T${String((i - 1) % 24).padStart(2, '0')}:00:00.000Z`;
    await visitRepo.runTransaction(async (tx) => {
      const doc: VisitChittorgarhContributionDoc = {
        id: `contribution_vc_bulk_${pad}`,
        docType: 'contribution',
        businessId: 'visit_chittorgarh',
        originType: 'INVOICE',
        sourceInvoiceId: `inv_vc_bulk_${pad}`,
        projectRef: `VC/2026-27/${pad}`,
        invoiceNumber: `VC/2026-27/${pad}`,
        projectName: `Tour ${pad}`,
        customerId: 'c1',
        customerName: `Guest ${pad}`,
        activityDate: createdAt.slice(0, 10),
        agreedBillingAmount: 2000,
        amountReceived: 2000,
        supplierCosts: 1000,
        additionalExpenses: 0,
        totalExpenses: 1000,
        estimatedNetProfit: 1000,
        netRealizedProfit: 1000,
        contributionRate: 5,
        standardContributionRate: 5,
        appliedContributionRate: 5,
        standardContributionAmount: 50,
        actualContributionAmount: 50,
        isExceptionalRate: false,
        calculatedContribution: 50,
        contributionPaid: 0,
        pendingContribution: 50,
        excessContribution: 0,
        remainingBusinessProfit: 950,
        contributionStatus: 'PENDING',
        eligibleForFinalization: true,
        isTest: false,
        createdAt,
        updatedAt: createdAt,
      };
      await tx.setDoc(doc);
    });
  }

  for (let i = 1; i <= 115; i += 1) {
    const isTest = i > 110;
    const pad = String(i).padStart(4, '0');
    const createdAt = `2026-12-${String(Math.floor((i - 1) / 10) + 1).padStart(2, '0')}T${String((i - 1) % 24).padStart(2, '0')}:15:00.000Z`;
    await ctRepo.runTransaction(async (tx) => {
      await tx.setDoc({
        id: `contribution_ct_bulk_${pad}`,
        docType: 'contribution',
        businessId: 'chittortech',
        originType: 'MANUAL_PROJECT',
        sourceInvoiceId: '',
        sourceProjectId: `proj_ct_${pad}`,
        projectRef: `SJP-CT/2026-27/${pad}`,
        invoiceNumber: `SJP-CT/2026-27/${pad}`,
        projectName: `CT Project ${pad}`,
        workDescription: '',
        customerId: '',
        customerName: `Client ${pad}`,
        activityDate: createdAt.slice(0, 10),
        financialYear: '2026-27',
        projectStatus: 'COMPLETED',
        agreedBillingAmount: 4000,
        amountReceived: 4000,
        supplierCosts: 2000,
        additionalExpenses: 0,
        totalExpenses: 2000,
        estimatedNetProfit: 2000,
        netRealizedProfit: 2000,
        contributionRate: 5,
        standardContributionRate: 5,
        appliedContributionRate: 5,
        standardContributionAmount: 100,
        actualContributionAmount: 100,
        isExceptionalRate: false,
        provisionalStandardContribution: 100,
        provisionalContribution: 100,
        calculatedContribution: 100,
        manualAdjustment: 0,
        effectiveContributionLiability: 100,
        contributionPaid: 0,
        pendingContribution: 100,
        excessContribution: 0,
        remainingBusinessProfit: 1900,
        contributionStatus: 'PENDING',
        eligibleForFinalization: true,
        isTest,
        testRunId: isTest ? 'syn_isolation_test' : undefined,
        createdAt,
        updatedAt: createdAt,
      });
    });
  }

  // Walk ALL 230 consolidated production items cleanly at 25/page (10 pages, 0 duplicates, 0 synthetic leaks)
  const seen = new Set<string>();
  let cursor: string | null = null;
  let pages = 0;

  do {
    const page = await queryPartnershipContributionsPage(adapters, {
      scope: 'consolidated',
      pageSize: 25,
      cursor,
      includeTest: false,
    });
    assert.equal(page.totalCount, 230);
    for (const item of page.items) {
      assert.equal(Boolean(item.isTest), false, 'Synthetic test data leaked into production query');
      assert.equal(seen.has(item.id), false, `Duplicate cursor item ${item.id}`);
      seen.add(item.id);
    }
    cursor = page.nextCursor;
    pages += 1;
  } while (cursor);

  assert.equal(pages, 10);
  assert.equal(seen.size, 230);

  // Production summary strictly excludes the 5 synthetic records
  const prodSummary = await getPartnershipSummary(adapters, {
    scope: 'chittortech',
    includeTest: false,
    bypassCache: true,
  });
  assert.equal(prodSummary.totals.totalProjects, 110);
  void actor;
});

