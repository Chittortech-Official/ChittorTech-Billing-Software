import { z } from 'zod';

const PNG_MAGIC_BYTES = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MAX_VISIT_SIGNATURE_BYTES = 256 * 1024;

export function validateVisitSignaturePngDataUrl(dataUrl: string): {
  valid: boolean;
  byteLength: number;
  error?: string;
} {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { valid: false, byteLength: 0, error: 'Image data is empty.' };
  }
  const prefix = 'data:image/png;base64,';
  if (!dataUrl.startsWith(prefix)) {
    return {
      valid: false,
      byteLength: 0,
      error: 'Only transparent PNG (.png) images are supported.',
    };
  }
  const b64 = dataUrl.slice(prefix.length).trim();
  if (!b64 || !/^[A-Za-z0-9+/=]+$/.test(b64)) {
    return { valid: false, byteLength: 0, error: 'Invalid PNG base64 encoding.' };
  }
  const bytes =
    typeof Buffer !== 'undefined'
      ? Uint8Array.from(Buffer.from(b64, 'base64'))
      : Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

  if (bytes.length < PNG_MAGIC_BYTES.length) {
    return { valid: false, byteLength: bytes.length, error: 'File is not a valid PNG image.' };
  }
  if (bytes.length > MAX_VISIT_SIGNATURE_BYTES) {
    return {
      valid: false,
      byteLength: bytes.length,
      error: `PNG size (${Math.ceil(bytes.length / 1024)} KB) exceeds the 256 KB limit.`,
    };
  }
  for (let i = 0; i < PNG_MAGIC_BYTES.length; i += 1) {
    if (bytes[i] !== PNG_MAGIC_BYTES[i]) {
      return {
        valid: false,
        byteLength: bytes.length,
        error: 'Invalid PNG signature header. Please upload a true PNG file.',
      };
    }
  }
  return { valid: true, byteLength: bytes.length };
}

export function normalizePhoneDigits(mobile: string, dialCode = '+91'): string {
  const digits = mobile.replace(/\D/g, '');
  const dialDigits = dialCode.replace(/\D/g, '');
  if (!digits) return '';
  if (dialDigits && digits.startsWith(dialDigits) && digits.length > dialDigits.length + 5) {
    return digits;
  }
  return `${dialDigits}${digits}`;
}

export function validateInternationalMobile(
  mobile: string,
  country: string,
  dialCode: string
): { valid: boolean; error?: string } {
  const trimmed = mobile.trim();
  if (!trimmed) {
    return { valid: false, error: 'Mobile number is required.' };
  }
  const digits = trimmed.replace(/\D/g, '');
  if (!/^[0-9\s\-().+]+$/.test(trimmed)) {
    return { valid: false, error: 'Mobile number contains invalid characters.' };
  }
  const isIndia = country.trim().toLowerCase() === 'india' || dialCode.trim() === '+91';
  if (isIndia) {
    if (digits.length !== 10 && !(digits.length === 12 && digits.startsWith('91'))) {
      return {
        valid: false,
        error: 'Enter a valid 10-digit Indian mobile number.',
      };
    }
    return { valid: true };
  }
  if (digits.length < 6 || digits.length > 15) {
    return {
      valid: false,
      error: 'International phone number must contain between 6 and 15 digits.',
    };
  }
  return { valid: true };
}

export function validateChronologicalTourDates(tour: {
  arrivalDate?: string;
  visitDate?: string;
  departureDate?: string;
}): { valid: boolean; error?: string } {
  const arr = (tour.arrivalDate || '').trim();
  const vis = (tour.visitDate || '').trim();
  const dep = (tour.departureDate || '').trim();

  if (!vis) {
    return { valid: false, error: 'Date of Visit is required.' };
  }
  if (arr && arr > vis) {
    return { valid: false, error: 'Arrival Date cannot be after Date of Visit.' };
  }
  if (dep && dep < vis) {
    return { valid: false, error: 'Departure Date cannot be before Date of Visit.' };
  }
  if (arr && dep && arr > dep) {
    return { valid: false, error: 'Arrival Date cannot be after Departure Date.' };
  }
  return { valid: true };
}

export const visitCustomerSchema = z
  .object({
    id: z.string().optional(),
    fullName: z.string().trim().min(1, 'Customer full name is required').max(140),
    country: z.string().trim().min(1, 'Country is required').max(100).default('India'),
    countryCode: z.string().trim().max(10).default('IN'),
    dialCode: z.string().trim().min(1, 'Country dial code is required').max(8).default('+91'),
    mobileNumber: z.string().trim().min(4, 'Mobile number is required').max(30),
    email: z
      .string()
      .trim()
      .max(160)
      .default('')
      .refine((v) => v === '' || z.string().email().safeParse(v).success, {
        message: 'Enter a valid email address or leave blank.',
      }),
    city: z.string().trim().max(100).default(''),
    stateProvince: z.string().trim().max(100).default(''),
    address: z.string().trim().max(400).default(''),
    isTest: z.boolean().optional().default(false),
    testRunId: z.string().trim().max(80).optional(),
  })
  .superRefine((data, ctx) => {
    const phoneCheck = validateInternationalMobile(data.mobileNumber, data.country, data.dialCode);
    if (!phoneCheck.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['mobileNumber'],
        message: phoneCheck.error || 'Invalid mobile number.',
      });
    }
  });

export const visitTourDetailsSchema = z
  .object({
    arrivalDate: z.string().trim().max(20).default(''),
    visitDate: z.string().trim().min(8, 'Date of Visit is required').max(20),
    departureDate: z.string().trim().max(20).default(''),
    touristCount: z
      .number()
      .int('Number of tourists must be a whole number')
      .positive('Number of tourists must be at least 1')
      .nullable()
      .optional()
      .default(null),
    destination: z.string().trim().max(180).default('Chittorgarh Fort & Heritage Circuit'),
  })
  .superRefine((data, ctx) => {
    const check = validateChronologicalTourDates(data);
    if (!check.valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['visitDate'],
        message: check.error || 'Invalid date sequence.',
      });
    }
  });

export const ACTIVE_TOURISM_SERVICE_CATEGORIES = [
  'tourist_guide',
  'auto_rickshaw',
  'taxi_cab',
  'fort_tickets',
  'hotel_accommodation',
  'restaurant_dining',
] as const;

export const LEGACY_TOURISM_SERVICE_CATEGORIES = [
  'pickup_drop',
  'tour_package',
  'sound_light_tickets',
  'other_custom',
] as const;

const ACTIVE_CATEGORY_SET = new Set<string>(ACTIVE_TOURISM_SERVICE_CATEGORIES);

/** Strict active service line schema used for all new invoice creations. */
export const activeServiceLineSchema = z.object({
  id: z.string().min(1),
  category: z.enum(ACTIVE_TOURISM_SERVICE_CATEGORIES, {
    errorMap: () => ({
      message:
        'Only approved active Visit Chittorgarh services (Tourist Guide, Auto Rickshaw, Taxi / Cab, Chittorgarh Fort Tickets, Hotel / Accommodation, Restaurant / Dining) are allowed.',
    }),
  }),
  serviceName: z.string().trim().min(1, 'Service name is required').max(180),
  pricingMode: z.enum(['PER_UNIT', 'LUMP_SUM']).default('PER_UNIT'),
  quantity: z.number().int('Quantity must be a whole number').min(1, 'Quantity must be at least 1'),
  customerUnitRate: z.number().finite().min(0, 'Rate cannot be negative'),
  supplierCostAgreed: z.number().finite().min(0, 'Supplier cost cannot be negative').nullable(),
  supplierCostConfirmed: z.boolean().default(false),
  supplierCostStatus: z.enum(['CONFIRMED', 'ESTIMATED', 'PENDING']).optional(),
  supplierName: z.string().trim().max(140).default(''),
  details: z.record(z.unknown()).default({}),
});

export const serviceLineSchema = z.object({
  id: z.string().min(1),
  category: z.enum([
    ...ACTIVE_TOURISM_SERVICE_CATEGORIES,
    ...LEGACY_TOURISM_SERVICE_CATEGORIES,
  ]),
  serviceName: z.string().trim().min(1, 'Service name is required').max(180),
  pricingMode: z.enum(['PER_UNIT', 'LUMP_SUM']).default('PER_UNIT'),
  quantity: z.number().int('Quantity must be a whole number').min(1, 'Quantity must be at least 1'),
  customerUnitRate: z.number().finite().min(0, 'Rate cannot be negative'),
  supplierCostAgreed: z.number().finite().min(0, 'Supplier cost cannot be negative').nullable(),
  supplierCostConfirmed: z.boolean().default(false),
  supplierCostStatus: z.enum(['CONFIRMED', 'ESTIMATED', 'PENDING']).optional(),
  supplierName: z.string().trim().max(140).default(''),
  details: z.record(z.unknown()).default({}),
});

export const supplierPaymentSchema = z.object({
  id: z.string().min(1),
  serviceLineId: z.string().min(1),
  serviceName: z.string().trim().min(1).max(180),
  supplierRole: z.enum([
    'TAXI_DRIVER',
    'TOURIST_GUIDE',
    'AUTO_DRIVER',
    'HOTEL',
    'RESTAURANT',
    'TICKET_PROVIDER',
    'OTHER_SUPPLIER',
  ]),
  supplierName: z.string().trim().max(140).default(''),
  agreedCost: z.number().min(0),
  amountPaid: z.number().min(0),
  paymentDate: z.string().trim().max(20).default(''),
  method: z.enum(['UPI', 'Cash']).default('Cash'),
  transactionRef: z.string().trim().max(120).default(''),
  remarks: z.string().trim().max(300).default(''),
});

export const customerPaymentSchema = z.object({
  method: z.enum(['UPI', 'Cash']),
  paymentStage: z.enum(['PAYMENT_NOT_RECEIVED', 'ADVANCE_RECEIVED', 'FULL_PAYMENT_RECEIVED']),
  amountReceived: z.number().min(0, 'Amount received cannot be negative'),
  paymentDate: z.string().trim().min(8, 'Payment date is required').max(20),
  upiReference: z.string().trim().max(120).default(''),
  remarks: z.string().trim().max(400).default(''),
});

export const visitAuthorizationInputSchema = z.object({
  mode: z
    .enum(['AUTO_FOUNDER_AUTHORIZATION', 'MANUAL_SIGNATURE', 'ELECTRONIC_SIGNATURE'])
    .default('AUTO_FOUNDER_AUTHORIZATION'),
  signingDate: z.string().trim().max(40).optional(),
  integrityDigest: z.string().trim().max(64).optional(),
});

export const partnershipRateAuthorizationSchema = z
  .object({
    appliedContributionRate: z.number().finite().positive().max(5).optional(),
    isExceptionalRate: z.boolean().optional().default(false),
    exceptionReason: z.string().trim().max(400).optional(),
    historicalAgreementReference: z.string().trim().max(160).optional(),
    explicitlyConfirmed: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.isExceptionalRate) {
      if (
        typeof data.appliedContributionRate !== 'number' ||
        data.appliedContributionRate <= 0 ||
        data.appliedContributionRate >= 5
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['appliedContributionRate'],
          message: 'Exceptional contribution rate must be greater than 0% and strictly less than 5%.',
        });
      }
      if (!data.explicitlyConfirmed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['explicitlyConfirmed'],
          message: 'Explicit confirmation is required before applying a reduced contribution rate.',
        });
      }
      if (!data.exceptionReason || data.exceptionReason.trim().length < 4) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['exceptionReason'],
          message: 'Reason is mandatory when applying an exceptional contribution percentage.',
        });
      }
    }
  });

export const visitInvoiceSaveSchema = z
  .object({
    id: z.string().optional(),
    issueDate: z.string().trim().min(8).max(20),
    customerId: z.string().optional().default(''),
    customer: visitCustomerSchema,
    tourDetails: visitTourDetailsSchema,
    services: z.array(serviceLineSchema).min(1, 'Select at least one tourism service'),
    discountAmount: z.number().min(0).default(0),
    additionalCharges: z.number().min(0).default(0),
    additionalBusinessExpenses: z.number().min(0).default(0),
    serviceCompleted: z.boolean().default(true),
    customerPayment: customerPaymentSchema,
    supplierPayments: z.array(supplierPaymentSchema).default([]),
    terms: z.array(z.string().max(400)).default([]),
    notes: z.string().max(1000).default(''),
    internalRemarks: z.string().max(1000).default(''),
    authorization: visitAuthorizationInputSchema.optional(),
    partnershipRateAuthorization: partnershipRateAuthorizationSchema.optional(),
    isTest: z.boolean().optional().default(false),
    testRunId: z.string().trim().max(80).optional(),
    idempotencyKey: z.string().trim().min(6).max(120),
  })
  .superRefine((data, ctx) => {
    if (!data.id) {
      data.services.forEach((line, index) => {
        if (!ACTIVE_CATEGORY_SET.has(line.category)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['services', index, 'category'],
            message:
              'Retired service categories cannot be used on new invoices. Use only approved active Visit Chittorgarh services.',
          });
        }
        if (line.category === 'fort_tickets') {
          line.pricingMode = 'LUMP_SUM';
          const detailTickets = (line.details as { numberOfTickets?: number | null })?.numberOfTickets;
          const resolvedCount =
            typeof detailTickets === 'number' && Number.isInteger(detailTickets) && detailTickets >= 1
              ? detailTickets
              : line.quantity;
          line.quantity = resolvedCount;
          line.details = {
            ...(line.details || {}),
            numberOfTickets: resolvedCount,
          };
        }
      });
    }
  });

