'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Globe2,
  History,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatDateDDMMYYYY, formatINR } from '@/lib/billing/gstEngine';
import { COUNTRY_DIAL_OPTIONS } from '@/lib/visit-chittorgarh/serviceCatalog';
import type { VisitChittorgarhCustomer, VisitChittorgarhInvoice } from '@/lib/visit-chittorgarh/types';
import { CursorPaginationBar } from './CursorPaginationBar';
import { PendingPaymentCollectionModal } from './PendingPaymentCollectionModal';
import {
  PermanentDeleteModal,
  type PermanentDeleteMode,
} from './PermanentDeleteModal';

export function VisitChittorgarhCustomersView() {
  const [customers, setCustomers] = useState<VisitChittorgarhCustomer[]>([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [pageSize, setPageSize] = useState<10 | 25 | 50>(25);
  const [cursorHistory, setCursorHistory] = useState<(string | null)[]>([null]);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState(0);

  const [loading, setLoading] = useState(true);
  const [dbError, setDbError] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // On-demand customer visit history modal
  const [historyCustomer, setHistoryCustomer] = useState<VisitChittorgarhCustomer | null>(null);
  const [historyInvoices, setHistoryInvoices] = useState<VisitChittorgarhInvoice[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Reusable Pending Customer Payment Modal state
  const [collectPendingInv, setCollectPendingInv] = useState<VisitChittorgarhInvoice | null>(null);

  // Permanent Deletion Modal state
  const [deleteTarget, setDeleteTarget] = useState<PermanentDeleteMode | null>(null);
  const [successNotice, setSuccessNotice] = useState('');

  const [form, setForm] = useState({
    id: undefined as string | undefined,
    fullName: '',
    country: 'India',
    countryCode: 'IN',
    dialCode: '+91',
    mobileNumber: '',
    email: '',
    city: '',
    stateProvince: '',
    address: '',
  });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setCursorHistory([null]);
      setCurrentCursor(null);
    }, 250);
    return () => clearTimeout(t);
  }, [searchInput]);

  const loadCustomersPage = useCallback(
    async (cursorToLoad: string | null) => {
      setLoading(true);
      setDbError('');
      try {
        const params = new URLSearchParams({
          pageSize: String(pageSize),
        });
        if (cursorToLoad) params.set('cursor', cursorToLoad);
        if (debouncedSearch.trim()) params.set('q', debouncedSearch.trim());

        const res = await fetch(`/api/visit-chittorgarh/customers?${params.toString()}`);
        const data = (await res.json().catch(() => null)) as {
          customers?: VisitChittorgarhCustomer[];
          nextCursor?: string | null;
          hasMore?: boolean;
          totalCount?: number;
          error?: string;
        } | null;

        if (res.ok && data) {
          setCustomers(data.customers || []);
          setNextCursor(data.nextCursor || null);
          setHasMore(Boolean(data.hasMore));
          setTotalCount(data.totalCount ?? (data.customers?.length || 0));
        } else {
          setDbError(data?.error || 'Failed to load customers from database.');
        }
      } catch {
        setDbError('Network error while loading customer directory.');
      } finally {
        setLoading(false);
      }
    },
    [pageSize, debouncedSearch]
  );

  useEffect(() => {
    void loadCustomersPage(currentCursor);
  }, [loadCustomersPage, currentCursor]);

  const openVisitHistory = async (cust: VisitChittorgarhCustomer) => {
    setHistoryCustomer(cust);
    setLoadingHistory(true);
    setHistoryInvoices([]);
    try {
      const res = await fetch(
        `/api/visit-chittorgarh/invoices?customerId=${encodeURIComponent(cust.id)}&pageSize=10`
      );
      if (res.ok) {
        const data = (await res.json()) as { invoices?: VisitChittorgarhInvoice[] };
        setHistoryInvoices(data.invoices || []);
      }
    } finally {
      setLoadingHistory(false);
    }
  };

  const openNewModal = () => {
    setForm({
      id: undefined,
      fullName: '',
      country: 'India',
      countryCode: 'IN',
      dialCode: '+91',
      mobileNumber: '',
      email: '',
      city: '',
      stateProvince: '',
      address: '',
    });
    setError('');
    setModalOpen(true);
  };

  const openEditModal = (cust: VisitChittorgarhCustomer) => {
    setForm({
      id: cust.id,
      fullName: cust.fullName,
      country: cust.country,
      countryCode: cust.countryCode,
      dialCode: cust.dialCode,
      mobileNumber: cust.mobileNumber,
      email: cust.email || '',
      city: cust.city || '',
      stateProvince: cust.stateProvince || '',
      address: cust.address || '',
    });
    setError('');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const res = await fetch('/api/visit-chittorgarh/customers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || 'Failed to save customer');
        return;
      }
      setModalOpen(false);
      await loadCustomersPage(currentCursor);
    } finally {
      setSaving(false);
    }
  };

  const handleNextPage = () => {
    if (!hasMore || !nextCursor) return;
    setCursorHistory((prev) => [...prev, nextCursor]);
    setCurrentCursor(nextCursor);
  };

  const handlePreviousPage = () => {
    if (cursorHistory.length <= 1) return;
    const trimmed = cursorHistory.slice(0, -1);
    setCursorHistory(trimmed);
    setCurrentCursor(trimmed[trimmed.length - 1] ?? null);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" />
            Visit Chittorgarh — Tourist &amp; Customer Directory
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Cursor-paginated traveller records with on-demand tour and billing history.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadCustomersPage(currentCursor)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-xs"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add Customer
          </button>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-3.5 space-y-2">
        {successNotice && (
          <div
            role="status"
            className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 font-semibold flex items-center justify-between gap-2"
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
            className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 font-medium"
          >
            <strong>Database Error:</strong> {dbError}
          </div>
        )}
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by customer name, phone number, city, or country..."
            className="w-full rounded-lg border border-slate-300 pl-9 pr-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
          />
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        {loading && customers.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">Loading customers...</div>
        ) : customers.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">No customers saved yet</p>
            <p className="text-xs text-slate-500">
              Customers created here or during Step 01 of New Invoice appear in this directory.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  <th className="py-3 px-4">Full Name</th>
                  <th className="py-3 px-4">Mobile</th>
                  <th className="py-3 px-4">Origin / Country</th>
                  <th className="py-3 px-4 text-center">Visits</th>
                  <th className="py-3 px-4">Last Visit</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {customers.map((cust) => (
                  <tr key={cust.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900">{cust.fullName}</div>
                      {cust.email && (
                        <div className="text-[11px] text-slate-500">{cust.email}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700">
                      {cust.dialCode} {cust.mobileNumber}
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Globe2 className="w-3.5 h-3.5 text-slate-400" />
                        {[cust.city, cust.stateProvince, cust.country].filter(Boolean).join(', ')}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-center">
                      <span className="inline-block px-2 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-700 font-bold text-[11px]">
                        {cust.totalVisits || 0}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-slate-600">
                      {cust.lastVisitDate ? formatDateDDMMYYYY(cust.lastVisitDate) : '—'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void openVisitHistory(cust)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50/60 hover:bg-blue-100 text-xs font-semibold text-blue-700"
                        >
                          <History className="w-3 h-3" />
                          History
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(cust)}
                          className="px-3 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteTarget({
                              kind: 'customer',
                              customerId: cust.id,
                              fullName: cust.fullName,
                              dialCode: cust.dialCode,
                              mobileNumber: cust.mobileNumber,
                            })
                          }
                          title="Delete Customer Permanently"
                          aria-label="Delete Customer Permanently"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 hover:bg-red-50 text-xs font-semibold text-red-600"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <CursorPaginationBar
          currentPage={cursorHistory.length}
          pageSize={pageSize}
          hasMore={hasMore}
          hasPrevious={cursorHistory.length > 1}
          totalCount={totalCount}
          itemCountOnPage={customers.length}
          loading={loading}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setCursorHistory([null]);
            setCurrentCursor(null);
          }}
          onPreviousPage={handlePreviousPage}
          onNextPage={handleNextPage}
        />
      </div>

      {/* Add / Edit Customer Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSave}
            className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h4 className="text-sm font-bold text-slate-900">
                {form.id ? 'Edit Customer Profile' : 'New Visit Chittorgarh Customer'}
              </h4>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="bg-red-50 border border-red-200 rounded-lg px-3 py-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                <input
                  required
                  type="text"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Country *</label>
                <select
                  value={form.country}
                  onChange={(e) => {
                    const matched = COUNTRY_DIAL_OPTIONS.find((c) => c.name === e.target.value);
                    setForm({
                      ...form,
                      country: e.target.value,
                      countryCode: matched?.code || 'OTHER',
                      dialCode: matched?.dialCode || form.dialCode,
                    });
                  }}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 bg-white"
                >
                  {COUNTRY_DIAL_OPTIONS.map((c) => (
                    <option key={c.code + c.name} value={c.name}>
                      {c.name} ({c.dialCode || 'Custom'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Mobile *</label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={form.dialCode}
                    onChange={(e) => setForm({ ...form, dialCode: e.target.value })}
                    className="w-16 rounded-lg border border-slate-300 px-2 py-2 font-mono bg-slate-50"
                  />
                  <input
                    required
                    type="tel"
                    value={form.mobileNumber}
                    onChange={(e) => setForm({ ...form, mobileNumber: e.target.value })}
                    className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">City</label>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* On-Demand Customer Visit History Modal */}
      {historyCustomer && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[85vh] overflow-y-auto p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  Visit History — {historyCustomer.fullName}
                </h4>
                <p className="text-xs text-slate-500 font-mono">
                  {historyCustomer.dialCode} {historyCustomer.mobileNumber} •{' '}
                  {historyCustomer.totalVisits || 0} recorded visits
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryCustomer(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingHistory ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Loading tour and invoice history...
              </div>
            ) : historyInvoices.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No invoices linked to this customer yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl text-xs">
                {historyInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="font-mono font-bold text-slate-900">
                        {inv.invoiceNumber}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {formatDateDDMMYYYY(inv.tourDetails.visitDate)} • {inv.tourDetails.destination}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="font-mono font-bold text-slate-900">
                          {formatINR(inv.finalCustomerBilling)}
                        </div>
                        <div className="text-[10px] font-semibold text-emerald-700">
                          {inv.status === 'PARTIAL' ? 'PARTIALLY PAID' : inv.status} • Recd{' '}
                          {formatINR(inv.amountReceived)}
                          {inv.balanceDue > 0 ? ` • Due ${formatINR(inv.balanceDue)}` : ''}
                        </div>
                      </div>
                      {inv.status !== 'CANCELLED' && inv.balanceDue > 0 && (
                        <button
                          type="button"
                          onClick={() => setCollectPendingInv(inv)}
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white shrink-0"
                        >
                          <Wallet className="w-3 h-3" />
                          Receive Payment
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reusable Pending Customer Payment Modal */}
      <PendingPaymentCollectionModal
        invoice={collectPendingInv}
        onClose={() => setCollectPendingInv(null)}
        onSettled={async (updatedInv) => {
          setHistoryInvoices((prev) =>
            prev.map((item) => (item.id === updatedInv.id ? updatedInv : item))
          );
          setSuccessNotice(
            `Payment collected cleanly for ${updatedInv.invoiceNumber}. Updated status: ${
              updatedInv.status === 'PARTIAL' ? 'PARTIALLY PAID' : updatedInv.status
            }.`
          );
          await loadCustomersPage(currentCursor);
        }}
      />

      {/* Permanent Customer Deletion Confirmation Modal */}
      <PermanentDeleteModal
        target={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={async (msg) => {
          setSuccessNotice(msg);
          if (customers.length <= 1 && cursorHistory.length > 1) {
            const trimmed = cursorHistory.slice(0, -1);
            const fallbackCursor = trimmed[trimmed.length - 1] ?? null;
            setCursorHistory(trimmed);
            setCurrentCursor(fallbackCursor);
            await loadCustomersPage(fallbackCursor);
          } else {
            await loadCustomersPage(currentCursor);
          }
        }}
      />
    </div>
  );
}
