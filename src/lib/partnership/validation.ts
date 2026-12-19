import { z } from 'zod';
import { partnershipRateAuthorizationSchema } from '../visit-chittorgarh/validation.ts';

export const partnershipManualProjectSchema = z.object({
  id: z.string().trim().max(120).optional(),
  entryCategory: z.enum(['PROJECT', 'MISCELLANEOUS']).optional().default('PROJECT'),
  incomeCategory: z.string().trim().max(80).optional().default(''),
  projectRef: z.string().trim().max(80).optional().default(''),
  projectName: z.string().trim().min(2, 'Project / work name is required').max(180),
  customerName: z.string().trim().min(2, 'Customer / client name is required').max(140),
  workDescription: z.string().trim().max(600).default(''),
  receivedDate: z.string().trim().min(8, 'Project received date is required').max(20),
  completionDate: z.string().trim().max(20).default(''),
  projectStatus: z.enum(['RECEIVED', 'IN_PROGRESS', 'COMPLETED', 'ON_HOLD']).default('COMPLETED'),
  agreedAmount: z.number().finite().min(0, 'Agreed amount cannot be negative'),
  paymentReceived: z.number().finite().min(0, 'Payment received cannot be negative'),
  directExpenses: z.number().finite().min(0, 'Direct expenses cannot be negative').default(0),
  otherExpenses: z.number().finite().min(0, 'Other expenses cannot be negative').default(0),
  remarks: z.string().trim().max(400).default(''),
  rateAuthorization: partnershipRateAuthorizationSchema.optional(),
  idempotencyKey: z.string().trim().max(120).optional(),
  allowDuplicate: z.boolean().optional().default(false),
  isTest: z.boolean().optional().default(false),
  testRunId: z.string().trim().max(80).optional(),
});

export const partnershipPaymentSaveSchema = z.object({
  businessId: z.enum(['visit_chittorgarh', 'chittortech']),
  contributionId: z.string().trim().min(1, 'Contribution reference is required'),
  paymentDate: z.string().trim().min(8, 'Payment date is required').max(20),
  amount: z.number().finite().positive('Contribution payment amount must be greater than ₹0.00'),
  method: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'OTHER']),
  transactionRef: z.string().trim().max(120).optional().default(''),
  templeReceiptNumber: z.string().trim().max(120).optional().default(''),
  remarks: z.string().trim().max(400).optional().default(''),
  idempotencyKey: z.string().trim().min(6, 'Idempotency key is required').max(120),
  isTest: z.boolean().optional().default(false),
  testRunId: z.string().trim().max(80).optional(),
});

export const partnershipAdjustmentActionSchema = z.discriminatedUnion('actionType', [
  z.object({
    actionType: z.literal('REVERSE_PAYMENT'),
    businessId: z.enum(['visit_chittorgarh', 'chittortech']),
    contributionId: z.string().trim().min(1),
    targetPaymentId: z.string().trim().min(1),
    adjustmentDate: z.string().trim().min(8).max(20),
    reason: z.string().trim().min(4, 'Reversal reason is mandatory').max(400),
    idempotencyKey: z.string().trim().min(6).max(120),
    isTest: z.boolean().optional().default(false),
    testRunId: z.string().trim().max(80).optional(),
  }),
  z.object({
    actionType: z.literal('ADJUST_LIABILITY'),
    businessId: z.enum(['visit_chittorgarh', 'chittortech']),
    contributionId: z.string().trim().min(1),
    adjustmentDate: z.string().trim().min(8).max(20),
    manualAdjustmentDelta: z.number().finite(),
    reason: z.string().trim().min(4, 'Adjustment reason is mandatory').max(400),
    idempotencyKey: z.string().trim().min(6).max(120),
    isTest: z.boolean().optional().default(false),
    testRunId: z.string().trim().max(80).optional(),
  }),
  z.object({
    actionType: z.literal('AUTHORIZE_RATE'),
    businessId: z.enum(['visit_chittorgarh', 'chittortech']),
    contributionId: z.string().trim().min(1),
    rateAuthorization: partnershipRateAuthorizationSchema,
    idempotencyKey: z.string().trim().min(6).max(120),
  }),
]);

