'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Handshake,
  ShieldCheck,
  X,
} from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatINR } from '@/lib/billing/gstEngine';
import {
  EXCEPTIONAL_RATE_WARNING_MESSAGE,
  PARTNERSHIP_COMMITMENT_RATE,
  calculateContributionPaiseForProfit,
} from '@/lib/partnership/calculator';
import { roundHalfAwayFromZero } from '@/lib/numericInput';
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
  serviceCompleted = true,
  initialRateAuthorization,
  onCancel,
  onConfirm,
}: SawariyaJiConfirmationModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const optionBRef = useRef<HTMLDivElement>(null);
  const warningRef = useRef<HTMLDivElement>(null);

  const [selectedOption, setSelectedOption] = useState<'A' | 'B'>('A');
  const [exceptionalRate, setExceptionalRate] = useState<number | null>(2);
  const [exceptionReason, setExceptionReason] = useState<string>('');
  const [historicalAgreementRef, setHistoricalAgreementRef] = useState<string>('');
  const [formError, setFormError] = useState<string>('');
  const [showReducedWarning, setShowReducedWarning] = useState<boolean>(false);

  // Strict default: Option A (5%) on every new transaction unless editing an already-saved exceptional deal
  useEffect(() => {
    if (!isOpen) return;
    setFormError('');
    setShowReducedWarning(false);

    if (
      initialRateAuthorization?.isExceptionalRate &&
      typeof initialRateAuthorization.appliedContributionRate === 'number' &&
      initialRateAuthorization.appliedContributionRate > 0 &&
      initialRateAuthorization.appliedContributionRate < PARTNERSHIP_COMMITMENT_RATE
    ) {
      setSelectedOption('B');
      setExceptionalRate(initialRateAuthorization.appliedContributionRate);
      setExceptionReason(initialRateAuthorization.exceptionReason || '');
      setHistoricalAgreementRef(initialRateAuthorization.historicalAgreementReference || '');
    } else {
      setSelectedOption('A');
      setExceptionalRate(2);
      setExceptionReason('');
      setHistoricalAgreementRef('');
    }
  }, [isOpen, initialRateAuthorization]);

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

  useEffect(() => {
    if (!isOpen || selectedOption !== 'B' || !optionBRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (optionBRef.current) {
        gsap.fromTo(
          optionBRef.current,
          { opacity: 0, y: 8 },
          { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, optionBRef);
    return () => ctx.revert();
  }, [isOpen, selectedOption]);

  useEffect(() => {
    if (!showReducedWarning || !warningRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (warningRef.current) {
        gsap.fromTo(
          warningRef.current,
          { opacity: 0, x: 14 },
          { opacity: 1, x: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, warningRef);
    return () => ctx.revert();
  }, [showReducedWarning]);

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

    const parsedExcRate = exceptionalRate ?? NaN;
    const validExcRate =
      exceptionalRate !== null &&
      Number.isFinite(parsedExcRate) &&
      parsedExcRate > 0 &&
      parsedExcRate < PARTNERSHIP_COMMITMENT_RATE;
    const excContribPaise = validExcRate
      ? calculateContributionPaiseForProfit(netProfitPaise, parsedExcRate)
      : 0;

    const effectiveContribPaise = selectedOption === 'B' && validExcRate ? excContribPaise : stdContribPaise;
    const remainingProfitPaise = netProfitPaise - effectiveContribPaise;

    return {
      billing: fromPaise(billingPaise),
      supplier: fromPaise(supplierPaise),
      additional: fromPaise(addExpPaise),
      netProfit: fromPaise(netProfitPaise),
      realizedProfit: fromPaise(realizedPaise),
      stdContribution: fromPaise(stdContribPaise),
      excContribution: fromPaise(excContribPaise),
      stdRemainingProfit: fromPaise(netProfitPaise - stdContribPaise),
      excRemainingProfit: fromPaise(netProfitPaise - excContribPaise),
      effectiveContribution: fromPaise(effectiveContribPaise),
      remainingProfit: fromPaise(remainingProfitPaise),
      parsedExcRate,
      validExcRate,
    };
  }, [totalBilling, totalSupplierCosts, additionalExpenses, amountReceived, exceptionalRate, selectedOption]);

  if (!isOpen) return null;

  const handlePrimaryContinue = () => {
    setFormError('');
    if (selectedOption === 'A') {
      onConfirm({
        appliedContributionRate: 5,
        isExceptionalRate: false,
        explicitlyConfirmed: true,
      });
      return;
    }

    if (!metrics.validExcRate) {
      setFormError('Enter a valid positive contribution percentage strictly below 5% (e.g. 2%).');
      return;
    }
    if (exceptionReason.trim().length < 4) {
      setFormError('Reason is mandatory whenever applying a reduced contribution percentage.');
      return;
    }

    setShowReducedWarning(true);
  };

  const handleConfirmExceptional = () => {
    onConfirm({
      appliedContributionRate: roundHalfAwayFromZero(metrics.parsedExcRate * 100) / 100,
      isExceptionalRate: true,
      exceptionReason: exceptionReason.trim(),
      historicalAgreementReference: historicalAgreementRef.trim() || undefined,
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
                {titleContext || 'Standard 5% Net Profit Commitment Verification'}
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
              <span className="text-[10.5px] text-slate-500 block">Standard 5% Contribution</span>
              <strong className="font-mono text-sm text-[#B45309]">
                {hasUnknownSupplierCost || hasEstimatedSupplierCost || !serviceCompleted
                  ? 'Pending Calculation'
                  : formatINR(metrics.stdContribution)}
              </strong>
            </div>
          </div>

          {(hasUnknownSupplierCost || hasEstimatedSupplierCost || !serviceCompleted) && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-[11.5px] text-amber-950">
              {hasUnknownSupplierCost
                ? `${pendingSupplierCostCount} service(s) still have unknown/pending supplier costs. Authorize your contribution rate policy now (defaults strictly to 5%); actual rupee liability stays Pending until all supplier costs & delivery are confirmed.`
                : hasEstimatedSupplierCost
                ? 'One or more supplier costs are Estimated only. Authorize your contribution rate policy now; final contribution will be calculated automatically once supplier costs are confirmed.'
                : 'Services are marked not yet completed. Authorized contribution will remain Provisional until completion and payment settlement.'}
            </div>
          )}

          {!showReducedWarning ? (
            <div className="space-y-3">
              {/* Option A: Standard 5% (Always Default) */}
              <button
                type="button"
                onClick={() => {
                  setSelectedOption('A');
                  setFormError('');
                }}
                className={`w-full text-left rounded-xl border p-4 transition-all flex items-start gap-3 ${
                  selectedOption === 'A'
                    ? 'border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-500'
                    : 'border-slate-200 bg-white hover:border-slate-300'
                }`}
              >
                <div
                  className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                    selectedOption === 'A' ? 'border-emerald-600 bg-emerald-600' : 'border-slate-400'
                  }`}
                >
                  {selectedOption === 'A' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 text-xs sm:text-sm">
                      Option A — Confirm Standard 5% Contribution
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 text-[10px] font-bold text-emerald-800">
                      <ShieldCheck className="w-3 h-3" /> Default Organization Policy
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Applies standard 5% to positive net profit ({formatINR(metrics.stdContribution)}). Remaining Business Profit:{' '}
                    <strong className="font-mono text-slate-900">
                      {formatINR(metrics.stdRemainingProfit)}
                    </strong>
                    .
                  </p>
                </div>
              </button>

              {/* Option B: Exceptional Lower Contribution Rate */}
              <div
                className={`rounded-xl border transition-all ${
                  selectedOption === 'B'
                    ? 'border-amber-500 bg-[#FFFBEB]/60 ring-1 ring-amber-400'
                    : 'border-slate-200 bg-white hover:border-amber-300'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setSelectedOption('B');
                    setFormError('');
                  }}
                  className="w-full text-left p-4 flex items-start gap-3"
                >
                  <div
                    className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 ${
                      selectedOption === 'B' ? 'border-amber-600 bg-amber-600' : 'border-slate-400'
                    }`}
                  >
                    {selectedOption === 'B' && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                  </div>
                  <div className="flex-1 space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 text-xs sm:text-sm">
                        Option B — Apply Exceptional Lower Contribution Rate
                      </span>
                      <span className="rounded-full bg-amber-100 border border-amber-300 px-2.5 py-0.5 text-[10px] font-bold text-[#B45309]">
                        Historical Exception Only
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600">
                      Use only for pre-agreed historical deals (e.g., 2%). Applies strictly to this transaction.
                    </p>
                  </div>
                </button>

                {selectedOption === 'B' && (
                  <div ref={optionBRef} className="px-4 pb-4 pt-2 border-t border-amber-200/70 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">
                          Exceptional Contribution % <span className="text-rose-600">*</span>
                        </label>
                        <NumericInput
                          mode="decimal"
                          value={exceptionalRate}
                          onChangeValue={(next) => {
                            setExceptionalRate(next);
                            setFormError('');
                          }}
                          placeholder="e.g. 2"
                          className="w-full rounded-xl border border-amber-300 bg-white px-3 py-2 font-mono font-bold text-slate-900"
                        />
                        <span className="text-[10px] text-slate-500 mt-0.5 block">
                          Must be greater than 0% and strictly below 5%.
                        </span>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-800 mb-1">
                          Historical Agreement Reference (Optional)
                        </label>
                        <input
                          type="text"
                          value={historicalAgreementRef}
                          onChange={(e) => setHistoricalAgreementRef(e.target.value)}
                          placeholder="e.g. Historical Deal #1 / Ref Note"
                          className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-slate-800 mb-1">
                        Mandatory Reason for Reduced Rate <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="text"
                        value={exceptionReason}
                        onChange={(e) => {
                          setExceptionReason(e.target.value);
                          setFormError('');
                        }}
                        placeholder="Specify historical partnership agreement rationale..."
                        className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2"
                      />
                    </div>

                    <div className="rounded-xl border border-amber-200 bg-white p-3 grid grid-cols-2 gap-3 text-[11px]">
                      <div>
                        <span className="text-slate-500 block">
                          Recalculated Contribution ({metrics.validExcRate ? metrics.parsedExcRate : '—'}%)
                        </span>
                        <strong className="font-mono text-sm text-[#B45309]">
                          {formatINR(metrics.excContribution)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Remaining Business Profit</span>
                        <strong className="font-mono text-sm text-emerald-700">
                          {formatINR(metrics.excRemainingProfit)}
                        </strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div
              ref={warningRef}
              className="rounded-xl border-2 border-amber-400 bg-[#FFFBEB] p-5 space-y-4"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-6 h-6 text-[#D97706] shrink-0 mt-0.5" />
                <div className="space-y-2">
                  <h4 className="text-sm font-extrabold text-slate-900">
                    Confirm Exceptional Lower Contribution Rate ({metrics.parsedExcRate}%)
                  </h4>
                  <p className="text-xs text-slate-800 leading-relaxed">
                    {EXCEPTIONAL_RATE_WARNING_MESSAGE}
                  </p>
                </div>
              </div>

              <div className="rounded-lg border border-amber-200 bg-white p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div>
                  <span className="text-slate-500 block">Authorized Rate</span>
                  <strong className="font-mono text-[#B45309]">
                    {metrics.parsedExcRate}% (Standard: 5%)
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Contribution Amount</span>
                  <strong className="font-mono text-slate-900">{formatINR(metrics.excContribution)}</strong>
                </div>
                <div>
                  <span className="text-slate-500 block">Reason</span>
                  <strong className="text-slate-800">{exceptionReason}</strong>
                </div>
              </div>
            </div>
          )}

          {formError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 font-medium">
              {formError}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
          {showReducedWarning ? (
            <>
              <button
                type="button"
                onClick={() => setShowReducedWarning(false)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-100"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Go Back
              </button>
              <button
                type="button"
                onClick={handleConfirmExceptional}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#B45309] hover:bg-amber-800 text-white font-bold shadow-xs"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Confirm Exceptional Contribution
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handlePrimaryContinue}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white font-bold shadow-xs"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {selectedOption === 'A'
                  ? 'Confirm 5% & Continue'
                  : 'Review Exceptional Rate'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

