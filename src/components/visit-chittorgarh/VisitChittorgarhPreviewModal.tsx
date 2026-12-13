'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import { CheckCircle2, Download, EyeOff, FileText, Printer, X } from 'lucide-react';
import { formatAsiaKolkataDate } from '@/lib/billing/gstEngine';
import { VISIT_CHITTORGARH_BRAND } from '@/lib/visit-chittorgarh/serviceCatalog';
import { exportVisitInvoiceWithLinksToPdf } from '@/lib/visit-chittorgarh/visitPdfExporter';
import type { VisitChittorgarhInvoice } from '@/lib/visit-chittorgarh/types';
import { VisitChittorgarhInvoiceTemplate } from './VisitChittorgarhInvoiceTemplate';

interface VisitChittorgarhPreviewModalProps {
  invoice: VisitChittorgarhInvoice | null;
  onClose: () => void;
}

export function VisitChittorgarhPreviewModal({
  invoice,
  onClose,
}: VisitChittorgarhPreviewModalProps) {
  const [downloading, setDownloading] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const feedbackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!exportNotice || !feedbackRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (feedbackRef.current) {
        gsap.fromTo(
          feedbackRef.current,
          { opacity: 0, y: -6 },
          { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, feedbackRef);
    return () => ctx.revert();
  }, [exportNotice]);

  if (!invoice) return null;

  const handleDownloadPdf = async () => {
    const element = document.getElementById('visit-chittorgarh-customer-invoice-a4');
    if (!element) return;

    setDownloading(true);
    setExportNotice('');
    try {
      const safeNum = invoice.invoiceNumber.replace(/[/\\]/g, '_');
      const result = await exportVisitInvoiceWithLinksToPdf(
        element,
        `${safeNum}_VisitChittorgarh.pdf`
      );
      setExportNotice(
        `Exported ${result.filename} cleanly (${result.pageCount} A4 ${
          result.pageCount === 1 ? 'page' : 'pages'
        }).`
      );
    } finally {
      setDownloading(false);
    }
  };

  const auth = invoice.authorization;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6">
      <div className="bg-slate-100 border border-slate-300 rounded-2xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
        {/* Modal Action Toolbar */}
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-blue-600 text-white">
            <FileText className="w-3.5 h-3.5" />
            Customer Invoice (A4 PDF)
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloading}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white disabled:opacity-50 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              {downloading ? 'Generating PDF...' : 'Download Customer PDF'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 hover:bg-slate-50 text-slate-700"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close preview"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="bg-emerald-50 border-b border-emerald-200 px-6 py-2 text-[11px] text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <EyeOff className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
            Customer-Safe Document: Internal supplier names, costs, profit &amp; Sawariya Ji records excluded.
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            Electronically Authorized: {auth?.signatoryName || VISIT_CHITTORGARH_BRAND.founderName} (
            {formatAsiaKolkataDate(auth?.signingDate || invoice.issueDate)})
          </span>
        </div>

        {exportNotice && (
          <div
            ref={feedbackRef}
            className="bg-blue-50 border-b border-blue-200 px-6 py-2 text-xs font-semibold text-blue-800 flex items-center gap-2"
          >
            <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
            <span>{exportNotice}</span>
          </div>
        )}

        <div className="flex-1 overflow-auto p-4 sm:p-6">
          <div className="min-w-[794px]">
            <VisitChittorgarhInvoiceTemplate invoice={invoice} />
          </div>
        </div>
      </div>
    </div>
  );
}
