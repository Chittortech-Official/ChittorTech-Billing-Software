import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getAuthenticatedSessionFromRequest,
  verifyAdminPasscode,
} from '@/lib/auth/security';
import {
  findVisitCustomersByNormalizedPhone,
  queryVisitCustomersPage,
  upsertVisitCustomer,
} from '@/lib/visit-chittorgarh/customerStore';
import {
  deleteVisitCustomerPermanently,
  getCustomerDeleteImpactPreview,
} from '@/lib/visit-chittorgarh/deletionService';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import {
  FirestoreUnavailableError,
  getVisitChittorgarhRepository,
} from '@/lib/visit-chittorgarh/repositoryProvider';
import { visitCustomerSchema } from '@/lib/visit-chittorgarh/validation';

const permanentDeleteCustomerSchema = z.object({
  id: z.string().min(1, 'Customer ID is required'),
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
    const search = searchParams.get('q') || '';
    const phone = searchParams.get('phone');
    const dialCode = searchParams.get('dialCode') || '+91';
    const pageSize = parsePageSize(searchParams.get('pageSize'));
    const cursor = searchParams.get('cursor');
    const includeTest = searchParams.get('includeTest') === 'true';

    const id = searchParams.get('id') || '';
    const previewDelete = searchParams.get('previewDelete') === 'true';

    const repo = getVisitChittorgarhRepository();
    if (previewDelete && id) {
      const impact = await getCustomerDeleteImpactPreview(repo, id);
      if (!impact) {
        return NextResponse.json({ error: 'Customer not found' }, { status: 404 });
      }
      return NextResponse.json({ impact, repositoryMode: repo.mode });
    }
    if (phone) {
      const matches = await findVisitCustomersByNormalizedPhone(repo, phone, dialCode, includeTest);
      return NextResponse.json({
        customers: matches,
        nextCursor: null,
        hasMore: false,
        pageSize: matches.length || pageSize,
        totalCount: matches.length,
        repositoryMode: repo.mode,
      });
    }

    const page = await queryVisitCustomersPage(repo, {
      searchQuery: search,
      pageSize,
      cursor,
      includeTest,
    });

    return NextResponse.json({
      customers: page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      pageSize: page.pageSize,
      totalCount: page.totalCount,
      repositoryMode: repo.mode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load Visit Chittorgarh customers';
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
    const parsed = visitCustomerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message || 'Invalid customer details',
          issues: parsed.error.issues,
        },
        { status: 400 }
      );
    }

    const repo = getVisitChittorgarhRepository();
    const { customer, created } = await upsertVisitCustomer(repo, parsed.data, session.email);
    return NextResponse.json(
      { customer, created, repositoryMode: repo.mode },
      { status: created ? 201 : 200 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save customer';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}

export async function PUT(req: NextRequest) {
  return POST(req);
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
    const parsed = permanentDeleteCustomerSchema.safeParse(body);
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
    const result = await deleteVisitCustomerPermanently(
      repo,
      parsed.data.id,
      parsed.data.idempotencyKey
    );

    return NextResponse.json({
      ...result,
      repositoryMode: repo.mode,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to delete customer permanently';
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
