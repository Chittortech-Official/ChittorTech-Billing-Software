'use client';

import React, { useEffect, useState } from 'react';
import { Percent, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatINR } from '@/lib/billing/gstEngine';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';
import type {
  PartnershipContributionPaymentDoc,
  PartnershipContributionRecord,
  PartnershipRateAuthorizationInput,
} from '@/lib/partnership/types';
import { SawariyaJiConfirmationModal } from './SawariyaJiConfirmationModal';

interface PartnershipAdjustmentModalProps {
  isOpen: boolean;
  mode: 'RATE' | 'ADJUST_LIABILITY' | 'REVERSE_PAYMENT';
  contribution: PartnershipContributionRecord | null;
  targetPayment?: PartnershipContributionPaymentDoc | null;
  onClose: () => void;
  onCompleted: () => void;
}

export function PartnershipAdjustmentModal({
  isOpen,
  mode,
  contribution,
  targetPayment,
  onClose,
  onCompleted,
}: PartnershipAdjustmentModalProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [reason, setReason] = useState('');
  const [delta, setDelta] = useState<number | null>(null);
  const [adjDate, setAdjDate] = useState(today);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setReason('');
    setDelta(null);
    setAdjDate(today);
    setErrorMsg('');
    setSaving(false);
    setIdempotencyKey(`padj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  }, [isOpen, today]);

  if (!isOpen || !contribution) return null;

  if (mode === 'RATE') {
    const handleConfirmRate = async (rateAuth: PartnershipRateAuthorizationInput) => {
      setSaving(true);
      setErrorMsg('');
      try {
        const res = await fetch('/api/partnership/payments', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actionType: 'AUTHORIZE_RATE',
            businessId: contribution.businessId,
            contributionId: contribution.id,
            rateAuthorization: rateAuth,
            idempotencyKey,
          }),
        });
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        if (!res.ok) {
          setErrorMsg(data?.error || 'Failed to update contribution rate.');
          return;
        }
        onCompleted();
        onClose();
      } catch {
        setErrorMsg('Network error updating contribution rate.');
      } finally {
        setSaving(false);
      }
    };

    return (
      <SawariyaJiConfirmationModal
        isOpen={isOpen}
        titleContext={`Rate Authorization — ${contribution.projectRef}`}
        totalBilling={contribution.agreedBillingAmount}
        totalSupplierCosts={contribution.supplierCosts}
        additionalExpenses={contribution.additionalExpenses}
        amountReceived={contribution.amountReceived}
        initialRateAuthorization={
          contribution.isExceptionalRate
            ? {
                appliedContributionRate: contribution.appliedContributionRate,
                isExceptionalRate: true,
                exceptionReason: contribution.exceptionReason,
                historicalAgreementReference: contribution.historicalAgreementReference,
              }
            : null
        }
        onCancel={onClose}
        onConfirm={handleConfirmRate}
      />
    );
  }

  const handleSubmitAdjustment = async () => {
    setErrorMsg('');
    if (reason.trim().length < 4) {
      setErrorMsg('A clear audit reason (minimum 4 characters) is mandatory.');
      return;
    }

    if (mode === 'ADJUST_LIABILITY' && (delta === null || delta === undefined || !Number.isFinite(delta))) {
      setErrorMsg('Enter a valid non-empty adjustment amount (₹).');
      return;
    }

    setSaving(true);
    try {
      const payload =
        mode === 'REVERSE_PAYMENT' && targetPayment
          ? {
              actionType: 'REVERSE_PAYMENT',
              businessId: contribution.businessId,
              contributionId: contribution.id,
              targetPaymentId: targetPayment.id,
              adjustmentDate: adjDate,
              reason: reason.trim(),
              idempotencyKey,
            }
          : {
              actionType: 'ADJUST_LIABILITY',
              businessId: contribution.businessId,
              contributionId: contribution.id,
              adjustmentDate: adjDate,
              manualAdjustmentDelta: fromPaise(toPaise(delta ?? 0)),
              reason: reason.trim(),
              idempotencyKey,
            };

      const res = await fetch('/api/partnership/payments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setErrorMsg(data?.error || 'Adjustment failed.');
        return;
      }
      onCompleted();
      onClose();
    } catch {
      setErrorMsg('Network error submitting adjustment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl border border-amber-200 bg-white shadow-2xl overflow-hidden text-xs">
        <div className="px-6 py-4 border-b border-slate-200 bg-[#FFFBEB] flex items-center justify-between">
          <div className="flex items-center gap-2">
            {mode === 'REVERSE_PAYMENT' ? (
              <RotateCcw className="w-4 h-4 text-rose-600" />
            ) : (
              <SlidersHorizontal className="w-4 h-4 text-[#B45309]" />
            )}
            <h3 className="text-sm font-bold text-slate-900">
              {mode === 'REVERSE_PAYMENT'
                ? 'Audited Payment Reversal'
                : 'Audited Contribution Liability Adjustment'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
            <p className="font-bold text-slate-900">
              {contribution.projectRef} — {contribution.customerName}
            </p>
            <p className="text-slate-600">
              Authorized Contribution ({contribution.appliedContributionRate}%):{' '}
              <strong className="font-mono">{formatINR(contribution.actualContributionAmount)}</strong>{' '}
              • Paid: <strong className="font-mono">{formatINR(contribution.contributionPaid)}</strong>
            </p>
            {mode === 'REVERSE_PAYMENT' && targetPayment && (
              <p className="text-rose-700 font-semibold">
                Reversing Payment Entry {targetPayment.id}: {formatINR(targetPayment.amount)} ({targetPayment.method})
              </p>
            )}
          </div>

          {mode === 'ADJUST_LIABILITY' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Adjustment Delta (₹, +/-)
                </label>
                <NumericInput
                  mode="decimal"
                  allowNegative
                  value={delta}
                  onChangeValue={setDelta}
                  placeholder="e.g. 50.00 or -50.00"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Effective Date</label>
                <input
                  type="date"
                  value={adjDate}
                  onChange={(e) => setAdjDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block font-bold text-slate-700 mb-1">
              Mandatory Audit Reason <span className="text-rose-600">*</span>
            </label>
            <textarea
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this reversal or adjustment is being recorded..."
              className="w-full rounded-xl border border-slate-300 px-3 py-2 resize-none"
            />
          </div>

          <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <Percent className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            Original historical payment records are never deleted or silently edited.
          </p>

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-rose-800">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSubmitAdjustment}
            className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
          >
            {saving ? 'Recording Audit Entry...' : 'Confirm & Record Adjustment'}
          </button>
        </div>
      </div>
    </div>
  );
}

