'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Globe2,
  Search,
  SkipForward,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { COUNTRY_DIAL_OPTIONS } from '@/lib/visit-chittorgarh/serviceCatalog';
import type {
  VisitChittorgarhCustomer,
  VisitChittorgarhInvoice,
} from '@/lib/visit-chittorgarh/types';
import { CustomerOutstandingInvoicesModal } from './CustomerOutstandingInvoicesModal';
import { PendingPaymentCollectionModal } from './PendingPaymentCollectionModal';

export interface CustomerFormState {
  id?: string;
  fullName: string;
  country: string;
  countryCode: string;
  dialCode: string;
  mobileNumber: string;
  email: string;
  city: string;
  stateProvince: string;
  address: string;
}

interface CustomerDetailsStepProps {
  value: CustomerFormState;
  errors: Record<string, string>;
  touchedFields: Record<string, boolean>;
  showValidation: boolean;
  onFieldTouch: (field: string) => void;
  onChange: (next: CustomerFormState) => void;
  onSkipOptionalContinue: () => void;
}

/**
 * Progressive Field-by-Field Customer Details Stage (LIMS ReportsView interaction pattern):
 * Sequence:
 * 1. Existing Customer Lookup (optional, collapsed cleanly by default)
 * 2. Customer Full Name (focused initially in clean neutral state)
 * 3. Country (revealed via GSAP once Full Name has content or unlocked)
 * 4. Mobile Number with Country Code (revealed once Country is confirmed)
 * 5. Optional Details (Email, City, State/Province, Address) — revealable or skippable in 1 click
 */
export function CustomerDetailsStep({
  value,
  errors,
  touchedFields,
  showValidation,
  onFieldTouch,
  onChange,
  onSkipOptionalContinue,
}: CustomerDetailsStepProps) {
  const [lookupExpanded, setLookupExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [existingCustomers, setExistingCustomers] = useState<VisitChittorgarhCustomer[]>([]);
  const [searching, setSearching] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const [showCountryList, setShowCountryList] = useState(false);
  const [selectedExistingCustomerObj, setSelectedExistingCustomerObj] =
    useState<VisitChittorgarhCustomer | null>(null);
  const [outstandingInvoices, setOutstandingInvoices] = useState<VisitChittorgarhInvoice[]>([]);
  const [showChoiceModal, setShowChoiceModal] = useState(false);
  const [collectingInvoice, setCollectingInvoice] = useState<VisitChittorgarhInvoice | null>(null);

  // Track progressive reveal stage (1: Name, 2: +Country, 3: +Mobile, 4: +Optional fields)
  const initialMaxStage =
    value.id || value.email || value.city || value.stateProvince || value.address
      ? 4
      : value.mobileNumber.trim()
      ? 4
      : value.country.trim() && value.fullName.trim()
      ? 3
      : value.fullName.trim()
      ? 2
      : 1;
  const [unlockedStage, setUnlockedStage] = useState<1 | 2 | 3 | 4>(initialMaxStage);
  const [showOptionalPanel, setShowOptionalPanel] = useState(
    Boolean(value.email || value.city || value.stateProvince || value.address)
  );

  const countryBlockRef = useRef<HTMLDivElement>(null);
  const mobileBlockRef = useRef<HTMLDivElement>(null);
  const optionalBlockRef = useRef<HTMLDivElement>(null);
  const fullNameInputRef = useRef<HTMLInputElement>(null);
  const countryInputRef = useRef<HTMLInputElement>(null);
  const mobileInputRef = useRef<HTMLInputElement>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fullNameInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!lookupExpanded) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/visit-chittorgarh/customers?q=${encodeURIComponent(searchQuery)}`,
          { signal: controller.signal }
        );
        if (res.ok) {
          const data = (await res.json()) as { customers?: VisitChittorgarhCustomer[] };
          setExistingCustomers(data.customers || []);
        }
      } catch {
        // Ignore abort errors
      } finally {
        setSearching(false);
      }
    }, 160);

    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [lookupExpanded, searchQuery]);

  // GSAP subtle progressive reveal animations with proper cleanup
  useEffect(() => {
    if (unlockedStage < 2 || !countryBlockRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (countryBlockRef.current) {
        gsap.fromTo(
          countryBlockRef.current,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, countryBlockRef);
    return () => ctx.revert();
  }, [unlockedStage]);

  useEffect(() => {
    if (unlockedStage < 3 || !mobileBlockRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (mobileBlockRef.current) {
        gsap.fromTo(
          mobileBlockRef.current,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, mobileBlockRef);
    return () => ctx.revert();
  }, [unlockedStage]);

  useEffect(() => {
    if (!showOptionalPanel || !optionalBlockRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (optionalBlockRef.current) {
        gsap.fromTo(
          optionalBlockRef.current,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, optionalBlockRef);
    return () => ctx.revert();
  }, [showOptionalPanel]);

  const filteredCountries = useMemo(() => {
    const q = countrySearch.trim().toLowerCase();
    if (!q) return COUNTRY_DIAL_OPTIONS;
    return COUNTRY_DIAL_OPTIONS.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.dialCode.includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }, [countrySearch]);

  const shouldShowError = (field: string) =>
    Boolean((touchedFields[field] || showValidation) && errors[field]);

  const selectExistingCustomer = async (cust: VisitChittorgarhCustomer) => {
    onChange({
      id: cust.id,
      fullName: cust.fullName,
      country: cust.country,
      countryCode: cust.countryCode,
      dialCode: cust.dialCode,
      mobileNumber: cust.mobileNumber,
      email: cust.email || '',
      city: cust.city || '',
      stateProvince: cust.stateProvince || '',
      address: cust.address || '',
    });
    setUnlockedStage(4);
    setLookupExpanded(false);
    setSelectedExistingCustomerObj(cust);

    try {
      const res = await fetch(
        `/api/visit-chittorgarh/invoices?customerId=${encodeURIComponent(
          cust.id
        )}&outstandingOnly=true&pageSize=25`
      );
      if (res.ok) {
        const data = (await res.json()) as { invoices?: VisitChittorgarhInvoice[] };
        const pending = data.invoices || [];
        if (pending.length > 0) {
          setOutstandingInvoices(pending);
          setShowChoiceModal(true);
        }
      }
    } catch {
      // Fall back quietly to normal new-invoice wizard if lookup fails
    }
  };

  const resetToNewCustomer = () => {
    onChange({
      id: undefined,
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
    setUnlockedStage(1);
    setShowOptionalPanel(false);
    setTimeout(() => fullNameInputRef.current?.focus(), 40);
  };

  const handleCountrySelect = (opt: (typeof COUNTRY_DIAL_OPTIONS)[number]) => {
    onChange({
      ...value,
      country: opt.name === 'Other Country' ? '' : opt.name,
      countryCode: opt.code,
      dialCode: opt.dialCode || value.dialCode,
    });
    setCountrySearch('');
    setShowCountryList(false);
    setUnlockedStage((prev) => (prev < 3 ? 3 : prev));
    setTimeout(() => mobileInputRef.current?.focus(), 60);
  };

  // Show all stages immediately if user triggered validation attempt on Continue
  const effectiveStage: 1 | 2 | 3 | 4 = showValidation ? 4 : unlockedStage;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
            Step 1 of 6
          </span>
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            Who is the customer for this booking?
          </h3>
        </div>

        {/* Collapsible Optional Lookup Trigger */}
        <div className="flex items-center gap-2">
          {value.id && (
            <button
              type="button"
              onClick={resetToNewCustomer}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 hover:bg-blue-100 px-2.5 py-1.5 rounded-lg transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              New Customer
            </button>
          )}
          <button
            type="button"
            onClick={() => setLookupExpanded((p) => !p)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 px-3 py-1.5 rounded-lg transition-colors"
          >
            <Search className="w-3.5 h-3.5 text-blue-600" />
            {lookupExpanded ? 'Hide Lookup' : 'Existing Customer Lookup'}
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${lookupExpanded ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {/* Collapsible Existing Customer Lookup */}
      {lookupExpanded && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search saved Visit Chittorgarh customers by name or mobile..."
              className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="max-h-36 overflow-y-auto space-y-1">
            {searching ? (
              <p className="text-xs text-slate-500 py-1">Searching customers...</p>
            ) : existingCustomers.length === 0 ? (
              <p className="text-xs text-slate-500 py-1">
                No matching saved customer. Enter details cleanly below.
              </p>
            ) : (
              existingCustomers.slice(0, 5).map((cust) => (
                <button
                  key={cust.id}
                  type="button"
                  onClick={() => selectExistingCustomer(cust)}
                  className="w-full flex items-center justify-between gap-2 text-left px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-900">{cust.fullName}</span>
                    <span className="mx-1.5 text-slate-300">|</span>
                    <span className="font-mono text-slate-600">
                      {cust.dialCode} {cust.mobileNumber}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full">
                    {cust.totalVisits || 0} visits
                  </span>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {value.id && (
        <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 text-xs text-emerald-800 justify-between">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Linked saved customer <strong className="font-bold">{value.fullName}</strong>.
            </span>
          </div>
          {outstandingInvoices.length > 0 && (
            <button
              type="button"
              onClick={() => setShowChoiceModal(true)}
              className="text-[11px] font-bold text-blue-700 hover:underline shrink-0"
            >
              {outstandingInvoices.length} Pending{' '}
              {outstandingInvoices.length === 1 ? 'Invoice' : 'Invoices'} — Collect Payment
            </button>
          )}
        </div>
      )}

      {/* Compact Completed Summary Strip when moving forward */}
      {effectiveStage >= 2 && value.fullName.trim() && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-0.5 font-semibold">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            Name: {value.fullName}
          </span>
          {effectiveStage >= 3 && value.country && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-0.5 font-semibold">
              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
              Country: {value.country} ({value.dialCode})
            </span>
          )}
          {effectiveStage >= 3 && value.mobileNumber && !errors.mobileNumber && (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 px-2.5 py-0.5 font-semibold font-mono">
              <CheckCircle2 className="w-3 h-3 text-emerald-600" />
              {value.dialCode} {value.mobileNumber}
            </span>
          )}
        </div>
      )}

      {/* FIELD 1: Customer Full Name */}
      <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4">
        <div>
          <label
            htmlFor="vc-cust-name"
            className="block text-xs font-bold text-slate-700 mb-1.5"
          >
            Customer Full Name <span className="text-red-500">*</span>
          </label>
          <input
            ref={fullNameInputRef}
            id="vc-cust-name"
            name="fullName"
            type="text"
            value={value.fullName}
            onBlur={() => onFieldTouch('fullName')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                onFieldTouch('fullName');
                if (value.fullName.trim().length > 0) {
                  setUnlockedStage((prev) => (prev < 2 ? 2 : prev));
                  setTimeout(() => countryInputRef.current?.focus(), 50);
                }
              }
            }}
            onChange={(e) => {
              const nextName = e.target.value;
              onChange({ ...value, fullName: nextName });
              if (nextName.trim().length >= 2 && unlockedStage < 2) {
                setUnlockedStage(2);
              }
            }}
            placeholder="Enter customer full name (e.g. Aarav Sharma) and press Enter"
            className={`w-full rounded-lg border bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 ${
              shouldShowError('fullName')
                ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
                : 'border-slate-300 focus:border-blue-500 focus:ring-blue-100'
            }`}
          />
          {shouldShowError('fullName') && (
            <p className="text-xs text-red-600 mt-1" role="alert">
              {errors.fullName}
            </p>
          )}
        </div>

        {/* FIELD 2: Country (Progressively Revealed) */}
        {effectiveStage >= 2 && (
          <div ref={countryBlockRef} className="relative pt-1 border-t border-slate-200/80">
            <label
              htmlFor="vc-cust-country"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Country <span className="text-red-500">*</span>{' '}
              <span className="text-[11px] font-normal text-slate-500">
                (India default — press Enter to confirm)
              </span>
            </label>
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Globe2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <input
                  ref={countryInputRef}
                  id="vc-cust-country"
                  name="country"
                  type="text"
                  value={showCountryList ? countrySearch : value.country}
                  onFocus={() => {
                    setShowCountryList(true);
                    setCountrySearch('');
                  }}
                  onBlur={() => {
                    onFieldTouch('country');
                    setTimeout(() => setShowCountryList(false), 180);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      setShowCountryList(false);
                    } else if (e.key === 'Enter') {
                      e.preventDefault();
                      e.stopPropagation();
                      onFieldTouch('country');
                      if (showCountryList && filteredCountries.length > 0 && countrySearch.trim()) {
                        handleCountrySelect(filteredCountries[0]);
                      } else if (value.country.trim()) {
                        setShowCountryList(false);
                        setUnlockedStage((prev) => (prev < 3 ? 3 : prev));
                        setTimeout(() => mobileInputRef.current?.focus(), 60);
                      }
                    }
                  }}
                  onChange={(e) => {
                    if (!showCountryList) setShowCountryList(true);
                    setCountrySearch(e.target.value);
                    onChange({ ...value, country: e.target.value });
                  }}
                  placeholder="India (+91) or type to search country..."
                  className={`w-full rounded-lg border bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 ${
                    shouldShowError('country')
                      ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
                      : 'border-slate-300 focus:border-blue-500 focus:ring-blue-100'
                  }`}
                />
              </div>

              {effectiveStage === 2 && value.country.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    setUnlockedStage(3);
                    setTimeout(() => mobileInputRef.current?.focus(), 50);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-2 text-xs font-bold shrink-0"
                >
                  Confirm
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {showCountryList && (
              <div className="absolute z-20 mt-1 w-full max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1">
                {filteredCountries.map((opt) => (
                  <button
                    key={`${opt.code}-${opt.name}`}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleCountrySelect(opt);
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-blue-50 text-slate-700"
                  >
                    <span className="font-medium">{opt.name}</span>
                    <span className="font-mono text-slate-500">{opt.dialCode || 'Custom'}</span>
                  </button>
                ))}
              </div>
            )}

            {shouldShowError('country') && (
              <p className="text-xs text-red-600 mt-1" role="alert">
                {errors.country}
              </p>
            )}
          </div>
        )}

        {/* FIELD 3: Mobile Number with Country Code (Progressively Revealed) */}
        {effectiveStage >= 3 && (
          <div ref={mobileBlockRef} className="pt-2 border-t border-slate-200/80">
            <label
              htmlFor="vc-cust-mobile"
              className="block text-xs font-bold text-slate-700 mb-1.5"
            >
              Mobile Number with Country Code <span className="text-red-500">*</span>
            </label>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                type="text"
                aria-label="Country dial code"
                value={value.dialCode}
                onChange={(e) => onChange({ ...value, dialCode: e.target.value })}
                placeholder="+91"
                className="w-20 rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm font-mono text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
              <input
                ref={mobileInputRef}
                id="vc-cust-mobile"
                name="mobileNumber"
                type="tel"
                value={value.mobileNumber}
                onBlur={() => onFieldTouch('mobileNumber')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    onFieldTouch('mobileNumber');
                    if (value.mobileNumber.trim().length >= 6 && !errors.mobileNumber) {
                      setShowOptionalPanel(true);
                      setTimeout(() => emailInputRef.current?.focus(), 60);
                    }
                  }
                }}
                onChange={(e) => onChange({ ...value, mobileNumber: e.target.value })}
                placeholder={
                  value.country.toLowerCase() === 'india' || value.dialCode === '+91'
                    ? 'Enter 10-digit mobile number'
                    : 'Enter international mobile (6–15 digits)'
                }
                className={`flex-1 rounded-lg border bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:outline-none focus:ring-2 ${
                  shouldShowError('mobileNumber')
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
                    : 'border-slate-300 focus:border-blue-500 focus:ring-blue-100'
                }`}
              />

              {!showOptionalPanel && (
                <button
                  type="button"
                  onClick={() => {
                    onFieldTouch('mobileNumber');
                    setShowOptionalPanel(true);
                    setTimeout(() => emailInputRef.current?.focus(), 60);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 shrink-0"
                >
                  + Optional Details
                </button>
              )}
            </div>
            {shouldShowError('mobileNumber') ? (
              <p className="text-xs text-red-600 mt-1" role="alert">
                {errors.mobileNumber}
              </p>
            ) : (
              <p className="text-[11px] text-slate-500 mt-1">
                Mandatory customer fields complete once valid mobile is entered — you may skip optional fields directly.
              </p>
            )}
          </div>
        )}

        {/* FIELD 4: Optional Customer Information (Email, City, State/Province, Address) */}
        {showOptionalPanel && (
          <div
            ref={optionalBlockRef}
            className="pt-3 border-t border-slate-200/80 space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Optional Customer Information
              </span>
              <button
                type="button"
                onClick={onSkipOptionalContinue}
                className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:text-blue-800"
              >
                <SkipForward className="w-3.5 h-3.5" />
                Skip Optional &amp; Continue
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  ref={emailInputRef}
                  name="email"
                  type="email"
                  value={value.email}
                  onBlur={() => onFieldTouch('email')}
                  onChange={(e) => onChange({ ...value, email: e.target.value })}
                  placeholder="customer@example.com"
                  className={`w-full rounded-lg border bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 ${
                    shouldShowError('email')
                      ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
                      : 'border-slate-300 focus:border-blue-500 focus:ring-blue-100'
                  }`}
                />
                {shouldShowError('email') && (
                  <p className="text-xs text-red-600 mt-1" role="alert">
                    {errors.email}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  City <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  name="city"
                  type="text"
                  value={value.city}
                  onChange={(e) => onChange({ ...value, city: e.target.value })}
                  placeholder="e.g. Jaipur, Mumbai, London"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  State / Province <span className="text-slate-400 font-normal">(Optional)</span>
                </label>
                <input
                  name="stateProvince"
                  type="text"
                  value={value.stateProvince}
                  onChange={(e) => onChange({ ...value, stateProvince: e.target.value })}
                  placeholder="e.g. Rajasthan, California"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Address <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <textarea
                rows={2}
                value={value.address}
                onChange={(e) => onChange({ ...value, address: e.target.value })}
                placeholder="Hotel stay, street address, or pickup point details..."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>
        )}
      </div>

      {/* Existing Customer Choice Modal (Option A: Create New Invoice | Option B: Receive Pending Payment) */}
      <CustomerOutstandingInvoicesModal
        customer={showChoiceModal ? selectedExistingCustomerObj : null}
        outstandingInvoices={outstandingInvoices}
        onCloseCreateNewInvoice={() => setShowChoiceModal(false)}
        onDismiss={() => setShowChoiceModal(false)}
        onSelectInvoiceForPayment={(inv) => {
          setShowChoiceModal(false);
          setCollectingInvoice(inv);
        }}
      />

      {/* Reusable Pending Payment Collection Modal */}
      <PendingPaymentCollectionModal
        invoice={collectingInvoice}
        onClose={() => setCollectingInvoice(null)}
        onSettled={(updatedInv) => {
          setOutstandingInvoices((prev) =>
            prev
              .map((item) => (item.id === updatedInv.id ? updatedInv : item))
              .filter((item) => item.status !== 'CANCELLED' && item.balanceDue > 0)
          );
        }}
      />
    </div>
  );
}
