import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { getLivePartnershipAdapters } from '@/lib/partnership/adaptersProvider';
import { getPartnershipSummary } from '@/lib/partnership/partnershipStore';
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
    const adapters = getLivePartnershipAdapters();
    const [summary, consolidated] = await Promise.all([
      getVisitChittorgarhSummary(repo, { includeTest, bypassCache }),
      getPartnershipSummary(adapters, {
        scope: 'consolidated',
        rangePreset: 'ALL_TIME',
        includeTest,
        bypassCache,
      }),
    ]);

    const miscTotals = consolidated.byBusiness.miscellaneous;
    const miscNetIncome = miscTotals?.totalNetProfit ?? 0;
    const miscCount = miscTotals?.miscellaneousCount ?? 0;

    return NextResponse.json(
      {
        ...summary,
        consolidated: {
          miscellaneousCount: miscCount,
          miscellaneousNetIncome: miscNetIncome,
          consolidatedReceipts:
            summary.totalAmountReceived + (miscTotals?.totalMiscellaneousIncome ?? miscNetIncome),
          netBusinessProfit: consolidated.totals.totalNetProfit,
          sawariyaJiContribution: consolidated.totals.totalSawariyaJiContribution,
          contributionPaid: consolidated.totals.totalContributionPaid,
          pendingContribution: consolidated.totals.totalPendingContribution,
          remainingBusinessProfit: consolidated.totals.remainingBusinessProfit,
        },
      },
      {
        headers: { 'Cache-Control': 'no-store, max-age=0' },
      }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load Visit Chittorgarh summary';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}
