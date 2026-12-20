import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import {
  getBusinessExpenseSummary,
  listBusinessExpenses,
} from '@/lib/business-expenses/expenseStore';
import type { ExpenseBusinessId } from '@/lib/business-expenses/types';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';

function parseBusinessId(value: unknown): ExpenseBusinessId | null {
  if (value === 'chittortech' || value === 'visit_chittorgarh') return value;
  return null;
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
    const businessId = parseBusinessId(searchParams.get('businessId')) || 'visit_chittorgarh';
    const summaryOnly = searchParams.get('summary') === 'true';

    if (summaryOnly) {
      const summary = await getBusinessExpenseSummary(businessId);
      return NextResponse.json({ summary });
    }

    const [entries, summary] = await Promise.all([
      listBusinessExpenses(businessId),
      getBusinessExpenseSummary(businessId),
    ]);
    return NextResponse.json({ entries, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load business expenses';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST() {
  return NextResponse.json(
    { error: 'Direct expense creation is disabled. Record purchases via Domain Renewals or Email Renewals.' },
    { status: 405 }
  );
}

export async function DELETE() {
  return NextResponse.json(
    { error: 'Direct expense deletion is disabled. Delete or update via Domain Renewals or Email Renewals.' },
    { status: 405 }
  );
}
