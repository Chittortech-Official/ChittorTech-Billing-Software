'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  Trash2,
  X,
} from 'lucide-react';
import { formatINR } from '@/lib/billing/gstEngine';
import type {
  CustomerDeleteImpactPreview,
  InvoiceDeleteImpactPreview,
} from '@/lib/visit-chittorgarh/deletionService';

export type PermanentDeleteMode =
  | {
      kind: 'invoice';
      invoiceId: string;
      invoiceNumber: string;
      customerName: string;
      invoiceAmount: number;
      amountReceived: number;
      outstandingBalance: number;
    }
  | {
      kind: 'customer';
      customerId: string;
      fullName: string;
      dialCode: string;
      mobileNumber: string;
    };

interface PermanentDeleteModalProps {
  target: PermanentDeleteMode | null;
  onClose: () => void;
  onDeleted: (summaryText: string) => Promise<void> | void;
}

const PROGRESS_STAGES = [
  'Verifying administrator password & namespace scope...',
  'Removing associated billing records & cascade ledger entries...',
  'Reconciling Dashboard & Sawariya Ji Partnership balances...',
];

export function PermanentDeleteModal({
  target,
  onClose,
  onDeleted,
}: PermanentDeleteModalProps) {
  const [loadingImpact, setLoadingImpact] = useState(false);
  const [invoiceImpact, setInvoiceImpact] = useState<InvoiceDeleteImpactPreview | null>(null);
  const [customerImpact, setCustomerImpact] = useState<CustomerDeleteImpactPreview | null>(null);

  const [confirmChecked, setConfirmChecked] = useState(false);
  const [password, setPassword] = useState('');
  const [phase, setPhase] = useState<'confirm' | 'deleting' | 'success' | 'error'>('confirm');
  const [stageIdx, setStageIdx] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [resultCount, setResultCount] = useState(0);
  const [idempotencyKey, setIdempotencyKey] = useState('');

  const cardRef = useRef<HTMLDivElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!target) return;
    setConfirmChecked(false);
    setPassword('');
    setPhase('confirm');
    setStageIdx(0);
    setErrorMsg('');
    setResultCount(0);
    setInvoiceImpact(null);
    setCustomerImpact(null);
    setIdempotencyKey(`del_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (cardRef.current && !prefersReduced) {
      gsap.fromTo(
        cardRef.current,
        { y: 16, scale: 0.97, opacity: 0 },
        { y: 0, scale: 1, opacity: 1, duration: 0.24, ease: 'power2.out', clearProps: 'transform' }
      );
    }

    let active = true;
    setLoadingImpact(true);
    const url =
      target.kind === 'invoice'
        ? `/api/visit-chittorgarh/invoices?previewDelete=true&id=${encodeURIComponent(target.invoiceId)}`
        : `/api/visit-chittorgarh/customers?previewDelete=true&id=${encodeURIComponent(target.customerId)}`;

    fetch(url)
      .then((res) => res.json().then((d) => ({ ok: res.ok, d })))
      .then(({ ok, d }) => {
        if (!active) return;
        if (!ok || !d?.impact) {
          setErrorMsg(d?.error || 'Could not compute affected records.');
          return;
        }
        if (target.kind === 'invoice') {
          setInvoiceImpact(d.impact as InvoiceDeleteImpactPreview);
        } else {
          setCustomerImpact(d.impact as CustomerDeleteImpactPreview);
        }
      })
      .catch(() => {
        if (active) setErrorMsg('Network error loading associated record counts.');
      })
      .finally(() => {
        if (active) setLoadingImpact(false);
      });

    return () => {
      active = false;
    };
  }, [target]);

  useEffect(() => {
    if (phase !== 'deleting' || !progressBarRef.current) return;
    const pct = Math.min(92, Math.round(((stageIdx + 1) / PROGRESS_STAGES.length) * 88));
    gsap.to(progressBarRef.current, {
      width: `${pct}%`,
      duration: 0.35,
      ease: 'power2.out',
    });
  }, [phase, stageIdx]);

  if (!target) return null;

  const handleClose = () => {
    if (phase === 'deleting') return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (cardRef.current && !prefersReduced) {
      gsap.to(cardRef.current, {
        y: 8,
        scale: 0.98,
        opacity: 0,
        duration: 0.16,
        ease: 'power2.in',
        onComplete: onClose,
      });
    } else {
      onClose();
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phase === 'deleting') return;
    if (!confirmChecked) {
      setErrorMsg('Please tick the confirmation checkbox first.');
      return;
    }
    if (!password.trim()) {
      setErrorMsg('Please enter your administrator password.');
      return;
    }

    setErrorMsg('');
    setPhase('deleting');
    setStageIdx(0);

    const t1 = setTimeout(() => setStageIdx(1), 300);
    const t2 = setTimeout(() => setStageIdx(2), 700);

    try {
      const endpoint =
        target.kind === 'invoice'
          ? '/api/visit-chittorgarh/invoices'
          : '/api/visit-chittorgarh/customers';
      const targetId = target.kind === 'invoice' ? target.invoiceId : target.customerId;

      const res = await fetch(endpoint, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: targetId,
          confirmChecked: true,
          password,
          idempotencyKey,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        deleted?: boolean;
        deletedRecordsCount?: number;
        error?: string;
      } | null;

      clearTimeout(t1);
      clearTimeout(t2);

      if (!res.ok || !data?.deleted) {
        setPhase('error');
        setErrorMsg(data?.error || 'Permanent deletion failed.');
        return;
      }

      if (progressBarRef.current) {
        gsap.to(progressBarRef.current, { width: '100%', duration: 0.2 });
      }
      setResultCount(data.deletedRecordsCount || 1);
      setPhase('success');

      const msg =
        target.kind === 'invoice'
          ? `Invoice ${target.invoiceNumber} and ${data.deletedRecordsCount || 1} associated records permanently deleted.`
          : `Customer ${target.fullName} and ${data.deletedRecordsCount || 1} associated records permanently deleted.`;

      await onDeleted(msg);
    } catch {
      clearTimeout(t1);
      clearTimeout(t2);
      setPhase('error');
      setErrorMsg('Network error during permanent deletion.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        ref={cardRef}
        className="bg-white border border-red-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-red-50/70 border-b border-red-200">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-red-600 text-white flex items-center justify-center">
              <Trash2 className="w-4 h-4" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-red-950">
                {target.kind === 'invoice'
                  ? 'Delete Invoice Permanently'
                  : 'Delete Customer Permanently'}
              </h4>
              <p className="text-[11px] text-red-700">
                Visit Chittorgarh • Cascade Database Cleanup
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={phase === 'deleting'}
            onClick={handleClose}
            className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {phase === 'success' ? (
          <div className="p-6 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h5 className="text-sm font-bold text-slate-900">
                Permanent Deletion Completed
              </h5>
              <p className="text-xs text-slate-600 mt-1">
                {target.kind === 'invoice'
                  ? `Invoice ${target.invoiceNumber} (${resultCount} records removed)`
                  : `Customer ${target.fullName} (${resultCount} records removed)`}{' '}
                — Dashboard &amp; Sawariya Ji Partnership balances reconciled cleanly.
              </p>
            </div>
            <button
              type="button"
              onClick={handleClose}
              className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleConfirmDelete} className="p-5 space-y-4 text-xs">
            {/* Target Impact Summary Box */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
              {target.kind === 'invoice' ? (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">
                        Invoice Number
                      </span>
                      <span className="font-mono font-bold text-slate-900">
                        {target.invoiceNumber}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">
                        Customer
                      </span>
                      <span className="font-bold text-slate-900">{target.customerName}</span>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200">
                    <div>
                      <span className="text-[10px] text-slate-500 block">Invoice Amount</span>
                      <span className="font-mono font-bold text-slate-900">
                        {formatINR(target.invoiceAmount)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Amount Received</span>
                      <span className="font-mono font-semibold text-emerald-700">
                        {formatINR(target.amountReceived)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Outstanding</span>
                      <span className="font-mono font-semibold text-amber-700">
                        {formatINR(target.outstandingBalance)}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200">
                    <div>
                      <span className="text-[10px] text-slate-500 block">
                        Associated Supplier Payments
                      </span>
                      <span className="font-semibold text-slate-900">
                        {loadingImpact
                          ? 'Checking...'
                          : `${invoiceImpact?.supplierPaymentsCount ?? 0} entry (${formatINR(
                              invoiceImpact?.supplierPaymentsTotal ?? 0
                            )} paid)`}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">
                        Sawariya Ji Contribution
                      </span>
                      <span className="font-semibold text-amber-800">
                        {loadingImpact
                          ? 'Checking...'
                          : `${formatINR(
                              invoiceImpact?.sawariyaJiContributionAmount ?? 0
                            )} (${invoiceImpact?.sawariyaJiContributionStatus ?? 'PENDING'})`}
                      </span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Total Associated Records Affected
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-[11px]">
                      {loadingImpact ? '...' : `${invoiceImpact?.affectedRecordsCount ?? 1} records`}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">
                        Customer Full Name
                      </span>
                      <span className="font-bold text-slate-900">{target.fullName}</span>
                    </div>
                    <div>
                      <span className="text-[10px] font-bold uppercase text-slate-500 block">
                        Mobile Number
                      </span>
                      <span className="font-mono font-semibold text-slate-900">
                        {target.dialCode} {target.mobileNumber}
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200">
                    <div>
                      <span className="text-[10px] text-slate-500 block">Associated Invoices</span>
                      <span className="font-bold text-slate-900">
                        {loadingImpact ? '...' : customerImpact?.totalAssociatedInvoices ?? 0}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Total Billing</span>
                      <span className="font-mono font-bold text-slate-900">
                        {loadingImpact
                          ? '...'
                          : formatINR(customerImpact?.totalBillingAmount ?? 0)}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 block">Payments / Due</span>
                      <span className="font-mono font-semibold text-slate-800">
                        {loadingImpact
                          ? '...'
                          : `${formatINR(
                              customerImpact?.totalPaymentsReceived ?? 0
                            )} / ${formatINR(customerImpact?.outstandingAmount ?? 0)}`}
                      </span>
                    </div>
                  </div>
                  <div className="pt-2 border-t border-slate-200 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-600">
                      Total Associated Records Affected
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-800 font-bold text-[11px]">
                      {loadingImpact ? '...' : `${customerImpact?.affectedRecordsCount ?? 1} records`}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Mandatory Warning Banner */}
            <div className="flex items-start gap-2.5 rounded-xl border border-red-300 bg-red-50 px-3.5 py-2.5 text-red-900">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <p className="font-semibold leading-snug">
                {target.kind === 'invoice'
                  ? 'This invoice and its associated billing records will be permanently deleted. This action cannot be undone.'
                  : 'Deleting this customer will permanently delete the customer profile, all associated invoices, and related billing records. This action cannot be undone.'}
              </p>
            </div>

            {phase === 'deleting' && (
              <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-red-600" />
                  <span>{PROGRESS_STAGES[stageIdx]}</span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    ref={progressBarRef}
                    style={{ width: '15%' }}
                    className="h-full bg-red-600 rounded-full"
                  />
                </div>
              </div>
            )}

            {(phase === 'error' || errorMsg) && (
              <div
                role="alert"
                className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-800 font-semibold"
              >
                {errorMsg}
              </div>
            )}

            {/* Explicit Confirmation + Admin Password Re-Verification */}
            <label className="flex items-start gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={confirmChecked}
                disabled={phase === 'deleting'}
                onChange={(e) => setConfirmChecked(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-red-600 focus:ring-red-500"
              />
              <span className="text-slate-700 font-medium">
                I understand this permanent deletion cannot be undone and customer/financial
                summaries will be updated accordingly.
              </span>
            </label>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 mb-1 flex items-center gap-1">
                <Lock className="w-3 h-3 text-slate-500" />
                Administrator Password Verification *
              </label>
              <input
                type="password"
                required
                disabled={phase === 'deleting'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Re-enter administrator access password"
                autoComplete="current-password"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:border-red-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={phase === 'deleting'}
                onClick={handleClose}
                className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={phase === 'deleting' || loadingImpact || !confirmChecked || !password}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {phase === 'deleting' ? 'Deleting Permanently...' : 'Confirm Permanent Delete'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

