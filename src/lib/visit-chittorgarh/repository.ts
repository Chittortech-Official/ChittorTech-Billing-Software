import type {
  VisitChittorgarhAuditEntry,
  VisitChittorgarhContributionDoc,
  VisitChittorgarhContributionPaymentDoc,
  VisitChittorgarhCounter,
  VisitChittorgarhCustomer,
  VisitChittorgarhDashboardSummaryDoc,
  VisitChittorgarhExpenseDoc,
  VisitChittorgarhInvoice,
  VisitChittorgarhPartnershipSummaryDoc,
  VisitChittorgarhPaymentDoc,
  VisitChittorgarhReceiptDoc,
  VisitChittorgarhSettingsDoc,
  VisitChittorgarhSignatureRecordDoc,
  VisitChittorgarhStayDoc,
  VisitChittorgarhSupplierPaymentDoc,
  VisitChittorgarhVisitorGroupDoc,
} from './types.ts';

export const VISIT_CHITTORGARH_COLLECTION = 'visit_chittorgarh_billing';
export const VISIT_WORKSPACE_DOC_ID = 'workspace';

export type VisitSubcollectionName =
  | 'customers'
  | 'visitor_groups'
  | 'stays'
  | 'invoices'
  | 'payments'
  | 'receipts'
  | 'supplier_payments'
  | 'expenses'
  | 'contributions'
  | 'contribution_payments'
  | 'signature_records'
  | 'counters'
  | 'settings'
  | 'audit_logs';

export type VisitChittorgarhDoc =
  | VisitChittorgarhCustomer
  | VisitChittorgarhVisitorGroupDoc
  | VisitChittorgarhStayDoc
  | VisitChittorgarhInvoice
  | VisitChittorgarhPaymentDoc
  | VisitChittorgarhSupplierPaymentDoc
  | VisitChittorgarhExpenseDoc
  | VisitChittorgarhReceiptDoc
  | VisitChittorgarhContributionDoc
  | VisitChittorgarhContributionPaymentDoc
  | VisitChittorgarhSignatureRecordDoc
  | VisitChittorgarhCounter
  | VisitChittorgarhSettingsDoc
  | VisitChittorgarhDashboardSummaryDoc
  | VisitChittorgarhPartnershipSummaryDoc
  | VisitChittorgarhAuditEntry;

export type VisitDocType = VisitChittorgarhDoc['docType'];

export const SUBCOLLECTION_BY_DOC_TYPE: Record<VisitDocType, VisitSubcollectionName> = {
  customer: 'customers',
  visitor_group: 'visitor_groups',
  stay: 'stays',
  invoice: 'invoices',
  payment: 'payments',
  receipt: 'receipts',
  supplier_payment: 'supplier_payments',
  expense: 'expenses',
  contribution: 'contributions',
  contribution_payment: 'contribution_payments',
  signature_record: 'signature_records',
  counter: 'counters',
  settings: 'settings',
  dashboard_summary: 'settings',
  partnership_summary: 'settings',
  audit: 'audit_logs',
};

export interface CursorTokenPayload {
  s: string;
  id: string;
}

export function encodeCursorToken(sortValue: string, id: string): string {
  const json = JSON.stringify({ s: sortValue, id });
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(json, 'utf8').toString('base64url');
  }
  return btoa(json);
}

export function decodeCursorToken(token?: string | null): CursorTokenPayload | null {
  if (!token || typeof token !== 'string') return null;
  try {
    const raw =
      typeof Buffer !== 'undefined'
        ? Buffer.from(token, 'base64url').toString('utf8')
        : atob(token);
    const parsed = JSON.parse(raw) as Partial<CursorTokenPayload>;
    if (typeof parsed.s === 'string' && typeof parsed.id === 'string' && parsed.id.length > 0) {
      return { s: parsed.s, id: parsed.id };
    }
    return null;
  } catch {
    return null;
  }
}

export interface CursorPageRequest<T extends VisitChittorgarhDoc = VisitChittorgarhDoc> {
  subcollection: VisitSubcollectionName;
  pageSize?: number;
  cursor?: string | null;
  sortField?: 'createdAt' | 'updatedAt';
  includeTest?: boolean;
  filterFn?: (doc: T) => boolean;
}

export interface CursorPageResult<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
  pageSize: number;
  scannedReads: number;
}

export interface VisitRepositoryTransaction {
  getDoc<T extends VisitChittorgarhDoc>(
    id: string,
    subcollection?: VisitSubcollectionName
  ): Promise<T | null>;
  listByDocType<T extends VisitChittorgarhDoc>(
    docType: T['docType'],
    limitCount?: number
  ): Promise<T[]>;
  setDoc<T extends VisitChittorgarhDoc>(doc: T): Promise<void>;
  deleteDoc(id: string, subcollection: VisitSubcollectionName): Promise<void>;
}

export type VisitRepositoryMode = 'firestore-live' | 'firestore-emulator';

export interface VisitChittorgarhRepository {
  readonly mode: VisitRepositoryMode;
  readonly isLiveFirestore: boolean;
  pingConnection(): Promise<boolean>;
  getDoc<T extends VisitChittorgarhDoc>(
    id: string,
    subcollection?: VisitSubcollectionName
  ): Promise<T | null>;
  listByDocType<T extends VisitChittorgarhDoc>(
    docType: T['docType'],
    limitCount?: number
  ): Promise<T[]>;
  findByField<T extends VisitChittorgarhDoc>(
    docType: T['docType'],
    field: string,
    value: unknown,
    limitCount?: number
  ): Promise<T[]>;
  findInSubcollection<T extends VisitChittorgarhDoc>(
    subcollection: VisitSubcollectionName,
    field: string,
    value: unknown,
    limitCount?: number
  ): Promise<T[]>;
  listSubcollectionIds(
    subcollection: VisitSubcollectionName,
    limitCount?: number
  ): Promise<string[]>;
  deleteDocumentsBatch(
    targets: Array<{ subcollection: VisitSubcollectionName; id: string }>
  ): Promise<number>;
  queryPage<T extends VisitChittorgarhDoc>(
    req: CursorPageRequest<T>
  ): Promise<CursorPageResult<T>>;
  countSubcollection(subcollection: VisitSubcollectionName, includeTest?: boolean): Promise<number>;
  runTransaction<R>(fn: (tx: VisitRepositoryTransaction) => Promise<R>): Promise<R>;
}
