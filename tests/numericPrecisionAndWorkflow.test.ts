import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addRupees,
  commitNumericDraft,
  formatNumericPropToDraft,
  multiplyQuantityAndRate,
  paiseToRupees,
  parseDecimalToPaise,
  parseDraftNumber,
  sanitizeNumericDraft,
  subtractRupees,
} from '../src/lib/numericInput.ts';
import {
  calculateInvoiceTotals,
  formatAsiaKolkataDate,
  formatINR,
} from '../src/lib/billing/gstEngine.ts';
import {
  calculateVisitChittorgarhFinancials,
  fromPaise,
  toPaise,
} from '../src/lib/visit-chittorgarh/calculator.ts';
import {
  createOrUpdateVisitInvoice,
  getVisitInvoiceById,
  sanitizeInvoiceForCustomer,
} from '../src/lib/visit-chittorgarh/invoiceStore.ts';
import { recordVisitCustomerPayment } from '../src/lib/visit-chittorgarh/paymentStore.ts';
import { getVisitChittorgarhSummary } from '../src/lib/visit-chittorgarh/summaryService.ts';
import { authorizeVisitDocumentSignature } from '../src/lib/visit-chittorgarh/signatureAuthorizationService.ts';
import {
  calculateContributionPaiseForProfit,
  computePartnershipMetrics,
  createEmptySummaryDoc,
  summaryDocToKpiTotals,
} from '../src/lib/partnership/calculator.ts';
import {
  buildPartnershipExcelWorkbook,
  buildPartnershipPdfDocument,
} from '../src/lib/partnership/partnershipExportService.ts';
import { InMemoryVisitRepository } from './helpers/inMemoryVisitRepo.ts';

test('Numeric input sanitization allows clearing 0/1 cleanly and prevents leading zeros like 04', () => {
  // Delete default quantity 1 -> blank
  assert.equal(sanitizeNumericDraft('', { mode: 'integer' }), '');
  assert.equal(parseDraftNumber('', { mode: 'integer' }), null);
  assert.deepEqual(commitNumericDraft('', { mode: 'integer', min: 1 }), {
    text: '',
    value: null,
  });

  // Replace default 1 with 4 or 10 cleanly
  assert.equal(sanitizeNumericDraft('4', { mode: 'integer' }), '4');
  assert.equal(parseDraftNumber('4', { mode: 'integer' }), 4);
  assert.equal(sanitizeNumericDraft('10', { mode: 'integer' }), '10');
  assert.equal(parseDraftNumber('10', { mode: 'integer' }), 10);

  // Replace default 0 with 4 or 500 without producing 04 or 0500
  assert.equal(sanitizeNumericDraft('04', { mode: 'decimal' }), '4');
  assert.equal(sanitizeNumericDraft('0500', { mode: 'decimal' }), '500');
  assert.equal(parseDraftNumber('500', { mode: 'decimal' }), 500);

  // Explicit zero renders as "0" while null renders as ""
  assert.equal(formatNumericPropToDraft(0, 'decimal'), '0');
  assert.equal(formatNumericPropToDraft(null, 'decimal'), '');

  // Preserve trailing dot and trailing decimal zeros while editing (e.g., 499.90, 0.10)
  assert.equal(sanitizeNumericDraft('500.', { mode: 'decimal' }), '500.');
  assert.equal(sanitizeNumericDraft('499.90', { mode: 'decimal' }), '499.90');
  assert.equal(parseDraftNumber('499.90', { mode: 'decimal' }), 499.9);
  assert.equal(sanitizeNumericDraft('0.10', { mode: 'decimal' }), '0.10');

  // Strip currency symbol, spaces, commas on paste, reject negative by default
  assert.equal(sanitizeNumericDraft('₹1,250.50', { mode: 'decimal' }), '1250.50');
  assert.equal(parseDraftNumber('-50', { mode: 'decimal', allowNegative: false }), null);
  assert.equal(sanitizeNumericDraft('-50.25', { mode: 'decimal', allowNegative: true }), '-50.25');
});

test('Deterministic integer-paise math eliminates 0.10+0.20, 1.005, and 500->499.90 float drift', () => {
  assert.equal(parseDecimalToPaise('500'), 50000);
  assert.equal(paiseToRupees(50000), 500);
  assert.equal(formatINR(paiseToRupees(50000)), '₹500.00');

  assert.equal(parseDecimalToPaise('499.90'), 49990);
  assert.equal(paiseToRupees(49990), 499.9);
  assert.equal(formatINR(paiseToRupees(49990)), '₹499.90');

  // Floating-point classic traps: 0.10 + 0.20 and 1.005 * 100
  assert.equal(addRupees(0.1, 0.2), 0.3);
  assert.equal(formatINR(addRupees('0.10', '0.20')), '₹0.30');
  assert.equal(parseDecimalToPaise(1.005), 101);
  assert.equal(subtractRupees(500, 499.9), 0.1);
  assert.equal(formatINR(subtractRupees(500, 499.9)), '₹0.10');

  // GST engine also immune to 0.10 + 0.20 binary drift
  const gstSum = calculateInvoiceTotals(
    [
      { id: 'a', description: 'Line A', qty: 1, rate: 0.1 },
      { id: 'b', description: 'Line B', qty: 1, rate: 0.2 },
    ],
    {
      taxType: 'EXEMPT',
      gstRate: 0,
      placeOfSupply: 'Rajasthan',
      reverseCharge: false,
      primarySac: '',
      documentBadge: 'ORIGINAL FOR RECIPIENT',
      serviceSummaryNote: '',
      enableRoundOff: false,
      invoiceDiscountType: 'NONE',
      invoiceDiscountValue: 0,
    }
  );
  assert.equal(gstSum.grandTotal, 0.3);
  assert.equal(formatINR(gstSum.grandTotal), '₹0.30');

  // Exact quantity multiplication regression checks
  assert.equal(multiplyQuantityAndRate(4, 125), 500);
  assert.equal(formatINR(multiplyQuantityAndRate(4, 125)), '₹500.00');
  assert.equal(multiplyQuantityAndRate(14, 200), 2800);
  assert.equal(formatINR(multiplyQuantityAndRate(14, 200)), '₹2,800.00');
});

test('Mandatory profit, contribution, zero-cost, and blank-cost regression cases', () => {
  // ₹1,200 billing minus ₹1,000 supplier -> ₹200 profit -> 5% = ₹10 -> ₹190 remaining
  const calc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: 'svc_1',
        category: 'taxi_cab',
        serviceName: 'Chittorgarh Sightseeing',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 1200,
        supplierCostAgreed: 1000,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED',
        supplierName: 'Raju Driver',
        details: {},
      },
    ],
    amountReceived: 1200,
    serviceCompleted: true,
    appliedContributionRate: 5,
  });
  assert.equal(calc.finalCustomerBilling, 1200);
  assert.equal(calc.totalSupplierCosts, 1000);
  assert.equal(calc.realizedProfit, 200);
  assert.equal(calc.sawariyaJiContribution, 10);
  assert.equal(calc.remainingBusinessProfit, 190);

  // Exceptional 2% contribution on ₹2,000 profit -> ₹40
  assert.equal(fromPaise(calculateContributionPaiseForProfit(toPaise(2000), 2)), 40);

  // Explicitly entered zero supplier cost -> valid ₹0.00
  const zeroCostCalc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: 'svc_zero',
        category: 'tourist_guide',
        serviceName: 'In-House Consultation',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 500,
        supplierCostAgreed: 0,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED',
        supplierName: '',
        details: {},
      },
    ],
    amountReceived: 500,
    serviceCompleted: true,
  });
  assert.equal(zeroCostCalc.finalCustomerBilling, 500);
  assert.equal(zeroCostCalc.confirmedSupplierCosts, 0);
  assert.equal(zeroCostCalc.realizedProfit, 500);
  assert.equal(zeroCostCalc.sawariyaJiContribution, 25);
  assert.equal(zeroCostCalc.financialFinalizationStatus, 'FINALIZED');

  // Blank supplier cost (null) -> never treated as zero!
  const blankCostCalc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: 'svc_blank',
        category: 'tourist_guide',
        serviceName: 'Guide',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 500,
        supplierCostAgreed: null,
        supplierCostConfirmed: false,
        supplierCostStatus: 'PENDING',
        supplierName: '',
        details: {},
      },
    ],
    amountReceived: 500,
    serviceCompleted: true,
  });
  assert.equal(blankCostCalc.hasUnknownSupplierCost, true);
  assert.equal(blankCostCalc.expectedProfit, null);
  assert.equal(blankCostCalc.realizedProfit, null);
  assert.equal(blankCostCalc.sawariyaJiContribution, null);
});

test('End-to-end ₹500 consistency across store, read-back, payment update, authorization date preservation, summary & Excel/PDF', async () => {
  const repo = new InMemoryVisitRepository();
  const actor = 'kushsharma.cor@gmail.com';

  const saved = await createOrUpdateVisitInvoice(
    repo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: {
        fullName: 'Vikram Rathore',
        country: 'India',
        countryCode: 'IN',
        dialCode: '+91',
        mobileNumber: '9829055500',
        email: '',
        city: 'Chittorgarh',
        stateProvince: 'Rajasthan',
        address: '',
      },
      tourDetails: {
        arrivalDate: '',
        visitDate: '2026-12-13',
        departureDate: '',
        touristCount: 4,
        destination: 'Chittorgarh Fort',
      },
      services: [
        {
          id: 'tkt_4',
          category: 'fort_tickets',
          serviceName: 'Fort Entry Tickets',
          pricingMode: 'PER_UNIT',
          quantity: 4,
          customerUnitRate: 125, // 4 x ₹125 = exactly ₹500.00
          supplierCostAgreed: 400,
          supplierCostConfirmed: true,
          supplierCostStatus: 'CONFIRMED',
          supplierName: 'ASI Counter',
          details: { numberOfTickets: 4 },
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'PAYMENT_NOT_RECEIVED',
        amountReceived: 0,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      supplierPayments: [],
      terms: [],
      notes: '',
      internalRemarks: '',
      idempotencyKey: 'idemp_exact_500_test',
    },
    actor
  );

  assert.equal(saved.invoice.finalCustomerBilling, 500);
  const originalSigningDate = saved.invoice.authorization?.signingDate;
  assert.ok(originalSigningDate);

  // Payment update preserves original authorization date cleanly
  const paid = await recordVisitCustomerPayment(
    repo,
    {
      invoiceId: saved.invoice.id,
      amountReceived: 500,
      method: 'UPI',
      paymentStage: 'FULL_PAYMENT_RECEIVED',
      paymentDate: '2026-12-13',
      upiReference: 'UTR500EXACT',
      remarks: '',
    },
    actor
  );
  assert.equal(paid.finalCustomerBilling, 500);
  assert.equal(paid.amountReceived, 500);
  assert.equal(paid.balanceDue, 0);
  assert.equal(paid.internalFinancials.realizedProfit, 100);
  assert.equal(paid.internalFinancials.sawariyaJiContribution, 5);
  assert.equal(paid.internalFinancials.remainingBusinessProfit, 95);
  assert.equal(paid.authorization?.signingDate, originalSigningDate);

  // Read-back and customer DTO check
  const fetched = await getVisitInvoiceById(repo, saved.invoice.id);
  assert.ok(fetched);
  assert.equal(fetched.finalCustomerBilling, 500);
  const customerDto = sanitizeInvoiceForCustomer(fetched);
  assert.equal(customerDto.finalCustomerBilling, 500);
  assert.equal(customerDto.authorization?.signingDate, originalSigningDate);

  // Summary check
  const summary = await getVisitChittorgarhSummary(repo, { includeTest: false });
  assert.equal(summary.totalCustomerBilling, 500);
  assert.equal(summary.totalAmountReceived, 500);
  assert.equal(summary.totalRealizedProfit, 100);
  assert.equal(summary.totalSawariyaJiContribution, 5);

  // Partnership metrics & export check
  const metrics = computePartnershipMetrics({
    agreedBillingAmount: 500,
    amountReceived: 500,
    supplierCosts: 400,
    additionalExpenses: 0,
    contributionPaid: 0,
    appliedContributionRate: 5,
    isFinalized: true,
  });
  assert.equal(metrics.agreedBillingAmount, 500);
  assert.equal(metrics.netRealizedProfit, 100);
  assert.equal(metrics.actualContributionAmount, 5);

  // Export PDF & Excel payload consistency check
  const visitKpi = {
    ...summaryDocToKpiTotals(createEmptySummaryDoc('visit_chittorgarh', true)),
    totalProjects: 1,
    completedProjects: 1,
    pendingCount: 1,
    totalBusinessBilling: 500,
    totalAmountReceived: 500,
    totalSupplierCosts: 400,
    totalAttributableExpenses: 400,
    totalEstimatedNetProfit: 100,
    totalNetProfit: 100,
    totalStandardContribution: 5,
    totalSawariyaJiContribution: 5,
    standardContributionCount: 1,
    totalPendingContribution: 5,
    remainingBusinessProfit: 95,
  };
  const ctKpi = summaryDocToKpiTotals(createEmptySummaryDoc('chittortech', true));
  const payload = {
    reportType: 'PROJECT_WISE' as const,
    scope: 'visit_chittorgarh' as const,
    businessDisplayName: 'Visit Chittorgarh',
    periodLabel: 'Dec 2026',
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    truncated: false,
    generatedAt: '2026-12-13T12:00:00.000Z',
    generatedBy: actor,
    totals: visitKpi,
    byBusiness: {
      visit_chittorgarh: visitKpi,
      chittortech: ctKpi,
    },
    contributions: [],
    payments: [],
  };
  const { workbook } = buildPartnershipExcelWorkbook(payload);
  assert.ok(workbook.SheetNames.includes('Summary'));
  const { pdf } = buildPartnershipPdfDocument(payload);
  assert.ok(pdf.getNumberOfPages() >= 1);

  // Asia/Kolkata timezone check & signature service metadata check
  assert.equal(formatAsiaKolkataDate('2026-12-13T19:00:00.000Z'), '14 Dec 2026');
  const auth = authorizeVisitDocumentSignature({
    invoiceId: 'inv_1',
    invoiceNumber: 'VC/2026-27/001',
    finalCustomerBilling: 500,
    authorizedBy: actor,
  });
  assert.equal(auth.mode, 'AUTO_FOUNDER_AUTHORIZATION');
  assert.equal(auth.signatoryName, 'Lav Sharma');
  assert.equal(auth.statusLabel, 'Electronically Authorized');
  assert.equal(auth.cryptographicSigning, false);
});
