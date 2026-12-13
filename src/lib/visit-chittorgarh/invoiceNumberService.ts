import { getIndianFinancialYear } from '../billing/gstEngine.ts';
import type { VisitChittorgarhRepository, VisitRepositoryTransaction } from './repository.ts';
import { VISIT_CHITTORGARH_BRAND } from './serviceCatalog.ts';
import type { VisitChittorgarhCounter } from './types.ts';

export function buildCounterDocId(financialYear: string, isTest = false): string {
  return isTest
    ? `counter_invoice_test_${financialYear}`
    : `counter_invoice_${financialYear}`;
}

export function formatVisitInvoiceNumber(
  financialYear: string,
  seq: number,
  isTest = false
): string {
  const prefix = isTest ? `${VISIT_CHITTORGARH_BRAND.invoicePrefix}-TEST` : VISIT_CHITTORGARH_BRAND.invoicePrefix;
  return `${prefix}/${financialYear}/${String(seq).padStart(3, '0')}`;
}

/**
 * Preview next sequential invoice number without incrementing the Firestore counter.
 */
export async function getSuggestedVisitInvoiceNumber(
  repo: VisitChittorgarhRepository,
  issueDate?: string,
  isTest = false
): Promise<{ invoiceNumber: string; financialYear: string; nextSeq: number }> {
  const financialYear = getIndianFinancialYear(issueDate);
  const counterId = buildCounterDocId(financialYear, isTest);
  const counter = await repo.getDoc<VisitChittorgarhCounter>(counterId, 'counters');
  const nextSeq = (counter?.lastSeq || 0) + 1;
  return {
    invoiceNumber: formatVisitInvoiceNumber(financialYear, nextSeq, isTest),
    financialYear,
    nextSeq,
  };
}

/**
 * Atomically reserves the next sequential invoice number inside a Firestore transaction.
 * Isolated test runs use `counter_invoice_test_<fy>` so genuine production counters are never consumed.
 */
export async function reserveNextVisitInvoiceNumberInTx(
  tx: VisitRepositoryTransaction,
  issueDate?: string,
  isTest = false
): Promise<{ invoiceNumber: string; financialYear: string; seq: number; counterId: string }> {
  const financialYear = getIndianFinancialYear(issueDate);
  const counterId = buildCounterDocId(financialYear, isTest);
  const existing = await tx.getDoc<VisitChittorgarhCounter>(counterId, 'counters');
  const nextSeq = (existing?.lastSeq || 0) + 1;
  const now = new Date().toISOString();

  const updatedCounter: VisitChittorgarhCounter = {
    id: counterId,
    docType: 'counter',
    businessId: 'visit_chittorgarh',
    financialYear,
    lastSeq: nextSeq,
    isTest,
    updatedAt: now,
  };
  await tx.setDoc(updatedCounter);

  return {
    invoiceNumber: formatVisitInvoiceNumber(financialYear, nextSeq, isTest),
    financialYear,
    seq: nextSeq,
    counterId,
  };
}
