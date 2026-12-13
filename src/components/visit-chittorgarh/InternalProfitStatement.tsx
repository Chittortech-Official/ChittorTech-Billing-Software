'use client';

import React from 'react';
import { Lock } from 'lucide-react';
import {
  formatAsiaKolkataDate,
  formatDateDDMMYYYY,
  formatINR,
} from '@/lib/billing/gstEngine';
import { VISIT_CHITTORGARH_BRAND } from '@/lib/visit-chittorgarh/serviceCatalog';
import type { VisitChittorgarhInvoice } from '@/lib/visit-chittorgarh/types';
import { FounderSignatureMark } from './FounderSignatureMark';

interface InternalProfitStatementProps {
  invoice: VisitChittorgarhInvoice;
}

/**
 * Strictly internal admin-only financial statement displaying agreed supplier costs,
 * realized profit, and Shri Sawariya Ji 5% net profit allocation.
 */
export function InternalProfitStatement({ invoice }: InternalProfitStatementProps) {
  const f = invoice.internalFinancials;
  const contribRate =
    invoice.partnershipPreview?.appliedContributionRate ?? f.sawariyaJiContributionRate ?? 5;

  return (
    <div
      id="visit-chittorgarh-internal-statement"
      className="w-[794px] bg-white text-slate-900 mx-auto p-10 border-2 border-amber-400 font-sans"
    >
      <div className="bg-amber-100 border border-amber-300 rounded-lg px-4 py-2 mb-6 flex items-center justify-between">
        <span className="text-xs font-extrabold uppercase tracking-widest text-amber-900 flex items-center gap-2">
          <Lock className="w-4 h-4" />
          CONFIDENTIAL — INTERNAL BUSINESS USE ONLY
        </span>
        <span className="text-[11px] font-semibold text-amber-800">
          Do NOT Share With Customers
        </span>
      </div>

      <div className="flex items-start justify-between border-b border-slate-200 pb-4 mb-5">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Visit Chittorgarh — Internal Profit & Contribution Statement
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Customer: <span className="font-semibold">{invoice.customerSnapshot.fullName}</span> • Visit Date: {formatDateDDMMYYYY(invoice.tourDetails.visitDate)}
          </p>
        </div>
        <div className="text-right">
          <div className="text-xs text-slate-500">Reference Invoice</div>
          <div className="text-base font-bold font-mono text-slate-900">
            {invoice.invoiceNumber}
          </div>
        </div>
      </div>

      {/* Service Margin Table */}
      <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 mb-2">
        Service-Wise Revenue vs Supplier Cost Breakdown
      </h2>
      <table className="w-full border-collapse text-xs mb-6">
        <thead>
          <tr className="bg-slate-800 text-white">
            <th className="py-2 px-3 text-left">Service</th>
            <th className="py-2 px-3 text-left">Provider (Internal)</th>
            <th className="py-2 px-3 text-right">Customer Bill</th>
            <th className="py-2 px-3 text-right">Supplier Cost</th>
            <th className="py-2 px-3 text-center">Cost Status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-200 border-b border-slate-200">
          {invoice.services.map((line) => (
            <tr key={line.id}>
              <td className="py-2.5 px-3 font-semibold text-slate-900">{line.serviceName}</td>
              <td className="py-2.5 px-3 text-slate-600">{line.supplierName || '—'}</td>
              <td className="py-2.5 px-3 text-right font-mono">
                {formatINR(line.customerLineTotal)}
              </td>
              <td className="py-2.5 px-3 text-right font-mono">
                {line.supplierCostAgreed === null
                  ? 'Unknown'
                  : formatINR(line.supplierCostAgreed)}
              </td>
              <td className="py-2.5 px-3 text-center">
                {line.supplierCostAgreed === null
                  ? 'Pending Quote'
                  : line.supplierCostConfirmed
                  ? 'Confirmed'
                  : 'Estimated'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Financial Totals Grid */}
      <div className="grid grid-cols-2 gap-4 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs">
        <div className="space-y-2">
          <Row label="Final Customer Billing" value={formatINR(invoice.finalCustomerBilling)} bold />
          <Row label="Customer Amount Received" value={formatINR(invoice.amountReceived)} />
          <Row label="Customer Balance Due" value={formatINR(invoice.balanceDue)} />
          <Row label="Confirmed Supplier Costs" value={formatINR(f.confirmedSupplierCosts)} />
          <Row label="Estimated Supplier Costs" value={formatINR(f.estimatedSupplierCosts)} />
          <Row label="Additional Business Expenses" value={formatINR(f.additionalBusinessExpenses)} />
        </div>

        <div className="space-y-2 border-l border-slate-200 pl-4">
          <Row label="Total Attributable Expenses" value={formatINR(f.totalAttributableExpenses)} bold />
          <Row label="Supplier Amount Paid" value={formatINR(f.totalSupplierAmountPaid)} />
          <Row label="Supplier Balance Pending" value={formatINR(f.supplierBalancePending)} />
          <Row
            label="Net Business Profit (Agreed)"
            value={
              f.expectedProfit !== null
                ? formatINR(f.expectedProfit)
                : 'Pending supplier cost confirmation'
            }
            bold
          />
          <Row
            label="Realized Cash Profit (Collected)"
            value={
              f.realizedProfit !== null
                ? formatINR(f.realizedProfit)
                : invoice.balanceDue > 0
                ? 'Awaiting full customer balance'
                : 'Pending supplier cost confirmation'
            }
            bold
          />
          <Row
            label={`Shri Sawariya Ji Contribution (${contribRate}%)`}
            value={
              f.sawariyaJiContribution !== null
                ? `${formatINR(f.sawariyaJiContribution)} (${
                    f.eligibleForContribution ? 'Calculated' : 'Zero Profit/Loss'
                  })`
                : 'Pending supplier cost confirmation'
            }
            bold
          />
          <Row
            label="Remaining Business Profit"
            value={
              f.remainingBusinessProfit !== null
                ? formatINR(f.remainingBusinessProfit)
                : 'Pending supplier cost confirmation'
            }
            bold
          />
        </div>
      </div>

      {f.internalRemarks && (
        <div className="mt-4 text-xs bg-amber-50 border border-amber-200 rounded-lg p-3">
          <span className="font-bold text-amber-900">Internal Coordinator Remarks: </span>
          <span className="text-slate-700">{f.internalRemarks}</span>
        </div>
      )}

      <div className="mt-5 pt-3 border-t border-slate-200 flex items-end justify-between text-[11px] text-slate-600">
        <div>
          <div className="font-semibold text-slate-800">
            Location: {VISIT_CHITTORGARH_BRAND.authorizationLocation}
          </div>
          <div className="text-[10px] text-slate-500">
            Internal accounting record • Revision {invoice.authorization?.revision || 1}
          </div>
        </div>
        <div className="text-right flex flex-col items-end">
          <FounderSignatureMark className="w-36 h-10 mb-1" />
          <div className="font-bold text-slate-900">
            {invoice.authorization?.signatoryName || VISIT_CHITTORGARH_BRAND.founderName}
          </div>
          <div className="text-[10px]">
            Date: {formatAsiaKolkataDate(invoice.authorization?.signingDate || invoice.issueDate)} • Electronically Authorized
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value, bold = false }: { label: string; value: string; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? 'font-bold text-slate-900' : 'text-slate-700'}`}>
      <span>{label}</span>
      <span className="font-mono">{value}</span>
    </div>
  );
}

