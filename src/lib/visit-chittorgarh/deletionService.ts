import {
  applyContributionSummaryDelta,
  createEmptySummaryDoc,
  normalizeLegacyContributionStatus,
} from '../partnership/calculator.ts';
import {
  invalidatePartnershipSummaryCache,
  reconcilePartnershipSummaryFromSurvivingDocs,
} from '../partnership/partnershipStore.ts';
import {
  createVisitPartnershipAdapter,
  normalizeVisitContributionToPartnership,
} from '../partnership/repository.ts';
import type {
  PartnershipContributionRecord,
  PartnershipSummaryDoc,
} from '../partnership/types.ts';
import { fromPaise, toPaise } from './calculator.ts';
import type {
  VisitChittorgarhDoc,
  VisitChittorgarhRepository,
  VisitSubcollectionName,
} from './repository.ts';
import {
  applyCustomerDeltaInTx,
  applyInvoiceDeltaInTx,
  invalidateVisitSummaryCache,
  reconcileVisitDashboardSummaryFromSurvivingDocs,
} from './summaryService.ts';
import type {
  VisitChittorgarhContributionDoc,
  VisitChittorgarhContributionPaymentDoc,
  VisitChittorgarhCustomer,
  VisitChittorgarhInvoice,
  VisitChittorgarhPartnershipSummaryDoc,
  VisitChittorgarhSettingsDoc,
  VisitChittorgarhSupplierPaymentDoc,
} from './types.ts';

export interface DeleteTargetRef {
  subcollection: VisitSubcollectionName;
  id: string;
}

export interface ContributionPaymentAllocationItem {
  contributionId?: string;
  sourceInvoiceId?: string;
  amount?: number;
}

type ContributionPaymentMaybeAllocated = VisitChittorgarhContributionPaymentDoc & {
  allocations?: ContributionPaymentAllocationItem[];
};

export interface InvoiceDeleteImpactPreview {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  invoiceAmount: number;
  amountReceived: number;
  outstandingBalance: number;
  supplierPaymentsCount: number;
  supplierPaymentsTotal: number;
  sawariyaJiContributionAmount: number;
  sawariyaJiContributionPaid: number;
  sawariyaJiContributionStatus: string;
  affectedRecordsCount: number;
  breakdown: Record<string, number>;
}

export interface CustomerDeleteImpactPreview {
  customerId: string;
  fullName: string;
  dialCode: string;
  mobileNumber: string;
  totalAssociatedInvoices: number;
  totalBillingAmount: number;
  totalPaymentsReceived: number;
  outstandingAmount: number;
  affectedRecordsCount: number;
}

export interface CascadeDeleteResult {
  deleted: boolean;
  deduplicated: boolean;
  deletedInvoiceIds: string[];
  deletedCustomerId?: string;
  deletedRecordsCount: number;
  reconciledSharedPaymentsCount: number;
  purgedAuditLogsCount: number;
}

function addUniqueTargets(
  map: Map<string, DeleteTargetRef>,
  subcollection: VisitSubcollectionName,
  ids: string[]
) {
  for (const id of ids) {
    if (!id) continue;
    map.set(`${subcollection}/${id}`, { subcollection, id });
  }
}

function asPartnershipRecord(doc: VisitChittorgarhContributionDoc): PartnershipContributionRecord {
  const normalized = normalizeVisitContributionToPartnership(doc);
  return {
    ...normalized,
    contributionStatus: normalizeLegacyContributionStatus(normalized.contributionStatus),
  };
}

function assertVisitNamespace(doc: { businessId?: string; retentionLocked?: boolean } | null, label: string) {
  if (!doc) return;
  if (doc.businessId && doc.businessId !== 'visit_chittorgarh') {
    throw new Error(`Namespace mismatch: ${label} does not belong to Visit Chittorgarh.`);
  }
  if (doc.retentionLocked) {
    throw new Error(
      `This ${label} is retention-locked under record-retention policy. Use cancellation or correction instead.`
    );
  }
}

function sanitizeIdempMarkerId(idempotencyKey: string): string {
  const safe = idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return `workspace_settings_del_${safe}`;
}

interface CollectedInvoiceCascade {
  invoice: VisitChittorgarhInvoice;
  contributionDoc: VisitChittorgarhContributionDoc | null;
  childDeletes: DeleteTargetRef[];
  sharedContributionPaymentUpdates: ContributionPaymentMaybeAllocated[];
  supplierPaymentsCount: number;
  supplierPaymentsTotal: number;
}

async function collectSingleInvoiceCascade(
  repo: VisitChittorgarhRepository,
  invoiceId: string
): Promise<CollectedInvoiceCascade | null> {
  const invoice = await repo.getDoc<VisitChittorgarhInvoice>(invoiceId, 'invoices');
  if (!invoice || invoice.docType !== 'invoice') return null;

  assertVisitNamespace(invoice as VisitChittorgarhInvoice & { retentionLocked?: boolean }, 'invoice');

  const [
    payments,
    receipts,
    supplierPayments,
    expenses,
    stays,
    visitorGroups,
    signatureRecords,
    contributionsByInvoice,
    contributionPaymentsByInvoice,
    contributionPaymentsByContribId,
    auditByEntity,
    fallbackContrib,
    fallbackPayment,
    fallbackReceipt,
    fallbackExpense,
  ] = await Promise.all([
    repo.findInSubcollection('payments', 'invoiceId', invoiceId),
    repo.findInSubcollection('receipts', 'invoiceId', invoiceId),
    repo.findInSubcollection<VisitChittorgarhSupplierPaymentDoc>(
      'supplier_payments',
      'invoiceId',
      invoiceId
    ),
    repo.findInSubcollection('expenses', 'invoiceId', invoiceId),
    repo.findInSubcollection('stays', 'invoiceId', invoiceId),
    repo.findInSubcollection('visitor_groups', 'invoiceId', invoiceId),
    repo.findInSubcollection('signature_records', 'invoiceId', invoiceId),
    repo.findInSubcollection<VisitChittorgarhContributionDoc>(
      'contributions',
      'sourceInvoiceId',
      invoiceId
    ),
    repo.findInSubcollection<ContributionPaymentMaybeAllocated>(
      'contribution_payments',
      'sourceInvoiceId',
      invoiceId
    ),
    repo.findInSubcollection<ContributionPaymentMaybeAllocated>(
      'contribution_payments',
      'contributionId',
      `contribution_${invoiceId}`
    ),
    repo.findInSubcollection('audit_logs', 'entityId', invoiceId),
    repo.getDoc<VisitChittorgarhContributionDoc>(`contribution_${invoiceId}`, 'contributions'),
    repo.getDoc(`payment_${invoiceId}`, 'payments'),
    repo.getDoc(`receipt_${invoiceId}`, 'receipts'),
    repo.getDoc(`expense_${invoiceId}`, 'expenses'),
  ]);

  const targetContrib =
    contributionsByInvoice[0] || (fallbackContrib?.docType === 'contribution' ? fallbackContrib : null);
  const contribAuditLogs = targetContrib
    ? await repo.findInSubcollection('audit_logs', 'entityId', targetContrib.id)
    : [];

  const targetMap = new Map<string, DeleteTargetRef>();
  addUniqueTargets(
    targetMap,
    'payments',
    [...payments.map((d) => d.id), ...(fallbackPayment ? [fallbackPayment.id] : [])]
  );
  addUniqueTargets(
    targetMap,
    'receipts',
    [...receipts.map((d) => d.id), ...(fallbackReceipt ? [fallbackReceipt.id] : [])]
  );
  addUniqueTargets(
    targetMap,
    'supplier_payments',
    supplierPayments.map((d) => d.id)
  );
  addUniqueTargets(
    targetMap,
    'expenses',
    [...expenses.map((d) => d.id), ...(fallbackExpense ? [fallbackExpense.id] : [])]
  );
  addUniqueTargets(
    targetMap,
    'stays',
    stays.map((d) => d.id)
  );
  addUniqueTargets(
    targetMap,
    'visitor_groups',
    visitorGroups.map((d) => d.id)
  );
  addUniqueTargets(
    targetMap,
    'signature_records',
    signatureRecords.map((d) => d.id)
  );
  addUniqueTargets(
    targetMap,
    'audit_logs',
    [...auditByEntity.map((d) => d.id), ...contribAuditLogs.map((d) => d.id)]
  );

  // Reconcile contribution payments — preserve shared multi-invoice payments cleanly
  const cpayMap = new Map<string, ContributionPaymentMaybeAllocated>();
  for (const cp of [...contributionPaymentsByInvoice, ...contributionPaymentsByContribId]) {
    cpayMap.set(cp.id, cp);
  }

  const sharedUpdates: ContributionPaymentMaybeAllocated[] = [];
  for (const cp of cpayMap.values()) {
    const allocs = Array.isArray(cp.allocations) ? cp.allocations : null;
    if (allocs && allocs.length > 1) {
      const removedPaise = allocs
        .filter(
          (a) =>
            a.sourceInvoiceId === invoiceId ||
            (targetContrib && a.contributionId === targetContrib.id)
        )
        .reduce((acc, a) => acc + toPaise(a.amount), 0);
      const remainingAllocs = allocs.filter(
        (a) =>
          a.sourceInvoiceId !== invoiceId &&
          (!targetContrib || a.contributionId !== targetContrib.id)
      );
      const nextAmountPaise = Math.max(0, toPaise(cp.amount) - removedPaise);
      if (remainingAllocs.length > 0 && nextAmountPaise > 0) {
        sharedUpdates.push({
          ...cp,
          allocations: remainingAllocs,
          amount: fromPaise(nextAmountPaise),
          remarks: [
            cp.remarks || '',
            `Reconciled allocation after permanent deletion of ${invoice.invoiceNumber}`,
          ]
            .filter(Boolean)
            .join(' • '),
        });
        continue;
      }
    }
    addUniqueTargets(targetMap, 'contribution_payments', [cp.id]);
  }

  // Fallback check if supplierPayments docs haven't been created yet (tracked inside internalFinancials)
  const spList = supplierPayments.length > 0 ? supplierPayments : invoice.internalFinancials.supplierPayments || [];
  const spTotal = fromPaise(
    spList.reduce((acc, sp) => acc + toPaise((sp as { amountPaid?: number }).amountPaid), 0)
  );

  return {
    invoice,
    contributionDoc: targetContrib,
    childDeletes: Array.from(targetMap.values()),
    sharedContributionPaymentUpdates: sharedUpdates,
    supplierPaymentsCount: spList.length,
    supplierPaymentsTotal: spTotal,
  };
}

/**
 * Removes deprecated non-financial documents in `visit_chittorgarh_billing/workspace/audit_logs`
 * cleanly in bounded batches. Does NOT touch authentication/security collections.
 */
export async function purgeVisitAuditLogs(
  repo: VisitChittorgarhRepository,
  maxBatches = 5
): Promise<number> {
  let totalRemoved = 0;
  for (let i = 0; i < maxBatches; i += 1) {
    const ids = await repo.listSubcollectionIds('audit_logs', 350);
    if (ids.length === 0) break;
    const count = await repo.deleteDocumentsBatch(
      ids.map((id) => ({ subcollection: 'audit_logs', id }))
    );
    totalRemoved += count;
    if (ids.length < 350) break;
  }
  return totalRemoved;
}

export async function getInvoiceDeleteImpactPreview(
  repo: VisitChittorgarhRepository,
  invoiceId: string
): Promise<InvoiceDeleteImpactPreview | null> {
  const cascade = await collectSingleInvoiceCascade(repo, invoiceId);
  if (!cascade) return null;

  const { invoice, contributionDoc, childDeletes, sharedContributionPaymentUpdates } = cascade;
  const breakdown: Record<string, number> = { invoices: 1 };
  if (contributionDoc) breakdown.contributions = 1;
  for (const item of childDeletes) {
    breakdown[item.subcollection] = (breakdown[item.subcollection] || 0) + 1;
  }

  const contribAmount =
    contributionDoc?.actualContributionAmount ??
    contributionDoc?.calculatedContribution ??
    invoice.internalFinancials.sawariyaJiContribution ??
    0;
  const contribPaid = contributionDoc?.contributionPaid ?? invoice.partnershipPreview?.contributionPaid ?? 0;
  const contribStatus =
    contributionDoc?.contributionStatus || invoice.partnershipPreview?.contributionStatus || 'PENDING';

  const affectedRecordsCount =
    1 +
    (contributionDoc ? 1 : 0) +
    childDeletes.length +
    sharedContributionPaymentUpdates.length;

  return {
    invoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    customerName: invoice.customerSnapshot.fullName,
    invoiceAmount: invoice.finalCustomerBilling,
    amountReceived: invoice.amountReceived,
    outstandingBalance: invoice.balanceDue,
    supplierPaymentsCount: cascade.supplierPaymentsCount,
    supplierPaymentsTotal: cascade.supplierPaymentsTotal,
    sawariyaJiContributionAmount: contribAmount,
    sawariyaJiContributionPaid: contribPaid,
    sawariyaJiContributionStatus: contribStatus,
    affectedRecordsCount,
    breakdown,
  };
}

export async function getCustomerDeleteImpactPreview(
  repo: VisitChittorgarhRepository,
  customerId: string
): Promise<CustomerDeleteImpactPreview | null> {
  const customer = await repo.getDoc<VisitChittorgarhCustomer>(customerId, 'customers');
  if (!customer || customer.docType !== 'customer') return null;

  assertVisitNamespace(customer, 'customer');

  const invoices = await repo.findInSubcollection<VisitChittorgarhInvoice>(
    'invoices',
    'customerId',
    customerId,
    500
  );

  let billingPaise = 0;
  let receivedPaise = 0;
  let outstandingPaise = 0;
  let totalAffected = 1; // customer doc itself

  const cascades = await Promise.all(
    invoices.map((inv) => collectSingleInvoiceCascade(repo, inv.id))
  );

  for (const c of cascades) {
    if (!c) continue;
    if (c.invoice.status !== 'CANCELLED') {
      billingPaise += toPaise(c.invoice.finalCustomerBilling);
      receivedPaise += toPaise(c.invoice.amountReceived);
      outstandingPaise += toPaise(c.invoice.balanceDue);
    }
    totalAffected +=
      1 +
      (c.contributionDoc ? 1 : 0) +
      c.childDeletes.length +
      c.sharedContributionPaymentUpdates.length;
  }

  return {
    customerId: customer.id,
    fullName: customer.fullName,
    dialCode: customer.dialCode,
    mobileNumber: customer.mobileNumber,
    totalAssociatedInvoices: invoices.length,
    totalBillingAmount: fromPaise(billingPaise),
    totalPaymentsReceived: fromPaise(receivedPaise),
    outstandingAmount: fromPaise(outstandingPaise),
    affectedRecordsCount: totalAffected,
  };
}

/**
 * Permanently deletes a single Visit Chittorgarh invoice and every exclusively
 * associated child record across all subcollections, reconciles dashboard & Sawariya Ji
 * partnership summaries transactionally in integer paise, and preserves the customer profile,
 * other invoices, and issued invoice numbering counters.
 */
export async function deleteVisitInvoicePermanently(
  repo: VisitChittorgarhRepository,
  invoiceId: string,
  idempotencyKey: string
): Promise<CascadeDeleteResult> {
  const markerId = sanitizeIdempMarkerId(idempotencyKey);
  const existingMarker = await repo.getDoc<VisitChittorgarhSettingsDoc>(markerId, 'settings');
  const existingInvoice = await repo.getDoc<VisitChittorgarhInvoice>(invoiceId, 'invoices');

  if (!existingInvoice && existingMarker) {
    return {
      deleted: true,
      deduplicated: true,
      deletedInvoiceIds: [],
      deletedRecordsCount: 0,
      reconciledSharedPaymentsCount: 0,
      purgedAuditLogsCount: 0,
    };
  }
  if (!existingInvoice || existingInvoice.docType !== 'invoice') {
    throw new Error('Invoice not found.');
  }

  const cascade = await collectSingleInvoiceCascade(repo, invoiceId);
  if (!cascade) {
    throw new Error('Invoice not found.');
  }

  const isTest = Boolean(cascade.invoice.isTest);
  const partnershipSummaryId = isTest ? 'partnership_summary_test' : 'partnership_summary_prod';

  // Resumable batch pre-deletion if total writes exceed Firestore 500-op TX limit
  let batchDeleted = 0;
  let remainingChildDeletes = cascade.childDeletes;
  if (remainingChildDeletes.length + 12 > 380) {
    batchDeleted = await repo.deleteDocumentsBatch(remainingChildDeletes);
    remainingChildDeletes = [];
  }

  const txResult = await repo.runTransaction(async (tx) => {
    const liveInvoice = await tx.getDoc<VisitChittorgarhInvoice>(invoiceId, 'invoices');
    if (!liveInvoice) {
      return { deduplicated: true, deletedInTx: 0, reconciledShared: 0 };
    }

    const liveCustomer = liveInvoice.customerId
      ? await tx.getDoc<VisitChittorgarhCustomer>(liveInvoice.customerId, 'customers')
      : null;

    const liveContribution = cascade.contributionDoc
      ? await tx.getDoc<VisitChittorgarhContributionDoc>(cascade.contributionDoc.id, 'contributions')
      : null;

    const currentPartnershipSummary =
      ((await tx.getDoc<VisitChittorgarhPartnershipSummaryDoc>(
        partnershipSummaryId,
        'settings'
      )) as unknown as PartnershipSummaryDoc | null) ||
      createEmptySummaryDoc('visit_chittorgarh', isTest);

    // Reconcile dashboard KPIs via exact delta subtraction
    await applyInvoiceDeltaInTx(tx, isTest, liveInvoice, null, false, 0);

    // Reconcile Sawariya Ji Partnership summary via exact delta subtraction
    if (liveContribution) {
      const nextPartnershipSummary = applyContributionSummaryDelta(
        currentPartnershipSummary,
        asPartnershipRecord(liveContribution),
        null
      );
      await tx.setDoc(
        nextPartnershipSummary as unknown as VisitChittorgarhPartnershipSummaryDoc
      );
      await tx.deleteDoc(liveContribution.id, 'contributions');
    }

    // Preserve customer profile, decrementing visit count accurately
    if (liveCustomer) {
      await tx.setDoc({
        ...liveCustomer,
        totalVisits: Math.max(0, (liveCustomer.totalVisits || 0) - 1),
        updatedAt: new Date().toISOString(),
      });
    }

    // Reconcile shared multi-invoice contribution payments if any
    for (const sharedPay of cascade.sharedContributionPaymentUpdates) {
      await tx.setDoc(sharedPay as VisitChittorgarhDoc);
    }

    // Delete exclusively associated child records + canonical invoice
    for (const child of remainingChildDeletes) {
      await tx.deleteDoc(child.id, child.subcollection);
    }
    await tx.deleteDoc(liveInvoice.id, 'invoices');

    // Record completion idempotency marker in settings
    await tx.setDoc({
      id: markerId as unknown as VisitChittorgarhSettingsDoc['id'],
      docType: 'settings',
      businessId: 'visit_chittorgarh',
      tradeName: 'Visit Chittorgarh',
      founderName: '',
      founderDesignation: '',
      website: '',
      email: '',
      phone: '',
      location: '',
      invoicePrefix: 'VC',
      updatedAt: new Date().toISOString(),
    });

    return {
      deduplicated: false,
      deletedInTx:
        1 + (liveContribution ? 1 : 0) + remainingChildDeletes.length,
      reconciledShared: cascade.sharedContributionPaymentUpdates.length,
    };
  });

  // Clean up deprecated Visit Chittorgarh audit_logs subcollection documents
  const purgedAuditLogsCount = await purgeVisitAuditLogs(repo);

  // Authoritatively reconcile persisted summary docs from surviving records (eliminates any prior drift)
  if (!txResult.deduplicated) {
    await Promise.all([
      reconcileVisitDashboardSummaryFromSurvivingDocs(repo, isTest),
      reconcilePartnershipSummaryFromSurvivingDocs(
        createVisitPartnershipAdapter(repo),
        isTest
      ),
    ]);
  }

  invalidateVisitSummaryCache();
  invalidatePartnershipSummaryCache();

  return {
    deleted: true,
    deduplicated: txResult.deduplicated,
    deletedInvoiceIds: txResult.deduplicated ? [] : [invoiceId],
    deletedRecordsCount: batchDeleted + txResult.deletedInTx,
    reconciledSharedPaymentsCount: txResult.reconciledShared,
    purgedAuditLogsCount,
  };
}

/**
 * Permanently deletes a Visit Chittorgarh customer profile and cascades across EVERY
 * associated invoice and exclusively owned child record, while strictly preserving unrelated
 * customers, invoices, and issued invoice numbering counters.
 */
export async function deleteVisitCustomerPermanently(
  repo: VisitChittorgarhRepository,
  customerId: string,
  idempotencyKey: string
): Promise<CascadeDeleteResult> {
  const markerId = sanitizeIdempMarkerId(idempotencyKey);
  const existingMarker = await repo.getDoc<VisitChittorgarhSettingsDoc>(markerId, 'settings');
  const existingCustomer = await repo.getDoc<VisitChittorgarhCustomer>(customerId, 'customers');

  if (!existingCustomer && existingMarker) {
    return {
      deleted: true,
      deduplicated: true,
      deletedInvoiceIds: [],
      deletedCustomerId: customerId,
      deletedRecordsCount: 0,
      reconciledSharedPaymentsCount: 0,
      purgedAuditLogsCount: 0,
    };
  }
  if (!existingCustomer || existingCustomer.docType !== 'customer') {
    throw new Error('Customer not found.');
  }
  assertVisitNamespace(existingCustomer, 'customer');

  const customerInvoices = await repo.findInSubcollection<VisitChittorgarhInvoice>(
    'invoices',
    'customerId',
    customerId,
    500
  );

  const cascades = (
    await Promise.all(customerInvoices.map((inv) => collectSingleInvoiceCascade(repo, inv.id)))
  ).filter((c): c is CollectedInvoiceCascade => Boolean(c));

  // Also capture any orphan customer-linked docs in stays / visitor_groups / payments / receipts / audit_logs
  const [custStays, custGroups, custPayments, custReceipts, custAuditLogs] = await Promise.all([
    repo.findInSubcollection('stays', 'customerId', customerId),
    repo.findInSubcollection('visitor_groups', 'customerId', customerId),
    repo.findInSubcollection('payments', 'customerId', customerId),
    repo.findInSubcollection('receipts', 'customerId', customerId),
    repo.findInSubcollection('audit_logs', 'entityId', customerId),
  ]);

  const childMap = new Map<string, DeleteTargetRef>();
  for (const c of cascades) {
    for (const del of c.childDeletes) {
      childMap.set(`${del.subcollection}/${del.id}`, del);
    }
  }
  addUniqueTargets(childMap, 'stays', custStays.map((d) => d.id));
  addUniqueTargets(childMap, 'visitor_groups', custGroups.map((d) => d.id));
  addUniqueTargets(childMap, 'payments', custPayments.map((d) => d.id));
  addUniqueTargets(childMap, 'receipts', custReceipts.map((d) => d.id));
  addUniqueTargets(childMap, 'audit_logs', custAuditLogs.map((d) => d.id));

  // Deduplicate shared contribution payments across deleted invoices
  const mergedSharedUpdates = new Map<string, ContributionPaymentMaybeAllocated>();
  const deletedInvoiceIdSet = new Set(cascades.map((c) => c.invoice.id));
  for (const c of cascades) {
    for (const sp of c.sharedContributionPaymentUpdates) {
      const existingMerged = mergedSharedUpdates.get(sp.id) || sp;
      const allocs = Array.isArray(existingMerged.allocations) ? existingMerged.allocations : [];
      const surviving = allocs.filter((a) => !a.sourceInvoiceId || !deletedInvoiceIdSet.has(a.sourceInvoiceId));
      const survivingPaise = surviving.reduce((acc, a) => acc + toPaise(a.amount), 0);
      if (surviving.length > 0 && survivingPaise > 0) {
        mergedSharedUpdates.set(sp.id, {
          ...existingMerged,
          allocations: surviving,
          amount: fromPaise(survivingPaise),
        });
      } else {
        mergedSharedUpdates.delete(sp.id);
        childMap.set(`contribution_payments/${sp.id}`, {
          subcollection: 'contribution_payments',
          id: sp.id,
        });
      }
    }
  }

  let allChildDeletes = Array.from(childMap.values());
  let batchDeleted = 0;
  // If total ops exceed single-TX safe threshold, pre-delete non-summary child records in batches first
  const totalTxEstimated =
    allChildDeletes.length + cascades.length * 2 + mergedSharedUpdates.size + 6;
  if (totalTxEstimated > 380) {
    batchDeleted = await repo.deleteDocumentsBatch(allChildDeletes);
    allChildDeletes = [];
  }

  const isTest = Boolean(existingCustomer.isTest);
  const partnershipSummaryId = isTest ? 'partnership_summary_test' : 'partnership_summary_prod';

  const txResult = await repo.runTransaction(async (tx) => {
    const liveCust = await tx.getDoc<VisitChittorgarhCustomer>(customerId, 'customers');
    if (!liveCust) {
      return { deduplicated: true, deletedInTx: 0, deletedInvoiceIds: [] as string[] };
    }

    const livePairs: Array<{
      invoice: VisitChittorgarhInvoice;
      contribution: VisitChittorgarhContributionDoc | null;
    }> = [];
    for (const c of cascades) {
      const inv = await tx.getDoc<VisitChittorgarhInvoice>(c.invoice.id, 'invoices');
      if (!inv) continue;
      const contrib = c.contributionDoc
        ? await tx.getDoc<VisitChittorgarhContributionDoc>(c.contributionDoc.id, 'contributions')
        : null;
      livePairs.push({ invoice: inv, contribution: contrib });
    }

    let runningPartnershipSummary =
      ((await tx.getDoc<VisitChittorgarhPartnershipSummaryDoc>(
        partnershipSummaryId,
        'settings'
      )) as unknown as PartnershipSummaryDoc | null) ||
      createEmptySummaryDoc('visit_chittorgarh', isTest);

    // Apply customer (-1) even if customer had 0 invoices
    let appliedCustomerDecrement = false;
    for (const pair of livePairs) {
      await applyInvoiceDeltaInTx(
        tx,
        Boolean(pair.invoice.isTest),
        pair.invoice,
        null,
        false,
        !appliedCustomerDecrement && Boolean(pair.invoice.isTest) === isTest ? -1 : 0
      );
      if (!appliedCustomerDecrement && Boolean(pair.invoice.isTest) === isTest) {
        appliedCustomerDecrement = true;
      }

      if (pair.contribution) {
        runningPartnershipSummary = applyContributionSummaryDelta(
          runningPartnershipSummary,
          asPartnershipRecord(pair.contribution),
          null
        );
        await tx.deleteDoc(pair.contribution.id, 'contributions');
      }
      await tx.deleteDoc(pair.invoice.id, 'invoices');
    }

    if (!appliedCustomerDecrement) {
      await applyCustomerDeltaInTx(tx, isTest, -1);
    }
    if (livePairs.some((p) => p.contribution)) {
      await tx.setDoc(
        runningPartnershipSummary as unknown as VisitChittorgarhPartnershipSummaryDoc
      );
    }

    for (const sharedPay of mergedSharedUpdates.values()) {
      await tx.setDoc(sharedPay as VisitChittorgarhDoc);
    }
    for (const child of allChildDeletes) {
      await tx.deleteDoc(child.id, child.subcollection);
    }
    await tx.deleteDoc(customerId, 'customers');

    await tx.setDoc({
      id: markerId as unknown as VisitChittorgarhSettingsDoc['id'],
      docType: 'settings',
      businessId: 'visit_chittorgarh',
      tradeName: 'Visit Chittorgarh',
      founderName: '',
      founderDesignation: '',
      website: '',
      email: '',
      phone: '',
      location: '',
      invoicePrefix: 'VC',
      updatedAt: new Date().toISOString(),
    });

    return {
      deduplicated: false,
      deletedInvoiceIds: livePairs.map((p) => p.invoice.id),
      deletedInTx:
        1 +
        livePairs.length +
        livePairs.filter((p) => p.contribution).length +
        allChildDeletes.length,
    };
  });

  const purgedAuditLogsCount = await purgeVisitAuditLogs(repo);

  // Authoritatively reconcile persisted summary docs from surviving records across both partitions touched
  if (!txResult.deduplicated) {
    const affectedTestFlags = Array.from(
      new Set<boolean>([
        isTest,
        ...cascades.map((c) => Boolean(c.invoice.isTest)),
      ])
    );
    const adapter = createVisitPartnershipAdapter(repo);
    for (const flag of affectedTestFlags) {
      await Promise.all([
        reconcileVisitDashboardSummaryFromSurvivingDocs(repo, flag),
        reconcilePartnershipSummaryFromSurvivingDocs(adapter, flag),
      ]);
    }
  }

  invalidateVisitSummaryCache();
  invalidatePartnershipSummaryCache();

  return {
    deleted: true,
    deduplicated: txResult.deduplicated,
    deletedInvoiceIds: txResult.deletedInvoiceIds,
    deletedCustomerId: customerId,
    deletedRecordsCount: batchDeleted + txResult.deletedInTx,
    reconciledSharedPaymentsCount: mergedSharedUpdates.size,
    purgedAuditLogsCount,
  };
}
