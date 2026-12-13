'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  AlertCircle,
  Banknote,
  CheckCircle2,
  ChevronDown,
  Clock,
  QrCode,
  SkipForward,
  Wallet,
} from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatINR } from '@/lib/billing/gstEngine';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';
import type {
  VisitChittorgarhCustomerPaymentDraft,
  VisitChittorgarhSupplierPaymentDraft,
} from '@/lib/visit-chittorgarh/types';
import { SupplierPaymentSection } from './SupplierPaymentSection';

interface CustomerPaymentStepProps {
  finalCustomerBilling: number;
  totalAgreedSupplierCosts: number;
  customerPayment: VisitChittorgarhCustomerPaymentDraft;
  paymentConfirmed: boolean;
  reconfirmReason?: string;
  supplierPayments: VisitChittorgarhSupplierPaymentDraft[];
  terms: string[];
  notes: string;
  internalRemarks: string;
  errors: Record<string, string>;
  showValidation: boolean;
  onCustomerPaymentChange: (next: VisitChittorgarhCustomerPaymentDraft) => void;
  onSupplierPaymentsChange: (next: VisitChittorgarhSupplierPaymentDraft[]) => void;
  onTextChange: (field: 'notes' | 'internalRemarks' | 'terms', value: string | string[]) => void;
  onSkipToReview: () => void;
}

/**
 * Progressive Payment & Settlement Step:
 * 1. Customer Payment Method selection (UPI / Cash) -> expands payment collection details smoothly.
 * 2. Collapsible/progressive Internal Supplier Settlement & Optional Notes/Terms (skippable cleanly).
 */
export function CustomerPaymentStep({
  finalCustomerBilling,
  totalAgreedSupplierCosts,
  customerPayment,
  paymentConfirmed,
  reconfirmReason,
  supplierPayments,
  terms,
  notes,
  internalRemarks,
  errors,
  showValidation,
  onCustomerPaymentChange,
  onSupplierPaymentsChange,
  onTextChange,
  onSkipToReview,
}: CustomerPaymentStepProps) {
  const [showSupplierAndNotes, setShowSupplierAndNotes] = useState(
    supplierPayments.some((p) => (p.amountPaid ?? 0) > 0) || Boolean(notes || internalRemarks)
  );
  const secondaryPanelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showSupplierAndNotes || !secondaryPanelRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (secondaryPanelRef.current) {
        gsap.fromTo(
          secondaryPanelRef.current,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, secondaryPanelRef);
    return () => ctx.revert();
  }, [showSupplierAndNotes]);

  const billingPaise = toPaise(finalCustomerBilling);
  const receivedPaise = toPaise(customerPayment.amountReceived ?? 0);
  const balanceDue = fromPaise(Math.max(0, billingPaise - receivedPaise));
  const supplierPaidPaise = supplierPayments.reduce(
    (s, p) => s + toPaise(p.amountPaid ?? 0),
    0
  );
  const unpaidSupplierLiability = fromPaise(
    Math.max(0, toPaise(totalAgreedSupplierCosts) - supplierPaidPaise)
  );

  const selectStage = (
    stage: 'FULL_PAYMENT_RECEIVED' | 'ADVANCE_RECEIVED' | 'PAYMENT_NOT_RECEIVED'
  ) => {
    const prevAmt = customerPayment.amountReceived;
    onCustomerPaymentChange({
      ...customerPayment,
      paymentStage: stage,
      amountReceived:
        stage === 'FULL_PAYMENT_RECEIVED'
          ? finalCustomerBilling
          : stage === 'PAYMENT_NOT_RECEIVED'
          ? 0
          : prevAmt === null || prevAmt <= 0 || toPaise(prevAmt) >= billingPaise
          ? null
          : prevAmt,
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
            Step 5 of 6
          </span>
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            Customer Collection &amp; Service Provider Payments
          </h3>
        </div>

        <div className="text-right">
          <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 block">
            Invoice Total
          </span>
          <span className="text-base font-extrabold font-mono text-slate-900">
            {formatINR(finalCustomerBilling)}
          </span>
        </div>
      </div>

      {/* Reconfirmation or explicit payment confirmation prompt */}
      {reconfirmReason && (
        <div
          role="alert"
          className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <strong>Payment Reconfirmation Required:</strong> {reconfirmReason}
          </div>
        </div>
      )}

      {/* Customer Collection Box */}
      <div className="bg-slate-50/50 border border-slate-200 rounded-xl p-4 space-y-4">
        {/* Stage Explicit Selection (Never assumed without operator action) */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-800">
              Confirm Customer Payment Status
            </span>
            {paymentConfirmed ? (
              <span className="text-[10.5px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                Confirmed
              </span>
            ) : (
              <span className="text-[10.5px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                Confirmation Required
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <button
              type="button"
              onClick={() => selectStage('FULL_PAYMENT_RECEIVED')}
              className={`px-3 py-2.5 rounded-xl text-xs font-semibold border text-left transition-all ${
                paymentConfirmed && customerPayment.paymentStage === 'FULL_PAYMENT_RECEIVED'
                  ? 'bg-emerald-50 border-emerald-500 text-emerald-950 ring-1 ring-emerald-500'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300'
              }`}
            >
              <div className="font-bold">Full Payment</div>
              <div className="text-[11px] opacity-80">{formatINR(finalCustomerBilling)} received</div>
            </button>

            <button
              type="button"
              onClick={() => selectStage('ADVANCE_RECEIVED')}
              className={`px-3 py-2.5 rounded-xl text-xs font-semibold border text-left transition-all ${
                paymentConfirmed && customerPayment.paymentStage === 'ADVANCE_RECEIVED'
                  ? 'bg-amber-50 border-amber-500 text-amber-950 ring-1 ring-amber-500'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300'
              }`}
            >
              <div className="font-bold">Partial Payment / Advance</div>
              <div className="text-[11px] opacity-80">Enter collected advance</div>
            </button>

            <button
              type="button"
              onClick={() => selectStage('PAYMENT_NOT_RECEIVED')}
              className={`px-3 py-2.5 rounded-xl text-xs font-semibold border text-left transition-all ${
                paymentConfirmed && customerPayment.paymentStage === 'PAYMENT_NOT_RECEIVED'
                  ? 'bg-slate-100 border-slate-600 text-slate-950 ring-1 ring-slate-500'
                  : 'bg-white border-slate-200 text-slate-700 hover:border-blue-300'
              }`}
            >
              <div className="font-bold flex items-center gap-1">
                <Clock className="w-3.5 h-3.5 text-slate-500" />
                Payment Not Received
              </div>
              <div className="text-[11px] opacity-80">₹0.00 collected yet</div>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {(
            [
              {
                id: 'UPI' as const,
                title: 'UPI Payment',
                desc: 'GPay, PhonePe, Paytm, BHIM or QR',
                icon: QrCode,
              },
              {
                id: 'Cash' as const,
                title: 'Cash Collection',
                desc: 'Cash received by Visit Chittorgarh coordinator',
                icon: Banknote,
              },
            ] as const
          ).map((opt) => {
            const Icon = opt.icon;
            const active = customerPayment.method === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() =>
                  onCustomerPaymentChange({ ...customerPayment, method: opt.id })
                }
                className={`flex items-center justify-between p-3 rounded-xl border text-left transition-all ${
                  active
                    ? 'bg-blue-50/80 border-blue-600 ring-1 ring-blue-500'
                    : 'bg-white border-slate-200 hover:border-blue-300'
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                      active ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="text-xs font-bold text-slate-900">{opt.title}</div>
                    <div className="text-[11px] text-slate-500">{opt.desc}</div>
                  </div>
                </div>
                {active && <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Amount Received (₹)
            </label>
            <NumericInput
              mode="decimal"
              value={customerPayment.amountReceived}
              onChangeValue={(next) => {
                if (next === null) {
                  onCustomerPaymentChange({
                    ...customerPayment,
                    amountReceived: null,
                    paymentStage:
                      customerPayment.paymentStage === 'PAYMENT_NOT_RECEIVED'
                        ? 'ADVANCE_RECEIVED'
                        : customerPayment.paymentStage,
                  });
                  return;
                }
                const nextPaise = Math.max(0, toPaise(next));
                const amt = fromPaise(nextPaise);
                onCustomerPaymentChange({
                  ...customerPayment,
                  amountReceived: amt,
                  paymentStage:
                    nextPaise <= 0
                      ? 'PAYMENT_NOT_RECEIVED'
                      : billingPaise > 0 && nextPaise >= billingPaise
                      ? 'FULL_PAYMENT_RECEIVED'
                      : 'ADVANCE_RECEIVED',
                });
              }}
              placeholder="Enter received (₹)"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
            />
            {customerPayment.amountReceived !== null &&
              receivedPaise > billingPaise &&
              billingPaise > 0 && (
                <p className="text-[10.5px] text-red-600 mt-1 font-medium">
                  Cannot exceed invoice total ({formatINR(finalCustomerBilling)}).
                </p>
              )}
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Balance Due (₹)
            </label>
            <div
              className={`w-full rounded-lg border px-3 py-2 text-xs font-mono font-bold ${
                balanceDue === 0
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-amber-50 border-amber-200 text-amber-800'
              }`}
            >
              {formatINR(balanceDue)}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Payment Date <span className="text-red-500">*</span>
            </label>
            <input
              type="date"
              value={customerPayment.paymentDate}
              onChange={(e) =>
                onCustomerPaymentChange({ ...customerPayment, paymentDate: e.target.value })
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {customerPayment.method === 'UPI' ? 'UPI Transaction / UTR Ref' : 'Cash Receipt Note'}
            </label>
            <input
              type="text"
              value={customerPayment.upiReference}
              onChange={(e) =>
                onCustomerPaymentChange({ ...customerPayment, upiReference: e.target.value })
              }
              placeholder={customerPayment.method === 'UPI' ? 'e.g. 432198761234' : 'Cash slip ref'}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Payment Remarks <span className="text-slate-400 font-normal">(Optional)</span>
          </label>
          <input
            type="text"
            value={customerPayment.remarks}
            onChange={(e) =>
              onCustomerPaymentChange({ ...customerPayment, remarks: e.target.value })
            }
            placeholder="e.g. Advance collected on arrival"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
          />
        </div>

        {(customerPayment.amountReceived ?? 0) > 0 && unpaidSupplierLiability > 0 && (
          <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-[11px] text-blue-950 flex items-start gap-2">
            <Wallet className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5" />
            <span>
              <strong>Cash Held vs Business Profit:</strong> Customer collection includes{' '}
              <strong className="font-mono">{formatINR(unpaidSupplierLiability)}</strong> still owed to suppliers (unpaid liability is never counted as business profit).
            </span>
          </div>
        )}

        {showValidation && errors.payment && (
          <p className="text-xs text-red-600 font-medium" role="alert">
            {errors.payment}
          </p>
        )}
      </div>

      {/* Progressive Optional Toggle for Supplier Payouts & Notes/Terms */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setShowSupplierAndNotes((p) => !p)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 px-3 py-1.5 rounded-lg transition-colors"
        >
          {showSupplierAndNotes
            ? 'Hide Supplier Payouts & Invoice Notes'
            : '+ Record Supplier Payouts, Terms & Remarks (Optional)'}
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${showSupplierAndNotes ? 'rotate-180' : ''}`}
          />
        </button>

        <button
          type="button"
          onClick={onSkipToReview}
          className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800"
        >
          <SkipForward className="w-3.5 h-3.5" />
          Skip to Review
        </button>
      </div>

      {showSupplierAndNotes && (
        <div ref={secondaryPanelRef} className="space-y-4">
          <SupplierPaymentSection
            payments={supplierPayments}
            onChange={onSupplierPaymentsChange}
          />

          <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Customer Invoice Notes (Printed on PDF)
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => onTextChange('notes', e.target.value)}
                placeholder="Thank you for choosing Visit Chittorgarh!"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              />
              <label className="block text-xs font-semibold text-slate-700 mt-2.5 mb-1">
                Terms &amp; Conditions (One bullet per line)
              </label>
              <textarea
                rows={3}
                value={terms.join('\n')}
                onChange={(e) =>
                  onTextChange(
                    'terms',
                    e.target.value
                      .split('\n')
                      .map((s) => s.trim())
                      .filter(Boolean)
                  )
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-amber-800 mb-1">
                Internal Coordinator Remarks (Never Printed on Customer Invoice)
              </label>
              <textarea
                rows={6}
                value={internalRemarks}
                onChange={(e) => onTextChange('internalRemarks', e.target.value)}
                placeholder="Internal notes on vendor rates, commission split, driver settlement..."
                className="w-full rounded-lg border border-amber-300 bg-amber-50/30 px-3 py-2 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
