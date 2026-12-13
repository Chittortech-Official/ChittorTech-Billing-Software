'use client';

import React, { useEffect, useState } from 'react';
import {
  Building2,
  Car,
  CarFront,
  CheckCircle2,
  Landmark,
  Plus,
  UserCheck,
} from 'lucide-react';
import {
  SERVICE_CATEGORY_MAP,
  TOURISM_SERVICE_CATALOG,
} from '@/lib/visit-chittorgarh/serviceCatalog';
import type {
  ActiveTourismServiceCategoryId,
  TourismServiceCategoryId,
  VisitChittorgarhServiceLineInput,
} from '@/lib/visit-chittorgarh/types';
import { DynamicServiceDetails } from './DynamicServiceDetails';

const ACTIVE_CATEGORY_ICONS: Record<
  ActiveTourismServiceCategoryId,
  React.ComponentType<{ className?: string }>
> = {
  tourist_guide: UserCheck,
  auto_rickshaw: CarFront,
  taxi_cab: Car,
  fort_tickets: Landmark,
  hotel_accommodation: Building2,
};

function getCategoryIcon(catId: TourismServiceCategoryId) {
  return ACTIVE_CATEGORY_ICONS[catId as ActiveTourismServiceCategoryId] || Landmark;
}

interface ServiceSelectionStepProps {
  services: VisitChittorgarhServiceLineInput[];
  error?: string;
  onChange: (next: VisitChittorgarhServiceLineInput[]) => void;
}

function createServiceLine(catId: TourismServiceCategoryId): VisitChittorgarhServiceLineInput {
  const meta = SERVICE_CATEGORY_MAP[catId];
  const isFortTickets = catId === 'fort_tickets';
  return {
    id: `svc_${crypto.randomUUID().slice(0, 10)}`,
    category: catId,
    serviceName: meta?.name || 'Tourism Service',
    pricingMode: isFortTickets ? 'LUMP_SUM' : 'PER_UNIT',
    quantity: isFortTickets ? null : 1,
    customerUnitRate: null,
    supplierCostAgreed: null,
    supplierCostConfirmed: false,
    supplierCostStatus: 'PENDING',
    supplierName: '',
    details: {},
  };
}

/**
 * Progressive Tourism Service Selector matching LIMS ReportsView progressive disclosure:
 * - Selecting a category highlights the card immediately and focuses ONLY that selected service's fields.
 * - Never stacks every possible service form simultaneously.
 * - Operators with multiple services step cleanly across selected service tabs.
 */
export function ServiceSelectionStep({
  services,
  error,
  onChange,
}: ServiceSelectionStepProps) {
  const [activeLineId, setActiveLineId] = useState<string | null>(services[0]?.id || null);

  useEffect(() => {
    if (services.length === 0) {
      if (activeLineId !== null) setActiveLineId(null);
      return;
    }
    if (!activeLineId || !services.some((s) => s.id === activeLineId)) {
      setActiveLineId(services[services.length - 1].id);
    }
  }, [services, activeLineId]);

  const countByCategory = (catId: TourismServiceCategoryId) =>
    services.filter((s) => s.category === catId).length;

  const handleCardClick = (catId: TourismServiceCategoryId) => {
    const matching = services.filter((s) => s.category === catId);
    if (matching.length === 0) {
      const nextLine = createServiceLine(catId);
      onChange([...services, nextLine]);
      setActiveLineId(nextLine.id);
    } else if (matching.length === 1) {
      // Focus it if not currently focused; otherwise toggle it off cleanly
      if (activeLineId !== matching[0].id) {
        setActiveLineId(matching[0].id);
      } else {
        onChange(services.filter((s) => s.category !== catId));
      }
    } else {
      // Cycle through instances of this category when multiple exist
      const idx = matching.findIndex((s) => s.id === activeLineId);
      const nextMatch = matching[(idx + 1) % matching.length];
      setActiveLineId(nextMatch.id);
    }
  };

  const handleAddAnother = (
    e: React.MouseEvent,
    catId: TourismServiceCategoryId
  ) => {
    e.stopPropagation();
    const nextLine = createServiceLine(catId);
    onChange([...services, nextLine]);
    setActiveLineId(nextLine.id);
  };

  const handleUpdateLine = (idx: number, updated: VisitChittorgarhServiceLineInput) => {
    const copy = [...services];
    copy[idx] = updated;
    onChange(copy);
  };

  const handleRemoveLine = (idx: number) => {
    const remaining = services.filter((_, i) => i !== idx);
    onChange(remaining);
    if (remaining.length > 0) {
      const nextIdx = Math.min(idx, remaining.length - 1);
      setActiveLineId(remaining[nextIdx].id);
    } else {
      setActiveLineId(null);
    }
  };

  const activeIndex = services.findIndex((s) => s.id === activeLineId);
  const activeLine = activeIndex >= 0 ? services[activeIndex] : null;
  const activeMeta = activeLine ? SERVICE_CATEGORY_MAP[activeLine.category] : null;
  const hasNextService = activeIndex >= 0 && activeIndex < services.length - 1;
  const nextService = hasNextService ? services[activeIndex + 1] : null;

  return (
    <div className="space-y-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-600">
              Step 3 of 6
            </span>
            <h3 className="text-base sm:text-lg font-bold text-slate-900">
              Which tourism services are included in this invoice?
            </h3>
            <p className="text-xs text-slate-500">
              Select a service card to configure only its details below, or add multiple entries.
            </p>
          </div>
          <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-3 py-1 rounded-full">
            {services.length} {services.length === 1 ? 'service selected' : 'services selected'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          {TOURISM_SERVICE_CATALOG.map((cat, idx) => {
            const Icon = getCategoryIcon(cat.id);
            const count = countByCategory(cat.id);
            const selected = count > 0;
            const isCurrentlyFocused = activeLine?.category === cat.id;
            const spanClasses =
              idx < 3
                ? 'lg:col-span-2'
                : idx === 4
                ? 'sm:col-span-2 lg:col-span-3'
                : 'lg:col-span-3';

            return (
              <div
                key={cat.id}
                role="button"
                tabIndex={0}
                onClick={() => handleCardClick(cat.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    e.stopPropagation();
                    handleCardClick(cat.id);
                  }
                }}
                className={`group relative rounded-xl border p-3.5 cursor-pointer transition-all text-left select-none ${spanClasses} ${
                  isCurrentlyFocused
                    ? 'border-blue-600 bg-blue-50/80 ring-1 ring-blue-500 shadow-xs'
                    : selected
                    ? 'border-emerald-300 bg-emerald-50/40 hover:border-blue-400'
                    : 'border-slate-200 bg-white hover:border-blue-300 hover:bg-slate-50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-blue-600 text-white'
                          : 'bg-slate-100 text-slate-600 group-hover:bg-slate-200'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900">{cat.name}</div>
                      <div className="text-[11px] text-slate-500 leading-snug mt-0.5">
                        {cat.shortDesc}
                      </div>
                    </div>
                  </div>
                  {selected && (
                    <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
                  )}
                </div>

                {selected && (
                  <div className="mt-2.5 pt-2 border-t border-slate-200/80 flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-blue-700">
                      {count} {count === 1 ? 'added' : 'added'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => handleAddAnother(e, cat.id)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 bg-white border border-blue-300 hover:bg-blue-100 px-2 py-0.5 rounded-md"
                    >
                      <Plus className="w-3 h-3" />
                      Add Another
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {error && (
          <p className="text-xs text-red-600 font-medium" role="alert">
            {error}
          </p>
        )}
      </div>

      {/* Progressive Disclosure: Display ONLY the currently active selected service form */}
      {services.length > 0 && activeLine && (
        <div className="border-t border-slate-200 pt-4 space-y-3">
          {services.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mr-1">
                Configure Selected:
              </span>
              {services.map((s, idx) => {
                const isActive = s.id === activeLine.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveLineId(s.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${
                      isActive
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {idx + 1}. {s.serviceName}
                  </button>
                );
              })}
            </div>
          )}

          <DynamicServiceDetails
            key={activeLine.id}
            line={activeLine}
            instanceLabel={`${activeMeta?.name || activeLine.category} (${activeIndex + 1} of ${services.length})`}
            nextServiceLabel={
              hasNextService && nextService
                ? `Next Service: ${nextService.serviceName}`
                : undefined
            }
            onNextService={
              hasNextService && nextService
                ? () => setActiveLineId(nextService.id)
                : undefined
            }
            onChange={(updated) => handleUpdateLine(activeIndex, updated)}
            onRemove={() => handleRemoveLine(activeIndex)}
          />
        </div>
      )}
    </div>
  );
}
