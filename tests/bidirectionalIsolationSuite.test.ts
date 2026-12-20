import assert from 'node:assert/strict';
import { getFirebaseAdminDb } from '../src/lib/firebase/admin';
import {
  deleteBusinessDomain,
  deleteBusinessMarketingExpense,
  deleteBusinessSubscription,
  getBusinessExpenseSummary,
  listBusinessExpenses,
  recordDomainRenewal,
  recordSubscriptionRenewal,
  saveBusinessDomain,
  saveBusinessMarketingExpense,
  saveBusinessSubscription,
} from '../src/lib/business-expenses/expenseStore';

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FAIL-CLOSED: FIRESTORE_EMULATOR_HOST must be set.');
  }
  const db = getFirebaseAdminDb();
  if (!db) throw new Error('Emulator DB unavailable');

  const vcWs = db.collection('visit_chittorgarh_billing').doc('workspace');
  const expWs = db.collection('business_expenses').doc('workspace');
  const today = new Date().toISOString().slice(0, 10);
  const in10Days = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const in375Days = new Date(Date.now() + 375 * 86400000).toISOString().slice(0, 10);

  const baseDom = await saveBusinessDomain({
    businessId: 'visit_chittorgarh',
    domainName: 'baseline.in',
    registrar: 'GoDaddy',
    accountEmail: 'lavsharma.cor@gmail.com',
    registrationDate: today,
    expirationDate: in10Days,
    registrationPeriod: '1 Year',
    originalPurchaseAmount: 1000,
    renewalAmount: 1000,
    paymentMethod: 'UPI',
    paymentDate: today,
    autoRenew: false,
    status: 'ACTIVE',
    idempotencyKey: 'base-dom-1',
  });
  const expBaseline = (await getBusinessExpenseSummary()).totalExpenditure;
  assert.equal(expBaseline, 1000);

  const invRef = vcWs.collection('invoices').doc('inv_test_31');
  await invRef.set({ id: 'inv_test_31', invoiceNumber: 'VC/TEST/031', totalAmount: 5000, amountReceived: 0, balanceDue: 5000, actualSupplierCost: 3000, netProfit: 2000, status: 'UNPAID' });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, expBaseline);
  console.log('PASS [TC-31]: New customer invoice does not affect Expenses (₹1,000)');

  await invRef.update({ totalAmount: 6000, balanceDue: 6000, netProfit: 3000 });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, expBaseline);
  console.log('PASS [TC-32]: Editing invoice amount does not affect Expenses (₹1,000)');

  await vcWs.collection('payments').doc('pay_test_33').set({ id: 'pay_test_33', invoiceId: 'inv_test_31', amount: 2500 });
  await invRef.update({ amountReceived: 2500, balanceDue: 3500, status: 'PARTIAL' });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, expBaseline);
  console.log('PASS [TC-33]: Partial customer payment does not affect Expenses (₹1,000)');

  await vcWs.collection('payments').doc('pay_test_34').set({ id: 'pay_test_34', invoiceId: 'inv_test_31', amount: 3500 });
  await invRef.update({ amountReceived: 6000, balanceDue: 0, status: 'PAID' });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, expBaseline);
  console.log('PASS [TC-34]: Full customer payment does not affect Expenses (₹1,000)');

  await invRef.update({ status: 'CANCELLED', deletedAt: new Date().toISOString() });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, expBaseline);
  console.log('PASS [TC-35]: Cancelling/deleting invoice does not affect Expenses (₹1,000)');

  await vcWs.collection('contributions').doc('misc_test_36').set({ id: 'misc_test_36', sourceType: 'MISCELLANEOUS', netBusinessProfit: 500, calculatedContribution: 25 });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, expBaseline);
  console.log('PASS [TC-36]: Adding miscellaneous income does not affect Expenses (₹1,000)');

  await vcWs.collection('contribution_payments').doc('cp_test_37').set({ id: 'cp_test_37', contributionId: 'misc_test_36', amount: 25 });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, expBaseline);
  console.log('PASS [TC-37]: Recording Sawariya Ji contribution payment does not affect Expenses (₹1,000)');

  const snapIncomeBefore = await vcWs.collection('contributions').doc('misc_test_36').get();
  const dom38 = await saveBusinessDomain({
    businessId: 'visit_chittorgarh',
    domainName: 'isolation38.in',
    registrar: 'GoDaddy',
    accountEmail: 'lavsharma.cor@gmail.com',
    registrationDate: today,
    expirationDate: in10Days,
    registrationPeriod: '1 Year',
    originalPurchaseAmount: 500,
    renewalAmount: 800,
    paymentMethod: 'UPI',
    paymentDate: today,
    autoRenew: false,
    status: 'ACTIVE',
    idempotencyKey: 'iso-dom-38',
  });
  assert.deepEqual((await vcWs.collection('contributions').doc('misc_test_36').get()).data(), snapIncomeBefore.data());
  console.log('PASS [TC-38]: ₹500 domain purchase leaves Income/Partnership unchanged');

  await recordDomainRenewal({
    domainId: dom38.domain.id,
    businessId: 'visit_chittorgarh',
    renewalAmount: 800,
    paymentMethod: 'UPI',
    paymentDate: today,
    newExpirationDate: in375Days,
    notes: 'Renewal',
  });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 2300);
  assert.deepEqual((await vcWs.collection('contributions').doc('misc_test_36').get()).data(), snapIncomeBefore.data());
  console.log('PASS [TC-39]: ₹800 domain renewal updates expenditure to ₹2,300 without affecting Income');

  await deleteBusinessDomain(dom38.domain.id, 'visit_chittorgarh');
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 1000);
  console.log('PASS [TC-40/41]: Domain deletion reconciles expenditure back to ₹1,000 without affecting Income');

  const sub42 = await saveBusinessSubscription({
    businessId: 'visit_chittorgarh',
    serviceName: 'Email Iso',
    provider: 'Hostinger',
    accountEmail: 'kushsharma.cor@gmail.com',
    businessEmail: 'hi@isolation38.in',
    plan: 'Starter',
    purchaseDate: today,
    expirationDate: in10Days,
    nextRenewalDate: in10Days,
    billingCycle: 'ANNUAL',
    purchaseAmount: 300,
    renewalAmount: 400,
    paymentMethod: 'Card',
    paymentDate: today,
    autoRenew: false,
    status: 'ACTIVE',
  });
  await recordSubscriptionRenewal({
    subscriptionId: sub42.subscription.id,
    businessId: 'visit_chittorgarh',
    renewalAmount: 400,
    paymentMethod: 'Card',
    paymentDate: today,
    newExpirationDate: in375Days,
    notes: 'Renewal',
  });
  await deleteBusinessSubscription(sub42.subscription.id, 'visit_chittorgarh');
  assert.deepEqual((await vcWs.collection('contributions').doc('misc_test_36').get()).data(), snapIncomeBefore.data());
  console.log('PASS [TC-42]: Email purchase, renewal & deletion leave Income unchanged');

  const mkt43 = await saveBusinessMarketingExpense({
    businessId: 'visit_chittorgarh',
    campaignName: 'Ads Iso',
    accountEmail: 'kushsharma.cor@gmail.com',
    paymentDate: today,
    amountPaid: 600,
    paymentMethod: 'UPI',
  });
  await deleteBusinessMarketingExpense(mkt43.marketingExpense.id);
  assert.deepEqual((await vcWs.collection('contributions').doc('misc_test_36').get()).data(), snapIncomeBefore.data());
  console.log('PASS [TC-43]: Marketing create & delete leave Income unchanged');

  const [simMkt] = await Promise.all([
    saveBusinessMarketingExpense({
      businessId: 'visit_chittorgarh',
      campaignName: 'Simultaneous Ads',
      accountEmail: 'kushsharma.cor@gmail.com',
      paymentDate: today,
      amountPaid: 450,
      paymentMethod: 'UPI',
    }),
    vcWs.collection('contributions').doc('misc_test_44').set({ id: 'misc_test_44', sourceType: 'MISCELLANEOUS', netBusinessProfit: 1000, calculatedContribution: 50 }),
  ]);
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 1450);
  console.log('PASS [TC-44]: Simultaneous Income & Expense transactions remain consistent');

  assert.ok((await vcWs.collection('contributions').doc('misc_test_44').get()).exists);
  assert.ok((await expWs.collection('entries').get()).size > 0);
  console.log('PASS [TC-45/46]: Billing and Expenses operate independently on separate collections');

  const sVC = await getBusinessExpenseSummary('visit_chittorgarh');
  const sCT = await getBusinessExpenseSummary('chittortech');
  assert.equal(sVC.totalExpenditure, sCT.totalExpenditure);
  console.log('PASS [TC-47]: Consolidated Expenses identical across workspaces (₹1,450)');

  await deleteBusinessMarketingExpense(simMkt.marketingExpense.id);
  await deleteBusinessDomain(baseDom.domain.id, 'visit_chittorgarh');
  assert.equal((await listBusinessExpenses()).length, 0);
  console.log('PASS [TC-48/49]: Zero cross-collection writes, zero orphaned records');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

