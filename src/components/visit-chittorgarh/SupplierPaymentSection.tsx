'use client';

import React from 'react';
import { EyeOff, Wallet } from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatINR } from '@/lib/billing/gstEngine';
import { fromPaise, toPaise } from '@/lib/visit-chittorgarh/calculator';
import type { VisitChittorgarhSupplierPaymentDraft, VisitPaymentMethod } from '@/lib/visit-chittorgarh/types';

interface SupplierPaymentSectionProps {
  payments: VisitChittorgarhSupplierPaymentDraft[];
  onChange: (next: VisitChittorgarhSupplierPaymentDraft[]) => void;
}

export function SupplierPaymentSection({
  payments,
  onChange,
}: SupplierPaymentSectionProps) {
  const updateRow = (
    idx: number,
    patch: Partial<VisitChittorgarhSupplierPaymentDraft>
  ) => {
    const copy = [...payments];
    copy[idx] = { ...copy[idx], ...patch };
    onChange(copy);
  };

  if (payments.length === 0) return null;

  return (
    <div className="bg-amber-50/40 border border-amber-300 rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200/80 pb-3">
        <div>
          <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <Wallet className="w-4 h-4 text-amber-700" />
            Internal Service Provider Payments
          </h4>
          <p className="text-xs text-slate-600 mt-0.5">
            Track UPI or Cash payouts made to drivers, guides, hotels, and ticket providers.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-1 rounded-full">
          <EyeOff className="w-3.5 h-3.5" />
          Internal Only
        </span>
      </div>

      <div className="space-y-3">
        {payments.map((row, idx) => {
          const pending = fromPaise(
            Math.max(0, toPaise(row.agreedCost) - toPaise(row.amountPaid ?? 0))
          );
          return (
            <div
              key={row.id}
              className="bg-white border border-amber-200 rounded-xl p-3.5 space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-bold text-slate-900">{row.serviceName}</span>
                  <span className="ml-2 text-[10px] font-semibold uppercase tracking-wider bg-slate-100 text-slate-600 px-2 py-0.5 rounded">
                    {row.supplierRole.replace('_', ' ')}
                  </span>
                  {row.supplierName && (
                    <span className="ml-2 text-[11px] font-medium text-amber-900">
                      • Provider: {row.supplierName}
                    </span>
                  )}
                </div>
                <div className="text-xs font-mono">
                  <span className="text-slate-500">Agreed: </span>
                  <span className="font-bold text-slate-900">{formatINR(row.agreedCost)}</span>
                  <span className="mx-2 text-slate-300">|</span>
                  <span className="text-slate-500">Pending: </span>
                  <span className="font-bold text-amber-700">{formatINR(pending)}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Amount Paid (₹)
                  </label>
                  <NumericInput
                    mode="decimal"
                    value={row.amountPaid}
                    onChangeValue={(next) =>
                      updateRow(idx, {
                        amountPaid: next === null ? null : fromPaise(Math.max(0, toPaise(next))),
                      })
                    }
                    placeholder="0.00"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Method
                  </label>
                  <select
                    value={row.method}
                    onChange={(e) =>
                      updateRow(idx, { method: e.target.value as VisitPaymentMethod })
                    }
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Payment Date
                  </label>
                  <input
                    type="date"
                    value={row.paymentDate}
                    onChange={(e) => updateRow(idx, { paymentDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    UPI / Ref Note
                  </label>
                  <input
                    type="text"
                    value={row.transactionRef}
                    onChange={(e) => updateRow(idx, { transactionRef: e.target.value })}
                    placeholder="UTR or cash voucher"
                    className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

