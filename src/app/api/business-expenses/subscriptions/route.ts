import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import {
  deleteBusinessSubscription,
  deleteSubscriptionRenewalHistoryItem,
  getBusinessExpenseSummary,
  listBusinessSubscriptions,
  recordSubscriptionRenewal,
  saveBusinessSubscription,
  updateSubscriptionRenewalHistoryItem,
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
    const subscriptions = await listBusinessSubscriptions(businessId);
    return NextResponse.json({ subscriptions });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load subscriptions';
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
    if (!businessId) {
      return NextResponse.json({ error: 'Valid businessId is required' }, { status: 400 });
    }
    if (!body?.serviceName || !String(body.serviceName).trim()) {
      return NextResponse.json({ error: 'Subscription service name is required' }, { status: 400 });
    }

    const cycle =
      body.billingCycle === 'QUARTERLY' || body.billingCycle === 'ANNUAL'
        ? body.billingCycle
        : 'MONTHLY';
    const purchaseAmount = Number(body.purchaseAmount ?? body.amount) || 0;

    const subscription = await saveBusinessSubscription({
      id: body.id ? String(body.id) : undefined,
      businessId,
      serviceName: String(body.serviceName).trim(),
      provider: String(body.provider || '').trim(),
      accountEmail: String(body.accountEmail || '').trim(),
      businessEmail: body.businessEmail ? String(body.businessEmail).trim() : '',
      plan: String(body.plan ?? body.planName ?? '').trim(),
      purchaseDate: String(body.purchaseDate || new Date().toISOString().slice(0, 10)),
      expirationDate: String(body.expirationDate || ''),
      nextRenewalDate: String(body.nextRenewalDate || body.expirationDate || ''),
      billingCycle: cycle,
      purchaseAmount,
      renewalAmount: Number(body.renewalAmount ?? purchaseAmount) || 0,
      paymentMethod: body.paymentMethod || 'UPI',
      paymentDate: String(body.paymentDate || body.purchaseDate || new Date().toISOString().slice(0, 10)),
      autoRenew: Boolean(body.autoRenew),
      status: body.status === 'EXPIRED' || body.status === 'CANCELLED' ? body.status : 'ACTIVE',
      idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
    });

    const summary = await getBusinessExpenseSummary(businessId);
    return NextResponse.json({ subscription, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to save subscription';
    return NextResponse.json({ error: message }, { status: 500 });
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
    const businessId = parseBusinessId(body?.businessId);
    if (!businessId || !body?.subscriptionId) {
      return NextResponse.json({ error: 'subscriptionId and valid businessId are required' }, { status: 400 });
    }

    if (body.action === 'edit_renewal' && body.historyId) {
      const renewalAmount = Number(body.renewalAmount ?? body.amount);
      if (!Number.isFinite(renewalAmount) || renewalAmount < 0) {
        return NextResponse.json({ error: 'Valid non-negative renewal amount is required' }, { status: 400 });
      }
      const subscription = await updateSubscriptionRenewalHistoryItem({
        subscriptionId: String(body.subscriptionId),
        historyId: String(body.historyId),
        renewalAmount,
        paymentMethod: body.paymentMethod || 'UPI',
        paymentDate: String(body.paymentDate || new Date().toISOString().slice(0, 10)),
        expirationDate: String(body.expirationDate || ''),
        notes: body.notes !== undefined ? String(body.notes).trim() : undefined,
      });
      const summary = await getBusinessExpenseSummary(businessId);
      return NextResponse.json({ subscription, summary });
    }

    if (body.action === 'delete_renewal' && body.historyId) {
      const subscription = await deleteSubscriptionRenewalHistoryItem({
        subscriptionId: String(body.subscriptionId),
        historyId: String(body.historyId),
      });
      const summary = await getBusinessExpenseSummary(businessId);
      return NextResponse.json({ subscription, summary });
    }

    const renewalAmount = Number(body.renewalAmount ?? body.amount);
    if (!Number.isFinite(renewalAmount) || renewalAmount < 0) {
      return NextResponse.json({ error: 'Valid non-negative renewal amount is required' }, { status: 400 });
    }

    const subscription = await recordSubscriptionRenewal({
      subscriptionId: String(body.subscriptionId),
      businessId,
      renewalAmount,
      paymentMethod: body.paymentMethod || 'UPI',
      paymentDate: String(body.paymentDate || body.renewalDate || new Date().toISOString().slice(0, 10)),
      newExpirationDate: String(body.newExpirationDate || ''),
      notes: body.notes ? String(body.notes).trim() : '',
    });

    const summary = await getBusinessExpenseSummary(businessId);
    return NextResponse.json({ subscription, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to record subscription renewal';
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
    if (!id || !businessId) {
      return NextResponse.json({ error: 'id and valid businessId are required' }, { status: 400 });
    }

    await deleteBusinessSubscription(id, businessId);
    const summary = await getBusinessExpenseSummary(businessId);
    return NextResponse.json({ deleted: true, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete subscription';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
