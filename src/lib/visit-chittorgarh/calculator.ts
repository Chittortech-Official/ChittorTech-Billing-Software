import { numberToIndianWords } from '../billing/gstEngine.ts';
import {
  paiseToRupees,
  parseDecimalToPaise,
  roundHalfAwayFromZero,
} from '../numericInput.ts';
import type {
  CalculatedServiceLine,
  FinancialFinalizationStatus,
  SupplierCostStatus,
  VisitChittorgarhFinancialCalculation,
  VisitChittorgarhServiceLineInput,
  VisitChittorgarhSupplierPaymentInput,
} from './types.ts';

export const SAWARIYA_JI_CONTRIBUTION_PERCENT = 5;

export function toPaise(rupees: number | string | null | undefined): number {
  return parseDecimalToPaise(rupees);
}

export function fromPaise(paise: number): number {
  return paiseToRupees(paise);
}

export function calculateNightsBetweenDates(checkIn?: string, checkOut?: string): number | null {
  if (!checkIn || !checkOut) return null;
  const start = new Date(`${checkIn}T00:00:00Z`);
  const end = new Date(`${checkOut}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const diffDays = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return diffDays >= 0 ? diffDays : null;
}

export function normalizeSupplierCostLine(line: VisitChittorgarhServiceLineInput): {
  supplierCostAgreed: number | null;
  supplierCostConfirmed: boolean;
  supplierCostStatus: SupplierCostStatus;
} {
  if (
    line.supplierCostStatus === 'PENDING' ||
    line.supplierCostAgreed === null ||
    line.supplierCostAgreed === undefined
  ) {
    return {
      supplierCostAgreed: null,
      supplierCostConfirmed: false,
      supplierCostStatus: 'PENDING',
    };
  }

  const rawCostPaise = Math.max(0, toPaise(line.supplierCostAgreed));
  const sanitizedCost = fromPaise(rawCostPaise);
  const isConfirmed =
    line.supplierCostStatus === 'CONFIRMED' ||
    (line.supplierCostStatus === undefined && line.supplierCostConfirmed === true);

  return {
    supplierCostAgreed: sanitizedCost,
    supplierCostConfirmed: isConfirmed,
    supplierCostStatus: isConfirmed ? 'CONFIRMED' : 'ESTIMATED',
  };
}

export interface CalculateVisitInvoiceParams {
  services: VisitChittorgarhServiceLineInput[];
  discountAmount?: number | null;
  additionalCharges?: number | null;
  additionalBusinessExpenses?: number | null;
  amountReceived?: number | null;
  serviceCompleted?: boolean;
  appliedContributionRate?: number;
  supplierPayments?: VisitChittorgarhSupplierPaymentInput[];
}

/**
 * Deterministic Visit Chittorgarh financial calculator using integer paise internally.
 * - Never treats unknown (null) or unconfirmed estimated supplier costs as finalized profit.
 * - Separates confirmed supplier costs, estimated supplier costs, and pending unknown lines cleanly.
 * - Keeps finalized profit & contribution nullable (`null`) while pending cost confirmation or completion.
 */
export function calculateVisitChittorgarhFinancials(
  params: CalculateVisitInvoiceParams
): VisitChittorgarhFinancialCalculation {
  let grossBillingPaise = 0;
  let confirmedSupplierPaise = 0;
  let estimatedSupplierPaise = 0;
  let pendingSupplierCostCount = 0;
  let estimatedSupplierCostCount = 0;

  const calculatedServices: CalculatedServiceLine[] = params.services.map((line) => {
    const qty =
      line.quantity === null || line.quantity === undefined || !Number.isFinite(line.quantity)
        ? 0
        : Math.max(0, Math.floor(line.quantity));
    const unitRatePaise = Math.max(0, toPaise(line.customerUnitRate));
    const lineTotalPaise =
      line.pricingMode === 'LUMP_SUM'
        ? unitRatePaise
        : roundHalfAwayFromZero(qty * unitRatePaise);

    grossBillingPaise += lineTotalPaise;

    const normalizedCost = normalizeSupplierCostLine(line);
    if (normalizedCost.supplierCostStatus === 'PENDING' || normalizedCost.supplierCostAgreed === null) {
      pendingSupplierCostCount += 1;
    } else if (normalizedCost.supplierCostStatus === 'CONFIRMED') {
      confirmedSupplierPaise += toPaise(normalizedCost.supplierCostAgreed);
    } else {
      estimatedSupplierCostCount += 1;
      estimatedSupplierPaise += toPaise(normalizedCost.supplierCostAgreed);
    }

    return {
      ...line,
      ...normalizedCost,
      quantity: qty,
      customerUnitRate: fromPaise(unitRatePaise),
      customerLineTotal: fromPaise(lineTotalPaise),
    };
  });

  const rawDiscountPaise = Math.max(0, toPaise(params.discountAmount));
  const discountPaise = Math.min(grossBillingPaise, rawDiscountPaise);
  const additionalChargesPaise = Math.max(0, toPaise(params.additionalCharges));
  const finalCustomerBillingPaise = Math.max(
    0,
    grossBillingPaise - discountPaise + additionalChargesPaise
  );

  // Clamp customer payment to [0, finalCustomerBilling]
  const rawReceivedPaise = Math.max(0, toPaise(params.amountReceived));
  const amountReceivedPaise = Math.min(finalCustomerBillingPaise, rawReceivedPaise);
  const balanceDuePaise = Math.max(0, finalCustomerBillingPaise - amountReceivedPaise);

  const additionalBusinessExpensesPaise = Math.max(
    0,
    toPaise(params.additionalBusinessExpenses)
  );
  const totalSupplierCostsPaise = confirmedSupplierPaise + estimatedSupplierPaise;
  const totalAttributableExpensesPaise =
    totalSupplierCostsPaise + additionalBusinessExpensesPaise;

  const supplierPayments = params.supplierPayments || [];
  const totalSupplierAmountPaidPaise = supplierPayments.reduce(
    (sum, p) => sum + Math.max(0, toPaise(p.amountPaid)),
    0
  );
  const supplierBalancePendingPaise = Math.max(
    0,
    totalSupplierCostsPaise - totalSupplierAmountPaidPaise
  );

  const hasUnknownSupplierCost = pendingSupplierCostCount > 0;
  const hasEstimatedSupplierCost = estimatedSupplierCostCount > 0;
  const allSupplierCostsConfirmed = !hasUnknownSupplierCost && !hasEstimatedSupplierCost;
  const serviceCompleted = params.serviceCompleted ?? true;

  const rawExpectedProfitPaise = finalCustomerBillingPaise - totalAttributableExpensesPaise;
  const rawRealizedProfitPaise = amountReceivedPaise - totalAttributableExpensesPaise;

  let financialFinalizationStatus: FinancialFinalizationStatus;
  if (hasUnknownSupplierCost) {
    financialFinalizationStatus = 'PENDING_SUPPLIER_COST';
  } else if (hasEstimatedSupplierCost) {
    financialFinalizationStatus = 'ESTIMATED';
  } else if (!serviceCompleted) {
    financialFinalizationStatus = 'PENDING_SERVICE_COMPLETION';
  } else if (balanceDuePaise > 0) {
    financialFinalizationStatus = 'PENDING_PAYMENT';
  } else {
    financialFinalizationStatus = 'FINALIZED';
  }

  // Never store or report unconfirmed/unknown cost estimates as finalized profits
  const estimatedExpectedProfit = !hasUnknownSupplierCost
    ? fromPaise(rawExpectedProfitPaise)
    : null;
  const provisionalRealizedProfit = !hasUnknownSupplierCost
    ? fromPaise(rawRealizedProfitPaise)
    : null;

  const expectedProfit = allSupplierCostsConfirmed ? fromPaise(rawExpectedProfitPaise) : null;
  const isFinalized = financialFinalizationStatus === 'FINALIZED';
  const realizedProfit = isFinalized ? fromPaise(rawRealizedProfitPaise) : null;

  const appliedRate =
    typeof params.appliedContributionRate === 'number' &&
    Number.isFinite(params.appliedContributionRate) &&
    params.appliedContributionRate > 0 &&
    params.appliedContributionRate <= SAWARIYA_JI_CONTRIBUTION_PERCENT
      ? roundHalfAwayFromZero(params.appliedContributionRate * 100) / 100
      : SAWARIYA_JI_CONTRIBUTION_PERCENT;
  const rateBps = roundHalfAwayFromZero(appliedRate * 100);

  const eligibleForContribution = Boolean(isFinalized && rawRealizedProfitPaise > 0);
  const projectedContributionPaise =
    !hasUnknownSupplierCost && rawExpectedProfitPaise > 0
      ? roundHalfAwayFromZero((rawExpectedProfitPaise * rateBps) / 10_000)
      : 0;

  let sawariyaJiContribution: number | null = null;
  let remainingBusinessProfit: number | null = null;

  if (isFinalized) {
    const contribPaise =
      rawRealizedProfitPaise > 0
        ? roundHalfAwayFromZero((rawRealizedProfitPaise * rateBps) / 10_000)
        : 0;
    sawariyaJiContribution = fromPaise(contribPaise);
    remainingBusinessProfit = fromPaise(rawRealizedProfitPaise - contribPaise);
  }

  const finalCustomerBilling = fromPaise(finalCustomerBillingPaise);

  return {
    services: calculatedServices,
    grossBilling: fromPaise(grossBillingPaise),
    discountAmount: fromPaise(discountPaise),
    additionalCharges: fromPaise(additionalChargesPaise),
    finalCustomerBilling,
    amountReceived: fromPaise(amountReceivedPaise),
    balanceDue: fromPaise(balanceDuePaise),
    amountInWords: numberToIndianWords(finalCustomerBilling),
    confirmedSupplierCosts: fromPaise(confirmedSupplierPaise),
    estimatedSupplierCosts: fromPaise(estimatedSupplierPaise),
    totalSupplierCosts: fromPaise(totalSupplierCostsPaise),
    additionalBusinessExpenses: fromPaise(additionalBusinessExpensesPaise),
    totalAttributableExpenses: fromPaise(totalAttributableExpensesPaise),
    totalSupplierAmountPaid: fromPaise(totalSupplierAmountPaidPaise),
    supplierBalancePending: fromPaise(supplierBalancePendingPaise),
    pendingSupplierCostCount,
    estimatedSupplierCostCount,
    hasUnknownSupplierCost,
    hasEstimatedSupplierCost,
    allSupplierCostsConfirmed,
    financialFinalizationStatus,
    estimatedExpectedProfit,
    provisionalRealizedProfit,
    expectedProfit,
    realizedProfit,
    eligibleForContribution,
    sawariyaJiContributionRate: appliedRate,
    sawariyaJiContribution,
    projectedContributionOnFullDelivery: !hasUnknownSupplierCost
      ? fromPaise(projectedContributionPaise)
      : null,
    remainingBusinessProfit,
  };
}

