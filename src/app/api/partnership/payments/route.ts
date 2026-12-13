import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { getLivePartnershipAdapters } from '@/lib/partnership/adaptersProvider';
import {
  applyPartnershipAdjustmentAction,
  queryPartnershipPaymentsPage,
  recordPartnershipContributionPayment,
} from '@/lib/partnership/partnershipStore';
import type { PartnershipDateRangePreset, PartnershipScope } from '@/lib/partnership/types';
import {
  partnershipAdjustmentActionSchema,
  partnershipPaymentSaveSchema,
} from '@/lib/partnership/validation';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import { FirestoreUnavailableError } from '@/lib/visit-chittorgarh/repositoryProvider';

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
    const scopeParam = (searchParams.get('scope') || 'visit_chittorgarh') as PartnershipScope;
    const scope: PartnershipScope =
      scopeParam === 'chittortech' || scopeParam === 'consolidated'
        ? scopeParam
        : 'visit_chittorgarh';
    const pageSize = parsePageSize(searchParams.get('pageSize'));
    const cursor = searchParams.get('cursor');
    const contributionId = searchParams.get('contributionId') || '';
    const searchQuery = searchParams.get('q') || '';
    const rangePreset = (searchParams.get('rangePreset') || 'ALL_TIME') as PartnershipDateRangePreset;
    const fromDate = searchParams.get('from') || '';
    const toDate = searchParams.get('to') || '';
    const includeTest = searchParams.get('includeTest') === 'true';

    const adapters = getLivePartnershipAdapters();
    const page = await queryPartnershipPaymentsPage(adapters, {
      scope,
      pageSize,
      cursor,
      contributionId,
      searchQuery,
      rangePreset,
      fromDate,
      toDate,
      includeTest,
    });

    return NextResponse.json({
      items: page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      pageSize: page.pageSize,
      totalCount: page.totalCount,
      scannedReads: page.scannedReads,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load contribution payments';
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
    const parsed = partnershipPaymentSaveSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid contribution payment payload' },
        { status: 400 }
      );
    }

    const adapters = getLivePartnershipAdapters();
    const res = await recordPartnershipContributionPayment(adapters, parsed.data, session.email);
    return NextResponse.json(res, { status: res.deduplicated ? 200 : 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to save contribution payment';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 400 }
    );
  }
}

export async function PATCH(req: NextRequest) {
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
    const parsed = partnershipAdjustmentActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid adjustment request' },
        { status: 400 }
      );
    }

    const adapters = getLivePartnershipAdapters();
    const res = await applyPartnershipAdjustmentAction(adapters, parsed.data, session.email);
    return NextResponse.json(res);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to apply contribution adjustment';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 400 }
    );
  }
}

