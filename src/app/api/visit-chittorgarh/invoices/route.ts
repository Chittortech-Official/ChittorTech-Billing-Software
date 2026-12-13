import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getAuthenticatedSessionFromRequest,
  verifyAdminPasscode,
} from '@/lib/auth/security';
import {
  deleteVisitInvoicePermanently,
  getInvoiceDeleteImpactPreview,
} from '@/lib/visit-chittorgarh/deletionService';
import { getSuggestedVisitInvoiceNumber } from '@/lib/visit-chittorgarh/invoiceNumberService';
import {
  cancelVisitInvoice,
  createOrUpdateVisitInvoice,
  getVisitInvoiceById,
  queryVisitInvoicesPage,
  sanitizeInvoiceForCustomer,
} from '@/lib/visit-chittorgarh/invoiceStore';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import {
  FirestoreUnavailableError,
  getVisitChittorgarhRepository,
} from '@/lib/visit-chittorgarh/repositoryProvider';
import type { VisitInvoiceStatus } from '@/lib/visit-chittorgarh/types';
import { visitInvoiceSaveSchema } from '@/lib/visit-chittorgarh/validation';

const cancelBodySchema = z.object({
  id: z.string().min(1, 'Invoice ID is required'),
  reason: z.string().trim().min(3, 'Cancellation reason is required').max(300),
});

const permanentDeleteInvoiceSchema = z.object({
  id: z.string().min(1, 'Invoice ID is required'),
  confirmChecked: z.literal(true, {
    errorMap: () => ({ message: 'Explicit confirmation checkbox is required.' }),
  }),
  password: z.string().min(1, 'Administrator password is required.'),
  idempotencyKey: z.string().min(6, 'Idempotency key is required').max(120),
});

function parsePageSize(raw: string | null): 10 | 25 | 50 {
  const n = Number(raw);
  if (n === 10 || n === 50) return n;
  return 25;
}

export async function GET(req: NextRequest) {
  const session = getAuthenticatedSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rate = checkVisitApiRateLimit(session.email);
  if (!rate.allowed) {
    return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const previewNext = searchParams.get('previewNextNumber') === 'true';
    const isTest = searchParams.get('isTest') === 'true';
    const includeTest = searchParams.get('includeTest') === 'true';
    const pageSize = parsePageSize(searchParams.get('pageSize'));
    const cursor = searchParams.get('cursor');
    const statusParam = (searchParams.get('status') || 'ALL') as 'ALL' | VisitInvoiceStatus;
    const q = searchParams.get('q') || '';
    const customerId = searchParams.get('customerId') || '';
    const issueDate = searchParams.get('issueDate') || undefined;
    const audience = searchParams.get('audience') || 'admin';
    const previewDelete = searchParams.get('previewDelete') === 'true';
    const outstandingOnly = searchParams.get('outstandingOnly') === 'true';
    const repo = getVisitChittorgarhRepository();

    if (previewNext) {
      const next = await getSuggestedVisitInvoiceNumber(repo, issueDate, isTest);
      return NextResponse.json({
        ...next,
        repositoryMode: repo.mode,
      });
    }

    const previewDelete = searchParams.get('previewDelete') === 'true';

    if (previewDelete && id) {
      const impact = await getInvoiceDeleteImpactPreview(repo, id);
      if (!impact) {
        return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
      }
      return NextResponse.json({ impact, repositoryMode: repo.mode });
    }

    if (id) {
      const invoice = await getVisitInvoiceById(repo, id);
      if (!invoice) {
        return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
      }
      return NextResponse.json({
        invoice: audience === 'customer' ? sanitizeInvoiceForCustomer(invoice) : invoice,
        repositoryMode: repo.mode,
      });
    }

    const page = await queryVisitInvoicesPage(repo, {
      pageSize,
      cursor,
      statusFilter: statusParam,
      searchQuery: q,
      customerId,
      outstandingOnly,
      includeTest,
    });

    return NextResponse.json({
      invoices:
        audience === 'customer' ? page.items.map(sanitizeInvoiceForCustomer) : page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      pageSize: page.pageSize,
      totalCount: page.totalCount,
      repositoryMode: repo.mode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load Visit Chittorgarh invoices';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}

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
    const parsed = visitInvoiceSaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Validation failed for invoice payload',
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const repo = getVisitChittorgarhRepository();
    const { invoice, deduplicated } = await createOrUpdateVisitInvoice(
      repo,
      parsed.data,
      session.email
    );

    return NextResponse.json(
      {
        invoice,
        customerInvoice: sanitizeInvoiceForCustomer(invoice),
        deduplicated,
        repositoryMode: repo.mode,
      },
      { status: parsed.data.id || deduplicated ? 200 : 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save Visit Chittorgarh invoice';
    const status =
      err instanceof FirestoreUnavailableError
        ? 503
        : message.includes('not found')
          ? 404
          : message.includes('Cancelled')
            ? 409
            : message.includes('₹0.00') || message.includes('signature') || message.includes('PNG')
              ? 400
              : 500;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
}

export async function PATCH(req: NextRequest) {
  const session = getAuthenticatedSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = cancelBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid cancellation request' },
        { status: 400 }
      );
    }

    const repo = getVisitChittorgarhRepository();
    const invoice = await cancelVisitInvoice(
      repo,
      parsed.data.id,
      parsed.data.reason,
      session.email
    );
    return NextResponse.json({ invoice, repositoryMode: repo.mode });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to cancel invoice';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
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
    const parsed = permanentDeleteInvoiceSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid permanent deletion request' },
        { status: 400 }
      );
    }

    if (!verifyAdminPasscode(parsed.data.password)) {
      return NextResponse.json(
        { error: 'Incorrect administrator password. Permanent deletion aborted.' },
        { status: 403 }
      );
    }

    const repo = getVisitChittorgarhRepository();
    const result = await deleteVisitInvoicePermanently(
      repo,
      parsed.data.id,
      parsed.data.idempotencyKey
    );

    return NextResponse.json({
      ...result,
      repositoryMode: repo.mode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete invoice permanently';
    const status =
      err instanceof FirestoreUnavailableError
        ? 503
        : message.includes('not found')
          ? 404
          : message.includes('retention-locked') || message.includes('Namespace mismatch')
            ? 409
            : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
