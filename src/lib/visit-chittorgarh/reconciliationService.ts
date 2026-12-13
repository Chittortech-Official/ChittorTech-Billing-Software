import { computePartnershipMetrics } from '../partnership/calculator.ts';
import {
  invalidatePartnershipSummaryCache,
  reconcilePartnershipSummaryFromSurvivingDocs,
} from '../partnership/partnershipStore.ts';
import { createVisitPartnershipAdapter } from '../partnership/repository.ts';
import { syncVisitContributionInTx } from '../partnership/syncVisitContribution.ts';
import { calculateVisitChittorgarhFinancials } from './calculator.ts';
import type { CursorPageResult, VisitChittorgarhRepository } from './repository.ts';
import {
  invalidateVisitSummaryCache,
  reconcileVisitDashboardSummaryFromSurvivingDocs,
} from './summaryService.ts';
import type {
  VisitChittorgarhContributionDoc,
  VisitChittorgarhInvoice,
} from './types.ts';

export interface ReconcileInvoiceDiff {
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  before: {
    status: string;
    financialFinalizationStatus: string;
    expectedProfit: number | null;
    realizedProfit: number | null;
    sawariyaJiContribution: number | null;
    remainingBusinessProfit: number | null;
    contributionStatus: string;
  };
  after: {
    status: string;
    financialFinalizationStatus: string;
    expectedProfit: number | null;
    realizedProfit: number | null;
    sawariyaJiContribution: number | null;
    remainingBusinessProfit: number | null;
    contributionStatus: string;
  };
  changed: boolean;
}

/**
 * Targeted, idempotent financial reconciliation for existing Visit Chittorgarh invoices
 * and Sawariya Ji contribution records. Preserves invoice numbers, payments, receipts,
 * and authorized contribution rates without creating any duplicate records.
 */
export async function reconcileVisitInvoicesFinancials(
  repo: VisitChittorgarhRepository,
  options: {
    invoiceId?: string;
    dryRun?: boolean;
    includeTest?: boolean;
    actorEmail?: string;
  }
): Promise<{
  dryRun: boolean;
  inspectedCount: number;
  updatedCount: number;
  diffs: ReconcileInvoiceDiff[];
}> {
  const dryRun = options.dryRun ?? true;
  const includeTest = options.includeTest ?? false;
  const actorEmail = options.actorEmail || 'system-reconcile@chittortech.in';

  const targets: VisitChittorgarhInvoice[] = [];
  if (options.invoiceId) {
    const one = await repo.getDoc<VisitChittorgarhInvoice>(options.invoiceId, 'invoices');
    if (one && one.docType === 'invoice') targets.push(one);
  } else {
    let cursor: string | null = null;
    do {
      const page: CursorPageResult<VisitChittorgarhInvoice> =
        await repo.queryPage<VisitChittorgarhInvoice>({
          subcollection: 'invoices',
          pageSize: 50,
          cursor,
          includeTest,
        });
      targets.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
  }

  const diffs: ReconcileInvoiceDiff[] = [];
  let updatedCount = 0;

  for (const existing of targets) {
    if (existing.status === 'CANCELLED') continue;

    const existingContribution = await repo.getDoc<VisitChittorgarhContributionDoc>(
      `contribution_${existing.id}`,
      'contributions'
    );
    const appliedRate =
      existing.partnershipPreview?.appliedContributionRate ??
      existingContribution?.appliedContributionRate ??
      existing.internalFinancials.sawariyaJiContributionRate ??
      5;

    const calc = calculateVisitChittorgarhFinancials({
      services: existing.services,
      discountAmount: existing.discountAmount,
      additionalCharges: existing.additionalCharges,
      additionalBusinessExpenses: existing.internalFinancials.additionalBusinessExpenses,
      amountReceived: existing.amountReceived,
      serviceCompleted: existing.serviceCompleted,
      appliedContributionRate: appliedRate,
      supplierPayments: existing.internalFinancials.supplierPayments,
    });

    const pMetrics = computePartnershipMetrics({
      agreedBillingAmount: existing.finalCustomerBilling,
      amountReceived: existing.amountReceived,
      supplierCosts: calc.totalSupplierCosts,
      additionalExpenses: calc.additionalBusinessExpenses,
      contributionPaid: existingContribution?.contributionPaid ?? 0,
      manualAdjustment: existingContribution?.manualAdjustment ?? 0,
      appliedContributionRate: appliedRate,
      isExceptionalRate: appliedRate < 5,
      isFinalized: !calc.hasUnknownSupplierCost,
      isCancelled: false,
      hasPreviousAdjustment: Boolean(existingContribution?.manualAdjustment),
      hasUnknownSupplierCost: calc.hasUnknownSupplierCost,
      hasEstimatedSupplierCost: calc.hasEstimatedSupplierCost,
    });

    const prevStatus =
      existingContribution?.contributionStatus ||
      existing.partnershipPreview?.contributionStatus ||
      'PROVISIONAL';
    const nextContribStatus = pMetrics.contributionStatus;

    const changed =
      existing.internalFinancials.financialFinalizationStatus !== calc.financialFinalizationStatus ||
      existing.internalFinancials.realizedProfit !== calc.realizedProfit ||
      existing.internalFinancials.sawariyaJiContribution !== calc.sawariyaJiContribution ||
      existing.internalFinancials.remainingBusinessProfit !== calc.remainingBusinessProfit ||
      prevStatus !== nextContribStatus;

    diffs.push({
      invoiceId: existing.id,
      invoiceNumber: existing.invoiceNumber,
      customerName: existing.customerSnapshot.fullName,
      before: {
        status: existing.status,
        financialFinalizationStatus:
          existing.internalFinancials.financialFinalizationStatus ?? 'UNKNOWN',
        expectedProfit: existing.internalFinancials.expectedProfit,
        realizedProfit: existing.internalFinancials.realizedProfit,
        sawariyaJiContribution: existing.internalFinancials.sawariyaJiContribution,
        remainingBusinessProfit: existing.internalFinancials.remainingBusinessProfit,
        contributionStatus: prevStatus,
      },
      after: {
        status: existing.status,
        financialFinalizationStatus: calc.financialFinalizationStatus,
        expectedProfit: calc.expectedProfit,
        realizedProfit: calc.realizedProfit,
        sawariyaJiContribution: calc.sawariyaJiContribution,
        remainingBusinessProfit: calc.remainingBusinessProfit,
        contributionStatus: nextContribStatus,
      },
      changed,
    });

    if (!dryRun && changed) {
      await repo.runTransaction(async (tx) => {
        const liveInv = await tx.getDoc<VisitChittorgarhInvoice>(existing.id, 'invoices');
        if (!liveInv || liveInv.status === 'CANCELLED') return;
        const liveContrib = await tx.getDoc<VisitChittorgarhContributionDoc>(
          `contribution_${liveInv.id}`,
          'contributions'
        );
        const now = new Date().toISOString();
        const baseUpdated: VisitChittorgarhInvoice = {
          ...liveInv,
          internalFinancials: {
            ...liveInv.internalFinancials,
            confirmedSupplierCosts: calc.confirmedSupplierCosts,
            estimatedSupplierCosts: calc.estimatedSupplierCosts,
            totalSupplierCosts: calc.totalSupplierCosts,
            totalAttributableExpenses: calc.totalAttributableExpenses,
            hasUnknownSupplierCost: calc.hasUnknownSupplierCost,
            hasEstimatedSupplierCost: calc.hasEstimatedSupplierCost,
            allSupplierCostsConfirmed: calc.allSupplierCostsConfirmed,
            financialFinalizationStatus: calc.financialFinalizationStatus,
            estimatedExpectedProfit: calc.estimatedExpectedProfit,
            provisionalRealizedProfit: calc.provisionalRealizedProfit,
            expectedProfit: calc.expectedProfit,
            realizedProfit: calc.realizedProfit,
            eligibleForContribution: calc.eligibleForContribution,
            sawariyaJiContributionRate: calc.sawariyaJiContributionRate,
            sawariyaJiContribution: calc.sawariyaJiContribution,
            projectedContributionOnFullDelivery: calc.projectedContributionOnFullDelivery,
            remainingBusinessProfit: calc.remainingBusinessProfit,
          },
          updatedAt: now,
        };

        const synced = await syncVisitContributionInTx(tx, {
          invoice: baseUpdated,
          calc,
          existingContribution: liveContrib,
          actorEmail,
          now,
        });

        await tx.setDoc({
          ...baseUpdated,
          partnershipPreview: synced.partnershipPreview,
        });
      });
      updatedCount += 1;
    }
  }

  if (!dryRun && updatedCount > 0) {
    await Promise.all([
      reconcileVisitDashboardSummaryFromSurvivingDocs(repo, false),
      reconcilePartnershipSummaryFromSurvivingDocs(createVisitPartnershipAdapter(repo), false),
    ]);
    invalidateVisitSummaryCache();
    invalidatePartnershipSummaryCache();
  }

  return {
    dryRun,
    inspectedCount: targets.length,
    updatedCount,
    diffs,
  };
}
