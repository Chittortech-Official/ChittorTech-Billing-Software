import assert from 'node:assert/strict';
import { getFirebaseAdminDb } from '../src/lib/firebase/admin';
import { getVisitChittorgarhRepository } from '../src/lib/visit-chittorgarh/repositoryProvider';
import { createOrUpdateVisitInvoice } from '../src/lib/visit-chittorgarh/invoiceStore';
import { recordVisitCustomerPayment } from '../src/lib/visit-chittorgarh/paymentStore';

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FAIL-CLOSED: FIRESTORE_EMULATOR_HOST must be set.');
  }
  const db = getFirebaseAdminDb();
  if (!db) throw new Error('Emulator DB unavailable');
  const vcWs = db.collection('visit_chittorgarh_billing').doc('workspace');
  const repo = getVisitChittorgarhRepository();

  // 1. New 10% invoice: ₹1,500 billing, ₹1,105 cost, ₹375 initial payment -> ₹39.50 @ 10%
  const created10 = await createOrUpdateVisitInvoice(
    repo,
    {
      issueDate: '2026-12-27',
      customer: { id: 'cust_pay_10', fullName: 'Varun Test', mobileNumber: '9999999999' },
      tourDetails: { visitDate: '2026-12-27', visitStartDate: '2026-12-27', visitEndDate: '2026-12-27', destination: 'Chittorgarh Fort' },
      services: [{ id: 'svc_1', category: 'tourist_guide', serviceName: 'Guide', quantity: 1, customerUnitRate: 1500, supplierCostAgreed: 1105 }],
      additionalBusinessExpenses: 0,
      customerPayment: { amountReceived: 375, method: 'UPI', paymentStage: 'ADVANCE_RECEIVED', paymentDate: '2026-12-27' },
      idempotencyKey: 'pay_life_10_init',
      isTest: true,
    } as any,
    'test@chittortech.in'
  );
  assert.equal(created10.invoice.balanceDue, 1125);
  assert.equal(created10.invoice.internalFinancials.sawariyaJiContributionRate, 10);
  assert.equal(created10.invoice.internalFinancials.sawariyaJiContribution, 39.5);
  console.log('PASS [1]: New 10% invoice initial ₹375 payment -> 10%, ₹39.50, ₹1,125 due');

  // 2. Record remaining ₹1,125 payment (new total received ₹1,500) via recordVisitCustomerPayment
  await recordVisitCustomerPayment(
    repo,
    {
      invoiceId: created10.invoice.id,
      amountReceived: 1500,
      method: 'UPI',
      paymentStage: 'FULL_PAYMENT_RECEIVED',
      paymentDate: '2026-12-27',
    },
    'test@chittortech.in'
  );

  const inv10Snap = await vcWs.collection('invoices').doc(created10.invoice.id).get();
  const inv10 = inv10Snap.data()!;
  assert.equal(inv10.status, 'PAID');
  assert.equal(inv10.balanceDue, 0);
  assert.equal(inv10.internalFinancials.sawariyaJiContributionRate, 10);
  assert.equal(inv10.internalFinancials.sawariyaJiContribution, 39.5);

  const contrib10Snap = await vcWs.collection('contributions').doc(`contribution_${created10.invoice.id}`).get();
  assert.equal(contrib10Snap.data()?.appliedContributionRate, 10);
  assert.equal(contrib10Snap.data()?.calculatedContribution, 39.5);
  console.log('PASS [2]: New 10% invoice full ₹1,125 payment -> PAID, ₹0 due, 10% & ₹39.50 preserved');
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
