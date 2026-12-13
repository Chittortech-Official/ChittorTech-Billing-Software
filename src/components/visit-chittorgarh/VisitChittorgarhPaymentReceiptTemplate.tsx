'use client';

import React from 'react';
import {
  formatAsiaKolkataDate,
  formatDateDDMMYYYY,
  formatINR,
} from '@/lib/billing/gstEngine';
import { VISIT_CHITTORGARH_BRAND } from '@/lib/visit-chittorgarh/serviceCatalog';
import type {
  VisitChittorgarhInvoice,
  VisitChittorgarhReceiptDoc,
} from '@/lib/visit-chittorgarh/types';
import { FounderSignatureMark } from './FounderSignatureMark';

interface VisitChittorgarhPaymentReceiptTemplateProps {
  invoice: VisitChittorgarhInvoice;
  receipt: VisitChittorgarhReceiptDoc;
}

/**
 * Customer-safe A4 Payment Receipt template strictly linked to an existing invoice.
 * Excludes all supplier costs, internal profit, and Sawariya Ji contribution records.
 */
export function VisitChittorgarhPaymentReceiptTemplate({
  invoice,
  receipt,
}: VisitChittorgarhPaymentReceiptTemplateProps) {
  const auth = invoice.authorization;
  const founderName = auth?.signatoryName || VISIT_CHITTORGARH_BRAND.founderName;
  const founderDesignation = auth?.designation || VISIT_CHITTORGARH_BRAND.founderDesignation;
  const orgName = auth?.organization || VISIT_CHITTORGARH_BRAND.tradeName;
  const signingDateFormatted = auth?.signingDate
    ? formatAsiaKolkataDate(auth.signingDate)
    : formatAsiaKolkataDate(receipt.paymentDate);

  const prevReceived =
    receipt.previousReceivedAmount ?? Math.max(0, invoice.amountReceived - receipt.amount);
  const totalPaid = receipt.totalPaidToDate ?? invoice.amountReceived;
  const remaining = receipt.remainingBalance ?? invoice.balanceDue;
  const receiptStatusLabel = remaining <= 0 ? 'PAID IN FULL' : 'PARTIALLY PAID';

  return (
    <div
      id="visit-chittorgarh-payment-receipt-a4"
      className="bg-white text-slate-900 w-[794px] mx-auto border border-slate-200 shadow-sm font-sans relative overflow-hidden"
    >
      <div className="h-2 bg-gradient-to-r from-[#0F172A] via-[#1D4ED8] to-[#D97706]" />

      <div className="p-8 space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between gap-6 border-b border-slate-200 pb-5">
          <div className="flex items-start gap-4">
            <img
              src={VISIT_CHITTORGARH_BRAND.logoUrl}
              alt="Visit Chittorgarh Official Logo"
              className="w-20 h-20 object-contain shrink-0"
            />
            <div className="space-y-1">
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">
                {VISIT_CHITTORGARH_BRAND.tradeName}
              </h1>
              <p className="text-xs font-semibold text-blue-700">
                {VISIT_CHITTORGARH_BRAND.headerSubtitle}
              </p>
              <p className="text-[11px] font-medium text-slate-600">
                {VISIT_CHITTORGARH_BRAND.initiativeLabel}
              </p>
            </div>
          </div>

          <div className="text-right space-y-1.5 shrink-0">
            <span className="inline-block px-3 py-1 rounded-full text-[10px] font-extrabold uppercase tracking-widest bg-emerald-50 text-emerald-800 border border-emerald-300">
              Official Payment Receipt
            </span>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                Receipt Reference
              </div>
              <div className="text-sm font-extrabold font-mono text-slate-900">
                {receipt.id}
              </div>
            </div>
            <div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">
                Payment Date
              </div>
              <div className="text-xs font-semibold text-slate-800">
                {formatDateDDMMYYYY(receipt.paymentDate)}
              </div>
            </div>
          </div>
        </div>

        {/* Received From & Linked Invoice */}
        <div className="grid grid-cols-2 gap-6 border-b border-slate-200 pb-5 text-xs">
          <div className="space-y-1">
            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
              Received From
            </div>
            <div className="text-sm font-bold text-slate-900">
              {invoice.customerSnapshot.fullName}
            </div>
            <div className="font-mono text-slate-700">
              {invoice.customerSnapshot.dialCode} {invoice.customerSnapshot.mobileNumber}
            </div>
            {invoice.customerSnapshot.email && (
              <div className="text-slate-600">{invoice.customerSnapshot.email}</div>
            )}
          </div>

          <div className="space-y-1 text-right">
            <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700">
              Linked Tourism Invoice
            </div>
            <div className="text-sm font-extrabold font-mono text-slate-900">
              {invoice.invoiceNumber}
            </div>
            <div className="text-slate-600">
              Original Issue Date: {formatDateDDMMYYYY(invoice.issueDate)}
            </div>
            <div className="text-slate-600">
              Tour Date: {formatDateDDMMYYYY(invoice.tourDetails.visitDate)}
            </div>
          </div>
        </div>

        {/* Receipt Payment Breakdown */}
        <div className="rounded-xl border border-slate-200 overflow-hidden text-xs">
          <div className="bg-slate-900 text-white px-4 py-2.5 flex items-center justify-between font-semibold">
            <span>Payment Settlement Breakdown</span>
            <span className="font-mono">{receipt.method}</span>
          </div>
          <div className="divide-y divide-slate-200 bg-white">
            <div className="px-4 py-3 flex justify-between">
              <span className="text-slate-600">Original Invoice Total</span>
              <span className="font-mono font-semibold text-slate-900">
                {formatINR(invoice.finalCustomerBilling)}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between">
              <span className="text-slate-600">Previously Received Amount</span>
              <span className="font-mono font-semibold text-slate-800">
                {formatINR(prevReceived)}
              </span>
            </div>
            <div className="px-4 py-3.5 flex justify-between bg-emerald-50/60">
              <span className="font-bold text-emerald-900">
                Amount Received Now ({receipt.method})
              </span>
              <span className="text-base font-extrabold font-mono text-emerald-700">
                {formatINR(receipt.amount)}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between">
              <span className="font-semibold text-slate-800">Updated Total Paid to Date</span>
              <span className="font-mono font-bold text-slate-900">
                {formatINR(totalPaid)}
              </span>
            </div>
            <div className="px-4 py-3 flex justify-between">
              <span className="font-semibold text-slate-800">Remaining Balance Due</span>
              <span className="font-mono font-bold text-amber-800">
                {formatINR(remaining)}
              </span>
            </div>
          </div>
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs space-y-1">
          <div>
            <span className="text-slate-500">Status After Receipt: </span>
            <span className="font-bold text-slate-900">{receiptStatusLabel}</span>
          </div>
          {receipt.upiReference && (
            <div>
              <span className="text-slate-500">Transaction / UTR Reference: </span>
              <span className="font-mono font-semibold text-slate-900">
                {receipt.upiReference}
              </span>
            </div>
          )}
          {receipt.remarks && (
            <div className="text-slate-600">Remarks: {receipt.remarks}</div>
          )}
        </div>

        {/* Founder Electronic Authorization */}
        <div className="flex items-end justify-end pt-2 border-t border-slate-200">
          <div className="text-center min-w-[230px]">
            <div className="flex justify-center mb-1">
              <FounderSignatureMark className="h-14 w-auto max-w-[190px]" />
            </div>
            <div className="border-t border-slate-300 pt-1.5">
              <div className="text-xs font-extrabold text-slate-900">{founderName}</div>
              <div className="text-[10.5px] font-semibold text-slate-700">
                {founderDesignation}
              </div>
              <div className="text-[10.5px] font-semibold text-blue-800">{orgName}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                Date: {signingDateFormatted} • Electronically Authorized
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="border-t border-slate-200 pt-3 text-center space-y-1.5 text-[11px] text-slate-600">
          <div className="flex items-center justify-center gap-2">
            <a
              href={VISIT_CHITTORGARH_BRAND.parentWebsite}
              target="_blank"
              rel="noopener noreferrer"
              data-pdf-link="true"
              className="inline-flex items-center justify-center shrink-0"
            >
              <img
                src={VISIT_CHITTORGARH_BRAND.parentLogoUrl}
                alt="ChittorTech Official Logo"
                className="w-10 h-10 object-contain"
              />
            </a>
            <span className="font-bold text-slate-900">
              {VISIT_CHITTORGARH_BRAND.tradeName} — {VISIT_CHITTORGARH_BRAND.initiativeLabel}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[10.5px]">
            {VISIT_CHITTORGARH_BRAND.officialEmails.map((emailAddress, idx) => (
              <React.Fragment key={emailAddress}>
                {idx > 0 && <span className="text-slate-300">|</span>}
                <a
                  href={`mailto:${emailAddress}`}
                  data-pdf-link="true"
                  className="text-blue-700 hover:underline"
                >
                  {emailAddress}
                </a>
              </React.Fragment>
            ))}
          </div>
          <div className="pt-1.5 flex flex-col items-center justify-center gap-1">
            <div className="w-24 h-px bg-amber-300/80" />
            <p
              lang="hi"
              style={{
                fontFamily:
                  'var(--font-devanagari), "Noto Sans Devanagari", "Nirmala UI", "Mangal", sans-serif',
              }}
              className="text-[12.5px] font-semibold tracking-wide text-[#B45309] text-center leading-relaxed"
            >
              घणो-घणो धन्यवाद सा, फेर पधारजो।
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

