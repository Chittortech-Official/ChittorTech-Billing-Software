import {
  SUBCOLLECTION_BY_DOC_TYPE as VISIT_SUBCOL_BY_TYPE,
  decodeCursorToken,
  encodeCursorToken,
  type CursorPageResult,
  type VisitChittorgarhDoc,
  type VisitChittorgarhRepository,
  type VisitRepositoryTransaction,
} from '../visit-chittorgarh/repository.ts';
import type {
  VisitChittorgarhAuditEntry,
  VisitChittorgarhContributionDoc,
  VisitChittorgarhContributionPaymentDoc,
  VisitChittorgarhInvoice,
  VisitChittorgarhPartnershipSummaryDoc,
} from '../visit-chittorgarh/types.ts';
import {
  computePartnershipMetrics,
  normalizeLegacyContributionStatus,
} from './calculator.ts';
import type {
  PartnershipAuditDoc,
  PartnershipBusinessId,
  PartnershipContributionPaymentDoc,
  PartnershipContributionRecord,
  PartnershipCounterDoc,
  PartnershipManualProjectDoc,
  PartnershipSummaryDoc,
} from './types.ts';

export const CHITTORTECH_PARTNERSHIP_COLLECTION = 'chittortech_partnership';
export const CHITTORTECH_WORKSPACE_DOC_ID = 'workspace';

export type ChittorTechSubcollectionName =
  | 'projects'
  | 'contributions'
  | 'contribution_payments'
  | 'counters'
  | 'settings'
  | 'audit_logs';

export type ChittorTechPartnershipDoc =
  | PartnershipManualProjectDoc
  | PartnershipContributionRecord
  | PartnershipContributionPaymentDoc
  | PartnershipCounterDoc
  | PartnershipSummaryDoc
  | PartnershipAuditDoc;

export type ChittorTechDocType = ChittorTechPartnershipDoc['docType'];

export const CT_SUBCOLLECTION_BY_DOC_TYPE: Record<
  ChittorTechDocType,
  ChittorTechSubcollectionName
> = {
  manual_project: 'projects',
  contribution: 'contributions',
  contribution_payment: 'contribution_payments',
  counter: 'counters',
  partnership_summary: 'settings',
  audit: 'audit_logs',
};

export interface PartnershipWorkspaceTx {
  getContribution(id: string): Promise<PartnershipContributionRecord | null>;
  getSummary(isTest: boolean): Promise<PartnershipSummaryDoc | null>;
  getManualProject(id: string): Promise<PartnershipManualProjectDoc | null>;
  getVisitInvoice(id: string): Promise<VisitChittorgarhInvoice | null>;
  getContributionPayment(id: string): Promise<PartnershipContributionPaymentDoc | null>;
  getCounter(id: string): Promise<PartnershipCounterDoc | null>;
  findPaymentByIdempotencyKey(key: string): Promise<PartnershipContributionPaymentDoc | null>;
  setDoc(
    doc:
      | PartnershipContributionRecord
      | PartnershipContributionPaymentDoc
      | PartnershipManualProjectDoc
      | PartnershipSummaryDoc
      | PartnershipCounterDoc
      | PartnershipAuditDoc
      | VisitChittorgarhInvoice
  ): Promise<void>;
}

export interface PartnershipPageQuery {
  subcollection: 'projects' | 'contributions' | 'contribution_payments' | 'audit_logs';
  pageSize?: number;
  cursor?: string | null;
  sortField?: 'createdAt' | 'updatedAt';
  includeTest?: boolean;
  filterFn?: (doc: ChittorTechPartnershipDoc | VisitChittorgarhDoc) => boolean;
}

export interface PartnershipWorkspaceAdapter {
  readonly businessId: PartnershipBusinessId;
  readonly isLiveFirestore: boolean;
  pingConnection(): Promise<boolean>;
  queryPage<T extends ChittorTechPartnershipDoc | VisitChittorgarhDoc>(
    req: PartnershipPageQuery
  ): Promise<CursorPageResult<T>>;
  countSubcollection(
    subcollection: 'projects' | 'contributions' | 'contribution_payments' | 'audit_logs',
    includeTest?: boolean
  ): Promise<number>;
  getSummaryDoc(isTest: boolean): Promise<PartnershipSummaryDoc | null>;
  getContributionDoc(id: string): Promise<PartnershipContributionRecord | null>;
  getManualProjectDoc(id: string): Promise<PartnershipManualProjectDoc | null>;
  runTransaction<R>(fn: (tx: PartnershipWorkspaceTx) => Promise<R>): Promise<R>;
}

export interface ChittorTechPartnershipRepository {
  readonly mode: 'firestore-live' | 'firestore-emulator';
  readonly isLiveFirestore: boolean;
  pingConnection(): Promise<boolean>;
  getDoc<T extends ChittorTechPartnershipDoc>(
    id: string,
    subcollection?: ChittorTechSubcollectionName
  ): Promise<T | null>;
  queryPage<T extends ChittorTechPartnershipDoc>(req: {
    subcollection: ChittorTechSubcollectionName;
    pageSize?: number;
    cursor?: string | null;
    sortField?: 'createdAt' | 'updatedAt';
    includeTest?: boolean;
    filterFn?: (doc: T) => boolean;
  }): Promise<CursorPageResult<T>>;
  countSubcollection(subcollection: ChittorTechSubcollectionName, includeTest?: boolean): Promise<number>;
  runTransaction<R>(
    fn: (tx: {
      getDoc<T extends ChittorTechPartnershipDoc>(
        id: string,
        subcollection?: ChittorTechSubcollectionName
      ): Promise<T | null>;
      listByDocType<T extends ChittorTechPartnershipDoc>(
        docType: T['docType'],
        limitCount?: number
      ): Promise<T[]>;
      setDoc<T extends ChittorTechPartnershipDoc>(doc: T): Promise<void>;
    }) => Promise<R>
  ): Promise<R>;
}

export function normalizeVisitContributionToPartnership(
  doc: VisitChittorgarhContributionDoc
): PartnershipContributionRecord {
  const stdRate = 5 as const;
  const appliedRate = doc.appliedContributionRate ?? doc.contributionRate ?? 5;
  const rawStatus =
    doc.contributionStatus === 'PARTIAL' ? 'PARTIALLY_PAID' : doc.contributionStatus;

  // Normalize un-migrated historical PROVISIONAL contribution docs whose supplier costs ARE known
  // directly from agreed billing and actual costs without mutating persisted Firestore records unprompted.
  const canDeriveKnownProfit =
    doc.projectStatus !== 'CANCELLED' &&
    !doc.hasUnknownSupplierCost &&
    rawStatus === 'PROVISIONAL';

  const derived = canDeriveKnownProfit
    ? computePartnershipMetrics({
        agreedBillingAmount: doc.agreedBillingAmount ?? 0,
        amountReceived: doc.amountReceived ?? 0,
        supplierCosts: doc.supplierCosts ?? 0,
        additionalExpenses: doc.additionalExpenses ?? 0,
        contributionPaid: doc.contributionPaid ?? 0,
        manualAdjustment: doc.manualAdjustment ?? 0,
        appliedContributionRate: appliedRate,
        isExceptionalRate: Boolean(doc.isExceptionalRate ?? appliedRate < stdRate),
        isFinalized: true,
        isCancelled: false,
        hasPreviousAdjustment: Boolean(doc.manualAdjustment),
        hasUnknownSupplierCost: false,
        hasEstimatedSupplierCost: Boolean(doc.hasEstimatedSupplierCost),
      })
    : null;

  const stdAmt =
    derived?.standardContributionAmount ?? doc.standardContributionAmount ?? doc.calculatedContribution ?? 0;
  const actAmt =
    derived?.actualContributionAmount ?? doc.actualContributionAmount ?? doc.calculatedContribution ?? 0;
  const status = derived
    ? derived.contributionStatus
    : normalizeLegacyContributionStatus(rawStatus);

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
    agreedBillingAmount: doc.agreedBillingAmount ?? doc.netRealizedProfit ?? 0,
    amountReceived: doc.amountReceived ?? doc.agreedBillingAmount ?? doc.netRealizedProfit ?? 0,
    supplierCosts: doc.supplierCosts ?? 0,
    additionalExpenses: doc.additionalExpenses ?? 0,
    totalExpenses: doc.totalExpenses ?? (doc.supplierCosts ?? 0) + (doc.additionalExpenses ?? 0),
    estimatedNetProfit:
      derived?.estimatedNetProfit ?? doc.estimatedNetProfit ?? doc.netRealizedProfit ?? 0,
    netRealizedProfit:
      derived?.netRealizedProfit ?? doc.netRealizedProfit ?? 0,
    contributionRate: appliedRate,
    standardContributionRate: stdRate,
    appliedContributionRate: appliedRate,
    standardContributionAmount: stdAmt,
    actualContributionAmount: actAmt,
    isExceptionalRate: Boolean(doc.isExceptionalRate ?? appliedRate < stdRate),
    exceptionReason: doc.exceptionReason,
    historicalAgreementReference: doc.historicalAgreementReference,
    authorizedBy: doc.authorizedBy,
    authorizedAt: doc.authorizedAt,
    contributionRateHistory: doc.contributionRateHistory,
    provisionalStandardContribution:
      derived?.provisionalStandardContribution ??
      doc.provisionalStandardContribution ??
      doc.provisionalContribution ??
      stdAmt,
    provisionalContribution:
      derived?.provisionalContribution ?? doc.provisionalContribution ?? actAmt,
    calculatedContribution: actAmt,
    manualAdjustment: derived?.manualAdjustment ?? doc.manualAdjustment ?? 0,
    effectiveContributionLiability:
      derived?.effectiveContributionLiability ?? doc.effectiveContributionLiability ?? actAmt,
    contributionPaid: derived?.contributionPaid ?? doc.contributionPaid ?? 0,
    pendingContribution:
      derived?.pendingContribution ??
      doc.pendingContribution ??
      Math.max(0, actAmt - (doc.contributionPaid ?? 0)),
    excessContribution:
      derived?.excessContribution ??
      doc.excessContribution ??
      Math.max(0, (doc.contributionPaid ?? 0) - actAmt),
    remainingBusinessProfit:
      derived?.remainingBusinessProfit ??
      doc.remainingBusinessProfit ??
      (doc.netRealizedProfit - actAmt),
    contributionStatus: status,
    eligibleForFinalization: derived?.eligibleForFinalization ?? doc.eligibleForFinalization,
    hasUnknownSupplierCost: Boolean(doc.hasUnknownSupplierCost),
    hasEstimatedSupplierCost: Boolean(doc.hasEstimatedSupplierCost),
    isProfitFinalized: derived ? derived.isProfitFinalized : doc.isProfitFinalized,
    finalizedNetProfit: derived ? derived.finalizedNetProfit : doc.finalizedNetProfit,
    financialFinalizationStatus: doc.financialFinalizationStatus,
    adjustmentNote: doc.adjustmentNote,
    lastPaymentDate: doc.lastPaymentDate,
    isTest: doc.isTest,
    testRunId: doc.testRunId,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export function createVisitPartnershipAdapter(
  repo: VisitChittorgarhRepository
): PartnershipWorkspaceAdapter {
  return {
    businessId: 'visit_chittorgarh',
    isLiveFirestore: repo.isLiveFirestore,
    pingConnection: () => repo.pingConnection(),
    queryPage: async <T extends ChittorTechPartnershipDoc | VisitChittorgarhDoc>(
      req: PartnershipPageQuery
    ) => {
      if (req.subcollection === 'projects') {
        // Visit Chittorgarh projects come from Tourism Invoices synced into `contributions`
        return repo.queryPage({
          subcollection: 'contributions',
          pageSize: req.pageSize,
          cursor: req.cursor,
          sortField: req.sortField,
          includeTest: req.includeTest,
          filterFn: req.filterFn as ((doc: VisitChittorgarhDoc) => boolean) | undefined,
        }) as Promise<CursorPageResult<T>>;
      }
      return repo.queryPage({
        subcollection: req.subcollection,
        pageSize: req.pageSize,
        cursor: req.cursor,
        sortField: req.sortField,
        includeTest: req.includeTest,
        filterFn: req.filterFn as ((doc: VisitChittorgarhDoc) => boolean) | undefined,
      }) as Promise<CursorPageResult<T>>;
    },
    countSubcollection: (subcollection, includeTest) =>
      repo.countSubcollection(
        subcollection === 'projects' ? 'contributions' : subcollection,
        includeTest
      ),
    getSummaryDoc: async (isTest: boolean) => {
      const id = isTest ? 'partnership_summary_test' : 'partnership_summary_prod';
      const doc = await repo.getDoc<VisitChittorgarhPartnershipSummaryDoc>(id, 'settings');
      return (doc as unknown as PartnershipSummaryDoc | null) || null;
    },
    getContributionDoc: async (id: string) => {
      const doc = await repo.getDoc<VisitChittorgarhContributionDoc>(id, 'contributions');
      return doc ? normalizeVisitContributionToPartnership(doc) : null;
    },
    getManualProjectDoc: async () => null,
    runTransaction: <R>(fn: (tx: PartnershipWorkspaceTx) => Promise<R>) =>
      repo.runTransaction(async (vtx: VisitRepositoryTransaction) => {
        const adapterTx: PartnershipWorkspaceTx = {
          getContribution: async (id) => {
            const doc = await vtx.getDoc<VisitChittorgarhContributionDoc>(id, 'contributions');
            return doc ? normalizeVisitContributionToPartnership(doc) : null;
          },
          getSummary: async (isTest) => {
            const id = isTest ? 'partnership_summary_test' : 'partnership_summary_prod';
            const doc = await vtx.getDoc<VisitChittorgarhPartnershipSummaryDoc>(id, 'settings');
            return (doc as unknown as PartnershipSummaryDoc | null) || null;
          },
          getManualProject: async () => null,
          getVisitInvoice: (id) => vtx.getDoc<VisitChittorgarhInvoice>(id, 'invoices'),
          getContributionPayment: async (id) => {
            const doc = await vtx.getDoc<VisitChittorgarhContributionPaymentDoc>(
              id,
              'contribution_payments'
            );
            return (doc as unknown as PartnershipContributionPaymentDoc | null) || null;
          },
          getCounter: async () => null,
          findPaymentByIdempotencyKey: async (key) => {
            const list = await vtx.listByDocType<VisitChittorgarhContributionPaymentDoc>(
              'contribution_payment',
              100
            );
            const match = list.find((p) => p.idempotencyKey === key);
            return (match as unknown as PartnershipContributionPaymentDoc | undefined) || null;
          },
          setDoc: async (doc) => {
            if (doc.docType === 'manual_project') {
              throw new Error('Visit Chittorgarh does not store standalone manual projects.');
            }
            if (doc.docType === 'counter') {
              throw new Error('Visit Chittorgarh counters are reserved via invoice numbering.');
            }
            if (doc.docType === 'contribution_payment') {
              await vtx.setDoc(doc as unknown as VisitChittorgarhContributionPaymentDoc);
              return;
            }
            if (doc.docType === 'partnership_summary') {
              await vtx.setDoc(doc as unknown as VisitChittorgarhPartnershipSummaryDoc);
              return;
            }
            if (doc.docType === 'audit') {
              await vtx.setDoc(doc as unknown as VisitChittorgarhAuditEntry);
              return;
            }
            if (doc.docType === 'contribution') {
              await vtx.setDoc(doc as unknown as VisitChittorgarhContributionDoc);
              return;
            }
            if (doc.docType === 'invoice') {
              await vtx.setDoc(doc);
              return;
            }
            void VISIT_SUBCOL_BY_TYPE;
          },
        };
        return fn(adapterTx);
      }),
  };
}

export function createChittorTechPartnershipAdapter(
  repo: ChittorTechPartnershipRepository
): PartnershipWorkspaceAdapter {
  return {
    businessId: 'chittortech',
    isLiveFirestore: repo.isLiveFirestore,
    pingConnection: () => repo.pingConnection(),
    queryPage: <T extends ChittorTechPartnershipDoc | VisitChittorgarhDoc>(
      req: PartnershipPageQuery
    ) =>
      repo.queryPage({
        subcollection: req.subcollection,
        pageSize: req.pageSize,
        cursor: req.cursor,
        sortField: req.sortField,
        includeTest: req.includeTest,
        filterFn: req.filterFn as ((doc: ChittorTechPartnershipDoc) => boolean) | undefined,
      }) as Promise<CursorPageResult<T>>,
    countSubcollection: (subcollection, includeTest) =>
      repo.countSubcollection(subcollection, includeTest),
    getSummaryDoc: async (isTest: boolean) => {
      const id = isTest ? 'partnership_summary_test' : 'partnership_summary_prod';
      return repo.getDoc<PartnershipSummaryDoc>(id, 'settings');
    },
    getContributionDoc: (id: string) =>
      repo.getDoc<PartnershipContributionRecord>(id, 'contributions'),
    getManualProjectDoc: (id: string) =>
      repo.getDoc<PartnershipManualProjectDoc>(id, 'projects'),
    runTransaction: <R>(fn: (tx: PartnershipWorkspaceTx) => Promise<R>) =>
      repo.runTransaction(async (ctx) => {
        const adapterTx: PartnershipWorkspaceTx = {
          getContribution: (id) =>
            ctx.getDoc<PartnershipContributionRecord>(id, 'contributions'),
          getSummary: (isTest) =>
            ctx.getDoc<PartnershipSummaryDoc>(
              isTest ? 'partnership_summary_test' : 'partnership_summary_prod',
              'settings'
            ),
          getManualProject: (id) =>
            ctx.getDoc<PartnershipManualProjectDoc>(id, 'projects'),
          getVisitInvoice: async () => null,
          getContributionPayment: (id) =>
            ctx.getDoc<PartnershipContributionPaymentDoc>(id, 'contribution_payments'),
          getCounter: (id) => ctx.getDoc<PartnershipCounterDoc>(id, 'counters'),
          findPaymentByIdempotencyKey: async (key) => {
            const list = await ctx.listByDocType<PartnershipContributionPaymentDoc>(
              'contribution_payment',
              100
            );
            return list.find((p) => p.idempotencyKey === key) || null;
          },
          setDoc: async (doc) => {
            if (doc.docType === 'invoice') {
              throw new Error('ChittorTech partnership workspace cannot overwrite Visit Chittorgarh invoices.');
            }
            await ctx.setDoc(doc);
          },
        };
        return fn(adapterTx);
      }),
  };
}

export interface ConsolidatedCursorPayload {
  vc?: string | null;
  ct?: string | null;
}

export function encodeConsolidatedCursor(payload: ConsolidatedCursorPayload): string {
  const json = JSON.stringify(payload);
  return typeof Buffer !== 'undefined'
    ? Buffer.from(json, 'utf8').toString('base64url')
    : btoa(json);
}

export function decodeConsolidatedCursor(token?: string | null): ConsolidatedCursorPayload {
  if (!token) return {};
  try {
    const raw =
      typeof Buffer !== 'undefined'
        ? Buffer.from(token, 'base64url').toString('utf8')
        : atob(token);
    const parsed = JSON.parse(raw) as ConsolidatedCursorPayload;
    return {
      vc: typeof parsed.vc === 'string' ? parsed.vc : null,
      ct: typeof parsed.ct === 'string' ? parsed.ct : null,
    };
  } catch {
    return {};
  }
}

export { decodeCursorToken, encodeCursorToken };

