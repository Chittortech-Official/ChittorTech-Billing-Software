import { SAWARIYA_JI_CONTRIBUTION_PERCENT, fromPaise, toPaise } from '../visit-chittorgarh/calculator.ts';
import { roundHalfAwayFromZero } from '../numericInput.ts';
import type {
  PartnershipBusinessId,
  PartnershipContributionRecord,
  PartnershipContributionStatus,
  PartnershipDateRangePreset,
  PartnershipKpiTotals,
  PartnershipProjectStatus,
  PartnershipRateAuthorizationInput,
  PartnershipScope,
  PartnershipSummaryDoc,
} from './types.ts';

export const PARTNERSHIP_COMMITMENT_RATE = SAWARIYA_JI_CONTRIBUTION_PERCENT; // Always 5%

export const EXCEPTIONAL_RATE_WARNING_MESSAGE =
  'You are applying a contribution percentage lower than the standard 5% commitment. Please confirm that this exception is based on a previously agreed partnership arrangement. This change applies only to the current transaction.';

export interface ValidatedRateAuthorization {
  standardContributionRate: number;
  appliedContributionRate: number;
  isExceptionalRate: boolean;
  exceptionReason?: string;
  historicalAgreementReference?: string;
}

/**
 * Authoritative server-side validator for Shri Sawariya Ji contribution percentages.
 * - Defaults strictly to 5% on every new transaction.
 * - Rejects negative, zero, NaN, >= 5% exceptional rates, missing confirmation, or missing reason.
 */
export function resolveValidatedContributionRate(
  authInput?: PartnershipRateAuthorizationInput | null,
  preservedExisting?: {
    appliedContributionRate?: number;
    isExceptionalRate?: boolean;
    exceptionReason?: string;
    historicalAgreementReference?: string;
  } | null
): ValidatedRateAuthorization {
  if (!authInput) {
    if (
      preservedExisting &&
      typeof preservedExisting.appliedContributionRate === 'number' &&
      Number.isFinite(preservedExisting.appliedContributionRate) &&
      preservedExisting.appliedContributionRate >= 0 &&
      preservedExisting.appliedContributionRate <= PARTNERSHIP_COMMITMENT_RATE
    ) {
      const rate = Math.round(preservedExisting.appliedContributionRate * 100) / 100;
      return {
        standardContributionRate: rate,
        appliedContributionRate: rate,
        isExceptionalRate: Boolean(preservedExisting.isExceptionalRate),
        exceptionReason: preservedExisting.exceptionReason,
        historicalAgreementReference: preservedExisting.historicalAgreementReference,
      };
    }
    return {
      standardContributionRate: PARTNERSHIP_COMMITMENT_RATE,
      appliedContributionRate: PARTNERSHIP_COMMITMENT_RATE,
      isExceptionalRate: false,
    };
  }

  const wantsExceptional = Boolean(authInput.isExceptionalRate);
  if (!wantsExceptional) {
    const rate = authInput.appliedContributionRate ?? PARTNERSHIP_COMMITMENT_RATE;
    const isValidStandard =
      Number.isFinite(rate) &&
      (Math.abs(rate - PARTNERSHIP_COMMITMENT_RATE) <= 0.001 ||
        Math.abs(rate - 5) <= 0.001);
    if (!isValidStandard) {
      throw new Error(`Standard contribution rate must be ${PARTNERSHIP_COMMITMENT_RATE}%.`);
    }
    const existingWas5 =
      preservedExisting != null &&
      typeof preservedExisting.appliedContributionRate === 'number' &&
      Number.isFinite(preservedExisting.appliedContributionRate) &&
      Math.abs(preservedExisting.appliedContributionRate - 5) <= 0.001;
    const resolvedRate =
      Math.abs(rate - 5) <= 0.001 && existingWas5 ? 5 : PARTNERSHIP_COMMITMENT_RATE;
    return {
      standardContributionRate: resolvedRate,
      appliedContributionRate: resolvedRate,
      isExceptionalRate: false,
    };
  }

  const rawRate = Number(authInput.appliedContributionRate);
  if (!Number.isFinite(rawRate) || rawRate <= 0 || rawRate >= PARTNERSHIP_COMMITMENT_RATE) {
    throw new Error(
      'Exceptional contribution rate must be greater than 0% and strictly less than 5%.'
    );
  }
  if (!authInput.explicitlyConfirmed) {
    throw new Error(
      'Explicit administrator confirmation is required before applying a reduced contribution percentage.'
    );
  }
  const reason = (authInput.exceptionReason || '').trim();
  if (reason.length < 4) {
    throw new Error(
      'A mandatory reason is required whenever applying a reduced contribution percentage.'
    );
  }
  const ref = (authInput.historicalAgreementReference || '').trim();

  return {
    standardContributionRate: 5,
    appliedContributionRate: Math.round(rawRate * 100) / 100,
    isExceptionalRate: true,
    exceptionReason: reason,
    historicalAgreementReference: ref || undefined,
  };
}

export function calculateContributionPaiseForProfit(
  profitPaise: number,
  ratePercent: number
): number {
  if (!Number.isFinite(profitPaise) || profitPaise <= 0) return 0;
  if (!Number.isFinite(ratePercent) || ratePercent <= 0) return 0;
  // Use basis-point safe deterministic rounding (ratePercent up to 2 decimal places -> e.g. 2.5% -> 250 bps)
  const bps = roundHalfAwayFromZero(ratePercent * 100);
  return roundHalfAwayFromZero((profitPaise * bps) / 10_000);
}

export interface ComputePartnershipMetricsInput {
  agreedBillingAmount: number;
  amountReceived: number;
  supplierCosts: number;
  additionalExpenses: number;
  contributionPaid: number;
  manualAdjustment?: number;
  appliedContributionRate?: number;
  isExceptionalRate?: boolean;
  isFinalized: boolean;
  isCancelled?: boolean;
  hasPreviousAdjustment?: boolean;
  hasUnknownSupplierCost?: boolean;
  hasEstimatedSupplierCost?: boolean;
}

export interface ComputedPartnershipMetrics {
  agreedBillingAmount: number;
  amountReceived: number;
  supplierCosts: number;
  additionalExpenses: number;
  totalExpenses: number;
  estimatedNetProfit: number;
  netRealizedProfit: number;
  standardContributionRate: number;
  appliedContributionRate: number;
  isExceptionalRate: boolean;
  standardContributionAmount: number;
  actualContributionAmount: number;
  provisionalStandardContribution: number;
  provisionalContribution: number;
  calculatedContribution: number;
  manualAdjustment: number;
  effectiveContributionLiability: number;
  contributionPaid: number;
  pendingContribution: number;
  excessContribution: number;
  remainingBusinessProfit: number;
  contributionStatus: PartnershipContributionStatus;
  eligibleForFinalization: boolean;
  hasUnknownSupplierCost?: boolean;
  hasEstimatedSupplierCost?: boolean;
  isProfitFinalized: boolean;
  finalizedNetProfit: number | null;
}

/**
 * Pure integer-paise financial engine for Shri Sawariya Ji net profit commitment.
 * - Defaults strictly to 5%; supports authorized exceptional rates (0 < rate < 5).
 * - Never calculates contribution on gross revenue.
 * - Zero or negative net profit yields ₹0.00 contribution.
 * - Preserves historical `contributionPaid` and surfaces excess / adjusted liability cleanly.
 */
export function computePartnershipMetrics(
  input: ComputePartnershipMetricsInput
): ComputedPartnershipMetrics {
  const agreedPaise = Math.max(0, toPaise(input.agreedBillingAmount));
  const receivedPaise = Math.max(0, toPaise(input.amountReceived));
  const supplierPaise = Math.max(0, toPaise(input.supplierCosts));
  const additionalExpPaise = Math.max(0, toPaise(input.additionalExpenses));
  const totalExpensesPaise = supplierPaise + additionalExpPaise;
  const paidPaise = Math.max(0, toPaise(input.contributionPaid));
  const manualAdjPaise = toPaise(input.manualAdjustment ?? 0);

  const rawRate = input.appliedContributionRate ?? PARTNERSHIP_COMMITMENT_RATE;
  const appliedRate =
    Number.isFinite(rawRate) && rawRate >= 0 && rawRate <= PARTNERSHIP_COMMITMENT_RATE
      ? Math.round(rawRate * 100) / 100
      : PARTNERSHIP_COMMITMENT_RATE;
  const isExceptionalRate = Boolean(
    input.isExceptionalRate ?? appliedRate < PARTNERSHIP_COMMITMENT_RATE
  );

  if (input.isCancelled) {
    const effectiveLiabilityPaise = Math.max(0, manualAdjPaise);
    const pendingPaise = Math.max(0, effectiveLiabilityPaise - paidPaise);
    const excessPaise = Math.max(0, paidPaise - effectiveLiabilityPaise);
    const status: PartnershipContributionStatus =
      paidPaise > 0 || manualAdjPaise !== 0 || input.hasPreviousAdjustment
        ? 'ADJUSTED'
        : 'NOT_APPLICABLE';

    return {
      agreedBillingAmount: fromPaise(agreedPaise),
      amountReceived: fromPaise(receivedPaise),
      supplierCosts: fromPaise(supplierPaise),
      additionalExpenses: fromPaise(additionalExpPaise),
      totalExpenses: fromPaise(totalExpensesPaise),
      estimatedNetProfit: 0,
      netRealizedProfit: 0,
      standardContributionRate: 5,
      appliedContributionRate: appliedRate,
      isExceptionalRate,
      standardContributionAmount: 0,
      actualContributionAmount: 0,
      provisionalStandardContribution: 0,
      provisionalContribution: 0,
      calculatedContribution: 0,
      manualAdjustment: fromPaise(manualAdjPaise),
      effectiveContributionLiability: fromPaise(effectiveLiabilityPaise),
      contributionPaid: fromPaise(paidPaise),
      pendingContribution: fromPaise(pendingPaise),
      excessContribution: fromPaise(excessPaise),
      remainingBusinessProfit: 0,
      contributionStatus: status,
      eligibleForFinalization: false,
      hasUnknownSupplierCost: Boolean(input.hasUnknownSupplierCost),
      hasEstimatedSupplierCost: Boolean(input.hasEstimatedSupplierCost),
      isProfitFinalized: true,
      finalizedNetProfit: 0,
    };
  }

  const estimatedProfitPaise = agreedPaise - totalExpensesPaise;
  const realizedProfitPaise = receivedPaise - totalExpensesPaise;

  // Whenever supplier costs are entered (!hasUnknownSupplierCost), immediately compute
  // Net Business Profit, Sawariya Ji Contribution, and Remaining Business Profit from agreed values.
  // Keep genuinely missing historical unknown (`null`) supplier costs pending rather than assuming ₹0.
  const canCalculateAgreed = !input.hasUnknownSupplierCost;

  const provisionalStdPaise = canCalculateAgreed
    ? calculateContributionPaiseForProfit(estimatedProfitPaise, PARTNERSHIP_COMMITMENT_RATE)
    : 0;
  const provisionalActualPaise = canCalculateAgreed
    ? calculateContributionPaiseForProfit(estimatedProfitPaise, appliedRate)
    : 0;

  const confirmedStdPaise = canCalculateAgreed ? provisionalStdPaise : 0;
  const confirmedActualPaise = canCalculateAgreed ? provisionalActualPaise : 0;

  const effectiveLiabilityPaise = Math.max(0, confirmedActualPaise + manualAdjPaise);
  const pendingPaise = Math.max(0, effectiveLiabilityPaise - paidPaise);
  const excessPaise = Math.max(0, paidPaise - effectiveLiabilityPaise);
  const remainingProfitPaise = canCalculateAgreed ? estimatedProfitPaise - confirmedActualPaise : 0;

  let status: PartnershipContributionStatus;
  if (excessPaise > 0 || (input.hasPreviousAdjustment && manualAdjPaise !== 0)) {
    status = 'ADJUSTED';
  } else if (paidPaise > 0 && effectiveLiabilityPaise > 0) {
    status = pendingPaise === 0 ? 'PAID' : 'PARTIALLY_PAID';
  } else if (!canCalculateAgreed) {
    // Genuinely missing supplier costs stay PROVISIONAL
    status = 'PROVISIONAL';
  } else if (effectiveLiabilityPaise <= 0) {
    status = 'NOT_APPLICABLE';
  } else {
    status = 'PENDING';
  }

  const isProfitFinalized = Boolean(canCalculateAgreed);

  return {
    agreedBillingAmount: fromPaise(agreedPaise),
    amountReceived: fromPaise(receivedPaise),
    supplierCosts: fromPaise(supplierPaise),
    additionalExpenses: fromPaise(additionalExpPaise),
    totalExpenses: fromPaise(totalExpensesPaise),
    estimatedNetProfit: canCalculateAgreed ? fromPaise(estimatedProfitPaise) : 0,
    netRealizedProfit: canCalculateAgreed ? fromPaise(estimatedProfitPaise) : 0,
    standardContributionRate: 5,
    appliedContributionRate: appliedRate,
    isExceptionalRate,
    standardContributionAmount: fromPaise(confirmedStdPaise),
    actualContributionAmount: fromPaise(confirmedActualPaise),
    provisionalStandardContribution: fromPaise(provisionalStdPaise),
    provisionalContribution: fromPaise(provisionalActualPaise),
    calculatedContribution: fromPaise(confirmedActualPaise),
    manualAdjustment: fromPaise(manualAdjPaise),
    effectiveContributionLiability: fromPaise(effectiveLiabilityPaise),
    contributionPaid: fromPaise(paidPaise),
    pendingContribution: fromPaise(pendingPaise),
    excessContribution: fromPaise(excessPaise),
    remainingBusinessProfit: isProfitFinalized ? fromPaise(remainingProfitPaise) : 0,
    contributionStatus: status,
    eligibleForFinalization: Boolean(canCalculateAgreed && estimatedProfitPaise > 0),
    hasUnknownSupplierCost: Boolean(input.hasUnknownSupplierCost),
    hasEstimatedSupplierCost: Boolean(input.hasEstimatedSupplierCost),
    isProfitFinalized,
    finalizedNetProfit: isProfitFinalized ? fromPaise(estimatedProfitPaise) : null,
  };
}

export function normalizeLegacyContributionStatus(
  raw: string | undefined
): PartnershipContributionStatus {
  if (raw === 'PARTIAL') return 'PARTIALLY_PAID';
  if (
    raw === 'PROVISIONAL' ||
    raw === 'PENDING' ||
    raw === 'PARTIALLY_PAID' ||
    raw === 'PAID' ||
    raw === 'NOT_APPLICABLE' ||
    raw === 'ADJUSTED'
  ) {
    return raw;
  }
  return 'PENDING';
}

export function createEmptySummaryDoc(
  businessId: PartnershipBusinessId,
  isTest: boolean
): PartnershipSummaryDoc {
  return {
    id: isTest ? 'partnership_summary_test' : 'partnership_summary_prod',
    docType: 'partnership_summary',
    businessId,
    isTest,
    totalProjectsCount: 0,
    completedProjectsCount: 0,
    provisionalCount: 0,
    pendingCount: 0,
    partiallyPaidCount: 0,
    paidCount: 0,
    notApplicableCount: 0,
    adjustedCount: 0,
    totalBillingPaise: 0,
    totalAmountReceivedPaise: 0,
    totalSupplierCostsPaise: 0,
    totalAdditionalExpensesPaise: 0,
    totalExpensesPaise: 0,
    totalEstimatedProfitPaise: 0,
    totalRealizedProfitPaise: 0,
    totalProvisionalContributionPaise: 0,
    totalCalculatedContributionPaise: 0,
    totalStandardContributionPaise: 0,
    standardContributionCount: 0,
    exceptionalContributionCount: 0,
    totalManualAdjustmentPaise: 0,
    totalContributionPaidPaise: 0,
    totalPendingContributionPaise: 0,
    totalExcessContributionPaise: 0,
    totalRemainingBusinessProfitPaise: 0,
    updatedAt: new Date().toISOString(),
  };
}

function contributionVector(doc: PartnershipContributionRecord | null) {
  if (!doc) {
    return {
      totalProjectsCount: 0,
      completedProjectsCount: 0,
      provisionalCount: 0,
      pendingCount: 0,
      partiallyPaidCount: 0,
      paidCount: 0,
      notApplicableCount: 0,
      adjustedCount: 0,
      totalBillingPaise: 0,
      totalAmountReceivedPaise: 0,
      totalSupplierCostsPaise: 0,
      totalAdditionalExpensesPaise: 0,
      totalExpensesPaise: 0,
      totalEstimatedProfitPaise: 0,
      totalRealizedProfitPaise: 0,
      totalProvisionalContributionPaise: 0,
      totalCalculatedContributionPaise: 0,
      totalStandardContributionPaise: 0,
      standardContributionCount: 0,
      exceptionalContributionCount: 0,
      totalManualAdjustmentPaise: 0,
      totalContributionPaidPaise: 0,
      totalPendingContributionPaise: 0,
      totalExcessContributionPaise: 0,
      totalRemainingBusinessProfitPaise: 0,
    };
  }

  const st = normalizeLegacyContributionStatus(doc.contributionStatus);
  const isCompleted = doc.projectStatus === 'COMPLETED';
  const isCancelled = doc.projectStatus === 'CANCELLED';
  const isUnknownCost = Boolean(doc.hasUnknownSupplierCost);
  const isProvisional = st === 'PROVISIONAL' && isUnknownCost;
  const isExceptional = Boolean(doc.isExceptionalRate);
  const stdAmt = doc.standardContributionAmount ?? doc.calculatedContribution ?? 0;

  return {
    totalProjectsCount: isCancelled ? 0 : 1,
    completedProjectsCount: !isCancelled && isCompleted ? 1 : 0,
    provisionalCount: st === 'PROVISIONAL' ? 1 : 0,
    pendingCount: st === 'PENDING' ? 1 : 0,
    partiallyPaidCount: st === 'PARTIALLY_PAID' ? 1 : 0,
    paidCount: st === 'PAID' ? 1 : 0,
    notApplicableCount: st === 'NOT_APPLICABLE' ? 1 : 0,
    adjustedCount: st === 'ADJUSTED' ? 1 : 0,
    totalBillingPaise: isCancelled ? 0 : toPaise(doc.agreedBillingAmount || 0),
    totalAmountReceivedPaise: isCancelled ? 0 : toPaise(doc.amountReceived || 0),
    totalSupplierCostsPaise: isCancelled ? 0 : toPaise(doc.supplierCosts || 0),
    totalAdditionalExpensesPaise: isCancelled ? 0 : toPaise(doc.additionalExpenses || 0),
    totalExpensesPaise: isCancelled ? 0 : toPaise(doc.totalExpenses || 0),
    totalEstimatedProfitPaise:
      isCancelled || isUnknownCost ? 0 : toPaise(doc.estimatedNetProfit || 0),
    totalRealizedProfitPaise:
      isCancelled || isProvisional
        ? 0
        : toPaise(doc.finalizedNetProfit ?? doc.estimatedNetProfit ?? doc.netRealizedProfit ?? 0),
    totalProvisionalContributionPaise: isCancelled ? 0 : toPaise(doc.provisionalContribution || 0),
    totalCalculatedContributionPaise: isCancelled
      ? 0
      : toPaise(doc.calculatedContribution ?? doc.actualContributionAmount ?? 0),
    totalStandardContributionPaise: isCancelled ? 0 : toPaise(stdAmt),
    standardContributionCount: !isCancelled && !isExceptional ? 1 : 0,
    exceptionalContributionCount: !isCancelled && isExceptional ? 1 : 0,
    totalManualAdjustmentPaise: toPaise(doc.manualAdjustment || 0),
    totalContributionPaidPaise: toPaise(doc.contributionPaid || 0),
    totalPendingContributionPaise: toPaise(doc.pendingContribution || 0),
    totalExcessContributionPaise: toPaise(doc.excessContribution || 0),
    totalRemainingBusinessProfitPaise:
      isCancelled || isProvisional ? 0 : toPaise(doc.remainingBusinessProfit || 0),
  };
}

export function applyContributionSummaryDelta(
  current: PartnershipSummaryDoc,
  prev: PartnershipContributionRecord | null,
  next: PartnershipContributionRecord | null
): PartnershipSummaryDoc {
  const p = contributionVector(prev);
  const n = contributionVector(next);

  return {
    ...current,
    totalProjectsCount: Math.max(0, current.totalProjectsCount + (n.totalProjectsCount - p.totalProjectsCount)),
    completedProjectsCount: Math.max(0, current.completedProjectsCount + (n.completedProjectsCount - p.completedProjectsCount)),
    provisionalCount: Math.max(0, current.provisionalCount + (n.provisionalCount - p.provisionalCount)),
    pendingCount: Math.max(0, current.pendingCount + (n.pendingCount - p.pendingCount)),
    partiallyPaidCount: Math.max(0, current.partiallyPaidCount + (n.partiallyPaidCount - p.partiallyPaidCount)),
    paidCount: Math.max(0, current.paidCount + (n.paidCount - p.paidCount)),
    notApplicableCount: Math.max(0, current.notApplicableCount + (n.notApplicableCount - p.notApplicableCount)),
    adjustedCount: Math.max(0, current.adjustedCount + (n.adjustedCount - p.adjustedCount)),
    totalBillingPaise: current.totalBillingPaise + (n.totalBillingPaise - p.totalBillingPaise),
    totalAmountReceivedPaise: current.totalAmountReceivedPaise + (n.totalAmountReceivedPaise - p.totalAmountReceivedPaise),
    totalSupplierCostsPaise: current.totalSupplierCostsPaise + (n.totalSupplierCostsPaise - p.totalSupplierCostsPaise),
    totalAdditionalExpensesPaise:
      current.totalAdditionalExpensesPaise + (n.totalAdditionalExpensesPaise - p.totalAdditionalExpensesPaise),
    totalExpensesPaise: current.totalExpensesPaise + (n.totalExpensesPaise - p.totalExpensesPaise),
    totalEstimatedProfitPaise: current.totalEstimatedProfitPaise + (n.totalEstimatedProfitPaise - p.totalEstimatedProfitPaise),
    totalRealizedProfitPaise: current.totalRealizedProfitPaise + (n.totalRealizedProfitPaise - p.totalRealizedProfitPaise),
    totalProvisionalContributionPaise:
      current.totalProvisionalContributionPaise +
      (n.totalProvisionalContributionPaise - p.totalProvisionalContributionPaise),
    totalCalculatedContributionPaise:
      current.totalCalculatedContributionPaise +
      (n.totalCalculatedContributionPaise - p.totalCalculatedContributionPaise),
    totalStandardContributionPaise:
      (current.totalStandardContributionPaise || 0) +
      (n.totalStandardContributionPaise - p.totalStandardContributionPaise),
    standardContributionCount: Math.max(
      0,
      (current.standardContributionCount || 0) +
        (n.standardContributionCount - p.standardContributionCount)
    ),
    exceptionalContributionCount: Math.max(
      0,
      (current.exceptionalContributionCount || 0) +
        (n.exceptionalContributionCount - p.exceptionalContributionCount)
    ),
    totalManualAdjustmentPaise:
      current.totalManualAdjustmentPaise + (n.totalManualAdjustmentPaise - p.totalManualAdjustmentPaise),
    totalContributionPaidPaise:
      current.totalContributionPaidPaise + (n.totalContributionPaidPaise - p.totalContributionPaidPaise),
    totalPendingContributionPaise:
      current.totalPendingContributionPaise + (n.totalPendingContributionPaise - p.totalPendingContributionPaise),
    totalExcessContributionPaise:
      current.totalExcessContributionPaise + (n.totalExcessContributionPaise - p.totalExcessContributionPaise),
    totalRemainingBusinessProfitPaise:
      current.totalRemainingBusinessProfitPaise +
      (n.totalRemainingBusinessProfitPaise - p.totalRemainingBusinessProfitPaise),
    updatedAt: new Date().toISOString(),
  };
}

export function summaryDocToKpiTotals(doc: PartnershipSummaryDoc): PartnershipKpiTotals {
  const effectiveLiabilityPaise = Math.max(
    0,
    doc.totalCalculatedContributionPaise + doc.totalManualAdjustmentPaise
  );
  return {
    businessId: doc.businessId,
    totalProjects: doc.totalProjectsCount,
    miscellaneousCount: 0,
    completedProjects: doc.completedProjectsCount,
    provisionalCount: doc.provisionalCount,
    pendingCount: doc.pendingCount,
    partiallyPaidCount: doc.partiallyPaidCount,
    paidCount: doc.paidCount,
    notApplicableCount: doc.notApplicableCount,
    adjustedCount: doc.adjustedCount,
    totalBusinessBilling: fromPaise(doc.totalBillingPaise),
    totalAmountReceived: fromPaise(doc.totalAmountReceivedPaise),
    totalMiscellaneousIncome: 0,
    totalSupplierCosts: fromPaise(doc.totalSupplierCostsPaise),
    totalBusinessExpenses: fromPaise(doc.totalAdditionalExpensesPaise),
    totalAttributableExpenses: fromPaise(doc.totalExpensesPaise),
    totalEstimatedNetProfit: fromPaise(doc.totalEstimatedProfitPaise),
    totalNetProfit: fromPaise(doc.totalRealizedProfitPaise),
    totalProvisionalContribution: fromPaise(doc.totalProvisionalContributionPaise),
    totalStandardContribution: fromPaise(
      doc.totalStandardContributionPaise ?? doc.totalCalculatedContributionPaise
    ),
    totalSawariyaJiContribution: fromPaise(effectiveLiabilityPaise),
    standardContributionCount: doc.standardContributionCount || 0,
    exceptionalContributionCount: doc.exceptionalContributionCount || 0,
    totalContributionPaid: fromPaise(doc.totalContributionPaidPaise),
    totalPendingContribution: fromPaise(doc.totalPendingContributionPaise),
    totalExcessContribution: fromPaise(doc.totalExcessContributionPaise),
    remainingBusinessProfit: fromPaise(doc.totalRemainingBusinessProfitPaise),
  };
}

export function aggregateContributionsToKpi(
  businessId: PartnershipScope,
  items: PartnershipContributionRecord[]
): PartnershipKpiTotals {
  let doc = createEmptySummaryDoc(
    businessId === 'chittortech' ? 'chittortech' : 'visit_chittorgarh',
    false
  );
  for (const item of items) {
    doc = applyContributionSummaryDelta(doc, null, item);
  }
  const totals = summaryDocToKpiTotals(doc);
  return { ...totals, businessId };
}

export function combineKpiTotals(
  a: PartnershipKpiTotals,
  b: PartnershipKpiTotals
): PartnershipKpiTotals {
  return {
    businessId: 'consolidated',
    totalProjects: a.totalProjects + b.totalProjects,
    miscellaneousCount: (a.miscellaneousCount || 0) + (b.miscellaneousCount || 0),
    completedProjects: a.completedProjects + b.completedProjects,
    provisionalCount: a.provisionalCount + b.provisionalCount,
    pendingCount: a.pendingCount + b.pendingCount,
    partiallyPaidCount: a.partiallyPaidCount + b.partiallyPaidCount,
    paidCount: a.paidCount + b.paidCount,
    notApplicableCount: a.notApplicableCount + b.notApplicableCount,
    adjustedCount: a.adjustedCount + b.adjustedCount,
    totalBusinessBilling: fromPaise(toPaise(a.totalBusinessBilling) + toPaise(b.totalBusinessBilling)),
    totalAmountReceived: fromPaise(toPaise(a.totalAmountReceived) + toPaise(b.totalAmountReceived)),
    totalMiscellaneousIncome: fromPaise(
      toPaise(a.totalMiscellaneousIncome ?? 0) + toPaise(b.totalMiscellaneousIncome ?? 0)
    ),
    totalSupplierCosts: fromPaise(toPaise(a.totalSupplierCosts) + toPaise(b.totalSupplierCosts)),
    totalBusinessExpenses: fromPaise(toPaise(a.totalBusinessExpenses) + toPaise(b.totalBusinessExpenses)),
    totalAttributableExpenses: fromPaise(
      toPaise(a.totalAttributableExpenses) + toPaise(b.totalAttributableExpenses)
    ),
    totalEstimatedNetProfit: fromPaise(
      toPaise(a.totalEstimatedNetProfit) + toPaise(b.totalEstimatedNetProfit)
    ),
    totalNetProfit: fromPaise(toPaise(a.totalNetProfit) + toPaise(b.totalNetProfit)),
    totalProvisionalContribution: fromPaise(
      toPaise(a.totalProvisionalContribution) + toPaise(b.totalProvisionalContribution)
    ),
    totalStandardContribution: fromPaise(
      toPaise(a.totalStandardContribution) + toPaise(b.totalStandardContribution)
    ),
    totalSawariyaJiContribution: fromPaise(
      toPaise(a.totalSawariyaJiContribution) + toPaise(b.totalSawariyaJiContribution)
    ),
    standardContributionCount: a.standardContributionCount + b.standardContributionCount,
    exceptionalContributionCount: a.exceptionalContributionCount + b.exceptionalContributionCount,
    totalContributionPaid: fromPaise(
      toPaise(a.totalContributionPaid) + toPaise(b.totalContributionPaid)
    ),
    totalPendingContribution: fromPaise(
      toPaise(a.totalPendingContribution) + toPaise(b.totalPendingContribution)
    ),
    totalExcessContribution: fromPaise(
      toPaise(a.totalExcessContribution) + toPaise(b.totalExcessContribution)
    ),
    remainingBusinessProfit: fromPaise(
      toPaise(a.remainingBusinessProfit) + toPaise(b.remainingBusinessProfit)
    ),
  };
}

export function resolvePartnershipDateRange(
  preset: PartnershipDateRangePreset,
  customFrom?: string,
  customTo?: string,
  nowDate = new Date()
): { fromDate: string; toDate: string; rangeLabel: string } {
  const pad = (n: number) => String(n).padStart(2, '0');
  const y = nowDate.getFullYear();
  const m = nowDate.getMonth() + 1;
  const d = nowDate.getDate();
  const todayIso = `${y}-${pad(m)}-${pad(d)}`;

  switch (preset) {
    case 'TODAY':
      return { fromDate: todayIso, toDate: todayIso, rangeLabel: `Today (${todayIso})` };
    case 'THIS_MONTH': {
      const lastDay = new Date(y, m, 0).getDate();
      const fromDate = `${y}-${pad(m)}-01`;
      const toDate = `${y}-${pad(m)}-${pad(lastDay)}`;
      return { fromDate, toDate, rangeLabel: `This Month (${fromDate} to ${toDate})` };
    }
    case 'PREV_MONTH': {
      const prevDate = new Date(y, m - 2, 1);
      const py = prevDate.getFullYear();
      const pm = prevDate.getMonth() + 1;
      const lastDay = new Date(py, pm, 0).getDate();
      const fromDate = `${py}-${pad(pm)}-01`;
      const toDate = `${py}-${pad(pm)}-${pad(lastDay)}`;
      return { fromDate, toDate, rangeLabel: `Previous Month (${fromDate} to ${toDate})` };
    }
    case 'CURRENT_FY': {
      const startYear = m >= 4 ? y : y - 1;
      const endYear = startYear + 1;
      const fromDate = `${startYear}-04-01`;
      const toDate = `${endYear}-03-31`;
      return {
        fromDate,
        toDate,
        rangeLabel: `FY ${startYear}-${String(endYear % 100).padStart(2, '0')}`,
      };
    }
    case 'CUSTOM': {
      const f = (customFrom || '').trim();
      const t = (customTo || '').trim();
      if (f && t) {
        const fromDate = f <= t ? f : t;
        const toDate = f <= t ? t : f;
        return { fromDate, toDate, rangeLabel: `${fromDate} to ${toDate}` };
      }
      if (f) return { fromDate: f, toDate: todayIso, rangeLabel: `From ${f}` };
      if (t) return { fromDate: '2000-01-01', toDate: t, rangeLabel: `Up to ${t}` };
      return { fromDate: '', toDate: '', rangeLabel: 'All Time' };
    }
    case 'ALL_TIME':
    default:
      return { fromDate: '', toDate: '', rangeLabel: 'All Time' };
  }
}

export function mapVisitStatusToProjectStatus(
  status: string,
  serviceCompleted: boolean
): PartnershipContributionRecord['projectStatus'] {
  if (status === 'CANCELLED') return 'CANCELLED';
  if (status === 'PAID' && serviceCompleted) return 'COMPLETED';
  if (status === 'PARTIAL' || serviceCompleted) return 'IN_PROGRESS';
  return 'RECEIVED';
}

export const PARTNER_PROJECT_STATUS_LABELS: Record<PartnershipProjectStatus, string> = {
  RECEIVED: 'Received',
  IN_PROGRESS: 'In Progress',
  COMPLETED: 'Completed',
  ON_HOLD: 'On Hold',
  CANCELLED: 'Cancelled',
};
