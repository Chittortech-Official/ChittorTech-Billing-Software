'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  CheckCircle2,
  Download,
  Eye,
  FileText,
  IndianRupee,
  Loader2,
  Wallet,
  X,
} from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatDateDDMMYYYY, formatINR } from '@/lib/billing/gstEngine';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';
import type {
  VisitChittorgarhInvoice,
  VisitChittorgarhPaymentDoc,
  VisitChittorgarhReceiptDoc,
  VisitPaymentMethod,
} from '@/lib/visit-chittorgarh/types';
import { exportVisitInvoiceWithLinksToPdf } from '@/lib/visit-chittorgarh/visitPdfExporter';
import { VisitChittorgarhInvoiceTemplate } from './VisitChittorgarhInvoiceTemplate';
import { VisitChittorgarhPaymentReceiptTemplate } from './VisitChittorgarhPaymentReceiptTemplate';
import { VisitChittorgarhPreviewModal } from './VisitChittorgarhPreviewModal';

function getTodayKolkataISO(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

interface PendingPaymentCollectionModalProps {
  invoice: VisitChittorgarhInvoice | null;
  onClose: () => void;
  onSettled?: (updatedInvoice: VisitChittorgarhInvoice) => Promise<void> | void;
  /** Optional quick switcher back to supplier payouts inside Invoices & Receipts */
  onOpenSupplierPayouts?: (invoice: VisitChittorgarhInvoice) => void;
}

interface SettlementSuccessState {
  invoice: VisitChittorgarhInvoice;
  payment: VisitChittorgarhPaymentDoc;
  receipt: VisitChittorgarhReceiptDoc;
  newlyReceived: number;
  previousReceived: number;
}

export function PendingPaymentCollectionModal({
  invoice,
  onClose,
  onSettled,
  onOpenSupplierPayouts,
}: PendingPaymentCollectionModalProps) {
  const [amountNow, setAmountNow] = useState<number | null>(null);
  const [method, setMethod] = useState<VisitPaymentMethod>('UPI');
  const [paymentDate, setPaymentDate] = useState<string>(() => getTodayKolkataISO());
  const [upiReference, setUpiReference] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successData, setSuccessData] = useState<SettlementSuccessState | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<VisitChittorgarhInvoice | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState<'invoice' | 'receipt' | null>(null);

  const cardRef = useRef<HTMLDivElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!invoice) return;
    setAmountNow(null);
    setMethod(invoice.customerPayment.method || 'UPI');
    setPaymentDate(getTodayKolkataISO());
    setUpiReference('');
    setRemarks('');
    setSubmitting(false);
    setErrorMsg('');
    setSuccessData(null);
    setPreviewInvoice(null);
    setIdempotencyKey(`vc_pay_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (cardRef.current && !prefersReduced) {
      gsap.fromTo(
        cardRef.current,
        { y: 16, scale: 0.97, opacity: 0 },
        { y: 0, scale: 1, opacity: 1, duration: 0.22, ease: 'power2.out', clearProps: 'transform' }
      );
    }
    const timer = setTimeout(() => amountInputRef.current?.focus(), 70);
    return () => clearTimeout(timer);
  }, [invoice]);

  const livePreview = useMemo(() => {
    if (!invoice) return null;
    const totalPaise = toPaise(invoice.finalCustomerBilling);
    const prevPaise = toPaise(invoice.amountReceived);
    const outstandingPaise = Math.max(0, totalPaise - prevPaise);
    const payPaise = amountNow !== null && Number.isFinite(amountNow) ? toPaise(amountNow) : 0;
    const nextReceivedPaise = prevPaise + Math.max(0, payPaise);
    const nextBalancePaise = Math.max(0, totalPaise - nextReceivedPaise);
    const overpaid = payPaise > outstandingPaise;
    const nextStatus =
      overpaid || payPaise <= 0
        ? invoice.status
        : nextBalancePaise === 0
        ? 'PAID'
        : 'PARTIAL';

    return {
      outstanding: fromPaise(outstandingPaise),
      outstandingPaise,
      payPaise,
      nextTotalReceived: fromPaise(Math.min(totalPaise, nextReceivedPaise)),
      nextRemainingBalance: fromPaise(nextBalancePaise),
      overpaid,
      nextStatus,
    };
  }, [invoice, amountNow]);

  if (!invoice) return null;

  const handleCollectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !livePreview) return;
    setErrorMsg('');

    if (amountNow === null || amountNow === undefined || livePreview.payPaise <= 0) {
      setErrorMsg('Enter an amount greater than ₹0.00.');
      amountInputRef.current?.focus();
      return;
    }
    if (livePreview.overpaid) {
      setErrorMsg(
        `Amount cannot exceed outstanding balance of ${formatINR(livePreview.outstanding)}.`
      );
      amountInputRef.current?.focus();
      return;
    }
    if (!paymentDate) {
      setErrorMsg('Payment date is required.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/visit-chittorgarh/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: 'collect_pending',
          invoiceId: invoice.id,
          paymentAmount: fromPaise(livePreview.payPaise),
          method,
          paymentDate,
          upiReference: upiReference.trim(),
          remarks: remarks.trim(),
          idempotencyKey,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (SettlementSuccessState & { error?: string })
        | null;

      if (!res.ok || !data?.invoice) {
        setErrorMsg(data?.error || 'Failed to record payment.');
        return;
      }

      setSuccessData({
        invoice: data.invoice,
        payment: data.payment,
        receipt: data.receipt,
        newlyReceived: data.newlyReceived ?? fromPaise(livePreview.payPaise),
        previousReceived: data.previousReceived ?? invoice.amountReceived,
      });

      await onSettled?.(data.invoice);
    } catch {
      setErrorMsg('Network error while recording payment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadUpdatedInvoice = async () => {
    if (!successData) return;
    const el = document.getElementById('visit-chittorgarh-hidden-updated-invoice-pdf');
    if (!el) return;
    setDownloadingPdf('invoice');
    try {
      const safeNum = successData.invoice.invoiceNumber.replace(/[/\\]/g, '_');
      await exportVisitInvoiceWithLinksToPdf(el, `${safeNum}_VisitChittorgarh.pdf`);
    } finally {
      setDownloadingPdf(null);
    }
  };

  const handleDownloadReceipt = async () => {
    if (!successData) return;
    const el = document.getElementById('visit-chittorgarh-payment-receipt-a4');
    if (!el) return;
    setDownloadingPdf('receipt');
    try {
      const safeNum = successData.invoice.invoiceNumber.replace(/[/\\]/g, '_');
      await exportVisitInvoiceWithLinksToPdf(
        el,
        `${safeNum}_Receipt_${successData.receipt.id.slice(-8)}.pdf`
      );
    } finally {
      setDownloadingPdf(null);
    }
  };

  // Strict customer-safe copy for PDF generation (zero supplier/profit/contribution fields)
  const customerSafeSuccessInvoice = successData
    ? {
        ...successData.invoice,
        services: successData.invoice.services.map((s) => {
          const cleanDetails = { ...((s.details || {}) as Record<string, unknown>) };
          delete cleanDetails.guideName;
          return {
            ...s,
            supplierCostAgreed: null,
            supplierCostConfirmed: false,
            supplierCostStatus: undefined,
            supplierName: '',
            details: cleanDetails,
          };
        }),
      }
    : null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
        <div
          ref={cardRef}
          className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl max-h-[92vh] overflow-y-auto shadow-2xl"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50/70">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-emerald-600 text-white flex items-center justify-center">
                <Wallet className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  {successData
                    ? 'Payment Received Successfully'
                    : 'Collect Pending Customer Payment'}
                </h4>
                <p className="text-[11px] text-slate-500 font-mono">
                  {invoice.invoiceNumber} • {invoice.customerSnapshot.fullName}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {successData ? (
            <div className="p-5 sm:p-6 space-y-5 text-xs">
              <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
                <CheckCircle2 className="w-8 h-8 text-emerald-600 shrink-0" />
                <div>
                  <div className="text-sm font-bold text-emerald-950">
                    Payment Received Successfully
                  </div>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Invoice <span className="font-mono font-bold">{successData.invoice.invoiceNumber}</span>{' '}
                    updated cleanly — payment transaction &amp; linked receipt saved.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Invoice Number
                  </span>
                  <span className="font-mono font-bold text-slate-900">
                    {successData.invoice.invoiceNumber}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Newly Received
                  </span>
                  <span className="font-mono font-extrabold text-emerald-700">
                    {formatINR(successData.newlyReceived)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Updated Total Paid
                  </span>
                  <span className="font-mono font-bold text-slate-900">
                    {formatINR(successData.invoice.amountReceived)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Remaining Balance
                  </span>
                  <span className="font-mono font-bold text-amber-800">
                    {formatINR(successData.invoice.balanceDue)}
                  </span>
                </div>
                <div className="col-span-2 sm:col-span-2">
                  <span className="text-[10px] font-bold uppercase text-slate-500 block">
                    Updated Payment Status
                  </span>
                  <span
                    className={`inline-block mt-0.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                      successData.invoice.status === 'PAID'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                        : 'bg-amber-50 text-amber-800 border-amber-300'
                    }`}
                  >
                    {successData.invoice.status === 'PARTIAL'
                      ? 'PARTIALLY PAID'
                      : successData.invoice.status}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setPreviewInvoice(successData.invoice)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 px-3.5 py-2.5 text-xs font-bold text-blue-800"
                >
                  <Eye className="w-3.5 h-3.5" />
                  View Updated Invoice
                </button>
                <button
                  type="button"
                  disabled={downloadingPdf !== null}
                  onClick={() => void handleDownloadUpdatedInvoice()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-white disabled:opacity-50"
                >
                  {downloadingPdf === 'invoice' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  Download Updated Customer Invoice
                </button>
                <button
                  type="button"
                  disabled={downloadingPdf !== null}
                  onClick={() => void handleDownloadReceipt()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 px-3.5 py-2.5 text-xs font-bold text-emerald-900 disabled:opacity-50"
                >
                  {downloadingPdf === 'receipt' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  Download Payment Receipt
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-700"
                >
                  Close
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleCollectSubmit} className="p-5 space-y-4 text-xs">
              {/* Auto-Displayed Existing Invoice Snapshot */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 text-sm">
                      {invoice.customerSnapshot.fullName}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      <span className="font-mono font-bold text-slate-800">
                        {invoice.invoiceNumber}
                      </span>{' '}
                      • Issue Date: {formatDateDDMMYYYY(invoice.issueDate)}
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                      invoice.status === 'PAID'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : invoice.status === 'PARTIAL'
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-rose-50 text-rose-800 border-rose-200'
                    }`}
                  >
                    {invoice.status === 'PARTIAL' ? 'PARTIALLY PAID' : invoice.status}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200">
                  <div>
                    <span className="text-[10px] text-slate-500 block">Original Amount</span>
                    <span className="font-mono font-bold text-slate-900">
                      {formatINR(invoice.finalCustomerBilling)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Previously Received</span>
                    <span className="font-mono font-semibold text-emerald-700">
                      {formatINR(invoice.amountReceived)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-500 block">Outstanding Balance</span>
                    <span className="font-mono font-extrabold text-amber-800">
                      {formatINR(livePreview?.outstanding ?? invoice.balanceDue)}
                    </span>
                  </div>
                </div>
              </div>

              {livePreview && livePreview.outstandingPaise <= 0 ? (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center space-y-2">
                  <div className="font-bold text-emerald-900">
                    This invoice is already fully paid.
                  </div>
                  {onOpenSupplierPayouts && (
                    <button
                      type="button"
                      onClick={() => onOpenSupplierPayouts(invoice)}
                      className="text-xs font-bold text-blue-700 hover:underline"
                    >
                      Open Supplier Payouts &amp; Delivery Status
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Amount Input + Quick Full Pending Button */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-bold text-slate-800 flex items-center gap-1">
                        <IndianRupee className="w-3.5 h-3.5 text-emerald-600" />
                        Amount Being Received Now (₹) *
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setErrorMsg('');
                          setAmountNow(livePreview?.outstanding ?? invoice.balanceDue);
                        }}
                        className="text-[11px] font-bold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 px-2.5 py-1 rounded-lg"
                      >
                        Collect Full Pending Amount ({formatINR(livePreview?.outstanding ?? 0)})
                      </button>
                    </div>
                    <NumericInput
                      ref={amountInputRef}
                      mode="decimal"
                      value={amountNow}
                      onChangeValue={(next) => {
                        setErrorMsg('');
                        setAmountNow(next);
                      }}
                      placeholder={`Max ${formatINR(livePreview?.outstanding ?? 0)}`}
                      className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono font-bold text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  {/* Method + Date */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Payment Method *
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {(['UPI', 'Cash'] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setMethod(m)}
                            className={`rounded-lg border py-2 text-xs font-bold transition-all ${
                              method === m
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {m}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Payment Date *
                      </label>
                      <input
                        type="date"
                        required
                        value={paymentDate}
                        onChange={(e) => setPaymentDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Transaction Reference (Optional)
                      </label>
                      <input
                        type="text"
                        value={upiReference}
                        onChange={(e) => setUpiReference(e.target.value)}
                        placeholder={method === 'UPI' ? 'UTR / UPI Ref No.' : 'Receipt Ref'}
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Payment Remarks (Optional)
                      </label>
                      <input
                        type="text"
                        value={remarks}
                        onChange={(e) => setRemarks(e.target.value)}
                        placeholder="Balance settled on tour"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  {/* Updated Payment Calculation Preview */}
                  {livePreview && (
                    <div className="rounded-xl border border-blue-200 bg-blue-50/50 p-3 grid grid-cols-3 gap-2">
                      <div>
                        <span className="text-[10px] font-bold uppercase text-blue-700 block">
                          Updated Total Paid
                        </span>
                        <span className="font-mono font-bold text-slate-900">
                          {formatINR(livePreview.nextTotalReceived)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-blue-700 block">
                          Remaining Balance
                        </span>
                        <span className="font-mono font-bold text-amber-800">
                          {formatINR(livePreview.nextRemainingBalance)}
                        </span>
                      </div>
                      <div>
                        <span className="text-[10px] font-bold uppercase text-blue-700 block">
                          Updated Status
                        </span>
                        <span className="font-bold text-slate-900">
                          {livePreview.nextStatus === 'PARTIAL'
                            ? 'PARTIALLY PAID'
                            : livePreview.nextStatus}
                        </span>
                      </div>
                    </div>
                  )}

                  {errorMsg && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 font-semibold"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {onOpenSupplierPayouts ? (
                      <button
                        type="button"
                        onClick={() => onOpenSupplierPayouts(invoice)}
                        className="text-xs font-semibold text-blue-700 hover:underline"
                      >
                        Switch to Supplier Payouts
                      </button>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={onClose}
                        className="px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={
                          submitting ||
                          !livePreview ||
                          livePreview.payPaise <= 0 ||
                          livePreview.overpaid
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {submitting ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        {submitting ? 'Recording Payment...' : 'Confirm Payment Collection'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </form>
          )}
        </div>
      </div>

      {/* Off-screen PDF targets rendered cleanly during success state */}
      {successData && customerSafeSuccessInvoice && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-10000px',
            top: 0,
            pointerEvents: 'none',
            opacity: 1,
          }}
        >
          <div id="visit-chittorgarh-hidden-updated-invoice-pdf">
            <VisitChittorgarhInvoiceTemplate invoice={customerSafeSuccessInvoice} />
          </div>
          <VisitChittorgarhPaymentReceiptTemplate
            invoice={customerSafeSuccessInvoice}
            receipt={successData.receipt}
          />
        </div>
      )}

      {/* Full Invoice A4 Preview Modal when clicking View Updated Invoice */}
      <VisitChittorgarhPreviewModal
        invoice={previewInvoice}
        onClose={() => setPreviewInvoice(null)}
      />
    </>
  );
}

