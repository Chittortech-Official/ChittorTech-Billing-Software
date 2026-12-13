import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import {
  collectPendingVisitCustomerPayment,
  recordVisitCustomerPayment,
  recordVisitSupplierPayments,
} from '@/lib/visit-chittorgarh/paymentStore';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import {
  FirestoreUnavailableError,
  getVisitChittorgarhRepository,
} from '@/lib/visit-chittorgarh/repositoryProvider';
import { supplierPaymentSchema } from '@/lib/visit-chittorgarh/validation';

const customerPaymentUpdateSchema = z.object({
  type: z.literal('customer'),
  invoiceId: z.string().min(1),
  amountReceived: z.number().min(0),
  method: z.enum(['UPI', 'Cash']),
  paymentStage: z.enum(['PAYMENT_NOT_RECEIVED', 'ADVANCE_RECEIVED', 'FULL_PAYMENT_RECEIVED']),
  paymentDate: z.string().min(8).max(20),
  upiReference: z.string().max(120).optional().default(''),
  remarks: z.string().max(400).optional().default(''),
});

const supplierPaymentsUpdateSchema = z.object({
  type: z.literal('supplier'),
  invoiceId: z.string().min(1),
  serviceCompleted: z.boolean().optional(),
  supplierPayments: z.array(supplierPaymentSchema),
});

const pendingPaymentCollectSchema = z.object({
  type: z.literal('collect_pending'),
  invoiceId: z.string().min(1),
  paymentAmount: z.number().finite().positive('Payment amount must be greater than ₹0.00'),
  method: z.enum(['UPI', 'Cash']),
  paymentDate: z.string().trim().min(8).max(20),
  upiReference: z.string().trim().max(120).optional().default(''),
  remarks: z.string().trim().max(400).optional().default(''),
  idempotencyKey: z.string().trim().min(6).max(120),
});

const paymentActionSchema = z.discriminatedUnion('type', [
  customerPaymentUpdateSchema,
  supplierPaymentsUpdateSchema,
  pendingPaymentCollectSchema,
]);

export async function POST(req: NextRequest) {
  const session = getAuthenticatedSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rate = checkVisitApiRateLimit(session.email);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  try {
    const body = await req.json();
    const parsed = paymentActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Invalid payment payload',
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const repo = getVisitChittorgarhRepository();
    if (parsed.data.type === 'customer') {
      const invoice = await recordVisitCustomerPayment(repo, parsed.data, session.email);
      return NextResponse.json({ invoice, repositoryMode: repo.mode });
    }

    if (parsed.data.type === 'collect_pending') {
      const settlement = await collectPendingVisitCustomerPayment(
        repo,
        parsed.data,
        session.email
      );
      return NextResponse.json({
        ...settlement,
        repositoryMode: repo.mode,
      });
    }

    const invoice = await recordVisitSupplierPayments(repo, parsed.data, session.email);
    return NextResponse.json({ invoice, repositoryMode: repo.mode });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to update payment details';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 400 }
    );
  }
}

