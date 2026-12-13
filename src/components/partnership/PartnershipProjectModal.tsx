'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { CheckCircle2, Info, X } from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatINR } from '@/lib/billing/gstEngine';
import { computePartnershipMetrics } from '@/lib/partnership/calculator';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';
import type {
  PartnershipContributionRecord,
  PartnershipProjectStatus,
  PartnershipRateAuthorizationInput,
} from '@/lib/partnership/types';
import { SawariyaJiConfirmationModal } from './SawariyaJiConfirmationModal';

interface PartnershipProjectModalProps {
  isOpen: boolean;
  editingRecord?: PartnershipContributionRecord | null;
  onClose: () => void;
  onSaved: (saved: PartnershipContributionRecord) => void;
}

export function PartnershipProjectModal({
  isOpen,
  editingRecord,
  onClose,
  onSaved,
}: PartnershipProjectModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);

  const today = new Date().toISOString().slice(0, 10);
  const [projectRef, setProjectRef] = useState('');
  const [projectName, setProjectName] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [workDescription, setWorkDescription] = useState('');
  const [receivedDate, setReceivedDate] = useState(today);
  const [completionDate, setCompletionDate] = useState(today);
  const [projectStatus, setProjectStatus] = useState<
    Exclude<PartnershipProjectStatus, 'CANCELLED'>
  >('COMPLETED');
  const [agreedAmount, setAgreedAmount] = useState<number | null>(null);
  const [paymentReceived, setPaymentReceived] = useState<number | null>(null);
  const [directExpenses, setDirectExpenses] = useState<number | null>(null);
  const [otherExpenses, setOtherExpenses] = useState<number | null>(null);
  const [remarks, setRemarks] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [showRateConfirmModal, setShowRateConfirmModal] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    setShowRateConfirmModal(false);
    if (editingRecord && editingRecord.originType === 'MANUAL_PROJECT') {
      setProjectRef(editingRecord.projectRef);
      setProjectName(editingRecord.projectName);
      setCustomerName(editingRecord.customerName);
      setWorkDescription(editingRecord.workDescription || '');
      setReceivedDate(editingRecord.activityDate || today);
      setCompletionDate(editingRecord.activityDate || today);
      setProjectStatus(
        editingRecord.projectStatus === 'CANCELLED'
          ? 'COMPLETED'
          : editingRecord.projectStatus
      );
      setAgreedAmount(editingRecord.agreedBillingAmount);
      setPaymentReceived(editingRecord.amountReceived);
      setDirectExpenses(editingRecord.supplierCosts);
      setOtherExpenses(editingRecord.additionalExpenses);
      setRemarks('');
    } else {
      setProjectRef('');
      setProjectName('');
      setCustomerName('');
      setWorkDescription('');
      setReceivedDate(today);
      setCompletionDate(today);
      setProjectStatus('COMPLETED');
      setAgreedAmount(null);
      setPaymentReceived(null);
      setDirectExpenses(null);
      setOtherExpenses(null);
      setRemarks('');
    }
  }, [isOpen, editingRecord, today]);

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

  const previewRate = editingRecord?.isExceptionalRate
    ? editingRecord.appliedContributionRate
    : 5;

  const liveCalc = useMemo(
    () =>
      computePartnershipMetrics({
        agreedBillingAmount: agreedAmount ?? 0,
        amountReceived: paymentReceived ?? 0,
        supplierCosts: directExpenses ?? 0,
        additionalExpenses: otherExpenses ?? 0,
        contributionPaid: editingRecord?.contributionPaid ?? 0,
        manualAdjustment: editingRecord?.manualAdjustment ?? 0,
        appliedContributionRate: previewRate,
        isExceptionalRate: previewRate < 5,
        isFinalized: projectStatus === 'COMPLETED',
      }),
    [
      agreedAmount,
      paymentReceived,
      directExpenses,
      otherExpenses,
      editingRecord,
      previewRate,
      projectStatus,
    ]
  );

  if (!isOpen) return null;

  const handleOpenConfirmation = () => {
    setErrorMsg('');
    if (projectName.trim().length < 2) {
      setErrorMsg('Project / work name is required.');
      return;
    }
    if (customerName.trim().length < 2) {
      setErrorMsg('Customer / client name is required.');
      return;
    }
    if (/^VC(-TEST)?\//i.test(projectRef.trim())) {
      setErrorMsg(
        'Cannot manually duplicate a Visit Chittorgarh invoice number. Tourism invoices synchronize automatically.'
      );
      return;
    }
    if (
      agreedAmount === null ||
      paymentReceived === null ||
      directExpenses === null ||
      otherExpenses === null
    ) {
      setErrorMsg(
        'Enter all project monetary values (type 0 explicitly where no cost/payment applies).'
      );
      return;
    }
    setShowRateConfirmModal(true);
  };

  const handleConfirmAndSave = async (rateAuth: PartnershipRateAuthorizationInput) => {
    setShowRateConfirmModal(false);
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await fetch('/api/partnership/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingRecord?.sourceProjectId || undefined,
          businessId: 'chittortech',
          projectRef: projectRef.trim(),
          projectName: projectName.trim(),
          customerName: customerName.trim(),
          workDescription: workDescription.trim(),
          receivedDate,
          completionDate,
          projectStatus,
          agreedAmount: fromPaise(Math.max(0, toPaise(agreedAmount ?? 0))),
          paymentReceived: fromPaise(Math.max(0, toPaise(paymentReceived ?? 0))),
          directExpenses: fromPaise(Math.max(0, toPaise(directExpenses ?? 0))),
          otherExpenses: fromPaise(Math.max(0, toPaise(otherExpenses ?? 0))),
          remarks: remarks.trim(),
          rateAuthorization: rateAuth,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        contribution?: PartnershipContributionRecord;
        error?: string;
      } | null;
      if (!res.ok || !data?.contribution) {
        setErrorMsg(data?.error || 'Failed to save manual partnership project.');
        return;
      }
      onSaved(data.contribution);
    } catch {
      setErrorMsg('Network error saving project entry.');
    } finally {
      setSaving(false);
    }
  };

  const initialAuthForModal: PartnershipRateAuthorizationInput | null =
    editingRecord?.isExceptionalRate
      ? {
          appliedContributionRate: editingRecord.appliedContributionRate,
          isExceptionalRate: true,
          exceptionReason: editingRecord.exceptionReason,
          historicalAgreementReference: editingRecord.historicalAgreementReference,
        }
      : null;

  return (
    <>
      <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
        <div
          ref={modalRef}
          className="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden my-auto"
        >
          <div className="px-6 py-4 border-b border-slate-200 bg-[#FFFBEB] flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                {editingRecord ? 'Edit Partnership Project' : 'Add Partnership Project / Work'} • ChittorTech
              </h3>
              <p className="text-[11px] text-[#B45309]">
                Authorized manual entry for ChittorTech &amp; historical deals (Defaults strictly to 5%)
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-6 max-h-[75vh] overflow-y-auto space-y-4 text-xs">
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 flex items-start gap-2 text-[11px] text-amber-900">
              <Info className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
              <span>
                Visit Chittorgarh tourism invoices synchronize automatically. Use this form strictly for
                ChittorTech projects or verified historical manual deals.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Project / Work Ref ID</label>
                <input
                  type="text"
                  value={projectRef}
                  readOnly={Boolean(editingRecord)}
                  onChange={(e) => setProjectRef(e.target.value)}
                  placeholder="Auto (e.g. SJP-CT/2026-27/001)"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono disabled:bg-slate-100"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Business Entity</label>
                <input
                  type="text"
                  readOnly
                  value="ChittorTech (Parent)"
                  className="w-full rounded-xl border border-slate-200 bg-slate-100 px-3 py-2 font-semibold text-slate-700"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Project Status</label>
                <select
                  value={projectStatus}
                  onChange={(e) =>
                    setProjectStatus(
                      e.target.value as Exclude<PartnershipProjectStatus, 'CANCELLED'>
                    )
                  }
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white"
                >
                  <option value="RECEIVED">Received</option>
                  <option value="IN_PROGRESS">In Progress</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="ON_HOLD">On Hold</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Project / Work Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder="Software / Enterprise deliverable title"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Customer / Client Name <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Client organization or person"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Project Received Date</label>
                <input
                  type="date"
                  value={receivedDate}
                  onChange={(e) => setReceivedDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  Completion / Settlement Date
                </label>
                <input
                  type="date"
                  value={completionDate}
                  onChange={(e) => setCompletionDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Work Description</label>
              <textarea
                rows={2}
                value={workDescription}
                onChange={(e) => setWorkDescription(e.target.value)}
                placeholder="Scope of work or deal summary..."
                className="w-full rounded-xl border border-slate-300 px-3 py-2 resize-none"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Agreed Value (₹)</label>
                <NumericInput
                  mode="decimal"
                  value={agreedAmount}
                  onChangeValue={setAgreedAmount}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Amount Received (₹)</label>
                <NumericInput
                  mode="decimal"
                  value={paymentReceived}
                  onChangeValue={setPaymentReceived}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Direct Costs (₹)</label>
                <NumericInput
                  mode="decimal"
                  value={directExpenses}
                  onChangeValue={setDirectExpenses}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Other Expenses (₹)</label>
                <NumericInput
                  mode="decimal"
                  value={otherExpenses}
                  onChangeValue={setOtherExpenses}
                  placeholder="0.00"
                  className="w-full rounded-xl border border-slate-300 px-2.5 py-2 font-mono"
                />
              </div>
            </div>

            <div className="rounded-xl border border-amber-200 bg-[#FFFBEB] p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
              <div>
                <span className="text-slate-500 block">Realized Net Profit</span>
                <strong className="font-mono text-slate-900">
                  {formatINR(liveCalc.netRealizedProfit)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Default Rate / Active</span>
                <strong className="font-mono text-[#B45309]">
                  {liveCalc.appliedContributionRate}% ({liveCalc.isExceptionalRate ? 'Exception' : 'Standard'})
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Calculated Contribution</span>
                <strong className="font-mono text-[#B45309]">
                  {formatINR(liveCalc.actualContributionAmount)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 block">Remaining Profit</span>
                <strong className="font-mono text-emerald-700">
                  {formatINR(liveCalc.remainingBusinessProfit)}
                </strong>
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-700 mb-1">Remarks</label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional internal audit remarks"
                className="w-full rounded-xl border border-slate-300 px-3 py-2"
              />
            </div>

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
                {errorMsg}
              </div>
            )}
          </div>

          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs">
            <span className="text-[11px] text-slate-500">
              Opens Shri Sawariya Ji Contribution Confirmation before saving.
            </span>
            <div className="flex items-center gap-2">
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
                onClick={handleOpenConfirmation}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white font-bold"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Review Contribution & Save'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <SawariyaJiConfirmationModal
        isOpen={showRateConfirmModal}
        titleContext={`ChittorTech Project — ${projectName || 'New Entry'}`}
        totalBilling={agreedAmount ?? 0}
        totalSupplierCosts={directExpenses ?? 0}
        additionalExpenses={otherExpenses ?? 0}
        amountReceived={paymentReceived ?? 0}
        initialRateAuthorization={initialAuthForModal}
        onCancel={() => setShowRateConfirmModal(false)}
        onConfirm={handleConfirmAndSave}
      />
    </>
  );
}

