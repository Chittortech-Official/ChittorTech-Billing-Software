'use client';

import React, { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { Trash2 } from 'lucide-react';
import { NumericInput } from '@/components/common/NumericInput';
import { calculateNightsBetweenDates } from '@/lib/visit-chittorgarh/calculator';
import { TAXI_VEHICLE_CATEGORIES } from '@/lib/visit-chittorgarh/serviceCatalog';
import type {
  AutoRickshawDetails,
  FortTicketsDetails,
  HotelAccommodationDetails,
  RestaurantDiningDetails,
  TaxiCabDetails,
  TouristGuideDetails,
  VisitChittorgarhServiceLineInput,
} from '@/lib/visit-chittorgarh/types';

interface DynamicServiceDetailsProps {
  line: VisitChittorgarhServiceLineInput;
  instanceLabel?: string;
  nextServiceLabel?: string;
  onNextService?: () => void;
  onChange: (updated: VisitChittorgarhServiceLineInput) => void;
  onRemove: () => void;
}

export function DynamicServiceDetails({
  line,
  instanceLabel,
  nextServiceLabel,
  onNextService,
  onChange,
  onRemove,
}: DynamicServiceDetailsProps) {
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!cardRef.current || prefersReduced) return;

    const ctx = gsap.context(() => {
      if (cardRef.current) {
        gsap.fromTo(
          cardRef.current,
          { opacity: 0, x: 16 },
          { opacity: 1, x: 0, duration: 0.24, ease: 'power2.out', clearProps: 'transform,opacity' }
        );
      }
    }, cardRef);

    return () => ctx.revert();
  }, [line.id]);

  const updateDetails = (patch: Record<string, unknown>) => {
    onChange({
      ...line,
      details: {
        ...line.details,
        ...patch,
      },
    });
  };

  const renderCategoryFields = () => {
    switch (line.category) {
      case 'tourist_guide': {
        const d = line.details as TouristGuideDetails;
        return (
          <>
            <FieldInput
              label="Guide / Provider Name (Optional — Internal)"
              value={line.supplierName || d.guideName || ''}
              onChange={(v) =>
                onChange({
                  ...line,
                  supplierName: v,
                  details: { ...line.details, guideName: v },
                })
              }
              placeholder="e.g. Ramesh Singh"
            />
            <FieldInput
              label="Preferred Language"
              value={d.preferredLanguage || ''}
              onChange={(v) => updateDetails({ preferredLanguage: v })}
              placeholder="English / Hindi / French"
            />
            <FieldInput
              label="Guide Duration"
              value={d.guideDuration || ''}
              onChange={(v) => updateDetails({ guideDuration: v })}
              placeholder="Half Day / Full Day / 3 Hours"
            />
            <FieldInput
              label="Service Date"
              type="date"
              value={d.serviceDate || ''}
              onChange={(v) => updateDetails({ serviceDate: v })}
            />
            <FieldInput
              label="Remarks"
              value={d.remarks || ''}
              onChange={(v) => updateDetails({ remarks: v })}
              placeholder="Monument coverage notes"
              spanTwo
            />
          </>
        );
      }

      case 'auto_rickshaw': {
        const d = line.details as AutoRickshawDetails;
        return (
          <>
            <IntegerFieldInput
              label="Number of Autos"
              value={d.numberOfAutos ?? null}
              onChange={(v) => updateDetails({ numberOfAutos: v })}
              placeholder="e.g. 2"
            />
            <FieldInput
              label="Pickup Location"
              value={d.pickupLocation || ''}
              onChange={(v) => updateDetails({ pickupLocation: v })}
              placeholder="Railway Station / Hotel"
            />
            <FieldInput
              label="Destination / Route"
              value={d.destinationRoute || ''}
              onChange={(v) => updateDetails({ destinationRoute: v })}
              placeholder="Chittorgarh Fort Full Circuit"
            />
            <FieldInput
              label="Service Date"
              type="date"
              value={d.serviceDate || ''}
              onChange={(v) => updateDetails({ serviceDate: v })}
            />
            <FieldInput
              label="Duration"
              value={d.duration || ''}
              onChange={(v) => updateDetails({ duration: v })}
              placeholder="4 Hours / Full Day"
            />
            <FieldInput
              label="Remarks"
              value={d.remarks || ''}
              onChange={(v) => updateDetails({ remarks: v })}
              placeholder="Waiting & gate parking notes"
            />
          </>
        );
      }

      case 'taxi_cab': {
        const d = line.details as TaxiCabDetails;
        return (
          <>
            <div>
              <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                Vehicle Category
              </label>
              <select
                value={d.vehicleCategory || 'Sedan'}
                onChange={(e) =>
                  updateDetails({
                    vehicleCategory: e.target.value as TaxiCabDetails['vehicleCategory'],
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                {TAXI_VEHICLE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
            {d.vehicleCategory === 'Other' && (
              <FieldInput
                label="Custom Vehicle Type"
                value={d.customVehicleCategory || ''}
                onChange={(v) => updateDetails({ customVehicleCategory: v })}
                placeholder="e.g. Urbania 17-Seater"
              />
            )}
            <IntegerFieldInput
              label="Number of Vehicles"
              value={d.numberOfVehicles ?? null}
              onChange={(v) => updateDetails({ numberOfVehicles: v })}
              placeholder="1"
            />
            <FieldInput
              label="Pickup Location"
              value={d.pickupLocation || ''}
              onChange={(v) => updateDetails({ pickupLocation: v })}
              placeholder="Udaipur Airport / Chittor Station"
            />
            <FieldInput
              label="Drop Location"
              value={d.dropLocation || ''}
              onChange={(v) => updateDetails({ dropLocation: v })}
              placeholder="Hotel / Fort / Udaipur"
            />
            <FieldInput
              label="Travel Route"
              value={d.travelRoute || ''}
              onChange={(v) => updateDetails({ travelRoute: v })}
              placeholder="Chittorgarh - Kumbhalgarh - Udaipur"
            />
            <FieldInput
              label="Start Date"
              type="date"
              value={d.travelStartDate || ''}
              onChange={(v) => updateDetails({ travelStartDate: v })}
            />
            <FieldInput
              label="End Date"
              type="date"
              value={d.travelEndDate || ''}
              onChange={(v) => updateDetails({ travelEndDate: v })}
            />
            <FieldInput
              label="Remarks"
              value={d.remarks || ''}
              onChange={(v) => updateDetails({ remarks: v })}
              placeholder="AC cab, toll & parking included"
              spanTwo
            />
          </>
        );
      }

      case 'fort_tickets': {
        const d = line.details as FortTicketsDetails;
        return (
          <>
            <FieldInput
              label="Visit Date"
              type="date"
              value={d.visitDate || ''}
              onChange={(v) => updateDetails({ visitDate: v })}
            />
            <FieldInput
              label="Ticket Category"
              value={d.ticketCategory || ''}
              onChange={(v) => updateDetails({ ticketCategory: v })}
              placeholder="Indian Adult / Foreign Tourist / Museum"
            />
            <IntegerFieldInput
              label="Number of Tickets"
              value={d.numberOfTickets ?? line.quantity ?? null}
              onChange={(v) =>
                onChange({
                  ...line,
                  quantity: v,
                  details: {
                    ...((line.details || {}) as Record<string, unknown>),
                    numberOfTickets: v,
                  },
                })
              }
              placeholder="e.g. 4"
            />
            <FieldInput
              label="Remarks"
              value={d.remarks || ''}
              onChange={(v) => updateDetails({ remarks: v })}
              placeholder="ASI / Padmini Palace / Museum entry"
            />
          </>
        );
      }

      case 'hotel_accommodation': {
        const d = line.details as HotelAccommodationDetails;
        const handleDateChange = (field: 'checkInDate' | 'checkOutDate', val: string) => {
          const nextCheckIn = field === 'checkInDate' ? val : d.checkInDate;
          const nextCheckOut = field === 'checkOutDate' ? val : d.checkOutDate;
          const nights = calculateNightsBetweenDates(nextCheckIn, nextCheckOut);
          updateDetails({
            [field]: val,
            ...(nights !== null ? { numberOfNights: nights } : {}),
          });
        };

        return (
          <>
            <FieldInput
              label="Hotel Name"
              value={d.hotelName || ''}
              onChange={(v) => updateDetails({ hotelName: v })}
              placeholder="e.g. Hotel Pratap Palace"
            />
            <FieldInput
              label="Room Category"
              value={d.roomCategory || ''}
              onChange={(v) => updateDetails({ roomCategory: v })}
              placeholder="Deluxe Double / Heritage Suite"
            />
            <IntegerFieldInput
              label="Number of Rooms"
              value={d.numberOfRooms ?? null}
              onChange={(v) => updateDetails({ numberOfRooms: v })}
              placeholder="e.g. 2"
            />
            <IntegerFieldInput
              label="Number of Guests"
              value={d.numberOfGuests ?? null}
              onChange={(v) => updateDetails({ numberOfGuests: v })}
              placeholder="e.g. 4"
            />
            <FieldInput
              label="Check-in Date"
              type="date"
              value={d.checkInDate || ''}
              onChange={(v) => handleDateChange('checkInDate', v)}
            />
            <FieldInput
              label="Check-out Date"
              type="date"
              value={d.checkOutDate || ''}
              onChange={(v) => handleDateChange('checkOutDate', v)}
            />
            <IntegerFieldInput
              label="Number of Nights (Auto)"
              value={d.numberOfNights ?? null}
              onChange={(v) => updateDetails({ numberOfNights: v })}
              placeholder="Auto calculated"
            />
            <FieldInput
              label="Remarks"
              value={d.remarks || ''}
              onChange={(v) => updateDetails({ remarks: v })}
              placeholder="Breakfast plan / Extra bed notes"
            />
          </>
        );
      }

      case 'restaurant_dining': {
        const d = line.details as RestaurantDiningDetails;
        return (
          <>
            <FieldInput
              label="Restaurant Name"
              value={d.restaurantName || ''}
              onChange={(v) => updateDetails({ restaurantName: v })}
              placeholder="e.g. Barbarik Restaurant"
            />
            <FieldInput
              label="Meal / Dining Type"
              value={d.mealType || ''}
              onChange={(v) => updateDetails({ mealType: v })}
              placeholder="Lunch / Dinner / Breakfast / Group Buffet"
            />
            <IntegerFieldInput
              label="Number of Guests"
              value={d.numberOfGuests ?? null}
              onChange={(v) => updateDetails({ numberOfGuests: v })}
              placeholder="e.g. 45"
            />
            <FieldInput
              label="Dining Date"
              type="date"
              value={d.diningDate || ''}
              onChange={(v) => updateDetails({ diningDate: v })}
            />
            <FieldInput
              label="Remarks"
              value={d.remarks || ''}
              onChange={(v) => updateDetails({ remarks: v })}
              placeholder="Special Mewari Thali / Veg Buffet notes"
            />
          </>
        );
      }

      default: {
        return (
          <div className="sm:col-span-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
            Historical service category preserved for record compatibility. Retired categories cannot be added to new invoices.
          </div>
        );
      }
    }
  };

  return (
    <div
      ref={cardRef}
      className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 shadow-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
        <div className="flex-1 min-w-[200px]">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded">
              {instanceLabel || line.serviceName}
            </span>
          </div>
          <input
            type="text"
            aria-label="Customer-facing line description"
            value={line.serviceName}
            onChange={(e) => onChange({ ...line, serviceName: e.target.value })}
            placeholder="Service display title on customer invoice"
            className="mt-2 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-semibold text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
          />
        </div>

        <button
          type="button"
          onClick={onRemove}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 border border-red-200 px-2.5 py-1.5 rounded-lg transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          Remove
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {renderCategoryFields()}
        {line.category !== 'tourist_guide' && (
          <FieldInput
            label="Provider / Supplier Name (Optional — Internal)"
            value={line.supplierName || ''}
            onChange={(v) => onChange({ ...line, supplierName: v })}
            placeholder="Driver / Vendor / Hotel / Restaurant Contact (Never printed on PDF)"
          />
        )}
      </div>

      {nextServiceLabel && onNextService && (
        <div className="pt-2 border-t border-slate-100 flex justify-end">
          <button
            type="button"
            onClick={onNextService}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 border border-blue-200 hover:bg-blue-100 px-3.5 py-1.5 text-xs font-bold text-blue-700 transition-colors"
          >
            {nextServiceLabel} →
          </button>
        </div>
      )}
    </div>
  );
}

function FieldInput({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  spanTwo = false,
}: {
  label: string;
  value: string | number;
  onChange: (val: string) => void;
  placeholder?: string;
  type?: string;
  spanTwo?: boolean;
}) {
  return (
    <div className={spanTwo ? 'sm:col-span-2' : ''}>
      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
        {label}
      </label>
      <input
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}

function IntegerFieldInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: number | null;
  onChange: (val: number | null) => void;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
        {label}
      </label>
      <NumericInput
        mode="integer"
        value={value}
        onChangeValue={onChange}
        placeholder={placeholder}
        className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}
