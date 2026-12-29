'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { ArrowLeft, ArrowRight, FileCheck2, SkipForward } from 'lucide-react';
import { exportVisitInvoiceWithLinksToPdf } from '@/lib/visit-chittorgarh/visitPdfExporter';
import {
  DEFAULT_NEW_CONTRIBUTION_RATE,
  LEGACY_FALLBACK_CONTRIBUTION_RATE,
} from '@/lib/partnership/policy';
import {
  calculateVisitChittorgarhFinancials,
  fromPaise,
  toPaise,
} from '@/lib/visit-chittorgarh/calculator';
import type { PartnershipRateAuthorizationInput } from '@/lib/partnership/types';
import { SERVICE_CATEGORY_MAP } from '@/lib/visit-chittorgarh/serviceCatalog';
import type {
  VisitChittorgarhCustomerPaymentDraft,
  VisitChittorgarhInvoice,
  VisitChittorgarhServiceLineInput,
  VisitChittorgarhSupplierPaymentDraft,
  VisitChittorgarhTourDetails,
} from '@/lib/visit-chittorgarh/types';
import {
  customerPaymentSchema,
  visitCustomerSchema,
  visitTourDetailsSchema,
} from '@/lib/visit-chittorgarh/validation';
import { BillingAndProfitStep } from './BillingAndProfitStep';
import { CustomerDetailsStep, type CustomerFormState } from './CustomerDetailsStep';
import { CustomerPaymentStep } from './CustomerPaymentStep';
import {
  INVOICE_GENERATION_STAGES,
  InvoiceGenerationModal,
} from './InvoiceGenerationModal';
import { InvoiceReviewStep } from './InvoiceReviewStep';
import { InvoiceWizardProgress } from './InvoiceWizardProgress';
import { ServiceSelectionStep } from './ServiceSelectionStep';
import { TourVisitorDetailsStep } from './TourVisitorDetailsStep';
import { VisitChittorgarhInvoiceTemplate } from './VisitChittorgarhInvoiceTemplate';
import { VisitChittorgarhPreviewModal } from './VisitChittorgarhPreviewModal';
import { SawariyaJiConfirmationModal } from '../partnership/SawariyaJiConfirmationModal';

const DEFAULT_TERMS = [
  'Bookings and monument timings are subject to government/site schedule.',
  'Balance payment, if any, must be settled on or before tour completion.',
  'Thank you for travelling with Visit Chittorgarh.',
];

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

function createIdempotencyKey(): string {
  return `vc_idemp_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

interface VisitChittorgarhInvoiceWizardProps {
  initialInvoice?: VisitChittorgarhInvoice | null;
  onSavedNavigateToList?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

export function VisitChittorgarhInvoiceWizard({
  initialInvoice,
  onSavedNavigateToList,
  onDirtyChange,
}: VisitChittorgarhInvoiceWizardProps) {
  const today = useMemo(() => todayISO(), []);

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4 | 5 | 6>(1);
  const [maxReachedStep, setMaxReachedStep] = useState<number>(initialInvoice ? 6 : 1);
  const [completedSteps, setCompletedSteps] = useState<Record<number, boolean>>(
    initialInvoice ? { 1: true, 2: true, 3: true, 4: true, 5: true, 6: true } : {}
  );
  const [direction, setDirection] = useState<'forward' | 'backward'>('forward');

  const [suggestedNumber, setSuggestedNumber] = useState<string>(
    initialInvoice?.invoiceNumber || 'VC/2026-27/001'
  );
  const [repositoryMode, setRepositoryMode] = useState<string>('firestore-live');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(
    initialInvoice?.idempotencyKey || createIdempotencyKey()
  );

  const [issueDate, setIssueDate] = useState<string>(initialInvoice?.issueDate || today);
  const [customer, setCustomer] = useState<CustomerFormState>(
    initialInvoice
      ? {
          id: initialInvoice.customerId,
          ...initialInvoice.customerSnapshot,
        }
      : {
          fullName: '',
          country: 'India',
          countryCode: 'IN',
          dialCode: '+91',
          mobileNumber: '',
          email: '',
          city: '',
          stateProvince: '',
          address: '',
        }
  );

  const [tourDetails, setTourDetails] = useState<VisitChittorgarhTourDetails>(
    initialInvoice?.tourDetails || {
      arrivalDate: '',
      visitDate: today,
      departureDate: '',
      touristCount: null,
      destination: 'Chittorgarh Fort & Heritage Circuit',
    }
  );

  const [services, setServices] = useState<VisitChittorgarhServiceLineInput[]>(
    initialInvoice?.services || []
  );
  const [discountAmount, setDiscountAmount] = useState<number | null>(
    initialInvoice && initialInvoice.discountAmount > 0 ? initialInvoice.discountAmount : null
  );
  const [additionalCharges, setAdditionalCharges] = useState<number | null>(
    initialInvoice && initialInvoice.additionalCharges > 0 ? initialInvoice.additionalCharges : null
  );
  const [additionalBusinessExpenses, setAdditionalBusinessExpenses] = useState<number | null>(
    initialInvoice && initialInvoice.internalFinancials.additionalBusinessExpenses > 0
      ? initialInvoice.internalFinancials.additionalBusinessExpenses
      : null
  );
  const [serviceCompleted, setServiceCompleted] = useState<boolean>(
    initialInvoice?.serviceCompleted ?? true
  );

  const [customerPayment, setCustomerPayment] = useState<VisitChittorgarhCustomerPaymentDraft>(
    initialInvoice?.customerPayment || {
      method: 'UPI',
      paymentStage: 'PAYMENT_NOT_RECEIVED',
      amountReceived: 0,
      paymentDate: today,
      upiReference: '',
      remarks: '',
    }
  );
  const [paymentConfirmed, setPaymentConfirmed] = useState<boolean>(Boolean(initialInvoice));
  const [billingAtPaymentConfirm, setBillingAtPaymentConfirm] = useState<number>(
    initialInvoice?.finalCustomerBilling || 0
  );
  const [paymentReconfirmReason, setPaymentReconfirmReason] = useState<string>('');

  const [supplierPayments, setSupplierPayments] = useState<VisitChittorgarhSupplierPaymentDraft[]>(
    initialInvoice?.internalFinancials.supplierPayments || []
  );
  const [terms, setTerms] = useState<string[]>(initialInvoice?.terms || DEFAULT_TERMS);
  const [notes, setNotes] = useState<string>(initialInvoice?.notes || '');
  const [internalRemarks, setInternalRemarks] = useState<string>(
    initialInvoice?.internalFinancials.internalRemarks || ''
  );

  // Interaction-based validation state (prevents premature red errors on mount)
  const [touchedFields, setTouchedFields] = useState<Record<string, boolean>>({});
  const [attemptedSteps, setAttemptedSteps] = useState<Record<number, boolean>>({});

  const [modalOpen, setModalOpen] = useState(false);
  const [modalPhase, setModalPhase] = useState<'confirm' | 'generating' | 'success' | 'error'>(
    'confirm'
  );
  const [activeStageIndex, setActiveStageIndex] = useState(0);
  const [savedInvoice, setSavedInvoice] = useState<VisitChittorgarhInvoice | null>(null);
  const [errorMessage, setErrorMessage] = useState('');
  const [previewInvoice, setPreviewInvoice] = useState<VisitChittorgarhInvoice | null>(null);
  const [showPartnershipConfirmModal, setShowPartnershipConfirmModal] = useState(false);
  const [confirmedRateAuth, setConfirmedRateAuth] =
    useState<PartnershipRateAuthorizationInput | null>(
      initialInvoice?.partnershipPreview?.isExceptionalRate
        ? {
            appliedContributionRate:
              initialInvoice.partnershipPreview.appliedContributionRate ??
              initialInvoice.partnershipPreview.contributionRate,
            isExceptionalRate: true,
            exceptionReason: initialInvoice.partnershipPreview.exceptionReason,
            historicalAgreementReference:
              initialInvoice.partnershipPreview.historicalAgreementReference,
          }
        : null
    );

  const stagePanelRef = useRef<HTMLDivElement>(null);

  // Notify parent when wizard has unsaved user edits (used by Unsaved Invoice Changes modal)
  const isDirty = useMemo(() => {
    if (savedInvoice) return false;
    return Boolean(
      customer.fullName.trim() ||
        customer.mobileNumber.trim() ||
        customer.email.trim() ||
        services.length > 0 ||
        notes.trim() ||
        internalRemarks.trim()
    );
  }, [savedInvoice, customer, services.length, notes, internalRemarks]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isDirty]);

  // Fetch next suggested Visit Chittorgarh number without consuming counter
  useEffect(() => {
    if (initialInvoice) return;
    let active = true;
    fetch(
      `/api/visit-chittorgarh/invoices?previewNextNumber=true&issueDate=${encodeURIComponent(issueDate)}`
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { invoiceNumber?: string; repositoryMode?: string } | null) => {
        if (!active || !data) return;
        if (data.invoiceNumber) setSuggestedNumber(data.invoiceNumber);
        if (data.repositoryMode) setRepositoryMode(data.repositoryMode);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [initialInvoice, issueDate]);

  // Synchronize supplier payout rows cleanly whenever services or agreed supplier costs change
  useEffect(() => {
    setSupplierPayments((prev) =>
      services.map((line) => {
        const existing = prev.find((p) => p.serviceLineId === line.id);
        const catMeta = SERVICE_CATEGORY_MAP[line.category];
        return {
          id: existing?.id || `sup_${line.id}`,
          serviceLineId: line.id,
          serviceName: line.serviceName,
          supplierRole: existing?.supplierRole || catMeta?.supplierRole || 'OTHER_SUPPLIER',
          supplierName: line.supplierName || '',
          agreedCost: line.supplierCostAgreed ?? 0,
          amountPaid: existing ? existing.amountPaid : 0,
          paymentDate: existing?.paymentDate || today,
          method: existing?.method || 'Cash',
          transactionRef: existing?.transactionRef || '',
          remarks: existing?.remarks || '',
        };
      })
    );
  }, [services, today]);

  // Directional GSAP slide transition matching LIMS ReportsView.tsx with gsap.context() cleanup
  useEffect(() => {
    const el = stagePanelRef.current;
    if (!el) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (stagePanelRef.current) {
        gsap.fromTo(
          stagePanelRef.current,
          { x: direction === 'forward' ? 24 : -24, opacity: 0 },
          {
            x: 0,
            opacity: 1,
            duration: 0.25,
            ease: 'power2.out',
            clearProps: 'transform,opacity',
          }
        );
      }
    }, stagePanelRef);

    return () => ctx.revert();
  }, [currentStep, direction]);

  const appliedContributionRate =
    confirmedRateAuth?.isExceptionalRate &&
    typeof confirmedRateAuth.appliedContributionRate === 'number'
      ? confirmedRateAuth.appliedContributionRate
      : initialInvoice
        ? (initialInvoice.partnershipPreview?.appliedContributionRate ??
          initialInvoice.internalFinancials?.sawariyaJiContributionRate ??
          LEGACY_FALLBACK_CONTRIBUTION_RATE)
        : DEFAULT_NEW_CONTRIBUTION_RATE;

  const calc = useMemo(
    () =>
      calculateVisitChittorgarhFinancials({
        services,
        discountAmount: discountAmount ?? 0,
        additionalCharges: additionalCharges ?? 0,
        additionalBusinessExpenses: additionalBusinessExpenses ?? 0,
        amountReceived: paymentConfirmed ? (customerPayment.amountReceived ?? 0) : 0,
        serviceCompleted,
        appliedContributionRate,
        supplierPayments: supplierPayments.map((s) => ({
          ...s,
          amountPaid: s.amountPaid ?? 0,
        })),
      }),
    [
      services,
      discountAmount,
      additionalCharges,
      additionalBusinessExpenses,
      paymentConfirmed,
      customerPayment.amountReceived,
      serviceCompleted,
      appliedContributionRate,
      supplierPayments,
    ]
  );

  // Dependency-aware step invalidation helpers
  const invalidateStepsFrom = useCallback((fromStep: number) => {
    setCompletedSteps((prev) => {
      const next = { ...prev };
      for (let s = fromStep; s <= 6; s++) {
        next[s] = false;
      }
      return next;
    });
  }, []);

  // Watch billing changes after customer payment was previously confirmed -> preserve entered amountReceived & require reconfirmation!
  useEffect(() => {
    if (!paymentConfirmed) return;
    if (toPaise(calc.finalCustomerBilling) !== toPaise(billingAtPaymentConfirm)) {
      const oldBill = billingAtPaymentConfirm;
      const newBill = calc.finalCustomerBilling;
      const keptAmt = customerPayment.amountReceived ?? 0;
      const keptPaise = toPaise(keptAmt);
      const newBillPaise = toPaise(newBill);
      setPaymentConfirmed(false);
      invalidateStepsFrom(5);
      setCustomerPayment((prev: VisitChittorgarhCustomerPaymentDraft) => ({
        ...prev,
        paymentStage:
          prev.amountReceived === null
            ? 'ADVANCE_RECEIVED'
            : keptPaise <= 0
            ? 'PAYMENT_NOT_RECEIVED'
            : keptPaise >= newBillPaise && newBillPaise > 0
            ? 'FULL_PAYMENT_RECEIVED'
            : 'ADVANCE_RECEIVED',
      }));
      setPaymentReconfirmReason(
        `Customer billing changed from ₹${oldBill.toLocaleString('en-IN')} to ₹${newBill.toLocaleString('en-IN')}. Previously entered amount ₹${keptAmt.toLocaleString('en-IN')} is preserved — please confirm payment status and updated balance due.`
      );
    }
  }, [
    paymentConfirmed,
    calc.finalCustomerBilling,
    billingAtPaymentConfirm,
    customerPayment.amountReceived,
    invalidateStepsFrom,
  ]);

  // Compute live validation errors cleanly without prematurely flashing them until touched or submitted
  const computeErrorsForStep = useCallback(
    (step: number): Record<string, string> => {
      const errs: Record<string, string> = {};
      if (step === 1) {
        const res = visitCustomerSchema.safeParse(customer);
        if (!res.success) {
          for (const issue of res.error.issues) {
            const key = String(issue.path[0] || 'fullName');
            if (!errs[key]) errs[key] = issue.message;
          }
        }
      } else if (step === 2) {
        const res = visitTourDetailsSchema.safeParse(tourDetails);
        if (!res.success) {
          for (const issue of res.error.issues) {
            const key = String(issue.path[0] || 'visitDate');
            if (!errs[key]) errs[key] = issue.message;
          }
        }
      } else if (step === 3) {
        if (services.length === 0) {
          errs.services = 'Select at least one tourism service before continuing.';
        }
      } else if (step === 4) {
        if (services.some((s) => !s.serviceName.trim())) {
          errs.billing = 'Every selected service must have a display name.';
        } else if (
          services.some((s) => {
            if (s.category === 'fort_tickets') {
              const ticketCount =
                (s.details as { numberOfTickets?: number | null })?.numberOfTickets ?? s.quantity;
              return (
                ticketCount === null ||
                ticketCount === undefined ||
                !Number.isInteger(ticketCount) ||
                ticketCount < 1
              );
            }
            return (
              s.pricingMode !== 'LUMP_SUM' &&
              (s.quantity === null || s.quantity === undefined || !Number.isInteger(s.quantity) || s.quantity < 1)
            );
          })
        ) {
          errs.billing = 'Enter a valid whole number quantity or ticket count (at least 1) for every service.';
        } else if (
          services.some(
            (s) => s.customerUnitRate === null || s.customerUnitRate === undefined || s.customerUnitRate < 0
          )
        ) {
          errs.billing = 'Enter the customer charge amount for every selected service.';
        } else if (
          services.some((s) => s.supplierCostAgreed === null || s.supplierCostAgreed === undefined)
        ) {
          errs.billing =
            'Enter the actual supplier cost or commission for every service (type 0 explicitly only if zero).';
        } else if (
          services.some((s) => {
            if (s.category !== 'restaurant_dining') return false;
            const comm = (s.details as { restaurantCommission?: number | null })?.restaurantCommission;
            if (comm === null || comm === undefined) return false;
            return comm < 0 || toPaise(comm) > toPaise(s.customerUnitRate ?? 0);
          })
        ) {
          errs.billing =
            'For Restaurant / Dining, commission must be between ₹0 and the total restaurant bill.';
        } else if (calc.finalCustomerBilling <= 0) {
          errs.billing =
            'Final invoice total must be greater than ₹0.00 before issuing a commercial invoice.';
        }
      } else if (step === 5) {
        if (!paymentConfirmed) {
          errs.payment =
            'Please confirm the customer payment status (Full Payment, Partial / Advance, or Payment Not Received).';
        } else if (
          customerPayment.amountReceived === null ||
          customerPayment.amountReceived === undefined
        ) {
          errs.payment =
            'Enter the customer amount received (or click Payment Not Received for ₹0.00).';
        } else if (
          calc.finalCustomerBilling > 0 &&
          toPaise(customerPayment.amountReceived) > toPaise(calc.finalCustomerBilling)
        ) {
          errs.payment = `Amount received cannot exceed invoice total of ₹${calc.finalCustomerBilling.toLocaleString('en-IN')}.`;
        } else {
          const res = customerPaymentSchema.safeParse(customerPayment);
          if (!res.success) {
            errs.payment = res.error.issues[0]?.message || 'Check customer payment details.';
          }
        }
      }
      return errs;
    },
    [customer, tourDetails, services, customerPayment, paymentConfirmed, calc.finalCustomerBilling]
  );

  const currentErrors = useMemo(
    () => computeErrorsForStep(currentStep),
    [computeErrorsForStep, currentStep]
  );

  const focusFirstInvalidField = useCallback((errs: Record<string, string>) => {
    const firstKey = Object.keys(errs)[0];
    if (!firstKey || !stagePanelRef.current) return;
    const candidate = stagePanelRef.current.querySelector<HTMLElement>(
      `[name="${firstKey}"]`
    );
    candidate?.focus();
  }, []);

  const goToStep = (target: 1 | 2 | 3 | 4 | 5 | 6) => {
    if (target > currentStep) {
      const errs = computeErrorsForStep(currentStep);
      if (Object.keys(errs).length > 0) {
        setAttemptedSteps((prev) => ({ ...prev, [currentStep]: true }));
        setCompletedSteps((prev) => ({ ...prev, [currentStep]: false }));
        setTimeout(() => focusFirstInvalidField(errs), 30);
        return;
      }
      setCompletedSteps((prev) => ({ ...prev, [currentStep]: true }));
    }
    setDirection(target >= currentStep ? 'forward' : 'backward');
    setMaxReachedStep((prev) => Math.max(prev, target));
    setCurrentStep(target);
    if (typeof window !== 'undefined' && window.scrollY > 0) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  /**
   * Global stage Enter-key navigation:
   * - Preserves normal Enter behavior in textareas and buttons
   * - Moves focus cleanly across inputs/selects
   * - Validates & advances when on final active control (Steps 1–5)
   * - Never bypasses Review confirmation on Step 6
   */
  const handleStageKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' || e.defaultPrevented) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const tag = target.tagName.toLowerCase();
    if (tag === 'textarea' || tag === 'button' || tag === 'a') return;
    if (tag !== 'input' && tag !== 'select') return;

    e.preventDefault();

    const container = stagePanelRef.current;
    if (!container) return;

    const focusables = Array.from(
      container.querySelectorAll<HTMLElement>(
        'input:not([disabled]):not([type="hidden"]), select:not([disabled])'
      )
    ).filter((el) => el.offsetParent !== null);

    const idx = focusables.indexOf(target);
    if (idx >= 0 && idx < focusables.length - 1) {
      focusables[idx + 1].focus();
      return;
    }

    if (currentStep < 6) {
      goToStep((currentStep + 1) as 1 | 2 | 3 | 4 | 5 | 6);
    } else {
      setShowPartnershipConfirmModal(true);
    }
  };

  const handleFieldTouch = useCallback((field: string) => {
    setTouchedFields((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  }, []);

  const handleConfirmGenerate = async (overrideAuth?: PartnershipRateAuthorizationInput) => {
    if (modalOpen && modalPhase === 'generating') return;
    const rateAuthToUse = overrideAuth || confirmedRateAuth || {
      appliedContributionRate: initialInvoice
        ? (initialInvoice.partnershipPreview?.appliedContributionRate ??
          initialInvoice.internalFinancials?.sawariyaJiContributionRate ??
          LEGACY_FALLBACK_CONTRIBUTION_RATE)
        : DEFAULT_NEW_CONTRIBUTION_RATE,
      isExceptionalRate: false,
      explicitlyConfirmed: true,
    };
    setModalOpen(true);
    setModalPhase('generating');
    setActiveStageIndex(0);
    setErrorMessage('');

    try {
      for (let i = 0; i < INVOICE_GENERATION_STAGES.length - 1; i++) {
        setActiveStageIndex(i);
        await new Promise((r) => setTimeout(r, 150));
      }
      setActiveStageIndex(INVOICE_GENERATION_STAGES.length - 1);

      const normalizedServices = services.map((s) => {
        if (s.category === 'fort_tickets') {
          const ticketCount = Math.max(
            1,
            Math.floor(
              Number(
                (s.details as { numberOfTickets?: number | null })?.numberOfTickets ??
                  s.quantity ??
                  1
              )
            )
          );
          return {
            ...s,
            pricingMode: 'LUMP_SUM' as const,
            quantity: ticketCount,
            customerUnitRate: fromPaise(Math.max(0, toPaise(s.customerUnitRate ?? 0))),
            supplierCostAgreed:
              s.supplierCostAgreed === null || s.supplierCostAgreed === undefined
                ? null
                : fromPaise(Math.max(0, toPaise(s.supplierCostAgreed))),
            details: {
              ...((s.details || {}) as Record<string, unknown>),
              numberOfTickets: ticketCount,
            },
          };
        }
        return {
          ...s,
          quantity: s.pricingMode === 'LUMP_SUM' ? 1 : Math.max(1, Math.floor(s.quantity ?? 1)),
          customerUnitRate: fromPaise(Math.max(0, toPaise(s.customerUnitRate ?? 0))),
          supplierCostAgreed:
            s.supplierCostAgreed === null || s.supplierCostAgreed === undefined
              ? null
              : fromPaise(Math.max(0, toPaise(s.supplierCostAgreed))),
        };
      });

      const normalizedCustomerPayment = {
        ...customerPayment,
        amountReceived: fromPaise(Math.max(0, toPaise(customerPayment.amountReceived ?? 0))),
      };

      const normalizedSupplierPayments = supplierPayments.map((sp) => ({
        ...sp,
        amountPaid: fromPaise(Math.max(0, toPaise(sp.amountPaid ?? 0))),
      }));

      const res = await fetch('/api/visit-chittorgarh/invoices', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: initialInvoice?.id,
          issueDate,
          customerId: customer.id || '',
          customer,
          tourDetails,
          services: normalizedServices,
          discountAmount: fromPaise(Math.max(0, toPaise(discountAmount ?? 0))),
          additionalCharges: fromPaise(Math.max(0, toPaise(additionalCharges ?? 0))),
          additionalBusinessExpenses: fromPaise(
            Math.max(0, toPaise(additionalBusinessExpenses ?? 0))
          ),
          serviceCompleted,
          customerPayment: normalizedCustomerPayment,
          supplierPayments: normalizedSupplierPayments,
          terms,
          notes,
          internalRemarks,
          authorization: {
            mode: 'AUTO_FOUNDER_AUTHORIZATION',
          },
          partnershipRateAuthorization: rateAuthToUse,
          idempotencyKey,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        invoice?: VisitChittorgarhInvoice;
        repositoryMode?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.invoice) {
        throw new Error(data?.error || `Failed to save invoice (HTTP ${res.status})`);
      }

      if (data.repositoryMode) setRepositoryMode(data.repositoryMode);
      setSavedInvoice(data.invoice);
      setSuggestedNumber(data.invoice.invoiceNumber);
      setModalPhase('success');
      onDirtyChange?.(false);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to save invoice.');
      setModalPhase('error');
    }
  };

  const handleDownloadSavedCustomerPdf = async () => {
    if (!savedInvoice) return;
    const el = document.getElementById('visit-chittorgarh-customer-invoice-a4');
    if (!el) return;
    const safeName = savedInvoice.invoiceNumber.replace(/[/\\]/g, '_');
    await exportVisitInvoiceWithLinksToPdf(el, `${safeName}_VisitChittorgarh.pdf`);
  };

  const handleResetWizard = () => {
    setModalOpen(false);
    setSavedInvoice(null);
    setIdempotencyKey(createIdempotencyKey());
    setTouchedFields({});
    setAttemptedSteps({});
    setCompletedSteps({});
    setCurrentStep(1);
    setMaxReachedStep(1);
    setPaymentConfirmed(false);
    setBillingAtPaymentConfirm(0);
    setPaymentReconfirmReason('');
    setCustomer({
      fullName: '',
      country: 'India',
      countryCode: 'IN',
      dialCode: '+91',
      mobileNumber: '',
      email: '',
      city: '',
      stateProvince: '',
      address: '',
    });
    setTourDetails({
      arrivalDate: '',
      visitDate: today,
      departureDate: '',
      touristCount: null,
      destination: 'Chittorgarh Fort & Heritage Circuit',
    });
    setServices([]);
    setDiscountAmount(null);
    setAdditionalCharges(null);
    setAdditionalBusinessExpenses(null);
    setCustomerPayment({
      method: 'UPI',
      paymentStage: 'PAYMENT_NOT_RECEIVED',
      amountReceived: 0,
      paymentDate: today,
      upiReference: '',
      remarks: '',
    });
    setNotes('');
    setInternalRemarks('');
    setConfirmedRateAuth(null);
    setShowPartnershipConfirmModal(false);
  };

  const hasSkipOption = currentStep === 1 || currentStep === 2 || currentStep === 5;

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <InvoiceWizardProgress
        currentStep={currentStep}
        maxReachedStep={maxReachedStep}
        completedSteps={completedSteps}
        suggestedInvoiceNumber={suggestedNumber}
        onStepSelect={goToStep}
        onStartOver={handleResetWizard}
        disabled={modalOpen && modalPhase === 'generating'}
      />

      {/* LIMS ReportsView-style Single Progressive Wizard Card */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs p-4 sm:p-6 min-h-[300px] flex flex-col justify-between gap-4">
        <div ref={stagePanelRef} onKeyDown={handleStageKeyDown}>
          {currentStep === 1 && (
            <CustomerDetailsStep
              value={customer}
              errors={currentErrors}
              touchedFields={touchedFields}
              showValidation={Boolean(attemptedSteps[1])}
              onFieldTouch={handleFieldTouch}
              onChange={(next) => {
                setCustomer(next);
                invalidateStepsFrom(6);
              }}
              onSkipOptionalContinue={() => goToStep(2)}
            />
          )}

          {currentStep === 2 && (
            <TourVisitorDetailsStep
              value={tourDetails}
              issueDate={issueDate}
              errors={currentErrors}
              touchedFields={touchedFields}
              showValidation={Boolean(attemptedSteps[2])}
              onFieldTouch={handleFieldTouch}
              onIssueDateChange={(d) => {
                setIssueDate(d);
                invalidateStepsFrom(6);
              }}
              onChange={(next) => {
                setTourDetails(next);
                invalidateStepsFrom(6);
              }}
            />
          )}

          {currentStep === 3 && (
            <ServiceSelectionStep
              services={services}
              error={attemptedSteps[3] ? currentErrors.services : undefined}
              onChange={(nextServices) => {
                setServices(nextServices);
                // Changing selected services invalidates Billing & Profit, Payments & Review
                invalidateStepsFrom(4);
              }}
            />
          )}

          {currentStep === 4 && (
            <BillingAndProfitStep
              services={services}
              discountAmount={discountAmount}
              additionalCharges={additionalCharges}
              additionalBusinessExpenses={additionalBusinessExpenses}
              amountReceived={customerPayment.amountReceived}
              paymentConfirmed={paymentConfirmed}
              serviceCompleted={serviceCompleted}
              appliedContributionRate={appliedContributionRate}
              errors={currentErrors}
              showValidation={Boolean(attemptedSteps[4])}
              isEditingExisting={Boolean(initialInvoice)}
              onServicesChange={setServices}
              onPricingChange={(nextServices) => {
                setServices(nextServices);
                // Editing customer pricing invalidates Payments & Review (while preserving payment amount)
                invalidateStepsFrom(5);
              }}
              onSupplierCostChange={(nextServices) => {
                setServices(nextServices);
                // Editing supplier costs invalidates Review & Contribution confirmation
                invalidateStepsFrom(6);
                if (!initialInvoice) setConfirmedRateAuth(null);
              }}
              onFieldChange={(field, val) => {
                if (field === 'discountAmount') {
                  setDiscountAmount(typeof val === 'number' ? val : null);
                  invalidateStepsFrom(5);
                } else if (field === 'additionalCharges') {
                  setAdditionalCharges(typeof val === 'number' ? val : null);
                  invalidateStepsFrom(5);
                } else if (field === 'additionalBusinessExpenses') {
                  setAdditionalBusinessExpenses(typeof val === 'number' ? val : null);
                  invalidateStepsFrom(6);
                } else if (field === 'serviceCompleted') {
                  setServiceCompleted(Boolean(val));
                  invalidateStepsFrom(6);
                }
              }}
              onEditStep3={() => goToStep(3)}
              onContinueToPayments={() => goToStep(5)}
            />
          )}

          {currentStep === 5 && (
            <CustomerPaymentStep
              finalCustomerBilling={calc.finalCustomerBilling}
              totalAgreedSupplierCosts={calc.totalSupplierCosts}
              customerPayment={customerPayment}
              paymentConfirmed={paymentConfirmed}
              reconfirmReason={paymentReconfirmReason}
              supplierPayments={supplierPayments}
              terms={terms}
              notes={notes}
              internalRemarks={internalRemarks}
              errors={currentErrors}
              showValidation={Boolean(attemptedSteps[5])}
              onCustomerPaymentChange={(nextPay) => {
                setCustomerPayment(nextPay);
                setPaymentConfirmed(true);
                setBillingAtPaymentConfirm(calc.finalCustomerBilling);
                setPaymentReconfirmReason('');
                invalidateStepsFrom(6);
              }}
              onSupplierPaymentsChange={(nextSup) => {
                setSupplierPayments(nextSup);
                invalidateStepsFrom(6);
              }}
              onTextChange={(field, value) => {
                if (field === 'notes') setNotes(String(value));
                else if (field === 'internalRemarks') setInternalRemarks(String(value));
                else if (field === 'terms' && Array.isArray(value)) setTerms(value);
                invalidateStepsFrom(6);
              }}
              onSkipToReview={() => goToStep(6)}
            />
          )}

          {currentStep === 6 && (
            <InvoiceReviewStep
              suggestedInvoiceNumber={suggestedNumber}
              issueDate={issueDate}
              customer={customer}
              tourDetails={tourDetails}
              services={services}
              discountAmount={discountAmount}
              additionalCharges={additionalCharges}
              additionalBusinessExpenses={additionalBusinessExpenses}
              serviceCompleted={serviceCompleted}
              appliedContributionRate={appliedContributionRate}
              customerPayment={customerPayment}
              supplierPayments={supplierPayments}
              existingAuthorizationDate={initialInvoice?.authorization?.signingDate}
              onEditStep={(s) => goToStep(s)}
              onGenerateClick={() => {
                setShowPartnershipConfirmModal(true);
              }}
              submitting={modalOpen && modalPhase === 'generating'}
              isEditingExisting={Boolean(initialInvoice)}
            />
          )}
        </div>
      </div>

      {/* Sticky Accessible Wizard Action Bar (Always reachable without long scrolling) */}
      <div className="sticky bottom-3 z-20 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl px-4 py-3 shadow-md flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          disabled={currentStep === 1}
          onClick={() => goToStep((currentStep - 1) as 1 | 2 | 3 | 4 | 5 | 6)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back
        </button>

        <div className="text-[11px] font-semibold text-slate-500 hidden sm:block">
          Step 0{currentStep} of 06
          {services.length > 0 && currentStep >= 4
            ? ` • ${services.length} service(s) • ₹${calc.finalCustomerBilling.toLocaleString('en-IN')}`
            : ''}
        </div>

        <div className="flex items-center gap-2">
          {hasSkipOption && (
            <button
              type="button"
              onClick={() => goToStep((currentStep + 1) as 1 | 2 | 3 | 4 | 5 | 6)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 transition-colors"
            >
              <SkipForward className="w-3.5 h-3.5" />
              Skip Optional
            </button>
          )}

          {currentStep < 6 ? (
            <button
              type="button"
              onClick={() => goToStep((currentStep + 1) as 1 | 2 | 3 | 4 | 5 | 6)}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs transition-colors"
            >
              Continue
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : (
            <button
              type="button"
              disabled={
                (modalOpen && modalPhase === 'generating') ||
                calc.finalCustomerBilling <= 0
              }
              onClick={() => {
                setShowPartnershipConfirmModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-xs disabled:opacity-50 transition-colors"
            >
              <FileCheck2 className="w-3.5 h-3.5" />
              {initialInvoice ? 'Update & Save Invoice' : 'Confirm & Generate Invoice'}
            </button>
          )}
        </div>
      </div>

      {/* Offscreen Customer-Safe PDF Template for direct download after success */}
      {savedInvoice && !previewInvoice && (
        <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
          <VisitChittorgarhInvoiceTemplate invoice={savedInvoice} />
        </div>
      )}

      <InvoiceGenerationModal
        isOpen={modalOpen}
        phase={modalPhase}
        activeStageIndex={activeStageIndex}
        savedInvoice={savedInvoice}
        errorMessage={errorMessage}
        repositoryMode={repositoryMode}
        onCancel={() => setModalOpen(false)}
        onConfirmGenerate={handleConfirmGenerate}
        onDownloadCustomerPdf={handleDownloadSavedCustomerPdf}
        onOpenPreview={() => {
          if (savedInvoice) {
            setModalOpen(false);
            setPreviewInvoice(savedInvoice);
          }
        }}
        onCreateAnother={handleResetWizard}
        onViewRegister={() => {
          setModalOpen(false);
          onSavedNavigateToList?.();
        }}
      />

      <VisitChittorgarhPreviewModal
        invoice={previewInvoice}
        onClose={() => setPreviewInvoice(null)}
      />

      <SawariyaJiConfirmationModal
        isOpen={showPartnershipConfirmModal}
        titleContext={`Visit Chittorgarh Invoice — ${suggestedNumber}`}
        totalBilling={calc.finalCustomerBilling}
        totalSupplierCosts={calc.totalSupplierCosts}
        additionalExpenses={calc.additionalBusinessExpenses}
        amountReceived={calc.amountReceived}
        hasUnknownSupplierCost={calc.hasUnknownSupplierCost}
        hasEstimatedSupplierCost={calc.hasEstimatedSupplierCost}
        pendingSupplierCostCount={calc.pendingSupplierCostCount}
        serviceCompleted={serviceCompleted}
        initialRateAuthorization={confirmedRateAuth}
        onCancel={() => setShowPartnershipConfirmModal(false)}
        onConfirm={(auth) => {
          setConfirmedRateAuth(auth);
          setCompletedSteps((prev) => ({ ...prev, 6: true }));
          setShowPartnershipConfirmModal(false);
          void handleConfirmGenerate(auth);
        }}
      />
    </div>
  );
}
