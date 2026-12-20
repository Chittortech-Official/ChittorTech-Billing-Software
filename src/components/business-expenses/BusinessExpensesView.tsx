'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarClock,
  CreditCard,
  Edit3,
  Globe,
  History,
  LayoutDashboard,
  Mail,
  Megaphone,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useBusiness } from '@/contexts/BusinessContext';
import type {
  BusinessDomainDoc,
  BusinessExpenseEntryDoc,
  BusinessExpenseSummary,
  BusinessMarketingExpenseDoc,
  BusinessSubscriptionDoc,
  ExpenseBusinessId,
  ExpensePaymentMethod,
  ExpensePaymentStatus,
  RenewalHistoryItem,
} from '@/lib/business-expenses/types';

type SubTabId = 'overview' | 'domains' | 'subscriptions' | 'marketing' | 'register';

const SUB_TABS: Array<{ id: SubTabId; label: string; icon: React.ElementType }> = [
  { id: 'overview', label: 'Expense Overview', icon: LayoutDashboard },
  { id: 'domains', label: 'Domain Renewals', icon: Globe },
  { id: 'subscriptions', label: 'Email Renewals', icon: Mail },
  { id: 'marketing', label: 'Marketing Expenses', icon: Megaphone },
  { id: 'register', label: 'Expense Register', icon: Receipt },
];

const EXPENSE_CATEGORIES = [
  'Domain',
  'Subscription',
  'Hosting & Cloud',
  'Software & AI Tools',
  'Hardware & Assets',
  'Marketing',
  'Office & Operations',
  'Other',
];

const PAYMENT_METHODS: ExpensePaymentMethod[] = ['UPI', 'Cash', 'Card', 'Net Banking', 'Other'];
const PAYMENT_STATUSES: ExpensePaymentStatus[] = ['PAID', 'PENDING'];
const BILLING_CYCLES: Array<'MONTHLY' | 'QUARTERLY' | 'ANNUAL'> = ['MONTHLY', 'QUARTERLY', 'ANNUAL'];

function formatINR(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function newIdempotencyKey(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function BusinessExpensesView() {
  const { activeBusiness } = useBusiness();
  const businessId: ExpenseBusinessId =
    activeBusiness.id === 'chittortech' ? 'chittortech' : 'visit_chittorgarh';
  const businessLabel = businessId === 'chittortech' ? 'ChittorTech' : 'Visit Chittorgarh';

  const [activeSubTab, setActiveSubTab] = useState<SubTabId>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [entries, setEntries] = useState<BusinessExpenseEntryDoc[]>([]);
  const [domains, setDomains] = useState<BusinessDomainDoc[]>([]);
  const [subscriptions, setSubscriptions] = useState<BusinessSubscriptionDoc[]>([]);
  const [marketingExpenses, setMarketingExpenses] = useState<BusinessMarketingExpenseDoc[]>([]);
  const [summary, setSummary] = useState<BusinessExpenseSummary>({
    businessId,
    totalExpenditure: 0,
    currentMonthExpenses: 0,
    currentFyExpenses: 0,
    pendingPayments: 0,
    upcomingRenewalsCount: 0,
    upcomingRenewals: [],
    recentExpenses: [],
  });

  const [entrySearch, setEntrySearch] = useState('');
  const [domainSearch, setDomainSearch] = useState('');
  const [subSearch, setSubSearch] = useState('');
  const [mktSearch, setMktSearch] = useState('');

  const [entryModalOpen, setEntryModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<BusinessExpenseEntryDoc | null>(null);

  const [domainModalOpen, setDomainModalOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState<BusinessDomainDoc | null>(null);
  const [renewDomainTarget, setRenewDomainTarget] = useState<BusinessDomainDoc | null>(null);
  const [historyDomainTarget, setHistoryDomainTarget] = useState<BusinessDomainDoc | null>(null);

  const [subModalOpen, setSubModalOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<BusinessSubscriptionDoc | null>(null);
  const [renewSubTarget, setRenewSubTarget] = useState<BusinessSubscriptionDoc | null>(null);
  const [historySubTarget, setHistorySubTarget] = useState<BusinessSubscriptionDoc | null>(null);
  const [mktModalOpen, setMktModalOpen] = useState(false);
  const [editingMkt, setEditingMkt] = useState<BusinessMarketingExpenseDoc | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<{
    type: 'entry' | 'domain' | 'subscription' | 'marketing';
    id: string;
    label: string;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [expRes, domRes, subRes, mktRes] = await Promise.all([
        fetch(`/api/business-expenses?businessId=${businessId}`, { cache: 'no-store' }),
        fetch(`/api/business-expenses/domains?businessId=${businessId}`, { cache: 'no-store' }),
        fetch(`/api/business-expenses/subscriptions?businessId=${businessId}`, { cache: 'no-store' }),
        fetch(`/api/business-expenses/marketing?businessId=${businessId}`, { cache: 'no-store' }),
      ]);

      const [expData, domData, subData, mktData] = await Promise.all([
        expRes.json(),
        domRes.json(),
        subRes.json(),
        mktRes.json(),
      ]);

      if (!expRes.ok) throw new Error(expData.error || 'Failed to load expenses');
      if (!domRes.ok) throw new Error(domData.error || 'Failed to load domains');
      if (!subRes.ok) throw new Error(subData.error || 'Failed to load subscriptions');
      if (!mktRes.ok) throw new Error(mktData.error || 'Failed to load marketing expenses');

      setEntries(expData.entries || []);
      if (expData.summary) setSummary(expData.summary);
      setDomains(domData.domains || []);
      setSubscriptions(subData.subscriptions || []);
      setMarketingExpenses(mktData.marketingExpenses || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load business expenses');
    } finally {
      setLoading(false);
    }
  }, [businessId]);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(null), 3500);
  };

  const filteredEntries = useMemo(() => {
    const q = entrySearch.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.expenseName.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.vendor.toLowerCase().includes(q) ||
        (e.paymentReference || '').toLowerCase().includes(q)
    );
  }, [entries, entrySearch]);

  const filteredDomains = useMemo(() => {
    const q = domainSearch.trim().toLowerCase();
    if (!q) return domains;
    return domains.filter(
      (d) =>
        d.domainName.toLowerCase().includes(q) ||
        d.registrar.toLowerCase().includes(q) ||
        d.accountEmail.toLowerCase().includes(q)
    );
  }, [domains, domainSearch]);

  const filteredSubs = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    if (!q) return subscriptions;
    return subscriptions.filter(
      (s) =>
        s.serviceName.toLowerCase().includes(q) ||
        s.provider.toLowerCase().includes(q) ||
        s.accountEmail.toLowerCase().includes(q) ||
        s.plan.toLowerCase().includes(q)
    );
  }, [subscriptions, subSearch]);

  const filteredMkt = useMemo(() => {
    const q = mktSearch.trim().toLowerCase();
    if (!q) return marketingExpenses;
    return marketingExpenses.filter(
      (m) =>
        m.campaignName.toLowerCase().includes(q) ||
        m.accountEmail.toLowerCase().includes(q) ||
        (m.transactionReference || '').toLowerCase().includes(q)
    );
  }, [marketingExpenses, mktSearch]);

  const overviewMetrics = useMemo(() => {
    let domainTotal = 0;
    let emailTotal = 0;
    let marketingTotal = 0;
    const monthTotals = new Map<string, number>();

    for (const e of entries) {
      const amt = Number(e.purchaseAmount) || 0;
      if (e.sourceType === 'DOMAIN') domainTotal += amt;
      else if (e.sourceType === 'SUBSCRIPTION') emailTotal += amt;
      else if (e.sourceType === 'MARKETING' || e.category === 'Marketing') marketingTotal += amt;

      const ym = (e.purchaseDate || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(ym)) {
        monthTotals.set(ym, (monthTotals.get(ym) || 0) + amt);
      }
    }

    let highestMonthKey = '';
    let highestMonthAmount = 0;
    for (const [ym, total] of monthTotals.entries()) {
      if (total > highestMonthAmount) {
        highestMonthAmount = total;
        highestMonthKey = ym;
      }
    }

    let highestMonthLabel = '—';
    if (highestMonthKey) {
      const [y, m] = highestMonthKey.split('-').map(Number);
      highestMonthLabel = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', {
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      });
    }

    const avgMonthly = monthTotals.size > 0 ? summary.totalExpenditure / monthTotals.size : 0;

    return {
      domainTotal,
      emailTotal,
      marketingTotal,
      highestMonthLabel,
      highestMonthAmount,
      avgMonthly,
      monthCount: monthTotals.size,
    };
  }, [entries, summary.totalExpenditure]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSubmitting(true);
    setError(null);
    try {
      const endpointMap = {
        entry: `/api/business-expenses?id=${encodeURIComponent(deleteTarget.id)}&businessId=${businessId}`,
        domain: `/api/business-expenses/domains?id=${encodeURIComponent(deleteTarget.id)}&businessId=${businessId}`,
        subscription: `/api/business-expenses/subscriptions?id=${encodeURIComponent(deleteTarget.id)}&businessId=${businessId}`,
        marketing: `/api/business-expenses/marketing?id=${encodeURIComponent(deleteTarget.id)}&businessId=${businessId}`,
      };
      const res = await fetch(endpointMap[deleteTarget.type], { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Delete failed');
      setDeleteTarget(null);
      await fetchAll();
      showSuccess('Record deleted and synchronized.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">Business Expenses</h1>
            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
              Consolidated Group
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            Centralized register for operational expenses, domain renewals, and subscriptions across all businesses.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchAll}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2 bg-white border border-slate-200 rounded-2xl p-2 shadow-sm">
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition-all ${
                active
                  ? 'bg-[#0F172A] text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Alerts */}
      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-sm flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-sm flex items-center justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="text-emerald-500 hover:text-emerald-700">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* SUB-TAB 1: EXPENSE OVERVIEW */}
      {activeSubTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <SummaryCard
              title="Total Expenditure"
              value={formatINR(summary.totalExpenditure)}
              subtitle={`${entries.length} total entries`}
            />
            <SummaryCard
              title="Current Month"
              value={formatINR(summary.currentMonthExpenses)}
              subtitle="This calendar month"
            />
            <SummaryCard
              title="Current Financial Year"
              value={formatINR(summary.currentFyExpenses)}
              subtitle={'Apr \u2013 Mar FY'}
            />
            <SummaryCard
              title="Upcoming Renewals"
              value={String(summary.upcomingRenewalsCount)}
              subtitle="Next 45 days"
              highlight={summary.upcomingRenewalsCount > 0 ? 'amber' : undefined}
            />
            <SummaryCard
              title="Pending Payments"
              value={formatINR(summary.pendingPayments)}
              subtitle="Unpaid expenses"
              highlight={summary.pendingPayments > 0 ? 'rose' : undefined}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <SummaryCard
              title="Total Domain Expenses"
              value={formatINR(overviewMetrics.domainTotal)}
              subtitle="Purchases & renewals"
            />
            <SummaryCard
              title="Total Email Expenses"
              value={formatINR(overviewMetrics.emailTotal)}
              subtitle="Purchases & renewals"
            />
            <SummaryCard
              title="Total Marketing / SEO"
              value={formatINR(overviewMetrics.marketingTotal)}
              subtitle="Google Ads & marketing"
            />
            <SummaryCard
              title="Highest Expense Month"
              value={formatINR(overviewMetrics.highestMonthAmount)}
              subtitle={overviewMetrics.highestMonthLabel}
            />
            <SummaryCard
              title="Average Monthly Expenses"
              value={formatINR(overviewMetrics.avgMonthly)}
              subtitle={
                overviewMetrics.monthCount > 0
                  ? `Across ${overviewMetrics.monthCount} active month(s)`
                  : 'No monthly data'
              }
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Upcoming Renewals */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-amber-600" />
                  Upcoming Renewals (45 Days)
                </h2>
              </div>
              {summary.upcomingRenewals.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No upcoming domain or subscription renewals.</p>
              ) : (
                <div className="space-y-3">
                  {summary.upcomingRenewals.map((item) => (
                    <div
                      key={`${item.kind}-${item.id}`}
                      className="flex items-center justify-between p-3 rounded-xl border border-slate-100 bg-slate-50"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{item.title}</p>
                        <p className="text-xs text-slate-500">
                          {item.kind === 'DOMAIN' ? 'Domain' : 'Subscription'} • {item.provider} • Due {formatDDMMYYYY(item.dueDate)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-900">{formatINR(item.amount)}</p>
                        <span
                          className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                            item.daysRemaining <= 7
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {item.daysRemaining === 0 ? 'Due today' : `${item.daysRemaining}d left`}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Recent Expenses */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Receipt className="w-4 h-4 text-indigo-600" />
                  Recent Expenses
                </h2>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('register')}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  View All
                </button>
              </div>
              {summary.recentExpenses.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">No expenses recorded yet.</p>
              ) : (
                <div className="space-y-3">
                  {summary.recentExpenses.map((e) => (
                    <div
                      key={e.id}
                      className="flex items-center justify-between p-3 rounded-xl border border-slate-100 bg-slate-50"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900">{e.expenseName}</p>
                        <p className="text-xs text-slate-500">
                          {e.category} • {e.vendor || '—'} • {formatDDMMYYYY(e.purchaseDate)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-bold text-slate-900">{formatINR(e.purchaseAmount)}</p>
                        <StatusBadge status={e.paymentStatus} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: EXPENSE REGISTER */}
      {activeSubTab === 'register' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={entrySearch}
                onChange={(e) => setEntrySearch(e.target.value)}
                placeholder="Search expenses, category, vendor, reference..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <span className="text-xs font-medium text-slate-500">
              Read-only ledger synced from Domain &amp; Email Renewals
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 bg-slate-50 border-y border-slate-200">
                <tr>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Expense Name</th>
                  <th className="py-3 px-3">Category</th>
                  <th className="py-3 px-3">Vendor</th>
                  <th className="py-3 px-3">Method</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No expense records found.
                    </td>
                  </tr>
                ) : (
                  filteredEntries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 whitespace-nowrap text-slate-600">{formatDDMMYYYY(entry.purchaseDate)}</td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-slate-900">{entry.expenseName}</p>
                        {entry.paymentReference && (
                          <p className="text-xs text-slate-400">Ref: {entry.paymentReference}</p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600">{entry.category}</td>
                      <td className="py-3 px-3 text-slate-600">{entry.vendor || '—'}</td>
                      <td className="py-3 px-3 text-slate-600">{entry.paymentMethod}</td>
                      <td className="py-3 px-3">
                        <StatusBadge status={entry.paymentStatus} />
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-slate-900">
                        {formatINR(entry.purchaseAmount)}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <span className="text-[11px] font-medium text-slate-400">
                          Synced ({entry.sourceType})
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: DOMAIN RENEWALS */}
      {activeSubTab === 'domains' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={domainSearch}
                onChange={(e) => setDomainSearch(e.target.value)}
                placeholder="Search domain, registrar, account email..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingDomain(null);
                setDomainModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F172A] text-white text-sm font-semibold rounded-xl hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add Domain
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 bg-slate-50 border-y border-slate-200">
                <tr>
                  <th className="py-3 px-3">Domain</th>
                  <th className="py-3 px-3">Registrar</th>
                  <th className="py-3 px-3">Account Email</th>
                  <th className="py-3 px-3">Registered</th>
                  <th className="py-3 px-3">Expires</th>
                  <th className="py-3 px-3 text-right">Purchase / Renewal</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDomains.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No domains found.
                    </td>
                  </tr>
                ) : (
                  filteredDomains.map((dom) => (
                    <tr key={dom.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 font-semibold text-slate-900">{dom.domainName}</td>
                      <td className="py-3 px-3 text-slate-600">{dom.registrar || '—'}</td>
                      <td className="py-3 px-3 text-slate-600">{dom.accountEmail || '—'}</td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{formatDDMMYYYY(dom.registrationDate)}</td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">{formatDDMMYYYY(dom.expirationDate)}</td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <span className="font-semibold text-slate-900">{formatINR(dom.originalPurchaseAmount)}</span>
                        <span className="text-xs text-slate-400 block">Ren: {formatINR(dom.renewalAmount)}</span>
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge status={dom.status} />
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setRenewDomainTarget(dom)}
                            className="px-2 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg"
                            title="Record Renewal"
                          >
                            Renew
                          </button>
                          <button
                            type="button"
                            onClick={() => setHistoryDomainTarget(dom)}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-lg hover:bg-indigo-50"
                            title="Renewal History"
                          >
                            <History className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDomain(dom);
                              setDomainModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-lg hover:bg-indigo-50"
                            title="Edit Domain"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({ type: 'domain', id: dom.id, label: dom.domainName })
                            }
                            className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                            title="Delete Domain"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB 4: SUBSCRIPTIONS */}
      {activeSubTab === 'subscriptions' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={subSearch}
                onChange={(e) => setSubSearch(e.target.value)}
                placeholder="Search service, provider, account email, plan..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingSub(null);
                setSubModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F172A] text-white text-sm font-semibold rounded-xl hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add Email Renewal
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 bg-slate-50 border-y border-slate-200">
                <tr>
                  <th className="py-3 px-3">Service</th>
                  <th className="py-3 px-3">Provider</th>
                  <th className="py-3 px-3">Account Email</th>
                  <th className="py-3 px-3">Plan / Cycle</th>
                  <th className="py-3 px-3">Next Renewal</th>
                  <th className="py-3 px-3 text-right">Amount</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredSubs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      No email renewals found.
                    </td>
                  </tr>
                ) : (
                  filteredSubs.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 font-semibold text-slate-900">{sub.serviceName}</td>
                      <td className="py-3 px-3 text-slate-600">{sub.provider || '—'}</td>
                      <td className="py-3 px-3 text-slate-600">
                        <span>{sub.accountEmail || '—'}</span>
                        {sub.businessEmail && (
                          <span className="block text-xs text-slate-400">Biz: {sub.businessEmail}</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600">
                        {sub.plan || 'Standard'} ({sub.billingCycle})
                      </td>
                      <td className="py-3 px-3 text-slate-600 whitespace-nowrap">
                        {formatDDMMYYYY(sub.nextRenewalDate || sub.expirationDate)}
                      </td>
                      <td className="py-3 px-3 text-right font-bold text-slate-900">
                        {formatINR(sub.purchaseAmount)}
                      </td>
                      <td className="py-3 px-3">
                        <StatusBadge status={sub.status} />
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setRenewSubTarget(sub)}
                            className="px-2 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg"
                            title="Record Renewal"
                          >
                            Renew
                          </button>
                          <button
                            type="button"
                            onClick={() => setHistorySubTarget(sub)}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-lg hover:bg-indigo-50"
                            title="Renewal History"
                          >
                            <History className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSub(sub);
                              setSubModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-lg hover:bg-indigo-50"
                            title="Edit Subscription"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                type: 'subscription',
                                id: sub.id,
                                label: sub.serviceName,
                              })
                            }
                            className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                            title="Delete Subscription"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SUB-TAB: MARKETING EXPENSES */}
      {activeSubTab === 'marketing' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={mktSearch}
                onChange={(e) => setMktSearch(e.target.value)}
                placeholder="Search campaign, Google Ads email, reference..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingMkt(null);
                setMktModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F172A] text-white text-sm font-semibold rounded-xl hover:bg-slate-800 transition-colors"
            >
              <Plus className="w-4 h-4" />
              Add Marketing Expense
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-slate-500 bg-slate-50 border-y border-slate-200">
                <tr>
                  <th className="py-3 px-3">Date</th>
                  <th className="py-3 px-3">Platform</th>
                  <th className="py-3 px-3">Campaign Name</th>
                  <th className="py-3 px-3">Google Ads Email</th>
                  <th className="py-3 px-3">Method</th>
                  <th className="py-3 px-3 text-right">Amount Paid</th>
                  <th className="py-3 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMkt.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      No marketing expenses found.
                    </td>
                  </tr>
                ) : (
                  filteredMkt.map((mkt) => (
                    <tr key={mkt.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-3 whitespace-nowrap text-slate-600">{formatDDMMYYYY(mkt.paymentDate)}</td>
                      <td className="py-3 px-3 font-medium text-slate-700">{mkt.platform}</td>
                      <td className="py-3 px-3">
                        <p className="font-semibold text-slate-900">{mkt.campaignName}</p>
                        {mkt.transactionReference && (
                          <p className="text-xs text-slate-400">Ref: {mkt.transactionReference}</p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-slate-600">{mkt.accountEmail}</td>
                      <td className="py-3 px-3 text-slate-600">{mkt.paymentMethod}</td>
                      <td className="py-3 px-3 text-right font-bold text-slate-900">
                        {formatINR(mkt.amountPaid)}
                      </td>
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMkt(mkt);
                              setMktModalOpen(true);
                            }}
                            className="p-1.5 text-slate-500 hover:text-indigo-600 rounded-lg hover:bg-indigo-50"
                            title="Edit Marketing Expense"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({ type: 'marketing', id: mkt.id, label: mkt.campaignName })
                            }
                            className="p-1.5 text-slate-500 hover:text-rose-600 rounded-lg hover:bg-rose-50"
                            title="Delete Marketing Expense"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* MODALS */}
      {entryModalOpen && (
        <ExpenseEntryModal
          businessId={businessId}
          businessLabel={businessLabel}
          initial={editingEntry}
          onClose={() => setEntryModalOpen(false)}
          onSaved={async () => {
            setEntryModalOpen(false);
            await fetchAll();
            showSuccess('Expense saved.');
          }}
        />
      )}

      {domainModalOpen && (
        <DomainModal
          businessId={businessId}
          existingDomains={domains}
          initial={editingDomain}
          onClose={() => setDomainModalOpen(false)}
          onSaved={async () => {
            setDomainModalOpen(false);
            await fetchAll();
            showSuccess('Domain saved.');
          }}
        />
      )}

      {renewDomainTarget && (
        <RenewDomainModal
          businessId={businessId}
          domain={renewDomainTarget}
          onClose={() => setRenewDomainTarget(null)}
          onSaved={async () => {
            setRenewDomainTarget(null);
            await fetchAll();
            showSuccess('Domain renewal recorded.');
          }}
        />
      )}

      {historyDomainTarget && (
        <RenewalHistoryModal
          title={`Renewal History — ${historyDomainTarget.domainName}`}
          history={historyDomainTarget.history || []}
          onEditRenewal={async (item, updates) => {
            const res = await fetch('/api/business-expenses/domains', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'edit_renewal',
                domainId: historyDomainTarget.id,
                businessId,
                historyId: item.id,
                ...updates,
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to update renewal');
            setHistoryDomainTarget(data.domain);
            await fetchAll();
            showSuccess('Renewal updated.');
          }}
          onDeleteRenewal={async (item) => {
            const res = await fetch('/api/business-expenses/domains', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'delete_renewal',
                domainId: historyDomainTarget.id,
                businessId,
                historyId: item.id,
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to delete renewal');
            setHistoryDomainTarget(data.domain);
            await fetchAll();
            showSuccess('Renewal deleted.');
          }}
          onClose={() => setHistoryDomainTarget(null)}
        />
      )}

      {subModalOpen && (
        <SubscriptionModal
          businessId={businessId}
          businessLabel={businessLabel}
          initial={editingSub}
          onClose={() => setSubModalOpen(false)}
          onSaved={async () => {
            setSubModalOpen(false);
            await fetchAll();
            showSuccess('Subscription saved.');
          }}
        />
      )}

      {renewSubTarget && (
        <RenewSubscriptionModal
          businessId={businessId}
          subscription={renewSubTarget}
          onClose={() => setRenewSubTarget(null)}
          onSaved={async () => {
            setRenewSubTarget(null);
            await fetchAll();
            showSuccess('Subscription renewal recorded.');
          }}
        />
      )}

      {historySubTarget && (
        <RenewalHistoryModal
          title={`Renewal History — ${historySubTarget.serviceName}`}
          history={historySubTarget.history || []}
          onEditRenewal={async (item, updates) => {
            const res = await fetch('/api/business-expenses/subscriptions', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'edit_renewal',
                subscriptionId: historySubTarget.id,
                businessId,
                historyId: item.id,
                ...updates,
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to update renewal');
            setHistorySubTarget(data.subscription);
            await fetchAll();
            showSuccess('Email renewal updated.');
          }}
          onDeleteRenewal={async (item) => {
            const res = await fetch('/api/business-expenses/subscriptions', {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                action: 'delete_renewal',
                subscriptionId: historySubTarget.id,
                businessId,
                historyId: item.id,
              }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || 'Failed to delete renewal');
            setHistorySubTarget(data.subscription);
            await fetchAll();
            showSuccess('Email renewal deleted.');
          }}
          onClose={() => setHistorySubTarget(null)}
        />
      )}

      {mktModalOpen && (
        <MarketingModal
          businessId={businessId}
          initial={editingMkt}
          onClose={() => setMktModalOpen(false)}
          onSaved={async () => {
            setMktModalOpen(false);
            await fetchAll();
            showSuccess('Marketing expense saved.');
          }}
        />
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-slate-200 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Confirm Deletion</h3>
            <p className="text-sm text-slate-600">
              Are you sure you want to permanently delete <strong>{deleteTarget.label}</strong>? Any linked
              expense register entry will also be removed.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={submitting}
                className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-xl"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={submitting}
                className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-50"
              >
                {submitting ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SummaryCard({
  title,
  value,
  subtitle,
  highlight,
}: {
  title: string;
  value: string;
  subtitle: string;
  highlight?: 'amber' | 'rose';
}) {
  const borderClass =
    highlight === 'rose'
      ? 'border-rose-200 bg-rose-50/40'
      : highlight === 'amber'
        ? 'border-amber-200 bg-amber-50/40'
        : 'border-slate-200 bg-white';
  return (
    <div className={`border rounded-2xl p-4 shadow-sm ${borderClass}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</p>
      <p className="text-xl font-bold text-slate-900 mt-1">{value}</p>
      <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const normalized = status.toUpperCase();
  const cls =
    normalized === 'PAID' || normalized === 'ACTIVE'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
      : normalized === 'PENDING'
        ? 'bg-amber-50 text-amber-700 border-amber-200'
        : 'bg-rose-50 text-rose-700 border-rose-200';
  return (
    <span className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full border ${cls}`}>
      {status}
    </span>
  );
}

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const content = (
    <div className="fixed inset-0 z-[9999] w-screen h-dvh bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-slate-200 my-8">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-lg font-bold text-slate-900">{title}</h3>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-700">
            <X className="w-5 h-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}

function ExpenseEntryModal({
  businessId,
  businessLabel,
  initial,
  onClose,
  onSaved,
}: {
  businessId: ExpenseBusinessId;
  businessLabel: string;
  initial: BusinessExpenseEntryDoc | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [expenseName, setExpenseName] = useState(initial?.expenseName || '');
  const [category, setCategory] = useState<string>(initial?.category || 'Other');
  const [purchaseDate, setPurchaseDate] = useState(initial?.purchaseDate || todayISO());
  const [vendor, setVendor] = useState(initial?.vendor || '');
  const [purchaseAmount, setPurchaseAmount] = useState(initial ? String(initial.purchaseAmount) : '');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>(initial?.paymentMethod || 'UPI');
  const [paymentStatus, setPaymentStatus] = useState<ExpensePaymentStatus>(initial?.paymentStatus || 'PAID');
  const [paymentReference, setPaymentReference] = useState(initial?.paymentReference || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [idemKey] = useState(() => newIdempotencyKey('exp'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch('/api/business-expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: initial?.id,
          businessId,
          expenseName,
          category,
          purchaseDate,
          vendor,
          purchaseAmount: Number(purchaseAmount) || 0,
          paymentMethod,
          paymentStatus,
          paymentReference,
          notes,
          idempotencyKey: initial ? undefined : idemKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save expense');
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save expense');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={initial ? 'Edit Expense' : `Add Expense (${businessLabel})`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {err && <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg">{err}</p>}
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Expense Name *</label>
          <input
            required
            value={expenseName}
            onChange={(e) => setExpenseName(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Purchase Date</label>
            <input
              type="date"
              required
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Vendor / Provider</label>
            <input
              value={vendor}
              onChange={(e) => setVendor(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹) *</label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={purchaseAmount}
              onChange={(e) => setPurchaseAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Status</label>
            <select
              value={paymentStatus}
              onChange={(e) => setPaymentStatus(e.target.value as ExpensePaymentStatus)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {PAYMENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Reference (Optional)</label>
          <input
            value={paymentReference}
            onChange={(e) => setPaymentReference(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Notes (Optional)</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0F172A] rounded-xl disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Expense'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function addYearsToDate(isoDate: string, years: number): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) {
    const lastDay = new Date(Date.UTC(y + years, m, 0));
    return lastDay.toISOString().slice(0, 10);
  }
  return dt.toISOString().slice(0, 10);
}

function inferPeriodFromDates(regDate: string, expDate: string): string {
  if (!regDate || !expDate) return 'Custom';
  for (const yrs of [1, 2, 3, 5]) {
    if (addYearsToDate(regDate, yrs) === expDate) {
      return yrs === 1 ? '1 Year' : `${yrs} Years`;
    }
  }
  return 'Custom';
}

function formatDDMMYYYY(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate || '—';
  const [y, m, d] = isoDate.split('-');
  return `${d}-${m}-${y}`;
}

function DomainModal({
  businessId,
  existingDomains,
  initial,
  onClose,
  onSaved,
}: {
  businessId: ExpenseBusinessId;
  existingDomains: BusinessDomainDoc[];
  initial: BusinessDomainDoc | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [domainName, setDomainName] = useState(initial?.domainName || '');
  const [registrar, setRegistrar] = useState(initial?.registrar || 'GoDaddy');
  const [accountEmail, setAccountEmail] = useState(initial?.accountEmail || 'lavsharma.cor@gmail.com');
  const [registrationDate, setRegistrationDate] = useState(initial?.registrationDate || todayISO());
  const [registrationPeriod, setRegistrationPeriod] = useState(initial?.registrationPeriod || '1 Year');
  const [expirationDate, setExpirationDate] = useState(
    initial?.expirationDate || addYearsToDate(initial?.registrationDate || todayISO(), 1)
  );
  const [originalPurchaseAmount, setOriginalPurchaseAmount] = useState(
    initial ? String(initial.originalPurchaseAmount) : ''
  );
  const [renewalAmount, setRenewalAmount] = useState(initial ? String(initial.renewalAmount) : '');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>(initial?.paymentMethod || 'UPI');
  const [activationDate, setActivationDate] = useState(initial?.registrationDate || todayISO());
  const [status, setStatus] = useState<string>(initial?.status || 'ACTIVE');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [idemKey] = useState(() => newIdempotencyKey('dom'));

  const handleRegDateChange = (val: string) => {
    setRegistrationDate(val);
    const match = registrationPeriod.match(/^(\d+)\s+Year/);
    if (match) setExpirationDate(addYearsToDate(val, Number(match[1])));
  };

  const handlePeriodChange = (val: string) => {
    setRegistrationPeriod(val);
    const match = val.match(/^(\d+)\s+Year/);
    if (match) setExpirationDate(addYearsToDate(registrationDate, Number(match[1])));
  };

  const handleExpDateChange = (val: string) => {
    setExpirationDate(val);
    setRegistrationPeriod(inferPeriodFromDates(registrationDate, val));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const normalizedDomain = domainName.trim().toLowerCase();
    if (!normalizedDomain) {
      setErr('Domain name is required.');
      return;
    }
    if (!initial && existingDomains.some((d) => d.domainName.trim().toLowerCase() === normalizedDomain)) {
      setErr(`Domain "${normalizedDomain}" is already registered.`);
      return;
    }
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch('/api/business-expenses/domains', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: initial?.id,
          businessId,
          domainName: normalizedDomain,
          registrar,
          accountEmail,
          registrationDate,
          expirationDate,
          registrationPeriod,
          originalPurchaseAmount: Number(originalPurchaseAmount) || 0,
          renewalAmount: Number(renewalAmount) || 0,
          paymentMethod,
          paymentDate: registrationDate,
          activationDate,
          autoRenew: false,
          status,
          idempotencyKey: initial ? undefined : idemKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save domain');
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save domain');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={initial ? 'Edit Domain' : 'Add Domain'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {err && <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Domain Name *</label>
            <input
              required
              placeholder="example.in"
              value={domainName}
              onChange={(e) => setDomainName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Registrar *</label>
            <select
              value={registrar}
              onChange={(e) => setRegistrar(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              <option value="GoDaddy">GoDaddy</option>
              <option value="Hostinger">Hostinger</option>
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Registered Account Email *</label>
          <select
            value={accountEmail}
            onChange={(e) => setAccountEmail(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          >
            <option value="lavsharma.cor@gmail.com">lavsharma.cor@gmail.com</option>
            <option value="kushsharma.cor@gmail.com">kushsharma.cor@gmail.com</option>
          </select>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Registration Date</label>
            <input
              type="date"
              required
              value={registrationDate}
              onChange={(e) => setRegistrationDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Expiration Date</label>
            <input
              type="date"
              value={expirationDate}
              onChange={(e) => setExpirationDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Period</label>
            <input
              value={registrationPeriod}
              onChange={(e) => setRegistrationPeriod(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Purchase Amount (₹)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={originalPurchaseAmount}
              onChange={(e) => setOriginalPurchaseAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Renewal Amount (₹)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={renewalAmount}
              onChange={(e) => setRenewalAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as BusinessDomainDoc['status'])}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
        </div>
        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-600">
          Auto-Renewal: Disabled
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0F172A] rounded-xl disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Domain'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function RenewDomainModal({
  businessId,
  domain,
  onClose,
  onSaved,
}: {
  businessId: ExpenseBusinessId;
  domain: BusinessDomainDoc;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [newExpirationDate, setNewExpirationDate] = useState(domain.expirationDate || '');
  const [renewalAmount, setRenewalAmount] = useState(
    String(domain.renewalAmount || domain.originalPurchaseAmount || 0)
  );
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>(domain.paymentMethod || 'UPI');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch('/api/business-expenses/domains', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          domainId: domain.id,
          businessId,
          paymentDate,
          newExpirationDate,
          renewalAmount: Number(renewalAmount) || 0,
          paymentMethod,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record renewal');
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to record renewal');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`Renew Domain — ${domain.domainName}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {err && <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Renewal Payment Date</label>
            <input
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">New Expiration Date</label>
            <input
              type="date"
              required
              value={newExpirationDate}
              onChange={(e) => setNewExpirationDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Renewal Amount (₹)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={renewalAmount}
              onChange={(e) => setRenewalAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50"
          >
            {saving ? 'Recording...' : 'Record Renewal'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function SubscriptionModal({
  businessId,
  businessLabel,
  initial,
  onClose,
  onSaved,
}: {
  businessId: ExpenseBusinessId;
  businessLabel: string;
  initial: BusinessSubscriptionDoc | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [serviceName, setServiceName] = useState(initial?.serviceName || '');
  const [provider, setProvider] = useState(initial?.provider || 'GoDaddy');
  const [accountEmail, setAccountEmail] = useState(initial?.accountEmail || '');
  const [businessEmail, setBusinessEmail] = useState(initial?.businessEmail || '');
  const [plan, setPlan] = useState(initial?.plan || '');
  const [billingCycle, setBillingCycle] = useState<'MONTHLY' | 'QUARTERLY' | 'ANNUAL'>(
    initial?.billingCycle || 'MONTHLY'
  );
  const [purchaseDate, setPurchaseDate] = useState(initial?.purchaseDate || todayISO());
  const [expirationDate, setExpirationDate] = useState(initial?.expirationDate || '');
  const [nextRenewalDate, setNextRenewalDate] = useState(initial?.nextRenewalDate || '');
  const [purchaseAmount, setPurchaseAmount] = useState(initial ? String(initial.purchaseAmount) : '');
  const [renewalAmount, setRenewalAmount] = useState(initial ? String(initial.renewalAmount) : '');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>(initial?.paymentMethod || 'UPI');
  const [autoRenew, setAutoRenew] = useState(initial?.autoRenew ?? true);
  const [status, setStatus] = useState<BusinessSubscriptionDoc['status']>(initial?.status || 'ACTIVE');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [idemKey] = useState(() => newIdempotencyKey('sub'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch('/api/business-expenses/subscriptions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: initial?.id,
          businessId,
          serviceName,
          provider,
          accountEmail,
          businessEmail,
          plan,
          billingCycle,
          purchaseDate,
          expirationDate,
          nextRenewalDate: nextRenewalDate || expirationDate,
          purchaseAmount: Number(purchaseAmount) || 0,
          renewalAmount: Number(renewalAmount || purchaseAmount) || 0,
          paymentMethod,
          paymentDate: purchaseDate,
          autoRenew,
          status,
          idempotencyKey: initial ? undefined : idemKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save subscription');
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save subscription');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={initial ? 'Edit Email Renewal' : 'Add Email Renewal (Consolidated Group)'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {err && <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Service Name *</label>
            <input
              required
              placeholder="Google Workspace, Vercel, ChatGPT"
              value={serviceName}
              onChange={(e) => setServiceName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Provider *</label>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              <option value="GoDaddy">GoDaddy</option>
              <option value="Hostinger">Hostinger</option>
            </select>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Purchasing Account Email *</label>
            <input
              type="email"
              required
              value={accountEmail}
              onChange={(e) => setAccountEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Business Email (Optional)</label>
            <input
              type="email"
              value={businessEmail}
              onChange={(e) => setBusinessEmail(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Plan</label>
            <input
              placeholder="Pro, Business"
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Cycle</label>
            <select
              value={billingCycle}
              onChange={(e) => setBillingCycle(e.target.value as 'MONTHLY' | 'QUARTERLY' | 'ANNUAL')}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {BILLING_CYCLES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹) *</label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={purchaseAmount}
              onChange={(e) => setPurchaseAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Purchase Date</label>
            <input
              type="date"
              required
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Expiration Date</label>
            <input
              type="date"
              value={expirationDate}
              onChange={(e) => setExpirationDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Next Renewal</label>
            <input
              type="date"
              value={nextRenewalDate}
              onChange={(e) => setNextRenewalDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as BusinessSubscriptionDoc['status'])}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Renewal Amount (₹)</label>
          <input
            type="number"
            step="0.01"
            min="0"
            value={renewalAmount}
            onChange={(e) => setRenewalAmount(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <label className="inline-flex items-center gap-2 text-sm text-slate-700">
          <input
            type="checkbox"
            checked={autoRenew}
            onChange={(e) => setAutoRenew(e.target.checked)}
            className="rounded border-slate-300"
          />
          Auto-renewal enabled
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0F172A] rounded-xl disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Subscription'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function RenewSubscriptionModal({
  businessId,
  subscription,
  onClose,
  onSaved,
}: {
  businessId: ExpenseBusinessId;
  subscription: BusinessSubscriptionDoc;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [paymentDate, setPaymentDate] = useState(todayISO());
  const [newExpirationDate, setNewExpirationDate] = useState(subscription.expirationDate || '');
  const [renewalAmount, setRenewalAmount] = useState(
    String(subscription.renewalAmount || subscription.purchaseAmount || 0)
  );
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>(subscription.paymentMethod || 'UPI');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch('/api/business-expenses/subscriptions', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscriptionId: subscription.id,
          businessId,
          paymentDate,
          newExpirationDate,
          renewalAmount: Number(renewalAmount) || 0,
          paymentMethod,
          notes,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to record renewal');
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to record renewal');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={`Renew Subscription — ${subscription.serviceName}`} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {err && <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg">{err}</p>}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Renewal Payment Date</label>
            <input
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">New Expiration Date</label>
            <input
              type="date"
              required
              value={newExpirationDate}
              onChange={(e) => setNewExpirationDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Amount (₹)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={renewalAmount}
              onChange={(e) => setRenewalAmount(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Notes</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl disabled:opacity-50"
          >
            {saving ? 'Recording...' : 'Record Renewal'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

function RenewalHistoryModal({
  title,
  history,
  onEditRenewal,
  onDeleteRenewal,
  onClose,
}: {
  title: string;
  history: RenewalHistoryItem[];
  onEditRenewal?: (
    item: RenewalHistoryItem,
    updates: {
      renewalAmount: number;
      paymentMethod: ExpensePaymentMethod;
      paymentDate: string;
      expirationDate: string;
      notes: string;
    }
  ) => Promise<void>;
  onDeleteRenewal?: (item: RenewalHistoryItem) => Promise<void>;
  onClose: () => void;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editAmount, setEditAmount] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editExpiry, setEditExpiry] = useState('');
  const [editMethod, setEditMethod] = useState<ExpensePaymentMethod>('UPI');
  const [editNotes, setEditNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  return (
    <ModalShell title={title} onClose={onClose}>
      {err && <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg mb-3">{err}</p>}
      {history.length === 0 ? (
        <p className="text-sm text-slate-500 py-6 text-center">No history recorded yet.</p>
      ) : (
        <div className="space-y-3 max-h-96 overflow-y-auto">
          {history.map((item) => (
            <div key={item.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase text-indigo-700">{item.type}</span>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-bold text-slate-900">{formatINR(item.amount)}</span>
                  {item.type === 'RENEWAL' && onEditRenewal && onDeleteRenewal && (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditingId(item.id);
                          setEditAmount(String(item.amount));
                          setEditDate(item.paymentDate || item.date);
                          setEditExpiry(item.expirationDate || '');
                          setEditMethod(item.paymentMethod);
                          setEditNotes(item.notes || '');
                        }}
                        className="p-1 text-slate-500 hover:text-indigo-600 rounded"
                        title="Edit Renewal"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          setErr(null);
                          try {
                            await onDeleteRenewal(item);
                          } catch (e) {
                            setErr(e instanceof Error ? e.message : 'Delete failed');
                          } finally {
                            setBusy(false);
                          }
                        }}
                        className="p-1 text-slate-500 hover:text-rose-600 rounded"
                        title="Delete Renewal"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
              <p className="text-xs text-slate-600">
                Date: {formatDDMMYYYY(item.date)} • Method: {item.paymentMethod}
                {item.expirationDate ? ` • Expiry: ${formatDDMMYYYY(item.expirationDate)}` : ''}
              </p>
              {item.notes && <p className="text-xs text-slate-500">{item.notes}</p>}
              {editingId === item.id && onEditRenewal && (
                <div className="pt-2 border-t border-slate-200 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={editAmount}
                      onChange={(e) => setEditAmount(e.target.value)}
                      className="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                      placeholder="Amount"
                    />
                    <select
                      value={editMethod}
                      onChange={(e) => setEditMethod(e.target.value as ExpensePaymentMethod)}
                      className="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="date"
                      value={editDate}
                      onChange={(e) => setEditDate(e.target.value)}
                      className="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                    <input
                      type="date"
                      value={editExpiry}
                      onChange={(e) => setEditExpiry(e.target.value)}
                      className="px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                    />
                  </div>
                  <input
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Notes"
                    className="w-full px-2 py-1 text-xs border border-slate-200 rounded-lg bg-white"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-2.5 py-1 text-xs font-semibold text-slate-600 bg-slate-200 rounded-lg"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        setErr(null);
                        try {
                          await onEditRenewal(item, {
                            renewalAmount: Number(editAmount) || 0,
                            paymentMethod: editMethod,
                            paymentDate: editDate,
                            expirationDate: editExpiry,
                            notes: editNotes,
                          });
                          setEditingId(null);
                        } catch (e) {
                          setErr(e instanceof Error ? e.message : 'Update failed');
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 text-xs font-semibold text-white bg-[#0F172A] rounded-lg"
                    >
                      Save
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
}


function MarketingModal({
  businessId,
  initial,
  onClose,
  onSaved,
}: {
  businessId: ExpenseBusinessId;
  initial: BusinessMarketingExpenseDoc | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [campaignName, setCampaignName] = useState(initial?.campaignName || '');
  const [accountEmail, setAccountEmail] = useState(initial?.accountEmail || '');
  const [paymentDate, setPaymentDate] = useState(initial?.paymentDate || todayISO());
  const [amountPaid, setAmountPaid] = useState(initial ? String(initial.amountPaid) : '');
  const [paymentMethod, setPaymentMethod] = useState<ExpensePaymentMethod>(initial?.paymentMethod || 'UPI');
  const [transactionReference, setTransactionReference] = useState(initial?.transactionReference || '');
  const [notes, setNotes] = useState(initial?.notes || '');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [idemKey] = useState(() => newIdempotencyKey('mkt'));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr(null);
    try {
      const res = await fetch('/api/business-expenses/marketing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: initial?.id,
          businessId,
          campaignName,
          accountEmail,
          paymentDate,
          amountPaid: Number(amountPaid) || 0,
          paymentMethod,
          transactionReference,
          notes,
          idempotencyKey: initial ? undefined : idemKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save marketing expense');
      await onSaved();
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Failed to save marketing expense');
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title={initial ? 'Edit Marketing Expense' : 'Add Marketing Expense'} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-3">
        {err && <p className="text-xs text-rose-600 bg-rose-50 p-2 rounded-lg">{err}</p>}
        <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-semibold text-slate-600">
          Platform: Google Ads
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Campaign Name *</label>
          <input
            required
            placeholder="Chittorgarh Fort Tour Search Ads"
            value={campaignName}
            onChange={(e) => setCampaignName(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Google Ads Account Email *</label>
          <input
            type="email"
            required
            value={accountEmail}
            onChange={(e) => setAccountEmail(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Date *</label>
            <input
              type="date"
              required
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Amount Paid (₹) *</label>
            <input
              type="number"
              step="0.01"
              min="0"
              required
              value={amountPaid}
              onChange={(e) => setAmountPaid(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Payment Method</label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ExpensePaymentMethod)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-600 mb-1">Transaction Reference (Optional)</label>
            <input
              value={transactionReference}
              onChange={(e) => setTransactionReference(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1">Notes (Optional)</label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-200 rounded-xl"
          />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-700 bg-slate-100 rounded-xl"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 text-sm font-semibold text-white bg-[#0F172A] rounded-xl disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Marketing Expense'}
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
