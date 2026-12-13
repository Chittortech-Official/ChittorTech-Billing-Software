import { FieldPath, type Firestore, type Transaction } from 'firebase-admin/firestore';
import { getFirebaseAdminDb } from '../firebase/admin.ts';
import {
  decodeCursorToken,
  encodeCursorToken,
  type CursorPageResult,
} from '../visit-chittorgarh/repository.ts';
import { FirestoreUnavailableError } from '../visit-chittorgarh/repositoryProvider.ts';
import {
  CHITTORTECH_PARTNERSHIP_COLLECTION,
  CHITTORTECH_WORKSPACE_DOC_ID,
  CT_SUBCOLLECTION_BY_DOC_TYPE,
  type ChittorTechPartnershipDoc,
  type ChittorTechPartnershipRepository,
  type ChittorTechSubcollectionName,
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

const MAX_TX_RETRIES = 3;

function isRetryableFirestoreError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  return code === 10 || code === 4 || code === 'ABORTED' || code === 'DEADLINE_EXCEEDED';
}

function inferChittorTechSubcollection(id: string): ChittorTechSubcollectionName {
  if (id.startsWith('proj_')) return 'projects';
  if (id.startsWith('contribution_')) return 'contributions';
  if (id.startsWith('cpay_')) return 'contribution_payments';
  if (id.startsWith('counter_')) return 'counters';
  if (id.startsWith('partnership_summary_')) return 'settings';
  return 'audit_logs';
}

/**
 * Isolated Firestore repository for ChittorTech Parent Partnership ledger:
 * `chittortech_partnership / workspace / <subcollection> / <docId>`
 * Zero writes to `billing_details` or unrelated collections.
 */
export class FirestoreChittorTechPartnershipRepository
  implements ChittorTechPartnershipRepository
{
  readonly mode: 'firestore-live' | 'firestore-emulator';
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
    return this.db
      .collection(CHITTORTECH_PARTNERSHIP_COLLECTION)
      .doc(CHITTORTECH_WORKSPACE_DOC_ID);
  }

  private subcol(name: ChittorTechSubcollectionName) {
    return this.workspaceDoc.collection(name);
  }

  async ensureWorkspaceDoc(): Promise<void> {
    if (this.workspaceInitialized) return;
    await this.workspaceDoc.set(
      {
        id: CHITTORTECH_WORKSPACE_DOC_ID,
        businessId: 'chittortech',
        tradeName: 'ChittorTech',
        module: 'sawariya_ji_partnership',
        schemaVersion: 1,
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

  async getDoc<T extends ChittorTechPartnershipDoc>(
    id: string,
    subcollection?: ChittorTechSubcollectionName
  ): Promise<T | null> {
    const subcol = subcollection || inferChittorTechSubcollection(id);
    const snap = await this.subcol(subcol).doc(id).get();
    return snap.exists ? (snap.data() as T) : null;
  }

  async queryPage<T extends ChittorTechPartnershipDoc>(req: {
    subcollection: ChittorTechSubcollectionName;
    pageSize?: number;
    cursor?: string | null;
    sortField?: 'createdAt' | 'updatedAt';
    includeTest?: boolean;
    filterFn?: (doc: T) => boolean;
  }): Promise<CursorPageResult<T>> {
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

        if (!includeTest && (data as unknown as { isTest?: boolean }).isTest) continue;
        if (req.filterFn && !req.filterFn(data)) continue;

        collected.push(data);
        if (collected.length >= pageSize + 1) break;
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
    subcollection: ChittorTechSubcollectionName,
    includeTest = false
  ): Promise<number> {
    const colRef = this.subcol(subcollection);
    if (includeTest) {
      const snap = await colRef.count().get();
      return snap.data().count;
    }
    const snap = await colRef.where('isTest', '==', false).count().get();
    return snap.data().count;
  }

  async runTransaction<R>(
    fn: (tx: {
      getDoc<T extends ChittorTechPartnershipDoc>(
        id: string,
        subcollection?: ChittorTechSubcollectionName
      ): Promise<T | null>;
      listByDocType<T extends ChittorTechPartnershipDoc>(
        docType: T['docType'],
        limitCount?: number
      ): Promise<T[]>;
      setDoc<T extends ChittorTechPartnershipDoc>(doc: T): Promise<void>;
    }) => Promise<R>
  ): Promise<R> {
    await this.ensureWorkspaceDoc();

    let lastErr: unknown;
    for (let attempt = 1; attempt <= MAX_TX_RETRIES; attempt += 1) {
      try {
        return await this.db.runTransaction(async (fsTx: Transaction) => {
          const stagedMap = new Map<
            string,
            { subcol: ChittorTechSubcollectionName; doc: ChittorTechPartnershipDoc }
          >();

          const tx = {
            getDoc: async <T extends ChittorTechPartnershipDoc>(
              id: string,
              subcollection?: ChittorTechSubcollectionName
            ) => {
              const subcol = subcollection || inferChittorTechSubcollection(id);
              const pending = stagedMap.get(`${subcol}/${id}`);
              if (pending) return sanitizeForFirestore(pending.doc as T);
              const snap = await fsTx.get(this.subcol(subcol).doc(id));
              return snap.exists ? (snap.data() as T) : null;
            },
            listByDocType: async <T extends ChittorTechPartnershipDoc>(
              docType: T['docType'],
              limitCount = 100
            ) => {
              const colName = CT_SUBCOLLECTION_BY_DOC_TYPE[docType];
              const snap = await fsTx.get(
                this.subcol(colName)
                  .orderBy('createdAt', 'desc')
                  .orderBy(FieldPath.documentId(), 'desc')
                  .limit(limitCount)
              );
              const merged = new Map<string, ChittorTechPartnershipDoc>();
              for (const d of snap.docs) {
                merged.set(d.id, d.data() as ChittorTechPartnershipDoc);
              }
              for (const entry of stagedMap.values()) {
                if (entry.doc.docType === docType) merged.set(entry.doc.id, entry.doc);
              }
              return Array.from(merged.values()) as T[];
            },
            setDoc: async <T extends ChittorTechPartnershipDoc>(doc: T) => {
              const colName = CT_SUBCOLLECTION_BY_DOC_TYPE[doc.docType];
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

let cachedCtRepo: ChittorTechPartnershipRepository | null = null;

export function getChittorTechPartnershipRepository(): ChittorTechPartnershipRepository {
  if (cachedCtRepo) return cachedCtRepo;

  const db = getFirebaseAdminDb();
  if (!db) {
    throw new FirestoreUnavailableError(
      'Database connection unavailable. Verify Firebase Admin credentials.'
    );
  }

  cachedCtRepo = new FirestoreChittorTechPartnershipRepository(db);
  return cachedCtRepo;
}

