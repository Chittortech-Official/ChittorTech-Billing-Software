import { generateSecureId } from '../mail/mailer.ts';
import { toPaise } from '../visit-chittorgarh/calculator.ts';
import type { VisitRepositoryTransaction } from '../visit-chittorgarh/repository.ts';
import type {
  VisitChittorgarhContributionDoc,
  VisitChittorgarhContributionRateHistory,
  VisitChittorgarhFinancialCalculation,
  VisitChittorgarhInvoice,
  VisitChittorgarhPartnershipSummaryDoc,
} from '../visit-chittorgarh/types.ts';
import {
  applyContributionSummaryDelta,
  computePartnershipMetrics,
  createEmptySummaryDoc,
  mapVisitStatusToProjectStatus,
  resolveValidatedContributionRate,
} from './calculator.ts';
import type {
  PartnershipContributionRecord,
  PartnershipRateAuthorizationInput,
  PartnershipSummaryDoc,
} from './types.ts';

function toPartnershipRecord(doc: VisitChittorgarhContributionDoc): PartnershipContributionRecord {
  const stdAmt = doc.standardContributionAmount ?? doc.calculatedContribution ?? 0;
  const actAmt = doc.actualContributionAmount ?? doc.calculatedContribution ?? 0;
  return {
    id: doc.id,
    docType: 'contribution',
    businessId: 'visit_chittorgarh',
    originType: doc.originType || 'INVOICE',
    sourceInvoiceId: doc.sourceInvoiceId,
    sourceProjectId: doc.sourceProjectId || doc.sourceInvoiceId,
    projectRef: doc.projectRef || doc.invoiceNumber,
    invoiceNumber: doc.invoiceNumber,
    projectName: doc.projectName || `Tourism Booking (${doc.invoiceNumber})`,
    workDescription: doc.workDescription || '',
    customerId: doc.customerId,
    customerName: doc.customerName,
    activityDate: doc.activityDate || doc.createdAt.slice(0, 10),
    financialYear: doc.financialYear || '',
    projectStatus: doc.projectStatus || 'COMPLETED',
    agreedBillingAmount: doc.agreedBillingAmount ?? 0,
    amountReceived: doc.amountReceived ?? 0,
    supplierCosts: doc.supplierCosts ?? 0,
    additionalExpenses: doc.additionalExpenses ?? 0,
    totalExpenses: doc.totalExpenses ?? 0,
    estimatedNetProfit: doc.estimatedNetProfit ?? doc.netRealizedProfit ?? 0,
    netRealizedProfit: doc.netRealizedProfit ?? 0,
    contributionRate: doc.contributionRate ?? 5,
    standardContributionRate: 5,
    appliedContributionRate: doc.appliedContributionRate ?? doc.contributionRate ?? 5,
    standardContributionAmount: stdAmt,
    actualContributionAmount: actAmt,
    isExceptionalRate: Boolean(doc.isExceptionalRate),
    exceptionReason: doc.exceptionReason,
    historicalAgreementReference: doc.historicalAgreementReference,
    authorizedBy: doc.authorizedBy,
    authorizedAt: doc.authorizedAt,
    contributionRateHistory: doc.contributionRateHistory,
    provisionalStandardContribution: doc.provisionalStandardContribution ?? doc.provisionalContribution ?? 0,
    provisionalContribution: doc.provisionalContribution ?? 0,
    calculatedContribution: actAmt,
    manualAdjustment: doc.manualAdjustment ?? 0,
    effectiveContributionLiability: doc.effectiveContributionLiability ?? actAmt,
    contributionPaid: doc.contributionPaid ?? 0,
    pendingContribution: doc.pendingContribution ?? Math.max(0, actAmt - (doc.contributionPaid ?? 0)),
    excessContribution: doc.excessContribution ?? Math.max(0, (doc.contributionPaid ?? 0) - actAmt),
    remainingBusinessProfit: doc.remainingBusinessProfit ?? (doc.netRealizedProfit - actAmt),
    contributionStatus:
      doc.contributionStatus === 'PARTIAL' ? 'PARTIALLY_PAID' : doc.contributionStatus,
    eligibleForFinalization: doc.eligibleForFinalization,
    hasUnknownSupplierCost: doc.hasUnknownSupplierCost,
    hasEstimatedSupplierCost: doc.hasEstimatedSupplierCost,
    isProfitFinalized: doc.isProfitFinalized,
    finalizedNetProfit: doc.finalizedNetProfit,
    financialFinalizationStatus: doc.financialFinalizationStatus,
    adjustmentNote: doc.adjustmentNote,
    lastPaymentDate: doc.lastPaymentDate,
    isTest: doc.isTest,
    testRunId: doc.testRunId,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export interface SyncVisitContributionParams {
  invoice: VisitChittorgarhInvoice;
  calc?: VisitChittorgarhFinancialCalculation;
  existingContribution: VisitChittorgarhContributionDoc | null;
  rateAuthorization?: PartnershipRateAuthorizationInput | null;
  actorEmail: string;
  isCancel?: boolean;
  now?: string;
}

export async function syncVisitContributionInTx(
  tx: VisitRepositoryTransaction,
  params: SyncVisitContributionParams
): Promise<{
  contributionDoc: VisitChittorgarhContributionDoc;
  partnershipPreview: VisitChittorgarhInvoice['partnershipPreview'];
  actualContributionAmount: number;
  remainingBusinessProfit: number;
}> {
  const { invoice, calc, existingContribution, rateAuthorization, actorEmail, isCancel } = params;
  const now = params.now || new Date().toISOString();
  const isTest = Boolean(invoice.isTest);
  const summaryDocId = isTest ? 'partnership_summary_test' : 'partnership_summary_prod';

  // Read summary doc BEFORE staging writes
  const currentSummaryDoc =
    ((await tx.getDoc<VisitChittorgarhPartnershipSummaryDoc>(
      summaryDocId,
      'settings'
    )) as unknown as PartnershipSummaryDoc | null) ||
    createEmptySummaryDoc('visit_chittorgarh', isTest);

  // Resolve contribution rate: preserves historical rate on edit/payment/cancel unless explicitly re-authorized
  const validatedRate = resolveValidatedContributionRate(
    rateAuthorization ?? null,
    existingContribution
      ? {
          appliedContributionRate:
            existingContribution.appliedContributionRate ?? existingContribution.contributionRate,
          isExceptionalRate: existingContribution.isExceptionalRate,
          exceptionReason: existingContribution.exceptionReason,
          historicalAgreementReference: existingContribution.historicalAgreementReference,
        }
      : null
  );

  const priorPaid = existingContribution?.contributionPaid ?? 0;
  const priorAdjustment = existingContribution?.manualAdjustment ?? 0;
  const hasPreviousAdjustment = Boolean(
    existingContribution &&
      (priorAdjustment !== 0 ||
        existingContribution.contributionStatus === 'ADJUSTED' ||
        (existingContribution.excessContribution ?? 0) > 0)
  );

  const billingAmount = invoice.finalCustomerBilling;
  const amountReceived = invoice.amountReceived;
  const supplierCosts = calc
    ? calc.totalSupplierCosts
    : invoice.internalFinancials.totalSupplierCosts;
  const additionalExpenses = calc
    ? calc.additionalBusinessExpenses
    : invoice.internalFinancials.additionalBusinessExpenses;
  const hasUnknownSupplierCost = calc
    ? calc.hasUnknownSupplierCost
    : invoice.internalFinancials.hasUnknownSupplierCost;
  const hasEstimatedSupplierCost = calc
    ? calc.hasEstimatedSupplierCost
    : Boolean(
        invoice.internalFinancials.hasEstimatedSupplierCost ??
          invoice.internalFinancials.estimatedSupplierCosts > 0
      );

  const isFinalizedBooking = Boolean(
    invoice.serviceCompleted &&
      !hasUnknownSupplierCost &&
      !hasEstimatedSupplierCost &&
      invoice.balanceDue === 0 &&
      invoice.status !== 'CANCELLED'
  );

  const metrics = computePartnershipMetrics({
    agreedBillingAmount: billingAmount,
    amountReceived,
    supplierCosts,
    additionalExpenses,
    contributionPaid: priorPaid,
    manualAdjustment: priorAdjustment,
    appliedContributionRate: validatedRate.appliedContributionRate,
    isExceptionalRate: validatedRate.isExceptionalRate,
    isFinalized: isFinalizedBooking,
    isCancelled: Boolean(isCancel || invoice.status === 'CANCELLED'),
    hasPreviousAdjustment,
    hasUnknownSupplierCost,
    hasEstimatedSupplierCost,
  });

  // Maintain rate history audit trail cleanly
  const existingHistory: VisitChittorgarhContributionRateHistory[] = Array.isArray(
    existingContribution?.contributionRateHistory
  )
    ? [...existingContribution.contributionRateHistory]
    : [];

  const prevRate =
    existingContribution?.appliedContributionRate ?? existingContribution?.contributionRate;
  const rateChanged =
    !existingContribution ||
    prevRate !== validatedRate.appliedContributionRate ||
    Boolean(existingContribution.isExceptionalRate) !== validatedRate.isExceptionalRate;

  if (rateChanged) {
    existingHistory.push({
      rate: validatedRate.appliedContributionRate,
      previousRate: existingContribution ? prevRate : undefined,
      isExceptionalRate: validatedRate.isExceptionalRate,
      reason: validatedRate.exceptionReason,
      historicalAgreementReference: validatedRate.historicalAgreementReference,
      authorizedBy: actorEmail,
      authorizedAt: now,
      note: !existingContribution
        ? validatedRate.isExceptionalRate
          ? `Authorized exceptional ${validatedRate.appliedContributionRate}% rate at creation`
          : 'Default standard 5% contribution rate'
        : `Rate updated from ${prevRate}% to ${validatedRate.appliedContributionRate}%`,
    });
  }

  const serviceSummaryNames = invoice.services
    .map((s) => s.serviceName)
    .filter(Boolean)
    .slice(0, 3)
    .join(', ');
  const projectName = serviceSummaryNames
    ? `${invoice.tourDetails.destination || 'Tourism'} — ${serviceSummaryNames}`
    : invoice.tourDetails.destination || `Tourism Booking (${invoice.invoiceNumber})`;

  const contributionId = `contribution_${invoice.id}`;
  const authorizedBy =
    rateChanged || !existingContribution?.authorizedBy
      ? actorEmail
      : existingContribution.authorizedBy;
  const authorizedAt =
    rateChanged || !existingContribution?.authorizedAt ? now : existingContribution.authorizedAt;

  const contributionDoc: VisitChittorgarhContributionDoc = {
    id: contributionId,
    docType: 'contribution',
    businessId: 'visit_chittorgarh',
    originType: 'INVOICE',
    sourceInvoiceId: invoice.id,
    sourceProjectId: invoice.id,
    projectRef: invoice.invoiceNumber,
    invoiceNumber: invoice.invoiceNumber,
    projectName,
    workDescription: invoice.services.map((s) => s.serviceName).join(' • '),
    customerId: invoice.customerId,
    customerName: invoice.customerSnapshot.fullName,
    activityDate: invoice.tourDetails.visitDate || invoice.issueDate,
    financialYear: invoice.financialYear,
    projectStatus: mapVisitStatusToProjectStatus(invoice.status, invoice.serviceCompleted),
    agreedBillingAmount: metrics.agreedBillingAmount,
    amountReceived: metrics.amountReceived,
    supplierCosts: metrics.supplierCosts,
    additionalExpenses: metrics.additionalExpenses,
    totalExpenses: metrics.totalExpenses,
    estimatedNetProfit: metrics.estimatedNetProfit,
    netRealizedProfit: metrics.netRealizedProfit,
    contributionRate: validatedRate.appliedContributionRate,
    standardContributionRate: 5,
    appliedContributionRate: validatedRate.appliedContributionRate,
    standardContributionAmount: metrics.standardContributionAmount,
    actualContributionAmount: metrics.actualContributionAmount,
    isExceptionalRate: validatedRate.isExceptionalRate,
    exceptionReason: validatedRate.exceptionReason,
    historicalAgreementReference: validatedRate.historicalAgreementReference,
    authorizedBy,
    authorizedAt,
    contributionRateHistory: existingHistory,
    provisionalStandardContribution: metrics.provisionalStandardContribution,
    provisionalContribution: metrics.provisionalContribution,
    calculatedContribution: metrics.actualContributionAmount,
    manualAdjustment: metrics.manualAdjustment,
    effectiveContributionLiability: metrics.effectiveContributionLiability,
    contributionPaid: metrics.contributionPaid,
    pendingContribution: metrics.pendingContribution,
    excessContribution: metrics.excessContribution,
    remainingBusinessProfit: metrics.remainingBusinessProfit,
    contributionStatus: metrics.contributionStatus,
    eligibleForFinalization: metrics.eligibleForFinalization,
    hasUnknownSupplierCost,
    hasEstimatedSupplierCost,
    isProfitFinalized: metrics.isProfitFinalized,
    finalizedNetProfit: metrics.finalizedNetProfit,
    financialFinalizationStatus: calc?.financialFinalizationStatus || invoice.internalFinancials.financialFinalizationStatus,
    adjustmentNote:
      metrics.excessContribution > 0
        ? `Previous payments ₹${metrics.contributionPaid.toFixed(2)} exceed updated liability ₹${metrics.effectiveContributionLiability.toFixed(2)} by ₹${metrics.excessContribution.toFixed(2)} after invoice update/cancellation.`
        : existingContribution?.adjustmentNote,
    lastPaymentDate: existingContribution?.lastPaymentDate,
    isTest,
    testRunId: invoice.testRunId,
    createdAt: existingContribution?.createdAt || invoice.createdAt || now,
    updatedAt: now,
  };

  await tx.setDoc(contributionDoc);

  // Maintain aggregated Partnership Summary delta transactionally
  const prevRecord = existingContribution ? toPartnershipRecord(existingContribution) : null;
  const nextRecord = toPartnershipRecord(contributionDoc);
  const nextSummaryDoc = applyContributionSummaryDelta(currentSummaryDoc, prevRecord, nextRecord);
  await tx.setDoc(nextSummaryDoc as unknown as VisitChittorgarhPartnershipSummaryDoc);

  // Audit exceptional rate authorizations or paid-after-adjustment events
  if (rateChanged && validatedRate.isExceptionalRate) {
    await tx.setDoc({
      id: generateSecureId('audit'),
      docType: 'audit',
      businessId: 'visit_chittorgarh',
      action: 'CONTRIBUTION_ADJUSTED',
      entityType: 'contribution',
      entityId: contributionId,
      summary: `Authorized exceptional ${validatedRate.appliedContributionRate}% Sawariya Ji contribution on ${invoice.invoiceNumber} (Reason: ${validatedRate.exceptionReason})`,
      actorEmail,
      isTest,
      testRunId: invoice.testRunId,
      createdAt: now,
    });
  } else if (
    existingContribution &&
    toPaise(existingContribution.actualContributionAmount ?? existingContribution.calculatedContribution) !==
      toPaise(metrics.actualContributionAmount) &&
    priorPaid > 0
  ) {
    await tx.setDoc({
      id: generateSecureId('audit'),
      docType: 'audit',
      businessId: 'visit_chittorgarh',
      action: 'CONTRIBUTION_ADJUSTED',
      entityType: 'contribution',
      entityId: contributionId,
      summary: `Synced contribution after ${isCancel ? 'cancellation' : 'invoice update'} on ${invoice.invoiceNumber}: Liability updated to ₹${metrics.actualContributionAmount.toFixed(2)}, Paid preserved ₹${metrics.contributionPaid.toFixed(2)}`,
      actorEmail,
      isTest,
      testRunId: invoice.testRunId,
      createdAt: now,
    });
  }

  const partnershipPreview: VisitChittorgarhInvoice['partnershipPreview'] = {
    sourceInvoiceId: invoice.id,
    invoiceNumber: invoice.invoiceNumber,
    businessId: 'visit_chittorgarh',
    contributionRate: validatedRate.appliedContributionRate,
    standardContributionRate: 5,
    appliedContributionRate: validatedRate.appliedContributionRate,
    standardContributionAmount: metrics.standardContributionAmount,
    actualContributionAmount: metrics.actualContributionAmount,
    isExceptionalRate: validatedRate.isExceptionalRate,
    exceptionReason: validatedRate.exceptionReason,
    historicalAgreementReference: validatedRate.historicalAgreementReference,
    authorizedBy,
    authorizedAt,
    provisionalContribution: metrics.provisionalContribution,
    netRealizedProfit: metrics.netRealizedProfit,
    calculatedContribution: metrics.actualContributionAmount,
    contributionPaid: metrics.contributionPaid,
    pendingContribution: metrics.pendingContribution,
    excessContribution: metrics.excessContribution,
    contributionStatus: metrics.contributionStatus,
    eligibleForFinalization: metrics.eligibleForFinalization,
  };

  return {
    contributionDoc,
    partnershipPreview,
    actualContributionAmount: metrics.actualContributionAmount,
    remainingBusinessProfit: metrics.remainingBusinessProfit,
  };
}

