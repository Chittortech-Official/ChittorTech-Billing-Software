import { getIndianFinancialYear } from '../billing/gstEngine.ts';
import { generateSecureId } from '../mail/mailer.ts';
import { fromPaise, toPaise } from '../visit-chittorgarh/calculator.ts';
import type { CursorPageResult, VisitChittorgarhDoc } from '../visit-chittorgarh/repository.ts';
import type { VisitChittorgarhContributionDoc } from '../visit-chittorgarh/types.ts';
import {
  applyContributionSummaryDelta,
  computePartnershipMetrics,
  createEmptySummaryDoc,
  normalizeLegacyContributionStatus,
  resolvePartnershipDateRange,
  resolveValidatedContributionRate,
  summaryDocToKpiTotals,
  combineKpiTotals,
} from './calculator.ts';
import {
  decodeConsolidatedCursor,
  encodeConsolidatedCursor,
  normalizeVisitContributionToPartnership,
  type ChittorTechPartnershipDoc,
  type PartnershipWorkspaceAdapter,
} from './repository.ts';
import type {
  PartnershipBusinessId,
  PartnershipContributionPaymentDoc,
  PartnershipContributionRateHistoryEntry,
  PartnershipContributionRecord,
  PartnershipContributionStatus,
  PartnershipCounterDoc,
  PartnershipDateRangePreset,
  PartnershipKpiTotals,
  PartnershipManualProjectDoc,
  PartnershipOriginType,
  PartnershipReportType,
  PartnershipScope,
  PartnershipStatementPayload,
  PartnershipSummaryDoc,
  PartnershipSummaryResponse,
} from './types.ts';
import {
  partnershipAdjustmentActionSchema,
  partnershipManualProjectSchema,
  partnershipPaymentSaveSchema,
} from './validation.ts';

export interface PartnershipAdapters {
  visit_chittorgarh: PartnershipWorkspaceAdapter;
  chittortech: PartnershipWorkspaceAdapter;
}

const SUMMARY_CACHE_TTL_MS = 15_000;
const summaryCache = new Map<string, { value: PartnershipSummaryResponse; expiresAt: number }>();

export function invalidatePartnershipSummaryCache(): void {
  summaryCache.clear();
}

function asContributionRecord(
  raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc
): PartnershipContributionRecord {
  if ((raw as PartnershipContributionRecord).businessId === 'visit_chittorgarh') {
    return normalizeVisitContributionToPartnership(
      raw as unknown as VisitChittorgarhContributionDoc
    );
  }
  const c = raw as PartnershipContributionRecord;
  return {
    ...c,
    originType:
      c.originType ||
      (c.sourceProjectId?.startsWith('proj_misc_') ? 'MISCELLANEOUS' : 'MANUAL_PROJECT'),
    standardContributionRate: 5,
    appliedContributionRate: c.appliedContributionRate ?? c.contributionRate ?? 5,
    standardContributionAmount: c.standardContributionAmount ?? c.calculatedContribution ?? 0,
    actualContributionAmount: c.actualContributionAmount ?? c.calculatedContribution ?? 0,
    isExceptionalRate: Boolean(c.isExceptionalRate),
    contributionStatus: normalizeLegacyContributionStatus(c.contributionStatus),
  };
}

function isMiscContribution(raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc): boolean {
  const c = raw as Partial<PartnershipContributionRecord>;
  return (
    c.originType === 'MISCELLANEOUS' ||
    Boolean(c.sourceProjectId && c.sourceProjectId.startsWith('proj_misc_'))
  );
}

function isMiscPayment(raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc): boolean {
  const p = raw as Partial<PartnershipContributionPaymentDoc>;
  return (
    p.originType === 'MISCELLANEOUS' ||
    Boolean(p.contributionId && p.contributionId.startsWith('contribution_proj_misc_'))
  );
}

async function fetchAllFilteredFromAdapter<T extends ChittorTechPartnershipDoc | VisitChittorgarhDoc>(
  adapter: PartnershipWorkspaceAdapter,
  subcollection: 'contributions' | 'contribution_payments' | 'audit_logs',
  options: {
    includeTest: boolean;
    maxRows?: number;
    filterFn?: (doc: T) => boolean;
  }
): Promise<{ items: T[]; truncated: boolean }> {
  const maxRows = options.maxRows ?? 2500;
  const collected: T[] = [];
  let cursor: string | null = null;
  let truncated = false;

  do {
    const page: CursorPageResult<T> = await adapter.queryPage<T>({
      subcollection,
      pageSize: 50,
      cursor,
      includeTest: options.includeTest,
      filterFn: options.filterFn
        ? (doc) => options.filterFn!(doc as T)
        : undefined,
    });
    for (const item of page.items) {
      collected.push(item);
      if (collected.length >= maxRows) {
        if (page.hasMore) truncated = true;
        return { items: collected, truncated };
      }
    }
    cursor = page.nextCursor;
  } while (cursor);

  return { items: collected, truncated };
}

/**
 * Authoritatively recomputes `settings/partnership_summary_*` directly from
 * surviving contribution records using integer-paise arithmetic.
 */
export async function reconcilePartnershipSummaryFromSurvivingDocs(
  adapter: PartnershipWorkspaceAdapter,
  isTest = false
): Promise<PartnershipSummaryDoc> {
  const { items } = await fetchAllFilteredFromAdapter(adapter, 'contributions', {
    includeTest: isTest,
    maxRows: 5000,
    filterFn: (doc) => Boolean((doc as { isTest?: boolean }).isTest) === isTest,
  });

  let acc = createEmptySummaryDoc(adapter.businessId, isTest);
  for (const raw of items) {
    acc = applyContributionSummaryDelta(acc, null, asContributionRecord(raw));
  }

  try {
    await adapter.runTransaction(async (tx) => {
      await tx.setDoc(acc);
    });
  } catch {
    // Non-fatal fallback: still return exact reconciled totals
  }
  invalidatePartnershipSummaryCache();
  return acc;
}

async function readOrBackfillSummaryDoc(
  adapter: PartnershipWorkspaceAdapter,
  isTest: boolean,
  forceReconcile = false
): Promise<PartnershipSummaryDoc> {
  const [existing, actualCount] = await Promise.all([
    adapter.getSummaryDoc(isTest),
    adapter.countSubcollection('contributions', isTest),
  ]);

  if (existing && !forceReconcile && existing.totalProjectsCount === actualCount) {
    return existing;
  }

  return reconcilePartnershipSummaryFromSurvivingDocs(adapter, isTest);
}

export async function getPartnershipSummary(
  adapters: PartnershipAdapters,
  options?: {
    scope?: PartnershipScope;
    rangePreset?: PartnershipDateRangePreset;
    fromDate?: string;
    toDate?: string;
    includeTest?: boolean;
    bypassCache?: boolean;
  }
): Promise<PartnershipSummaryResponse> {
  const scope: PartnershipScope = options?.scope || 'visit_chittorgarh';
  const rangePreset: PartnershipDateRangePreset = options?.rangePreset || 'ALL_TIME';
  const includeTest = options?.includeTest ?? false;
  const resolved = resolvePartnershipDateRange(rangePreset, options?.fromDate, options?.toDate);

  const cacheKey = `${scope}:${rangePreset}:${resolved.fromDate}:${resolved.toDate}:${includeTest ? 'test' : 'prod'}`;
  if (!options?.bypassCache) {
    const cached = summaryCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  let vcKpi: PartnershipKpiTotals;
  let ctKpi: PartnershipKpiTotals;
  let miscKpi: PartnershipKpiTotals;

  const splitChittorTechAndMisc = (
    items: (ChittorTechPartnershipDoc | VisitChittorgarhDoc)[]
  ): { ct: PartnershipKpiTotals; misc: PartnershipKpiTotals } => {
    let ctAcc = createEmptySummaryDoc('chittortech', includeTest);
    let miscAcc = createEmptySummaryDoc('chittortech', includeTest);
    for (const r of items) {
      const rec = asContributionRecord(r);
      if (isMiscContribution(rec)) {
        miscAcc = applyContributionSummaryDelta(miscAcc, null, rec);
      } else {
        ctAcc = applyContributionSummaryDelta(ctAcc, null, rec);
      }
    }
    const miscTotals = summaryDocToKpiTotals(miscAcc);
    return {
      ct: summaryDocToKpiTotals(ctAcc),
      misc: {
        ...miscTotals,
        businessId: 'miscellaneous',
        totalProjects: 0,
        miscellaneousCount: miscTotals.totalProjects,
        totalBusinessBilling: 0,
        totalAmountReceived: 0,
        totalMiscellaneousIncome: miscTotals.totalAmountReceived,
      },
    };
  };

  if (rangePreset === 'ALL_TIME' && !resolved.fromDate && !resolved.toDate) {
    const forceRec = Boolean(options?.bypassCache);
    const [vcDoc, ctDoc] = await Promise.all([
      readOrBackfillSummaryDoc(adapters.visit_chittorgarh, includeTest, forceRec),
      readOrBackfillSummaryDoc(adapters.chittortech, includeTest, forceRec),
    ]);
    vcKpi = summaryDocToKpiTotals(vcDoc);

    if (ctDoc.totalProjectsCount === 0) {
      ctKpi = summaryDocToKpiTotals(createEmptySummaryDoc('chittortech', includeTest));
      miscKpi = {
        ...summaryDocToKpiTotals(createEmptySummaryDoc('chittortech', includeTest)),
        businessId: 'miscellaneous',
        totalProjects: 0,
        miscellaneousCount: 0,
        totalBusinessBilling: 0,
        totalAmountReceived: 0,
        totalMiscellaneousIncome: 0,
      };
    } else {
      const ctRes = await fetchAllFilteredFromAdapter(adapters.chittortech, 'contributions', {
        includeTest,
      });
      const split = splitChittorTechAndMisc(ctRes.items);
      ctKpi = split.ct;
      miscKpi = split.misc;
    }
  } else {
    const dateFilter = (raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc) => {
      const rec = asContributionRecord(raw);
      const dt = (rec.activityDate || rec.createdAt.slice(0, 10)).slice(0, 10);
      if (resolved.fromDate && dt < resolved.fromDate) return false;
      if (resolved.toDate && dt > resolved.toDate) return false;
      return true;
    };

    const [vcRes, ctRes] = await Promise.all([
      fetchAllFilteredFromAdapter(adapters.visit_chittorgarh, 'contributions', {
        includeTest,
        filterFn: dateFilter,
      }),
      fetchAllFilteredFromAdapter(adapters.chittortech, 'contributions', {
        includeTest,
        filterFn: dateFilter,
      }),
    ]);

    let vcAcc = createEmptySummaryDoc('visit_chittorgarh', includeTest);
    for (const r of vcRes.items) {
      vcAcc = applyContributionSummaryDelta(vcAcc, null, asContributionRecord(r));
    }
    vcKpi = summaryDocToKpiTotals(vcAcc);

    const split = splitChittorTechAndMisc(ctRes.items);
    ctKpi = split.ct;
    miscKpi = split.misc;
  }

  const consolidatedKpi = combineKpiTotals(combineKpiTotals(vcKpi, ctKpi), miscKpi);
  const totals =
    scope === 'visit_chittorgarh'
      ? vcKpi
      : scope === 'chittortech'
      ? ctKpi
      : scope === 'miscellaneous'
      ? miscKpi
      : consolidatedKpi;

  const response: PartnershipSummaryResponse = {
    scope,
    rangePreset,
    fromDate: resolved.fromDate,
    toDate: resolved.toDate,
    rangeLabel: resolved.rangeLabel,
    totals,
    byBusiness: {
      visit_chittorgarh: vcKpi,
      chittortech: ctKpi,
      miscellaneous: miscKpi,
    },
    generatedAt: new Date().toISOString(),
  };

  summaryCache.set(cacheKey, {
    value: response,
    expiresAt: Date.now() + SUMMARY_CACHE_TTL_MS,
  });

  return response;
}

export async function queryPartnershipContributionsPage(
  adapters: PartnershipAdapters,
  options?: {
    scope?: PartnershipScope;
    pageSize?: number;
    cursor?: string | null;
    searchQuery?: string;
    statusFilter?: 'ALL' | PartnershipContributionStatus;
    rateFilter?: 'ALL' | 'STANDARD' | 'EXCEPTIONAL';
    originFilter?: 'ALL' | PartnershipOriginType;
    rangePreset?: PartnershipDateRangePreset;
    fromDate?: string;
    toDate?: string;
    includeTest?: boolean;
  }
): Promise<CursorPageResult<PartnershipContributionRecord> & { totalCount: number }> {
  const scope: PartnershipScope = options?.scope || 'visit_chittorgarh';
  const pageSize = Math.min(50, Math.max(1, options?.pageSize || 25));
  const includeTest = options?.includeTest ?? false;
  const q = (options?.searchQuery || '').trim().toLowerCase();
  const statusFilter = options?.statusFilter || 'ALL';
  const rateFilter = options?.rateFilter || 'ALL';
  const originFilter = options?.originFilter || 'ALL';
  const rangePreset = options?.rangePreset || 'ALL_TIME';
  const resolvedRange = resolvePartnershipDateRange(rangePreset, options?.fromDate, options?.toDate);

  const hasScopeSubset = scope === 'chittortech' || scope === 'miscellaneous';
  const hasFilter =
    hasScopeSubset ||
    Boolean(q) ||
    statusFilter !== 'ALL' ||
    rateFilter !== 'ALL' ||
    originFilter !== 'ALL' ||
    Boolean(resolvedRange.fromDate || resolvedRange.toDate);

  const filterFn = hasFilter
    ? (raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc) => {
        const rec = asContributionRecord(raw);
        if (scope === 'miscellaneous' && !isMiscContribution(rec)) return false;
        if (scope === 'chittortech' && isMiscContribution(rec)) return false;
        if (statusFilter !== 'ALL' && rec.contributionStatus !== statusFilter) return false;
        if (rateFilter === 'STANDARD' && rec.isExceptionalRate) return false;
        if (rateFilter === 'EXCEPTIONAL' && !rec.isExceptionalRate) return false;
        if (originFilter !== 'ALL' && rec.originType !== originFilter) return false;
        if (resolvedRange.fromDate || resolvedRange.toDate) {
          const dt = (rec.activityDate || rec.createdAt.slice(0, 10)).slice(0, 10);
          if (resolvedRange.fromDate && dt < resolvedRange.fromDate) return false;
          if (resolvedRange.toDate && dt > resolvedRange.toDate) return false;
        }
        if (q) {
          const hay = [
            rec.projectRef,
            rec.invoiceNumber,
            rec.projectName,
            rec.customerName,
            rec.incomeCategory || '',
            rec.exceptionReason || '',
            rec.historicalAgreementReference || '',
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }
    : undefined;

  if (scope !== 'consolidated') {
    const adapter = adapters[scope === 'miscellaneous' ? 'chittortech' : scope];
    const page = await adapter.queryPage({
      subcollection: 'contributions',
      pageSize,
      cursor: options?.cursor,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    });
    const normalizedItems = page.items.map(asContributionRecord);
    const totalCount = hasFilter
      ? normalizedItems.length
      : await adapter.countSubcollection('contributions', includeTest);

    return {
      items: normalizedItems,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      pageSize: page.pageSize,
      scannedReads: page.scannedReads,
      totalCount,
    };
  }

  // Consolidated cursor merge across both isolated workspaces
  const decoded = decodeConsolidatedCursor(options?.cursor);
  const [vcPage, ctPage] = await Promise.all([
    adapters.visit_chittorgarh.queryPage({
      subcollection: 'contributions',
      pageSize,
      cursor: decoded.vc || null,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    }),
    adapters.chittortech.queryPage({
      subcollection: 'contributions',
      pageSize,
      cursor: decoded.ct || null,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    }),
  ]);

  const combined = [...vcPage.items.map(asContributionRecord), ...ctPage.items.map(asContributionRecord)];
  combined.sort((a, b) => {
    if (b.createdAt !== a.createdAt) return b.createdAt.localeCompare(a.createdAt);
    return b.id.localeCompare(a.id);
  });

  const pageItems = combined.slice(0, pageSize);
  const hasMore = combined.length > pageSize || vcPage.hasMore || ctPage.hasMore;

  let nextCursor: string | null = null;
  if (hasMore && pageItems.length > 0) {
    const lastVc = [...pageItems].reverse().find((i) => i.businessId === 'visit_chittorgarh');
    const lastCt = [...pageItems].reverse().find((i) => i.businessId === 'chittortech');
    nextCursor = encodeConsolidatedCursor({
      vc: lastVc ? Buffer.from(JSON.stringify({ s: lastVc.createdAt, id: lastVc.id }), 'utf8').toString('base64url') : decoded.vc || null,
      ct: lastCt ? Buffer.from(JSON.stringify({ s: lastCt.createdAt, id: lastCt.id }), 'utf8').toString('base64url') : decoded.ct || null,
    });
  }

  const totalCount = hasFilter
    ? pageItems.length
    : (await adapters.visit_chittorgarh.countSubcollection('contributions', includeTest)) +
      (await adapters.chittortech.countSubcollection('contributions', includeTest));

  return {
    items: pageItems,
    nextCursor,
    hasMore,
    pageSize,
    scannedReads: vcPage.scannedReads + ctPage.scannedReads,
    totalCount,
  };
}

export async function queryPartnershipPaymentsPage(
  adapters: PartnershipAdapters,
  options?: {
    scope?: PartnershipScope;
    pageSize?: number;
    cursor?: string | null;
    contributionId?: string;
    searchQuery?: string;
    rangePreset?: PartnershipDateRangePreset;
    fromDate?: string;
    toDate?: string;
    includeTest?: boolean;
  }
): Promise<CursorPageResult<PartnershipContributionPaymentDoc> & { totalCount: number }> {
  const scope: PartnershipScope = options?.scope || 'visit_chittorgarh';
  const pageSize = Math.min(50, Math.max(1, options?.pageSize || 25));
  const includeTest = options?.includeTest ?? false;
  const q = (options?.searchQuery || '').trim().toLowerCase();
  const contributionId = (options?.contributionId || '').trim();
  const rangePreset = options?.rangePreset || 'ALL_TIME';
  const resolvedRange = resolvePartnershipDateRange(rangePreset, options?.fromDate, options?.toDate);

  const hasScopeSubset = scope === 'chittortech' || scope === 'miscellaneous';
  const hasFilter =
    hasScopeSubset ||
    Boolean(q) ||
    Boolean(contributionId) ||
    Boolean(resolvedRange.fromDate || resolvedRange.toDate);

  const filterFn = hasFilter
    ? (raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc) => {
        const p = raw as PartnershipContributionPaymentDoc;
        if (scope === 'miscellaneous' && !isMiscPayment(p)) return false;
        if (scope === 'chittortech' && isMiscPayment(p)) return false;
        if (contributionId && p.contributionId !== contributionId) return false;
        if (resolvedRange.fromDate && p.paymentDate < resolvedRange.fromDate) return false;
        if (resolvedRange.toDate && p.paymentDate > resolvedRange.toDate) return false;
        if (q) {
          const hay = [
            p.id,
            p.projectRef,
            p.projectName,
            p.customerName,
            p.transactionRef,
            p.templeReceiptNumber,
            p.remarks,
            p.recordedBy,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }
    : undefined;

  if (scope !== 'consolidated') {
    const adapter = adapters[scope === 'miscellaneous' ? 'chittortech' : scope];
    const page = await adapter.queryPage<PartnershipContributionPaymentDoc>({
      subcollection: 'contribution_payments',
      pageSize,
      cursor: options?.cursor,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    });
    const totalCount = hasFilter
      ? page.items.length
      : await adapter.countSubcollection('contribution_payments', includeTest);
    return { ...page, totalCount };
  }

  const decoded = decodeConsolidatedCursor(options?.cursor);
  const [vcPage, ctPage] = await Promise.all([
    adapters.visit_chittorgarh.queryPage<PartnershipContributionPaymentDoc>({
      subcollection: 'contribution_payments',
      pageSize,
      cursor: decoded.vc || null,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    }),
    adapters.chittortech.queryPage<PartnershipContributionPaymentDoc>({
      subcollection: 'contribution_payments',
      pageSize,
      cursor: decoded.ct || null,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    }),
  ]);

  const combined = [...vcPage.items, ...ctPage.items].sort((a, b) =>
    b.createdAt !== a.createdAt ? b.createdAt.localeCompare(a.createdAt) : b.id.localeCompare(a.id)
  );
  const pageItems = combined.slice(0, pageSize);
  const hasMore = combined.length > pageSize || vcPage.hasMore || ctPage.hasMore;

  let nextCursor: string | null = null;
  if (hasMore && pageItems.length > 0) {
    const lastVc = [...pageItems].reverse().find((i) => i.businessId === 'visit_chittorgarh');
    const lastCt = [...pageItems].reverse().find((i) => i.businessId === 'chittortech');
    nextCursor = encodeConsolidatedCursor({
      vc: lastVc
        ? Buffer.from(JSON.stringify({ s: lastVc.createdAt, id: lastVc.id }), 'utf8').toString('base64url')
        : decoded.vc || null,
      ct: lastCt
        ? Buffer.from(JSON.stringify({ s: lastCt.createdAt, id: lastCt.id }), 'utf8').toString('base64url')
        : decoded.ct || null,
    });
  }

  const totalCount = hasFilter
    ? pageItems.length
    : (await adapters.visit_chittorgarh.countSubcollection('contribution_payments', includeTest)) +
      (await adapters.chittortech.countSubcollection('contribution_payments', includeTest));

  return {
    items: pageItems,
    nextCursor,
    hasMore,
    pageSize,
    scannedReads: vcPage.scannedReads + ctPage.scannedReads,
    totalCount,
  };
}

export async function queryPartnershipAuditPage(
  adapters: PartnershipAdapters,
  options?: {
    scope?: PartnershipScope;
    pageSize?: number;
    cursor?: string | null;
    searchQuery?: string;
    includeTest?: boolean;
  }
) {
  const scope: PartnershipScope = options?.scope || 'visit_chittorgarh';
  const pageSize = Math.min(50, Math.max(1, options?.pageSize || 25));
  const includeTest = options?.includeTest ?? false;
  const q = (options?.searchQuery || '').trim().toLowerCase();

  const filterFn = (raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc) => {
    const entry = raw as { action?: string; entityType?: string; summary?: string; actorEmail?: string };
    const isPartnershipAction =
      entry.entityType === 'contribution' ||
      entry.entityType === 'contribution_payment' ||
      entry.entityType === 'manual_project' ||
      String(entry.action || '').startsWith('CONTRIBUTION_') ||
      String(entry.action || '').startsWith('MANUAL_PROJECT_') ||
      entry.action === 'INVOICE_CANCELLED';
    if (!isPartnershipAction) return false;
    if (q) {
      const hay = `${entry.action || ''} ${entry.summary || ''} ${entry.actorEmail || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  if (scope !== 'consolidated') {
    const adapter = adapters[scope === 'miscellaneous' ? 'chittortech' : scope];
    return adapter.queryPage({
      subcollection: 'audit_logs',
      pageSize,
      cursor: options?.cursor,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    });
  }

  const decoded = decodeConsolidatedCursor(options?.cursor);
  const [vcPage, ctPage] = await Promise.all([
    adapters.visit_chittorgarh.queryPage({
      subcollection: 'audit_logs',
      pageSize,
      cursor: decoded.vc || null,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    }),
    adapters.chittortech.queryPage({
      subcollection: 'audit_logs',
      pageSize,
      cursor: decoded.ct || null,
      sortField: 'createdAt',
      includeTest,
      filterFn,
    }),
  ]);

  const combined = [...vcPage.items, ...ctPage.items].sort((a, b) => {
    const ca = String((a as { createdAt?: string }).createdAt || '');
    const cb = String((b as { createdAt?: string }).createdAt || '');
    return cb !== ca ? cb.localeCompare(ca) : b.id.localeCompare(a.id);
  });

  const pageItems = combined.slice(0, pageSize);
  const hasMore = combined.length > pageSize || vcPage.hasMore || ctPage.hasMore;

  let nextCursor: string | null = null;
  if (hasMore && pageItems.length > 0) {
    const lastVc = [...pageItems]
      .reverse()
      .find((i) => (i as { businessId?: string }).businessId === 'visit_chittorgarh');
    const lastCt = [...pageItems]
      .reverse()
      .find((i) => (i as { businessId?: string }).businessId === 'chittortech');
    nextCursor = encodeConsolidatedCursor({
      vc: lastVc
        ? Buffer.from(
            JSON.stringify({ s: String((lastVc as { createdAt?: string }).createdAt || ''), id: lastVc.id }),
            'utf8'
          ).toString('base64url')
        : decoded.vc || null,
      ct: lastCt
        ? Buffer.from(
            JSON.stringify({ s: String((lastCt as { createdAt?: string }).createdAt || ''), id: lastCt.id }),
            'utf8'
          ).toString('base64url')
        : decoded.ct || null,
    });
  }

  return {
    items: pageItems,
    nextCursor,
    hasMore,
    pageSize,
    scannedReads: vcPage.scannedReads + ctPage.scannedReads,
  };
}

/**
 * Creates or updates an authorized manual Partnership project strictly in the ChittorTech namespace.
 * Blocks duplicate references to Visit Chittorgarh tourism invoices.
 * Always defaults new entries to 5% unless management explicitly confirms an exceptional lower rate.
 */
export async function saveChittorTechManualProject(
  adapters: PartnershipAdapters,
  rawInput: unknown,
  actorEmail: string
): Promise<{
  project: PartnershipManualProjectDoc;
  contribution: PartnershipContributionRecord;
}> {
  const parsed = partnershipManualProjectSchema.parse(rawInput);
  const isTest = Boolean(parsed.isTest);
  const trimmedRef = (parsed.projectRef || '').trim();

  // Prevent entering a duplicate profit record for an existing Visit Chittorgarh invoice
  if (/^VC(-TEST)?\/\d{4}-\d{2}\/\d+/i.test(trimmedRef)) {
    throw new Error(
      `Reference "${trimmedRef}" belongs to Visit Chittorgarh invoices, which synchronize automatically. Duplicate manual profit entry is prohibited.`
    );
  }

  const result = await adapters.chittortech.runTransaction(async (tx) => {
    const now = new Date().toISOString();
    const isEdit = Boolean(parsed.id);
    const existingProject = isEdit ? await tx.getManualProject(parsed.id!) : null;
    if (isEdit && !existingProject) {
      throw new Error('Manual partnership project not found for update.');
    }

    const isMisc =
      parsed.entryCategory === 'MISCELLANEOUS' ||
      existingProject?.entryCategory === 'MISCELLANEOUS' ||
      Boolean(existingProject?.id.startsWith('proj_misc_'));

    const projectId =
      existingProject?.id || generateSecureId(isMisc ? 'proj_misc' : 'proj_ct');
    const contributionId = `contribution_${projectId}`;
    const existingContribution = await tx.getContribution(contributionId);
    const summaryDoc =
      (await tx.getSummary(isTest)) || createEmptySummaryDoc('chittortech', isTest);

    const financialYear = getIndianFinancialYear(parsed.completionDate || parsed.receivedDate);

    let projectRef = existingProject?.projectRef || trimmedRef;
    if (!projectRef) {
      const counterId = isMisc
        ? isTest
          ? `counter_sjp_misc_test_${financialYear}`
          : `counter_sjp_misc_${financialYear}`
        : isTest
        ? `counter_sjp_ct_test_${financialYear}`
        : `counter_sjp_ct_${financialYear}`;
      const existingCounter = await tx.getCounter(counterId);
      const nextSeq = (existingCounter?.lastSeq || 0) + 1;
      const prefix = isMisc
        ? isTest
          ? 'SJP-MISC-TEST'
          : 'SJP-MISC'
        : isTest
        ? 'SJP-CT-TEST'
        : 'SJP-CT';
      projectRef = `${prefix}/${financialYear}/${String(nextSeq).padStart(3, '0')}`;

      const nextCounter: PartnershipCounterDoc = {
        id: counterId,
        docType: 'counter',
        businessId: 'chittortech',
        financialYear,
        lastSeq: nextSeq,
        isTest,
        updatedAt: now,
      };
      await tx.setDoc(nextCounter);
    }

    // Preserve historical rate on edit unless explicitly changed; strictly default new entries to 5%
    const validatedRate = resolveValidatedContributionRate(
      parsed.rateAuthorization ?? null,
      existingContribution
        ? {
            appliedContributionRate: existingContribution.appliedContributionRate,
            isExceptionalRate: existingContribution.isExceptionalRate,
            exceptionReason: existingContribution.exceptionReason,
            historicalAgreementReference: existingContribution.historicalAgreementReference,
          }
        : null
    );

    const isCompleted = parsed.projectStatus === 'COMPLETED';
    const priorPaid = existingContribution?.contributionPaid ?? 0;
    const priorAdj = existingContribution?.manualAdjustment ?? 0;
    const hasPreviousAdjustment = Boolean(
      existingContribution &&
        (priorAdj !== 0 ||
          existingContribution.contributionStatus === 'ADJUSTED' ||
          (existingContribution.excessContribution ?? 0) > 0)
    );

    const metrics = computePartnershipMetrics({
      agreedBillingAmount: parsed.agreedAmount,
      amountReceived: parsed.paymentReceived,
      supplierCosts: parsed.directExpenses,
      additionalExpenses: parsed.otherExpenses,
      contributionPaid: priorPaid,
      manualAdjustment: priorAdj,
      appliedContributionRate: validatedRate.appliedContributionRate,
      isExceptionalRate: validatedRate.isExceptionalRate,
      isFinalized: isCompleted,
      hasPreviousAdjustment,
    });

    const history: PartnershipContributionRateHistoryEntry[] = Array.isArray(
      existingContribution?.contributionRateHistory
    )
      ? [...existingContribution.contributionRateHistory]
      : [];
    const prevRate = existingContribution?.appliedContributionRate;
    const rateChanged =
      !existingContribution ||
      prevRate !== validatedRate.appliedContributionRate ||
      Boolean(existingContribution.isExceptionalRate) !== validatedRate.isExceptionalRate;

    if (rateChanged) {
      history.push({
        rate: validatedRate.appliedContributionRate,
        previousRate: existingContribution ? prevRate : undefined,
        isExceptionalRate: validatedRate.isExceptionalRate,
        reason: validatedRate.exceptionReason,
        historicalAgreementReference: validatedRate.historicalAgreementReference,
        authorizedBy: actorEmail,
        authorizedAt: now,
        note: !existingContribution
          ? validatedRate.isExceptionalRate
            ? `Authorized historical/exceptional ${validatedRate.appliedContributionRate}% rate`
            : 'Default standard 5% rate'
          : `Rate changed from ${prevRate}% to ${validatedRate.appliedContributionRate}%`,
      });
    }

    const authorizedBy =
      rateChanged || !existingContribution?.authorizedBy
        ? actorEmail
        : existingContribution.authorizedBy;
    const authorizedAt =
      rateChanged || !existingContribution?.authorizedAt ? now : existingContribution.authorizedAt;

    const projectDoc: PartnershipManualProjectDoc = {
      id: projectId,
      docType: 'manual_project',
      businessId: 'chittortech',
      entryCategory: isMisc ? 'MISCELLANEOUS' : 'PROJECT',
      incomeCategory: parsed.incomeCategory || existingProject?.incomeCategory || '',
      projectRef,
      financialYear,
      projectName: parsed.projectName,
      customerName: parsed.customerName,
      workDescription: parsed.workDescription,
      receivedDate: parsed.receivedDate,
      completionDate: parsed.completionDate,
      projectStatus: parsed.projectStatus,
      agreedAmount: metrics.agreedBillingAmount,
      paymentReceived: metrics.amountReceived,
      directExpenses: metrics.supplierCosts,
      otherExpenses: metrics.additionalExpenses,
      remarks: parsed.remarks,
      isExceptional: validatedRate.isExceptionalRate,
      appliedContributionRate: validatedRate.appliedContributionRate,
      exceptionReason: validatedRate.exceptionReason,
      historicalAgreementReference: validatedRate.historicalAgreementReference,
      authorizedBy,
      authorizedAt,
      createdBy: existingProject?.createdBy || actorEmail,
      isTest,
      testRunId: parsed.testRunId,
      createdAt: existingProject?.createdAt || now,
      updatedAt: now,
    };

    const contributionDoc: PartnershipContributionRecord = {
      id: contributionId,
      docType: 'contribution',
      businessId: 'chittortech',
      originType: isMisc ? 'MISCELLANEOUS' : 'MANUAL_PROJECT',
      incomeCategory: parsed.incomeCategory || existingContribution?.incomeCategory || '',
      sourceInvoiceId: '',
      sourceProjectId: projectId,
      projectRef,
      invoiceNumber: projectRef,
      projectName: parsed.projectName,
      workDescription: parsed.workDescription,
      customerId: '',
      customerName: parsed.customerName,
      activityDate: parsed.completionDate || parsed.receivedDate,
      financialYear,
      projectStatus: parsed.projectStatus,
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
      contributionRateHistory: history,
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
      lastPaymentDate: existingContribution?.lastPaymentDate,
      isTest,
      testRunId: parsed.testRunId,
      createdAt: existingContribution?.createdAt || now,
      updatedAt: now,
    };

    await tx.setDoc(projectDoc);
    await tx.setDoc(contributionDoc);

    const nextSummary = applyContributionSummaryDelta(
      summaryDoc,
      existingContribution,
      contributionDoc
    );
    await tx.setDoc(nextSummary);

    await tx.setDoc({
      id: generateSecureId('audit'),
      docType: 'audit',
      businessId: 'chittortech',
      action: existingProject ? 'MANUAL_PROJECT_UPDATED' : 'MANUAL_PROJECT_CREATED',
      entityType: 'manual_project',
      entityId: projectId,
      summary: `${existingProject ? 'Updated' : 'Created'} ${isMisc ? 'miscellaneous / tip entry' : 'manual project'} ${projectRef} (${parsed.projectName}) at ${validatedRate.appliedContributionRate}% contribution (₹${metrics.actualContributionAmount.toFixed(2)})`,
      actorEmail,
      isTest,
      testRunId: parsed.testRunId,
      createdAt: now,
    });

    if (rateChanged && validatedRate.isExceptionalRate) {
      await tx.setDoc({
        id: generateSecureId('audit'),
        docType: 'audit',
        businessId: 'chittortech',
        action: 'CONTRIBUTION_ADJUSTED',
        entityType: 'contribution',
        entityId: contributionId,
        summary: `Authorized exceptional ${validatedRate.appliedContributionRate}% rate on ${projectRef} (Reason: ${validatedRate.exceptionReason})`,
        actorEmail,
        isTest,
        testRunId: parsed.testRunId,
        createdAt: now,
      });
    }

    return { project: projectDoc, contribution: contributionDoc };
  });

  invalidatePartnershipSummaryCache();
  return result;
}

/**
 * Records an authorized full or partial contribution disbursement transactionally.
 * Prevents duplicate idempotency submissions and excessive allocations above pending liability.
 */
export async function recordPartnershipContributionPayment(
  adapters: PartnershipAdapters,
  rawInput: unknown,
  actorEmail: string
): Promise<{
  payment: PartnershipContributionPaymentDoc;
  contribution: PartnershipContributionRecord;
  deduplicated: boolean;
}> {
  const parsed = partnershipPaymentSaveSchema.parse(rawInput);
  const adapter = adapters[parsed.businessId];

  const result = await adapter.runTransaction(async (tx) => {
    // 1. Prevent duplicate payment submissions via idempotencyKey
    const existingByIdemp = await tx.findPaymentByIdempotencyKey(parsed.idempotencyKey);
    if (existingByIdemp) {
      const currentContrib = await tx.getContribution(existingByIdemp.contributionId);
      if (!currentContrib) {
        throw new Error('Contribution record associated with duplicate payment was not found.');
      }
      return { payment: existingByIdemp, contribution: currentContrib, deduplicated: true };
    }

    // 2. Read target contribution, summary, and Visit invoice (if linked) BEFORE writes
    const contribution = await tx.getContribution(parsed.contributionId);
    if (!contribution) {
      throw new Error('Contribution record not found.');
    }

    const isTest = Boolean(contribution.isTest || parsed.isTest);
    const summaryDoc =
      (await tx.getSummary(isTest)) || createEmptySummaryDoc(parsed.businessId, isTest);

    const linkedVisitInvoice =
      parsed.businessId === 'visit_chittorgarh' && contribution.sourceInvoiceId
        ? await tx.getVisitInvoice(contribution.sourceInvoiceId)
        : null;

    // 3. Validate outstanding balance using integer paise
    const pendingPaise = toPaise(contribution.pendingContribution);
    const payPaise = toPaise(parsed.amount);
    if (pendingPaise <= 0) {
      throw new Error(
        `No pending contribution balance remains on ${contribution.projectRef} (Status: ${contribution.contributionStatus}).`
      );
    }
    if (payPaise > pendingPaise) {
      throw new Error(
        `Payment amount ₹${fromPaise(payPaise).toFixed(2)} exceeds pending contribution of ₹${fromPaise(pendingPaise).toFixed(2)}.`
      );
    }

    const now = new Date().toISOString();
    const newPaidRupees = fromPaise(toPaise(contribution.contributionPaid) + payPaise);

    const metrics = computePartnershipMetrics({
      agreedBillingAmount: contribution.agreedBillingAmount,
      amountReceived: contribution.amountReceived,
      supplierCosts: contribution.supplierCosts,
      additionalExpenses: contribution.additionalExpenses,
      contributionPaid: newPaidRupees,
      manualAdjustment: contribution.manualAdjustment,
      appliedContributionRate: contribution.appliedContributionRate,
      isExceptionalRate: contribution.isExceptionalRate,
      isFinalized:
        contribution.projectStatus === 'COMPLETED' || contribution.eligibleForFinalization,
      isCancelled: contribution.projectStatus === 'CANCELLED',
      hasPreviousAdjustment:
        contribution.manualAdjustment !== 0 || contribution.contributionStatus === 'ADJUSTED',
    });

    const paymentId = generateSecureId('cpay');
    const fy = getIndianFinancialYear(parsed.paymentDate);

    const paymentDoc: PartnershipContributionPaymentDoc = {
      id: paymentId,
      docType: 'contribution_payment',
      businessId: parsed.businessId,
      originType: contribution.originType,
      entryType: 'PAYMENT',
      contributionId: contribution.id,
      sourceInvoiceId: contribution.sourceInvoiceId || '',
      projectRef: contribution.projectRef,
      projectName: contribution.projectName,
      customerName: contribution.customerName,
      paymentDate: parsed.paymentDate,
      financialYear: fy,
      amount: fromPaise(payPaise),
      method: parsed.method,
      transactionRef: parsed.transactionRef,
      templeReceiptNumber: parsed.templeReceiptNumber,
      remarks: parsed.remarks,
      recordedBy: actorEmail,
      recordedAt: now,
      idempotencyKey: parsed.idempotencyKey,
      isTest,
      testRunId: contribution.testRunId || parsed.testRunId,
      createdAt: now,
    };

    const updatedContribution: PartnershipContributionRecord = {
      ...contribution,
      contributionPaid: metrics.contributionPaid,
      pendingContribution: metrics.pendingContribution,
      excessContribution: metrics.excessContribution,
      contributionStatus: metrics.contributionStatus,
      lastPaymentDate: parsed.paymentDate,
      updatedAt: now,
    };

    await tx.setDoc(paymentDoc);
    await tx.setDoc(updatedContribution);

    const nextSummary = applyContributionSummaryDelta(summaryDoc, contribution, updatedContribution);
    await tx.setDoc(nextSummary);

    if (linkedVisitInvoice) {
      await tx.setDoc({
        ...linkedVisitInvoice,
        partnershipPreview: {
          ...linkedVisitInvoice.partnershipPreview,
          contributionPaid: metrics.contributionPaid,
          pendingContribution: metrics.pendingContribution,
          excessContribution: metrics.excessContribution,
          contributionStatus: metrics.contributionStatus,
        },
        updatedAt: now,
      });
    }

    await tx.setDoc({
      id: generateSecureId('audit'),
      docType: 'audit',
      businessId: parsed.businessId,
      action: 'CONTRIBUTION_PAYMENT_RECORDED',
      entityType: 'contribution_payment',
      entityId: paymentId,
      summary: `Recorded ₹${fromPaise(payPaise).toFixed(2)} (${parsed.method}) towards ${contribution.projectRef} • Pending: ₹${metrics.pendingContribution.toFixed(2)} (${metrics.contributionStatus})`,
      actorEmail,
      isTest,
      testRunId: contribution.testRunId || parsed.testRunId,
      createdAt: now,
    });

    return { payment: paymentDoc, contribution: updatedContribution, deduplicated: false };
  });

  if (!result.deduplicated) {
    invalidatePartnershipSummaryCache();
  }
  return result;
}

/**
 * Audited reversal or adjustment workflow — never deletes or mutates past payment records.
 */
export async function applyPartnershipAdjustmentAction(
  adapters: PartnershipAdapters,
  rawInput: unknown,
  actorEmail: string
): Promise<{
  contribution: PartnershipContributionRecord;
  adjustmentEntry?: PartnershipContributionPaymentDoc;
  deduplicated: boolean;
}> {
  const parsed = partnershipAdjustmentActionSchema.parse(rawInput);
  const adapter = adapters[parsed.businessId];

  const result = await adapter.runTransaction(async (tx) => {
    const existingByIdemp = await tx.findPaymentByIdempotencyKey(parsed.idempotencyKey);
    if (existingByIdemp) {
      const current = await tx.getContribution(existingByIdemp.contributionId);
      if (!current) throw new Error('Contribution record not found.');
      return { contribution: current, adjustmentEntry: existingByIdemp, deduplicated: true };
    }

    const contribution = await tx.getContribution(parsed.contributionId);
    if (!contribution) {
      throw new Error('Contribution record not found.');
    }

    const isTest = Boolean(contribution.isTest);
    const summaryDoc =
      (await tx.getSummary(isTest)) || createEmptySummaryDoc(parsed.businessId, isTest);
    const linkedVisitInvoice =
      parsed.businessId === 'visit_chittorgarh' && contribution.sourceInvoiceId
        ? await tx.getVisitInvoice(contribution.sourceInvoiceId)
        : null;

    const now = new Date().toISOString();

    if (parsed.actionType === 'REVERSE_PAYMENT') {
      const targetPay = await tx.getContributionPayment(parsed.targetPaymentId);
      if (!targetPay || targetPay.contributionId !== contribution.id) {
        throw new Error('Target contribution payment record not found.');
      }
      if (targetPay.entryType !== 'PAYMENT') {
        throw new Error('Only active disbursement payment entries can be reversed.');
      }

      const reversalId = `cpay_rev_${targetPay.id}`;
      const alreadyReversed = await tx.getContributionPayment(reversalId);
      if (alreadyReversed) {
        throw new Error('This payment entry has already been reversed.');
      }

      const nextPaidRupees = fromPaise(
        Math.max(0, toPaise(contribution.contributionPaid) - toPaise(targetPay.amount))
      );

      const metrics = computePartnershipMetrics({
        agreedBillingAmount: contribution.agreedBillingAmount,
        amountReceived: contribution.amountReceived,
        supplierCosts: contribution.supplierCosts,
        additionalExpenses: contribution.additionalExpenses,
        contributionPaid: nextPaidRupees,
        manualAdjustment: contribution.manualAdjustment,
        appliedContributionRate: contribution.appliedContributionRate,
        isExceptionalRate: contribution.isExceptionalRate,
        isFinalized:
          contribution.projectStatus === 'COMPLETED' || contribution.eligibleForFinalization,
        isCancelled: contribution.projectStatus === 'CANCELLED',
        hasPreviousAdjustment: true,
      });

      const reversalDoc: PartnershipContributionPaymentDoc = {
        id: reversalId,
        docType: 'contribution_payment',
        businessId: parsed.businessId,
        entryType: 'REVERSAL',
        contributionId: contribution.id,
        sourceInvoiceId: contribution.sourceInvoiceId || '',
        projectRef: contribution.projectRef,
        projectName: contribution.projectName,
        customerName: contribution.customerName,
        paymentDate: parsed.adjustmentDate,
        financialYear: getIndianFinancialYear(parsed.adjustmentDate),
        amount: -Math.abs(targetPay.amount),
        method: targetPay.method,
        transactionRef: targetPay.transactionRef,
        templeReceiptNumber: targetPay.templeReceiptNumber,
        remarks: `Reversal of ${targetPay.id}: ${parsed.reason}`,
        recordedBy: actorEmail,
        recordedAt: now,
        idempotencyKey: parsed.idempotencyKey,
        reversedPaymentId: targetPay.id,
        isTest,
        testRunId: contribution.testRunId,
        createdAt: now,
      };

      const updatedContribution: PartnershipContributionRecord = {
        ...contribution,
        contributionPaid: metrics.contributionPaid,
        pendingContribution: metrics.pendingContribution,
        excessContribution: metrics.excessContribution,
        contributionStatus: metrics.contributionStatus,
        adjustmentNote: `Reversed payment ${targetPay.id} (₹${targetPay.amount.toFixed(2)}): ${parsed.reason}`,
        updatedAt: now,
      };

      await tx.setDoc(reversalDoc);
      await tx.setDoc(updatedContribution);
      await tx.setDoc(applyContributionSummaryDelta(summaryDoc, contribution, updatedContribution));

      if (linkedVisitInvoice) {
        await tx.setDoc({
          ...linkedVisitInvoice,
          partnershipPreview: {
            ...linkedVisitInvoice.partnershipPreview,
            contributionPaid: metrics.contributionPaid,
            pendingContribution: metrics.pendingContribution,
            excessContribution: metrics.excessContribution,
            contributionStatus: metrics.contributionStatus,
          },
          updatedAt: now,
        });
      }

      await tx.setDoc({
        id: generateSecureId('audit'),
        docType: 'audit',
        businessId: parsed.businessId,
        action: 'CONTRIBUTION_PAYMENT_REVERSED',
        entityType: 'contribution_payment',
        entityId: reversalId,
        summary: `Reversed payment ₹${targetPay.amount.toFixed(2)} on ${contribution.projectRef} (${parsed.reason})`,
        actorEmail,
        isTest,
        testRunId: contribution.testRunId,
        createdAt: now,
      });

      return { contribution: updatedContribution, adjustmentEntry: reversalDoc, deduplicated: false };
    }

    if (parsed.actionType === 'ADJUST_LIABILITY') {
      const nextAdjPaise = toPaise(contribution.manualAdjustment) + toPaise(parsed.manualAdjustmentDelta);
      const nextAdjRupees = fromPaise(nextAdjPaise);

      const metrics = computePartnershipMetrics({
        agreedBillingAmount: contribution.agreedBillingAmount,
        amountReceived: contribution.amountReceived,
        supplierCosts: contribution.supplierCosts,
        additionalExpenses: contribution.additionalExpenses,
        contributionPaid: contribution.contributionPaid,
        manualAdjustment: nextAdjRupees,
        appliedContributionRate: contribution.appliedContributionRate,
        isExceptionalRate: contribution.isExceptionalRate,
        isFinalized:
          contribution.projectStatus === 'COMPLETED' || contribution.eligibleForFinalization,
        isCancelled: contribution.projectStatus === 'CANCELLED',
        hasPreviousAdjustment: true,
      });

      const adjEntryId = generateSecureId('cpay');
      const adjDoc: PartnershipContributionPaymentDoc = {
        id: adjEntryId,
        docType: 'contribution_payment',
        businessId: parsed.businessId,
        entryType: 'ADJUSTMENT',
        contributionId: contribution.id,
        sourceInvoiceId: contribution.sourceInvoiceId || '',
        projectRef: contribution.projectRef,
        projectName: contribution.projectName,
        customerName: contribution.customerName,
        paymentDate: parsed.adjustmentDate,
        financialYear: getIndianFinancialYear(parsed.adjustmentDate),
        amount: 0,
        method: 'OTHER',
        transactionRef: '',
        templeReceiptNumber: '',
        remarks: parsed.reason,
        recordedBy: actorEmail,
        recordedAt: now,
        idempotencyKey: parsed.idempotencyKey,
        adjustmentDelta: fromPaise(toPaise(parsed.manualAdjustmentDelta)),
        isTest,
        testRunId: contribution.testRunId,
        createdAt: now,
      };

      const updatedContribution: PartnershipContributionRecord = {
        ...contribution,
        manualAdjustment: metrics.manualAdjustment,
        effectiveContributionLiability: metrics.effectiveContributionLiability,
        pendingContribution: metrics.pendingContribution,
        excessContribution: metrics.excessContribution,
        contributionStatus: metrics.contributionStatus,
        adjustmentNote: parsed.reason,
        updatedAt: now,
      };

      await tx.setDoc(adjDoc);
      await tx.setDoc(updatedContribution);
      await tx.setDoc(applyContributionSummaryDelta(summaryDoc, contribution, updatedContribution));

      if (linkedVisitInvoice) {
        await tx.setDoc({
          ...linkedVisitInvoice,
          partnershipPreview: {
            ...linkedVisitInvoice.partnershipPreview,
            contributionPaid: metrics.contributionPaid,
            pendingContribution: metrics.pendingContribution,
            excessContribution: metrics.excessContribution,
            contributionStatus: metrics.contributionStatus,
          },
          updatedAt: now,
        });
      }

      await tx.setDoc({
        id: generateSecureId('audit'),
        docType: 'audit',
        businessId: parsed.businessId,
        action: 'CONTRIBUTION_ADJUSTED',
        entityType: 'contribution',
        entityId: contribution.id,
        summary: `Applied liability adjustment (${parsed.manualAdjustmentDelta >= 0 ? '+' : ''}₹${parsed.manualAdjustmentDelta.toFixed(2)}) on ${contribution.projectRef}: ${parsed.reason}`,
        actorEmail,
        isTest,
        testRunId: contribution.testRunId,
        createdAt: now,
      });

      return { contribution: updatedContribution, adjustmentEntry: adjDoc, deduplicated: false };
    }

    // AUTHORIZE_RATE (e.g. assigning authorized 2% exception or restoring 5% standard rate)
    const validatedRate = resolveValidatedContributionRate(parsed.rateAuthorization);
    const prevRate = contribution.appliedContributionRate;

    const metrics = computePartnershipMetrics({
      agreedBillingAmount: contribution.agreedBillingAmount,
      amountReceived: contribution.amountReceived,
      supplierCosts: contribution.supplierCosts,
      additionalExpenses: contribution.additionalExpenses,
      contributionPaid: contribution.contributionPaid,
      manualAdjustment: contribution.manualAdjustment,
      appliedContributionRate: validatedRate.appliedContributionRate,
      isExceptionalRate: validatedRate.isExceptionalRate,
      isFinalized:
        contribution.projectStatus === 'COMPLETED' || contribution.eligibleForFinalization,
      isCancelled: contribution.projectStatus === 'CANCELLED',
      hasPreviousAdjustment: contribution.contributionPaid > 0,
    });

    const history: PartnershipContributionRateHistoryEntry[] = Array.isArray(
      contribution.contributionRateHistory
    )
      ? [...contribution.contributionRateHistory]
      : [];
    history.push({
      rate: validatedRate.appliedContributionRate,
      previousRate: prevRate,
      isExceptionalRate: validatedRate.isExceptionalRate,
      reason: validatedRate.exceptionReason,
      historicalAgreementReference: validatedRate.historicalAgreementReference,
      authorizedBy: actorEmail,
      authorizedAt: now,
      note: `Audited rate authorization change from ${prevRate}% to ${validatedRate.appliedContributionRate}%`,
    });

    const updatedContribution: PartnershipContributionRecord = {
      ...contribution,
      contributionRate: validatedRate.appliedContributionRate,
      appliedContributionRate: validatedRate.appliedContributionRate,
      standardContributionAmount: metrics.standardContributionAmount,
      actualContributionAmount: metrics.actualContributionAmount,
      isExceptionalRate: validatedRate.isExceptionalRate,
      exceptionReason: validatedRate.exceptionReason,
      historicalAgreementReference: validatedRate.historicalAgreementReference,
      authorizedBy: actorEmail,
      authorizedAt: now,
      contributionRateHistory: history,
      provisionalStandardContribution: metrics.provisionalStandardContribution,
      provisionalContribution: metrics.provisionalContribution,
      calculatedContribution: metrics.actualContributionAmount,
      effectiveContributionLiability: metrics.effectiveContributionLiability,
      pendingContribution: metrics.pendingContribution,
      excessContribution: metrics.excessContribution,
      remainingBusinessProfit: metrics.remainingBusinessProfit,
      contributionStatus: metrics.contributionStatus,
      updatedAt: now,
    };

    await tx.setDoc(updatedContribution);
    await tx.setDoc(applyContributionSummaryDelta(summaryDoc, contribution, updatedContribution));

    if (linkedVisitInvoice) {
      await tx.setDoc({
        ...linkedVisitInvoice,
        internalFinancials: {
          ...linkedVisitInvoice.internalFinancials,
          sawariyaJiContributionRate: validatedRate.appliedContributionRate,
          sawariyaJiContribution: metrics.actualContributionAmount,
          remainingBusinessProfit: metrics.remainingBusinessProfit,
        },
        partnershipPreview: {
          ...linkedVisitInvoice.partnershipPreview,
          contributionRate: validatedRate.appliedContributionRate,
          standardContributionRate: 5,
          appliedContributionRate: validatedRate.appliedContributionRate,
          standardContributionAmount: metrics.standardContributionAmount,
          actualContributionAmount: metrics.actualContributionAmount,
          isExceptionalRate: validatedRate.isExceptionalRate,
          exceptionReason: validatedRate.exceptionReason,
          historicalAgreementReference: validatedRate.historicalAgreementReference,
          authorizedBy: actorEmail,
          authorizedAt: now,
          provisionalContribution: metrics.provisionalContribution,
          calculatedContribution: metrics.actualContributionAmount,
          pendingContribution: metrics.pendingContribution,
          excessContribution: metrics.excessContribution,
          contributionStatus: metrics.contributionStatus,
        },
        updatedAt: now,
      });
    }

    await tx.setDoc({
      id: generateSecureId('audit'),
      docType: 'audit',
      businessId: parsed.businessId,
      action: 'CONTRIBUTION_ADJUSTED',
      entityType: 'contribution',
      entityId: contribution.id,
      summary: `Rate updated on ${contribution.projectRef}: ${prevRate}% → ${validatedRate.appliedContributionRate}% (${validatedRate.exceptionReason || 'Standard 5%'})`,
      actorEmail,
      isTest,
      testRunId: contribution.testRunId,
      createdAt: now,
    });

    return { contribution: updatedContribution, deduplicated: false };
  });

  if (!result.deduplicated) {
    invalidatePartnershipSummaryCache();
  }
  return result;
}

/**
 * Generates server-verified statement payloads for PDF & Excel reporting across all 7 report types.
 */
export async function buildPartnershipStatementData(
  adapters: PartnershipAdapters,
  options: {
    reportType: PartnershipReportType;
    scope: PartnershipScope;
    rangePreset?: PartnershipDateRangePreset;
    fromDate?: string;
    toDate?: string;
    financialYear?: string;
    monthStr?: string; // YYYY-MM
    includeTest?: boolean;
    generatedBy: string;
  }
): Promise<PartnershipStatementPayload> {
  const scope: PartnershipScope =
    options.reportType === 'CONSOLIDATED_GROUP' ? 'consolidated' : options.scope;
  const includeTest = options.includeTest ?? false;

  let fromDate = '';
  let toDate = '';
  let periodLabel = 'All Time';

  if (options.reportType === 'MONTHLY' && options.monthStr && /^\d{4}-\d{2}$/.test(options.monthStr)) {
    const [yStr, mStr] = options.monthStr.split('-');
    const y = Number(yStr);
    const m = Number(mStr);
    const lastDay = new Date(y, m, 0).getDate();
    fromDate = `${yStr}-${mStr}-01`;
    toDate = `${yStr}-${mStr}-${String(lastDay).padStart(2, '0')}`;
    periodLabel = `Monthly Statement (${fromDate} to ${toDate})`;
  } else if (
    options.reportType === 'FINANCIAL_YEAR' &&
    options.financialYear &&
    /^\d{4}-\d{2}$/.test(options.financialYear)
  ) {
    const startYear = Number(options.financialYear.slice(0, 4));
    fromDate = `${startYear}-04-01`;
    toDate = `${startYear + 1}-03-31`;
    periodLabel = `Financial Year FY ${options.financialYear}`;
  } else {
    const preset: PartnershipDateRangePreset = options.rangePreset || 'ALL_TIME';
    const resolved = resolvePartnershipDateRange(preset, options.fromDate, options.toDate);
    fromDate = resolved.fromDate;
    toDate = resolved.toDate;
    periodLabel = resolved.rangeLabel;
  }

  const contribFilter = (raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc) => {
    const rec = asContributionRecord(raw);
    if (scope === 'miscellaneous' && !isMiscContribution(rec)) return false;
    if (scope === 'chittortech' && isMiscContribution(rec)) return false;
    if (options.reportType === 'PENDING_CONTRIBUTION' && rec.pendingContribution <= 0) {
      return false;
    }
    if (fromDate || toDate) {
      const dt = (rec.activityDate || rec.createdAt.slice(0, 10)).slice(0, 10);
      if (fromDate && dt < fromDate) return false;
      if (toDate && dt > toDate) return false;
    }
    return true;
  };

  const paymentFilter = (raw: ChittorTechPartnershipDoc | VisitChittorgarhDoc) => {
    const pay = raw as PartnershipContributionPaymentDoc;
    if (scope === 'miscellaneous' && !isMiscPayment(pay)) return false;
    if (scope === 'chittortech' && isMiscPayment(pay)) return false;
    if (fromDate && pay.paymentDate < fromDate) return false;
    if (toDate && pay.paymentDate > toDate) return false;
    return true;
  };

  const targets: PartnershipBusinessId[] =
    scope === 'consolidated'
      ? ['visit_chittorgarh', 'chittortech']
      : scope === 'miscellaneous'
      ? ['chittortech']
      : [scope];

  const contribLists = await Promise.all(
    targets.map((b) =>
      fetchAllFilteredFromAdapter(adapters[b], 'contributions', {
        includeTest,
        maxRows: 2000,
        filterFn: contribFilter,
      })
    )
  );
  const paymentLists = await Promise.all(
    targets.map((b) =>
      fetchAllFilteredFromAdapter(adapters[b], 'contribution_payments', {
        includeTest,
        maxRows: 2000,
        filterFn: paymentFilter,
      })
    )
  );

  const contributions = contribLists
    .flatMap((res) => res.items.map(asContributionRecord))
    .sort((a, b) => b.activityDate.localeCompare(a.activityDate) || b.id.localeCompare(a.id));

  const payments = paymentLists
    .flatMap((res) => res.items as PartnershipContributionPaymentDoc[])
    .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate) || b.id.localeCompare(a.id));

  const truncated =
    contribLists.some((r) => r.truncated) || paymentLists.some((r) => r.truncated);

  let vcAcc = createEmptySummaryDoc('visit_chittorgarh', includeTest);
  let ctAcc = createEmptySummaryDoc('chittortech', includeTest);
  let miscAcc = createEmptySummaryDoc('chittortech', includeTest);
  for (const c of contributions) {
    if (c.businessId === 'visit_chittorgarh') {
      vcAcc = applyContributionSummaryDelta(vcAcc, null, c);
    } else if (isMiscContribution(c)) {
      miscAcc = applyContributionSummaryDelta(miscAcc, null, c);
    } else {
      ctAcc = applyContributionSummaryDelta(ctAcc, null, c);
    }
  }

  const vcKpi = summaryDocToKpiTotals(vcAcc);
  const ctKpi = summaryDocToKpiTotals(ctAcc);
  const miscRaw = summaryDocToKpiTotals(miscAcc);
  const miscKpi: PartnershipKpiTotals = {
    ...miscRaw,
    businessId: 'miscellaneous',
    totalProjects: 0,
    miscellaneousCount: miscRaw.totalProjects,
    totalBusinessBilling: 0,
    totalAmountReceived: 0,
    totalMiscellaneousIncome: miscRaw.totalAmountReceived,
  };
  const totals =
    scope === 'visit_chittorgarh'
      ? vcKpi
      : scope === 'chittortech'
      ? ctKpi
      : scope === 'miscellaneous'
      ? miscKpi
      : combineKpiTotals(combineKpiTotals(vcKpi, ctKpi), miscKpi);

  const businessDisplayName =
    scope === 'visit_chittorgarh'
      ? 'Visit Chittorgarh (A ChittorTech Initiative)'
      : scope === 'chittortech'
      ? 'ChittorTech (Parent Organization)'
      : scope === 'miscellaneous'
      ? 'Miscellaneous / Tips & Other Business Income'
      : 'ChittorTech Group & Miscellaneous — Consolidated';

  return {
    reportType: options.reportType,
    scope,
    businessDisplayName,
    periodLabel,
    fromDate,
    toDate,
    generatedAt: new Date().toISOString(),
    generatedBy: options.generatedBy,
    totals,
    byBusiness: {
      visit_chittorgarh: vcKpi,
      chittortech: ctKpi,
      miscellaneous: miscKpi,
    },
    contributions,
    payments,
    truncated,
  };
}

