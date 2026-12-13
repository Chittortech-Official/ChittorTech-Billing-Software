'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { CalendarDays, ChevronDown, MapPin, Users } from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { SUGGESTED_DESTINATIONS } from '@/lib/visit-chittorgarh/serviceCatalog';
import type { VisitChittorgarhTourDetails } from '@/lib/visit-chittorgarh/types';

interface TourVisitorDetailsStepProps {
  value: VisitChittorgarhTourDetails;
  issueDate: string;
  errors: Record<string, string>;
  touchedFields: Record<string, boolean>;
  showValidation: boolean;
  onFieldTouch: (field: string) => void;
  onIssueDateChange: (date: string) => void;
  onChange: (next: VisitChittorgarhTourDetails) => void;
}

/**
 * Progressive Tour & Visitor Details Step:
 * 1. Core Date of Visit, Invoice Issue Date & Destination shown cleanly first.
 * 2. Optional Arrival/Departure Window & Tourist Group Count disclosed smoothly via GSAP.
 */
export function TourVisitorDetailsStep({
  value,
  issueDate,
  errors,
  touchedFields,
  showValidation,
  onFieldTouch,
  onIssueDateChange,
  onChange,
}: TourVisitorDetailsStepProps) {
  const [showDestList, setShowDestList] = useState(false);
  const [showOptionalDates, setShowOptionalDates] = useState(
    Boolean(value.arrivalDate || value.departureDate || value.touristCount)
  );
  const optionalGroupRef = useRef<HTMLDivElement>(null);
  const visitDateRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    visitDateRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!showOptionalDates || !optionalGroupRef.current) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = gsap.context(() => {
      if (optionalGroupRef.current) {
        gsap.fromTo(
          optionalGroupRef.current,
          { opacity: 0, y: 10 },
          { opacity: 1, y: 0, duration: 0.22, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, optionalGroupRef);
    return () => ctx.revert();
  }, [showOptionalDates]);

  const filteredDestinations = useMemo(() => {
    const q = value.destination.trim().toLowerCase();
    if (!q) return SUGGESTED_DESTINATIONS;
    return SUGGESTED_DESTINATIONS.filter((d) => d.toLowerCase().includes(q));
  }, [value.destination]);

  const shouldShowError = (field: string) =>
    Boolean((touchedFields[field] || showValidation) && errors[field]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
            Step 2 of 6
          </span>
          <h3 className="text-base sm:text-lg font-bold text-slate-900">
            When and where is the tour scheduled?
          </h3>
        </div>

        <button
          type="button"
          onClick={() => setShowOptionalDates((p) => !p)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 px-3 py-1.5 rounded-lg transition-colors"
        >
          {showOptionalDates ? 'Hide Stay Window' : '+ Arrival, Departure & Group Size (Optional)'}
          <ChevronDown
            className={`w-3.5 h-3.5 transition-transform ${showOptionalDates ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Date of Visit (Primary) */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Date of Visit <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <CalendarDays className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                ref={visitDateRef}
                name="visitDate"
                type="date"
                value={value.visitDate}
                onBlur={() => onFieldTouch('visitDate')}
                onChange={(e) => onChange({ ...value, visitDate: e.target.value })}
                className={`w-full rounded-lg border bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 ${
                  shouldShowError('visitDate')
                    ? 'border-red-400 focus:border-red-500 focus:ring-red-100'
                    : 'border-slate-300 focus:border-blue-500 focus:ring-blue-100'
                }`}
              />
            </div>
            {shouldShowError('visitDate') && (
              <p className="text-xs text-red-600 mt-1" role="alert">
                {errors.visitDate}
              </p>
            )}
          </div>

          {/* Invoice Issue Date */}
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Invoice Issue Date <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <CalendarDays className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                name="issueDate"
                type="date"
                value={issueDate}
                onChange={(e) => onIssueDateChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          {/* Searchable Destination */}
          <div className="relative">
            <label className="block text-xs font-bold text-slate-700 mb-1.5">
              Destination / Tour Circuit
            </label>
            <div className="relative">
              <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
              <input
                name="destination"
                type="text"
                value={value.destination}
                onFocus={() => setShowDestList(true)}
                onBlur={() => setTimeout(() => setShowDestList(false), 180)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setShowDestList(false);
                  } else if (
                    e.key === 'Enter' &&
                    showDestList &&
                    filteredDestinations.length > 0
                  ) {
                    e.preventDefault();
                    e.stopPropagation();
                    onChange({ ...value, destination: filteredDestinations[0] });
                    setShowDestList(false);
                  }
                }}
                onChange={(e) => {
                  setShowDestList(true);
                  onChange({ ...value, destination: e.target.value });
                }}
                placeholder="Search destination or type custom..."
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
              />
            </div>

            {showDestList && filteredDestinations.length > 0 && (
              <div className="absolute z-20 mt-1 w-full max-h-48 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg py-1">
                {filteredDestinations.map((dest) => (
                  <button
                    key={dest}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onChange({ ...value, destination: dest });
                      setShowDestList(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-xs text-slate-700 hover:bg-blue-50"
                  >
                    {dest}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Progressive Optional Group: Arrival, Departure, Tourist Count */}
        {showOptionalDates && (
          <div
            ref={optionalGroupRef}
            className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-200/80"
          >
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Arrival Date <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <input
                type="date"
                value={value.arrivalDate}
                onBlur={() => onFieldTouch('visitDate')}
                onChange={(e) => onChange({ ...value, arrivalDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Departure Date <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <input
                type="date"
                value={value.departureDate}
                onBlur={() => onFieldTouch('visitDate')}
                onChange={(e) => onChange({ ...value, departureDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Number of Tourists <span className="text-slate-400 font-normal">(Optional)</span>
              </label>
              <div className="relative">
                <Users className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
                <NumericInput
                  mode="integer"
                  min={1}
                  value={value.touristCount ?? null}
                  onChangeValue={(next) =>
                    onChange({
                      ...value,
                      touristCount: next === null ? null : Math.max(1, next),
                    })
                  }
                  placeholder="e.g. 4"
                  className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
