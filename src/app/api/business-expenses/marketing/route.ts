import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import {
  deleteBusinessMarketingExpense,
  getBusinessExpenseSummary,
  listBusinessMarketingExpenses,
  saveBusinessMarketingExpense,
} from '@/lib/business-expenses/expenseStore';
import type { ExpenseBusinessId } from '@/lib/business-expenses/types';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';

function parseBusinessId(value: unknown): ExpenseBusinessId {
  return value === 'chittortech' ? 'chittortech' : 'visit_chittorgarh';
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
    const marketingExpenses = await listBusinessMarketingExpenses();
    return NextResponse.json({ marketingExpenses });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load marketing expenses';
    return NextResponse.json({ error: message }, { status: 500 });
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
    const businessId = parseBusinessId(body?.businessId);
    if (!body?.campaignName || !String(body.campaignName).trim()) {
      return NextResponse.json({ error: 'Campaign Name is required' }, { status: 400 });
    }
    if (!body?.accountEmail || !String(body.accountEmail).trim()) {
      return NextResponse.json({ error: 'Google Ads Account Email is required' }, { status: 400 });
    }
    const amountPaid = Number(body.amountPaid);
    if (!Number.isFinite(amountPaid) || amountPaid < 0) {
      return NextResponse.json({ error: 'Valid non-negative Amount Paid is required' }, { status: 400 });
    }

    const result = await saveBusinessMarketingExpense({
      id: body.id ? String(body.id) : undefined,
      businessId,
      campaignName: String(body.campaignName).trim(),
      accountEmail: String(body.accountEmail).trim(),
      paymentDate: String(body.paymentDate || new Date().toISOString().slice(0, 10)),
      amountPaid,
      paymentMethod: body.paymentMethod || 'UPI',
      transactionReference: body.transactionReference ? String(body.transactionReference).trim() : '',
      notes: body.notes ? String(body.notes).trim() : '',
      idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
    });

    const summary = await getBusinessExpenseSummary(businessId);
    return NextResponse.json({ marketingExpense: result.marketingExpense, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to save marketing expense';
    return NextResponse.json({ error: message }, { status: 500 });
  }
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
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    const businessId = parseBusinessId(searchParams.get('businessId'));
    if (!id) {
      return NextResponse.json({ error: 'id is required' }, { status: 400 });
    }

    await deleteBusinessMarketingExpense(id);
    const summary = await getBusinessExpenseSummary(businessId);
    return NextResponse.json({ deleted: true, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete marketing expense';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

