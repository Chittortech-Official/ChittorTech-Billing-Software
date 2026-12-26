import { getIndianFinancialYear } from '../billing/gstEngine.ts';
import { getFirebaseAdminDb } from '../firebase/admin.ts';
import { generateSecureId } from '../mail/mailer.ts';
import { fromPaise, toPaise } from '../visit-chittorgarh/calculator.ts';
import { FirestoreUnavailableError } from '../visit-chittorgarh/repositoryProvider.ts';
import type {
  BusinessAssetDoc,
  BusinessDomainDoc,
  BusinessExpenseEntryDoc,
  BusinessExpenseSummary,
  BusinessMarketingExpenseDoc,
  BusinessSubscriptionDoc,
  RenewalHistoryItem,
  ExpenseBusinessId,
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  UpcomingRenewalItem,
} from './types.ts';

const COLLECTION_NAME = 'business_expenses';
const WORKSPACE_DOC_ID = 'workspace';

function getWorkspaceRef() {
  const db = getFirebaseAdminDb();
  if (!db) {
    throw new FirestoreUnavailableError('Database service is temporarily unavailable.');
  }
  return { db, ws: db.collection(COLLECTION_NAME).doc(WORKSPACE_DOC_ID) };
}

function getTodayIST(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = new Date(`${fromIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${toIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 9999;
  return Math.round((b - a) / 86_400_000);
}

export async function listBusinessExpenses(
  _businessId?: ExpenseBusinessId
): Promise<BusinessExpenseEntryDoc[]> {
  const { ws } = getWorkspaceRef();
  const snap = await ws.collection('entries').get();
  return snap.docs
    .map((d) => d.data() as BusinessExpenseEntryDoc)
    .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate) || b.createdAt.localeCompare(a.createdAt));
}

export async function saveBusinessExpenseEntry(input: {
  id?: string;
  businessId: ExpenseBusinessId;
  expenseName: string;
  category: string;
  purchaseDate: string;
  vendor: string;
  purchaseAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentStatus: ExpensePaymentStatus;
  paymentReference?: string;
  notes?: string;
  idempotencyKey?: string;
}): Promise<{ entry: BusinessExpenseEntryDoc; deduplicated: boolean }> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    if (!input.id && input.idempotencyKey) {
      const markerRef = ws.collection('settings').doc(`idemp_exp_${input.idempotencyKey}`);
      const markerSnap = await tx.get(markerRef);
      if (markerSnap.exists) {
        const existingId = String(markerSnap.data()?.entryId || '');
        const existingSnap = await tx.get(ws.collection('entries').doc(existingId));
        if (existingSnap.exists) {
          return { entry: existingSnap.data() as BusinessExpenseEntryDoc, deduplicated: true };
        }
      }
    }

    const entryId = input.id || generateSecureId('exp');
    const entryRef = ws.collection('entries').doc(entryId);
    const existingSnap = input.id ? await tx.get(entryRef) : null;
    if (input.id && !existingSnap?.exists) {
      throw new Error('Expense entry not found.');
    }
    const existing = existingSnap?.exists ? (existingSnap.data() as BusinessExpenseEntryDoc) : null;

    const doc: BusinessExpenseEntryDoc = {
      id: entryId,
      docType: 'expense_entry',
      businessId: input.businessId,
      expenseName: input.expenseName.trim(),
      category: input.category.trim() || 'General',
      purchaseDate: input.purchaseDate,
      vendor: input.vendor.trim(),
      purchaseAmount: fromPaise(Math.max(0, toPaise(input.purchaseAmount))),
      paymentMethod: input.paymentMethod,
      paymentStatus: input.paymentStatus,
      paymentReference: (input.paymentReference || '').trim(),
      notes: (input.notes || '').trim(),
      sourceType: existing?.sourceType || 'GENERAL',
      ...(existing?.sourceId ? { sourceId: existing.sourceId } : {}),
      ...(existing?.sourceAction ? { sourceAction: existing.sourceAction } : {}),
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    tx.set(entryRef, doc);
    if (!input.id && input.idempotencyKey) {
      tx.set(ws.collection('settings').doc(`idemp_exp_${input.idempotencyKey}`), {
        entryId,
        createdAt: now,
      });
    }
    return { entry: doc, deduplicated: false };
  });
}

export async function deleteBusinessExpenseEntry(
  id: string,
  businessId: ExpenseBusinessId
): Promise<void> {
  const { db, ws } = getWorkspaceRef();
  await db.runTransaction(async (tx) => {
    const ref = ws.collection('entries').doc(id);
    const snap = await tx.get(ref);
    if (!snap.exists) throw new Error('Expense entry not found.');
    const data = snap.data() as BusinessExpenseEntryDoc;
    if (data.businessId !== businessId) throw new Error('Business workspace mismatch.');
    if (data.sourceType !== 'GENERAL' && data.sourceId) {
      throw new Error(
        `This transaction is linked to a ${data.sourceType.toLowerCase()} record. Delete it from its respective tab.`
      );
    }
    tx.delete(ref);
  });
}

// ---------------- DOMAINS ----------------
export async function listBusinessDomains(
  _businessId?: ExpenseBusinessId
): Promise<BusinessDomainDoc[]> {
  const { ws } = getWorkspaceRef();
  const snap = await ws.collection('domains').get();
  return snap.docs
    .map((d) => d.data() as BusinessDomainDoc)
    .sort((a, b) => a.expirationDate.localeCompare(b.expirationDate));
}

export async function saveBusinessDomain(input: {
  id?: string;
  businessId: ExpenseBusinessId;
  domainName: string;
  registrar: string;
  accountEmail: string;
  registrationDate: string;
  expirationDate: string;
  registrationPeriod: string;
  originalPurchaseAmount: number;
  renewalAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  autoRenew: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  idempotencyKey?: string;
}): Promise<{ domain: BusinessDomainDoc; deduplicated: boolean }> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    if (!input.id && input.idempotencyKey) {
      const mRef = ws.collection('settings').doc(`idemp_dom_${input.idempotencyKey}`);
      const mSnap = await tx.get(mRef);
      if (mSnap.exists) {
        const dSnap = await tx.get(ws.collection('domains').doc(String(mSnap.data()?.domainId)));
        if (dSnap.exists) return { domain: dSnap.data() as BusinessDomainDoc, deduplicated: true };
      }
    }

    const domainId = input.id || generateSecureId('dom');
    const domRef = ws.collection('domains').doc(domainId);
    const existingSnap = input.id ? await tx.get(domRef) : null;
    const existing = existingSnap?.exists ? (existingSnap.data() as BusinessDomainDoc) : null;

    const purchaseAmt = fromPaise(Math.max(0, toPaise(input.originalPurchaseAmount)));
    const renewalAmt = fromPaise(Math.max(0, toPaise(input.renewalAmount)));

    let history = existing?.history ? [...existing.history] : [];
    if (!existing) {
      const expenseEntryId = generateSecureId('exp');
      const expDoc: BusinessExpenseEntryDoc = {
        id: expenseEntryId,
        docType: 'expense_entry',
        businessId: input.businessId,
        expenseName: `Domain Purchase: ${input.domainName.trim()}`,
        category: 'Domain Registration',
        purchaseDate: input.paymentDate || input.registrationDate,
        vendor: input.registrar.trim(),
        purchaseAmount: purchaseAmt,
        paymentMethod: input.paymentMethod,
        paymentStatus: 'PAID',
        paymentReference: '',
        notes: `Account: ${input.accountEmail.trim()} • Expires ${input.expirationDate}`,
        sourceType: 'DOMAIN',
        sourceId: domainId,
        sourceAction: 'PURCHASE',
        createdAt: now,
        updatedAt: now,
      };
      tx.set(ws.collection('entries').doc(expenseEntryId), expDoc);
      history = [
        {
          id: generateSecureId('hist'),
          type: 'PURCHASE',
          date: input.registrationDate,
          expirationDate: input.expirationDate,
          amount: purchaseAmt,
          paymentMethod: input.paymentMethod,
          paymentDate: input.paymentDate || input.registrationDate,
          expenseEntryId,
        },
      ];
    } else if (history[0]?.expenseEntryId) {
      const firstExpRef = ws.collection('entries').doc(history[0].expenseEntryId);
      const firstExpSnap = await tx.get(firstExpRef);
      if (firstExpSnap.exists) {
        tx.update(firstExpRef, {
          expenseName: `Domain Purchase: ${input.domainName.trim()}`,
          vendor: input.registrar.trim(),
          purchaseDate: input.paymentDate || input.registrationDate,
          purchaseAmount: purchaseAmt,
          paymentMethod: input.paymentMethod,
          updatedAt: now,
        });
      }
      history[0] = {
        ...history[0],
        amount: purchaseAmt,
        paymentMethod: input.paymentMethod,
        paymentDate: input.paymentDate || input.registrationDate,
      };
    }

    const doc: BusinessDomainDoc = {
      id: domainId,
      docType: 'domain',
      businessId: input.businessId,
      domainName: input.domainName.trim(),
      registrar: input.registrar.trim(),
      accountEmail: input.accountEmail.trim(),
      registrationDate: input.registrationDate,
      expirationDate: input.expirationDate,
      registrationPeriod: input.registrationPeriod.trim() || '1 Year',
      originalPurchaseAmount: purchaseAmt,
      renewalAmount: renewalAmt,
      paymentMethod: input.paymentMethod,
      paymentDate: input.paymentDate || input.registrationDate,
      autoRenew: Boolean(input.autoRenew),
      status: input.status,
      history,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    tx.set(domRef, doc);
    if (!input.id && input.idempotencyKey) {
      tx.set(ws.collection('settings').doc(`idemp_dom_${input.idempotencyKey}`), {
        domainId,
        createdAt: now,
      });
    }
    return { domain: doc, deduplicated: false };
  });
}

export async function recordDomainRenewal(input: {
  domainId: string;
  businessId: ExpenseBusinessId;
  renewalAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  newExpirationDate: string;
  notes?: string;
}): Promise<BusinessDomainDoc> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const domRef = ws.collection('domains').doc(input.domainId);
    const snap = await tx.get(domRef);
    if (!snap.exists) throw new Error('Domain record not found.');
    const existing = snap.data() as BusinessDomainDoc;
    if (existing.businessId !== input.businessId) throw new Error('Business workspace mismatch.');

    const amt = fromPaise(Math.max(0, toPaise(input.renewalAmount)));
    const expenseEntryId = generateSecureId('exp');
    const expDoc: BusinessExpenseEntryDoc = {
      id: expenseEntryId,
      docType: 'expense_entry',
      businessId: existing.businessId,
      expenseName: `Domain Renewal: ${existing.domainName}`,
      category: 'Domain Renewal',
      purchaseDate: input.paymentDate,
      vendor: existing.registrar,
      purchaseAmount: amt,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'PAID',
      paymentReference: '',
      notes: input.notes?.trim() || `Renewed until ${input.newExpirationDate}`,
      sourceType: 'DOMAIN',
      sourceId: existing.id,
      sourceAction: 'RENEWAL',
      createdAt: now,
      updatedAt: now,
    };
    tx.set(ws.collection('entries').doc(expenseEntryId), expDoc);

    const updated: BusinessDomainDoc = {
      ...existing,
      expirationDate: input.newExpirationDate,
      renewalAmount: amt,
      paymentMethod: input.paymentMethod,
      paymentDate: input.paymentDate,
      status: 'ACTIVE',
      history: [
        ...existing.history,
        {
          id: generateSecureId('hist'),
          type: 'RENEWAL',
          date: input.paymentDate,
          expirationDate: input.newExpirationDate,
          amount: amt,
          paymentMethod: input.paymentMethod,
          paymentDate: input.paymentDate,
          expenseEntryId,
          notes: input.notes?.trim(),
        },
      ],
      updatedAt: now,
    };
    tx.set(domRef, updated);
    return updated;
  });
}

export async function deleteBusinessDomain(
  domainId: string,
  businessId: ExpenseBusinessId
): Promise<void> {
  const { db, ws } = getWorkspaceRef();
  await db.runTransaction(async (tx) => {
    const domRef = ws.collection('domains').doc(domainId);
    const snap = await tx.get(domRef);
    if (!snap.exists) throw new Error('Domain not found.');
    const existing = snap.data() as BusinessDomainDoc;
    if (existing.businessId !== businessId) throw new Error('Business workspace mismatch.');
    for (const h of existing.history || []) {
      if (h.expenseEntryId) tx.delete(ws.collection('entries').doc(h.expenseEntryId));
    }
    tx.delete(domRef);
  });
}

// ---------------- SUBSCRIPTIONS ----------------
export async function listBusinessSubscriptions(
  _businessId?: ExpenseBusinessId
): Promise<BusinessSubscriptionDoc[]> {
  const { ws } = getWorkspaceRef();
  const snap = await ws.collection('subscriptions').get();
  return snap.docs
    .map((d) => d.data() as BusinessSubscriptionDoc)
    .sort((a, b) => a.nextRenewalDate.localeCompare(b.nextRenewalDate));
}

export async function saveBusinessSubscription(input: {
  id?: string;
  businessId: ExpenseBusinessId;
  serviceName: string;
  provider: string;
  accountEmail: string;
  businessEmail?: string;
  plan: string;
  purchaseDate: string;
  expirationDate: string;
  nextRenewalDate: string;
  billingCycle: 'MONTHLY' | 'QUARTERLY' | 'ANNUAL';
  purchaseAmount: number;
  renewalAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  autoRenew: boolean;
  status: 'ACTIVE' | 'EXPIRED' | 'CANCELLED';
  idempotencyKey?: string;
}): Promise<{ subscription: BusinessSubscriptionDoc; deduplicated: boolean }> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    if (!input.id && input.idempotencyKey) {
      const mRef = ws.collection('settings').doc(`idemp_sub_${input.idempotencyKey}`);
      const mSnap = await tx.get(mRef);
      if (mSnap.exists) {
        const sSnap = await tx.get(ws.collection('subscriptions').doc(String(mSnap.data()?.subId)));
        if (sSnap.exists) {
          return { subscription: sSnap.data() as BusinessSubscriptionDoc, deduplicated: true };
        }
      }
    }

    const subId = input.id || generateSecureId('sub');
    const subRef = ws.collection('subscriptions').doc(subId);
    const existingSnap = input.id ? await tx.get(subRef) : null;
    const existing = existingSnap?.exists ? (existingSnap.data() as BusinessSubscriptionDoc) : null;

    const purchaseAmt = fromPaise(Math.max(0, toPaise(input.purchaseAmount)));
    const renewalAmt = fromPaise(Math.max(0, toPaise(input.renewalAmount)));

    let history = existing?.history ? [...existing.history] : [];
    if (!existing) {
      const expenseEntryId = generateSecureId('exp');
      const expDoc: BusinessExpenseEntryDoc = {
        id: expenseEntryId,
        docType: 'expense_entry',
        businessId: input.businessId,
        expenseName: `Subscription: ${input.serviceName.trim()} (${input.plan.trim()})`,
        category: 'Subscription',
        purchaseDate: input.paymentDate || input.purchaseDate,
        vendor: input.provider.trim(),
        purchaseAmount: purchaseAmt,
        paymentMethod: input.paymentMethod,
        paymentStatus: 'PAID',
        paymentReference: '',
        notes: `Account: ${input.accountEmail.trim()} • ${input.billingCycle}`,
        sourceType: 'SUBSCRIPTION',
        sourceId: subId,
        sourceAction: 'PURCHASE',
        createdAt: now,
        updatedAt: now,
      };
      tx.set(ws.collection('entries').doc(expenseEntryId), expDoc);
      history = [
        {
          id: generateSecureId('hist'),
          type: 'PURCHASE',
          date: input.purchaseDate,
          expirationDate: input.expirationDate,
          amount: purchaseAmt,
          paymentMethod: input.paymentMethod,
          paymentDate: input.paymentDate || input.purchaseDate,
          expenseEntryId,
        },
      ];
    } else if (history[0]?.expenseEntryId) {
      const firstExpRef = ws.collection('entries').doc(history[0].expenseEntryId);
      const firstExpSnap = await tx.get(firstExpRef);
      if (firstExpSnap.exists) {
        tx.update(firstExpRef, {
          expenseName: `Subscription: ${input.serviceName.trim()} (${input.plan.trim()})`,
          vendor: input.provider.trim(),
          purchaseDate: input.paymentDate || input.purchaseDate,
          purchaseAmount: purchaseAmt,
          paymentMethod: input.paymentMethod,
          updatedAt: now,
        });
      }
      history[0] = {
        ...history[0],
        amount: purchaseAmt,
        paymentMethod: input.paymentMethod,
        paymentDate: input.paymentDate || input.purchaseDate,
      };
    }

    const doc: BusinessSubscriptionDoc = {
      id: subId,
      docType: 'subscription',
      businessId: input.businessId,
      serviceName: input.serviceName.trim(),
      provider: input.provider.trim(),
      accountEmail: input.accountEmail.trim(),
      businessEmail: (input.businessEmail || '').trim(),
      plan: input.plan.trim(),
      purchaseDate: input.purchaseDate,
      expirationDate: input.expirationDate,
      nextRenewalDate: input.nextRenewalDate || input.expirationDate,
      billingCycle: input.billingCycle,
      purchaseAmount: purchaseAmt,
      renewalAmount: renewalAmt,
      paymentMethod: input.paymentMethod,
      paymentDate: input.paymentDate || input.purchaseDate,
      autoRenew: Boolean(input.autoRenew),
      status: input.status,
      history,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    tx.set(subRef, doc);
    if (!input.id && input.idempotencyKey) {
      tx.set(ws.collection('settings').doc(`idemp_sub_${input.idempotencyKey}`), {
        subId,
        createdAt: now,
      });
    }
    return { subscription: doc, deduplicated: false };
  });
}

export async function recordSubscriptionRenewal(input: {
  subscriptionId: string;
  businessId: ExpenseBusinessId;
  renewalAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  newExpirationDate: string;
  notes?: string;
}): Promise<BusinessSubscriptionDoc> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    const subRef = ws.collection('subscriptions').doc(input.subscriptionId);
    const snap = await tx.get(subRef);
    if (!snap.exists) throw new Error('Subscription not found.');
    const existing = snap.data() as BusinessSubscriptionDoc;
    if (existing.businessId !== input.businessId) throw new Error('Business workspace mismatch.');

    const amt = fromPaise(Math.max(0, toPaise(input.renewalAmount)));
    const expenseEntryId = generateSecureId('exp');
    const expDoc: BusinessExpenseEntryDoc = {
      id: expenseEntryId,
      docType: 'expense_entry',
      businessId: existing.businessId,
      expenseName: `Subscription Renewal: ${existing.serviceName}`,
      category: 'Subscription Renewal',
      purchaseDate: input.paymentDate,
      vendor: existing.provider,
      purchaseAmount: amt,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'PAID',
      paymentReference: '',
      notes: input.notes?.trim() || `Renewed until ${input.newExpirationDate}`,
      sourceType: 'SUBSCRIPTION',
      sourceId: existing.id,
      sourceAction: 'RENEWAL',
      createdAt: now,
      updatedAt: now,
    };
    tx.set(ws.collection('entries').doc(expenseEntryId), expDoc);

    const updated: BusinessSubscriptionDoc = {
      ...existing,
      expirationDate: input.newExpirationDate,
      nextRenewalDate: input.newExpirationDate,
      renewalAmount: amt,
      paymentMethod: input.paymentMethod,
      paymentDate: input.paymentDate,
      status: 'ACTIVE',
      history: [
        ...existing.history,
        {
          id: generateSecureId('hist'),
          type: 'RENEWAL',
          date: input.paymentDate,
          expirationDate: input.newExpirationDate,
          amount: amt,
          paymentMethod: input.paymentMethod,
          paymentDate: input.paymentDate,
          expenseEntryId,
          notes: input.notes?.trim(),
        },
      ],
      updatedAt: now,
    };
    tx.set(subRef, updated);
    return updated;
  });
}

export async function deleteBusinessSubscription(
  subscriptionId: string,
  businessId: ExpenseBusinessId
): Promise<void> {
  const { db, ws } = getWorkspaceRef();
  await db.runTransaction(async (tx) => {
    const subRef = ws.collection('subscriptions').doc(subscriptionId);
    const snap = await tx.get(subRef);
    if (!snap.exists) throw new Error('Subscription not found.');
    const existing = snap.data() as BusinessSubscriptionDoc;
    if (existing.businessId !== businessId) throw new Error('Business workspace mismatch.');
    for (const h of existing.history || []) {
      if (h.expenseEntryId) tx.delete(ws.collection('entries').doc(h.expenseEntryId));
    }
    tx.delete(subRef);
  });
}

// ---------------- HARDWARE & ASSETS ----------------
export async function listBusinessAssets(
  _businessId?: ExpenseBusinessId
): Promise<BusinessAssetDoc[]> {
  const { ws } = getWorkspaceRef();
  const snap = await ws.collection('assets').get();
  return snap.docs
    .map((d) => d.data() as BusinessAssetDoc)
    .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate));
}

export async function saveBusinessAsset(input: {
  id?: string;
  businessId: ExpenseBusinessId;
  assetName: string;
  brandModel: string;
  vendor: string;
  purchaseDate: string;
  purchaseAmount: number;
  paymentMethod: ExpensePaymentMethod;
  serialNumber?: string;
  warrantyExpirationDate?: string;
  notes?: string;
  idempotencyKey?: string;
}): Promise<{ asset: BusinessAssetDoc; deduplicated: boolean }> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();

  return db.runTransaction(async (tx) => {
    if (!input.id && input.idempotencyKey) {
      const mRef = ws.collection('settings').doc(`idemp_ast_${input.idempotencyKey}`);
      const mSnap = await tx.get(mRef);
      if (mSnap.exists) {
        const aSnap = await tx.get(ws.collection('assets').doc(String(mSnap.data()?.assetId)));
        if (aSnap.exists) return { asset: aSnap.data() as BusinessAssetDoc, deduplicated: true };
      }
    }

    const assetId = input.id || generateSecureId('asset');
    const assetRef = ws.collection('assets').doc(assetId);
    const existingSnap = input.id ? await tx.get(assetRef) : null;
    const existing = existingSnap?.exists ? (existingSnap.data() as BusinessAssetDoc) : null;

    const amt = fromPaise(Math.max(0, toPaise(input.purchaseAmount)));
    const expenseEntryId = existing?.expenseEntryId || generateSecureId('exp');

    const expDoc: BusinessExpenseEntryDoc = {
      id: expenseEntryId,
      docType: 'expense_entry',
      businessId: input.businessId,
      expenseName: `Hardware / Asset: ${input.assetName.trim()}`,
      category: 'Hardware & Assets',
      purchaseDate: input.purchaseDate,
      vendor: input.vendor.trim(),
      purchaseAmount: amt,
      paymentMethod: input.paymentMethod,
      paymentStatus: 'PAID',
      paymentReference: '',
      notes: `${input.brandModel.trim()}${input.serialNumber ? ` • S/N: ${input.serialNumber.trim()}` : ''}`,
      sourceType: 'HARDWARE',
      sourceId: assetId,
      sourceAction: 'PURCHASE',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    tx.set(ws.collection('entries').doc(expenseEntryId), expDoc);

    const doc: BusinessAssetDoc = {
      id: assetId,
      docType: 'asset',
      businessId: input.businessId,
      assetName: input.assetName.trim(),
      brandModel: input.brandModel.trim(),
      vendor: input.vendor.trim(),
      purchaseDate: input.purchaseDate,
      purchaseAmount: amt,
      paymentMethod: input.paymentMethod,
      serialNumber: (input.serialNumber || '').trim(),
      warrantyExpirationDate: (input.warrantyExpirationDate || '').trim(),
      notes: (input.notes || '').trim(),
      expenseEntryId,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    tx.set(assetRef, doc);
    if (!input.id && input.idempotencyKey) {
      tx.set(ws.collection('settings').doc(`idemp_ast_${input.idempotencyKey}`), {
        assetId,
        createdAt: now,
      });
    }
    return { asset: doc, deduplicated: false };
  });
}

export async function deleteBusinessAsset(
  assetId: string,
  businessId: ExpenseBusinessId
): Promise<void> {
  const { db, ws } = getWorkspaceRef();
  await db.runTransaction(async (tx) => {
    const assetRef = ws.collection('assets').doc(assetId);
    const snap = await tx.get(assetRef);
    if (!snap.exists) throw new Error('Asset not found.');
    const existing = snap.data() as BusinessAssetDoc;
    if (existing.businessId !== businessId) throw new Error('Business workspace mismatch.');
    if (existing.expenseEntryId) {
      tx.delete(ws.collection('entries').doc(existing.expenseEntryId));
    }
    tx.delete(assetRef);
  });
}

// ---------------- SUMMARY ----------------
export async function getBusinessExpenseSummary(
  businessId: ExpenseBusinessId = 'visit_chittorgarh'
): Promise<BusinessExpenseSummary> {
  const [entries, domains, subs] = await Promise.all([
    listBusinessExpenses(businessId),
    listBusinessDomains(businessId),
    listBusinessSubscriptions(businessId),
  ]);

  const today = getTodayIST();
  const currentMonthPrefix = today.slice(0, 7);
  const currentFy = getIndianFinancialYear(today);

  let totalPaise = 0;
  let monthPaise = 0;
  let fyPaise = 0;
  let pendingPaise = 0;

  for (const e of entries) {
    const p = toPaise(e.purchaseAmount);
    totalPaise += p;
    if (e.purchaseDate.startsWith(currentMonthPrefix)) monthPaise += p;
    if (getIndianFinancialYear(e.purchaseDate) === currentFy) fyPaise += p;
    if (e.paymentStatus === 'PENDING') pendingPaise += p;
  }

  const upcomingRenewals: UpcomingRenewalItem[] = [];
  for (const d of domains) {
    if (d.status === 'CANCELLED') continue;
    const days = daysBetween(today, d.expirationDate);
    if (days <= 30) {
      upcomingRenewals.push({
        id: d.id,
        kind: 'DOMAIN',
        businessId,
        title: d.domainName,
        provider: d.registrar,
        dueDate: d.expirationDate,
        amount: d.renewalAmount || d.originalPurchaseAmount,
        daysRemaining: days,
      });
    }
  }
  for (const s of subs) {
    if (s.status === 'CANCELLED') continue;
    const due = s.nextRenewalDate || s.expirationDate;
    const days = daysBetween(today, due);
    if (days <= 30) {
      upcomingRenewals.push({
        id: s.id,
        kind: 'SUBSCRIPTION',
        businessId,
        title: s.serviceName,
        provider: s.provider,
        dueDate: due,
        amount: s.renewalAmount || s.purchaseAmount,
        daysRemaining: days,
      });
    }
  }
  upcomingRenewals.sort((a, b) => a.daysRemaining - b.daysRemaining);

  return {
    businessId,
    totalExpenditure: fromPaise(totalPaise),
    currentMonthExpenses: fromPaise(monthPaise),
    currentFyExpenses: fromPaise(fyPaise),
    pendingPayments: fromPaise(pendingPaise),
    upcomingRenewalsCount: upcomingRenewals.length,
    upcomingRenewals,
    recentExpenses: entries.slice(0, 8),
  };
}


// ============================================================================
// MARKETING EXPENSES (GOOGLE ADS) + LINKED EXPENSE ENTRY
// ============================================================================

export async function listBusinessMarketingExpenses(): Promise<BusinessMarketingExpenseDoc[]> {
  const { ws } = getWorkspaceRef();
  const snap = await ws.collection('marketing').get();
  return snap.docs
    .map((d) => d.data() as BusinessMarketingExpenseDoc)
    .sort((a, b) => (b.paymentDate || '').localeCompare(a.paymentDate || ''));
}

export async function saveBusinessMarketingExpense(input: {
  id?: string;
  businessId: ExpenseBusinessId;
  campaignName: string;
  accountEmail: string;
  paymentDate: string;
  amountPaid: number;
  paymentMethod: ExpensePaymentMethod;
  transactionReference?: string;
  notes?: string;
  idempotencyKey?: string;
}): Promise<{ marketingExpense: BusinessMarketingExpenseDoc; deduplicated: boolean }> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();
  const marketingId = input.id || `mkt_${crypto.randomUUID()}`;
  const marketingRef = ws.collection('marketing').doc(marketingId);

  return db.runTransaction(async (tx) => {
    if (!input.id && input.idempotencyKey) {
      const dupSnap = await tx.get(
        ws.collection('marketing').where('idempotencyKey', '==', input.idempotencyKey).limit(1)
      );
      if (!dupSnap.empty) {
        return {
          marketingExpense: dupSnap.docs[0].data() as BusinessMarketingExpenseDoc,
          deduplicated: true,
        };
      }
    }

    const existingSnap = await tx.get(marketingRef);
    const existing = existingSnap.exists ? (existingSnap.data() as BusinessMarketingExpenseDoc) : null;
    const expenseEntryId = existing?.expenseEntryId || `exp_${crypto.randomUUID()}`;
    const entryRef = ws.collection('entries').doc(expenseEntryId);

    const marketingDoc: BusinessMarketingExpenseDoc = {
      id: marketingId,
      docType: 'marketing',
      businessId: existing?.businessId || input.businessId,
      platform: 'Google Ads',
      campaignName: input.campaignName.trim(),
      accountEmail: input.accountEmail.trim(),
      paymentDate: input.paymentDate,
      amountPaid: Number(input.amountPaid) || 0,
      paymentMethod: input.paymentMethod,
      transactionReference: (input.transactionReference || '').trim(),
      notes: (input.notes || '').trim(),
      expenseEntryId,
      ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    const entryDoc: BusinessExpenseEntryDoc = {
      id: expenseEntryId,
      docType: 'expense_entry',
      businessId: marketingDoc.businessId,
      expenseName: `Google Ads: ${marketingDoc.campaignName}`,
      category: 'Marketing',
      purchaseDate: marketingDoc.paymentDate,
      vendor: 'Google Ads',
      purchaseAmount: marketingDoc.amountPaid,
      paymentMethod: marketingDoc.paymentMethod,
      paymentStatus: 'PAID',
      paymentReference: marketingDoc.transactionReference,
      notes: marketingDoc.notes || `Google Ads Account: ${marketingDoc.accountEmail}`,
      sourceType: 'MARKETING',
      sourceId: marketingId,
      sourceAction: 'PURCHASE',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    tx.set(marketingRef, marketingDoc);
    tx.set(entryRef, entryDoc);
    return { marketingExpense: marketingDoc, deduplicated: false };
  });
}

export async function deleteBusinessMarketingExpense(marketingId: string): Promise<void> {
  const { db, ws } = getWorkspaceRef();
  const marketingRef = ws.collection('marketing').doc(marketingId);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(marketingRef);
    if (!snap.exists) return;
    const doc = snap.data() as BusinessMarketingExpenseDoc;
    if (doc.expenseEntryId) {
      tx.delete(ws.collection('entries').doc(doc.expenseEntryId));
    }
    tx.delete(marketingRef);
  });
}

// ============================================================================
// INDIVIDUAL RENEWAL HISTORY EDIT & DELETE (DOMAINS & EMAILS)
// ============================================================================

export async function updateDomainRenewalHistoryItem(input: {
  domainId: string;
  historyId: string;
  renewalAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  expirationDate: string;
  notes?: string;
}): Promise<BusinessDomainDoc> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();
  const domainRef = ws.collection('domains').doc(input.domainId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(domainRef);
    if (!snap.exists) throw new Error('Domain not found');
    const dom = snap.data() as BusinessDomainDoc;
    const idx = dom.history.findIndex((h) => h.id === input.historyId);
    if (idx === -1) throw new Error('Renewal history item not found');
    if (dom.history[idx].type !== 'RENEWAL') {
      throw new Error('Only renewal transactions can be edited here');
    }

    const prev = dom.history[idx];
    const updatedItem: RenewalHistoryItem = {
      ...prev,
      amount: Number(input.renewalAmount) || 0,
      paymentMethod: input.paymentMethod,
      paymentDate: input.paymentDate,
      date: input.paymentDate,
      expirationDate: input.expirationDate,
      notes: input.notes ?? prev.notes ?? '',
    };
    const nextHistory = [...dom.history];
    nextHistory[idx] = updatedItem;

    const isLatest = idx === nextHistory.length - 1;
    const updatedDom: BusinessDomainDoc = {
      ...dom,
      history: nextHistory,
      ...(isLatest ? { expirationDate: input.expirationDate, renewalAmount: updatedItem.amount } : {}),
      updatedAt: now,
    };

    tx.set(domainRef, updatedDom);
    if (prev.expenseEntryId) {
      tx.update(ws.collection('entries').doc(prev.expenseEntryId), {
        purchaseAmount: updatedItem.amount,
        paymentMethod: updatedItem.paymentMethod,
        purchaseDate: updatedItem.paymentDate,
        notes: updatedItem.notes || '',
        updatedAt: now,
      });
    }
    return updatedDom;
  });
}

export async function deleteDomainRenewalHistoryItem(input: {
  domainId: string;
  historyId: string;
}): Promise<BusinessDomainDoc> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();
  const domainRef = ws.collection('domains').doc(input.domainId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(domainRef);
    if (!snap.exists) throw new Error('Domain not found');
    const dom = snap.data() as BusinessDomainDoc;
    const target = dom.history.find((h) => h.id === input.historyId);
    if (!target) throw new Error('Renewal history item not found');
    if (target.type !== 'RENEWAL') {
      throw new Error('Cannot delete original purchase record from renewal history');
    }

    const nextHistory = dom.history.filter((h) => h.id !== input.historyId);
    const latest = nextHistory[nextHistory.length - 1];
    const updatedDom: BusinessDomainDoc = {
      ...dom,
      history: nextHistory,
      expirationDate: latest?.expirationDate || dom.expirationDate,
      updatedAt: now,
    };

    tx.set(domainRef, updatedDom);
    if (target.expenseEntryId) {
      tx.delete(ws.collection('entries').doc(target.expenseEntryId));
    }
    return updatedDom;
  });
}

export async function updateSubscriptionRenewalHistoryItem(input: {
  subscriptionId: string;
  historyId: string;
  renewalAmount: number;
  paymentMethod: ExpensePaymentMethod;
  paymentDate: string;
  expirationDate: string;
  notes?: string;
}): Promise<BusinessSubscriptionDoc> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();
  const subRef = ws.collection('subscriptions').doc(input.subscriptionId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(subRef);
    if (!snap.exists) throw new Error('Email subscription not found');
    const sub = snap.data() as BusinessSubscriptionDoc;
    const idx = sub.history.findIndex((h) => h.id === input.historyId);
    if (idx === -1) throw new Error('Renewal history item not found');
    if (sub.history[idx].type !== 'RENEWAL') {
      throw new Error('Only renewal transactions can be edited here');
    }

    const prev = sub.history[idx];
    const updatedItem: RenewalHistoryItem = {
      ...prev,
      amount: Number(input.renewalAmount) || 0,
      paymentMethod: input.paymentMethod,
      paymentDate: input.paymentDate,
      date: input.paymentDate,
      expirationDate: input.expirationDate,
      notes: input.notes ?? prev.notes ?? '',
    };
    const nextHistory = [...sub.history];
    nextHistory[idx] = updatedItem;

    const isLatest = idx === nextHistory.length - 1;
    const updatedSub: BusinessSubscriptionDoc = {
      ...sub,
      history: nextHistory,
      ...(isLatest
        ? {
            expirationDate: input.expirationDate,
            nextRenewalDate: input.expirationDate,
            renewalAmount: updatedItem.amount,
          }
        : {}),
      updatedAt: now,
    };

    tx.set(subRef, updatedSub);
    if (prev.expenseEntryId) {
      tx.update(ws.collection('entries').doc(prev.expenseEntryId), {
        purchaseAmount: updatedItem.amount,
        paymentMethod: updatedItem.paymentMethod,
        purchaseDate: updatedItem.paymentDate,
        notes: updatedItem.notes || '',
        updatedAt: now,
      });
    }
    return updatedSub;
  });
}

export async function deleteSubscriptionRenewalHistoryItem(input: {
  subscriptionId: string;
  historyId: string;
}): Promise<BusinessSubscriptionDoc> {
  const { db, ws } = getWorkspaceRef();
  const now = new Date().toISOString();
  const subRef = ws.collection('subscriptions').doc(input.subscriptionId);

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(subRef);
    if (!snap.exists) throw new Error('Email subscription not found');
    const sub = snap.data() as BusinessSubscriptionDoc;
    const target = sub.history.find((h) => h.id === input.historyId);
    if (!target) throw new Error('Renewal history item not found');
    if (target.type !== 'RENEWAL') {
      throw new Error('Cannot delete original purchase record from renewal history');
    }

    const nextHistory = sub.history.filter((h) => h.id !== input.historyId);
    const latest = nextHistory[nextHistory.length - 1];
    const updatedSub: BusinessSubscriptionDoc = {
      ...sub,
      history: nextHistory,
      expirationDate: latest?.expirationDate || sub.expirationDate,
      nextRenewalDate: latest?.expirationDate || sub.nextRenewalDate,
      updatedAt: now,
    };

    tx.set(subRef, updatedSub);
    if (target.expenseEntryId) {
      tx.delete(ws.collection('entries').doc(target.expenseEntryId));
    }
    return updatedSub;
  });
}
