'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { FilePlus2, Wallet, X } from 'lucide-react';
import { formatDateDDMMYYYY, formatINR } from '@/lib/billing/gstEngine';
import type {
  VisitChittorgarhCustomer,
  VisitChittorgarhInvoice,
} from '@/lib/visit-chittorgarh/types';

interface CustomerOutstandingInvoicesModalProps {
  customer: VisitChittorgarhCustomer | null;
  outstandingInvoices: VisitChittorgarhInvoice[];
  onCloseCreateNewInvoice: () => void;
  onSelectInvoiceForPayment: (invoice: VisitChittorgarhInvoice) => void;
  onDismiss: () => void;
}

export function CustomerOutstandingInvoicesModal({
  customer,
  outstandingInvoices,
  onCloseCreateNewInvoice,
  onSelectInvoiceForPayment,
  onDismiss,
}: CustomerOutstandingInvoicesModalProps) {
  const [selectedOption, setSelectedOption] = useState<'choice' | 'list'>('choice');
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!customer || outstandingInvoices.length === 0) return;
    setSelectedOption('choice');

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
  }, [customer, outstandingInvoices.length]);

  if (!customer || outstandingInvoices.length === 0) return null;

  const totalPendingBalance = outstandingInvoices.reduce(
    (sum, inv) => sum + inv.balanceDue,
    0
  );

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        ref={cardRef}
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
              Existing Customer Selected • {customer.fullName}
            </span>
            <h4 className="text-base font-bold text-slate-900 mt-0.5">
              What would you like to do for this customer?
            </h4>
            <p className="text-xs text-slate-600 mt-0.5">
              {outstandingInvoices.length} outstanding{' '}
              {outstandingInvoices.length === 1 ? 'invoice' : 'invoices'} found • Total Pending:{' '}
              <span className="font-mono font-bold text-amber-800">
                {formatINR(totalPendingBalance)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            className="p-1 text-slate-400 hover:text-slate-700"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Two Clear Options */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <button
              type="button"
              onClick={onCloseCreateNewInvoice}
              className="rounded-xl border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/50 p-4 text-left transition-all space-y-1.5"
            >
              <div className="flex items-center gap-2 font-bold text-slate-900 text-sm">
                <FilePlus2 className="w-4 h-4 text-blue-600 shrink-0" />
                Option A — Create New Invoice
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed">
                Start a new tourism booking reusing {customer.fullName}&apos;s saved profile without
                creating a duplicate customer.
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                if (outstandingInvoices.length === 1) {
                  onSelectInvoiceForPayment(outstandingInvoices[0]);
                } else {
                  setSelectedOption('list');
                }
              }}
              className={`rounded-xl border p-4 text-left transition-all space-y-1.5 ${
                selectedOption === 'list'
                  ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500'
                  : 'border-emerald-300 bg-emerald-50/40 hover:border-emerald-500 hover:bg-emerald-50'
              }`}
            >
              <div className="flex items-center gap-2 font-bold text-emerald-950 text-sm">
                <Wallet className="w-4 h-4 text-emerald-600 shrink-0" />
                Option B — Receive Pending Payment
              </div>
              <p className="text-[11px] text-emerald-800 leading-relaxed">
                {outstandingInvoices.length === 1
                  ? `Collect pending ${formatINR(outstandingInvoices[0].balanceDue)} against ${outstandingInvoices[0].invoiceNumber} directly.`
                  : `Select from ${outstandingInvoices.length} unpaid/partial invoices and collect payment directly.`}
              </p>
            </button>
          </div>

          {/* Pending Invoices Selection Table (shown when multiple outstanding invoices or inspected) */}
          {(selectedOption === 'list' || outstandingInvoices.length > 1) && (
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-50 px-3.5 py-2 border-b border-slate-200 font-bold text-slate-700">
                Select Invoice for Payment Collection
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-bold uppercase text-slate-600">
                      <th className="py-2 px-3">Invoice #</th>
                      <th className="py-2 px-3">Date</th>
                      <th className="py-2 px-3 text-right">Total Billed</th>
                      <th className="py-2 px-3 text-right">Received</th>
                      <th className="py-2 px-3 text-right">Outstanding</th>
                      <th className="py-2 px-3 text-center">Status</th>
                      <th className="py-2 px-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {outstandingInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono font-bold text-slate-900">
                          {inv.invoiceNumber}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {formatDateDDMMYYYY(inv.issueDate)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono">
                          {formatINR(inv.finalCustomerBilling)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-700">
                          {formatINR(inv.amountReceived)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-amber-800">
                          {formatINR(inv.balanceDue)}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span className="inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-50 text-amber-800 border-amber-200">
                            {inv.status === 'PARTIAL' ? 'PARTIALLY PAID' : inv.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            onClick={() => onSelectInvoiceForPayment(inv)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1 text-[11px] font-bold text-white"
                          >
                            <Wallet className="w-3 h-3" />
                            Receive Payment
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

