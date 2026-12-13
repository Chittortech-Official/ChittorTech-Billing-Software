'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { ArrowLeft, CheckCircle2, Loader2, ShieldCheck, Wallet, X } from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatINR } from '@/lib/billing/gstEngine';
import type {
  PartnershipContributionRecord,
  PartnershipPaymentMethod,
} from '@/lib/partnership/types';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';

interface PartnershipPaymentModalProps {
  isOpen: boolean;
  contribution: PartnershipContributionRecord | null;
  availableContributions?: PartnershipContributionRecord[];
  onClose: () => void;
  onRecorded: () => void;
}

export function PartnershipPaymentModal({
  isOpen,
  contribution,
  availableContributions = [],
  onClose,
  onRecorded,
}: PartnershipPaymentModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const checkRef = useRef<HTMLDivElement>(null);

  const today = new Date().toISOString().slice(0, 10);
  const [selectedId, setSelectedId] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState(today);
  const [amount, setAmount] = useState<number | null>(null);
  const [method, setMethod] = useState<PartnershipPaymentMethod>('UPI');
  const [transactionRef, setTransactionRef] = useState('');
  const [templeReceiptNumber, setTempleReceiptNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');

  const [step, setStep] = useState<'form' | 'confirm' | 'success'>('form');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const activeTarget =
    contribution ||
    availableContributions.find((c) => c.id === selectedId) ||
    availableContributions.find((c) => c.pendingContribution > 0) ||
    null;

  useEffect(() => {
    if (!isOpen) return;
    setStep('form');
    setSaving(false);
    setErrorMsg('');
    setPaymentDate(today);
    setMethod('UPI');
    setTransactionRef('');
    setTempleReceiptNumber('');
    setRemarks('');
    setIdempotencyKey(`cpay_idemp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

    const initial =
      contribution || availableContributions.find((c) => c.pendingContribution > 0) || null;
    if (initial) {
      setSelectedId(initial.id);
      setAmount(initial.pendingContribution > 0 ? initial.pendingContribution : null);
    } else {
      setSelectedId('');
      setAmount(null);
    }
  }, [isOpen, contribution, availableContributions, today]);

  useEffect(() => {
    if (!isOpen || !modalRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (modalRef.current) {
        gsap.fromTo(
          modalRef.current,
          { scale: 0.96, opacity: 0, y: 10 },
          { scale: 1, opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, modalRef);
    return () => ctx.revert();
  }, [isOpen]);

  useEffect(() => {
    if (step !== 'success' || !checkRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (checkRef.current) {
        gsap.fromTo(
          checkRef.current,
          { scale: 0.4, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(1.7)' }
        );
      }
    }, checkRef);
    return () => ctx.revert();
  }, [step]);

  if (!isOpen) return null;

  const numericAmount = amount ?? 0;
  const outstanding = activeTarget?.pendingContribution ?? 0;

  const handleReview = () => {
    setErrorMsg('');
    if (!activeTarget) {
      setErrorMsg('Select a contribution entry with an outstanding balance.');
      return;
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      setErrorMsg('Enter a contribution payment amount greater than ₹0.00.');
      return;
    }
    if (toPaise(numericAmount) > toPaise(outstanding)) {
      setErrorMsg(
        `Amount cannot exceed outstanding contribution balance of ${formatINR(outstanding)}.`
      );
      return;
    }
    setStep('confirm');
  };

  const handleConfirmSave = async () => {
    if (!activeTarget) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/partnership/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          businessId: activeTarget.businessId,
          contributionId: activeTarget.id,
          paymentDate,
          amount: fromPaise(toPaise(numericAmount)),
          method,
          transactionRef: transactionRef.trim(),
          templeReceiptNumber: templeReceiptNumber.trim(),
          remarks: remarks.trim(),
          idempotencyKey,
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setErrorMsg(data?.error || 'Failed to save contribution payment.');
        setStep('form');
        return;
      }
      setStep('success');
      onRecorded();
    } catch {
      setErrorMsg('Network error saving contribution payment.');
      setStep('form');
    } finally {
      setSaving(false);
    }
  };

  const pendingTargets = availableContributions.filter((c) => c.pendingContribution > 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div
        ref={modalRef}
        className="w-full max-w-xl rounded-2xl border border-amber-200 bg-white shadow-2xl overflow-hidden my-auto"
      >
        <div className="px-6 py-4 border-b border-amber-200/80 bg-[#FFFBEB] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Wallet className="w-5 h-5 text-[#B45309]" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Record Sawariya Ji Contribution Payment
              </h3>
              <p className="text-[11px] text-[#B45309]">
                Transactional disbursement register • Supports partial and full settlement
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 text-xs space-y-4">
          {step === 'success' ? (
            <div className="py-6 text-center space-y-3">
              <div
                ref={checkRef}
                className="w-12 h-12 rounded-full bg-emerald-100 border border-emerald-300 flex items-center justify-center mx-auto text-emerald-700"
              >
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h4 className="text-base font-extrabold text-slate-900">
                Contribution Payment Recorded
              </h4>
              <p className="text-slate-600 max-w-md mx-auto">
                Recorded <strong>{formatINR(numericAmount)}</strong> via{' '}
                <strong>{method.replace('_', ' ')}</strong> for{' '}
                <strong className="font-mono">{activeTarget?.projectRef}</strong>.
              </p>
              <button
                type="button"
                onClick={onClose}
                className="mt-2 px-5 py-2 rounded-xl bg-slate-900 text-white font-bold"
              >
                Done
              </button>
            </div>
          ) : step === 'confirm' && activeTarget ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-300 bg-[#FFFBEB] p-4 space-y-2">
                <div className="flex items-center gap-2 font-bold text-slate-900">
                  <ShieldCheck className="w-4 h-4 text-[#D97706]" />
                  <span>Confirm Permanent Contribution Payment Entry</span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 pt-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">Business Workspace</span>
                    <strong className="text-slate-900">
                      {activeTarget.businessId === 'visit_chittorgarh'
                        ? 'Visit Chittorgarh'
                        : 'ChittorTech'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Reference / Invoice</span>
                    <strong className="font-mono text-slate-900">{activeTarget.projectRef}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Amount Being Recorded</span>
                    <strong className="font-mono text-emerald-700 text-sm">
                      {formatINR(numericAmount)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Remaining Pending After Save</span>
                    <strong className="font-mono text-[#B45309] text-sm">
                      {formatINR(fromPaise(Math.max(0, toPaise(outstanding) - toPaise(numericAmount))))}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Method &amp; UTR</span>
                    <strong className="text-slate-800">
                      {method} {transactionRef ? `• ${transactionRef}` : ''}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Temple Receipt No.</span>
                    <strong className="text-slate-800">{templeReceiptNumber || '—'}</strong>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Historical payment entries are immutable. Any future corrections must be recorded via
                audited reversal or adjustment entries.
              </p>
            </div>
          ) : (
            <>
              {!contribution && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Select Pending Contribution <span className="text-rose-600">*</span>
                  </label>
                  <select
                    value={selectedId}
                    onChange={(e) => {
                      const next = pendingTargets.find((c) => c.id === e.target.value);
                      setSelectedId(e.target.value);
                      if (next) setAmount(next.pendingContribution);
                    }}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white"
                  >
                    <option value="">Select pending invoice or project...</option>
                    {pendingTargets.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.projectRef} • {c.customerName} — Pending {formatINR(c.pendingContribution)} (
                        {c.appliedContributionRate}%)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {activeTarget && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">Reference</span>
                    <strong className="font-mono text-slate-900">{activeTarget.projectRef}</strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Authorized ({activeTarget.appliedContributionRate}%)</span>
                    <strong className="font-mono text-slate-900">
                      {formatINR(activeTarget.actualContributionAmount)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Already Paid</span>
                    <strong className="font-mono text-emerald-700">
                      {formatINR(activeTarget.contributionPaid)}
                    </strong>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Outstanding Due</span>
                    <strong className="font-mono text-[#B45309]">
                      {formatINR(activeTarget.pendingContribution)}
                    </strong>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Contribution Amount Paid (₹) <span className="text-rose-600">*</span>
                  </label>
                  <NumericInput
                    mode="decimal"
                    value={amount}
                    onChangeValue={setAmount}
                    placeholder="Enter payment amount (₹)"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Payment Date <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="date"
                    value={paymentDate}
                    onChange={(e) => setPaymentDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Payment Method</label>
                  <select
                    value={method}
                    onChange={(e) => setMethod(e.target.value as PartnershipPaymentMethod)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white"
                  >
                    <option value="UPI">UPI</option>
                    <option value="CASH">Cash / Temple Bhent</option>
                    <option value="BANK_TRANSFER">Bank Transfer</option>
                    <option value="OTHER">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Transaction Ref / UTR (Optional)
                  </label>
                  <input
                    type="text"
                    value={transactionRef}
                    onChange={(e) => setTransactionRef(e.target.value)}
                    placeholder="UTR or Bank Ref"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Temple Receipt Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={templeReceiptNumber}
                    onChange={(e) => setTempleReceiptNumber(e.target.value)}
                    placeholder="Optional receipt slip no."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Remarks</label>
                  <input
                    type="text"
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Optional notes"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              {errorMsg && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
                  {errorMsg}
                </div>
              )}
            </>
          )}
        </div>

        {step !== 'success' && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs">
            {step === 'confirm' ? (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setStep('form')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Edit Details
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleConfirmSave}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#B45309] hover:bg-amber-800 text-white font-bold"
                >
                  {saving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  {saving ? 'Saving Payment...' : 'Confirm & Save Payment'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!activeTarget || outstanding <= 0}
                  onClick={handleReview}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white font-bold disabled:opacity-40"
                >
                  Review &amp; Confirm Payment
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

