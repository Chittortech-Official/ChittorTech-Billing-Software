import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import {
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

const paymentActionSchema = z.discriminatedUnion('type', [
  customerPaymentUpdateSchema,
  supplierPaymentsUpdateSchema,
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

