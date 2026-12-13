import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { BUSINESS_ORDER } from '@/lib/billing/businesses';
import { validatePngDataUrl } from '@/lib/billing/signatureStore';

const validateAssetSchema = z.object({
  action: z.literal('validate_asset'),
  businessId: z.string().min(2).max(40),
  assetKind: z.enum(['signature', 'stamp']),
  dataUrl: z.string().min(10).max(500_000),
});

const authorizeDocumentSchema = z.object({
  action: z.literal('authorize_document'),
  businessId: z.string().min(2).max(40),
  invoiceId: z.string().min(1).max(120),
  invoiceNumber: z.string().min(1).max(80),
  documentType: z.enum([
    'TAX_INVOICE',
    'SERVICE_INVOICE',
    'QUOTATION',
    'PROFORMA_INVOICE',
    'PAYMENT_RECEIPT',
    'CREDIT_NOTE',
    'DEBIT_NOTE',
  ]),
  mode: z.enum(['digital', 'manual', 'both']),
  grandTotal: z.number().min(0),
  itemsCount: z.number().int().min(1),
  signatoryName: z.string().max(140).default(''),
  designation: z.string().max(140).default(''),
  hasSignatureImage: z.boolean().default(false),
});

const requestSchema = z.discriminatedUnion('action', [
  validateAssetSchema,
  authorizeDocumentSchema,
]);

/**
 * Authenticated, zero-DB-write endpoint validating PNG signature uploads
 * and stamping electronic/manual document authorization records for authorized admins only.
 */
export async function POST(request: NextRequest) {
  const session = await getAuthenticatedSessionFromRequest(request);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized: Administrator 2FA session required.' }, { status: 401 });
  }

  try {
    const body = await request.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid authorization request payload.' },
        { status: 400 }
      );
    }

    if (!BUSINESS_ORDER.includes(parsed.data.businessId)) {
      return NextResponse.json({ error: 'Invalid business entity identifier.' }, { status: 400 });
    }

    if (parsed.data.action === 'validate_asset') {
      const check = validatePngDataUrl(parsed.data.dataUrl);
      if (!check.valid) {
        return NextResponse.json({ error: check.error || 'Invalid PNG image.' }, { status: 400 });
      }
      return NextResponse.json({
        valid: true,
        byteLength: check.byteLength,
        validatedBy: session.email,
        validatedAt: new Date().toISOString(),
      });
    }

    const { businessId, invoiceId, invoiceNumber, documentType, mode, grandTotal, itemsCount } =
      parsed.data;

    if ((mode === 'digital' || mode === 'both') && !parsed.data.hasSignatureImage) {
      return NextResponse.json(
        {
          error:
            'Electronic signature image is missing for this business. Configure it under Businesses & Audit or select Manual Signature.',
        },
        { status: 400 }
      );
    }

    const authorizedAt = new Date().toISOString();
    const integrityDigest = crypto
      .createHash('sha256')
      .update(
        JSON.stringify({
          businessId,
          invoiceId,
          invoiceNumber,
          documentType,
          grandTotal,
          itemsCount,
          authorizedAt,
          authorizedBy: session.email,
        })
      )
      .digest('hex')
      .slice(0, 16)
      .toUpperCase();

    return NextResponse.json({
      authorized: true,
      signatureKind: mode === 'manual' ? 'MANUAL_SIGNATURE' : 'ELECTRONIC_SIGNATURE',
      cryptographicSigning: false,
      authorizedBy: session.email,
      authorizedAt,
      integrityDigest,
    });
  } catch (err) {
    console.error('[POST /api/billing/authorize]:', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Authorization failed.' },
      { status: 500 }
    );
  }
}

