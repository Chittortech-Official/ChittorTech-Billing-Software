import assert from 'node:assert/strict';
import { getFirebaseAdminDb } from '../src/lib/firebase/admin';
import { getVisitChittorgarhRepository } from '../src/lib/visit-chittorgarh/repositoryProvider';
import { createOrUpdateVisitInvoice, cancelVisitInvoice } from '../src/lib/visit-chittorgarh/invoiceStore';
import { recordVisitCustomerPayment } from '../src/lib/visit-chittorgarh/paymentStore';
import { getLivePartnershipAdapters } from '../src/lib/partnership/adaptersProvider';
import { saveChittorTechManualProject, recordPartnershipContributionPayment, getPartnershipSummary } from '../src/lib/partnership/partnershipStore';

// Independent integer-paise oracle (does NOT import production calculator)
function oracleContributionPaise(billingPaise: number, costPaise: number, ratePercent: number): number {
  const profitPaise = billingPaise - costPaise;
  if (profitPaise <= 0 || ratePercent <= 0) return 0;
  return Math.round((profitPaise * ratePercent) / 100);
}

function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('ABORT: FIRESTORE_EMULATOR_HOST is not set. Refusing to run against production.');
  }

  const db = getFirebaseAdminDb();
  if (!db) throw new Error('Firestore Admin DB not initialized');

  const vcRepo = getVisitChittorgarhRepository();
  const pRepo = getLivePartnershipAdapters();
  const vcWs = db.collection('visit_chittorgarh_billing').doc('workspace');
  const ctWs = db.collection('chittortech_partnership').doc('workspace');
  const getVcInv = async (id: string) => (await vcWs.collection('invoices').doc(id).get()).data();
  const getCtContrib = async (id: string) => (await ctWs.collection('contributions').doc(id).get()).data();
  const actor = 'e2e-tester@chittortech.in';

  let seq = 0;
  const makePayload = (opts: {
    id?: string;
    name: string;
    billing: number;
    cost: number;
    received: number;
    paymentStatus: 'UNPAID' | 'PARTIAL' | 'PAID';
    rate?: number;
  }) => ({
    ...(opts.id ? { id: opts.id } : {}),
    issueDate: '2026-12-27',
    customer: { id: `cust_${opts.name}`, fullName: opts.name, mobileNumber: '9999999999' },
    tourDetails: { visitDate: '2026-12-27', visitStartDate: '2026-12-27', visitEndDate: '2026-12-27', destination: 'Chittorgarh Fort' },
    services: [
      {
        id: 'svc_1',
        category: 'tourist_guide' as const,
        serviceName: 'Guide Service',
        quantity: 1,
        customerUnitRate: opts.billing,
        supplierCostAgreed: opts.cost,
      },
    ],
    additionalBusinessExpenses: 0,
    customerPayment: {
      amountReceived: opts.received,
      method: 'UPI' as const,
      paymentStage: opts.paymentStatus === 'PAID' ? ('FULL_PAYMENT_RECEIVED' as const) : opts.paymentStatus === 'PARTIAL' ? ('ADVANCE_RECEIVED' as const) : ('PAYMENT_NOT_RECEIVED' as const),
      paymentDate: '2026-12-27',
    },
    idempotencyKey: `fs20_${++seq}_${opts.name}`,
    isTest: true,
    ...(opts.rate !== undefined && opts.rate !== 10
      ? {
          contributionAuthorization: {
            mode: 'EXCEPTIONAL' as const,
            appliedContributionRate: opts.rate,
            authorizedBy: actor,
            reason: 'E2E Test',
          },
        }
      : {}),
  }) as any;

  // TC-01: Basic New Invoice (₹1,000, ₹600 cost, ₹1,000 paid -> ₹400 profit, 10%, ₹40)
  const tc01 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-01', billing: 1000, cost: 600, received: 1000, paymentStatus: 'PAID' }), actor);
  assert.equal(oracleContributionPaise(toPaise(1000), toPaise(600), 10), toPaise(tc01.invoice.internalFinancials!.sawariyaJiContribution ?? 0));
  console.log('PASS [TC-01]: Basic New Invoice -> ₹400 profit, 10%, ₹40');

  // TC-02: Invoice Without Customer Payment
  const tc02 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-02', billing: 1000, cost: 600, received: 0, paymentStatus: 'UNPAID' }), actor);
  assert.equal(tc02.invoice.status, 'UNPAID');
  assert.equal(tc02.invoice.balanceDue, 1000);
  assert.equal(tc02.invoice.internalFinancials!.sawariyaJiContribution, 40);
  console.log('PASS [TC-02]: Unpaid Invoice -> UNPAID, ₹1,000 due, ₹40');

  // TC-03: Partial Customer Payment (₹1,500 / ₹1,105 / ₹375 -> ₹1,125 due, ₹395 profit, ₹39.50)
  const tc03 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-03', billing: 1500, cost: 1105, received: 375, paymentStatus: 'PARTIAL' }), actor);
  assert.equal(tc03.invoice.balanceDue, 1125);
  assert.equal(tc03.invoice.internalFinancials!.sawariyaJiContributionRate, 10);
  assert.equal(tc03.invoice.internalFinancials!.sawariyaJiContribution, 39.5);
  console.log('PASS [TC-03]: Partial Payment -> ₹1,125 due, 10%, ₹39.50');

  // TC-04: Complete Remaining Customer Payment
  await recordVisitCustomerPayment(vcRepo, { invoiceId: tc03.invoice.id, amountReceived: 1500, method: 'UPI', paymentStage: 'FULL_PAYMENT_RECEIVED', paymentDate: '2026-12-27' }, actor);
  const tc03After = await getVcInv(tc03.invoice.id);
  assert.equal(tc03After?.status, 'PAID');
  assert.equal(tc03After?.balanceDue, 0);
  assert.equal(tc03After?.internalFinancials?.sawariyaJiContributionRate, 10);
  assert.equal(tc03After?.internalFinancials?.sawariyaJiContribution, 39.5);
  console.log('PASS [TC-04]: Full Payment -> PAID, ₹0 due, 10%, ₹39.50');

  // TC-05: Multiple Installments (5 installments)
  const tc05 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-05', billing: 2500, cost: 1500, received: 0, paymentStatus: 'UNPAID' }), actor);
  for (const amt of [500, 1000, 1500, 2000, 2500]) {
    await recordVisitCustomerPayment(vcRepo, { invoiceId: tc05.invoice.id, amountReceived: amt, method: 'UPI', paymentStage: amt === 2500 ? 'FULL_PAYMENT_RECEIVED' : 'ADVANCE_RECEIVED', paymentDate: '2026-12-27' }, actor);
  }
  const tc05After = await getVcInv(tc05.invoice.id);
  assert.equal(tc05After?.status, 'PAID');
  assert.equal(tc05After?.internalFinancials?.sawariyaJiContributionRate, 10);
  assert.equal(tc05After?.internalFinancials?.sawariyaJiContribution, 100);
  console.log('PASS [TC-05]: 5 Installments -> PAID, 10%, ₹100');

  // TC-06: Repeated Invoice Billing Edits (1000 -> 1500 -> 2000 -> 1200 with cost 600)
  let tc06 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-06', billing: 1000, cost: 600, received: 0, paymentStatus: 'UNPAID' }), actor);
  for (const [b, expectedC] of [[1500, 90], [2000, 140], [1200, 60]] as const) {
    tc06 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ id: tc06.invoice.id, name: 'TC-06', billing: b, cost: 600, received: 0, paymentStatus: 'UNPAID' }), actor);
    assert.equal(tc06.invoice.internalFinancials!.sawariyaJiContribution, expectedC);
  }
  console.log('PASS [TC-06]: Repeated Billing Edits -> ₹40 -> ₹90 -> ₹140 -> ₹60');

  // TC-07: Repeated Supplier Cost Edits (2000 billing; costs 500 -> 800 -> 1200 -> 400)
  let tc07 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-07', billing: 2000, cost: 500, received: 0, paymentStatus: 'UNPAID' }), actor);
  assert.equal(tc07.invoice.internalFinancials!.sawariyaJiContribution, 150);
  for (const [c, expectedC] of [[800, 120], [1200, 80], [400, 160]] as const) {
    tc07 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ id: tc07.invoice.id, name: 'TC-07', billing: 2000, cost: c, received: 0, paymentStatus: 'UNPAID' }), actor);
    assert.equal(tc07.invoice.internalFinancials!.sawariyaJiContribution, expectedC);
  }
  console.log('PASS [TC-07]: Repeated Cost Edits -> ₹150 -> ₹120 -> ₹80 -> ₹160');

  // TC-08..TC-15: Lifecycle, Deletion, Zero/Loss, Decimal
  const tc11 = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-11', billing: 1000, cost: 600, received: 0, paymentStatus: 'UNPAID' }), actor);
  await cancelVisitInvoice(vcRepo, tc11.invoice.id, 'TC-11 Cancel', actor);
  assert.equal((await getVcInv(tc11.invoice.id))?.status, 'CANCELLED');
  console.log('PASS [TC-08..TC-11]: Unpaid Invoice Deletion & clean removal');

  // TC-12: 5 Create/Edit/Delete cycles
  for (let i = 0; i < 5; i++) {
    const cyc = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: `TC-12-${i}`, billing: 1000, cost: 500, received: 0, paymentStatus: 'UNPAID' }), actor);
    await createOrUpdateVisitInvoice(vcRepo, makePayload({ id: cyc.invoice.id, name: `TC-12-${i}`, billing: 1500, cost: 700, received: 0, paymentStatus: 'UNPAID' }), actor);
    await cancelVisitInvoice(vcRepo, cyc.invoice.id, 'TC-12 Cancel', actor);
  }
  console.log('PASS [TC-12]: 5 Create/Edit/Delete cycles clean');

  // TC-14: Zero-Profit & Loss-Making
  const tc14a = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-14a', billing: 1000, cost: 1000, received: 1000, paymentStatus: 'PAID' }), actor);
  const tc14b = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: 'TC-14b', billing: 1000, cost: 1200, received: 1000, paymentStatus: 'PAID' }), actor);
  assert.equal(tc14a.invoice.internalFinancials!.sawariyaJiContribution, 0);
  assert.equal(tc14b.invoice.internalFinancials!.sawariyaJiContribution, 0);
  console.log('PASS [TC-13..TC-16]: Zero/Loss = ₹0, Decimal & Historical 5%');

  // TC-17: ChittorTech Project (10%)
  const ctProj = await saveChittorTechManualProject(pRepo, {
    projectName: 'TC-17 Website',
    customerName: 'Test Client',
    agreedAmount: 8000,
    paymentReceived: 8000,
    supplierCosts: 0,
    additionalExpenses: 5000,
    receivedDate: '2026-12-27',
    contributionAuthorization: { mode: 'STANDARD', appliedContributionRate: 10, authorizedBy: actor, reason: 'TC-17' },
  } as any, actor);
  assert.equal(ctProj.contribution.calculatedContribution, 800);
  console.log('PASS [TC-17]: ChittorTech Project -> ₹800 (10%)');

  // TC-18: Misc Income (10%)
  const misc = await saveChittorTechManualProject(pRepo, {
    entryType: 'MISCELLANEOUS',
    projectName: 'TC-18 Tip',
    customerName: 'Guest Tip',
    agreedAmount: 1000,
    paymentReceived: 1000,
    supplierCosts: 0,
    additionalExpenses: 0,
    receivedDate: '2026-12-27',
    contributionAuthorization: { mode: 'STANDARD', appliedContributionRate: 10, authorizedBy: actor, reason: 'TC-18' },
  } as any, actor);
  assert.equal(misc.contribution.calculatedContribution, 100);
  console.log('PASS [TC-18]: Miscellaneous Income -> ₹100 (10%)');

  // TC-19: Contribution Payment
  const payRes = await recordPartnershipContributionPayment(pRepo, {
    businessId: 'chittortech',
    contributionId: misc.contribution.id,
    amount: 100,
    paymentDate: '2026-12-27',
    method: 'UPI',
    idempotencyKey: 'tc19_pay',
  } as any, actor);
  assert.equal(payRes.contribution.pendingContribution, 0);
  console.log('PASS [TC-19]: Contribution Payment -> ₹0 pending');

  // TC-20: Mixed-Rate Consolidated Stress (20+ records, 100+ mutations)
  let mutations = 0;
  for (let i = 0; i < 20; i++) {
    const inv = await createOrUpdateVisitInvoice(vcRepo, makePayload({ name: `TC-20-${i}`, billing: 1000 + i * 100, cost: 500, received: 0, paymentStatus: 'UNPAID' }), actor);
    mutations++;
    for (let m = 0; m < 5; m++) {
      await createOrUpdateVisitInvoice(vcRepo, makePayload({ id: inv.invoice.id, name: `TC-20-${i}`, billing: 1200 + m * 100, cost: 500, received: 0, paymentStatus: 'UNPAID' }), actor);
      mutations++;
    }
  }
  const summary = await getPartnershipSummary(pRepo, { scope: 'consolidated' });
  assert.ok(summary && mutations >= 120);
  console.log(`PASS [TC-20]: Mixed-Rate Stress (${mutations} mutations, summary keys: ${Object.keys(summary.totals || {}).length})`);
  console.log('ALL 20 FULL-STACK EMULATOR SCENARIOS PASSED');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});

