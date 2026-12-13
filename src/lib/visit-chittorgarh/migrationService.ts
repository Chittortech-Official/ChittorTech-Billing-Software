import type { Firestore } from 'firebase-admin/firestore';
import {
  SUBCOLLECTION_BY_DOC_TYPE,
  VISIT_CHITTORGARH_COLLECTION,
  VISIT_WORKSPACE_DOC_ID,
  type VisitDocType,
} from './repository.ts';

export interface FlatMigrationReport {
  scannedFlatDocs: number;
  migratedCount: number;
  skippedCount: number;
  migratedPaths: string[];
}

/**
 * Idempotent migration helper moving any legacy flat documents in `visit_chittorgarh_billing/<id>`
 * into `visit_chittorgarh_billing/workspace/<subcollection>/<id>` without deleting originals unless
 * explicitly executed separately.
 */
export async function migrateFlatVisitDocsToWorkspace(
  db: Firestore
): Promise<FlatMigrationReport> {
  const rootCol = db.collection(VISIT_CHITTORGARH_COLLECTION);
  const workspaceRef = rootCol.doc(VISIT_WORKSPACE_DOC_ID);
  const flatSnap = await rootCol.get();

  let scannedFlatDocs = 0;
  let migratedCount = 0;
  let skippedCount = 0;
  const migratedPaths: string[] = [];

  await workspaceRef.set(
    {
      id: VISIT_WORKSPACE_DOC_ID,
      businessId: 'visit_chittorgarh',
      tradeName: 'Visit Chittorgarh',
      schemaVersion: 2,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );

  for (const docSnap of flatSnap.docs) {
    if (docSnap.id === VISIT_WORKSPACE_DOC_ID) continue;
    scannedFlatDocs += 1;

    const data = docSnap.data() as { docType?: VisitDocType };
    const docType = data.docType;
    if (!docType || !(docType in SUBCOLLECTION_BY_DOC_TYPE)) {
      skippedCount += 1;
      continue;
    }

    const targetSubcol = SUBCOLLECTION_BY_DOC_TYPE[docType];
    const targetRef = workspaceRef.collection(targetSubcol).doc(docSnap.id);
    const existingTarget = await targetRef.get();
    if (existingTarget.exists) {
      skippedCount += 1;
      continue;
    }

    await targetRef.set({ ...data, id: docSnap.id });
    migratedCount += 1;
    migratedPaths.push(`${VISIT_CHITTORGARH_COLLECTION}/${VISIT_WORKSPACE_DOC_ID}/${targetSubcol}/${docSnap.id}`);
  }

  return {
    scannedFlatDocs,
    migratedCount,
    skippedCount,
    migratedPaths,
  };
}

