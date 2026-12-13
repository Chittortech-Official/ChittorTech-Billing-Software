'use client';

import React, { useEffect, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  X,
} from 'lucide-react';
import { formatDateDDMMYYYY, formatINR } from '@/lib/billing/gstEngine';
import {
  downloadPartnershipExcel,
  downloadPartnershipPdf,
} from '@/lib/partnership/partnershipExportService';
import type {
  PartnershipDateRangePreset,
  PartnershipReportType,
  PartnershipScope,
  PartnershipStatementPayload,
} from '@/lib/partnership/types';

interface PartnershipReportWizardModalProps {
  isOpen: boolean;
  defaultScope: PartnershipScope;
  onClose: () => void;
}

const REPORT_OPTIONS: { id: PartnershipReportType; label: string; desc: string }[] = [
  { id: 'MONTHLY', label: 'Monthly Contribution Statement', desc: 'Month-wise billing, realized profit & 5% / authorized ledger' },
  { id: 'FINANCIAL_YEAR', label: 'Financial Year Contribution Statement', desc: 'Full Indian Financial Year (Apr–Mar) profit & contribution summary' },
  { id: 'CUSTOM_RANGE', label: 'Custom Date-Range Statement', desc: 'Exact Start Date to End Date partnership financial ledger' },
  { id: 'PROJECT_WISE', label: 'Project-Wise Profit Report', desc: 'Booking & project billing, expenses, net profit & status register' },
  { id: 'PAYMENT_HISTORY', label: 'Contribution Payment History', desc: 'Immutable disbursement log, methods, UTR & temple receipts' },
  { id: 'PENDING_CONTRIBUTION', label: 'Pending Contribution Statement', desc: 'Open outstanding contribution balances awaiting disbursement' },
  { id: 'CONSOLIDATED_GROUP', label: 'Consolidated Group Contribution Report', desc: 'Combined Visit Chittorgarh + ChittorTech isolated entity totals' },
];

const GENERATION_STAGES = [
  'Fetching server-verified partnership ledger',
  'Verifying standard & exceptional rate calculations',
  'Formatting confidential internal report',
  'Preparing downloadable file',
];

export function PartnershipReportWizardModal({
  isOpen,
  defaultScope,
  onClose,
}: PartnershipReportWizardModalProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');

  const [reportType, setReportType] = useState<PartnershipReportType>('PROJECT_WISE');
  const [scope, setScope] = useState<PartnershipScope>(defaultScope);
  const [monthStr, setMonthStr] = useState(() => new Date().toISOString().slice(0, 7));
  const [fyStr, setFyStr] = useState('2026-27');
  const [fromDate, setFromDate] = useState(() => new Date().toISOString().slice(0, 8) + '01');
  const [toDate, setToDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [rangePreset, setRangePreset] = useState<PartnershipDateRangePreset>('ALL_TIME');
  const [format, setFormat] = useState<'pdf' | 'xlsx'>('pdf');

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [statement, setStatement] = useState<PartnershipStatementPayload | null>(null);
  const [generating, setGenerating] = useState(false);
  const [stageIdx, setStageIdx] = useState(0);
  const [downloadedFile, setDownloadedFile] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const cardRef = useRef<HTMLDivElement>(null);
  const progressRef = useRef<HTMLDivElement>(null);
  const successRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setStep(1);
    setDirection('forward');
    setScope(defaultScope);
    setStatement(null);
    setDownloadedFile('');
    setErrorMsg('');
    setGenerating(false);
  }, [isOpen, defaultScope]);

  useEffect(() => {
    if (!isOpen || !cardRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (cardRef.current) {
        gsap.fromTo(
          cardRef.current,
          { opacity: 0, x: direction === 'forward' ? 20 : -20 },
          { opacity: 1, x: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, cardRef);
    return () => ctx.revert();
  }, [isOpen, step, direction, downloadedFile]);

  useEffect(() => {
    if (!progressRef.current) return;
    const pct = (step / 4) * 100;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) {
      progressRef.current.style.width = `${pct}%`;
      return;
    }
    gsap.to(progressRef.current, { width: `${pct}%`, duration: 0.25, ease: 'power2.out' });
  }, [step]);

  useEffect(() => {
    if (!downloadedFile || !successRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;
    gsap.fromTo(
      successRef.current,
      { scale: 0.4, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(1.7)' }
    );
  }, [downloadedFile]);

  if (!isOpen) return null;

  const loadStatementPreview = async () => {
    setLoadingPreview(true);
    setErrorMsg('');
    try {
      const params = new URLSearchParams({
        reportType,
        scope: reportType === 'CONSOLIDATED_GROUP' ? 'consolidated' : scope,
        rangePreset: reportType === 'CUSTOM_RANGE' ? 'CUSTOM' : rangePreset,
      });
      if (reportType === 'MONTHLY') params.set('month', monthStr);
      if (reportType === 'FINANCIAL_YEAR') params.set('fy', fyStr);
      if (reportType === 'CUSTOM_RANGE' || rangePreset === 'CUSTOM') {
        params.set('from', fromDate);
        params.set('to', toDate);
      }

      const res = await fetch(`/api/partnership/statement?${params.toString()}`);
      const data = (await res.json().catch(() => null)) as
        | (PartnershipStatementPayload & { error?: string })
        | null;
      if (!res.ok || !data || data.error) {
        setErrorMsg(data?.error || 'Unable to generate report preview.');
        return false;
      }
      setStatement(data);
      return true;
    } catch {
      setErrorMsg('Network error preparing report data.');
      return false;
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleGoNext = async () => {
    if (step === 3) {
      const ok = await loadStatementPreview();
      if (!ok) return;
    }
    setDirection('forward');
    setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s));
  };

  const handleGenerateAndDownload = async () => {
    if (!statement) return;
    setGenerating(true);
    setDownloadedFile('');
    setStageIdx(0);
    for (let i = 0; i < GENERATION_STAGES.length; i += 1) {
      setStageIdx(i);
      await new Promise((r) => setTimeout(r, 220));
    }

    try {
      const fname =
        format === 'pdf'
          ? downloadPartnershipPdf(statement)
          : downloadPartnershipExcel(statement);
      setDownloadedFile(fname);
    } catch {
      setErrorMsg('Failed to build export file in browser.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-3xl rounded-2xl border border-amber-200 bg-white shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-200 bg-[#FFFBEB] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Shri Sawariya Ji Partnership — Reports &amp; Statements Wizard
            </h3>
            <p className="text-[11px] text-[#B45309]">
              Confidential Internal Financial Statements • PDF &amp; Excel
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

        {/* Animated Progress Strip */}
        <div className="h-1.5 bg-slate-100 w-full">
          <div ref={progressRef} className="h-full bg-[#D97706] w-1/4" />
        </div>

        <div className="p-6 text-xs space-y-5 max-h-[75vh] overflow-y-auto">
          {downloadedFile ? (
            <div className="py-6 text-center space-y-3">
              <div
                ref={successRef}
                className="w-12 h-12 rounded-full bg-emerald-100 border border-emerald-300 flex items-center justify-center mx-auto text-emerald-700"
              >
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h4 className="text-base font-extrabold text-slate-900">
                Statement Downloaded Successfully
              </h4>
              <p className="text-slate-600 font-mono text-[11px]">{downloadedFile}</p>
              <div className="flex items-center justify-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setDownloadedFile('');
                    setStep(1);
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700"
                >
                  Generate Another Report
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white font-bold"
                >
                  Close
                </button>
              </div>
            </div>
          ) : generating ? (
            <div className="py-4 space-y-3">
              {GENERATION_STAGES.map((label, idx) => {
                const done = idx < stageIdx;
                const active = idx === stageIdx;
                return (
                  <div
                    key={label}
                    className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${
                      done
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 font-semibold'
                        : active
                        ? 'bg-amber-50 border-amber-300 text-amber-900 font-semibold'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    {done ? (
                      <Check className="w-4 h-4 text-emerald-600" />
                    ) : active ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#D97706]" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-slate-300 inline-block" />
                    )}
                    <span>{label}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div ref={cardRef} className="space-y-4">
              {step === 1 && (
                <div className="space-y-3">
                  <h4 className="font-bold text-slate-900 text-sm">
                    Step 1 of 4: Select Statement / Report Type
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {REPORT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setReportType(opt.id);
                          setDirection('forward');
                          setStep(2);
                        }}
                        className={`p-3.5 rounded-xl border text-left transition-all ${
                          reportType === opt.id
                            ? 'border-amber-500 bg-[#FFFBEB] ring-1 ring-amber-400'
                            : 'border-slate-200 bg-white hover:border-amber-300'
                        }`}
                      >
                        <p className="font-bold text-slate-900">{opt.label}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{opt.desc}</p>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-4">
                  <h4 className="font-bold text-slate-900 text-sm">
                    Step 2 of 4: Scope &amp; Reporting Period
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">Business Entity Scope</label>
                      <select
                        disabled={reportType === 'CONSOLIDATED_GROUP'}
                        value={reportType === 'CONSOLIDATED_GROUP' ? 'consolidated' : scope}
                        onChange={(e) => setScope(e.target.value as PartnershipScope)}
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white disabled:bg-slate-100"
                      >
                        <option value="visit_chittorgarh">Visit Chittorgarh</option>
                        <option value="chittortech">ChittorTech</option>
                        <option value="miscellaneous">Miscellaneous / Tips &amp; Other Income</option>
                        <option value="consolidated">Consolidated Group</option>
                      </select>
                    </div>

                    {reportType === 'MONTHLY' ? (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Select Month</label>
                        <input
                          type="month"
                          value={monthStr}
                          onChange={(e) => setMonthStr(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2"
                        />
                      </div>
                    ) : reportType === 'FINANCIAL_YEAR' ? (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Financial Year</label>
                        <select
                          value={fyStr}
                          onChange={(e) => setFyStr(e.target.value)}
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white"
                        >
                          <option value="2026-27">FY 2026-27</option>
                          <option value="2025-26">FY 2025-26</option>
                          <option value="2024-25">FY 2024-25</option>
                        </select>
                      </div>
                    ) : reportType === 'CUSTOM_RANGE' ? (
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">From Date</label>
                          <input
                            type="date"
                            value={fromDate}
                            onChange={(e) => setFromDate(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">To Date</label>
                          <input
                            type="date"
                            value={toDate}
                            onChange={(e) => setToDate(e.target.value)}
                            className="w-full rounded-xl border border-slate-300 px-2.5 py-2"
                          />
                        </div>
                      </div>
                    ) : (
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">Date Filter Preset</label>
                        <select
                          value={rangePreset}
                          onChange={(e) =>
                            setRangePreset(e.target.value as PartnershipDateRangePreset)
                          }
                          className="w-full rounded-xl border border-slate-300 px-3 py-2 bg-white"
                        >
                          <option value="ALL_TIME">All Time</option>
                          <option value="CURRENT_FY">Current Financial Year</option>
                          <option value="THIS_MONTH">This Month</option>
                          <option value="PREV_MONTH">Previous Month</option>
                          <option value="TODAY">Today</option>
                          <option value="CUSTOM">Custom Range</option>
                        </select>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-4">
                  <h4 className="font-bold text-slate-900 text-sm">
                    Step 3 of 4: Choose Export Format
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setFormat('pdf')}
                      className={`p-4 rounded-xl border text-left space-y-2 ${
                        format === 'pdf'
                          ? 'border-amber-500 bg-[#FFFBEB] ring-1 ring-amber-400'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <FileText className="w-6 h-6 text-[#B45309]" />
                      <div className="font-bold text-slate-900">Professional A4 PDF (.pdf)</div>
                      <p className="text-[11px] text-slate-500">
                        Formatted landscape executive statement with standard vs exceptional rate breakdown.
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormat('xlsx')}
                      className={`p-4 rounded-xl border text-left space-y-2 ${
                        format === 'xlsx'
                          ? 'border-emerald-600 bg-emerald-50/70 ring-1 ring-emerald-500'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <FileSpreadsheet className="w-6 h-6 text-emerald-700" />
                      <div className="font-bold text-slate-900">Microsoft Excel Workbook (.xlsx)</div>
                      <p className="text-[11px] text-slate-500">
                        4 structured worksheets: Summary, Project Ledger, Payment History, Entity Breakdown.
                      </p>
                    </button>
                  </div>
                </div>
              )}

              {step === 4 && statement && (
                <div className="space-y-3">
                  <h4 className="font-bold text-slate-900 text-sm">
                    Step 4 of 4: Review Statement Totals &amp; Download
                  </h4>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 grid grid-cols-2 sm:grid-cols-3 gap-3 text-[11px]">
                    <div>
                      <span className="text-slate-500 block">Business Scope</span>
                      <strong className="text-slate-900">{statement.businessDisplayName}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Period</span>
                      <strong className="text-slate-900">{statement.periodLabel}</strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Generated Date</span>
                      <strong className="font-mono text-slate-900">
                        {formatDateDDMMYYYY(statement.generatedAt)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Net Profit</span>
                      <strong className="font-mono text-emerald-700">
                        {formatINR(statement.totals.totalNetProfit)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Authorized Contribution</span>
                      <strong className="font-mono text-[#B45309]">
                        {formatINR(statement.totals.totalSawariyaJiContribution)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Paid / Pending</span>
                      <strong className="font-mono text-slate-900">
                        {formatINR(statement.totals.totalContributionPaid)} /{' '}
                        {formatINR(statement.totals.totalPendingContribution)}
                      </strong>
                    </div>
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-rose-800">
                  {errorMsg}
                </div>
              )}
            </div>
          )}
        </div>

        {!downloadedFile && !generating && (
          <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-between gap-3 text-xs">
            <button
              type="button"
              disabled={step === 1 || loadingPreview}
              onClick={() => {
                setDirection('backward');
                setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s));
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white font-bold text-slate-700 disabled:opacity-40"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back
            </button>

            {step < 4 ? (
              <button
                type="button"
                disabled={loadingPreview}
                onClick={handleGoNext}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F172A] hover:bg-slate-800 text-white font-bold"
              >
                {loadingPreview && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {step === 3 ? 'Verify & Preview Totals' : 'Continue'}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleGenerateAndDownload}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#B45309] hover:bg-amber-800 text-white font-bold"
              >
                <Download className="w-3.5 h-3.5" />
                Download {format.toUpperCase()} Report
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

