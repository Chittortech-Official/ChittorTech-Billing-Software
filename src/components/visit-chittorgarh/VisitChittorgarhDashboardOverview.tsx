'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  FilePlus2,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Users,
} from 'lucide-react';
import { formatDateDDMMYYYY, formatINR } from '@/lib/billing/gstEngine';
import type { BusinessExpenseSummary } from '@/lib/business-expenses/types';
import type { VisitChittorgarhDashboardSummary } from '@/lib/visit-chittorgarh/summaryService';
import type { VisitChittorgarhInvoice } from '@/lib/visit-chittorgarh/types';
import type { DashboardTab } from '@/types';
import { VisitChittorgarhPreviewModal } from './VisitChittorgarhPreviewModal';

interface VisitChittorgarhDashboardOverviewProps {
  onNavigateTab: (tab: DashboardTab) => void;
  onCreateNewInvoice: () => void;
}

interface DashboardSummaryWithConsolidated extends VisitChittorgarhDashboardSummary {
  consolidated?: {
    miscellaneousCount: number;
    miscellaneousNetIncome: number;
    consolidatedReceipts: number;
    netBusinessProfit: number;
    sawariyaJiContribution: number;
    contributionPaid: number;
    pendingContribution: number;
    remainingBusinessProfit: number;
  };
}

export function VisitChittorgarhDashboardOverview({
  onNavigateTab,
  onCreateNewInvoice,
}: VisitChittorgarhDashboardOverviewProps) {
  const [summary, setSummary] = useState<DashboardSummaryWithConsolidated | null>(null);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState('');
  const [previewInvoice, setPreviewInvoice] = useState<VisitChittorgarhInvoice | null>(null);
  const [expenseSummary, setExpenseSummary] = useState<BusinessExpenseSummary | null>(null);

  const loadSummary = useCallback(async (forceRefresh = false) => {
    setLoading(true);
    setDbError('');
    try {
      const res = await fetch(
        `/api/visit-chittorgarh/summary${forceRefresh ? '?refresh=true' : ''}`,
        { cache: 'no-store' }
      );
      const data = (await res.json().catch(() => null)) as
        | (VisitChittorgarhDashboardSummary & { error?: string })
        | null;
      if (res.ok && data) {
        setSummary(data);
      } else {
        setDbError(data?.error || 'Unable to connect to database.');
      }
    } catch {
      setDbError('Network error while contacting database service.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary(true);
    fetch('/api/business-expenses?summary=true', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.summary) setExpenseSummary(data.summary);
      })
      .catch(() => undefined);
  }, [loadSummary]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      {dbError && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 font-medium"
        >
          <strong>Database Connection Error:</strong> {dbError}
        </div>
      )}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-2xs flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full bg-blue-50 border border-blue-200 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-blue-700">
            Group Entity under ChittorTech • https://visitchittorgarh.in
          </div>
          <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 mt-1.5">
            Visit Chittorgarh Tourism Billing Workspace
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5 flex flex-wrap items-center gap-2">
            <span>Dedicated 6-step tourism invoicing, UPI/Cash collections &amp; confidential net profit register.</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadSummary(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onCreateNewInvoice}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-5 py-2.5 text-xs font-bold text-white shadow-sm"
          >
            <FilePlus2 className="w-4 h-4" />
            Issue New Tourism Invoice
          </button>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Customer Billing (Active)"
          value={formatINR(summary?.totalCustomerBilling || 0)}
          subtitle={`${summary?.activeInvoices || 0} active invoice(s) • ${summary?.totalCustomers || 0} customer(s)`}
          accent="slate"
        />
        <KpiCard
          title="Customer Amount Received"
          value={formatINR(summary?.totalAmountReceived || 0)}
          subtitle={`Outstanding Receivables: ${formatINR(summary?.outstandingReceivables || 0)}`}
          accent="emerald"
        />
        <KpiCard
          title="Net Business Profit"
          value={formatINR(
            summary?.consolidated?.netBusinessProfit ?? summary?.totalExpectedProfit ?? 0
          )}
          subtitle={
            summary?.consolidated && summary.consolidated.miscellaneousNetIncome > 0
              ? `Tourism: ${formatINR(summary.totalExpectedProfit)} + Misc: ${formatINR(summary.consolidated.miscellaneousNetIncome)} • Rem: ${formatINR(summary.consolidated.remainingBusinessProfit)}`
              : `Cash Collected Profit: ${formatINR(summary?.totalRealizedProfit || 0)} • Remaining: ${formatINR(summary?.totalRemainingBusinessProfit || 0)}`
          }
          accent="blue"
          icon={<TrendingUp className="w-4 h-4 text-blue-600" />}
        />
        <KpiCard
          title="Sawariya Ji Contribution"
          value={formatINR(
            summary?.consolidated?.sawariyaJiContribution ?? summary?.totalSawariyaJiContribution ?? 0
          )}
          subtitle={
            summary?.consolidated
              ? `Paid: ${formatINR(summary.consolidated.contributionPaid)} • Pending: ${formatINR(summary.consolidated.pendingContribution)}`
              : '5% Standard & Authorized Exceptions'
          }
          accent="amber"
          icon={<Sparkles className="w-4 h-4 text-amber-600" />}
        />
      </div>

      {/* Expense, Liability & Provisional Clarity Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 block">
            Confirmed Expenses
          </span>
          <span className="text-sm font-extrabold font-mono text-slate-900 mt-0.5 block">
            {formatINR(summary?.totalConfirmedExpenses || 0)}
          </span>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 block">
            Estimated Expenses
          </span>
          <span className="text-sm font-extrabold font-mono text-amber-800 mt-0.5 block">
            {formatINR(summary?.totalEstimatedExpenses || 0)}
          </span>
        </div>
        <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-3">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 block">
            Pending Supplier Payables
          </span>
          <span className="text-sm font-extrabold font-mono text-rose-700 mt-0.5 block">
            {formatINR(summary?.pendingSupplierBalance || 0)}
          </span>
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50/60 px-4 py-3">
          <span className="text-[10.5px] font-bold uppercase tracking-wider text-amber-900 block">
            Missing Supplier Cost
          </span>
          <span className="text-sm font-extrabold font-mono text-amber-950 mt-0.5 block">
            {summary?.provisionalInvoicesCount || 0} invoice(s) ({formatINR(summary?.provisionalBilling || 0)})
          </span>
        </div>
      </div>

      {/* Recent Invoices + Quick Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Recent Visit Chittorgarh Invoices</h3>
            <button
              type="button"
              onClick={() => onNavigateTab('invoices')}
              className="text-xs font-bold text-blue-600 hover:underline"
            >
              Open Full Register →
            </button>
          </div>

          {!summary || summary.recentInvoices.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No Visit Chittorgarh invoices recorded yet. Click <strong>Issue New Tourism Invoice</strong> to begin.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {summary.recentInvoices.slice(0, 5).map((inv) => (
                <div
                  key={inv.id}
                  onClick={() => setPreviewInvoice(inv)}
                  className="py-2.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-50 px-2 rounded-lg"
                >
                  <div>
                    <div className="text-xs font-bold text-slate-900">
                      <span className="font-mono">{inv.invoiceNumber}</span> •{' '}
                      {inv.customerSnapshot.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {formatDateDDMMYYYY(inv.tourDetails.visitDate)} • {inv.tourDetails.destination}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-mono font-bold text-slate-900">
                      {formatINR(inv.finalCustomerBilling)}
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-700">
                      Recd: {formatINR(inv.amountReceived)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Quick Actions</h3>
          <div className="grid grid-cols-1 gap-2.5 text-xs">
            <button
              type="button"
              onClick={onCreateNewInvoice}
              className="rounded-xl border border-blue-200 bg-blue-50 px-3.5 py-2.5 font-bold text-blue-800 hover:bg-blue-100 text-left flex items-center gap-2"
            >
              <FilePlus2 className="w-4 h-4" />
              New 6-Step Tourism Invoice
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('invoices')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-bold text-slate-700 hover:bg-slate-100 text-left"
            >
              Manage Invoices &amp; Supplier Payouts
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('customers')}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 font-bold text-slate-700 hover:bg-slate-100 text-left flex items-center gap-2"
            >
              <Users className="w-4 h-4" />
              Tourist &amp; Customer Directory
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('partnership')}
              className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 font-bold text-amber-900 hover:bg-amber-100 text-left flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4 text-amber-700" />
              Shri Sawariya Ji Partnership
            </button>
          </div>
        </div>
      </div>

      {/* Separate Business Expenses Summary */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-2xs space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Business Expenses Summary</h3>
            <p className="text-xs text-slate-500">
              Independent operational expenses, domains &amp; email renewals
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('expenses')}
            className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
          >
            Open Expenses →
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Total Group Business Expenses</p>
            <p className="text-lg font-bold text-slate-900 mt-1">
              {formatINR(expenseSummary?.totalExpenditure || 0)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Current Month Expenses</p>
            <p className="text-lg font-bold text-slate-900 mt-1">
              {formatINR(expenseSummary?.currentMonthExpenses || 0)}
            </p>
          </div>
          <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
            <p className="text-[11px] font-semibold uppercase text-slate-500">Upcoming Renewals</p>
            <p className="text-lg font-bold text-amber-700 mt-1">
              {expenseSummary?.upcomingRenewalsCount || 0}
            </p>
          </div>
        </div>
      </div>

      <VisitChittorgarhPreviewModal
        invoice={previewInvoice}
        onClose={() => setPreviewInvoice(null)}
      />
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  accent,
  icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  accent: 'slate' | 'emerald' | 'blue' | 'amber';
  icon?: React.ReactNode;
}) {
  const valColor = {
    slate: 'text-slate-900',
    emerald: 'text-emerald-700',
    blue: 'text-blue-700',
    amber: 'text-amber-700',
  }[accent];

  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-2xs">
      <div className="flex items-center justify-between">
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{title}</p>
        {icon}
      </div>
      <div className={`text-2xl font-extrabold font-mono mt-1.5 ${valColor}`}>{value}</div>
      <p className="text-[11px] text-slate-500 mt-1">{subtitle}</p>
    </div>
  );
}

