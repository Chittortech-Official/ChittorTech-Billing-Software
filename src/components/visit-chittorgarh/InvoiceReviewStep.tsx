'use client';

import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit2,
  EyeOff,
  FileCheck2,
  FileSignature,
  Lock,
  Sparkles,
} from 'lucide-react';
import {
  formatAsiaKolkataDate,
  formatDateDDMMYYYY,
  formatINR,
} from '@/lib/billing/gstEngine';
import { calculateVisitChittorgarhFinancials } from '@/lib/visit-chittorgarh/calculator';
import { VISIT_CHITTORGARH_BRAND } from '@/lib/visit-chittorgarh/serviceCatalog';
import type {
  VisitChittorgarhCustomerPaymentDraft,
  VisitChittorgarhServiceLineInput,
  VisitChittorgarhSupplierPaymentDraft,
  VisitChittorgarhTourDetails,
} from '@/lib/visit-chittorgarh/types';
import type { CustomerFormState } from './CustomerDetailsStep';
import { FounderSignatureMark } from './FounderSignatureMark';

interface InvoiceReviewStepProps {
  suggestedInvoiceNumber: string;
  issueDate: string;
  customer: CustomerFormState;
  tourDetails: VisitChittorgarhTourDetails;
  services: VisitChittorgarhServiceLineInput[];
  discountAmount: number | null;
  additionalCharges: number | null;
  additionalBusinessExpenses: number | null;
  serviceCompleted: boolean;
  appliedContributionRate?: number;
  customerPayment: VisitChittorgarhCustomerPaymentDraft;
  supplierPayments: VisitChittorgarhSupplierPaymentDraft[];
  existingAuthorizationDate?: string;
  onEditStep: (step: 1 | 2 | 3 | 4 | 5) => void;
  onGenerateClick: () => void;
  submitting: boolean;
  isEditingExisting: boolean;
}

export function InvoiceReviewStep({
  suggestedInvoiceNumber,
  issueDate,
  customer,
  tourDetails,
  services,
  discountAmount,
  additionalCharges,
  additionalBusinessExpenses,
  serviceCompleted,
  appliedContributionRate = 5,
  customerPayment,
  supplierPayments,
  existingAuthorizationDate,
  onEditStep,
  onGenerateClick,
  submitting,
  isEditingExisting,
}: InvoiceReviewStepProps) {
  const calc = calculateVisitChittorgarhFinancials({
    services,
    discountAmount: discountAmount ?? 0,
    additionalCharges: additionalCharges ?? 0,
    additionalBusinessExpenses: additionalBusinessExpenses ?? 0,
    amountReceived: customerPayment.amountReceived ?? 0,
    serviceCompleted,
    appliedContributionRate,
    supplierPayments: supplierPayments.map((s) => ({
      ...s,
      amountPaid: s.amountPaid ?? 0,
    })),
  });

  const zeroValueBlocked = calc.finalCustomerBilling <= 0;
  const canSubmit = !submitting && !zeroValueBlocked;

  const signingPreviewDate = formatAsiaKolkataDate(
    existingAuthorizationDate || new Date().toISOString()
  );

  return (
    <div className="space-y-5">
      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
          Step 6 of 6
        </span>
        <h3 className="text-base sm:text-lg font-bold text-slate-900">
          Final Review &amp; Generate Invoice
        </h3>
      </div>

      {zeroValueBlocked && (
        <div
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900 flex items-start gap-2.5"
        >
          <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
          <div>
            <strong>Zero-Value Draft Cannot Be Issued:</strong> The final payable invoice amount is ₹0.00. Return to{' '}
            <button
              type="button"
              onClick={() => onEditStep(4)}
              className="underline font-bold"
            >
              Step 04 Billing
            </button>{' '}
            to enter valid customer service pricing before issuing a commercial invoice.
          </div>
        </div>
      )}

      {/* SECTION A — CUSTOMER-FACING REVIEW */}
      <div className="bg-slate-50/50 border border-slate-200 rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h4 className="text-sm font-bold text-slate-900">
              Section A — Customer-Facing Invoice Summary
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Invoice Ref:{' '}
              <span className="font-mono font-bold text-slate-900">{suggestedInvoiceNumber}</span> •
              Issue Date: {formatDateDDMMYYYY(issueDate)}
            </p>
          </div>
          <span className="text-[11px] font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-full">
            Customer PDF Preview
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-1">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Customer Information
              </span>
              <button
                type="button"
                onClick={() => onEditStep(1)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
              >
                <Edit2 className="w-3 h-3" /> Edit
              </button>
            </div>
            <div className="font-bold text-slate-900 text-sm">{customer.fullName}</div>
            <div className="font-mono text-slate-700">
              {customer.dialCode} {customer.mobileNumber}
            </div>
            <div className="text-slate-600">
              {[customer.city, customer.stateProvince, customer.country].filter(Boolean).join(', ')}
            </div>
            {customer.email && <div className="text-slate-500">{customer.email}</div>}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-1">
            <div className="flex items-center justify-between mb-1">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Tour &amp; Visit Schedule
              </span>
              <button
                type="button"
                onClick={() => onEditStep(2)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:text-blue-800"
              >
                <Edit2 className="w-3 h-3" /> Edit
              </button>
            </div>
            <div className="font-bold text-slate-900">{tourDetails.destination}</div>
            <div className="text-slate-700">
              Visit Date:{' '}
              <span className="font-semibold">{formatDateDDMMYYYY(tourDetails.visitDate)}</span>
            </div>
            {(tourDetails.arrivalDate || tourDetails.departureDate) && (
              <div className="text-slate-600">
                Stay/Window:{' '}
                {tourDetails.arrivalDate ? formatDateDDMMYYYY(tourDetails.arrivalDate) : '—'} to{' '}
                {tourDetails.departureDate ? formatDateDDMMYYYY(tourDetails.departureDate) : '—'}
              </div>
            )}
            <div className="text-slate-600">
              Tourists: {tourDetails.touristCount ?? 'Not specified'}
            </div>
          </div>
        </div>

        {/* Itemized Customer Services */}
        <div className="border border-slate-200 rounded-lg overflow-hidden bg-white">
          <div className="bg-slate-100 px-3.5 py-2 flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700">
              Selected Services ({calc.services.length})
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => onEditStep(3)}
                className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-800"
              >
                <Edit2 className="w-3 h-3" /> Services
              </button>
              <button
                type="button"
                onClick={() => onEditStep(4)}
                className="inline-flex items-center gap-1 font-semibold text-blue-600 hover:text-blue-800"
              >
                <Edit2 className="w-3 h-3" /> Pricing
              </button>
            </div>
          </div>
          <div className="divide-y divide-slate-200 text-xs">
            {calc.services.map((line) => {
              const fortTicketCount =
                line.category === 'fort_tickets'
                  ? Number(
                      (line.details as { numberOfTickets?: number | null })?.numberOfTickets ??
                        line.quantity
                    )
                  : line.quantity;

              return (
                <div
                  key={line.id}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-white"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{line.serviceName}</span>
                    <span className="text-slate-500 ml-2">
                      (
                      {line.category === 'fort_tickets' && line.pricingMode === 'LUMP_SUM'
                        ? `${fortTicketCount} ${fortTicketCount === 1 ? 'Ticket' : 'Tickets'}`
                        : line.pricingMode === 'LUMP_SUM'
                        ? 'Fixed'
                        : `${line.quantity} × ${formatINR(line.customerUnitRate)}`}
                      )
                    </span>
                  </div>
                  <span className="font-mono font-bold text-slate-900">
                    {formatINR(line.customerLineTotal)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Customer Payment Summary */}
        <div className="flex flex-wrap items-center justify-between gap-4 bg-blue-50 border border-blue-200 rounded-xl p-4">
          <div className="text-xs space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-bold text-blue-900">
                Customer Payment ({customerPayment.method}):
              </span>
              <span className="font-mono font-bold text-emerald-700">
                {formatINR(calc.amountReceived)} received
              </span>
              <button
                type="button"
                onClick={() => onEditStep(5)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline ml-1"
              >
                <Edit2 className="w-3 h-3" /> Edit Payment
              </button>
            </div>
            <div className="text-blue-800">
              Balance Due:{' '}
              <span className="font-mono font-bold">{formatINR(calc.balanceDue)}</span>
              {customerPayment.upiReference && calc.amountReceived > 0
                ? ` • Ref: ${customerPayment.upiReference}`
                : ''}
            </div>
          </div>

          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wider font-bold text-blue-700">
              Final Invoice Total
            </div>
            <div className="text-xl font-extrabold font-mono text-blue-950">
              {formatINR(calc.finalCustomerBilling)}
            </div>
          </div>
        </div>
      </div>

      {/* SECTION B — AUTOMATIC ELECTRONIC AUTHORIZATION */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <FileSignature className="w-4 h-4 text-blue-600" />
              Section B — Automatic Electronic Authorization
            </h4>
            <p className="text-xs text-slate-500 mt-0.5">
              Applied automatically on invoice confirmation for {VISIT_CHITTORGARH_BRAND.founderName}.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            Electronically Authorized
          </span>
        </div>

        {/* Live Bottom-Right Authorization Preview Matching Customer A4 PDF */}
        <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50/50 p-4 flex justify-end">
          <div className="w-64 text-right flex flex-col items-end">
            <div className="text-[10px] text-slate-600 mb-1">
              Location: {VISIT_CHITTORGARH_BRAND.authorizationLocation}
            </div>
            <div className="py-1 flex items-center justify-end">
              <FounderSignatureMark className="w-44 h-12" />
            </div>
            <div className="w-full border-t border-slate-400 pt-2 text-[11px] space-y-0.5">
              <div className="font-bold text-slate-900">{VISIT_CHITTORGARH_BRAND.founderName}</div>
              <div className="text-slate-700 font-semibold">
                {VISIT_CHITTORGARH_BRAND.founderDesignation}
              </div>
              <div className="text-slate-600">For {VISIT_CHITTORGARH_BRAND.tradeName}</div>
              <div className="text-[10px] text-slate-600">
                Date: <span className="font-mono font-semibold">{signingPreviewDate}</span>
              </div>
              <div className="pt-0.5">
                <span className="inline-block rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[9.5px] font-bold text-emerald-800">
                  Electronically Authorized
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* SECTION C — INTERNAL FINANCIAL REVIEW */}
      <div className="bg-amber-50/40 border border-amber-300 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-200 pb-2.5">
          <div>
            <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-700" />
              Section C — Confidential Internal Business Review
            </h4>
            <p className="text-xs text-slate-600 mt-0.5">
              Saved only inside internal ledger. Never printed on Customer A4 PDF.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-amber-900 bg-amber-100 border border-amber-300 px-2.5 py-0.5 rounded-full">
            <EyeOff className="w-3.5 h-3.5" />
            Internal Only
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
          <StatTile label="Attributable Expenses" value={formatINR(calc.totalAttributableExpenses)} />
          <StatTile
            label="Supplier Paid / Bal"
            value={`${formatINR(calc.totalSupplierAmountPaid)} / ${formatINR(calc.supplierBalancePending)}`}
          />
          <StatTile
            label="Net Business Profit"
            value={
              calc.expectedProfit !== null
                ? formatINR(calc.expectedProfit)
                : 'Pending Cost'
            }
            highlight={
              calc.expectedProfit !== null
                ? calc.expectedProfit >= 0
                  ? 'emerald'
                  : 'red'
                : 'amber'
            }
          />
          <StatTile
            label="Realized Cash Profit"
            value={
              calc.realizedProfit !== null
                ? formatINR(calc.realizedProfit)
                : calc.balanceDue > 0
                ? 'Awaiting Customer Bal.'
                : 'Pending Cost'
            }
            highlight={
              calc.realizedProfit !== null
                ? calc.realizedProfit >= 0
                  ? 'emerald'
                  : 'red'
                : 'amber'
            }
          />
          <StatTile
            label={`Sawariya Ji (${appliedContributionRate}%)`}
            value={
              calc.sawariyaJiContribution !== null
                ? formatINR(calc.sawariyaJiContribution)
                : 'Pending Cost'
            }
            highlight="amber"
            icon={<Sparkles className="w-3.5 h-3.5 text-amber-600" />}
          />
        </div>
      </div>

      {/* Explicit Generate CTA */}
      <div className="flex justify-end">
        <button
          type="button"
          disabled={!canSubmit}
          onClick={onGenerateClick}
          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
        >
          <FileCheck2 className="w-4 h-4" />
          {isEditingExisting
            ? 'Update & Save Invoice'
            : 'Confirm & Generate Invoice'}
        </button>
      </div>
    </div>
  );
}

function StatTile({
  label,
  value,
  highlight = 'neutral',
  icon,
}: {
  label: string;
  value: string;
  highlight?: 'neutral' | 'emerald' | 'red' | 'amber';
  icon?: React.ReactNode;
}) {
  const tone = {
    neutral: 'bg-white border-slate-200 text-slate-900',
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    red: 'bg-red-50 border-red-200 text-red-900',
    amber: 'bg-amber-50 border-amber-300 text-amber-900',
  }[highlight];

  return (
    <div className={`rounded-lg border px-3 py-2.5 ${tone}`}>
      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider opacity-75">
        <span className="truncate">{label}</span>
        {icon}
      </div>
      <div className="text-xs sm:text-sm font-extrabold font-mono mt-1 truncate">{value}</div>
    </div>
  );
}
