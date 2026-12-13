import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import {
  findVisitCustomersByNormalizedPhone,
  queryVisitCustomersPage,
  upsertVisitCustomer,
} from '@/lib/visit-chittorgarh/customerStore';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import {
  FirestoreUnavailableError,
  getVisitChittorgarhRepository,
} from '@/lib/visit-chittorgarh/repositoryProvider';
import { visitCustomerSchema } from '@/lib/visit-chittorgarh/validation';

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

    const repo = getVisitChittorgarhRepository();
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
