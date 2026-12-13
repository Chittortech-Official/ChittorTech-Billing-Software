import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { getLivePartnershipAdapters } from '@/lib/partnership/adaptersProvider';
import { getPartnershipSummary } from '@/lib/partnership/partnershipStore';
import type { PartnershipDateRangePreset, PartnershipScope } from '@/lib/partnership/types';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import { FirestoreUnavailableError } from '@/lib/visit-chittorgarh/repositoryProvider';

export async function GET(req: NextRequest) {
  const session = getAuthenticatedSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rate = checkVisitApiRateLimit(session.email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Rate limit exceeded' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds || 30) } }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const scopeParam = (searchParams.get('scope') || 'visit_chittorgarh') as PartnershipScope;
    const scope: PartnershipScope =
      scopeParam === 'chittortech' || scopeParam === 'consolidated'
        ? scopeParam
        : 'visit_chittorgarh';
    const rangePreset = (searchParams.get('rangePreset') || 'ALL_TIME') as PartnershipDateRangePreset;
    const fromDate = searchParams.get('from') || '';
    const toDate = searchParams.get('to') || '';
    const includeTest = searchParams.get('includeTest') === 'true';
    const bypassCache = searchParams.get('refresh') === 'true';

    const adapters = getLivePartnershipAdapters();
    const summary = await getPartnershipSummary(adapters, {
      scope,
      rangePreset,
      fromDate,
      toDate,
      includeTest,
      bypassCache,
    });

    return NextResponse.json(summary, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load partnership summary';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}

