'use client';

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { Check, Download, Eye, FileText, Loader2, X } from 'lucide-react';
import { formatINR } from '@/lib/billing/gstEngine';
import type { VisitChittorgarhInvoice } from '@/lib/visit-chittorgarh/types';

export const INVOICE_GENERATION_STAGES = [
  'Validating customer, tour & billing rules...',
  'Reserving isolated Visit Chittorgarh invoice number...',
  'Computing server-side profit & Sawariya Ji allocation...',
  'Saving transactional invoice & audit record...',
];

interface InvoiceGenerationModalProps {
  isOpen: boolean;
  phase: 'confirm' | 'generating' | 'success' | 'error';
  activeStageIndex: number;
  savedInvoice: VisitChittorgarhInvoice | null;
  errorMessage: string;
  repositoryMode?: string;
  onCancel: () => void;
  onConfirmGenerate: () => void;
  onDownloadCustomerPdf: () => void;
  onOpenPreview: () => void;
  onCreateAnother: () => void;
  onViewRegister: () => void;
}

export function InvoiceGenerationModal({
  isOpen,
  phase,
  activeStageIndex,
  savedInvoice,
  errorMessage,
  repositoryMode,
  onCancel,
  onConfirmGenerate,
  onDownloadCustomerPdf,
  onOpenPreview,
  onCreateAnother,
  onViewRegister,
}: InvoiceGenerationModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const successCheckRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen || !dialogRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (dialogRef.current) {
        gsap.fromTo(
          dialogRef.current,
          { scale: 0.96, opacity: 0, y: 10 },
          { scale: 1, opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, dialogRef);

    return () => ctx.revert();
  }, [isOpen]);

  useEffect(() => {
    if (phase !== 'success' || !successCheckRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (successCheckRef.current) {
        gsap.fromTo(
          successCheckRef.current,
          { scale: 0.4, opacity: 0 },
          { scale: 1, opacity: 1, duration: 0.42, ease: 'back.out(1.7)' }
        );
      }
    }, successCheckRef);

    return () => ctx.revert();
  }, [phase]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        ref={dialogRef}
        className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-600" />
            <h3 className="text-sm font-bold text-slate-900">
              {phase === 'confirm' && 'Confirm Visit Chittorgarh Invoice'}
              {phase === 'generating' && 'Generating & Saving Invoice'}
              {phase === 'success' && 'Invoice Generated Successfully'}
              {phase === 'error' && 'Invoice Save Failed'}
            </h3>
          </div>
          {phase !== 'generating' && (
            <button
              type="button"
              onClick={onCancel}
              aria-label="Close modal"
              className="p-1 text-slate-400 hover:text-slate-700 rounded-lg"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="p-5 sm:p-6">
          {phase === 'confirm' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-700 leading-relaxed">
                This will save the invoice, reserve the next sequential invoice number, and prepare
                the Customer A4 PDF.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={onConfirmGenerate}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
                >
                  Save & Generate Now
                </button>
              </div>
            </div>
          )}

          {phase === 'generating' && (
            <div className="space-y-3 py-2">
              {INVOICE_GENERATION_STAGES.map((label, idx) => {
                const done = idx < activeStageIndex;
                const current = idx === activeStageIndex;
                return (
                  <div
                    key={label}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border text-xs ${
                      done
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold'
                        : current
                        ? 'bg-blue-50 border-blue-200 text-blue-800 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    {done ? (
                      <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : current ? (
                      <Loader2 className="w-4 h-4 text-blue-600 animate-spin shrink-0" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-slate-300 shrink-0" />
                    )}
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
          )}

          {phase === 'success' && savedInvoice && (
            <div className="text-center space-y-4">
              <div
                ref={successCheckRef}
                className="w-14 h-14 mx-auto rounded-full bg-emerald-100 border-2 border-emerald-400 flex items-center justify-center text-emerald-700"
              >
                <Check className="w-7 h-7 stroke-[2.5]" />
              </div>

              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                  Saved to Visit Chittorgarh Register
                </div>
                <div className="text-xl font-extrabold font-mono text-slate-900 mt-1">
                  {savedInvoice.invoiceNumber}
                </div>
                <p className="text-xs text-slate-600 mt-1">
                  {savedInvoice.customerSnapshot.fullName} • Total {formatINR(savedInvoice.finalCustomerBilling)} • Received {formatINR(savedInvoice.amountReceived)}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onDownloadCustomerPdf}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Customer PDF
                </button>
                <button
                  type="button"
                  onClick={onOpenPreview}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 text-xs font-bold"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Preview Customer Invoice
                </button>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={onCreateAnother}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-800"
                >
                  + Create Another Invoice
                </button>
                <button
                  type="button"
                  onClick={onViewRegister}
                  className="text-xs font-semibold text-slate-700 hover:text-slate-900"
                >
                  Go to Invoices Register →
                </button>
              </div>
            </div>
          )}

          {phase === 'error' && (
            <div className="space-y-4">
              <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-xs text-red-800">
                {errorMessage || 'An unexpected error occurred while saving this invoice.'}
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-bold"
                >
                  Back to Review
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
