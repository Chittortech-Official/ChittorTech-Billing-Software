import type { VisitChittorgarhFinancialCalculation, VisitChittorgarhInvoice } from './types.ts';

/**
 * Prepares the canonical Sawariya Ji Partnership integration snapshot mapped to a source invoice.
 * Preserves a single unique sourceInvoiceId reference so edits or PDF regenerations never duplicate
 * or automatically mark a contribution as donated/paid.
 */
export function buildPartnershipIntegrationRecord(
  invoiceId: string,
  invoiceNumber: string,
  calc: VisitChittorgarhFinancialCalculation
): VisitChittorgarhInvoice['partnershipPreview'] {
  return {
    sourceInvoiceId: invoiceId,
    invoiceNumber,
    businessId: 'visit_chittorgarh',
    contributionRate: calc.sawariyaJiContributionRate,
    netRealizedProfit: calc.realizedProfit ?? 0,
    calculatedContribution: calc.sawariyaJiContribution ?? 0,
    contributionPaid: 0,
    contributionStatus: calc.eligibleForContribution
      ? 'PENDING'
      : calc.financialFinalizationStatus === 'FINALIZED'
      ? 'NOT_APPLICABLE'
      : 'PROVISIONAL',
    eligibleForFinalization: calc.eligibleForContribution,
  };
}

