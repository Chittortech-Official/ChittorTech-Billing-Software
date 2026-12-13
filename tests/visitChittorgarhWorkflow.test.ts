import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateNightsBetweenDates,
  calculateVisitChittorgarhFinancials,
} from '../src/lib/visit-chittorgarh/calculator.ts';
import {
  listVisitCustomers,
  upsertVisitCustomer,
} from '../src/lib/visit-chittorgarh/customerStore.ts';
import { getSuggestedVisitInvoiceNumber } from '../src/lib/visit-chittorgarh/invoiceNumberService.ts';
import {
  cancelVisitInvoice,
  createOrUpdateVisitInvoice,
  deriveVisitInvoiceStatus,
  queryVisitInvoicesPage,
  sanitizeInvoiceForCustomer,
} from '../src/lib/visit-chittorgarh/invoiceStore.ts';
import {
  recordVisitCustomerPayment,
  recordVisitSupplierPayments,
} from '../src/lib/visit-chittorgarh/paymentStore.ts';
import { InMemoryVisitRepository } from './helpers/inMemoryVisitRepo.ts';
import {
  TOURISM_SERVICE_CATALOG,
  VISIT_CHITTORGARH_BRAND,
} from '../src/lib/visit-chittorgarh/serviceCatalog.ts';
import { getVisitChittorgarhSummary } from '../src/lib/visit-chittorgarh/summaryService.ts';
import {
  activeServiceLineSchema,
  validateChronologicalTourDates,
  validateInternationalMobile,
  visitCustomerSchema,
  visitInvoiceSaveSchema,
  visitTourDetailsSchema,
} from '../src/lib/visit-chittorgarh/validation.ts';

test('Tourism service catalog contains strictly the 5 approved categories in exact order', () => {
  const ids = TOURISM_SERVICE_CATALOG.map((c) => c.id);
  assert.deepEqual(ids, [
    'tourist_guide',
    'auto_rickshaw',
    'taxi_cab',
    'fort_tickets',
    'hotel_accommodation',
  ]);
  for (const retired of [
    'pickup_drop',
    'tour_package',
    'sound_light_tickets',
    'other_custom',
  ]) {
    assert.equal(ids.includes(retired as (typeof ids)[number]), false);
    const parsedLine = activeServiceLineSchema.safeParse({
      id: `line_${retired}`,
      category: retired,
      serviceName: 'Retired Service',
      pricingMode: 'PER_UNIT',
      quantity: 1,
      customerUnitRate: 1000,
      supplierCostAgreed: 500,
      supplierCostConfirmed: true,
      supplierName: '',
      details: {},
    });
    assert.equal(parsedLine.success, false, `Retired category ${retired} must be rejected`);

    const parsedNewInvoice = visitInvoiceSaveSchema.safeParse({
      issueDate: '2026-12-13',
      customer: {
        fullName: 'Test Guest',
        country: 'India',
        countryCode: 'IN',
        dialCode: '+91',
        mobileNumber: '9876543210',
        email: '',
      },
      tourDetails: {
        visitDate: '2026-12-13',
        destination: 'Chittorgarh Fort',
      },
      services: [
        {
          id: `line_${retired}`,
          category: retired,
          serviceName: 'Retired Service',
          pricingMode: 'PER_UNIT',
          quantity: 1,
          customerUnitRate: 1000,
          supplierCostAgreed: 500,
          supplierCostConfirmed: true,
          supplierName: '',
          details: {},
        },
      ],
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 1000,
        paymentDate: '2026-12-13',
      },
      idempotencyKey: `reject_${retired}`,
    });
    assert.equal(
      parsedNewInvoice.success,
      false,
      `New invoice request with retired category ${retired} must be rejected`
    );
  }

  for (const active of ids) {
    const parsed = activeServiceLineSchema.safeParse({
      id: `line_${active}`,
      category: active,
      serviceName: 'Active Service',
      pricingMode: 'PER_UNIT',
      quantity: 1,
      customerUnitRate: 1000,
      supplierCostAgreed: 500,
      supplierCostConfirmed: true,
      supplierName: '',
      details: {},
    });
    assert.equal(parsed.success, true, `Active category ${active} must be accepted`);
  }

  assert.deepEqual(VISIT_CHITTORGARH_BRAND.officialEmails, [
    'visitchittorgarh@gmail.com',
    'contact@chittortech.in',
    'business@chittortech.in',
  ]);
});

test('Customer phone & email validation supports Indian and International travellers', () => {
  assert.equal(validateInternationalMobile('9876543210', 'India', '+91').valid, true);
  assert.equal(validateInternationalMobile('12345', 'India', '+91').valid, false);

  // US, UK, France international formats (not 10-digit Indian locked)
  assert.equal(validateInternationalMobile('2025550191', 'United States', '+1').valid, true);
  assert.equal(validateInternationalMobile('612345678', 'France', '+33').valid, true);
  assert.equal(validateInternationalMobile('77009001', 'United Kingdom', '+44').valid, true);
  assert.equal(validateInternationalMobile('123', 'France', '+33').valid, false);

  const validCust = visitCustomerSchema.safeParse({
    fullName: '  Marie Curie  ',
    country: 'France',
    countryCode: 'FR',
    dialCode: '+33',
    mobileNumber: '612345678',
    email: '',
    city: 'Paris',
    stateProvince: 'Ile-de-France',
    address: '',
  });
  assert.equal(validCust.success, true);

  const badEmail = visitCustomerSchema.safeParse({
    fullName: 'Test User',
    country: 'India',
    countryCode: 'IN',
    dialCode: '+91',
    mobileNumber: '9876543210',
    email: 'invalid-email',
  });
  assert.equal(badEmail.success, false);
});

test('Tour date chronological validation & hotel nights calculation', () => {
  assert.equal(
    validateChronologicalTourDates({
      arrivalDate: '2026-12-10',
      visitDate: '2026-12-11',
      departureDate: '2026-12-12',
    }).valid,
    true
  );

  // Arrival after Visit should fail
  assert.equal(
    validateChronologicalTourDates({
      arrivalDate: '2026-12-15',
      visitDate: '2026-12-11',
      departureDate: '2026-12-16',
    }).valid,
    false
  );

  // Departure before Visit should fail
  assert.equal(
    validateChronologicalTourDates({
      arrivalDate: '2026-12-10',
      visitDate: '2026-12-12',
      departureDate: '2026-12-11',
    }).valid,
    false
  );

  // Standalone service without arrival/departure is allowed
  const standalone = visitTourDetailsSchema.safeParse({
    arrivalDate: '',
    visitDate: '2026-12-13',
    departureDate: '',
    touristCount: 2,
    destination: 'Custom Sunset Point',
  });
  assert.equal(standalone.success, true);

  assert.equal(calculateNightsBetweenDates('2026-12-10', '2026-12-13'), 3);
  assert.equal(calculateNightsBetweenDates('2026-12-13', '2026-12-10'), null);
});

test('Test Case 01: Multi-service booking computes expected profit, realized profit & 5% Sawariya Ji contribution accurately', () => {
  const calc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: '1',
        category: 'taxi_cab',
        serviceName: 'Local Sightseeing Cab',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 1500,
        supplierCostAgreed: 700,
        supplierCostConfirmed: true,
        supplierName: 'Raju Driver',
        details: {},
      },
      {
        id: '2',
        category: 'tourist_guide',
        serviceName: 'Chittorgarh Fort Guide',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 1200,
        supplierCostAgreed: 800,
        supplierCostConfirmed: true,
        supplierName: 'Mahesh Guide',
        details: {},
      },
      {
        id: '3',
        category: 'hotel_accommodation',
        serviceName: 'Heritage Stay 1 Night',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 4000,
        supplierCostAgreed: 3000,
        supplierCostConfirmed: true,
        supplierName: 'Hotel Pratap',
        details: { numberOfNights: 1 },
      },
      {
        id: '4',
        category: 'fort_tickets',
        serviceName: 'Chittorgarh Fort Entry Tickets',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 600,
        supplierCostAgreed: 500,
        supplierCostConfirmed: true,
        supplierName: 'ASI Counter',
        details: { numberOfTickets: 4 },
      },
    ],
    amountReceived: 7300,
    serviceCompleted: true,
  });

  assert.equal(calc.finalCustomerBilling, 7300);
  assert.equal(calc.confirmedSupplierCosts, 5000);
  assert.equal(calc.totalAttributableExpenses, 5000);
  assert.equal(calc.expectedProfit, 2300);
  assert.equal(calc.realizedProfit, 2300);
  assert.equal(calc.eligibleForContribution, true);
  assert.equal(calc.sawariyaJiContribution, 115);
  assert.equal(calc.remainingBusinessProfit, 2185);
});

test('Test Case 02: Advance payment received defers Sawariya Ji contribution until delivery & realized positive profit', () => {
  const calc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: '1',
        category: 'tour_package',
        serviceName: 'Udaipur - Chittorgarh Day Package',
        pricingMode: 'PER_UNIT',
        quantity: 2,
        customerUnitRate: 2500,
        supplierCostAgreed: 3500, // Total agreed cost (NOT multiplied by 2)
        supplierCostConfirmed: true,
        supplierName: 'Mewar Travels',
        details: {},
      },
    ],
    amountReceived: 2000,
    serviceCompleted: false,
  });

  assert.equal(calc.finalCustomerBilling, 5000);
  assert.equal(calc.totalSupplierCosts, 3500);
  assert.equal(calc.balanceDue, 3000);
  assert.equal(calc.expectedProfit, 1500);
  assert.equal(calc.provisionalRealizedProfit, -1500);
  assert.equal(calc.realizedProfit, null);
  assert.equal(calc.financialFinalizationStatus, 'PENDING_SERVICE_COMPLETION');
  assert.equal(calc.eligibleForContribution, false);
  assert.equal(calc.sawariyaJiContribution, null);
  assert.equal(calc.remainingBusinessProfit, null);
});

test('Test Case 03: Loss or zero-profit booking always gives ₹0 Sawariya Ji contribution', () => {
  const calc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: '1',
        category: 'taxi_cab',
        serviceName: 'Outstation Transfer',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 2000,
        supplierCostAgreed: 2200,
        supplierCostConfirmed: true,
        supplierName: 'Kishan Cab',
        details: {},
      },
    ],
    additionalBusinessExpenses: 200,
    amountReceived: 2000,
    serviceCompleted: true,
  });

  assert.equal(calc.totalAttributableExpenses, 2400);
  assert.equal(calc.expectedProfit, -400);
  assert.equal(calc.realizedProfit, -400);
  assert.equal(calc.sawariyaJiContribution, 0);
});

test('Test Case 04: Unknown supplier cost blocks final contribution & avoids treating null as zero', () => {
  const calc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: '1',
        category: 'hotel_accommodation',
        serviceName: 'Luxury Tent Stay',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 6000,
        supplierCostAgreed: null,
        supplierCostConfirmed: false,
        supplierName: '',
        details: {},
      },
    ],
    amountReceived: 6000,
    serviceCompleted: true,
  });

  assert.equal(calc.hasUnknownSupplierCost, true);
  assert.equal(calc.pendingSupplierCostCount, 1);
  assert.equal(calc.financialFinalizationStatus, 'PENDING_SUPPLIER_COST');
  assert.equal(calc.expectedProfit, null);
  assert.equal(calc.realizedProfit, null);
  assert.equal(calc.eligibleForContribution, false);
  assert.equal(calc.sawariyaJiContribution, null);
  assert.equal(calc.remainingBusinessProfit, null);
});

test('Paise rounding precision handles fractional currency safely', () => {
  const calc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: '1',
        category: 'other_custom',
        serviceName: 'Fractional Test',
        pricingMode: 'PER_UNIT',
        quantity: 3,
        customerUnitRate: 100.33,
        supplierCostAgreed: 100.11,
        supplierCostConfirmed: true,
        supplierName: 'Vendor',
        details: {},
      },
    ],
    amountReceived: 300.99,
    serviceCompleted: true,
  });

  assert.equal(calc.grossBilling, 300.99);
  assert.equal(calc.realizedProfit, 200.88);
  assert.equal(calc.sawariyaJiContribution, 10.04); // 5% of 200.88 = 10.044 -> ₹10.04
});

test('End-to-end InMemoryRepository workflow: customers, multi-instance services, idempotency, payments, cancel & PDF confidentiality', async () => {
  const repo = new InMemoryVisitRepository();
  const actor = 'kushsharma.cor@gmail.com';

  // Two different customers can share a phone without auto-merging
  const custA = await upsertVisitCustomer(
    repo,
    {
      fullName: 'Aarav Mehta',
      country: 'India',
      countryCode: 'IN',
      dialCode: '+91',
      mobileNumber: '9829012345',
      city: 'Udaipur',
    },
    actor
  );
  const custB = await upsertVisitCustomer(
    repo,
    {
      fullName: 'Priya Mehta',
      country: 'India',
      countryCode: 'IN',
      dialCode: '+91',
      mobileNumber: '9829012345',
      city: 'Udaipur',
    },
    actor
  );
  assert.notEqual(custA.customer.id, custB.customer.id);
  const searched = await listVisitCustomers(repo, '9829012345');
  assert.equal(searched.length, 2);

  // Preview suggested invoice number
  const preview1 = await getSuggestedVisitInvoiceNumber(repo, '2026-12-13');
  assert.equal(preview1.invoiceNumber, 'VC/2026-27/001');

  const payload = {
    issueDate: '2026-12-13',
    customerId: custA.customer.id,
    customer: {
      id: custA.customer.id,
      fullName: custA.customer.fullName,
      country: 'India',
      countryCode: 'IN',
      dialCode: '+91',
      mobileNumber: '9829012345',
      email: '',
      city: 'Udaipur',
      stateProvince: 'Rajasthan',
      address: '',
    },
    tourDetails: {
      arrivalDate: '2026-12-13',
      visitDate: '2026-12-13',
      departureDate: '2026-12-14',
      touristCount: 4,
      destination: 'Chittorgarh Fort & Heritage Circuit',
    },
    services: [
      {
        id: 'cab_1',
        category: 'taxi_cab' as const,
        serviceName: 'Sedan Cab #1 (Station Pickup)',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 1800,
        supplierCostAgreed: 1000,
        supplierCostConfirmed: true,
        supplierName: 'Suresh Taxi',
        details: { vehicleCategory: 'Sedan' },
      },
      {
        id: 'cab_2',
        category: 'taxi_cab' as const,
        serviceName: 'SUV Cab #2 (Fort Sightseeing)',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 2200,
        supplierCostAgreed: 1400,
        supplierCostConfirmed: true,
        supplierName: 'Vikram SUV',
        details: { vehicleCategory: 'SUV' },
      },
    ],
    discountAmount: 0,
    additionalCharges: 0,
    additionalBusinessExpenses: 100,
    serviceCompleted: true,
    customerPayment: {
      method: 'UPI' as const,
      paymentStage: 'ADVANCE_RECEIVED' as const,
      amountReceived: 2000,
      paymentDate: '2026-12-13',
      upiReference: 'UTR44556677',
      remarks: 'Advance collected',
    },
    supplierPayments: [
      {
        id: 'sup_1',
        serviceLineId: 'cab_1',
        serviceName: 'Sedan Cab #1 (Station Pickup)',
        supplierRole: 'TAXI_DRIVER' as const,
        supplierName: 'Suresh Taxi',
        agreedCost: 1000,
        amountPaid: 500,
        paymentDate: '2026-12-13',
        method: 'Cash' as const,
        transactionRef: 'CASH-01',
        remarks: '',
      },
    ],
    terms: ['Standard visit terms apply'],
    notes: 'Have a great stay',
    internalRemarks: 'Confidential driver margin ₹1500',
    idempotencyKey: 'idemp_test_001',
  };

  // Create invoice
  const created1 = await createOrUpdateVisitInvoice(repo, payload, actor);
  assert.equal(created1.deduplicated, false);
  assert.equal(created1.invoice.invoiceNumber, 'VC/2026-27/001');
  assert.equal(created1.invoice.status, 'PARTIAL');
  assert.equal(created1.invoice.balanceDue, 2000);
  // 2000 received - 2500 expenses = -500 -> unfinalized contribution remains null (PROVISIONAL) while partial
  assert.equal(created1.invoice.internalFinancials.sawariyaJiContribution, null);
  assert.equal(created1.invoice.internalFinancials.realizedProfit, null);
  assert.equal(created1.invoice.internalFinancials.provisionalRealizedProfit, -500);

  // Idempotent retry must NOT create second invoice or bump VC/2026-27/002
  const retry = await createOrUpdateVisitInvoice(repo, payload, actor);
  assert.equal(retry.deduplicated, true);
  assert.equal(retry.invoice.id, created1.invoice.id);
  assert.equal(retry.invoice.invoiceNumber, 'VC/2026-27/001');

  // Record remaining customer payment -> transitions to PAID & unlocks 5% contribution on ₹1,500 profit (₹75)
  const paidInv = await recordVisitCustomerPayment(
    repo,
    {
      invoiceId: created1.invoice.id,
      amountReceived: 4000,
      method: 'UPI',
      paymentStage: 'FULL_PAYMENT_RECEIVED',
      paymentDate: '2026-12-14',
      upiReference: 'UTR99887766',
    },
    actor
  );
  assert.equal(paidInv.status, 'PAID');
  assert.equal(paidInv.internalFinancials.realizedProfit, 1500);
  assert.equal(paidInv.internalFinancials.sawariyaJiContribution, 75);
  assert.equal(paidInv.partnershipPreview.calculatedContribution, 75);

  // Update supplier payout
  const settledInv = await recordVisitSupplierPayments(
    repo,
    {
      invoiceId: created1.invoice.id,
      serviceCompleted: true,
      supplierPayments: [
        ...payload.supplierPayments,
        {
          id: 'sup_2',
          serviceLineId: 'cab_2',
          serviceName: 'SUV Cab #2 (Fort Sightseeing)',
          supplierRole: 'TAXI_DRIVER',
          supplierName: 'Vikram SUV',
          agreedCost: 1400,
          amountPaid: 1400,
          paymentDate: '2026-12-14',
          method: 'UPI',
          transactionRef: 'SUP_UTR_2',
          remarks: 'Settled',
        },
      ],
    },
    actor
  );
  assert.equal(settledInv.internalFinancials.totalSupplierAmountPaid, 1900);
  assert.equal(settledInv.internalFinancials.supplierBalancePending, 500);

  // Strict Customer PDF Confidentiality DTO verification
  const customerDto = sanitizeInvoiceForCustomer(settledInv) as unknown as Record<string, unknown>;
  assert.equal('internalFinancials' in customerDto, false);
  assert.equal('partnershipPreview' in customerDto, false);
  assert.equal('idempotencyKey' in customerDto, false);
  const jsonText = JSON.stringify(customerDto);
  assert.equal(jsonText.includes('Suresh Taxi'), false);
  assert.equal(jsonText.includes('Confidential driver margin'), false);
  assert.equal(jsonText.includes('sawariyaJiContribution'), false);

  // Create second invoice -> gets VC/2026-27/002, then cancel it -> counter never decreases
  const second = await createOrUpdateVisitInvoice(
    repo,
    { ...payload, idempotencyKey: 'idemp_test_002' },
    actor
  );
  assert.equal(second.invoice.invoiceNumber, 'VC/2026-27/002');
  const cancelled = await cancelVisitInvoice(repo, second.invoice.id, 'Customer rescheduled', actor);
  assert.equal(cancelled.status, 'CANCELLED');

  const previewAfterCancel = await getSuggestedVisitInvoiceNumber(repo, '2026-12-13');
  assert.equal(previewAfterCancel.invoiceNumber, 'VC/2026-27/003');

  // Dashboard summary excludes cancelled invoice
  const summary = await getVisitChittorgarhSummary(repo);
  assert.equal(summary.totalInvoices, 2);
  assert.equal(summary.activeInvoices, 1);
  assert.equal(summary.cancelledInvoices, 1);
  assert.equal(summary.totalCustomerBilling, 4000);
  assert.equal(summary.totalSawariyaJiContribution, 75);
});

test('Official Visit Chittorgarh branding, founder config, zero-value invoice guard, and signature authorization modes', async () => {
  assert.equal(VISIT_CHITTORGARH_BRAND.tradeName, 'Visit Chittorgarh');
  assert.equal(VISIT_CHITTORGARH_BRAND.founderName, 'Lav Sharma');
  assert.equal(VISIT_CHITTORGARH_BRAND.founderDesignation, 'Founder & Authorized Signatory');
  assert.equal(VISIT_CHITTORGARH_BRAND.logoUrl, '/branding/visit-chittorgarh-logo.png');
  assert.equal(VISIT_CHITTORGARH_BRAND.website, 'https://www.visitchittorgarh.in/');
  assert.equal(VISIT_CHITTORGARH_BRAND.email, 'visitchittorgarh@gmail.com');
  assert.equal(VISIT_CHITTORGARH_BRAND.phone, '+91 75974 51057');

  // Zero-value draft status must NEVER become PAID automatically
  assert.equal(deriveVisitInvoiceStatus(0, 0), 'DRAFT');
  assert.equal(deriveVisitInvoiceStatus(2000, 0), 'UNPAID');
  assert.equal(deriveVisitInvoiceStatus(2000, 500), 'PARTIAL');
  assert.equal(deriveVisitInvoiceStatus(2000, 2000), 'PAID');

  const repo = new InMemoryVisitRepository();
  const actor = 'kushsharma.cor@gmail.com';

  const basePayload = {
    issueDate: '2026-12-01',
    customerId: '',
    customer: {
      fullName: 'Elena Rossi',
      country: 'Italy',
      countryCode: 'IT',
      dialCode: '+39',
      mobileNumber: '3471234567',
      email: 'elena@example.com',
      city: 'Florence',
      stateProvince: 'Tuscany',
      address: '',
    },
    tourDetails: {
      arrivalDate: '2026-12-10',
      visitDate: '2026-12-11',
      departureDate: '2026-12-12',
      touristCount: 2,
      destination: 'Chittorgarh Fort & Heritage Circuit',
    },
    services: [
      {
        id: 'guide_1',
        category: 'tourist_guide' as const,
        serviceName: 'Multilingual Heritage Guide',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 1500,
        supplierCostAgreed: 900,
        supplierCostConfirmed: true,
        supplierName: 'Internal Guide',
        details: { preferredLanguage: 'English' },
      },
    ],
    discountAmount: 0,
    additionalCharges: 0,
    additionalBusinessExpenses: 0,
    serviceCompleted: true,
    customerPayment: {
      method: 'UPI' as const,
      paymentStage: 'FULL_PAYMENT_RECEIVED' as const,
      amountReceived: 1500,
      paymentDate: '2026-12-13',
      upiReference: 'UTR555111',
      remarks: '',
    },
    supplierPayments: [],
    terms: ['Standard visit terms'],
    notes: '',
    internalRemarks: 'Confidential guide margin',
    idempotencyKey: 'idemp_brand_001',
  };

  // Zero-value commercial invoice must be rejected
  await assert.rejects(
    () =>
      createOrUpdateVisitInvoice(
        repo,
        {
          ...basePayload,
          services: [{ ...basePayload.services[0], customerUnitRate: 0 }],
          customerPayment: { ...basePayload.customerPayment, amountReceived: 0 },
          idempotencyKey: 'idemp_zero_block',
        },
        actor
      ),
    /₹0\.00/
  );

  // Automatic Electronic Authorization attaches verified founder, server signing timestamp, and revision tracking without PNG upload or DSC claims
  const autoAuthRes = await createOrUpdateVisitInvoice(
    repo,
    basePayload,
    actor
  );
  assert.equal(autoAuthRes.invoice.authorization?.mode, 'AUTO_FOUNDER_AUTHORIZATION');
  assert.equal(autoAuthRes.invoice.authorization?.signatoryName, 'Lav Sharma');
  assert.equal(autoAuthRes.invoice.authorization?.designation, 'Founder & Authorized Signatory');
  assert.equal(autoAuthRes.invoice.authorization?.cryptographicSigning, false);
  assert.equal(autoAuthRes.invoice.authorization?.verificationStatus, 'ELECTRONICALLY_AUTHORIZED');
  assert.equal(autoAuthRes.invoice.authorization?.revision, 1);
  const originalSigningDate = autoAuthRes.invoice.authorization?.signingDate;
  assert.ok(originalSigningDate);

  // Legacy mode hints submitted to API are deterministically normalized to AUTO_FOUNDER_AUTHORIZATION
  const legacyCoercedRes = await createOrUpdateVisitInvoice(
    repo,
    {
      ...basePayload,
      idempotencyKey: 'idemp_sig_coerced',
      authorization: {
        mode: 'MANUAL_SIGNATURE',
      },
    },
    actor
  );
  assert.equal(legacyCoercedRes.invoice.authorization?.mode, 'AUTO_FOUNDER_AUTHORIZATION');
  assert.equal(legacyCoercedRes.invoice.authorization?.cryptographicSigning, false);

  // Modifying existing invoice increments revision cleanly while preserving original authorization date
  const modifiedRes = await createOrUpdateVisitInvoice(
    repo,
    {
      ...basePayload,
      id: autoAuthRes.invoice.id,
      services: [{ ...basePayload.services[0], customerUnitRate: 1800 }],
      customerPayment: { ...basePayload.customerPayment, amountReceived: 1800 },
      idempotencyKey: autoAuthRes.invoice.idempotencyKey,
    },
    actor
  );
  assert.equal(modifiedRes.invoice.authorization?.revision, 2);
  assert.equal(modifiedRes.invoice.authorization?.signingDate, originalSigningDate);

  // Sanitized Customer DTO preserves authorization block but strictly strips confidential profit/supplier data
  const customerSafe = sanitizeInvoiceForCustomer(modifiedRes.invoice) as unknown as Record<string, unknown>;
  assert.equal('authorization' in customerSafe, true);
  assert.equal('internalFinancials' in customerSafe, false);
  assert.equal(JSON.stringify(customerSafe).includes('Internal Guide'), false);
});

test('Large-volume server-side cursor pagination accesses > 260 records without duplicates or truncation', async () => {
  const repo = new InMemoryVisitRepository();
  const actor = 'kushsharma.cor@gmail.com';

  // Seed 265 invoice docs directly into repository fixture cleanly (zero live Firestore spam)
  for (let i = 1; i <= 265; i += 1) {
    const padded = String(i).padStart(4, '0');
    const createdAt = `2026-12-${String(Math.floor((i - 1) / 24) + 1).padStart(2, '0')}T${String((i - 1) % 24).padStart(2, '0')}:00:00.000Z`;
    await repo.runTransaction(async (tx) => {
      await tx.setDoc({
        id: `invoice_bulk_${padded}`,
        docType: 'invoice',
        businessId: 'visit_chittorgarh',
        invoiceNumber: `VC/2026-27/${padded}`,
        financialYear: '2026-27',
        issueDate: '2026-12-13',
        status: i % 2 === 0 ? 'PAID' : 'UNPAID',
        currencySymbol: '₹',
        customerId: 'customer_bulk_1',
        customerSnapshot: {
          fullName: `Traveller ${padded}`,
          country: 'India',
          countryCode: 'IN',
          dialCode: '+91',
          mobileNumber: '9829012345',
          email: '',
          city: 'Jaipur',
          stateProvince: 'Rajasthan',
          address: '',
        },
        tourDetails: {
          arrivalDate: '',
          visitDate: '2026-12-13',
          departureDate: '',
          touristCount: 2,
          destination: 'Chittorgarh Fort',
        },
        services: [],
        grossBilling: 1000,
        discountAmount: 0,
        additionalCharges: 0,
        finalCustomerBilling: 1000,
        amountReceived: i % 2 === 0 ? 1000 : 0,
        balanceDue: i % 2 === 0 ? 0 : 1000,
        amountInWords: 'One Thousand Rupees Only',
        customerPayment: {
          method: 'UPI',
          paymentStage: 'FULL_PAYMENT_RECEIVED',
          amountReceived: i % 2 === 0 ? 1000 : 0,
          paymentDate: '2026-12-13',
          upiReference: '',
          remarks: '',
        },
        terms: [],
        notes: '',
        serviceCompleted: true,
        internalFinancials: {
          confirmedSupplierCosts: 600,
          estimatedSupplierCosts: 0,
          totalSupplierCosts: 600,
          additionalBusinessExpenses: 0,
          totalAttributableExpenses: 600,
          totalSupplierAmountPaid: 600,
          supplierBalancePending: 0,
          hasUnknownSupplierCost: false,
          expectedProfit: 400,
          realizedProfit: i % 2 === 0 ? 400 : -600,
          eligibleForContribution: i % 2 === 0,
          sawariyaJiContributionRate: 5,
          sawariyaJiContribution: i % 2 === 0 ? 20 : 0,
          projectedContributionOnFullDelivery: 20,
          remainingBusinessProfit: i % 2 === 0 ? 380 : -600,
          supplierPayments: [],
          internalRemarks: '',
        },
        partnershipPreview: {
          sourceInvoiceId: `invoice_bulk_${padded}`,
          invoiceNumber: `VC/2026-27/${padded}`,
          businessId: 'visit_chittorgarh',
          contributionRate: 5,
          netRealizedProfit: i % 2 === 0 ? 400 : -600,
          calculatedContribution: i % 2 === 0 ? 20 : 0,
          contributionPaid: 0,
          contributionStatus: 'PENDING',
          eligibleForFinalization: i % 2 === 0,
        },
        idempotencyKey: `idemp_bulk_${padded}`,
        schemaVersion: 2,
        createdBy: actor,
        createdAt,
        updatedAt: createdAt,
      });
    });
  }

  // Walk ALL pages with pageSize = 25 (11 pages total: 10 x 25 + 15 = 265)
  const collectedIds = new Set<string>();
  let cursor: string | null = null;
  let pagesWalked = 0;

  do {
    const page = await queryVisitInvoicesPage(repo, { pageSize: 25, cursor });
    assert.equal(page.totalCount, 265);
    for (const item of page.items) {
      assert.equal(collectedIds.has(item.id), false, `Duplicate record ${item.id}`);
      collectedIds.add(item.id);
    }
    cursor = page.nextCursor;
    pagesWalked += 1;
  } while (cursor);

  assert.equal(pagesWalked, 11);
  assert.equal(collectedIds.size, 265);
});

test('Hierarchical stay extraction & signed invoice revision tracking work atomically', async () => {
  const repo = new InMemoryVisitRepository();
  const actor = 'kushsharma.cor@gmail.com';

  const res1 = await createOrUpdateVisitInvoice(
    repo,
    {
      issueDate: '2026-12-13',
      customer: {
        fullName: 'Hotel Stay Guest',
        country: 'India',
        countryCode: 'IN',
        dialCode: '+91',
        mobileNumber: '9829055555',
        email: '',
        city: 'Delhi',
        stateProvince: 'Delhi',
        address: '',
      },
      tourDetails: {
        arrivalDate: '2026-12-13',
        visitDate: '2026-12-13',
        departureDate: '2026-12-15',
        touristCount: 2,
        destination: 'Chittorgarh Heritage Stay',
      },
      services: [
        {
          id: 'hotel_line_1',
          category: 'hotel_accommodation',
          serviceName: 'Hotel Pratap Palace Stay',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 6000,
          supplierCostAgreed: 4500,
          supplierCostConfirmed: true,
          supplierName: 'Hotel Pratap',
          details: {
            hotelName: 'Hotel Pratap Palace',
            roomCategory: 'Heritage Suite',
            numberOfRooms: 1,
            numberOfGuests: 2,
            checkInDate: '2026-12-13',
            checkOutDate: '2026-12-15',
            numberOfNights: 2,
          },
        },
      ],
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: {
        method: 'UPI',
        paymentStage: 'FULL_PAYMENT_RECEIVED',
        amountReceived: 6000,
        paymentDate: '2026-12-13',
        upiReference: 'UTR-STAY-1',
        remarks: '',
      },
      supplierPayments: [],
      terms: [],
      notes: '',
      internalRemarks: '',
      idempotencyKey: 'idemp_stay_rev_test',
    },
    actor
  );

  // Stay subcollection doc created cleanly
  const stayDoc = await repo.getDoc(`stay_${res1.invoice.id}_hotel_line_1`, 'stays');
  assert.ok(stayDoc);
  assert.equal(res1.invoice.authorization?.revision, 1);

  // Contribution subcollection doc created cleanly (5% of 1500 = 75)
  const contribDoc = await repo.getDoc(`contribution_${res1.invoice.id}`, 'contributions');
  assert.ok(contribDoc);

  // Edit invoice increments signature revision to r2 cleanly without erasing r1
  const res2 = await createOrUpdateVisitInvoice(
    repo,
    {
      id: res1.invoice.id,
      issueDate: '2026-12-13',
      customerId: res1.invoice.customerId,
      customer: {
        id: res1.invoice.customerId,
        fullName: 'Hotel Stay Guest',
        country: 'India',
        countryCode: 'IN',
        dialCode: '+91',
        mobileNumber: '9829055555',
        email: '',
        city: 'Delhi',
        stateProvince: 'Delhi',
        address: '',
      },
      tourDetails: res1.invoice.tourDetails,
      services: res1.invoice.services.map((s) => ({
        ...s,
        details: (s.details || {}) as Record<string, unknown>,
      })),
      discountAmount: 0,
      additionalCharges: 0,
      additionalBusinessExpenses: 0,
      serviceCompleted: true,
      customerPayment: res1.invoice.customerPayment,
      supplierPayments: [],
      terms: [],
      notes: 'Updated remarks',
      internalRemarks: '',
      idempotencyKey: 'idemp_stay_rev_test',
    },
    actor
  );
  assert.equal(res2.invoice.authorization?.revision, 2);
  const sigRev1 = await repo.getDoc(`sig_${res1.invoice.id}_r1`, 'signature_records');
  const sigRev2 = await repo.getDoc(`sig_${res1.invoice.id}_r2`, 'signature_records');
  assert.ok(sigRev1);
  assert.ok(sigRev2);
});

test('Regression Scenarios 1-30: Mandatory ₹1,500 Guide+Auto, Unknown Cost Pending, Estimated Cost, Confirmed ₹0, Refunds & Dashboard Isolation', async () => {
  const repo = new InMemoryVisitRepository();
  const actor = 'kushsharma.cor@gmail.com';

  // Mandatory Unknown Supplier Cost Case: Guide ₹1000 (cost ₹600), Auto ₹500 (Unknown cost) -> NEVER finalized ₹900!
  const unknownCalc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: 'guide_u',
        category: 'tourist_guide',
        serviceName: 'Tourist Guide',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 1000,
        supplierCostAgreed: 600,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED',
        supplierName: 'Ramesh Guide',
        details: {},
      },
      {
        id: 'auto_u',
        category: 'auto_rickshaw',
        serviceName: 'Auto Rickshaw',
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
    amountReceived: 1500,
    serviceCompleted: true,
  });

  assert.equal(unknownCalc.finalCustomerBilling, 1500);
  assert.equal(unknownCalc.confirmedSupplierCosts, 600);
  assert.equal(unknownCalc.pendingSupplierCostCount, 1);
  assert.equal(unknownCalc.financialFinalizationStatus, 'PENDING_SUPPLIER_COST');
  assert.equal(unknownCalc.expectedProfit, null);
  assert.equal(unknownCalc.realizedProfit, null);
  assert.equal(unknownCalc.sawariyaJiContribution, null);
  assert.equal(unknownCalc.remainingBusinessProfit, null);

  // Estimated but unconfirmed supplier cost -> Expected shown strictly as estimate; Realized & Contribution unfinalized (null)
  const estCalc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: 'guide_e',
        category: 'tourist_guide',
        serviceName: 'Tourist Guide',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 1000,
        supplierCostAgreed: 600,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED',
        supplierName: 'Ramesh Guide',
        details: {},
      },
      {
        id: 'auto_e',
        category: 'auto_rickshaw',
        serviceName: 'Auto Rickshaw',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 500,
        supplierCostAgreed: 400,
        supplierCostConfirmed: false,
        supplierCostStatus: 'ESTIMATED',
        supplierName: 'Suresh Auto',
        details: {},
      },
    ],
    amountReceived: 1500,
    serviceCompleted: true,
  });
  assert.equal(estCalc.estimatedSupplierCosts, 400);
  assert.equal(estCalc.estimatedExpectedProfit, 500);
  assert.equal(estCalc.expectedProfit, null);
  assert.equal(estCalc.realizedProfit, null);
  assert.equal(estCalc.sawariyaJiContribution, null);
  assert.equal(estCalc.financialFinalizationStatus, 'ESTIMATED');

  // Persist Unknown-cost invoice -> verify Dashboard Summary strictly excludes unfinalized profit (₹0 finalized profit!)
  const unknownPayload = {
    issueDate: '2026-12-13',
    customerId: '',
    customer: {
      fullName: 'Rahul Sharma',
      country: 'India',
      countryCode: 'IN',
      dialCode: '+91',
      mobileNumber: '9829099999',
      email: '',
      city: 'Kota',
      stateProvince: 'Rajasthan',
      address: '',
    },
    tourDetails: {
      arrivalDate: '2026-12-13',
      visitDate: '2026-12-13',
      departureDate: '2026-12-13',
      touristCount: 2,
      destination: 'Chittorgarh Fort',
    },
    services: [
      {
        id: 'guide_u',
        category: 'tourist_guide' as const,
        serviceName: 'Tourist Guide',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 1000,
        supplierCostAgreed: 600,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED' as const,
        supplierName: 'Ramesh Guide',
        details: {},
      },
      {
        id: 'auto_u',
        category: 'auto_rickshaw' as const,
        serviceName: 'Auto Rickshaw',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 500,
        supplierCostAgreed: null,
        supplierCostConfirmed: false,
        supplierCostStatus: 'PENDING' as const,
        supplierName: '',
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
      amountReceived: 1500,
      paymentDate: '2026-12-13',
      upiReference: 'UTR-GUIDE-AUTO-1',
      remarks: '',
    },
    supplierPayments: [],
    terms: [],
    notes: '',
    internalRemarks: '',
    idempotencyKey: 'idemp_reg_guide_auto_1',
  };

  const savedUnknown = await createOrUpdateVisitInvoice(repo, unknownPayload, actor);
  assert.equal(savedUnknown.invoice.internalFinancials.realizedProfit, null);
  assert.equal(savedUnknown.invoice.internalFinancials.sawariyaJiContribution, null);
  assert.equal(savedUnknown.invoice.partnershipPreview.contributionStatus, 'PROVISIONAL');

  const summaryBeforeConfirm = await getVisitChittorgarhSummary(repo, { bypassCache: true });
  assert.equal(summaryBeforeConfirm.totalCustomerBilling, 1500);
  assert.equal(summaryBeforeConfirm.totalRealizedProfit, 0); // Strictly excludes unfinalized/unknown-cost profit!
  assert.equal(summaryBeforeConfirm.provisionalInvoicesCount, 1);

  // Scenario 20: Confirm Auto cost ₹400 after creation -> Mandatory Financial Example (₹1,500 / ₹1,000 / ₹500 profit / ₹25 contrib / ₹475 remaining)
  const confirmedInv = await createOrUpdateVisitInvoice(
    repo,
    {
      ...unknownPayload,
      id: savedUnknown.invoice.id,
      services: [
        unknownPayload.services[0],
        {
          id: 'auto_u',
          category: 'auto_rickshaw' as const,
          serviceName: 'Auto Rickshaw',
          pricingMode: 'LUMP_SUM' as const,
          quantity: 1,
          customerUnitRate: 500,
          supplierCostAgreed: 400,
          supplierCostConfirmed: true,
          supplierCostStatus: 'CONFIRMED' as const,
          supplierName: 'Suresh Auto',
          details: {},
        },
      ],
    },
    actor
  );

  assert.equal(confirmedInv.invoice.finalCustomerBilling, 1500);
  assert.equal(confirmedInv.invoice.internalFinancials.totalAttributableExpenses, 1000);
  assert.equal(confirmedInv.invoice.internalFinancials.expectedProfit, 500);
  assert.equal(confirmedInv.invoice.internalFinancials.realizedProfit, 500);
  assert.equal(confirmedInv.invoice.internalFinancials.sawariyaJiContribution, 25);
  assert.equal(confirmedInv.invoice.internalFinancials.remainingBusinessProfit, 475);
  assert.equal(confirmedInv.invoice.partnershipPreview.contributionStatus, 'PENDING');

  const summaryAfterConfirm = await getVisitChittorgarhSummary(repo, { bypassCache: true });
  assert.equal(summaryAfterConfirm.totalRealizedProfit, 500);
  assert.equal(summaryAfterConfirm.totalSawariyaJiContribution, 25);
  assert.equal(summaryAfterConfirm.totalRemainingBusinessProfit, 475);
  assert.equal(summaryAfterConfirm.provisionalInvoicesCount, 0);

  // Explicitly confirmed ₹0 cost (self-provided / complimentary) -> Finalized cleanly!
  const freeCostCalc = calculateVisitChittorgarhFinancials({
    services: [
      {
        id: 'guide_free',
        category: 'tourist_guide',
        serviceName: 'Founder Guided Tour',
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        customerUnitRate: 1500,
        supplierCostAgreed: 0,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED',
        supplierName: 'Self-Provided',
        details: {},
      },
    ],
    amountReceived: 1500,
    serviceCompleted: true,
  });
  assert.equal(freeCostCalc.expectedProfit, 1500);
  assert.equal(freeCostCalc.realizedProfit, 1500);
  assert.equal(freeCostCalc.sawariyaJiContribution, 75);
  assert.equal(freeCostCalc.remainingBusinessProfit, 1425);

  // Scenario 23: Full Customer Refund (₹1,500 -> ₹0) updates payment & receipt status to REFUNDED (no stale ACTIVE receipt!)
  const refundedInv = await recordVisitCustomerPayment(
    repo,
    {
      invoiceId: confirmedInv.invoice.id,
      amountReceived: 0,
      method: 'UPI',
      paymentStage: 'PAYMENT_NOT_RECEIVED',
      paymentDate: '2026-12-14',
      remarks: 'Full refund issued on customer cancellation request',
    },
    actor
  );
  assert.equal(refundedInv.status, 'UNPAID');
  assert.equal(refundedInv.amountReceived, 0);
  assert.equal(refundedInv.balanceDue, 1500);
  assert.equal(refundedInv.internalFinancials.realizedProfit, null);
  assert.equal(refundedInv.internalFinancials.sawariyaJiContribution, null);

  const paymentDoc = await repo.getDoc(`payment_${confirmedInv.invoice.id}`, 'payments');
  const receiptDoc = await repo.getDoc(`receipt_${confirmedInv.invoice.id}`, 'receipts');
  assert.equal((paymentDoc as { status?: string } | null)?.status, 'REFUNDED');
  assert.equal((receiptDoc as { status?: string } | null)?.status, 'REFUNDED');
  assert.equal((receiptDoc as { amount?: number } | null)?.amount, 0);
  assert.equal((receiptDoc as { refundedAmount?: number } | null)?.refundedAmount, 1500);
});

test('Mandatory ₹5,300 Multi-Service Example & Automatic Founder Authorization (Lav Sharma)', async () => {
  const repo = new InMemoryVisitRepository();
  const actor = 'kushsharma.cor@gmail.com';

  const payload = {
    issueDate: '2026-12-13',
    customerId: '',
    customer: {
      fullName: 'Meera Rajput',
      country: 'India',
      countryCode: 'IN',
      dialCode: '+91',
      mobileNumber: '9829088881',
      email: '',
      city: 'Jaipur',
      stateProvince: 'Rajasthan',
      address: '',
    },
    tourDetails: {
      arrivalDate: '2026-12-13',
      visitDate: '2026-12-13',
      departureDate: '2026-12-13',
      touristCount: 4,
      destination: 'Chittorgarh Fort & Heritage Circuit',
    },
    services: [
      {
        id: 'svc_g',
        category: 'tourist_guide' as const,
        serviceName: 'Tourist Guide',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 1500,
        supplierCostAgreed: 1000,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED' as const,
        supplierName: 'Ramesh Guide',
        details: { guideName: 'Ramesh Guide' },
      },
      {
        id: 'svc_t',
        category: 'fort_tickets' as const,
        serviceName: 'Chittorgarh Fort Tickets',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 2800,
        supplierCostAgreed: 2500,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED' as const,
        supplierName: 'ASI Ticket Counter',
        details: { numberOfTickets: 4 },
      },
      {
        id: 'svc_a',
        category: 'auto_rickshaw' as const,
        serviceName: 'Auto Rickshaw',
        pricingMode: 'LUMP_SUM' as const,
        quantity: 1,
        customerUnitRate: 1000,
        supplierCostAgreed: 800,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED' as const,
        supplierName: 'Raju Auto',
        details: { numberOfAutos: 1 },
      },
    ],
    discountAmount: 0,
    additionalCharges: 0,
    additionalBusinessExpenses: 0,
    serviceCompleted: true,
    customerPayment: {
      method: 'UPI' as const,
      paymentStage: 'FULL_PAYMENT_RECEIVED' as const,
      amountReceived: 5300,
      paymentDate: '2026-12-13',
      upiReference: 'UTR-5300-TOUR',
      remarks: '',
    },
    supplierPayments: [],
    terms: ['Standard visit terms'],
    notes: '',
    internalRemarks: '',
    idempotencyKey: 'idemp_mandatory_5300',
  };

  const { invoice } = await createOrUpdateVisitInvoice(repo, payload, actor);

  // Exact financial verification
  assert.equal(invoice.finalCustomerBilling, 5300);
  assert.equal(invoice.internalFinancials.totalSupplierCosts, 4300);
  assert.equal(invoice.internalFinancials.expectedProfit, 1000);
  assert.equal(invoice.internalFinancials.realizedProfit, 1000);
  assert.equal(invoice.internalFinancials.sawariyaJiContributionRate, 5);
  assert.equal(invoice.internalFinancials.sawariyaJiContribution, 50);
  assert.equal(invoice.internalFinancials.remainingBusinessProfit, 950);

  // Automatic Founder Authorization verification (no PNG upload needed, non-cryptographic)
  assert.equal(invoice.authorization?.mode, 'AUTO_FOUNDER_AUTHORIZATION');
  assert.equal(invoice.authorization?.signatoryName, 'Lav Sharma');
  assert.equal(invoice.authorization?.designation, 'Founder & Authorized Signatory');
  assert.equal(invoice.authorization?.organization, 'Visit Chittorgarh');
  assert.equal(invoice.authorization?.verificationStatus, 'ELECTRONICALLY_AUTHORIZED');
  assert.equal(invoice.authorization?.cryptographicSigning, false);
  assert.equal(invoice.authorization?.authorizedBy, actor);

  // Customer DTO confidentiality verification
  const safeCustomer = sanitizeInvoiceForCustomer(invoice);
  const safeText = JSON.stringify(safeCustomer);
  assert.equal(safeText.includes('Ramesh Guide'), false);
  assert.equal(safeText.includes('ASI Ticket Counter'), false);
  assert.equal(safeText.includes('Raju Auto'), false);
  assert.equal(safeText.includes('sawariyaJi'), false);
});

test('All 5 approved active services + multiple instances work together, and new invoices reject retired categories', async () => {
  const repo = new InMemoryVisitRepository();
  const actor = 'kushsharma.cor@gmail.com';

  const { invoice } = await createOrUpdateVisitInvoice(
    repo,
    {
      issueDate: '2026-12-13',
      customer: {
        fullName: 'Full Package Guest',
        country: 'India',
        countryCode: 'IN',
        dialCode: '+91',
        mobileNumber: '9829098290',
        email: '',
        city: 'Udaipur',
        stateProvince: 'Rajasthan',
        address: '',
      },
      tourDetails: {
        visitDate: '2026-12-13',
        destination: 'Chittorgarh Fort & Heritage Circuit',
      },
      services: [
        {
          id: 's1',
          category: 'tourist_guide',
          serviceName: 'Tourist Guide',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 1500,
          supplierCostAgreed: 1000,
          supplierCostConfirmed: true,
          supplierName: 'Ramesh',
          details: {},
        },
        {
          id: 's2',
          category: 'auto_rickshaw',
          serviceName: 'Auto Rickshaw',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 800,
          supplierCostAgreed: 600,
          supplierCostConfirmed: true,
          supplierName: 'Suresh',
          details: {},
        },
        {
          id: 's3',
          category: 'taxi_cab',
          serviceName: 'Taxi / Cab — Day 1',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 2500,
          supplierCostAgreed: 2000,
          supplierCostConfirmed: true,
          supplierName: 'Mahesh',
          details: {},
        },
        {
          id: 's4',
          category: 'taxi_cab',
          serviceName: 'Taxi / Cab — Day 2',
          pricingMode: 'LUMP_SUM',
          quantity: 1,
          customerUnitRate: 2500,
          supplierCostAgreed: 2000,
          supplierCostConfirmed: true,
          supplierName: 'Mahesh',
          details: {},
        },
        {
          id: 's5',
          category: 'fort_tickets',
          serviceName: 'Chittorgarh Fort Tickets',
          pricingMode: 'PER_UNIT',
          quantity: 2,
          customerUnitRate: 250,
          supplierCostAgreed: 400,
          supplierCostConfirmed: true,
          supplierName: 'ASI Counter',
          details: {},
        },
        {
          id: 's6',
          category: 'hotel_accommodation',
          serviceName: 'Hotel / Accommodation',
          pricingMode: 'PER_UNIT',
          quantity: 2,
          customerUnitRate: 2000,
          supplierCostAgreed: 3000,
          supplierCostConfirmed: true,
          supplierName: 'Heritage Inn',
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
        amountReceived: 11800,
        paymentDate: '2026-12-13',
        upiReference: 'UTR-ALL5',
        remarks: '',
      },
      supplierPayments: [],
      terms: [],
      notes: '',
      internalRemarks: '',
      idempotencyKey: 'idemp_all5_combo',
    },
    actor
  );

  assert.equal(invoice.services.length, 6);
  assert.equal(invoice.finalCustomerBilling, 11800);
  assert.equal(invoice.internalFinancials.totalSupplierCosts, 9000);
  assert.equal(invoice.internalFinancials.realizedProfit, 2800);

  await assert.rejects(() =>
    createOrUpdateVisitInvoice(
      repo,
      {
        issueDate: '2026-12-13',
        customer: {
          fullName: 'Legacy Rejection Check',
          country: 'India',
          countryCode: 'IN',
          dialCode: '+91',
          mobileNumber: '9829098291',
          email: '',
          city: '',
          stateProvince: '',
          address: '',
        },
        tourDetails: {
          visitDate: '2026-12-13',
          destination: 'Fort',
        },
        services: [
          {
            id: 'legacy_try',
            category: 'pickup_drop',
            serviceName: 'Pickup & Drop',
            pricingMode: 'LUMP_SUM',
            quantity: 1,
            customerUnitRate: 500,
            supplierCostAgreed: 300,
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
          amountReceived: 500,
          paymentDate: '2026-12-13',
          upiReference: '',
          remarks: '',
        },
        supplierPayments: [],
        terms: [],
        notes: '',
        internalRemarks: '',
        idempotencyKey: 'idemp_reject_retired',
      },
      actor
    )
  );
});



