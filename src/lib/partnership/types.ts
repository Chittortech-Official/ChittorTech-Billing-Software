export type PartnershipBusinessId = 'visit_chittorgarh' | 'chittortech';
export type PartnershipScope = PartnershipBusinessId | 'miscellaneous' | 'consolidated';

export function parsePartnershipScope(raw?: string | null): PartnershipScope {
  if (raw === 'chittortech' || raw === 'miscellaneous' || raw === 'consolidated') {
    return raw;
  }
  return 'visit_chittorgarh';
}

export type PartnershipOriginType = 'INVOICE' | 'MANUAL_PROJECT' | 'MISCELLANEOUS';

export type PartnershipProjectStatus =
  | 'RECEIVED'
  | 'IN_PROGRESS'
  | 'COMPLETED'
  | 'ON_HOLD'
  | 'CANCELLED';

export type PartnershipContributionStatus =
  | 'PROVISIONAL'
  | 'PENDING'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'NOT_APPLICABLE'
  | 'ADJUSTED';

export type PartnershipPaymentMethod = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'OTHER';

export type PartnershipPaymentEntryType = 'PAYMENT' | 'ADJUSTMENT' | 'REVERSAL';

export type PartnershipDateRangePreset =
  | 'ALL_TIME'
  | 'TODAY'
  | 'THIS_MONTH'
  | 'PREV_MONTH'
  | 'CURRENT_FY'
  | 'CUSTOM';

export type PartnershipReportType =
  | 'MONTHLY'
  | 'FINANCIAL_YEAR'
  | 'CUSTOM_RANGE'
  | 'PROJECT_WISE'
  | 'PAYMENT_HISTORY'
  | 'PENDING_CONTRIBUTION'
  | 'CONSOLIDATED_GROUP';

export interface PartnershipManualProjectDoc {
  id: string;
  docType: 'manual_project';
  businessId: 'chittortech';
  entryCategory?: 'PROJECT' | 'MISCELLANEOUS';
  incomeCategory?: string;
  projectRef: string;
  financialYear: string;
  projectName: string;
  customerName: string;
  workDescription: string;
  receivedDate: string;
  completionDate: string;
  projectStatus: Exclude<PartnershipProjectStatus, 'CANCELLED'>;
  isExceptional?: boolean;
  appliedContributionRate?: number;
  exceptionReason?: string;
  historicalAgreementReference?: string;
  authorizedBy?: string;
  authorizedAt?: string;
  agreedAmount: number;
  paymentReceived: number;
  directExpenses: number;
  otherExpenses: number;
  remarks: string;
  createdBy: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PartnershipContributionRateHistoryEntry {
  rate: number;
  previousRate?: number;
  isExceptionalRate: boolean;
  reason?: string;
  historicalAgreementReference?: string;
  authorizedBy: string;
  authorizedAt: string;
  note?: string;
}

export interface PartnershipRateAuthorizationInput {
  appliedContributionRate?: number;
  isExceptionalRate?: boolean;
  exceptionReason?: string;
  historicalAgreementReference?: string;
  explicitlyConfirmed?: boolean;
}

export interface PartnershipContributionRecord {
  id: string;
  docType: 'contribution';
  businessId: PartnershipBusinessId;
  originType: PartnershipOriginType;
  incomeCategory?: string;
  sourceInvoiceId: string;
  sourceProjectId: string;
  projectRef: string;
  invoiceNumber: string;
  projectName: string;
  workDescription: string;
  customerId: string;
  customerName: string;
  activityDate: string;
  financialYear: string;
  projectStatus: PartnershipProjectStatus;
  agreedBillingAmount: number;
  amountReceived: number;
  supplierCosts: number;
  additionalExpenses: number;
  totalExpenses: number;
  estimatedNetProfit: number;
  netRealizedProfit: number;
  contributionRate: number;
  standardContributionRate: 5;
  appliedContributionRate: number;
  standardContributionAmount: number;
  actualContributionAmount: number;
  isExceptionalRate: boolean;
  exceptionReason?: string;
  historicalAgreementReference?: string;
  authorizedBy?: string;
  authorizedAt?: string;
  contributionRateHistory?: PartnershipContributionRateHistoryEntry[];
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
  isProfitFinalized?: boolean;
  finalizedNetProfit?: number | null;
  financialFinalizationStatus?: string;
  adjustmentNote?: string;
  lastPaymentDate?: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PartnershipContributionPaymentDoc {
  id: string;
  docType: 'contribution_payment';
  businessId: PartnershipBusinessId;
  originType?: PartnershipOriginType;
  entryType: PartnershipPaymentEntryType;
  contributionId: string;
  sourceInvoiceId: string;
  projectRef: string;
  projectName: string;
  customerName: string;
  paymentDate: string;
  financialYear: string;
  amount: number;
  method: PartnershipPaymentMethod;
  transactionRef: string;
  templeReceiptNumber: string;
  remarks: string;
  recordedBy: string;
  recordedAt: string;
  idempotencyKey: string;
  reversedPaymentId?: string;
  adjustmentDelta?: number;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
}

export interface PartnershipAuditDoc {
  id: string;
  docType: 'audit';
  businessId: PartnershipBusinessId;
  action:
    | 'CONTRIBUTION_SYNCED'
    | 'CONTRIBUTION_PAYMENT_RECORDED'
    | 'CONTRIBUTION_ADJUSTED'
    | 'CONTRIBUTION_PAYMENT_REVERSED'
    | 'MANUAL_PROJECT_CREATED'
    | 'MANUAL_PROJECT_UPDATED';
  entityType: 'contribution' | 'contribution_payment' | 'manual_project';
  entityId: string;
  summary: string;
  actorEmail: string;
  isTest?: boolean;
  testRunId?: string;
  createdAt: string;
}

export interface PartnershipCounterDoc {
  id: string;
  docType: 'counter';
  businessId: 'chittortech';
  financialYear: string;
  lastSeq: number;
  isTest?: boolean;
  updatedAt: string;
}

export interface PartnershipSummaryDoc {
  id: 'partnership_summary_prod' | 'partnership_summary_test';
  docType: 'partnership_summary';
  businessId: PartnershipBusinessId;
  isTest: boolean;
  totalProjectsCount: number;
  completedProjectsCount: number;
  provisionalCount: number;
  pendingCount: number;
  partiallyPaidCount: number;
  paidCount: number;
  notApplicableCount: number;
  adjustedCount: number;
  totalBillingPaise: number;
  totalAmountReceivedPaise: number;
  totalSupplierCostsPaise: number;
  totalAdditionalExpensesPaise: number;
  totalExpensesPaise: number;
  totalEstimatedProfitPaise: number;
  totalRealizedProfitPaise: number;
  totalProvisionalContributionPaise: number;
  totalCalculatedContributionPaise: number;
  totalStandardContributionPaise: number;
  standardContributionCount: number;
  exceptionalContributionCount: number;
  totalManualAdjustmentPaise: number;
  totalContributionPaidPaise: number;
  totalPendingContributionPaise: number;
  totalExcessContributionPaise: number;
  totalRemainingBusinessProfitPaise: number;
  updatedAt: string;
}

export interface PartnershipKpiTotals {
  businessId: PartnershipScope;
  totalProjects: number;
  miscellaneousCount?: number;
  completedProjects: number;
  provisionalCount: number;
  pendingCount: number;
  partiallyPaidCount: number;
  paidCount: number;
  notApplicableCount: number;
  adjustedCount: number;
  totalBusinessBilling: number;
  totalAmountReceived: number;
  totalMiscellaneousIncome?: number;
  totalSupplierCosts: number;
  totalBusinessExpenses: number;
  totalAttributableExpenses: number;
  totalEstimatedNetProfit: number;
  totalNetProfit: number;
  totalProvisionalContribution: number;
  totalStandardContribution: number;
  totalSawariyaJiContribution: number;
  standardContributionCount: number;
  exceptionalContributionCount: number;
  totalContributionPaid: number;
  totalPendingContribution: number;
  totalExcessContribution: number;
  remainingBusinessProfit: number;
}

export interface PartnershipSummaryResponse {
  scope: PartnershipScope;
  rangePreset: PartnershipDateRangePreset;
  fromDate: string;
  toDate: string;
  rangeLabel: string;
  totals: PartnershipKpiTotals;
  byBusiness: {
    visit_chittorgarh: PartnershipKpiTotals;
    chittortech: PartnershipKpiTotals;
    miscellaneous?: PartnershipKpiTotals;
  };
  generatedAt: string;
}

export interface PartnershipStatementPayload {
  reportType: PartnershipReportType;
  scope: PartnershipScope;
  businessDisplayName: string;
  periodLabel: string;
  fromDate: string;
  toDate: string;
  generatedAt: string;
  generatedBy: string;
  totals: PartnershipKpiTotals;
  byBusiness: {
    visit_chittorgarh: PartnershipKpiTotals;
    chittortech: PartnershipKpiTotals;
    miscellaneous?: PartnershipKpiTotals;
  };
  contributions: PartnershipContributionRecord[];
  payments: PartnershipContributionPaymentDoc[];
  truncated: boolean;
}
