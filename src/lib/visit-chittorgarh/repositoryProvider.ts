import { FieldPath, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminDb } from '../firebase/admin.ts';
import {
  decodeCursorToken,
  encodeCursorToken,
  SUBCOLLECTION_BY_DOC_TYPE,
  VISIT_CHITTORGARH_COLLECTION,
  VISIT_WORKSPACE_DOC_ID,
  type CursorPageRequest,
  type CursorPageResult,
  type VisitChittorgarhDoc,
  type VisitChittorgarhRepository,
  type VisitRepositoryMode,
  type VisitRepositoryTransaction,
  type VisitSubcollectionName,
} from './repository.ts';

function sanitizeForFirestore<T>(val: T): T {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return val;
}

export class FirestoreUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FirestoreUnavailableError';
  }
}

const MAX_TX_RETRIES = 3;

function isRetryableFirestoreError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 10 || code === 4 || code === 'ABORTED' || code === 'DEADLINE_EXCEEDED';
}

/**
 * Hierarchical Firebase Cloud Firestore repository targeting strictly:
 * `visit_chittorgarh_billing / workspace / <subcollection> / <docId>`
 * Zero local JSON, filesystem, or runtime in-memory fallback.
 */
export class FirestoreVisitRepository implements VisitChittorgarhRepository {
  readonly mode: VisitRepositoryMode;
  readonly isLiveFirestore: boolean;
  private readonly db: Firestore;
  private workspaceInitialized = false;

  constructor(db: Firestore) {
    this.db = db;
    const isEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
    this.mode = isEmulator ? 'firestore-emulator' : 'firestore-live';
    this.isLiveFirestore = !isEmulator;
  }

  private get workspaceDoc() {
    return this.db.collection(VISIT_CHITTORGARH_COLLECTION).doc(VISIT_WORKSPACE_DOC_ID);
  }

  private subcol(name: VisitSubcollectionName) {
    return this.workspaceDoc.collection(name);
  }

  async ensureWorkspaceDoc(): Promise<void> {
    if (this.workspaceInitialized) return;
    await this.workspaceDoc.set(
      {
        id: VISIT_WORKSPACE_DOC_ID,
        businessId: 'visit_chittorgarh',
        tradeName: 'Visit Chittorgarh',
        schemaVersion: 2,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    this.workspaceInitialized = true;
  }

  async pingConnection(): Promise<boolean> {
    await this.workspaceDoc.get();
    return true;
  }

  async getDoc<T extends VisitChittorgarhDoc>(
    id: string,
    subcollection?: VisitSubcollectionName
  ): Promise<T | null> {
    if (!subcollection) {
      // Infer subcollection from ID prefix when omitted
      const inferred: VisitSubcollectionName = id.startsWith('customer_')
        ? 'customers'
        : id.startsWith('invoice_')
        ? 'invoices'
        : id.startsWith('stay_')
        ? 'stays'
        : id.startsWith('payment_')
        ? 'payments'
        : id.startsWith('receipt_')
        ? 'receipts'
        : id.startsWith('supplier_payment_')
        ? 'supplier_payments'
        : id.startsWith('expense_')
        ? 'expenses'
        : id.startsWith('contribution_')
        ? 'contributions'
        : id.startsWith('cpay_')
        ? 'contribution_payments'
        : id.startsWith('sig_')
        ? 'signature_records'
        : id.startsWith('counter_')
        ? 'counters'
        : id.startsWith('visitor_group_')
        ? 'visitor_groups'
        : id.startsWith('dashboard_summary_') || id.startsWith('partnership_summary_') || id.startsWith('workspace_settings')
        ? 'settings'
        : 'audit_logs';
      const snap = await this.subcol(inferred).doc(id).get();
      return snap.exists ? (snap.data() as T) : null;
    }

    const snap = await this.subcol(subcollection).doc(id).get();
    return snap.exists ? (snap.data() as T) : null;
  }

  async listByDocType<T extends VisitChittorgarhDoc>(
    docType: T['docType'],
    limitCount = 50
  ): Promise<T[]> {
    const colName = SUBCOLLECTION_BY_DOC_TYPE[docType];
    const snap = await this.subcol(colName)
      .orderBy('createdAt', 'desc')
      .orderBy(FieldPath.documentId(), 'desc')
      .limit(limitCount)
      .get();
    return snap.docs.map((d) => d.data() as T);
  }

  async findByField<T extends VisitChittorgarhDoc>(
    docType: T['docType'],
    field: string,
    value: unknown,
    limitCount = 50
  ): Promise<T[]> {
    const colName = SUBCOLLECTION_BY_DOC_TYPE[docType];
    const snap = await this.subcol(colName)
      .where(field, '==', value)
      .limit(limitCount)
      .get();
    return snap.docs.map((d) => d.data() as T);
  }

  /**
   * Genuine server-side cursor pagination using `orderBy(sortField, 'desc')`,
   * stable secondary ordering by document ID, and `startAfter(cursorSortVal, cursorId)`.
   * Zero whole-collection downloads and zero 200-record caps.
   */
  async queryPage<T extends VisitChittorgarhDoc>(
    req: CursorPageRequest<T>
  ): Promise<CursorPageResult<T>> {
    const pageSize = Math.min(50, Math.max(1, req.pageSize || 25));
    const sortField = req.sortField || 'createdAt';
    const includeTest = req.includeTest ?? false;
    const colRef = this.subcol(req.subcollection);

    let activeCursor = decodeCursorToken(req.cursor);
    const collected: T[] = [];
    let scannedReads = 0;
    let exhausted = false;
    let iterations = 0;
    const MAX_SCAN_ITERATIONS = 6;

    // Fetch exact cursor chunks; advance through filtered records cleanly without loading whole collection
    while (collected.length < pageSize + 1 && !exhausted && iterations < MAX_SCAN_ITERATIONS) {
      iterations += 1;
      const batchLimit = Math.min(60, Math.max(pageSize + 1, (pageSize + 1) * 2));

      let q = colRef
        .orderBy(sortField, 'desc')
        .orderBy(FieldPath.documentId(), 'desc')
        .limit(batchLimit);

      if (activeCursor) {
        q = q.startAfter(activeCursor.s, activeCursor.id);
      }

      const snap = await q.get();
      scannedReads += snap.docs.length;

      if (snap.empty) {
        exhausted = true;
        break;
      }

      for (const d of snap.docs) {
        const data = d.data() as T;
        const sortVal = String((data as unknown as Record<string, unknown>)[sortField] || '');
        activeCursor = { s: sortVal, id: d.id };

        if (!includeTest && (data as unknown as { isTest?: boolean }).isTest) {
          continue;
        }
        if (req.filterFn && !req.filterFn(data)) {
          continue;
        }

        collected.push(data);
        if (collected.length >= pageSize + 1) {
          break;
        }
      }

      if (snap.docs.length < batchLimit) {
        exhausted = true;
      }
    }

    const hasMore = collected.length > pageSize;
    const pageItems = collected.slice(0, pageSize);
    const lastItem = pageItems[pageItems.length - 1];
    const nextCursor =
      hasMore && lastItem
        ? encodeCursorToken(
            String((lastItem as unknown as Record<string, unknown>)[sortField] || ''),
            lastItem.id
          )
        : null;

    return {
      items: pageItems,
      nextCursor,
      hasMore,
      pageSize,
      scannedReads,
    };
  }

  async countSubcollection(
    subcollection: VisitSubcollectionName,
    includeTest = false
  ): Promise<number> {
    const colRef = this.subcol(subcollection);
    if (includeTest) {
      const snap = await colRef.count().get();
      return snap.data().count;
    }
    // Single equality count query for production docs
    const snap = await colRef.where('isTest', '==', false).count().get();
    return snap.data().count;
  }

  async runTransaction<R>(fn: (tx: VisitRepositoryTransaction) => Promise<R>): Promise<R> {
    await this.ensureWorkspaceDoc();

    let lastErr: unknown;
    for (let attempt = 1; attempt <= MAX_TX_RETRIES; attempt += 1) {
      try {
        return await this.db.runTransaction(async (fsTx: Transaction) => {
          const stagedMap = new Map<
            string,
            { subcol: VisitSubcollectionName; doc: VisitChittorgarhDoc }
          >();

          const tx: VisitRepositoryTransaction = {
            getDoc: async <T extends VisitChittorgarhDoc>(
              id: string,
              subcollection?: VisitSubcollectionName
            ) => {
              const inferredSubcol =
                subcollection ||
                (id.startsWith('counter_')
                  ? 'counters'
                  : id.startsWith('customer_')
                  ? 'customers'
                  : id.startsWith('invoice_')
                  ? 'invoices'
                  : id.startsWith('stay_')
                  ? 'stays'
                  : id.startsWith('payment_')
                  ? 'payments'
                  : id.startsWith('receipt_')
                  ? 'receipts'
                  : id.startsWith('supplier_payment_')
                  ? 'supplier_payments'
                  : id.startsWith('expense_')
                  ? 'expenses'
                  : id.startsWith('contribution_')
                  ? 'contributions'
                  : id.startsWith('cpay_')
                  ? 'contribution_payments'
                  : id.startsWith('sig_')
                  ? 'signature_records'
                  : id.startsWith('visitor_group_')
                  ? 'visitor_groups'
                  : id.startsWith('dashboard_summary_') || id.startsWith('partnership_summary_') || id.startsWith('workspace_settings')
                  ? 'settings'
                  : 'audit_logs');

              const pending = stagedMap.get(`${inferredSubcol}/${id}`);
              if (pending) return sanitizeForFirestore(pending.doc as T);

              const snap = await fsTx.get(this.subcol(inferredSubcol).doc(id));
              return snap.exists ? (snap.data() as T) : null;
            },
            listByDocType: async <T extends VisitChittorgarhDoc>(
              docType: T['docType'],
              limitCount = 100
            ) => {
              const colName = SUBCOLLECTION_BY_DOC_TYPE[docType];
              const snap = await fsTx.get(
                this.subcol(colName)
                  .orderBy('createdAt', 'desc')
                  .orderBy(FieldPath.documentId(), 'desc')
                  .limit(limitCount)
              );
              const merged = new Map<string, VisitChittorgarhDoc>();
              for (const d of snap.docs) merged.set(d.id, d.data() as VisitChittorgarhDoc);
              for (const entry of stagedMap.values()) {
                if (entry.doc.docType === docType) merged.set(entry.doc.id, entry.doc);
              }
              return Array.from(merged.values()) as T[];
            },
            setDoc: async <T extends VisitChittorgarhDoc>(doc: T) => {
              const colName = SUBCOLLECTION_BY_DOC_TYPE[doc.docType];
              stagedMap.set(`${colName}/${doc.id}`, {
                subcol: colName,
                doc: sanitizeForFirestore(doc),
              });
            },
          };

          const result = await fn(tx);

          for (const entry of stagedMap.values()) {
            fsTx.set(
              this.subcol(entry.subcol).doc(entry.doc.id),
              sanitizeForFirestore(entry.doc)
            );
          }

          return result;
        });
      } catch (err) {
        lastErr = err;
        if (!isRetryableFirestoreError(err) || attempt >= MAX_TX_RETRIES) {
          throw err;
        }
        await new Promise((r) => setTimeout(r, 80 * attempt));
      }
    }
    throw lastErr;
  }
}

let cachedLiveRepo: FirestoreVisitRepository | null = null;

export function getVisitChittorgarhRepository(): VisitChittorgarhRepository {
  if (cachedLiveRepo) return cachedLiveRepo;

  const db = getFirebaseAdminDb();
  if (!db) {
    throw new FirestoreUnavailableError(
      'Database connection unavailable. Verify Firebase Admin credentials.'
    );
  }

  cachedLiveRepo = new FirestoreVisitRepository(db);
  return cachedLiveRepo;
}
