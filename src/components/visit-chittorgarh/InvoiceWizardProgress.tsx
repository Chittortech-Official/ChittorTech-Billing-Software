'use client';

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { Check, FilePlus2, RotateCcw } from 'lucide-react';

export interface WizardStepMeta {
  step: 1 | 2 | 3 | 4 | 5 | 6;
  shortTitle: string;
  label: string;
}

export const VISIT_WIZARD_STEPS: WizardStepMeta[] = [
  { step: 1, shortTitle: 'Customer', label: 'Customer Details' },
  { step: 2, shortTitle: 'Tour', label: 'Tour & Visitors' },
  { step: 3, shortTitle: 'Services', label: 'Tourism Services' },
  { step: 4, shortTitle: 'Billing & Profit', label: 'Billing, Cost & Profit' },
  { step: 5, shortTitle: 'Payments', label: 'Payment Details' },
  { step: 6, shortTitle: 'Review', label: 'Review & Generate' },
];

interface InvoiceWizardProgressProps {
  currentStep: 1 | 2 | 3 | 4 | 5 | 6;
  maxReachedStep: number;
  completedSteps: Record<number, boolean>;
  suggestedInvoiceNumber: string;
  onStepSelect: (step: 1 | 2 | 3 | 4 | 5 | 6) => void;
  onStartOver: () => void;
  disabled?: boolean;
}

/**
 * Mirrors the LIMS ReportsView.tsx stepper header:
 * - Active pill: solid blue (`bg-blue-600 text-white`) with white circular index
 * - Completed pill: emerald tint (`bg-emerald-50 text-emerald-700 border-emerald-200`) with white check icon
 * - Animated horizontal fill track driven by `gsap.context()`
 */
export function InvoiceWizardProgress({
  currentStep,
  maxReachedStep,
  completedSteps,
  suggestedInvoiceNumber,
  onStepSelect,
  onStartOver,
  disabled = false,
}: InvoiceWizardProgressProps) {
  const headerRef = useRef<HTMLDivElement>(null);
  const progressFillRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const pct = (currentStep / VISIT_WIZARD_STEPS.length) * 100;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!progressFillRef.current) return;
    if (prefersReduced) {
      progressFillRef.current.style.width = `${pct}%`;
      return;
    }

    const ctx = gsap.context(() => {
      if (progressFillRef.current) {
        gsap.to(progressFillRef.current, {
          width: `${pct}%`,
          duration: 0.28,
          ease: 'power2.out',
        });
      }
    }, headerRef);

    return () => ctx.revert();
  }, [currentStep]);

  return (
    <div
      ref={headerRef}
      className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-2xs space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shrink-0">
            <FilePlus2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Visit Chittorgarh — New Tourism Invoice
            </h2>
            <p className="text-xs text-slate-500">
              Guided 6-step wizard &bull; Next Ref:{' '}
              <span className="font-mono font-semibold text-slate-700">
                {suggestedInvoiceNumber}
              </span>{' '}
              &bull; Press <kbd className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-300 font-mono text-[10px]">Enter</kbd> to advance fields
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={disabled}
          onClick={onStartOver}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 disabled:opacity-50 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Start Over
        </button>
      </div>

      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-1.5 overflow-x-auto pb-1">
          {VISIT_WIZARD_STEPS.map((item) => {
            const isCurrent = item.step === currentStep;
            const isDone = Boolean(completedSteps[item.step]) && !isCurrent;
            const isClickable = !disabled && (item.step <= maxReachedStep || Boolean(completedSteps[item.step - 1]));

            return (
              <button
                key={item.step}
                type="button"
                disabled={!isClickable}
                onClick={() => isClickable && onStepSelect(item.step)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  isCurrent
                    ? 'bg-blue-600 text-white shadow-2xs'
                    : isDone
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 cursor-pointer'
                    : isClickable
                    ? 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 cursor-pointer'
                    : 'bg-slate-100 text-slate-400 cursor-default'
                }`}
              >
                <span
                  className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                    isCurrent
                      ? 'bg-white text-blue-600'
                      : isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {isDone && !isCurrent ? <Check className="w-2.5 h-2.5" /> : item.step}
                </span>
                <span>{item.shortTitle}</span>
              </button>
            );
          })}
        </div>

        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
          <div
            ref={progressFillRef}
            className="h-full rounded-full bg-blue-600"
            style={{ width: `${(currentStep / VISIT_WIZARD_STEPS.length) * 100}%` }}
          />
        </div>
      </div>
    </div>
  );
}
