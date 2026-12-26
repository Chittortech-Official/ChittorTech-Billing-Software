'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import gsap from 'gsap';
import {
  CheckCircle2,
  Handshake,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatINR } from '@/lib/billing/gstEngine';
import {
  PARTNERSHIP_COMMITMENT_RATE,
  calculateContributionPaiseForProfit,
} from '@/lib/partnership/calculator';
import type { PartnershipRateAuthorizationInput } from '@/lib/partnership/types';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';

interface SawariyaJiConfirmationModalProps {
  isOpen: boolean;
  titleContext?: string;
  totalBilling: number;
  totalSupplierCosts: number;
  additionalExpenses: number;
  amountReceived?: number;
  hasUnknownSupplierCost?: boolean;
  hasEstimatedSupplierCost?: boolean;
  pendingSupplierCostCount?: number;
  serviceCompleted?: boolean;
  initialRateAuthorization?: PartnershipRateAuthorizationInput | null;
  onCancel: () => void;
  onConfirm: (auth: PartnershipRateAuthorizationInput) => void;
}

export function SawariyaJiConfirmationModal({
  isOpen,
  titleContext,
  totalBilling,
  totalSupplierCosts,
  additionalExpenses,
  amountReceived,
  hasUnknownSupplierCost = false,
  hasEstimatedSupplierCost = false,
  pendingSupplierCostCount = 0,
  onCancel,
  onConfirm,
}: SawariyaJiConfirmationModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || !dialogRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (dialogRef.current) {
        gsap.fromTo(
          dialogRef.current,
          { scale: 0.96, opacity: 0, y: 12 },
          { scale: 1, opacity: 1, y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, dialogRef);
    return () => ctx.revert();
  }, [isOpen]);

  const metrics = useMemo(() => {
    const billingPaise = Math.max(0, toPaise(totalBilling));
    const supplierPaise = Math.max(0, toPaise(totalSupplierCosts));
    const addExpPaise = Math.max(0, toPaise(additionalExpenses));
    const totalExpPaise = supplierPaise + addExpPaise;
    const netProfitPaise = billingPaise - totalExpPaise;
    const realizedPaise =
      amountReceived !== undefined ? Math.max(0, toPaise(amountReceived)) - totalExpPaise : netProfitPaise;

    const stdContribPaise = calculateContributionPaiseForProfit(
      netProfitPaise,
      PARTNERSHIP_COMMITMENT_RATE
    );

    return {
      billing: fromPaise(billingPaise),
      supplier: fromPaise(supplierPaise),
      additional: fromPaise(addExpPaise),
      netProfit: fromPaise(netProfitPaise),
      realizedProfit: fromPaise(realizedPaise),
      stdContribution: fromPaise(stdContribPaise),
      stdRemainingProfit: fromPaise(netProfitPaise - stdContribPaise),
    };
  }, [totalBilling, totalSupplierCosts, additionalExpenses, amountReceived]);

  if (!isOpen) return null;

  const handleConfirmStandard = () => {
    onConfirm({
      appliedContributionRate: 5,
      isExceptionalRate: false,
      explicitlyConfirmed: true,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div
        ref={dialogRef}
        className="w-full max-w-2xl rounded-2xl border border-amber-200 bg-white shadow-2xl overflow-hidden my-auto"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-amber-200/80 bg-[#FFFBEB] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-[#B45309]">
              <Handshake className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                Shri Sawariya Ji Contribution Confirmation
              </h3>
              <p className="text-[11px] font-medium text-[#B45309]">
                {titleContext || `Standard ${PARTNERSHIP_COMMITMENT_RATE}% Net Profit Commitment Verification`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs max-h-[78vh] overflow-y-auto">
          {/* Financial Profit Summary Strip */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <span className="text-[10.5px] text-slate-500 block">Total Customer Billing</span>
              <strong className="font-mono text-sm text-slate-900">{formatINR(metrics.billing)}</strong>
            </div>
            <div>
              <span className="text-[10.5px] text-slate-500 block">
                {hasUnknownSupplierCost
                  ? 'Known Supplier Costs'
                  : hasEstimatedSupplierCost
                  ? 'Supplier Costs (Incl. Estimate)'
                  : 'Total Supplier Costs'}
              </span>
              <strong className="font-mono text-sm text-rose-700">{formatINR(metrics.supplier)}</strong>
            </div>
            <div>
              <span className="text-[10.5px] text-slate-500 block">Additional Attributable Exp.</span>
              <strong className="font-mono text-sm text-rose-700">{formatINR(metrics.additional)}</strong>
            </div>
            <div>
              <span className="text-[10.5px] text-slate-500 block">Net Business Profit</span>
              <strong
                className={`font-mono text-sm ${
                  hasUnknownSupplierCost || hasEstimatedSupplierCost
                    ? 'text-amber-800'
                    : metrics.netProfit > 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {hasUnknownSupplierCost
                  ? 'Pending Cost Confirmation'
                  : hasEstimatedSupplierCost
                  ? `${formatINR(metrics.netProfit)} (Est.)`
                  : formatINR(metrics.netProfit)}
              </strong>
            </div>
            <div>
              <span className="text-[10.5px] text-slate-500 block">Standard Commitment Rate</span>
              <strong className="font-mono text-sm text-[#B45309]">
                {PARTNERSHIP_COMMITMENT_RATE}% of Eligible Net Profit
              </strong>
            </div>
            <div>
              <span className="text-[10.5px] text-slate-500 block">Standard {PARTNERSHIP_COMMITMENT_RATE}% Contribution</span>
              <strong className="font-mono text-sm text-[#B45309]">
                {hasUnknownSupplierCost
                  ? 'Pending Supplier Cost'
                  : formatINR(metrics.stdContribution)}
              </strong>
            </div>
          </div>

          {hasUnknownSupplierCost && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[11.5px] text-amber-950">
              {pendingSupplierCostCount} service(s) still have unknown/pending supplier costs.
              Authorize your contribution rate policy now (defaults strictly to {PARTNERSHIP_COMMITMENT_RATE}%); actual
              rupee liability stays Pending until supplier costs are entered.
            </div>
          )}

          <div className="rounded-xl border border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-500 p-4 flex items-start gap-3">
            <div className="mt-0.5 w-4 h-4 rounded-full border-2 border-emerald-600 bg-emerald-600 flex items-center justify-center shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-white" />
            </div>
            <div className="flex-1 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900 text-xs sm:text-sm">
                  Standard {PARTNERSHIP_COMMITMENT_RATE}% Shri Sawariya Ji Contribution
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                  <ShieldCheck className="w-3 h-3" /> Organization Policy
                </span>
              </div>
              <p className="text-[11px] text-slate-600">
                Applies standard {PARTNERSHIP_COMMITMENT_RATE}% to positive net profit ({formatINR(metrics.stdContribution)}). Remaining Business Profit:{' '}
                <strong className="font-mono text-slate-900">
                  {formatINR(metrics.stdRemainingProfit)}
                </strong>
                .
              </p>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirmStandard}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white font-bold shadow-xs"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            Confirm {PARTNERSHIP_COMMITMENT_RATE}% &amp; Continue
          </button>
        </div>
      </div>
    </div>
  );
}

