import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { getLivePartnershipAdapters } from '@/lib/partnership/adaptersProvider';
import { buildPartnershipStatementData } from '@/lib/partnership/partnershipStore';
import type {
  PartnershipDateRangePreset,
  PartnershipReportType,
  PartnershipScope,
} from '@/lib/partnership/types';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import { FirestoreUnavailableError } from '@/lib/visit-chittorgarh/repositoryProvider';

const VALID_REPORT_TYPES = new Set<PartnershipReportType>([
  'MONTHLY',
  'FINANCIAL_YEAR',
  'CUSTOM_RANGE',
  'PROJECT_WISE',
  'PAYMENT_HISTORY',
  'PENDING_CONTRIBUTION',
  'CONSOLIDATED_GROUP',
]);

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
    const reportType = (searchParams.get('reportType') || 'PROJECT_WISE') as PartnershipReportType;
    if (!VALID_REPORT_TYPES.has(reportType)) {
      return NextResponse.json({ error: 'Unsupported reportType parameter.' }, { status: 400 });
    }

    const scopeParam = (searchParams.get('scope') || 'visit_chittorgarh') as PartnershipScope;
    const scope: PartnershipScope =
      scopeParam === 'chittortech' || scopeParam === 'consolidated'
        ? scopeParam
        : 'visit_chittorgarh';
    const rangePreset = (searchParams.get('rangePreset') || 'ALL_TIME') as PartnershipDateRangePreset;
    const fromDate = searchParams.get('from') || '';
    const toDate = searchParams.get('to') || '';
    const financialYear = searchParams.get('fy') || '';
    const monthStr = searchParams.get('month') || '';
    const includeTest = searchParams.get('includeTest') === 'true';

    const adapters = getLivePartnershipAdapters();
    const statement = await buildPartnershipStatementData(adapters, {
      reportType,
      scope,
      rangePreset,
      fromDate,
      toDate,
      financialYear,
      monthStr,
      includeTest,
      generatedBy: session.email,
    });

    return NextResponse.json(statement);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to build statement data';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}

