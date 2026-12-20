import assert from 'node:assert/strict';
import {
  deleteBusinessDomain,
  deleteBusinessMarketingExpense,
  deleteBusinessSubscription,
  getBusinessExpenseSummary,
  listBusinessDomains,
  listBusinessExpenses,
  listBusinessMarketingExpenses,
  listBusinessSubscriptions,
  recordDomainRenewal,
  recordSubscriptionRenewal,
  saveBusinessDomain,
  saveBusinessMarketingExpense,
  saveBusinessSubscription,
} from '../src/lib/business-expenses/expenseStore';

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS [${passed}]: ${name}`);
}

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FAIL-CLOSED: FIRESTORE_EMULATOR_HOST must be set.');
  }

  const today = new Date().toISOString().slice(0, 10);
  const in10Days = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const in375Days = new Date(Date.now() + 375 * 86400000).toISOString().slice(0, 10);

  const domRes = await saveBusinessDomain({
    businessId: 'visit_chittorgarh',
    domainName: 'testdomain.in',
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
    idempotencyKey: 'dom-life-1',
  });
  await check('Domain created with ₹500 purchase', () => assert.equal(domRes.domain.originalPurchaseAmount, 500));
  await check('Domain initial history has 1 item', () => assert.equal(domRes.domain.history.length, 1));
  await check('Auto-renew is disabled', () => assert.equal(domRes.domain.autoRenew, false));

  const domDup = await saveBusinessDomain({
    businessId: 'visit_chittorgarh',
    domainName: 'testdomain.in',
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
    idempotencyKey: 'dom-life-1',
  });
  await check('Duplicate domain idempotencyKey deduplicated', () => assert.equal(domDup.deduplicated, true));
  await check('Duplicate domain returns same ID', () => assert.equal(domDup.domain.id, domRes.domain.id));

  const domRen = await recordDomainRenewal({
    domainId: domRes.domain.id,
    businessId: 'visit_chittorgarh',
    renewalAmount: 800,
    paymentMethod: 'UPI',
    paymentDate: today,
    newExpirationDate: in375Days,
    notes: 'Year 2 renewal',
  });
  await check('Domain renewal appends history (2 items)', () => assert.equal(domRen.history.length, 2));
  await check('Domain expiration updated', () => assert.equal(domRen.expirationDate, in375Days));
  await check('Original ₹500 purchase preserved in history', () => assert.equal(domRen.history[0].amount, 500));
  await check('Renewal ₹800 recorded in history', () => assert.equal(domRen.history[1].amount, 800));

  const subRes = await saveBusinessSubscription({
    businessId: 'visit_chittorgarh',
    serviceName: 'Business Email',
    provider: 'Hostinger',
    accountEmail: 'kushsharma.cor@gmail.com',
    businessEmail: 'info@testdomain.in',
    plan: 'Business Starter',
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
    idempotencyKey: 'sub-life-1',
  });
  await check('Email created with ₹300 purchase', () => assert.equal(subRes.subscription.purchaseAmount, 300));
  await check('Email initial history has 1 item', () => assert.equal(subRes.subscription.history.length, 1));

  const subDup = await saveBusinessSubscription({
    businessId: 'visit_chittorgarh',
    serviceName: 'Business Email',
    provider: 'Hostinger',
    accountEmail: 'kushsharma.cor@gmail.com',
    businessEmail: 'info@testdomain.in',
    plan: 'Business Starter',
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
    idempotencyKey: 'sub-life-1',
  });
  await check('Duplicate email idempotencyKey deduplicated', () => assert.equal(subDup.deduplicated, true));

  const subRen = await recordSubscriptionRenewal({
    subscriptionId: subRes.subscription.id,
    businessId: 'visit_chittorgarh',
    renewalAmount: 400,
    paymentMethod: 'Card',
    paymentDate: today,
    newExpirationDate: in375Days,
    notes: 'Email renewal',
  });
  await check('Email renewal appends history (2 items)', () => assert.equal(subRen.history.length, 2));
  await check('Email expiration updated', () => assert.equal(subRen.expirationDate, in375Days));

  const mktRes = await saveBusinessMarketingExpense({
    businessId: 'visit_chittorgarh',
    campaignName: 'Fort Tour Search Ads',
    accountEmail: 'kushsharma.cor@gmail.com',
    paymentDate: today,
    amountPaid: 1000,
    paymentMethod: 'UPI',
    transactionReference: 'GADS-001',
    idempotencyKey: 'mkt-life-1',
  });
  await check('Marketing expense created with ₹1000', () => assert.equal(mktRes.marketingExpense.amountPaid, 1000));
  await check('Marketing platform is Google Ads', () => assert.equal(mktRes.marketingExpense.platform, 'Google Ads'));

  const mktDup = await saveBusinessMarketingExpense({
    businessId: 'visit_chittorgarh',
    campaignName: 'Fort Tour Search Ads',
    accountEmail: 'kushsharma.cor@gmail.com',
    paymentDate: today,
    amountPaid: 1000,
    paymentMethod: 'UPI',
    idempotencyKey: 'mkt-life-1',
  });
  await check('Duplicate marketing idempotencyKey deduplicated', () => assert.equal(mktDup.deduplicated, true));

  const mktEdit = await saveBusinessMarketingExpense({
    id: mktRes.marketingExpense.id,
    businessId: 'visit_chittorgarh',
    campaignName: 'Fort Tour Search Ads (Edited)',
    accountEmail: 'kushsharma.cor@gmail.com',
    paymentDate: today,
    amountPaid: 1200,
    paymentMethod: 'UPI',
  });
  await check('Marketing expense edited to ₹1200', () => assert.equal(mktEdit.marketingExpense.amountPaid, 1200));

  const concurrent = await Promise.all(
    Array.from({ length: 5 }, () =>
      saveBusinessMarketingExpense({
        businessId: 'visit_chittorgarh',
        campaignName: 'Concurrent Campaign',
        accountEmail: 'kushsharma.cor@gmail.com',
        paymentDate: today,
        amountPaid: 200,
        paymentMethod: 'UPI',
        idempotencyKey: 'mkt-concurrent-1',
      })
    )
  );
  const uniqueConcurrentIds = new Set(concurrent.map((c) => c.marketingExpense.id));
  await check('5 concurrent duplicate submissions produce 1 record', () => assert.equal(uniqueConcurrentIds.size, 1));

  const entries = await listBusinessExpenses();
  const summary = await getBusinessExpenseSummary();
  await check('Expense Register has 6 synced entries', () => assert.equal(entries.length, 6));
  await check('Total Expenditure = ₹3,400', () => assert.equal(summary.totalExpenditure, 3400));
  await check('Current Month = ₹3,400', () => assert.equal(summary.currentMonthExpenses, 3400));
  await check('Current FY = ₹3,400', () => assert.equal(summary.currentFyExpenses, 3400));
  await check('Pending Payments = ₹0', () => assert.equal(summary.pendingPayments, 0));
  await check('Consolidated summary identical across workspaces', async () => {
    const s2 = await getBusinessExpenseSummary('chittortech');
    assert.equal(s2.totalExpenditure, summary.totalExpenditure);
  });

  await deleteBusinessDomain(domRes.domain.id, 'visit_chittorgarh');
  await deleteBusinessSubscription(subRes.subscription.id, 'visit_chittorgarh');
  await deleteBusinessMarketingExpense(mktRes.marketingExpense.id);
  await deleteBusinessMarketingExpense(concurrent[0].marketingExpense.id);

  const entriesAfter = await listBusinessExpenses();
  const domAfter = await listBusinessDomains();
  const subAfter = await listBusinessSubscriptions();
  const mktAfter = await listBusinessMarketingExpenses();
  const summaryAfter = await getBusinessExpenseSummary();

  await check('All domain records deleted', () => assert.equal(domAfter.length, 0));
  await check('All email records deleted', () => assert.equal(subAfter.length, 0));
  await check('All marketing records deleted', () => assert.equal(mktAfter.length, 0));
  await check('Zero orphaned Expense Register entries', () => assert.equal(entriesAfter.length, 0));
  await check('Total Expenditure reconciled to ₹0', () => assert.equal(summaryAfter.totalExpenditure, 0));

  console.log(`\nALL ${passed} AUTOMATED EMULATOR REGRESSION TESTS PASSED`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

