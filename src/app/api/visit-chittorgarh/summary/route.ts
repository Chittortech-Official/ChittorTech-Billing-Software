import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import {
  FirestoreUnavailableError,
  getVisitChittorgarhRepository,
} from '@/lib/visit-chittorgarh/repositoryProvider';
import { getVisitChittorgarhSummary } from '@/lib/visit-chittorgarh/summaryService';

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
    const includeTest = searchParams.get('includeTest') === 'true';
    const bypassCache = searchParams.get('refresh') === 'true';

    const repo = getVisitChittorgarhRepository();
    const summary = await getVisitChittorgarhSummary(repo, { includeTest, bypassCache });
    return NextResponse.json(summary, {
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load Visit Chittorgarh summary';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}
