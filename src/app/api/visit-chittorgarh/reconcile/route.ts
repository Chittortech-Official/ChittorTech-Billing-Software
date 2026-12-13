import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import { reconcileVisitInvoicesFinancials } from '@/lib/visit-chittorgarh/reconciliationService';
import {
  FirestoreUnavailableError,
  getVisitChittorgarhRepository,
} from '@/lib/visit-chittorgarh/repositoryProvider';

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
    const invoiceId = searchParams.get('invoiceId') || undefined;
    const includeTest = searchParams.get('includeTest') === 'true';

    const repo = getVisitChittorgarhRepository();
    const preview = await reconcileVisitInvoicesFinancials(repo, {
      invoiceId,
      dryRun: true,
      includeTest,
      actorEmail: session.email,
    });

    return NextResponse.json(preview);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to inspect reconciliation diffs';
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
    const body = (await req.json().catch(() => ({}))) as {
      invoiceId?: string;
      includeTest?: boolean;
    };

    const repo = getVisitChittorgarhRepository();
    const result = await reconcileVisitInvoicesFinancials(repo, {
      invoiceId: body.invoiceId,
      dryRun: false,
      includeTest: Boolean(body.includeTest),
      actorEmail: session.email,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to reconcile invoice financials';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}

