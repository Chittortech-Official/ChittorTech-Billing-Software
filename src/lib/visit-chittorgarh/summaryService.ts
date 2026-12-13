import { fromPaise, toPaise } from './calculator.ts';
import type {
  CursorPageResult,
  VisitChittorgarhRepository,
  VisitRepositoryTransaction,
} from './repository.ts';
import type {
  VisitChittorgarhCustomer,
  VisitChittorgarhDashboardSummaryDoc,
  VisitChittorgarhInvoice,
} from './types.ts';

export interface VisitChittorgarhDashboardSummary {
  repositoryMode: string;
  isLiveFirestore: boolean;
  totalInvoices: number;
  activeInvoices: number;
  cancelledInvoices: number;
  paidInvoices: number;
  partialInvoices: number;
  unpaidInvoices: number;
  totalCustomers: number;
  totalCustomerBilling: number;
  totalAmountReceived: number;
  outstandingReceivables: number;
  totalConfirmedExpenses: number;
  totalEstimatedExpenses: number;
  totalExpectedProfit: number;
  totalRealizedProfit: number;
  totalSawariyaJiContribution: number;
  totalRemainingBusinessProfit: number;
  pendingSupplierBalance: number;
  pendingSupplierCostInvoicesCount: number;
  provisionalInvoicesCount: number;
  provisionalBilling: number;
  recentInvoices: VisitChittorgarhInvoice[];
}

interface SummaryCacheEntry {
  summary: VisitChittorgarhDashboardSummary;
  expiresAt: number;
}

const SUMMARY_CACHE_TTL_MS = 15_000;
const summaryCache = new Map<string, SummaryCacheEntry>();

export function invalidateVisitSummaryCache(): void {
  summaryCache.clear();
}

export function getDashboardSummaryDocId(
  isTest: boolean
): 'dashboard_summary_prod' | 'dashboard_summary_test' {
  return isTest ? 'dashboard_summary_test' : 'dashboard_summary_prod';
}

export function createEmptyDashboardSummaryDoc(
  isTest: boolean
): VisitChittorgarhDashboardSummaryDoc {
  return {
    id: getDashboardSummaryDocId(isTest),
    docType: 'dashboard_summary',
    businessId: 'visit_chittorgarh',
    isTest,
    totalInvoices: 0,
    activeInvoices: 0,
    cancelledInvoices: 0,
    paidInvoices: 0,
    partialInvoices: 0,
    unpaidInvoices: 0,
    totalCustomers: 0,
    totalCustomerBillingPaise: 0,
    totalAmountReceivedPaise: 0,
    outstandingReceivablesPaise: 0,
    totalConfirmedExpensesPaise: 0,
    totalEstimatedExpensesPaise: 0,
    totalExpectedProfitPaise: 0,
    totalRealizedProfitPaise: 0,
    totalSawariyaJiContributionPaise: 0,
    totalRemainingBusinessProfitPaise: 0,
    pendingSupplierBalancePaise: 0,
    pendingSupplierCostInvoicesCount: 0,
    provisionalInvoicesCount: 0,
    provisionalBillingPaise: 0,
    updatedAt: new Date().toISOString(),
  };
}

function invoiceContributionVector(inv: VisitChittorgarhInvoice | null) {
  if (!inv) {
    return {
      totalInvoices: 0,
      activeInvoices: 0,
      cancelledInvoices: 0,
      paidInvoices: 0,
      partialInvoices: 0,
      unpaidInvoices: 0,
      billingPaise: 0,
      receivedPaise: 0,
      outstandingPaise: 0,
      confirmedExpPaise: 0,
      estimatedExpPaise: 0,
      expectedProfitPaise: 0,
      realizedProfitPaise: 0,
      contributionPaise: 0,
      remainingProfitPaise: 0,
      supplierPendingPaise: 0,
      pendingSupplierCostInvoicesCount: 0,
      provisionalInvoicesCount: 0,
      provisionalBillingPaise: 0,
    };
  }
  const isCancelled = inv.status === 'CANCELLED';
  const f = inv.internalFinancials;
  const allSupplierConfirmed =
    f.allSupplierCostsConfirmed ?? (!f.hasUnknownSupplierCost && f.estimatedSupplierCosts === 0);
  const isFinalized =
    f.financialFinalizationStatus === 'FINALIZED' ||
    (f.financialFinalizationStatus === undefined &&
      allSupplierConfirmed &&
      inv.serviceCompleted &&
      inv.balanceDue === 0);

  return {
    totalInvoices: 1,
    activeInvoices: isCancelled ? 0 : 1,
    cancelledInvoices: isCancelled ? 1 : 0,
    paidInvoices: !isCancelled && inv.status === 'PAID' ? 1 : 0,
    partialInvoices: !isCancelled && inv.status === 'PARTIAL' ? 1 : 0,
    unpaidInvoices: !isCancelled && inv.status !== 'PAID' && inv.status !== 'PARTIAL' ? 1 : 0,
    billingPaise: isCancelled ? 0 : toPaise(inv.finalCustomerBilling),
    receivedPaise: isCancelled ? 0 : toPaise(inv.amountReceived),
    outstandingPaise: isCancelled ? 0 : toPaise(inv.balanceDue),
    confirmedExpPaise: isCancelled
      ? 0
      : toPaise(f.confirmedSupplierCosts + f.additionalBusinessExpenses),
    estimatedExpPaise: isCancelled ? 0 : toPaise(f.estimatedSupplierCosts),
    // Strictly exclude unknown/estimated supplier-cost invoices from confirmed profit KPIs
    expectedProfitPaise:
      isCancelled || !allSupplierConfirmed || f.expectedProfit === null
        ? 0
        : toPaise(f.expectedProfit),
    realizedProfitPaise:
      isCancelled || !isFinalized || f.realizedProfit === null ? 0 : toPaise(f.realizedProfit),
    contributionPaise:
      isCancelled || !isFinalized || f.sawariyaJiContribution === null
        ? 0
        : toPaise(f.sawariyaJiContribution),
    remainingProfitPaise:
      isCancelled || !isFinalized || f.remainingBusinessProfit === null
        ? 0
        : toPaise(f.remainingBusinessProfit),
    supplierPendingPaise: isCancelled ? 0 : toPaise(f.supplierBalancePending),
    pendingSupplierCostInvoicesCount:
      !isCancelled && (f.hasUnknownSupplierCost || !allSupplierConfirmed) ? 1 : 0,
    provisionalInvoicesCount: !isCancelled && !isFinalized ? 1 : 0,
    provisionalBillingPaise: !isCancelled && !isFinalized ? toPaise(inv.finalCustomerBilling) : 0,
  };
}

/**
 * Transactionally updates the aggregated customer count in `settings/dashboard_summary_*`.
 * Read before calling `tx.setDoc` elsewhere so Firestore transaction order stays clean.
 */
export async function applyCustomerDeltaInTx(
  tx: VisitRepositoryTransaction,
  isTest: boolean,
  customerDelta: number
): Promise<void> {
  const id = getDashboardSummaryDocId(isTest);
  const current =
    (await tx.getDoc<VisitChittorgarhDashboardSummaryDoc>(id, 'settings')) ||
    createEmptyDashboardSummaryDoc(isTest);
  await tx.setDoc({
    ...current,
    totalCustomers: Math.max(0, current.totalCustomers + customerDelta),
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Transactionally updates aggregated financial KPIs in `settings/dashboard_summary_*`
 * via exact integer-paise delta (`next - prev`).
 */
export async function applyInvoiceDeltaInTx(
  tx: VisitRepositoryTransaction,
  isTest: boolean,
  prevInvoice: VisitChittorgarhInvoice | null,
  nextInvoice: VisitChittorgarhInvoice | null,
  customerCreatedInSameTx = false,
  customerDeltaOverride?: number
): Promise<void> {
  const id = getDashboardSummaryDocId(isTest);
  const current =
    (await tx.getDoc<VisitChittorgarhDashboardSummaryDoc>(id, 'settings')) ||
    createEmptyDashboardSummaryDoc(isTest);

  const p = invoiceContributionVector(prevInvoice);
  const n = invoiceContributionVector(nextInvoice);
  const resolvedCustomerDelta =
    typeof customerDeltaOverride === 'number'
      ? customerDeltaOverride
      : customerCreatedInSameTx
      ? 1
      : 0;

  await tx.setDoc({
    ...current,
    totalInvoices: Math.max(0, current.totalInvoices + (n.totalInvoices - p.totalInvoices)),
    activeInvoices: Math.max(0, current.activeInvoices + (n.activeInvoices - p.activeInvoices)),
    cancelledInvoices: Math.max(
      0,
      current.cancelledInvoices + (n.cancelledInvoices - p.cancelledInvoices)
    ),
    paidInvoices: Math.max(0, current.paidInvoices + (n.paidInvoices - p.paidInvoices)),
    partialInvoices: Math.max(
      0,
      current.partialInvoices + (n.partialInvoices - p.partialInvoices)
    ),
    unpaidInvoices: Math.max(0, current.unpaidInvoices + (n.unpaidInvoices - p.unpaidInvoices)),
    totalCustomers: Math.max(0, current.totalCustomers + resolvedCustomerDelta),
    totalCustomerBillingPaise:
      current.totalCustomerBillingPaise + (n.billingPaise - p.billingPaise),
    totalAmountReceivedPaise:
      current.totalAmountReceivedPaise + (n.receivedPaise - p.receivedPaise),
    outstandingReceivablesPaise:
      current.outstandingReceivablesPaise + (n.outstandingPaise - p.outstandingPaise),
    totalConfirmedExpensesPaise:
      current.totalConfirmedExpensesPaise + (n.confirmedExpPaise - p.confirmedExpPaise),
    totalEstimatedExpensesPaise:
      current.totalEstimatedExpensesPaise + (n.estimatedExpPaise - p.estimatedExpPaise),
    totalExpectedProfitPaise:
      current.totalExpectedProfitPaise + (n.expectedProfitPaise - p.expectedProfitPaise),
    totalRealizedProfitPaise:
      current.totalRealizedProfitPaise + (n.realizedProfitPaise - p.realizedProfitPaise),
    totalSawariyaJiContributionPaise:
      current.totalSawariyaJiContributionPaise + (n.contributionPaise - p.contributionPaise),
    totalRemainingBusinessProfitPaise:
      (current.totalRemainingBusinessProfitPaise || 0) +
      (n.remainingProfitPaise - p.remainingProfitPaise),
    pendingSupplierBalancePaise:
      current.pendingSupplierBalancePaise + (n.supplierPendingPaise - p.supplierPendingPaise),
    pendingSupplierCostInvoicesCount: Math.max(
      0,
      (current.pendingSupplierCostInvoicesCount || 0) +
        (n.pendingSupplierCostInvoicesCount - p.pendingSupplierCostInvoicesCount)
    ),
    provisionalInvoicesCount: Math.max(
      0,
      (current.provisionalInvoicesCount || 0) +
        (n.provisionalInvoicesCount - p.provisionalInvoicesCount)
    ),
    provisionalBillingPaise: Math.max(
      0,
      (current.provisionalBillingPaise || 0) + (n.provisionalBillingPaise - p.provisionalBillingPaise)
    ),
    updatedAt: new Date().toISOString(),
  });
}

function docToSummaryResponse(
  doc: VisitChittorgarhDashboardSummaryDoc,
  recentInvoices: VisitChittorgarhInvoice[],
  repo: VisitChittorgarhRepository
): VisitChittorgarhDashboardSummary {
  return {
    repositoryMode: repo.mode,
    isLiveFirestore: repo.isLiveFirestore,
    totalInvoices: doc.totalInvoices,
    activeInvoices: doc.activeInvoices,
    cancelledInvoices: doc.cancelledInvoices,
    paidInvoices: doc.paidInvoices,
    partialInvoices: doc.partialInvoices,
    unpaidInvoices: doc.unpaidInvoices,
    totalCustomers: doc.totalCustomers,
    totalCustomerBilling: fromPaise(doc.totalCustomerBillingPaise),
    totalAmountReceived: fromPaise(doc.totalAmountReceivedPaise),
    outstandingReceivables: fromPaise(doc.outstandingReceivablesPaise),
    totalConfirmedExpenses: fromPaise(doc.totalConfirmedExpensesPaise),
    totalEstimatedExpenses: fromPaise(doc.totalEstimatedExpensesPaise),
    totalExpectedProfit: fromPaise(doc.totalExpectedProfitPaise),
    totalRealizedProfit: fromPaise(doc.totalRealizedProfitPaise),
    totalSawariyaJiContribution: fromPaise(doc.totalSawariyaJiContributionPaise),
    totalRemainingBusinessProfit: fromPaise(doc.totalRemainingBusinessProfitPaise ?? 0),
    pendingSupplierBalance: fromPaise(doc.pendingSupplierBalancePaise),
    pendingSupplierCostInvoicesCount: doc.pendingSupplierCostInvoicesCount ?? 0,
    provisionalInvoicesCount: doc.provisionalInvoicesCount ?? 0,
    provisionalBilling: fromPaise(doc.provisionalBillingPaise ?? 0),
    recentInvoices,
  };
}

/**
 * Spark-tier optimized Dashboard Summary:
 * Fetches 1 pre-aggregated summary doc + 5 most recent invoices via cursor pagination.
 * Never scans the entire invoices collection unless summary doc has not been seeded yet.
 */
export async function getVisitChittorgarhSummary(
  repo: VisitChittorgarhRepository,
  options?: { includeTest?: boolean; bypassCache?: boolean }
): Promise<VisitChittorgarhDashboardSummary> {
  const includeTest = options?.includeTest ?? false;
  const cacheKey = `${repo.mode}:${includeTest ? 'withTest' : 'prod'}`;

  if (!options?.bypassCache) {
    const cached = summaryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.summary;
    }
  }

  const summaryId = getDashboardSummaryDocId(includeTest);
  const [summaryDoc, recentPage] = await Promise.all([
    repo.getDoc<VisitChittorgarhDashboardSummaryDoc>(summaryId, 'settings'),
    repo.queryPage<VisitChittorgarhInvoice>({
      subcollection: 'invoices',
      pageSize: 5,
      includeTest,
    }),
  ]);

  let resolvedDoc = summaryDoc;

  // Backfill if summary doc doesn't exist yet AND invoices/customers exist
  if (!resolvedDoc) {
    const empty = createEmptyDashboardSummaryDoc(includeTest);
    if (recentPage.items.length === 0) {
      const custCount = await repo.countSubcollection('customers', includeTest);
      resolvedDoc = { ...empty, totalCustomers: custCount };
    } else {
      // Seed summary cleanly from subcollections
      const allInvoices: VisitChittorgarhInvoice[] = [];
      let cursor: string | null = null;
      do {
        const page: CursorPageResult<VisitChittorgarhInvoice> =
          await repo.queryPage<VisitChittorgarhInvoice>({
            subcollection: 'invoices',
            pageSize: 50,
            cursor,
            includeTest,
          });
        allInvoices.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);

      const custCount = await repo.countSubcollection('customers', includeTest);
      let acc = { ...empty, totalCustomers: custCount };
      for (const inv of allInvoices) {
        const v = invoiceContributionVector(inv);
        acc = {
          ...acc,
          totalInvoices: acc.totalInvoices + v.totalInvoices,
          activeInvoices: acc.activeInvoices + v.activeInvoices,
          cancelledInvoices: acc.cancelledInvoices + v.cancelledInvoices,
          paidInvoices: acc.paidInvoices + v.paidInvoices,
          partialInvoices: acc.partialInvoices + v.partialInvoices,
          unpaidInvoices: acc.unpaidInvoices + v.unpaidInvoices,
          totalCustomerBillingPaise: acc.totalCustomerBillingPaise + v.billingPaise,
          totalAmountReceivedPaise: acc.totalAmountReceivedPaise + v.receivedPaise,
          outstandingReceivablesPaise: acc.outstandingReceivablesPaise + v.outstandingPaise,
          totalConfirmedExpensesPaise: acc.totalConfirmedExpensesPaise + v.confirmedExpPaise,
          totalEstimatedExpensesPaise: acc.totalEstimatedExpensesPaise + v.estimatedExpPaise,
          totalExpectedProfitPaise: acc.totalExpectedProfitPaise + v.expectedProfitPaise,
          totalRealizedProfitPaise: acc.totalRealizedProfitPaise + v.realizedProfitPaise,
          totalSawariyaJiContributionPaise:
            acc.totalSawariyaJiContributionPaise + v.contributionPaise,
          totalRemainingBusinessProfitPaise:
            (acc.totalRemainingBusinessProfitPaise || 0) + v.remainingProfitPaise,
          pendingSupplierBalancePaise: acc.pendingSupplierBalancePaise + v.supplierPendingPaise,
          pendingSupplierCostInvoicesCount:
            (acc.pendingSupplierCostInvoicesCount || 0) + v.pendingSupplierCostInvoicesCount,
          provisionalInvoicesCount:
            (acc.provisionalInvoicesCount || 0) + v.provisionalInvoicesCount,
          provisionalBillingPaise: (acc.provisionalBillingPaise || 0) + v.provisionalBillingPaise,
        };
      }
      resolvedDoc = acc;
    }
  }

  // Keep customer count authoritative when invoices exist if standalone customers were added
  if (summaryDoc) {
    // No-op: summaryDoc maintains exact transactional counts in 1 read!
    void (0 as unknown as VisitChittorgarhCustomer);
  }

  const summary = docToSummaryResponse(resolvedDoc, recentPage.items, repo);

  summaryCache.set(cacheKey, {
    summary,
    expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
  });

  return summary;
}
