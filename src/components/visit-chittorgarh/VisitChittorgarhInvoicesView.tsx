'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  Ban,
  CheckCircle2,
  Edit2,
  Eye,
  FilePlus2,
  RefreshCw,
  Search,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatDateDDMMYYYY, formatINR } from '@/lib/billing/gstEngine';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';
import type {
  VisitChittorgarhInvoice,
  VisitChittorgarhPaymentDoc,
  VisitChittorgarhStayDoc,
  VisitChittorgarhSupplierPaymentDoc,
  VisitChittorgarhSupplierPaymentDraft,
  VisitInvoiceStatus,
  VisitPaymentMethod,
} from '@/lib/visit-chittorgarh/types';
import { CursorPaginationBar } from './CursorPaginationBar';
import { PendingPaymentCollectionModal } from './PendingPaymentCollectionModal';
import {
  PermanentDeleteModal,
  type PermanentDeleteMode,
} from './PermanentDeleteModal';
import { VisitChittorgarhPreviewModal } from './VisitChittorgarhPreviewModal';

type RegisterTab = 'invoices' | 'stays' | 'payments' | 'supplier_payments';

interface VisitChittorgarhInvoicesViewProps {
  onCreateNew: () => void;
  onEditInvoice: (invoice: VisitChittorgarhInvoice) => void;
}

export function VisitChittorgarhInvoicesView({
  onCreateNew,
  onEditInvoice,
}: VisitChittorgarhInvoicesViewProps) {
  const [activeRegister, setActiveRegister] = useState<RegisterTab>('invoices');

  // Cursor pagination state
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(25);
  const [cursorHistory, setCursorHistory] = useState<(string | null)[]>([null]);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);

  const [invoices, setInvoices] = useState<VisitChittorgarhInvoice[]>([]);
  const [ledgerRows, setLedgerRows] = useState<unknown[]>([]);
  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | VisitInvoiceStatus>('ALL');

  const [previewInvoice, setPreviewInvoice] = useState<VisitChittorgarhInvoice | null>(null);

  // Payment Modal state
  const [paymentModalInv, setPaymentModalInv] = useState<VisitChittorgarhInvoice | null>(null);
  const [paymentAmount, setPaymentAmount] = useState<number | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<VisitPaymentMethod>('UPI');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentRef, setPaymentRef] = useState('');
  const [paymentRemarks, setPaymentRemarks] = useState('');
  const [supplierRows, setSupplierRows] = useState<VisitChittorgarhSupplierPaymentDraft[]>([]);
  const [serviceCompleted, setServiceCompleted] = useState(true);
  const [paymentModalError, setPaymentModalError] = useState('');
  const [savingPayment, setSavingPayment] = useState(false);

  // Cancel Modal state
  const [cancelTarget, setCancelTarget] = useState<VisitChittorgarhInvoice | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Reusable Pending Customer Payment Modal state
  const [collectPendingInv, setCollectPendingInv] = useState<VisitChittorgarhInvoice | null>(null);

  // Permanent Deletion Modal state
  const [deleteTarget, setDeleteTarget] = useState<PermanentDeleteMode | null>(null);
  const [successNotice, setSuccessNotice] = useState('');

  const tableBodyRef = useRef<HTMLDivElement>(null);

  // Debounce search and reset cursor cleanly
  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCursorHistory([null]);
      setCurrentCursor(null);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const fetchActiveRegisterPage = useCallback(
    async (cursorToLoad: string | null) => {
      setLoading(true);
      setDbError('');
      try {
        if (activeRegister === 'invoices') {
          const params = new URLSearchParams({
            pageSize: String(pageSize),
            status: statusFilter,
          });
          if (cursorToLoad) params.set('cursor', cursorToLoad);
          if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());

          const res = await fetch(`/api/visit-chittorgarh/invoices?${params.toString()}`);
          const data = (await res.json().catch(() => null)) as {
            invoices?: VisitChittorgarhInvoice[];
            nextCursor?: string | null;
            hasMore?: boolean;
            totalCount?: number;
            error?: string;
          } | null;

          if (res.ok && data) {
            setInvoices(data.invoices || []);
            setNextCursor(data.nextCursor || null);
            setHasMore(Boolean(data.hasMore));
            setTotalCount(data.totalCount ?? (data.invoices?.length || 0));
          } else {
            setDbError(data?.error || 'Failed to retrieve invoices from database.');
          }
        } else {
          const params = new URLSearchParams({
            register: activeRegister,
            pageSize: String(pageSize),
          });
          if (cursorToLoad) params.set('cursor', cursorToLoad);

          const res = await fetch(`/api/visit-chittorgarh/ledger?${params.toString()}`);
          const data = (await res.json().catch(() => null)) as {
            items?: unknown[];
            nextCursor?: string | null;
            hasMore?: boolean;
            totalCount?: number;
            error?: string;
          } | null;

          if (res.ok && data) {
            setLedgerRows(data.items || []);
            setNextCursor(data.nextCursor || null);
            setHasMore(Boolean(data.hasMore));
            setTotalCount(data.totalCount ?? (data.items?.length || 0));
          } else {
            setDbError(data?.error || 'Failed to retrieve ledger records.');
          }
        }
      } catch {
        setDbError('Network error while loading database register.');
      } finally {
        setLoading(false);
      }
    },
    [activeRegister, pageSize, statusFilter, debouncedSearch]
  );

  useEffect(() => {
    void fetchActiveRegisterPage(currentCursor);
  }, [fetchActiveRegisterPage, currentCursor]);

  useEffect(() => {
    if (loading || !tableBodyRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (tableBodyRef.current) {
        gsap.fromTo(
          tableBodyRef.current,
          { opacity: 0.65 },
          { opacity: 1, duration: 0.2, ease: 'power2.out' }
        );
      }
    }, tableBodyRef);
    return () => ctx.revert();
  }, [loading, invoices, ledgerRows]);

  const handleRegisterSwitch = (tab: RegisterTab) => {
    setActiveRegister(tab);
    setCursorHistory([null]);
    setCurrentCursor(null);
  };

  const handleNextPage = () => {
    if (!hasMore || !nextCursor) return;
    setCursorHistory((prev) => [...prev, nextCursor]);
    setCurrentCursor(nextCursor);
  };

  const handlePreviousPage = () => {
    if (cursorHistory.length <= 1) return;
    const trimmed = cursorHistory.slice(0, -1);
    const prevCursor = trimmed[trimmed.length - 1] ?? null;
    setCursorHistory(trimmed);
    setCurrentCursor(prevCursor);
  };

  const handlePageSizeChange = (nextSize: 10 | 25 | 50) => {
    setPageSize(nextSize);
    setCursorHistory([null]);
    setCurrentCursor(null);
  };

  const openPaymentModal = (inv: VisitChittorgarhInvoice) => {
    setPaymentModalInv(inv);
    setPaymentModalError('');
    setPaymentAmount(inv.amountReceived);
    setPaymentMethod(inv.customerPayment.method);
    setPaymentDate(inv.customerPayment.paymentDate || new Date().toISOString().slice(0, 10));
    setPaymentRef(inv.customerPayment.upiReference || '');
    setPaymentRemarks(inv.customerPayment.remarks || '');
    setSupplierRows(inv.internalFinancials.supplierPayments || []);
    setServiceCompleted(inv.serviceCompleted);
  };

  const handleSavePayments = async () => {
    if (!paymentModalInv) return;
    setPaymentModalError('');
    if (paymentAmount === null || paymentAmount === undefined || !Number.isFinite(paymentAmount) || paymentAmount < 0) {
      setPaymentModalError('Enter a valid customer amount received (type 0 explicitly if unpaid).');
      return;
    }
    const amtPaise = toPaise(paymentAmount);
    const totalPaise = toPaise(paymentModalInv.finalCustomerBilling);
    if (amtPaise > totalPaise) {
      setPaymentModalError(
        `Customer payment cannot exceed total invoice billing of ${formatINR(paymentModalInv.finalCustomerBilling)}.`
      );
      return;
    }
    if (supplierRows.some((r) => r.amountPaid === null || r.amountPaid === undefined || r.amountPaid < 0)) {
      setPaymentModalError('Enter a valid paid amount for every supplier row (type 0 explicitly if unpaid).');
      return;
    }

    const normalizedCustAmount = fromPaise(amtPaise);
    const normalizedSupplierRows = supplierRows.map((r) => ({
      ...r,
      amountPaid: fromPaise(Math.max(0, toPaise(r.amountPaid ?? 0))),
    }));

    setSavingPayment(true);
    try {
      const resCust = await fetch('/api/visit-chittorgarh/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'customer',
          invoiceId: paymentModalInv.id,
          amountReceived: normalizedCustAmount,
          method: paymentMethod,
          paymentStage:
            amtPaise <= 0
              ? 'PAYMENT_NOT_RECEIVED'
              : amtPaise >= totalPaise
              ? 'FULL_PAYMENT_RECEIVED'
              : 'ADVANCE_RECEIVED',
          paymentDate,
          upiReference: paymentRef,
          remarks: paymentRemarks,
        }),
      });
      if (!resCust.ok) throw new Error('Failed to save customer payment');

      const resSup = await fetch('/api/visit-chittorgarh/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'supplier',
          invoiceId: paymentModalInv.id,
          serviceCompleted,
          supplierPayments: normalizedSupplierRows,
        }),
      });
      if (!resSup.ok) throw new Error('Failed to save supplier settlement');

      setPaymentModalInv(null);
      await fetchActiveRegisterPage(currentCursor);
    } catch (err) {
      setPaymentModalError(err instanceof Error ? err.message : 'Failed to save payments.');
    } finally {
      setSavingPayment(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || !cancelReason.trim()) return;
    setCancelling(true);
    try {
      const res = await fetch('/api/visit-chittorgarh/invoices', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: cancelTarget.id, reason: cancelReason.trim() }),
      });
      if (res.ok) {
        setCancelTarget(null);
        setCancelReason('');
        await fetchActiveRegisterPage(currentCursor);
      }
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900">
            Visit Chittorgarh — Invoices, Stays &amp; Financial Registers
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Cursor-paginated records with on-demand hotel stay, payment, and supplier payout registers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchActiveRegisterPage(currentCursor)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onCreateNew}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-xs"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            New Invoice
          </button>
        </div>
      </div>

      {/* Lazy-Loaded Register Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'invoices', label: 'Tourism Invoices' },
            { id: 'stays', label: 'Hotel Stays' },
            { id: 'payments', label: 'Customer Payments' },
            { id: 'supplier_payments', label: 'Supplier Payouts' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => handleRegisterSwitch(t.id)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
              activeRegister === t.id
                ? 'bg-blue-600 border-blue-600 text-white shadow-2xs'
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {successNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-900 font-semibold flex items-center justify-between gap-2"
        >
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {successNotice}
          </span>
          <button
            type="button"
            onClick={() => setSuccessNotice('')}
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {dbError && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 font-medium"
        >
          <strong>Database Error:</strong> {dbError}
        </div>
      )}

      {/* Search & Status Filters (Invoices Register) */}
      {activeRegister === 'invoices' && (
        <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search invoice #, customer name, mobile, or destination..."
              className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {(['ALL', 'PAID', 'PARTIAL', 'UNPAID', 'CANCELLED'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st);
                  setCursorHistory([null]);
                  setCurrentCursor(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                  statusFilter === st
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Active Register Table */}
      <div
        ref={tableBodyRef}
        className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs"
      >
        {loading && (activeRegister === 'invoices' ? invoices.length === 0 : ledgerRows.length === 0) ? (
          <div className="p-10 text-center text-xs text-slate-500">Loading records...</div>
        ) : activeRegister === 'invoices' ? (
          invoices.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-700">No tourism invoices found</p>
              <p className="text-xs text-slate-500">
                Create your first Visit Chittorgarh invoice using the 6-step Tourism Billing Wizard.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Customer &amp; Tour</th>
                    <th className="py-3 px-4 text-right">Customer Bill</th>
                    <th className="py-3 px-4 text-right">Received / Bal</th>
                    <th className="py-3 px-4 text-right">Net Business Profit</th>
                    <th className="py-3 px-4 text-right">Sawariya Ji Contrib.</th>
                    <th className="py-3 px-4 text-center">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {invoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4 align-top">
                        <div className="font-mono font-bold text-slate-900">{inv.invoiceNumber}</div>
                        <div className="text-[11px] text-slate-500">
                          {formatDateDDMMYYYY(inv.issueDate)}
                        </div>
                      </td>
                      <td className="py-3 px-4 align-top">
                        <div className="font-bold text-slate-900">{inv.customerSnapshot.fullName}</div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {inv.customerSnapshot.dialCode} {inv.customerSnapshot.mobileNumber}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[210px]">
                          {inv.tourDetails.destination}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-900 align-top">
                        {formatINR(inv.finalCustomerBilling)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono align-top">
                        <div className="text-emerald-700 font-bold">
                          {formatINR(inv.amountReceived)}
                        </div>
                        <div className="text-[11px] text-amber-700">
                          Bal: {formatINR(inv.balanceDue)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-slate-800 align-top">
                        {(() => {
                          const f = inv.internalFinancials;
                          if (inv.status === 'CANCELLED') {
                            return <span className="text-slate-400">{formatINR(0)}</span>;
                          }
                          const agreedProfit =
                            f.expectedProfit !== null
                              ? f.expectedProfit
                              : !f.hasUnknownSupplierCost
                              ? fromPaise(
                                  toPaise(inv.finalCustomerBilling) -
                                    toPaise(f.totalAttributableExpenses)
                                )
                              : null;
                          if (agreedProfit === null) {
                            return (
                              <span className="text-[11px] font-sans font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                                Supplier Cost Missing
                              </span>
                            );
                          }
                          return (
                            <div>
                              <div
                                className={
                                  agreedProfit >= 0 ? 'text-emerald-700' : 'text-red-700'
                                }
                              >
                                {formatINR(agreedProfit)}
                              </div>
                              {inv.balanceDue > 0 && (
                                <div className="text-[10px] font-sans text-amber-700 font-semibold">
                                  Due: {formatINR(inv.balanceDue)}
                                </div>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-bold text-amber-700 align-top">
                        {(() => {
                          const f = inv.internalFinancials;
                          if (inv.status === 'CANCELLED') {
                            return <span className="text-slate-400">{formatINR(0)}</span>;
                          }
                          const rate =
                            inv.partnershipPreview?.appliedContributionRate ??
                            f.sawariyaJiContributionRate ??
                            5;
                          const agreedProfit =
                            f.expectedProfit !== null
                              ? f.expectedProfit
                              : !f.hasUnknownSupplierCost
                              ? fromPaise(
                                  toPaise(inv.finalCustomerBilling) -
                                    toPaise(f.totalAttributableExpenses)
                                )
                              : null;
                          const contribAmt =
                            f.sawariyaJiContribution !== null
                              ? f.sawariyaJiContribution
                              : agreedProfit !== null
                              ? agreedProfit > 0
                                ? fromPaise(
                                    Math.round((toPaise(agreedProfit) * Math.round(rate * 100)) / 10_000)
                                  )
                                : 0
                              : null;
                          if (contribAmt === null) {
                            return (
                              <span className="text-[11px] font-sans font-semibold text-amber-800">
                                Pending Cost
                              </span>
                            );
                          }
                          return (
                            <div>
                              <div>{formatINR(contribAmt)}</div>
                              <div className="text-[10px] font-sans text-slate-500">
                                Rate: {rate}% • {inv.partnershipPreview?.contributionStatus === 'PAID' ? 'Paid' : 'Unpaid'}
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-4 text-center align-top">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            inv.status === 'PAID'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : inv.status === 'PARTIAL'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : inv.status === 'CANCELLED'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right align-top">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewInvoice(inv)}
                            title="Preview / Download PDF"
                            className="p-1.5 rounded-lg border border-slate-200 hover:bg-blue-50 text-blue-600"
                          >
                            <Eye className="w-3.5 h-3.5" />
                          </button>
                          {inv.status !== 'CANCELLED' && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  if (inv.balanceDue > 0) {
                                    setCollectPendingInv(inv);
                                  } else {
                                    openPaymentModal(inv);
                                  }
                                }}
                                title={
                                  inv.balanceDue > 0
                                    ? 'Receive Pending Customer Payment / Payouts'
                                    : 'Update Supplier Payouts'
                                }
                                className="p-1.5 rounded-lg border border-slate-200 hover:bg-emerald-50 text-emerald-700"
                              >
                                <Wallet className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onEditInvoice(inv)}
                                title="Edit / Reauthorize Invoice"
                                className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-700"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setCancelTarget(inv)}
                                title="Cancel Invoice"
                                className="p-1.5 rounded-lg border border-slate-200 hover:bg-amber-50 text-amber-700"
                              >
                                <Ban className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteTarget({
                                kind: 'invoice',
                                invoiceId: inv.id,
                                invoiceNumber: inv.invoiceNumber,
                                customerName: inv.customerSnapshot.fullName,
                                invoiceAmount: inv.finalCustomerBilling,
                                amountReceived: inv.amountReceived,
                                outstandingBalance: inv.balanceDue,
                              })
                            }
                            title="Delete Invoice Permanently"
                            aria-label="Delete Invoice Permanently"
                            className="p-1.5 rounded-lg border border-red-200 hover:bg-red-50 text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : ledgerRows.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No {activeRegister.replace('_', ' ')} records found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            {activeRegister === 'stays' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                    <th className="py-3 px-4">Invoice</th>
                    <th className="py-3 px-4">Hotel &amp; Room</th>
                    <th className="py-3 px-4">Customer</th>
                    <th className="py-3 px-4">Check-In / Out</th>
                    <th className="py-3 px-4 text-right">Customer Charge</th>
                    <th className="py-3 px-4 text-right">Hotel Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(ledgerRows as VisitChittorgarhStayDoc[]).map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-4 font-mono font-bold">{s.invoiceNumber}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{s.hotelName}</div>
                        <div className="text-[11px] text-slate-500">{s.roomCategory || 'Standard Room'}</div>
                      </td>
                      <td className="py-2.5 px-4">{s.customerName}</td>
                      <td className="py-2.5 px-4 font-mono text-[11px]">
                        {s.checkInDate || '—'} → {s.checkOutDate || '—'} ({s.numberOfNights ?? '—'} nights)
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold">
                        {formatINR(s.customerCharge)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono">
                        {s.agreedSupplierCost === null ? 'Pending' : formatINR(s.agreedSupplierCost)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeRegister === 'payments' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                    <th className="py-3 px-4">Invoice</th>
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-4">Method / Stage</th>
                    <th className="py-3 px-4">Reference</th>
                    <th className="py-3 px-4 text-right">Amount Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(ledgerRows as VisitChittorgarhPaymentDoc[]).map((p) => (
                    <tr key={p.id}>
                      <td className="py-2.5 px-4 font-mono font-bold">{p.invoiceNumber}</td>
                      <td className="py-2.5 px-4">{formatDateDDMMYYYY(p.paymentDate)}</td>
                      <td className="py-2.5 px-4">
                        <span>{p.method} • {p.paymentStage.replace(/_/g, ' ')}</span>
                        {(p.status === 'REFUNDED' || p.status === 'CANCELLED') && (
                          <span className="ml-2 inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-50 text-red-700 border border-red-200">
                            {p.status}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{p.upiReference || '—'}</td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono font-bold ${
                          p.status === 'REFUNDED' || p.status === 'CANCELLED'
                            ? 'text-slate-400 line-through'
                            : 'text-emerald-700'
                        }`}
                      >
                        {formatINR(p.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

            {activeRegister === 'supplier_payments' && (
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-600">
                    <th className="py-3 px-4">Service</th>
                    <th className="py-3 px-4">Provider</th>
                    <th className="py-3 px-4">Method</th>
                    <th className="py-3 px-4 text-right">Agreed Cost</th>
                    <th className="py-3 px-4 text-right">Amount Paid</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(ledgerRows as VisitChittorgarhSupplierPaymentDoc[]).map((sp) => (
                    <tr key={sp.id}>
                      <td className="py-2.5 px-4 font-semibold">{sp.serviceName}</td>
                      <td className="py-2.5 px-4">{sp.supplierName || '—'}</td>
                      <td className="py-2.5 px-4">{sp.method}</td>
                      <td className="py-2.5 px-4 text-right font-mono">{formatINR(sp.agreedCost)}</td>
                      <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700">
                        {formatINR(sp.amountPaid)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}

          </div>
        )}

        <CursorPaginationBar
          currentPage={cursorHistory.length}
          pageSize={pageSize}
          hasMore={hasMore}
          hasPrevious={cursorHistory.length > 1}
          totalCount={totalCount}
          itemCountOnPage={activeRegister === 'invoices' ? invoices.length : ledgerRows.length}
          loading={loading}
          onPageSizeChange={handlePageSizeChange}
          onPreviousPage={handlePreviousPage}
          onNextPage={handleNextPage}
        />
      </div>

      {/* Preview / PDF Modal */}
      <VisitChittorgarhPreviewModal
        invoice={previewInvoice}
        onClose={() => setPreviewInvoice(null)}
      />

      {/* Payment & Supplier Settlement Modal */}
      {paymentModalInv && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Update Payments — {paymentModalInv.invoiceNumber}
                </h4>
                <p className="text-xs text-slate-500">
                  {paymentModalInv.customerSnapshot.fullName} • Total Bill{' '}
                  {formatINR(paymentModalInv.finalCustomerBilling)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPaymentModalInv(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Customer Amount Received (₹)
                </label>
                <NumericInput
                  mode="decimal"
                  value={paymentAmount}
                  onChangeValue={(next) => {
                    setPaymentModalError('');
                    setPaymentAmount(next);
                  }}
                  placeholder="Enter amount (₹)"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as VisitPaymentMethod)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                >
                  <option value="UPI">UPI</option>
                  <option value="Cash">Cash</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Payment Date</label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">UTR / Receipt Ref</label>
                <input
                  type="text"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
            </div>

            {supplierRows.length > 0 && (
              <div className="bg-amber-50/50 border border-amber-200 rounded-xl p-3 space-y-2.5 text-xs">
                <div className="font-bold text-amber-900">Supplier Settlement Status (Internal)</div>
                {supplierRows.map((row, idx) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center bg-white p-2.5 rounded-lg border border-amber-200/80"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">{row.serviceName}</div>
                      <div className="text-[11px] text-slate-500">
                        Agreed: {formatINR(row.agreedCost)}
                      </div>
                    </div>
                    <NumericInput
                      mode="decimal"
                      value={row.amountPaid}
                      onChangeValue={(next) => {
                        setPaymentModalError('');
                        const copy = [...supplierRows];
                        copy[idx] = { ...copy[idx], amountPaid: next };
                        setSupplierRows(copy);
                      }}
                      placeholder="Amount Paid"
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                    />
                    <select
                      value={row.method}
                      onChange={(e) => {
                        const copy = [...supplierRows];
                        copy[idx] = {
                          ...copy[idx],
                          method: e.target.value as VisitPaymentMethod,
                        };
                        setSupplierRows(copy);
                      }}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 bg-white"
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                    </select>
                  </div>
                ))}
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 pt-1">
                  <input
                    type="checkbox"
                    checked={serviceCompleted}
                    onChange={(e) => setServiceCompleted(e.target.checked)}
                  />
                  Services delivered &amp; supplier costs finalized
                </label>
              </div>
            )}

            {paymentModalError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 font-medium">
                {paymentModalError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPaymentModalInv(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={savingPayment}
                onClick={handleSavePayments}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {savingPayment ? 'Saving...' : 'Save Payment Update'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Invoice Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-md p-5 space-y-4 shadow-2xl">
            <h4 className="text-sm font-bold text-slate-900">
              Cancel Invoice {cancelTarget.invoiceNumber}
            </h4>
            <p className="text-xs text-slate-600">
              Invoice numbers are never reused. Enter a cancellation reason for record keeping.
            </p>
            <textarea
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancelling this invoice..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setCancelTarget(null);
                  setCancelReason('');
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Keep Invoice
              </button>
              <button
                type="button"
                disabled={cancelling || cancelReason.trim().length < 3}
                onClick={handleConfirmCancel}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reusable Pending Customer Payment Modal */}
      <PendingPaymentCollectionModal
        invoice={collectPendingInv}
        onClose={() => setCollectPendingInv(null)}
        onSettled={async () => {
          setSuccessNotice('Pending customer payment collected and invoice updated.');
          await fetchActiveRegisterPage(currentCursor);
        }}
        onOpenSupplierPayouts={(targetInv) => {
          setCollectPendingInv(null);
          openPaymentModal(targetInv);
        }}
      />

      {/* Permanent Invoice Deletion Confirmation Modal */}
      <PermanentDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={async (msg) => {
          setSuccessNotice(msg);
          if (invoices.length <= 1 && cursorHistory.length > 1) {
            const trimmed = cursorHistory.slice(0, -1);
            const fallbackCursor = trimmed[trimmed.length - 1] ?? null;
            setCursorHistory(trimmed);
            setCurrentCursor(fallbackCursor);
            await fetchActiveRegisterPage(fallbackCursor);
          } else {
            await fetchActiveRegisterPage(currentCursor);
          }
        }}
      />
    </div>
  );
}
