import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import {
  deleteBusinessDomain,
  deleteDomainRenewalHistoryItem,
  getBusinessExpenseSummary,
  listBusinessDomains,
  recordDomainRenewal,
  saveBusinessDomain,
  updateDomainRenewalHistoryItem,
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
    const domains = await listBusinessDomains(businessId);
    return NextResponse.json({ domains });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load domains';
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
    if (!body?.domainName || !String(body.domainName).trim()) {
      return NextResponse.json({ error: 'Domain name is required' }, { status: 400 });
    }

    const domain = await saveBusinessDomain({
      id: body.id ? String(body.id) : undefined,
      businessId,
      domainName: String(body.domainName).trim(),
      registrar: String(body.registrar || '').trim(),
      accountEmail: String(body.accountEmail || '').trim(),
      registrationDate: String(body.registrationDate || new Date().toISOString().slice(0, 10)),
      expirationDate: String(body.expirationDate || ''),
      registrationPeriod: String(body.registrationPeriod || '1 Year'),
      originalPurchaseAmount: Number(body.originalPurchaseAmount ?? body.purchaseAmount) || 0,
      renewalAmount: Number(body.renewalAmount) || 0,
      paymentMethod: body.paymentMethod || 'UPI',
      paymentDate: String(body.paymentDate || body.registrationDate || new Date().toISOString().slice(0, 10)),
      autoRenew: Boolean(body.autoRenew),
      status: body.status === 'EXPIRED' || body.status === 'CANCELLED' ? body.status : 'ACTIVE',
      idempotencyKey: body.idempotencyKey ? String(body.idempotencyKey) : undefined,
    });

    const summary = await getBusinessExpenseSummary(businessId);
    return NextResponse.json({ domain, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to save domain';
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
    if (!businessId || !body?.domainId) {
      return NextResponse.json({ error: 'domainId and valid businessId are required' }, { status: 400 });
    }

    if (body.action === 'edit_renewal' && body.historyId) {
      const renewalAmount = Number(body.renewalAmount ?? body.amount);
      if (!Number.isFinite(renewalAmount) || renewalAmount < 0) {
        return NextResponse.json({ error: 'Valid non-negative renewal amount is required' }, { status: 400 });
      }
      const domain = await updateDomainRenewalHistoryItem({
        domainId: String(body.domainId),
        historyId: String(body.historyId),
        renewalAmount,
        paymentMethod: body.paymentMethod || 'UPI',
        paymentDate: String(body.paymentDate || new Date().toISOString().slice(0, 10)),
        expirationDate: String(body.expirationDate || ''),
        notes: body.notes !== undefined ? String(body.notes).trim() : undefined,
      });
      const summary = await getBusinessExpenseSummary(businessId);
      return NextResponse.json({ domain, summary });
    }

    if (body.action === 'delete_renewal' && body.historyId) {
      const domain = await deleteDomainRenewalHistoryItem({
        domainId: String(body.domainId),
        historyId: String(body.historyId),
      });
      const summary = await getBusinessExpenseSummary(businessId);
      return NextResponse.json({ domain, summary });
    }

    const renewalAmount = Number(body.renewalAmount ?? body.amount);
    if (!Number.isFinite(renewalAmount) || renewalAmount < 0) {
      return NextResponse.json({ error: 'Valid non-negative renewal amount is required' }, { status: 400 });
    }

    const domain = await recordDomainRenewal({
      domainId: String(body.domainId),
      businessId,
      renewalAmount,
      paymentMethod: body.paymentMethod || 'UPI',
      paymentDate: String(body.paymentDate || body.renewalDate || new Date().toISOString().slice(0, 10)),
      newExpirationDate: String(body.newExpirationDate || ''),
      notes: body.notes ? String(body.notes).trim() : '',
    });

    const summary = await getBusinessExpenseSummary(businessId);
    return NextResponse.json({ domain, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to record domain renewal';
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

    await deleteBusinessDomain(id, businessId);
    const summary = await getBusinessExpenseSummary(businessId);
    return NextResponse.json({ deleted: true, summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to delete domain';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
