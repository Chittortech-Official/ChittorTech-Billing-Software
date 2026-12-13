import {
  decodeCursorToken,
  encodeCursorToken,
  SUBCOLLECTION_BY_DOC_TYPE,
  type CursorPageRequest,
  type CursorPageResult,
  type VisitChittorgarhDoc,
  type VisitChittorgarhRepository,
  type VisitRepositoryMode,
  type VisitRepositoryTransaction,
  type VisitSubcollectionName,
} from '../../src/lib/visit-chittorgarh/repository.ts';

function cloneDoc<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

/**
 * Isolated hierarchical subcollection repository mock strictly inside `/tests/`.
 * Supports cursor pagination tests on 250+ documents without flooding live Firestore.
 */
export class InMemoryVisitRepository implements VisitChittorgarhRepository {
  readonly mode: VisitRepositoryMode = 'firestore-emulator';
  readonly isLiveFirestore = false;
  protected docs = new Map<string, { subcol: VisitSubcollectionName; doc: VisitChittorgarhDoc }>();
  private txQueue: Promise<unknown> = Promise.resolve();

  constructor(initialDocs: VisitChittorgarhDoc[] = []) {
    for (const doc of initialDocs) {
      const subcol = SUBCOLLECTION_BY_DOC_TYPE[doc.docType];
      this.docs.set(`${subcol}/${doc.id}`, { subcol, doc: cloneDoc(doc) });
    }
  }

  async pingConnection(): Promise<boolean> {
    return true;
  }

  async getDoc<T extends VisitChittorgarhDoc>(
    id: string,
    subcollection?: VisitSubcollectionName
  ): Promise<T | null> {
    if (subcollection) {
      const found = this.docs.get(`${subcollection}/${id}`);
      return found ? cloneDoc(found.doc as T) : null;
    }
    for (const entry of this.docs.values()) {
      if (entry.doc.id === id) return cloneDoc(entry.doc as T);
    }
    return null;
  }

  async listByDocType<T extends VisitChittorgarhDoc>(
    docType: T['docType'],
    limitCount = 50
  ): Promise<T[]> {
    const colName = SUBCOLLECTION_BY_DOC_TYPE[docType];
    const items: T[] = [];
    for (const entry of this.docs.values()) {
      if (entry.subcol === colName && entry.doc.docType === docType) {
        items.push(cloneDoc(entry.doc as T));
      }
    }
    items.sort((a, b) => {
      const ca = String((a as unknown as Record<string, unknown>).createdAt || '');
      const cb = String((b as unknown as Record<string, unknown>).createdAt || '');
      if (cb !== ca) return cb.localeCompare(ca);
      return b.id.localeCompare(a.id);
    });
    return items.slice(0, limitCount);
  }

  async findByField<T extends VisitChittorgarhDoc>(
    docType: T['docType'],
    field: string,
    value: unknown,
    limitCount = 50
  ): Promise<T[]> {
    const colName = SUBCOLLECTION_BY_DOC_TYPE[docType];
    const results: T[] = [];
    for (const entry of this.docs.values()) {
      if (
        entry.subcol === colName &&
        entry.doc.docType === docType &&
        (entry.doc as unknown as Record<string, unknown>)[field] === value
      ) {
        results.push(cloneDoc(entry.doc as T));
        if (results.length >= limitCount) break;
      }
    }
    return results;
  }

  async findInSubcollection<T extends VisitChittorgarhDoc>(
    subcollection: VisitSubcollectionName,
    field: string,
    value: unknown,
    limitCount = 500
  ): Promise<T[]> {
    const results: T[] = [];
    for (const entry of this.docs.values()) {
      if (
        entry.subcol === subcollection &&
        (entry.doc as unknown as Record<string, unknown>)[field] === value
      ) {
        results.push(cloneDoc(entry.doc as T));
        if (results.length >= limitCount) break;
      }
    }
    return results;
  }

  async listSubcollectionIds(
    subcollection: VisitSubcollectionName,
    limitCount = 500
  ): Promise<string[]> {
    const ids: string[] = [];
    for (const entry of this.docs.values()) {
      if (entry.subcol === subcollection) {
        ids.push(entry.doc.id);
        if (ids.length >= limitCount) break;
      }
    }
    return ids;
  }

  async deleteDocumentsBatch(
    targets: Array<{ subcollection: VisitSubcollectionName; id: string }>
  ): Promise<number> {
    let count = 0;
    for (const t of targets) {
      if (this.docs.delete(`${t.subcollection}/${t.id}`)) count += 1;
    }
    return count;
  }

  async queryPage<T extends VisitChittorgarhDoc>(
    req: CursorPageRequest<T>
  ): Promise<CursorPageResult<T>> {
    const pageSize = Math.min(50, Math.max(1, req.pageSize || 25));
    const sortField = req.sortField || 'createdAt';
    const includeTest = req.includeTest ?? false;
    const cursor = decodeCursorToken(req.cursor);

    const allInCol: T[] = [];
    for (const entry of this.docs.values()) {
      if (entry.subcol === req.subcollection) {
        allInCol.push(cloneDoc(entry.doc as T));
      }
    }

    allInCol.sort((a, b) => {
      const sa = String((a as unknown as Record<string, unknown>)[sortField] || '');
      const sb = String((b as unknown as Record<string, unknown>)[sortField] || '');
      if (sb !== sa) return sb.localeCompare(sa);
      return b.id.localeCompare(a.id);
    });

    let startIndex = 0;
    if (cursor) {
      startIndex = allInCol.findIndex((item) => {
        const s = String((item as unknown as Record<string, unknown>)[sortField] || '');
        if (s < cursor.s) return true;
        if (s === cursor.s && item.id < cursor.id) return true;
        return false;
      });
      if (startIndex === -1) {
        return { items: [], nextCursor: null, hasMore: false, pageSize, scannedReads: 0 };
      }
    }

    const filtered: T[] = [];
    let scannedReads = 0;
    for (let i = startIndex; i < allInCol.length; i += 1) {
      scannedReads += 1;
      const item = allInCol[i];
      if (!includeTest && (item as unknown as { isTest?: boolean }).isTest) continue;
      if (req.filterFn && !req.filterFn(item)) continue;
      filtered.push(item);
      if (filtered.length >= pageSize + 1) break;
    }

    const hasMore = filtered.length > pageSize;
    const pageItems = filtered.slice(0, pageSize);
    const last = pageItems[pageItems.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursorToken(
            String((last as unknown as Record<string, unknown>)[sortField] || ''),
            last.id
          )
        : null;

    return { items: pageItems, nextCursor, hasMore, pageSize, scannedReads };
  }

  async countSubcollection(
    subcollection: VisitSubcollectionName,
    includeTest = false
  ): Promise<number> {
    let count = 0;
    for (const entry of this.docs.values()) {
      if (entry.subcol !== subcollection) continue;
      if (!includeTest && (entry.doc as unknown as { isTest?: boolean }).isTest) continue;
      count += 1;
    }
    return count;
  }

  async runTransaction<R>(fn: (tx: VisitRepositoryTransaction) => Promise<R>): Promise<R> {
    const run = this.txQueue.then(async () => {
      const staged = new Map(this.docs);

      const tx: VisitRepositoryTransaction = {
        getDoc: async <T extends VisitChittorgarhDoc>(
          id: string,
          subcollection?: VisitSubcollectionName
        ) => {
          if (subcollection) {
            const found = staged.get(`${subcollection}/${id}`);
            return found ? cloneDoc(found.doc as T) : null;
          }
          for (const entry of staged.values()) {
            if (entry.doc.id === id) return cloneDoc(entry.doc as T);
          }
          return null;
        },
        listByDocType: async <T extends VisitChittorgarhDoc>(
          docType: T['docType'],
          limitCount = 100
        ) => {
          const colName = SUBCOLLECTION_BY_DOC_TYPE[docType];
          const list: T[] = [];
          for (const entry of staged.values()) {
            if (entry.subcol === colName && entry.doc.docType === docType) {
              list.push(cloneDoc(entry.doc as T));
            }
          }
          return list.slice(0, limitCount);
        },
        setDoc: async <T extends VisitChittorgarhDoc>(doc: T) => {
          const subcol = SUBCOLLECTION_BY_DOC_TYPE[doc.docType];
          staged.set(`${subcol}/${doc.id}`, { subcol, doc: cloneDoc(doc) });
        },
        deleteDoc: async (id: string, subcollection: VisitSubcollectionName) => {
          staged.delete(`${subcollection}/${id}`);
        },
      };

      const result = await fn(tx);
      this.docs = staged;
      return result;
    });

    this.txQueue = run.catch(() => undefined);
    return run;
  }
}
