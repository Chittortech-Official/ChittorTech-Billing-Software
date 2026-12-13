import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { getLivePartnershipAdapters } from '@/lib/partnership/adaptersProvider';
import { queryPartnershipAuditPage } from '@/lib/partnership/partnershipStore';
import type { PartnershipScope } from '@/lib/partnership/types';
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
    const searchQuery = searchParams.get('q') || '';
    const includeTest = searchParams.get('includeTest') === 'true';

    const adapters = getLivePartnershipAdapters();
    const page = await queryPartnershipAuditPage(adapters, {
      scope,
      pageSize,
      cursor,
      searchQuery,
      includeTest,
    });

    return NextResponse.json({
      items: page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      pageSize: page.pageSize,
      scannedReads: page.scannedReads,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load partnership audit history';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}

