'use client';

import React from 'react';
import {
  formatAsiaKolkataDate,
  formatDateDDMMYYYY,
  formatINR,
} from '@/lib/billing/gstEngine';
import { VISIT_CHITTORGARH_BRAND } from '@/lib/visit-chittorgarh/serviceCatalog';
import type {
  CalculatedServiceLine,
  CustomerFacingVisitInvoice,
  VisitChittorgarhInvoice,
} from '@/lib/visit-chittorgarh/types';
import { FounderSignatureMark } from './FounderSignatureMark';

function summarizeCustomerSafeDetails(line: CalculatedServiceLine): string {
  const d = (line.details || {}) as Record<string, unknown>;
  const parts: string[] = [];

  if (d.vehicleCategory) parts.push(`Vehicle: ${String(d.customVehicleCategory || d.vehicleCategory)}`);
  if (d.preferredLanguage) parts.push(`Language: ${String(d.preferredLanguage)}`);
  if (d.guideDuration) parts.push(`Duration: ${String(d.guideDuration)}`);
  if (d.hotelName) parts.push(`Hotel: ${String(d.hotelName)}`);
  if (d.restaurantName) parts.push(`Restaurant: ${String(d.restaurantName)}`);
  if (d.mealType) parts.push(`Meal: ${String(d.mealType)}`);
  if (d.numberOfGuests && line.category === 'restaurant_dining') {
    parts.push(`Guests: ${String(d.numberOfGuests)}`);
  }
  if (d.diningDate) parts.push(`Date: ${formatDateDDMMYYYY(String(d.diningDate))}`);
  if (d.roomCategory) parts.push(`Room: ${String(d.roomCategory)}`);
  if (d.numberOfRooms) parts.push(`Rooms: ${String(d.numberOfRooms)}`);
  if (d.numberOfNights) parts.push(`Nights: ${String(d.numberOfNights)}`);
  if (d.checkInDate && d.checkOutDate) {
    parts.push(
      `Stay: ${formatDateDDMMYYYY(String(d.checkInDate))} – ${formatDateDDMMYYYY(String(d.checkOutDate))}`
    );
  }
  if (d.pickupLocation || d.dropLocation) {
    parts.push(
      `Route: ${[d.pickupLocation, d.dropLocation].filter(Boolean).map(String).join(' -> ')}`
    );
  }
  if (d.destinationRoute) parts.push(`Route: ${String(d.destinationRoute)}`);
  if (d.travelRoute) parts.push(`Route: ${String(d.travelRoute)}`);
  if (d.ticketCategory) parts.push(`Ticket: ${String(d.ticketCategory)}`);
  if (d.sessionLanguage) parts.push(`Show: ${String(d.sessionLanguage)}`);
  if (d.packageName) parts.push(`Package: ${String(d.packageName)}`);
  if (d.includedServices) parts.push(`Includes: ${String(d.includedServices)}`);
  if (d.serviceDescription) parts.push(String(d.serviceDescription));

  return parts.join(' • ');
}

function resolveDisplayedPaymentStatus(
  invoice: CustomerFacingVisitInvoice | VisitChittorgarhInvoice
): { label: string; styleClass: string; bgHex: string; borderHex: string; textHex: string } {
  if (invoice.status === 'CANCELLED') {
    return {
      label: 'CANCELLED',
      styleClass: 'bg-red-50 text-red-800 border-red-300',
      bgHex: '#FEF2F2',
      borderHex: '#FCA5A5',
      textHex: '#991B1B',
    };
  }
  // Never show PAID for a zero-value invoice draft
  if (invoice.finalCustomerBilling <= 0 || invoice.status === 'DRAFT') {
    return {
      label: 'DRAFT',
      styleClass: 'bg-slate-100 text-slate-700 border-slate-300',
      bgHex: '#F1F5F9',
      borderHex: '#CBD5E1',
      textHex: '#334155',
    };
  }
  if (invoice.amountReceived >= invoice.finalCustomerBilling || invoice.status === 'PAID') {
    return {
      label: 'PAID',
      styleClass: 'bg-emerald-50 text-emerald-800 border-emerald-300',
      bgHex: '#ECFDF5',
      borderHex: '#6EE7B7',
      textHex: '#065F46',
    };
  }
  if (invoice.amountReceived > 0 || invoice.status === 'PARTIAL') {
    return {
      label: 'PARTIALLY PAID',
      styleClass: 'bg-amber-50 text-amber-800 border-amber-300',
      bgHex: '#FFFBEB',
      borderHex: '#FCD34D',
      textHex: '#92400E',
    };
  }
  return {
    label: 'UNPAID',
    styleClass: 'bg-rose-50 text-rose-800 border-rose-300',
    bgHex: '#FFF1F2',
    borderHex: '#FDA4AF',
    textHex: '#9F1239',
  };
}

interface VisitChittorgarhInvoiceTemplateProps {
  invoice: CustomerFacingVisitInvoice | VisitChittorgarhInvoice;
}

/**
 * Official Customer-Facing A4 Invoice PDF Template for Visit Chittorgarh.
 * - Uses official Visit Chittorgarh emblem (`/branding/visit-chittorgarh-logo.png`)
 * - Uses centralized founder & business metadata from VISIT_CHITTORGARH_BRAND
 * - Strictly excludes all internal supplier costs, expenses, margins, and Sawariya Ji records.
 */
export function VisitChittorgarhInvoiceTemplate({
  invoice,
}: VisitChittorgarhInvoiceTemplateProps) {
  const statusDisplay = resolveDisplayedPaymentStatus(invoice);
  const auth = invoice.authorization;
  const founderName = auth?.signatoryName || VISIT_CHITTORGARH_BRAND.founderName;
  const founderDesignation = auth?.designation || VISIT_CHITTORGARH_BRAND.founderDesignation;
  const orgName = auth?.organization || VISIT_CHITTORGARH_BRAND.tradeName;
  const showUploadedPngSignature =
    auth?.mode === 'ELECTRONIC_SIGNATURE' && Boolean(auth?.signatureImageDataUrl);
  const showManualBlankSignature = auth?.mode === 'MANUAL_SIGNATURE';
  const showAutoFounderAuthorization = !showUploadedPngSignature && !showManualBlankSignature;
  const signingDateFormatted = auth?.signingDate
    ? formatAsiaKolkataDate(auth.signingDate)
    : formatAsiaKolkataDate(invoice.issueDate);

  return (
    <div
      id="visit-chittorgarh-customer-invoice-a4"
      className="w-[794px] bg-white text-slate-900 mx-auto px-10 py-6 border border-slate-200 font-sans space-y-4"
    >
      <div>
        {/* Official Visit Chittorgarh Header */}
        <div className="flex items-start justify-between gap-6 border-b-2 border-slate-900 pb-4">
          <div className="flex items-center gap-4">
            <img
              src={VISIT_CHITTORGARH_BRAND.logoUrl}
              alt="Visit Chittorgarh Official Logo"
              className="w-16 h-16 object-contain shrink-0"
            />
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 leading-tight">
                {VISIT_CHITTORGARH_BRAND.tradeName}
              </h1>
              <p className="text-xs font-semibold text-slate-700 mt-0.5">
                {VISIT_CHITTORGARH_BRAND.headerSubtitle}
              </p>
              <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                {VISIT_CHITTORGARH_BRAND.initiativeLabel}
              </p>
              <a
                href={VISIT_CHITTORGARH_BRAND.website}
                target="_blank"
                rel="noopener noreferrer"
                data-pdf-link="true"
                className="inline-block text-xs font-semibold text-blue-700 hover:underline mt-0.5"
              >
                {VISIT_CHITTORGARH_BRAND.website}
              </a>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[11px] font-bold uppercase tracking-widest text-slate-500">
              Tourism Service Invoice
            </div>
            <div className="text-lg font-extrabold font-mono text-slate-900 mt-0.5">
              {invoice.invoiceNumber}
            </div>
            <div className="text-xs text-slate-600 mt-1">
              Issue Date:{' '}
              <span className="font-semibold text-slate-900">
                {formatDateDDMMYYYY(invoice.issueDate)}
              </span>
            </div>
            <div className="mt-2 flex justify-end">
              <span
                style={{
                  backgroundColor: statusDisplay.bgHex,
                  border: `1px solid ${statusDisplay.borderHex}`,
                  color: statusDisplay.textHex,
                  borderRadius: '9999px',
                  padding: '5px 12px',
                  lineHeight: 1.2,
                  WebkitPrintColorAdjust: 'exact',
                  printColorAdjust: 'exact',
                }}
                className={`inline-flex items-center justify-center text-[10px] font-bold uppercase tracking-wider ${statusDisplay.styleClass}`}
              >
                {statusDisplay.label}
              </span>
            </div>
          </div>
        </div>

        {/* Customer & Tour Metadata */}
        <div className="grid grid-cols-12 gap-6 items-start py-4 border-b border-slate-200">
          <div className="col-span-6 min-w-0">
            <h2 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1.5">
              Billed To Customer
            </h2>
            <p className="text-sm font-bold text-slate-900 break-words [overflow-wrap:anywhere]">
              {invoice.customerSnapshot.fullName}
            </p>
            <p className="text-xs font-mono text-slate-700 mt-0.5 break-words">
              {invoice.customerSnapshot.dialCode} {invoice.customerSnapshot.mobileNumber}
            </p>
            {invoice.customerSnapshot.email && (
              <p className="text-xs text-slate-600 mt-0.5 break-words [overflow-wrap:anywhere]">
                {invoice.customerSnapshot.email}
              </p>
            )}
            <p className="text-xs text-slate-600 mt-0.5 break-words [overflow-wrap:anywhere]">
              {[
                invoice.customerSnapshot.city,
                invoice.customerSnapshot.stateProvince,
                invoice.customerSnapshot.country,
              ]
                .filter(Boolean)
                .join(', ')}
            </p>
            {invoice.customerSnapshot.address && (
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed break-words [overflow-wrap:anywhere]">
                {invoice.customerSnapshot.address}
              </p>
            )}
          </div>

          <div className="col-span-6 min-w-0 bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs space-y-1.5">
            <h2 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Tour &amp; Visit Summary
            </h2>
            <div className="grid grid-cols-[118px_minmax(0,1fr)] items-start gap-x-3">
              <span className="text-slate-500 whitespace-nowrap">Destination:</span>
              <span className="min-w-0 font-semibold text-slate-900 text-right leading-snug break-words [overflow-wrap:anywhere]">
                {invoice.tourDetails.destination || 'Chittorgarh'}
              </span>
            </div>
            <div className="grid grid-cols-[118px_minmax(0,1fr)] items-start gap-x-3">
              <span className="text-slate-500 whitespace-nowrap">Date of Visit:</span>
              <span className="min-w-0 font-semibold text-slate-900 text-right">
                {formatDateDDMMYYYY(invoice.tourDetails.visitDate)}
              </span>
            </div>
            {invoice.tourDetails.arrivalDate && (
              <div className="grid grid-cols-[118px_minmax(0,1fr)] items-start gap-x-3">
                <span className="text-slate-500 whitespace-nowrap">Arrival Date:</span>
                <span className="min-w-0 font-medium text-slate-800 text-right">
                  {formatDateDDMMYYYY(invoice.tourDetails.arrivalDate)}
                </span>
              </div>
            )}
            {invoice.tourDetails.departureDate && (
              <div className="grid grid-cols-[118px_minmax(0,1fr)] items-start gap-x-3">
                <span className="text-slate-500 whitespace-nowrap">Departure Date:</span>
                <span className="min-w-0 font-medium text-slate-800 text-right">
                  {formatDateDDMMYYYY(invoice.tourDetails.departureDate)}
                </span>
              </div>
            )}
            {invoice.tourDetails.touristCount ? (
              <div className="grid grid-cols-[118px_minmax(0,1fr)] items-start gap-x-3">
                <span className="text-slate-500 whitespace-nowrap">Number of Tourists:</span>
                <span className="min-w-0 font-semibold text-slate-900 text-right">
                  {invoice.tourDetails.touristCount}
                </span>
              </div>
            ) : null}
          </div>
        </div>

        {/* Itemized Customer-Safe Services Table */}
        <div className="py-4">
          <table className="w-full table-fixed border-collapse text-xs">
            <thead>
              <tr className="bg-slate-900 text-white">
                <th className="py-2.5 px-3 text-left font-semibold w-10">#</th>
                <th className="py-2.5 px-3 text-left font-semibold">Tourism Service Details</th>
                <th className="py-2.5 px-3 text-center font-semibold w-16">Qty</th>
                <th className="py-2.5 px-3 text-right font-semibold w-28">Unit Rate</th>
                <th className="py-2.5 px-3 text-right font-semibold w-28">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 border-b border-slate-200">
              {invoice.services.map((line, idx) => {
                const summary = summarizeCustomerSafeDetails(line);
                const isSimplifiedFortTickets =
                  line.category === 'fort_tickets' && line.pricingMode === 'LUMP_SUM';
                const fortTicketCount = isSimplifiedFortTickets
                  ? Number(
                    (line.details as { numberOfTickets?: number | null })?.numberOfTickets ??
                    line.quantity ??
                    1
                  )
                  : line.quantity;

                return (
                  <tr key={line.id} className="break-inside-avoid">
                    <td className="py-2.5 px-3 text-slate-500 align-top">{idx + 1}</td>
                    <td className="py-2.5 px-3 align-top min-w-0">
                      <div className="font-bold text-slate-900 break-words [overflow-wrap:anywhere]">
                        {line.serviceName}
                      </div>
                      {summary && (
                        <div className="text-[11px] text-slate-600 mt-0.5 leading-relaxed break-words [overflow-wrap:anywhere]">
                          {summary}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-slate-800 align-top">
                      {isSimplifiedFortTickets
                        ? `${fortTicketCount} ${fortTicketCount === 1 ? 'Ticket' : 'Tickets'}`
                        : line.pricingMode === 'LUMP_SUM'
                          ? 'Fixed'
                          : line.quantity}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-800 align-top">
                      {isSimplifiedFortTickets ||
                      (line.category === 'restaurant_dining' && line.pricingMode === 'LUMP_SUM')
                        ? '—'
                        : formatINR(line.customerUnitRate)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 align-top">
                      {formatINR(line.customerLineTotal)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Totals & Payment Summary */}
        <div className="grid grid-cols-12 gap-6 pt-1 pb-4 border-b border-slate-200 break-inside-avoid">
          <div className="col-span-7 space-y-3">
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 text-xs space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Payment Information
              </div>
              {invoice.amountReceived > 0 ? (
                <div>
                  <span className="text-slate-500">Payment Mode: </span>
                  <span className="font-bold text-slate-900">{invoice.customerPayment.method}</span>
                  <span className="mx-2 text-slate-300">|</span>
                  <span className="text-slate-500">Date: </span>
                  <span className="font-semibold text-slate-800">
                    {formatDateDDMMYYYY(invoice.customerPayment.paymentDate)}
                  </span>
                </div>
              ) : (
                <div className="text-slate-600">
                  Preferred Mode: <span className="font-semibold">{invoice.customerPayment.method}</span> (No payment received yet)
                </div>
              )}
              {invoice.customerPayment.upiReference && invoice.amountReceived > 0 && (
                <div>
                  <span className="text-slate-500">Reference / UTR: </span>
                  <span className="font-mono font-semibold text-slate-900">
                    {invoice.customerPayment.upiReference}
                  </span>
                </div>
              )}
              {invoice.customerPayment.remarks && (
                <div className="text-slate-600">Note: {invoice.customerPayment.remarks}</div>
              )}
            </div>

            <div className="text-xs">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                Amount In Words
              </span>
              <span className="font-semibold text-slate-800">{invoice.amountInWords}</span>
            </div>
          </div>

          <div className="col-span-5 space-y-2 text-xs">
            <div className="flex justify-between text-slate-600">
              <span>Gross Service Total</span>
              <span className="font-mono font-semibold">{formatINR(invoice.grossBilling)}</span>
            </div>
            {invoice.discountAmount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="font-mono font-semibold">
                  - {formatINR(invoice.discountAmount)}
                </span>
              </div>
            )}
            {invoice.additionalCharges > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Additional Charges</span>
                <span className="font-mono font-semibold">
                  + {formatINR(invoice.additionalCharges)}
                </span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-extrabold text-slate-900">
              <span>Final Invoice Total</span>
              <span className="font-mono">{formatINR(invoice.finalCustomerBilling)}</span>
            </div>
            <div className="flex justify-between text-emerald-700 font-semibold">
              <span>
                Amount Received
                {invoice.amountReceived > 0 ? ` (${invoice.customerPayment.method})` : ''}
              </span>
              <span className="font-mono">{formatINR(invoice.amountReceived)}</span>
            </div>
            <div
              className={`flex justify-between border-t border-slate-200 pt-1.5 font-extrabold ${invoice.balanceDue > 0 ? 'text-amber-700' : 'text-emerald-700'
                }`}
            >
              <span>Balance Due</span>
              <span className="font-mono">{formatINR(invoice.balanceDue)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Terms + Founder Signatory Block + Official Business Footer */}
      <div className="pt-2 space-y-5 break-inside-avoid">
        <div className="grid grid-cols-12 gap-6 text-xs items-end">
          <div className="col-span-7 space-y-2">
            {invoice.notes && <p className="text-slate-700 font-medium">{invoice.notes}</p>}
            {invoice.terms.length > 0 && (
              <div>
                <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Terms &amp; Conditions
                </h3>
                <ul className="list-none m-0 p-0 space-y-1.5 text-[11px] text-slate-600">
                  {invoice.terms.map((t, i) => (
                    <li key={i} className="flex items-start gap-2 leading-[1.45]">
                      <span
                        aria-hidden="true"
                        style={{
                          width: '5px',
                          height: '5px',
                          borderRadius: '9999px',
                          backgroundColor: '#475569',
                          marginTop: '5.5px',
                          flexShrink: 0,
                          WebkitPrintColorAdjust: 'exact',
                          printColorAdjust: 'exact',
                        }}
                      />
                      <span className="min-w-0 flex-1">{t}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Bottom-Right Professional Founder & Authorized Signatory Block */}
          <div className="col-span-5 flex flex-col items-end text-right">
            <div className="w-64 flex flex-col items-end">
              <div className="text-[10px] text-slate-600 mb-1">
                Location: {VISIT_CHITTORGARH_BRAND.authorizationLocation}
              </div>

              {showUploadedPngSignature ? (
                <div className="h-14 flex items-end justify-end pb-1">
                  <img
                    src={auth?.signatureImageDataUrl}
                    alt={`Authorized signature of ${founderName}`}
                    className="max-h-12 max-w-44 object-contain"
                  />
                </div>
              ) : showAutoFounderAuthorization ? (
                <div className="py-1 flex items-center justify-end">
                  <FounderSignatureMark className="w-44 h-12" />
                </div>
              ) : (
                <div className="h-14 w-full flex items-end justify-end pb-1">
                  <span className="text-[10px] italic text-slate-400">
                    Authorized Signature
                  </span>
                </div>
              )}

              <div className="w-full border-t border-slate-400 pt-2 space-y-0.5">
                <div className="text-xs font-extrabold text-slate-900">{founderName}</div>
                <div className="text-[11px] font-semibold text-slate-700">
                  {founderDesignation}
                </div>
                <div className="text-[11px] text-slate-600">For {orgName}</div>
                <div className="text-[10px] text-slate-600 pt-0.5">
                  Date: <span className="font-mono font-semibold">{signingDateFormatted}</span>
                </div>
                <div className="pt-1 flex justify-end">
                  <span
                    style={{
                      backgroundColor: '#ECFDF5',
                      border: '1px solid #6EE7B7',
                      color: '#065F46',
                      borderRadius: '6px',
                      padding: '5px 10px',
                      lineHeight: 1.2,
                      WebkitPrintColorAdjust: 'exact',
                      printColorAdjust: 'exact',
                    }}
                    className="inline-flex items-center justify-center text-[9.5px] font-bold tracking-wide"
                  >
                    {showManualBlankSignature
                      ? 'Manual Physical Signature (Legacy)'
                      : 'Electronically Authorized'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Official Verified Visit Chittorgarh Business Footer */}
        <div className="border-t border-slate-200 pt-3 text-center space-y-1.5 text-[11px] text-slate-600">
          <div className="flex items-center justify-center gap-2">
            <a
              href={VISIT_CHITTORGARH_BRAND.parentWebsite}
              target="_blank"
              rel="noopener noreferrer"
              data-pdf-link="true"
              title="ChittorTech — Parent Organization"
              className="inline-flex items-center justify-center shrink-0 hover:opacity-85 transition-opacity"
            >
              <img
                src={VISIT_CHITTORGARH_BRAND.parentLogoUrl}
                alt="ChittorTech Official Logo"
                className="w-11 h-11 object-contain"
              />
            </a>
            <span className="font-bold text-slate-900">
              {VISIT_CHITTORGARH_BRAND.tradeName} — {VISIT_CHITTORGARH_BRAND.initiativeLabel}
            </span>
          </div>
          <div className="text-[10px] text-slate-500">
            {VISIT_CHITTORGARH_BRAND.footerTagline}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 text-[11px]">
            <a
              href={VISIT_CHITTORGARH_BRAND.website}
              target="_blank"
              rel="noopener noreferrer"
              data-pdf-link="true"
              className="text-blue-700 hover:underline font-medium"
            >
              {VISIT_CHITTORGARH_BRAND.websiteDisplay}
            </a>
            <span className="text-slate-300">|</span>
            <a
              href={VISIT_CHITTORGARH_BRAND.phoneHref}
              data-pdf-link="true"
              className="text-slate-700 hover:underline font-mono"
            >
              {VISIT_CHITTORGARH_BRAND.phone}
            </a>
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
          <div className="text-[10px] text-slate-500">
            {VISIT_CHITTORGARH_BRAND.location}
          </div>

          {/* Heritage Mewari Farewell Touch */}
          <div className="pt-2 flex flex-col items-center justify-center gap-1.5">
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
