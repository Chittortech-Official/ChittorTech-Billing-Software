import { generateSecureId } from '../mail/mailer.ts';
import type {
  CursorPageResult,
  VisitChittorgarhRepository,
  VisitRepositoryTransaction,
} from './repository.ts';
import { applyCustomerDeltaInTx, invalidateVisitSummaryCache } from './summaryService.ts';
import type { VisitChittorgarhAuditEntry, VisitChittorgarhCustomer } from './types.ts';
import { normalizePhoneDigits } from './validation.ts';

export interface UpsertVisitCustomerInput {
  id?: string;
  fullName: string;
  country: string;
  countryCode: string;
  dialCode: string;
  mobileNumber: string;
  email?: string;
  city?: string;
  stateProvince?: string;
  address?: string;
  isTest?: boolean;
  testRunId?: string;
}

export async function queryVisitCustomersPage(
  repo: VisitChittorgarhRepository,
  options?: {
    searchQuery?: string;
    pageSize?: number;
    cursor?: string | null;
    includeTest?: boolean;
  }
): Promise<CursorPageResult<VisitChittorgarhCustomer> & { totalCount: number }> {
  const q = (options?.searchQuery || '').trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const includeTest = options?.includeTest ?? false;

  const page = await repo.queryPage<VisitChittorgarhCustomer>({
    subcollection: 'customers',
    pageSize: options?.pageSize || 25,
    cursor: options?.cursor,
    sortField: 'createdAt',
    includeTest,
    filterFn: q
      ? (c) => {
          const matchesText =
            c.fullName.toLowerCase().includes(q) ||
            c.city.toLowerCase().includes(q) ||
            c.country.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q) ||
            c.mobileNumber.toLowerCase().includes(q);
          const matchesPhone = qDigits.length >= 3 && c.normalizedPhone.includes(qDigits);
          return matchesText || matchesPhone;
        }
      : undefined,
  });

  const totalCount = q
    ? page.items.length
    : await repo.countSubcollection('customers', includeTest);

  return { ...page, totalCount };
}

export async function listVisitCustomers(
  repo: VisitChittorgarhRepository,
  searchQuery?: string,
  options?: { limit?: number; includeTest?: boolean }
): Promise<VisitChittorgarhCustomer[]> {
  const res = await queryVisitCustomersPage(repo, {
    searchQuery,
    pageSize: options?.limit ?? 25,
    includeTest: options?.includeTest ?? false,
  });
  return res.items;
}

export async function findVisitCustomersByNormalizedPhone(
  repo: VisitChittorgarhRepository,
  mobileNumber: string,
  dialCode = '+91',
  includeTest = false
): Promise<VisitChittorgarhCustomer[]> {
  const normalized = normalizePhoneDigits(mobileNumber, dialCode);
  if (!normalized) return [];
  const matches = await repo.findByField<VisitChittorgarhCustomer>(
    'customer',
    'normalizedPhone',
    normalized
  );
  return includeTest ? matches : matches.filter((c) => !c.isTest);
}

/**
 * Resolves an existing customer inside a transaction or creates `customer_<id>` inside `customers/` subcollection.
 */
export async function resolveOrCreateCustomerInTx(
  tx: VisitRepositoryTransaction,
  input: UpsertVisitCustomerInput,
  actorEmail: string,
  visitDate?: string
): Promise<{ customer: VisitChittorgarhCustomer; created: boolean }> {
  const now = new Date().toISOString();
  const normalizedPhone = normalizePhoneDigits(input.mobileNumber, input.dialCode);

  if (input.id) {
    const existing = await tx.getDoc<VisitChittorgarhCustomer>(input.id, 'customers');
    if (existing && existing.docType === 'customer') {
      const updated: VisitChittorgarhCustomer = {
        ...existing,
        fullName: input.fullName.trim(),
        country: input.country.trim(),
        countryCode: input.countryCode.trim(),
        dialCode: input.dialCode.trim(),
        mobileNumber: input.mobileNumber.trim(),
        normalizedPhone,
        email: (input.email || '').trim(),
        city: (input.city || '').trim(),
        stateProvince: (input.stateProvince || '').trim(),
        address: (input.address || '').trim(),
        lastVisitDate: visitDate || existing.lastVisitDate,
        updatedAt: now,
      };
      await tx.setDoc(updated);
      return { customer: updated, created: false };
    }
  }

  const customerId = generateSecureId('customer');
  const createdCustomer: VisitChittorgarhCustomer = {
    id: customerId,
    customerId,
    docType: 'customer',
    businessId: 'visit_chittorgarh',
    fullName: input.fullName.trim(),
    country: input.country.trim() || 'India',
    countryCode: input.countryCode.trim() || 'IN',
    dialCode: input.dialCode.trim() || '+91',
    mobileNumber: input.mobileNumber.trim(),
    normalizedPhone,
    email: (input.email || '').trim(),
    city: (input.city || '').trim(),
    stateProvince: (input.stateProvince || '').trim(),
    address: (input.address || '').trim(),
    totalVisits: 0,
    lastVisitDate: visitDate || undefined,
    isTest: Boolean(input.isTest),
    testRunId: input.testRunId,
    schemaVersion: 2,
    createdAt: now,
    updatedAt: now,
  };
  await tx.setDoc(createdCustomer);

  const auditEntry: VisitChittorgarhAuditEntry = {
    id: generateSecureId('audit'),
    docType: 'audit',
    businessId: 'visit_chittorgarh',
    action: 'CUSTOMER_CREATED',
    entityType: 'customer',
    entityId: customerId,
    summary: `Created customer ${createdCustomer.fullName} (${createdCustomer.dialCode} ${createdCustomer.mobileNumber})`,
    actorEmail,
    isTest: Boolean(input.isTest),
    testRunId: input.testRunId,
    createdAt: now,
  };
  await tx.setDoc(auditEntry);

  return { customer: createdCustomer, created: true };
}

export async function upsertVisitCustomer(
  repo: VisitChittorgarhRepository,
  input: UpsertVisitCustomerInput,
  actorEmail: string
): Promise<{ customer: VisitChittorgarhCustomer; created: boolean }> {
  const res = await repo.runTransaction(async (tx) => {
    const out = await resolveOrCreateCustomerInTx(tx, input, actorEmail);
    if (out.created) {
      await applyCustomerDeltaInTx(tx, Boolean(input.isTest), 1);
    } else {
      const audit: VisitChittorgarhAuditEntry = {
        id: generateSecureId('audit'),
        docType: 'audit',
        businessId: 'visit_chittorgarh',
        action: 'CUSTOMER_UPDATED',
        entityType: 'customer',
        entityId: out.customer.id,
        summary: `Updated customer profile ${out.customer.fullName}`,
        actorEmail,
        isTest: Boolean(out.customer.isTest),
        testRunId: out.customer.testRunId,
        createdAt: new Date().toISOString(),
      };
      await tx.setDoc(audit);
    }
    return out;
  });

  invalidateVisitSummaryCache();
  return res;
}
