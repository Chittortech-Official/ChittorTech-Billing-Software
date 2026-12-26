'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  ArrowLeft,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Edit2,
  IndianRupee,
  Lock,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { formatINR } from '@/lib/billing/gstEngine';
import { DEFAULT_NEW_CONTRIBUTION_RATE } from '@/lib/partnership/policy';
import {
  calculateVisitChittorgarhFinancials,
  fromPaise,
  toPaise,
} from '@/lib/visit-chittorgarh/calculator';
import type { VisitChittorgarhServiceLineInput } from '@/lib/visit-chittorgarh/types';

type SubStage =
  | { kind: 'service'; idx: number; key: string; label: string }
  | { kind: 'extras_and_completion'; key: string; label: string }
  | { kind: 'summary'; key: string; label: string };

interface BillingAndProfitStepProps {
  services: VisitChittorgarhServiceLineInput[];
  discountAmount: number | null;
  additionalCharges: number | null;
  additionalBusinessExpenses: number | null;
  amountReceived: number | null;
  paymentConfirmed: boolean;
  serviceCompleted: boolean;
  appliedContributionRate?: number;
  errors: Record<string, string>;
  showValidation: boolean;
  isEditingExisting?: boolean;
  onServicesChange: (services: VisitChittorgarhServiceLineInput[]) => void;
  onPricingChange: (nextServices: VisitChittorgarhServiceLineInput[]) => void;
  onSupplierCostChange: (nextServices: VisitChittorgarhServiceLineInput[]) => void;
  onFieldChange: (
    field:
      | 'discountAmount'
      | 'additionalCharges'
      | 'additionalBusinessExpenses'
      | 'serviceCompleted',
    value: number | null | boolean
  ) => void;
  onEditStep3?: () => void;
  onContinueToPayments?: () => void;
}

/**
 * Streamlined GSAP Progressive Step 4 (LIMS ReportsView pattern):
 * - One compact card per service combining Customer Billing + Actual Supplier Cost + Live Profit.
 * - Reuses Provider Name automatically from Step 3 (no duplicate input).
 * - Supplier cost stays blank initially (never defaults to ₹0); valid entry is auto-confirmed.
 * - Followed by 1 compact Additional Expenses & Completion step, then Final Financial Summary.
 */
export function BillingAndProfitStep({
  services,
  discountAmount,
  additionalCharges,
  additionalBusinessExpenses,
  amountReceived,
  paymentConfirmed,
  serviceCompleted,
  appliedContributionRate = DEFAULT_NEW_CONTRIBUTION_RATE,
  errors,
  showValidation,
  isEditingExisting = false,
  onPricingChange,
  onSupplierCostChange,
  onFieldChange,
  onEditStep3,
  onContinueToPayments,
}: BillingAndProfitStepProps) {
  const stages: SubStage[] = useMemo(() => {
    const seq: SubStage[] = services.map((s, idx) => ({
      kind: 'service',
      idx,
      key: `svc_${s.id}`,
      label: `Service ${idx + 1} — ${s.serviceName}`,
    }));
    seq.push({
      kind: 'extras_and_completion',
      key: 'extras_and_completion',
      label: 'Additional Expenses & Delivery',
    });
    seq.push({
      kind: 'summary',
      key: 'summary',
      label: 'Financial Summary',
    });
    return seq;
  }, [services]);

  const [activeSubIdx, setActiveSubIdx] = useState<number>(
    isEditingExisting ? Math.max(0, stages.length - 1) : 0
  );
  const [subDir, setSubDir] = useState<'forward' | 'backward'>('forward');
  const [subError, setSubError] = useState<string>('');
  const [showOptionalDiscount, setShowOptionalDiscount] = useState<boolean>(
    (discountAmount ?? 0) > 0 || (additionalCharges ?? 0) > 0
  );

  const stageCardRef = useRef<HTMLDivElement>(null);
  const ticketCountRef = useRef<HTMLInputElement>(null);
  const customerRateRef = useRef<HTMLInputElement>(null);
  const supplierCostRef = useRef<HTMLInputElement>(null);
  const addExpRef = useRef<HTMLInputElement>(null);

  const safeSubIdx = Math.min(activeSubIdx, Math.max(0, stages.length - 1));
  const activeStage = stages[safeSubIdx];

  useEffect(() => {
    if (!stageCardRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const focusPrimary = () => {
      if (activeStage?.kind === 'service') {
        const line = services[activeStage.idx];
        if (line?.category === 'fort_tickets') {
          const ticketCount =
            (line.details as { numberOfTickets?: number | null })?.numberOfTickets ?? line.quantity;
          if (!ticketCount || ticketCount < 1) {
            ticketCountRef.current?.focus();
          } else {
            supplierCostRef.current?.focus();
          }
          return;
        }
        customerRateRef.current?.focus();
      } else if (activeStage?.kind === 'extras_and_completion') {
        addExpRef.current?.focus();
      }
    };

    if (prefersReduced) {
      focusPrimary();
      return;
    }

    const ctx = gsap.context(() => {
      if (stageCardRef.current) {
        gsap.fromTo(
          stageCardRef.current,
          { x: subDir === 'forward' ? 20 : -20, opacity: 0 },
          {
            x: 0,
            opacity: 1,
            duration: 0.22,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          }
        );
      }
    }, stageCardRef);

    const timer = setTimeout(focusPrimary, 60);
    return () => {
      clearTimeout(timer);
      ctx.revert();
    };
  }, [safeSubIdx, subDir, activeStage?.kind]);

  const effectiveAmountReceived = paymentConfirmed ? (amountReceived ?? 0) : 0;
  const calc = calculateVisitChittorgarhFinancials({
    services,
    discountAmount: discountAmount ?? 0,
    additionalCharges: additionalCharges ?? 0,
    additionalBusinessExpenses: additionalBusinessExpenses ?? 0,
    amountReceived: effectiveAmountReceived,
    serviceCompleted,
    appliedContributionRate,
  });

  const updateCustomerFields = (idx: number, patch: Partial<VisitChittorgarhServiceLineInput>) => {
    setSubError('');
    const copy = [...services];
    copy[idx] = { ...copy[idx], ...patch };
    onPricingChange(copy);
  };

  const handleSupplierCostInput = (idx: number, nextCost: number | null) => {
    setSubError('');
    const copy = [...services];
    if (nextCost === null || !Number.isFinite(nextCost)) {
      // Never auto-default to ₹0 when blank
      copy[idx] = {
        ...copy[idx],
        supplierCostAgreed: null,
        supplierCostConfirmed: false,
        supplierCostStatus: 'PENDING',
      };
    } else {
      const normalizedCost = fromPaise(Math.max(0, toPaise(nextCost)));
      // Valid entered actual supplier cost is automatically treated as confirmed
      copy[idx] = {
        ...copy[idx],
        supplierCostAgreed: normalizedCost,
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED',
      };
    }
    onSupplierCostChange(copy);
  };

  const getRestaurantCommission = (line: VisitChittorgarhServiceLineInput): number | null => {
    const details = (line.details || {}) as { restaurantCommission?: number | null };
    if (details.restaurantCommission !== undefined) {
      return details.restaurantCommission;
    }
    if (
      line.customerUnitRate !== null &&
      line.customerUnitRate !== undefined &&
      line.supplierCostAgreed !== null &&
      line.supplierCostAgreed !== undefined
    ) {
      return fromPaise(Math.max(0, toPaise(line.customerUnitRate) - toPaise(line.supplierCostAgreed)));
    }
    return null;
  };

  const handleRestaurantBillChange = (idx: number, nextBill: number | null) => {
    setSubError('');
    const copy = [...services];
    const current = copy[idx];
    const normalizedBill = nextBill === null ? null : fromPaise(Math.max(0, toPaise(nextBill)));
    const comm = getRestaurantCommission(current);
    const hasComm = comm !== null && comm !== undefined && Number.isFinite(comm);

    copy[idx] = {
      ...current,
      pricingMode: 'LUMP_SUM',
      quantity: 1,
      customerUnitRate: normalizedBill,
      ...(hasComm
        ? {
            supplierCostAgreed:
              normalizedBill === null
                ? 0
                : fromPaise(Math.max(0, toPaise(normalizedBill) - toPaise(comm!))),
            supplierCostConfirmed: true,
            supplierCostStatus: 'CONFIRMED',
          }
        : {}),
    };
    onPricingChange(copy);
  };

  const handleRestaurantCommissionChange = (idx: number, nextComm: number | null) => {
    setSubError('');
    const copy = [...services];
    const current = copy[idx];
    const normalizedComm = nextComm === null ? null : fromPaise(Math.max(0, toPaise(nextComm)));
    const nextDetails = {
      ...((current.details || {}) as Record<string, unknown>),
      restaurantCommission: normalizedComm,
    };

    if (normalizedComm === null || !Number.isFinite(normalizedComm)) {
      copy[idx] = {
        ...current,
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        details: nextDetails,
        supplierCostAgreed: null,
        supplierCostConfirmed: false,
        supplierCostStatus: 'PENDING',
      };
    } else {
      const billPaise = toPaise(current.customerUnitRate ?? 0);
      const commPaise = toPaise(normalizedComm);
      copy[idx] = {
        ...current,
        pricingMode: 'LUMP_SUM',
        quantity: 1,
        details: nextDetails,
        supplierCostAgreed: fromPaise(Math.max(0, billPaise - commPaise)),
        supplierCostConfirmed: true,
        supplierCostStatus: 'CONFIRMED',
      };
    }
    onSupplierCostChange(copy);
  };

  const validateCurrentSubStage = (): boolean => {
    setSubError('');
    if (!activeStage) return true;
    if (activeStage.kind === 'service') {
      const line = services[activeStage.idx];
      if (!line) return false;
      if (line.category === 'fort_tickets') {
        const ticketCount =
          (line.details as { numberOfTickets?: number | null })?.numberOfTickets ?? line.quantity;
        if (
          ticketCount === null ||
          ticketCount === undefined ||
          !Number.isInteger(ticketCount) ||
          ticketCount < 1
        ) {
          setSubError('Enter the total number of tickets (at least 1).');
          ticketCountRef.current?.focus();
          return false;
        }
        if (line.supplierCostAgreed === null || line.supplierCostAgreed === undefined) {
          setSubError(
            'Enter the total ticket purchase cost (type 0 explicitly only if there is no ticket purchase cost).'
          );
          supplierCostRef.current?.focus();
          return false;
        }
        if (
          line.customerUnitRate === null ||
          line.customerUnitRate === undefined ||
          line.customerUnitRate < 0 ||
          (services.length === 1 && line.customerUnitRate <= 0)
        ) {
          setSubError('Enter the total amount charged to the customer for tickets.');
          customerRateRef.current?.focus();
          return false;
        }
        return true;
      }
      if (line.category === 'restaurant_dining') {
        if (
          line.customerUnitRate === null ||
          line.customerUnitRate === undefined ||
          line.customerUnitRate < 0 ||
          (services.length === 1 && line.customerUnitRate <= 0)
        ) {
          setSubError('Enter the total restaurant bill amount.');
          customerRateRef.current?.focus();
          return false;
        }
        const comm = getRestaurantCommission(line);
        if (comm === null || comm === undefined || comm < 0) {
          setSubError(
            'Enter your commission amount (type 0 explicitly only if there is no commission).'
          );
          supplierCostRef.current?.focus();
          return false;
        }
        if (toPaise(comm) > toPaise(line.customerUnitRate)) {
          setSubError('Your commission cannot exceed the total restaurant bill.');
          supplierCostRef.current?.focus();
          return false;
        }
        return true;
      }
      if (
        line.pricingMode !== 'LUMP_SUM' &&
        (line.quantity === null || line.quantity === undefined || !Number.isInteger(line.quantity) || line.quantity < 1)
      ) {
        setSubError('Enter a valid whole number quantity (at least 1).');
        return false;
      }
      if (
        line.customerUnitRate === null ||
        line.customerUnitRate === undefined ||
        line.customerUnitRate < 0 ||
        (services.length === 1 && line.customerUnitRate <= 0)
      ) {
        setSubError('Enter a valid amount charged to the customer.');
        customerRateRef.current?.focus();
        return false;
      }
      if (line.supplierCostAgreed === null || line.supplierCostAgreed === undefined) {
        setSubError(
          'Enter the actual supplier cost (type 0 explicitly only if there is no supplier cost).'
        );
        supplierCostRef.current?.focus();
        return false;
      }
    }
    return true;
  };

  const goSubStage = (targetIdx: number) => {
    if (targetIdx > safeSubIdx && !validateCurrentSubStage()) return;
    setSubError('');
    setSubDir(targetIdx >= safeSubIdx ? 'forward' : 'backward');
    setActiveSubIdx(Math.max(0, Math.min(stages.length - 1, targetIdx)));
  };

  const handleServiceCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter') return;
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    if (tag === 'button' || tag === 'textarea') return;
    e.preventDefault();
    e.stopPropagation();

    if (activeStage?.kind === 'service') {
      const line = services[activeStage.idx];
      if (line?.category === 'fort_tickets') {
        if (target === ticketCountRef.current) {
          supplierCostRef.current?.focus();
          return;
        }
        if (target === supplierCostRef.current) {
          customerRateRef.current?.focus();
          return;
        }
      } else if (target === customerRateRef.current) {
        supplierCostRef.current?.focus();
        return;
      }
    }

    if (safeSubIdx < stages.length - 1) {
      goSubStage(safeSubIdx + 1);
    } else {
      onContinueToPayments?.();
    }
  };

  if (services.length === 0) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-xs text-amber-900">
        Select at least one service in Step 3 before entering billing and supplier costs.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
            Step 4 of 6 • Stage {safeSubIdx + 1} of {stages.length}
          </span>
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            Customer Billing &amp; Business Profit
          </h3>
        </div>

        <div className="text-right">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
            Total Customer Bill
          </span>
          <span className="text-base font-extrabold font-mono text-blue-900">
            {formatINR(calc.finalCustomerBilling)}
          </span>
        </div>
      </div>

      {/* Compact Editable Completed-Service Pills */}
      {safeSubIdx > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {stages.slice(0, safeSubIdx).map((st, idx) => {
            let pillText = '';
            if (st.kind === 'service') {
              const cLine = calc.services[st.idx];
              const sLine = services[st.idx];
              const charge = cLine?.customerLineTotal || 0;
              const cost = sLine?.supplierCostAgreed;
              const profit =
                cost !== null && cost !== undefined
                  ? fromPaise(toPaise(charge) - toPaise(cost))
                  : null;
              const fortTicketCount =
                sLine?.category === 'fort_tickets'
                  ? (sLine.details as { numberOfTickets?: number | null })?.numberOfTickets ??
                    sLine.quantity
                  : null;
              pillText = `${
                sLine?.category === 'fort_tickets' && fortTicketCount
                  ? `${cLine?.serviceName} (${fortTicketCount} Tickets)`
                  : cLine?.serviceName
              }: Bill ${formatINR(charge)} • Cost ${
                cost !== null && cost !== undefined ? formatINR(cost) : 'Pending'
              }${profit !== null ? ` • Profit ${formatINR(profit)}` : ''}`;
            } else if (st.kind === 'extras_and_completion') {
              pillText = `Extra Exp: ${formatINR(additionalBusinessExpenses ?? 0)} • ${
                serviceCompleted ? 'Completed' : 'Upcoming'
              }`;
            }

            return (
              <button
                key={st.key}
                type="button"
                onClick={() => goSubStage(idx)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 hover:bg-emerald-100 px-2.5 py-1 text-[11px] font-semibold text-emerald-900 transition-colors"
              >
                <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                <span className="truncate max-w-[320px]">{pillText}</span>
                <Edit2 className="w-2.5 h-2.5 opacity-60 shrink-0" />
              </button>
            );
          })}
        </div>
      )}

      {/* Single Progressive Sub-Stage Card */}
      <div
        ref={stageCardRef}
        onKeyDown={handleServiceCardKeyDown}
        className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4 shadow-2xs"
      >
        {activeStage?.kind === 'service' && (() => {
          const idx = activeStage.idx;
          const rawLine = services[idx];
          const calcLine = calc.services[idx];
          if (!rawLine || !calcLine) return null;

          const hasCost =
            rawLine.supplierCostAgreed !== null && rawLine.supplierCostAgreed !== undefined;
          const lineProfit = hasCost
            ? fromPaise(toPaise(calcLine.customerLineTotal) - toPaise(rawLine.supplierCostAgreed!))
            : null;

          return (
            <div className="space-y-4">
              {/* Header with Reused Provider Badge from Step 3 */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-blue-600 flex items-center gap-1">
                    <IndianRupee className="w-3 h-3" />
                    Service {idx + 1} of {services.length}
                  </span>
                  <h4 className="text-sm sm:text-base font-bold text-slate-900 mt-0.5">
                    {rawLine.serviceName}
                  </h4>
                </div>

                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-700">
                    <UserCheck className="w-3.5 h-3.5 text-slate-500" />
                    Provider:{' '}
                    <span className="text-slate-900 font-bold">
                      {rawLine.supplierName.trim() || 'Optional / Self-Provided'}
                    </span>
                  </span>
                  {onEditStep3 && (
                    <button
                      type="button"
                      onClick={onEditStep3}
                      className="text-[11px] font-semibold text-blue-600 hover:underline"
                    >
                      Edit Step 3
                    </button>
                  )}
                </div>
              </div>

              {/* Combined Customer Charge + Actual Supplier Cost Inputs */}
              {rawLine.category === 'fort_tickets' ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Total Number of Tickets
                    </label>
                    <NumericInput
                      ref={ticketCountRef}
                      mode="integer"
                      value={
                        (rawLine.details as { numberOfTickets?: number | null })?.numberOfTickets ??
                        rawLine.quantity ??
                        null
                      }
                      onChangeValue={(next) =>
                        updateCustomerFields(idx, {
                          pricingMode: 'LUMP_SUM',
                          quantity: next,
                          details: {
                            ...((rawLine.details || {}) as Record<string, unknown>),
                            numberOfTickets: next,
                          },
                        })
                      }
                      placeholder="e.g. 4"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-amber-900 mb-1">
                      Total Ticket Purchase Cost (₹)
                    </label>
                    <NumericInput
                      ref={supplierCostRef}
                      mode="decimal"
                      value={rawLine.supplierCostAgreed}
                      onChangeValue={(next) => handleSupplierCostInput(idx, next)}
                      placeholder="Actual total paid (0 if free)"
                      className="w-full rounded-lg border border-amber-300 bg-amber-50/30 px-3 py-2 text-xs font-mono text-slate-900 focus:border-amber-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Total Amount Charged to Customer (₹)
                    </label>
                    <NumericInput
                      ref={customerRateRef}
                      mode="decimal"
                      value={rawLine.customerUnitRate}
                      onChangeValue={(next) =>
                        updateCustomerFields(idx, {
                          pricingMode: 'LUMP_SUM',
                          customerUnitRate:
                            next === null ? null : fromPaise(Math.max(0, toPaise(next))),
                        })
                      }
                      placeholder="Total customer charge (₹)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>
                </div>
              ) : rawLine.category === 'restaurant_dining' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Total Restaurant Bill (₹)
                    </label>
                    <NumericInput
                      ref={customerRateRef}
                      mode="decimal"
                      value={rawLine.customerUnitRate}
                      onChangeValue={(next) => handleRestaurantBillChange(idx, next)}
                      placeholder="Total bill shown to customer (₹)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-emerald-800 mb-1">
                      Your Commission Received (₹)
                    </label>
                    <NumericInput
                      ref={supplierCostRef}
                      mode="decimal"
                      value={getRestaurantCommission(rawLine)}
                      onChangeValue={(next) => handleRestaurantCommissionChange(idx, next)}
                      placeholder="Your commission / profit (₹)"
                      className="w-full rounded-lg border border-emerald-300 bg-emerald-50/30 px-3 py-2 text-xs font-mono text-slate-900 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Pricing Mode
                    </label>
                    <select
                      value={rawLine.pricingMode}
                      onChange={(e) =>
                        updateCustomerFields(idx, {
                          pricingMode: e.target.value as 'PER_UNIT' | 'LUMP_SUM',
                        })
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                    >
                      <option value="PER_UNIT">Per Unit</option>
                      <option value="LUMP_SUM">Lump Sum</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Quantity
                    </label>
                    <NumericInput
                      mode="integer"
                      disabled={rawLine.pricingMode === 'LUMP_SUM'}
                      value={rawLine.pricingMode === 'LUMP_SUM' ? 1 : rawLine.quantity}
                      onChangeValue={(next) =>
                        updateCustomerFields(idx, { quantity: next })
                      }
                      placeholder="Qty"
                      className="w-full rounded-lg border border-slate-300 bg-white disabled:bg-slate-100 px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      {rawLine.pricingMode === 'LUMP_SUM'
                        ? 'Customer Charge (₹)'
                        : 'Customer Unit Rate (₹)'}
                    </label>
                    <NumericInput
                      ref={customerRateRef}
                      mode="decimal"
                      value={rawLine.customerUnitRate}
                      onChangeValue={(next) =>
                        updateCustomerFields(idx, {
                          customerUnitRate: next === null ? null : fromPaise(Math.max(0, toPaise(next))),
                        })
                      }
                      placeholder="Enter charge (₹)"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-amber-900 mb-1">
                      Actual Supplier Cost (₹)
                    </label>
                    <NumericInput
                      ref={supplierCostRef}
                      mode="decimal"
                      value={rawLine.supplierCostAgreed}
                      onChangeValue={(next) => handleSupplierCostInput(idx, next)}
                      placeholder="Enter cost (0 if free)"
                      className="w-full rounded-lg border border-amber-300 bg-amber-50/30 px-3 py-2 text-xs font-mono text-slate-900 focus:border-amber-500 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Compact Service Profit Strip */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-xs">
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    {rawLine.category === 'restaurant_dining'
                      ? 'Total Bill (Customer)'
                      : 'Customer Charge'}
                  </span>
                  <span className="text-sm font-extrabold font-mono text-slate-900">
                    {formatINR(calcLine.customerLineTotal)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    {rawLine.category === 'restaurant_dining'
                      ? 'Restaurant Payout (Internal)'
                      : 'Actual Supplier Cost (Internal)'}
                  </span>
                  <span className="text-sm font-extrabold font-mono text-rose-700">
                    {hasCost ? formatINR(rawLine.supplierCostAgreed!) : 'Enter amount'}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                    {rawLine.category === 'restaurant_dining'
                      ? 'Your Commission (Profit)'
                      : 'Business Profit (Service)'}
                  </span>
                  <span
                    className={`text-sm font-extrabold font-mono ${
                      lineProfit === null
                        ? 'text-amber-700'
                        : lineProfit >= 0
                        ? 'text-emerald-700'
                        : 'text-red-700'
                    }`}
                  >
                    {lineProfit !== null
                      ? formatINR(lineProfit)
                      : rawLine.category === 'restaurant_dining'
                      ? 'Pending commission'
                      : 'Pending cost input'}
                  </span>
                </div>
              </div>
            </div>
          );
        })()}

        {activeStage?.kind === 'extras_and_completion' && (
          <div className="space-y-4">
            <div className="border-b border-slate-100 pb-2.5">
              <span className="text-[10.5px] font-bold uppercase tracking-wider text-blue-600">
                Final Expense &amp; Completion Details
              </span>
              <h4 className="text-sm sm:text-base font-bold text-slate-900 mt-0.5">
                Additional Business Expenses &amp; Service Delivery Status
              </h4>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Additional Attributable Business Expenses (₹)
                </label>
                <NumericInput
                  ref={addExpRef}
                  mode="decimal"
                  value={additionalBusinessExpenses}
                  onChangeValue={(next) =>
                    onFieldChange(
                      'additionalBusinessExpenses',
                      next === null ? null : fromPaise(Math.max(0, toPaise(next)))
                    )
                  }
                  placeholder="0.00 (Tolls, parking, water — optional)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-slate-700">
                  Service Completion Status
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => onFieldChange('serviceCompleted', true)}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold text-left transition-all ${
                      serviceCompleted
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-900 ring-1 ring-emerald-500'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Yes — Completed
                  </button>
                  <button
                    type="button"
                    onClick={() => onFieldChange('serviceCompleted', false)}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold text-left transition-all ${
                      !serviceCompleted
                        ? 'border-amber-600 bg-amber-50 text-amber-900 ring-1 ring-amber-500'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    Upcoming / Pending
                  </button>
                </div>
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setShowOptionalDiscount((p) => !p)}
                className="text-[11px] font-semibold text-slate-600 hover:text-blue-700 underline"
              >
                {showOptionalDiscount
                  ? 'Hide invoice discount / additional customer charge'
                  : '+ Optional: Add invoice discount or extra customer charge'}
              </button>

              {showOptionalDiscount && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2.5 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Discount Amount (₹)
                    </label>
                    <NumericInput
                      mode="decimal"
                      value={discountAmount}
                      onChangeValue={(next) =>
                        onFieldChange(
                          'discountAmount',
                          next === null ? null : fromPaise(Math.max(0, toPaise(next)))
                        )
                      }
                      placeholder="0.00"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Additional Customer Charges (₹)
                    </label>
                    <NumericInput
                      mode="decimal"
                      value={additionalCharges}
                      onChangeValue={(next) =>
                        onFieldChange(
                          'additionalCharges',
                          next === null ? null : fromPaise(Math.max(0, toPaise(next)))
                        )
                      }
                      placeholder="0.00"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-mono"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeStage?.kind === 'summary' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div>
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-blue-600 flex items-center gap-1">
                  <Lock className="w-3 h-3" />
                  Internal Profitability Overview
                </span>
                <h4 className="text-sm sm:text-base font-bold text-slate-900 mt-0.5">
                  Billing &amp; Net Profit Summary
                </h4>
              </div>
              <span className="text-[11px] font-semibold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                {!calc.hasUnknownSupplierCost
                  ? 'Net Profit & Contribution Calculated'
                  : 'Supplier Cost Required'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <SummaryTile label="Customer Billing" value={formatINR(calc.finalCustomerBilling)} tone="neutral" />
              <SummaryTile
                label="Supplier Costs"
                value={formatINR(calc.totalSupplierCosts)}
                tone="neutral"
              />
              <SummaryTile
                label="Total Expenses"
                value={formatINR(calc.totalAttributableExpenses)}
                tone="neutral"
              />
              <SummaryTile
                label="Net Business Profit"
                value={
                  calc.expectedProfit !== null
                    ? formatINR(calc.expectedProfit)
                    : 'Pending cost input'
                }
                tone={
                  calc.expectedProfit !== null
                    ? calc.expectedProfit >= 0
                      ? 'emerald'
                      : 'red'
                    : 'amber'
                }
              />
              <SummaryTile
                label={`Sawariya Ji (${appliedContributionRate}%)`}
                value={
                  calc.sawariyaJiContribution !== null
                    ? formatINR(calc.sawariyaJiContribution)
                    : 'Pending cost input'
                }
                tone="amber"
                icon={<Sparkles className="w-3.5 h-3.5 text-amber-600" />}
              />
              <SummaryTile
                label="Remaining Profit"
                value={
                  calc.remainingBusinessProfit !== null
                    ? formatINR(calc.remainingBusinessProfit)
                    : 'Pending cost input'
                }
                tone="blue"
                icon={<Calculator className="w-3.5 h-3.5 text-blue-600" />}
              />
            </div>
          </div>
        )}

        {(subError || (showValidation && errors.billing)) && (
          <p className="text-xs text-red-600 font-semibold" role="alert">
            {subError || errors.billing}
          </p>
        )}

        {/* Inner Progressive Navigation Controls */}
        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <button
            type="button"
            disabled={safeSubIdx === 0}
            onClick={() => goSubStage(safeSubIdx - 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Previous
          </button>

          {safeSubIdx < stages.length - 1 ? (
            <button
              type="button"
              onClick={() => goSubStage(safeSubIdx + 1)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold"
            >
              Next Service / Continue
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            onContinueToPayments && (
              <button
                type="button"
                onClick={onContinueToPayments}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold"
              >
                Continue to Customer Payments
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value: string;
  tone: 'neutral' | 'emerald' | 'red' | 'amber' | 'blue';
  icon?: React.ReactNode;
}) {
  const colors = {
    neutral: 'bg-slate-50 border-slate-200 text-slate-900',
    emerald: 'bg-emerald-50 border-emerald-200 text-emerald-900',
    red: 'bg-red-50 border-red-200 text-red-900',
    amber: 'bg-amber-50 border-amber-300 text-amber-950',
    blue: 'bg-blue-50 border-blue-200 text-blue-950',
  }[tone];

  return (
    <div className={`rounded-xl border px-3 py-2.5 ${colors}`}>
      <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider opacity-75">
        <span className="truncate">{label}</span>
        {icon}
      </div>
      <div className="text-xs font-extrabold font-mono mt-1">{value}</div>
    </div>
  );
}
