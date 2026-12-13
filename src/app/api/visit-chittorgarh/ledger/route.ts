import { NextRequest, NextResponse } from 'next/server';
import { getAuthenticatedSessionFromRequest } from '@/lib/auth/security';
import { checkVisitApiRateLimit } from '@/lib/visit-chittorgarh/rateLimit';
import type { VisitSubcollectionName } from '@/lib/visit-chittorgarh/repository';
import {
  FirestoreUnavailableError,
  getVisitChittorgarhRepository,
} from '@/lib/visit-chittorgarh/repositoryProvider';

const ALLOWED_PAGINATED_REGISTERS = new Set<VisitSubcollectionName>([
  'stays',
  'visitor_groups',
  'payments',
  'receipts',
  'supplier_payments',
  'expenses',
  'contributions',
  'signature_records',
  'audit_logs',
]);

function parsePageSize(raw: string | null): 10 | 25 | 50 {
  const n = Number(raw);
  if (n === 10 || n === 50) return n;
  return 25;
}

/**
 * Unified server-side cursor-paginated endpoint for Visit Chittorgarh registers
 * (stays, payments, supplier_payments, expenses, contributions, signature_records, audit_logs, visitor_groups).
 */
export async function GET(req: NextRequest) {
  const session = getAuthenticatedSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const rate = checkVisitApiRateLimit(session.email);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many requests. Please slow down.' },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSeconds || 30) } }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const register = (searchParams.get('register') || '') as VisitSubcollectionName;
    if (!ALLOWED_PAGINATED_REGISTERS.has(register)) {
      return NextResponse.json({ error: 'Unsupported register parameter.' }, { status: 400 });
    }

    const pageSize = parsePageSize(searchParams.get('pageSize'));
    const cursor = searchParams.get('cursor');
    const includeTest = searchParams.get('includeTest') === 'true';
    const invoiceId = (searchParams.get('invoiceId') || '').trim();
    const customerId = (searchParams.get('customerId') || '').trim();

    const repo = getVisitChittorgarhRepository();
    const hasFilter = Boolean(invoiceId || customerId);

    const page = await repo.queryPage({
      subcollection: register,
      pageSize,
      cursor,
      includeTest,
      filterFn: hasFilter
        ? (doc) => {
            const r = doc as unknown as { invoiceId?: string; sourceInvoiceId?: string; customerId?: string };
            if (invoiceId && r.invoiceId !== invoiceId && r.sourceInvoiceId !== invoiceId) {
              return false;
            }
            if (customerId && r.customerId !== customerId) {
              return false;
            }
            return true;
          }
        : undefined,
    });

    const totalCount = hasFilter
      ? page.items.length
      : await repo.countSubcollection(register, includeTest);

    return NextResponse.json({
      register,
      items: page.items,
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
      pageSize: page.pageSize,
      totalCount,
      scannedReads: page.scannedReads,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load register records';
    return NextResponse.json(
      { error: message },
      { status: err instanceof FirestoreUnavailableError ? 503 : 500 }
    );
  }
}

