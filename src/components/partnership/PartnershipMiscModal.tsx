'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { CheckCircle2, Coins, X } from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatINR } from '@/lib/billing/gstEngine';
import {
  PARTNERSHIP_COMMITMENT_RATE,
  calculateContributionPaiseForProfit,
} from '@/lib/partnership/calculator';
import type { PartnershipContributionRecord } from '@/lib/partnership/types';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';

interface PartnershipMiscModalProps {
  isOpen: boolean;
  editingRecord: PartnershipContributionRecord | null;
  onClose: () => void;
  onSaved: () => void;
}

const INCOME_CATEGORY_OPTIONS = [
  'Customer Tip',
  'Other Business Income',
  'Referral / Commission',
  'Cash Gift / Bonus',
  'Other Miscellaneous',
];

function getTodayIST(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function PartnershipMiscModal({
  isOpen,
  editingRecord,
  onClose,
  onSaved,
}: PartnershipMiscModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);

  const [incomeCategory, setIncomeCategory] = useState('Customer Tip');
  const [title, setTitle] = useState('');
  const [sourceFrom, setSourceFrom] = useState('');
  const [receivedDate, setReceivedDate] = useState(getTodayIST);
  const [amountReceived, setAmountReceived] = useState<number | null>(null);
  const [deductibleExpense, setDeductibleExpense] = useState<number | null>(0);
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<{
    message: string;
    existingRef: string;
    existingTitle: string;
    existingDate: string;
    existingAmount: number;
  } | null>(null);
  const submitGuardRef = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setSaving(false);
    setDuplicateWarning(null);
    submitGuardRef.current = false;
    setIdempotencyKey(`misc_idemp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`);

    if (editingRecord) {
      setIncomeCategory(editingRecord.incomeCategory || 'Customer Tip');
      setTitle(editingRecord.projectName || '');
      setSourceFrom(editingRecord.customerName || '');
      setReceivedDate(editingRecord.activityDate || getTodayIST());
      setAmountReceived(editingRecord.amountReceived);
      setDeductibleExpense(editingRecord.supplierCosts ?? 0);
      setRemarks(editingRecord.workDescription || '');
    } else {
      setIncomeCategory('Customer Tip');
      setTitle('');
      setSourceFrom('');
      setReceivedDate(getTodayIST());
      setAmountReceived(null);
      setDeductibleExpense(0);
      setRemarks('');
    }
  }, [isOpen, editingRecord]);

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
          { scale: 0.96, opacity: 0, y: 12 },
          { scale: 1, opacity: 1, y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, modalRef);
    return () => ctx.revert();
  }, [isOpen]);

  const preview = useMemo(() => {
    const grossPaise = Math.max(0, toPaise(amountReceived ?? 0));
    const expensePaise = Math.max(0, toPaise(deductibleExpense ?? 0));
    const netProfitPaise = grossPaise - expensePaise;
    const contributionPaise = calculateContributionPaiseForProfit(
      netProfitPaise,
      PARTNERSHIP_COMMITMENT_RATE
    );
    return {
      gross: fromPaise(grossPaise),
      expense: fromPaise(expensePaise),
      netProfit: fromPaise(netProfitPaise),
      contribution: fromPaise(contributionPaise),
      remaining: fromPaise(netProfitPaise - contributionPaise),
    };
  }, [amountReceived, deductibleExpense]);

  if (!isOpen) return null;

  const handleSave = async (allowDuplicate = false) => {
    if (submitGuardRef.current || saving) return;
    setErrorMsg('');
    if (!allowDuplicate) setDuplicateWarning(null);

    const trimmedTitle = title.trim() || incomeCategory;
    if (trimmedTitle.length < 2) {
      setErrorMsg('Please enter a brief description (at least 2 characters).');
      return;
    }
    if (amountReceived === null || !Number.isFinite(amountReceived) || amountReceived <= 0) {
      setErrorMsg('Please enter a valid received amount greater than ₹0.');
      return;
    }
    if (!receivedDate) {
      setErrorMsg('Please select the receipt date.');
      return;
    }

    const safeExpense =
      deductibleExpense !== null && Number.isFinite(deductibleExpense) && deductibleExpense >= 0
        ? deductibleExpense
        : 0;
    const cleanSource = sourceFrom.trim() || 'Direct / Other Income';

    submitGuardRef.current = true;
    setSaving(true);
    try {
      const res = await fetch('/api/partnership/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingRecord?.sourceProjectId || undefined,
          entryCategory: 'MISCELLANEOUS',
          incomeCategory,
          projectName: trimmedTitle,
          customerName: cleanSource,
          workDescription: remarks.trim(),
          receivedDate,
          completionDate: receivedDate,
          projectStatus: 'COMPLETED',
          agreedAmount: amountReceived,
          paymentReceived: amountReceived,
          directExpenses: safeExpense,
          otherExpenses: 0,
          remarks: remarks.trim(),
          idempotencyKey: idempotencyKey || undefined,
          allowDuplicate,
          rateAuthorization: {
            appliedContributionRate: 5,
            isExceptionalRate: false,
            explicitlyConfirmed: true,
          },
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        error?: string;
        duplicateWarning?: boolean;
        existingRef?: string;
        existingTitle?: string;
        existingDate?: string;
        existingAmount?: number;
      } | null;

      if (res.status === 409 && data?.duplicateWarning) {
        setDuplicateWarning({
          message:
            data.error ||
            'A similar entry with the same amount, date, and description already exists.',
          existingRef: data.existingRef || '',
          existingTitle: data.existingTitle || '',
          existingDate: data.existingDate || '',
          existingAmount: data.existingAmount ?? amountReceived,
        });
        return;
      }

      if (!res.ok) {
        setErrorMsg(data?.error || 'Failed to save miscellaneous entry.');
        return;
      }

      onSaved();
      onClose();
    } catch {
      setErrorMsg('Network error saving miscellaneous entry.');
    } finally {
      submitGuardRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div
        ref={modalRef}
        className="w-full max-w-xl rounded-2xl border border-amber-200 bg-white shadow-2xl overflow-hidden my-auto"
      >
        <div className="px-6 py-4 border-b border-amber-200/80 bg-[#FFFBEB] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-100 border border-amber-300 flex items-center justify-center text-[#B45309]">
              <Coins className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900">
                {editingRecord ? 'Edit Miscellaneous / Tip Entry' : 'Add Miscellaneous / Tip Income'}
              </h3>
              <p className="text-[11px] font-medium text-[#B45309]">
                Tips, outside business receipts &amp; extra earnings • Standard 5% Shri Sawariya Ji contribution
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close miscellaneous income modal"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 max-h-[78vh] overflow-y-auto space-y-4 text-xs">
          {/* Quick Category Pills */}
          <div>
            <label className="block font-bold text-slate-800 mb-1.5">Income Type</label>
            <div className="flex flex-wrap gap-1.5">
              {INCOME_CATEGORY_OPTIONS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setIncomeCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold transition-colors ${incomeCategory === cat
                      ? 'bg-amber-50 border-amber-400 text-[#B45309]'
                      : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Description / Title <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={`e.g. ${incomeCategory}`}
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Received From / Business (Optional)
              </label>
              <input
                type="text"
                value={sourceFrom}
                onChange={(e) => setSourceFrom(e.target.value)}
                placeholder="e.g. Tour Guest / Other Business"
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Amount Received (₹) <span className="text-rose-600">*</span>
              </label>
              <NumericInput
                mode="decimal"
                value={amountReceived}
                onChangeValue={setAmountReceived}
                placeholder="0.00"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono font-bold text-slate-900"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Expense if any (₹)
              </label>
              <NumericInput
                mode="decimal"
                value={deductibleExpense}
                onChangeValue={setDeductibleExpense}
                placeholder="0.00"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-800 mb-1">
                Receipt Date <span className="text-rose-600">*</span>
              </label>
              <input
                type="date"
                value={receivedDate}
                onChange={(e) => setReceivedDate(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold text-slate-800 mb-1">Remarks (Optional)</label>
            <input
              type="text"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Optional note about this tip or outside receipt"
              className="w-full rounded-xl border border-slate-300 px-3 py-2"
            />
          </div>

          {/* Live 5% Contribution Preview */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5 grid grid-cols-3 gap-3 text-[11px]">
            <div>
              <span className="text-slate-600 block">Net Income</span>
              <strong className="font-mono text-sm text-slate-900">
                {formatINR(preview.netProfit)}
              </strong>
            </div>
            <div>
              <span className="text-slate-600 block">Sawariya Ji (5%)</span>
              <strong className="font-mono text-sm text-[#B45309]">
                {formatINR(preview.contribution)}
              </strong>
            </div>
            <div>
              <span className="text-slate-600 block">Remaining Income</span>
              <strong className="font-mono text-sm text-emerald-700">
                {formatINR(preview.remaining)}
              </strong>
            </div>
          </div>

          {duplicateWarning && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 space-y-2 text-amber-950">
              <p className="font-bold text-xs">Possible Duplicate Entry Detected</p>
              <p className="text-[11px] leading-relaxed">
                {duplicateWarning.message} Existing record:{' '}
                <strong className="font-mono">{duplicateWarning.existingRef}</strong> —{' '}
                {duplicateWarning.existingTitle} ({duplicateWarning.existingDate},{' '}
                {formatINR(duplicateWarning.existingAmount)}).
              </p>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(true)}
                  className="px-3 py-1.5 rounded-lg bg-[#B45309] hover:bg-amber-800 text-white text-[11px] font-bold"
                >
                  Save Anyway (Separate Entry)
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setDuplicateWarning(null)}
                  className="px-3 py-1.5 rounded-lg border border-amber-300 bg-white text-amber-900 text-[11px] font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800 font-medium">
              {errorMsg}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700 hover:bg-slate-100"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave(false)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 disabled:opacity-60 text-white font-bold shadow-xs"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : editingRecord ? 'Update Entry (5%)' : 'Save & Apply 5%'}
          </button>
        </div>
      </div>
    </div>
  );
}

