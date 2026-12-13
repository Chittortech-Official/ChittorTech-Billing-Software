import {
  CT_SUBCOLLECTION_BY_DOC_TYPE,
  type ChittorTechPartnershipDoc,
  type ChittorTechPartnershipRepository,
  type ChittorTechSubcollectionName,
} from '../../src/lib/partnership/repository.ts';
import {
  decodeCursorToken,
  encodeCursorToken,
  type CursorPageResult,
} from '../../src/lib/visit-chittorgarh/repository.ts';

function cloneDoc<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

export class InMemoryChittorTechPartnershipRepository
  implements ChittorTechPartnershipRepository
{
  readonly mode = 'firestore-emulator' as const;
  readonly isLiveFirestore = false;
  protected docs = new Map<
    string,
    { subcol: ChittorTechSubcollectionName; doc: ChittorTechPartnershipDoc }
  >();
  private txQueue: Promise<unknown> = Promise.resolve();

  async pingConnection(): Promise<boolean> {
    return true;
  }

  async getDoc<T extends ChittorTechPartnershipDoc>(
    id: string,
    subcollection?: ChittorTechSubcollectionName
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
    const cursor = decodeCursorToken(req.cursor);

    const all: T[] = [];
    for (const entry of this.docs.values()) {
      if (entry.subcol === req.subcollection) {
        all.push(cloneDoc(entry.doc as T));
      }
    }

    all.sort((a, b) => {
      const sa = String((a as unknown as Record<string, unknown>)[sortField] || '');
      const sb = String((b as unknown as Record<string, unknown>)[sortField] || '');
      if (sb !== sa) return sb.localeCompare(sa);
      return b.id.localeCompare(a.id);
    });

    let startIndex = 0;
    if (cursor) {
      startIndex = all.findIndex((item) => {
        const s = String((item as unknown as Record<string, unknown>)[sortField] || '');
        return s < cursor.s || (s === cursor.s && item.id < cursor.id);
      });
      if (startIndex === -1) {
        return { items: [], nextCursor: null, hasMore: false, pageSize, scannedReads: 0 };
      }
    }

    const collected: T[] = [];
    let scannedReads = 0;
    for (let i = startIndex; i < all.length; i += 1) {
      scannedReads += 1;
      const item = all[i];
      if (!includeTest && (item as unknown as { isTest?: boolean }).isTest) continue;
      if (req.filterFn && !req.filterFn(item)) continue;
      collected.push(item);
      if (collected.length >= pageSize + 1) break;
    }

    const hasMore = collected.length > pageSize;
    const items = collected.slice(0, pageSize);
    const last = items[items.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursorToken(
            String((last as unknown as Record<string, unknown>)[sortField] || ''),
            last.id
          )
        : null;

    return { items, nextCursor, hasMore, pageSize, scannedReads };
  }

  async countSubcollection(
    subcollection: ChittorTechSubcollectionName,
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
    const run = this.txQueue.then(async () => {
      const staged = new Map(this.docs);
      const tx = {
        getDoc: async <T extends ChittorTechPartnershipDoc>(
          id: string,
          subcollection?: ChittorTechSubcollectionName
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
        listByDocType: async <T extends ChittorTechPartnershipDoc>(
          docType: T['docType'],
          limitCount = 100
        ) => {
          const colName = CT_SUBCOLLECTION_BY_DOC_TYPE[docType];
          const items: T[] = [];
          for (const entry of staged.values()) {
            if (entry.subcol === colName && entry.doc.docType === docType) {
              items.push(cloneDoc(entry.doc as T));
            }
          }
          return items.slice(0, limitCount);
        },
        setDoc: async <T extends ChittorTechPartnershipDoc>(doc: T) => {
          const subcol = CT_SUBCOLLECTION_BY_DOC_TYPE[doc.docType];
          staged.set(`${subcol}/${doc.id}`, { subcol, doc: cloneDoc(doc) });
        },
      };

      const res = await fn(tx);
      this.docs = staged;
      return res;
    });
    this.txQueue = run.catch(() => undefined);
    return run;
  }
}

