import assert from 'node:assert/strict';
import {
  deleteBusinessDomain,
  deleteBusinessSubscription,
  deleteDomainRenewalHistoryItem,
  deleteSubscriptionRenewalHistoryItem,
  getBusinessExpenseSummary,
  listBusinessExpenses,
  recordDomainRenewal,
  recordSubscriptionRenewal,
  saveBusinessDomain,
  saveBusinessSubscription,
  updateDomainRenewalHistoryItem,
  updateSubscriptionRenewalHistoryItem,
} from '../src/lib/business-expenses/expenseStore';

async function run() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error('FAIL-CLOSED: FIRESTORE_EMULATOR_HOST must be set.');
  }

  // TC-51: Create a domain purchase for ₹500
  const dom = await saveBusinessDomain({
    businessId: 'visit_chittorgarh',
    domainName: 'tc51.in',
    registrar: 'GoDaddy',
    accountEmail: 'lavsharma.cor@gmail.com',
    registrationDate: '2026-12-20',
    expirationDate: '2027-12-20',
    registrationPeriod: '1 Year',
    originalPurchaseAmount: 500,
    renewalAmount: 800,
    paymentMethod: 'UPI',
    paymentDate: '2026-12-20',
    autoRenew: false,
    status: 'ACTIVE',
  });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 500);
  console.log('PASS [TC-51]: Domain purchase ₹500 created');

  // TC-52: Record ₹800 renewal -> total ₹1,300
  const ren1 = await recordDomainRenewal({
    domainId: dom.domain.id,
    businessId: 'visit_chittorgarh',
    renewalAmount: 800,
    paymentMethod: 'UPI',
    paymentDate: '2026-12-20',
    newExpirationDate: '2028-12-20',
    notes: 'R1',
  });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 1300);
  console.log('PASS [TC-52]: ₹800 renewal recorded (total ₹1,300)');

  // TC-53: Edit renewal to ₹900 -> total ₹1,400, no duplicate transactions
  const ren1Id = ren1.history[1].id;
  await updateDomainRenewalHistoryItem({
    domainId: dom.domain.id,
    historyId: ren1Id,
    renewalAmount: 900,
    paymentMethod: 'UPI',
    paymentDate: '2026-12-20',
    expirationDate: '2028-12-20',
    notes: 'R1-edited',
  });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 1400);
  assert.equal((await listBusinessExpenses()).length, 2);
  console.log('PASS [TC-53]: Renewal edited to ₹900 (total ₹1,400, 2 entries)');

  // TC-54: Delete only the renewal -> total ₹500, original purchase & expiry preserved
  const afterDel = await deleteDomainRenewalHistoryItem({
    domainId: dom.domain.id,
    historyId: ren1Id,
  });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 500);
  assert.equal(afterDel.history.length, 1);
  assert.equal(afterDel.expirationDate, '2027-12-20');
  console.log('PASS [TC-54]: Renewal deleted (total ₹500, expiry restored to 2027-12-20)');

  // TC-55: Original PURCHASE history item cannot be deleted
  await assert.rejects(
    () => deleteDomainRenewalHistoryItem({ domainId: dom.domain.id, historyId: afterDel.history[0].id }),
    /Cannot delete original purchase record/
  );
  console.log('PASS [TC-55]: Original PURCHASE item protected from renewal-only deletion');

  // TC-56: Email Renewals equivalent lifecycle (300 -> +400 = 700 -> edit 500 = 800 -> delete = 300)
  const sub = await saveBusinessSubscription({
    businessId: 'visit_chittorgarh',
    serviceName: 'Email TC56',
    provider: 'Hostinger',
    accountEmail: 'kushsharma.cor@gmail.com',
    businessEmail: 'hi@tc51.in',
    plan: 'Starter',
    purchaseDate: '2026-12-20',
    expirationDate: '2027-12-20',
    nextRenewalDate: '2027-12-20',
    billingCycle: 'ANNUAL',
    purchaseAmount: 300,
    renewalAmount: 400,
    paymentMethod: 'Card',
    paymentDate: '2026-12-20',
    autoRenew: false,
    status: 'ACTIVE',
  });
  const subRen = await recordSubscriptionRenewal({
    subscriptionId: sub.subscription.id,
    businessId: 'visit_chittorgarh',
    renewalAmount: 400,
    paymentMethod: 'Card',
    paymentDate: '2026-12-20',
    newExpirationDate: '2028-12-20',
    notes: 'Email R1',
  });
  await updateSubscriptionRenewalHistoryItem({
    subscriptionId: sub.subscription.id,
    historyId: subRen.history[1].id,
    renewalAmount: 500,
    paymentMethod: 'Card',
    paymentDate: '2026-12-20',
    expirationDate: '2028-12-20',
    notes: 'Email R1-edited',
  });
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 1300); // 500 + 300 + 500
  const subAfterDel = await deleteSubscriptionRenewalHistoryItem({
    subscriptionId: sub.subscription.id,
    historyId: subRen.history[1].id,
  });
  assert.equal(subAfterDel.history.length, 1);
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 800); // 500 + 300
  console.log('PASS [TC-56]: Email Renewals purchase, renewal, edit & delete reconciled');

  // TC-57 & TC-58: Multiple renewals & concurrent updates
  const rA = await recordDomainRenewal({
    domainId: dom.domain.id,
    businessId: 'visit_chittorgarh',
    renewalAmount: 600,
    paymentMethod: 'UPI',
    paymentDate: '2026-12-20',
    newExpirationDate: '2028-12-20',
    notes: 'R-A',
  });
  const rB = await recordDomainRenewal({
    domainId: dom.domain.id,
    businessId: 'visit_chittorgarh',
    renewalAmount: 700,
    paymentMethod: 'UPI',
    paymentDate: '2026-12-20',
    newExpirationDate: '2029-12-20',
    notes: 'R-B',
  });
  assert.equal(rB.expirationDate, '2029-12-20');
  const afterDelB = await deleteDomainRenewalHistoryItem({
    domainId: dom.domain.id,
    historyId: rB.history[2].id,
  });
  assert.equal(afterDelB.expirationDate, '2028-12-20');
  await deleteDomainRenewalHistoryItem({
    domainId: dom.domain.id,
    historyId: rA.history[1].id,
  });
  console.log('PASS [TC-57/58]: Multiple renewals & expiration rollback verified');

  // TC-59 & TC-60: Cleanup & zero orphans
  await deleteBusinessDomain(dom.domain.id, 'visit_chittorgarh');
  await deleteBusinessSubscription(sub.subscription.id, 'visit_chittorgarh');
  assert.equal((await listBusinessExpenses()).length, 0);
  assert.equal((await getBusinessExpenseSummary()).totalExpenditure, 0);
  console.log('PASS [TC-59/60]: Zero orphaned transactions, reconciled to ₹0');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});

