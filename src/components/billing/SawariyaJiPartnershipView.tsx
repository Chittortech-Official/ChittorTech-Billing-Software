'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Briefcase,
  Calendar,
  Coins,
  CreditCard,
  Edit2,
  Handshake,
  Percent,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Wallet,
} from 'lucide-react';
import { useBusiness } from '@/contexts/BusinessContext';
import { formatDateDDMMYYYY, formatINR } from '@/lib/billing/gstEngine';
import type {
  PartnershipContributionPaymentDoc,
  PartnershipContributionRecord,
  PartnershipContributionStatus,
  PartnershipDateRangePreset,
  PartnershipOriginType,
  PartnershipScope,
  PartnershipSummaryResponse,
} from '@/lib/partnership/types';
import { PartnershipAdjustmentModal } from '../partnership/PartnershipAdjustmentModal';
import { PartnershipMiscModal } from '../partnership/PartnershipMiscModal';
import { PartnershipPaymentModal } from '../partnership/PartnershipPaymentModal';
import { PartnershipProjectModal } from '../partnership/PartnershipProjectModal';
import { CursorPaginationBar } from '../visit-chittorgarh/CursorPaginationBar';

type PartnershipSubTab = 'projects' | 'contributions';

const STATUS_BADGE_MAP: Record<
  PartnershipContributionStatus,
  { label: string; cls: string }
> = {
  PROVISIONAL: {
    label: 'Provisional',
    cls: 'bg-sky-50 text-sky-800 border-sky-200',
  },
  PENDING: {
    label: 'Pending',
    cls: 'bg-amber-50 text-amber-800 border-amber-300',
  },
  PARTIALLY_PAID: {
    label: 'Partially Paid',
    cls: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  PAID: {
    label: 'Paid',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-300',
  },
  NOT_APPLICABLE: {
    label: 'Not Applicable',
    cls: 'bg-slate-100 text-slate-600 border-slate-300',
  },
  ADJUSTED: {
    label: 'Adjusted',
    cls: 'bg-purple-50 text-purple-800 border-purple-200',
  },
};

export const SawariyaJiPartnershipView: React.FC = () => {
  const { activeBusiness } = useBusiness();
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const initialScope: PartnershipScope =
    activeBusiness.id === 'chittortech' ? 'chittortech' : 'visit_chittorgarh';

  const [scope, setScope] = useState<PartnershipScope>(initialScope);
  const [subTab, setSubTab] = useState<PartnershipSubTab>('projects');

  // Date-Range Filters
  const [rangePreset, setRangePreset] = useState<PartnershipDateRangePreset>('ALL_TIME');
  const [customFrom, setCustomFrom] = useState<string>(
    () => new Date().toISOString().slice(0, 8) + '01'
  );
  const [customTo, setCustomTo] = useState<string>(() => new Date().toISOString().slice(0, 10));

  // Register Search & Filters
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PartnershipContributionStatus>('ALL');
  const [rateFilter, setRateFilter] = useState<'ALL' | 'STANDARD' | 'EXCEPTIONAL'>('ALL');
  const [originFilter, setOriginFilter] = useState<'ALL' | PartnershipOriginType>('ALL');

  // Server-side Cursor Pagination
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(25);
  const [cursorHistory, setCursorHistory] = useState<(string | null)[]>([null]);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);

  // Backend Data
  const [summaryData, setSummaryData] = useState<PartnershipSummaryResponse | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [contributions, setContributions] = useState<PartnershipContributionRecord[]>([]);
  const [payments, setPayments] = useState<PartnershipContributionPaymentDoc[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PartnershipContributionRecord | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  // Modals
  const [showProjectModal, setShowProjectModal] = useState(false);
  const [editingManualProject, setEditingManualProject] =
    useState<PartnershipContributionRecord | null>(null);

  const [showMiscModal, setShowMiscModal] = useState(false);
  const [editingMiscRecord, setEditingMiscRecord] =
    useState<PartnershipContributionRecord | null>(null);

  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<PartnershipContributionRecord | null>(null);

  const [adjModalState, setAdjModalState] = useState<{
    open: boolean;
    mode: 'RATE' | 'ADJUST_LIABILITY' | 'REVERSE_PAYMENT';
    contribution: PartnershipContributionRecord | null;
    targetPayment?: PartnershipContributionPaymentDoc | null;
  }>({ open: false, mode: 'RATE', contribution: null, targetPayment: null });

  // Sync default scope when switching businesses in the app header
  useEffect(() => {
    const nextScope: PartnershipScope =
      activeBusiness.id === 'chittortech' ? 'chittortech' : 'visit_chittorgarh';
    setScope(nextScope);
    setCursorHistory([null]);
    setCurrentCursor(null);
    setShowProjectModal(false);
    setShowMiscModal(false);
    setShowPaymentModal(false);
    setAdjModalState({ open: false, mode: 'RATE', contribution: null, targetPayment: null });
  }, [activeBusiness.id]);

  // Debounce search cleanly
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCursorHistory([null]);
      setCurrentCursor(null);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Subtle GSAP transitions
  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion || !rootRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        rootRef.current,
        { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: 0.28, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    });
    return () => ctx.revert();
  }, [activeBusiness.id]);

  useEffect(() => {
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion || !panelRef.current) return;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        panelRef.current,
        { opacity: 0, y: 6 },
        { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
      );
    });
    return () => ctx.revert();
  }, [subTab]);

  const fetchSummary = useCallback(
    async (bypassCache = false) => {
      setLoadingSummary(true);
      try {
        const params = new URLSearchParams({ scope, rangePreset });
        if (rangePreset === 'CUSTOM') {
          params.set('from', customFrom);
          params.set('to', customTo);
        }
        if (bypassCache) params.set('refresh', 'true');

        const res = await fetch(`/api/partnership/summary?${params.toString()}`, {
          cache: 'no-store',
        });
        const data = (await res.json().catch(() => null)) as
          | (PartnershipSummaryResponse & { error?: string })
          | null;
        if (!res.ok || !data || data.error) {
          setErrorMsg(data?.error || 'Unable to load Partnership totals from database.');
          return;
        }
        setSummaryData(data);
        setErrorMsg('');
      } catch {
        setErrorMsg('Network error loading Partnership totals.');
      } finally {
        setLoadingSummary(false);
      }
    },
    [scope, rangePreset, customFrom, customTo]
  );

  const fetchActiveList = useCallback(
    async (cursorToLoad: string | null) => {
      setLoadingList(true);
      try {
        const params = new URLSearchParams({
          scope,
          pageSize: String(pageSize),
          rangePreset,
        });
        if (cursorToLoad) params.set('cursor', cursorToLoad);
        if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());
        if (rangePreset === 'CUSTOM') {
          params.set('from', customFrom);
          params.set('to', customTo);
        }

        if (subTab === 'projects') {
          params.set('status', statusFilter);
          params.set('rateFilter', rateFilter);
          params.set('origin', originFilter);
          const res = await fetch(`/api/partnership/contributions?${params.toString()}`);
          const data = (await res.json().catch(() => null)) as {
            items?: PartnershipContributionRecord[];
            nextCursor?: string | null;
            hasMore?: boolean;
            totalCount?: number;
            error?: string;
          } | null;
          if (!res.ok || !data) {
            setErrorMsg(data?.error || 'Failed to load Project & Work Register.');
            return;
          }
          setContributions(data.items || []);
          setNextCursor(data.nextCursor || null);
          setHasMore(Boolean(data.hasMore));
          setTotalCount(data.totalCount ?? (data.items?.length || 0));
          setErrorMsg('');
        } else if (subTab === 'contributions') {
          const res = await fetch(`/api/partnership/payments?${params.toString()}`);
          const data = (await res.json().catch(() => null)) as {
            items?: PartnershipContributionPaymentDoc[];
            nextCursor?: string | null;
            hasMore?: boolean;
            totalCount?: number;
            error?: string;
          } | null;
          if (!res.ok || !data) {
            setErrorMsg(data?.error || 'Failed to load Contribution Payment Register.');
            return;
          }
          setPayments(data.items || []);
          setNextCursor(data.nextCursor || null);
          setHasMore(Boolean(data.hasMore));
          setTotalCount(data.totalCount ?? (data.items?.length || 0));
          setErrorMsg('');
        }
      } catch {
        setErrorMsg('Network error loading partnership records.');
      } finally {
        setLoadingList(false);
      }
    },
    [
      subTab,
      scope,
      pageSize,
      rangePreset,
      customFrom,
      customTo,
      debouncedSearch,
      statusFilter,
      rateFilter,
      originFilter,
    ]
  );

  useEffect(() => {
    void fetchSummary(true);
  }, [fetchSummary]);

  useEffect(() => {
    void fetchActiveList(currentCursor);
  }, [fetchActiveList, currentCursor]);

  const refreshAll = useCallback(() => {
    setCursorHistory([null]);
    setCurrentCursor(null);
    void fetchSummary(true);
    void fetchActiveList(null);
  }, [fetchSummary, fetchActiveList]);

  const handleScopeChange = (next: PartnershipScope) => {
    setScope(next);
    setCursorHistory([null]);
    setCurrentCursor(null);
  };

  const totals = summaryData?.totals;

  const miscIncome = totals?.totalMiscellaneousIncome ?? 0;

  const dashboardCards = [
    scope === 'miscellaneous'
      ? {
          label: 'Total Miscellaneous / Tips',
          value: totals ? String(totals.miscellaneousCount ?? 0) : '—',
          sub: 'Non-project tips & extra receipts (5%)',
          tone: 'text-[#0F172A]',
        }
      : {
          label: 'Total Projects / Tourism Bookings',
          value: totals ? String(totals.totalProjects) : '—',
          sub: totals
            ? (totals.miscellaneousCount ?? 0) > 0
              ? `${totals.totalProjects} Projects/Bookings • + ${totals.miscellaneousCount} Misc/Tip`
              : (() => {
                  const activeStd = contributions.filter((c) => c.projectStatus !== 'CANCELLED' && !c.isExceptionalRate);
                  const std5 = activeStd.filter((c) => (c.appliedContributionRate ?? 5) === 5).length;
                  const std10 = activeStd.filter((c) => c.appliedContributionRate === 10).length;
                  const stdLabel = std5 > 0 && std10 > 0
                    ? `${std5} Std (5%) • ${std10} Std (10%)`
                    : std10 > 0
                    ? `${std10} Std (10%)`
                    : `${totals.standardContributionCount} Std (5%)`;
                  return totals.exceptionalContributionCount > 0
                    ? `${stdLabel} • ${totals.exceptionalContributionCount} Exceptional`
                    : stdLabel;
                })()
            : 'Loading...',
          tone: 'text-[#0F172A]',
        },
    {
      label: scope === 'miscellaneous' ? 'Total Tips / Other Receipts' : 'Total Business Billing',
      value: totals
        ? formatINR(scope === 'miscellaneous' ? miscIncome : totals.totalBusinessBilling)
        : '—',
      sub:
        scope === 'miscellaneous'
          ? 'Tips, gifts & outside receipts (not billing)'
          : scope === 'consolidated' && miscIncome > 0
          ? 'Excludes Tips / Misc receipts'
          : 'Billed customer value',
      tone: 'text-[#0F172A]',
    },
    {
      label: scope === 'miscellaneous' ? 'Tips / Misc Received' : 'Total Amount Received',
      value: totals
        ? formatINR(scope === 'miscellaneous' ? miscIncome : totals.totalAmountReceived)
        : '—',
      sub:
        scope === 'miscellaneous'
          ? 'Actual cash / UPI tips & receipts'
          : scope === 'consolidated' && miscIncome > 0
          ? `Customer receipts (+ ${formatINR(miscIncome)} Tips/Misc)`
          : 'Realized UPI / Cash / Bank receipts',
      tone: 'text-[#2563EB]',
    },
    {
      label: scope === 'miscellaneous' ? 'Direct Expenses (If Any)' : 'Total Supplier Costs',
      value: totals ? formatINR(totals.totalSupplierCosts) : '—',
      sub:
        scope === 'miscellaneous'
          ? 'Optional deductions before 5% share'
          : 'Taxis, guides, hotels & direct vendors',
      tone: 'text-rose-700',
    },
    {
      label: 'Total Business Expenses',
      value: totals ? formatINR(totals.totalBusinessExpenses) : '—',
      sub: 'Additional attributable expenses',
      tone: 'text-rose-700',
    },
    {
      label: scope === 'miscellaneous' ? 'Net Tips / Misc Income' : 'Total Net Business Profit',
      value: totals ? formatINR(totals.totalNetProfit) : '—',
      sub:
        scope === 'miscellaneous'
          ? 'Receipts − Any Direct Expense'
          : scope === 'consolidated' && miscIncome > 0
          ? `Incl. ${formatINR(summaryData?.byBusiness.miscellaneous?.totalNetProfit ?? 0)} Net Tips/Misc`
          : 'Agreed Billing − Total Actual Costs',
      tone: totals && totals.totalNetProfit < 0 ? 'text-rose-700' : 'text-emerald-700',
    },
    {
      label: 'Total Sawariya Ji Contribution',
      value: totals ? formatINR(totals.totalSawariyaJiContribution) : '—',
      sub:
        totals && totals.exceptionalContributionCount > 0
          ? 'Mixed Std / Authorized Exception'
          : 'Based on Applicable Contribution Rates',
      tone: 'text-amber-700',
    },
    {
      label: 'Total Contribution Paid',
      value: totals ? formatINR(totals.totalContributionPaid) : '—',
      sub: 'Actual contribution disbursed',
      tone: 'text-emerald-700',
    },
    {
      label: 'Pending Contribution',
      value: totals ? formatINR(totals.totalPendingContribution) : '—',
      sub:
        totals && totals.totalExcessContribution > 0
          ? `Excess after adj.: ${formatINR(totals.totalExcessContribution)}`
          : 'Outstanding contribution payment',
      tone: 'text-amber-800',
    },
    {
      label: 'Remaining Business Profit',
      value: totals ? formatINR(totals.remainingBusinessProfit) : '—',
      sub: 'Net Business Profit − Contribution',
      tone: 'text-[#0F172A]',
    },
  ];

  const handleOpenPaymentFromContributionsTab = async () => {
    // Load pending contributions cleanly if currently viewing payments sub-tab
    if (contributions.some((c) => c.pendingContribution > 0)) {
      setPaymentTarget(null);
      setShowPaymentModal(true);
      return;
    }
    try {
      const res = await fetch(
        `/api/partnership/contributions?scope=${scope}&pageSize=50&status=PENDING`
      );
      const data = (await res.json().catch(() => null)) as {
        items?: PartnershipContributionRecord[];
      } | null;
      const partialRes = await fetch(
        `/api/partnership/contributions?scope=${scope}&pageSize=50&status=PARTIALLY_PAID`
      );
      const partialData = (await partialRes.json().catch(() => null)) as {
        items?: PartnershipContributionRecord[];
      } | null;
      setContributions([...(data?.items || []), ...(partialData?.items || [])]);
    } catch {
      // modal opens cleanly
    }
    setPaymentTarget(null);
    setShowPaymentModal(true);
  };

  return (
    <div ref={rootRef} className="space-y-6">
      {/* Header Card with Business Scopes & Date-Range Selector */}
      <div className="rounded-2xl border border-amber-200/80 bg-white p-5 sm:p-6 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/80 bg-[#FFFBEB] px-3 py-1 text-[11px] font-bold text-[#B45309]">
                <Handshake className="w-3.5 h-3.5 text-[#D97706]" />
                Current Default Policy: 10% of Positive Net Profit
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-[#D6E8FF] bg-[#EAF3FF] px-3 py-1 text-[11px] font-bold text-[#2563EB]">
                {scope === 'visit_chittorgarh'
                  ? 'Visit Chittorgarh Automated Ledger'
                  : scope === 'chittortech'
                  ? 'ChittorTech Isolated Ledger'
                  : 'Consolidated Group Summary'}
              </span>
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-[#0F172A]">
              Shri Sawariya Ji Partnership
            </h1>
            <p className="text-xs sm:text-sm font-medium text-[#B45309]">
              The 10% contribution policy applies to newly created financial records. Existing records retain their original contribution rates.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1 text-xs">
              {[
                { id: 'visit_chittorgarh' as PartnershipScope, label: 'Visit Chittorgarh' },
                { id: 'chittortech' as PartnershipScope, label: 'ChittorTech' },
                { id: 'miscellaneous' as PartnershipScope, label: 'Miscellaneous / Tips' },
                { id: 'consolidated' as PartnershipScope, label: 'Consolidated Group' },
              ].map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleScopeChange(s.id)}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition-all ${
                    scope === s.id
                      ? s.id === 'consolidated'
                        ? 'bg-[#FFFBEB] text-[#B45309] shadow-2xs border border-amber-200'
                        : 'bg-white text-[#0F172A] shadow-2xs border border-[#E2E8F0]'
                      : 'text-[#64748B] hover:text-[#0F172A]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={refreshAll}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingSummary ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>

        {/* Date Range Filters */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL_TIME', label: 'All Time' },
                { id: 'TODAY', label: 'Today' },
                { id: 'THIS_MONTH', label: 'This Month' },
                { id: 'PREV_MONTH', label: 'Previous Month' },
                { id: 'CURRENT_FY', label: 'Current Financial Year' },
                { id: 'CUSTOM', label: 'Custom Date Range' },
              ] as { id: PartnershipDateRangePreset; label: string }[]
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setRangePreset(preset.id);
                  setCursorHistory([null]);
                  setCurrentCursor(null);
                }}
                className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors ${
                  rangePreset === preset.id
                    ? 'bg-amber-50 border-amber-300 text-[#B45309]'
                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {rangePreset === 'CUSTOM' && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => {
                    setCustomFrom(e.target.value);
                    setCursorHistory([null]);
                    setCurrentCursor(null);
                  }}
                  className="rounded-lg border border-slate-300 pl-8 pr-2.5 py-1 text-xs"
                />
              </div>
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => {
                  setCustomTo(e.target.value);
                  setCursorHistory([null]);
                  setCurrentCursor(null);
                }}
                className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs"
              />
            </div>
          )}
        </div>

        {successMsg && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 font-medium flex items-center justify-between gap-2"
          >
            <span>{successMsg}</span>
            <button
              type="button"
              onClick={() => setSuccessMsg('')}
              className="text-emerald-700 hover:text-emerald-900 font-bold"
            >
              Dismiss
            </button>
          </div>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-800"
          >
            {errorMsg}
          </div>
        )}
      </div>

      {/* 10 Live Backend KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {dashboardCards.map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-[#E2E8F0] bg-white p-4 shadow-2xs flex flex-col justify-between"
          >
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748B] leading-snug">
              {card.label}
            </p>
            <div className={`text-lg sm:text-xl font-extrabold font-mono mt-2 ${card.tone}`}>
              {card.value}
            </div>
            <p className="text-[10.5px] text-[#64748B] mt-1">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* Workspace Tabs & Registers */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white shadow-sm overflow-hidden">
        <div className="border-b border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              {
                id: 'projects',
                label: scope === 'miscellaneous' ? 'Tips & Misc Register' : 'Project & Work Register',
                icon: Briefcase,
              },
              { id: 'contributions', label: 'Payment Register', icon: Wallet },
            ].map((tab) => {
              const Icon = tab.icon;
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setSubTab(tab.id as PartnershipSubTab);
                    setCursorHistory([null]);
                    setCurrentCursor(null);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                    active
                      ? 'bg-[#FFFBEB] text-[#B45309] border border-amber-200 shadow-2xs'
                      : 'text-[#475569] hover:bg-white hover:text-[#0F172A] border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {subTab === 'projects' && (
              <button
                type="button"
                onClick={() => {
                  setEditingMiscRecord(null);
                  setShowMiscModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-[#FFFBEB] hover:bg-amber-100 px-3.5 py-2 text-xs font-bold text-[#B45309] shadow-2xs"
              >
                <Coins className="w-3.5 h-3.5" />
                Add Miscellaneous / Tip
              </button>
            )}
            {subTab === 'projects' && scope === 'chittortech' && (
              <button
                type="button"
                onClick={() => {
                  setEditingManualProject(null);
                  setShowProjectModal(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F172A] hover:bg-slate-800 px-3.5 py-2 text-xs font-bold text-white shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Add ChittorTech Project
              </button>
            )}
            {(subTab === 'projects' || subTab === 'contributions') && (
              <button
                type="button"
                onClick={handleOpenPaymentFromContributionsTab}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#B45309] hover:bg-amber-800 px-3.5 py-2 text-xs font-bold text-white shadow-2xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Record Contribution Payment
              </button>
            )}
          </div>
        </div>

        <div ref={panelRef} className="p-5 sm:p-6 space-y-5">
          {/* Toolbar for Paginated Registers */}
          {(subTab === 'projects' || subTab === 'contributions') && (
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs items-end">
              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">
                  Search Register
                </label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Ref ID, invoice, customer, UTR..."
                    className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs"
                  />
                </div>
              </div>

              {subTab === 'projects' && (
                <>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">
                      Contribution Status
                    </label>
                    <select
                      value={statusFilter}
                      onChange={(e) => {
                        setStatusFilter(e.target.value as 'ALL' | PartnershipContributionStatus);
                        setCursorHistory([null]);
                        setCurrentCursor(null);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      <option value="ALL">All Statuses</option>
                      <option value="PROVISIONAL">Provisional</option>
                      <option value="PENDING">Pending</option>
                      <option value="PARTIALLY_PAID">Partially Paid</option>
                      <option value="PAID">Paid</option>
                      <option value="ADJUSTED">Adjusted</option>
                      <option value="NOT_APPLICABLE">Not Applicable</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">
                      Rate Policy
                    </label>
                    <select
                      value={rateFilter}
                      onChange={(e) => {
                        setRateFilter(e.target.value as 'ALL' | 'STANDARD' | 'EXCEPTIONAL');
                        setCursorHistory([null]);
                        setCurrentCursor(null);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      <option value="ALL">All Rates</option>
                      <option value="STANDARD">Standard (5% / 10%)</option>
                      {totals && totals.exceptionalContributionCount > 0 && (
                        <option value="EXCEPTIONAL">Authorized Exceptional</option>
                      )}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold uppercase text-[#64748B] mb-1">
                      Source Origin
                    </label>
                    <select
                      value={originFilter}
                      onChange={(e) => {
                        setOriginFilter(e.target.value as 'ALL' | PartnershipOriginType);
                        setCursorHistory([null]);
                        setCurrentCursor(null);
                      }}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
                    >
                      <option value="ALL">All Sources</option>
                      <option value="INVOICE">Tourism Invoice (Auto)</option>
                      <option value="MANUAL_PROJECT">Manual Project</option>
                      <option value="MISCELLANEOUS">Miscellaneous / Tips</option>
                    </select>
                  </div>
                </>
              )}
            </div>
          )}

          {/* SUB-TAB 1: PROJECT & WORK / CONTRIBUTION REGISTER */}
          {subTab === 'projects' && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              {scope === 'visit_chittorgarh' && (
                <div className="px-4 py-2 bg-sky-50/70 border-b border-sky-100 text-[11px] text-sky-900 flex items-center gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                  <span>
                    Visit Chittorgarh entries synchronize automatically from Tourism Invoices. Duplicate
                    manual invoice entry is disabled to ensure ledger accuracy.
                  </span>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1220px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-900 text-slate-100">
                      <th className="py-2.5 px-3 border-r border-slate-700">
                        {scope === 'miscellaneous' ? 'Ref / Entry' : 'Ref / Invoice'}
                      </th>
                      <th className="py-2.5 px-3 border-r border-slate-700">
                        {scope === 'miscellaneous' ? 'Source Type' : 'Entity & Origin'}
                      </th>
                      <th className="py-2.5 px-3 border-r border-slate-700">
                        {scope === 'miscellaneous' ? 'From & Description' : 'Customer & Booking'}
                      </th>
                      <th className="py-2.5 px-3 border-r border-slate-700">
                        {scope === 'miscellaneous' ? 'Receipt Date' : 'Visit Date'}
                      </th>
                      <th className="py-2.5 px-3 border-r border-slate-700 text-right">
                        {scope === 'miscellaneous' ? 'Gross Amount' : 'Billing'}
                      </th>
                      <th className="py-2.5 px-3 border-r border-slate-700 text-right">Received</th>
                      <th className="py-2.5 px-3 border-r border-slate-700 text-right">Costs + Exp.</th>
                      <th className="py-2.5 px-3 border-r border-slate-700 text-right">Net Profit</th>
                      <th className="py-2.5 px-3 border-r border-slate-700 text-center">Rate</th>
                      <th className="py-2.5 px-3 border-r border-slate-700 text-right">Contrib. / Paid / Due</th>
                      <th className="py-2.5 px-3 border-r border-slate-700 text-center">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contributions.length === 0 ? (
                      <tr>
                        <td colSpan={12} className="p-10 text-center bg-slate-50/40">
                          <Briefcase className="w-9 h-9 text-amber-400 mx-auto mb-2" />
                          <p className="text-sm font-bold text-slate-800">
                            {loadingList
                              ? 'Loading partnership records...'
                              : 'No matching partnership project records found'}
                          </p>
                          <p className="text-xs text-slate-500 max-w-lg mx-auto mt-1">
                            Visit Chittorgarh invoices create entries automatically upon issuance. For
                            ChittorTech projects, use Add ChittorTech Project.
                          </p>
                        </td>
                      </tr>
                    ) : (
                      contributions.map((row) => {
                        const badge = STATUS_BADGE_MAP[row.contributionStatus] || STATUS_BADGE_MAP.PENDING;
                        return (
                          <tr
                            key={`${row.businessId}_${row.id}`}
                            className="border-t border-slate-200 hover:bg-amber-50/30"
                          >
                            <td className="py-2.5 px-3 border-r border-slate-200 font-mono font-bold text-slate-900 whitespace-nowrap">
                              {row.projectRef}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">
                              <div className="font-semibold text-slate-800">
                                {row.originType === 'MISCELLANEOUS'
                                  ? 'Miscellaneous / Other'
                                  : row.businessId === 'visit_chittorgarh'
                                  ? 'Visit Chittorgarh'
                                  : 'ChittorTech'}
                              </div>
                              <span
                                className={`inline-block mt-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  row.originType === 'INVOICE'
                                    ? 'bg-blue-50 text-blue-700'
                                    : row.originType === 'MISCELLANEOUS'
                                    ? 'bg-amber-50 text-[#B45309] border border-amber-200'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {row.originType === 'INVOICE'
                                  ? 'Tourism Invoice'
                                  : row.originType === 'MISCELLANEOUS'
                                  ? row.incomeCategory || 'Miscellaneous / Tip'
                                  : 'Manual Project'}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 max-w-[230px]">
                              <div className="font-semibold text-slate-900 truncate">
                                {row.customerName}
                              </div>
                              <div className="text-[11px] text-slate-500 truncate">
                                {row.projectName}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap text-slate-700">
                              {formatDateDDMMYYYY(row.activityDate)}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 text-right font-mono">
                              {formatINR(row.agreedBillingAmount)}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 text-right font-mono text-blue-700">
                              {formatINR(row.amountReceived)}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 text-right font-mono text-rose-700">
                              {formatINR(row.totalExpenses)}
                            </td>
                            <td
                              className={`py-2.5 px-3 border-r border-slate-200 text-right font-mono font-semibold ${
                                row.hasUnknownSupplierCost
                                  ? 'text-amber-800'
                                  : row.netRealizedProfit >= 0
                                  ? 'text-emerald-700'
                                  : 'text-rose-700'
                              }`}
                            >
                              {row.hasUnknownSupplierCost
                                ? 'Pending Cost'
                                : formatINR(row.netRealizedProfit)}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 text-center whitespace-nowrap">
                              {row.isExceptionalRate ? (
                                <span
                                  title={row.exceptionReason || 'Authorized historical exception'}
                                  className="inline-flex items-center gap-1 rounded-full bg-amber-100 border border-amber-300 px-2 py-0.5 text-[10px] font-bold text-[#B45309]"
                                >
                                  <Percent className="w-2.5 h-2.5" />
                                  {row.appliedContributionRate}% Exc.
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                                  {row.appliedContributionRate ?? 5}% Std.
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 text-right font-mono whitespace-nowrap">
                              <div className="font-bold text-[#B45309]">
                                {row.hasUnknownSupplierCost
                                  ? 'Pending Cost'
                                  : formatINR(row.calculatedContribution ?? row.actualContributionAmount)}
                              </div>
                              <div className="text-[10.5px] text-slate-500">
                                Pd: {formatINR(row.contributionPaid)} • Due:{' '}
                                <strong>{formatINR(row.pendingContribution)}</strong>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 border-r border-slate-200 text-center whitespace-nowrap">
                              <span
                                className={`inline-block rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1">
                                {row.pendingContribution > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPaymentTarget(row);
                                      setShowPaymentModal(true);
                                    }}
                                    className="px-2 py-1 rounded-lg bg-[#B45309] hover:bg-amber-800 text-white text-[10.5px] font-bold"
                                  >
                                    Pay
                                  </button>
                                )}
                                {row.isExceptionalRate && (
                                  <button
                                    type="button"
                                    title="Restore standard contribution rate"
                                    onClick={() =>
                                      setAdjModalState({
                                        open: true,
                                        mode: 'RATE',
                                        contribution: row,
                                      })
                                    }
                                    className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
                                  >
                                    <SlidersHorizontal className="w-3 h-3" />
                                  </button>
                                )}
                                {(row.originType === 'MANUAL_PROJECT' ||
                                  row.originType === 'MISCELLANEOUS') && (
                                  <>
                                    <button
                                      type="button"
                                      title={
                                        row.originType === 'MISCELLANEOUS'
                                          ? 'Edit miscellaneous / tip entry'
                                          : 'Edit ChittorTech manual project'
                                      }
                                      onClick={() => {
                                        if (row.originType === 'MISCELLANEOUS') {
                                          setEditingMiscRecord(row);
                                          setShowMiscModal(true);
                                        } else {
                                          setEditingManualProject(row);
                                          setShowProjectModal(true);
                                        }
                                      }}
                                      className="p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700"
                                    >
                                      <Edit2 className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      title="Delete entry permanently"
                                      onClick={() => {
                                        setDeleteTarget(row);
                                        setDeleteReason('');
                                        setDeleteError('');
                                      }}
                                      className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <CursorPaginationBar
                currentPage={cursorHistory.length}
                pageSize={pageSize}
                hasMore={hasMore}
                hasPrevious={cursorHistory.length > 1}
                totalCount={totalCount}
                itemCountOnPage={contributions.length}
                loading={loadingList}
                onPageSizeChange={(next) => {
                  setPageSize(next);
                  setCursorHistory([null]);
                  setCurrentCursor(null);
                }}
                onPreviousPage={() => {
                  if (cursorHistory.length <= 1) return;
                  const nextHist = cursorHistory.slice(0, -1);
                  setCursorHistory(nextHist);
                  setCurrentCursor(nextHist[nextHist.length - 1]);
                }}
                onNextPage={() => {
                  if (!nextCursor) return;
                  setCursorHistory((prev) => [...prev, nextCursor]);
                  setCurrentCursor(nextCursor);
                }}
              />
            </div>
          )}

          {/* SUB-TAB 2: CONTRIBUTION PAYMENT REGISTER */}
          {subTab === 'contributions' && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1040px] text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-900 text-slate-100">
                      <th className="py-2.5 px-3 border-r border-slate-700">Payment Ref</th>
                      <th className="py-2.5 px-3 border-r border-slate-700">Type</th>
                      <th className="py-2.5 px-3 border-r border-slate-700">Project / Invoice</th>
                      <th className="py-2.5 px-3 border-r border-slate-700">Business Entity</th>
                      <th className="py-2.5 px-3 border-r border-slate-700">Date</th>
                      <th className="py-2.5 px-3 border-r border-slate-700">Method &amp; UTR</th>
                      <th className="py-2.5 px-3 border-r border-slate-700">Temple Receipt</th>
                      <th className="py-2.5 px-3 border-r border-slate-700 text-right">Amount</th>
                      <th className="py-2.5 px-3 border-r border-slate-700">Recorded By</th>
                      <th className="py-2.5 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payments.length === 0 ? (
                      <tr>
                        <td colSpan={10} className="p-10 text-center bg-slate-50/40">
                          <CreditCard className="w-9 h-9 text-amber-400 mx-auto mb-2" />
                          <p className="text-sm font-bold text-slate-800">
                            {loadingList
                              ? 'Loading payment register...'
                              : 'No contribution payments recorded yet'}
                          </p>
                        </td>
                      </tr>
                    ) : (
                      payments.map((p) => (
                        <tr key={p.id} className="border-t border-slate-200 hover:bg-slate-50">
                          <td className="py-2.5 px-3 border-r border-slate-200 font-mono text-[11px] text-slate-700">
                            {p.id}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                p.entryType === 'PAYMENT'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : p.entryType === 'REVERSAL'
                                  ? 'bg-rose-50 text-rose-800 border-rose-200'
                                  : 'bg-purple-50 text-purple-800 border-purple-200'
                              }`}
                            >
                              {p.entryType}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200">
                            <div className="font-mono font-bold text-slate-900">{p.projectRef}</div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[180px]">
                              {p.projectName}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200">
                            {p.originType === 'MISCELLANEOUS' ||
                            p.contributionId.startsWith('contribution_proj_misc_')
                              ? 'Miscellaneous / Tip'
                              : p.businessId === 'visit_chittorgarh'
                              ? 'Visit Chittorgarh'
                              : 'ChittorTech'}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200 whitespace-nowrap">
                            {formatDateDDMMYYYY(p.paymentDate)}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200">
                            <span className="font-semibold text-slate-800">{p.method}</span>
                            {p.transactionRef && (
                              <span className="block font-mono text-[10.5px] text-slate-500">
                                {p.transactionRef}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200 font-mono text-slate-700">
                            {p.templeReceiptNumber || '—'}
                          </td>
                          <td
                            className={`py-2.5 px-3 border-r border-slate-200 text-right font-mono font-bold ${
                              p.amount < 0 ? 'text-rose-700' : 'text-emerald-700'
                            }`}
                          >
                            {formatINR(p.amount)}
                          </td>
                          <td className="py-2.5 px-3 border-r border-slate-200 text-[11px]">
                            <div className="text-slate-800">{p.recordedBy}</div>
                            <div className="text-slate-400">
                              {formatDateDDMMYYYY(p.recordedAt)}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            {p.entryType === 'PAYMENT' && (
                              <button
                                type="button"
                                title="Record reversal of this contribution entry"
                                onClick={async () => {
                                  const match = contributions.find((c) => c.id === p.contributionId);
                                  const targetContrib =
                                    match ||
                                    ({
                                      id: p.contributionId,
                                      docType: 'contribution',
                                      businessId: p.businessId,
                                      originType: p.sourceInvoiceId ? 'INVOICE' : 'MANUAL_PROJECT',
                                      sourceInvoiceId: p.sourceInvoiceId,
                                      sourceProjectId: p.contributionId,
                                      projectRef: p.projectRef,
                                      invoiceNumber: p.projectRef,
                                      projectName: p.projectName,
                                      workDescription: '',
                                      customerId: '',
                                      customerName: p.customerName,
                                      activityDate: p.paymentDate,
                                      financialYear: p.financialYear,
                                      projectStatus: 'COMPLETED',
                                      agreedBillingAmount: 0,
                                      amountReceived: 0,
                                      supplierCosts: 0,
                                      additionalExpenses: 0,
                                      totalExpenses: 0,
                                      estimatedNetProfit: 0,
                                      netRealizedProfit: 0,
                                      contributionRate: 5,
                                      standardContributionRate: 5,
                                      appliedContributionRate: 5,
                                      standardContributionAmount: p.amount,
                                      actualContributionAmount: p.amount,
                                      isExceptionalRate: false,
                                      provisionalStandardContribution: 0,
                                      provisionalContribution: 0,
                                      calculatedContribution: p.amount,
                                      manualAdjustment: 0,
                                      effectiveContributionLiability: p.amount,
                                      contributionPaid: p.amount,
                                      pendingContribution: 0,
                                      excessContribution: 0,
                                      remainingBusinessProfit: 0,
                                      contributionStatus: 'PAID',
                                      eligibleForFinalization: true,
                                      createdAt: p.createdAt,
                                      updatedAt: p.createdAt,
                                    } as PartnershipContributionRecord);
                                  setAdjModalState({
                                    open: true,
                                    mode: 'REVERSE_PAYMENT',
                                    contribution: targetContrib,
                                    targetPayment: p,
                                  });
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[10.5px] font-semibold"
                              >
                                <RotateCcw className="w-3 h-3" /> Reverse
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <CursorPaginationBar
                currentPage={cursorHistory.length}
                pageSize={pageSize}
                hasMore={hasMore}
                hasPrevious={cursorHistory.length > 1}
                totalCount={totalCount}
                itemCountOnPage={payments.length}
                loading={loadingList}
                onPageSizeChange={(next) => {
                  setPageSize(next);
                  setCursorHistory([null]);
                  setCurrentCursor(null);
                }}
                onPreviousPage={() => {
                  if (cursorHistory.length <= 1) return;
                  const nextHist = cursorHistory.slice(0, -1);
                  setCursorHistory(nextHist);
                  setCurrentCursor(nextHist[nextHist.length - 1]);
                }}
                onNextPage={() => {
                  if (!nextCursor) return;
                  setCursorHistory((prev) => [...prev, nextCursor]);
                  setCurrentCursor(nextCursor);
                }}
              />
            </div>
          )}

        </div>
      </div>

      {/* Modals */}
      <PartnershipProjectModal
        isOpen={showProjectModal}
        editingRecord={editingManualProject}
        onClose={() => setShowProjectModal(false)}
        onSaved={() => {
          setShowProjectModal(false);
          refreshAll();
        }}
      />

      <PartnershipMiscModal
        isOpen={showMiscModal}
        editingRecord={editingMiscRecord}
        onClose={() => setShowMiscModal(false)}
        onSaved={() => {
          setShowMiscModal(false);
          if (scope !== 'miscellaneous' && scope !== 'consolidated') {
            setScope('miscellaneous');
            setCursorHistory([null]);
            setCurrentCursor(null);
          } else {
            refreshAll();
          }
        }}
      />

      <PartnershipPaymentModal
        isOpen={showPaymentModal}
        contribution={paymentTarget}
        availableContributions={contributions}
        onClose={() => setShowPaymentModal(false)}
        onRecorded={() => {
          refreshAll();
        }}
      />

      <PartnershipAdjustmentModal
        isOpen={adjModalState.open}
        mode={adjModalState.mode}
        contribution={adjModalState.contribution}
        targetPayment={adjModalState.targetPayment}
        onClose={() =>
          setAdjModalState({ open: false, mode: 'RATE', contribution: null, targetPayment: null })
        }
        onCompleted={() => {
          refreshAll();
        }}
      />

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-md rounded-2xl border border-rose-200 bg-white shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-rose-100 bg-rose-50 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Delete Entry</h3>
                  <p className="text-[11px] text-rose-700">
                    Removes this record from active registers and totals
                  </p>
                </div>
              </div>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-500">Reference ID</span>
                  <strong className="font-mono text-slate-900">{deleteTarget.projectRef}</strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Description</span>
                  <strong className="text-slate-900 text-right max-w-[200px] truncate">
                    {deleteTarget.projectName}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Date</span>
                  <span className="font-medium text-slate-800">
                    {formatDateDDMMYYYY(deleteTarget.activityDate)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Amount</span>
                  <strong className="font-mono text-slate-900">
                    {formatINR(deleteTarget.agreedBillingAmount)}
                  </strong>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5">
                  <span className="text-slate-600 font-semibold">Sawariya Ji Contribution</span>
                  <strong className="font-mono text-[#B45309]">
                    {formatINR(deleteTarget.actualContributionAmount)}
                  </strong>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Deletion Reason (Optional)
                </label>
                <input
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="e.g. Accidental duplicate entry"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>

              {deleteError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-800 font-medium">
                  {deleteError}
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={deleting}
                onClick={() => {
                  setDeleteTarget(null);
                  setDeleteError('');
                }}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={async () => {
                  if (!deleteTarget || deleting) return;
                  setDeleting(true);
                  setDeleteError('');
                  try {
                    const res = await fetch(
                      `/api/partnership/projects?id=${encodeURIComponent(
                        deleteTarget.sourceProjectId
                      )}`,
                      {
                        method: 'DELETE',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          id: deleteTarget.sourceProjectId,
                          reason: deleteReason.trim() || 'Removed by administrator',
                        }),
                      }
                    );
                    const data = (await res.json().catch(() => null)) as {
                      error?: string;
                      projectRef?: string;
                    } | null;
                    if (!res.ok) {
                      setDeleteError(data?.error || 'Failed to delete entry.');
                      return;
                    }
                    setSuccessMsg(
                      `Deleted ${data?.projectRef || deleteTarget.projectRef} and recalculated all totals.`
                    );
                    setDeleteTarget(null);
                    setDeleteReason('');
                    refreshAll();
                  } catch {
                    setDeleteError('Network error while deleting entry.');
                  } finally {
                    setDeleting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white font-bold"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {deleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
