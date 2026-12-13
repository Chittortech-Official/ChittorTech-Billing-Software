import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyPartnershipAdjustmentAction,
  buildPartnershipStatementData,
  getPartnershipSummary,
  invalidatePartnershipSummaryCache,
  queryPartnershipContributionsPage,
  queryPartnershipPaymentsPage,
  recordPartnershipContributionPayment,
  saveChittorTechManualProject,
  type PartnershipAdapters,
} from '../src/lib/partnership/partnershipStore.ts';
import { computePartnershipMetrics } from '../src/lib/partnership/calculator.ts';
import {
  createChittorTechPartnershipAdapter,
  createVisitPartnershipAdapter,
} from '../src/lib/partnership/repository.ts';
import {
  calculateVisitChittorgarhFinancials,
  fromPaise,
  toPaise,
} from '../src/lib/visit-chittorgarh/calculator.ts';
import {
  deleteVisitCustomerPermanently,
  deleteVisitInvoicePermanently,
} from '../src/lib/visit-chittorgarh/deletionService.ts';
import {
  cancelVisitInvoice,
  createOrUpdateVisitInvoice,
  deriveVisitInvoiceStatus,
  sanitizeInvoiceForCustomer,
} from '../src/lib/visit-chittorgarh/invoiceStore.ts';
import {
  collectPendingVisitCustomerPayment,
  recordVisitSupplierPayments,
} from '../src/lib/visit-chittorgarh/paymentStore.ts';
import { reconcileVisitInvoicesFinancials } from '../src/lib/visit-chittorgarh/reconciliationService.ts';
import {
  getVisitChittorgarhSummary,
  invalidateVisitSummaryCache,
} from '../src/lib/visit-chittorgarh/summaryService.ts';
import type { VisitChittorgarhContributionDoc } from '../src/lib/visit-chittorgarh/types.ts';
import { InMemoryChittorTechPartnershipRepository } from './helpers/inMemoryChittorTechRepo.ts';
import { InMemoryVisitRepository } from './helpers/inMemoryVisitRepo.ts';

function createFreshHarness() {
  invalidatePartnershipSummaryCache();
  invalidateVisitSummaryCache();
  const visitRepo = new InMemoryVisitRepository();
  const ctRepo = new InMemoryChittorTechPartnershipRepository();
  const adapters: PartnershipAdapters = {
    visit_chittorgarh: createVisitPartnershipAdapter(visitRepo),
    chittortech: createChittorTechPartnershipAdapter(ctRepo),
  };
  return { visitRepo, ctRepo, adapters };
}

function makeBaseCustomer(overrides: Record<string, unknown> = {}) {
  return {
    fullName: 'Aarav Singhania',
    country: 'India',
    countryCode: 'IN',
    dialCode: '+91',
    mobileNumber: '9829012345',
    email: 'aarav@example.com',
    city: 'Udaipur',
    stateProvince: 'Rajasthan',
    address: 'Hiran Magri Sector 4',
    ...overrides,
  };
}

function makeBaseTour(overrides: Record<string, unknown> = {}) {
  return {
    arrivalDate: '2026-12-13',
    visitDate: '2026-12-13',
    departureDate: '2026-12-15',
    touristCount: 4,
    destination: 'Chittorgarh Fort, Padmini Palace & Barbarik Dining',
    ...overrides,
  };
}

const STD_AUTH_5 = {
  appliedContributionRate: 5,
  isExceptionalRate: false,
  explicitlyConfirmed: true,
};

// Case 01
test('Case 01: Multi-service (all 6 active categories) exact paise math, extra charges, discount & extra business expenses', async () => {
  const { visitRepo, adapters } = createFreshHarness();

  const saved = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer(),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'svc_guide',
          category: 'tourist_guide',
          serviceName: 'Heritage Guide',
          pricingMode: 'PER_UNIT',
          quantity: 2,
          customerUnitRate: 1250.25, // 2500.50
          supplierCostAgreed: 1500.1,
          supplierCostConfirmed: true,
          supplierName: 'Yashwant',
          details: { preferredLanguage: 'English' },
        },
        {
          id: 'svc_auto',
          category: 'auto_rickshaw',
          serviceName: 'Fort Circuit Auto',
          pricingMode: 'PER_UNIT',
          quantity: 2,
          customerUnitRate: 600, // 1200.00
          supplierCostAgreed: 900,
          supplierCostConfirmed: true,
          supplierName: 'Raju Auto',
          details: {},
        },
        {
          id: 'svc_taxi',
          category: 'taxi_cab',
          serviceName: 'Innova Transfer',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 3499.9, // 3499.90
          supplierCostAgreed: 2800.4,
          supplierCostConfirmed: true,
          supplierName: 'Mahesh Taxi',
          details: { vehicleCategory: 'Innova Crysta' },
        },
        {
          id: 'svc_tickets',
          category: 'fort_tickets',
          serviceName: 'Chittorgarh Fort Tickets',
          pricingMode: 'LUMP_SUM',
          quantity: 4,
          customerUnitRate: 200, // 200.00 (not multiplied by 4)
          supplierCostAgreed: 140,
          supplierCostConfirmed: true,
          supplierName: '',
          details: { numberOfTickets: 4 },
        },
        {
          id: 'svc_hotel',
          category: 'hotel_accommodation',
          serviceName: 'Pratap Palace Stay',
          pricingMode: 'PER_UNIT',
          quantity: 2,
          customerUnitRate: 2500, // 5000.00
          supplierCostAgreed: 4000,
          supplierCostConfirmed: true,
          supplierName: 'Pratap Palace',
          details: {
            hotelName: 'Hotel Pratap Palace',
            roomCategory: 'Deluxe',
            numberOfRooms: 1,
            checkInDate: '2026-12-13',
            checkOutDate: '2026-12-15',
            numberOfNights: 2,
          },
        },
        {
          id: 'svc_rest',
          category: 'restaurant_dining',
          serviceName: 'Barbarik Restaurant Lunch',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 4000, // Total bill ₹4000
          supplierCostAgreed: 3400, // Commission ₹600 -> restaurant cost ₹3400
          supplierCostConfirmed: true,
          supplierName: 'Barbarik Restaurant',
          details: {
            restaurantName: 'Barbarik Restaurant',
            mealType: 'Group Lunch',
            numberOfGuests: 45,
            restaurantCommission: 600,
          },
        },
      ],
      discountAmount: 200.4,
      additionalCharges: 100,
      additionalBusinessExpenses: 250.5,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 16300, // exact final bill check below
        paymentDate: '2026-12-13',
        upiReference: 'UTR001',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_01',
    },
    'admin@chittortech.in'
  );

  // Gross = 2500.50 + 1200 + 3499.90 + 200 + 5000 + 4000 = 16400.40
  // Final Bill = 16400.40 - 200.40 + 100 = 16300.00
  // Supplier Costs = 1500.10 + 900 + 2800.40 + 140 + 4000 + 3400 = 12740.50
  // Additional Exp = 250.50 => Total Expenses = 12991.00
  // Net Profit = 16300.00 - 12991.00 = 3309.00
  // 5% Sawariya Ji Contribution = 3309.00 * 5% = 165.45
  // Remaining Profit = 3309.00 - 165.45 = 3143.55
  assert.equal(saved.invoice.grossBilling, 16400.4);
  assert.equal(saved.invoice.finalCustomerBilling, 16300);
  assert.equal(saved.invoice.status, 'PAID');
  assert.equal(saved.invoice.balanceDue, 0);
  assert.equal(saved.invoice.internalFinancials.totalSupplierCosts, 12740.5);
  assert.equal(saved.invoice.internalFinancials.totalAttributableExpenses, 12991);
  assert.equal(saved.invoice.internalFinancials.realizedProfit, 3309);
  assert.equal(saved.invoice.internalFinancials.sawariyaJiContribution, 165.45);
  assert.equal(saved.invoice.internalFinancials.remainingBusinessProfit, 3143.55);

  const summary = await getPartnershipSummary(adapters, { scope: 'visit_chittorgarh', bypassCache: true });
  assert.equal(summary.totals.totalNetProfit, 3309);
  assert.equal(summary.totals.totalSawariyaJiContribution, 165.45);
  assert.equal(summary.totals.totalPendingContribution, 165.45);
});

// Case 02
test('Case 02: Restaurant / Dining commission math — Total Bill ₹10,000 & Commission ₹1,500 across PAID, PARTIAL & UNPAID', async () => {
  const { visitRepo } = createFreshHarness();

  const saved = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829022222' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'svc_rest_only',
          category: 'restaurant_dining',
          serviceName: 'Barbarik Restaurant Dinner',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 10000,
          supplierCostAgreed: 8500, // 10000 - 1500
          supplierCostConfirmed: true,
          supplierName: 'Barbarik Owner',
          details: {
            restaurantName: 'Barbarik Restaurant',
            mealType: 'Dinner Buffet',
            numberOfGuests: 45,
            restaurantCommission: 1500,
          },
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'Cash',
        paymentStage: 'PAYMENT_NOT_RECEIVED',
        amountReceived: 0,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_02',
    },
    'admin@chittortech.in'
  );

  // Even when UNPAID, agreed expectedProfit = 1500, Sawariya Ji = 75, remaining = 1425; realizedProfit unlocks on PAID
  assert.equal(saved.invoice.status, 'UNPAID');
  assert.equal(saved.invoice.balanceDue, 10000);
  assert.equal(saved.invoice.internalFinancials.expectedProfit, 1500);
  assert.equal(saved.invoice.internalFinancials.realizedProfit, null);
  assert.equal(saved.invoice.internalFinancials.sawariyaJiContribution, 75);
  assert.equal(saved.invoice.internalFinancials.remainingBusinessProfit, 1425);

  const partial = await collectPendingVisitCustomerPayment(
    visitRepo,
    {
      invoiceId: saved.invoice.id,
      paymentAmount: 4000,
      method: 'UPI',
      paymentDate: '2026-12-13',
      upiReference: 'UPI-R1',
      remarks: 'Part',
      idempotencyKey: 'idemp_case_02_p1',
    },
    'admin@chittortech.in'
  );
  assert.equal(partial.invoice.status, 'PARTIAL');
  assert.equal(partial.invoice.amountReceived, 4000);
  assert.equal(partial.invoice.balanceDue, 6000);
  assert.equal(partial.invoice.internalFinancials.expectedProfit, 1500);
  assert.equal(partial.invoice.internalFinancials.realizedProfit, null);
  assert.equal(partial.invoice.internalFinancials.sawariyaJiContribution, 75);

  const full = await collectPendingVisitCustomerPayment(
    visitRepo,
    {
      invoiceId: saved.invoice.id,
      paymentAmount: 6000,
      method: 'Cash',
      paymentDate: '2026-12-13',
      upiReference: '',
      remarks: 'Final',
      idempotencyKey: 'idemp_case_02_p2',
    },
    'admin@chittortech.in'
  );
  assert.equal(full.invoice.status, 'PAID');
  assert.equal(full.invoice.balanceDue, 0);
  assert.equal(full.invoice.internalFinancials.realizedProfit, 1500);
});

// Case 03
test('Case 03: Chittorgarh Fort Tickets Lump Sum (4 tickets: Cost ₹140, Charge ₹200 -> Profit ₹60, Contrib ₹3)', async () => {
  const { visitRepo } = createFreshHarness();
  const calc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: 't1',
        category: 'fort_tickets',
        serviceName: 'Chittorgarh Fort Tickets',
        pricingMode: 'LUMP_SUM',
        quantity: 4,
        customerUnitRate: 200,
        supplierCostAgreed: 140,
        supplierCostConfirmed: true,
        supplierName: '',
        details: { numberOfTickets: 4 },
      },
    ],
    discountAmount: 0,
    additionalCharges: 0,
    additionalBusinessExpenses: 0,
    amountReceived: 200,
    serviceCompleted: true,
    appliedContributionRate: 5,
  });

  assert.equal(calc.services[0].customerLineTotal, 200);
  assert.equal(calc.totalSupplierCosts, 140);
  assert.equal(calc.realizedProfit, 60);
  assert.equal(calc.sawariyaJiContribution, 3);
  assert.equal(calc.remainingBusinessProfit, 57);
  assert.equal(deriveVisitInvoiceStatus(200, 200), 'PAID');
  assert.ok(visitRepo);
});

// Case 04
test('Case 04: UNPAID -> PARTIAL -> Overpayment Rejected -> PAID customer payment ledger & dashboard sync', async () => {
  const { visitRepo } = createFreshHarness();
  const created = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829033333' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 's1',
          category: 'taxi_cab',
          serviceName: 'Taxi Hire',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 3000,
          supplierCostAgreed: 2200,
          supplierCostConfirmed: true,
          supplierName: 'Devendra',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'ADVANCE_RECEIVED',
        amountReceived: 1000,
        paymentDate: '2026-12-13',
        upiReference: 'ADV1',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_04',
    },
    'admin@chittortech.in'
  );

  assert.equal(created.invoice.status, 'PARTIAL');
  assert.equal(created.invoice.balanceDue, 2000);

  await assert.rejects(
    () =>
      collectPendingVisitCustomerPayment(
        visitRepo,
        {
          invoiceId: created.invoice.id,
          paymentAmount: 2000.01,
          method: 'Cash',
          paymentDate: '2026-12-13',
          upiReference: '',
          remarks: '',
          idempotencyKey: 'idemp_case_04_over',
        },
        'admin@chittortech.in'
      ),
    /exceeds outstanding balance/i
  );

  // Duplicate idempotency key does NOT double-credit
  const payFinal = await collectPendingVisitCustomerPayment(
    visitRepo,
    {
      invoiceId: created.invoice.id,
      paymentAmount: 2000,
      method: 'Cash',
      paymentDate: '2026-12-13',
      upiReference: '',
      remarks: 'Cleared',
      idempotencyKey: 'idemp_case_04_final',
    },
    'admin@chittortech.in'
  );
  const dupPay = await collectPendingVisitCustomerPayment(
    visitRepo,
    {
      invoiceId: created.invoice.id,
      paymentAmount: 2000,
      method: 'Cash',
      paymentDate: '2026-12-13',
      upiReference: '',
      remarks: 'Cleared',
      idempotencyKey: 'idemp_case_04_final',
    },
    'admin@chittortech.in'
  );
  assert.equal(payFinal.invoice.status, 'PAID');
  assert.equal(dupPay.deduplicated, true);
  assert.equal(dupPay.invoice.amountReceived, 3000);

  const dash = await getVisitChittorgarhSummary(visitRepo, { includeTest: false, bypassCache: true });
  assert.equal(dash.paidInvoices, 1);
  assert.equal(dash.partialInvoices, 0);
  assert.equal(dash.outstandingReceivables, 0);
  assert.equal(dash.totalRealizedProfit, 800);
  assert.equal(dash.totalSawariyaJiContribution, 40);
});

// Case 05
test('Case 05: Zero Profit & Negative Profit (Loss) yield ₹0.00 contribution and NOT_APPLICABLE status', async () => {
  const { visitRepo, adapters } = createFreshHarness();

  // Break-even: 2000 - 2000 = 0
  const breakEven = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ fullName: 'Zero User', mobileNumber: '9829044441' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'z1',
          category: 'tourist_guide',
          serviceName: 'Guide Zero',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 2000,
          supplierCostAgreed: 2000,
          supplierCostConfirmed: true,
          supplierName: 'G1',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 2000,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_05_zero',
    },
    'admin@chittortech.in'
  );

  assert.equal(breakEven.invoice.internalFinancials.realizedProfit, 0);
  assert.equal(breakEven.invoice.internalFinancials.sawariyaJiContribution, 0);
  assert.equal(breakEven.invoice.partnershipPreview.contributionStatus, 'NOT_APPLICABLE');

  // Loss: Bill 1800, Supplier Cost 2100 + Extra Expense 200 = -500
  const lossInv = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ fullName: 'Loss User', mobileNumber: '9829044442' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'l1',
          category: 'taxi_cab',
          serviceName: 'Loss Trip',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 1800,
          supplierCostAgreed: 2100,
          supplierCostConfirmed: true,
          supplierName: 'T1',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 200,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 1800,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_05_loss',
    },
    'admin@chittortech.in'
  );

  assert.equal(lossInv.invoice.internalFinancials.realizedProfit, -500);
  assert.equal(lossInv.invoice.internalFinancials.sawariyaJiContribution, 0);
  assert.equal(lossInv.invoice.internalFinancials.remainingBusinessProfit, -500);
  assert.equal(lossInv.invoice.partnershipPreview.contributionStatus, 'NOT_APPLICABLE');

  const summary = await getPartnershipSummary(adapters, { scope: 'visit_chittorgarh', bypassCache: true });
  assert.equal(summary.totals.totalSawariyaJiContribution, 0);
  assert.equal(summary.totals.notApplicableCount, 2);
});

// Case 06
test('Case 06: Supplier payouts reduce pendingSupplierBalance without altering business profit or Sawariya Ji contribution', async () => {
  const { visitRepo } = createFreshHarness();
  const created = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829055555' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'svc_g',
          category: 'tourist_guide',
          serviceName: 'Guide',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 1900,
          supplierCostAgreed: 1420,
          supplierCostConfirmed: true,
          supplierName: 'Yashwant',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 1900,
        paymentDate: '2026-12-13',
        upiReference: 'U1',
        remarks: '',
      },
      supplierPayments: [
        {
          id: 'sup_svc_g',
          serviceLineId: 'svc_g',
          serviceName: 'Guide',
          supplierRole: 'TOURIST_GUIDE',
          supplierName: 'Yashwant',
          agreedCost: 1420,
          amountPaid: 0,
          paymentDate: '2026-12-13',
          method: 'Cash',
          transactionRef: '',
          remarks: '',
        },
      ],
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_06',
    },
    'admin@chittortech.in'
  );

  assert.equal(created.invoice.internalFinancials.supplierBalancePending, 1420);

  const afterPartialSup = await recordVisitSupplierPayments(
    visitRepo,
    {
      invoiceId: created.invoice.id,
      supplierPayments: [
        {
          ...created.invoice.internalFinancials.supplierPayments[0],
          amountPaid: 800,
          paymentDate: '2026-12-13',
          method: 'Cash',
          transactionRef: '',
          remarks: 'Part vendor cash',
        },
      ],
    },
    'admin@chittortech.in'
  );
  assert.equal(afterPartialSup.internalFinancials.totalSupplierAmountPaid, 800);
  assert.equal(afterPartialSup.internalFinancials.supplierBalancePending, 620);
  assert.equal(afterPartialSup.internalFinancials.realizedProfit, 480);
  assert.equal(afterPartialSup.internalFinancials.sawariyaJiContribution, 24);

  const afterFullSup = await recordVisitSupplierPayments(
    visitRepo,
    {
      invoiceId: created.invoice.id,
      supplierPayments: [
        {
          ...created.invoice.internalFinancials.supplierPayments[0],
          amountPaid: 1420,
          paymentDate: '2026-12-13',
          method: 'UPI',
          transactionRef: 'SUP-UTR',
          remarks: 'Settled',
        },
      ],
    },
    'admin@chittortech.in'
  );
  assert.equal(afterFullSup.internalFinancials.supplierBalancePending, 0);
  assert.equal(afterFullSup.internalFinancials.realizedProfit, 480);
  assert.equal(afterFullSup.internalFinancials.sawariyaJiContribution, 24);
});

// Case 07
test('Case 07: Contribution Payment PENDING -> PARTIALLY_PAID -> PAID -> REVERSE_PAYMENT -> back to PENDING', async () => {
  const { visitRepo, adapters } = createFreshHarness();
  const created = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829066666' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'svc_p7',
          category: 'tourist_guide',
          serviceName: 'Guide Tour',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 1900,
          supplierCostAgreed: 1420,
          supplierCostConfirmed: true,
          supplierName: 'G1',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 1900,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_07',
    },
    'admin@chittortech.in'
  );

  const contributionId = `contribution_${created.invoice.id}`;
  const p1 = await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId,
      paymentDate: '2026-12-13',
      amount: 10,
      method: 'UPI',
      idempotencyKey: 'cp7_pay_1',
    },
    'admin@chittortech.in'
  );
  assert.equal(p1.contribution.contributionStatus, 'PARTIALLY_PAID');
  assert.equal(p1.contribution.contributionPaid, 10);
  assert.equal(p1.contribution.pendingContribution, 14);

  const p2 = await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId,
      paymentDate: '2026-12-13',
      amount: 14,
      method: 'CASH',
      idempotencyKey: 'cp7_pay_2',
    },
    'admin@chittortech.in'
  );
  assert.equal(p2.contribution.contributionStatus, 'PAID');
  assert.equal(p2.contribution.contributionPaid, 24);
  assert.equal(p2.contribution.pendingContribution, 0);

  // Reverse second payment
  const rev2 = await applyPartnershipAdjustmentAction(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId,
      actionType: 'REVERSE_PAYMENT',
      targetPaymentId: p2.payment.id,
      adjustmentDate: '2026-12-13',
      reason: 'Wrong cash entry reversal',
      idempotencyKey: 'rev_cp7_2',
    },
    'admin@chittortech.in'
  );
  assert.equal(rev2.contribution.contributionStatus, 'PARTIALLY_PAID');
  assert.equal(rev2.contribution.contributionPaid, 10);
  assert.equal(rev2.contribution.pendingContribution, 14);

  // Reverse first payment
  const rev1 = await applyPartnershipAdjustmentAction(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId,
      actionType: 'REVERSE_PAYMENT',
      targetPaymentId: p1.payment.id,
      adjustmentDate: '2026-12-13',
      reason: 'Wrong UPI test entry reversal',
      idempotencyKey: 'rev_cp7_1',
    },
    'admin@chittortech.in'
  );
  assert.equal(rev1.contribution.contributionStatus, 'PENDING');
  assert.equal(rev1.contribution.contributionPaid, 0);
  assert.equal(rev1.contribution.pendingContribution, 24);

  const syncedInvoice = await visitRepo.getDoc(created.invoice.id, 'invoices');
  assert.equal(syncedInvoice?.docType, 'invoice');
  if (syncedInvoice?.docType === 'invoice') {
    assert.equal(syncedInvoice.status, 'PAID'); // Customer invoice unaffected!
    assert.equal(syncedInvoice.partnershipPreview.contributionPaid, 0);
    assert.equal(syncedInvoice.partnershipPreview.pendingContribution, 24);
    assert.equal(syncedInvoice.partnershipPreview.contributionStatus, 'PENDING');
  }
});

// Case 08
test('Case 08: Contribution payment rejects overpayment & deduplicates identical idempotencyKey', async () => {
  const { visitRepo, adapters } = createFreshHarness();
  const created = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829077777' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'svc_p8',
          category: 'auto_rickshaw',
          serviceName: 'Auto',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 1000,
          supplierCostAgreed: 600,
          supplierCostConfirmed: true,
          supplierName: '',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 1000,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_08',
    },
    'admin@chittortech.in'
  );
  const contributionId = `contribution_${created.invoice.id}`; // Profit = 400, Contrib = 20

  await assert.rejects(
    () =>
      recordPartnershipContributionPayment(
        adapters,
        {
          businessId: 'visit_chittorgarh',
          contributionId,
          paymentDate: '2026-12-13',
          amount: 20.01,
          method: 'UPI',
          idempotencyKey: 'cp8_over',
        },
        'admin@chittortech.in'
      ),
    /exceeds pending contribution/i
  );

  const first = await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId,
      paymentDate: '2026-12-13',
      amount: 20,
      method: 'UPI',
      idempotencyKey: 'cp8_exact',
    },
    'admin@chittortech.in'
  );
  const second = await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId,
      paymentDate: '2026-12-13',
      amount: 20,
      method: 'UPI',
      idempotencyKey: 'cp8_exact',
    },
    'admin@chittortech.in'
  );
  assert.equal(first.deduplicated, false);
  assert.equal(second.deduplicated, true);
  assert.equal(second.contribution.contributionPaid, 20);
});

// Case 09
test('Case 09: Miscellaneous / Tips & Other Business Income isolation from ChittorTech + Consolidated Group totals', async () => {
  const { visitRepo, adapters } = createFreshHarness();

  // 1) Visit Chittorgarh invoice: Profit ₹1,000 -> Contrib ₹50
  await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829088881' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'vc1',
          category: 'tourist_guide',
          serviceName: 'Guide',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 2000,
          supplierCostAgreed: 1000,
          supplierCostConfirmed: true,
          supplierName: '',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'Cash',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 2000,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_09_vc',
    },
    'admin@chittortech.in'
  );

  // 2) Miscellaneous Tip ₹500 -> Profit ₹500, Contrib ₹25
  const tip = await saveChittorTechManualProject(
    adapters,
    {
      entryCategory: 'MISCELLANEOUS',
      incomeCategory: 'Customer Tip',
      projectName: 'Foreign Tourist Tip',
      customerName: 'Guest John',
      receivedDate: '2026-12-13',
      completionDate: '2026-12-13',
      projectStatus: 'COMPLETED',
      agreedAmount: 500,
      paymentReceived: 500,
      directExpenses: 0,
      otherExpenses: 0,
      rateAuthorization: STD_AUTH_5,
    },
    'admin@chittortech.in'
  );

  // 3) Miscellaneous Other Business ₹2,500 minus ₹300 expense -> Net Profit ₹2,200, Contrib ₹110
  const otherBiz = await saveChittorTechManualProject(
    adapters,
    {
      entryCategory: 'MISCELLANEOUS',
      incomeCategory: 'Other Business Income',
      projectName: 'Side Consulting Income',
      customerName: 'External Client',
      receivedDate: '2026-12-13',
      completionDate: '2026-12-13',
      projectStatus: 'COMPLETED',
      agreedAmount: 2500,
      paymentReceived: 2500,
      directExpenses: 300,
      otherExpenses: 0,
      rateAuthorization: STD_AUTH_5,
    },
    'admin@chittortech.in'
  );

  assert.match(tip.project.projectRef, /^SJP-MISC\//);
  assert.equal(tip.contribution.originType, 'MISCELLANEOUS');
  assert.equal(otherBiz.contribution.netRealizedProfit, 2200);
  assert.equal(otherBiz.contribution.actualContributionAmount, 110);

  // Edit Tip from ₹500 to ₹600 -> Profit ₹600, Contrib ₹30
  await saveChittorTechManualProject(
    adapters,
    {
      id: tip.project.id,
      entryCategory: 'MISCELLANEOUS',
      incomeCategory: 'Customer Tip',
      projectName: 'Foreign Tourist Tip',
      customerName: 'Guest John',
      receivedDate: '2026-12-13',
      completionDate: '2026-12-13',
      projectStatus: 'COMPLETED',
      agreedAmount: 600,
      paymentReceived: 600,
      directExpenses: 0,
      otherExpenses: 0,
      rateAuthorization: STD_AUTH_5,
    },
    'admin@chittortech.in'
  );

  const miscSummary = await getPartnershipSummary(adapters, { scope: 'miscellaneous', bypassCache: true });
  assert.equal(miscSummary.totals.totalProjects, 0);
  assert.equal(miscSummary.totals.miscellaneousCount, 2);
  assert.equal(miscSummary.totals.totalBusinessBilling, 0); // Tips are NOT business billing!
  assert.equal(miscSummary.totals.totalMiscellaneousIncome, 3100); // 600 + 2500
  assert.equal(miscSummary.totals.totalNetProfit, 2800); // 600 + 2200
  assert.equal(miscSummary.totals.totalSawariyaJiContribution, 140); // 30 + 110

  const ctSummary = await getPartnershipSummary(adapters, { scope: 'chittortech', bypassCache: true });
  assert.equal(ctSummary.totals.totalProjects, 0);
  assert.equal(ctSummary.totals.totalSawariyaJiContribution, 0);

  const consolidated = await getPartnershipSummary(adapters, { scope: 'consolidated', bypassCache: true });
  assert.equal(consolidated.totals.totalProjects, 1); // Only Visit Chittorgarh booking, never counting Tips!
  assert.equal(consolidated.totals.miscellaneousCount, 2);
  assert.equal(consolidated.totals.totalBusinessBilling, 2000); // Strictly VC billing, Tips excluded!
  assert.equal(consolidated.totals.totalMiscellaneousIncome, 3100);
  assert.equal(consolidated.totals.totalNetProfit, 3800); // 1000 + 2800
  assert.equal(consolidated.totals.totalSawariyaJiContribution, 190); // 50 + 140
});

// Case 10
test('Case 10: ChittorTech Project + Miscellaneous scope isolation across contributions, payments & statements', async () => {
  const { adapters } = createFreshHarness();

  const ctProj = await saveChittorTechManualProject(
    adapters,
    {
      entryCategory: 'PROJECT',
      projectName: 'Web App Build',
      customerName: 'Acme Corp',
      receivedDate: '2026-12-13',
      completionDate: '2026-12-13',
      projectStatus: 'COMPLETED',
      agreedAmount: 20000,
      paymentReceived: 20000,
      directExpenses: 5000,
      otherExpenses: 1000,
      rateAuthorization: STD_AUTH_5,
    },
    'admin@chittortech.in'
  ); // Profit 14,000 -> Contrib 700

  const miscEntry = await saveChittorTechManualProject(
    adapters,
    {
      entryCategory: 'MISCELLANEOUS',
      incomeCategory: 'Cash Gift / Bonus',
      projectName: 'Bonus Tip',
      customerName: 'Patron',
      receivedDate: '2026-12-13',
      completionDate: '2026-12-13',
      projectStatus: 'COMPLETED',
      agreedAmount: 1000,
      paymentReceived: 1000,
      directExpenses: 0,
      otherExpenses: 0,
      rateAuthorization: STD_AUTH_5,
    },
    'admin@chittortech.in'
  ); // Profit 1,000 -> Contrib 50

  await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'chittortech',
      contributionId: miscEntry.contribution.id,
      paymentDate: '2026-12-13',
      amount: 50,
      method: 'UPI',
      idempotencyKey: 'cp10_misc',
    },
    'admin@chittortech.in'
  );

  const ctList = await queryPartnershipContributionsPage(adapters, { scope: 'chittortech' });
  const miscList = await queryPartnershipContributionsPage(adapters, { scope: 'miscellaneous' });
  assert.equal(ctList.items.length, 1);
  assert.equal(ctList.items[0].id, ctProj.contribution.id);
  assert.equal(miscList.items.length, 1);
  assert.equal(miscList.items[0].id, miscEntry.contribution.id);

  const ctPays = await queryPartnershipPaymentsPage(adapters, { scope: 'chittortech' });
  const miscPays = await queryPartnershipPaymentsPage(adapters, { scope: 'miscellaneous' });
  assert.equal(ctPays.items.length, 0);
  assert.equal(miscPays.items.length, 1);

  const stmt = await buildPartnershipStatementData(adapters, {
    reportType: 'CONSOLIDATED_GROUP',
    scope: 'consolidated',
    generatedBy: 'admin@chittortech.in',
  });
  assert.equal(stmt.byBusiness.chittortech.totalSawariyaJiContribution, 700);
  assert.equal(stmt.byBusiness.miscellaneous?.totalSawariyaJiContribution, 50);
  assert.equal(stmt.byBusiness.miscellaneous?.totalContributionPaid, 50);
  assert.equal(stmt.totals.totalSawariyaJiContribution, 750);
  assert.equal(stmt.totals.totalPendingContribution, 700);
});

// Case 11
test('Case 11: Permanent Invoice Cascade Deletion removes only target invoice records & reconciles both summaries', async () => {
  const { visitRepo, adapters } = createFreshHarness();

  const inv1 = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ fullName: 'Ramesh Verma', mobileNumber: '9829099991' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'i1_s',
          category: 'taxi_cab',
          serviceName: 'Taxi 1',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 5000,
          supplierCostAgreed: 4000,
          supplierCostConfirmed: true,
          supplierName: 'D1',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 5000,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_11_1',
    },
    'admin@chittortech.in'
  );

  // Pay Sawariya Ji contribution on inv1 before deleting inv1!
  await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId: `contribution_${inv1.invoice.id}`,
      paymentDate: '2026-12-13',
      amount: 50,
      method: 'UPI',
      idempotencyKey: 'cp11_1',
    },
    'admin@chittortech.in'
  );

  // Second invoice under SAME customer
  const inv2 = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: inv1.invoice.customerId,
      customer: makeBaseCustomer({ fullName: 'Ramesh Verma', mobileNumber: '9829099991' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'i2_s',
          category: 'tourist_guide',
          serviceName: 'Guide 2',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 2000,
          supplierCostAgreed: 1400,
          supplierCostConfirmed: true,
          supplierName: 'G2',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'Cash',
        paymentStage: 'PAYMENT_NOT_RECEIVED',
        amountReceived: 0,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_11_2',
    },
    'admin@chittortech.in'
  );

  await deleteVisitInvoicePermanently(visitRepo, inv1.invoice.id, 'admin@chittortech.in');

  const survCustomer = await visitRepo.getDoc(inv1.invoice.customerId, 'customers');
  const goneInv1 = await visitRepo.getDoc(inv1.invoice.id, 'invoices');
  const keptInv2 = await visitRepo.getDoc(inv2.invoice.id, 'invoices');
  assert.ok(survCustomer, 'Customer must remain when deleting single invoice');
  assert.equal(goneInv1, null);
  assert.ok(keptInv2);

  const dash = await getVisitChittorgarhSummary(visitRepo, { includeTest: false, bypassCache: true });
  assert.equal(dash.totalInvoices, 1);
  assert.equal(dash.totalCustomerBilling, 2000);
  assert.equal(dash.totalExpectedProfit, 600);
  assert.equal(dash.totalRealizedProfit, 0); // inv2 is still UNPAID
  assert.equal(dash.totalSawariyaJiContribution, 30);

  const part = await getPartnershipSummary(adapters, { scope: 'visit_chittorgarh', bypassCache: true });
  assert.equal(part.totals.totalProjects, 1);
  assert.equal(part.totals.totalContributionPaid, 0);
  assert.equal(part.totals.totalPendingContribution, 30);
});

// Case 12
test('Case 12: Permanent Customer Cascade Deletion removes customer + all invoices, stays, payouts & contributions', async () => {
  const { visitRepo, adapters } = createFreshHarness();

  const inv = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ fullName: 'Delete Me Customer', mobileNumber: '9829099999' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'del_hotel',
          category: 'hotel_accommodation',
          serviceName: 'Hotel',
          pricingMode: 'PER_UNIT',
          quantity: 1,
          customerUnitRate: 4000,
          supplierCostAgreed: 3000,
          supplierCostConfirmed: true,
          supplierName: 'H1',
          details: { hotelName: 'Fort Stay', checkInDate: '2026-12-13', checkOutDate: '2026-12-14' },
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 4000,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_12',
    },
    'admin@chittortech.in'
  );

  await deleteVisitCustomerPermanently(visitRepo, inv.invoice.customerId, 'admin@chittortech.in');

  assert.equal(await visitRepo.countSubcollection('customers', false), 0);
  assert.equal(await visitRepo.countSubcollection('invoices', false), 0);
  assert.equal(await visitRepo.countSubcollection('stays', false), 0);
  assert.equal(await visitRepo.countSubcollection('payments', false), 0);
  assert.equal(await visitRepo.countSubcollection('supplier_payments', false), 0);
  assert.equal(await visitRepo.countSubcollection('contributions', false), 0);

  const dash = await getVisitChittorgarhSummary(visitRepo, { includeTest: false, bypassCache: true });
  assert.equal(dash.totalCustomers, 0);
  assert.equal(dash.totalInvoices, 0);
  assert.equal(dash.totalRealizedProfit, 0);

  const part = await getPartnershipSummary(adapters, { scope: 'visit_chittorgarh', bypassCache: true });
  assert.equal(part.totals.totalProjects, 0);
  assert.equal(part.totals.totalSawariyaJiContribution, 0);
});

// Case 13
test('Case 13: Editing existing invoice adjusts contribution downward cleanly (ADJUSTED + excessContribution when already paid)', async () => {
  const { visitRepo, adapters } = createFreshHarness();

  const created = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829010101' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'ed1',
          category: 'taxi_cab',
          serviceName: 'Taxi',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 4000,
          supplierCostAgreed: 3000, // Profit 1000, Contrib 50
          supplierCostConfirmed: true,
          supplierName: '',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 4000,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_13_create',
    },
    'admin@chittortech.in'
  );

  // Pay full ₹50 contribution
  await recordPartnershipContributionPayment(
    adapters,
    {
      businessId: 'visit_chittorgarh',
      contributionId: `contribution_${created.invoice.id}`,
      paymentDate: '2026-12-13',
      amount: 50,
      method: 'UPI',
      idempotencyKey: 'cp13_50',
    },
    'admin@chittortech.in'
  );

  // Edit invoice: supplier cost turns out higher (₹3600 -> Profit ₹400, Contrib ₹20)
  const edited = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      id: created.invoice.id,
      issueDate: '2026-12-13',
      customerId: created.invoice.customerId,
      customer: makeBaseCustomer({ mobileNumber: '9829010101' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'ed1',
          category: 'taxi_cab',
          serviceName: 'Taxi',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 4000,
          supplierCostAgreed: 3600,
          supplierCostConfirmed: true,
          supplierName: '',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 4000,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      idempotencyKey: 'idemp_case_13_edit',
    },
    'admin@chittortech.in'
  );

  assert.equal(edited.invoice.internalFinancials.realizedProfit, 400);
  assert.equal(edited.invoice.internalFinancials.sawariyaJiContribution, 20);
  assert.equal(edited.invoice.partnershipPreview.contributionPaid, 50);
  assert.equal(edited.invoice.partnershipPreview.pendingContribution, 0);
  assert.equal(edited.invoice.partnershipPreview.excessContribution, 30);
  assert.equal(edited.invoice.partnershipPreview.contributionStatus, 'ADJUSTED');
});

// Case 14
test('Case 14: Cancelling an invoice sets status CANCELLED, zeroes active summary contribution & marks contribution NOT_APPLICABLE', async () => {
  const { visitRepo, adapters } = createFreshHarness();

  const created = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829010102' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'can1',
          category: 'tourist_guide',
          serviceName: 'Guide',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 3000,
          supplierCostAgreed: 2000,
          supplierCostConfirmed: true,
          supplierName: '',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'Cash',
        paymentStage: 'PAYMENT_NOT_RECEIVED',
        amountReceived: 0,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_14',
    },
    'admin@chittortech.in'
  );

  const cancelled = await cancelVisitInvoice(
    visitRepo,
    created.invoice.id,
    'Guest postponed trip indefinitely',
    'admin@chittortech.in'
  );
  assert.equal(cancelled.status, 'CANCELLED');

  const contribDoc = await visitRepo.getDoc<VisitChittorgarhContributionDoc>(
    `contribution_${created.invoice.id}`,
    'contributions'
  );
  assert.equal(contribDoc?.contributionStatus, 'NOT_APPLICABLE');
  assert.equal(contribDoc?.actualContributionAmount, 0);

  const dash = await getVisitChittorgarhSummary(visitRepo, { includeTest: false, bypassCache: true });
  assert.equal(dash.activeInvoices, 0);
  assert.equal(dash.cancelledInvoices, 1);
  assert.equal(dash.totalCustomerBilling, 0);
  assert.equal(dash.totalRealizedProfit, 0);

  const part = await getPartnershipSummary(adapters, { scope: 'visit_chittorgarh', bypassCache: true });
  assert.equal(part.totals.totalSawariyaJiContribution, 0);
});

// Case 15
test('Case 15: Reconciling stale/unfinalized invoice fields (realizedProfit: null) restores finalized profit without changing invoice PAID status', async () => {
  const { visitRepo } = createFreshHarness();

  const created = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829010103' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'rec1',
          category: 'tourist_guide',
          serviceName: 'Guide',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 1900,
          supplierCostAgreed: 1420,
          supplierCostConfirmed: true,
          supplierName: 'Yashwant',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 1900,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_15',
    },
    'admin@chittortech.in'
  );

  // Inject legacy stale state matching pre-fix Firestore doc
  await visitRepo.runTransaction(async (tx) => {
    const live = await tx.getDoc(created.invoice.id, 'invoices');
    if (live?.docType === 'invoice') {
      await tx.setDoc({
        ...live,
        internalFinancials: {
          ...live.internalFinancials,
          financialFinalizationStatus: 'PENDING_SERVICE_COMPLETION',
          realizedProfit: null,
          sawariyaJiContribution: null,
          remainingBusinessProfit: null,
          eligibleForContribution: false,
        },
        partnershipPreview: {
          ...live.partnershipPreview,
          calculatedContribution: 0,
          actualContributionAmount: 0,
          eligibleForFinalization: false,
        },
      });
    }
  });

  const rec = await reconcileVisitInvoicesFinancials(visitRepo, {
    invoiceId: created.invoice.id,
    dryRun: false,
  });
  assert.equal(rec.updatedCount, 1);

  const repaired = await visitRepo.getDoc(created.invoice.id, 'invoices');
  assert.equal(repaired?.docType, 'invoice');
  if (repaired?.docType === 'invoice') {
    assert.equal(repaired.status, 'PAID');
    assert.equal(repaired.invoiceNumber, created.invoice.invoiceNumber);
    assert.equal(repaired.internalFinancials.financialFinalizationStatus, 'FINALIZED');
    assert.equal(repaired.internalFinancials.realizedProfit, 480);
    assert.equal(repaired.internalFinancials.sawariyaJiContribution, 24);
    assert.equal(repaired.internalFinancials.remainingBusinessProfit, 456);
    assert.equal(repaired.partnershipPreview.calculatedContribution, 24);
  }
});

// Case 16
test('Case 16: Half-away-from-zero rounding & 10-transaction integer-paise aggregation stability (no ₹499.90 drift)', () => {
  // Specific tricky rupee edge numbers:
  assert.equal(fromPaise(toPaise(500)), 500);
  assert.equal(fromPaise(toPaise(499.9)), 499.9);
  assert.equal(fromPaise(toPaise(19.99) + toPaise(0.01)), 20);

  const cases = [
    { profit: 101, expectedContrib: 5.05 },
    { profit: 100.1, expectedContrib: 5.01 }, // 5.005 rounds half-away -> 5.01
    { profit: 499.9, expectedContrib: 25 }, // 24.995 -> 25.00
    { profit: 333.33, expectedContrib: 16.67 }, // 16.6665 -> 16.67
    { profit: 199.99, expectedContrib: 10 }, // 9.9995 -> 10.00
    { profit: 1, expectedContrib: 0.05 },
    { profit: 0.2, expectedContrib: 0.01 },
    { profit: 0.1, expectedContrib: 0.01 }, // 0.005 -> 0.01
    { profit: 480, expectedContrib: 24 },
    { profit: 1500, expectedContrib: 75 },
  ];

  let totalContribPaise = 0;
  for (const c of cases) {
    const m = computePartnershipMetrics({
      agreedBillingAmount: c.profit + 100,
      amountReceived: c.profit + 100,
      supplierCosts: 100,
      additionalExpenses: 0,
      contributionPaid: 0,
      appliedContributionRate: 5,
      isFinalized: true,
    });
    assert.equal(m.actualContributionAmount, c.expectedContrib, `Profit ${c.profit} contrib mismatch`);
    assert.equal(
      toPaise(m.actualContributionAmount) + toPaise(m.remainingBusinessProfit),
      toPaise(m.netRealizedProfit)
    );
    totalContribPaise += toPaise(m.actualContributionAmount);
  }
  assert.equal(fromPaise(totalContribPaise), 160.8);
});

// Case 17
test('Case 17: Date-range filtering (CUSTOM / ALL_TIME) across Visit Chittorgarh + ChittorTech + Miscellaneous', async () => {
  const { visitRepo, adapters } = createFreshHarness();

  await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-11-10',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829010104' }),
      tourDetails: makeBaseTour({ visitDate: '2026-11-10', arrivalDate: '2026-11-10', departureDate: '2026-11-10' }),
      services: [
        {
          id: 'nov_vc',
          category: 'taxi_cab',
          serviceName: 'Nov Trip',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 3000,
          supplierCostAgreed: 2000,
          supplierCostConfirmed: true,
          supplierName: '',
          details: {},
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 3000,
        paymentDate: '2026-11-10',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_17_nov',
    },
    'admin@chittortech.in'
  );

  await saveChittorTechManualProject(
    adapters,
    {
      entryCategory: 'MISCELLANEOUS',
      incomeCategory: 'Customer Tip',
      projectName: 'Dec Tip',
      customerName: 'Guest',
      receivedDate: '2026-12-13',
      completionDate: '2026-12-13',
      projectStatus: 'COMPLETED',
      agreedAmount: 1000,
      paymentReceived: 1000,
      directExpenses: 0,
      otherExpenses: 0,
      rateAuthorization: STD_AUTH_5,
    },
    'admin@chittortech.in'
  );

  const decOnly = await getPartnershipSummary(adapters, {
    scope: 'consolidated',
    rangePreset: 'CUSTOM',
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    bypassCache: true,
  });
  assert.equal(decOnly.totals.totalProjects, 0); // Dec has only a Tip, zero projects/bookings
  assert.equal(decOnly.totals.miscellaneousCount, 1);
  assert.equal(decOnly.totals.totalBusinessBilling, 0);
  assert.equal(decOnly.totals.totalMiscellaneousIncome, 1000);
  assert.equal(decOnly.totals.totalNetProfit, 1000);
  assert.equal(decOnly.totals.totalSawariyaJiContribution, 50);

  const allTime = await getPartnershipSummary(adapters, {
    scope: 'consolidated',
    rangePreset: 'ALL_TIME',
    bypassCache: true,
  });
  assert.equal(allTime.totals.totalProjects, 1);
  assert.equal(allTime.totals.miscellaneousCount, 1);
  assert.equal(allTime.totals.totalBusinessBilling, 3000);
  assert.equal(allTime.totals.totalMiscellaneousIncome, 1000);
  assert.equal(allTime.totals.totalNetProfit, 2000);
  assert.equal(allTime.totals.totalSawariyaJiContribution, 100);
});

// Case 18
test('Case 18: Excessive discount greater than gross billing clamps bill at ₹0.00 and generates ₹0 contribution', () => {
  const calc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: 'd1',
        category: 'auto_rickshaw',
        serviceName: 'Auto',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 1000,
        supplierCostAgreed: 600,
        supplierCostConfirmed: true,
        supplierName: '',
        details: {},
      },
    ],
    discountAmount: 1500, // exceeds 1000 gross
    additionalCharges: 0,
    additionalBusinessExpenses: 0,
    amountReceived: 0,
    serviceCompleted: true,
    appliedContributionRate: 5,
  });

  assert.equal(calc.grossBilling, 1000);
  assert.equal(calc.finalCustomerBilling, 0);
  assert.equal(calc.balanceDue, 0);
  assert.equal(calc.realizedProfit, -600);
  assert.equal(calc.sawariyaJiContribution, 0);
});

// Case 19
test('Case 19: Multiple same-category instances (2 Hotels + 2 Restaurants) create distinct stays, payouts & sequential invoice numbers', async () => {
  const { visitRepo } = createFreshHarness();

  const invA = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829010105' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'h_a',
          category: 'hotel_accommodation',
          serviceName: 'Hotel A',
          pricingMode: 'PER_UNIT',
          quantity: 1,
          customerUnitRate: 2000,
          supplierCostAgreed: 1500,
          supplierCostConfirmed: true,
          supplierName: 'H-A',
          details: { hotelName: 'Hotel A', checkInDate: '2026-12-13', checkOutDate: '2026-12-14' },
        },
        {
          id: 'h_b',
          category: 'hotel_accommodation',
          serviceName: 'Hotel B',
          pricingMode: 'PER_UNIT',
          quantity: 1,
          customerUnitRate: 3000,
          supplierCostAgreed: 2400,
          supplierCostConfirmed: true,
          supplierName: 'H-B',
          details: { hotelName: 'Hotel B', checkInDate: '2026-12-14', checkOutDate: '2026-12-15' },
        },
        {
          id: 'r_a',
          category: 'restaurant_dining',
          serviceName: 'Breakfast Stop',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 1200,
          supplierCostAgreed: 1000, // ₹200 comm
          supplierCostConfirmed: true,
          supplierName: 'Rest A',
          details: { restaurantName: 'Café Fort', restaurantCommission: 200 },
        },
        {
          id: 'r_b',
          category: 'restaurant_dining',
          serviceName: 'Dinner Stop',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 5000,
          supplierCostAgreed: 4250, // ₹750 comm
          supplierCostConfirmed: true,
          supplierName: 'Barbarik',
          details: { restaurantName: 'Barbarik Restaurant', numberOfGuests: 45, restaurantCommission: 750 },
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 11200,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      supplierPayments: [
        {
          id: 'sup_h_a',
          serviceLineId: 'h_a',
          serviceName: 'Hotel A',
          supplierRole: 'HOTEL',
          supplierName: 'H-A',
          agreedCost: 1500,
          amountPaid: 0,
          paymentDate: '2026-12-13',
          method: 'Cash',
          transactionRef: '',
          remarks: '',
        },
        {
          id: 'sup_h_b',
          serviceLineId: 'h_b',
          serviceName: 'Hotel B',
          supplierRole: 'HOTEL',
          supplierName: 'H-B',
          agreedCost: 2400,
          amountPaid: 0,
          paymentDate: '2026-12-13',
          method: 'Cash',
          transactionRef: '',
          remarks: '',
        },
        {
          id: 'sup_r_a',
          serviceLineId: 'r_a',
          serviceName: 'Breakfast Stop',
          supplierRole: 'RESTAURANT',
          supplierName: 'Rest A',
          agreedCost: 1000,
          amountPaid: 0,
          paymentDate: '2026-12-13',
          method: 'Cash',
          transactionRef: '',
          remarks: '',
        },
        {
          id: 'sup_r_b',
          serviceLineId: 'r_b',
          serviceName: 'Dinner Stop',
          supplierRole: 'RESTAURANT',
          supplierName: 'Barbarik',
          agreedCost: 4250,
          amountPaid: 0,
          paymentDate: '2026-12-13',
          method: 'Cash',
          transactionRef: '',
          remarks: '',
        },
      ],
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_19_a',
    },
    'admin@chittortech.in'
  );

  // Billing = 2000+3000+1200+5000 = 11200
  // Costs = 1500+2400+1000+4250 = 9150
  // Profit = 2050 -> 5% Contrib = 102.50 -> Remaining = 1947.50
  const stays = await visitRepo.findInSubcollection('stays', 'invoiceId', invA.invoice.id);
  assert.equal(invA.invoice.invoiceNumber, 'VC/2026-27/001');
  assert.equal(stays.length, 2);
  assert.equal(invA.invoice.internalFinancials.supplierPayments.length, 4);
  assert.equal(invA.invoice.internalFinancials.realizedProfit, 2050);
  assert.equal(invA.invoice.internalFinancials.sawariyaJiContribution, 102.5);
  assert.equal(invA.invoice.internalFinancials.remainingBusinessProfit, 1947.5);
});

// Case 20
test('Case 20: Customer-safe DTO strips supplier costs, restaurant commissions, profit & Sawariya Ji contributions', async () => {
  const { visitRepo } = createFreshHarness();
  const created = await createOrUpdateVisitInvoice(
    visitRepo,
    {
      issueDate: '2026-12-13',
      customerId: '',
      customer: makeBaseCustomer({ mobileNumber: '9829010106' }),
      tourDetails: makeBaseTour(),
      services: [
        {
          id: 'dto_r',
          category: 'restaurant_dining',
          serviceName: 'Barbarik Restaurant',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 10000,
          supplierCostAgreed: 8500,
          supplierCostConfirmed: true,
          supplierName: 'Secret Vendor Name',
          details: { restaurantName: 'Barbarik Restaurant', restaurantCommission: 1500 },
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 10000,
        paymentDate: '2026-12-13',
        upiReference: '',
        remarks: '',
      },
      partnershipRateAuthorization: STD_AUTH_5,
      idempotencyKey: 'idemp_case_20',
    },
    'admin@chittortech.in'
  );

  const safe = sanitizeInvoiceForCustomer(created.invoice) as unknown as Record<string, unknown>;
  assert.equal(safe.internalFinancials, undefined);
  assert.equal(safe.partnershipPreview, undefined);
  assert.equal(safe.idempotencyKey, undefined);
  const serialized = JSON.stringify(safe);
  assert.equal(serialized.includes('8500'), false);
  assert.equal(serialized.includes('Secret Vendor Name'), false);
  assert.equal(serialized.includes('restaurantCommission'), false);
  assert.equal(serialized.includes('10000'), true);
});
